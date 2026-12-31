"use client";

// @ts-ignore
import initSqlJs from 'sql.js';
import { initCrypto, zeroMemory } from './crypto';
import { encodeDeterministicCbor, toNativeBytes, compareBytesLexicographic } from './cbor';
import {
  assertRecordAuthorizedByManifest,
  type AuthorizedManifestState,
} from './vault';

const SQLITE_KEY_CONTEXT = new TextEncoder().encode("uqzera/v1/sqlite-db-key");
const SQLITE_KEY_DB = "uqzera-sqlite-key";
const SQLITE_KEY_STORE = "keys";
const SQLITE_KEY_ID = "sqlite-aes-key";
const SQLITE_IDB_HEADER = new Uint8Array([0x55, 0x51, 0x5a, 0x32]); // "UQZ2" magic for IDB-key encrypted blobs

const PERSIST_DEBOUNCE_MS = 250;
const PERSIST_IDLE_TIMEOUT_MS = 1000;

interface CachedPassphraseKey {
  passphrase: string;
  salt: Uint8Array;
  key: CryptoKey;
}

let db: any = null;
let dbLoadingPromise: Promise<void> | null = null;
let activePassphrase: string | null = null;
let activeIdbKey: CryptoKey | null = null;
let cachedPassphraseKey: CachedPassphraseKey | null = null;
let pendingPassphrase: string | null = null;
let pendingUseIdbKey = false;
let activePersistPromise: Promise<void> | null = null;
let storeGeneration = 0;
let clearGeneration = 0;
let dirtyVersion = 0;
let persistedVersion = 0;
let persistTimer: ReturnType<typeof setTimeout> | null = null;
let persistIdleHandle: number | null = null;

export { db };

function clearCachedPassphraseKey(): void {
  if (cachedPassphraseKey) {
    zeroMemory(cachedPassphraseKey.salt);
    cachedPassphraseKey = null;
  }
}

function cancelScheduledPersist(): void {
  if (persistTimer !== null) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  if (
    persistIdleHandle !== null &&
    typeof window !== "undefined" &&
    typeof window.cancelIdleCallback === "function"
  ) {
    window.cancelIdleCallback(persistIdleHandle);
    persistIdleHandle = null;
  }
}

function openSqliteKeyDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("IndexedDB is required for SQLite key storage."));
  }
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(SQLITE_KEY_DB, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(SQLITE_KEY_STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error || new Error("Could not open SQLite key store."));
  });
}

export async function getOrCreateSqliteKey(): Promise<CryptoKey> {
  if (typeof window === "undefined") {
    throw new Error("SQLite key storage is unavailable during SSR.");
  }
  const keyDb = await openSqliteKeyDb();
  try {
    const existing = await new Promise<CryptoKey | null>((resolve, reject) => {
      const tx = keyDb.transaction(SQLITE_KEY_STORE, "readonly");
      const req = tx.objectStore(SQLITE_KEY_STORE).get(SQLITE_KEY_ID);
      req.onsuccess = () => resolve((req.result as CryptoKey | undefined) ?? null);
      req.onerror = () => reject(req.error || new Error("Could not read SQLite key."));
    });
    if (existing) return existing;
    const key = await crypto.subtle.generateKey(
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );
    await new Promise<void>((resolve, reject) => {
      const tx = keyDb.transaction(SQLITE_KEY_STORE, "readwrite");
      tx.objectStore(SQLITE_KEY_STORE).put(key, SQLITE_KEY_ID);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error("Could not persist SQLite key."));
    });
    return key;
  } finally {
    keyDb.close();
  }
}

function hasIdbHeader(buffer: Uint8Array): boolean {
  return (
    buffer.length > SQLITE_IDB_HEADER.length + 28 &&
    SQLITE_IDB_HEADER.every((b, i) => buffer[i] === b)
  );
}

function bytesToBase64(bytes: Uint8Array): string {
  const CHUNK_SIZE = 0x4000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
    const chunk = bytes.subarray(i, Math.min(i + CHUNK_SIZE, bytes.length));
    parts.push(String.fromCharCode.apply(null, chunk as unknown as number[]));
  }
  return btoa(parts.join(""));
}

function base64ToBytes(encoded: string): Uint8Array {
  const binary = atob(encoded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Derives a stable key string for the on-device SQLite store from the device
 * key so encrypted chats persist and decrypt cleanly across reloads.
 */
export async function deriveSqlitePassphrase(dek: Uint8Array): Promise<string> {
  if (dek.length !== 32) {
    throw new Error("Device key must be 32 bytes.");
  }
  const sodium = await initCrypto();
  const derived = sodium.crypto_generichash(32, SQLITE_KEY_CONTEXT, dek);
  try {
    return Array.from(derived, (byte) => byte.toString(16).padStart(2, "0")).join("");
  } finally {
    zeroMemory(derived, sodium);
  }
}

async function requireDb(): Promise<any> {
  if (!db && dbLoadingPromise) await dbLoadingPromise;
  if (!db) throw new Error("Database not initialized");
  return db;
}

async function deriveKeyFromPassphrase(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
  const encoder = new TextEncoder();
  const keyMaterial = encoder.encode(passphrase);

  try {
    const baseKey = await crypto.subtle.importKey(
      'raw',
      keyMaterial,
      { name: 'PBKDF2' },
      false,
      ['deriveBits', 'deriveKey']
    );

    return await crypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: salt as unknown as Uint8Array<ArrayBuffer>,
        iterations: 600000,
        hash: 'SHA-256',
      },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  } finally {
    zeroMemory(keyMaterial);
  }
}

async function getOrDeriveSessionKey(passphrase: string): Promise<{ key: CryptoKey; salt: Uint8Array }> {
  if (cachedPassphraseKey && cachedPassphraseKey.passphrase === passphrase) {
    return { key: cachedPassphraseKey.key, salt: cachedPassphraseKey.salt };
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await deriveKeyFromPassphrase(passphrase, salt);
  clearCachedPassphraseKey();
  cachedPassphraseKey = { passphrase, salt: new Uint8Array(salt), key };
  return { key, salt: cachedPassphraseKey.salt };
}

async function encryptWithAES(key: CryptoKey, data: Uint8Array, salt: Uint8Array): Promise<{ iv: Uint8Array; ciphertext: Uint8Array }> {
  const iv = crypto.getRandomValues(new Uint8Array(12));

  const encrypted = await crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: iv as unknown as Uint8Array<ArrayBuffer>,
      additionalData: salt as unknown as Uint8Array<ArrayBuffer>,
    },
    key,
    data as unknown as Uint8Array<ArrayBuffer>
  );

  return { iv, ciphertext: new Uint8Array(encrypted) };
}

async function decryptWithAES(key: CryptoKey, iv: Uint8Array, salt: Uint8Array, ciphertext: Uint8Array): Promise<Uint8Array> {
  const decrypted = await crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: iv as unknown as Uint8Array<ArrayBuffer>,
      additionalData: salt as unknown as Uint8Array<ArrayBuffer>,
    },
    key,
    ciphertext as unknown as Uint8Array<ArrayBuffer>
  );
  return new Uint8Array(decrypted);
}

export async function initSqliteStore(passphrase?: string): Promise<void> {
  if (db) return;
  if (dbLoadingPromise) return dbLoadingPromise;

  const myGeneration = storeGeneration;
  const myClearGen = clearGeneration;
  dbLoadingPromise = (async () => {
    try {
      const isVitest = typeof process !== "undefined" && Boolean(process.env?.VITEST);
      const SQL = await initSqlJs(
        isVitest ? undefined : { locateFile: (file: string) => `/${file}` }
      );
      if (myGeneration !== storeGeneration) return;

      const idbKey =
        !passphrase && typeof indexedDB !== "undefined"
          ? await getOrCreateSqliteKey()
          : null;
      if (myGeneration !== storeGeneration) return;

      const storedData = typeof localStorage !== 'undefined' ? localStorage.getItem('uqzera_sqlite_db_path') : null;

      if (storedData) {
        const buffer = base64ToBytes(storedData);
        let decrypted: Uint8Array;
        if (hasIdbHeader(buffer)) {
          const offset = SQLITE_IDB_HEADER.length;
          const iv = buffer.slice(offset, offset + 12);
          const salt = buffer.slice(offset + 12, offset + 28);
          const ciphertext = buffer.slice(offset + 28);
          const key = idbKey ?? (await getOrCreateSqliteKey());
          decrypted = await decryptWithAES(key, iv, salt, ciphertext);
          activeIdbKey = key;
          activePassphrase = passphrase ?? null;
          clearCachedPassphraseKey();
        } else {
          if (!passphrase) {
            throw new Error("Passphrase required to decrypt legacy SQLite store.");
          }
          const iv = buffer.slice(0, 12);
          const salt = buffer.slice(12, 28);
          const ciphertext = buffer.slice(28);
          const key = await deriveKeyFromPassphrase(passphrase, salt);
          decrypted = await decryptWithAES(key, iv, salt, ciphertext);
          activePassphrase = passphrase;
          activeIdbKey = null;
          clearCachedPassphraseKey();
          cachedPassphraseKey = { passphrase, salt: new Uint8Array(salt), key };
        }
        try {
          if (myGeneration !== storeGeneration) {
            clearCachedPassphraseKey();
            return;
          }
          db = new SQL.Database(decrypted);
          dirtyVersion = 0;
          persistedVersion = 0;
        } finally {
          zeroMemory(decrypted);
        }
      } else {
        if (myGeneration !== storeGeneration) return;
        const freshDb = new SQL.Database();
        // Initial Schema
        freshDb.run(`
          CREATE TABLE IF NOT EXISTS chats (
            id TEXT PRIMARY KEY,
            recipient_pub_key TEXT,
            peer_signing_pub_key TEXT,
            alias TEXT,
            unread_count INTEGER,
            updated_at INTEGER,
            kind TEXT,
            pinned INTEGER,
            favorite INTEGER,
            muted_until INTEGER,
            muted_forever INTEGER,
            disappearing_ms INTEGER,
            theme TEXT,
            list_id TEXT,
            blocked INTEGER
          );
          CREATE TABLE IF NOT EXISTS messages (
            id TEXT PRIMARY KEY,
            chat_id TEXT,
            sender_pub_key TEXT,
            content TEXT,
            type TEXT,
            status TEXT,
            timestamp INTEGER,
            outgoing INTEGER,
            attachment TEXT,
            ephemeral_timer INTEGER,
            read_at INTEGER
          );
          CREATE TABLE IF NOT EXISTS sessions (
            id TEXT PRIMARY KEY,
            remote_pub_key TEXT,
            send_chain_key TEXT,
            receive_chain_key TEXT,
            send_counter INTEGER,
            receive_counter INTEGER
          );
          CREATE TABLE IF NOT EXISTS contacts (
            id TEXT PRIMARY KEY,
            data TEXT
          );
          CREATE TABLE IF NOT EXISTS notes (
            id TEXT PRIMARY KEY,
            title TEXT,
            body TEXT,
            snippet TEXT,
            updatedAt INTEGER,
            isDraft INTEGER,
            pinned INTEGER,
            checklist TEXT,
            shareIdBlock TEXT
          );
        `);
        if (myGeneration !== storeGeneration) {
          freshDb.close?.();
          return;
        }
        db = freshDb;
        activePassphrase = passphrase ?? null;
        activeIdbKey = idbKey;
        dirtyVersion = 0;
        persistedVersion = 0;
        await persistToStorage(passphrase, idbKey, myClearGen);
        if (myGeneration !== storeGeneration) {
          activePassphrase = null;
          activeIdbKey = null;
          clearCachedPassphraseKey();
          if (db === freshDb) {
            freshDb.close?.();
            db = null;
          }
        }
      }
    } catch (e) {
      if (myGeneration === storeGeneration) {
        activePassphrase = null;
        activeIdbKey = null;
        clearCachedPassphraseKey();
        dbLoadingPromise = null;
      }
      throw e;
    }
  })();

  return dbLoadingPromise;
}

async function persistToStorage(
  passphrase?: string | null,
  idbKey?: CryptoKey | null,
  expectedClearGen = clearGeneration,
): Promise<boolean> {
  if (!db || typeof localStorage === 'undefined') return false;
  const binaryDb: Uint8Array = db.export();
  try {
    if (idbKey) {
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const { iv, ciphertext } = await encryptWithAES(idbKey, binaryDb, salt);
      if (expectedClearGen !== clearGeneration) return false;
      const finalBuffer = new Uint8Array(
        SQLITE_IDB_HEADER.length + iv.length + salt.length + ciphertext.length,
      );
      finalBuffer.set(SQLITE_IDB_HEADER, 0);
      finalBuffer.set(iv, SQLITE_IDB_HEADER.length);
      finalBuffer.set(salt, SQLITE_IDB_HEADER.length + iv.length);
      finalBuffer.set(ciphertext, SQLITE_IDB_HEADER.length + iv.length + salt.length);
      localStorage.setItem('uqzera_sqlite_db_path', bytesToBase64(finalBuffer));
      return true;
    } else if (passphrase) {
      const { key, salt } = await getOrDeriveSessionKey(passphrase);
      const { iv, ciphertext } = await encryptWithAES(key, binaryDb, salt);
      if (expectedClearGen !== clearGeneration) return false;
      const finalBuffer = new Uint8Array(iv.length + salt.length + ciphertext.length);
      finalBuffer.set(iv, 0);
      finalBuffer.set(salt, iv.length);
      finalBuffer.set(ciphertext, iv.length + salt.length);
      localStorage.setItem('uqzera_sqlite_db_path', bytesToBase64(finalBuffer));
      return true;
    }
    return false;
  } finally {
    zeroMemory(binaryDb);
  }
}

/**
 * Flushes any pending debounced write, closes the in-memory SQLite database,
 * and clears cached key/handle references without deleting persisted storage.
 */
export async function closeSqliteStore(): Promise<void> {
  storeGeneration += 1;
  await flushPendingPersist();
  cancelScheduledPersist();
  pendingPassphrase = null;
  pendingUseIdbKey = false;
  activePassphrase = null;
  activeIdbKey = null;
  clearCachedPassphraseKey();
  dirtyVersion = 0;
  persistedVersion = 0;
  dbLoadingPromise = null;
  if (db) {
    db.close?.();
    db = null;
  }
}

function schedulePersist() {
  if ((!activePassphrase && !activeIdbKey) || typeof localStorage === 'undefined') return;
  if (dirtyVersion <= persistedVersion) return;
  cancelScheduledPersist();
  pendingPassphrase = activePassphrase;
  pendingUseIdbKey = Boolean(activeIdbKey);
  persistTimer = setTimeout(() => {
    persistTimer = null;
    if (dirtyVersion <= persistedVersion) return;
    if (typeof window !== "undefined" && typeof window.requestIdleCallback === "function") {
      persistIdleHandle = window.requestIdleCallback(
        () => {
          persistIdleHandle = null;
          void flushPendingPersist();
        },
        { timeout: PERSIST_IDLE_TIMEOUT_MS },
      );
    } else {
      void flushPendingPersist();
    }
  }, PERSIST_DEBOUNCE_MS);
}

function markDirtyAndSchedulePersist(): void {
  dirtyVersion += 1;
  schedulePersist();
}

/**
 * Immediately writes any debounced change and awaits any in-flight persist.
 * Skips redundant serialization when no dirty mutations exist since the last
 * persist. Called on vault lock, tab hide, and `pagehide` so writes inside the
 * debounce window are never lost before unload or DB close.
 */
export async function flushPendingPersist(): Promise<void> {
  cancelScheduledPersist();
  let lastAttemptedVersion = -1;
  while (
    activePersistPromise ||
    (dirtyVersion > persistedVersion && dirtyVersion > lastAttemptedVersion)
  ) {
    if (activePersistPromise) {
      await activePersistPromise;
      continue;
    }
    if (!db || typeof localStorage === 'undefined') {
      pendingPassphrase = null;
      pendingUseIdbKey = false;
      break;
    }
    const passphrase = pendingPassphrase ?? activePassphrase;
    const useIdbKey = pendingUseIdbKey || Boolean(activeIdbKey);
    pendingPassphrase = null;
    pendingUseIdbKey = false;
    if (!passphrase && !useIdbKey) break;

    const targetVersion = dirtyVersion;
    lastAttemptedVersion = targetVersion;
    const myClearGen = clearGeneration;
    activePersistPromise = persistToStorage(
      passphrase,
      useIdbKey ? activeIdbKey : null,
      myClearGen,
    )
      .then((wrote) => {
        if (wrote && myClearGen === clearGeneration) {
          persistedVersion = Math.max(persistedVersion, targetVersion);
        }
      })
      .catch(() => {
        // Persist failures must not crash lock/unload paths.
      })
      .finally(() => {
        activePersistPromise = null;
      });
    await activePersistPromise;
  }
}

/**
 * Deterministic alias for `flushPendingPersist()` used by reload/lifecycle callers.
 */
export async function flushSqliteStore(): Promise<void> {
  return flushPendingPersist();
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => {
    if (dirtyVersion > persistedVersion || activePersistPromise) {
      void flushPendingPersist();
    }
  });
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (
        document.visibilityState === 'hidden' &&
        (dirtyVersion > persistedVersion || activePersistPromise)
      ) {
        void flushPendingPersist();
      }
    });
  }
}

export interface StoredChat {
  id: string;
  recipientPubKey: string;
  peerSigningPubKey?: string;
  alias: string;
  unreadCount: number;
  updatedAt: number;
  kind: 'direct' | 'system' | 'notes' | 'group';
  pinned: boolean;
  favorite?: boolean;
  mutedUntil?: number;
  mutedForever?: boolean;
  disappearingMs?: number;
  theme?: string;
  listId?: string;
  blocked?: boolean;
  requestStatus?: 'pending' | 'accepted';
  keyChangeWarning?: {
    newSigningPubKey: string;
    newEncryptionPubKey: string;
    detectedAt: number;
  };
  draftText?: string;
}

export interface StoredMessage {
  id: string;
  chatId: string;
  senderPubKey: string;
  content: string;
  type: string;
  status: 'queued' | 'relayAccepted' | 'sent' | 'delivered' | 'read';
  timestamp: number;
  outgoing: boolean;
  attachment?: any;
  ephemeralTimer?: number;
  readAt?: number;
}

export async function saveChat(chat: StoredChat): Promise<void> {
  const database = await requireDb();
  database.run(
    `INSERT OR REPLACE INTO chats (id, recipient_pub_key, peer_signing_pub_key, alias, unread_count, updated_at, kind, pinned, favorite, muted_until, muted_forever, disappearing_ms, theme, list_id, blocked) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      chat.id,
      chat.recipientPubKey,
      chat.peerSigningPubKey ?? null,
      chat.alias,
      chat.unreadCount,
      chat.updatedAt,
      chat.kind,
      chat.pinned ? 1 : 0,
      chat.favorite ? 1 : 0,
      chat.mutedUntil ?? 0,
      chat.mutedForever ? 1 : 0,
      chat.disappearingMs ?? 0,
      chat.theme ?? '',
      chat.listId ?? '',
      chat.blocked ? 1 : 0,
    ]
  );
  markDirtyAndSchedulePersist();
}

export async function getChats(): Promise<StoredChat[]> {
  const database = await requireDb();
  const result = database.exec(`SELECT * FROM chats ORDER BY updated_at DESC`);
  if (!result || result.length === 0) return [];
  
  return result[0].values.map((row: any[]) => ({
    id: row[0],
    recipientPubKey: row[1],
    peerSigningPubKey: row[2] ?? undefined,
    alias: row[3],
    unreadCount: row[4],
    updatedAt: row[5],
    kind: row[6],
    pinned: !!row[7],
    favorite: !!row[8],
    mutedUntil: row[9],
    mutedForever: !!row[10],
    disappearingMs: row[11],
    theme: row[12],
    listId: row[13],
    blocked: !!row[14],
  }));
}

export async function deleteChat(chatId: string): Promise<void> {
  const database = await requireDb();
  database.run("DELETE FROM messages WHERE chat_id = ?", [chatId]);
  database.run("DELETE FROM chats WHERE id = ?", [chatId]);
  markDirtyAndSchedulePersist();
}

export async function deleteMessagesForChat(chatId: string): Promise<void> {
  const database = await requireDb();
  database.run("DELETE FROM messages WHERE chat_id = ?", [chatId]);
  markDirtyAndSchedulePersist();
}

export async function deleteMessage(id: string): Promise<void> {
  const database = await requireDb();
  database.run("DELETE FROM messages WHERE id = ?", [id]);
  markDirtyAndSchedulePersist();
}

export interface StoredSession {
  id: string;
  remotePubKey: string;
  sendChainKey: string;
  receiveChainKey: string;
  sendCounter: number;
  receiveCounter: number;
}

export async function saveSession(session: StoredSession): Promise<void> {
  const database = await requireDb();
  database.run(
    `INSERT OR REPLACE INTO sessions (id, remote_pub_key, send_chain_key, receive_chain_key, send_counter, receive_counter) VALUES (?, ?, ?, ?, ?, ?)`,
    [
      session.id,
      session.remotePubKey,
      session.sendChainKey,
      session.receiveChainKey,
      session.sendCounter,
      session.receiveCounter,
    ]
  );
  markDirtyAndSchedulePersist();
}

export async function getSession(id: string): Promise<StoredSession | null> {
  const database = await requireDb();
  const result = database.exec(
    `SELECT id, remote_pub_key, send_chain_key, receive_chain_key, send_counter, receive_counter FROM sessions WHERE id = ?`,
    [id]
  );
  if (!result || result.length === 0 || result[0].values.length === 0) {
    return null;
  }
  const row = result[0].values[0];
  return {
    id: row[0],
    remotePubKey: row[1],
    sendChainKey: row[2],
    receiveChainKey: row[3],
    sendCounter: row[4],
    receiveCounter: row[5],
  };
}

export async function deleteSession(id: string): Promise<void> {
  const database = await requireDb();
  database.run("DELETE FROM sessions WHERE id = ?", [id]);
  markDirtyAndSchedulePersist();
}

export async function saveMessage(message: StoredMessage): Promise<void> {
  const database = await requireDb();
  database.run(
    `INSERT OR REPLACE INTO messages (id, chat_id, sender_pub_key, content, type, status, timestamp, outgoing, attachment, ephemeral_timer, read_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      message.id,
      message.chatId,
      message.senderPubKey,
      message.content,
      message.type,
      message.status,
      message.timestamp,
      message.outgoing ? 1 : 0,
      message.attachment ? JSON.stringify(message.attachment) : null,
      message.ephemeralTimer ?? 0,
      message.readAt ?? 0,
    ]
  );
  markDirtyAndSchedulePersist();
}

export async function getMessagesForChat(chatId: string): Promise<StoredMessage[]> {
  const database = await requireDb();
  const result = database.exec(`SELECT * FROM messages WHERE chat_id = ? ORDER BY timestamp ASC`, [chatId]);
  if (!result || result.length === 0) return [];

  return result[0].values.map((row: any[]) => ({
    id: row[0],
    chatId: row[1],
    senderPubKey: row[2],
    content: row[3],
    type: row[4],
    status: row[5],
    timestamp: row[6],
    outgoing: !!row[7],
    attachment: row[8] ? JSON.parse(row[8]) : null,
    ephemeralTimer: row[9],
    readAt: row[10],
  }));
}

export async function clearStore(): Promise<void> {
  storeGeneration += 1;
  clearGeneration += 1;
  cancelScheduledPersist();
  pendingPassphrase = null;
  pendingUseIdbKey = false;
  activePassphrase = null;
  activeIdbKey = null;
  clearCachedPassphraseKey();
  dirtyVersion = 0;
  persistedVersion = 0;
  dbLoadingPromise = null;
  if (db) {
    db.run("DELETE FROM chats; DELETE FROM messages; DELETE FROM sessions; DELETE FROM contacts; DELETE FROM notes;");
    db.close?.();
    db = null;
  }
  if (typeof localStorage !== 'undefined') {
    localStorage.removeItem('uqzera_sqlite_db_path');
  }
}

export interface Note {
  id: string;
  title: string;
  body: string;
  snippet: string;
  updatedAt: number;
  isDraft: boolean;
  pinned: boolean;
  checklist: { id: string; text: string; done: boolean }[];
  shareIdBlock: string;
}

export async function saveNote(note: Note): Promise<void> {
  const database = await requireDb();
  database.run(
    `INSERT OR REPLACE INTO notes (id, title, body, snippet, updatedAt, isDraft, pinned, checklist, shareIdBlock) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      note.id,
      note.title,
      note.body,
      note.snippet,
      note.updatedAt,
      note.isDraft ? 1 : 0,
      note.pinned ? 1 : 0,
      JSON.stringify(note.checklist),
      note.shareIdBlock,
    ]
  );
  markDirtyAndSchedulePersist();
}

export async function getNotes(): Promise<Note[]> {
  const database = await requireDb();
  const result = database.exec(`SELECT * FROM notes ORDER BY updatedAt DESC`);
  if (!result || result.length === 0) return [];
  return result[0].values.map((row: any[]) => ({
    id: row[0],
    title: row[1],
    body: row[2],
    snippet: row[3],
    updatedAt: row[4],
    isDraft: !!row[5],
    pinned: !!row[6],
    checklist: row[7] ? JSON.parse(row[7]) : [],
    shareIdBlock: row[8] || '',
  }));
}

export async function deleteNote(id: string): Promise<void> {
  const database = await requireDb();
  database.run("DELETE FROM notes WHERE id = ?", [id]);
  markDirtyAndSchedulePersist();
}

// ============================================================================
// UQZERA VAULT PROTOCOL v1.11.3 Phase 1 (C-11):
// Authenticated OPFS / SQLite Chunk Metadata (`ChunkAAD`)
// Bound to `(vaultId, vmkEpoch, dbGenId, recordId, chunkIndex, totalChunks, writeSalt)`
// ============================================================================

export const DEFAULT_SQLITE_CHUNK_SIZE_BYTES = 64 * 1024; // 64 KiB OPFS page chunks

export interface ChunkAadParams {
  vaultId: Uint8Array; // 16B
  vmkEpoch: bigint;
  dbGenId: Uint8Array; // 16B generation identifier
  recordId: string;
  chunkIndex: number;
  totalChunks: number;
  writeSalt: Uint8Array; // 16B per-commit atomic write salt
}

export interface EncryptedSqliteChunk {
  chunkIndex: number;
  nonce: Uint8Array; // 12B AES-256-GCM IV
  ciphertext: Uint8Array;
}

export interface EncryptedSqliteChunkBundle {
  vaultId: Uint8Array;
  vmkEpoch: bigint;
  dbGenId: Uint8Array;
  recordId: string;
  totalChunks: number;
  writeSalt: Uint8Array;
  chunks: EncryptedSqliteChunk[];
}

export class SqliteChunkIntegrityError extends Error {
  readonly code:
    | "CHUNK_METADATA_INVALID"
    | "CHUNK_SEQUENCE_CORRUPTED"
    | "CHUNK_WRITE_SALT_SPLICE"
    | "CHUNK_AEAD_AUTH_FAILED";
  constructor(
    code:
      | "CHUNK_METADATA_INVALID"
      | "CHUNK_SEQUENCE_CORRUPTED"
      | "CHUNK_WRITE_SALT_SPLICE"
      | "CHUNK_AEAD_AUTH_FAILED",
    message: string,
  ) {
    super(message);
    this.name = "SqliteChunkIntegrityError";
    this.code = code;
  }
}

/**
 * Encodes canonical RFC 8949 deterministic CBOR `ChunkAAD` binding each chunk
 * to `(vaultId, vmkEpoch, dbGenId, recordId, chunkIndex, totalChunks, writeSalt)`.
 * Prevents cross-vault, cross-epoch, cross-generation, cross-record, chunk-swap,
 * chunk-truncation, and torn-write `writeSalt` splice attacks.
 */
export function buildChunkAad(params: ChunkAadParams): Uint8Array {
  if (params.vaultId.byteLength !== 16) {
    throw new SqliteChunkIntegrityError("CHUNK_METADATA_INVALID", "ChunkAAD vaultId must be 16 bytes.");
  }
  if (params.vmkEpoch <= BigInt(0)) {
    throw new SqliteChunkIntegrityError("CHUNK_METADATA_INVALID", "ChunkAAD vmkEpoch must be >= 1.");
  }
  if (params.dbGenId.byteLength !== 16) {
    throw new SqliteChunkIntegrityError("CHUNK_METADATA_INVALID", "ChunkAAD dbGenId must be 16 bytes.");
  }
  if (!params.recordId || typeof params.recordId !== "string") {
    throw new SqliteChunkIntegrityError("CHUNK_METADATA_INVALID", "ChunkAAD recordId must be non-empty.");
  }
  if (!Number.isSafeInteger(params.chunkIndex) || params.chunkIndex < 0) {
    throw new SqliteChunkIntegrityError("CHUNK_METADATA_INVALID", "ChunkAAD chunkIndex must be >= 0.");
  }
  if (
    !Number.isSafeInteger(params.totalChunks) ||
    params.totalChunks < 1 ||
    params.chunkIndex >= params.totalChunks
  ) {
    throw new SqliteChunkIntegrityError(
      "CHUNK_METADATA_INVALID",
      "ChunkAAD totalChunks must be >= 1 and greater than chunkIndex.",
    );
  }
  if (params.writeSalt.byteLength !== 16) {
    throw new SqliteChunkIntegrityError("CHUNK_METADATA_INVALID", "ChunkAAD writeSalt must be 16 bytes.");
  }

  return encodeDeterministicCbor(
    new Map<number, unknown>([
      [0, "uqzera:v1.11.3:chunk-aad"],
      [1, toNativeBytes(params.vaultId)],
      [2, params.vmkEpoch],
      [3, toNativeBytes(params.dbGenId)],
      [4, params.recordId],
      [5, params.chunkIndex],
      [6, params.totalChunks],
      [7, toNativeBytes(params.writeSalt)],
    ]),
  );
}

async function deriveSqliteChunkAesKey(vmk: Uint8Array, writeSalt: Uint8Array): Promise<CryptoKey> {
  if (vmk.byteLength !== 32) {
    throw new SqliteChunkIntegrityError("CHUNK_METADATA_INVALID", "VMK must be 32 bytes.");
  }
  const vmkCopy = new Uint8Array(32);
  vmkCopy.set(vmk);
  const saltCopy = new Uint8Array(16);
  saltCopy.set(writeSalt);
  const info = new TextEncoder().encode("uqzera:v1.11.3:opfs-sqlite-chunk-key");
  try {
    const baseKey = await crypto.subtle.importKey("raw", vmkCopy.buffer, "HKDF", false, ["deriveKey"]);
    return await crypto.subtle.deriveKey(
      { name: "HKDF", hash: "SHA-256", salt: saltCopy.buffer, info: info.buffer },
      baseKey,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );
  } finally {
    zeroMemory(vmkCopy);
  }
}

export async function encryptSqliteDatabaseChunks(params: {
  vmk: Uint8Array;
  vaultId: Uint8Array;
  vmkEpoch: bigint;
  dbGenId: Uint8Array;
  recordId: string;
  sqliteBytes: Uint8Array;
  chunkSizeBytes?: number;
  writeSalt?: Uint8Array;
}): Promise<EncryptedSqliteChunkBundle> {
  const chunkSize = params.chunkSizeBytes ?? DEFAULT_SQLITE_CHUNK_SIZE_BYTES;
  if (!Number.isSafeInteger(chunkSize) || chunkSize <= 0) {
    throw new SqliteChunkIntegrityError("CHUNK_METADATA_INVALID", "chunkSizeBytes must be positive.");
  }
  const writeSalt = params.writeSalt
    ? toNativeBytes(params.writeSalt)
    : crypto.getRandomValues(new Uint8Array(16));
  if (writeSalt.byteLength !== 16) {
    throw new SqliteChunkIntegrityError("CHUNK_METADATA_INVALID", "writeSalt must be 16 bytes.");
  }

  const totalChunks = Math.max(1, Math.ceil(params.sqliteBytes.byteLength / chunkSize));
  const aesKey = await deriveSqliteChunkAesKey(params.vmk, writeSalt);
  const chunks: EncryptedSqliteChunk[] = [];

  for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex += 1) {
    const start = chunkIndex * chunkSize;
    const end = Math.min(params.sqliteBytes.byteLength, start + chunkSize);
    const slice = params.sqliteBytes.subarray(start, end);

    const aad = buildChunkAad({
      vaultId: params.vaultId,
      vmkEpoch: params.vmkEpoch,
      dbGenId: params.dbGenId,
      recordId: params.recordId,
      chunkIndex,
      totalChunks,
      writeSalt,
    });
    const nonce = crypto.getRandomValues(new Uint8Array(12));
    const aadCopy = new Uint8Array(aad.byteLength);
    aadCopy.set(aad);
    const ptCopy = new Uint8Array(slice.byteLength);
    ptCopy.set(slice);
    try {
      const ct = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv: nonce.buffer, additionalData: aadCopy.buffer },
        aesKey,
        ptCopy.buffer,
      );
      chunks.push({
        chunkIndex,
        nonce,
        ciphertext: new Uint8Array(ct),
      });
    } finally {
      zeroMemory(ptCopy);
    }
  }

  return {
    vaultId: toNativeBytes(params.vaultId),
    vmkEpoch: params.vmkEpoch,
    dbGenId: toNativeBytes(params.dbGenId),
    recordId: params.recordId,
    totalChunks,
    writeSalt,
    chunks,
  };
}

export async function decryptSqliteDatabaseChunks(params: {
  vmk: Uint8Array;
  bundle: EncryptedSqliteChunkBundle;
  expectedVaultId: Uint8Array;
  expectedVmkEpoch: bigint;
  expectedDbGenId?: Uint8Array;
  manifest?: Pick<AuthorizedManifestState, "activeRecordId" | "supersededRecordIds">;
}): Promise<Uint8Array> {
  const { bundle } = params;
  if (params.manifest) {
    assertRecordAuthorizedByManifest(params.manifest, bundle.recordId);
  }
  if (
    bundle.vaultId.byteLength !== 16 ||
    compareBytesLexicographic(bundle.vaultId, params.expectedVaultId) !== 0
  ) {
    throw new SqliteChunkIntegrityError("CHUNK_METADATA_INVALID", "SQLite chunk bundle vaultId mismatch.");
  }
  if (bundle.vmkEpoch !== params.expectedVmkEpoch) {
    throw new SqliteChunkIntegrityError("CHUNK_METADATA_INVALID", "SQLite chunk bundle vmkEpoch mismatch.");
  }
  if (
    params.expectedDbGenId &&
    compareBytesLexicographic(bundle.dbGenId, params.expectedDbGenId) !== 0
  ) {
    throw new SqliteChunkIntegrityError("CHUNK_METADATA_INVALID", "SQLite chunk bundle dbGenId mismatch.");
  }
  if (
    !Array.isArray(bundle.chunks) ||
    bundle.totalChunks < 1 ||
    bundle.chunks.length !== bundle.totalChunks
  ) {
    throw new SqliteChunkIntegrityError(
      "CHUNK_SEQUENCE_CORRUPTED",
      `SQLite chunk count mismatch: expected ${bundle.totalChunks}, found ${bundle.chunks?.length ?? 0}.`,
    );
  }

  const aesKey = await deriveSqliteChunkAesKey(params.vmk, bundle.writeSalt);
  const decryptedParts: Uint8Array[] = [];
  let totalPlainBytes = 0;

  try {
    for (let expectedIdx = 0; expectedIdx < bundle.totalChunks; expectedIdx += 1) {
      const chunk = bundle.chunks[expectedIdx];
      if (!chunk || chunk.chunkIndex !== expectedIdx) {
        throw new SqliteChunkIntegrityError(
          "CHUNK_SEQUENCE_CORRUPTED",
          `Out-of-order or missing SQLite chunk at index ${expectedIdx}.`,
        );
      }
      const aad = buildChunkAad({
        vaultId: params.expectedVaultId,
        vmkEpoch: params.expectedVmkEpoch,
        dbGenId: params.expectedDbGenId ?? bundle.dbGenId,
        recordId: bundle.recordId,
        chunkIndex: expectedIdx,
        totalChunks: bundle.totalChunks,
        writeSalt: bundle.writeSalt,
      });
      const aadCopy = new Uint8Array(aad.byteLength);
      aadCopy.set(aad);
      const ivCopy = new Uint8Array(chunk.nonce.byteLength);
      ivCopy.set(chunk.nonce);
      const ctCopy = new Uint8Array(chunk.ciphertext.byteLength);
      ctCopy.set(chunk.ciphertext);

      try {
        const plainBuf = await crypto.subtle.decrypt(
          { name: "AES-GCM", iv: ivCopy.buffer, additionalData: aadCopy.buffer },
          aesKey,
          ctCopy.buffer,
        );
        const part = new Uint8Array(plainBuf);
        decryptedParts.push(part);
        totalPlainBytes += part.byteLength;
      } catch {
        throw new SqliteChunkIntegrityError(
          "CHUNK_AEAD_AUTH_FAILED",
          `SQLite chunk ${expectedIdx} failed ChunkAAD AEAD authentication.`,
        );
      }
    }

    const combined = new Uint8Array(totalPlainBytes);
    let offset = 0;
    for (const part of decryptedParts) {
      combined.set(part, offset);
      offset += part.byteLength;
      zeroMemory(part);
    }
    return combined;
  } catch (err) {
    for (const part of decryptedParts) {
      zeroMemory(part);
    }
    throw err;
  }
}

