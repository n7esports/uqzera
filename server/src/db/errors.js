export class RelayProtocolError extends Error {
  constructor(statusCode, code, message, details = undefined) {
    super(message);
    this.name = "RelayProtocolError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }

  toJSON() {
    return {
      status: "error",
      code: this.code,
      message: this.message,
      ...(this.details !== undefined ? { details: this.details } : {}),
    };
  }
}

export class ServiceUnavailableError extends RelayProtocolError {
  constructor(message = "Relay tombstone authority or synchronous replication is unavailable.", details = undefined) {
    super(503, "SERVICE_UNAVAILABLE", message, details);
    this.name = "ServiceUnavailableError";
  }
}

export class StaleDeviceScopeError extends RelayProtocolError {
  constructor(message = "Stale device is restricted to rekey and checkpoint endpoints.") {
    super(403, "STALE_DEVICE_REKEY_REQUIRED", message);
    this.name = "StaleDeviceScopeError";
  }
}

export class IdentityTombstonedError extends RelayProtocolError {
  constructor(message = "Target or sender identity is tombstoned.") {
    super(410, "IDENTITY_TOMBSTONED", message);
    this.name = "IdentityTombstonedError";
  }
}

export class TombstoneIntegrityConflictError extends RelayProtocolError {
  constructor(message = "Critical integrity conflict detected in tombstone_outbox.", details = undefined) {
    super(500, "CRITICAL_TOMBSTONE_OUTBOX_CONFLICT", message, details);
    this.name = "TombstoneIntegrityConflictError";
  }
}

export class GenerationCommitLockedError extends RelayProtocolError {
  constructor(evidence = undefined, message = "Session generation is already COMMIT_LOCKED.") {
    super(409, "GENERATION_COMMIT_LOCKED", message, evidence ? { commitEvidence: evidence } : undefined);
    this.name = "GenerationCommitLockedError";
  }
}

export class GenerationAbortedError extends RelayProtocolError {
  constructor(message = "Session generation is already ABORTED.") {
    super(409, "GENERATION_ABORTED", message);
    this.name = "GenerationAbortedError";
  }
}

export class CommitPayloadConflictError extends RelayProtocolError {
  constructor(message = "Conflicting SESSION_COMMIT payload for locked generation.") {
    super(409, "COMMIT_PAYLOAD_CONFLICT", message);
    this.name = "CommitPayloadConflictError";
  }
}

export class ProposalExpiredError extends RelayProtocolError {
  constructor(message = "Session proposal expired prior to COMMIT_LOCKED.") {
    super(409, "PROPOSAL_EXPIRED", message);
    this.name = "ProposalExpiredError";
  }
}
