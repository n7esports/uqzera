import test from "node:test";
import assert from "node:assert/strict";
import { createHmac, generateKeyPairSync, sign } from "node:crypto";
import {
  clientAddress,
  isAuthorizedRelayRequest,
  isIpTarpitted,
  processRelayRequest,
  recordAuthFailure,
  resetSecurityState,
  stripPrototypeKeys,
} from "../src/index.js";

function makeEd25519Identity() {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const rawPub = publicKey.export({ format: "der", type: "spki" }).subarray(-32);
  return {
    pubKeyB64: rawPub.toString("base64"),
    signMessage: (msg) => sign(null, Buffer.from(msg, "utf8"), privateKey).toString("base64"),
  };
}

test("stripPrototypeKeys removes __proto__, constructor, and prototype recursively", () => {
  const dirty = JSON.parse(
    '{"type":"publish","__proto__":{"polluted":true},"nested":{"constructor":{"x":1},"prototype":{"y":2},"ok":true}}',
  );
  const clean = stripPrototypeKeys(dirty);
  assert.equal(clean.type, "publish");
  assert.equal(clean.nested.ok, true);
  assert.equal(Object.prototype.hasOwnProperty.call(clean, "__proto__"), false);
  assert.equal(Object.prototype.hasOwnProperty.call(clean.nested, "constructor"), false);
  assert.equal(Object.prototype.hasOwnProperty.call(clean.nested, "prototype"), false);
});

test("isAuthorizedRelayRequest supports zero-downtime secret rotation via previousSecret", () => {
  resetSecurityState();
  const activeSecret = "new-prod-secret-v2";
  const prevSecret = "old-prod-secret-v1";
  const exp = Date.now() + 60_000;
  const payloadActive = `v1.${exp}.${"a".repeat(32)}`;
  const payloadPrev = `v1.${exp}.${"b".repeat(32)}`;
  const payloadInvalid = `v1.${exp}.${"c".repeat(32)}`;
  const sigActive = createHmac("sha256", activeSecret).update(payloadActive).digest("base64url");
  const sigPrev = createHmac("sha256", prevSecret).update(payloadPrev).digest("base64url");
  const sigInvalid = createHmac("sha256", "wrong-secret").update(payloadInvalid).digest("base64url");

  assert.equal(
    isAuthorizedRelayRequest({ authToken: `${payloadActive}.${sigActive}` }, activeSecret, prevSecret),
    true,
  );
  assert.equal(
    isAuthorizedRelayRequest({ authToken: `${payloadPrev}.${sigPrev}` }, activeSecret, prevSecret),
    true,
  );
  assert.equal(
    isAuthorizedRelayRequest({ authToken: `${payloadInvalid}.${sigInvalid}` }, activeSecret, prevSecret),
    false,
  );
  resetSecurityState();
});

test("single-use token nonce is rejected on reuse, does not poison on bad signature, and persists on same authenticated socket", () => {
  resetSecurityState();
  const secret = "single-use-secret";
  const exp = Date.now() + 60_000;
  const nonce = "d".repeat(32);
  const payload = `v1.${exp}.${nonce}`;
  const badSig = createHmac("sha256", "wrong-secret").update(payload).digest("base64url");
  const goodSig = createHmac("sha256", secret).update(payload).digest("base64url");

  // Bad signature must NOT poison the nonce map.
  assert.equal(isAuthorizedRelayRequest({ authToken: `${payload}.${badSig}` }, secret, null), false);

  // Legitimate first use on socketA succeeds.
  const socketA = {};
  assert.equal(
    isAuthorizedRelayRequest({ authToken: `${payload}.${goodSig}` }, secret, null, socketA),
    true,
  );

  // Subsequent frames on the same authenticated socketA continue to succeed.
  assert.equal(
    isAuthorizedRelayRequest({ authToken: `${payload}.${goodSig}` }, secret, null, socketA),
    true,
  );

  // Reuse of the same token nonce on a different socket or HTTP request is rejected.
  const socketB = {};
  assert.equal(
    isAuthorizedRelayRequest({ authToken: `${payload}.${goodSig}` }, secret, null, socketB),
    false,
  );
  assert.equal(
    isAuthorizedRelayRequest({ authToken: `${payload}.${goodSig}` }, secret, null),
    false,
  );
  resetSecurityState();
});

test("clientAddress extracts rightmost valid X-Forwarded-For IP only when trustProxy is enabled", () => {
  const socket = { remoteAddress: "10.0.0.1" };
  const req = {
    headers: {
      "x-forwarded-for": "1.2.3.4, 198.51.100.42, 203.0.113.77",
    },
  };

  assert.equal(clientAddress(socket, req, false), "10.0.0.1");
  assert.equal(clientAddress(socket, req, true), "203.0.113.77");

  const reqWithGarbage = {
    headers: {
      "x-forwarded-for": "198.51.100.9, not-an-ip",
    },
  };
  assert.equal(clientAddress(socket, reqWithGarbage, true), "198.51.100.9");
  assert.equal(clientAddress(socket, { headers: {} }, true), "10.0.0.1");
});

test("control frames enforce +/-120s clock skew and per-connection challenge binding", () => {
  resetSecurityState();
  const identity = makeEd25519Identity();
  const socket = { readyState: 1, send: () => {}, _uqzeraChallenge: "server-nonce-123" };

  // 150s old timestamp (within old 300s window, outside new 120s window) must be rejected.
  const staleTs = Date.now() - 150_000;
  const staleId = "sub-stale-1";
  const staleSig = identity.signMessage(
    `subscribe:${staleId}:${identity.pubKeyB64}:${staleTs}:server-nonce-123`,
  );
  let res;
  processRelayRequest(
    {
      type: "subscribe",
      id: staleId,
      recipientPubKey: identity.pubKeyB64,
      timestamp: staleTs,
      challenge: "server-nonce-123",
      signature: staleSig,
    },
    (r) => {
      res = r;
    },
    socket,
  );
  assert.equal(res.status, "error");

  // Mismatched challenge must be rejected even with fresh timestamp and valid signature.
  const now = Date.now();
  const wrongId = "sub-wrong-challenge";
  const wrongSig = identity.signMessage(
    `subscribe:${wrongId}:${identity.pubKeyB64}:${now}:wrong-nonce`,
  );
  processRelayRequest(
    {
      type: "subscribe",
      id: wrongId,
      recipientPubKey: identity.pubKeyB64,
      timestamp: now,
      challenge: "wrong-nonce",
      signature: wrongSig,
    },
    (r) => {
      res = r;
    },
    socket,
  );
  assert.equal(res.status, "error");

  // Matching challenge with fresh timestamp succeeds.
  const okId = "sub-ok-challenge";
  const okSig = identity.signMessage(
    `subscribe:${okId}:${identity.pubKeyB64}:${now}:server-nonce-123`,
  );
  processRelayRequest(
    {
      type: "subscribe",
      id: okId,
      recipientPubKey: identity.pubKeyB64,
      timestamp: now,
      challenge: "server-nonce-123",
      signature: okSig,
    },
    (r) => {
      res = r;
    },
    socket,
  );
  assert.equal(res.status, "ok");

  // Matching challenge on ack also succeeds.
  const ackId = "ack-ok-challenge";
  const ackSig = identity.signMessage(
    `ack:${ackId}:${identity.pubKeyB64}:msg-1:${now}:server-nonce-123`,
  );
  processRelayRequest(
    {
      type: "ack",
      id: ackId,
      messageId: "msg-1",
      recipientPubKey: identity.pubKeyB64,
      timestamp: now,
      challenge: "server-nonce-123",
      signature: ackSig,
    },
    (r) => {
      res = r;
    },
    socket,
  );
  assert.equal(res.status, "ok");
  resetSecurityState();
});

test("recordAuthFailure tarpits an IP for 15 minutes after 10 failures and expires cleanly", () => {
  resetSecurityState();
  const ip = "203.0.113.99";
  const t0 = 1_700_000_000_000;
  for (let i = 0; i < 9; i += 1) {
    assert.equal(recordAuthFailure(ip, t0), false);
    assert.equal(isIpTarpitted(ip, t0), false);
  }
  assert.equal(recordAuthFailure(ip, t0), true);
  assert.equal(isIpTarpitted(ip, t0 + 1000), true);
  assert.equal(isIpTarpitted(ip, t0 + 15 * 60 * 1000 + 1), false);
  resetSecurityState();
});

