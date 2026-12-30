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
import { createServer as createNetServer } from "node:net";
import { fileURLToPath } from "node:url";
import { WebSocket } from "ws";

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

function makeValidPacket({ sender, recipientPubKey, id = `msg-${randomBytes(8).toString("hex")}` }) {
  const nonce = randomBytes(24).toString("base64");
  const ciphertext = randomBytes(48).toString("base64");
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
  delete env.NODE_ENV;
  env.UQZERA_QUEUE_PATH = ":memory:";
  Object.assign(env, envOverrides);
  for (const [k, v] of Object.entries(envOverrides)) {
    if (v === undefined) delete env[k];
  }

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

  return {
    child,
    getOutput: () => ({ stdout, stderr }),
  };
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
    await closed.catch(() => {});
  }
}

async function waitForRelayReady(child, port, getOutput, timeoutMs = 5_000) {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;
  while (Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode !== null) {
      const { stdout, stderr } = getOutput();
      throw new Error(
        `Relay exited prematurely (code=${child.exitCode}, signal=${child.signalCode}).\nstdout: ${stdout}\nstderr: ${stderr}`,
      );
    }
    try {
      const res = await fetch(`http://127.0.0.1:${port}/health`);
      if (res.status === 200) return;
    } catch (err) {
      lastError = err;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  const { stdout, stderr } = getOutput();
  throw new Error(
    `Timed out waiting for relay on port ${port}: ${lastError?.message ?? "no health 200"}.\nstdout: ${stdout}\nstderr: ${stderr}`,
  );
}

async function withRelayServer(envOverrides, fn) {
  const port = await getFreePort();
  const { child, getOutput } = spawnRelay({
    PORT: String(port),
    UQZERA_RELAY_TOKEN: TEST_RELAY_TOKEN,
    UQZERA_ALLOWED_ORIGINS: ALLOWED_ORIGIN,
    ...envOverrides,
  });
  try {
    await waitForRelayReady(child, port, getOutput);
    return await fn({
      port,
      httpUrl: `http://127.0.0.1:${port}`,
      wsUrl: `ws://127.0.0.1:${port}`,
      getOutput,
    });
  } finally {
    await stopChild(child);
  }
}

function connectWs(url, origin) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, origin ? { headers: { Origin: origin } } : undefined);
    const timer = setTimeout(() => {
      ws.terminate();
      reject(new Error(`WebSocket connection timed out for ${url}`));
    }, 5_000);
    const cleanup = () => clearTimeout(timer);

    ws.once("open", () => {
      cleanup();
      resolve(ws);
    });
    ws.once("unexpected-response", (_req, res) => {
      cleanup();
      res.resume();
      const err = new Error(`Unexpected HTTP status ${res.statusCode}`);
      err.statusCode = res.statusCode;
      reject(err);
    });
    ws.once("error", (err) => {
      cleanup();
      reject(err);
    });
  });
}

function createWsClient(ws) {
  const queue = [];
  const waiters = [];
  let challenge = null;

  const onMessage = (raw) => {
    const parsed = JSON.parse(raw.toString("utf8"));
    if (parsed && parsed.type === "challenge" && typeof parsed.nonce === "string") {
      challenge = parsed.nonce;
      return;
    }
    if (waiters.length > 0) {
      const waiter = waiters.shift();
      waiter.resolve(parsed);
    } else {
      queue.push(parsed);
    }
  };
  const onClose = () => {
    while (waiters.length > 0) {
      waiters.shift().reject(new Error("WebSocket closed before message arrived"));
    }
  };

  ws.on("message", onMessage);
  ws.on("close", onClose);

  return {
    send(payload) {
      ws.send(JSON.stringify(payload));
    },
    nextMessage(timeoutMs = 3_000) {
      if (queue.length > 0) return Promise.resolve(queue.shift());
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          const idx = waiters.indexOf(entry);
          if (idx !== -1) waiters.splice(idx, 1);
          reject(new Error(`Timed out waiting for WebSocket message (${timeoutMs}ms)`));
        }, timeoutMs);
        const entry = {
          resolve: (msg) => {
            clearTimeout(timer);
            resolve(msg);
          },
          reject: (err) => {
            clearTimeout(timer);
            reject(err);
          },
        };
        waiters.push(entry);
      });
    },
    async expectNoMessage(waitMs = 250) {
      if (queue.length > 0) {
        throw new Error(`Expected no message, got: ${JSON.stringify(queue[0])}`);
      }
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          const idx = waiters.indexOf(entry);
          if (idx !== -1) waiters.splice(idx, 1);
          resolve();
        }, waitMs);
        const entry = {
          resolve: (msg) => {
            clearTimeout(timer);
            reject(new Error(`Expected no message, got: ${JSON.stringify(msg)}`));
          },
          reject: () => {
            clearTimeout(timer);
            resolve();
          },
        };
        waiters.push(entry);
      });
    },
    async close() {
      if (ws.readyState === WebSocket.CLOSED) return;
      const closed = once(ws, "close");
      ws.close();
      await Promise.race([
        closed,
        new Promise((resolve) => setTimeout(resolve, 1_500).unref()),
      ]);
      if (ws.readyState !== WebSocket.CLOSED) ws.terminate();
      ws.off("message", onMessage);
      ws.off("close", onClose);
    },
  };
}

async function sendAndAwait(client, payload) {
  client.send(payload);
  return client.nextMessage();
}

function signedSubscribe({ id, identity, authToken, timestamp = Date.now(), signer = identity }) {
  return {
    type: "subscribe",
    id,
    recipientPubKey: identity.publicKeyB64,
    timestamp,
    signature: signer.signMessage(`subscribe:${id}:${identity.publicKeyB64}:${timestamp}`),
    authToken,
  };
}

function signedAck({ id, identity, messageId, authToken, timestamp = Date.now(), signer = identity }) {
  return {
    type: "ack",
    id,
    messageId,
    recipientPubKey: identity.publicKeyB64,
    timestamp,
    signature: signer.signMessage(
      `ack:${id}:${identity.publicKeyB64}:${messageId}:${timestamp}`,
    ),
    authToken,
  };
}

test("integration: rejects disallowed origins on HTTP /relay and WebSocket upgrade (403)", async () => {
  await withRelayServer({}, async ({ httpUrl, wsUrl }) => {
    const disallowedOrigins = [
      "https://evil.vercel.app",
      "https://attacker.example.com",
    ];

    for (const origin of disallowedOrigins) {
      const httpRes = await fetch(`${httpUrl}/relay`, {
        method: "POST",
        headers: {
          Origin: origin,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ action: "create", id: "o-1" }),
      });
      assert.equal(
        httpRes.status,
        403,
        `Expected HTTP 403 for disallowed origin ${origin}`,
      );

      await assert.rejects(
        () => connectWs(wsUrl, origin),
        (err) => {
          assert.equal(
            err.statusCode,
            403,
            `Expected WS 403 for disallowed origin ${origin}`,
          );
          return true;
        },
      );
    }

    // Confirm configured allowed origin is accepted on both HTTP and WS.
    const allowedPreflight = await fetch(`${httpUrl}/relay`, {
      method: "OPTIONS",
      headers: { Origin: ALLOWED_ORIGIN },
    });
    assert.equal(allowedPreflight.status, 204);
    assert.equal(
      allowedPreflight.headers.get("access-control-allow-origin"),
      ALLOWED_ORIGIN,
    );

    const ws = await connectWs(wsUrl, ALLOWED_ORIGIN);
    const client = createWsClient(ws);
    await client.close();
  });
});

test("integration: rejects unauthenticated and unsigned subscribe/ack over live WebSocket", async () => {
  await withRelayServer({}, async ({ wsUrl }) => {
    const victim = makeEd25519Identity();
    const attacker = makeEd25519Identity();
    const validToken = mintShortLivedToken(TEST_RELAY_TOKEN);
    const expiredToken = mintShortLivedToken(TEST_RELAY_TOKEN, Date.now() - 10_000);
    const tamperedToken =
      validToken.slice(0, -1) + (validToken.endsWith("A") ? "B" : "A");

    const ws = await connectWs(wsUrl, ALLOWED_ORIGIN);
    const client = createWsClient(ws);
    try {
      // Unauthenticated subscribe (no token)
      const subNoAuth = await sendAndAwait(client, {
        ...signedSubscribe({ id: "sub-noauth", identity: victim, authToken: validToken }),
        authToken: undefined,
      });
      assert.equal(subNoAuth.status, "error");
      assert.equal(subNoAuth.message, "Relay authentication failed");

      // Expired short-lived v1 token
      const subExpired = await sendAndAwait(
        client,
        signedSubscribe({ id: "sub-expired", identity: victim, authToken: expiredToken }),
      );
      assert.equal(subExpired.status, "error");
      assert.equal(subExpired.message, "Relay authentication failed");

      // Tampered short-lived v1 token
      const subTampered = await sendAndAwait(
        client,
        signedSubscribe({ id: "sub-tampered", identity: victim, authToken: tamperedToken }),
      );
      assert.equal(subTampered.status, "error");
      assert.equal(subTampered.message, "Relay authentication failed");

      // Unauthenticated ack (before socket has authenticated)
      const ackNoAuth = await sendAndAwait(client, {
        ...signedAck({
          id: "ack-noauth",
          identity: victim,
          messageId: "msg-1",
          authToken: validToken,
        }),
        authToken: undefined,
      });
      assert.equal(ackNoAuth.status, "error");
      assert.equal(ackNoAuth.message, "Relay authentication failed");

      // Valid auth token, missing Ed25519 signature
      const subUnsigned = await sendAndAwait(client, {
        type: "subscribe",
        id: "sub-unsigned",
        recipientPubKey: victim.publicKeyB64,
        timestamp: Date.now(),
        authToken: validToken,
      });
      assert.equal(subUnsigned.status, "error");
      assert.equal(subUnsigned.message, "Invalid subscription route");

      // Valid auth token, signed by wrong Ed25519 key
      const subWrongKey = await sendAndAwait(
        client,
        signedSubscribe({
          id: "sub-wrongkey",
          identity: victim,
          signer: attacker,
          authToken: validToken,
        }),
      );
      assert.equal(subWrongKey.status, "error");
      assert.equal(subWrongKey.message, "Invalid subscription route");

      // Valid auth token, stale timestamp outside ±2 min window
      const subStale = await sendAndAwait(
        client,
        signedSubscribe({
          id: "sub-stale",
          identity: victim,
          timestamp: Date.now() - 301_000,
          authToken: validToken,
        }),
      );
      assert.equal(subStale.status, "error");
      assert.equal(subStale.message, "Invalid subscription route");

      // Valid auth token, unsigned ack
      const ackUnsigned = await sendAndAwait(client, {
        type: "ack",
        id: "ack-unsigned",
        messageId: "msg-1",
        recipientPubKey: victim.publicKeyB64,
        timestamp: Date.now(),
        authToken: validToken,
      });
      assert.equal(ackUnsigned.status, "error");
      assert.equal(ackUnsigned.message, "Invalid delivery acknowledgement");

      // Valid auth token, ack signed by wrong Ed25519 key
      const ackWrongKey = await sendAndAwait(
        client,
        signedAck({
          id: "ack-wrongkey",
          identity: victim,
          signer: attacker,
          messageId: "msg-1",
          authToken: validToken,
        }),
      );
      assert.equal(ackWrongKey.status, "error");
      assert.equal(ackWrongKey.message, "Invalid delivery acknowledgement");
    } finally {
      await client.close();
    }
  });
});

test("integration: full live WebSocket round-trip with v1 HMAC token, PoP subscribe, publish, redelivery, PoP ack, and removal", async () => {
  await withRelayServer({}, async ({ wsUrl }) => {
    const alice = makeEd25519Identity();
    const bob = makeEd25519Identity();
    const attacker = makeEd25519Identity();
    const bobToken = mintShortLivedToken(TEST_RELAY_TOKEN);
    const aliceToken = mintShortLivedToken(TEST_RELAY_TOKEN);
    const packet = makeValidPacket({
      sender: alice,
      recipientPubKey: bob.publicKeyB64,
      id: "msg-roundtrip-1",
    });

    const bobWs1 = await connectWs(wsUrl, ALLOWED_ORIGIN);
    const bobClient1 = createWsClient(bobWs1);
    const aliceWs = await connectWs(wsUrl, ALLOWED_ORIGIN);
    const aliceClient = createWsClient(aliceWs);
    try {
      // 1. Bob subscribes with valid v1 token + real Ed25519 PoP signature.
      const subOk = await sendAndAwait(
        bobClient1,
        signedSubscribe({
          id: "sub-bob-1",
          identity: bob,
          authToken: bobToken,
        }),
      );
      assert.deepEqual(subOk, { status: "ok", id: "sub-bob-1" });

      // 2. Alice publishes valid envelope addressed to Bob.
      const pubOk = await sendAndAwait(aliceClient, {
        type: "publish",
        id: "pub-alice-1",
        authToken: aliceToken,
        packet,
      });
      assert.deepEqual(pubOk, { status: "ok", id: "pub-alice-1" });

      // 3. Bob receives the live pushed message.
      const pushed = await bobClient1.nextMessage();
      assert.equal(pushed.type, "message");
      assert.deepEqual(pushed.packet, packet);

      // 4. Forged ack from attacker must be rejected and leave message queued.
      const forgedAck = await sendAndAwait(
        bobClient1,
        signedAck({
          id: "ack-forged",
          identity: bob,
          signer: attacker,
          messageId: packet.id,
          authToken: bobToken,
        }),
      );
      assert.equal(forgedAck.status, "error");
    } finally {
      await aliceClient.close();
      await bobClient1.close();
    }

    // 5. Reconnect Bob before valid ack -> message must still be queued & redelivered.
    const bobWs2 = await connectWs(wsUrl, ALLOWED_ORIGIN);
    const bobClient2 = createWsClient(bobWs2);
    try {
      bobClient2.send(
        signedSubscribe({
          id: "sub-bob-2",
          identity: bob,
          authToken: mintShortLivedToken(TEST_RELAY_TOKEN),
        }),
      );
      const frames = [await bobClient2.nextMessage(), await bobClient2.nextMessage()];
      const subRes = frames.find((f) => f.status === "ok");
      const redelivered = frames.find((f) => f.type === "message");
      assert.deepEqual(subRes, { status: "ok", id: "sub-bob-2" });
      assert.ok(redelivered, "Expected un-acked message to be redelivered on reconnect");
      assert.deepEqual(redelivered.packet, packet);

      // 6. Bob sends real Ed25519 PoP-signed ack -> message removed from queue.
      const ackOk = await sendAndAwait(
        bobClient2,
        signedAck({
          id: "ack-bob-1",
          identity: bob,
          messageId: packet.id,
          authToken: mintShortLivedToken(TEST_RELAY_TOKEN),
        }),
      );
      assert.deepEqual(ackOk, { status: "ok", id: "ack-bob-1" });
    } finally {
      await bobClient2.close();
    }

    // 7. Reconnect Bob after ack -> queue must be empty (no message pushed).
    const bobWs3 = await connectWs(wsUrl, ALLOWED_ORIGIN);
    const bobClient3 = createWsClient(bobWs3);
    try {
      const subRes3 = await sendAndAwait(
        bobClient3,
        signedSubscribe({
          id: "sub-bob-3",
          identity: bob,
          authToken: mintShortLivedToken(TEST_RELAY_TOKEN),
        }),
      );
      assert.deepEqual(subRes3, { status: "ok", id: "sub-bob-3" });
      await bobClient3.expectNoMessage(300);
    } finally {
      await bobClient3.close();
    }
  });
});

test("integration: NODE_ENV=production without UQZERA_RELAY_TOKEN exits non-zero immediately", async () => {
  for (const tokenValue of [undefined, "   "]) {
    const port = await getFreePort();
    const { child, getOutput } = spawnRelay({
      PORT: String(port),
      NODE_ENV: "production",
      UQZERA_RELAY_TOKEN: tokenValue,
    });
    try {
      const result = await Promise.race([
        once(child, "exit").then(([code, signal]) => ({ code, signal })),
        new Promise((_, reject) =>
          setTimeout(
            () => reject(new Error("Production server failed to exit without relay token")),
            5_000,
          ).unref(),
        ),
      ]);
      assert.notEqual(result.code, 0, "Expected non-zero exit code in production without token");
      assert.equal(result.signal, null);
      const { stdout, stderr } = getOutput();
      assert.match(
        stdout + stderr,
        /startup_rejected/,
        "Expected startup_rejected security log event",
      );
      assert.match(
        stdout + stderr,
        /UQZERA_RELAY_TOKEN must be set when NODE_ENV=production/,
      );
    } finally {
      await stopChild(child);
    }
  }
});
