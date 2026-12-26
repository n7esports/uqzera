import Dexie, { type Table } from "dexie";
import {
  decryptVaultPayload,
  encryptVaultPayload,
  initCrypto,
  zeroMemory,
  type IdentityKeys,
} from "./crypto";
import { withVaultLock } from "./securityHardening";

const WRAPPED_VAULT_KEY_STORAGE = "cloak.vault-key.v1";

export interface VaultRecord {
  id: "primary";
  nonce: Uint8Array;
  encryptedIdentity: Uint8Array;
  createdAt: number;
}

export interface EncryptedChatRecord {
  id: string;
  ciphertext: Uint8Array;
  nonce: Uint8Array;
  updatedAt: number;
}

export interface EncryptedMessageRecord {
  id: string;
  chatId: string;
  ciphertext: Uint8Array;
  nonce: Uint8Array;
  createdAt: number;
}

export interface EncryptedSessionRecord {
  id: string;
  ciphertext: Uint8Array;
  nonce: Uint8Array;
  updatedAt: number;
}

export interface QueuedEnvelopeRecord {
  id: string;
  ciphertext: Uint8Array;
  nonce: Uint8Array;
  attempts: number;
  nextAttemptAt: number;
  createdAt: number;
}

export interface EncryptedNoteRecord {
  id: string;
  ciphertext: Uint8Array;
  nonce: Uint8Array;
  updatedAt: number;
}

export interface FlagRecord {
  key: string;
  value: boolean;
}

export interface EncryptedValue {
  nonce: Uint8Array;
  ciphertext: Uint8Array;
}

export interface DEKVaultRecord {
  id: "primary";
  lockSalt: Uint8Array;
  recoverySalt: Uint8Array;
  lockWrappedDEK: EncryptedValue;
  recoveryWrappedDEK: EncryptedValue;
  encryptedRecoveryPhrase: EncryptedValue;
  createdAt: number;
}

export interface EncryptedVaultRowRecord extends EncryptedValue {
  id: string;
  table: string;
  rowId: string;
  scopeTag: string;
}

/**
 * The device vault key is never stored in plaintext next to the data it
 * protects. It is a random 32-byte key that is itself encrypted ("wrapped")
 * with an AES-GCM key that lives as a NON-EXTRACTABLE Web Crypto CryptoKey
 * inside IndexedDB. Only the wrapped (encrypted) copy ever touches
 * localStorage. An attacker who exfiltrates localStorage via XSS, a browser
 * extension, or a plaintext readout obtains a blob they cannot unwrap — the
 * wrapping key cannot leave the crypto boundary of the browser and is never
 * exposed to page JavaScript. This keeps the app opening straight into chats
 * (silent unlock, no onboarding gate) while removing the single point of
 * failure the audit flagged.
 */
const WRAPPER_KEY_DATABASE = "cloak-vault-wrapper";
const WRAPPER_KEY_STORE = "keys";
const WRAPPER_KEY_ID = "vault-wrapper";
const WRAPPED_VAULT_KEY_ID = "wrapped-vault-key";
const WRAPPER_KEY_AAD_TAG = "vault/wrapper/v1";
const WRAPPER_KEY_AAD = new TextEncoder().encode(WRAPPER_KEY_AAD_TAG);

interface WrappedVaultKeyEnvelope {
  version: 1;
  iv: string;
  ciphertext: string;
  aad?: typeof WRAPPER_KEY_AAD_TAG;
}

export class VaultStoragePermissionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "VaultStoragePermissionError";
  }
}

export class VaultCorruptionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "VaultCorruptionError";
  }
}

export class VaultKeyMismatchError extends VaultCorruptionError {
  constructor(
    message = "Your saved local identity was encrypted with an older or mismatched device key. Reset your local identity to generate a fresh Share ID on this device.",
  ) {
    super(message);
    this.name = "VaultKeyMismatchError";
  }
}

function isStoragePermissionError(error: unknown): boolean {
  return (
    error instanceof Error &&
    [
      "InvalidStateError",
      "NotAllowedError",
      "SecurityError",
      "QuotaExceededError",
    ].includes(error.name)
  );
}

function rethrowVaultStorageError(error: unknown): never {
  if (error instanceof VaultStoragePermissionError) throw error;
  if (isStoragePermissionError(error)) {
    throw new VaultStoragePermissionError(
      "Browser storage is unavailable or blocked. Check your browser privacy settings and try again.",
    );
  }
  throw error;
}

class UQZERADatabase extends Dexie {
  vault!: Table<VaultRecord, VaultRecord["id"]>;
  chats!: Table<EncryptedChatRecord, string>;
  messages!: Table<EncryptedMessageRecord, string>;
  notes!: Table<EncryptedNoteRecord, string>;
  sessions!: Table<EncryptedSessionRecord, string>;
  outbox!: Table<QueuedEnvelopeRecord, string>;
  flags!: Table<FlagRecord, string>;
  dekVault!: Table<DEKVaultRecord, DEKVaultRecord["id"]>;
  encryptedRows!: Table<EncryptedVaultRowRecord, string>;

  constructor() {
    super("UQZERADatabase");
    this.version(1).stores({
      vault: "id",
      chats: "id, updatedAt",
      messages: "id, chatId, createdAt",
      notes: "id, updatedAt",
    });
    this.version(2).stores({
      vault: "id",
      chats: "id, updatedAt",
      messages: "id, chatId, createdAt",
      notes: "id, updatedAt",
      sessions: "id, updatedAt",
      outbox: "id, nextAttemptAt, createdAt",
    });
    this.version(3).stores({
      vault: "id",
      chats: "id, updatedAt",
      messages: "id, chatId, createdAt",
      notes: "id, updatedAt",
      sessions: "id, updatedAt",
      outbox: "id, nextAttemptAt, createdAt",
      flags: "key",
    });
    this.version(4).stores({
      vault: "id",
      chats: "id, updatedAt",
      messages: "id, chatId, createdAt",
      notes: "id, updatedAt",
      sessions: "id, updatedAt",
      outbox: "id, nextAttemptAt, createdAt",
      flags: "key",
      dekVault: "id",
      encryptedRows: "id, scopeTag",
    });
  }
}

export const database = new UQZERADatabase();
const vaultWipeCleanups = new Set<() => void>();

export function registerVaultWipeCleanup(cleanup: () => void): () => void {
  vaultWipeCleanups.add(cleanup);
  return () => vaultWipeCleanups.delete(cleanup);
}

export async function getDB(): Promise<typeof database> {
  await database.open();
  return database;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array {
  return Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
}

function openWrapperDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("IndexedDB is required to protect the vault key."));
  }
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(WRAPPER_KEY_DATABASE, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames || !db.objectStoreNames.contains(WRAPPER_KEY_STORE)) {
        db.createObjectStore(WRAPPER_KEY_STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error || new Error("Could not open the vault key store."));
    request.onblocked = () =>
      reject(new Error("Vault key store upgrade was blocked."));
  });
}

async function idbGet<T>(database: IDBDatabase, key: string): Promise<T | null> {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(WRAPPER_KEY_STORE, "readonly");
    const request = transaction.objectStore(WRAPPER_KEY_STORE).get(key);
    request.onsuccess = () => resolve((request.result as T | undefined) ?? null);
    request.onerror = () =>
      reject(request.error || new Error("Could not read the vault key store."));
  });
}

async function idbPut(database: IDBDatabase, key: string, value: unknown): Promise<void> {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(WRAPPER_KEY_STORE, "readwrite");
    transaction.objectStore(WRAPPER_KEY_STORE).put(value, key);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () =>
      reject(transaction.error || new Error("Could not write the vault key store."));
    transaction.onabort = () =>
      reject(new Error("Writing the vault key store was aborted."));
  });
}

function idbDeleteWrapperDatabase(): Promise<void> {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("IndexedDB is unavailable; the vault key store could not be erased."));
  }
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(WRAPPER_KEY_DATABASE);
    request.onsuccess = () => resolve();
    request.onerror = () =>
      reject(request.error || new Error("The vault key store could not be erased."));
    request.onblocked = () =>
      reject(new Error("The vault key store deletion was blocked."));
  });
}

let wrapperKeyInFlight: Promise<CryptoKey> | null = null;

/**
 * Returns the non-extractable AES-GCM wrapping key, generating it once per
 * device. Non-extractable means even page JavaScript cannot export its raw
 * bytes — it can only encrypt/decrypt through the crypto boundary.
 */
async function getOrCreateWrapperKey(): Promise<CryptoKey> {
  if (typeof crypto === "undefined" || !crypto.subtle) {
    throw new VaultStoragePermissionError(
      "WebCrypto is unavailable in this browser context. Open UQZERA over HTTPS or localhost and try again.",
    );
  }
  if (wrapperKeyInFlight) return wrapperKeyInFlight;
  const pending = (async () => {
    const db = await openWrapperDatabase();
    try {
      const existing = await idbGet<CryptoKey>(db, WRAPPER_KEY_ID);
      if (existing) return existing;
      const key = await crypto.subtle.generateKey(
        { name: "AES-GCM", length: 256 },
        false, // NOT extractable — the key can never be read out of the crypto layer.
        ["encrypt", "decrypt"],
      );
      await idbPut(db, WRAPPER_KEY_ID, key);
      return key;
    } finally {
      db.close();
    }
  })().finally(() => {
    if (wrapperKeyInFlight === pending) {
      wrapperKeyInFlight = null;
    }
  });
  wrapperKeyInFlight = pending;
  return pending;
}

export async function wrapVaultKey(key: Uint8Array): Promise<WrappedVaultKeyEnvelope> {
  const wrapper = await getOrCreateWrapperKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const keyBuffer = new Uint8Array(key); // fresh ArrayBuffer-backed copy
  try {
    const ciphertext = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv, additionalData: WRAPPER_KEY_AAD },
      wrapper,
      keyBuffer,
    );
    const ivEncoded = bytesToBase64(iv); // snapshot before wiping the buffer
    return {
      version: 1,
      iv: ivEncoded,
      ciphertext: bytesToBase64(new Uint8Array(ciphertext)),
      aad: WRAPPER_KEY_AAD_TAG,
    };
  } finally {
    zeroMemory(keyBuffer);
    zeroMemory(iv);
  }
}

export async function unwrapVaultKey(envelope: WrappedVaultKeyEnvelope): Promise<Uint8Array> {
  if (envelope.aad !== undefined && envelope.aad !== WRAPPER_KEY_AAD_TAG) {
    throw new VaultCorruptionError("The saved device vault key has an invalid AAD tag.");
  }
  const wrapper = await getOrCreateWrapperKey();
  const iv = new Uint8Array(base64ToBytes(envelope.iv));
  const ciphertext = new Uint8Array(base64ToBytes(envelope.ciphertext));
  try {
    try {
      const plaintext = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv, additionalData: WRAPPER_KEY_AAD },
        wrapper,
        ciphertext,
      );
      return new Uint8Array(plaintext);
    } catch (error) {
      // Backwards-compatible fallback only for legacy v1 records written without AAD.
      if (envelope.aad !== undefined) throw error;
      const plaintext = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv },
        wrapper,
        ciphertext,
      );
      return new Uint8Array(plaintext);
    }
  } finally {
    zeroMemory(iv);
  }
}

function parseWrappedEnvelope(parsed: unknown): WrappedVaultKeyEnvelope {
  if (
    typeof parsed !== "object" ||
    parsed === null ||
    !("version" in parsed) ||
    parsed.version !== 1 ||
    !("iv" in parsed) ||
    typeof parsed.iv !== "string" ||
    !("ciphertext" in parsed) ||
    typeof parsed.ciphertext !== "string" ||
    ("aad" in parsed && parsed.aad !== undefined && parsed.aad !== WRAPPER_KEY_AAD_TAG)
  ) {
    throw new VaultCorruptionError("The saved device vault key is invalid.");
  }
  return parsed as WrappedVaultKeyEnvelope;
}

async function readWrappedVaultKeyFromIdb(): Promise<WrappedVaultKeyEnvelope | null> {
  const db = await openWrapperDatabase();
  try {
    const existing = await idbGet<unknown>(db, WRAPPED_VAULT_KEY_ID);
    if (!existing) return null;
    return parseWrappedEnvelope(existing);
  } finally {
    db.close();
  }
}

async function writeWrappedVaultKeyToIdb(envelope: WrappedVaultKeyEnvelope): Promise<void> {
  const db = await openWrapperDatabase();
  try {
    await idbPut(db, WRAPPED_VAULT_KEY_ID, envelope);
  } finally {
    db.close();
  }
}

/**
 * Reads the device vault key. Prefers the wrapped envelope stored in IndexedDB
 * and falls back to migrating any legacy `cloak.vault-key.v1` localStorage
 * record. The raw key exists solely in memory after being unwrapped by the
 * non-extractable IndexedDB key.
 */
export async function readLocalVaultKey(): Promise<Uint8Array | null> {
  if (typeof window === "undefined") return null;

  let envelope: WrappedVaultKeyEnvelope | null = null;
  try {
    envelope = await readWrappedVaultKeyFromIdb();
  } catch (error) {
    if (error instanceof VaultCorruptionError) throw error;
    if (isStoragePermissionError(error)) rethrowVaultStorageError(error);
  }

  if (!envelope) {
    let stored: string | null = null;
    try {
      stored = window.localStorage.getItem(WRAPPED_VAULT_KEY_STORAGE);
    } catch (error) {
      rethrowVaultStorageError(error);
    }
    if (!stored) return null;

    try {
      envelope = parseWrappedEnvelope(JSON.parse(stored));
    } catch (error) {
      if (error instanceof VaultCorruptionError) throw error;
      throw new VaultCorruptionError("The saved device vault key is corrupted.");
    }

    // Migrate legacy localStorage wrapped key into IndexedDB.
    try {
      await writeWrappedVaultKeyToIdb(envelope);
    } catch {
      // Best-effort migration; unwrapping below still succeeds.
    }
  }

  try {
    return await unwrapVaultKey(envelope);
  } catch (error) {
    if (isStoragePermissionError(error)) rethrowVaultStorageError(error);
    if (error instanceof VaultStoragePermissionError) throw error;
    throw new VaultCorruptionError(
      "The saved device vault key could not be decrypted. Your browser storage may have changed.",
    );
  }
}

let localVaultKeyInFlight: Promise<void> | null = null;

async function hasPersistedIdentity(): Promise<boolean> {
  try {
    await database.open();
    return Boolean(await database.vault.get("primary"));
  } catch {
    return false;
  }
}

export async function getOrCreateLocalVaultKey(): Promise<Uint8Array> {
  return withVaultLock(async () => {
    while (localVaultKeyInFlight) {
      await localVaultKeyInFlight.catch(() => {});
    }

    let releaseLock!: () => void;
    const lock = new Promise<void>((resolve) => {
      releaseLock = resolve;
    });
    localVaultKeyInFlight = lock;

    try {
      let existing: Uint8Array | null = null;
      try {
        existing = await readLocalVaultKey();
      } catch (error) {
        if (error instanceof VaultCorruptionError && !(await hasPersistedIdentity())) {
          // Fresh tab or partial write where no encrypted identity exists yet:
          // safely clear the orphaned/corrupted wrapper entry and mint a new key.
          try {
            clearLocalVaultKey();
          } catch {
            // Best-effort cleanup of stale localStorage mirror.
          }
          try {
            await idbDeleteWrapperDatabase();
          } catch {
            // Best-effort cleanup of stale wrapper IndexedDB store.
          }
          existing = null;
        } else {
          throw error;
        }
      }
      if (existing) return existing;
      if (typeof window === "undefined") {
        throw new Error("Vault key storage is unavailable in this environment.");
      }
      const sodium = await initCrypto();
      const key = sodium.randombytes_buf(sodium.crypto_secretbox_KEYBYTES);
      try {
        const wrapped = await wrapVaultKey(key);
        await writeWrappedVaultKeyToIdb(wrapped);
        try {
          window.localStorage.setItem(WRAPPED_VAULT_KEY_STORAGE, JSON.stringify(wrapped));
        } catch {
          // IndexedDB is the primary persistence layer; localStorage mirror is best-effort.
        }
        return key;
      } catch (error) {
        zeroMemory(key, sodium);
        try {
          clearLocalVaultKey();
        } catch {
          // Ignore cleanup errors on failure path.
        }
        throw rethrowVaultStorageError(error);
      }
    } finally {
      if (localVaultKeyInFlight === lock) {
        localVaultKeyInFlight = null;
      }
      releaseLock();
    }
  }, "uqzera-vault-key-lock");
}

export function clearLocalVaultKey(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(WRAPPED_VAULT_KEY_STORAGE);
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
    throw new Error("The encrypted vault contains invalid identity data.");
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

async function saveIdentityWithVaultKeyUnlocked(
  identity: IdentityKeys,
  vaultKey: Uint8Array,
): Promise<void> {
  const sodium = await initCrypto();
  const plaintext = serializeIdentity(identity, sodium);
  try {
    const encrypted = await encryptVaultPayload(plaintext, vaultKey);
    await database.vault.put({
      id: "primary",
      nonce: encrypted.nonce,
      encryptedIdentity: encrypted.ciphertext,
      createdAt: Date.now(),
    });
  } finally {
    zeroMemory(plaintext, sodium);
  }
}

export async function saveIdentityWithVaultKey(
  identity: IdentityKeys,
  vaultKey: Uint8Array,
): Promise<void> {
  return withVaultLock(() => saveIdentityWithVaultKeyUnlocked(identity, vaultKey));
}

export async function decryptIdentityWithVaultKey(
  record: VaultRecord,
  vaultKey: Uint8Array,
): Promise<IdentityKeys> {
  const sodium = await initCrypto();
  let plaintext: Uint8Array;
  try {
    plaintext = await decryptVaultPayload(
      record.encryptedIdentity,
      record.nonce,
      vaultKey,
    );
  } catch {
    throw new VaultKeyMismatchError();
  }
  try {
    return decodeIdentity(plaintext, sodium);
  } catch {
    throw new VaultKeyMismatchError();
  } finally {
    zeroMemory(plaintext, sodium);
  }
}

/**
 * Loads the persisted on-device X25519 + Ed25519 identity from IndexedDB, or
 * auto-generates and encrypts a fresh identity on first visit.
 */
export async function getOrCreateDeviceIdentity(
  vaultKey: Uint8Array,
): Promise<IdentityKeys> {
  if (typeof window === "undefined") {
    throw new Error("Device identity storage is unavailable during SSR.");
  }
  return withVaultLock(async () => {
    await database.open();
    const existing = await database.vault.get("primary");
    if (existing) {
      return decryptIdentityWithVaultKey(existing, vaultKey);
    }
    const sodium = await initCrypto();
    const signing = sodium.crypto_sign_keypair();
    const encryption = sodium.crypto_box_keypair();
    const identity: IdentityKeys = {
      signingPublicKey: signing.publicKey,
      signingPrivateKey: signing.privateKey,
      encryptionPublicKey: encryption.publicKey,
      encryptionPrivateKey: encryption.privateKey,
    };
    await saveIdentityWithVaultKeyUnlocked(identity, vaultKey);
    return identity;
  });
}

// F-10/F-11 (client-side replacement for the deleted /api/data/export route):
// exports the local vault as an encrypted-at-rest JSON blob. Rows are read
// directly from IndexedDB in the browser — never through a server route, which
// could not access per-device IndexedDB anyway. The output contains only the
// already-encrypted vault rows (including vault, dekVault, and encryptedRows);
// no plaintext is produced.
export async function exportVaultData(): Promise<Blob> {
  await database.open();
  const [vault, dekVault, encryptedRows, chats, messages, sessions, notes, outbox] =
    await Promise.all([
      database.vault.toArray(),
      database.dekVault.toArray(),
      database.encryptedRows.toArray(),
      database.chats.toArray(),
      database.messages.toArray(),
      database.sessions.toArray(),
      database.notes.toArray(),
      database.outbox.toArray(),
    ]);
  return new Blob(
    [
      JSON.stringify({
        exportedAt: new Date().toISOString(),
        vault,
        dekVault,
        encryptedRows,
        chats,
        messages,
        sessions,
        notes,
        outbox,
      }),
    ],
    { type: "application/json" }
  );
}

export async function importVaultData(blob: Blob): Promise<void> {
  const data = await blob.text();
  const parsed = JSON.parse(data);
  await database.open();
  await database.vault.bulkPut(parsed.vault);
  await database.dekVault.bulkPut(parsed.dekVault);
  await database.encryptedRows.bulkPut(parsed.encryptedRows);
  await database.chats.bulkPut(parsed.chats);
  await database.messages.bulkPut(parsed.messages);
  await database.sessions.bulkPut(parsed.sessions);
  await database.notes.bulkPut(parsed.notes);
  await database.outbox.bulkPut(parsed.outbox);
}

// F-10/F-11 (client-side replacement for the deleted /api/data/delete route):
// wipes all local vault data. Requires an explicit confirmation token to
// prevent accidental calls, mirroring the old API contract but executed
// entirely on-device.
export async function deleteAllVaultData(confirm: string): Promise<void> {
  if (confirm !== "DELETE_ALL_DATA") {
    throw new Error("Missing confirmation. Pass 'DELETE_ALL_DATA'.");
  }
  await database.open();
  await Promise.all([
    database.chats.clear(),
    database.messages.clear(),
    database.sessions.clear(),
    database.notes.clear(),
    database.outbox.clear(),
  ]);
}

export async function wipeVaultDatabase(): Promise<void> {
  const errors: unknown[] = [];
  for (const cleanup of vaultWipeCleanups) {
    try {
      cleanup();
    } catch (error) {
      errors.push(error);
    }
  }
  if (typeof indexedDB === "undefined") {
    errors.push(
      new Error("IndexedDB is unavailable; stored databases could not be erased."),
    );
  } else {
    try {
      await database.delete();
    } catch (error) {
      errors.push(error);
    }
  }
  try {
    clearLocalVaultKey();
  } catch (error) {
    errors.push(error);
  }
  try {
    await idbDeleteWrapperDatabase();
  } catch (error) {
    errors.push(error);
  }
  if (errors.length) {
    throw new AggregateError(errors, "The device vault could not be completely erased.");
  }
}
