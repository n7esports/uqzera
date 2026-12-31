import {
  IdentityTombstonedError,
  RelayProtocolError,
  ServiceUnavailableError,
  StaleDeviceScopeError,
  TombstoneIntegrityConflictError,
} from "./errors.js";
import { normalizeBytes32, sortUniqueRootHashes } from "./pgAdapter.js";

const STALE_DEVICE_ALLOWED_ROUTES = new Set([
  "GET /rekey/pending",
  "GET /checkpoint/latest",
  "POST /rekey/ack",
]);

/**
 * C-24 & C-27 Stage 1 Relay Tombstone Authority:
 * - Enforces 503 SERVICE_UNAVAILABLE startup gate until authoritative tombstones load.
 * - Enforces stale-device 3-endpoint scoping.
 * - Acquires deterministic ascending raw-byte rootHash FOR SHARE locks inside a
 *   single remote_apply transaction for multi-identity operations.
 * - Executes Stage 1 atomic DELETE_IDENTITY (FOR UPDATE + tombstoned = TRUE +
 *   tombstone_outbox insert sourced from pg_control_system() & pg_current_xact_id())
 *   with strict fail-closed conflict checking.
 */
export function createTombstoneAuthority({
  adapter,
  onCriticalIncident = () => {},
  autoReady = false,
} = {}) {
  if (!adapter) {
    throw new Error("createTombstoneAuthority requires a database adapter.");
  }

  let status = autoReady ? "READY" : "BOOTING"; // "BOOTING" | "READY" | "FENCED"
  const cachedTombstones = new Set(); // hex strings for fast pre-screening diagnostics
  const incidents = [];
  let checkpointSeq = 1n;

  function assertReady() {
    if (status !== "READY") {
      throw new ServiceUnavailableError(
        status === "BOOTING"
          ? "Relay tombstone authority is still booting; refusing requests."
          : "Relay tombstone authority is fenced due to replication or integrity incident.",
        { authorityStatus: status },
      );
    }
  }

  async function initialize() {
    status = "BOOTING";
    const tombstonedList = await adapter.withTransaction(async (tx) => {
      return tx.listTombstonedIdentities();
    });
    cachedTombstones.clear();
    for (const rootBuf of tombstonedList) {
      cachedTombstones.add(rootBuf.toString("hex"));
    }
    status = "READY";
    return {
      status,
      loadedTombstones: cachedTombstones.size,
    };
  }

  function setStartupGateReady(isReady) {
    status = isReady ? "READY" : "BOOTING";
  }

  function fenceAuthority(reason, details = {}) {
    status = "FENCED";
    const incident = {
      reason,
      time: new Date().toISOString(),
      ...details,
    };
    incidents.push(incident);
    onCriticalIncident(incident);
  }

  /**
   * Acquires FOR SHARE locks in strict ascending raw byte order across all
   * distinct participating rootHashes, verifies every locked identity exists
   * (or auto-registers only when allowUnregistered is explicitly false/true)
   * and has tombstoned = FALSE, and runs `work(tx, lockedRows)` inside the
   * exact same transaction.
   */
  async function withSharedIdentityLocks(rootHashes, work, options = {}) {
    assertReady();
    if (!Array.isArray(rootHashes) || rootHashes.length === 0) {
      throw new RelayProtocolError(400, "MISSING_IDENTITIES", "At least one rootHash is required.");
    }
    const sorted = sortUniqueRootHashes(rootHashes);
    const requireExisting = options.requireExisting !== false;

    return adapter.withTransaction(async (tx) => {
      const locked = [];
      for (const rootBuf of sorted) {
        const row = await tx.lockIdentityForShare(rootBuf);
        if (!row) {
          if (requireExisting) {
            throw new RelayProtocolError(
              404,
              "IDENTITY_NOT_REGISTERED",
              "Participating identity is not registered.",
            );
          }
          continue;
        }
        if (row.tombstoned) {
          throw new IdentityTombstonedError();
        }
        locked.push(row);
      }
      return work(tx, locked, sorted);
    });
  }

  async function registerIdentity({ rootHash, activeEpoch = 1n, devices = [] }) {
    assertReady();
    const rootBuf = normalizeBytes32(rootHash, "rootHash");
    return adapter.withTransaction(async (tx) => {
      const existing = await tx.lockIdentityForUpdate(rootBuf);
      if (existing?.tombstoned) {
        throw new IdentityTombstonedError();
      }
      await tx.upsertIdentity(rootBuf, BigInt(activeEpoch));
      for (const dev of devices) {
        await tx.upsertDevice(
          rootBuf,
          normalizeBytes32(dev.deviceId, "deviceId"),
          BigInt(dev.deviceEpoch ?? activeEpoch),
          Boolean(dev.revoked),
        );
      }
      return {
        rootHash: rootBuf.toString("hex"),
        activeEpoch: BigInt(activeEpoch).toString(),
      };
    });
  }

  /**
   * Enforces stale-device scoping (T-32):
   * If deviceEpoch < identity.activeEpoch (or caller explicitly marks device stale),
   * ONLY `GET /rekey/pending`, `GET /checkpoint/latest`, and `POST /rekey/ack`
   * are permitted. All other routes and WebSocket actions fail with 403.
   */
  async function assertDeviceAccess({ rootHash, deviceId, claimedDeviceEpoch, method, pathname }) {
    assertReady();
    const routeKey = `${String(method ?? "").toUpperCase()} ${String(pathname ?? "").split("?")[0]}`;
    const rBuf = normalizeBytes32(rootHash, "rootHash");
    const dBuf = normalizeBytes32(deviceId, "deviceId");

    const deviceInfo = await adapter.withTransaction(async (tx) => {
      const locked = await tx.lockIdentityForShare(rBuf);
      if (!locked) {
        throw new RelayProtocolError(404, "IDENTITY_NOT_REGISTERED", "Identity is not registered.");
      }
      if (locked.tombstoned) {
        throw new IdentityTombstonedError();
      }
      return tx.getDevice(rBuf, dBuf);
    });

    if (!deviceInfo) {
      throw new RelayProtocolError(403, "UNKNOWN_DEVICE", "Device is not registered for identity.");
    }
    if (deviceInfo.revoked) {
      throw new RelayProtocolError(403, "DEVICE_REVOKED", "Device has been revoked.");
    }

    const effectiveDeviceEpoch =
      claimedDeviceEpoch !== undefined && claimedDeviceEpoch !== null
        ? BigInt(claimedDeviceEpoch) < deviceInfo.deviceEpoch
          ? BigInt(claimedDeviceEpoch)
          : deviceInfo.deviceEpoch
        : deviceInfo.deviceEpoch;

    const isStale = effectiveDeviceEpoch < deviceInfo.activeEpoch;
    if (isStale && !STALE_DEVICE_ALLOWED_ROUTES.has(routeKey)) {
      throw new StaleDeviceScopeError();
    }
    return {
      isStale,
      deviceEpoch: effectiveDeviceEpoch,
      activeEpoch: deviceInfo.activeEpoch,
    };
  }

  /**
   * C-27 Stage 1 Atomic DELETE_IDENTITY:
   * - Acquires FOR UPDATE on target identity root_hash.
   * - Sources system_identifier from pg_control_system() and 64-bit tombstone_xid8
   *   from pg_current_xact_id().
   * - Never silently executes DO NOTHING on outbox conflict: verifies exact match
   *   against expected original operation or fails closed and raises a critical
   *   integrity incident.
   */
  async function deleteIdentity({
    rootHash,
    expectedOriginalOperation = null,
    faultHooks = null,
  }) {
    assertReady();
    const rootBuf = normalizeBytes32(rootHash, "rootHash");
    const rootHex = rootBuf.toString("hex");

    let committedResult;
    try {
      committedResult = await adapter.withTransaction(async (tx) => {
        const identity = await tx.lockIdentityForUpdate(rootBuf);
        if (!identity) {
          throw new RelayProtocolError(404, "IDENTITY_NOT_REGISTERED", "Identity not found.");
        }

        const { systemIdentifier, tombstoneXid8 } = await tx.readControlSystemAndXid8();
        const existingOutbox = await tx.lockTombstoneOutboxRow(rootBuf);

        if (existingOutbox !== null) {
          // Strict Conflict Rule: NEVER silently DO NOTHING.
          // Must match the exact same original tombstone operation and tombstoned = TRUE.
          const matchesExpectedOriginal =
            identity.tombstoned === true &&
            Buffer.compare(existingOutbox.rootHash, rootBuf) === 0 &&
            existingOutbox.systemIdentifier === systemIdentifier &&
            expectedOriginalOperation !== null &&
            expectedOriginalOperation.systemIdentifier !== undefined &&
            expectedOriginalOperation.tombstoneXid8 !== undefined &&
            BigInt(expectedOriginalOperation.systemIdentifier) === existingOutbox.systemIdentifier &&
            BigInt(expectedOriginalOperation.tombstoneXid8) === existingOutbox.tombstoneXid8;

          if (!matchesExpectedOriginal) {
            throw new TombstoneIntegrityConflictError(
              "Conflicting or unverified tombstone_outbox row encountered during DELETE_IDENTITY.",
              {
                rootHash: rootHex,
                identityTombstoned: identity.tombstoned,
                existingSystemIdentifier: existingOutbox.systemIdentifier.toString(),
                currentSystemIdentifier: systemIdentifier.toString(),
                existingTombstoneXid8: existingOutbox.tombstoneXid8.toString(),
                currentTxXid8: tombstoneXid8.toString(),
              },
            );
          }

          return {
            rootHash: rootHex,
            systemIdentifier: existingOutbox.systemIdentifier,
            tombstoneXid8: existingOutbox.tombstoneXid8,
            idempotentOriginalMatch: true,
          };
        }

        if (identity.tombstoned === true) {
          // Identity marked tombstoned without a corresponding outbox record!
          throw new TombstoneIntegrityConflictError(
            "Identity has tombstoned = TRUE without a matching tombstone_outbox entry.",
            { rootHash: rootHex },
          );
        }

        await tx.setIdentityTombstoned(rootBuf);
        await tx.insertTombstoneOutboxRow({
          rootHash: rootBuf,
          systemIdentifier,
          tombstoneXid8,
        });

        return {
          rootHash: rootHex,
          systemIdentifier,
          tombstoneXid8,
          idempotentOriginalMatch: false,
        };
      });
    } catch (error) {
      if (error instanceof TombstoneIntegrityConflictError) {
        fenceAuthority("critical_tombstone_outbox_conflict", error.details ?? {});
      }
      throw error;
    }

    cachedTombstones.add(rootHex);

    if (typeof faultHooks?.afterPgCommit === "function") {
      await faultHooks.afterPgCommit(committedResult);
    }

    return committedResult;
  }

  /**
   * Enqueues an opaque envelope under C-24 ascending raw rootHash FOR SHARE locks
   * across sender and recipient inside a single remote_apply transaction.
   */
  async function enqueueMessageTransactional({
    senderRootHash,
    recipientRootHash,
    routeKey,
    id,
    opaquePayload,
    createdAtMs = Date.now(),
  }) {
    return withSharedIdentityLocks(
      [senderRootHash, recipientRootHash],
      async (tx) => {
        await tx.enqueueEnvelope({
          routeKey,
          id,
          senderRootHash,
          recipientRootHash,
          opaquePayload,
          createdAtMs,
        });
        return { enqueued: true, id, routeKey };
      },
    );
  }

  /**
   * Issues a relay capability/token authorization check under C-24 ascending
   * FOR SHARE locks on all requested identity rootHashes.
   */
  async function authorizeTokenForIdentities(rootHashes, mintFn) {
    return withSharedIdentityLocks(rootHashes, async () => {
      return mintFn();
    });
  }

  /**
   * Advances active_epoch for an identity and queues opaque rekey packages under
   * C-24 ascending FOR SHARE / FOR UPDATE transaction semantics.
   */
  async function rotateEpochAndQueueRekey({
    participatingRootHashes,
    targetRootHash,
    newEpoch,
    packages = [],
  }) {
    const allRoots = [...(participatingRootHashes ?? []), targetRootHash];
    return withSharedIdentityLocks(allRoots, async (tx) => {
      const targetBuf = normalizeBytes32(targetRootHash, "targetRootHash");
      const lockedTarget = await tx.lockIdentityForUpdate(targetBuf);
      if (!lockedTarget || lockedTarget.tombstoned) {
        throw new IdentityTombstonedError();
      }
      const nextEpoch = BigInt(newEpoch);
      if (nextEpoch <= lockedTarget.activeEpoch) {
        throw new RelayProtocolError(409, "INVALID_EPOCH", "New epoch must exceed active_epoch.");
      }
      await tx.setIdentityEpoch(targetBuf, nextEpoch);
      for (const pkg of packages) {
        await tx.enqueueRekeyPackage({
          id: pkg.id,
          rootHash: targetBuf,
          targetDeviceId: pkg.targetDeviceId,
          targetEpoch: nextEpoch,
          opaquePackage: pkg.opaquePackage,
        });
      }
      checkpointSeq += 1n;
      return {
        rootHash: targetBuf.toString("hex"),
        activeEpoch: nextEpoch.toString(),
      };
    });
  }

  async function getPendingRekey({ rootHash, deviceId, claimedDeviceEpoch }) {
    await assertDeviceAccess({
      rootHash,
      deviceId,
      claimedDeviceEpoch,
      method: "GET",
      pathname: "/rekey/pending",
    });
    return adapter.withTransaction(async (tx) => {
      const items = await tx.getPendingRekeyPackages(rootHash, deviceId);
      return items.map((item) => ({
        id: item.id,
        targetEpoch: item.targetEpoch.toString(),
        opaquePackage: item.opaquePackage.toString("base64"),
      }));
    });
  }

  async function ackRekey({ rootHash, deviceId, claimedDeviceEpoch, ackedEpoch }) {
    await assertDeviceAccess({
      rootHash,
      deviceId,
      claimedDeviceEpoch,
      method: "POST",
      pathname: "/rekey/ack",
    });
    return adapter.withTransaction(async (tx) => {
      const locked = await tx.lockIdentityForShare(rootHash);
      if (!locked || locked.tombstoned) {
        throw new IdentityTombstonedError();
      }
      await tx.ackRekey({ rootHash, deviceId, ackedEpoch });
      return { status: "ok", ackedEpoch: BigInt(ackedEpoch).toString() };
    });
  }

  async function getLatestCheckpoint({ rootHash, deviceId, claimedDeviceEpoch } = {}) {
    if (rootHash && deviceId) {
      await assertDeviceAccess({
        rootHash,
        deviceId,
        claimedDeviceEpoch,
        method: "GET",
        pathname: "/checkpoint/latest",
      });
    } else {
      assertReady();
    }
    return {
      checkpointSeq: checkpointSeq.toString(),
      tombstoneCount: cachedTombstones.size,
      authorityStatus: status,
    };
  }

  return {
    initialize,
    assertReady,
    setStartupGateReady,
    fenceAuthority,
    getStatus: () => status,
    getIncidents: () => [...incidents],
    isTombstonedCached: (rootHash) =>
      cachedTombstones.has(normalizeBytes32(rootHash, "rootHash").toString("hex")),
    registerIdentity,
    withSharedIdentityLocks,
    assertDeviceAccess,
    deleteIdentity,
    enqueueMessageTransactional,
    authorizeTokenForIdentities,
    rotateEpochAndQueueRekey,
    getPendingRekey,
    ackRekey,
    getLatestCheckpoint,
  };
}
