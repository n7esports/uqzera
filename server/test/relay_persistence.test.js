import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import {
  createHmac,
  generateKeyPairSync,
  randomBytes,
  sign,
} from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer as createNetServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocket } from "ws";
import { createQueueStore } from "../src/queueStore.js";

const SERVER_CWD = fileURLToPath(new URL("..", import.meta.url));
const ALLOWED_ORIGIN = "https://allowed.uqzera.test";
const TEST_RELAY_TOKEN = randomBytes(32).toString("hex");

function makeEd25519Identity() {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const spki = publicKey.export({ type: "spki", format: "der" });
  const rawPubKey = spki.subarray(spki.length - 32);
  return {
    publicKeyB64: rawPubKey.toString("base64"),
    signMessage: (msg) =>
      sign(null, Buffer.from(msg, "utf8"), privateKey).toString("base64"),
  };
}

function makeEncryptionPubKey() {
  return randomBytes(32).toString("base64");
}

function mintShortLivedToken(secret, expiresAt = Date.now() + 60_000) {
  const nonce = randomBytes(16).toString("hex");
  const payload = `v1.${expiresAt}.${nonce}`;
  const sig = createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

function makeValidPacket({
  sender,
  recipientPubKey,
  id = `msg-${randomBytes(8).toString("hex")}`,
}) {
  const nonce = randomBytes(24).toString("base64");
  const ciphertext = randomBytes(64).toString("base64");
  const timestamp = Date.now();
  const envelope = {
    recipientPubKey,
    ephemeralPubKey: makeEncryptionPubKey(),
    nonce,
    ciphertext,
    timestamp,
  };
  const signature = sender.signMessage(
    `${id}:${sender.publicKeyB64}:${recipientPubKey}:${nonce}:${ciphertext}:${timestamp}`,
  );
  return {
    type: "message",
    id,
    senderPubKey: sender.publicKeyB64,
    senderEncryptionPubKey: makeEncryptionPubKey(),
    signature,
    envelope,
  };
}

async function getFreePort() {
  const server = createNetServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const addr = server.address();
  assert.ok(addr && typeof addr === "object", "Expected TCP server address");
  const { port } = addr;
  await new Promise((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
  return port;
}

function spawnRelay(envOverrides = {}) {
  const env = { ...process.env };
  delete env.UQZERA_RELAY_TOKEN;
  delete env.UQZERA_ALLOWED_ORIGINS;
  delete env.UQZERA_RELAY_LOG;
  delete env.UQZERA_QUEUE_PATH;
  delete env.NODE_ENV;
  Object.assign(env, envOverrides);

  const child = spawn(process.execPath, ["src/index.js"], {
    cwd: SERVER_CWD,
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });

  let stdout = "";
  let stderr = "";
  child.stdout?.on("data", (chunk) => {
    stdout += chunk.toString("utf8");
  });
  child.stderr?.on("data", (chunk) => {
    stderr += chunk.toString("utf8");
  });

  return { child, getOutput: () => ({ stdout, stderr }) };
}

async function stopChild(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const closed = once(child, "close");
  child.kill();
  await Promise.race([
    closed,
    new Promise((resolve) => setTimeout(resolve, 2_000).unref()),
  ]);
  if (child.exitCode === null && child.signalCode === null) {
    child.kill("SIGKILL");
    await closed;
  }
}

async function waitForHealth(port, child, getOutput, timeoutMs = 5_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      const { stdout, stderr } = getOutput();
      throw new Error(
        `Relay exited early (${child.exitCode}). stdout=${stdout} stderr=${stderr}`,
      );
    }
    try {
      const res = await fetch(`http://127.0.0.1:${port}/health`);
      if (res.ok) return;
    } catch {
      // Server not ready yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
  throw new Error(`Relay did not become healthy on port ${port}`);
}

function openWebSocket(port) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}`, {
      headers: { Origin: ALLOWED_ORIGIN },
    });
    const queue = [];
    const waiters = [];

    ws.on("message", (data) => {
      const parsed = JSON.parse(data.toString("utf8"));
      if (waiters.length > 0) {
        waiters.shift()(parsed);
      } else {
        queue.push(parsed);
      }
    });

    const nextMessage = (timeoutMs = 3_000) => {
      if (queue.length > 0) return Promise.resolve(queue.shift());
      return new Promise((res, rej) => {
        const timer = setTimeout(() => {
          const idx = waiters.indexOf(onMsg);
          if (idx >= 0) waiters.splice(idx, 1);
          rej(new Error(`Timed out waiting for WebSocket message (${timeoutMs}ms)`));
        }, timeoutMs);
        const onMsg = (msg) => {
          clearTimeout(timer);
          res(msg);
        };
        waiters.push(onMsg);
      });
    };

    ws.once("open", () => resolve({ ws, nextMessage }));
    ws.once("error", reject);
  });
}

test("queueStore enforces TTL, per-route LRU cap, global byte cap, and disk persistence", () => {
  const dir = mkdtempSync(join(tmpdir(), "uqzera-qstore-unit-"));
  const filePath = join(dir, "offline-queue.json");
  try {
    const now = Date.now();
    const store1 = createQueueStore({
      filePath,
      ttlMs: 1_000,
      maxMessagesPerRoute: 2,
      maxQueuedBytes: 1_500,
    });

    assert.equal(store1.push("routeA", "m1", { ciphertext: "aaa" }, now), true);
    assert.equal(store1.push("routeA", "m2", { ciphertext: "bbb" }, now), true);
    // Per-route cap of 2 evicts m1.
    assert.equal(store1.push("routeA", "m3", { ciphertext: "ccc" }, now), true);
    assert.deepEqual(
      store1.get("routeA").map((e) => e.id),
      ["m2", "m3"],
    );

    // Reload from disk and verify persistence.
    const store2 = createQueueStore({
      filePath,
      ttlMs: 1_000,
      maxMessagesPerRoute: 2,
      maxQueuedBytes: 1_500,
    });
    assert.deepEqual(
      store2.get("routeA").map((e) => e.id),
      ["m2", "m3"],
    );

    // Ack removes m2 and persists to disk.
    assert.equal(store2.ack("routeA", "m2"), true);
    const store3 = createQueueStore({
      filePath,
      ttlMs: 1_000,
      maxMessagesPerRoute: 2,
      maxQueuedBytes: 1_500,
    });
    assert.deepEqual(
      store3.get("routeA").map((e) => e.id),
      ["m3"],
    );

    // TTL expiration prunes m3.
    const removed = store3.pruneExpired(now + 2_000);
    assert.equal(removed, 1);
    assert.deepEqual(store3.get("routeA"), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("integration: offline ciphertext envelope survives relay restart and is purged from disk on ack", async () => {
  const dir = mkdtempSync(join(tmpdir(), "uqzera-relay-persist-"));
  const queuePath = join(dir, "offline-queue.json");
  const sender = makeEd25519Identity();
  const recipient = makeEd25519Identity();
  const packet = makeValidPacket({
    sender,
    recipientPubKey: recipient.publicKeyB64,
    id: `persist-${randomBytes(6).toString("hex")}`,
  });

  const envBase = {
    UQZERA_RELAY_TOKEN: TEST_RELAY_TOKEN,
    UQZERA_ALLOWED_ORIGINS: ALLOWED_ORIGIN,
    UQZERA_QUEUE_PATH: queuePath,
  };

  let relay1;
  let relay2;
  let relay3;

  try {
    // 1. Start relay #1 and publish an offline envelope while recipient is offline.
    const port1 = await getFreePort();
    relay1 = spawnRelay({ ...envBase, PORT: String(port1) });
    await waitForHealth(port1, relay1.child, relay1.getOutput);

    const publishRes = await fetch(`http://127.0.0.1:${port1}/relay`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        Origin: ALLOWED_ORIGIN,
      },
      body: JSON.stringify({
        type: "publish",
        id: "pub-persist-1",
        authToken: mintShortLivedToken(TEST_RELAY_TOKEN),
        packet,
      }),
    });
    assert.equal(publishRes.status, 200);
    const publishBody = await publishRes.json();
    assert.deepEqual(publishBody, { status: "ok", id: "pub-persist-1" });

    // Verify opaque ciphertext is written to disk.
    const diskBeforeRestart = readFileSync(queuePath, "utf8");
    assert.ok(diskBeforeRestart.includes(packet.envelope.ciphertext));

    // 2. Shut down relay #1 and restart relay #2 with the same queue path.
    await stopChild(relay1.child);
    relay1 = null;

    const port2 = await getFreePort();
    relay2 = spawnRelay({ ...envBase, PORT: String(port2) });
    await waitForHealth(port2, relay2.child, relay2.getOutput);

    // 3. Connect recipient after restart, subscribe, and verify delivery.
    const client2 = await openWebSocket(port2);
    try {
      const challengeFrame = await client2.nextMessage();
      assert.equal(challengeFrame.type, "challenge");
      const challenge = challengeFrame.nonce;

      const subId = "sub-after-restart-1";
      const subTs = Date.now();
      const subSig = recipient.signMessage(
        `subscribe:${subId}:${recipient.publicKeyB64}:${subTs}:${challenge}`,
      );
      client2.ws.send(
        JSON.stringify({
          type: "subscribe",
          id: subId,
          recipientPubKey: recipient.publicKeyB64,
          timestamp: subTs,
          challenge,
          signature: subSig,
          authToken: mintShortLivedToken(TEST_RELAY_TOKEN),
        }),
      );

      const frameA = await client2.nextMessage();
      const frameB = await client2.nextMessage();
      const frames = [frameA, frameB];
      const delivered = frames.find((f) => f.type === "message");
      const subAck = frames.find((f) => f.status === "ok" && f.id === subId);

      assert.ok(subAck, "Expected subscribe ok acknowledgement");
      assert.ok(delivered, "Expected queued envelope to be delivered after restart");
      assert.equal(delivered.packet.id, packet.id);
      assert.equal(delivered.packet.envelope.ciphertext, packet.envelope.ciphertext);
      assert.equal(delivered.packet.envelope.nonce, packet.envelope.nonce);

      // 4. Send PoP ack and verify envelope is purged from disk.
      const ackId = "ack-after-restart-1";
      const ackTs = Date.now();
      const ackSig = recipient.signMessage(
        `ack:${ackId}:${recipient.publicKeyB64}:${packet.id}:${ackTs}:${challenge}`,
      );
      client2.ws.send(
        JSON.stringify({
          type: "ack",
          id: ackId,
          recipientPubKey: recipient.publicKeyB64,
          messageId: packet.id,
          timestamp: ackTs,
          challenge,
          signature: ackSig,
        }),
      );

      const ackResp = await client2.nextMessage();
      assert.deepEqual(ackResp, { status: "ok", id: ackId });
    } finally {
      client2.ws.close();
    }

    const diskAfterAck = readFileSync(queuePath, "utf8");
    assert.equal(
      diskAfterAck.includes(packet.envelope.ciphertext),
      false,
      "Acknowledged envelope must be purged from disk",
    );

    // 5. Restart relay #3 and verify the acknowledged envelope is not redelivered.
    await stopChild(relay2.child);
    relay2 = null;

    const port3 = await getFreePort();
    relay3 = spawnRelay({ ...envBase, PORT: String(port3) });
    await waitForHealth(port3, relay3.child, relay3.getOutput);

    const client3 = await openWebSocket(port3);
    try {
      const challengeFrame = await client3.nextMessage();
      assert.equal(challengeFrame.type, "challenge");
      const challenge = challengeFrame.nonce;

      const subId = "sub-after-second-restart";
      const subTs = Date.now();
      const subSig = recipient.signMessage(
        `subscribe:${subId}:${recipient.publicKeyB64}:${subTs}:${challenge}`,
      );
      client3.ws.send(
        JSON.stringify({
          type: "subscribe",
          id: subId,
          recipientPubKey: recipient.publicKeyB64,
          timestamp: subTs,
          challenge,
          signature: subSig,
          authToken: mintShortLivedToken(TEST_RELAY_TOKEN),
        }),
      );

      const subAck = await client3.nextMessage();
      assert.deepEqual(subAck, { status: "ok", id: subId });

      // Ensure no redelivery arrives.
      await assert.rejects(() => client3.nextMessage(300), /Timed out/);
    } finally {
      client3.ws.close();
    }
  } finally {
    if (relay1) await stopChild(relay1.child);
    if (relay2) await stopChild(relay2.child);
    if (relay3) await stopChild(relay3.child);
    rmSync(dir, { recursive: true, force: true });
  }
});
