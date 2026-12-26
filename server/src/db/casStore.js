import { createHash, generateKeyPairSync, sign, timingSafeEqual, verify } from "node:crypto";
import { buildRelayTimeSigTranscript } from "./cbor.js";
import {
  CommitPayloadConflictError,
  GenerationAbortedError,
  GenerationCommitLockedError,
  IdentityTombstonedError,
  ProposalExpiredError,
  RelayProtocolError,
} from "./errors.js";
import { normalizeBytes32 } from "./pgAdapter.js";

const PROPOSAL_TTL_MS = 60_000n;

function canonicalizePeerPair(idA, idB) {
  const bufA = normalizeBytes32(idA, "idA");
  const bufB = normalizeBytes32(idB, "idB");
  const cmp = Buffer.compare(bufA, bufB);
  if (cmp === 0) {
    throw new RelayProtocolError(400, "INVALID_PEER_PAIR", "Session CAS peers must be distinct 32-byte identities.");
  }
  return cmp < 0
    ? { peerMin: bufA, peerMax: bufB }
    : { peerMin: bufB, peerMax: bufA };
}

function normalizePayloadBytes(payload) {
  if (Buffer.isBuffer(payload)) {
    if (payload.length === 0) {
      throw new RelayProtocolError(400, "EMPTY_COMMIT_PAYLOAD", "Commit payloadBytes must be non-empty.");
    }
    return Buffer.from(payload);
  }
  if (payload instanceof Uint8Array) {
    if (payload.byteLength === 0) {
      throw new RelayProtocolError(400, "EMPTY_COMMIT_PAYLOAD", "Commit payloadBytes must be non-empty.");
    }
    return Buffer.from(payload.buffer, payload.byteOffset, payload.byteLength);
  }
  if (typeof payload === "string" && payload.length > 0) {
    const decoded = Buffer.from(payload, "base64");
    if (decoded.length > 0) return decoded;
  }
  throw new RelayProtocolError(
    400,
    "INVALID_COMMIT_PAYLOAD",
    "Commit payloadBytes must be a non-empty Buffer, Uint8Array, or base64 string.",
  );
}

function sha256(buf) {
  return createHash("sha256").update(buf).digest();
}

function formatCommitEvidence(slot) {
  if (!slot || !slot.firstCommitSender) return null;
  return {
    firstCommitSender: slot.firstCommitSender.toString("hex"),
    winningProposalHash: slot.winningProposalHash.toString("hex"),
    payloadBytes: slot.firstCommitPayload.toString("base64"),
    payloadHash: slot.firstCommitPayloadHash.toString("hex"),
    committedAt: slot.firstCommittedAtMs.toString(),
    ...(slot.secondCommitSender
      ? {
          secondCommitSender: slot.secondCommitSender.toString("hex"),
          secondPayloadBytes: slot.secondCommitPayload.toString("base64"),
          secondPayloadHash: slot.secondCommitPayloadHash.toString("hex"),
          secondCommittedAt: slot.secondCommittedAtMs.toString(),
        }
      : {}),
  };
}

export function verifyRelayTimeSig({
  relaySigningPublicKey,
  peerMin,
  peerMax,
  sessionGeneration,
  proposalHash,
  proposalCreatedAtMs,
  expiresAtMs,
  relayTimeSig,
}) {
  const transcript = buildRelayTimeSigTranscript({
    peerMin,
    peerMax,
    sessionGeneration,
    proposalHash,
    proposalCreatedAtMs,
    expiresAtMs,
  });
  const sigBuf = Buffer.isBuffer(relayTimeSig)
    ? relayTimeSig
    : Buffer.from(relayTimeSig, "base64");
  if (sigBuf.length !== 64) return false;
  return verify(null, transcript, relaySigningPublicKey, sigBuf);
}

/**
 * C-28 Linearizable Relay Session-Election CAS Store:
 * - Slot key: `(min(idA, idB), max(idA, idB), sessionGeneration)`
 * - Status transitions: `OPEN` -> `DECISION_RECORDED` -> `COMMIT_LOCKED` | `ABORTED`
 * - Relay-assigned `proposalCreatedAt = relayNow`, `expiresAt = relayNow + 60_000`
 *   signed with Ed25519 over `b"uqzera:v1.11.3:relay-time-sig\x00" || CBOR_det({ 0..5 })`.
 * - Single atomic transaction persisting `COMMIT_LOCKED` + `RelayCommitEvidence`.
 * - Exact-duplicate replay returns 200 OK; differing `payloadHash` returns 409 COMMIT_PAYLOAD_CONFLICT.
 * - Global serialization between `COMMIT_LOCKED` and `ABORTED`.
 */
export function createRelayCasStore({
  adapter,
  authority = null,
  clock = () => Date.now(),
  relayKeyPair = null,
}) {
  if (!adapter) {
    throw new Error("createRelayCasStore requires a database adapter.");
  }

  const signingKeys = relayKeyPair ?? generateKeyPairSync("ed25519");
  const spkiDer = signingKeys.publicKey.export({ type: "spki", format: "der" });
  const rawPublicKey = Buffer.from(spkiDer.subarray(spkiDer.length - 32));

  function ensureAuthorityReady() {
    if (authority) {
      authority.assertReady();
    }
  }

  async function lockParticipatingIdentitiesIfRegistered(tx, peerMin, peerMax, requireRegistered) {
    // peerMin < peerMax is already strictly ascending raw byte order (C-24)!
    for (const rootBuf of [peerMin, peerMax]) {
      const row = await tx.lockIdentityForShare(rootBuf);
      if (!row) {
        if (requireRegistered) {
          throw new RelayProtocolError(
            404,
            "IDENTITY_NOT_REGISTERED",
            "Participating CAS identity is not registered.",
          );
        }
        continue;
      }
      if (row.tombstoned) {
        throw new IdentityTombstonedError();
      }
    }
  }

  /**
   * SESSION_PROPOSE:
   * Stamps `proposalCreatedAt = relayNow` and `expiresAt = relayNow + 60s`
   * (ignoring any client-supplied timestamps), signs `relayTimeSig`, and records
   * `DECISION_RECORDED` (or deterministically resolves tie-break if OPEN/expired).
   */
  async function proposeSession({
    idA,
    idB,
    proposerId,
    sessionGeneration,
    proposalHash,
    vaultIds = null,
    deviceIds = null,
    requireRegisteredIdentities = false,
  }) {
    ensureAuthorityReady();
    const { peerMin, peerMax } = canonicalizePeerPair(idA, idB);
    const proposerBuf = normalizeBytes32(proposerId, "proposerId");
    if (
      Buffer.compare(proposerBuf, peerMin) !== 0 &&
      Buffer.compare(proposerBuf, peerMax) !== 0
    ) {
      throw new RelayProtocolError(403, "UNAUTHORIZED_PEER", "proposerId must be one of the two slot peers.");
    }
    const gen = BigInt(sessionGeneration);
    if (gen < 0n) {
      throw new RelayProtocolError(400, "INVALID_GENERATION", "sessionGeneration must be a non-negative uint64.");
    }
    const propHashBuf = normalizeBytes32(proposalHash, "proposalHash");

    return adapter.withTransaction(async (tx) => {
      await lockParticipatingIdentitiesIfRegistered(tx, peerMin, peerMax, requireRegisteredIdentities);
      const existing = await tx.lockCasSlotForUpdate(peerMin, peerMax, gen);
      const relayNow = BigInt(clock());

      if (existing) {
        if (existing.status === "COMMIT_LOCKED") {
          throw new GenerationCommitLockedError(formatCommitEvidence(existing));
        }
        if (existing.status === "ABORTED") {
          throw new GenerationAbortedError();
        }
        if (existing.status === "DECISION_RECORDED") {
          // Idempotent replay of identical winningProposalHash returns existing stamped envelope
          if (
            existing.winningProposalHash &&
            timingSafeEqual(existing.winningProposalHash, propHashBuf)
          ) {
            return {
              status: "ok",
              slotStatus: "DECISION_RECORDED",
              idempotentDuplicate: true,
              peerMin: peerMin.toString("hex"),
              peerMax: peerMax.toString("hex"),
              sessionGeneration: gen.toString(),
              winningProposalHash: existing.winningProposalHash.toString("hex"),
              proposalCreatedAtMs: existing.proposalCreatedAtMs.toString(),
              expiresAtMs: existing.expiresAtMs.toString(),
              relayTimeSig: existing.relayTimeSig.toString("base64"),
            };
          }
          // Existing live decision stands; subordinate peer endorses the recorded winningProposalHash
          return {
            status: "ok",
            slotStatus: "DECISION_RECORDED",
            idempotentDuplicate: false,
            subordinateEndorsementRequired: true,
            peerMin: peerMin.toString("hex"),
            peerMax: peerMax.toString("hex"),
            sessionGeneration: gen.toString(),
            winningProposalHash: existing.winningProposalHash.toString("hex"),
            proposalCreatedAtMs: existing.proposalCreatedAtMs.toString(),
            expiresAtMs: existing.expiresAtMs.toString(),
            relayTimeSig: existing.relayTimeSig.toString("base64"),
          };
        }
      }

      const proposalCreatedAtMs = relayNow;
      const expiresAtMs = relayNow + PROPOSAL_TTL_MS;
      const transcript = buildRelayTimeSigTranscript({
        peerMin,
        peerMax,
        sessionGeneration: gen,
        proposalHash: propHashBuf,
        proposalCreatedAtMs,
        expiresAtMs,
      });
      const relayTimeSig = sign(null, transcript, signingKeys.privateKey);

      const slot = {
        peerMin,
        peerMax,
        sessionGeneration: gen,
        vaultIds,
        deviceIds,
        status: "DECISION_RECORDED",
        winningProposalHash: propHashBuf,
        proposalCreatedAtMs,
        expiresAtMs,
        relayTimeSig,
        firstCommitSender: null,
        firstCommitPayload: null,
        firstCommitPayloadHash: null,
        firstCommittedAtMs: null,
        secondCommitSender: null,
        secondCommitPayload: null,
        secondCommitPayloadHash: null,
        secondCommittedAtMs: null,
        abortedAtMs: null,
        abortReason: null,
      };

      await tx.saveCasSlot(slot);

      return {
        status: "ok",
        slotStatus: "DECISION_RECORDED",
        idempotentDuplicate: false,
        subordinateEndorsementRequired: false,
        peerMin: peerMin.toString("hex"),
        peerMax: peerMax.toString("hex"),
        sessionGeneration: gen.toString(),
        winningProposalHash: propHashBuf.toString("hex"),
        proposalCreatedAtMs: proposalCreatedAtMs.toString(),
        expiresAtMs: expiresAtMs.toString(),
        relayTimeSig: relayTimeSig.toString("base64"),
      };
    });
  }

  /**
   * SESSION_COMMIT:
   * - Rejects with 409 GENERATION_ABORTED if slot is ABORTED.
   * - First commit (`DECISION_RECORDED -> COMMIT_LOCKED`):
   *   Requires `relayNow < expiresAtMs` and `proposalHash === winningProposalHash`.
   *   Atomically persists BOTH `status = 'COMMIT_LOCKED'` and `RelayCommitEvidence`
   *   in a single `remote_apply` transaction before acknowledging.
   * - Subsequent commits while `COMMIT_LOCKED`:
   *   - Same sender as `firstCommitSender` (or `secondCommitSender`):
   *     Exact same `proposalHash` + `payloadHash` -> `200 OK` (idempotent).
   *     Differing `payloadHash` or `proposalHash` -> `409 COMMIT_PAYLOAD_CONFLICT`.
   *   - Opposite peer:
   *     Permitted even when `relayNow >= expiresAtMs` (T-61) as long as
   *     `proposalHash === winningProposalHash`; persists `secondCommit*` durably.
   */
  async function commitSession({
    idA,
    idB,
    senderId,
    sessionGeneration,
    proposalHash,
    payloadBytes,
    requireRegisteredIdentities = false,
    faultHook = null,
  }) {
    ensureAuthorityReady();
    const { peerMin, peerMax } = canonicalizePeerPair(idA, idB);
    const senderBuf = normalizeBytes32(senderId, "senderId");
    if (
      Buffer.compare(senderBuf, peerMin) !== 0 &&
      Buffer.compare(senderBuf, peerMax) !== 0
    ) {
      throw new RelayProtocolError(403, "UNAUTHORIZED_PEER", "senderId must be one of the two slot peers.");
    }
    const gen = BigInt(sessionGeneration);
    if (gen < 0n) {
      throw new RelayProtocolError(400, "INVALID_GENERATION", "sessionGeneration must be non-negative.");
    }
    const propHashBuf = normalizeBytes32(proposalHash, "proposalHash");
    const rawPayload = normalizePayloadBytes(payloadBytes);
    const payloadHash = sha256(rawPayload);

    return adapter.withTransaction(async (tx) => {
      await lockParticipatingIdentitiesIfRegistered(tx, peerMin, peerMax, requireRegisteredIdentities);
      const existing = await tx.lockCasSlotForUpdate(peerMin, peerMax, gen);
      if (!existing || existing.status === "OPEN") {
        throw new RelayProtocolError(
          409,
          "NO_PROPOSAL_RECORDED",
          "Cannot commit before SESSION_PROPOSE records a decision.",
        );
      }
      if (existing.status === "ABORTED") {
        throw new GenerationAbortedError();
      }

      const relayNow = BigInt(clock());

      if (existing.status === "DECISION_RECORDED") {
        if (relayNow >= existing.expiresAtMs) {
          throw new ProposalExpiredError();
        }
        if (!timingSafeEqual(existing.winningProposalHash, propHashBuf)) {
          throw new CommitPayloadConflictError("Commit proposalHash does not match winningProposalHash.");
        }

        const updatedSlot = {
          ...existing,
          status: "COMMIT_LOCKED",
          firstCommitSender: senderBuf,
          firstCommitPayload: rawPayload,
          firstCommitPayloadHash: payloadHash,
          firstCommittedAtMs: relayNow,
        };

        await tx.saveCasSlot(updatedSlot, faultHook);

        return {
          status: "ok",
          slotStatus: "COMMIT_LOCKED",
          commitOrdinal: 1,
          bothCommitsPersisted: false,
          idempotentDuplicate: false,
          commitEvidence: formatCommitEvidence(updatedSlot),
        };
      }

      // existing.status === "COMMIT_LOCKED"
      const matchesWinningProposal = timingSafeEqual(existing.winningProposalHash, propHashBuf);

      // Case 1: Replay from firstCommitSender
      if (Buffer.compare(existing.firstCommitSender, senderBuf) === 0) {
        if (
          matchesWinningProposal &&
          timingSafeEqual(existing.firstCommitPayloadHash, payloadHash)
        ) {
          return {
            status: "ok",
            slotStatus: "COMMIT_LOCKED",
            commitOrdinal: 1,
            bothCommitsPersisted: Boolean(existing.secondCommitSender),
            idempotentDuplicate: true,
            commitEvidence: formatCommitEvidence(existing),
          };
        }
        throw new CommitPayloadConflictError();
      }

      // Case 2: Replay from secondCommitSender (already persisted)
      if (existing.secondCommitSender && Buffer.compare(existing.secondCommitSender, senderBuf) === 0) {
        if (
          matchesWinningProposal &&
          timingSafeEqual(existing.secondCommitPayloadHash, payloadHash)
        ) {
          return {
            status: "ok",
            slotStatus: "COMMIT_LOCKED",
            commitOrdinal: 2,
            bothCommitsPersisted: true,
            idempotentDuplicate: true,
            commitEvidence: formatCommitEvidence(existing),
          };
        }
        throw new CommitPayloadConflictError();
      }

      // Case 3: First arrival of the opposite expected peer's commit (Outcome 2 / second commit)
      if (!matchesWinningProposal) {
        throw new CommitPayloadConflictError("Second commit proposalHash does not match winningProposalHash.");
      }

      const completedSlot = {
        ...existing,
        secondCommitSender: senderBuf,
        secondCommitPayload: rawPayload,
        secondCommitPayloadHash: payloadHash,
        secondCommittedAtMs: relayNow,
      };

      await tx.saveCasSlot(completedSlot, faultHook);

      return {
        status: "ok",
        slotStatus: "COMMIT_LOCKED",
        commitOrdinal: 2,
        bothCommitsPersisted: true,
        idempotentDuplicate: false,
        commitEvidence: formatCommitEvidence(completedSlot),
      };
    });
  }

  /**
   * SESSION_ABORT (and expiry sweep):
   * - Once `COMMIT_LOCKED` is persisted, rejects all `SESSION_ABORT` and expiry
   *   transitions with `409 GENERATION_COMMIT_LOCKED` (including stored `RelayCommitEvidence`).
   * - If `ABORTED` is already persisted, returns idempotent `ABORTED`.
   * - Otherwise transitions `OPEN` / `DECISION_RECORDED` atomically to `ABORTED`.
   */
  async function abortSession({
    idA,
    idB,
    senderId = null,
    sessionGeneration,
    reason = "client_abort",
    isExpirySweep = false,
    requireRegisteredIdentities = false,
  }) {
    ensureAuthorityReady();
    const { peerMin, peerMax } = canonicalizePeerPair(idA, idB);
    if (!isExpirySweep) {
      const senderBuf = normalizeBytes32(senderId, "senderId");
      if (
        Buffer.compare(senderBuf, peerMin) !== 0 &&
        Buffer.compare(senderBuf, peerMax) !== 0
      ) {
        throw new RelayProtocolError(403, "UNAUTHORIZED_PEER", "senderId must be one of the two slot peers.");
      }
    }
    const gen = BigInt(sessionGeneration);
    if (gen < 0n) {
      throw new RelayProtocolError(400, "INVALID_GENERATION", "sessionGeneration must be non-negative.");
    }

    return adapter.withTransaction(async (tx) => {
      await lockParticipatingIdentitiesIfRegistered(tx, peerMin, peerMax, requireRegisteredIdentities);
      const existing = await tx.lockCasSlotForUpdate(peerMin, peerMax, gen);
      const relayNow = BigInt(clock());

      if (existing?.status === "COMMIT_LOCKED") {
        throw new GenerationCommitLockedError(formatCommitEvidence(existing));
      }
      if (existing?.status === "ABORTED") {
        return {
          status: "ok",
          slotStatus: "ABORTED",
          idempotentDuplicate: true,
          abortedAtMs: existing.abortedAtMs.toString(),
          abortReason: existing.abortReason,
        };
      }
      if (isExpirySweep && existing && relayNow < existing.expiresAtMs) {
        throw new RelayProtocolError(
          409,
          "PROPOSAL_NOT_EXPIRED",
          "Cannot expire an active DECISION_RECORDED slot before expiresAtMs.",
        );
      }

      const abortedSlot = {
        peerMin,
        peerMax,
        sessionGeneration: gen,
        vaultIds: existing?.vaultIds ?? null,
        deviceIds: existing?.deviceIds ?? null,
        status: "ABORTED",
        winningProposalHash: existing?.winningProposalHash ?? null,
        proposalCreatedAtMs: existing?.proposalCreatedAtMs ?? null,
        expiresAtMs: existing?.expiresAtMs ?? null,
        relayTimeSig: existing?.relayTimeSig ?? null,
        firstCommitSender: null,
        firstCommitPayload: null,
        firstCommitPayloadHash: null,
        firstCommittedAtMs: null,
        secondCommitSender: null,
        secondCommitPayload: null,
        secondCommitPayloadHash: null,
        secondCommittedAtMs: null,
        abortedAtMs: relayNow,
        abortReason: String(reason ?? "aborted"),
      };

      await tx.saveCasSlot(abortedSlot);

      return {
        status: "ok",
        slotStatus: "ABORTED",
        idempotentDuplicate: false,
        abortedAtMs: relayNow.toString(),
        abortReason: abortedSlot.abortReason,
      };
    });
  }

  async function getSlot({ idA, idB, sessionGeneration }) {
    ensureAuthorityReady();
    const { peerMin, peerMax } = canonicalizePeerPair(idA, idB);
    const gen = BigInt(sessionGeneration);
    return adapter.withTransaction(async (tx) => {
      const existing = await tx.lockCasSlotForUpdate(peerMin, peerMax, gen);
      if (!existing) {
        return {
          peerMin: peerMin.toString("hex"),
          peerMax: peerMax.toString("hex"),
          sessionGeneration: gen.toString(),
          slotStatus: "OPEN",
          commitEvidence: null,
        };
      }
      return {
        peerMin: peerMin.toString("hex"),
        peerMax: peerMax.toString("hex"),
        sessionGeneration: gen.toString(),
        slotStatus: existing.status,
        winningProposalHash: existing.winningProposalHash
          ? existing.winningProposalHash.toString("hex")
          : null,
        proposalCreatedAtMs:
          existing.proposalCreatedAtMs !== null ? existing.proposalCreatedAtMs.toString() : null,
        expiresAtMs: existing.expiresAtMs !== null ? existing.expiresAtMs.toString() : null,
        relayTimeSig: existing.relayTimeSig ? existing.relayTimeSig.toString("base64") : null,
        commitEvidence: formatCommitEvidence(existing),
      };
    });
  }

  return {
    proposeSession,
    commitSession,
    abortSession,
    getSlot,
    getRelaySigningPublicKeyObject: () => signingKeys.publicKey,
    getRelaySigningPublicKeyRaw: () => Buffer.from(rawPublicKey),
  };
}
