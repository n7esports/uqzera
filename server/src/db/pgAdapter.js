import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import pg from "pg";
import { RelayProtocolError, ServiceUnavailableError } from "./errors.js";

const { Pool } = pg;

const HEX_32_RE = /^[0-9a-fA-F]{64}$/;
const B64_32_RE = /^[A-Za-z0-9+/]{43}=$/;
const B64URL_32_RE = /^[A-Za-z0-9_-]{43}$/;

export function normalizeBytes32(value, fieldName = "identifier") {
  if (Buffer.isBuffer(value)) {
    if (value.length !== 32) {
      throw new RelayProtocolError(400, "INVALID_IDENTIFIER", `${fieldName} must be 32 bytes.`);
    }
    return Buffer.from(value);
  }
  if (value instanceof Uint8Array) {
    if (value.byteLength !== 32) {
      throw new RelayProtocolError(400, "INVALID_IDENTIFIER", `${fieldName} must be 32 bytes.`);
    }
    return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  }
  if (typeof value === "string") {
    if (HEX_32_RE.test(value)) {
      return Buffer.from(value, "hex");
    }
    if (B64_32_RE.test(value)) {
      const decoded = Buffer.from(value, "base64");
      if (decoded.length === 32 && decoded.toString("base64") === value) {
        return decoded;
      }
    }
    if (B64URL_32_RE.test(value)) {
      const decoded = Buffer.from(value, "base64url");
      if (decoded.length === 32 && decoded.toString("base64url") === value) {
        return decoded;
      }
    }
  }
  throw new RelayProtocolError(
    400,
    "INVALID_IDENTIFIER",
    `${fieldName} must be a canonical 32-byte Buffer, hex, base64, or base64url value.`,
  );
}

export function sortUniqueRootHashes(rootHashes) {
  const byHex = new Map();
  for (const item of rootHashes) {
    const normalized = normalizeBytes32(item, "rootHash");
    byHex.set(normalized.toString("hex"), normalized);
  }
  return Array.from(byHex.values()).sort((a, b) => Buffer.compare(a, b));
}

export function formatPgLsn(lsnBigInt) {
  const n = BigInt(lsnBigInt);
  if (n < 0n) throw new RangeError("LSN must be non-negative.");
  const hi = Number((n >> 32n) & 0xffffffffn).toString(16).toUpperCase();
  const lo = Number(n & 0xffffffffn).toString(16).toUpperCase();
  return `${hi}/${lo}`;
}

export function parsePgLsn(lsnValue) {
  if (typeof lsnValue === "bigint") {
    if (lsnValue < 0n) throw new RangeError("LSN must be non-negative.");
    return lsnValue;
  }
  if (typeof lsnValue === "number") {
    if (!Number.isSafeInteger(lsnValue) || lsnValue < 0) {
      throw new RangeError("Invalid numeric LSN.");
    }
    return BigInt(lsnValue);
  }
  if (typeof lsnValue !== "string") {
    throw new TypeError("LSN must be a string or BigInt.");
  }
  const match = /^([0-9a-fA-F]{1,8})\/([0-9a-fA-F]{1,8})$/.exec(lsnValue.trim());
  if (!match) {
    throw new Error(`Invalid PG_LSN format: ${lsnValue}`);
  }
  const hi = BigInt(`0x${match[1]}`);
  const lo = BigInt(`0x${match[2]}`);
  return (hi << 32n) | lo;
}

/**
 * Production PostgreSQL 17 adapter using `pg.Pool`.
 * Enforces fail-closed synchronous replication (`synchronous_commit = remote_apply`,
 * non-empty `synchronous_standby_names`, and `pg_is_in_recovery() = FALSE`).
 */
export function createPgAdapter(options = {}) {
  const pool =
    options.pool ??
    new Pool({
      connectionString: options.connectionString ?? process.env.DATABASE_URL,
      max: options.maxConnections ?? 20,
      statement_timeout: options.statementTimeoutMs ?? 5_000,
      idleTimeoutMillis: 30_000,
    });

  function translatePgError(error) {
    if (error instanceof RelayProtocolError) return error;
    const code = error?.code ?? "";
    const msg = error instanceof Error ? error.message : String(error);
    if (
      code === "25006" || // read_only_sql_transaction
      code === "57P01" || // admin_shutdown
      code === "57P02" || // crash_shutdown
      code === "57P03" || // cannot_connect_now
      code === "57014" || // query_canceled / statement_timeout
      code === "08000" ||
      code === "08003" ||
      code === "08006" ||
      /remote_apply|synchronous|standby|recovery|timeout|ECONNREFUSED|terminat/i.test(msg)
    ) {
      return new ServiceUnavailableError(
        "PostgreSQL primary or synchronous standby is unavailable.",
        { pgCode: code || undefined },
      );
    }
    return error;
  }

  async function verifyPrimaryReplicationPosture(client) {
    const recoveryRes = await client.query("SELECT pg_is_in_recovery() AS in_recovery");
    if (recoveryRes.rows[0]?.in_recovery === true) {
      throw new ServiceUnavailableError("Database node is in recovery (demoted or standby); refusing write/authority traffic.");
    }
    const standbyRes = await client.query("SHOW synchronous_standby_names");
    const standbyNames = String(standbyRes.rows[0]?.synchronous_standby_names ?? "").trim();
    if (!standbyNames) {
      throw new ServiceUnavailableError("synchronous_standby_names is empty; async fallback is prohibited.");
    }
    await client.query("SET LOCAL synchronous_commit = 'remote_apply'");
    const commitModeRes = await client.query("SHOW synchronous_commit");
    if (String(commitModeRes.rows[0]?.synchronous_commit ?? "").trim() !== "remote_apply") {
      throw new ServiceUnavailableError("Failed to enforce synchronous_commit = remote_apply.");
    }
  }

  async function withTransaction(fn) {
    let client;
    try {
      client = await pool.connect();
    } catch (error) {
      throw translatePgError(error);
    }
    try {
      await client.query("BEGIN");
      await verifyPrimaryReplicationPosture(client);
      const tx = createPgTxApi(client);
      const result = await fn(tx);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // Ignore rollback failure on dead socket.
      }
      throw translatePgError(error);
    } finally {
      client.release();
    }
  }

  function createPgTxApi(client) {
    return {
      async lockIdentityForShare(rootHash) {
        const buf = normalizeBytes32(rootHash, "rootHash");
        const res = await client.query(
          "SELECT root_hash, tombstoned, active_epoch::text AS active_epoch FROM identities WHERE root_hash = $1 FOR SHARE",
          [buf],
        );
        if (res.rowCount === 0) return null;
        return {
          rootHash: Buffer.from(res.rows[0].root_hash),
          tombstoned: Boolean(res.rows[0].tombstoned),
          activeEpoch: BigInt(res.rows[0].active_epoch),
        };
      },
      async lockIdentityForUpdate(rootHash) {
        const buf = normalizeBytes32(rootHash, "rootHash");
        const res = await client.query(
          "SELECT root_hash, tombstoned, active_epoch::text AS active_epoch FROM identities WHERE root_hash = $1 FOR UPDATE",
          [buf],
        );
        if (res.rowCount === 0) return null;
        return {
          rootHash: Buffer.from(res.rows[0].root_hash),
          tombstoned: Boolean(res.rows[0].tombstoned),
          activeEpoch: BigInt(res.rows[0].active_epoch),
        };
      },
      async upsertIdentity(rootHash, activeEpoch = 1n) {
        const buf = normalizeBytes32(rootHash, "rootHash");
        await client.query(
          `INSERT INTO identities (root_hash, active_epoch)
           VALUES ($1, $2::bigint)
           ON CONFLICT (root_hash) DO UPDATE SET active_epoch = GREATEST(identities.active_epoch, EXCLUDED.active_epoch)`,
          [buf, BigInt(activeEpoch).toString()],
        );
      },
      async setIdentityEpoch(rootHash, activeEpoch) {
        const buf = normalizeBytes32(rootHash, "rootHash");
        await client.query(
          "UPDATE identities SET active_epoch = $2::bigint WHERE root_hash = $1",
          [buf, BigInt(activeEpoch).toString()],
        );
      },
      async upsertDevice(rootHash, deviceId, deviceEpoch, revoked = false) {
        const rBuf = normalizeBytes32(rootHash, "rootHash");
        const dBuf = normalizeBytes32(deviceId, "deviceId");
        await client.query(
          `INSERT INTO identity_devices (root_hash, device_id, device_epoch, revoked, updated_at)
           VALUES ($1, $2, $3::bigint, $4, NOW())
           ON CONFLICT (root_hash, device_id)
           DO UPDATE SET device_epoch = EXCLUDED.device_epoch, revoked = EXCLUDED.revoked, updated_at = NOW()`,
          [rBuf, dBuf, BigInt(deviceEpoch).toString(), Boolean(revoked)],
        );
      },
      async getDevice(rootHash, deviceId) {
        const rBuf = normalizeBytes32(rootHash, "rootHash");
        const dBuf = normalizeBytes32(deviceId, "deviceId");
        const res = await client.query(
          `SELECT d.device_epoch::text AS device_epoch, d.revoked, i.active_epoch::text AS active_epoch, i.tombstoned
           FROM identity_devices d
           JOIN identities i ON i.root_hash = d.root_hash
           WHERE d.root_hash = $1 AND d.device_id = $2`,
          [rBuf, dBuf],
        );
        if (res.rowCount === 0) return null;
        return {
          deviceEpoch: BigInt(res.rows[0].device_epoch),
          revoked: Boolean(res.rows[0].revoked),
          activeEpoch: BigInt(res.rows[0].active_epoch),
          tombstoned: Boolean(res.rows[0].tombstoned),
        };
      },
      async readControlSystemAndXid8() {
        const res = await client.query(
          "SELECT (SELECT system_identifier::text FROM pg_control_system()) AS system_identifier, pg_current_xact_id()::text AS tombstone_xid8",
        );
        return {
          systemIdentifier: BigInt(res.rows[0].system_identifier),
          tombstoneXid8: BigInt(res.rows[0].tombstone_xid8),
        };
      },
      async setIdentityTombstoned(rootHash) {
        const buf = normalizeBytes32(rootHash, "rootHash");
        await client.query(
          "UPDATE identities SET tombstoned = TRUE, tombstoned_at = COALESCE(tombstoned_at, NOW()) WHERE root_hash = $1",
          [buf],
        );
      },
      async lockTombstoneOutboxRow(rootHash) {
        const buf = normalizeBytes32(rootHash, "rootHash");
        const res = await client.query(
          `SELECT root_hash, system_identifier::text AS system_identifier, tombstone_xid8::text AS tombstone_xid8,
                  committed_lsn::text AS committed_lsn, timeline_id::text AS timeline_id, consensus_published_at
           FROM tombstone_outbox
           WHERE root_hash = $1
           FOR UPDATE`,
          [buf],
        );
        if (res.rowCount === 0) return null;
        const row = res.rows[0];
        return {
          rootHash: Buffer.from(row.root_hash),
          systemIdentifier: BigInt(row.system_identifier),
          tombstoneXid8: BigInt(row.tombstone_xid8),
          committedLsn: row.committed_lsn ? parsePgLsn(row.committed_lsn) : null,
          timelineId: row.timeline_id !== null ? BigInt(row.timeline_id) : null,
          consensusPublishedAt: row.consensus_published_at ?? null,
        };
      },
      async insertTombstoneOutboxRow({ rootHash, systemIdentifier, tombstoneXid8 }) {
        const buf = normalizeBytes32(rootHash, "rootHash");
        await client.query(
          "INSERT INTO tombstone_outbox (root_hash, system_identifier, tombstone_xid8) VALUES ($1, $2::bigint, $3::xid8)",
          [buf, BigInt(systemIdentifier).toString(), BigInt(tombstoneXid8).toString()],
        );
      },
      async markTombstoneOutboxPublished({ rootHash, tombstoneXid8, committedLsn, timelineId, timelineAncestry }) {
        const buf = normalizeBytes32(rootHash, "rootHash");
        const res = await client.query(
          `UPDATE tombstone_outbox
           SET committed_lsn = $3::pg_lsn,
               timeline_id = $4::bigint,
               timeline_ancestry = $5::jsonb,
               consensus_published_at = COALESCE(consensus_published_at, NOW())
           WHERE root_hash = $1 AND tombstone_xid8 = $2::xid8`,
          [
            buf,
            BigInt(tombstoneXid8).toString(),
            formatPgLsn(committedLsn),
            BigInt(timelineId).toString(),
            JSON.stringify(timelineAncestry ?? []),
          ],
        );
        return res.rowCount > 0;
      },
      async listTombstonedIdentities() {
        const res = await client.query(
          "SELECT root_hash FROM identities WHERE tombstoned = TRUE ORDER BY root_hash ASC",
        );
        return res.rows.map((r) => Buffer.from(r.root_hash));
      },
      async enqueueEnvelope({ routeKey, id, senderRootHash, recipientRootHash, opaquePayload, createdAtMs }) {
        await client.query(
          `INSERT INTO relay_envelopes (route_key, id, sender_root_hash, recipient_root_hash, opaque_payload, created_at_ms)
           VALUES ($1, $2, $3, $4, $5, $6::bigint)
           ON CONFLICT (route_key, id) DO NOTHING`,
          [
            routeKey,
            id,
            normalizeBytes32(senderRootHash, "senderRootHash"),
            normalizeBytes32(recipientRootHash, "recipientRootHash"),
            Buffer.isBuffer(opaquePayload) ? opaquePayload : Buffer.from(opaquePayload),
            BigInt(createdAtMs).toString(),
          ],
        );
      },
      async enqueueRekeyPackage({ id, rootHash, targetDeviceId, targetEpoch, opaquePackage }) {
        await client.query(
          `INSERT INTO rekey_packages (id, root_hash, target_device_id, target_epoch, opaque_package)
           VALUES ($1, $2, $3, $4::bigint, $5)`,
          [
            id,
            normalizeBytes32(rootHash, "rootHash"),
            normalizeBytes32(targetDeviceId, "targetDeviceId"),
            BigInt(targetEpoch).toString(),
            Buffer.isBuffer(opaquePackage) ? opaquePackage : Buffer.from(opaquePackage),
          ],
        );
      },
      async getPendingRekeyPackages(rootHash, deviceId) {
        const res = await client.query(
          `SELECT id, target_epoch::text AS target_epoch, opaque_package
           FROM rekey_packages
           WHERE root_hash = $1 AND target_device_id = $2 AND acked_at IS NULL
           ORDER BY target_epoch ASC`,
          [normalizeBytes32(rootHash, "rootHash"), normalizeBytes32(deviceId, "deviceId")],
        );
        return res.rows.map((r) => ({
          id: r.id,
          targetEpoch: BigInt(r.target_epoch),
          opaquePackage: Buffer.from(r.opaque_package),
        }));
      },
      async ackRekey({ rootHash, deviceId, ackedEpoch }) {
        const rBuf = normalizeBytes32(rootHash, "rootHash");
        const dBuf = normalizeBytes32(deviceId, "deviceId");
        await client.query(
          `UPDATE rekey_packages
           SET acked_at = NOW()
           WHERE root_hash = $1 AND target_device_id = $2 AND target_epoch <= $3::bigint AND acked_at IS NULL`,
          [rBuf, dBuf, BigInt(ackedEpoch).toString()],
        );
        await client.query(
          `UPDATE identity_devices
           SET device_epoch = GREATEST(device_epoch, $3::bigint), updated_at = NOW()
           WHERE root_hash = $1 AND device_id = $2`,
          [rBuf, dBuf, BigInt(ackedEpoch).toString()],
        );
      },
      async lockCasSlotForUpdate(peerMin, peerMax, sessionGeneration) {
        const pMin = normalizeBytes32(peerMin, "peerMin");
        const pMax = normalizeBytes32(peerMax, "peerMax");
        const res = await client.query(
          `SELECT * FROM relay_cas_slots
           WHERE peer_min = $1 AND peer_max = $2 AND session_generation = $3::bigint
           FOR UPDATE`,
          [pMin, pMax, BigInt(sessionGeneration).toString()],
        );
        if (res.rowCount === 0) return null;
        return mapPgCasRow(res.rows[0]);
      },
      async saveCasSlot(slot, faultHook = null) {
        if (typeof faultHook === "function") {
          await faultHook("mid_cas_save");
        }
        await client.query(
          `INSERT INTO relay_cas_slots (
             peer_min, peer_max, session_generation, vault_ids, device_ids, status,
             winning_proposal_hash, proposal_created_at_ms, expires_at_ms, relay_time_sig,
             first_commit_sender, first_commit_payload, first_commit_payload_hash, first_committed_at_ms,
             second_commit_sender, second_commit_payload, second_commit_payload_hash, second_committed_at_ms,
             aborted_at_ms, abort_reason
           ) VALUES (
             $1, $2, $3::bigint, $4::jsonb, $5::jsonb, $6,
             $7, $8::bigint, $9::bigint, $10,
             $11, $12, $13, $14::bigint,
             $15, $16, $17, $18::bigint,
             $19::bigint, $20
           )
           ON CONFLICT (peer_min, peer_max, session_generation) DO UPDATE SET
             vault_ids = EXCLUDED.vault_ids,
             device_ids = EXCLUDED.device_ids,
             status = EXCLUDED.status,
             winning_proposal_hash = EXCLUDED.winning_proposal_hash,
             proposal_created_at_ms = EXCLUDED.proposal_created_at_ms,
             expires_at_ms = EXCLUDED.expires_at_ms,
             relay_time_sig = EXCLUDED.relay_time_sig,
             first_commit_sender = EXCLUDED.first_commit_sender,
             first_commit_payload = EXCLUDED.first_commit_payload,
             first_commit_payload_hash = EXCLUDED.first_commit_payload_hash,
             first_committed_at_ms = EXCLUDED.first_committed_at_ms,
             second_commit_sender = EXCLUDED.second_commit_sender,
             second_commit_payload = EXCLUDED.second_commit_payload,
             second_commit_payload_hash = EXCLUDED.second_commit_payload_hash,
             second_committed_at_ms = EXCLUDED.second_committed_at_ms,
             aborted_at_ms = EXCLUDED.aborted_at_ms,
             abort_reason = EXCLUDED.abort_reason`,
          [
            slot.peerMin,
            slot.peerMax,
            BigInt(slot.sessionGeneration).toString(),
            JSON.stringify(slot.vaultIds ?? null),
            JSON.stringify(slot.deviceIds ?? null),
            slot.status,
            slot.winningProposalHash ?? null,
            slot.proposalCreatedAtMs !== null && slot.proposalCreatedAtMs !== undefined
              ? BigInt(slot.proposalCreatedAtMs).toString()
              : null,
            slot.expiresAtMs !== null && slot.expiresAtMs !== undefined
              ? BigInt(slot.expiresAtMs).toString()
              : null,
            slot.relayTimeSig ?? null,
            slot.firstCommitSender ?? null,
            slot.firstCommitPayload ?? null,
            slot.firstCommitPayloadHash ?? null,
            slot.firstCommittedAtMs !== null && slot.firstCommittedAtMs !== undefined
              ? BigInt(slot.firstCommittedAtMs).toString()
              : null,
            slot.secondCommitSender ?? null,
            slot.secondCommitPayload ?? null,
            slot.secondCommitPayloadHash ?? null,
            slot.secondCommittedAtMs !== null && slot.secondCommittedAtMs !== undefined
              ? BigInt(slot.secondCommittedAtMs).toString()
              : null,
            slot.abortedAtMs !== null && slot.abortedAtMs !== undefined
              ? BigInt(slot.abortedAtMs).toString()
              : null,
            slot.abortReason ?? null,
          ],
        );
      },
    };
  }

  async function inspectReplicationSlot(slotName) {
    let client;
    try {
      client = await pool.connect();
      const slotRes = await client.query(
        `SELECT slot_name, slot_type, temporary, active, failover, synced, wal_status, invalidation_reason,
                confirmed_flush_lsn::text AS confirmed_flush_lsn
         FROM pg_replication_slots
         WHERE slot_name = $1`,
        [slotName],
      );
      const syncSlotsRes = await client.query("SHOW sync_replication_slots");
      const standbySlotsRes = await client.query("SHOW synchronized_standby_slots");
      const sysRes = await client.query("SELECT system_identifier::text AS system_identifier FROM pg_control_system()");
      if (slotRes.rowCount === 0) return null;
      const row = slotRes.rows[0];
      return {
        slotName: row.slot_name,
        slotType: row.slot_type,
        temporary: Boolean(row.temporary),
        active: Boolean(row.active),
        failover: Boolean(row.failover),
        synced: Boolean(row.synced),
        walStatus: row.wal_status,
        invalidationReason: row.invalidation_reason ?? null,
        confirmedFlushLsn: row.confirmed_flush_lsn ? parsePgLsn(row.confirmed_flush_lsn) : 0n,
        syncReplicationSlots: String(syncSlotsRes.rows[0]?.sync_replication_slots ?? "").trim(),
        synchronizedStandbySlots: String(standbySlotsRes.rows[0]?.synchronized_standby_slots ?? "")
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        systemIdentifier: BigInt(sysRes.rows[0].system_identifier),
      };
    } catch (error) {
      throw translatePgError(error);
    } finally {
      client?.release();
    }
  }

  async function close() {
    await pool.end();
  }

  return {
    kind: "pg17",
    withTransaction,
    inspectReplicationSlot,
    close,
  };
}

function mapPgCasRow(row) {
  return {
    peerMin: Buffer.from(row.peer_min),
    peerMax: Buffer.from(row.peer_max),
    sessionGeneration: BigInt(row.session_generation),
    vaultIds: row.vault_ids ?? null,
    deviceIds: row.device_ids ?? null,
    status: row.status,
    winningProposalHash: row.winning_proposal_hash ? Buffer.from(row.winning_proposal_hash) : null,
    proposalCreatedAtMs: row.proposal_created_at_ms !== null ? BigInt(row.proposal_created_at_ms) : null,
    expiresAtMs: row.expires_at_ms !== null ? BigInt(row.expires_at_ms) : null,
    relayTimeSig: row.relay_time_sig ? Buffer.from(row.relay_time_sig) : null,
    firstCommitSender: row.first_commit_sender ? Buffer.from(row.first_commit_sender) : null,
    firstCommitPayload: row.first_commit_payload ? Buffer.from(row.first_commit_payload) : null,
    firstCommitPayloadHash: row.first_commit_payload_hash ? Buffer.from(row.first_commit_payload_hash) : null,
    firstCommittedAtMs: row.first_committed_at_ms !== null ? BigInt(row.first_committed_at_ms) : null,
    secondCommitSender: row.second_commit_sender ? Buffer.from(row.second_commit_sender) : null,
    secondCommitPayload: row.second_commit_payload ? Buffer.from(row.second_commit_payload) : null,
    secondCommitPayloadHash: row.second_commit_payload_hash ? Buffer.from(row.second_commit_payload_hash) : null,
    secondCommittedAtMs: row.second_committed_at_ms !== null ? BigInt(row.second_committed_at_ms) : null,
    abortedAtMs: row.aborted_at_ms !== null ? BigInt(row.aborted_at_ms) : null,
    abortReason: row.abort_reason ?? null,
  };
}

/**
 * Deterministic PostgreSQL 17 transactional harness with row-level FOR SHARE /
 * FOR UPDATE locking, wait-for-graph deadlock detection, atomic rollback,
 * WAL commit LSN + 64-bit xid8 generation, replication posture enforcement, and
 * optional atomic file durability for crash/restart tests.
 */
export function createPg17HarnessAdapter(options = {}) {
  const storagePath =
    typeof options.storagePath === "string" && options.storagePath.trim()
      ? options.storagePath.trim()
      : null;

  let systemIdentifier = BigInt(options.systemIdentifier ?? 7349182736451928374n);
  let nextXid8 = BigInt(options.initialXid8 ?? 0x1_0000_0100n);
  let nextLsn = BigInt(options.initialLsn ?? 0x10_0000_0000n);
  let currentTimelineId = BigInt(options.timelineId ?? 1n);

  const replication = {
    inRecovery: false,
    fenced: false,
    synchronousStandbyNames: "standby_1",
    synchronousCommitMode: "remote_apply",
    standbyHealthy: true,
    remoteApplyTimeout: false,
    ...options.replication,
  };

  let slotMeta = {
    slotName: options.slotName ?? "uqzera_tombstone_slot",
    slotType: "logical",
    temporary: false,
    active: true,
    failover: true,
    synced: true,
    walStatus: "reserved",
    invalidationReason: null,
    confirmedFlushLsn: 0n,
    syncReplicationSlots: "on",
    synchronizedStandbySlots: ["standby_1"],
    ...options.slotMeta,
  };

  // Committed state tables
  const state = {
    identities: new Map(), // hex -> { rootHash, tombstoned, tombstonedAt, activeEpoch }
    devices: new Map(), // `${rootHex}:${devHex}` -> { rootHash, deviceId, deviceEpoch, revoked }
    rekeyPackages: new Map(), // id -> { id, rootHash, targetDeviceId, targetEpoch, opaquePackage, ackedAt }
    tombstoneOutbox: new Map(), // rootHex -> { rootHash, systemIdentifier, tombstoneXid8, committedLsn, timelineId, timelineAncestry, consensusPublishedAt }
    envelopes: new Map(), // `${routeKey}:${id}` -> { routeKey, id, senderRootHash, recipientRootHash, opaquePayload, createdAtMs }
    casSlots: new Map(), // `${minHex}:${maxHex}:${gen}` -> slot object
    walStream: [], // committed logical decoding records
  };

  function persistToDisk() {
    if (!storagePath) return;
    mkdirSync(dirname(storagePath), { recursive: true });
    const payload = {
      systemIdentifier: systemIdentifier.toString(),
      nextXid8: nextXid8.toString(),
      nextLsn: nextLsn.toString(),
      currentTimelineId: currentTimelineId.toString(),
      confirmedFlushLsn: slotMeta.confirmedFlushLsn.toString(),
      identities: Array.from(state.identities.entries()).map(([k, v]) => [
        k,
        {
          rootHash: v.rootHash.toString("hex"),
          tombstoned: v.tombstoned,
          tombstonedAt: v.tombstonedAt,
          activeEpoch: v.activeEpoch.toString(),
        },
      ]),
      devices: Array.from(state.devices.entries()).map(([k, v]) => [
        k,
        {
          rootHash: v.rootHash.toString("hex"),
          deviceId: v.deviceId.toString("hex"),
          deviceEpoch: v.deviceEpoch.toString(),
          revoked: v.revoked,
        },
      ]),
      rekeyPackages: Array.from(state.rekeyPackages.entries()).map(([k, v]) => [
        k,
        {
          id: v.id,
          rootHash: v.rootHash.toString("hex"),
          targetDeviceId: v.targetDeviceId.toString("hex"),
          targetEpoch: v.targetEpoch.toString(),
          opaquePackage: v.opaquePackage.toString("base64"),
          ackedAt: v.ackedAt,
        },
      ]),
      tombstoneOutbox: Array.from(state.tombstoneOutbox.entries()).map(([k, v]) => [
        k,
        {
          rootHash: v.rootHash.toString("hex"),
          systemIdentifier: v.systemIdentifier.toString(),
          tombstoneXid8: v.tombstoneXid8.toString(),
          committedLsn: v.committedLsn !== null ? v.committedLsn.toString() : null,
          timelineId: v.timelineId !== null ? v.timelineId.toString() : null,
          timelineAncestry: v.timelineAncestry ?? null,
          consensusPublishedAt: v.consensusPublishedAt,
        },
      ]),
      envelopes: Array.from(state.envelopes.entries()).map(([k, v]) => [
        k,
        {
          routeKey: v.routeKey,
          id: v.id,
          senderRootHash: v.senderRootHash.toString("hex"),
          recipientRootHash: v.recipientRootHash.toString("hex"),
          opaquePayload: v.opaquePayload.toString("base64"),
          createdAtMs: v.createdAtMs.toString(),
        },
      ]),
      casSlots: Array.from(state.casSlots.entries()).map(([k, v]) => [k, serializeCasSlot(v)]),
      walStream: state.walStream.map((w) => ({
        type: w.type,
        xid8: w.xid8.toString(),
        commitLsn: w.commitLsn.toString(),
        timelineId: w.timelineId.toString(),
        systemIdentifier: w.systemIdentifier.toString(),
        outboxInserts: w.outboxInserts.map((ins) => ({
          rootHash: ins.rootHash.toString("hex"),
          systemIdentifier: ins.systemIdentifier.toString(),
          tombstoneXid8: ins.tombstoneXid8.toString(),
        })),
      })),
    };
    const tmp = `${storagePath}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`;
    try {
      writeFileSync(tmp, JSON.stringify(payload), { encoding: "utf8", mode: 0o600 });
      renameSync(tmp, storagePath);
    } catch (err) {
      try {
        unlinkSync(tmp);
      } catch {
        // Ignore temp unlink failure.
      }
      throw err;
    }
  }

  function loadFromDisk() {
    if (!storagePath) return;
    let raw;
    try {
      raw = readFileSync(storagePath, "utf8");
    } catch (err) {
      if (err && err.code === "ENOENT") return;
      throw err;
    }
    const parsed = JSON.parse(raw);
    systemIdentifier = BigInt(parsed.systemIdentifier);
    nextXid8 = BigInt(parsed.nextXid8);
    nextLsn = BigInt(parsed.nextLsn);
    currentTimelineId = BigInt(parsed.currentTimelineId);
    slotMeta.confirmedFlushLsn = BigInt(parsed.confirmedFlushLsn ?? "0");

    for (const [k, v] of parsed.identities ?? []) {
      state.identities.set(k, {
        rootHash: Buffer.from(v.rootHash, "hex"),
        tombstoned: Boolean(v.tombstoned),
        tombstonedAt: v.tombstonedAt ?? null,
        activeEpoch: BigInt(v.activeEpoch),
      });
    }
    for (const [k, v] of parsed.devices ?? []) {
      state.devices.set(k, {
        rootHash: Buffer.from(v.rootHash, "hex"),
        deviceId: Buffer.from(v.deviceId, "hex"),
        deviceEpoch: BigInt(v.deviceEpoch),
        revoked: Boolean(v.revoked),
      });
    }
    for (const [k, v] of parsed.rekeyPackages ?? []) {
      state.rekeyPackages.set(k, {
        id: v.id,
        rootHash: Buffer.from(v.rootHash, "hex"),
        targetDeviceId: Buffer.from(v.targetDeviceId, "hex"),
        targetEpoch: BigInt(v.targetEpoch),
        opaquePackage: Buffer.from(v.opaquePackage, "base64"),
        ackedAt: v.ackedAt ?? null,
      });
    }
    for (const [k, v] of parsed.tombstoneOutbox ?? []) {
      state.tombstoneOutbox.set(k, {
        rootHash: Buffer.from(v.rootHash, "hex"),
        systemIdentifier: BigInt(v.systemIdentifier),
        tombstoneXid8: BigInt(v.tombstoneXid8),
        committedLsn: v.committedLsn !== null ? BigInt(v.committedLsn) : null,
        timelineId: v.timelineId !== null ? BigInt(v.timelineId) : null,
        timelineAncestry: v.timelineAncestry ?? null,
        consensusPublishedAt: v.consensusPublishedAt ?? null,
      });
    }
    for (const [k, v] of parsed.envelopes ?? []) {
      state.envelopes.set(k, {
        routeKey: v.routeKey,
        id: v.id,
        senderRootHash: Buffer.from(v.senderRootHash, "hex"),
        recipientRootHash: Buffer.from(v.recipientRootHash, "hex"),
        opaquePayload: Buffer.from(v.opaquePayload, "base64"),
        createdAtMs: BigInt(v.createdAtMs),
      });
    }
    for (const [k, v] of parsed.casSlots ?? []) {
      state.casSlots.set(k, deserializeCasSlot(v));
    }
    for (const w of parsed.walStream ?? []) {
      state.walStream.push({
        type: w.type,
        xid8: BigInt(w.xid8),
        commitLsn: BigInt(w.commitLsn),
        timelineId: BigInt(w.timelineId),
        systemIdentifier: BigInt(w.systemIdentifier),
        outboxInserts: w.outboxInserts.map((ins) => ({
          rootHash: Buffer.from(ins.rootHash, "hex"),
          systemIdentifier: BigInt(ins.systemIdentifier),
          tombstoneXid8: BigInt(ins.tombstoneXid8),
        })),
      });
    }
  }

  loadFromDisk();

  // Row-level lock manager with wait-for-graph deadlock detection
  // lockTable: resourceKey -> { shared: Set<txId>, exclusive: txId | null, queue: Array<{ txId, mode, resolve, reject }> }
  const lockTable = new Map();
  const waitingOn = new Map(); // txId -> Set<holderTxId>
  let nextTxSeq = 1;

  function hasPath(startTx, targetTx, visited = new Set()) {
    if (startTx === targetTx) return true;
    if (visited.has(startTx)) return false;
    visited.add(startTx);
    const deps = waitingOn.get(startTx);
    if (!deps) return false;
    for (const next of deps) {
      if (hasPath(next, targetTx, visited)) return true;
    }
    return false;
  }

  function canGrantLock(entry, txId, mode) {
    if (entry.exclusive !== null) {
      return entry.exclusive === txId;
    }
    if (mode === "SHARE") {
      // Do not starve waiting UPDATE requests unless this tx already holds SHARE
      if (entry.shared.has(txId)) return true;
      return !entry.queue.some((w) => w.mode === "UPDATE");
    }
    // mode === "UPDATE"
    if (entry.shared.size === 0) return true;
    if (entry.shared.size === 1 && entry.shared.has(txId)) return true;
    return false;
  }

  function currentHolders(entry, excludingTxId) {
    const holders = new Set();
    if (entry.exclusive !== null && entry.exclusive !== excludingTxId) {
      holders.add(entry.exclusive);
    }
    for (const s of entry.shared) {
      if (s !== excludingTxId) holders.add(s);
    }
    for (const queued of entry.queue) {
      if (queued.txId !== excludingTxId) holders.add(queued.txId);
    }
    return holders;
  }

  async function acquireLock(txId, txLocks, resourceKey, mode) {
    let entry = lockTable.get(resourceKey);
    if (!entry) {
      entry = { shared: new Set(), exclusive: null, queue: [] };
      lockTable.set(resourceKey, entry);
    }
    if (canGrantLock(entry, txId, mode)) {
      if (mode === "UPDATE") {
        entry.shared.delete(txId);
        entry.exclusive = txId;
      } else if (entry.exclusive !== txId) {
        entry.shared.add(txId);
      }
      txLocks.add(resourceKey);
      // Yield a micro/macro turn so concurrent transactions genuinely interleave
      await new Promise((resolve) => setImmediate(resolve));
      return;
    }

    const blockers = currentHolders(entry, txId);
    for (const blocker of blockers) {
      if (hasPath(blocker, txId)) {
        const err = new Error(`deadlock detected while tx ${txId} waited on ${resourceKey}`);
        err.code = "40P01";
        throw err;
      }
    }
    waitingOn.set(txId, blockers);

    await new Promise((resolve, reject) => {
      entry.queue.push({ txId, mode, resolve, reject });
    });
    waitingOn.delete(txId);
    txLocks.add(resourceKey);
    await new Promise((resolve) => setImmediate(resolve));
  }

  function releaseAllLocks(txId, txLocks) {
    waitingOn.delete(txId);
    for (const resourceKey of txLocks) {
      const entry = lockTable.get(resourceKey);
      if (!entry) continue;
      entry.shared.delete(txId);
      if (entry.exclusive === txId) {
        entry.exclusive = null;
      }
      entry.queue = entry.queue.filter((w) => w.txId !== txId);

      // Wake eligible waiters in FIFO order
      let progressed = true;
      while (progressed && entry.queue.length > 0) {
        progressed = false;
        const head = entry.queue[0];
        const canWake =
          entry.exclusive === null &&
          (head.mode === "SHARE" ||
            entry.shared.size === 0 ||
            (entry.shared.size === 1 && entry.shared.has(head.txId)));
        if (canWake) {
          entry.queue.shift();
          if (head.mode === "UPDATE") {
            entry.shared.delete(head.txId);
            entry.exclusive = head.txId;
          } else {
            entry.shared.add(head.txId);
          }
          head.resolve();
          progressed = head.mode === "SHARE";
        }
      }
      if (entry.exclusive === null && entry.shared.size === 0 && entry.queue.length === 0) {
        lockTable.delete(resourceKey);
      }
    }
    txLocks.clear();
  }

  function assertReplicationHealthy() {
    if (replication.inRecovery || replication.fenced) {
      throw new ServiceUnavailableError("Primary is fenced or in recovery.");
    }
    if (!String(replication.synchronousStandbyNames ?? "").trim()) {
      throw new ServiceUnavailableError("synchronous_standby_names is empty; async fallback is prohibited.");
    }
    if (replication.synchronousCommitMode !== "remote_apply") {
      throw new ServiceUnavailableError("synchronous_commit must be remote_apply.");
    }
    if (!replication.standbyHealthy || replication.remoteApplyTimeout) {
      throw new ServiceUnavailableError("Synchronous standby unreachable or remote_apply timed out.");
    }
  }

  function validateCasConstraints(slot) {
    if (Buffer.compare(slot.peerMin, slot.peerMax) >= 0) {
      throw new Error("CHECK violation: relay_cas_peer_order_chk (peer_min < peer_max)");
    }
    if (slot.status === "COMMIT_LOCKED") {
      if (
        !slot.winningProposalHash ||
        !slot.firstCommitSender ||
        !slot.firstCommitPayload ||
        !slot.firstCommitPayloadHash ||
        slot.firstCommittedAtMs === null ||
        slot.firstCommittedAtMs === undefined
      ) {
        throw new Error("CHECK violation: relay_cas_commit_locked_evidence_chk");
      }
    }
    if (slot.status === "ABORTED") {
      if (
        slot.firstCommitSender ||
        slot.firstCommitPayload ||
        slot.firstCommitPayloadHash ||
        slot.secondCommitSender
      ) {
        throw new Error("CHECK violation: relay_cas_aborted_clean_chk");
      }
    }
    if (
      slot.firstCommitSender &&
      slot.secondCommitSender &&
      Buffer.compare(slot.firstCommitSender, slot.secondCommitSender) === 0
    ) {
      throw new Error("CHECK violation: relay_cas_distinct_commit_senders_chk");
    }
  }

  async function withTransaction(fn) {
    assertReplicationHealthy();
    const txId = nextTxSeq++;
    const txXid8 = nextXid8++;
    const txLocks = new Set();

    // Snapshot / write-set overlays for atomic commit & rollback
    const overlayIdentities = new Map();
    const overlayDevices = new Map();
    const overlayRekey = new Map();
    const overlayOutbox = new Map();
    const overlayEnvelopes = new Map();
    const overlayCasSlots = new Map();
    const walOutboxInserts = [];

    const readIdentity = (hex) =>
      overlayIdentities.has(hex) ? overlayIdentities.get(hex) : state.identities.get(hex) ?? null;
    const readOutbox = (hex) =>
      overlayOutbox.has(hex) ? overlayOutbox.get(hex) : state.tombstoneOutbox.get(hex) ?? null;
    const readCas = (key) =>
      overlayCasSlots.has(key) ? overlayCasSlots.get(key) : state.casSlots.get(key) ?? null;

    const tx = {
      async lockIdentityForShare(rootHash) {
        const buf = normalizeBytes32(rootHash, "rootHash");
        const hex = buf.toString("hex");
        await acquireLock(txId, txLocks, `identity:${hex}`, "SHARE");
        const row = readIdentity(hex);
        return row ? cloneIdentity(row) : null;
      },
      async lockIdentityForUpdate(rootHash) {
        const buf = normalizeBytes32(rootHash, "rootHash");
        const hex = buf.toString("hex");
        await acquireLock(txId, txLocks, `identity:${hex}`, "UPDATE");
        const row = readIdentity(hex);
        return row ? cloneIdentity(row) : null;
      },
      async upsertIdentity(rootHash, activeEpoch = 1n) {
        const buf = normalizeBytes32(rootHash, "rootHash");
        const hex = buf.toString("hex");
        await acquireLock(txId, txLocks, `identity:${hex}`, "UPDATE");
        const cur = readIdentity(hex);
        const epoch = BigInt(activeEpoch);
        overlayIdentities.set(hex, {
          rootHash: Buffer.from(buf),
          tombstoned: cur ? cur.tombstoned : false,
          tombstonedAt: cur ? cur.tombstonedAt : null,
          activeEpoch: cur && cur.activeEpoch > epoch ? cur.activeEpoch : epoch,
        });
      },
      async setIdentityEpoch(rootHash, activeEpoch) {
        const buf = normalizeBytes32(rootHash, "rootHash");
        const hex = buf.toString("hex");
        await acquireLock(txId, txLocks, `identity:${hex}`, "UPDATE");
        const cur = readIdentity(hex);
        if (!cur) throw new Error("Identity not found.");
        overlayIdentities.set(hex, {
          ...cloneIdentity(cur),
          activeEpoch: BigInt(activeEpoch),
        });
      },
      async upsertDevice(rootHash, deviceId, deviceEpoch, revoked = false) {
        const rBuf = normalizeBytes32(rootHash, "rootHash");
        const dBuf = normalizeBytes32(deviceId, "deviceId");
        const key = `${rBuf.toString("hex")}:${dBuf.toString("hex")}`;
        await acquireLock(txId, txLocks, `device:${key}`, "UPDATE");
        overlayDevices.set(key, {
          rootHash: Buffer.from(rBuf),
          deviceId: Buffer.from(dBuf),
          deviceEpoch: BigInt(deviceEpoch),
          revoked: Boolean(revoked),
        });
      },
      async getDevice(rootHash, deviceId) {
        const rBuf = normalizeBytes32(rootHash, "rootHash");
        const dBuf = normalizeBytes32(deviceId, "deviceId");
        const rHex = rBuf.toString("hex");
        const key = `${rHex}:${dBuf.toString("hex")}`;
        const dev = overlayDevices.has(key) ? overlayDevices.get(key) : state.devices.get(key);
        const idRow = readIdentity(rHex);
        if (!dev || !idRow) return null;
        return {
          deviceEpoch: dev.deviceEpoch,
          revoked: dev.revoked,
          activeEpoch: idRow.activeEpoch,
          tombstoned: idRow.tombstoned,
        };
      },
      async readControlSystemAndXid8() {
        return {
          systemIdentifier,
          tombstoneXid8: txXid8,
        };
      },
      async setIdentityTombstoned(rootHash) {
        const buf = normalizeBytes32(rootHash, "rootHash");
        const hex = buf.toString("hex");
        await acquireLock(txId, txLocks, `identity:${hex}`, "UPDATE");
        const cur = readIdentity(hex);
        if (!cur) throw new Error("Identity not found.");
        overlayIdentities.set(hex, {
          ...cloneIdentity(cur),
          tombstoned: true,
          tombstonedAt: cur.tombstonedAt ?? new Date().toISOString(),
        });
      },
      async lockTombstoneOutboxRow(rootHash) {
        const buf = normalizeBytes32(rootHash, "rootHash");
        const hex = buf.toString("hex");
        await acquireLock(txId, txLocks, `outbox:${hex}`, "UPDATE");
        const row = readOutbox(hex);
        return row ? cloneOutbox(row) : null;
      },
      async insertTombstoneOutboxRow({ rootHash, systemIdentifier: sysId, tombstoneXid8 }) {
        const buf = normalizeBytes32(rootHash, "rootHash");
        const hex = buf.toString("hex");
        await acquireLock(txId, txLocks, `outbox:${hex}`, "UPDATE");
        if (readOutbox(hex)) {
          const dupErr = new Error("duplicate key value violates unique constraint \"tombstone_outbox_pkey\"");
          dupErr.code = "23505";
          throw dupErr;
        }
        const entry = {
          rootHash: Buffer.from(buf),
          systemIdentifier: BigInt(sysId),
          tombstoneXid8: BigInt(tombstoneXid8),
          committedLsn: null,
          timelineId: null,
          timelineAncestry: null,
          consensusPublishedAt: null,
        };
        overlayOutbox.set(hex, entry);
        walOutboxInserts.push({
          rootHash: Buffer.from(buf),
          systemIdentifier: entry.systemIdentifier,
          tombstoneXid8: entry.tombstoneXid8,
        });
      },
      async markTombstoneOutboxPublished({ rootHash, tombstoneXid8, committedLsn, timelineId, timelineAncestry }) {
        const buf = normalizeBytes32(rootHash, "rootHash");
        const hex = buf.toString("hex");
        await acquireLock(txId, txLocks, `outbox:${hex}`, "UPDATE");
        const cur = readOutbox(hex);
        if (!cur || cur.tombstoneXid8 !== BigInt(tombstoneXid8)) return false;
        overlayOutbox.set(hex, {
          ...cloneOutbox(cur),
          committedLsn: BigInt(committedLsn),
          timelineId: BigInt(timelineId),
          timelineAncestry: timelineAncestry ?? [],
          consensusPublishedAt: cur.consensusPublishedAt ?? new Date().toISOString(),
        });
        return true;
      },
      async listTombstonedIdentities() {
        const merged = new Map(state.identities);
        for (const [k, v] of overlayIdentities) merged.set(k, v);
        return Array.from(merged.values())
          .filter((r) => r.tombstoned)
          .map((r) => Buffer.from(r.rootHash))
          .sort((a, b) => Buffer.compare(a, b));
      },
      async enqueueEnvelope({ routeKey, id, senderRootHash, recipientRootHash, opaquePayload, createdAtMs }) {
        const key = `${routeKey}:${id}`;
        await acquireLock(txId, txLocks, `env:${key}`, "UPDATE");
        if (!overlayEnvelopes.has(key) && !state.envelopes.has(key)) {
          overlayEnvelopes.set(key, {
            routeKey,
            id,
            senderRootHash: normalizeBytes32(senderRootHash, "senderRootHash"),
            recipientRootHash: normalizeBytes32(recipientRootHash, "recipientRootHash"),
            opaquePayload: Buffer.isBuffer(opaquePayload) ? Buffer.from(opaquePayload) : Buffer.from(opaquePayload),
            createdAtMs: BigInt(createdAtMs),
          });
        }
      },
      async enqueueRekeyPackage({ id, rootHash, targetDeviceId, targetEpoch, opaquePackage }) {
        await acquireLock(txId, txLocks, `rekey:${id}`, "UPDATE");
        overlayRekey.set(id, {
          id,
          rootHash: normalizeBytes32(rootHash, "rootHash"),
          targetDeviceId: normalizeBytes32(targetDeviceId, "targetDeviceId"),
          targetEpoch: BigInt(targetEpoch),
          opaquePackage: Buffer.isBuffer(opaquePackage) ? Buffer.from(opaquePackage) : Buffer.from(opaquePackage),
          ackedAt: null,
        });
      },
      async getPendingRekeyPackages(rootHash, deviceId) {
        const rHex = normalizeBytes32(rootHash, "rootHash").toString("hex");
        const dHex = normalizeBytes32(deviceId, "deviceId").toString("hex");
        const merged = new Map(state.rekeyPackages);
        for (const [k, v] of overlayRekey) merged.set(k, v);
        return Array.from(merged.values())
          .filter(
            (p) =>
              p.ackedAt === null &&
              p.rootHash.toString("hex") === rHex &&
              p.targetDeviceId.toString("hex") === dHex,
          )
          .sort((a, b) => (a.targetEpoch < b.targetEpoch ? -1 : a.targetEpoch > b.targetEpoch ? 1 : 0))
          .map((p) => ({
            id: p.id,
            targetEpoch: p.targetEpoch,
            opaquePackage: Buffer.from(p.opaquePackage),
          }));
      },
      async ackRekey({ rootHash, deviceId, ackedEpoch }) {
        const rBuf = normalizeBytes32(rootHash, "rootHash");
        const dBuf = normalizeBytes32(deviceId, "deviceId");
        const rHex = rBuf.toString("hex");
        const dHex = dBuf.toString("hex");
        const target = BigInt(ackedEpoch);
        const merged = new Map(state.rekeyPackages);
        for (const [k, v] of overlayRekey) merged.set(k, v);
        for (const [k, p] of merged) {
          if (
            p.ackedAt === null &&
            p.rootHash.toString("hex") === rHex &&
            p.targetDeviceId.toString("hex") === dHex &&
            p.targetEpoch <= target
          ) {
            overlayRekey.set(k, { ...p, ackedAt: new Date().toISOString() });
          }
        }
        const devKey = `${rHex}:${dHex}`;
        await acquireLock(txId, txLocks, `device:${devKey}`, "UPDATE");
        const curDev = overlayDevices.has(devKey) ? overlayDevices.get(devKey) : state.devices.get(devKey);
        if (curDev) {
          overlayDevices.set(devKey, {
            ...curDev,
            deviceEpoch: curDev.deviceEpoch > target ? curDev.deviceEpoch : target,
          });
        }
      },
      async lockCasSlotForUpdate(peerMin, peerMax, sessionGeneration) {
        const pMin = normalizeBytes32(peerMin, "peerMin");
        const pMax = normalizeBytes32(peerMax, "peerMax");
        const gen = BigInt(sessionGeneration);
        const key = `${pMin.toString("hex")}:${pMax.toString("hex")}:${gen.toString()}`;
        await acquireLock(txId, txLocks, `cas:${key}`, "UPDATE");
        const cur = readCas(key);
        return cur ? cloneCasSlot(cur) : null;
      },
      async saveCasSlot(slot, faultHook = null) {
        const pMin = normalizeBytes32(slot.peerMin, "peerMin");
        const pMax = normalizeBytes32(slot.peerMax, "peerMax");
        const gen = BigInt(slot.sessionGeneration);
        const key = `${pMin.toString("hex")}:${pMax.toString("hex")}:${gen.toString()}`;
        await acquireLock(txId, txLocks, `cas:${key}`, "UPDATE");

        // Stage partial status transition into overlay first so if faultHook throws,
        // transaction rollback proves neither status nor evidence leaks to committed state (T-63a).
        overlayCasSlots.set(key, {
          ...cloneCasSlot(slot),
          firstCommitPayload: null,
          firstCommitPayloadHash: null,
        });

        if (typeof faultHook === "function") {
          await faultHook("between_status_and_commit_payload");
        }

        const normalizedSlot = cloneCasSlot({
          ...slot,
          peerMin: pMin,
          peerMax: pMax,
          sessionGeneration: gen,
        });
        validateCasConstraints(normalizedSlot);
        overlayCasSlots.set(key, normalizedSlot);
      },
    };

    try {
      const result = await fn(tx);
      // Verify synchronous replication posture AGAIN at COMMIT boundary (remote_apply)
      assertReplicationHealthy();

      const commitLsn = nextLsn;
      nextLsn += 0x100n;

      for (const [k, v] of overlayIdentities) state.identities.set(k, v);
      for (const [k, v] of overlayDevices) state.devices.set(k, v);
      for (const [k, v] of overlayRekey) state.rekeyPackages.set(k, v);
      for (const [k, v] of overlayOutbox) state.tombstoneOutbox.set(k, v);
      for (const [k, v] of overlayEnvelopes) state.envelopes.set(k, v);
      for (const [k, v] of overlayCasSlots) state.casSlots.set(k, v);

      if (walOutboxInserts.length > 0) {
        state.walStream.push({
          type: "TRANSACTION_COMMIT",
          xid8: txXid8,
          commitLsn,
          timelineId: currentTimelineId,
          systemIdentifier,
          outboxInserts: walOutboxInserts,
        });
      }

      persistToDisk();
      return result;
    } finally {
      releaseAllLocks(txId, txLocks);
    }
  }

  async function inspectReplicationSlot(requestedSlotName) {
    assertReplicationHealthy();
    if (requestedSlotName && requestedSlotName !== slotMeta.slotName) {
      return null;
    }
    return {
      ...slotMeta,
      synchronizedStandbySlots: [...slotMeta.synchronizedStandbySlots],
      systemIdentifier,
    };
  }

  function readLogicalDecodingBatch({ includeAlreadyFlushed = false } = {}) {
    return state.walStream
      .filter((entry) => includeAlreadyFlushed || entry.commitLsn > slotMeta.confirmedFlushLsn)
      .map((entry) => ({
        xid8: entry.xid8,
        commitLsn: entry.commitLsn,
        timelineId: entry.timelineId,
        systemIdentifier: entry.systemIdentifier,
        outboxInserts: entry.outboxInserts.map((ins) => ({
          rootHash: Buffer.from(ins.rootHash),
          systemIdentifier: ins.systemIdentifier,
          tombstoneXid8: ins.tombstoneXid8,
        })),
      }));
  }

  function advanceLogicalSlotFlushLsn(confirmedFlushLsn) {
    const lsn = BigInt(confirmedFlushLsn);
    if (lsn > slotMeta.confirmedFlushLsn) {
      slotMeta.confirmedFlushLsn = lsn;
      persistToDisk();
    }
  }

  function injectRawWalRecord(walRecord) {
    state.walStream.push({
      type: "TRANSACTION_COMMIT",
      xid8: BigInt(walRecord.xid8),
      commitLsn: parsePgLsn(walRecord.commitLsn),
      timelineId: BigInt(walRecord.timelineId),
      systemIdentifier: BigInt(walRecord.systemIdentifier ?? systemIdentifier),
      outboxInserts: (walRecord.outboxInserts ?? []).map((ins) => ({
        rootHash: normalizeBytes32(ins.rootHash, "rootHash"),
        systemIdentifier: BigInt(ins.systemIdentifier ?? systemIdentifier),
        tombstoneXid8: BigInt(ins.tombstoneXid8 ?? walRecord.xid8),
      })),
    });
  }

  function setReplicationState(patch) {
    Object.assign(replication, patch);
  }

  function setSlotMeta(patch) {
    Object.assign(slotMeta, patch);
  }

  function setTimelineId(newTli, nextStartLsn = null) {
    currentTimelineId = BigInt(newTli);
    if (nextStartLsn !== null) {
      nextLsn = parsePgLsn(nextStartLsn);
    }
  }

  function getEnvelopesSnapshot() {
    return Array.from(state.envelopes.values()).map((e) => ({
      routeKey: e.routeKey,
      id: e.id,
      senderRootHash: Buffer.from(e.senderRootHash),
      recipientRootHash: Buffer.from(e.recipientRootHash),
      opaquePayload: Buffer.from(e.opaquePayload),
      createdAtMs: e.createdAtMs,
    }));
  }

  function corruptOutboxRowForTesting(rootHash, rawRow) {
    const buf = normalizeBytes32(rootHash, "rootHash");
    state.tombstoneOutbox.set(buf.toString("hex"), {
      rootHash: Buffer.from(buf),
      systemIdentifier: BigInt(rawRow.systemIdentifier ?? systemIdentifier),
      tombstoneXid8: BigInt(rawRow.tombstoneXid8),
      committedLsn: rawRow.committedLsn ?? null,
      timelineId: rawRow.timelineId ?? null,
      timelineAncestry: null,
      consensusPublishedAt: null,
    });
  }

  async function close() {}

  return {
    kind: "pg17-harness",
    withTransaction,
    inspectReplicationSlot,
    readLogicalDecodingBatch,
    advanceLogicalSlotFlushLsn,
    injectRawWalRecord,
    setReplicationState,
    setSlotMeta,
    setTimelineId,
    getEnvelopesSnapshot,
    corruptOutboxRowForTesting,
    close,
  };
}

function cloneIdentity(row) {
  return {
    rootHash: Buffer.from(row.rootHash),
    tombstoned: Boolean(row.tombstoned),
    tombstonedAt: row.tombstonedAt ?? null,
    activeEpoch: BigInt(row.activeEpoch),
  };
}

function cloneOutbox(row) {
  return {
    rootHash: Buffer.from(row.rootHash),
    systemIdentifier: BigInt(row.systemIdentifier),
    tombstoneXid8: BigInt(row.tombstoneXid8),
    committedLsn: row.committedLsn !== null && row.committedLsn !== undefined ? BigInt(row.committedLsn) : null,
    timelineId: row.timelineId !== null && row.timelineId !== undefined ? BigInt(row.timelineId) : null,
    timelineAncestry: row.timelineAncestry ? [...row.timelineAncestry] : null,
    consensusPublishedAt: row.consensusPublishedAt ?? null,
  };
}

function cloneCasSlot(slot) {
  return {
    peerMin: Buffer.from(slot.peerMin),
    peerMax: Buffer.from(slot.peerMax),
    sessionGeneration: BigInt(slot.sessionGeneration),
    vaultIds: slot.vaultIds ? structuredClone(slot.vaultIds) : null,
    deviceIds: slot.deviceIds ? structuredClone(slot.deviceIds) : null,
    status: slot.status,
    winningProposalHash: slot.winningProposalHash ? Buffer.from(slot.winningProposalHash) : null,
    proposalCreatedAtMs:
      slot.proposalCreatedAtMs !== null && slot.proposalCreatedAtMs !== undefined
        ? BigInt(slot.proposalCreatedAtMs)
        : null,
    expiresAtMs:
      slot.expiresAtMs !== null && slot.expiresAtMs !== undefined ? BigInt(slot.expiresAtMs) : null,
    relayTimeSig: slot.relayTimeSig ? Buffer.from(slot.relayTimeSig) : null,
    firstCommitSender: slot.firstCommitSender ? Buffer.from(slot.firstCommitSender) : null,
    firstCommitPayload: slot.firstCommitPayload ? Buffer.from(slot.firstCommitPayload) : null,
    firstCommitPayloadHash: slot.firstCommitPayloadHash ? Buffer.from(slot.firstCommitPayloadHash) : null,
    firstCommittedAtMs:
      slot.firstCommittedAtMs !== null && slot.firstCommittedAtMs !== undefined
        ? BigInt(slot.firstCommittedAtMs)
        : null,
    secondCommitSender: slot.secondCommitSender ? Buffer.from(slot.secondCommitSender) : null,
    secondCommitPayload: slot.secondCommitPayload ? Buffer.from(slot.secondCommitPayload) : null,
    secondCommitPayloadHash: slot.secondCommitPayloadHash
      ? Buffer.from(slot.secondCommitPayloadHash)
      : null,
    secondCommittedAtMs:
      slot.secondCommittedAtMs !== null && slot.secondCommittedAtMs !== undefined
        ? BigInt(slot.secondCommittedAtMs)
        : null,
    abortedAtMs:
      slot.abortedAtMs !== null && slot.abortedAtMs !== undefined ? BigInt(slot.abortedAtMs) : null,
    abortReason: slot.abortReason ?? null,
  };
}

function serializeCasSlot(slot) {
  return {
    peerMin: slot.peerMin.toString("hex"),
    peerMax: slot.peerMax.toString("hex"),
    sessionGeneration: slot.sessionGeneration.toString(),
    vaultIds: slot.vaultIds,
    deviceIds: slot.deviceIds,
    status: slot.status,
    winningProposalHash: slot.winningProposalHash ? slot.winningProposalHash.toString("hex") : null,
    proposalCreatedAtMs: slot.proposalCreatedAtMs !== null ? slot.proposalCreatedAtMs.toString() : null,
    expiresAtMs: slot.expiresAtMs !== null ? slot.expiresAtMs.toString() : null,
    relayTimeSig: slot.relayTimeSig ? slot.relayTimeSig.toString("base64") : null,
    firstCommitSender: slot.firstCommitSender ? slot.firstCommitSender.toString("hex") : null,
    firstCommitPayload: slot.firstCommitPayload ? slot.firstCommitPayload.toString("base64") : null,
    firstCommitPayloadHash: slot.firstCommitPayloadHash ? slot.firstCommitPayloadHash.toString("hex") : null,
    firstCommittedAtMs: slot.firstCommittedAtMs !== null ? slot.firstCommittedAtMs.toString() : null,
    secondCommitSender: slot.secondCommitSender ? slot.secondCommitSender.toString("hex") : null,
    secondCommitPayload: slot.secondCommitPayload ? slot.secondCommitPayload.toString("base64") : null,
    secondCommitPayloadHash: slot.secondCommitPayloadHash ? slot.secondCommitPayloadHash.toString("hex") : null,
    secondCommittedAtMs: slot.secondCommittedAtMs !== null ? slot.secondCommittedAtMs.toString() : null,
    abortedAtMs: slot.abortedAtMs !== null ? slot.abortedAtMs.toString() : null,
    abortReason: slot.abortReason,
  };
}

function deserializeCasSlot(raw) {
  return {
    peerMin: Buffer.from(raw.peerMin, "hex"),
    peerMax: Buffer.from(raw.peerMax, "hex"),
    sessionGeneration: BigInt(raw.sessionGeneration),
    vaultIds: raw.vaultIds ?? null,
    deviceIds: raw.deviceIds ?? null,
    status: raw.status,
    winningProposalHash: raw.winningProposalHash ? Buffer.from(raw.winningProposalHash, "hex") : null,
    proposalCreatedAtMs: raw.proposalCreatedAtMs !== null ? BigInt(raw.proposalCreatedAtMs) : null,
    expiresAtMs: raw.expiresAtMs !== null ? BigInt(raw.expiresAtMs) : null,
    relayTimeSig: raw.relayTimeSig ? Buffer.from(raw.relayTimeSig, "base64") : null,
    firstCommitSender: raw.firstCommitSender ? Buffer.from(raw.firstCommitSender, "hex") : null,
    firstCommitPayload: raw.firstCommitPayload ? Buffer.from(raw.firstCommitPayload, "base64") : null,
    firstCommitPayloadHash: raw.firstCommitPayloadHash ? Buffer.from(raw.firstCommitPayloadHash, "hex") : null,
    firstCommittedAtMs: raw.firstCommittedAtMs !== null ? BigInt(raw.firstCommittedAtMs) : null,
    secondCommitSender: raw.secondCommitSender ? Buffer.from(raw.secondCommitSender, "hex") : null,
    secondCommitPayload: raw.secondCommitPayload ? Buffer.from(raw.secondCommitPayload, "base64") : null,
    secondCommitPayloadHash: raw.secondCommitPayloadHash ? Buffer.from(raw.secondCommitPayloadHash, "hex") : null,
    secondCommittedAtMs: raw.secondCommittedAtMs !== null ? BigInt(raw.secondCommittedAtMs) : null,
    abortedAtMs: raw.abortedAtMs !== null ? BigInt(raw.abortedAtMs) : null,
    abortReason: raw.abortReason ?? null,
  };
}
