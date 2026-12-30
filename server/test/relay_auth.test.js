import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac, generateKeyPairSync, randomBytes, sign } from "node:crypto";

// The bug reproduces when a token has the same JS code-unit length as the
// configured RELAY_TOKEN but a different UTF-8 byte length. Set the token FIRST
// so the module reads it before it is imported.
process.env.UQZERA_RELAY_TOKEN = "\u4E00"; // 1 code unit, 3 UTF-8 bytes

const {
  isAuthorizedRelayRequest,
  processRelayRequest,
  assertProductionStartupConfig,
} = await import("../src/index.js");
const configured = (process.env.UQZERA_RELAY_TOKEN ?? "").trim();

function makeEd25519Identity() {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const spki = publicKey.export({ type: "spki", format: "der" });
  const rawPubKey = spki.subarray(spki.length - 32);
  return {
    publicKeyB64: rawPubKey.toString("base64"),
    signMessage: (msg) => sign(null, Buffer.from(msg, "utf8"), privateKey).toString("base64"),
  };
}

function mintShortLivedToken(secret, expiresAt) {
  const nonce = randomBytes(16).toString("hex");
  const payload = `v1.${expiresAt}.${nonce}`;
  const sig = createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

test("isAuthorizedRelayRequest: compare UTF-8 byte lengths, return false (no throw)", () => {
  const token = "\u00E9"; // 1 code unit, 2 UTF-8 bytes
  assert.equal(token.length, configured.length, "same code-unit length");
  assert.equal(Buffer.from(token, "utf8").length, 2, "supplied is 2 UTF-8 bytes");
  assert.equal(Buffer.from(configured, "utf8").length, 3, "expected is 3 UTF-8 bytes");

  // Bug: timingSafeEqual(2, 3) throws TypeError. Fixed: returns false.
  const ok = isAuthorizedRelayRequest({ authToken: token });
  assert.equal(ok, false);
});

test("isAuthorizedRelayRequest: correct token with multi-byte char still matches", () => {
  const ok = isAuthorizedRelayRequest({ authToken: "\u4E00" });
  assert.equal(ok, true);
});

test("isAuthorizedRelayRequest: wrong token returns false, never throws", () => {
  const ok = isAuthorizedRelayRequest({ authToken: "nomatch" });
  assert.equal(ok, false);
});

test("isAuthorizedRelayRequest: accepts valid short-lived v1 HMAC token and rejects expired/tampered", () => {
  const valid = mintShortLivedToken(configured, Date.now() + 60_000);
  const expired = mintShortLivedToken(configured, Date.now() - 1_000);
  const tampered = valid.slice(0, -1) + (valid.endsWith("A") ? "B" : "A");

  assert.equal(isAuthorizedRelayRequest({ authToken: valid }), true);
  assert.equal(isAuthorizedRelayRequest({ authToken: expired }), false);
  assert.equal(isAuthorizedRelayRequest({ authToken: tampered }), false);
});

test("processRelayRequest enforces Ed25519 proof-of-possession on subscribe and ack", () => {
  const id = makeEd25519Identity();
  const wrong = makeEd25519Identity();
  const authToken = mintShortLivedToken(configured, Date.now() + 60_000);
  const fakeSocket = { readyState: 1, send: () => {} };
  const ts = Date.now();

  let subBad;
  processRelayRequest(
    {
      type: "subscribe",
      id: "sub-1",
      recipientPubKey: id.publicKeyB64,
      timestamp: ts,
      signature: wrong.signMessage(`subscribe:sub-1:${id.publicKeyB64}:${ts}`),
      authToken,
    },
    (res) => {
      subBad = res;
    },
    fakeSocket,
  );
  assert.equal(subBad.status, "error");

  let subOk;
  processRelayRequest(
    {
      type: "subscribe",
      id: "sub-2",
      recipientPubKey: id.publicKeyB64,
      timestamp: ts,
      signature: id.signMessage(`subscribe:sub-2:${id.publicKeyB64}:${ts}`),
      authToken,
    },
    (res) => {
      subOk = res;
    },
    fakeSocket,
  );
  assert.deepEqual(subOk, { status: "ok", id: "sub-2" });

  let ackBad;
  processRelayRequest(
    {
      type: "ack",
      id: "ack-1",
      messageId: "msg-1",
      recipientPubKey: id.publicKeyB64,
      timestamp: ts,
      signature: wrong.signMessage(`ack:ack-1:${id.publicKeyB64}:msg-1:${ts}`),
      authToken: mintShortLivedToken(configured, Date.now() + 60_000),
    },
    (res) => {
      ackBad = res;
    },
  );
  assert.equal(ackBad.status, "error");

  let ackOk;
  processRelayRequest(
    {
      type: "ack",
      id: "ack-2",
      messageId: "msg-1",
      recipientPubKey: id.publicKeyB64,
      timestamp: ts,
      signature: id.signMessage(`ack:ack-2:${id.publicKeyB64}:msg-1:${ts}`),
      authToken: mintShortLivedToken(configured, Date.now() + 60_000),
    },
    (res) => {
      ackOk = res;
    },
  );
  assert.deepEqual(ackOk, { status: "ok", id: "ack-2" });
});

test("assertProductionStartupConfig fails closed in production without UQZERA_RELAY_TOKEN", () => {
  assert.throws(() => assertProductionStartupConfig({ NODE_ENV: "production" }));
  assert.throws(() =>
    assertProductionStartupConfig({ NODE_ENV: "production", UQZERA_RELAY_TOKEN: "   " }),
  );
  assert.doesNotThrow(() =>
    assertProductionStartupConfig({ NODE_ENV: "production", UQZERA_RELAY_TOKEN: "secret" }),
  );
  assert.doesNotThrow(() => assertProductionStartupConfig({ NODE_ENV: "development" }));
});

test("isAllowedOrigin allows production and project Vercel previews while rejecting unrelated origins", async () => {
  const { isAllowedOrigin } = await import("../src/index.js");
  assert.equal(isAllowedOrigin("https://uqzera.vercel.app"), true);
  assert.equal(isAllowedOrigin("https://uqzera-git-testing-n7esports.vercel.app"), true);
  assert.equal(isAllowedOrigin("https://uqzera-abc123.vercel.app"), true);
  assert.equal(isAllowedOrigin("https://uqzera-private-messenger-abc123-wassay.vercel.app"), true);
  assert.equal(isAllowedOrigin(undefined), true);
  assert.equal(isAllowedOrigin(null), true);
  assert.equal(isAllowedOrigin("null"), true);

  assert.equal(isAllowedOrigin("https://evil.vercel.app"), false);
  assert.equal(isAllowedOrigin("https://uqzera.evil.vercel.app"), false);
  assert.equal(isAllowedOrigin("http://uqzera-git-testing-n7esports.vercel.app"), false);
  assert.equal(isAllowedOrigin("https://attacker.example.com"), false);
});

test("processRelayRequest echoes request id on auth error responses", () => {
  let response;
  processRelayRequest(
    { type: "publish", id: "pub-auth-err", authToken: "invalid" },
    (res) => {
      response = res;
    },
  );
  assert.deepEqual(response, {
    status: "error",
    message: "Relay authentication failed",
    id: "pub-auth-err",
  });
});

test("processRelayRequest forwards signed read receipts unmodified with recipientPubKey", () => {
  const sender = makeEd25519Identity();
  const recipient = makeEd25519Identity();
  const authToken = mintShortLivedToken(configured, Date.now() + 60_000);
  const delivered = [];
  const fakeSocket = {
    readyState: 1,
    send: (raw) => delivered.push(JSON.parse(raw)),
  };
  const ts = Date.now();

  processRelayRequest(
    {
      type: "subscribe",
      id: "sub-rcpt-1",
      recipientPubKey: sender.publicKeyB64,
      timestamp: ts,
      signature: sender.signMessage(`subscribe:sub-rcpt-1:${sender.publicKeyB64}:${ts}`),
      authToken,
    },
    () => {},
    fakeSocket,
  );

  let rcptAck;
  processRelayRequest(
    {
      type: "receipt",
      id: "rcpt-1",
      messageId: "msg-42",
      status: "read",
      recipientPubKey: sender.publicKeyB64,
      senderPubKey: recipient.publicKeyB64,
      senderEncryptionPubKey: recipient.publicKeyB64,
      timestamp: ts,
      signature: "sig-test",
      authToken: mintShortLivedToken(configured, Date.now() + 60_000),
    },
    (res) => {
      rcptAck = res;
    },
  );

  assert.deepEqual(rcptAck, { status: "ok", id: "rcpt-1" });
  const pushed = delivered.find((f) => f.type === "receipt" && f.id === "rcpt-1");
  assert.ok(pushed, "Expected receipt frame to be pushed to subscribed sender");
  assert.equal(pushed.recipientPubKey, sender.publicKeyB64);
  assert.equal(pushed.messageId, "msg-42");
  assert.equal(pushed.status, "read");
  assert.equal(pushed.senderPubKey, recipient.publicKeyB64);
  assert.equal(pushed.signature, "sig-test");
});
