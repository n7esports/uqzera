import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { RelayProtocolError, ServiceUnavailableError } from "./errors.js";
import { formatPgLsn, normalizeBytes32, parsePgLsn } from "./pgAdapter.js";

/**
 * Parses a PostgreSQL timeline `.history` file (`<parent_tli>\t<switchpoint_lsn>\t<reason>`)
 * together with the active tip timeline ID into half-open segments `[startLsn, switchLsn)`.
 */
export function parsePgTimelineHistory(historyText, activeTimelineId) {
  const activeTli = BigInt(activeTimelineId);
  const lines = String(historyText ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"));

  if (lines.length === 0) {
    return [{ timelineId: activeTli, startLsn: 0n, switchLsn: null }];
  }

  const switches = lines.map((line) => {
    const parts = line.split(/\s+/);
    if (parts.length < 2) {
      throw new Error(`Malformed PostgreSQL timeline history line: ${line}`);
    }
    return {
      parentTli: BigInt(parts[0]),
      switchLsn: parsePgLsn(parts[1]),
    };
  });

  const segments = [];
  let cursorStart = 0n;
  for (let i = 0; i < switches.length; i += 1) {
    const sw = switches[i];
    segments.push({
      timelineId: sw.parentTli,
      startLsn: cursorStart,
      switchLsn: sw.switchLsn,
    });
    cursorStart = sw.switchLsn;
  }
  segments.push({
    timelineId: activeTli,
    startLsn: cursorStart,
    switchLsn: null,
  });

  validateTimelineHistoryChain(segments);
  return segments;
}

/**
 * Validates that a timeline history array forms a contiguous, strictly advancing
 * chain of half-open intervals `[startLsn, switchLsn)`.
 */
export function validateTimelineHistoryChain(timelineHistory) {
  if (!Array.isArray(timelineHistory) || timelineHistory.length === 0) {
    throw new ServiceUnavailableError("Timeline history chain must be non-empty.");
  }

  const normalized = timelineHistory.map((seg) => ({
    timelineId: BigInt(seg.timelineId),
    startLsn: parsePgLsn(seg.startLsn),
    switchLsn: seg.switchLsn === null || seg.switchLsn === undefined ? null : parsePgLsn(seg.switchLsn),
  }));

  for (let i = 0; i < normalized.length; i += 1) {
    const cur = normalized[i];
    const isLast = i === normalized.length - 1;
    if (cur.timelineId <= 0n) {
      throw new ServiceUnavailableError("Timeline ID must be positive.");
    }
    if (!isLast) {
      if (cur.switchLsn === null) {
        throw new ServiceUnavailableError("Non-terminal timeline segment must specify switchLsn.");
      }
      if (cur.startLsn > cur.switchLsn) {
        throw new ServiceUnavailableError("Timeline segment startLsn cannot exceed switchLsn.");
      }
      const next = normalized[i + 1];
      if (next.timelineId <= cur.timelineId) {
        throw new ServiceUnavailableError("Timeline IDs in ancestry must strictly increase.");
      }
      if (next.startLsn !== cur.switchLsn) {
        throw new ServiceUnavailableError("Child timeline startLsn must equal parent switchLsn.");
      }
    } else if (cur.switchLsn !== null) {
      throw new ServiceUnavailableError("Active tip timeline segment must have switchLsn = null.");
    }
  }

  return normalized;
}

/**
 * Enforces the C-27 half-open timeline interval rule `[L_start, L_switch)`:
 * - `commit_lsn === switchpoint_lsn` does NOT belong to the parent timeline;
 *   it belongs strictly to the child timeline (`startLsn === switchpoint_lsn`).
 * - Any commit from a divergent timeline (or an ancestor timeline at/past its
 *   switchpoint, even with higher numerical LSN) is rejected fail-closed.
 */
export function assertCommitInTimelineAncestry(timelineHistory, recordTimelineId, recordCommitLsn) {
  const chain = validateTimelineHistoryChain(timelineHistory);
  const tli = BigInt(recordTimelineId);
  const lsn = parsePgLsn(recordCommitLsn);

  const segment = chain.find((seg) => seg.timelineId === tli);
  if (!segment) {
    throw new RelayProtocolError(
      409,
      "DIVERGENT_WAL_TIMELINE",
      `WAL record timeline ${tli.toString()} is not in active timeline ancestry.`,
    );
  }

  // Half-open interval check: startLsn <= lsn < switchLsn (when switchLsn !== null)
  const afterStart = lsn >= segment.startLsn;
  const beforeSwitch = segment.switchLsn === null || lsn < segment.switchLsn;
  if (!afterStart || !beforeSwitch) {
    throw new RelayProtocolError(
      409,
      "TIMELINE_LSN_OUT_OF_BOUNDS",
      `Commit LSN ${formatPgLsn(lsn)} falls outside half-open interval [${formatPgLsn(segment.startLsn)}, ${segment.switchLsn !== null ? formatPgLsn(segment.switchLsn) : "inf"}) for timeline ${tli.toString()}.`,
    );
  }

  return {
    timelineId: tli,
    committedLsn: lsn,
    timelineAncestry: chain.map((seg) => ({
      timelineId: seg.timelineId.toString(),
      startLsn: formatPgLsn(seg.startLsn),
      switchLsn: seg.switchLsn !== null ? formatPgLsn(seg.switchLsn) : null,
    })),
  };
}

/**
 * Linearizable, idempotent consensus CAS store keyed by `(rootHashHex, tombstoneXid8)`.
 * Supports optional file persistence across process/harness restarts (T-57).
 */
export function createConsensusTombstoneStore(options = {}) {
  const storagePath =
    typeof options.storagePath === "string" && options.storagePath.trim()
      ? options.storagePath.trim()
      : null;

  const entries = new Map(); // `${rootHashHex}:${tombstoneXid8}` -> record

  function persist() {
    if (!storagePath) return;
    mkdirSync(dirname(storagePath), { recursive: true });
    const raw = JSON.stringify({
      version: 1,
      entries: Array.from(entries.entries()),
    });
    const tmp = `${storagePath}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`;
    try {
      writeFileSync(tmp, raw, { encoding: "utf8", mode: 0o600 });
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

  function load() {
    if (!storagePath) return;
    try {
      const raw = readFileSync(storagePath, "utf8");
      const parsed = JSON.parse(raw);
      for (const [k, v] of parsed.entries ?? []) {
        entries.set(k, v);
      }
    } catch (err) {
      if (err && err.code === "ENOENT") return;
      throw err;
    }
  }

  load();

  async function compareAndSwapTombstone({
    systemIdentifier,
    timelineId,
    timelineAncestry,
    committedLsn,
    tombstoneXid8,
    rootHash,
  }) {
    const rootHex = normalizeBytes32(rootHash, "rootHash").toString("hex");
    const xidStr = BigInt(tombstoneXid8).toString();
    const sysStr = BigInt(systemIdentifier).toString();
    const tliStr = BigInt(timelineId).toString();
    const lsnStr = formatPgLsn(parsePgLsn(committedLsn));

    const key = `${rootHex}:${xidStr}`;
    const candidate = {
      systemIdentifier: sysStr,
      timelineId: tliStr,
      timelineAncestry: structuredClone(timelineAncestry ?? []),
      committedLsn: lsnStr,
      tombstoneXid8: xidStr,
      rootHash: rootHex,
    };

    const existing = entries.get(key);
    if (existing) {
      const identical =
        existing.systemIdentifier === candidate.systemIdentifier &&
        existing.timelineId === candidate.timelineId &&
        existing.committedLsn === candidate.committedLsn &&
        existing.tombstoneXid8 === candidate.tombstoneXid8 &&
        existing.rootHash === candidate.rootHash;
      if (!identical) {
        throw new RelayProtocolError(
          409,
          "CONSENSUS_EQUIVOCATION_CONFLICT",
          "Conflicting consensus tombstone payload for identical (rootHash, tombstoneXid8).",
        );
      }
      return {
        applied: false,
        idempotentDuplicate: true,
        record: structuredClone(existing),
      };
    }

    entries.set(key, candidate);
    persist();
    return {
      applied: true,
      idempotentDuplicate: false,
      record: structuredClone(candidate),
    };
  }

  function getRecord(rootHash, tombstoneXid8) {
    const rootHex = normalizeBytes32(rootHash, "rootHash").toString("hex");
    const xidStr = BigInt(tombstoneXid8).toString();
    const found = entries.get(`${rootHex}:${xidStr}`);
    return found ? structuredClone(found) : null;
  }

  function listRecords() {
    return Array.from(entries.values()).map((v) => structuredClone(v));
  }

  return {
    compareAndSwapTombstone,
    getRecord,
    listRecords,
  };
}

/**
 * C-27 Stage 2 Failover-Synced Logical-Decoding Consumer & Promotion Gate.
 */
export function createTombstoneOutboxConsumer({
  adapter,
  consensusStore,
  slotName = "uqzera_tombstone_slot",
  expectedSystemIdentifier = null,
  timelineHistory = [{ timelineId: 1n, startLsn: 0n, switchLsn: null }],
}) {
  if (!adapter || !consensusStore) {
    throw new Error("createTombstoneOutboxConsumer requires adapter and consensusStore.");
  }

  let activeTimelineHistory = validateTimelineHistoryChain(timelineHistory);

  function setTimelineHistory(nextHistory) {
    activeTimelineHistory = validateTimelineHistoryChain(nextHistory);
  }

  /**
   * Promotion & Failover Slot Gate:
   * Verifies `failover = true`, `synced = true` (when promoted), `temporary = false`,
   * `invalidation_reason IS NULL`, `sync_replication_slots = on`, non-empty
   * `synchronized_standby_slots`, valid retained WAL state, and contiguous timeline ancestry.
   */
  async function verifyPromotionAndSlotGate({ isPromotedStandby = false } = {}) {
    const slot = await adapter.inspectReplicationSlot(slotName);
    if (!slot) {
      throw new ServiceUnavailableError(`Logical replication slot '${slotName}' does not exist.`);
    }
    if (slot.slotType !== "logical") {
      throw new ServiceUnavailableError(`Replication slot '${slotName}' must be logical.`);
    }
    if (slot.failover !== true) {
      throw new ServiceUnavailableError(`Replication slot '${slotName}' must have failover = true.`);
    }
    if (slot.temporary !== false) {
      throw new ServiceUnavailableError(`Replication slot '${slotName}' must not be temporary.`);
    }
    if (slot.invalidationReason !== null) {
      throw new ServiceUnavailableError(
        `Replication slot '${slotName}' is invalidated: ${slot.invalidationReason}.`,
      );
    }
    if (slot.walStatus !== "reserved" && slot.walStatus !== "extended") {
      throw new ServiceUnavailableError(
        `Replication slot '${slotName}' WAL is not retained (wal_status=${slot.walStatus}).`,
      );
    }
    if (slot.syncReplicationSlots !== "on") {
      throw new ServiceUnavailableError("sync_replication_slots must be 'on'.");
    }
    if (!Array.isArray(slot.synchronizedStandbySlots) || slot.synchronizedStandbySlots.length === 0) {
      throw new ServiceUnavailableError("synchronized_standby_slots must list physical standby slot(s).");
    }
    if (isPromotedStandby && slot.synced !== true) {
      throw new ServiceUnavailableError("Promoted standby logical slot does not have synced = true.");
    }
    if (
      expectedSystemIdentifier !== null &&
      BigInt(slot.systemIdentifier) !== BigInt(expectedSystemIdentifier)
    ) {
      throw new ServiceUnavailableError("Cluster system_identifier mismatch on promotion gate.");
    }
    validateTimelineHistoryChain(activeTimelineHistory);
    return slot;
  }

  /**
   * Processes a batch of logical-decoding WAL commit records:
   * 1. Verifies failover slot & timeline ancestry gate.
   * 2. Correlates outbox inserts strictly by full 64-bit `xid8` (BigInt) to the
   *    exact `COMMIT` record's `commit_lsn`.
   * 3. Validates `[L_start, L_switch)` half-open timeline interval.
   * 4. Executes idempotent consensus CAS keyed by `(rootHash, tombstoneXid8)`.
   * 5. Marks `tombstone_outbox` row published and advances `confirmed_flush_lsn`.
   */
  async function consumeWalBatch(walBatch = null, { faultHooks = null, replayAlreadyFlushed = false } = {}) {
    const slot = await verifyPromotionAndSlotGate();
    const records =
      walBatch ??
      (typeof adapter.readLogicalDecodingBatch === "function"
        ? adapter.readLogicalDecodingBatch({ includeAlreadyFlushed: replayAlreadyFlushed })
        : []);

    const published = [];

    for (const commitRecord of records) {
      const commitXid8 = BigInt(commitRecord.xid8);
      if (commitXid8 <= 0n || commitXid8 > 0xffffffffffffffffn) {
        throw new RelayProtocolError(400, "INVALID_XID8", "Invalid 64-bit xid8 on WAL COMMIT record.");
      }
      const commitSysId = BigInt(commitRecord.systemIdentifier ?? slot.systemIdentifier);
      if (commitSysId !== BigInt(slot.systemIdentifier)) {
        throw new ServiceUnavailableError("WAL record system_identifier disagrees with pg_control_system().");
      }

      const timelineProof = assertCommitInTimelineAncestry(
        activeTimelineHistory,
        commitRecord.timelineId,
        commitRecord.commitLsn,
      );

      for (const outboxInsert of commitRecord.outboxInserts ?? []) {
        const rowXid8 = BigInt(outboxInsert.tombstoneXid8);
        // Full 64-bit xid8 correlation check (never truncated 32-bit modulo comparison)
        if (rowXid8 !== commitXid8) {
          throw new RelayProtocolError(
            409,
            "XID8_CORRELATION_MISMATCH",
            `Outbox tombstone_xid8 (${rowXid8.toString()}) does not match WAL COMMIT xid8 (${commitXid8.toString()}).`,
          );
        }
        if (BigInt(outboxInsert.systemIdentifier) !== commitSysId) {
          throw new RelayProtocolError(
            409,
            "SYSTEM_IDENTIFIER_MISMATCH",
            "Outbox system_identifier does not match cluster system_identifier.",
          );
        }

        if (typeof faultHooks?.afterLogicalDecode === "function") {
          await faultHooks.afterLogicalDecode({
            rootHash: outboxInsert.rootHash,
            tombstoneXid8: rowXid8,
            committedLsn: timelineProof.committedLsn,
          });
        }

        const casOutcome = await consensusStore.compareAndSwapTombstone({
          systemIdentifier: commitSysId,
          timelineId: timelineProof.timelineId,
          timelineAncestry: timelineProof.timelineAncestry,
          committedLsn: timelineProof.committedLsn,
          tombstoneXid8: rowXid8,
          rootHash: outboxInsert.rootHash,
        });

        if (typeof faultHooks?.afterConsensusCasBeforeOutboxAck === "function") {
          await faultHooks.afterConsensusCasBeforeOutboxAck({
            rootHash: outboxInsert.rootHash,
            tombstoneXid8: rowXid8,
            casOutcome,
          });
        }

        await adapter.withTransaction(async (tx) => {
          await tx.markTombstoneOutboxPublished({
            rootHash: outboxInsert.rootHash,
            tombstoneXid8: rowXid8,
            committedLsn: timelineProof.committedLsn,
            timelineId: timelineProof.timelineId,
            timelineAncestry: timelineProof.timelineAncestry,
          });
        });

        published.push(casOutcome);
      }

      if (typeof adapter.advanceLogicalSlotFlushLsn === "function") {
        adapter.advanceLogicalSlotFlushLsn(timelineProof.committedLsn);
      }
    }

    return published;
  }

  return {
    verifyPromotionAndSlotGate,
    setTimelineHistory,
    consumeWalBatch,
  };
}
