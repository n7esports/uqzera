import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WebSocket } from "ws";
import {
  assertCommitInTimelineAncestry,
  buildRelayTimeSigTranscript,
  CommitPayloadConflictError,
  createConsensusTombstoneStore,
  createPg17HarnessAdapter,
  createRelayAuthority,
  decodeDeterministicCbor,
  encodeDeterministicCbor,
  GenerationAbortedError,
  GenerationCommitLockedError,
  IdentityTombstonedError,
  parsePgLsn,
  parsePgTimelineHistory,
  ProposalExpiredError,
  RelayProtocolError,
  ServiceUnavailableError,
  StaleDeviceScopeError,
  TombstoneIntegrityConflictError,
  verifyRelayTimeSig,
} from "../src/db/index.js";
import { httpServer, setRelayAuthority } from "../src/index.js";

function makeRootHash(fillByte) {
  const buf = Buffer.alloc(32, fillByte);
  if (fillByte === undefined) return randomBytes(32);
  return buf;
}

async function withLiveHttpServer(customAuthority, fn) {
  setRelayAuthority(customAuthority);
  await new Promise((resolve, reject) => {
    httpServer.once("error", reject);
    httpServer.listen(0, "127.0.0.1", resolve);
  });
  const addr = httpServer.address();
  assert.ok(addr && typeof addr === "object");
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  try {
    return await fn({ baseUrl, port: addr.port });
  } finally {
    httpServer.closeAllConnections?.();
    await new Promise((resolve) => httpServer.close(() => resolve()));
  }
}

test("RFC 8949 Core Deterministic CBOR & C-28 relayTimeSig canonical transcript verification", () => {
  const peerA = Buffer.alloc(32, 0xaa);
  const peerB = Buffer.alloc(32, 0x11);
  const proposalHash = createHash("sha256").update("proposal-1").digest();

  const transcript = buildRelayTimeSigTranscript({
    peerMin: peerB,
    peerMax: peerA,
    sessionGeneration: 42n,
    proposalHash,
    proposalCreatedAtMs: 1_700_000_000_000n,
    expiresAtMs: 1_700_000_060_000n,
  });

  const prefix = Buffer.from("uqzera:v1.11.3:relay-time-sig\x00", "utf8");
  assert.deepEqual(transcript.subarray(0, prefix.length), prefix);

  const decodedMap = decodeDeterministicCbor(transcript.subarray(prefix.length), {
    preferBigInt: true,
  });
  assert.ok(decodedMap instanceof Map);
  assert.deepEqual([...decodedMap.keys()], [0n, 1n, 2n, 3n, 4n, 5n]);
  assert.deepEqual(decodedMap.get(0n), peerB);
  assert.deepEqual(decodedMap.get(1n), peerA);
  assert.equal(decodedMap.get(2n), 42n);
  assert.deepEqual(decodedMap.get(3n), proposalHash);
  assert.equal(decodedMap.get(4n), 1_700_000_000_000n);
  assert.equal(decodedMap.get(5n), 1_700_000_060_000n);

  // Reject non-canonical integer encoding (24, 5 instead of single-byte 5)
  assert.throws(() => decodeDeterministicCbor(Buffer.from([0x18, 0x05])), /Non-canonical CBOR integer/);
  // Reject unsorted map keys: { 1: 1, 0: 1 }
  assert.throws(
    () => decodeDeterministicCbor(Buffer.from([0xa2, 0x01, 0x01, 0x00, 0x01])),
    /Non-canonical CBOR map key order/,
  );
  // Reject trailing bytes
  assert.throws(
    () => decodeDeterministicCbor(Buffer.concat([encodeDeterministicCbor(7), Buffer.from([0x00])])),
    /Trailing bytes/,
  );
});

test("T-32: Stale-device scoping restricts stale devices strictly to the 3 rekey/checkpoint endpoints", async () => {
  const authority = createRelayAuthority({ autoReady: true });
  const rootHash = makeRootHash(0x21);
  const freshDevice = makeRootHash(0x22);
  const staleDevice = makeRootHash(0x23);

  await authority.tombstoneAuthority.registerIdentity({
    rootHash,
    activeEpoch: 1n,
    devices: [
      { deviceId: freshDevice, deviceEpoch: 2n },
      { deviceId: staleDevice, deviceEpoch: 1n },
    ],
  });

  // Advance identity to epoch 2 and enqueue a rekey package for staleDevice
  await authority.tombstoneAuthority.rotateEpochAndQueueRekey({
    targetRootHash: rootHash,
    newEpoch: 2n,
    packages: [
      {
        id: "rk-pkg-1",
        targetDeviceId: staleDevice,
        opaquePackage: Buffer.from("encrypted-rekey-bundle"),
      },
    ],
  });

  await withLiveHttpServer(authority, async ({ baseUrl, port }) => {
    const staleHeaders = {
      origin: "https://uqzera.vercel.app",
      "content-type": "application/json",
      "x-uqzera-root-hash": rootHash.toString("hex"),
      "x-uqzera-device-id": staleDevice.toString("hex"),
      "x-uqzera-device-epoch": "1",
    };

    // 1. Disallowed HTTP routes MUST fail with 403 STALE_DEVICE_REKEY_REQUIRED
    for (const [path, body] of [
      ["/relay", { action: "create" }],
      [
        "/session/propose",
        {
          idA: rootHash.toString("hex"),
          idB: makeRootHash(0x99).toString("hex"),
          proposerId: rootHash.toString("hex"),
          sessionGeneration: 1,
          proposalHash: makeRootHash(0x77).toString("hex"),
        },
      ],
      ["/identity/delete", { rootHash: rootHash.toString("hex") }],
    ]) {
      const res = await fetch(`${baseUrl}${path}`, {
        method: "POST",
        headers: staleHeaders,
        body: JSON.stringify(body),
      });
      assert.equal(res.status, 403, `Expected 403 for stale device on ${path}`);
      const payload = await res.json();
      assert.equal(payload.code, "STALE_DEVICE_REKEY_REQUIRED");
    }

    // WebSocket message carrying stale deviceAuth MUST also be rejected
    const ws = new WebSocket(`ws://127.0.0.1:${port}`, {
      headers: { Origin: "https://uqzera.vercel.app" },
    });
    const wsMessages = [];
    ws.on("message", (raw) => wsMessages.push(JSON.parse(raw.toString())));
    await once(ws, "open");
    // Wait for challenge frame
    while (wsMessages.length === 0) {
      await new Promise((r) => setTimeout(r, 10));
    }
    ws.send(
      JSON.stringify({
        id: "ws-stale-1",
        action: "create",
        deviceAuth: {
          rootHash: rootHash.toString("hex"),
          deviceId: staleDevice.toString("hex"),
          deviceEpoch: 1,
        },
      }),
    );
    while (wsMessages.length < 2) {
      await new Promise((r) => setTimeout(r, 10));
    }
    assert.equal(wsMessages[1].code, "STALE_DEVICE_REKEY_REQUIRED");
    ws.terminate();

    // 2. The 3 permitted endpoints MUST succeed for the stale device
    const pendingRes = await fetch(`${baseUrl}/rekey/pending`, {
      method: "GET",
      headers: staleHeaders,
    });
    assert.equal(pendingRes.status, 200);
    const pendingJson = await pendingRes.json();
    assert.equal(pendingJson.packages.length, 1);
    assert.equal(pendingJson.packages[0].id, "rk-pkg-1");

    const cpRes = await fetch(`${baseUrl}/checkpoint/latest`, {
      method: "GET",
      headers: staleHeaders,
    });
    assert.equal(cpRes.status, 200);

    const ackRes = await fetch(`${baseUrl}/rekey/ack`, {
      method: "POST",
      headers: staleHeaders,
      body: JSON.stringify({ ackedEpoch: 2 }),
    });
    assert.equal(ackRes.status, 200);

    // After acknowledging epoch 2, the device is caught up and can use /relay
    const postAckHeaders = { ...staleHeaders, "x-uqzera-device-epoch": "2" };
    const relayRes = await fetch(`${baseUrl}/relay`, {
      method: "POST",
      headers: postAckHeaders,
      body: JSON.stringify({ action: "create" }),
    });
    assert.equal(relayRes.status, 200);
  });
});

test("T-36: 503 SERVICE_UNAVAILABLE startup gate & tombstone durability across crash/restart", async () => {
  const tmpDir = mkdtempSync(join(tmpdir(), "uqz-phase2-t36-"));
  const dbPath = join(tmpDir, "pg17-state.json");

  try {
    // Boot instance #1 with startup gate NOT yet initialized (BOOTING)
    const authority1 = createRelayAuthority({
      storagePath: dbPath,
      autoReady: false,
    });

    await withLiveHttpServer(authority1, async ({ baseUrl, port }) => {
      // Before initialize(), all endpoints and WS upgrade must fail closed with 503
      const healthBoot = await fetch(`${baseUrl}/health`);
      assert.equal(healthBoot.status, 503);

      const relayBoot = await fetch(`${baseUrl}/relay`, {
        method: "POST",
        headers: {
          origin: "https://uqzera.vercel.app",
          "content-type": "application/json",
        },
        body: JSON.stringify({ action: "create" }),
      });
      assert.equal(relayBoot.status, 503);
      const relayBootBody = await relayBoot.json();
      assert.equal(relayBootBody.code, "SERVICE_UNAVAILABLE");

      // WebSocket upgrade rejected with 503 during BOOTING
      const wsUpgradeStatus = await new Promise((resolve) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}`, {
          headers: { Origin: "https://uqzera.vercel.app" },
        });
        ws.on("error", () => {});
        ws.on("unexpected-response", (_req, res) => {
          res.resume();
          resolve(res.statusCode);
        });
        ws.on("open", () => {
          resolve(200);
          ws.close();
        });
      });
      assert.equal(wsUpgradeStatus, 503);

      // Complete startup gate initialization
      await authority1.tombstoneAuthority.initialize();
      const healthReady = await fetch(`${baseUrl}/health`);
      assert.equal(healthReady.status, 200);
    });

    const victimRoot = makeRootHash(0x36);
    const peerRoot = makeRootHash(0x37);
    await authority1.tombstoneAuthority.registerIdentity({ rootHash: victimRoot });
    await authority1.tombstoneAuthority.registerIdentity({ rootHash: peerRoot });
    const delOut = await authority1.tombstoneAuthority.deleteIdentity({ rootHash: victimRoot });
    assert.equal(delOut.rootHash, victimRoot.toString("hex"));
    assert.ok(delOut.tombstoneXid8 > 0n);

    // Simulate abrupt process crash and restart instance #2 from disk
    const authority2 = createRelayAuthority({
      storagePath: dbPath,
      autoReady: false,
    });
    // Still 503 before initialize()
    await assert.rejects(
      () =>
        authority2.tombstoneAuthority.enqueueMessageTransactional({
          senderRootHash: peerRoot,
          recipientRootHash: victimRoot,
          routeKey: "route-victim",
          id: "msg-1",
          opaquePayload: Buffer.from("cipher"),
        }),
      (err) => err instanceof ServiceUnavailableError && err.statusCode === 503,
    );

    const initStats = await authority2.tombstoneAuthority.initialize();
    assert.equal(initStats.loadedTombstones, 1);
    assert.equal(authority2.tombstoneAuthority.isTombstonedCached(victimRoot), true);

    // Tombstone remains durable across restart: enqueue to/from victim fails with 410
    await assert.rejects(
      () =>
        authority2.tombstoneAuthority.enqueueMessageTransactional({
          senderRootHash: peerRoot,
          recipientRootHash: victimRoot,
          routeKey: "route-victim",
          id: "msg-after-restart",
          opaquePayload: Buffer.from("cipher"),
        }),
      (err) => err instanceof IdentityTombstonedError && err.statusCode === 410,
    );
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("T-42: Sender + recipient tombstone race with bidirectional enqueues is deadlock-free under ascending rootHash lock order", async () => {
  const authority = createRelayAuthority({ autoReady: true });
  const idLow = Buffer.alloc(32, 0x05);
  const idHigh = Buffer.alloc(32, 0xf5);

  await authority.tombstoneAuthority.registerIdentity({ rootHash: idLow });
  await authority.tombstoneAuthority.registerIdentity({ rootHash: idHigh });

  // First verify our PG17 lock harness genuinely detects 40P01 deadlocks if
  // callers violate ascending lock order!
  const unorderedResults = await Promise.allSettled([
    authority.adapter.withTransaction(async (tx) => {
      await tx.lockIdentityForUpdate(idLow);
      await tx.lockIdentityForUpdate(idHigh);
    }),
    authority.adapter.withTransaction(async (tx) => {
      await tx.lockIdentityForUpdate(idHigh);
      await tx.lockIdentityForUpdate(idLow);
    }),
  ]);
  assert.ok(
    unorderedResults.some((r) => r.status === "rejected" && r.reason?.code === "40P01"),
    "Expected PG17 harness wait-for graph to catch unordered 40P01 deadlock",
  );

  // Now run 40 concurrent bidirectional enqueues (Low->High and High->Low),
  // token authorizations, and concurrent DELETE_IDENTITY(idLow) + DELETE_IDENTITY(idHigh)
  // through C-24 ascending raw rootHash lock ordering.
  const tasks = [];
  for (let i = 0; i < 16; i += 1) {
    const forward = i % 2 === 0;
    tasks.push(
      authority.tombstoneAuthority.enqueueMessageTransactional({
        senderRootHash: forward ? idHigh : idLow,
        recipientRootHash: forward ? idLow : idHigh,
        routeKey: forward ? "route-low" : "route-high",
        id: `race-msg-${i}`,
        opaquePayload: Buffer.from(`ciphertext-${i}`),
      }),
    );
    tasks.push(
      authority.tombstoneAuthority.authorizeTokenForIdentities(
        forward ? [idHigh, idLow] : [idLow, idHigh],
        () => ({ token: `tok-${i}` }),
      ),
    );
    if (i === 6) {
      tasks.push(authority.tombstoneAuthority.deleteIdentity({ rootHash: idHigh }));
    }
    if (i === 9) {
      tasks.push(authority.tombstoneAuthority.deleteIdentity({ rootHash: idLow }));
    }
  }

  const outcomes = await Promise.allSettled(tasks);

  // Zero deadlocks (40P01) allowed! Every task must either succeed (before tombstone)
  // or fail cleanly with IdentityTombstonedError (410).
  for (const outcome of outcomes) {
    if (outcome.status === "rejected") {
      assert.notEqual(outcome.reason?.code, "40P01", "Deadlock occurred under C-24 lock ordering!");
      assert.ok(
        outcome.reason instanceof IdentityTombstonedError,
        `Unexpected error during race: ${outcome.reason?.message}`,
      );
    }
  }

  // Once both DELETE_IDENTITY operations committed, every subsequent bidirectional enqueue MUST reject with 410
  await assert.rejects(
    () =>
      authority.tombstoneAuthority.enqueueMessageTransactional({
        senderRootHash: idHigh,
        recipientRootHash: idLow,
        routeKey: "route-low",
        id: "post-tombstone-msg",
        opaquePayload: Buffer.from("blocked"),
      }),
    IdentityTombstonedError,
  );
});

test("T-43 / T-47 / T-48 & C-27 Stage 1 Conflict Rule: Fail-closed sync replication, fencing, and outbox integrity conflict", async () => {
  const incidents = [];
  const authority = createRelayAuthority({
    autoReady: true,
    onCriticalIncident: (inc) => incidents.push(inc),
  });
  const idA = makeRootHash(0x43);
  const idB = makeRootHash(0x44);
  await authority.tombstoneAuthority.registerIdentity({ rootHash: idA });
  await authority.tombstoneAuthority.registerIdentity({ rootHash: idB });

  // T-43: Empty synchronous_standby_names / attempt at async fallback -> 503 SERVICE_UNAVAILABLE
  authority.adapter.setReplicationState({ synchronousStandbyNames: "" });
  await assert.rejects(
    () =>
      authority.tombstoneAuthority.enqueueMessageTransactional({
        senderRootHash: idA,
        recipientRootHash: idB,
        routeKey: "r1",
        id: "m-async",
        opaquePayload: Buffer.from("c"),
      }),
    (err) => err instanceof ServiceUnavailableError && err.statusCode === 503,
  );
  authority.adapter.setReplicationState({
    synchronousStandbyNames: "standby_1",
    synchronousCommitMode: "local",
  });
  await assert.rejects(
    () => authority.tombstoneAuthority.deleteIdentity({ rootHash: idA }),
    (err) => err instanceof ServiceUnavailableError && err.statusCode === 503,
  );
  authority.adapter.setReplicationState({ synchronousCommitMode: "remote_apply" });

  // T-47: Unreachable synchronous standby / remote_apply timeout -> 503 SERVICE_UNAVAILABLE (zero partial state)
  authority.adapter.setReplicationState({ remoteApplyTimeout: true });
  await assert.rejects(
    () => authority.tombstoneAuthority.deleteIdentity({ rootHash: idA }),
    (err) => err instanceof ServiceUnavailableError && err.statusCode === 503,
  );
  authority.adapter.setReplicationState({ remoteApplyTimeout: false });

  // Verify idA was NOT partially tombstoned when remote_apply timed out
  const okEnqueue = await authority.tombstoneAuthority.enqueueMessageTransactional({
    senderRootHash: idA,
    recipientRootHash: idB,
    routeKey: "r1",
    id: "m-ok",
    opaquePayload: Buffer.from("c"),
  });
  assert.equal(okEnqueue.enqueued, true);

  // T-48: Demoted / stale primary in recovery -> 503 SERVICE_UNAVAILABLE
  authority.adapter.setReplicationState({ inRecovery: true });
  await assert.rejects(
    () =>
      authority.tombstoneAuthority.enqueueMessageTransactional({
        senderRootHash: idA,
        recipientRootHash: idB,
        routeKey: "r1",
        id: "m-demoted",
        opaquePayload: Buffer.from("c"),
      }),
    (err) => err instanceof ServiceUnavailableError && err.statusCode === 503,
  );
  authority.adapter.setReplicationState({ inRecovery: false });

  // C-27 Stage 1 Strict Conflict Rule:
  // First delete idA cleanly, then verify exact-operation check passes while mismatched/unverified conflict fences!
  const firstDel = await authority.tombstoneAuthority.deleteIdentity({ rootHash: idA });
  assert.equal(firstDel.idempotentOriginalMatch, false);

  const verifiedRetry = await authority.tombstoneAuthority.deleteIdentity({
    rootHash: idA,
    expectedOriginalOperation: {
      systemIdentifier: firstDel.systemIdentifier,
      tombstoneXid8: firstDel.tombstoneXid8,
    },
  });
  assert.equal(verifiedRetry.idempotentOriginalMatch, true);

  // Blind conflict without matching expectedOriginalOperation MUST NOT silently DO NOTHING:
  // raises TombstoneIntegrityConflictError and fences authority to 503!
  await assert.rejects(
    () => authority.tombstoneAuthority.deleteIdentity({ rootHash: idA }),
    TombstoneIntegrityConflictError,
  );
  assert.equal(incidents.length, 1);
  assert.equal(authority.tombstoneAuthority.getStatus(), "FENCED");

  await assert.rejects(
    () => authority.tombstoneAuthority.getLatestCheckpoint(),
    (err) => err instanceof ServiceUnavailableError && err.statusCode === 503,
  );
});

test("T-55: Divergent WAL timeline with higher/matching numerical LSN & [L_start, L_switch) boundary rule & promotion gate", async () => {
  // Timeline 1 switches to Timeline 2 at LSN 0/2000000, and Timeline 2 switches to Timeline 3 at 0/5000000.
  const historyFile = [
    "1\t0/2000000\tno recovery target specified",
    "2\t0/5000000\tpromoted standby_1",
  ].join("\n");
  const segments = parsePgTimelineHistory(historyFile, 3n);
  assert.equal(segments.length, 3);

  // Half-open interval [L_start, L_switch):
  // LSN === switchpoint 0/2000000 MUST be rejected on parent Timeline 1 and accepted on child Timeline 2!
  assert.throws(
    () => assertCommitInTimelineAncestry(segments, 1n, "0/2000000"),
    (err) => err instanceof RelayProtocolError && err.code === "TIMELINE_LSN_OUT_OF_BOUNDS",
  );
  const childBoundaryProof = assertCommitInTimelineAncestry(segments, 2n, "0/2000000");
  assert.equal(childBoundaryProof.timelineId, 2n);
  assert.equal(childBoundaryProof.committedLsn, parsePgLsn("0/2000000"));

  // Old primary on Timeline 1 continues writing higher numerical LSN 0/9000000 > 0/5000000 -> MUST reject!
  assert.throws(
    () => assertCommitInTimelineAncestry(segments, 1n, "0/9000000"),
    (err) => err instanceof RelayProtocolError && err.code === "TIMELINE_LSN_OUT_OF_BOUNDS",
  );

  // Divergent sibling Timeline 4 (not in active ancestry 1 -> 2 -> 3) with higher LSN 1/1000000 -> MUST reject!
  assert.throws(
    () => assertCommitInTimelineAncestry(segments, 4n, "1/1000000"),
    (err) => err instanceof RelayProtocolError && err.code === "DIVERGENT_WAL_TIMELINE",
  );

  // Full outbox consumer rejects divergent WAL batch & enforces promotion gate
  const authority = createRelayAuthority({
    autoReady: true,
    timelineHistory: segments,
  });
  const divergentRoot = makeRootHash(0x55);
  authority.adapter.injectRawWalRecord({
    xid8: 0x2_0000_0099n,
    commitLsn: "0/9000000",
    timelineId: 1n, // Timeline 1 past switchpoint 0/2000000!
    outboxInserts: [{ rootHash: divergentRoot, tombstoneXid8: 0x2_0000_0099n }],
  });

  await assert.rejects(
    () => authority.outboxConsumer.consumeWalBatch(),
    (err) => err instanceof RelayProtocolError && err.code === "TIMELINE_LSN_OUT_OF_BOUNDS",
  );
  assert.equal(authority.consensusStore.listRecords().length, 0);

  // Promotion gate rejects unsynced promoted slot or evicted WAL
  authority.adapter.setSlotMeta({ synced: false });
  await assert.rejects(
    () => authority.outboxConsumer.verifyPromotionAndSlotGate({ isPromotedStandby: true }),
    ServiceUnavailableError,
  );
  authority.adapter.setSlotMeta({ synced: true, walStatus: "lost" });
  await assert.rejects(
    () => authority.outboxConsumer.verifyPromotionAndSlotGate({ isPromotedStandby: true }),
    ServiceUnavailableError,
  );
});

test("T-57: Crash injection across all 3 server boundaries + duplicate logical-decoding replay + full 64-bit xid8 correlation", async () => {
  const tmpDir = mkdtempSync(join(tmpdir(), "uqz-phase2-t57-"));
  const pgPath = join(tmpDir, "pg17.json");
  const consensusPath = join(tmpDir, "consensus.json");

  try {
    const id1 = makeRootHash(0x57);
    const id2 = makeRootHash(0x58);
    const id3 = makeRootHash(0x59);

    // --- Boundary 1: Crash immediately AFTER PostgreSQL Stage 1 commit (before logical decoding) ---
    {
      const node1 = createRelayAuthority({
        storagePath: pgPath,
        consensusStoragePath: consensusPath,
        autoReady: true,
      });
      await node1.tombstoneAuthority.registerIdentity({ rootHash: id1 });
      await node1.tombstoneAuthority.registerIdentity({ rootHash: id2 });
      await node1.tombstoneAuthority.registerIdentity({ rootHash: id3 });

      await assert.rejects(
        () =>
          node1.tombstoneAuthority.deleteIdentity({
            rootHash: id1,
            faultHooks: {
              afterPgCommit: async () => {
                throw new Error("CRASH_BOUNDARY_1_POST_PG_COMMIT");
              },
            },
          }),
        /CRASH_BOUNDARY_1_POST_PG_COMMIT/,
      );
      assert.equal(node1.consensusStore.listRecords().length, 0);
    }

    // Restart node after Boundary 1 crash -> logical decoding recovers id1 into consensus
    {
      const nodeRecovered1 = createRelayAuthority({
        storagePath: pgPath,
        consensusStoragePath: consensusPath,
      });
      await nodeRecovered1.tombstoneAuthority.initialize();
      assert.equal(nodeRecovered1.tombstoneAuthority.isTombstonedCached(id1), true);

      const batch1 = await nodeRecovered1.outboxConsumer.consumeWalBatch();
      assert.equal(batch1.length, 1);
      assert.equal(batch1[0].applied, true);
      assert.equal(batch1[0].record.rootHash, id1.toString("hex"));

      // --- Boundary 2: Crash AFTER logical decoding correlation (before consensus CAS write) ---
      await nodeRecovered1.tombstoneAuthority.deleteIdentity({ rootHash: id2 });
      await assert.rejects(
        () =>
          nodeRecovered1.outboxConsumer.consumeWalBatch(null, {
            faultHooks: {
              afterLogicalDecode: async () => {
                throw new Error("CRASH_BOUNDARY_2_POST_LOGICAL_DECODE");
              },
            },
          }),
        /CRASH_BOUNDARY_2_POST_LOGICAL_DECODE/,
      );
      assert.equal(nodeRecovered1.consensusStore.listRecords().length, 1);
    }

    // Restart node after Boundary 2 crash -> logical slot flush LSN was NOT advanced, so id2 decodes & commits
    {
      const nodeRecovered2 = createRelayAuthority({
        storagePath: pgPath,
        consensusStoragePath: consensusPath,
      });
      await nodeRecovered2.tombstoneAuthority.initialize();
      const batch2 = await nodeRecovered2.outboxConsumer.consumeWalBatch();
      assert.equal(batch2.length, 1);
      assert.equal(batch2[0].applied, true);
      assert.equal(batch2[0].record.rootHash, id2.toString("hex"));

      // --- Boundary 3: Crash AFTER consensus CAS succeeds (before outbox mark / flush LSN advance) ---
      const del3 = await nodeRecovered2.tombstoneAuthority.deleteIdentity({ rootHash: id3 });
      await assert.rejects(
        () =>
          nodeRecovered2.outboxConsumer.consumeWalBatch(null, {
            faultHooks: {
              afterConsensusCasBeforeOutboxAck: async () => {
                throw new Error("CRASH_BOUNDARY_3_POST_CONSENSUS_CAS");
              },
            },
          }),
        /CRASH_BOUNDARY_3_POST_CONSENSUS_CAS/,
      );
      // Consensus already has id3!
      assert.ok(nodeRecovered2.consensusStore.getRecord(id3, del3.tombstoneXid8));
    }

    // Restart node after Boundary 3 crash -> WAL batch replays id3; consensus CAS returns idempotentDuplicate: true
    {
      const nodeRecovered3 = createRelayAuthority({
        storagePath: pgPath,
        consensusStoragePath: consensusPath,
      });
      await nodeRecovered3.tombstoneAuthority.initialize();
      const batch3 = await nodeRecovered3.outboxConsumer.consumeWalBatch();
      assert.equal(batch3.length, 1);
      assert.equal(batch3[0].applied, false);
      assert.equal(batch3[0].idempotentDuplicate, true);
      assert.equal(batch3[0].record.rootHash, id3.toString("hex"));

      // Explicit full duplicate logical-decoding replay across all 3 committed WAL entries
      const fullReplay = await nodeRecovered3.outboxConsumer.consumeWalBatch(null, {
        replayAlreadyFlushed: true,
      });
      assert.equal(fullReplay.length, 3);
      assert.ok(fullReplay.every((item) => item.idempotentDuplicate === true));

      // Verify full 64-bit xid8 correlation rejects 32-bit wraparound mismatch (upper 32 bits differ!)
      await assert.rejects(
        () =>
          nodeRecovered3.outboxConsumer.consumeWalBatch([
            {
              xid8: 0x2_0000_0077n,
              commitLsn: "0/11000000",
              timelineId: 1n,
              outboxInserts: [
                {
                  rootHash: makeRootHash(0xaa),
                  systemIdentifier: 7349182736451928374n,
                  tombstoneXid8: 0x1_0000_0077n, // Same lower 32 bits (0x77), different 64-bit xid8!
                },
              ],
            },
          ]),
        (err) => err instanceof RelayProtocolError && err.code === "XID8_CORRELATION_MISMATCH",
      );
    }
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("T-61: Outcome 2 delayed final commit past expiresAt succeeds while abort/expiry returns 409 GENERATION_COMMIT_LOCKED", async () => {
  let nowMs = 1_700_000_000_000;
  const authority = createRelayAuthority({
    autoReady: true,
    clock: () => nowMs,
  });

  const peerA = makeRootHash(0x10);
  const peerB = makeRootHash(0x20);
  const proposalHash = createHash("sha256").update("win-prop-t61").digest();

  // 1. Propose at t = 0 -> expiresAt = t + 60,000ms, signed with relayTimeSig
  const proposed = await authority.casStore.proposeSession({
    idA: peerB,
    idB: peerA,
    proposerId: peerA,
    sessionGeneration: 7,
    proposalHash,
  });
  assert.equal(proposed.slotStatus, "DECISION_RECORDED");
  assert.equal(proposed.proposalCreatedAtMs, String(nowMs));
  assert.equal(proposed.expiresAtMs, String(nowMs + 60_000));
  assert.equal(
    verifyRelayTimeSig({
      relaySigningPublicKey: authority.casStore.getRelaySigningPublicKeyObject(),
      peerMin: peerA,
      peerMax: peerB,
      sessionGeneration: 7n,
      proposalHash,
      proposalCreatedAtMs: BigInt(proposed.proposalCreatedAtMs),
      expiresAtMs: BigInt(proposed.expiresAtMs),
      relayTimeSig: proposed.relayTimeSig,
    }),
    true,
  );

  // Verify an UNLOCKED proposal rejects first commit past expiresAt (409 PROPOSAL_EXPIRED)
  const unlockedPropHash = createHash("sha256").update("expired-prop").digest();
  await authority.casStore.proposeSession({
    idA: peerA,
    idB: peerB,
    proposerId: peerA,
    sessionGeneration: 8,
    proposalHash: unlockedPropHash,
  });

  // 2. Peer A commits generation 7 at t + 15s (before expiresAt) -> COMMIT_LOCKED
  nowMs += 15_000;
  const firstPayload = Buffer.from("peer-a-commit-ciphertext");
  const firstCommit = await authority.casStore.commitSession({
    idA: peerA,
    idB: peerB,
    senderId: peerA,
    sessionGeneration: 7,
    proposalHash,
    payloadBytes: firstPayload,
  });
  assert.equal(firstCommit.slotStatus, "COMMIT_LOCKED");
  assert.equal(firstCommit.commitOrdinal, 1);

  // 3. Advance clock to t + 90s (well past 60s expiresAt!)
  nowMs += 75_000;

  // Generation 8 (still DECISION_RECORDED) rejects late first commit
  await assert.rejects(
    () =>
      authority.casStore.commitSession({
        idA: peerA,
        idB: peerB,
        senderId: peerA,
        sessionGeneration: 8,
        proposalHash: unlockedPropHash,
        payloadBytes: Buffer.from("too-late"),
      }),
    (err) => err instanceof ProposalExpiredError && err.statusCode === 409,
  );

  // On generation 7 (already COMMIT_LOCKED):
  // Any client abort or server expiry sweep MUST fail with 409 GENERATION_COMMIT_LOCKED + commitEvidence
  await assert.rejects(
    () =>
      authority.casStore.abortSession({
        idA: peerA,
        idB: peerB,
        senderId: peerB,
        sessionGeneration: 7,
        reason: "local_timeout",
      }),
    (err) =>
      err instanceof GenerationCommitLockedError &&
      err.statusCode === 409 &&
      err.code === "GENERATION_COMMIT_LOCKED" &&
      err.details?.commitEvidence?.firstCommitSender === peerA.toString("hex"),
  );

  await assert.rejects(
    () =>
      authority.casStore.abortSession({
        idA: peerA,
        idB: peerB,
        sessionGeneration: 7,
        isExpirySweep: true,
        reason: "ttl_sweep",
      }),
    (err) => err instanceof GenerationCommitLockedError && err.statusCode === 409,
  );

  // Outcome 2 Peer B's delayed matching second SESSION_COMMIT MUST succeed even past expiresAt!
  const secondCommit = await authority.casStore.commitSession({
    idA: peerA,
    idB: peerB,
    senderId: peerB,
    sessionGeneration: 7,
    proposalHash,
    payloadBytes: Buffer.from("peer-b-delayed-commit-ciphertext"),
  });
  assert.equal(secondCommit.status, "ok");
  assert.equal(secondCommit.slotStatus, "COMMIT_LOCKED");
  assert.equal(secondCommit.commitOrdinal, 2);
  assert.equal(secondCommit.bothCommitsPersisted, true);
});

test("T-62: SESSION_ABORT vs SESSION_COMMIT concurrent race serializes globally with mutual exclusion", async () => {
  const authority = createRelayAuthority({ autoReady: true });
  const peerA = makeRootHash(0x61);
  const peerB = makeRootHash(0x62);

  for (let gen = 1; gen <= 20; gen += 1) {
    const proposalHash = createHash("sha256").update(`race-gen-${gen}`).digest();
    await authority.casStore.proposeSession({
      idA: peerA,
      idB: peerB,
      proposerId: peerA,
      sessionGeneration: gen,
      proposalHash,
    });

    const commitPromise = authority.casStore.commitSession({
      idA: peerA,
      idB: peerB,
      senderId: peerA,
      sessionGeneration: gen,
      proposalHash,
      payloadBytes: Buffer.from(`commit-gen-${gen}`),
    });
    const abortPromise = authority.casStore.abortSession({
      idA: peerA,
      idB: peerB,
      senderId: peerB,
      sessionGeneration: gen,
      reason: "concurrent_abort",
    });

    const [commitRes, abortRes] =
      gen % 2 === 0
        ? await Promise.allSettled([commitPromise, abortPromise])
        : await Promise.allSettled([abortPromise, commitPromise]).then(([a, c]) => [c, a]);

    // Exactly ONE must succeed and the loser must receive the matching 409 error!
    const commitWon = commitRes.status === "fulfilled";
    const abortWon = abortRes.status === "fulfilled";
    assert.notEqual(commitWon, abortWon, `Generation ${gen} violated mutual exclusion!`);

    const slotState = await authority.casStore.getSlot({
      idA: peerA,
      idB: peerB,
      sessionGeneration: gen,
    });

    if (commitWon) {
      assert.equal(abortRes.status, "rejected");
      assert.ok(abortRes.reason instanceof GenerationCommitLockedError);
      assert.equal(abortRes.reason.statusCode, 409);
      assert.equal(slotState.slotStatus, "COMMIT_LOCKED");
      assert.ok(slotState.commitEvidence?.payloadHash);
    } else {
      assert.equal(commitRes.status, "rejected");
      assert.ok(commitRes.reason instanceof GenerationAbortedError);
      assert.equal(commitRes.reason.statusCode, 409);
      assert.equal(slotState.slotStatus, "ABORTED");
      assert.equal(slotState.commitEvidence, null);
    }
  }
});

test("T-63a & T-63c: Atomic COMMIT_LOCKED + RelayCommitEvidence crash rollback and duplicate replay conflict rules", async () => {
  const tmpDir = mkdtempSync(join(tmpdir(), "uqz-phase2-t63-"));
  const dbPath = join(tmpDir, "cas-pg17.json");

  try {
    const peerA = makeRootHash(0x63);
    const peerB = makeRootHash(0x64);
    const proposalHash = createHash("sha256").update("prop-t63").digest();
    const originalPayload = Buffer.from("canonical-commit-evidence-bytes-v1");
    const expectedPayloadHashHex = createHash("sha256").update(originalPayload).digest("hex");

    const authority1 = createRelayAuthority({
      storagePath: dbPath,
      autoReady: true,
    });

    await authority1.casStore.proposeSession({
      idA: peerA,
      idB: peerB,
      proposerId: peerA,
      sessionGeneration: 100,
      proposalHash,
    });

    // --- T-63a: Crash injected mid-transaction between status staging and evidence payload write ---
    await assert.rejects(
      () =>
        authority1.casStore.commitSession({
          idA: peerA,
          idB: peerB,
          senderId: peerA,
          sessionGeneration: 100,
          proposalHash,
          payloadBytes: originalPayload,
          faultHook: async (stage) => {
            assert.equal(stage, "between_status_and_commit_payload");
            throw new Error("CRASH_MID_COMMIT_LOCKED_TX");
          },
        }),
      /CRASH_MID_COMMIT_LOCKED_TX/,
    );

    // Reload from disk (simulating crash recovery): must recover BOTH or NEITHER (here NEITHER -> DECISION_RECORDED)
    const authority2 = createRelayAuthority({
      storagePath: dbPath,
    });
    await authority2.tombstoneAuthority.initialize();

    const recoveredBeforeRetry = await authority2.casStore.getSlot({
      idA: peerA,
      idB: peerB,
      sessionGeneration: 100,
    });
    assert.equal(recoveredBeforeRetry.slotStatus, "DECISION_RECORDED");
    assert.equal(recoveredBeforeRetry.commitEvidence, null);

    // Clean retry persists BOTH COMMIT_LOCKED and RelayCommitEvidence atomically
    const cleanCommit = await authority2.casStore.commitSession({
      idA: peerA,
      idB: peerB,
      senderId: peerA,
      sessionGeneration: 100,
      proposalHash,
      payloadBytes: originalPayload,
    });
    assert.equal(cleanCommit.slotStatus, "COMMIT_LOCKED");
    assert.equal(cleanCommit.idempotentDuplicate, false);
    assert.equal(cleanCommit.commitEvidence.payloadHash, expectedPayloadHashHex);

    // Restart again and verify BOTH COMMIT_LOCKED and payloadBytes survived on disk
    const authority3 = createRelayAuthority({
      storagePath: dbPath,
    });
    await authority3.tombstoneAuthority.initialize();
    const recoveredAfterCommit = await authority3.casStore.getSlot({
      idA: peerA,
      idB: peerB,
      sessionGeneration: 100,
    });
    assert.equal(recoveredAfterCommit.slotStatus, "COMMIT_LOCKED");
    assert.equal(recoveredAfterCommit.commitEvidence.payloadBytes, originalPayload.toString("base64"));
    assert.equal(recoveredAfterCommit.commitEvidence.payloadHash, expectedPayloadHashHex);

    // --- T-63c: Exact duplicate replay returns 200 OK (idempotent); mutated replay returns 409 COMMIT_PAYLOAD_CONFLICT ---
    await withLiveHttpServer(authority3, async ({ baseUrl }) => {
      const headers = {
        origin: "https://uqzera.vercel.app",
        "content-type": "application/json",
      };

      const dupRes = await fetch(`${baseUrl}/session/commit`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          idA: peerA.toString("hex"),
          idB: peerB.toString("hex"),
          senderId: peerA.toString("hex"),
          sessionGeneration: 100,
          proposalHash: proposalHash.toString("hex"),
          payloadBytes: originalPayload.toString("base64"),
        }),
      });
      assert.equal(dupRes.status, 200);
      const dupJson = await dupRes.json();
      assert.equal(dupJson.idempotentDuplicate, true);
      assert.equal(dupJson.commitEvidence.payloadHash, expectedPayloadHashHex);

      // Conflicting duplicate with mutated payloadBytes -> 409 COMMIT_PAYLOAD_CONFLICT
      const mutatedPayload = Buffer.from("mutated-malicious-commit-evidence");
      const conflictRes = await fetch(`${baseUrl}/session/commit`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          idA: peerA.toString("hex"),
          idB: peerB.toString("hex"),
          senderId: peerA.toString("hex"),
          sessionGeneration: 100,
          proposalHash: proposalHash.toString("hex"),
          payloadBytes: mutatedPayload.toString("base64"),
        }),
      });
      assert.equal(conflictRes.status, 409);
      const conflictJson = await conflictRes.json();
      assert.equal(conflictJson.code, "COMMIT_PAYLOAD_CONFLICT");

      // Stored RelayCommitEvidence MUST remain completely unchanged
      const slotAfterConflict = await authority3.casStore.getSlot({
        idA: peerA,
        idB: peerB,
        sessionGeneration: 100,
      });
      assert.equal(slotAfterConflict.commitEvidence.payloadBytes, originalPayload.toString("base64"));
      assert.equal(slotAfterConflict.commitEvidence.payloadHash, expectedPayloadHashHex);
    });
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});
