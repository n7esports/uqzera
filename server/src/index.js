import { createServer } from "node:http";
import { isIP } from "node:net";
import {
  createHmac,
  createPublicKey,
  randomBytes,
  timingSafeEqual,
  verify,
} from "node:crypto";
import { pathToFileURL } from "node:url";
import { WebSocket, WebSocketServer } from "ws";
import { createQueueStore, queueEntryBytes } from "./queueStore.js";
import { createRelayAuthority, RelayProtocolError } from "./db/index.js";

const PORT = Number(process.env.PORT) || 8080;
const MESSAGE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_MESSAGES_PER_ROUTE = 200;
const MAX_QUEUES = 100_000;
const MAX_REQUEST_BYTES = 16 * 1024 * 1024;
const MAX_FRAME_BYTES = MAX_REQUEST_BYTES + 64 * 1024;

// Global memory budget (C4/H2): 128 MB cap with LRU eviction so Render cannot OOM.
const MAX_QUEUED_BYTES = 128 * 1024 * 1024;

// Connection + multi-tier rate limits (C4/H1).
const DEFAULT_MAX_CONNECTIONS = 500;
const MAX_WS_PER_IP = 15;
const DEFAULT_RELAY_RATE_LIMIT = 60;
const DEFAULT_RELAY_RATE_WINDOW_MS = 10_000;
const RELAY_RATE_MAX_ENTRIES = 10_000;
const IP_RATE_LIMIT = 30;
const WS_IP_RATE_LIMIT = 180;
const PUBKEY_FRAME_LIMIT = 60;
const PUBKEY_FRAME_WINDOW_MS = 10_000;
const RECIPIENT_INGRESS_LIMIT = 100;
const IP_RATE_WINDOW_MS = 60_000;
const MAX_ROUTES_PER_CONNECTION = 64;
const WS_PING_INTERVAL_MS = 30_000;
const WS_PING_TIMEOUT_MS = 10_000;
const WS_AUTH_TIMEOUT_MS = 5_000;
const WS_MAX_BUFFERED_BYTES = 1_048_576;
const TARPIT_FAILURE_THRESHOLD = 10;
const TARPIT_WINDOW_MS = 60_000;
const TARPIT_DURATION_MS = 15 * 60 * 1000;

// Optional relay auth token (C4). When UQZERA_RELAY_TOKEN is set, every publish,
// subscribe, and receipt must carry a matching token. Supports UQZERA_RELAY_TOKEN_PREVIOUS
// for zero-downtime secret rotation.
const RELAY_TOKEN = process.env.UQZERA_RELAY_TOKEN?.trim() || null;
const RELAY_TOKEN_PREVIOUS = process.env.UQZERA_RELAY_TOKEN_PREVIOUS?.trim() || null;

const DEFAULT_ALLOWED_ORIGINS = [
  "http://localhost:3000",
  "http://localhost:3001",
  "http://localhost:3002",
  "http://127.0.0.1:3000",
  "http://127.0.0.1:3001",
  "http://127.0.0.1:3002",
  "https://uqzera.vercel.app",
];
const allowedOrigins = new Set([
  ...DEFAULT_ALLOWED_ORIGINS,
  ...(process.env.UQZERA_ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
]);

// Canonical 32-byte public key: 44 standard-base64 chars ending in a single "=".
const PUBLIC_KEY_RE = /^[A-Za-z0-9+/]{43}=$/;
// Base64url form of a 32-byte key: 43 chars with no '=' padding.
const PUBLIC_KEY_URL_RE = /^[A-Za-z0-9_-]{43}$/;
// Queue ids are minted here as randomBytes(16).toString("base64url") (22 chars).
const QUEUE_ID_RE = /^[A-Za-z0-9_-]{22}$/;
const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");
const CONTROL_TIMESTAMP_WINDOW_MS = 120_000;
const MAX_SEEN_CONTROL_FRAMES = 50_000;
const MAX_SEEN_TOKEN_NONCES = 50_000;
const SHORT_LIVED_TOKEN_RE = /^v1\.(\d+)\.([0-9a-f]{32})\.([A-Za-z0-9_-]+)$/;

const isMainModule =
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(process.argv[1]).href;
const QUEUE_STORE_PATH =
  process.env.UQZERA_QUEUE_PATH?.trim() ||
  (isMainModule ? "./data/offline-queue.json" : ":memory:");
const AUTHORITY_STORAGE_PATH =
  process.env.UQZERA_AUTHORITY_PATH?.trim() || null;

const queues = new Map();
const routeQueueStore = createQueueStore({
  filePath: QUEUE_STORE_PATH,
  ttlMs: MESSAGE_TTL_MS,
  maxMessagesPerRoute: MAX_MESSAGES_PER_ROUTE,
  maxQueues: MAX_QUEUES,
  maxQueuedBytes: MAX_QUEUED_BYTES,
});
let relayAuthority = createRelayAuthority({
  storagePath: AUTHORITY_STORAGE_PATH,
  autoReady: !isMainModule && process.env.UQZERA_HOLD_STARTUP_GATE !== "true",
  onCriticalIncident: (incident) => {
    securityLog("critical_tombstone_incident", incident);
  },
});

function setRelayAuthority(nextAuthority) {
  relayAuthority = nextAuthority;
}
const subscribers = new Map();
const relayRateLimits = new Map();
const ipSocketCounts = new Map();
const ipAuthFailures = new Map();
const tarpittedIps = new Map();
const seenControlFrames = new Map();
const seenTokenNonces = new Map();
// F-19/F-21: the legacy queue API (create/push/pull, `queues` map) is counted
// against the same server-wide MAX_QUEUED_BYTES budget as the /relay route's
// per-recipient queues. Without this, a caller could exhaust memory through
// the legacy path even though pushRoute() was budget-checked.
let legacyQueuedBytes = 0;
let liveConnections = 0;

// Structured logging (M3): append-only JSONL of security-relevant events so
// abuse can be detected without ever recording message content.
const logStream = process.env.UQZERA_RELAY_LOG
  ? (await import("node:fs")).createWriteStream(process.env.UQZERA_RELAY_LOG, {
      flags: "a",
    })
  : null;

function securityLog(event, details = {}) {
  const line = JSON.stringify({
    event,
    time: new Date().toISOString(),
    ...details,
  });
  if (logStream) logStream.write(`${line}\n`);
  console.log(`[UQZERA-relay] ${line}`);
}

function pruneRateLimits(now) {
  if (relayRateLimits.size < RELAY_RATE_MAX_ENTRIES) return;
  for (const [key, entry] of relayRateLimits) {
    if (entry.resetAt <= now) relayRateLimits.delete(key);
  }
  if (relayRateLimits.size >= RELAY_RATE_MAX_ENTRIES) {
    for (const key of relayRateLimits.keys()) {
      relayRateLimits.delete(key);
      break;
    }
  }
}

function clientAddress(
  socket,
  req = null,
  trustProxy = process.env.TRUST_PROXY === "true" || process.env.RENDER === "true",
) {
  if (trustProxy && req?.headers) {
    const rawXff = req.headers["x-forwarded-for"];
    const xffHeader = Array.isArray(rawXff) ? rawXff.join(",") : rawXff;
    if (typeof xffHeader === "string" && xffHeader.trim()) {
      const parts = xffHeader
        .split(",")
        .map((part) => part.trim())
        .filter(Boolean);
      for (let i = parts.length - 1; i >= 0; i -= 1) {
        if (isIP(parts[i]) !== 0) {
          return parts[i];
        }
      }
    }
  }
  const address = socket?.remoteAddress;
  if (typeof address === "string" && address) return address;
  if (address && typeof address === "object") {
    if (typeof address.address === "string" && address.address) {
      return address.address;
    }
  }
  return "unknown";
}

function consumeRelayRateAllowance(key, limit, windowMs) {
  const now = Date.now();
  pruneRateLimits(now);
  let entry = relayRateLimits.get(key);
  if (!entry || entry.resetAt <= now) {
    entry = { count: 0, resetAt: now + windowMs };
    relayRateLimits.set(key, entry);
  }
  entry.count += 1;
  return { allowed: entry.count <= limit, retryAfterMs: Math.max(0, entry.resetAt - now) };
}

// Basic in-memory per-IP rate limiter (sliding window): max 30 requests per
// minute. Once an entry hits its cap it is blocked until the window resets;
// entries are pruned lazily and the map is size-capped so a spoofing flood
// cannot exhaust memory through the limiter itself.
const ipRequestLog = new Map();

function checkIpRateLimit(ip, limit = IP_RATE_LIMIT, windowMs = IP_RATE_WINDOW_MS) {
  const now = Date.now();
  let record = ipRequestLog.get(ip);
  if (!record || now >= record.resetAt) {
    record = { count: 0, resetAt: now + windowMs };
    ipRequestLog.set(ip, record);
  }
  if (record.count >= limit) {
    return { allowed: false, retryAfterMs: Math.max(0, record.resetAt - now) };
  }
  record.count += 1;
  if (ipRequestLog.size > RELAY_RATE_MAX_ENTRIES) {
    for (const [key, entry] of ipRequestLog) {
      if (now >= entry.resetAt) ipRequestLog.delete(key);
    }
  }
  return { allowed: true, retryAfterMs: 0 };
}

function send(socket, value) {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(value));
}

function acknowledgement(id) {
  return { status: "ok", id };
}

const VERCEL_PREVIEW_ORIGIN_RE =
  /^https:\/\/uqzera(?:-[a-z0-9-]+)?\.vercel\.app$/i;

function isAllowedOrigin(origin) {
  // Allow missing/null Origin (mobile apps, some proxies, Vercel) to avoid
  // ws_origin_rejected for legitimate clients. Reject only explicit bad origins.
  if (origin === null || origin === undefined || origin === "" || origin === "null") return true;
  if (typeof origin !== "string") return false;
  if (allowedOrigins.has(origin)) return true;
  return VERCEL_PREVIEW_ORIGIN_RE.test(origin);
}

function decodePublicKeyBytes(value) {
  if (typeof value !== "string") return null;
  if (PUBLIC_KEY_RE.test(value)) {
    const decoded = Buffer.from(value, "base64");
    if (decoded.length === 32 && decoded.toString("base64") === value) return decoded;
  }
  if (PUBLIC_KEY_URL_RE.test(value)) {
    const decoded = Buffer.from(value, "base64url");
    if (decoded.length === 32 && decoded.toString("base64url") === value) return decoded;
  }
  return null;
}

function validPublicKey(value) {
  // NEW-11: accept both standard Base64 (client lib sodium `to_base64`, padded
  // with '=') and Base64URL (no padding, '-_/+' substitutions), since callers
  // outside the browser may encode keys in either alphabet. Canonical
  // round-trip on the matching alphabet is still enforced so malleable
  // encodings are rejected.
  return decodePublicKeyBytes(value) !== null;
}

function validControlTimestamp(value) {
  const now = Date.now();
  return (
    Number.isSafeInteger(value) &&
    value >= now - CONTROL_TIMESTAMP_WINDOW_MS &&
    value <= now + CONTROL_TIMESTAMP_WINDOW_MS
  );
}

function pruneSeenControlFrames(now = Date.now()) {
  for (const [key, expiresAt] of seenControlFrames) {
    if (expiresAt <= now) seenControlFrames.delete(key);
  }
  while (seenControlFrames.size >= MAX_SEEN_CONTROL_FRAMES) {
    const oldestKey = seenControlFrames.keys().next().value;
    if (oldestKey === undefined) break;
    seenControlFrames.delete(oldestKey);
  }
}

function isReplayedControlFrame(replayKey) {
  const now = Date.now();
  const expiresAt = seenControlFrames.get(replayKey);
  if (expiresAt === undefined) return false;
  if (expiresAt <= now) {
    seenControlFrames.delete(replayKey);
    return false;
  }
  return true;
}

function recordControlFrame(replayKey, timestamp) {
  const now = Date.now();
  if (seenControlFrames.size >= MAX_SEEN_CONTROL_FRAMES) {
    pruneSeenControlFrames(now);
  }
  const expiresAt = Math.max(now, timestamp) + CONTROL_TIMESTAMP_WINDOW_MS + 1_000;
  seenControlFrames.set(replayKey, expiresAt);
}

function verifyRouteSignature(recipientPubKey, message, signatureB64) {
  if (typeof signatureB64 !== "string" || signatureB64.length === 0 || signatureB64.length > 256) {
    return false;
  }
  const rawKey = decodePublicKeyBytes(recipientPubKey);
  if (!rawKey) return false;
  try {
    const signature = Buffer.from(signatureB64, "base64");
    if (signature.length !== 64) return false;
    const spkiKey = createPublicKey({
      key: Buffer.concat([ED25519_SPKI_PREFIX, rawKey]),
      format: "der",
      type: "spki",
    });
    return verify(null, Buffer.from(message, "utf8"), spkiKey, signature);
  } catch {
    return false;
  }
}

function validPacket(packet) {
  if (!packet || typeof packet !== "object") return false;
  if (!packet.nonce || typeof packet.nonce !== "string") {
    // packet may be nested; check envelope below
  }
  const now = Date.now();
  if (
    !packet ||
    typeof packet !== "object" ||
    packet.type !== "message" ||
    typeof packet.id !== "string" ||
    packet.id.length === 0 ||
    packet.id.length > 128 ||
    typeof packet.senderPubKey !== "string" ||
    !validPublicKey(packet.senderPubKey) ||
    typeof packet.senderEncryptionPubKey !== "string" ||
    !validPublicKey(packet.senderEncryptionPubKey) ||
    (packet.recipientSigningPubKey !== undefined &&
      !validPublicKey(packet.recipientSigningPubKey)) ||
    typeof packet.signature !== "string" ||
    packet.signature.length === 0 ||
    packet.signature.length > 512 ||
    !packet.envelope ||
    typeof packet.envelope !== "object" ||
    Array.isArray(packet.envelope) ||
    !validPublicKey(packet.envelope.recipientPubKey) ||
    typeof packet.envelope.ephemeralPubKey !== "string" ||
    !validPublicKey(packet.envelope.ephemeralPubKey) ||
    typeof packet.envelope.nonce !== "string" ||
    packet.envelope.nonce.length === 0 ||
    packet.envelope.nonce.length > 256 ||
    typeof packet.envelope.ciphertext !== "string" ||
    packet.envelope.ciphertext.length === 0 ||
    packet.envelope.ciphertext.length > 10_000_000 ||
    !Number.isSafeInteger(packet.envelope.timestamp) ||
    packet.envelope.timestamp < now - 300_000 ||
    packet.envelope.timestamp > now + 300_000
  ) {
    return false;
  }
  return true;
}

function stripPrototypeKeys(value) {
  if (!value || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(stripPrototypeKeys);
  const clean = Object.create(null);
  for (const key of Object.keys(value)) {
    if (key === "__proto__" || key === "constructor" || key === "prototype") {
      continue;
    }
    clean[key] = stripPrototypeKeys(value[key]);
  }
  return clean;
}

function isIpTarpitted(ip, now = Date.now()) {
  const until = tarpittedIps.get(ip);
  if (until === undefined) return false;
  if (until <= now) {
    tarpittedIps.delete(ip);
    return false;
  }
  return true;
}

function recordAuthFailure(ip, now = Date.now()) {
  let bucket = ipAuthFailures.get(ip);
  if (!bucket || now - bucket.windowStart >= TARPIT_WINDOW_MS) {
    bucket = { count: 0, windowStart: now };
    ipAuthFailures.set(ip, bucket);
  }
  bucket.count += 1;
  if (bucket.count >= TARPIT_FAILURE_THRESHOLD) {
    tarpittedIps.set(ip, now + TARPIT_DURATION_MS);
    ipAuthFailures.delete(ip);
    securityLog("ip_tarpitted", { durationMs: TARPIT_DURATION_MS });
    return true;
  }
  return false;
}

function pruneSeenTokenNonces(now = Date.now()) {
  for (const [nonce, expiresAt] of seenTokenNonces) {
    if (expiresAt <= now) seenTokenNonces.delete(nonce);
  }
  while (seenTokenNonces.size >= MAX_SEEN_TOKEN_NONCES) {
    const oldestKey = seenTokenNonces.keys().next().value;
    if (oldestKey === undefined) break;
    seenTokenNonces.delete(oldestKey);
  }
}

function resetSecurityState() {
  ipAuthFailures.clear();
  tarpittedIps.clear();
  ipSocketCounts.clear();
  seenTokenNonces.clear();
}

function verifyTokenAgainstSecret(token, secret) {
  if (!secret) return false;
  const match = SHORT_LIVED_TOKEN_RE.exec(token);
  if (match) {
    const expiresAt = Number(match[1]);
    if (!Number.isSafeInteger(expiresAt) || expiresAt <= Date.now()) return false;
    const payload = `v1.${match[1]}.${match[2]}`;
    const expectedSig = createHmac("sha256", secret).update(payload).digest();
    const suppliedSig = Buffer.from(match[3], "base64url");
    if (
      suppliedSig.length !== expectedSig.length ||
      suppliedSig.toString("base64url") !== match[3]
    ) {
      return false;
    }
    return timingSafeEqual(suppliedSig, expectedSig);
  }
  const supplied = Buffer.from(token, "utf8");
  const expected = Buffer.from(secret, "utf8");
  if (supplied.length !== expected.length) return false;
  return timingSafeEqual(supplied, expected);
}

function isAuthorizedRelayRequest(
  request,
  activeSecret = RELAY_TOKEN,
  previousSecret = RELAY_TOKEN_PREVIOUS,
  socket = null,
) {
  if (!activeSecret && !previousSecret) return true;
  if (socket?._uqzeraAuthenticated === true) return true;
  const token = request?.authToken;
  if (typeof token !== "string") return false;
  const verified =
    (Boolean(activeSecret) && verifyTokenAgainstSecret(token, activeSecret)) ||
    (Boolean(previousSecret) && verifyTokenAgainstSecret(token, previousSecret));
  if (!verified) return false;

  const match = SHORT_LIVED_TOKEN_RE.exec(token);
  if (match) {
    const expiresAt = Number(match[1]);
    const nonce = match[2];
    const now = Date.now();
    const existingExpiry = seenTokenNonces.get(nonce);
    if (existingExpiry !== undefined && existingExpiry > now) {
      securityLog("token_nonce_replayed", {});
      return false;
    }
    if (seenTokenNonces.size >= MAX_SEEN_TOKEN_NONCES) {
      pruneSeenTokenNonces(now);
    }
    seenTokenNonces.set(nonce, expiresAt);
  }

  if (socket && typeof socket === "object") {
    socket._uqzeraAuthenticated = true;
  }
  return true;
}

function pushRoute(route, id, message) {
  // Per-recipient offline queue ingress cap (100/min)
  if (!checkIpRateLimit(`route:${route}`, RECIPIENT_INGRESS_LIMIT).allowed) {
    return false;
  }
  if (!routeQueueStore.push(route, id, message)) {
    return false;
  }
  for (const subscriber of subscribers.get(route) ?? []) send(subscriber, message);
  return true;
}

function processRelayRequest(request, respond, socket = null) {
  if (!request || typeof request !== "object" || Array.isArray(request)) {
    respond({ status: "error", message: "Invalid request" });
    return true;
  }

  const errorResponse = (message) =>
    typeof request.id === "string"
      ? { status: "error", message, id: request.id }
      : { status: "error", message };

  if (!isAuthorizedRelayRequest(request, RELAY_TOKEN, RELAY_TOKEN_PREVIOUS, socket)) {
    respond(errorResponse("Relay authentication failed"));
    return true;
  }

  if (request.type === "subscribe") {
    const hasChallenge = request.challenge !== undefined;
    const validChallenge =
      !hasChallenge ||
      (typeof request.challenge === "string" &&
        request.challenge.length > 0 &&
        typeof socket?._uqzeraChallenge === "string" &&
        request.challenge === socket._uqzeraChallenge);
    const subscribeCanonical = hasChallenge
      ? `subscribe:${request.id}:${request.recipientPubKey}:${request.timestamp}:${request.challenge}`
      : `subscribe:${request.id}:${request.recipientPubKey}:${request.timestamp}`;
    if (
      typeof request.id !== "string" ||
      request.id.length === 0 ||
      request.id.length > 128 ||
      !socket ||
      !validChallenge ||
      !validPublicKey(request.recipientPubKey) ||
      !validControlTimestamp(request.timestamp) ||
      !verifyRouteSignature(
        request.recipientPubKey,
        subscribeCanonical,
        request.signature,
      )
    ) {
      respond(errorResponse("Invalid subscription route"));
      return true;
    }
    const replayKey = `subscribe:${request.recipientPubKey}:${request.id}`;
    if (isReplayedControlFrame(replayKey)) {
      securityLog("control_frame_replayed", { type: "subscribe" });
      respond(errorResponse("Invalid subscription route"));
      return true;
    }
    recordControlFrame(replayKey, request.timestamp);
    const route = request.recipientPubKey;
    const connected = subscribers.get(route) ?? new Set();
    connected.add(socket);
    subscribers.set(route, connected);
    for (const queued of routeQueueStore.get(route)) send(socket, queued.message);
    respond(acknowledgement(request.id));
    return true;
  }

  if (request.type === "publish") {
    const packet = request.packet;
    const route = packet?.recipientSigningPubKey ?? packet?.envelope?.recipientPubKey;
    if (
      typeof request.id !== "string" ||
      !validPacket(packet) ||
      !route ||
      route === ""
    ) {
      respond(errorResponse("Invalid encrypted envelope"));
      return true;
    }
    const encoded = JSON.stringify({ type: "message", packet });
    if (Buffer.byteLength(encoded) > MAX_REQUEST_BYTES) {
      respond(errorResponse("Encrypted envelope is too large"));
      return true;
    }
    if (!pushRoute(route, packet.id, { type: "message", packet })) {
      respond(errorResponse("Recipient queue is full"));
      return true;
    }
    respond(acknowledgement(request.id));
    return true;
  }

  if (request.type === "receipt") {
    if (
      typeof request.id !== "string" ||
      typeof request.messageId !== "string" ||
      (request.status !== "delivered" && request.status !== "read") ||
      !validPublicKey(request.recipientPubKey)
    ) {
      respond(errorResponse("Invalid delivery receipt"));
      return true;
    }
    const forwardedReceipt = {
      type: "receipt",
      id: request.id,
      messageId: request.messageId,
      status: request.status,
      recipientPubKey: request.recipientPubKey,
      ...(typeof request.senderPubKey === "string"
        ? { senderPubKey: request.senderPubKey }
        : {}),
      ...(typeof request.senderEncryptionPubKey === "string"
        ? { senderEncryptionPubKey: request.senderEncryptionPubKey }
        : {}),
      ...(Number.isSafeInteger(request.timestamp)
        ? { timestamp: request.timestamp }
        : {}),
      ...(typeof request.signature === "string"
        ? { signature: request.signature }
        : {}),
    };
    if (!pushRoute(request.recipientPubKey, request.id, forwardedReceipt)) {
      respond(errorResponse("Recipient queue is full"));
      return true;
    }
    respond(acknowledgement(request.id));
    return true;
  }

  if (request.type === "ack") {
    const hasChallenge = request.challenge !== undefined;
    const validChallenge =
      !hasChallenge ||
      (typeof request.challenge === "string" &&
        request.challenge.length > 0 &&
        typeof socket?._uqzeraChallenge === "string" &&
        request.challenge === socket._uqzeraChallenge);
    const ackCanonical = hasChallenge
      ? `ack:${request.id}:${request.recipientPubKey}:${request.messageId}:${request.timestamp}:${request.challenge}`
      : `ack:${request.id}:${request.recipientPubKey}:${request.messageId}:${request.timestamp}`;
    if (
      typeof request.id !== "string" ||
      request.id.length === 0 ||
      request.id.length > 128 ||
      typeof request.messageId !== "string" ||
      request.messageId.length === 0 ||
      request.messageId.length > 128 ||
      !validChallenge ||
      !validPublicKey(request.recipientPubKey) ||
      !validControlTimestamp(request.timestamp) ||
      !verifyRouteSignature(
        request.recipientPubKey,
        ackCanonical,
        request.signature,
      )
    ) {
      respond(errorResponse("Invalid delivery acknowledgement"));
      return true;
    }
    const replayKey = `ack:${request.recipientPubKey}:${request.id}`;
    if (isReplayedControlFrame(replayKey)) {
      securityLog("control_frame_replayed", { type: "ack" });
      respond(errorResponse("Invalid delivery acknowledgement"));
      return true;
    }
    recordControlFrame(replayKey, request.timestamp);
    routeQueueStore.ack(request.recipientPubKey, request.messageId);
    respond(acknowledgement(request.id));
    return true;
  }

  if (
    request.action === "create" ||
    request.action === "create_queue"
  ) {
    if (queues.size >= MAX_QUEUES) {
      respond({ status: "error", message: "Queue limit reached" });
      return true;
    }
    let queueId;
    do {
      queueId = randomBytes(16).toString("base64url");
    } while (queues.has(queueId));
    queues.set(queueId, []);
    respond({ status: "ok", action: "create", queueId, id: request.id });
    return true;
  }

  if (request.action === "push") {
    if (
      typeof request.queueId !== "string" ||
      !QUEUE_ID_RE.test(request.queueId) ||
      typeof request.payload !== "string" ||
      request.payload.length > MAX_REQUEST_BYTES
    ) {
      respond({ status: "error", message: "Invalid queue ID or payload", id: request.id });
      return true;
    }
    const pending = queues.get(request.queueId);
    if (!pending || pending.length >= MAX_MESSAGES_PER_ROUTE) {
      respond({ status: "error", message: "Queue not found or full", id: request.id });
      return true;
    }
    // F-19/F-21: enforce the same global queued-bytes budget the /relay route
    // uses. Entry bytes are measured like queueEntryBytes() so both paths draw
    // from an equivalent accounting of the server-wide memory limit.
    const entryBytes = queueEntryBytes({ id: request.queueId, message: request.payload });
    if (legacyQueuedBytes + entryBytes > MAX_QUEUED_BYTES) {
      securityLog("legacy_queue_budget_exhausted", { queueId: request.queueId });
      respond({ status: "error", message: "Server queue memory budget exhausted", id: request.id });
      return true;
    }
    legacyQueuedBytes += entryBytes;
    pending.push({ payload: request.payload, createdAt: Date.now(), entryBytes });
    respond({ status: "ok", action: "push", queueId: request.queueId, id: request.id });
    return true;
  }

  if (request.action === "pull") {
    if (typeof request.queueId !== "string" || !QUEUE_ID_RE.test(request.queueId)) {
      respond({ status: "error", message: "Invalid queue ID", id: request.id });
      return true;
    }
    const pending = queues.get(request.queueId);
    if (!pending) {
      respond({ status: "error", message: "Queue not found", id: request.id });
      return true;
    }
    const messages = pending.map((entry) => entry.payload);
    // F-19/F-21: release the pulled entries' bytes back to the global budget.
    for (const entry of pending) legacyQueuedBytes -= entry.entryBytes ?? 0;
    if (legacyQueuedBytes < 0) legacyQueuedBytes = 0;
    queues.delete(request.queueId);
    respond({ status: "ok", action: "pull", queueId: request.queueId, messages, id: request.id });
    return true;
  }

  respond({ status: "error", message: "Unknown relay request", id: request.id });
  return true;
}

function pruneExpiredMessages() {
  routeQueueStore.pruneExpired();
}

function pruneExpiredQueues() {
  const cutoff = Date.now() - MESSAGE_TTL_MS;
  for (const [queueId, pending] of queues) {
    // F-19/F-21: expired legacy entries release their bytes back to the global
    // budget, mirroring removeQueuedBytes() for the /relay route queues.
    const kept = [];
    for (const entry of pending) {
      if (entry.createdAt > cutoff) kept.push(entry);
      else legacyQueuedBytes -= entry.entryBytes ?? 0;
    }
    if (legacyQueuedBytes < 0) legacyQueuedBytes = 0;
    if (kept.length === 0) queues.delete(queueId);
    else if (kept.length !== pending.length) queues.set(queueId, kept);
  }
}

function parsePositiveInt(value) {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

const MAX_CONNECTIONS = parsePositiveInt(process.env.UQZERA_MAX_CONNECTIONS) ?? DEFAULT_MAX_CONNECTIONS;
const RELAY_RATE_LIMIT = parsePositiveInt(process.env.UQZERA_RELAY_RATE_LIMIT) ?? DEFAULT_RELAY_RATE_LIMIT;
const RELAY_RATE_WINDOW_MS = parsePositiveInt(process.env.UQZERA_RELAY_RATE_WINDOW_MS) ?? DEFAULT_RELAY_RATE_WINDOW_MS;
const RELAY_HTTP_RATE_LIMIT = parsePositiveInt(process.env.UQZERA_RELAY_HTTP_RATE_LIMIT) ?? RELAY_RATE_LIMIT;
const RELAY_HTTP_RATE_WINDOW_MS = parsePositiveInt(process.env.UQZERA_RELAY_HTTP_RATE_WINDOW_MS) ?? RELAY_RATE_WINDOW_MS;

async function readJsonBody(request, response) {
  const declaredLength = Number(request.headers["content-length"]);
  if (Number.isFinite(declaredLength) && declaredLength > MAX_REQUEST_BYTES) {
    response.writeHead(413).end();
    return null;
  }

  const chunks = [];
  let byteLength = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    byteLength += buffer.length;
    if (byteLength > MAX_FRAME_BYTES) {
      response.writeHead(413).end();
      return null;
    }
    chunks.push(buffer);
  }

  try {
    return stripPrototypeKeys(JSON.parse(Buffer.concat(chunks).toString("utf8")));
  } catch {
    response.writeHead(400, { "content-type": "application/json" });
    response.end(JSON.stringify({ status: "error", code: "INVALID_JSON", message: "Malformed JSON body" }));
    return null;
  }
}

function sendProtocolError(response, error) {
  if (error instanceof RelayProtocolError) {
    response.writeHead(error.statusCode, { "content-type": "application/json" });
    response.end(JSON.stringify(error.toJSON()));
    return;
  }
  response.writeHead(500, { "content-type": "application/json" });
  response.end(
    JSON.stringify({
      status: "error",
      code: "INTERNAL_ERROR",
      message: error instanceof Error ? error.message : "Internal relay error",
    }),
  );
}

function extractDeviceHeaders(request) {
  const rootHash = request.headers["x-uqzera-root-hash"];
  const deviceId = request.headers["x-uqzera-device-id"];
  const epochHeader = request.headers["x-uqzera-device-epoch"];
  if (!rootHash && !deviceId) return null;
  return {
    rootHash: Array.isArray(rootHash) ? rootHash[0] : rootHash,
    deviceId: Array.isArray(deviceId) ? deviceId[0] : deviceId,
    claimedDeviceEpoch:
      epochHeader !== undefined
        ? Array.isArray(epochHeader)
          ? epochHeader[0]
          : epochHeader
        : undefined,
  };
}

const KNOWN_HTTP_ROUTES = new Set([
  "POST /relay",
  "GET /rekey/pending",
  "GET /checkpoint/latest",
  "POST /rekey/ack",
  "POST /rekey/rotate",
  "POST /identity/register",
  "POST /identity/delete",
  "POST /session/propose",
  "POST /session/commit",
  "POST /session/abort",
]);

const httpServer = createServer(async (request, response) => {
  const origin = request.headers.origin;
  const clientIp = clientAddress(request.socket, request);
  const parsedUrl = new URL(request.url ?? "/", "http://relay.local");
  const pathname = parsedUrl.pathname;

  // Security headers (M1) on every HTTP response.
  response.setHeader("Strict-Transport-Security", "max-age=63072000; includeSubDomains");
  response.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
  response.setHeader("X-Frame-Options", "DENY");
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Referrer-Policy", "no-referrer");
  response.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  response.setHeader("Cache-Control", "no-store");

  if (request.method === "GET" && pathname === "/health") {
    if (relayAuthority.tombstoneAuthority.getStatus() !== "READY") {
      response
        .writeHead(503, { "Content-Type": "application/json" })
        .end(JSON.stringify({ status: "error", code: "SERVICE_UNAVAILABLE" }));
      return;
    }
    response.writeHead(200, { "Content-Type": "application/json" }).end('{"status":"ok"}');
    return;
  }

  if (!isAllowedOrigin(origin)) {
    securityLog("origin_rejected", { clientIp, origin: origin ?? null });
    response.writeHead(403).end();
    return;
  }

  // Per-IP rate limit on the relay HTTP surface (C4/H2).
  const rate = checkIpRateLimit(`http:${clientIp}`);
  if (!rate.allowed) {
    securityLog("rate_limited", { clientIp, transport: "http" });
    response.writeHead(429, { "retry-after": String(Math.ceil(rate.retryAfterMs / 1000)) }).end();
    return;
  }

  if (origin) {
    response.setHeader("Access-Control-Allow-Origin", origin);
    response.setHeader("Vary", "Origin");
  }
  response.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  response.setHeader(
    "Access-Control-Allow-Headers",
    "content-type, x-uqzera-root-hash, x-uqzera-device-id, x-uqzera-device-epoch",
  );
  if (request.method === "OPTIONS") {
    response.writeHead(204).end();
    return;
  }

  const routeSignature = `${request.method} ${pathname}`;
  if (!KNOWN_HTTP_ROUTES.has(routeSignature)) {
    response.writeHead(404).end();
    return;
  }

  // C-24 / T-36 Startup & Replication Fencing Gate (503 SERVICE_UNAVAILABLE).
  try {
    relayAuthority.tombstoneAuthority.assertReady();
  } catch (error) {
    sendProtocolError(response, error);
    return;
  }

  // T-32 Stale-Device 3-Endpoint Scoping Gate across all authenticated device requests.
  const deviceCtx = extractDeviceHeaders(request);
  if (deviceCtx) {
    try {
      await relayAuthority.tombstoneAuthority.assertDeviceAccess({
        ...deviceCtx,
        method: request.method,
        pathname,
      });
    } catch (error) {
      sendProtocolError(response, error);
      return;
    }
  }

  try {
    if (routeSignature === "GET /rekey/pending") {
      const rootHash = deviceCtx?.rootHash ?? parsedUrl.searchParams.get("rootHash");
      const deviceId = deviceCtx?.deviceId ?? parsedUrl.searchParams.get("deviceId");
      const claimedDeviceEpoch = deviceCtx?.claimedDeviceEpoch ?? parsedUrl.searchParams.get("deviceEpoch");
      const packages = await relayAuthority.tombstoneAuthority.getPendingRekey({
        rootHash,
        deviceId,
        claimedDeviceEpoch,
      });
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ status: "ok", packages }));
      return;
    }

    if (routeSignature === "GET /checkpoint/latest") {
      const checkpoint = await relayAuthority.tombstoneAuthority.getLatestCheckpoint(
        deviceCtx ?? undefined,
      );
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ status: "ok", ...checkpoint }));
      return;
    }

    const parsed = await readJsonBody(request, response);
    if (parsed === null) return;

    if (routeSignature === "POST /rekey/ack") {
      const out = await relayAuthority.tombstoneAuthority.ackRekey({
        rootHash: deviceCtx?.rootHash ?? parsed.rootHash,
        deviceId: deviceCtx?.deviceId ?? parsed.deviceId,
        claimedDeviceEpoch: deviceCtx?.claimedDeviceEpoch ?? parsed.deviceEpoch,
        ackedEpoch: parsed.ackedEpoch,
      });
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify(out));
      return;
    }

    if (routeSignature === "POST /rekey/rotate") {
      const out = await relayAuthority.tombstoneAuthority.rotateEpochAndQueueRekey({
        participatingRootHashes: parsed.participatingRootHashes,
        targetRootHash: parsed.targetRootHash,
        newEpoch: parsed.newEpoch,
        packages: parsed.packages,
      });
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ status: "ok", ...out }));
      return;
    }

    if (routeSignature === "POST /identity/register") {
      const out = await relayAuthority.tombstoneAuthority.registerIdentity({
        rootHash: parsed.rootHash,
        activeEpoch: parsed.activeEpoch ?? 1,
        devices: parsed.devices ?? [],
      });
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ status: "ok", ...out }));
      return;
    }

    if (routeSignature === "POST /identity/delete") {
      const out = await relayAuthority.tombstoneAuthority.deleteIdentity({
        rootHash: parsed.rootHash,
        expectedOriginalOperation: parsed.expectedOriginalOperation ?? null,
      });
      response.writeHead(200, { "content-type": "application/json" });
      response.end(
        JSON.stringify({
          status: "ok",
          rootHash: out.rootHash,
          systemIdentifier: out.systemIdentifier.toString(),
          tombstoneXid8: out.tombstoneXid8.toString(),
          idempotentOriginalMatch: out.idempotentOriginalMatch,
        }),
      );
      return;
    }

    if (routeSignature === "POST /session/propose") {
      const out = await relayAuthority.casStore.proposeSession(parsed);
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify(out));
      return;
    }

    if (routeSignature === "POST /session/commit") {
      const out = await relayAuthority.casStore.commitSession(parsed);
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify(out));
      return;
    }

    if (routeSignature === "POST /session/abort") {
      const out = await relayAuthority.casStore.abortSession(parsed);
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify(out));
      return;
    }

    // routeSignature === "POST /relay"
    if (
      parsed &&
      typeof parsed === "object" &&
      parsed.type === "publish" &&
      (parsed.senderRootHash || parsed.recipientRootHash)
    ) {
      const roots = [parsed.senderRootHash, parsed.recipientRootHash].filter(Boolean);
      await relayAuthority.tombstoneAuthority.withSharedIdentityLocks(roots, async () => true);
    }

    let result;
    processRelayRequest(parsed, (value) => {
      result = value;
    });
    const statusCode = result?.status === "ok" ? 200 : 400;
    response.writeHead(statusCode, { "content-type": "application/json" });
    response.end(JSON.stringify(result));
  } catch (error) {
    sendProtocolError(response, error);
  }
});

const wss = new WebSocketServer({
  server: httpServer,
  maxPayload: MAX_FRAME_BYTES,
  verifyClient: ({ origin }, done) => {
    const allowed = isAllowedOrigin(origin);
    if (!allowed) {
      securityLog("ws_origin_rejected", { origin: origin ?? null });
      done(false, 403);
      return;
    }
    if (relayAuthority.tombstoneAuthority.getStatus() !== "READY") {
      done(false, 503);
      return;
    }
    done(true, 200);
  },
});
wss.on("connection", (socket, request) => {
  const clientIp = clientAddress(request?.socket, request);

  if (isIpTarpitted(clientIp)) {
    securityLog("connection_rejected", { reason: "tarpitted" });
    socket.close(1008, "Temporarily blocked");
    return;
  }

  const currentIpSockets = (ipSocketCounts.get(clientIp) ?? 0) + 1;
  if (currentIpSockets > MAX_WS_PER_IP) {
    securityLog("connection_rejected", { reason: "ip_connection_limit" });
    socket.close(1013, "Per-IP connection limit reached");
    return;
  }
  ipSocketCounts.set(clientIp, currentIpSockets);

  if (isIpTarpitted(clientIp)) {
    securityLog("connection_rejected", { reason: "tarpitted" });
    socket.close(1008, "Temporarily blocked");
    return;
  }

  const currentIpSockets = (ipSocketCounts.get(clientIp) ?? 0) + 1;
  if (currentIpSockets > MAX_WS_PER_IP) {
    securityLog("connection_rejected", { reason: "ip_connection_limit" });
    socket.close(1013, "Per-IP connection limit reached");
    return;
  }
  ipSocketCounts.set(clientIp, currentIpSockets);

  // H1: hard cap on concurrent connections.
  liveConnections += 1;
  if (liveConnections > MAX_CONNECTIONS) {
    securityLog("connection_rejected", { reason: "connection_limit" });
    socket.close(1013, "Connection limit reached");
    return;
  }

  // Per-connection server challenge for PoP control frames (subscribe/ack).
  const wsChallenge = randomBytes(32).toString("base64url");
  socket._uqzeraChallenge = wsChallenge;
  send(socket, { type: "challenge", nonce: wsChallenge });

  // Disconnect sockets that do not authenticate/send a valid frame within 5s.
  let authenticated = false;
  const authTimer = setTimeout(() => {
    if (!authenticated && socket.readyState === WebSocket.OPEN) {
      securityLog("ws_auth_timeout", { timeoutMs: WS_AUTH_TIMEOUT_MS });
      socket.close(1008, "Authentication timeout");
    }
  }, WS_AUTH_TIMEOUT_MS);
  authTimer.unref?.();

  // M4: heartbeat + slow-reader 1MB backpressure guard.
  let alive = true;
  socket.on("pong", () => {
    alive = true;
  });
  const pingTimer = setInterval(() => {
    if (alive === false || socket.bufferedAmount > WS_MAX_BUFFERED_BYTES) {
      socket.terminate();
      return;
    }
    alive = false;
    socket.ping();
  }, WS_PING_INTERVAL_MS);
  pingTimer.unref?.();

  const connectedRoutes = new Set();

  // Per-connection message rate limit (C4/H2).
  const recentEvents = [];
  const allowMessage = () => {
    const now = Date.now();
    while (recentEvents.length > 0 && now - recentEvents[0] >= RELAY_RATE_WINDOW_MS) {
      recentEvents.shift();
    }
    if (recentEvents.length >= RELAY_RATE_LIMIT) return false;
    recentEvents.push(now);
    return true;
  };

  socket.on("message", async (message) => {
    if (isIpTarpitted(clientIp)) {
      socket.close(1008, "Temporarily blocked");
      return;
    }
    if (relayAuthority.tombstoneAuthority.getStatus() !== "READY") {
      send(socket, {
        status: "error",
        code: "SERVICE_UNAVAILABLE",
        message: "Relay tombstone authority is unavailable",
      });
      socket.close(1013, "Service unavailable");
      return;
    }
    if (!checkIpRateLimit(`ws:${clientIp}`, WS_IP_RATE_LIMIT).allowed) {
      securityLog("rate_limited", { transport: "websocket_ip_limit" });
      send(socket, { status: "error", message: "Too many relay requests" });
      return;
    }
    if (!allowMessage()) {
      securityLog("rate_limited", { transport: "websocket" });
      send(socket, { status: "error", message: "Too many relay requests" });
      return;
    }

    let parsed;
    try {
      parsed = stripPrototypeKeys(JSON.parse(message.toString()));
    } catch {
      recordAuthFailure(clientIp);
      send(socket, { status: "error", message: "Invalid request format" });
      return;
    }

    if (parsed && typeof parsed === "object" && parsed.deviceAuth) {
      try {
        await relayAuthority.tombstoneAuthority.assertDeviceAccess({
          rootHash: parsed.deviceAuth.rootHash,
          deviceId: parsed.deviceAuth.deviceId,
          claimedDeviceEpoch: parsed.deviceAuth.deviceEpoch,
          method: "WS",
          pathname: "/ws",
        });
      } catch (error) {
        if (error instanceof RelayProtocolError) {
          send(socket, { ...error.toJSON(), ...(parsed.id ? { id: parsed.id } : {}) });
          return;
        }
        send(socket, { status: "error", message: "Device verification failed" });
        return;
      }
    }

    if (
      parsed &&
      typeof parsed === "object" &&
      parsed.type === "publish" &&
      (parsed.senderRootHash || parsed.recipientRootHash)
    ) {
      try {
        const roots = [parsed.senderRootHash, parsed.recipientRootHash].filter(Boolean);
        await relayAuthority.tombstoneAuthority.withSharedIdentityLocks(roots, async () => true);
      } catch (error) {
        if (error instanceof RelayProtocolError) {
          send(socket, { ...error.toJSON(), ...(parsed.id ? { id: parsed.id } : {}) });
          return;
        }
        send(socket, { status: "error", message: "Identity lock verification failed" });
        return;
      }
    }

    const pubKeyForLimit =
      parsed && typeof parsed === "object"
        ? parsed.recipientPubKey || parsed.senderPubKey || parsed.packet?.senderPubKey
        : null;
    if (
      typeof pubKeyForLimit === "string" &&
      !checkIpRateLimit(`pk:${pubKeyForLimit}`, PUBKEY_FRAME_LIMIT, PUBKEY_FRAME_WINDOW_MS).allowed
    ) {
      securityLog("rate_limited", { transport: "pubkey_limit" });
      send(socket, { status: "error", message: "Too many relay requests" });
      return;
    }

    const isSubscribe =
      parsed &&
      typeof parsed === "object" &&
      parsed.type === "subscribe" &&
      typeof parsed.recipientPubKey === "string";

    if (isSubscribe && !connectedRoutes.has(parsed.recipientPubKey)) {
      if (connectedRoutes.size >= MAX_ROUTES_PER_CONNECTION) {
        send(socket, { status: "error", message: "Too many subscriptions" });
        socket.close(1013, "Subscription limit reached");
        return;
      }
    }

    processRelayRequest(
      parsed,
      (response) => {
        if (response?.status === "ok") {
          authenticated = true;
          clearTimeout(authTimer);
          if (isSubscribe) {
            connectedRoutes.add(parsed.recipientPubKey);
          }
        } else if (
          response?.status === "error" &&
          (response.message === "Relay authentication failed" ||
            response.message === "Invalid route signature")
        ) {
          recordAuthFailure(clientIp);
        }
        send(socket, response);
      },
      socket
    );
  });

  const cleanupSocket = () => {
    clearInterval(pingTimer);
    clearTimeout(authTimer);
    if (socket._UQZERAClosed) return;
    socket._UQZERAClosed = true;
    liveConnections -= 1;
    const nextCount = (ipSocketCounts.get(clientIp) ?? 1) - 1;
    if (nextCount <= 0) ipSocketCounts.delete(clientIp);
    else ipSocketCounts.set(clientIp, nextCount);
    for (const route of connectedRoutes) {
      const connected = subscribers.get(route);
      connected?.delete(socket);
      if (connected?.size === 0) subscribers.delete(route);
    }
    connectedRoutes.clear();
  };

  socket.on("close", cleanupSocket);
  socket.on("error", cleanupSocket);
});

setInterval(pruneExpiredMessages, 60_000).unref();
setInterval(pruneExpiredQueues, 60_000).unref();
setInterval(pruneSeenControlFrames, 60_000).unref();
setInterval(pruneSeenTokenNonces, 60_000).unref();

function assertProductionStartupConfig(env = process.env) {
  if (env.NODE_ENV === "production" && !env.UQZERA_RELAY_TOKEN?.trim()) {
    throw new Error("UQZERA_RELAY_TOKEN must be set when NODE_ENV=production.");
  }
}

export {
  validPublicKey,
  validPacket,
  processRelayRequest,
  isAuthorizedRelayRequest,
  isAllowedOrigin,
  assertProductionStartupConfig,
  stripPrototypeKeys,
  isIpTarpitted,
  recordAuthFailure,
  resetSecurityState,
  clientAddress,
  httpServer,
  relayAuthority,
  setRelayAuthority,
};

// Only bind the port when executed directly (node src/index.js), not when
// imported by the test suite.
if (isMainModule) {
  try {
    assertProductionStartupConfig(process.env);
    if (process.env.UQZERA_HOLD_STARTUP_GATE !== "true") {
      await relayAuthority.tombstoneAuthority.initialize();
    }
  } catch (error) {
    securityLog("startup_rejected", {
      reason: error instanceof Error ? error.message : String(error),
    });
    process.exit(1);
  }
  httpServer.listen(PORT, () => {
    securityLog("relay_started", {
      port: PORT,
      maxConnections: MAX_CONNECTIONS,
      rateLimit: `${RELAY_RATE_LIMIT}/${RELAY_RATE_WINDOW_MS}ms`,
      auth: RELAY_TOKEN ? "token" : "anonymous",
      authorityStatus: relayAuthority.tombstoneAuthority.getStatus(),
    });
  });
}
