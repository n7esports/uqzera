"use client";

// @ts-ignore
import initSqlJs from 'sql.js';
import { initCrypto } from './crypto';

const SQLITE_KEY_CONTEXT = new TextEncoder().encode("uqzera/v1/sqlite-db-key");
const SQLITE_KEY_DB = "uqzera-sqlite-key";
const SQLITE_KEY_STORE = "keys";
const SQLITE_KEY_ID = "sqlite-aes-key";
const SQLITE_IDB_HEADER = new Uint8Array([0x55, 0x51, 0x5a, 0x32]); // "UQZ2" magic for IDB-key encrypted blobs

let db: any = null;
let dbLoadingPromise: Promise<void> | null = null;
let activePassphrase: string | null = null;
let activeIdbKey: CryptoKey | null = null;
let pendingPassphrase: string | null = null;
let pendingUseIdbKey = false;
let activePersistPromise: Promise<void> | null = null;
let storeGeneration = 0;
let persistTimer: ReturnType<typeof setTimeout> | null = null;

export { db };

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
  const CHUNK_SIZE = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
    const chunk = bytes.subarray(i, Math.min(i + CHUNK_SIZE, bytes.length));
    parts.push(String.fromCharCode.apply(null, Array.from(chunk)));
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
 * Derives a stable passphrase for the on-device SQLite store from the unlocked
 * vault DEK so encrypted chats persist and decrypt cleanly across reloads.
 */
export async function deriveSqlitePassphrase(dek: Uint8Array): Promise<string> {
  if (dek.length !== 32) {
    throw new Error("Vault DEK must be 32 bytes.");
  }
  const sodium = await initCrypto();
  const derived = sodium.crypto_generichash(32, SQLITE_KEY_CONTEXT, dek);
  try {
    return Array.from(derived, (byte) => byte.toString(16).padStart(2, "0")).join("");
  } finally {
    derived.fill(0);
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
    keyMaterial.fill(0);
  }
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
        }
        try {
          if (myGeneration !== storeGeneration) return;
          db = new SQL.Database(decrypted);
        } finally {
          decrypted.fill(0);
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
        await persistToStorage(passphrase, idbKey);
        if (myGeneration !== storeGeneration) {
          activePassphrase = null;
          activeIdbKey = null;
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
        dbLoadingPromise = null;
      }
      throw e;
    }
  })();

  return dbLoadingPromise;
}

async function persistToStorage(passphrase?: string | null, idbKey?: CryptoKey | null) {
  if (!db || typeof localStorage === 'undefined') return;
  const binaryDb: Uint8Array = db.export();
  try {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    if (idbKey) {
      const { iv, ciphertext } = await encryptWithAES(idbKey, binaryDb, salt);
      const finalBuffer = new Uint8Array(
        SQLITE_IDB_HEADER.length + iv.length + salt.length + ciphertext.length,
      );
      finalBuffer.set(SQLITE_IDB_HEADER, 0);
      finalBuffer.set(iv, SQLITE_IDB_HEADER.length);
      finalBuffer.set(salt, SQLITE_IDB_HEADER.length + iv.length);
      finalBuffer.set(ciphertext, SQLITE_IDB_HEADER.length + iv.length + salt.length);
      localStorage.setItem('uqzera_sqlite_db_path', bytesToBase64(finalBuffer));
    } else if (passphrase) {
      const key = await deriveKeyFromPassphrase(passphrase, salt);
      const { iv, ciphertext } = await encryptWithAES(key, binaryDb, salt);

      const finalBuffer = new Uint8Array(iv.length + salt.length + ciphertext.length);
      finalBuffer.set(iv, 0);
      finalBuffer.set(salt, iv.length);
      finalBuffer.set(ciphertext, iv.length + salt.length);
      localStorage.setItem('uqzera_sqlite_db_path', bytesToBase64(finalBuffer));
    }
  } finally {
    binaryDb.fill(0);
  }
}

/**
 * Flushes any pending debounced write, closes the in-memory SQLite database,
 * and clears cached key/handle references without deleting persisted storage.
 */
export async function closeSqliteStore(): Promise<void> {
  storeGeneration += 1;
  await flushPendingPersist();
  activePassphrase = null;
  activeIdbKey = null;
  dbLoadingPromise = null;
  if (db) {
    db.close?.();
    db = null;
  }
}

function schedulePersist() {
  if ((!activePassphrase && !activeIdbKey) || typeof localStorage === 'undefined') return;
  if (persistTimer) clearTimeout(persistTimer);
  pendingPassphrase = activePassphrase;
  pendingUseIdbKey = Boolean(activeIdbKey);
  persistTimer = setTimeout(() => {
    void flushPendingPersist();
  }, 250);
}

/**
 * Immediately writes any debounced change and awaits any in-flight persist.
 * Called on vault lock and on `pagehide` so a write inside the debounce window
 * or mid-PBKDF2 is not lost before the DB closes.
 */
export async function flushPendingPersist(): Promise<void> {
  if (persistTimer) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  while (activePersistPromise || pendingPassphrase || pendingUseIdbKey) {
    if (activePersistPromise) {
      await activePersistPromise;
      continue;
    }
    const passphrase = pendingPassphrase;
    const useIdbKey = pendingUseIdbKey;
    pendingPassphrase = null;
    pendingUseIdbKey = false;
    if (!passphrase && !useIdbKey) break;
    activePersistPromise = persistToStorage(passphrase, useIdbKey ? activeIdbKey : null)
      .catch(() => {
        // Persist failures must not crash lock/unload paths.
      })
      .finally(() => {
        activePersistPromise = null;
      });
    await activePersistPromise;
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => {
    void flushPendingPersist();
  });
}

export interface StoredChat {
  id: string;
  recipientPubKey: string;
  peerSigningPubKey?: string;
  alias: string;
  unreadCount: number;
  updatedAt: number;
  kind: 'direct' | 'system' | 'notes';
  pinned: boolean;
  favorite?: boolean;
  mutedUntil?: number;
  mutedForever?: boolean;
  disappearingMs?: number;
  theme?: string;
  listId?: string;
  blocked?: boolean;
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
  schedulePersist();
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
  schedulePersist();
}

export async function deleteMessagesForChat(chatId: string): Promise<void> {
  const database = await requireDb();
  database.run("DELETE FROM messages WHERE chat_id = ?", [chatId]);
  schedulePersist();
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
  schedulePersist();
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
  schedulePersist();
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
  schedulePersist();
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
  if (persistTimer) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  pendingPassphrase = null;
  pendingUseIdbKey = false;
  activePassphrase = null;
  activeIdbKey = null;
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
  schedulePersist();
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
  schedulePersist();
}
