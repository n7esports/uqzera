import { initCrypto } from "./crypto";

export const PACKET_BUCKETS = [256, 1024, 4096, 16384] as const;

export type SignatureDomain =
  | "uqzera:msg:v2"
  | "uqzera:receipt:v1"
  | "uqzera:pop:v1"
  | "uqzera:poll:v1";

/**
 * Pads a UTF-8 plaintext payload into a fixed size bucket (256B, 1KB, 4KB, 16KB,
 * or next 4KB multiple) using a 4-byte big-endian length header + zero padding.
 */
export function padPayloadToBucket(plaintext: Uint8Array): Uint8Array {
  const needed = 4 + plaintext.byteLength;
  let targetSize: number = PACKET_BUCKETS[PACKET_BUCKETS.length - 1];
  const found = PACKET_BUCKETS.find((b) => b >= needed);
  if (found !== undefined) {
    targetSize = found;
  } else {
    targetSize = Math.ceil(needed / 4096) * 4096;
  }
  const out = new Uint8Array(targetSize);
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  view.setUint32(0, plaintext.byteLength, false);
  out.set(plaintext, 4);
  return out;
}

export function unpadPayloadFromBucket(padded: Uint8Array): Uint8Array {
  if (padded.byteLength < 4) {
    throw new Error("Invalid padded payload: too short.");
  }
  const view = new DataView(padded.buffer, padded.byteOffset, padded.byteLength);
  const length = view.getUint32(0, false);
  if (4 + length > padded.byteLength) {
    throw new Error("Invalid padded payload: length exceeds buffer.");
  }
  return padded.slice(4, 4 + length);
}

export interface AeadMetadata {
  senderPubKey: string;
  recipientPubKey: string;
  messageId: string;
  protocolVersion: "v2";
  timestamp: number;
}

function toSodiumBytes(
  sodium: Awaited<ReturnType<typeof initCrypto>>,
  input: Uint8Array,
): Uint8Array {
  const out = sodium.randombytes_buf(input.byteLength);
  out.set(input);
  return out;
}

function safeZero(
  sodium: Awaited<ReturnType<typeof initCrypto>>,
  buf: Uint8Array,
): void {
  try {
    sodium.memzero(buf);
  } catch {
    buf.fill(0);
  }
}

function buildAeadAdditionalData(
  sodium: Awaited<ReturnType<typeof initCrypto>>,
  meta: AeadMetadata,
): Uint8Array {
  const canonical = `${meta.protocolVersion}|${meta.senderPubKey}|${meta.recipientPubKey}|${meta.messageId}|${meta.timestamp}`;
  return toSodiumBytes(sodium, new TextEncoder().encode(canonical));
}

/**
 * AEAD XChaCha20-Poly1305 encryption binding envelope metadata as AAD so a
 * blind relay cannot swap headers, reroute ciphertext, or downgrade versions.
 */
export async function encryptAeadV2(
  plaintext: Uint8Array,
  key: Uint8Array,
  meta: AeadMetadata,
): Promise<{ nonce: Uint8Array; ciphertext: Uint8Array }> {
  const sodium = await initCrypto();
  const nonce = sodium.randombytes_buf(
    sodium.crypto_aead_xchacha20poly1305_ietf_NPUBBYTES,
  );
  const aad = buildAeadAdditionalData(sodium, meta);
  const padded = padPayloadToBucket(plaintext);
  const paddedSodium = toSodiumBytes(sodium, padded);
  const keySodium = toSodiumBytes(sodium, key);
  try {
    const ciphertext = sodium.crypto_aead_xchacha20poly1305_ietf_encrypt(
      paddedSodium,
      aad,
      null,
      nonce,
      keySodium,
    );
    return { nonce, ciphertext };
  } finally {
    safeZero(sodium, padded);
    safeZero(sodium, paddedSodium);
    safeZero(sodium, keySodium);
    safeZero(sodium, aad);
  }
}

export async function decryptAeadV2(
  ciphertext: Uint8Array,
  nonce: Uint8Array,
  key: Uint8Array,
  meta: AeadMetadata,
): Promise<Uint8Array> {
  const sodium = await initCrypto();
  const aad = buildAeadAdditionalData(sodium, meta);
  const ctSodium = toSodiumBytes(sodium, ciphertext);
  const nonceSodium = toSodiumBytes(sodium, nonce);
  const keySodium = toSodiumBytes(sodium, key);
  try {
    const padded = sodium.crypto_aead_xchacha20poly1305_ietf_decrypt(
      null,
      ctSodium,
      aad,
      nonceSodium,
      keySodium,
    );
    try {
      return unpadPayloadFromBucket(padded);
    } finally {
      safeZero(sodium, padded);
    }
  } finally {
    safeZero(sodium, keySodium);
    safeZero(sodium, aad);
  }
}

/**
 * Explicit ASCII domain-separated Ed25519 signatures to prevent cross-protocol
 * signature reuse across messages, receipts, PoP challenges, and polls.
 */
export async function signWithDomain(
  domain: SignatureDomain,
  payload: Uint8Array,
  signingPrivateKey: Uint8Array,
): Promise<Uint8Array> {
  const sodium = await initCrypto();
  const prefix = sodium.from_string(`${domain}:`);
  const framed = new Uint8Array(prefix.byteLength + payload.byteLength);
  framed.set(prefix, 0);
  framed.set(payload, prefix.byteLength);
  try {
    return sodium.crypto_sign_detached(framed, signingPrivateKey);
  } finally {
    safeZero(sodium, framed);
  }
}

export async function verifyWithDomain(
  domain: SignatureDomain,
  payload: Uint8Array,
  signature: Uint8Array,
  signingPublicKey: Uint8Array,
): Promise<boolean> {
  const sodium = await initCrypto();
  const prefix = sodium.from_string(`${domain}:`);
  const framed = new Uint8Array(prefix.byteLength + payload.byteLength);
  framed.set(prefix, 0);
  framed.set(payload, prefix.byteLength);
  try {
    return sodium.crypto_sign_verify_detached(signature, framed, signingPublicKey);
  } catch {
    return false;
  } finally {
    safeZero(sodium, framed);
  }
}

/**
 * Rolling anti-replay tracker for (senderPubKey, messageId) tuples.
 */
export class SeenEnvelopeTracker {
  private readonly seen = new Set<string>();
  private readonly maxEntries: number;

  constructor(maxEntries = 10_000) {
    this.maxEntries = maxEntries;
  }

  /** Returns true if this (sender, messageId) has already been seen (replay). */
  checkAndRecord(senderPubKey: string, messageId: string): boolean {
    const key = `${senderPubKey}:${messageId}`;
    if (this.seen.has(key)) return true;
    this.seen.add(key);
    if (this.seen.size > this.maxEntries) {
      const oldest = this.seen.values().next().value;
      if (oldest !== undefined) this.seen.delete(oldest);
    }
    return false;
  }

  clear(): void {
    this.seen.clear();
  }
}

/**
 * Cross-tab Web Locks serialization for critical IndexedDB/vault/ratchet writes.
 * Falls back gracefully when navigator.locks is unavailable.
 */
export async function withVaultLock<T>(
  task: () => Promise<T>,
  lockName = "uqzera-vault-lock",
): Promise<T> {
  if (
    typeof navigator !== "undefined" &&
    navigator.locks &&
    typeof navigator.locks.request === "function"
  ) {
    return navigator.locks.request(lockName, { mode: "exclusive" }, async () => task());
  }
  return task();
}

/**
 * Validates external URLs strictly allowing https: and mailto: schemes.
 * Blocks javascript:, data:, vbscript:, file:, and malformed URLs.
 */
export function validateSafeExternalUrl(rawUrl: string): string | null {
  if (!rawUrl || typeof rawUrl !== "string") return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol === "https:" || parsed.protocol === "mailto:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

const MAX_IMPORT_BYTES = 25 * 1024 * 1024;

function stripDangerousKeys(value: unknown): unknown {
  if (!value || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(stripDangerousKeys);
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(value as Record<string, unknown>)) {
    if (key === "__proto__" || key === "constructor" || key === "prototype") {
      continue;
    }
    out[key] = stripDangerousKeys((value as Record<string, unknown>)[key]);
  }
  return out;
}

/**
 * Dry-run schema & size-cap validator + prototype-pollution sanitizer for
 * .uqz.json / .uqz.enc backup imports before mutating IndexedDB.
 */
export function validateAndSanitizeBackupImport(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("Invalid backup structure: expected a JSON object.");
  }
  const serialized = JSON.stringify(raw);
  if (serialized.length > MAX_IMPORT_BYTES) {
    throw new Error("Backup exceeds maximum allowed import size (25 MB).");
  }
  const sanitized = stripDangerousKeys(raw) as Record<string, unknown>;
  if (
    sanitized.chats !== undefined &&
    !Array.isArray(sanitized.chats)
  ) {
    throw new Error("Invalid backup schema: chats must be an array.");
  }
  if (
    sanitized.notes !== undefined &&
    !Array.isArray(sanitized.notes)
  ) {
    throw new Error("Invalid backup schema: notes must be an array.");
  }
  return sanitized;
}

/**
 * Copies sensitive text to the clipboard and schedules an automatic wipe
 * after `clearAfterMs` (default 30s). Returns a cancel handle.
 */
export async function copyWithAutoClear(
  text: string,
  clearAfterMs = 30_000,
): Promise<{ copied: boolean; cancel: () => void }> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const cancel = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  };
  if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) {
    return { copied: false, cancel };
  }
  try {
    await navigator.clipboard.writeText(text);
    if (clearAfterMs > 0) {
      timer = setTimeout(() => {
        timer = null;
        void navigator.clipboard.writeText("").catch(() => {});
      }, clearAfterMs);
    }
    return { copied: true, cancel };
  } catch {
    return { copied: false, cancel };
  }
}
