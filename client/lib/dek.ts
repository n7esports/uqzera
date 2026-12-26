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
