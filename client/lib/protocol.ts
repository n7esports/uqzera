import {
  compareBytesLexicographic,
  concatBytes,
  encodeDeterministicCbor,
  lengthPrefixU16,
  toNativeBytes,
} from "./cbor";
import {
  initCrypto,
  signMessage,
  verifySignature,
  zeroMemory,
  type IdentityKeys,
} from "./crypto";
import {
  decryptAeadV2,
  encryptAeadV2,
  padPayloadToBucket,
  SeenEnvelopeTracker,
  signWithDomain,
  unpadPayloadFromBucket,
  verifyWithDomain,
  type AeadMetadata,
} from "./securityHardening";

const seenEnvelopes = new SeenEnvelopeTracker();

export function resetSeenEnvelopes(): void {
  seenEnvelopes.clear();
}

export type PayloadType = "text" | "image" | "file" | "system";

/**
 * Attachments travel inside the same end-to-end encrypted envelope as the
 * message body: the bytes are read on-device, base64-encoded and sealed by the
 * conversation ratchet. The relay only ever sees ciphertext — there is no
 * plaintext upload server. The size cap keeps the sealed payload inside the
 * relay's per-message broadcast limit.
 */
export interface MessageAttachment {
  name: string;
  mime: string;
  size: number;
  data: string;
}

export interface InnerPayload {
  type: PayloadType;
  content: string;
  ephemeralTimer?: number;
  attachment?: MessageAttachment;
  replyTo?: { id: string; alias: string; excerpt: string };
  sealedSenderPubKey?: string;
}

const REPLY_REF_MAX_EXCERPT = 200;

export function isValidReplyRef(
  value: unknown,
): value is { id: string; alias: string; excerpt: string } {
  return (
    typeof value === "object" &&
    value !== null &&
    "id" in value &&
    typeof value.id === "string" &&
    value.id.length > 0 &&
    value.id.length <= 100 &&
    "alias" in value &&
    typeof value.alias === "string" &&
    value.alias.length <= 200 &&
    "excerpt" in value &&
    typeof value.excerpt === "string" &&
    value.excerpt.length <= REPLY_REF_MAX_EXCERPT
  );
}

export const MAX_ATTACHMENT_BYTES = 700 * 1024;

const ATTACHMENT_DATA_URL = /^data:([a-z0-9.+-]+\/[a-z0-9.+-]+);base64,[A-Za-z0-9+/]+={0,2}$/i;
const INLINE_IMAGE_MIME_RE = /^image\/(?:png|jpeg|webp|gif)$/i;
const INLINE_IMAGE_DATA_URL =
  /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/i;

export function isDataUrl(url: string): boolean {
  return INLINE_IMAGE_DATA_URL.test(url);
}

export function isInlineRenderableImage(mime: string): boolean {
  return INLINE_IMAGE_MIME_RE.test(mime);
}

function isSafeAttachmentDataUrl(mime: string, data: string): boolean {
  const match = ATTACHMENT_DATA_URL.exec(data);
  if (!match || match[1].toLowerCase() !== mime.toLowerCase()) return false;
  if (isInlineRenderableImage(mime)) return isDataUrl(data);
  return !/^(?:image\/svg\+xml|text\/html|application\/xhtml\+xml|application\/javascript)$/i.test(
    mime,
  );
}

export function isValidAttachment(value: unknown): value is MessageAttachment {
  return (
    typeof value === "object" &&
    value !== null &&
    "name" in value &&
    typeof value.name === "string" &&
    value.name.length > 0 &&
    value.name.length <= 200 &&
    "mime" in value &&
    typeof value.mime === "string" &&
    value.mime.length > 0 &&
    value.mime.length <= 120 &&
    "size" in value &&
    typeof value.size === "number" &&
    Number.isSafeInteger(value.size) &&
    value.size >= 0 &&
    value.size <= MAX_ATTACHMENT_BYTES &&
    "data" in value &&
    typeof value.data === "string" &&
    isSafeAttachmentDataUrl(value.mime, value.data)
  );
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Human-readable body line stored/shown for an attachment message. */
export function describeAttachment(attachment: MessageAttachment): string {
  const label = attachment.mime.startsWith("image/")
    ? "Photo"
    : attachment.mime.startsWith("video/")
      ? "Video"
      : attachment.mime.startsWith("audio/")
        ? "Audio"
        : "File";
  return `${label}: ${attachment.name} (${formatFileSize(attachment.size)})`;
}

export interface Envelope {
  recipientPubKey: string;
  ephemeralPubKey: string;
  nonce: string;
  ciphertext: string;
  timestamp: number;
  // Sender-side ratchet counter for this message. Lets the receiver
  // derive-and-skip over a gap instead of desyncing permanently when a
  // message is dropped or arrives out of order.
  counter: number;
}

export interface SignedEnvelope {
  type: "message";
  id: string;
  senderPubKey: string;
  senderEncryptionPubKey: string;
  recipientSigningPubKey?: string;
  signature: string;
  envelope: Envelope;
}

export type RatchetDirection = "send" | "receive";

export interface RatchetSession {
  remotePubKey: string;
  sendChainKey: Uint8Array;
  receiveChainKey: Uint8Array;
  sendCounter: number;
  receiveCounter: number;
  // Message keys skipped over during a receive gap, keyed by counter. Bounded
  // to MAX_SKIPPED_KEYS and persisted so they survive a reload.
  skippedKeys?: Map<number, Uint8Array>;
  // Optional X25519 Double Ratchet state (present on v2 double-ratchet sessions).
  rootKey?: Uint8Array;
  dhSendPrivateKey?: Uint8Array;
  dhSendPublicKey?: Uint8Array;
  dhRecvPublicKey?: Uint8Array | null;
  prevSendChainLength?: number;
  // Skipped message keys keyed by "<base64(dhPubKey)>:<counter>", bounded to
  // MAX_DOUBLE_RATCHET_SKIPPED_KEYS with FIFO eviction.
  drSkippedKeys?: Map<string, Uint8Array>;
}

export const MAX_DOUBLE_RATCHET_SKIPPED_KEYS = 1_000;

export interface DoubleRatchetSession extends RatchetSession {
  rootKey: Uint8Array;
  dhSendPrivateKey: Uint8Array;
  dhSendPublicKey: Uint8Array;
  dhRecvPublicKey: Uint8Array | null;
  prevSendChainLength: number;
  drSkippedKeys: Map<string, Uint8Array>;
  sessionId?: string;
  sessionGeneration?: bigint;
  lastResetCounter?: number;
}

export interface DoubleRatchetHeader {
  dhPubKey: string;
  prevChainLength: number;
  counter: number;
}

export interface DoubleRatchetEnvelope {
  protocolVersion: "v2";
  id: string;
  senderPubKey: string;
  recipientPubKey: string;
  timestamp: number;
  header: DoubleRatchetHeader;
  nonce: string;
  ciphertext: string;
  signature: string;
}

export const EPHEMERAL_TIMERS = [
  5_000,
  60_000,
  3_600_000,
  86_400_000,
  604_800_000,
] as const;

export function isEphemeralExpired(
  timestamp: number,
  ephemeralTimer: number | undefined,
  now = Date.now(),
): boolean {
  return (
    ephemeralTimer !== undefined &&
    Number.isSafeInteger(timestamp) &&
    timestamp >= 0 &&
    Number.isSafeInteger(now) &&
    now >= 0 &&
    EPHEMERAL_TIMERS.some((timer) => timer === ephemeralTimer) &&
    now >= timestamp &&
    now - timestamp >= ephemeralTimer
  );
}

export function getExpiredMessageIds(
  messages: Array<{
    id: string;
    timestamp: number;
    ephemeralTimer?: number;
  }>,
  now = Date.now(),
): string[] {
  return messages
    .filter((message) =>
      isEphemeralExpired(message.timestamp, message.ephemeralTimer, now),
    )
    .map((message) => message.id);
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder("utf-8", { fatal: true });

/**
 * Decodes decrypted bytes as UTF-8. A fatal decode here means the sender's
 * payload was not valid UTF-8 — surface that specifically instead of letting
 * it masquerade as a generic envelope-processing failure.
 */
function decodeUtf8(bytes: Uint8Array): string {
  try {
    return textDecoder.decode(bytes);
  } catch {
    throw new Error("Envelope payload is not valid UTF-8");
  }
}

export function encodeBytes(bytes: Uint8Array): string {
  return bytesToBase64(bytes);
}

export function decodeBytes(encoded: string): Uint8Array {
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)) {
    throw new Error("Invalid base64-encoded cryptographic data.");
  }
  const binary = atob(encoded);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function joinBytes(...parts: Uint8Array[]): Uint8Array {
  const length = parts.reduce((total, part) => total + part.length, 0);
  const result = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}

function toSodiumBytes(
  sodium: Awaited<ReturnType<typeof initCrypto>>,
  input: Uint8Array,
): Uint8Array {
  const out = sodium.randombytes_buf(input.byteLength);
  out.set(input);
  return out;
}

function isValidPayload(payload: InnerPayload): boolean {
  return (
    ["text", "image", "file", "system"].includes(payload.type) &&
    typeof payload.content === "string" &&
    payload.content.length <= 10_000_000 &&
    (payload.ephemeralTimer === undefined ||
      EPHEMERAL_TIMERS.includes(
        payload.ephemeralTimer as (typeof EPHEMERAL_TIMERS)[number],
      )) &&
    (payload.attachment === undefined || isValidAttachment(payload.attachment)) &&
    (payload.replyTo === undefined || isValidReplyRef(payload.replyTo))
  );
}

function buildEnvelopeAad(
  recipientPubKey: string,
  ephemeralPubKey: string,
  timestamp: number,
  counter: number,
): Uint8Array {
  return textEncoder.encode(
    JSON.stringify({
      v: "uqzera-envelope-v1",
      recipientPubKey,
      ephemeralPubKey,
      timestamp,
      counter,
    }),
  );
}

function canonicalizeEnvelope(envelope: Envelope): Envelope {
  return {
    recipientPubKey: envelope.recipientPubKey,
    ephemeralPubKey: envelope.ephemeralPubKey,
    nonce: envelope.nonce,
    ciphertext: envelope.ciphertext,
    timestamp: envelope.timestamp,
    counter: envelope.counter,
  };
}

export async function buildEnvelope(
  payload: InnerPayload,
  recipientPublicKey: Uint8Array,
  sessionKey?: Uint8Array,
  timestamp = Date.now(),
  counter = 0,
): Promise<Envelope> {
  const sodium = await initCrypto();
  if (!isValidPayload(payload)) {
    throw new Error("Invalid message payload or ephemeral timer.");
  }
  if (recipientPublicKey.length !== sodium.crypto_box_PUBLICKEYBYTES) {
    throw new Error("Recipient encryption key has an invalid length.");
  }
  if (
    !Number.isSafeInteger(timestamp) ||
    timestamp < 0 ||
    !Number.isSafeInteger(counter) ||
    counter < 0
  ) {
    throw new Error("Message timestamp and counter must be non-negative integers.");
  }

  const contentKey =
    sessionKey?.slice() ??
    sodium.randombytes_buf(sodium.crypto_aead_xchacha20poly1305_ietf_KEYBYTES);
  if (contentKey.length !== sodium.crypto_aead_xchacha20poly1305_ietf_KEYBYTES) {
    zeroMemory(contentKey, sodium);
    throw new Error("Session key has an invalid length.");
  }

  let plaintext: Uint8Array | undefined;
  let paddedPlaintext: Uint8Array | undefined;
  try {
    const sealedKey = sodium.crypto_box_seal(contentKey, recipientPublicKey);
    const ephemeralPubKey = sealedKey.slice(
      0,
      sodium.crypto_box_PUBLICKEYBYTES,
    );
    const recipientPubKeyEncoded = encodeBytes(recipientPublicKey);
    const ephemeralPubKeyEncoded = encodeBytes(ephemeralPubKey);
    const nonce = sodium.randombytes_buf(
      sodium.crypto_aead_xchacha20poly1305_ietf_NPUBBYTES,
    );
    const aad = toSodiumBytes(
      sodium,
      buildEnvelopeAad(
        recipientPubKeyEncoded,
        ephemeralPubKeyEncoded,
        timestamp,
        counter,
      ),
    );
    plaintext = textEncoder.encode(JSON.stringify(payload));
    paddedPlaintext = toSodiumBytes(sodium, padPayloadToBucket(plaintext));
    const contentCiphertext = sodium.crypto_aead_xchacha20poly1305_ietf_encrypt(
      paddedPlaintext,
      aad,
      null,
      nonce,
      contentKey,
    );
    const ciphertext = joinBytes(
      sealedKey.slice(sodium.crypto_box_PUBLICKEYBYTES),
      contentCiphertext,
    );
    return {
      recipientPubKey: recipientPubKeyEncoded,
      ephemeralPubKey: ephemeralPubKeyEncoded,
      nonce: encodeBytes(nonce),
      ciphertext: encodeBytes(ciphertext),
      timestamp,
      counter,
    };
  } finally {
    zeroMemory(contentKey, sodium);
    zeroMemory(plaintext, sodium);
    zeroMemory(paddedPlaintext, sodium);
  }
}

export async function openEnvelope(
  envelope: Envelope,
  recipientIdentity: Pick<IdentityKeys, "encryptionPublicKey" | "encryptionPrivateKey">,
  expectedSessionKey?: Uint8Array,
): Promise<InnerPayload> {
  const sodium = await initCrypto();
  if (
    !Number.isSafeInteger(envelope.timestamp) ||
    envelope.timestamp < 0 ||
    !Number.isSafeInteger(envelope.counter) ||
    envelope.counter < 0
  ) {
    throw new Error("Encrypted envelope has invalid cryptographic fields.");
  }
  const recipientPublicKey = toSodiumBytes(sodium, decodeBytes(envelope.recipientPubKey));
  const ephemeralPubKey = toSodiumBytes(sodium, decodeBytes(envelope.ephemeralPubKey));
  const nonce = toSodiumBytes(sodium, decodeBytes(envelope.nonce));
  const ciphertext = toSodiumBytes(sodium, decodeBytes(envelope.ciphertext));

  const sealedKeyBodyLength =
    sodium.crypto_aead_xchacha20poly1305_ietf_KEYBYTES +
    sodium.crypto_box_SEALBYTES -
    sodium.crypto_box_PUBLICKEYBYTES;

  if (
    recipientPublicKey.length !== sodium.crypto_box_PUBLICKEYBYTES ||
    ephemeralPubKey.length !== sodium.crypto_box_PUBLICKEYBYTES ||
    recipientIdentity.encryptionPublicKey.length !==
      sodium.crypto_box_PUBLICKEYBYTES ||
    recipientIdentity.encryptionPrivateKey.length !==
      sodium.crypto_box_SECRETKEYBYTES ||
    nonce.length !== sodium.crypto_aead_xchacha20poly1305_ietf_NPUBBYTES ||
    ciphertext.length <
      sealedKeyBodyLength + sodium.crypto_aead_xchacha20poly1305_ietf_ABYTES
  ) {
    throw new Error("Encrypted envelope has invalid cryptographic fields.");
  }
  if (
    !sodium.memcmp(recipientPublicKey, recipientIdentity.encryptionPublicKey)
  ) {
    throw new Error("Envelope is addressed to a different recipient.");
  }

  const sealedKey = toSodiumBytes(
    sodium,
    joinBytes(ephemeralPubKey, ciphertext.slice(0, sealedKeyBodyLength)),
  );
  const contentKey = sodium.crypto_box_seal_open(
    sealedKey,
    recipientIdentity.encryptionPublicKey,
    recipientIdentity.encryptionPrivateKey,
  );
  if (contentKey.length !== sodium.crypto_aead_xchacha20poly1305_ietf_KEYBYTES) {
    zeroMemory(contentKey, sodium);
    throw new Error("Envelope contains an invalid session key.");
  }
  if (
    expectedSessionKey &&
    (expectedSessionKey.length !== contentKey.length ||
      !sodium.memcmp(contentKey, expectedSessionKey))
  ) {
    zeroMemory(contentKey, sodium);
    throw new Error("Envelope session key does not match the contact ratchet.");
  }

  const aad = toSodiumBytes(
    sodium,
    buildEnvelopeAad(
      envelope.recipientPubKey,
      envelope.ephemeralPubKey,
      envelope.timestamp,
      envelope.counter,
    ),
  );
  let plaintext: Uint8Array | undefined;
  let unpadded: Uint8Array | undefined;
  try {
    plaintext = sodium.crypto_aead_xchacha20poly1305_ietf_decrypt(
      null,
      toSodiumBytes(sodium, ciphertext.slice(sealedKeyBodyLength)),
      aad,
      nonce,
      contentKey,
    );
    // Detect bucket-padded payloads (4-byte big-endian length prefix) vs legacy unpadded JSON ('{')
    const jsonBytes =
      plaintext.byteLength >= 4 && plaintext[0] !== 0x7b
        ? (unpadded = unpadPayloadFromBucket(plaintext))
        : plaintext;
    const parsed: unknown = JSON.parse(decodeUtf8(jsonBytes));
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      !("type" in parsed) ||
      !("content" in parsed) ||
      (parsed.type !== "text" &&
        parsed.type !== "image" &&
        parsed.type !== "file" &&
        parsed.type !== "system") ||
      typeof parsed.content !== "string" ||
      parsed.content.length > 10_000_000 ||
      ("ephemeralTimer" in parsed &&
        parsed.ephemeralTimer !== undefined &&
        (typeof parsed.ephemeralTimer !== "number" ||
          !EPHEMERAL_TIMERS.includes(
            parsed.ephemeralTimer as (typeof EPHEMERAL_TIMERS)[number],
          )))
    ) {
      throw new Error("Envelope contains an invalid message payload.");
    }
    const payload: InnerPayload = {
      type: parsed.type,
      content: parsed.content,
    };
    if ("ephemeralTimer" in parsed && typeof parsed.ephemeralTimer === "number") {
      payload.ephemeralTimer = parsed.ephemeralTimer;
    }
    if ("attachment" in parsed && parsed.attachment !== undefined) {
      if (!isValidAttachment(parsed.attachment)) {
        throw new Error("Envelope contains an invalid attachment.");
      }
      payload.attachment = parsed.attachment;
    }
    if ("replyTo" in parsed && parsed.replyTo !== undefined) {
      if (!isValidReplyRef(parsed.replyTo)) {
        throw new Error("Envelope contains an invalid reply reference.");
      }
      payload.replyTo = parsed.replyTo;
    }
    return payload;
  } finally {
    zeroMemory(contentKey, sodium);
    zeroMemory(plaintext, sodium);
    zeroMemory(unpadded, sodium);
  }
}

export async function createRatchetSession(
  localPublicKey: Uint8Array,
  localPrivateKey: Uint8Array,
  remotePublicKey: Uint8Array,
): Promise<RatchetSession> {
  const sodium = await initCrypto();
  if (
    localPublicKey.length !== sodium.crypto_box_PUBLICKEYBYTES ||
    remotePublicKey.length !== sodium.crypto_box_PUBLICKEYBYTES ||
    localPrivateKey.length !== sodium.crypto_box_SECRETKEYBYTES
  ) {
    throw new Error("Contact session key material has an invalid length.");
  }

  const shared = sodium.crypto_box_beforenm(remotePublicKey, localPrivateKey);
  const localIsFirst =
    encodeBytes(localPublicKey) < encodeBytes(remotePublicKey);
  const firstPublicKey = localIsFirst ? localPublicKey : remotePublicKey;
  const secondPublicKey = localIsFirst ? remotePublicKey : localPublicKey;
  const root = sodium.crypto_generichash(
    64,
    joinBytes(
      textEncoder.encode("cloak-session-v1"),
      firstPublicKey,
      secondPublicKey,
    ),
    shared,
  );
  const firstToSecond = sodium.crypto_generichash(
    sodium.crypto_secretbox_KEYBYTES,
    textEncoder.encode("cloak-chain-v1|initiator-to-responder"),
    root,
  );
  const secondToFirst = sodium.crypto_generichash(
    sodium.crypto_secretbox_KEYBYTES,
    textEncoder.encode("cloak-chain-v1|responder-to-initiator"),
    root,
  );
  zeroMemory(shared, sodium);
  zeroMemory(root, sodium);

  return {
    remotePubKey: encodeBytes(remotePublicKey),
    sendChainKey: localIsFirst ? firstToSecond : secondToFirst,
    receiveChainKey: localIsFirst ? secondToFirst : firstToSecond,
    sendCounter: 0,
    receiveCounter: 0,
  };
}

export async function rotateSessionKey(
  session: RatchetSession,
  direction: RatchetDirection,
): Promise<{ messageKey: Uint8Array; session: RatchetSession }> {
  const sodium = await initCrypto();
  const chainKey =
    direction === "send" ? session.sendChainKey : session.receiveChainKey;
  const counter =
    direction === "send" ? session.sendCounter : session.receiveCounter;
  if (chainKey.length !== sodium.crypto_secretbox_KEYBYTES) {
    throw new Error("Ratchet chain key has an invalid length.");
  }
  if (!Number.isSafeInteger(counter) || counter < 0) {
    throw new Error("Ratchet counter must be a non-negative integer.");
  }
  const encodedCounter = new Uint8Array(8);
  new DataView(encodedCounter.buffer).setBigUint64(0, BigInt(counter), false);
  const messageKey = sodium.crypto_generichash(
    sodium.crypto_secretbox_KEYBYTES,
    joinBytes(textEncoder.encode("cloak-message-key-v1"), encodedCounter),
    chainKey,
  );
  const nextChainKey = sodium.crypto_generichash(
    sodium.crypto_secretbox_KEYBYTES,
    joinBytes(textEncoder.encode("cloak-chain-step-v1"), encodedCounter),
    chainKey,
  );
  zeroMemory(chainKey, sodium);

  return {
    messageKey,
    session: {
      ...session,
      ...(direction === "send"
        ? { sendChainKey: nextChainKey, sendCounter: counter + 1 }
        : { receiveChainKey: nextChainKey, receiveCounter: counter + 1 }),
    },
  };
}

/**
 * Receiver-side derive-and-skip over a gap in the receive chain.
 *
 * The current ratchet advances receiveCounter on every message, so a single
 * dropped/out-of-order envelope permanently desyncs the conversation. When an
 * incoming envelope carries a counter ahead of the current receiveCounter,
 * step the chain forward to that counter, stashing each skipped message key
 * keyed by its counter so a late-arriving envelope can still be decrypted
 * with its own key.
 *
 * The skip map is bounded (MAX_SKIPPED_KEYS): an envelope whose counter is
 * beyond the current counter + the bound is rejected rather than silently
 * fast-forwarding to the end of the chain.
 */
export const MAX_SKIPPED_KEYS = 128;

export interface DeriveAndSkipResult {
  messageKey: Uint8Array;
  session: RatchetSession;
  skippedKeys: Array<[number, number[]]>;
}

export async function deriveAndSkipReceiveKey(
  session: RatchetSession,
  targetCounter: number,
  existingSkipped: Map<number, Uint8Array> = session.skippedKeys ?? new Map(),
): Promise<DeriveAndSkipResult> {
  const sodium = await initCrypto();
  if (
    !Number.isSafeInteger(targetCounter) ||
    targetCounter < 0 ||
    !Number.isSafeInteger(session.receiveCounter) ||
    session.receiveCounter < 0
  ) {
    throw new Error("Envelope counter is out of the tolerated skip range.");
  }

  let current = session;
  const skippedKeys: Array<[number, number[]]> = [];
  const mergedSkipped = new Map<number, Uint8Array>(
    Array.from(existingSkipped.entries(), ([counter, key]) => [
      counter,
      key.slice(),
    ]),
  );

  // Fast path: the exact key was already stashed from a previous skip.
  const cached = mergedSkipped.get(targetCounter);
  if (cached) {
    mergedSkipped.delete(targetCounter);
    return {
      messageKey: cached,
      session: {
        ...current,
        receiveCounter: Math.max(current.receiveCounter, targetCounter + 1),
        skippedKeys: mergedSkipped,
      },
      skippedKeys,
    };
  }

  if (
    targetCounter < session.receiveCounter ||
    targetCounter > session.receiveCounter + MAX_SKIPPED_KEYS
  ) {
    for (const key of mergedSkipped.values()) zeroMemory(key, sodium);
    throw new Error("Envelope counter is out of the tolerated skip range.");
  }

  while (current.receiveCounter < targetCounter) {
    const rotated = await rotateSessionKey(current, "receive");
    skippedKeys.push([current.receiveCounter, Array.from(rotated.messageKey)]);
    zeroMemory(rotated.messageKey, sodium);
    current = rotated.session;
  }
  const rotated = await rotateSessionKey(current, "receive");
  current = rotated.session;
  // Merge the freshly-stashed keys into the returned session so they persist
  // alongside the chain state (the caller saves this session).
  for (const [counter, key] of skippedKeys) {
    mergedSkipped.set(counter, Uint8Array.from(key));
  }
  while (mergedSkipped.size > MAX_SKIPPED_KEYS) {
    const oldest = mergedSkipped.keys().next().value;
    if (oldest === undefined) break;
    zeroMemory(mergedSkipped.get(oldest), sodium);
    mergedSkipped.delete(oldest);
  }
  return {
    messageKey: rotated.messageKey,
    session: { ...current, skippedKeys: mergedSkipped },
    skippedKeys,
  };
}

export async function signEnvelope(
  envelope: Envelope,
  identity: IdentityKeys,
  id: string,
  recipientSigningPubKey?: string,
): Promise<SignedEnvelope> {
  const sodium = await initCrypto();
  if (!id) {
    throw new Error("Signed envelope requires a non-empty message id.");
  }
  const canonicalEnvelope = canonicalizeEnvelope(envelope);
  const senderEncryptionPubKey = encodeBytes(identity.encryptionPublicKey);
  const canonicalPayload: {
    id: string;
    envelope: Envelope;
    senderEncryptionPubKey: string;
    recipientSigningPubKey?: string;
  } = { id, envelope: canonicalEnvelope, senderEncryptionPubKey };
  if (recipientSigningPubKey !== undefined) {
    const decodedRoutingKey = decodeBytes(recipientSigningPubKey);
    if (decodedRoutingKey.length !== sodium.crypto_sign_PUBLICKEYBYTES) {
      throw new Error("Recipient signing key has an invalid length.");
    }
    canonicalPayload.recipientSigningPubKey = recipientSigningPubKey;
  }
  const canonical = toSodiumBytes(
    sodium,
    textEncoder.encode(JSON.stringify(canonicalPayload)),
  );
  const signature = sodium.crypto_sign_detached(
    canonical,
    identity.signingPrivateKey,
  );
  const signed: SignedEnvelope = {
    type: "message",
    id,
    senderPubKey: encodeBytes(identity.signingPublicKey),
    senderEncryptionPubKey,
    signature: encodeBytes(signature),
    envelope: canonicalEnvelope,
  };
  if (recipientSigningPubKey !== undefined) {
    signed.recipientSigningPubKey = recipientSigningPubKey;
  }
  return signed;
}

export async function verifySignedEnvelope(
  packet: SignedEnvelope,
  options?: { checkReplay?: boolean },
): Promise<boolean> {
  const sodium = await initCrypto();
  try {
    if (
      packet.type !== "message" ||
      !packet.id ||
      typeof packet.envelope !== "object" ||
      packet.envelope === null ||
      !Number.isSafeInteger(packet.envelope.timestamp) ||
      packet.envelope.timestamp < 0 ||
      !Number.isSafeInteger(packet.envelope.counter) ||
      packet.envelope.counter < 0
    ) {
      return false;
    }
    const senderPublicKey = toSodiumBytes(sodium, decodeBytes(packet.senderPubKey));
    const senderEncryptionPublicKey = decodeBytes(packet.senderEncryptionPubKey);
    const signature = toSodiumBytes(sodium, decodeBytes(packet.signature));
    if (
      senderPublicKey.length !== sodium.crypto_sign_PUBLICKEYBYTES ||
      senderEncryptionPublicKey.length !== sodium.crypto_box_PUBLICKEYBYTES ||
      signature.length !== sodium.crypto_sign_BYTES
    ) {
      return false;
    }
    const canonicalEnvelope = canonicalizeEnvelope(packet.envelope);
    const canonicalPayload: {
      id: string;
      envelope: Envelope;
      senderEncryptionPubKey: string;
      recipientSigningPubKey?: string;
    } = {
      id: packet.id,
      envelope: canonicalEnvelope,
      senderEncryptionPubKey: packet.senderEncryptionPubKey,
    };
    if (packet.recipientSigningPubKey !== undefined) {
      if (typeof packet.recipientSigningPubKey !== "string") {
        return false;
      }
      const routingKeyBytes = decodeBytes(packet.recipientSigningPubKey);
      if (routingKeyBytes.length !== sodium.crypto_sign_PUBLICKEYBYTES) {
        return false;
      }
      canonicalPayload.recipientSigningPubKey = packet.recipientSigningPubKey;
    }
    const valid = sodium.crypto_sign_verify_detached(
      signature,
      toSodiumBytes(sodium, textEncoder.encode(JSON.stringify(canonicalPayload))),
      senderPublicKey,
    );
    if (!valid) return false;
    if (options?.checkReplay && seenEnvelopes.checkAndRecord(packet.senderPubKey, packet.id)) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * A typing indicator is a fire-and-forget control signal. It is deliberately
 * kept OUT of the message ratchet so a dropped signal can never desync the
 * conversation chain. It is still end-to-end protected: the state is sealed to
 * the recipient with an anonymous `crypto_box_seal` (so the relay only sees
 * ciphertext) and the whole packet is signed by the sender's Ed25519 identity
 * (so the recipient can authenticate who is typing).
 */
export type TypingState = "typing" | "stop";
export interface TypingSignal {
  type: "typing";
  id: string;
  senderPubKey: string;
  senderEncryptionPubKey: string;
  recipientPubKey: string;
  sealed: string;
  timestamp: number;
  signature: string;
}

export interface OpenTypingSignal {
  state: TypingState;
  senderEncryptionPubKey: string;
  timestamp: number;
}

export async function buildTypingSignal(
  state: TypingState,
  identity: IdentityKeys,
  recipientPublicKey: Uint8Array,
  timestamp = Date.now(),
): Promise<TypingSignal> {
  const sodium = await initCrypto();
  if (recipientPublicKey.length !== sodium.crypto_box_PUBLICKEYBYTES) {
    throw new Error("Typing recipient key has an invalid length.");
  }
  if (state !== "typing" && state !== "stop") {
    throw new Error("Typing signal state is invalid.");
  }
  if (!Number.isSafeInteger(timestamp) || timestamp < 0) {
    throw new Error("Typing signal timestamp must be a non-negative integer.");
  }
  const id = crypto.randomUUID();
  const senderEncryptionPubKey = encodeBytes(identity.encryptionPublicKey);
  const recipientPubKey = encodeBytes(recipientPublicKey);
  const plaintext = textEncoder.encode(JSON.stringify({ state, timestamp }));
  let sealed: Uint8Array | undefined;
  try {
    sealed = sodium.crypto_box_seal(plaintext, recipientPublicKey);
    const signature = sodium.crypto_sign_detached(
      textEncoder.encode(
        JSON.stringify({
          id,
          senderEncryptionPubKey,
          recipientPubKey,
          sealed: encodeBytes(sealed),
          timestamp,
        }),
      ),
      identity.signingPrivateKey,
    );
    return {
      type: "typing",
      id,
      senderPubKey: encodeBytes(identity.signingPublicKey),
      senderEncryptionPubKey,
      recipientPubKey,
      sealed: encodeBytes(sealed),
      timestamp,
      signature: encodeBytes(signature),
    };
  } finally {
    zeroMemory(plaintext, sodium);
  }
}

export async function verifyTypingSignal(signal: TypingSignal): Promise<boolean> {
  const sodium = await initCrypto();
  try {
    const senderPublicKey = decodeBytes(signal.senderPubKey);
    const senderEncryptionPublicKey = decodeBytes(signal.senderEncryptionPubKey);
    const recipientPublicKey = decodeBytes(signal.recipientPubKey);
    const signature = decodeBytes(signal.signature);
    if (
      signal.type !== "typing" ||
      senderPublicKey.length !== sodium.crypto_sign_PUBLICKEYBYTES ||
      senderEncryptionPublicKey.length !== sodium.crypto_box_PUBLICKEYBYTES ||
      recipientPublicKey.length !== sodium.crypto_box_PUBLICKEYBYTES ||
      signature.length !== sodium.crypto_sign_BYTES ||
      !signal.id ||
      !Number.isSafeInteger(signal.timestamp) ||
      signal.timestamp < 0
    ) {
      return false;
    }
    return sodium.crypto_sign_verify_detached(
      signature,
      textEncoder.encode(
        JSON.stringify({
          id: signal.id,
          senderEncryptionPubKey: signal.senderEncryptionPubKey,
          recipientPubKey: signal.recipientPubKey,
          sealed: signal.sealed,
          timestamp: signal.timestamp,
        }),
      ),
      senderPublicKey,
    );
  } catch {
    return false;
  }
}

export async function openTypingSignal(
  signal: TypingSignal,
  identity: Pick<IdentityKeys, "encryptionPublicKey" | "encryptionPrivateKey">,
): Promise<OpenTypingSignal> {
  const sodium = await initCrypto();
  if (!(await verifyTypingSignal(signal))) {
    throw new Error("Typing signal signature is invalid.");
  }
  const recipientPubKey = decodeBytes(signal.recipientPubKey);
  if (
    recipientPubKey.length !== identity.encryptionPublicKey.length ||
    !sodium.memcmp(recipientPubKey, identity.encryptionPublicKey)
  ) {
    throw new Error("Typing signal is addressed to a different recipient.");
  }
  const sealed = decodeBytes(signal.sealed);
  const plaintext = sodium.crypto_box_seal_open(
    sealed,
    identity.encryptionPublicKey,
    identity.encryptionPrivateKey,
  );
  try {
    const parsed: unknown = JSON.parse(decodeUtf8(plaintext));
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      !("state" in parsed) ||
      (parsed.state !== "typing" && parsed.state !== "stop") ||
      !("timestamp" in parsed) ||
      parsed.timestamp !== signal.timestamp
    ) {
      throw new Error("Typing signal contains an invalid payload.");
    }
    return {
      state: parsed.state,
      senderEncryptionPubKey: signal.senderEncryptionPubKey,
      timestamp: signal.timestamp,
    };
  } finally {
    zeroMemory(plaintext, sodium);
  }
}

/**
 * A delivery/read receipt is an out-of-band control signal, symmetric to
 * TypingSignal: it never touches the message ratchet, and it is signed by the
 * receiver's Ed25519 identity so the sender can authenticate that the party
 * who claims "delivered"/"read" actually holds the recipient's identity key.
 * Without the signature anyone who can reach the sender's inbox topic (the
 * topic name is derived from a public key) could forge delivery state.
 */
export type ReceiptStatus = "delivered" | "read";

export interface SignedReceipt {
  type: "receipt";
  id: string;
  messageId: string;
  status: ReceiptStatus;
  senderPubKey: string;
  senderEncryptionPubKey: string;
  recipientPubKey: string;
  timestamp: number;
  signature: string;
}

export async function buildSignedReceipt(
  messageId: string,
  status: ReceiptStatus,
  identity: IdentityKeys,
  recipientPublicKey: Uint8Array,
  timestamp = Date.now(),
): Promise<SignedReceipt> {
  const sodium = await initCrypto();
  if (
    !messageId ||
    recipientPublicKey.length !== sodium.crypto_box_PUBLICKEYBYTES ||
    (status !== "delivered" && status !== "read") ||
    !Number.isSafeInteger(timestamp) ||
    timestamp < 0
  ) {
    throw new Error("Invalid receipt parameters.");
  }
  const id = crypto.randomUUID();
  const senderEncryptionPubKey = encodeBytes(identity.encryptionPublicKey);
  const recipientPubKey = encodeBytes(recipientPublicKey);
  const signature = sodium.crypto_sign_detached(
    textEncoder.encode(
      JSON.stringify({
        id,
        messageId,
        status,
        senderEncryptionPubKey,
        recipientPubKey,
        timestamp,
      }),
    ),
    identity.signingPrivateKey,
  );
  return {
    type: "receipt",
    id,
    messageId,
    status,
    senderPubKey: encodeBytes(identity.signingPublicKey),
    senderEncryptionPubKey,
    recipientPubKey,
    timestamp,
    signature: encodeBytes(signature),
  };
}

export async function verifySignedReceipt(receipt: SignedReceipt): Promise<boolean> {
  const sodium = await initCrypto();
  try {
    const senderPublicKey = decodeBytes(receipt.senderPubKey);
    const senderEncryptionPublicKey = decodeBytes(receipt.senderEncryptionPubKey);
    const recipientPublicKey = decodeBytes(receipt.recipientPubKey);
    const signature = decodeBytes(receipt.signature);
    if (
      receipt.type !== "receipt" ||
      senderPublicKey.length !== sodium.crypto_sign_PUBLICKEYBYTES ||
      senderEncryptionPublicKey.length !== sodium.crypto_box_PUBLICKEYBYTES ||
      recipientPublicKey.length !== sodium.crypto_box_PUBLICKEYBYTES ||
      signature.length !== sodium.crypto_sign_BYTES ||
      !receipt.id ||
      !receipt.messageId ||
      !Number.isSafeInteger(receipt.timestamp) ||
      receipt.timestamp < 0 ||
      (receipt.status !== "delivered" && receipt.status !== "read")
    ) {
      return false;
    }
    return sodium.crypto_sign_verify_detached(
      signature,
      textEncoder.encode(
        JSON.stringify({
          id: receipt.id,
          messageId: receipt.messageId,
          status: receipt.status,
          senderEncryptionPubKey: receipt.senderEncryptionPubKey,
          recipientPubKey: receipt.recipientPubKey,
          timestamp: receipt.timestamp,
        }),
      ),
      senderPublicKey,
    );
  } catch {
    return false;
  }
}

export interface SignedEnvelopeV2 {
  protocolVersion: "v2";
  id: string;
  senderPubKey: string;
  recipientPubKey: string;
  timestamp: number;
  nonce: string;
  ciphertext: string;
  signature: string;
}

function buildEnvelopeV2SignatureBytes(
  envelope: Omit<SignedEnvelopeV2, "signature">,
): Uint8Array {
  return textEncoder.encode(
    JSON.stringify({
      protocolVersion: envelope.protocolVersion,
      id: envelope.id,
      senderPubKey: envelope.senderPubKey,
      recipientPubKey: envelope.recipientPubKey,
      timestamp: envelope.timestamp,
      nonce: envelope.nonce,
      ciphertext: envelope.ciphertext,
    }),
  );
}

/**
 * Encrypts and domain-signs a v2 protocol envelope using AEAD XChaCha20-Poly1305
 * with header-bound AAD, fixed bucket padding, and `uqzera:msg:v2` Ed25519 signing.
 */
export async function encryptEnvelopeV2(
  payload: InnerPayload,
  sessionKey: Uint8Array,
  senderIdentity: Pick<IdentityKeys, "signingPublicKey" | "signingPrivateKey">,
  recipientPubKey: string,
  id: string,
  timestamp = Date.now(),
): Promise<SignedEnvelopeV2> {
  const sodium = await initCrypto();
  if (!isValidPayload(payload)) {
    throw new Error("Invalid message payload or ephemeral timer.");
  }
  if (!id || !recipientPubKey || !Number.isSafeInteger(timestamp) || timestamp < 0) {
    throw new Error("Envelope v2 metadata is invalid.");
  }
  const senderPubKey = encodeBytes(senderIdentity.signingPublicKey);
  const meta: AeadMetadata = {
    senderPubKey,
    recipientPubKey,
    messageId: id,
    protocolVersion: "v2",
    timestamp,
  };
  const plaintext = textEncoder.encode(JSON.stringify(payload));
  try {
    const { nonce, ciphertext } = await encryptAeadV2(plaintext, sessionKey, meta);
    const unsigned: Omit<SignedEnvelopeV2, "signature"> = {
      protocolVersion: "v2",
      id,
      senderPubKey,
      recipientPubKey,
      timestamp,
      nonce: encodeBytes(nonce),
      ciphertext: encodeBytes(ciphertext),
    };
    const signature = await signWithDomain(
      "uqzera:msg:v2",
      buildEnvelopeV2SignatureBytes(unsigned),
      senderIdentity.signingPrivateKey,
    );
    return {
      ...unsigned,
      signature: encodeBytes(signature),
    };
  } finally {
    zeroMemory(plaintext, sodium);
  }
}

/**
 * Verifies domain-separated Ed25519 signature, rejects replayed (sender, id)
 * envelopes, and decrypts AEAD v2 ciphertext with header-bound AAD.
 */
export async function decryptEnvelopeV2(
  envelope: SignedEnvelopeV2,
  sessionKey: Uint8Array,
): Promise<InnerPayload> {
  const sodium = await initCrypto();
  if (
    envelope.protocolVersion !== "v2" ||
    !envelope.id ||
    !envelope.senderPubKey ||
    !envelope.recipientPubKey ||
    !Number.isSafeInteger(envelope.timestamp) ||
    envelope.timestamp < 0
  ) {
    throw new Error("Envelope v2 has invalid metadata.");
  }
  const senderSigningKey = decodeBytes(envelope.senderPubKey);
  const signature = decodeBytes(envelope.signature);
  const unsigned: Omit<SignedEnvelopeV2, "signature"> = {
    protocolVersion: "v2",
    id: envelope.id,
    senderPubKey: envelope.senderPubKey,
    recipientPubKey: envelope.recipientPubKey,
    timestamp: envelope.timestamp,
    nonce: envelope.nonce,
    ciphertext: envelope.ciphertext,
  };
  const sigValid = await verifyWithDomain(
    "uqzera:msg:v2",
    buildEnvelopeV2SignatureBytes(unsigned),
    signature,
    senderSigningKey,
  );
  if (!sigValid) {
    throw new Error("Envelope v2 signature is invalid.");
  }
  if (seenEnvelopes.checkAndRecord(envelope.senderPubKey, envelope.id)) {
    throw new Error("Replayed v2 envelope detected.");
  }
  const meta: AeadMetadata = {
    senderPubKey: envelope.senderPubKey,
    recipientPubKey: envelope.recipientPubKey,
    messageId: envelope.id,
    protocolVersion: "v2",
    timestamp: envelope.timestamp,
  };
  let plaintext: Uint8Array | undefined;
  try {
    plaintext = await decryptAeadV2(
      decodeBytes(envelope.ciphertext),
      decodeBytes(envelope.nonce),
      sessionKey,
      meta,
    );
    const parsed: unknown = JSON.parse(decodeUtf8(plaintext));
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      !("type" in parsed) ||
      !("content" in parsed) ||
      (parsed.type !== "text" &&
        parsed.type !== "image" &&
        parsed.type !== "file" &&
        parsed.type !== "system") ||
      typeof parsed.content !== "string" ||
      parsed.content.length > 10_000_000
    ) {
      throw new Error("Envelope v2 contains an invalid message payload.");
    }
    const payload: InnerPayload = {
      type: parsed.type,
      content: parsed.content,
    };
    if ("ephemeralTimer" in parsed && typeof parsed.ephemeralTimer === "number") {
      payload.ephemeralTimer = parsed.ephemeralTimer;
    }
    if ("attachment" in parsed && parsed.attachment !== undefined) {
      if (!isValidAttachment(parsed.attachment)) {
        throw new Error("Envelope v2 contains an invalid attachment.");
      }
      payload.attachment = parsed.attachment;
    }
    if ("replyTo" in parsed && parsed.replyTo !== undefined) {
      if (!isValidReplyRef(parsed.replyTo)) {
        throw new Error("Envelope v2 contains an invalid reply reference.");
      }
      payload.replyTo = parsed.replyTo;
    }
    return payload;
  } finally {
    zeroMemory(plaintext, sodium);
  }
}

const DR_ROOT_INFO = textEncoder.encode("uqzera-dr-root-v2");
const DR_CHAIN_MSG_BYTE = Uint8Array.of(0x01);
const DR_CHAIN_NEXT_BYTE = Uint8Array.of(0x02);

function hkdfRootStep(
  sodium: Awaited<ReturnType<typeof initCrypto>>,
  rootKey: Uint8Array,
  dhOutput: Uint8Array,
): { rootKey: Uint8Array; chainKey: Uint8Array } {
  const salt = toSodiumBytes(sodium, rootKey);
  const ikm = toSodiumBytes(sodium, dhOutput);
  let prk: Uint8Array | undefined;
  try {
    prk = sodium.crypto_auth_hmacsha256(ikm, salt);
    const t1Input = toSodiumBytes(
      sodium,
      joinBytes(DR_ROOT_INFO, Uint8Array.of(0x01)),
    );
    const newRootKey = sodium.crypto_auth_hmacsha256(t1Input, prk);
    const t2Input = toSodiumBytes(
      sodium,
      joinBytes(newRootKey, DR_ROOT_INFO, Uint8Array.of(0x02)),
    );
    const newChainKey = sodium.crypto_auth_hmacsha256(t2Input, prk);
    zeroMemory(t1Input, sodium);
    zeroMemory(t2Input, sodium);
    return { rootKey: newRootKey, chainKey: newChainKey };
  } finally {
    zeroMemory(salt, sodium);
    zeroMemory(ikm, sodium);
    zeroMemory(prk, sodium);
  }
}

function kdfChainStep(
  sodium: Awaited<ReturnType<typeof initCrypto>>,
  chainKey: Uint8Array,
): { messageKey: Uint8Array; nextChainKey: Uint8Array } {
  const keyBytes = toSodiumBytes(sodium, chainKey);
  try {
    const messageKey = sodium.crypto_auth_hmacsha256(DR_CHAIN_MSG_BYTE, keyBytes);
    const nextChainKey = sodium.crypto_auth_hmacsha256(DR_CHAIN_NEXT_BYTE, keyBytes);
    return { messageKey, nextChainKey };
  } finally {
    zeroMemory(keyBytes, sodium);
  }
}

function stashSkippedDrKey(
  map: Map<string, Uint8Array>,
  dhPubKeyB64: string,
  counter: number,
  messageKey: Uint8Array,
  sodium: Awaited<ReturnType<typeof initCrypto>>,
): void {
  const key = `${dhPubKeyB64}:${counter}`;
  const existing = map.get(key);
  if (existing) {
    zeroMemory(existing, sodium);
    map.delete(key);
  }
  map.set(key, messageKey);
  while (map.size > MAX_DOUBLE_RATCHET_SKIPPED_KEYS) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    zeroMemory(map.get(oldest), sodium);
    map.delete(oldest);
  }
}

function skipDoubleRatchetKeys(
  session: DoubleRatchetSession,
  untilCounter: number,
  sodium: Awaited<ReturnType<typeof initCrypto>>,
): DoubleRatchetSession {
  if (!Number.isSafeInteger(untilCounter) || untilCounter < 0) {
    throw new Error("Double Ratchet counter must be a non-negative integer.");
  }
  if (session.receiveChainKey.byteLength === 0 || !session.dhRecvPublicKey) {
    return session;
  }
  if (untilCounter < session.receiveCounter) {
    throw new Error("Double Ratchet message counter is behind the receive chain.");
  }
  if (untilCounter - session.receiveCounter > MAX_DOUBLE_RATCHET_SKIPPED_KEYS) {
    throw new Error("Double Ratchet skip limit exceeded.");
  }
  let receiveChainKey = session.receiveChainKey;
  let receiveCounter = session.receiveCounter;
  const dhPubB64 = encodeBytes(session.dhRecvPublicKey);
  while (receiveCounter < untilCounter) {
    const { messageKey, nextChainKey } = kdfChainStep(sodium, receiveChainKey);
    zeroMemory(receiveChainKey, sodium);
    stashSkippedDrKey(session.drSkippedKeys, dhPubB64, receiveCounter, messageKey, sodium);
    receiveChainKey = nextChainKey;
    receiveCounter += 1;
  }
  return {
    ...session,
    receiveChainKey,
    receiveCounter,
  };
}

function buildDoubleRatchetSignatureBytes(
  envelope: Omit<DoubleRatchetEnvelope, "signature">,
): Uint8Array {
  return textEncoder.encode(
    JSON.stringify({
      protocolVersion: envelope.protocolVersion,
      id: envelope.id,
      senderPubKey: envelope.senderPubKey,
      recipientPubKey: envelope.recipientPubKey,
      timestamp: envelope.timestamp,
      header: {
        dhPubKey: envelope.header.dhPubKey,
        prevChainLength: envelope.header.prevChainLength,
        counter: envelope.header.counter,
      },
      nonce: envelope.nonce,
      ciphertext: envelope.ciphertext,
    }),
  );
}

export class AllZeroDhError extends Error {
  readonly code = "ALL_ZERO_DH_OUTPUT";
  constructor(message = "X25519 Diffie-Hellman output is all-zero (low-order public key rejected).") {
    super(message);
    this.name = "AllZeroDhError";
  }
}

export function assertNonZeroSharedSecret(secret: Uint8Array): void {
  if (secret.byteLength !== 32) {
    throw new Error("X25519 shared secret must be 32 bytes.");
  }
  let acc = 0;
  for (let i = 0; i < 32; i += 1) {
    acc |= secret[i];
  }
  if (acc === 0) {
    throw new AllZeroDhError();
  }
}

export function computeValidatedX25519(
  sodium: Awaited<ReturnType<typeof initCrypto>>,
  privateKey: Uint8Array,
  publicKey: Uint8Array,
): Uint8Array {
  if (privateKey.byteLength !== 32 || publicKey.byteLength !== 32) {
    throw new Error("X25519 keys must be 32 bytes.");
  }
  let pubOr = 0;
  for (let i = 0; i < 32; i += 1) {
    pubOr |= publicKey[i];
  }
  if (pubOr === 0) {
    throw new AllZeroDhError();
  }
  const privSodium = toSodiumBytes(sodium, privateKey);
  const pubSodium = toSodiumBytes(sodium, publicKey);
  try {
    let out: Uint8Array;
    try {
      out = sodium.crypto_scalarmult(privSodium, pubSodium);
    } catch {
      throw new AllZeroDhError();
    }
    assertNonZeroSharedSecret(out);
    return out;
  } finally {
    zeroMemory(privSodium, sodium);
    zeroMemory(pubSodium, sodium);
  }
}

/**
 * Initializes an X25519 Double Ratchet session from a 32-byte shared secret.
 * The initiator provides the responder's initial X25519 ratchet public key so
 * it can perform the first DH ratchet step and send immediately.
 */
export async function initDoubleRatchetSession(params: {
  sharedSecret: Uint8Array;
  remotePubKey: string;
  role: "initiator" | "responder";
  localDhKeyPair?: { publicKey: Uint8Array; privateKey: Uint8Array };
  remoteDhPublicKey?: Uint8Array;
}): Promise<DoubleRatchetSession> {
  const sodium = await initCrypto();
  if (params.sharedSecret.byteLength !== sodium.crypto_secretbox_KEYBYTES) {
    throw new Error("Double Ratchet shared secret must be 32 bytes.");
  }
  const keyPair = params.localDhKeyPair
    ? {
        publicKey: params.localDhKeyPair.publicKey.slice(),
        privateKey: params.localDhKeyPair.privateKey.slice(),
      }
    : sodium.crypto_box_keypair();
  if (
    keyPair.publicKey.byteLength !== sodium.crypto_box_PUBLICKEYBYTES ||
    keyPair.privateKey.byteLength !== sodium.crypto_box_SECRETKEYBYTES
  ) {
    zeroMemory(keyPair.privateKey, sodium);
    throw new Error("Double Ratchet local DH keypair has an invalid length.");
  }

  if (params.role === "responder") {
    return {
      remotePubKey: params.remotePubKey,
      rootKey: params.sharedSecret.slice(),
      dhSendPrivateKey: keyPair.privateKey,
      dhSendPublicKey: keyPair.publicKey,
      dhRecvPublicKey: null,
      sendChainKey: new Uint8Array(0),
      receiveChainKey: new Uint8Array(0),
      sendCounter: 0,
      receiveCounter: 0,
      prevSendChainLength: 0,
      drSkippedKeys: new Map(),
    };
  }

  if (
    !params.remoteDhPublicKey ||
    params.remoteDhPublicKey.byteLength !== sodium.crypto_box_PUBLICKEYBYTES
  ) {
    zeroMemory(keyPair.privateKey, sodium);
    throw new Error("Initiator requires a 32-byte remote DH public key.");
  }

  let dhOut: Uint8Array | undefined;
  try {
    dhOut = computeValidatedX25519(sodium, keyPair.privateKey, params.remoteDhPublicKey);
    const { rootKey, chainKey: sendChainKey } = hkdfRootStep(
      sodium,
      params.sharedSecret,
      dhOut,
    );
    return {
      remotePubKey: params.remotePubKey,
      rootKey,
      dhSendPrivateKey: keyPair.privateKey,
      dhSendPublicKey: keyPair.publicKey,
      dhRecvPublicKey: params.remoteDhPublicKey.slice(),
      sendChainKey,
      receiveChainKey: new Uint8Array(0),
      sendCounter: 0,
      receiveCounter: 0,
      prevSendChainLength: 0,
      drSkippedKeys: new Map(),
    };
  } finally {
    zeroMemory(dhOut, sodium);
  }
}

/**
 * Performs an X25519 Diffie-Hellman ratchet turn: mixes the new remote DH
 * public key into the root key to derive a new receiving chain, rotates the
 * local X25519 keypair, and mixes again to derive a fresh sending chain.
 * Zeroes superseded root, chain, and private DH key material.
 */
export async function dhRatchetStep(
  session: DoubleRatchetSession,
  remoteDhPublicKey: Uint8Array,
): Promise<DoubleRatchetSession> {
  const sodium = await initCrypto();
  if (remoteDhPublicKey.byteLength !== sodium.crypto_box_PUBLICKEYBYTES) {
    throw new Error("Remote DH public key must be 32 bytes.");
  }
  const prevSendChainLength = session.sendCounter;
  const newDh = sodium.crypto_box_keypair();
  let dhRecv: Uint8Array | undefined;
  let dhSend: Uint8Array | undefined;
  let intermediateRoot: Uint8Array | undefined;
  try {
    dhRecv = computeValidatedX25519(sodium, session.dhSendPrivateKey, remoteDhPublicKey);
    const recvDerived = hkdfRootStep(sodium, session.rootKey, dhRecv);
    intermediateRoot = recvDerived.rootKey;
    const receiveChainKey = recvDerived.chainKey;

    dhSend = computeValidatedX25519(sodium, newDh.privateKey, remoteDhPublicKey);
    const sendDerived = hkdfRootStep(sodium, intermediateRoot, dhSend);
    const rootKey = sendDerived.rootKey;
    const sendChainKey = sendDerived.chainKey;

    zeroMemory(session.rootKey, sodium);
    zeroMemory(session.dhSendPrivateKey, sodium);
    zeroMemory(session.sendChainKey, sodium);
    zeroMemory(session.receiveChainKey, sodium);

    return {
      ...session,
      rootKey,
      dhSendPrivateKey: newDh.privateKey,
      dhSendPublicKey: newDh.publicKey,
      dhRecvPublicKey: remoteDhPublicKey.slice(),
      sendChainKey,
      receiveChainKey,
      sendCounter: 0,
      receiveCounter: 0,
      prevSendChainLength,
      drSkippedKeys: session.drSkippedKeys,
    };
  } finally {
    zeroMemory(dhRecv, sodium);
    zeroMemory(dhSend, sodium);
    zeroMemory(intermediateRoot, sodium);
  }
}

/**
 * Encrypts a message under the Double Ratchet sending chain using AEAD v2
 * (XChaCha20-Poly1305 with bucket padding and metadata AAD) and signs it with
 * the `uqzera:msg:v2` domain-separated Ed25519 signature.
 */
export async function encryptDoubleRatchetMessage(
  session: DoubleRatchetSession,
  payload: InnerPayload,
  senderIdentity: Pick<IdentityKeys, "signingPublicKey" | "signingPrivateKey">,
  recipientPubKey: string,
  id: string,
  timestamp = Date.now(),
): Promise<{ envelope: DoubleRatchetEnvelope; session: DoubleRatchetSession }> {
  const sodium = await initCrypto();
  if (!isValidPayload(payload)) {
    throw new Error("Invalid message payload or ephemeral timer.");
  }
  if (!id || !recipientPubKey || !Number.isSafeInteger(timestamp) || timestamp < 0) {
    throw new Error("Double Ratchet envelope metadata is invalid.");
  }
  if (session.sendChainKey.byteLength !== sodium.crypto_secretbox_KEYBYTES) {
    throw new Error("Double Ratchet sending chain is not initialized.");
  }

  const { messageKey, nextChainKey } = kdfChainStep(sodium, session.sendChainKey);
  zeroMemory(session.sendChainKey, sodium);

  const senderPubKey = encodeBytes(senderIdentity.signingPublicKey);
  const header: DoubleRatchetHeader = {
    dhPubKey: encodeBytes(session.dhSendPublicKey),
    prevChainLength: session.prevSendChainLength,
    counter: session.sendCounter,
  };
  const meta: AeadMetadata = {
    senderPubKey,
    recipientPubKey,
    messageId: id,
    protocolVersion: "v2",
    timestamp,
  };
  const plaintext = textEncoder.encode(JSON.stringify(payload));
  try {
    const { nonce, ciphertext } = await encryptAeadV2(plaintext, messageKey, meta);
    const unsigned: Omit<DoubleRatchetEnvelope, "signature"> = {
      protocolVersion: "v2",
      id,
      senderPubKey,
      recipientPubKey,
      timestamp,
      header,
      nonce: encodeBytes(nonce),
      ciphertext: encodeBytes(ciphertext),
    };
    const signature = await signWithDomain(
      "uqzera:msg:v2",
      buildDoubleRatchetSignatureBytes(unsigned),
      senderIdentity.signingPrivateKey,
    );
    return {
      envelope: {
        ...unsigned,
        signature: encodeBytes(signature),
      },
      session: {
        ...session,
        sendChainKey: nextChainKey,
        sendCounter: session.sendCounter + 1,
      },
    };
  } finally {
    zeroMemory(messageKey, sodium);
    zeroMemory(plaintext, sodium);
  }
}

function parseInnerPayloadBytes(plaintext: Uint8Array): InnerPayload {
  const parsed: unknown = JSON.parse(decodeUtf8(plaintext));
  if (
    typeof parsed !== "object" ||
    parsed === null ||
    !("type" in parsed) ||
    !("content" in parsed) ||
    (parsed.type !== "text" &&
      parsed.type !== "image" &&
      parsed.type !== "file" &&
      parsed.type !== "system") ||
    typeof parsed.content !== "string" ||
    parsed.content.length > 10_000_000
  ) {
    throw new Error("Double Ratchet envelope contains an invalid message payload.");
  }
  const payload: InnerPayload = {
    type: parsed.type,
    content: parsed.content,
  };
  if ("ephemeralTimer" in parsed && typeof parsed.ephemeralTimer === "number") {
    payload.ephemeralTimer = parsed.ephemeralTimer;
  }
  if ("attachment" in parsed && parsed.attachment !== undefined) {
    if (!isValidAttachment(parsed.attachment)) {
      throw new Error("Double Ratchet envelope contains an invalid attachment.");
    }
    payload.attachment = parsed.attachment;
  }
  if ("replyTo" in parsed && parsed.replyTo !== undefined) {
    if (!isValidReplyRef(parsed.replyTo)) {
      throw new Error("Double Ratchet envelope contains an invalid reply reference.");
    }
    payload.replyTo = parsed.replyTo;
  }
  return payload;
}

/**
 * Verifies the domain-separated signature and anti-replay tracker, advances
 * the DH and symmetric receiving chains (or consumes a stashed skipped key),
 * and decrypts the AEAD v2 payload.
 */
export async function decryptDoubleRatchetMessage(
  session: DoubleRatchetSession,
  envelope: DoubleRatchetEnvelope,
  options?: { checkReplay?: boolean },
): Promise<{ payload: InnerPayload; session: DoubleRatchetSession }> {
  const sodium = await initCrypto();
  if (
    envelope.protocolVersion !== "v2" ||
    !envelope.id ||
    !envelope.senderPubKey ||
    !envelope.recipientPubKey ||
    !Number.isSafeInteger(envelope.timestamp) ||
    envelope.timestamp < 0 ||
    !envelope.header ||
    !envelope.header.dhPubKey ||
    !Number.isSafeInteger(envelope.header.counter) ||
    envelope.header.counter < 0 ||
    !Number.isSafeInteger(envelope.header.prevChainLength) ||
    envelope.header.prevChainLength < 0
  ) {
    throw new Error("Double Ratchet envelope has invalid metadata.");
  }

  const senderSigningKey = decodeBytes(envelope.senderPubKey);
  const signature = decodeBytes(envelope.signature);
  const unsigned: Omit<DoubleRatchetEnvelope, "signature"> = {
    protocolVersion: envelope.protocolVersion,
    id: envelope.id,
    senderPubKey: envelope.senderPubKey,
    recipientPubKey: envelope.recipientPubKey,
    timestamp: envelope.timestamp,
    header: envelope.header,
    nonce: envelope.nonce,
    ciphertext: envelope.ciphertext,
  };
  const sigValid = await verifyWithDomain(
    "uqzera:msg:v2",
    buildDoubleRatchetSignatureBytes(unsigned),
    signature,
    senderSigningKey,
  );
  if (!sigValid) {
    throw new Error("Double Ratchet envelope signature is invalid.");
  }

  if (
    options?.checkReplay !== false &&
    seenEnvelopes.checkAndRecord(envelope.senderPubKey, envelope.id)
  ) {
    throw new Error("Replayed Double Ratchet envelope detected.");
  }

  const meta: AeadMetadata = {
    senderPubKey: envelope.senderPubKey,
    recipientPubKey: envelope.recipientPubKey,
    messageId: envelope.id,
    protocolVersion: "v2",
    timestamp: envelope.timestamp,
  };

  const skipKey = `${envelope.header.dhPubKey}:${envelope.header.counter}`;
  const stashedKey = session.drSkippedKeys.get(skipKey);
  if (stashedKey) {
    session.drSkippedKeys.delete(skipKey);
    let plaintext: Uint8Array | undefined;
    try {
      plaintext = await decryptAeadV2(
        decodeBytes(envelope.ciphertext),
        decodeBytes(envelope.nonce),
        stashedKey,
        meta,
      );
      return { payload: parseInnerPayloadBytes(plaintext), session };
    } finally {
      zeroMemory(stashedKey, sodium);
      zeroMemory(plaintext, sodium);
    }
  }

  const incomingDhPub = decodeBytes(envelope.header.dhPubKey);
  if (incomingDhPub.byteLength !== sodium.crypto_box_PUBLICKEYBYTES) {
    throw new Error("Double Ratchet header DH public key has an invalid length.");
  }

  let current = session;
  const needsDhRatchet =
    !current.dhRecvPublicKey ||
    !sodium.memcmp(
      toSodiumBytes(sodium, incomingDhPub),
      toSodiumBytes(sodium, current.dhRecvPublicKey),
    );

  if (needsDhRatchet) {
    if (current.dhRecvPublicKey && current.receiveChainKey.byteLength === sodium.crypto_secretbox_KEYBYTES) {
      current = skipDoubleRatchetKeys(current, envelope.header.prevChainLength, sodium);
    }
    current = await dhRatchetStep(current, incomingDhPub);
  }

  current = skipDoubleRatchetKeys(current, envelope.header.counter, sodium);

  const { messageKey, nextChainKey } = kdfChainStep(sodium, current.receiveChainKey);
  zeroMemory(current.receiveChainKey, sodium);
  current = {
    ...current,
    receiveChainKey: nextChainKey,
    receiveCounter: current.receiveCounter + 1,
  };

  let plaintext: Uint8Array | undefined;
  try {
    plaintext = await decryptAeadV2(
      decodeBytes(envelope.ciphertext),
      decodeBytes(envelope.nonce),
      messageKey,
      meta,
    );
    return { payload: parseInnerPayloadBytes(plaintext), session: current };
  } finally {
    zeroMemory(messageKey, sodium);
    zeroMemory(plaintext, sodium);
  }
}

// ============================================================================
// UQZERA VAULT PROTOCOL v1.11.3 Phase 3:
// C-28 Dominant Peer Ordering, Transcript_final & RK_0 Derivation, Cert_i,
// and C-19 Per-sessionId resetCounter Namespace
// ============================================================================

const RATCHET_INIT_LABEL = "uqzera:v1.9:ratchet-init";
const DEVICE_CERT_DOMAIN = textEncoder.encode("uqzera:v1.11.3:device-cert\x00");

async function sha256Digest(bytes: Uint8Array): Promise<Uint8Array> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  const out = await crypto.subtle.digest("SHA-256", copy.buffer);
  return new Uint8Array(out);
}

/**
 * Computes the canonical 32-byte composite peer identifier:
 * `peerId = vaultId (16B UUID) || deviceId (16B UUID)`.
 */
export function computeCompositePeerId(
  vaultId: Uint8Array,
  deviceId: Uint8Array,
): Uint8Array {
  if (vaultId.byteLength !== 16 || deviceId.byteLength !== 16) {
    throw new Error("vaultId and deviceId must each be 16-byte UUID buffers.");
  }
  return concatBytes(toNativeBytes(vaultId), toNativeBytes(deviceId));
}

/**
 * Deterministic Dominant Peer ordering (C-28):
 * `Dominant(A, B) = max((vaultId_A || deviceId_A), (vaultId_B || deviceId_B))`
 * in raw 32-byte unsigned lexicographical order.
 */
export function resolvePeerDominance(
  peerIdA: Uint8Array,
  peerIdB: Uint8Array,
): {
  dominantId: Uint8Array;
  subordinateId: Uint8Array;
  isADominant: boolean;
} {
  const a = toNativeBytes(peerIdA);
  const b = toNativeBytes(peerIdB);
  if (a.byteLength !== 32 || b.byteLength !== 32) {
    throw new Error("Composite peer IDs must be 32 bytes.");
  }
  const cmp = compareBytesLexicographic(a, b);
  if (cmp === 0) {
    throw new Error("Cannot elect session dominance between identical (vaultId || deviceId) peers.");
  }
  if (cmp > 0) {
    return { dominantId: a, subordinateId: b, isADominant: true };
  }
  return { dominantId: b, subordinateId: a, isADominant: false };
}

export interface FinalElectionTranscriptInput {
  sessionGeneration: bigint | number;
  winningSessionId: string | Uint8Array;
  winningProposalHash: Uint8Array;
  dominantId: Uint8Array;
  subordinateId: Uint8Array;
  dominantEphemeralPub: Uint8Array;
  subordinateEphemeralPub: Uint8Array;
}

/**
 * Builds the canonical deterministic CBOR `Transcript_final` (C-28):
 * `CBOR_det({
 *   0: sessionGeneration,
 *   1: winningSessionId,
 *   2: winningProposalHash,
 *   3: dominantId,
 *   4: subordinateId,
 *   5: dominantEphemeralPub,
 *   6: subordinateEphemeralPub
 * })`
 */
export function buildFinalElectionTranscript(
  input: FinalElectionTranscriptInput,
): Uint8Array {
  const gen = BigInt(input.sessionGeneration);
  if (gen < BigInt(0)) {
    throw new Error("sessionGeneration must be non-negative.");
  }
  const propHash = toNativeBytes(input.winningProposalHash);
  const domId = toNativeBytes(input.dominantId);
  const subId = toNativeBytes(input.subordinateId);
  const domEph = toNativeBytes(input.dominantEphemeralPub);
  const subEph = toNativeBytes(input.subordinateEphemeralPub);

  if (
    propHash.byteLength !== 32 ||
    domId.byteLength !== 32 ||
    subId.byteLength !== 32 ||
    domEph.byteLength !== 32 ||
    subEph.byteLength !== 32
  ) {
    throw new Error("winningProposalHash, peer IDs, and ephemeral public keys must each be 32 bytes.");
  }
  if (compareBytesLexicographic(domId, subId) <= 0) {
    throw new Error("Invalid dominance role mapping: dominantId must be strictly greater than subordinateId.");
  }
  const sessionIdVal =
    typeof input.winningSessionId === "string"
      ? input.winningSessionId
      : toNativeBytes(input.winningSessionId);
  if (
    (typeof sessionIdVal === "string" && sessionIdVal.length === 0) ||
    (sessionIdVal instanceof Uint8Array && sessionIdVal.byteLength === 0)
  ) {
    throw new Error("winningSessionId must be non-empty.");
  }

  return encodeDeterministicCbor(
    new Map<number, unknown>([
      [0, gen],
      [1, sessionIdVal],
      [2, propHash],
      [3, domId],
      [4, subId],
      [5, domEph],
      [6, subEph],
    ]),
  );
}

/**
 * Derives `RK_0` via RFC 5869 HKDF-SHA256:
 * - `DH = X25519(myEphPriv, peerEphPub)` (hard-rejects all-zero DH output)
 * - `RK_0 = HKDF-SHA256(ikm = DH, salt = winningProposalHash, info = lp("uqzera:v1.9:ratchet-init") || SHA-256(Transcript_final), len = 32)`
 */
export async function deriveElectionRootKey(
  params: FinalElectionTranscriptInput & {
    localPeerId: Uint8Array;
    localEphemeralPriv: Uint8Array;
    localEphemeralPub: Uint8Array;
    remoteEphemeralPub: Uint8Array;
  },
): Promise<{
  rk0: Uint8Array;
  transcriptFinal: Uint8Array;
  transcriptHash: Uint8Array;
  isLocalDominant: boolean;
}> {
  const sodium = await initCrypto();
  const localId = toNativeBytes(params.localPeerId);
  const domId = toNativeBytes(params.dominantId);
  const subId = toNativeBytes(params.subordinateId);
  const localPub = toNativeBytes(params.localEphemeralPub);
  const remotePub = toNativeBytes(params.remoteEphemeralPub);
  const domEph = toNativeBytes(params.dominantEphemeralPub);
  const subEph = toNativeBytes(params.subordinateEphemeralPub);

  let isLocalDominant: boolean;
  if (compareBytesLexicographic(localId, domId) === 0) {
    isLocalDominant = true;
    if (
      compareBytesLexicographic(localPub, domEph) !== 0 ||
      compareBytesLexicographic(remotePub, subEph) !== 0
    ) {
      throw new Error("Ephemeral public keys do not match Dominant/Subordinate transcript slots.");
    }
  } else if (compareBytesLexicographic(localId, subId) === 0) {
    isLocalDominant = false;
    if (
      compareBytesLexicographic(localPub, subEph) !== 0 ||
      compareBytesLexicographic(remotePub, domEph) !== 0
    ) {
      throw new Error("Ephemeral public keys do not match Dominant/Subordinate transcript slots.");
    }
  } else {
    throw new Error("localPeerId matches neither dominantId nor subordinateId.");
  }

  const transcriptFinal = buildFinalElectionTranscript(params);
  const transcriptHash = await sha256Digest(transcriptFinal);
  const hkdfInfo = concatBytes(lengthPrefixU16(RATCHET_INIT_LABEL), transcriptHash);

  let dhShared: Uint8Array | undefined;
  let prk: Uint8Array | undefined;
  let saltSodium: Uint8Array | undefined;
  let ikmSodium: Uint8Array | undefined;
  let t1Input: Uint8Array | undefined;
  try {
    dhShared = computeValidatedX25519(
      sodium,
      params.localEphemeralPriv,
      params.remoteEphemeralPub,
    );
    saltSodium = toSodiumBytes(sodium, params.winningProposalHash);
    ikmSodium = toSodiumBytes(sodium, dhShared);
    // RFC 5869 Extract: PRK = HMAC-SHA256(key = salt, msg = IKM)
    prk = sodium.crypto_auth_hmacsha256(ikmSodium, saltSodium);
    // RFC 5869 Expand (L = 32 -> T(1) = HMAC-SHA256(key = PRK, msg = info || 0x01))
    t1Input = toSodiumBytes(sodium, concatBytes(hkdfInfo, Uint8Array.of(0x01)));
    const rk0 = toNativeBytes(sodium.crypto_auth_hmacsha256(t1Input, prk));
    return {
      rk0,
      transcriptFinal,
      transcriptHash,
      isLocalDominant,
    };
  } finally {
    zeroMemory(dhShared, sodium);
    zeroMemory(prk, sodium);
    zeroMemory(saltSodium, sodium);
    zeroMemory(ikmSodium, sodium);
    zeroMemory(t1Input, sodium);
  }
}

/**
 * Derives an activated DoubleRatchetSession from `(rk0, isLocalDominant)` so both
 * peers can immediately transmit or receive regardless of whether Outcome 1 or
 * Outcome 2 occurred.
 */
export async function deriveActivatedDoubleRatchetFromElection(params: {
  rk0: Uint8Array;
  isLocalDominant: boolean;
  remotePubKey: string;
  localEphemeralKeyPair: { publicKey: Uint8Array; privateKey: Uint8Array };
  remoteEphemeralPub: Uint8Array;
  sessionId: string;
  sessionGeneration: bigint;
}): Promise<DoubleRatchetSession> {
  const sodium = await initCrypto();
  const domChainInfo = textEncoder.encode("uqzera:v1.11.3:dom-send-chain\x01");
  const subChainInfo = textEncoder.encode("uqzera:v1.11.3:sub-send-chain\x01");
  const rkSodium = toSodiumBytes(sodium, params.rk0);
  try {
    const domChain = toNativeBytes(
      sodium.crypto_auth_hmacsha256(toSodiumBytes(sodium, domChainInfo), rkSodium),
    );
    const subChain = toNativeBytes(
      sodium.crypto_auth_hmacsha256(toSodiumBytes(sodium, subChainInfo), rkSodium),
    );
    return {
      remotePubKey: params.remotePubKey,
      rootKey: params.rk0.slice(),
      dhSendPrivateKey: params.localEphemeralKeyPair.privateKey.slice(),
      dhSendPublicKey: params.localEphemeralKeyPair.publicKey.slice(),
      dhRecvPublicKey: params.remoteEphemeralPub.slice(),
      sendChainKey: params.isLocalDominant ? domChain : subChain,
      receiveChainKey: params.isLocalDominant ? subChain : domChain,
      sendCounter: 0,
      receiveCounter: 0,
      prevSendChainLength: 0,
      drSkippedKeys: new Map(),
      sessionId: params.sessionId,
      sessionGeneration: params.sessionGeneration,
      lastResetCounter: 0,
    };
  } finally {
    zeroMemory(rkSodium, sodium);
  }
}

export interface PeerDeviceCertificate {
  vaultId: Uint8Array; // 16B
  deviceId: Uint8Array; // 16B
  deviceSigningPubKey: Uint8Array; // 32B Ed25519
  deviceEncryptionPubKey: Uint8Array; // 32B X25519
  issuedEpoch: bigint;
  expiresAtMs: bigint;
  rootSignature: Uint8Array; // 64B Ed25519 signed by peer root signing key
}

export function buildDeviceCertSigningBytes(
  cert: Omit<PeerDeviceCertificate, "rootSignature">,
): Uint8Array {
  if (
    cert.vaultId.byteLength !== 16 ||
    cert.deviceId.byteLength !== 16 ||
    cert.deviceSigningPubKey.byteLength !== 32 ||
    cert.deviceEncryptionPubKey.byteLength !== 32 ||
    cert.issuedEpoch <= BigInt(0) ||
    cert.expiresAtMs <= BigInt(0)
  ) {
    throw new Error("Invalid PeerDeviceCertificate field lengths or epoch/expiry.");
  }
  const cbor = encodeDeterministicCbor(
    new Map<number, unknown>([
      [0, toNativeBytes(cert.vaultId)],
      [1, toNativeBytes(cert.deviceId)],
      [2, toNativeBytes(cert.deviceSigningPubKey)],
      [3, toNativeBytes(cert.deviceEncryptionPubKey)],
      [4, cert.issuedEpoch],
      [5, cert.expiresAtMs],
    ]),
  );
  return concatBytes(DEVICE_CERT_DOMAIN, cbor);
}

export async function signPeerDeviceCertificate(
  cert: Omit<PeerDeviceCertificate, "rootSignature">,
  rootSigningPrivateKey: Uint8Array,
): Promise<PeerDeviceCertificate> {
  const rootSignature = await signMessage(
    buildDeviceCertSigningBytes(cert),
    rootSigningPrivateKey,
  );
  return {
    vaultId: toNativeBytes(cert.vaultId),
    deviceId: toNativeBytes(cert.deviceId),
    deviceSigningPubKey: toNativeBytes(cert.deviceSigningPubKey),
    deviceEncryptionPubKey: toNativeBytes(cert.deviceEncryptionPubKey),
    issuedEpoch: cert.issuedEpoch,
    expiresAtMs: cert.expiresAtMs,
    rootSignature,
  };
}

export async function verifyPeerDeviceCertificate(
  cert: PeerDeviceCertificate,
  expectedRootSigningPubKey: Uint8Array,
  nowMs: bigint = BigInt(Date.now()),
): Promise<boolean> {
  if (
    !cert ||
    expectedRootSigningPubKey.byteLength !== 32 ||
    cert.rootSignature?.byteLength !== 64
  ) {
    return false;
  }
  if (cert.expiresAtMs <= nowMs) {
    return false;
  }
  try {
    return await verifySignature(
      buildDeviceCertSigningBytes(cert),
      toNativeBytes(cert.rootSignature),
      toNativeBytes(expectedRootSigningPubKey),
    );
  } catch {
    return false;
  }
}

// ============================================================================
// C-19: Per-sessionId resetCounter Namespace
// ============================================================================

export interface SessionResetNamespaceState {
  sessionGeneration: bigint;
  activeSessionId: string | null;
  perSessionLastResetCounter: Record<string, number>;
  retiredSessionIds: string[];
}

export class ResetCounterRejectionError extends Error {
  readonly code: "SESSION_RETIRED" | "STALE_GENERATION" | "UNKNOWN_SESSION_ID" | "STALE_RESET_COUNTER";
  constructor(
    code: "SESSION_RETIRED" | "STALE_GENERATION" | "UNKNOWN_SESSION_ID" | "STALE_RESET_COUNTER",
    message: string,
  ) {
    super(message);
    this.name = "ResetCounterRejectionError";
    this.code = code;
  }
}

export function createResetNamespaceState(
  initial?: Partial<SessionResetNamespaceState>,
): SessionResetNamespaceState {
  return {
    sessionGeneration: initial?.sessionGeneration ?? BigInt(0),
    activeSessionId: initial?.activeSessionId ?? null,
    perSessionLastResetCounter: { ...(initial?.perSessionLastResetCounter ?? {}) },
    retiredSessionIds: [...(initial?.retiredSessionIds ?? [])],
  };
}

/**
 * Activates `(sessionGeneration + 1, newSessionId)` with `lastResetCounter = 0`
 * and retires the prior `activeSessionId` so old-session replays remain permanently
 * rejected (C-19 / T-39).
 */
export function activateSessionInResetNamespace(
  state: SessionResetNamespaceState,
  params: { sessionGeneration: bigint; sessionId: string },
): SessionResetNamespaceState {
  if (!params.sessionId) {
    throw new Error("sessionId must be non-empty.");
  }
  if (params.sessionGeneration !== state.sessionGeneration + BigInt(1)) {
    throw new Error(
      `Invalid generation jump: expected ${(state.sessionGeneration + BigInt(1)).toString()}, got ${params.sessionGeneration.toString()}.`,
    );
  }
  if (
    state.retiredSessionIds.includes(params.sessionId) ||
    state.activeSessionId === params.sessionId
  ) {
    throw new Error("Cannot activate a previously used or retired sessionId.");
  }
  const retired = [...state.retiredSessionIds];
  if (state.activeSessionId && !retired.includes(state.activeSessionId)) {
    retired.push(state.activeSessionId);
  }
  return {
    sessionGeneration: params.sessionGeneration,
    activeSessionId: params.sessionId,
    perSessionLastResetCounter: {
      ...state.perSessionLastResetCounter,
      [params.sessionId]: 0,
    },
    retiredSessionIds: retired,
  };
}

/**
 * Validates an inbound control/ratchet frame carrying `(sessionGeneration, sessionId, resetCounter)`:
 * - Rejects retired `sessionId`s (`SESSION_RETIRED`), even if `resetCounter` is higher.
 * - Rejects `sessionGeneration !== state.sessionGeneration` or mismatched `sessionId`.
 * - For `isInitialActivationFrame === true` on a newly activated session whose
 *   `lastResetCounter === 0`, accepts `resetCounter === 0` once without decrementing.
 * - For all reset frames on an existing `sessionId`, strictly rejects
 *   `resetCounter <= state.perSessionLastResetCounter[sessionId]` (`STALE_RESET_COUNTER`)
 *   and advances `perSessionLastResetCounter[sessionId] = resetCounter`.
 */
export function validateAndAdvanceResetCounter(
  state: SessionResetNamespaceState,
  frame: {
    sessionGeneration: bigint;
    sessionId: string;
    resetCounter: number;
    isInitialSessionFrame?: boolean;
  },
): SessionResetNamespaceState {
  if (!Number.isSafeInteger(frame.resetCounter) || frame.resetCounter < 0) {
    throw new ResetCounterRejectionError("STALE_RESET_COUNTER", "resetCounter must be a non-negative integer.");
  }
  if (state.retiredSessionIds.includes(frame.sessionId)) {
    throw new ResetCounterRejectionError(
      "SESSION_RETIRED",
      `Session '${frame.sessionId}' is retired; replay rejected.`,
    );
  }
  if (frame.sessionGeneration !== state.sessionGeneration) {
    throw new ResetCounterRejectionError(
      "STALE_GENERATION",
      `Expected sessionGeneration ${state.sessionGeneration.toString()}, received ${frame.sessionGeneration.toString()}.`,
    );
  }
  if (state.activeSessionId !== frame.sessionId) {
    throw new ResetCounterRejectionError(
      "UNKNOWN_SESSION_ID",
      `Session '${frame.sessionId}' is not the active session.`,
    );
  }

  const lastCounter = state.perSessionLastResetCounter[frame.sessionId] ?? 0;

  if (frame.isInitialSessionFrame && frame.resetCounter === 0 && lastCounter === 0) {
    return state;
  }

  if (frame.resetCounter <= lastCounter) {
    throw new ResetCounterRejectionError(
      "STALE_RESET_COUNTER",
      `resetCounter ${frame.resetCounter} <= lastResetCounter ${lastCounter} for session '${frame.sessionId}'.`,
    );
  }

  return {
    ...state,
    perSessionLastResetCounter: {
      ...state.perSessionLastResetCounter,
      [frame.sessionId]: frame.resetCounter,
    },
  };
}

