import { initCrypto } from "./crypto";
import { validateAndSanitizeBackupImport } from "./securityHardening";

export interface EncryptedBackupEnvelopeV1 {
  format: "uqzera-backup-enc-v1";
  salt: string;
  iv: string;
  ciphertext: string;
}

export interface EncryptedBackupEnvelopeV2 {
  format: "uqzera-backup-enc-v2";
  kdf: "argon2id13";
  salt: string;
  nonce: string;
  ciphertext: string;
}

export type EncryptedBackupEnvelope =
  | EncryptedBackupEnvelopeV1
  | EncryptedBackupEnvelopeV2;

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array {
  return Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
}

async function deriveAesKeyV1(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(passphrase),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  const saltCopy = new Uint8Array(salt.byteLength);
  saltCopy.set(salt);
  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: saltCopy.buffer,
      iterations: 150_000,
    },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

/**
 * Encrypts a backup payload using libsodium Argon2id + XChaCha20-Poly1305 AEAD
 * (uqzera-backup-enc-v2), zeroing temporary key buffers inside finally.
 */
export async function encryptBackupPayload(
  payload: unknown,
  passphrase: string,
): Promise<EncryptedBackupEnvelopeV2> {
  if (!passphrase || passphrase.length < 6) {
    throw new Error("Backup passphrase must be at least 6 characters.");
  }
  const sodium = await initCrypto();
  const salt = sodium.randombytes_buf(sodium.crypto_pwhash_SALTBYTES);
  const nonce = sodium.randombytes_buf(
    sodium.crypto_aead_xchacha20poly1305_ietf_NPUBBYTES,
  );
  const key = sodium.crypto_pwhash(
    sodium.crypto_aead_xchacha20poly1305_ietf_KEYBYTES,
    passphrase,
    salt,
    sodium.crypto_pwhash_OPSLIMIT_INTERACTIVE,
    sodium.crypto_pwhash_MEMLIMIT_INTERACTIVE,
    sodium.crypto_pwhash_ALG_ARGON2ID13,
  );
  const toSodiumBytes = (src: Uint8Array): Uint8Array => {
    const out = sodium.randombytes_buf(src.byteLength);
    out.set(src);
    return out;
  };
  const aad = toSodiumBytes(new TextEncoder().encode("uqzera-backup-enc-v2"));
  const plaintext = toSodiumBytes(new TextEncoder().encode(JSON.stringify(payload)));
  try {
    const ciphertext = sodium.crypto_aead_xchacha20poly1305_ietf_encrypt(
      plaintext,
      aad,
      null,
      nonce,
      key,
    );
    return {
      format: "uqzera-backup-enc-v2",
      kdf: "argon2id13",
      salt: toBase64(salt),
      nonce: toBase64(nonce),
      ciphertext: toBase64(ciphertext),
    };
  } finally {
    try { sodium.memzero(key); } catch { key.fill(0); }
    try { sodium.memzero(plaintext); } catch { plaintext.fill(0); }
    try { sodium.memzero(aad); } catch { aad.fill(0); }
  }
}

/**
 * Decrypts both v2 (Argon2id + XChaCha20-Poly1305) and legacy v1 (PBKDF2 + AES-GCM)
 * backups and runs dry-run schema validation + prototype-pollution sanitization.
 */
export async function decryptBackupPayload<T = unknown>(
  envelope: EncryptedBackupEnvelope,
  passphrase: string,
): Promise<T> {
  if (!envelope || typeof envelope !== "object") {
    throw new Error("Unsupported encrypted backup format.");
  }

  if (envelope.format === "uqzera-backup-enc-v2") {
    const sodium = await initCrypto();
    const toSodiumBytes = (src: Uint8Array): Uint8Array => {
      const out = sodium.randombytes_buf(src.byteLength);
      out.set(src);
      return out;
    };
    const salt = toSodiumBytes(fromBase64(envelope.salt));
    const nonce = toSodiumBytes(fromBase64(envelope.nonce));
    const ciphertext = toSodiumBytes(fromBase64(envelope.ciphertext));
    const key = sodium.crypto_pwhash(
      sodium.crypto_aead_xchacha20poly1305_ietf_KEYBYTES,
      passphrase,
      salt,
      sodium.crypto_pwhash_OPSLIMIT_INTERACTIVE,
      sodium.crypto_pwhash_MEMLIMIT_INTERACTIVE,
      sodium.crypto_pwhash_ALG_ARGON2ID13,
    );
    const aad = toSodiumBytes(new TextEncoder().encode("uqzera-backup-enc-v2"));
    try {
      const decrypted = sodium.crypto_aead_xchacha20poly1305_ietf_decrypt(
        null,
        ciphertext,
        aad,
        nonce,
        key,
      );
      try {
        const parsed = JSON.parse(new TextDecoder().decode(decrypted));
        return validateAndSanitizeBackupImport(parsed) as T;
      } finally {
        try { sodium.memzero(decrypted); } catch { decrypted.fill(0); }
      }
    } finally {
      try { sodium.memzero(key); } catch { key.fill(0); }
      try { sodium.memzero(aad); } catch { aad.fill(0); }
    }
  }

  if (envelope.format === "uqzera-backup-enc-v1") {
    const salt = fromBase64(envelope.salt);
    const iv = fromBase64(envelope.iv);
    const ciphertext = fromBase64(envelope.ciphertext);
    const key = await deriveAesKeyV1(passphrase, salt);
    const ivCopy = new Uint8Array(iv.byteLength);
    ivCopy.set(iv);
    const ctCopy = new Uint8Array(ciphertext.byteLength);
    ctCopy.set(ciphertext);
    const decrypted = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: ivCopy.buffer },
      key,
      ctCopy.buffer,
    );
    const parsed = JSON.parse(new TextDecoder().decode(decrypted));
    return validateAndSanitizeBackupImport(parsed) as T;
  }

  throw new Error("Unsupported encrypted backup format.");
}
