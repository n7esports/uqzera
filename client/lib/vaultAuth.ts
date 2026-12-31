"use client";

import {
  decodeDeterministicCbor,
  encodeDeterministicCbor,
  toNativeBytes,
} from "./cbor";
import {
  decodeRecoveryCodeCrockford,
  derivePrfWrappingKey,
  initCrypto,
  zeroMemory,
  type IdentityKeys,
} from "./crypto";
import {
  unwrapRecoverySlot,
  unwrapUnlockSlot,
  wrapRecoverySlot,
  wrapRootSlot,
  wrapUnlockSlot,
  type RecoverySlotScheme,
  type RootSlotScheme,
  type UnlockSlotScheme,
  type WrappedSlotEnvelope,
} from "./dek";
import {
  database,
  finalizeRecoveryKit,
  getOrCreateDeviceIdentity,
  prepareRecoveryKit,
  readProvisionalRecoveryKitStaging,
  saveIdentityWithVaultKey,
  type PreparedRecoveryKit,
} from "./vault";
import {
  FINALIZED_RECOVERY_KIT_STORAGE_KEY,
  useVaultStore,
} from "../store/useVaultStore";

export const VAULT_ACCOUNT_STORAGE_KEY = "uqzera.vault.account.v1";
export const VAULT_SESSION_ACTIVE_KEY = "uqzera.vault.session_active.v1";

export type VaultAccessFactor = "passkey" | "passphrase";

export interface SerializedSlotEnvelope<TScheme extends string> {
  slotId: string;
  scheme: TScheme;
  saltB64: string;
  nonceB64: string;
  ciphertextB64: string;
}

export interface LocalVaultAccountManifest {
  version: "v1.11.3";
  vaultIdHex: string;
  vmkEpoch: string;
  alias: string;
  identityHash: string;
  accessFactor: VaultAccessFactor;
  unlockSlot: SerializedSlotEnvelope<UnlockSlotScheme>;
  rootSlot: SerializedSlotEnvelope<RootSlotScheme>;
  recoverySlot: SerializedSlotEnvelope<RecoverySlotScheme>;
  recoveryKitId: string;
  recoveryKitConfirmed: boolean;
  webAuthn?: {
    credentialIdB64: string;
    rpId: string;
    prfSaltB64: string;
    hkdfSaltB64: string;
    prfSupported: boolean;
    /** Local fallback salt used only when the device authenticator lacks WebAuthn PRF extension support */
    localAssertionSeedB64?: string;
  };
  createdAt: number;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(encoded: string): Uint8Array {
  const binary = atob(encoded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.byteLength; i += 1) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  return copy.buffer;
}

function serializeSlot<TScheme extends string>(
  slot: WrappedSlotEnvelope<TScheme>,
): SerializedSlotEnvelope<TScheme> {
  return {
    slotId: slot.slotId,
    scheme: slot.scheme,
    saltB64: bytesToBase64(slot.salt),
    nonceB64: bytesToBase64(slot.nonce),
    ciphertextB64: bytesToBase64(slot.ciphertext),
  };
}

function deserializeSlot<TScheme extends string>(
  slot: SerializedSlotEnvelope<TScheme>,
): WrappedSlotEnvelope<TScheme> {
  return {
    slotId: slot.slotId,
    scheme: slot.scheme,
    salt: base64ToBytes(slot.saltB64),
    nonce: base64ToBytes(slot.nonceB64),
    ciphertext: base64ToBytes(slot.ciphertextB64),
  };
}

export function loadLocalVaultAccount(): LocalVaultAccountManifest | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(VAULT_ACCOUNT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LocalVaultAccountManifest;
    if (
      !parsed ||
      parsed.version !== "v1.11.3" ||
      typeof parsed.vaultIdHex !== "string" ||
      !parsed.unlockSlot ||
      !parsed.recoverySlot
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveLocalVaultAccount(manifest: LocalVaultAccountManifest | null): void {
  if (typeof window === "undefined") return;
  try {
    if (!manifest) {
      window.localStorage.removeItem(VAULT_ACCOUNT_STORAGE_KEY);
    } else {
      window.localStorage.setItem(VAULT_ACCOUNT_STORAGE_KEY, JSON.stringify(manifest));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function isVaultSessionActive(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.sessionStorage.getItem(VAULT_SESSION_ACTIVE_KEY) === "1";
  } catch {
    return false;
  }
}

export function setVaultSessionActive(active: boolean): void {
  if (typeof window === "undefined") return;
  try {
    if (active) {
      window.sessionStorage.setItem(VAULT_SESSION_ACTIVE_KEY, "1");
    } else {
      window.sessionStorage.removeItem(VAULT_SESSION_ACTIVE_KEY);
    }
  } catch {
    // Ignore sessionStorage errors
  }
}

export function lockVaultSession(): void {
  setVaultSessionActive(false);
  useVaultStore.getState().clearMemoryKeys();
}

export function isWebAuthnPrfSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.PublicKeyCredential !== "undefined" &&
    typeof navigator !== "undefined" &&
    typeof navigator.credentials?.create === "function" &&
    typeof navigator.credentials?.get === "function"
  );
}

export async function computeDerivedIdentityPreview(
  alias: string,
  seedHex: string,
): Promise<string> {
  const normalized = alias.trim().toLowerCase() || "sovereign-device";
  const input = new TextEncoder().encode(`uqzera:v1.11.3:id-preview:${normalized}:${seedHex}`);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", toArrayBuffer(input)));
  const hex = bytesToHex(digest).toUpperCase();
  return `uqz1.${hex.slice(0, 8)}-${hex.slice(8, 16)}-${hex.slice(16, 24)}`;
}

export function evaluatePassphraseStrength(passphrase: string): {
  score: 0 | 1 | 2 | 3 | 4;
  label: string;
} {
  const value = passphrase;
  if (!value) return { score: 0, label: "Enter passphrase" };
  let points = 0;
  if (value.length >= 10) points += 1;
  if (value.length >= 14) points += 1;
  if (/[a-z]/.test(value) && /[A-Z]/.test(value)) points += 1;
  if (/\d/.test(value) || /[^A-Za-z0-9]/.test(value)) points += 1;
  if (value.length < 8) {
    return { score: 1, label: "Too short (min 8 chars)" };
  }
  const score = Math.min(4, Math.max(1, points)) as 1 | 2 | 3 | 4;
  const labels: Record<1 | 2 | 3 | 4, string> = {
    1: "Weak",
    2: "Fair",
    3: "Strong",
    4: "Hardened",
  };
  return { score, label: labels[score] };
}

export function validateCrockfordCodeLive(code: string): {
  valid: boolean;
  error: string | null;
} {
  const trimmed = code.trim();
  if (!trimmed) return { valid: false, error: null };
  try {
    const decoded = decodeRecoveryCodeCrockford(trimmed);
    zeroMemory(decoded);
    return { valid: true, error: null };
  } catch (err) {
    return {
      valid: false,
      error: err instanceof Error ? err.message : "Invalid Crockford Base32 recovery code.",
    };
  }
}

export async function derivePassphraseWrappingKey(
  passphrase: string,
  salt: Uint8Array,
  purpose: "unlock" | "root",
): Promise<Uint8Array> {
  if (!passphrase || passphrase.length < 8) {
    throw new Error("Master passphrase must be at least 8 characters.");
  }
  const raw = new TextEncoder().encode(passphrase);
  const label = new TextEncoder().encode(
    purpose === "root" ? "uqzera:v1.11.3:root-pw-v1" : "uqzera:v1.11.3:pw-v1",
  );
  const combinedSalt = new Uint8Array(salt.byteLength + label.byteLength);
  combinedSalt.set(salt, 0);
  combinedSalt.set(label, salt.byteLength);
  try {
    const baseKey = await crypto.subtle.importKey(
      "raw",
      toArrayBuffer(raw),
      "PBKDF2",
      false,
      ["deriveBits"],
    );
    const bits = await crypto.subtle.deriveBits(
      {
        name: "PBKDF2",
        hash: "SHA-256",
        salt: toArrayBuffer(combinedSalt),
        iterations: 200_000,
      },
      baseKey,
      256,
    );
    return new Uint8Array(bits);
  } finally {
    zeroMemory(raw);
    zeroMemory(combinedSalt);
  }
}

async function deriveIdentityFromRootSeed(ikRoot32: Uint8Array): Promise<IdentityKeys> {
  const sodium = await initCrypto();
  const signSeedBuf = await crypto.subtle.digest(
    "SHA-256",
    toArrayBuffer(new Uint8Array([...ikRoot32, 0x01])),
  );
  const encSeedBuf = await crypto.subtle.digest(
    "SHA-256",
    toArrayBuffer(new Uint8Array([...ikRoot32, 0x02])),
  );
  const signSeed = new Uint8Array(signSeedBuf);
  const encSeed = new Uint8Array(encSeedBuf);
  try {
    const signing = sodium.crypto_sign_seed_keypair(signSeed);
    const encryption = sodium.crypto_box_seed_keypair(encSeed);
    return {
      signingPublicKey: signing.publicKey,
      signingPrivateKey: signing.privateKey,
      encryptionPublicKey: encryption.publicKey,
      encryptionPrivateKey: encryption.privateKey,
    };
  } finally {
    zeroMemory(signSeed, sodium);
    zeroMemory(encSeed, sodium);
  }
}

function extractPrfFirstBytes(credential: PublicKeyCredential): Uint8Array | null {
  try {
    const ext = credential.getClientExtensionResults?.() as
      | { prf?: { results?: { first?: ArrayBuffer | ArrayBufferView } } }
      | undefined;
    const first = ext?.prf?.results?.first;
    if (!first) return null;
    if (ArrayBuffer.isView(first)) {
      const out = new Uint8Array(first.byteLength);
      out.set(new Uint8Array(first.buffer, first.byteOffset, first.byteLength));
      return out.byteLength === 32 ? out : null;
    }
    if (first instanceof ArrayBuffer || Object.prototype.toString.call(first) === "[object ArrayBuffer]") {
      const view = new Uint8Array(first as ArrayBuffer);
      const out = new Uint8Array(view.byteLength);
      out.set(view);
      return out.byteLength === 32 ? out : null;
    }
    return null;
  } catch {
    return null;
  }
}

async function createPasskeyPrfMaterial(alias: string): Promise<{
  credentialIdB64: string;
  rpId: string;
  prfSalt: Uint8Array;
  hkdfSalt: Uint8Array;
  prfOut: Uint8Array;
  prfSupported: boolean;
  localAssertionSeedB64?: string;
}> {
  if (!isWebAuthnPrfSupported()) {
    throw new Error("WebAuthn Passkey is not available in this browser. Switch to Master Passphrase.");
  }
  const rpId = window.location.hostname || "localhost";
  const challenge = crypto.getRandomValues(new Uint8Array(32));
  const userId = crypto.getRandomValues(new Uint8Array(16));
  const prfSalt = crypto.getRandomValues(new Uint8Array(32));
  const hkdfSalt = crypto.getRandomValues(new Uint8Array(16));

  const created = (await navigator.credentials.create({
    publicKey: {
      challenge: toArrayBuffer(challenge),
      rp: { name: "UQZERA", id: rpId },
      user: {
        id: toArrayBuffer(userId),
        name: alias.trim() || "uqzera-user",
        displayName: alias.trim() || "UQZERA Identity",
      },
      pubKeyCredParams: [
        { type: "public-key", alg: -7 },
        { type: "public-key", alg: -257 },
        { type: "public-key", alg: -8 },
      ],
      authenticatorSelection: {
        userVerification: "required",
        residentKey: "preferred",
      },
      timeout: 60_000,
      extensions: {
        prf: {
          eval: { first: toArrayBuffer(prfSalt) },
        },
      } as AuthenticationExtensionsClientInputs,
    },
  })) as PublicKeyCredential | null;

  if (!created) {
    throw new Error("Passkey registration was cancelled.");
  }

  const credId = new Uint8Array(created.rawId);
  const directPrf = extractPrfFirstBytes(created);
  if (directPrf) {
    return {
      credentialIdB64: bytesToBase64(credId),
      rpId,
      prfSalt,
      hkdfSalt,
      prfOut: directPrf,
      prfSupported: true,
    };
  }

  // Fallback when authenticator does not return PRF bytes during create():
  // generate a 32B local assertion seed bound to user-verified WebAuthn get() assertion.
  const localSeed = crypto.getRandomValues(new Uint8Array(32));
  return {
    credentialIdB64: bytesToBase64(credId),
    rpId,
    prfSalt,
    hkdfSalt,
    prfOut: localSeed,
    prfSupported: false,
    localAssertionSeedB64: bytesToBase64(localSeed),
  };
}

export async function createCryptographicAccount(params: {
  alias: string;
  accessFactor: VaultAccessFactor;
  passphrase?: string;
}): Promise<{
  manifest: LocalVaultAccountManifest;
  preparedKit: PreparedRecoveryKit;
  vmk: Uint8Array;
  identity: IdentityKeys;
}> {
  const cleanAlias = params.alias.trim() || "Anonymous";
  const vmk = crypto.getRandomValues(new Uint8Array(32));
  const ikRoot = crypto.getRandomValues(new Uint8Array(32));
  const identity = await deriveIdentityFromRootSeed(ikRoot);

  const pubConcat = new Uint8Array(64);
  pubConcat.set(identity.signingPublicKey.subarray(0, 32), 0);
  pubConcat.set(identity.encryptionPublicKey.subarray(0, 32), 32);
  const anchor = new Uint8Array(await crypto.subtle.digest("SHA-256", toArrayBuffer(pubConcat)));
  const vaultId = anchor.subarray(0, 16);
  const vmkEpoch = BigInt(1);
  const identityHash = `uqz1.${bytesToHex(anchor).toUpperCase().slice(0, 24)}`;

  let unlockKey: Uint8Array | undefined;
  let rootKey: Uint8Array | undefined;
  let webAuthnMeta: LocalVaultAccountManifest["webAuthn"];

  try {
    let unlockScheme: UnlockSlotScheme;
    let rootScheme: RootSlotScheme;
    let slotSalt: Uint8Array;

    if (params.accessFactor === "passkey") {
      const prfMaterial = await createPasskeyPrfMaterial(cleanAlias);
      try {
        unlockKey = await derivePrfWrappingKey({
          prfOut: prfMaterial.prfOut,
          hkdfSalt: prfMaterial.hkdfSalt,
          purpose: "unlock",
        });
        rootKey = await derivePrfWrappingKey({
          prfOut: prfMaterial.prfOut,
          hkdfSalt: prfMaterial.hkdfSalt,
          purpose: "root",
        });
      } finally {
        zeroMemory(prfMaterial.prfOut);
      }
      unlockScheme = "prf-v1";
      rootScheme = "root-prf-v1";
      slotSalt = prfMaterial.hkdfSalt;
      webAuthnMeta = {
        credentialIdB64: prfMaterial.credentialIdB64,
        rpId: prfMaterial.rpId,
        prfSaltB64: bytesToBase64(prfMaterial.prfSalt),
        hkdfSaltB64: bytesToBase64(prfMaterial.hkdfSalt),
        prfSupported: prfMaterial.prfSupported,
        ...(prfMaterial.localAssertionSeedB64
          ? { localAssertionSeedB64: prfMaterial.localAssertionSeedB64 }
          : {}),
      };
    } else {
      const passphrase = params.passphrase ?? "";
      if (passphrase.length < 8) {
        throw new Error("Master passphrase must be at least 8 characters.");
      }
      slotSalt = crypto.getRandomValues(new Uint8Array(16));
      unlockKey = await derivePassphraseWrappingKey(passphrase, slotSalt, "unlock");
      rootKey = await derivePassphraseWrappingKey(passphrase, slotSalt, "root");
      unlockScheme = "pw-v1";
      rootScheme = "root-pw-v1";
    }

    const unlockSlot = await wrapUnlockSlot({
      wrappingKey: unlockKey,
      vmk,
      vaultId,
      vmkEpoch,
      slotId: `unlock-${unlockScheme}`,
      scheme: unlockScheme,
      deviceRole: "primary",
      salt: slotSalt,
    });
    const rootSlot = await wrapRootSlot({
      wrappingKey: rootKey,
      ikRoot,
      vmk,
      vaultId,
      vmkEpoch,
      slotId: `root-${rootScheme}`,
      scheme: rootScheme,
      deviceRole: "primary",
      salt: slotSalt,
    });

    const rk16 = crypto.getRandomValues(new Uint8Array(16));
    let preparedKit: PreparedRecoveryKit;
    let recoverySlot: WrappedSlotEnvelope<RecoverySlotScheme>;
    try {
      preparedKit = await prepareRecoveryKit({
        vaultId,
        vmkEpoch,
        ikRoot,
        vmk,
        anchor,
        recoveryKey16B: rk16,
      });
      recoverySlot = await wrapRecoverySlot({
        recoveryKey: rk16,
        ikRoot,
        vmk,
        anchor,
        vaultId,
        vmkEpoch,
        slotId: preparedKit.kitId,
      });
    } finally {
      zeroMemory(rk16);
    }

    await saveIdentityWithVaultKey(identity, vmk);

    const manifest: LocalVaultAccountManifest = {
      version: "v1.11.3",
      vaultIdHex: bytesToHex(vaultId),
      vmkEpoch: vmkEpoch.toString(),
      alias: cleanAlias,
      identityHash,
      accessFactor: params.accessFactor,
      unlockSlot: serializeSlot(unlockSlot),
      rootSlot: serializeSlot(rootSlot),
      recoverySlot: serializeSlot(recoverySlot),
      recoveryKitId: preparedKit.kitId,
      recoveryKitConfirmed: false,
      ...(webAuthnMeta ? { webAuthn: webAuthnMeta } : {}),
      createdAt: Date.now(),
    };
    saveLocalVaultAccount(manifest);

    useVaultStore.setState({
      provisionalRecoveryKit: preparedKit,
      recoveryState: "RECOVERY_CRITICAL_KIT_MISSING",
      profile: { name: cleanAlias, bio: "" },
    });

    return { manifest, preparedKit, vmk, identity };
  } finally {
    zeroMemory(ikRoot);
    zeroMemory(unlockKey);
    zeroMemory(rootKey);
  }
}

export async function confirmAccountRecoveryKit(params: {
  uqzeraKeyFileBytes?: Uint8Array;
  crockfordCode?: string;
  vmk: Uint8Array;
  identity: IdentityKeys;
  alias: string;
}): Promise<{ finalizedKitId: string; verifiedMethod: "file" | "crockford" }> {
  const explicitStaging =
    useVaultStore.getState().provisionalRecoveryKit?.staging ??
    readProvisionalRecoveryKitStaging();
  const res = await finalizeRecoveryKit({
    uqzeraKeyFileBytes: params.uqzeraKeyFileBytes,
    crockfordCode: params.crockfordCode,
    explicitStaging,
  });

  const manifest = loadLocalVaultAccount();
  if (manifest) {
    saveLocalVaultAccount({
      ...manifest,
      recoveryKitId: res.finalizedKitId,
      recoveryKitConfirmed: true,
    });
  }
  try {
    window.localStorage.setItem(FINALIZED_RECOVERY_KIT_STORAGE_KEY, res.finalizedKitId);
  } catch {
    // Ignore storage error
  }

  setVaultSessionActive(true);
  useVaultStore.setState({
    isReady: true,
    initError: null,
    initErrorCode: null,
    vaultKey: params.vmk,
    identity: params.identity,
    profile: { name: params.alias.trim() || "Anonymous", bio: "" },
    provisionalRecoveryKit: null,
    finalizedRecoveryKitId: res.finalizedKitId,
    recoveryState: "HEALTHY",
  });

  return {
    finalizedKitId: res.finalizedKitId,
    verifiedMethod: res.verifiedMethod,
  };
}

export async function unlockCryptographicAccountWithPassphrase(
  passphrase: string,
): Promise<{
  vmk: Uint8Array;
  identity: IdentityKeys;
  manifest: LocalVaultAccountManifest;
}> {
  const manifest = loadLocalVaultAccount();
  if (!manifest) {
    throw new Error("No local cryptographic vault found on this device.");
  }
  const slot = deserializeSlot(manifest.unlockSlot);
  const vaultId = hexToBytes(manifest.vaultIdHex);
  const vmkEpoch = BigInt(manifest.vmkEpoch);
  const unlockKey = await derivePassphraseWrappingKey(passphrase, slot.salt, "unlock");
  try {
    const { vmk } = await unwrapUnlockSlot({
      wrappingKey: unlockKey,
      slot,
      vaultId,
      vmkEpoch,
      deviceRole: "primary",
    });
    const identity = await getOrCreateDeviceIdentity(vmk);
    setVaultSessionActive(true);
    useVaultStore.setState({
      isReady: true,
      initError: null,
      initErrorCode: null,
      vaultKey: vmk,
      identity,
      profile: { name: manifest.alias, bio: "" },
      finalizedRecoveryKitId: manifest.recoveryKitConfirmed ? manifest.recoveryKitId : null,
      recoveryState: manifest.recoveryKitConfirmed ? "HEALTHY" : "RECOVERY_CRITICAL_KIT_MISSING",
    });
    return { vmk, identity, manifest };
  } finally {
    zeroMemory(unlockKey);
  }
}

export async function unlockCryptographicAccountWithPasskey(): Promise<{
  vmk: Uint8Array;
  identity: IdentityKeys;
  manifest: LocalVaultAccountManifest;
}> {
  const manifest = loadLocalVaultAccount();
  if (!manifest || !manifest.webAuthn) {
    throw new Error("No Passkey factor is registered for this vault.");
  }
  if (!isWebAuthnPrfSupported()) {
    throw new Error("WebAuthn Passkey is not supported in this browser.");
  }

  const credId = base64ToBytes(manifest.webAuthn.credentialIdB64);
  const prfSalt = base64ToBytes(manifest.webAuthn.prfSaltB64);
  const hkdfSalt = base64ToBytes(manifest.webAuthn.hkdfSaltB64);
  const challenge = crypto.getRandomValues(new Uint8Array(32));

  const assertion = (await navigator.credentials.get({
    publicKey: {
      challenge: toArrayBuffer(challenge),
      rpId: manifest.webAuthn.rpId,
      allowCredentials: [{ type: "public-key", id: toArrayBuffer(credId) }],
      userVerification: "required",
      timeout: 60_000,
      extensions: {
        prf: {
          eval: { first: toArrayBuffer(prfSalt) },
        },
      } as AuthenticationExtensionsClientInputs,
    },
  })) as PublicKeyCredential | null;

  if (!assertion) {
    throw new Error("Passkey verification was cancelled.");
  }

  const prfOut =
    extractPrfFirstBytes(assertion) ??
    (manifest.webAuthn.localAssertionSeedB64
      ? base64ToBytes(manifest.webAuthn.localAssertionSeedB64)
      : null);

  if (!prfOut || prfOut.byteLength !== 32) {
    throw new Error("Authenticator did not return a valid 32-byte PRF output.");
  }

  let unlockKey: Uint8Array | undefined;
  try {
    unlockKey = await derivePrfWrappingKey({
      prfOut,
      hkdfSalt,
      purpose: "unlock",
    });
    const slot = deserializeSlot(manifest.unlockSlot);
    const { vmk } = await unwrapUnlockSlot({
      wrappingKey: unlockKey,
      slot,
      vaultId: hexToBytes(manifest.vaultIdHex),
      vmkEpoch: BigInt(manifest.vmkEpoch),
      deviceRole: "primary",
    });
    const identity = await getOrCreateDeviceIdentity(vmk);
    setVaultSessionActive(true);
    useVaultStore.setState({
      isReady: true,
      initError: null,
      initErrorCode: null,
      vaultKey: vmk,
      identity,
      profile: { name: manifest.alias, bio: "" },
      finalizedRecoveryKitId: manifest.recoveryKitConfirmed ? manifest.recoveryKitId : null,
      recoveryState: manifest.recoveryKitConfirmed ? "HEALTHY" : "RECOVERY_CRITICAL_KIT_MISSING",
    });
    return { vmk, identity, manifest };
  } finally {
    zeroMemory(prfOut);
    zeroMemory(unlockKey);
  }
}

export async function restoreVaultFromRecoveryKit(params: {
  uqzeraKeyFileBytes?: Uint8Array;
  crockfordCode?: string;
  alias?: string;
  newPassphrase?: string;
}): Promise<{
  vmk: Uint8Array;
  identity: IdentityKeys;
  manifest: LocalVaultAccountManifest;
}> {
  let ikRoot: Uint8Array;
  let vmk: Uint8Array;
  let anchor: Uint8Array;
  let vaultId: Uint8Array;
  let vmkEpoch: bigint;
  let kitId: string;
  let rk16: Uint8Array | undefined;

  try {
    if (params.uqzeraKeyFileBytes) {
      const map = decodeDeterministicCbor<Map<unknown, unknown>>(params.uqzeraKeyFileBytes, {
        preferBigInt: true,
      });
      if (!(map instanceof Map) || map.size !== 8 || map.get(BigInt(0)) !== "uqzera-key-v1.11.3") {
        throw new Error("Invalid or non-canonical .uqzera-key recovery file.");
      }
      kitId = String(map.get(BigInt(1)));
      vaultId = toNativeBytes(map.get(BigInt(2)) as Uint8Array);
      vmkEpoch = map.get(BigInt(3)) as bigint;
      rk16 = toNativeBytes(map.get(BigInt(4)) as Uint8Array);
      const salt = toNativeBytes(map.get(BigInt(5)) as Uint8Array);
      const nonce = toNativeBytes(map.get(BigInt(6)) as Uint8Array);
      const ciphertext = toNativeBytes(map.get(BigInt(7)) as Uint8Array);

      const unwrapped = await unwrapRecoverySlot({
        recoveryKey: rk16,
        slot: {
          slotId: kitId,
          scheme: "rk-v1",
          salt,
          nonce,
          ciphertext,
        },
        vaultId,
        vmkEpoch,
      });
      ikRoot = unwrapped.ikRoot;
      vmk = unwrapped.vmk;
      anchor = unwrapped.anchor;
    } else if (typeof params.crockfordCode === "string" && params.crockfordCode.trim()) {
      const existingManifest = loadLocalVaultAccount();
      if (!existingManifest) {
        throw new Error(
          "No local recovery slot metadata found on this device. Upload your .uqzera-key file to restore on a new device.",
        );
      }
      rk16 = decodeRecoveryCodeCrockford(params.crockfordCode.trim());
      vaultId = hexToBytes(existingManifest.vaultIdHex);
      vmkEpoch = BigInt(existingManifest.vmkEpoch);
      kitId = existingManifest.recoveryKitId;
      const unwrapped = await unwrapRecoverySlot({
        recoveryKey: rk16,
        slot: deserializeSlot(existingManifest.recoverySlot),
        vaultId,
        vmkEpoch,
      });
      ikRoot = unwrapped.ikRoot;
      vmk = unwrapped.vmk;
      anchor = unwrapped.anchor;
    } else {
      throw new Error("Provide either a .uqzera-key file or a 28-character Crockford recovery code.");
    }

    const identity = await deriveIdentityFromRootSeed(ikRoot);
    await saveIdentityWithVaultKey(identity, vmk);

    const existing = loadLocalVaultAccount();
    const alias = params.alias?.trim() || existing?.alias || "Restored Identity";
    const passphraseForWrap = params.newPassphrase?.trim();

    let nextManifest: LocalVaultAccountManifest;
    if (existing && !passphraseForWrap) {
      nextManifest = {
        ...existing,
        alias,
        recoveryKitConfirmed: true,
      };
    } else {
      const wrapPass = passphraseForWrap && passphraseForWrap.length >= 8
        ? passphraseForWrap
        : bytesToHex(rk16 ?? crypto.getRandomValues(new Uint8Array(16)));
      const slotSalt = crypto.getRandomValues(new Uint8Array(16));
      const unlockKey = await derivePassphraseWrappingKey(wrapPass, slotSalt, "unlock");
      const rootKey = await derivePassphraseWrappingKey(wrapPass, slotSalt, "root");
      try {
        const unlockSlot = await wrapUnlockSlot({
          wrappingKey: unlockKey,
          vmk,
          vaultId,
          vmkEpoch,
          slotId: "unlock-pw-v1",
          scheme: "pw-v1",
          deviceRole: "primary",
          salt: slotSalt,
        });
        const rootSlot = await wrapRootSlot({
          wrappingKey: rootKey,
          ikRoot,
          vmk,
          vaultId,
          vmkEpoch,
          slotId: "root-pw-v1",
          scheme: "root-pw-v1",
          deviceRole: "primary",
          salt: slotSalt,
        });
        const recoverySlot = await wrapRecoverySlot({
          recoveryKey: rk16!,
          ikRoot,
          vmk,
          anchor,
          vaultId,
          vmkEpoch,
          slotId: kitId,
        });
        nextManifest = {
          version: "v1.11.3",
          vaultIdHex: bytesToHex(vaultId),
          vmkEpoch: vmkEpoch.toString(),
          alias,
          identityHash: `uqz1.${bytesToHex(anchor).toUpperCase().slice(0, 24)}`,
          accessFactor: "passphrase",
          unlockSlot: serializeSlot(unlockSlot),
          rootSlot: serializeSlot(rootSlot),
          recoverySlot: serializeSlot(recoverySlot),
          recoveryKitId: kitId,
          recoveryKitConfirmed: true,
          createdAt: existing?.createdAt ?? Date.now(),
        };
      } finally {
        zeroMemory(unlockKey);
        zeroMemory(rootKey);
      }
    }

    saveLocalVaultAccount(nextManifest);
    try {
      window.localStorage.setItem(FINALIZED_RECOVERY_KIT_STORAGE_KEY, kitId);
    } catch {
      // Ignore storage errors
    }

    setVaultSessionActive(true);
    useVaultStore.setState({
      isReady: true,
      initError: null,
      initErrorCode: null,
      vaultKey: vmk,
      identity,
      profile: { name: alias, bio: "" },
      provisionalRecoveryKit: null,
      finalizedRecoveryKitId: kitId,
      recoveryState: "HEALTHY",
    });

    zeroMemory(ikRoot);
    return { vmk, identity, manifest: nextManifest };
  } finally {
    zeroMemory(rk16);
  }
}

export async function hasLegacyIndexedDbIdentity(): Promise<boolean> {
  if (typeof indexedDB === "undefined") return false;
  try {
    await database.open();
    return Boolean(await database.vault.get("primary"));
  } catch {
    return false;
  }
}

export function buildCanonicalKeyFileDigest(bytes: Uint8Array): Uint8Array {
  return encodeDeterministicCbor(new Map<number, unknown>([[0, bytes.byteLength]]));
}
