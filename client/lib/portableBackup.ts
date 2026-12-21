import type { ChatMessage, ChatSummary, Note } from "../types";

export const PORTABLE_BACKUP_FORMAT = "uqzera-portable-backup";
export const PORTABLE_BACKUP_VERSION = 1;
const PBKDF2_ITERATIONS = 120_000;

export interface PortableBackupData {
  chats: ChatSummary[];
  messagesMap: Record<string, ChatMessage[]>;
  notes: Note[];
  settings: Record<string, unknown>;
}

export interface PortableBackupEnvelope {
  format: typeof PORTABLE_BACKUP_FORMAT;
  version: typeof PORTABLE_BACKUP_VERSION;
  exportedAt: string;
  encrypted: boolean;
  data?: PortableBackupData;
  kdf?: {
    alg: "PBKDF2-SHA256";
    iterations: number;
    salt: string;
  };
  cipher?: {
    alg: "AES-GCM-256";
    iv: string;
    ciphertext: string;
  };
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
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

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

async function deriveBackupKey(
  passphrase: string,
  salt: Uint8Array,
  iterations: number,
  usage: KeyUsage[],
): Promise<CryptoKey> {
  const baseKey = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(passphrase),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: toArrayBuffer(salt),
      iterations,
      hash: "SHA-256",
    },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    usage,
  );
}

export async function exportPortableBackup(
  payload: PortableBackupData,
  optionalPassphrase?: string,
): Promise<string> {
  const trimmedPass = optionalPassphrase?.trim() ?? "";
  const exportedAt = new Date().toISOString();

  if (!trimmedPass) {
    const envelope: PortableBackupEnvelope = {
      format: PORTABLE_BACKUP_FORMAT,
      version: PORTABLE_BACKUP_VERSION,
      exportedAt,
      encrypted: false,
      data: payload,
    };
    return JSON.stringify(envelope, null, 2);
  }

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveBackupKey(trimmedPass, salt, PBKDF2_ITERATIONS, ["encrypt"]);
  const plaintext = new TextEncoder().encode(JSON.stringify(payload));
  const encryptedBuf = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: toArrayBuffer(iv) },
    key,
    toArrayBuffer(plaintext),
  );

  const envelope: PortableBackupEnvelope = {
    format: PORTABLE_BACKUP_FORMAT,
    version: PORTABLE_BACKUP_VERSION,
    exportedAt,
    encrypted: true,
    kdf: {
      alg: "PBKDF2-SHA256",
      iterations: PBKDF2_ITERATIONS,
      salt: bytesToBase64(salt),
    },
    cipher: {
      alg: "AES-GCM-256",
      iv: bytesToBase64(iv),
      ciphertext: bytesToBase64(new Uint8Array(encryptedBuf)),
    },
  };
  return JSON.stringify(envelope, null, 2);
}

function validateBackupData(candidate: unknown): PortableBackupData {
  if (!candidate || typeof candidate !== "object") {
    throw new Error("Backup payload is malformed.");
  }
  const obj = candidate as Partial<PortableBackupData>;
  if (!Array.isArray(obj.chats) || !Array.isArray(obj.notes)) {
    throw new Error("Backup is missing chats or notes arrays.");
  }
  const messagesMap =
    obj.messagesMap && typeof obj.messagesMap === "object"
      ? (obj.messagesMap as Record<string, ChatMessage[]>)
      : {};
  const settings =
    obj.settings && typeof obj.settings === "object"
      ? (obj.settings as Record<string, unknown>)
      : {};
  return {
    chats: obj.chats,
    messagesMap,
    notes: obj.notes,
    settings,
  };
}

export async function importPortableBackup(
  rawJson: string,
  optionalPassphrase?: string,
): Promise<PortableBackupData> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error("Invalid .uqz.json backup file.");
  }

  if (!parsed || typeof parsed !== "object") {
    throw new Error("Invalid backup envelope.");
  }

  const envelope = parsed as Partial<PortableBackupEnvelope>;
  if (
    envelope.format !== PORTABLE_BACKUP_FORMAT ||
    envelope.version !== PORTABLE_BACKUP_VERSION
  ) {
    throw new Error("Unsupported backup format or version.");
  }

  if (!envelope.encrypted) {
    return validateBackupData(envelope.data);
  }

  const trimmedPass = optionalPassphrase?.trim() ?? "";
  if (!trimmedPass) {
    throw new Error("This backup is encrypted. Enter the export passphrase to restore.");
  }
  if (!envelope.kdf?.salt || !envelope.cipher?.iv || !envelope.cipher?.ciphertext) {
    throw new Error("Encrypted backup is missing cryptographic metadata.");
  }

  const salt = base64ToBytes(envelope.kdf.salt);
  const iv = base64ToBytes(envelope.cipher.iv);
  const ciphertext = base64ToBytes(envelope.cipher.ciphertext);
  const iterations =
    typeof envelope.kdf.iterations === "number" && envelope.kdf.iterations >= 10_000
      ? envelope.kdf.iterations
      : PBKDF2_ITERATIONS;

  try {
    const key = await deriveBackupKey(trimmedPass, salt, iterations, ["decrypt"]);
    const decryptedBuf = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: toArrayBuffer(iv) },
      key,
      toArrayBuffer(ciphertext),
    );
    const decoded = JSON.parse(new TextDecoder().decode(new Uint8Array(decryptedBuf)));
    return validateBackupData(decoded);
  } catch {
    throw new Error("Could not decrypt backup. Check your passphrase and try again.");
  }
}

/**
 * Pure retention filter for Auto-Purge Old Messages.
 * When `retentionDays` is 0 (Off), all messages are preserved.
 */
export function filterExpiredMessages<T extends { timestamp: number }>(
  messages: T[],
  retentionDays: number,
  nowMs = Date.now(),
): { kept: T[]; removedCount: number } {
  if (!Number.isFinite(retentionDays) || retentionDays <= 0) {
    return { kept: messages, removedCount: 0 };
  }
  const cutoffMs = nowMs - retentionDays * 24 * 60 * 60 * 1000;
  const kept = messages.filter((msg) => msg.timestamp >= cutoffMs);
  return { kept, removedCount: messages.length - kept.length };
}
