import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import {
  isAuthorizedRelayRequest,
  isIpTarpitted,
  recordAuthFailure,
  resetSecurityState,
  stripPrototypeKeys,
} from "../src/index.js";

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
  const activeSecret = "new-prod-secret-v2";
  const prevSecret = "old-prod-secret-v1";
  const exp = Date.now() + 60_000;
  const nonce = "a".repeat(32);
  const payload = `v1.${exp}.${nonce}`;
  const sigPrev = createHmac("sha256", prevSecret).update(payload).digest("base64url");
  const sigActive = createHmac("sha256", activeSecret).update(payload).digest("base64url");
  const sigInvalid = createHmac("sha256", "wrong-secret").update(payload).digest("base64url");

  assert.equal(
    isAuthorizedRelayRequest({ authToken: `${payload}.${sigActive}` }, activeSecret, prevSecret),
    true,
  );
  assert.equal(
    isAuthorizedRelayRequest({ authToken: `${payload}.${sigPrev}` }, activeSecret, prevSecret),
    true,
  );
  assert.equal(
    isAuthorizedRelayRequest({ authToken: `${payload}.${sigInvalid}` }, activeSecret, prevSecret),
    false,
  );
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
