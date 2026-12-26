// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi, afterEach } from "vitest";
import { generateIdentity, initCrypto, zeroMemory } from "../crypto";
import {
  buildEnvelope,
  decodeBytes,
  decryptEnvelopeV2,
  encodeBytes,
  encryptEnvelopeV2,
  openEnvelope,
  resetSeenEnvelopes,
  signEnvelope,
  verifySignedEnvelope,
} from "../protocol";
import {
  copyWithAutoClear,
  decryptAeadV2,
  encryptAeadV2,
  padPayloadToBucket,
  SeenEnvelopeTracker,
  signWithDomain,
  unpadPayloadFromBucket,
  validateAndSanitizeBackupImport,
  validateSafeExternalUrl,
  verifyWithDomain,
  withVaultLock,
} from "../securityHardening";
import { decryptBackupPayload, encryptBackupPayload } from "../encryptedBackup";
import {
  checkAppLockThrottle,
  recordFailedAppLockAttempt,
  resetAppLockThrottle,
} from "../appLock";
import { WebSocketRelayClient } from "../relay/relayClient";

describe("Phase C: AEAD AAD, Domain Separation, Bucket Padding & Anti-Replay", () => {
  it("encrypts and decrypts with AEAD AAD v2 and rejects tampered metadata", async () => {
    const sodium = await initCrypto();
    const key = sodium.randombytes_buf(sodium.crypto_aead_xchacha20poly1305_ietf_KEYBYTES);
    const meta = {
      senderPubKey: "a".repeat(64),
      recipientPubKey: "b".repeat(64),
      messageId: "msg-123",
      protocolVersion: "v2" as const,
      timestamp: Date.now(),
    };
    const plaintext = new TextEncoder().encode("Top secret payload");
    const { nonce, ciphertext } = await encryptAeadV2(plaintext, key, meta);

    const decrypted = await decryptAeadV2(ciphertext, nonce, key, meta);
    expect(new TextDecoder().decode(decrypted)).toBe("Top secret payload");

    // Tampering with any AAD header field must fail AEAD authentication
    await expect(
      decryptAeadV2(ciphertext, nonce, key, { ...meta, recipientPubKey: "c".repeat(64) }),
    ).rejects.toThrow();
    await expect(
      decryptAeadV2(ciphertext, nonce, key, { ...meta, messageId: "msg-tampered" }),
    ).rejects.toThrow();
    await expect(
      decryptAeadV2(ciphertext, nonce, key, { ...meta, timestamp: meta.timestamp + 1 }),
    ).rejects.toThrow();
  });

  it("enforces domain-separated Ed25519 signatures and rejects cross-domain reuse", async () => {
    const sodium = await initCrypto();
    const kp = sodium.crypto_sign_keypair();
    const payload = new TextEncoder().encode("canonical-bytes");

    const sig = await signWithDomain("uqzera:msg:v2", payload, kp.privateKey);
    expect(await verifyWithDomain("uqzera:msg:v2", payload, sig, kp.publicKey)).toBe(true);
    expect(await verifyWithDomain("uqzera:receipt:v1", payload, sig, kp.publicKey)).toBe(false);
    expect(await verifyWithDomain("uqzera:pop:v1", payload, sig, kp.publicKey)).toBe(false);
  });

  it("pads payloads into fixed buckets (256, 1024, 4096, 16384) and unpads cleanly", () => {
    const small = new TextEncoder().encode("hi");
    const paddedSmall = padPayloadToBucket(small);
    expect(paddedSmall.byteLength).toBe(256);
    expect(new TextDecoder().decode(unpadPayloadFromBucket(paddedSmall))).toBe("hi");

    const medium = new Uint8Array(500).fill(65);
    const paddedMed = padPayloadToBucket(medium);
    expect(paddedMed.byteLength).toBe(1024);
    expect(unpadPayloadFromBucket(paddedMed).byteLength).toBe(500);

    const large = new Uint8Array(5000).fill(66);
    expect(padPayloadToBucket(large).byteLength).toBe(16384);
  });

  it("drops replayed (senderPubKey, messageId) envelopes via SeenEnvelopeTracker", () => {
    const tracker = new SeenEnvelopeTracker(100);
    expect(tracker.checkAndRecord("senderA", "m1")).toBe(false);
    expect(tracker.checkAndRecord("senderA", "m1")).toBe(true);
    expect(tracker.checkAndRecord("senderB", "m1")).toBe(false);
  });

  it("serializes vault work via withVaultLock with graceful fallback", async () => {
    const result = await withVaultLock(async () => 42);
    expect(result).toBe(42);
  });
});

describe("Phase C & D: Backup Argon2id v2, Dry-Run Sanitizer, URL Guard, Lockout & Clipboard", () => {
  afterEach(() => {
    resetAppLockThrottle();
    vi.useRealTimers();
  });

  it("encrypts and decrypts .uqz.enc v2 (Argon2id + XChaCha20-Poly1305) and rejects wrong passphrases", async () => {
    const payload = { chats: [{ id: "1", alias: "Bob" }], notes: [] };
    const env = await encryptBackupPayload(payload, "strong-passphrase-123");
    expect(env.format).toBe("uqzera-backup-enc-v2");
    expect(env.kdf).toBe("argon2id13");

    const restored = await decryptBackupPayload<typeof payload>(env, "strong-passphrase-123");
    expect(restored).toEqual(payload);
    await expect(decryptBackupPayload(env, "wrong-pass")).rejects.toThrow();
  });

  it("strips prototype-pollution keys and rejects invalid schemas in validateAndSanitizeBackupImport", () => {
    const malicious = JSON.parse(
      '{"chats":[],"__proto__":{"polluted":true},"constructor":{"bad":1}}',
    );
    const clean = validateAndSanitizeBackupImport(malicious);
    expect(Object.prototype.hasOwnProperty.call(clean, "__proto__")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(clean, "constructor")).toBe(false);
    expect(() => validateAndSanitizeBackupImport({ chats: "not-an-array" })).toThrow();
  });

  it("allows strictly https: and mailto: URLs and blocks javascript:/data:/vbscript:", () => {
    expect(validateSafeExternalUrl("https://uqzera.vercel.app/")).toBe(
      "https://uqzera.vercel.app/",
    );
    expect(validateSafeExternalUrl("mailto:security@uqzera.net")).toBe(
      "mailto:security@uqzera.net",
    );
    expect(validateSafeExternalUrl("javascript:alert(1)")).toBeNull();
    expect(validateSafeExternalUrl("data:text/html,<script>alert(1)</script>")).toBeNull();
    expect(validateSafeExternalUrl("vbscript:msgbox(1)")).toBeNull();
  });

  it("triggers exponential lockout after 5 consecutive failed App Lock attempts", () => {
    resetAppLockThrottle();
    const t0 = 1_700_000_000_000;
    for (let i = 0; i < 4; i += 1) {
      recordFailedAppLockAttempt(t0);
      expect(checkAppLockThrottle(t0).locked).toBe(false);
    }
    recordFailedAppLockAttempt(t0);
    const lockedState = checkAppLockThrottle(t0 + 1000);
    expect(lockedState.locked).toBe(true);
    expect(lockedState.retryAfterMs).toBeGreaterThan(20_000);
    resetAppLockThrottle();
    expect(checkAppLockThrottle(t0 + 1000).locked).toBe(false);
  });

  it("wipes clipboard automatically after 30s in copyWithAutoClear", async () => {
    vi.useFakeTimers();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    const { copied } = await copyWithAutoClear("uqz1.secret", 30_000);
    expect(copied).toBe(true);
    expect(writeText).toHaveBeenCalledWith("uqz1.secret");

    vi.advanceTimersByTime(30_000);
    expect(writeText).toHaveBeenLastCalledWith("");
  });
});

describe("Phase A: Inbound Receipt Dispatch & Asset Integrity", () => {
  it("dispatches inbound type:'receipt' frames without swallowing them as RPC responses", () => {
    const client = new WebSocketRelayClient("wss://example.invalid");
    const received: string[] = [];
    const route = "A".repeat(43) + "=";
    client.subscribe(route, (raw) => {
      received.push(raw);
    });

    const receiptFrame = JSON.stringify({
      type: "receipt",
      id: "receipt-uuid-1",
      messageId: "msg-1",
      status: "read",
      recipientPubKey: route,
      senderPubKey: "B".repeat(43) + "=",
      timestamp: Date.now(),
      signature: "sig",
    });

    (client as unknown as { handleMessage: (_d: string) => void }).handleMessage(receiptFrame);
    expect(received).toHaveLength(1);
    expect(JSON.parse(received[0]).status).toBe("read");
  });

  it("verifies every icon referenced in public/manifest.json exists on disk and is non-empty", () => {
    const publicDir = path.resolve(process.cwd(), "public");
    const manifestPath = path.join(publicDir, "manifest.json");
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as {
      icons: Array<{ src: string }>;
      shortcuts: Array<{ url: string }>;
    };
    for (const icon of manifest.icons) {
      const fullPath = path.join(publicDir, icon.src.replace(/^\//, ""));
      expect(fs.existsSync(fullPath)).toBe(true);
      expect(fs.statSync(fullPath).size).toBeGreaterThan(0);
    }
    // No broken /contacts shortcut
    expect(manifest.shortcuts.some((s) => s.url === "/contacts")).toBe(false);
  });
});

describe("Live Production Wiring: protocol.ts & vault.ts", () => {
  afterEach(() => {
    resetSeenEnvelopes();
  });

  it("pads inner payloads to fixed buckets in buildEnvelope and unpads in openEnvelope", async () => {
    const recipient = await generateIdentity();
    const shortEnv = await buildEnvelope(
      { type: "text", content: "hi" },
      recipient.encryptionPublicKey,
    );
    const longerEnv = await buildEnvelope(
      { type: "text", content: "a".repeat(120) },
      recipient.encryptionPublicKey,
    );

    // Both short payloads fit in the 256-byte bucket, so ciphertexts have identical length
    expect(decodeBytes(shortEnv.ciphertext).byteLength).toBe(
      decodeBytes(longerEnv.ciphertext).byteLength,
    );

    const openedShort = await openEnvelope(shortEnv, recipient);
    const openedLonger = await openEnvelope(longerEnv, recipient);
    expect(openedShort.content).toBe("hi");
    expect(openedLonger.content).toBe("a".repeat(120));
  });

  it("drops replayed (senderPubKey, id) envelopes in verifySignedEnvelope", async () => {
    const sender = await generateIdentity();
    const recipient = await generateIdentity();
    const envelope = await buildEnvelope(
      { type: "text", content: "replay-check" },
      recipient.encryptionPublicKey,
    );
    const signed = await signEnvelope(envelope, sender, "replay-msg-1");

    expect(await verifySignedEnvelope(signed, { checkReplay: true })).toBe(true);
    // Second verification of the same (senderPubKey, id) must be rejected as replay
    expect(await verifySignedEnvelope(signed, { checkReplay: true })).toBe(false);

    // After resetting tracker, verification succeeds again
    resetSeenEnvelopes();
    expect(await verifySignedEnvelope(signed, { checkReplay: true })).toBe(true);
  });

  it("encrypts, verifies, decrypts, and anti-replay checks v2 envelopes via protocol.ts", async () => {
    const sodium = await initCrypto();
    const sender = await generateIdentity();
    const recipient = await generateIdentity();
    const sessionKey = sodium.randombytes_buf(sodium.crypto_aead_xchacha20poly1305_ietf_KEYBYTES);
    const recipientPub = encodeBytes(recipient.encryptionPublicKey);

    const v2 = await encryptEnvelopeV2(
      { type: "text", content: "hello v2 protocol" },
      sessionKey,
      sender,
      recipientPub,
      "v2-msg-1",
    );
    expect(v2.protocolVersion).toBe("v2");

    // Tampering with header metadata must fail signature/AAD verification
    await expect(
      decryptEnvelopeV2({ ...v2, timestamp: v2.timestamp + 1 }, sessionKey),
    ).rejects.toThrow("signature is invalid");

    // Valid decrypt succeeds once
    const opened = await decryptEnvelopeV2(v2, sessionKey);
    expect(opened).toEqual({ type: "text", content: "hello v2 protocol" });

    // Replaying the same v2 envelope must be rejected
    await expect(decryptEnvelopeV2(v2, sessionKey)).rejects.toThrow("Replayed v2 envelope");
    zeroMemory(sessionKey, sodium);
    expect(sessionKey.every((b) => b === 0)).toBe(true);
  });

  it("acquires Web Locks via withVaultLock on live vault operations", async () => {
    const requestedLocks: string[] = [];
    const originalLocks = navigator.locks;
    Object.defineProperty(navigator, "locks", {
      value: {
        request: async (
          name: string,
          _opts: unknown,
          cb: () => Promise<unknown>,
        ) => {
          requestedLocks.push(name);
          return cb();
        },
      },
      configurable: true,
    });
    try {
      const result = await withVaultLock(async () => "locked-ok", "uqzera-vault-lock");
      expect(result).toBe("locked-ok");
      expect(requestedLocks).toContain("uqzera-vault-lock");
    } finally {
      Object.defineProperty(navigator, "locks", {
        value: originalLocks,
        configurable: true,
      });
    }
  });
});
