import { spawn, type ChildProcess } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import net from "node:net";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { generateIdentity } from "../crypto";
import {
  buildEnvelope,
  createRatchetSession,
  encodeBytes,
  openEnvelope,
  rotateSessionKey,
  signEnvelope,
  verifySignedEnvelope,
  type SignedEnvelope,
} from "../protocol";
import { WebSocketRelayClient } from "../relay/relayClient";
import { TransportManager } from "../transport";

const RELAY_ENTRY = path.resolve(process.cwd(), "../server/src/index.js");

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      server.close(() => {
        if (addr && typeof addr === "object") resolve(addr.port);
        else reject(new Error("Failed to allocate ephemeral port."));
      });
    });
  });
}

function mintShortLivedToken(secret: string, ttlMs = 60_000): string {
  const expiresAt = Date.now() + ttlMs;
  const nonce = randomBytes(16).toString("hex");
  const payload = `v1.${expiresAt}.${nonce}`;
  const sig = createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

async function waitForHealth(port: number, timeoutMs = 5_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/health`);
      if (res.ok) return;
    } catch {
      // retry until server listens
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`Relay server did not become healthy on port ${port}`);
}

async function waitUntil(
  predicate: () => boolean,
  timeoutMs = 5_000,
  label = "condition",
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

function stopProcess(child: ChildProcess | null): Promise<void> {
  if (!child || child.exitCode !== null || child.killed) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      try {
        child.kill("SIGKILL");
      } catch {
        // already exited
      }
      resolve();
    }, 2_000);
    child.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
    try {
      child.kill("SIGTERM");
    } catch {
      clearTimeout(timer);
      resolve();
    }
  });
}

describe("two-client live E2EE relay integration", () => {
  let relayChild: ChildProcess | null = null;

  afterEach(async () => {
    await stopProcess(relayChild);
    relayChild = null;
  });

  it("delivers an E2EE ratchet message from Client A to Client B over live WebSocket with Ed25519 PoP routing and drains queue after ack", async () => {
    const relayToken = randomBytes(32).toString("hex");
    const port = await getFreePort();
    const relayUrl = `ws://127.0.0.1:${port}`;

    relayChild = spawn(process.execPath, [RELAY_ENTRY], {
      env: {
        ...process.env,
        PORT: String(port),
        UQZERA_RELAY_TOKEN: relayToken,
        UQZERA_ALLOWED_ORIGINS: "http://localhost:3000",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });

    const tokenProvider = async () => ({
      token: mintShortLivedToken(relayToken),
      expiresAt: Date.now() + 60_000,
    });

    let transportA: TransportManager | null = null;
    let transportB: TransportManager | null = null;
    let transportBReconnect: TransportManager | null = null;

    try {
      await waitForHealth(port);

      const alice = await generateIdentity();
      const bob = await generateIdentity();
      const attacker = await generateIdentity();
      const dummyDek = new Uint8Array(32).fill(11);

      const aliceClient = new WebSocketRelayClient("", { tokenProvider });
      const bobClient = new WebSocketRelayClient("", { tokenProvider });
      transportA = new TransportManager(aliceClient, relayUrl);
      transportB = new TransportManager(bobClient, relayUrl);

      let aliceConnected = false;
      let bobConnected = false;
      const errors: Error[] = [];
      const bobReceived: SignedEnvelope[] = [];

      transportA.start(
        dummyDek,
        encodeBytes(alice.signingPublicKey),
        {
          onMessage: () => {},
          onConnectionChange: (s) => {
            aliceConnected = s === "connected";
          },
          onError: (err) => errors.push(err),
        },
        alice.signingPrivateKey,
        relayUrl,
      );

      transportB.start(
        dummyDek,
        encodeBytes(bob.signingPublicKey),
        {
          onMessage: (packet) => {
            bobReceived.push(packet);
          },
          onConnectionChange: (s) => {
            bobConnected = s === "connected";
          },
          onError: (err) => errors.push(err),
        },
        bob.signingPrivateKey,
        relayUrl,
      );

      await waitUntil(
        () => aliceConnected && bobConnected,
        5_000,
        "both clients connected",
      );
      // Allow Ed25519 PoP subscribe frames to finish processing on the relay.
      await new Promise((r) => setTimeout(r, 200));

      // Establish real directional ratchet sessions (Alice -> Bob).
      const aliceSession = await createRatchetSession(
        alice.encryptionPublicKey,
        alice.encryptionPrivateKey,
        bob.encryptionPublicKey,
      );
      const bobSession = await createRatchetSession(
        bob.encryptionPublicKey,
        bob.encryptionPrivateKey,
        alice.encryptionPublicKey,
      );
      const aliceStep = await rotateSessionKey(aliceSession, "send");
      const bobStep = await rotateSessionKey(bobSession, "receive");

      const plaintext = "Live 2-client E2EE message over real WS relay";
      const envelope = await buildEnvelope(
        { type: "text", content: plaintext },
        bob.encryptionPublicKey,
        aliceStep.messageKey,
        Date.now(),
        0,
      );
      const bobRoutingKey = encodeBytes(bob.signingPublicKey);
      const packet = await signEnvelope(
        envelope,
        alice,
        "two-client-msg-1",
        bobRoutingKey,
      );

      // Tampering recipientSigningPubKey must invalidate the sender signature.
      expect(await verifySignedEnvelope(packet)).toBe(true);
      expect(
        await verifySignedEnvelope({
          ...packet,
          recipientSigningPubKey: encodeBytes(attacker.signingPublicKey),
        }),
      ).toBe(false);

      // Route via Ed25519 recipientSigningPubKey while envelope keeps X25519 encryption key.
      expect(packet.recipientSigningPubKey).toBe(bobRoutingKey);
      expect(packet.envelope.recipientPubKey).toBe(encodeBytes(bob.encryptionPublicKey));

      await transportA.sendEnvelope(packet);
      await waitUntil(() => bobReceived.length === 1, 5_000, "Bob receives message");

      const received = bobReceived[0];
      expect(received.id).toBe("two-client-msg-1");
      expect(await verifySignedEnvelope(received)).toBe(true);
      const decrypted = await openEnvelope(received.envelope, bob, bobStep.messageKey);
      expect(decrypted.content).toBe(plaintext);

      // Allow Bob's automatic Ed25519 PoP-signed ack to round-trip to the relay.
      await new Promise((r) => setTimeout(r, 250));
      expect(errors).toHaveLength(0);

      // Disconnect Bob and reconnect a brand-new client to prove the queue was drained by ack.
      transportB.stop();
      transportB = null;

      const bobClient2 = new WebSocketRelayClient("", { tokenProvider });
      transportBReconnect = new TransportManager(bobClient2, relayUrl);
      let bob2Connected = false;
      const redelivered: SignedEnvelope[] = [];

      transportBReconnect.start(
        dummyDek,
        bobRoutingKey,
        {
          onMessage: (pkt) => {
            redelivered.push(pkt);
          },
          onConnectionChange: (s) => {
            bob2Connected = s === "connected";
          },
          onError: (err) => errors.push(err),
        },
        bob.signingPrivateKey,
        relayUrl,
      );

      await waitUntil(() => bob2Connected, 5_000, "Bob reconnected");
      await new Promise((r) => setTimeout(r, 350));

      expect(redelivered).toHaveLength(0);
      expect(errors).toHaveLength(0);

      aliceStep.messageKey.fill(0);
      bobStep.messageKey.fill(0);
    } finally {
      transportA?.stop();
      transportB?.stop();
      transportBReconnect?.stop();
      await stopProcess(relayChild);
      relayChild = null;
    }
  }, 20_000);
});
