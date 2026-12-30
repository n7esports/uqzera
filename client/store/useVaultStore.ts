"use client";

import { create } from "zustand";
import {
  decryptVaultPayload,
  encryptVaultPayload,
  initCrypto,
  type IdentityKeys,
} from "../lib/crypto";
import {
  clearDEKMemory,
  findEncryptedRowsByScope,
  getOrCreateSeamlessDEK,
  storeEncryptedRow,
} from "../lib/dek";
import {
  assertVaultOperationPermitted,
  evaluateVaultRecoveryState,
  finalizeRecoveryKit,
  getOrCreateDeviceIdentity,
  prepareRecoveryKit,
  readProvisionalRecoveryKitStaging,
  registerVaultWipeCleanup,
  saveIdentityWithVaultKey,
  VaultCorruptionError,
  VaultKeyMismatchError,
  VaultStoragePermissionError,
  wipeVaultDatabase,
  type PreparedRecoveryKit,
  type VaultRecoveryLifecycleState,
} from "../lib/vault";
import {
  validateVaultProfile,
  type VaultProfile,
} from "../lib/onboarding";
import {
  evaluateCheckpointWitnessProof,
  type EquivocationEvidence,
  type SignedTreeHead,
  type WitnessCheckpointEvaluation,
  type WitnessEvaluationStatus,
} from "../lib/witness";

const PROFILE_TABLE = "vaultProfile";
const PROFILE_ID = "primary";
export const FINALIZED_RECOVERY_KIT_STORAGE_KEY = "uqzera.vault.finalized_rk_id";

export type VaultInitErrorCode =
  | "key_mismatch"
  | "storage_permission"
  | "unknown";

interface VaultState {
  isReady: boolean;
  initError: string | null;
  initErrorCode: VaultInitErrorCode | null;
  vaultKey: Uint8Array | null;
  identity: IdentityKeys | null;
  profile: VaultProfile | null;
  deviceEpoch: bigint;
  staleDeviceRekeyRequired: boolean;
  witnessStatus: WitnessEvaluationStatus | null;
  witnessErrorCode: WitnessCheckpointEvaluation["errorCode"];
  witnessWarning: string | null;
  trustedWitnessSth: SignedTreeHead | null;
  witnessEquivocationEvidence: EquivocationEvidence | null;
  recoveryState: VaultRecoveryLifecycleState;
  provisionalRecoveryKit: PreparedRecoveryKit | null;
  finalizedRecoveryKitId: string | null;
  initializeVault: () => Promise<void>;
  resetLocalIdentity: (_options?: { allowWhenRecoveryBlocked?: boolean }) => Promise<void>;
  setProfile: (_profile: VaultProfile) => Promise<void>;
  clearMemoryKeys: () => void;
  exportIdentity: () => Promise<string>;
  importIdentity: (_json: string) => Promise<void>;
  markStaleDeviceQuarantined: (_stale: boolean) => void;
  reconcileStaleDeviceRekey: (_params: {
    fetchPending: () => Promise<Array<{ id: string; targetEpoch: string; opaquePackage: string }>>;
    applyRekeyPackage: (_pkg: { id: string; targetEpoch: bigint; opaquePackage: string }) => Promise<void>;
    ackEpoch: (_epoch: bigint) => Promise<void>;
  }) => Promise<{ newEpoch: bigint; appliedCount: number }>;
  verifyCheckpointWithWitness: (_params: {
    checkpointBytes: Uint8Array;
    pinnedWitnessPub: Uint8Array;
    sth: SignedTreeHead;
    leafIndex?: bigint | number | null;
    inclusionProof?: Uint8Array[] | null;
    consistencyProof?: Uint8Array[] | null;
  }) => Promise<WitnessCheckpointEvaluation>;
  setRecoveryLifecycleState: (_state: VaultRecoveryLifecycleState) => void;
  prepareVaultRecoveryKit: () => Promise<PreparedRecoveryKit>;
  finalizeVaultRecoveryKit: (_params: {
    uqzeraKeyFileBytes?: Uint8Array;
    crockfordCode?: string;
  }) => Promise<{ finalizedKitId: string; verifiedMethod: "file" | "crockford" }>;
  rotateRootIdentityGuard: () => void;
}

let keyGeneration = 0;
const memoryKeyCleanups = new Set<() => void>();

function zeroIdentity(identity: IdentityKeys | null | undefined): void {
  if (!identity) return;
  identity.signingPrivateKey.fill(0);
  identity.encryptionPrivateKey.fill(0);
  identity.signingPublicKey.fill(0);
  identity.encryptionPublicKey.fill(0);
}

function clearKeys(state: Pick<VaultState, "vaultKey" | "identity">): void {
  state.vaultKey?.fill(0);
  zeroIdentity(state.identity);
  clearDEKMemory();
  for (const cleanup of memoryKeyCleanups) {
    try {
      cleanup();
    } catch {
      // Never let a throwing subscriber block remaining key cleanups.
    }
  }
}

export function registerMemoryKeyCleanup(cleanup: () => void): () => void {
  memoryKeyCleanups.add(cleanup);
  return () => memoryKeyCleanups.delete(cleanup);
}

function serializeIdentity(
  identity: IdentityKeys,
  crypto: Awaited<ReturnType<typeof initCrypto>>,
): Uint8Array {
  const keys = [
    identity.signingPublicKey,
    identity.signingPrivateKey,
    identity.encryptionPublicKey,
    identity.encryptionPrivateKey,
  ];
  const expectedLengths = [
    crypto.crypto_sign_PUBLICKEYBYTES,
    crypto.crypto_sign_SECRETKEYBYTES,
    crypto.crypto_box_PUBLICKEYBYTES,
    crypto.crypto_box_SECRETKEYBYTES,
  ];
  if (keys.some((key, index) => key.length !== expectedLengths[index])) {
    throw new Error("Identity key material has an invalid length.");
  }

  const plaintext = new Uint8Array(
    expectedLengths.reduce((total, length) => total + length, 0),
  );
  let offset = 0;
  for (const key of keys) {
    plaintext.set(key, offset);
    offset += key.length;
  }
  return plaintext;
}

function decodeIdentity(
  plaintext: Uint8Array,
  crypto: Awaited<ReturnType<typeof initCrypto>>,
): IdentityKeys {
  const lengths = [
    crypto.crypto_sign_PUBLICKEYBYTES,
    crypto.crypto_sign_SECRETKEYBYTES,
    crypto.crypto_box_PUBLICKEYBYTES,
    crypto.crypto_box_SECRETKEYBYTES,
  ];
  if (plaintext.length !== lengths.reduce((total, length) => total + length, 0)) {
    throw new Error("The device store contains invalid identity data.");
  }

  let offset = 0;
  const keys = lengths.map((length) => {
    const key = plaintext.slice(offset, offset + length);
    offset += length;
    return key;
  });
  return {
    signingPublicKey: keys[0],
    signingPrivateKey: keys[1],
    encryptionPublicKey: keys[2],
    encryptionPrivateKey: keys[3],
  };
}

async function readProfile(dek: Uint8Array): Promise<VaultProfile | null> {
  const rows = await findEncryptedRowsByScope(
    dek,
    PROFILE_TABLE,
    "owner",
    "self",
  );
  if (rows.length === 0) return null;
  try {
    const profile: unknown = JSON.parse(new TextDecoder().decode(rows[0].plaintext));
    if (
      typeof profile !== "object" ||
      profile === null ||
      !("name" in profile) ||
      typeof profile.name !== "string" ||
      !("bio" in profile) ||
      typeof profile.bio !== "string"
    ) {
      throw new Error("The local device profile is invalid.");
    }
    return { name: profile.name, bio: profile.bio };
  } finally {
    rows.forEach((row) => row.plaintext.fill(0));
  }
}

async function persistProfile(dek: Uint8Array, profile: VaultProfile): Promise<void> {
  const validationError = validateVaultProfile(profile);
  if (validationError) throw new Error(validationError);
  const plaintext = new TextEncoder().encode(JSON.stringify({
    name: profile.name.trim(),
    bio: profile.bio,
  }));
  try {
    await storeEncryptedRow(
      dek,
      PROFILE_TABLE,
      PROFILE_ID,
      "owner",
      "self",
      plaintext,
    );
  } finally {
    plaintext.fill(0);
  }
}

let initializePromise: Promise<void> | null = null;

export const useVaultStore = create<VaultState>((set, get) => ({
  isReady: false,
  initError: null,
  initErrorCode: null,
  vaultKey: null,
  identity: null,
  profile: null,
  deviceEpoch: BigInt(1),
  staleDeviceRekeyRequired: false,
  witnessStatus: null,
  witnessErrorCode: null,
  witnessWarning: null,
  trustedWitnessSth: null,
  witnessEquivocationEvidence: null,
  recoveryState: "HEALTHY",
  provisionalRecoveryKit: null,
  finalizedRecoveryKitId: null,
  initializeVault: async () => {
    if (typeof window === "undefined") return;
    // C-15: Never initialize an empty vault or silently overwrite encrypted OPFS/IndexedDB data
    // while locked in RECOVERY_UNRECOVERABLE_KEY_LOSS.
    if (get().recoveryState === "RECOVERY_UNRECOVERABLE_KEY_LOSS") {
      assertVaultOperationPermitted("RECOVERY_UNRECOVERABLE_KEY_LOSS", "silent_wipe");
      return;
    }
    if (get().isReady && get().identity && get().vaultKey) return;
    if (initializePromise) return initializePromise;

    const request = ++keyGeneration;
    initializePromise = (async () => {
      try {
        const dek = await getOrCreateSeamlessDEK();
        let identity: IdentityKeys;
        let profile: VaultProfile | null = null;
        try {
          identity = await getOrCreateDeviceIdentity(dek);
          try {
            profile = await readProfile(dek);
          } catch {
            profile = null;
          }
        } catch (error) {
          dek.fill(0);
          throw error;
        }
        if (request !== keyGeneration) {
          dek.fill(0);
          zeroIdentity(identity);
          return;
        }
        const previous = get();
        if (previous.vaultKey && previous.vaultKey !== dek) {
          previous.vaultKey.fill(0);
        }
        if (previous.identity && previous.identity !== identity) {
          zeroIdentity(previous.identity);
        }

        let storedFinalizedKitId: string | null = null;
        try {
          storedFinalizedKitId = window.localStorage.getItem(FINALIZED_RECOVERY_KIT_STORAGE_KEY);
        } catch {
          storedFinalizedKitId = null;
        }
        const stagedProvisional = readProvisionalRecoveryKitStaging();
        const nextRecoveryState: VaultRecoveryLifecycleState = stagedProvisional
          ? evaluateVaultRecoveryState({
              hasPersistedVaultData: true,
              hasValidUnlockOrRootFactor: true,
              hasFinalizedRecoverySlot: Boolean(storedFinalizedKitId),
              hasUnfinalizedProvisionalKit: true,
            })
          : previous.recoveryState === "RECOVERY_CRITICAL_KIT_MISSING" && !storedFinalizedKitId
            ? "RECOVERY_CRITICAL_KIT_MISSING"
            : "HEALTHY";

        set({
          isReady: true,
          initError: null,
          initErrorCode: null,
          vaultKey: dek,
          identity,
          profile,
          finalizedRecoveryKitId: storedFinalizedKitId ?? previous.finalizedRecoveryKitId,
          recoveryState: nextRecoveryState,
        });
      } catch (error) {
        if (request === keyGeneration) {
          const isMismatch =
            error instanceof VaultKeyMismatchError ||
            error instanceof VaultCorruptionError ||
            (error instanceof Error &&
              /wrong secret key|ciphertext|invalid identity|could not be decrypted/i.test(
                error.message,
              ));
          const isPermission = error instanceof VaultStoragePermissionError;
          const initErrorCode: VaultInitErrorCode = isMismatch
            ? "key_mismatch"
            : isPermission
              ? "storage_permission"
              : "unknown";
          const friendlyMessage = isMismatch
            ? "Your saved local identity was encrypted with an older or mismatched device key. Reset your local identity to generate a fresh Share ID on this device."
            : error instanceof Error
              ? error.message
              : "Could not initialize local device keys.";
          set({
            isReady: false,
            initError: friendlyMessage,
            initErrorCode,
          });
        }
        throw error;
      } finally {
        initializePromise = null;
      }
    })();

    return initializePromise;
  },
  resetLocalIdentity: async (options) => {
    if (typeof window === "undefined") return;
    const currentRecoveryState = get().recoveryState;
    if (!options?.allowWhenRecoveryBlocked) {
      if (currentRecoveryState === "RECOVERY_UNRECOVERABLE_KEY_LOSS") {
        assertVaultOperationPermitted(currentRecoveryState, "silent_wipe");
      }
      if (currentRecoveryState === "RECOVERY_CRITICAL_KIT_MISSING") {
        assertVaultOperationPermitted(currentRecoveryState, "destructive_action");
      }
    }
    try {
      const sqliteStore = await import("../lib/sqliteStore");
      await sqliteStore.clearStore();
    } catch {
      // Ignore if SQLite store was not yet initialized.
    }
    try {
      const sqliteStore = await import("../lib/sqliteStore");
      await sqliteStore.clearStore();
    } catch {
      // Ignore if SQLite store was not yet initialized.
    }
    try {
      await wipeVaultDatabase();
    } catch {
      // Proceed even if an older store was already missing.
    }
    try {
      window.localStorage.removeItem("uqzera.accepted-peers.v1");
      window.localStorage.removeItem("uqzera.pending-requests.v1");
      window.localStorage.removeItem("uqzera.safety-fingerprints.v1");
      window.localStorage.removeItem("uqzera.vault.provisional_rk");
      window.localStorage.removeItem(FINALIZED_RECOVERY_KIT_STORAGE_KEY);
    } catch {
      // Ignore storage cleanup errors.
    }
    set({
      isReady: false,
      initError: null,
      initErrorCode: null,
      vaultKey: null,
      identity: null,
      profile: null,
      recoveryState: "HEALTHY",
      provisionalRecoveryKit: null,
      finalizedRecoveryKitId: null,
    });
    await get().initializeVault();
  },
  setProfile: async (profile) => {
    const { vaultKey } = get();
    if (!vaultKey) throw new Error("Device keys are still loading.");
    const request = keyGeneration;
    const keyCopy = vaultKey.slice();
    try {
      await persistProfile(keyCopy, profile);
    } finally {
      keyCopy.fill(0);
    }
    if (request !== keyGeneration || !get().vaultKey) return;
    set({ profile: { name: profile.name.trim(), bio: profile.bio } });
  },
  clearMemoryKeys: () => {
    // Flush any debounced SQLite write and clear in-memory DB before keys are cleared.
    void import("../lib/sqliteStore")
      .then((store) => store.closeSqliteStore())
      .catch(() => {});
    keyGeneration += 1;
    clearKeys(get());
    set({
      isReady: false,
      initError: null,
      initErrorCode: null,
      vaultKey: null,
      identity: null,
      profile: null,
    });
  },
  exportIdentity: async () => {
    const { vaultKey, identity } = get();
    if (!vaultKey || !identity) throw new Error("Device keys are still loading.");
    const request = keyGeneration;
    const keyCopy = vaultKey.slice();
    let plaintext: Uint8Array | undefined;
    try {
      const sodium = await initCrypto();
      if (request !== keyGeneration || !get().identity) {
        throw new Error("Device keys were reset during identity export.");
      }
      plaintext = serializeIdentity(get().identity!, sodium);
      const encrypted = await encryptVaultPayload(plaintext, keyCopy);
      const exportData = {
        version: 1,
        exportedAt: new Date().toISOString(),
        identity: {
          nonce: Array.from(encrypted.nonce),
          ciphertext: Array.from(encrypted.ciphertext),
        },
      };
      return JSON.stringify(exportData, null, 2);
    } finally {
      plaintext?.fill(0);
      keyCopy.fill(0);
    }
  },
  importIdentity: async (json: string) => {
    const { vaultKey } = get();
    if (!vaultKey) throw new Error("Device keys are still loading.");
    let data: { version: number; identity: { nonce: number[]; ciphertext: number[] } };
    try {
      data = JSON.parse(json);
    } catch {
      throw new Error("Invalid identity file format.");
    }
    if (
      !data ||
      data.version !== 1 ||
      !data.identity ||
      !Array.isArray(data.identity.nonce) ||
      !Array.isArray(data.identity.ciphertext)
    ) {
      throw new Error("Unsupported identity file version.");
    }
    const request = keyGeneration;
    const keyCopy = vaultKey.slice();
    const nonce = new Uint8Array(data.identity.nonce);
    const ciphertext = new Uint8Array(data.identity.ciphertext);
    let plaintext: Uint8Array | undefined;
    try {
      const sodium = await initCrypto();
      plaintext = await decryptVaultPayload(ciphertext, nonce, keyCopy);
      const identity = decodeIdentity(plaintext, sodium);
      if (request !== keyGeneration || !get().vaultKey) {
        zeroIdentity(identity);
        throw new Error("Device keys were reset during identity import.");
      }
      await saveIdentityWithVaultKey(identity, keyCopy);
      if (request !== keyGeneration || !get().vaultKey) {
        zeroIdentity(identity);
        throw new Error("Device keys were reset during identity import.");
      }
      const previousIdentity = get().identity;
      if (previousIdentity && previousIdentity !== identity) {
        zeroIdentity(previousIdentity);
      }
      set({ identity, isReady: true });
    } finally {
      plaintext?.fill(0);
      keyCopy.fill(0);
    }
  },
  markStaleDeviceQuarantined: (stale: boolean) => {
    set({ staleDeviceRekeyRequired: stale });
  },
  reconcileStaleDeviceRekey: async ({ fetchPending, applyRekeyPackage, ackEpoch }) => {
    set({ staleDeviceRekeyRequired: true });
    const pending = await fetchPending();
    let maxEpoch = get().deviceEpoch;
    let appliedCount = 0;

    const sorted = [...pending].sort((a, b) => {
      const ea = BigInt(a.targetEpoch);
      const eb = BigInt(b.targetEpoch);
      return ea < eb ? -1 : ea > eb ? 1 : 0;
    });

    for (const pkg of sorted) {
      const targetEpoch = BigInt(pkg.targetEpoch);
      if (targetEpoch <= maxEpoch) continue;
      await applyRekeyPackage({
        id: pkg.id,
        targetEpoch,
        opaquePackage: pkg.opaquePackage,
      });
      maxEpoch = targetEpoch;
      appliedCount += 1;
    }

    if (appliedCount > 0) {
      await ackEpoch(maxEpoch);
    }

    set({
      deviceEpoch: maxEpoch,
      staleDeviceRekeyRequired: false,
    });
    return { newEpoch: maxEpoch, appliedCount };
  },
  verifyCheckpointWithWitness: async (params) => {
    const priorTrustedSth = get().trustedWitnessSth;
    const evaluation = await evaluateCheckpointWitnessProof({
      ...params,
      priorTrustedSth,
    });
    set({
      witnessStatus: evaluation.status,
      witnessErrorCode: evaluation.errorCode,
      witnessWarning: evaluation.warning,
      trustedWitnessSth: evaluation.trustedSth,
      witnessEquivocationEvidence: evaluation.equivocationEvidence,
    });
    return evaluation;
  },
  setRecoveryLifecycleState: (state) => {
    set({ recoveryState: state });
  },
  prepareVaultRecoveryKit: async () => {
    const { vaultKey, identity, deviceEpoch } = get();
    if (!vaultKey || !identity) {
      throw new Error("Vault keys must be initialized before generating a Recovery Kit.");
    }
    // Derive deterministic 16B vaultId and 32B anchor from identity public keys
    const pubConcat = new Uint8Array(64);
    pubConcat.set(identity.signingPublicKey.subarray(0, 32), 0);
    pubConcat.set(identity.encryptionPublicKey.subarray(0, 32), 32);
    const anchorBuf = await crypto.subtle.digest("SHA-256", pubConcat.buffer);
    const anchor = new Uint8Array(anchorBuf);
    const vaultId = anchor.subarray(0, 16);

    const prepared = await prepareRecoveryKit({
      vaultId,
      vmkEpoch: deviceEpoch > BigInt(0) ? deviceEpoch : BigInt(1),
      ikRoot: identity.signingPrivateKey.subarray(0, 32),
      vmk: vaultKey,
      anchor,
    });

    set({
      provisionalRecoveryKit: prepared,
      recoveryState: "RECOVERY_CRITICAL_KIT_MISSING",
    });
    return prepared;
  },
  finalizeVaultRecoveryKit: async ({ uqzeraKeyFileBytes, crockfordCode }) => {
    const explicitStaging = get().provisionalRecoveryKit?.staging ?? readProvisionalRecoveryKitStaging();
    const res = await finalizeRecoveryKit({
      uqzeraKeyFileBytes,
      crockfordCode,
      explicitStaging,
    });
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(FINALIZED_RECOVERY_KIT_STORAGE_KEY, res.finalizedKitId);
      } catch {
        // Best-effort persistence
      }
    }
    set({
      provisionalRecoveryKit: null,
      finalizedRecoveryKitId: res.finalizedKitId,
      recoveryState: "HEALTHY",
    });
    return {
      finalizedKitId: res.finalizedKitId,
      verifiedMethod: res.verifiedMethod,
    };
  },
  rotateRootIdentityGuard: () => {
    assertVaultOperationPermitted(get().recoveryState, "root_rotation");
  },
}));

registerVaultWipeCleanup(() => useVaultStore.getState().clearMemoryKeys());

