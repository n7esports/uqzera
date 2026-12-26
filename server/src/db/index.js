import { createRelayCasStore, verifyRelayTimeSig } from "./casStore.js";
import {
  buildRelayTimeSigTranscript,
  decodeDeterministicCbor,
  encodeDeterministicCbor,
} from "./cbor.js";
import {
  CommitPayloadConflictError,
  GenerationAbortedError,
  GenerationCommitLockedError,
  IdentityTombstonedError,
  ProposalExpiredError,
  RelayProtocolError,
  ServiceUnavailableError,
  StaleDeviceScopeError,
  TombstoneIntegrityConflictError,
} from "./errors.js";
import {
  assertCommitInTimelineAncestry,
  createConsensusTombstoneStore,
  createTombstoneOutboxConsumer,
  parsePgTimelineHistory,
  validateTimelineHistoryChain,
} from "./outboxConsumer.js";
import {
  createPg17HarnessAdapter,
  createPgAdapter,
  formatPgLsn,
  normalizeBytes32,
  parsePgLsn,
  sortUniqueRootHashes,
} from "./pgAdapter.js";
import { createTombstoneAuthority } from "./tombstoneAuthority.js";

export function createRelayAuthority(options = {}) {
  const adapter =
    options.adapter ??
    (options.connectionString || process.env.DATABASE_URL
      ? createPgAdapter({
          connectionString: options.connectionString ?? process.env.DATABASE_URL,
          pool: options.pool,
        })
      : createPg17HarnessAdapter({
          storagePath: options.storagePath,
          replication: options.replication,
          slotMeta: options.slotMeta,
          systemIdentifier: options.systemIdentifier,
        }));

  const consensusStore =
    options.consensusStore ??
    createConsensusTombstoneStore({
      storagePath: options.consensusStoragePath,
    });

  const tombstoneAuthority = createTombstoneAuthority({
    adapter,
    onCriticalIncident: options.onCriticalIncident,
    autoReady: Boolean(options.autoReady),
  });

  const outboxConsumer = createTombstoneOutboxConsumer({
    adapter,
    consensusStore,
    slotName: options.slotName,
    expectedSystemIdentifier: options.expectedSystemIdentifier ?? null,
    timelineHistory: options.timelineHistory,
  });

  const casStore = createRelayCasStore({
    adapter,
    authority: tombstoneAuthority,
    clock: options.clock,
    relayKeyPair: options.relayKeyPair,
  });

  return {
    adapter,
    consensusStore,
    tombstoneAuthority,
    outboxConsumer,
    casStore,
  };
}

export {
  createPgAdapter,
  createPg17HarnessAdapter,
  normalizeBytes32,
  sortUniqueRootHashes,
  formatPgLsn,
  parsePgLsn,
  createTombstoneAuthority,
  createConsensusTombstoneStore,
  createTombstoneOutboxConsumer,
  parsePgTimelineHistory,
  validateTimelineHistoryChain,
  assertCommitInTimelineAncestry,
  createRelayCasStore,
  verifyRelayTimeSig,
  encodeDeterministicCbor,
  decodeDeterministicCbor,
  buildRelayTimeSigTranscript,
  RelayProtocolError,
  ServiceUnavailableError,
  StaleDeviceScopeError,
  IdentityTombstonedError,
  TombstoneIntegrityConflictError,
  GenerationCommitLockedError,
  GenerationAbortedError,
  CommitPayloadConflictError,
  ProposalExpiredError,
};
