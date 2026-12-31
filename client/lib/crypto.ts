export interface IdentityKeys {
  signingPublicKey: Uint8Array;
  signingPrivateKey: Uint8Array;
  encryptionPublicKey: Uint8Array;
  encryptionPrivateKey: Uint8Array;
}

export interface EncryptedPayload {
  ciphertext: Uint8Array;
  nonce: Uint8Array;
}

type Sodium = typeof import("libsodium-wrappers-sumo").default;

let initialization: Promise<Sodium> | undefined;
let loadedSodium: Sodium | undefined;

export function initCrypto(): Promise<Sodium> {
  initialization ??= import("libsodium-wrappers-sumo")
    .then(async ({ default: sodium }) => {
      await sodium.ready;
      loadedSodium = sodium;
      return sodium;
    })
    .catch((error) => {
      initialization = undefined;
      throw error;
    });
  return initialization;
}

/**
 * Zeroes a sensitive Uint8Array using libsodium's `memzero` when available,
 * falling back to `.fill(0)` for cross-realm jsdom Uint8Arrays or before
 * libsodium initialization.
 */
export function zeroMemory(
  buf: Uint8Array | undefined | null,
  sodium: Sodium | undefined = loadedSodium,
): void {
  if (!buf || buf.byteLength === 0) return;
  if (sodium) {
    try {
      sodium.memzero(buf);
      return;
    } catch {
      // Cross-realm Uint8Array (e.g. jsdom) or unsupported buffer type: fall back.
    }
  }
  buf.fill(0);
}

export async function generateIdentity(): Promise<IdentityKeys> {
  const crypto = await initCrypto();
  const signing = crypto.crypto_sign_keypair();
  const encryption = crypto.crypto_box_keypair();

  return {
    signingPublicKey: signing.publicKey,
    signingPrivateKey: signing.privateKey,
    encryptionPublicKey: encryption.publicKey,
    encryptionPrivateKey: encryption.privateKey,
  };
}

export async function deriveVaultKey(
  passphrase: string,
  salt: Uint8Array,
): Promise<Uint8Array> {
  const crypto = await initCrypto();
  if (salt.length !== crypto.crypto_pwhash_SALTBYTES) {
    throw new Error(
      `Vault salt must be ${crypto.crypto_pwhash_SALTBYTES} bytes.`,
    );
  }
  if (passphrase.length === 0) {
    throw new Error("A non-empty passphrase is required.");
  }

  return crypto.crypto_pwhash(
    crypto.crypto_secretbox_KEYBYTES,
    passphrase,
    salt,
    crypto.crypto_pwhash_OPSLIMIT_MODERATE,
    crypto.crypto_pwhash_MEMLIMIT_MODERATE,
    crypto.crypto_pwhash_ALG_ARGON2ID13,
  );
}

export async function encryptPayload(
  plaintext: Uint8Array,
  recipientPubKey: Uint8Array,
  senderPrivKey: Uint8Array,
): Promise<EncryptedPayload> {
  const crypto = await initCrypto();
  const nonce = crypto.randombytes_buf(crypto.crypto_box_NONCEBYTES);
  const ciphertext = crypto.crypto_box_easy(
    plaintext,
    nonce,
    recipientPubKey,
    senderPrivKey,
  );

  return { ciphertext, nonce };
}

export async function decryptPayload(
  ciphertext: Uint8Array,
  nonce: Uint8Array,
  senderPubKey: Uint8Array,
  recipientPrivKey: Uint8Array,
): Promise<Uint8Array> {
  const crypto = await initCrypto();
  return crypto.crypto_box_open_easy(
    ciphertext,
    nonce,
    senderPubKey,
    recipientPrivKey,
  );
}

export async function signMessage(
  message: Uint8Array,
  privateKey: Uint8Array,
): Promise<Uint8Array> {
  const crypto = await initCrypto();
  return crypto.crypto_sign_detached(message, privateKey);
}

export async function verifySignature(
  message: Uint8Array,
  signature: Uint8Array,
  publicKey: Uint8Array,
): Promise<boolean> {
  const crypto = await initCrypto();
  return crypto.crypto_sign_verify_detached(signature, message, publicKey);
}

export async function encryptVaultPayload(
  plaintext: Uint8Array,
  vaultKey: Uint8Array,
): Promise<EncryptedPayload> {
  const crypto = await initCrypto();
  const nonce = crypto.randombytes_buf(crypto.crypto_secretbox_NONCEBYTES);
  const ciphertext = crypto.crypto_secretbox_easy(
    new Uint8Array(plaintext),
    nonce,
    new Uint8Array(vaultKey),
  );

  return { ciphertext, nonce };
}

export async function decryptVaultPayload(
  ciphertext: Uint8Array,
  nonce: Uint8Array,
  vaultKey: Uint8Array,
): Promise<Uint8Array> {
  const crypto = await initCrypto();
  return crypto.crypto_secretbox_open_easy(
    new Uint8Array(ciphertext),
    new Uint8Array(nonce),
    new Uint8Array(vaultKey),
  );
}

// ============================================================================
// UQZERA VAULT PROTOCOL v1.11.3 Phase 1:
// 1. Crockford Base32 + CRC-10/ATM (poly = 0x233, MSB-first, init = 0x000)
// 2. C-26 WebAuthn PRF single-ceremony assertion verification & HKDF derivation
// ============================================================================

const CROCKFORD_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const CRC10_ATM_POLY = 0x233;
const CRC10_ATM_MASK = 0x3ff;

const CROCKFORD_DECODE_MAP: Record<string, number> = (() => {
  const map: Record<string, number> = Object.create(null);
  for (let i = 0; i < CROCKFORD_ALPHABET.length; i += 1) {
    const ch = CROCKFORD_ALPHABET[i];
    map[ch] = i;
    map[ch.toLowerCase()] = i;
  }
  map.O = 0;
  map.o = 0;
  map.I = 1;
  map.i = 1;
  map.L = 1;
  map.l = 1;
  return map;
})();

export class RecoveryCodeError extends Error {
  readonly code: "INVALID_RECOVERY_CODE_LENGTH" | "INVALID_RECOVERY_CODE_CHAR" | "INVALID_RECOVERY_CODE_PAD" | "RECOVERY_CODE_CRC_MISMATCH";
  constructor(
    code: "INVALID_RECOVERY_CODE_LENGTH" | "INVALID_RECOVERY_CODE_CHAR" | "INVALID_RECOVERY_CODE_PAD" | "RECOVERY_CODE_CRC_MISMATCH",
    message: string,
  ) {
    super(message);
    this.name = "RecoveryCodeError";
    this.code = code;
  }
}

/**
 * Computes 10-bit CRC-10/ATM (`poly = 0x233`, MSB-first, `init = 0x000`,
 * `refIn = false`, `refOut = false`, `xorOut = 0x000`).
 */
export function computeCrc10Atm(data: Uint8Array): number {
  let crc = 0;
  for (let i = 0; i < data.byteLength; i += 1) {
    crc ^= (data[i] & 0xff) << 2;
    for (let bit = 0; bit < 8; bit += 1) {
      if ((crc & 0x200) !== 0) {
        crc = ((crc << 1) ^ CRC10_ATM_POLY) & CRC10_ATM_MASK;
      } else {
        crc = (crc << 1) & CRC10_ATM_MASK;
      }
    }
  }
  return crc & CRC10_ATM_MASK;
}

/**
 * Encodes a 128-bit (16-byte) recovery key into 28 uppercase Crockford Base32
 * characters grouped as `XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX`:
 * `128-bit key || 10-bit CRC-10/ATM || 2 zero-pad bits = 140 bits = 28 * 5-bit chars`.
 */
export function encodeRecoveryCodeCrockford(key16Bytes: Uint8Array): string {
  if (key16Bytes.byteLength !== 16) {
    throw new RecoveryCodeError("INVALID_RECOVERY_CODE_LENGTH", "Recovery code payload must be 16 bytes (128 bits).");
  }
  const crc = computeCrc10Atm(key16Bytes);
  let bits = BigInt(0);
  for (let i = 0; i < 16; i += 1) {
    bits = (bits << BigInt(8)) | BigInt(key16Bytes[i]);
  }
  // Append 10-bit CRC and 2 trailing zero pad bits -> 140 bits total
  bits = (bits << BigInt(12)) | (BigInt(crc) << BigInt(2));

  const chars: string[] = new Array(28);
  for (let idx = 27; idx >= 0; idx -= 1) {
    const quintet = Number(bits & BigInt(0x1f));
    chars[idx] = CROCKFORD_ALPHABET[quintet];
    bits >>= BigInt(5);
  }

  const groups: string[] = [];
  for (let g = 0; g < 28; g += 4) {
    groups.push(chars.slice(g, g + 4).join(""));
  }
  return groups.join("-");
}

/**
 * Decodes and validates a 28-character Crockford Base32 recovery code:
 * - Normalizes `O/o -> 0`, `I/i/L/l -> 1`, strips `-` and whitespace.
 * - Rejects excluded characters (`U`/`u` or symbols), non-zero 2-bit trailing pad,
 *   and CRC-10/ATM mismatches.
 */
export function decodeRecoveryCodeCrockford(code: string): Uint8Array {
  if (typeof code !== "string") {
    throw new RecoveryCodeError("INVALID_RECOVERY_CODE_LENGTH", "Recovery code must be a string.");
  }
  const cleaned = code.replace(/[-\s]/g, "");
  if (cleaned.length !== 28) {
    throw new RecoveryCodeError(
      "INVALID_RECOVERY_CODE_LENGTH",
      `Expected 28 Crockford Base32 characters, got ${cleaned.length}.`,
    );
  }

  let bits = BigInt(0);
  for (let i = 0; i < 28; i += 1) {
    const ch = cleaned[i];
    const val = CROCKFORD_DECODE_MAP[ch];
    if (val === undefined) {
      throw new RecoveryCodeError(
        "INVALID_RECOVERY_CODE_CHAR",
        `Invalid Crockford Base32 character '${ch}' at index ${i}.`,
      );
    }
    bits = (bits << BigInt(5)) | BigInt(val);
  }

  const padBits = Number(bits & BigInt(0x03));
  if (padBits !== 0) {
    throw new RecoveryCodeError(
      "INVALID_RECOVERY_CODE_PAD",
      "Non-zero trailing padding bits in recovery code.",
    );
  }

  const suppliedCrc = Number((bits >> BigInt(2)) & BigInt(CRC10_ATM_MASK));
  let keyBits = bits >> BigInt(12);

  const out = new Uint8Array(16);
  for (let i = 15; i >= 0; i -= 1) {
    out[i] = Number(keyBits & BigInt(0xff));
    keyBits >>= BigInt(8);
  }

  const expectedCrc = computeCrc10Atm(out);
  if (suppliedCrc !== expectedCrc) {
    zeroMemory(out);
    throw new RecoveryCodeError(
      "RECOVERY_CODE_CRC_MISMATCH",
      "Recovery code failed CRC-10/ATM checksum verification.",
    );
  }

  return out;
}

// ============================================================================
// C-26: WebAuthn PRF Single-Ceremony Evaluation, Full Assertion Verification,
// Strict 32-Byte Output Check, Distinct HKDF Labels, and memzero
// ============================================================================

export const PRF_UNLOCK_HKDF_LABEL = "uqzera:v1.9:unlock-prf";
export const PRF_ROOT_HKDF_LABEL = "uqzera:v1.9:root-prf";

export type WebAuthnPrfPurpose = "unlock" | "root";

export class WebAuthnPrfError extends Error {
  readonly code:
    | "WEBAUTHN_UNSUPPORTED"
    | "WEBAUTHN_CEREMONY_ABORTED"
    | "WEBAUTHN_CLIENT_DATA_INVALID"
    | "WEBAUTHN_AUTH_DATA_INVALID"
    | "WEBAUTHN_FLAGS_MISSING"
    | "WEBAUTHN_SIGNATURE_INVALID"
    | "WEBAUTHN_PRF_LENGTH_INVALID";
  constructor(
    code:
      | "WEBAUTHN_UNSUPPORTED"
      | "WEBAUTHN_CEREMONY_ABORTED"
      | "WEBAUTHN_CLIENT_DATA_INVALID"
      | "WEBAUTHN_AUTH_DATA_INVALID"
      | "WEBAUTHN_FLAGS_MISSING"
      | "WEBAUTHN_SIGNATURE_INVALID"
      | "WEBAUTHN_PRF_LENGTH_INVALID",
    message: string,
  ) {
    super(message);
    this.name = "WebAuthnPrfError";
    this.code = code;
  }
}

export interface StoredPrfCredentialRecord {
  credentialId: Uint8Array;
  rpId: string;
  expectedOrigin: string;
  algorithm: "EdDSA" | "ES256";
  /** 32-byte raw Ed25519 key for EdDSA, or 65-byte uncompressed / SPKI DER key for ES256 */
  publicKeyBytes: Uint8Array;
  lastSignCount?: number;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function constantTimeEquals(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) return false;
  let diff = 0;
  for (let i = 0; i < a.byteLength; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

function toBufferCopy(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  return copy.buffer;
}

function isArrayBufferLike(val: unknown): val is ArrayBuffer {
  return (
    val instanceof ArrayBuffer ||
    Object.prototype.toString.call(val) === "[object ArrayBuffer]"
  );
}

function extractBytes(input: ArrayBuffer | ArrayBufferView | null | undefined): Uint8Array | null {
  if (!input) return null;
  if (ArrayBuffer.isView(input)) {
    const out = new Uint8Array(input.byteLength);
    out.set(new Uint8Array(input.buffer, input.byteOffset, input.byteLength));
    return out;
  }
  if (isArrayBufferLike(input)) {
    const view = new Uint8Array(input);
    const out = new Uint8Array(view.byteLength);
    out.set(view);
    return out;
  }
  return null;
}

/**
 * Converts an ASN.1 DER-encoded ECDSA signature (`SEQUENCE { INTEGER r, INTEGER s }`)
 * into raw 64-byte IEEE P1363 `(r || s)` if needed for WebCrypto P-256 verification.
 */
function normalizeEcdsaP256Signature(sig: Uint8Array): Uint8Array {
  if (sig.byteLength === 64) return sig;
  if (sig.byteLength < 8 || sig[0] !== 0x30) return sig;
  let offset = 2;
  if ((sig[1] & 0x80) !== 0) {
    const lenBytes = sig[1] & 0x7f;
    offset = 2 + lenBytes;
  }
  if (sig[offset] !== 0x02) return sig;
  const rLen = sig[offset + 1];
  const rStart = offset + 2;
  const rBytes = sig.subarray(rStart, rStart + rLen);
  const sTagOffset = rStart + rLen;
  if (sig[sTagOffset] !== 0x02) return sig;
  const sLen = sig[sTagOffset + 1];
  const sStart = sTagOffset + 2;
  const sBytes = sig.subarray(sStart, sStart + sLen);

  const out = new Uint8Array(64);
  const rTrim = rBytes.byteLength > 32 ? rBytes.subarray(rBytes.byteLength - 32) : rBytes;
  const sTrim = sBytes.byteLength > 32 ? sBytes.subarray(sBytes.byteLength - 32) : sBytes;
  out.set(rTrim, 32 - rTrim.byteLength);
  out.set(sTrim, 64 - sTrim.byteLength);
  return out;
}

export async function verifyWebAuthnAssertion(params: {
  credential: StoredPrfCredentialRecord;
  expectedChallenge: Uint8Array;
  clientDataJSON: Uint8Array;
  authenticatorData: Uint8Array;
  signature: Uint8Array;
}): Promise<{ signCount: number }> {
  // 1. Validate clientDataJSON: type === "webauthn.get", challenge, origin
  let clientData: unknown;
  try {
    clientData = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(params.clientDataJSON));
  } catch {
    throw new WebAuthnPrfError("WEBAUTHN_CLIENT_DATA_INVALID", "Malformed clientDataJSON.");
  }
  if (typeof clientData !== "object" || clientData === null) {
    throw new WebAuthnPrfError("WEBAUTHN_CLIENT_DATA_INVALID", "clientDataJSON must be an object.");
  }
  const cd = clientData as Record<string, unknown>;
  if (cd.type !== "webauthn.get") {
    throw new WebAuthnPrfError("WEBAUTHN_CLIENT_DATA_INVALID", "clientDataJSON type must be 'webauthn.get'.");
  }
  if (cd.origin !== params.credential.expectedOrigin) {
    throw new WebAuthnPrfError("WEBAUTHN_CLIENT_DATA_INVALID", "clientDataJSON origin mismatch.");
  }
  const expectedChallengeB64Url = toBase64Url(params.expectedChallenge);
  if (typeof cd.challenge !== "string") {
    throw new WebAuthnPrfError("WEBAUTHN_CLIENT_DATA_INVALID", "Missing challenge in clientDataJSON.");
  }
  const challengeMatch = constantTimeEquals(
    new TextEncoder().encode(cd.challenge),
    new TextEncoder().encode(expectedChallengeB64Url),
  );
  if (!challengeMatch) {
    throw new WebAuthnPrfError("WEBAUTHN_CLIENT_DATA_INVALID", "clientDataJSON challenge mismatch.");
  }

  // 2. Validate authenticatorData: length >= 37, rpIdHash, UP (0x01) and UV (0x04)
  if (params.authenticatorData.byteLength < 37) {
    throw new WebAuthnPrfError("WEBAUTHN_AUTH_DATA_INVALID", "authenticatorData shorter than 37 bytes.");
  }
  const rpIdBytes = new TextEncoder().encode(params.credential.rpId);
  const expectedRpIdHash = new Uint8Array(
    await crypto.subtle.digest("SHA-256", toBufferCopy(rpIdBytes)),
  );
  const actualRpIdHash = params.authenticatorData.subarray(0, 32);
  if (!constantTimeEquals(actualRpIdHash, expectedRpIdHash)) {
    throw new WebAuthnPrfError("WEBAUTHN_AUTH_DATA_INVALID", "authenticatorData rpIdHash mismatch.");
  }

  const flags = params.authenticatorData[32];
  const userPresent = (flags & 0x01) !== 0;
  const userVerified = (flags & 0x04) !== 0;
  if (!userPresent || !userVerified) {
    throw new WebAuthnPrfError(
      "WEBAUTHN_FLAGS_MISSING",
      "WebAuthn assertion requires both User Presence (UP) and User Verification (UV).",
    );
  }

  const signCount =
    ((params.authenticatorData[33] << 24) >>> 0) +
    (params.authenticatorData[34] << 16) +
    (params.authenticatorData[35] << 8) +
    params.authenticatorData[36];
  if (
    params.credential.lastSignCount !== undefined &&
    (params.credential.lastSignCount > 0 || signCount > 0) &&
    signCount <= params.credential.lastSignCount
  ) {
    throw new WebAuthnPrfError("WEBAUTHN_AUTH_DATA_INVALID", "WebAuthn authenticator signCount did not advance.");
  }

  // 3. Verify cryptographic signature over authenticatorData || SHA-256(clientDataJSON)
  const clientDataHash = new Uint8Array(
    await crypto.subtle.digest("SHA-256", toBufferCopy(params.clientDataJSON)),
  );
  const signedPayload = new Uint8Array(params.authenticatorData.byteLength + 32);
  signedPayload.set(params.authenticatorData, 0);
  signedPayload.set(clientDataHash, params.authenticatorData.byteLength);

  let sigValid = false;
  if (params.credential.algorithm === "EdDSA") {
    sigValid = await verifySignature(
      signedPayload,
      params.signature,
      params.credential.publicKeyBytes,
    );
  } else {
    try {
      const format = params.credential.publicKeyBytes.byteLength === 65 ? "raw" : "spki";
      const ecKey = await crypto.subtle.importKey(
        format,
        toBufferCopy(params.credential.publicKeyBytes),
        { name: "ECDSA", namedCurve: "P-256" },
        false,
        ["verify"],
      );
      const rawSig = normalizeEcdsaP256Signature(params.signature);
      sigValid = await crypto.subtle.verify(
        { name: "ECDSA", hash: "SHA-256" },
        ecKey,
        toBufferCopy(rawSig),
        toBufferCopy(signedPayload),
      );
    } catch {
      sigValid = false;
    }
  }

  if (!sigValid) {
    throw new WebAuthnPrfError("WEBAUTHN_SIGNATURE_INVALID", "WebAuthn assertion signature failed verification.");
  }

  return { signCount };
}

/**
 * Derives a 32-byte slot wrapping key from a strictly 32-byte `prfOut` using
 * HKDF-SHA256 with distinct normative info labels:
 * - `unlock`: `"uqzera:v1.9:unlock-prf"`
 * - `root`:   `"uqzera:v1.9:root-prf"`
 */
export async function derivePrfWrappingKey(params: {
  prfOut: Uint8Array;
  hkdfSalt: Uint8Array;
  purpose: WebAuthnPrfPurpose;
}): Promise<Uint8Array> {
  if (!(params.prfOut instanceof Uint8Array) || params.prfOut.byteLength !== 32) {
    throw new WebAuthnPrfError(
      "WEBAUTHN_PRF_LENGTH_INVALID",
      `WebAuthn PRF output must be strictly 32 bytes; received ${params.prfOut?.byteLength ?? 0}.`,
    );
  }
  if (params.hkdfSalt.byteLength < 16) {
    throw new Error("HKDF salt for PRF wrapping key must be at least 16 bytes.");
  }

  const label = params.purpose === "root" ? PRF_ROOT_HKDF_LABEL : PRF_UNLOCK_HKDF_LABEL;
  const infoBytes = new TextEncoder().encode(label);
  const ikmBuf = toBufferCopy(params.prfOut);
  try {
    const baseKey = await crypto.subtle.importKey("raw", ikmBuf, "HKDF", false, ["deriveBits"]);
    const bits = await crypto.subtle.deriveBits(
      {
        name: "HKDF",
        hash: "SHA-256",
        salt: toBufferCopy(params.hkdfSalt),
        info: toBufferCopy(infoBytes),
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
 * Executes a single-ceremony `navigator.credentials.get()` WebAuthn PRF evaluation (C-26):
 * - Calls `credentials.get` exactly ONCE.
 * - Verifies full assertion (`rpIdHash`, `UP`, `UV`, `challenge`, `origin`, signature).
 * - Enforces strict `prfOut.byteLength === 32` (rejects missing, empty, or non-32B outputs).
 * - Derives the distinct `"unlock"` (`uqzera:v1.9:unlock-prf`) or `"root"` (`uqzera:v1.9:root-prf`)
 *   32-byte wrapping key, and best-effort zeroes `prfOut` in `finally` via `sodium.memzero`.
 */
export async function evaluateWebAuthnPrfCeremony(params: {
  credential: StoredPrfCredentialRecord;
  prfSalt: Uint8Array;
  hkdfSalt: Uint8Array;
  purpose: WebAuthnPrfPurpose;
  challenge?: Uint8Array;
  credentialsGet?: (_options?: CredentialRequestOptions) => Promise<Credential | null>;
}): Promise<{ wrappingKey: Uint8Array; signCount: number }> {
  const sodium = await initCrypto();
  const getFn =
    params.credentialsGet ??
    (typeof navigator !== "undefined" && navigator.credentials?.get
      ? navigator.credentials.get.bind(navigator.credentials)
      : null);

  if (!getFn) {
    throw new WebAuthnPrfError("WEBAUTHN_UNSUPPORTED", "WebAuthn navigator.credentials.get is unavailable.");
  }

  const challenge = params.challenge
    ? new Uint8Array(params.challenge)
    : crypto.getRandomValues(new Uint8Array(32));

  // Single WebAuthn ceremony
  const rawCred = await getFn({
    publicKey: {
      challenge: toBufferCopy(challenge),
      rpId: params.credential.rpId,
      allowCredentials: [
        {
          type: "public-key",
          id: toBufferCopy(params.credential.credentialId),
        },
      ],
      userVerification: "required",
      timeout: 60_000,
      extensions: {
        prf: {
          eval: {
            first: toBufferCopy(params.prfSalt),
          },
        },
      } as AuthenticationExtensionsClientInputs,
    },
  });

  if (!rawCred) {
    throw new WebAuthnPrfError("WEBAUTHN_CEREMONY_ABORTED", "WebAuthn PRF ceremony was cancelled or returned null.");
  }

  const pubKeyCred = rawCred as PublicKeyCredential;
  const response = pubKeyCred.response as AuthenticatorAssertionResponse;
  const clientDataBytes = extractBytes(response?.clientDataJSON);
  const authDataBytes = extractBytes(response?.authenticatorData);
  const sigBytes = extractBytes(response?.signature);

  if (!clientDataBytes || !authDataBytes || !sigBytes) {
    throw new WebAuthnPrfError("WEBAUTHN_AUTH_DATA_INVALID", "Assertion response is missing required byte fields.");
  }

  const { signCount } = await verifyWebAuthnAssertion({
    credential: params.credential,
    expectedChallenge: challenge,
    clientDataJSON: clientDataBytes,
    authenticatorData: authDataBytes,
    signature: sigBytes,
  });

  const extResults = (
    typeof pubKeyCred.getClientExtensionResults === "function"
      ? pubKeyCred.getClientExtensionResults()
      : {}
  ) as { prf?: { results?: { first?: ArrayBuffer | ArrayBufferView } } };

  const rawFirst = extResults?.prf?.results?.first;
  const prfOut = extractBytes(rawFirst);
  try {
    if (!prfOut || prfOut.byteLength !== 32) {
      throw new WebAuthnPrfError(
        "WEBAUTHN_PRF_LENGTH_INVALID",
        `Expected 32-byte WebAuthn PRF output, received ${prfOut?.byteLength ?? 0} bytes.`,
      );
    }
    // Zero original ArrayBuffer in-place if the browser returned a mutable ArrayBuffer
    if (isArrayBufferLike(rawFirst)) {
      zeroMemory(new Uint8Array(rawFirst), sodium);
    } else if (rawFirst && ArrayBuffer.isView(rawFirst)) {
      zeroMemory(new Uint8Array(rawFirst.buffer, rawFirst.byteOffset, rawFirst.byteLength), sodium);
    }

    const wrappingKey = await derivePrfWrappingKey({
      prfOut,
      hkdfSalt: params.hkdfSalt,
      purpose: params.purpose,
    });
    return { wrappingKey, signCount };
  } finally {
    zeroMemory(prfOut, sodium);
    zeroMemory(challenge, sodium);
  }
}

