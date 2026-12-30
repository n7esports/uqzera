import {
  decodeDeterministicCbor,
  encodeDeterministicCbor,
  toNativeBytes,
} from "./cbor";
import { zeroMemory } from "./crypto";
import {
  database,
  getOrCreateLocalVaultKey,
  registerVaultWipeCleanup,
  type EncryptedValue,
  type EncryptedVaultRowRecord,
} from "./vault";

const DEK_BYTES = 32;
const SCOPE_TAG_INFO = new TextEncoder().encode("uqzera/v1/scope-tags");
const EMPTY_HKDF_SALT = new Uint8Array(32);
const textEncoder = new TextEncoder();

const activeDEKs = new Set<Uint8Array>();

function copyBufferSource(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function trackDEK(dek: Uint8Array): Uint8Array {
  activeDEKs.add(dek);
  return dek;
}

export function clearDEKMemory(): void {
  for (const dek of activeDEKs) zeroMemory(dek);
  activeDEKs.clear();
}

/**
 * Loads or auto-generates the 32-byte device DEK protected by the
 * non-extractable IndexedDB wrapping key, with read migration fallback for
 * legacy `cloak.vault-key.v1` / `cloak-vault-wrapper` records.
 */
export async function getOrCreateSeamlessDEK(): Promise<Uint8Array> {
  const dek = await getOrCreateLocalVaultKey();
  assertDEK(dek);
  return trackDEK(dek);
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function assertDEK(dek: Uint8Array): void {
  if (dek.length !== DEK_BYTES) throw new Error("DEK must be 32 bytes.");
}

function assertScopeParts(...parts: string[]): void {
  if (parts.some((part) => part.length === 0)) {
    throw new Error("Storage table, row, scope, and scope value must be non-empty.");
  }
}

async function importAESKey(
  rawKey: Uint8Array,
  usages: KeyUsage[],
): Promise<CryptoKey> {
  const keyBytes = copyBufferSource(rawKey);
  try {
    return await crypto.subtle.importKey("raw", keyBytes, { name: "AES-GCM" }, false, usages);
  } finally {
    zeroMemory(new Uint8Array(keyBytes));
  }
}

async function encryptWithKey(
  key: CryptoKey,
  plaintext: Uint8Array,
  additionalData: Uint8Array,
): Promise<EncryptedValue> {
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const plaintextCopy = copyBufferSource(plaintext);
  try {
    const ciphertext = await crypto.subtle.encrypt(
      {
        name: "AES-GCM",
        iv: copyBufferSource(nonce),
        additionalData: copyBufferSource(additionalData),
      },
      key,
      plaintextCopy,
    );
    return { nonce, ciphertext: new Uint8Array(ciphertext) };
  } finally {
    zeroMemory(new Uint8Array(plaintextCopy));
  }
}

async function decryptWithKey(
  key: CryptoKey,
  encrypted: EncryptedValue,
  additionalData: Uint8Array,
): Promise<Uint8Array> {
  const plaintext = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: copyBufferSource(encrypted.nonce),
      additionalData: copyBufferSource(additionalData),
    },
    key,
    copyBufferSource(encrypted.ciphertext),
  );
  return new Uint8Array(plaintext);
}

async function deriveScopeTagKey(dek: Uint8Array): Promise<CryptoKey> {
  assertDEK(dek);
  const dekCopy = copyBufferSource(dek);
  let hkdfKey: CryptoKey;
  try {
    hkdfKey = await crypto.subtle.importKey("raw", dekCopy, "HKDF", false, ["deriveKey"]);
  } finally {
    zeroMemory(new Uint8Array(dekCopy));
  }
  return crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: copyBufferSource(EMPTY_HKDF_SALT),
      info: copyBufferSource(SCOPE_TAG_INFO),
    },
    hkdfKey,
    { name: "HMAC", hash: "SHA-256", length: 256 },
    false,
    ["sign"],
  );
}

async function createScopeTag(
  dek: Uint8Array,
  table: string,
  scope: string,
  scopeValue: string,
): Promise<string> {
  assertScopeParts(table, scope, scopeValue);
  const key = await deriveScopeTagKey(dek);
  const message = textEncoder.encode(JSON.stringify([table, scope, scopeValue]));
  const tag = await crypto.subtle.sign("HMAC", key, message);
  return bytesToBase64(new Uint8Array(tag));
}

async function encryptRow(
  dek: Uint8Array,
  table: string,
  rowId: string,
  plaintext: Uint8Array,
): Promise<EncryptedValue> {
  assertDEK(dek);
  assertScopeParts(table, rowId);
  const key = await importAESKey(dek, ["encrypt"]);
  return encryptWithKey(key, plaintext, textEncoder.encode(`${table}/${rowId}`));
}

export async function decryptRow(
  dek: Uint8Array,
  table: string,
  rowId: string,
  encrypted: EncryptedValue,
): Promise<Uint8Array> {
  assertDEK(dek);
  assertScopeParts(table, rowId);
  const key = await importAESKey(dek, ["decrypt"]);
  return decryptWithKey(key, encrypted, textEncoder.encode(`${table}/${rowId}`));
}

export async function storeEncryptedRow(
  dek: Uint8Array,
  table: string,
  rowId: string,
  scope: string,
  scopeValue: string,
  plaintext: Uint8Array,
): Promise<void> {
  const encrypted = await encryptRow(dek, table, rowId, plaintext);
  const scopeTag = await createScopeTag(dek, table, scope, scopeValue);
  const record: EncryptedVaultRowRecord = {
    id: await createScopeTag(dek, table, "row-id", rowId),
    table,
    rowId,
    scopeTag,
    ...encrypted,
  };
  await database.encryptedRows.put(record);
}

export async function findEncryptedRowsByScope(
  dek: Uint8Array,
  table: string,
  scope: string,
  scopeValue: string,
): Promise<Array<{ rowId: string; plaintext: Uint8Array }>> {
  const scopeTag = await createScopeTag(dek, table, scope, scopeValue);
  const records = await database.encryptedRows
    .where("scopeTag")
    .equals(scopeTag)
    .toArray();
  return Promise.all(
    records.map(async (record) => ({
      rowId: record.rowId,
      plaintext: await decryptRow(dek, table, record.rowId, record),
    })),
  );
}

registerVaultWipeCleanup(() => {
  clearDEKMemory();
});

// ============================================================================
// UQZERA VAULT PROTOCOL v1.11.3 Phase 1:
// ManifestWrappingSlots (unlockSlots, rootSlots, recoverySlot)
// ============================================================================

export type UnlockSlotScheme = "prf-v1" | "pw-v1";
export type RootSlotScheme = "root-prf-v1" | "root-pw-v1";
export type RecoverySlotScheme = "rk-v1";
export type DeviceRole = "primary" | "secondary";

export interface WrappedSlotEnvelope<TScheme extends string> {
  slotId: string;
  scheme: TScheme;
  salt: Uint8Array;
  nonce: Uint8Array;
  ciphertext: Uint8Array;
}

export interface ManifestWrappingSlots {
  vaultId: Uint8Array; // 16B UUID
  vmkEpoch: bigint;
  deviceRole: DeviceRole;
  unlockSlots: Array<WrappedSlotEnvelope<UnlockSlotScheme>>;
  rootSlots: Array<WrappedSlotEnvelope<RootSlotScheme>>;
  recoverySlot: WrappedSlotEnvelope<RecoverySlotScheme> | null;
}

export class ManifestSlotError extends Error {
  readonly code:
    | "PRIMARY_ONLY_ROOT_SLOT"
    | "INVALID_SLOT_PAYLOAD"
    | "UNKNOWN_SLOT_FIELDS"
    | "SLOT_DECRYPT_FAILED";
  constructor(
    code:
      | "PRIMARY_ONLY_ROOT_SLOT"
      | "INVALID_SLOT_PAYLOAD"
      | "UNKNOWN_SLOT_FIELDS"
      | "SLOT_DECRYPT_FAILED",
    message: string,
  ) {
    super(message);
    this.name = "ManifestSlotError";
    this.code = code;
  }
}

function buildSlotAad(params: {
  vaultId: Uint8Array;
  vmkEpoch: bigint;
  slotId: string;
  scheme: string;
  deviceRole: DeviceRole;
}): Uint8Array {
  if (params.vaultId.byteLength !== 16) {
    throw new Error("vaultId must be 16 bytes.");
  }
  if (params.vmkEpoch <= BigInt(0)) {
    throw new Error("vmkEpoch must be positive.");
  }
  return encodeDeterministicCbor(
    new Map<number, unknown>([
      [0, "uqzera:v1.11.3:slot-aad"],
      [1, toNativeBytes(params.vaultId)],
      [2, params.vmkEpoch],
      [3, params.slotId],
      [4, params.scheme],
      [5, params.deviceRole],
    ]),
  );
}

/**
 * Wraps strictly the 32-byte VMK into an `unlockSlots` entry (`prf-v1` or `pw-v1`).
 * Never includes `IK_root` or recovery anchor material.
 */
export async function wrapUnlockSlot(params: {
  wrappingKey: Uint8Array;
  vmk: Uint8Array;
  vaultId: Uint8Array;
  vmkEpoch: bigint;
  slotId: string;
  scheme: UnlockSlotScheme;
  deviceRole: DeviceRole;
  salt?: Uint8Array;
}): Promise<WrappedSlotEnvelope<UnlockSlotScheme>> {
  assertDEK(params.wrappingKey);
  if (params.vmk.byteLength !== 32) {
    throw new ManifestSlotError("INVALID_SLOT_PAYLOAD", "Unlock slot VMK must be 32 bytes.");
  }
  const salt = params.salt ? toNativeBytes(params.salt) : crypto.getRandomValues(new Uint8Array(16));
  const aad = buildSlotAad(params);
  // Canonical CBOR map with ONLY key 0 = vmk (strictly VMK-only)
  const cborPlaintext = encodeDeterministicCbor(
    new Map<number, unknown>([[0, toNativeBytes(params.vmk)]]),
  );
  try {
    const aesKey = await importAESKey(params.wrappingKey, ["encrypt"]);
    const encrypted = await encryptWithKey(aesKey, cborPlaintext, aad);
    return {
      slotId: params.slotId,
      scheme: params.scheme,
      salt,
      nonce: encrypted.nonce,
      ciphertext: encrypted.ciphertext,
    };
  } finally {
    zeroMemory(cborPlaintext);
  }
}

export async function unwrapUnlockSlot(params: {
  wrappingKey: Uint8Array;
  slot: WrappedSlotEnvelope<UnlockSlotScheme>;
  vaultId: Uint8Array;
  vmkEpoch: bigint;
  deviceRole: DeviceRole;
}): Promise<{ vmk: Uint8Array }> {
  assertDEK(params.wrappingKey);
  const aad = buildSlotAad({
    vaultId: params.vaultId,
    vmkEpoch: params.vmkEpoch,
    slotId: params.slot.slotId,
    scheme: params.slot.scheme,
    deviceRole: params.deviceRole,
  });
  let decrypted: Uint8Array | undefined;
  try {
    const aesKey = await importAESKey(params.wrappingKey, ["decrypt"]);
    try {
      decrypted = await decryptWithKey(aesKey, params.slot, aad);
    } catch {
      throw new ManifestSlotError("SLOT_DECRYPT_FAILED", "Unlock slot AEAD decryption failed.");
    }
    const map = decodeDeterministicCbor<Map<unknown, unknown>>(decrypted);
    if (!(map instanceof Map) || map.size !== 1 || !map.has(0)) {
      throw new ManifestSlotError(
        "UNKNOWN_SLOT_FIELDS",
        "Unlock slot contains unexpected or root key fields; strictly VMK-only allowed.",
      );
    }
    const vmk = map.get(0);
    if (!(vmk instanceof Uint8Array) || vmk.byteLength !== 32) {
      throw new ManifestSlotError("INVALID_SLOT_PAYLOAD", "Unwrapped VMK must be 32 bytes.");
    }
    return { vmk: trackDEK(new Uint8Array(vmk)) };
  } finally {
    zeroMemory(decrypted);
  }
}

/**
 * Wraps `IK_root` (32B/64B) + `VMK` (32B) into a Primary-only `rootSlots` entry
 * (`root-prf-v1` or `root-pw-v1`). Rejects non-primary `deviceRole`.
 */
export async function wrapRootSlot(params: {
  wrappingKey: Uint8Array;
  ikRoot: Uint8Array;
  vmk: Uint8Array;
  vaultId: Uint8Array;
  vmkEpoch: bigint;
  slotId: string;
  scheme: RootSlotScheme;
  deviceRole: DeviceRole;
  salt?: Uint8Array;
}): Promise<WrappedSlotEnvelope<RootSlotScheme>> {
  if (params.deviceRole !== "primary") {
    throw new ManifestSlotError(
      "PRIMARY_ONLY_ROOT_SLOT",
      "rootSlots (root-prf-v1 / root-pw-v1) are permitted strictly on primary devices.",
    );
  }
  assertDEK(params.wrappingKey);
  if (
    (params.ikRoot.byteLength !== 32 && params.ikRoot.byteLength !== 64) ||
    params.vmk.byteLength !== 32
  ) {
    throw new ManifestSlotError("INVALID_SLOT_PAYLOAD", "Invalid ikRoot or VMK byte length for root slot.");
  }
  const salt = params.salt ? toNativeBytes(params.salt) : crypto.getRandomValues(new Uint8Array(16));
  const aad = buildSlotAad(params);
  const cborPlaintext = encodeDeterministicCbor(
    new Map<number, unknown>([
      [0, toNativeBytes(params.ikRoot)],
      [1, toNativeBytes(params.vmk)],
    ]),
  );
  try {
    const aesKey = await importAESKey(params.wrappingKey, ["encrypt"]);
    const encrypted = await encryptWithKey(aesKey, cborPlaintext, aad);
    return {
      slotId: params.slotId,
      scheme: params.scheme,
      salt,
      nonce: encrypted.nonce,
      ciphertext: encrypted.ciphertext,
    };
  } finally {
    zeroMemory(cborPlaintext);
  }
}

export async function unwrapRootSlot(params: {
  wrappingKey: Uint8Array;
  slot: WrappedSlotEnvelope<RootSlotScheme>;
  vaultId: Uint8Array;
  vmkEpoch: bigint;
  deviceRole: DeviceRole;
}): Promise<{ ikRoot: Uint8Array; vmk: Uint8Array }> {
  if (params.deviceRole !== "primary") {
    throw new ManifestSlotError(
      "PRIMARY_ONLY_ROOT_SLOT",
      "Secondary devices are forbidden from unwrapping or holding rootSlots.",
    );
  }
  assertDEK(params.wrappingKey);
  const aad = buildSlotAad({
    vaultId: params.vaultId,
    vmkEpoch: params.vmkEpoch,
    slotId: params.slot.slotId,
    scheme: params.slot.scheme,
    deviceRole: params.deviceRole,
  });
  let decrypted: Uint8Array | undefined;
  try {
    const aesKey = await importAESKey(params.wrappingKey, ["decrypt"]);
    try {
      decrypted = await decryptWithKey(aesKey, params.slot, aad);
    } catch {
      throw new ManifestSlotError("SLOT_DECRYPT_FAILED", "Root slot AEAD decryption failed.");
    }
    const map = decodeDeterministicCbor<Map<unknown, unknown>>(decrypted);
    if (!(map instanceof Map) || map.size !== 2 || !map.has(0) || !map.has(1)) {
      throw new ManifestSlotError("UNKNOWN_SLOT_FIELDS", "Root slot CBOR schema mismatch.");
    }
    const ikRoot = map.get(0);
    const vmk = map.get(1);
    if (
      !(ikRoot instanceof Uint8Array) ||
      (ikRoot.byteLength !== 32 && ikRoot.byteLength !== 64) ||
      !(vmk instanceof Uint8Array) ||
      vmk.byteLength !== 32
    ) {
      throw new ManifestSlotError("INVALID_SLOT_PAYLOAD", "Invalid unwrapped root slot key lengths.");
    }
    return {
      ikRoot: trackDEK(new Uint8Array(ikRoot)),
      vmk: trackDEK(new Uint8Array(vmk)),
    };
  } finally {
    zeroMemory(decrypted);
  }
}

async function deriveRecoverySlotKek(
  recoveryKey16Or32B: Uint8Array,
  salt: Uint8Array,
): Promise<Uint8Array> {
  if (recoveryKey16Or32B.byteLength !== 16 && recoveryKey16Or32B.byteLength !== 32) {
    throw new ManifestSlotError("INVALID_SLOT_PAYLOAD", "Recovery key must be 16 or 32 bytes.");
  }
  const ikmBuf = copyBufferSource(recoveryKey16Or32B);
  try {
    const baseKey = await crypto.subtle.importKey("raw", ikmBuf, "HKDF", false, ["deriveBits"]);
    const info = textEncoder.encode("uqzera:v1.11.3:rk-v1");
    const bits = await crypto.subtle.deriveBits(
      {
        name: "HKDF",
        hash: "SHA-256",
        salt: copyBufferSource(salt),
        info: copyBufferSource(info),
      },
      baseKey,
      256,
    );
    return new Uint8Array(bits);
  } finally {
    zeroMemory(new Uint8Array(ikmBuf));
  }
}

/**
 * Wraps `IK_root + VMK + anchor` into the `recoverySlot` (`rk-v1`).
 */
export async function wrapRecoverySlot(params: {
  recoveryKey: Uint8Array; // 16B (128-bit Crockford RK) or 32B
  ikRoot: Uint8Array;
  vmk: Uint8Array;
  anchor: Uint8Array; // 32B state anchor digest
  vaultId: Uint8Array;
  vmkEpoch: bigint;
  slotId?: string;
  salt?: Uint8Array;
}): Promise<WrappedSlotEnvelope<RecoverySlotScheme>> {
  if (
    (params.ikRoot.byteLength !== 32 && params.ikRoot.byteLength !== 64) ||
    params.vmk.byteLength !== 32 ||
    params.anchor.byteLength !== 32
  ) {
    throw new ManifestSlotError("INVALID_SLOT_PAYLOAD", "Invalid ikRoot, VMK, or anchor length for rk-v1 slot.");
  }
  const slotId = params.slotId ?? "rk-primary";
  const salt = params.salt ? toNativeBytes(params.salt) : crypto.getRandomValues(new Uint8Array(16));
  const kek = await deriveRecoverySlotKek(params.recoveryKey, salt);
  const aad = buildSlotAad({
    vaultId: params.vaultId,
    vmkEpoch: params.vmkEpoch,
    slotId,
    scheme: "rk-v1",
    deviceRole: "primary",
  });
  const cborPlaintext = encodeDeterministicCbor(
    new Map<number, unknown>([
      [0, toNativeBytes(params.ikRoot)],
      [1, toNativeBytes(params.vmk)],
      [2, toNativeBytes(params.anchor)],
    ]),
  );
  try {
    const aesKey = await importAESKey(kek, ["encrypt"]);
    const encrypted = await encryptWithKey(aesKey, cborPlaintext, aad);
    return {
      slotId,
      scheme: "rk-v1",
      salt,
      nonce: encrypted.nonce,
      ciphertext: encrypted.ciphertext,
    };
  } finally {
    zeroMemory(kek);
    zeroMemory(cborPlaintext);
  }
}

export async function unwrapRecoverySlot(params: {
  recoveryKey: Uint8Array;
  slot: WrappedSlotEnvelope<RecoverySlotScheme>;
  vaultId: Uint8Array;
  vmkEpoch: bigint;
}): Promise<{ ikRoot: Uint8Array; vmk: Uint8Array; anchor: Uint8Array }> {
  const kek = await deriveRecoverySlotKek(params.recoveryKey, params.slot.salt);
  const aad = buildSlotAad({
    vaultId: params.vaultId,
    vmkEpoch: params.vmkEpoch,
    slotId: params.slot.slotId,
    scheme: params.slot.scheme,
    deviceRole: "primary",
  });
  let decrypted: Uint8Array | undefined;
  try {
    const aesKey = await importAESKey(kek, ["decrypt"]);
    try {
      decrypted = await decryptWithKey(aesKey, params.slot, aad);
    } catch {
      throw new ManifestSlotError("SLOT_DECRYPT_FAILED", "Recovery slot (rk-v1) AEAD decryption failed.");
    }
    const map = decodeDeterministicCbor<Map<unknown, unknown>>(decrypted);
    if (
      !(map instanceof Map) ||
      map.size !== 3 ||
      !map.has(0) ||
      !map.has(1) ||
      !map.has(2)
    ) {
      throw new ManifestSlotError("UNKNOWN_SLOT_FIELDS", "Recovery slot CBOR schema mismatch.");
    }
    const ikRoot = map.get(0);
    const vmk = map.get(1);
    const anchor = map.get(2);
    if (
      !(ikRoot instanceof Uint8Array) ||
      (ikRoot.byteLength !== 32 && ikRoot.byteLength !== 64) ||
      !(vmk instanceof Uint8Array) ||
      vmk.byteLength !== 32 ||
      !(anchor instanceof Uint8Array) ||
      anchor.byteLength !== 32
    ) {
      throw new ManifestSlotError("INVALID_SLOT_PAYLOAD", "Invalid unwrapped rk-v1 key lengths.");
    }
    return {
      ikRoot: trackDEK(new Uint8Array(ikRoot)),
      vmk: trackDEK(new Uint8Array(vmk)),
      anchor: new Uint8Array(anchor),
    };
  } finally {
    zeroMemory(kek);
    zeroMemory(decrypted);
  }
}

export function validateManifestWrappingSlots(manifest: ManifestWrappingSlots): void {
  if (manifest.vaultId.byteLength !== 16) {
    throw new ManifestSlotError("INVALID_SLOT_PAYLOAD", "Manifest vaultId must be 16 bytes.");
  }
  if (manifest.vmkEpoch <= BigInt(0)) {
    throw new ManifestSlotError("INVALID_SLOT_PAYLOAD", "Manifest vmkEpoch must be >= 1.");
  }
  if (manifest.deviceRole === "secondary" && manifest.rootSlots.length > 0) {
    throw new ManifestSlotError(
      "PRIMARY_ONLY_ROOT_SLOT",
      "Secondary device manifest cannot contain rootSlots.",
    );
  }
}

