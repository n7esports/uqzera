-- UQZERA VAULT PROTOCOL v1.11.3 Phase 2 PostgreSQL 17 Schema
-- Normative tables for C-24 multi-identity locking, C-27 two-stage tombstone
-- outbox, stale-device rekey scoping, and C-28 linearizable relay CAS.

CREATE TABLE IF NOT EXISTS identities (
  root_hash BYTEA PRIMARY KEY CHECK (octet_length(root_hash) = 32),
  tombstoned BOOLEAN NOT NULL DEFAULT FALSE,
  tombstoned_at TIMESTAMPTZ,
  active_epoch BIGINT NOT NULL DEFAULT 1 CHECK (active_epoch >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT identities_tombstone_ts_chk CHECK (
    (tombstoned = FALSE AND tombstoned_at IS NULL) OR
    (tombstoned = TRUE AND tombstoned_at IS NOT NULL)
  )
);

CREATE TABLE IF NOT EXISTS identity_devices (
  root_hash BYTEA NOT NULL REFERENCES identities(root_hash) ON DELETE RESTRICT,
  device_id BYTEA NOT NULL CHECK (octet_length(device_id) = 32),
  device_epoch BIGINT NOT NULL CHECK (device_epoch >= 1),
  revoked BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (root_hash, device_id)
);

CREATE TABLE IF NOT EXISTS rekey_packages (
  id TEXT PRIMARY KEY,
  root_hash BYTEA NOT NULL REFERENCES identities(root_hash) ON DELETE RESTRICT,
  target_device_id BYTEA NOT NULL CHECK (octet_length(target_device_id) = 32),
  target_epoch BIGINT NOT NULL CHECK (target_epoch >= 1),
  opaque_package BYTEA NOT NULL,
  acked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rekey_packages_pending
  ON rekey_packages (root_hash, target_device_id, target_epoch)
  WHERE acked_at IS NULL;

CREATE TABLE IF NOT EXISTS tombstone_outbox (
  root_hash BYTEA PRIMARY KEY CHECK (octet_length(root_hash) = 32),
  system_identifier BIGINT NOT NULL,
  tombstone_xid8 XID8 NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  committed_lsn PG_LSN,
  timeline_id BIGINT,
  timeline_ancestry JSONB,
  consensus_published_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_tombstone_outbox_unpublished
  ON tombstone_outbox (created_at)
  WHERE consensus_published_at IS NULL;

CREATE TABLE IF NOT EXISTS relay_envelopes (
  route_key TEXT NOT NULL,
  id TEXT NOT NULL,
  sender_root_hash BYTEA NOT NULL REFERENCES identities(root_hash) ON DELETE RESTRICT,
  recipient_root_hash BYTEA NOT NULL REFERENCES identities(root_hash) ON DELETE RESTRICT,
  opaque_payload BYTEA NOT NULL,
  created_at_ms BIGINT NOT NULL,
  PRIMARY KEY (route_key, id)
);

CREATE TABLE IF NOT EXISTS relay_cas_slots (
  peer_min BYTEA NOT NULL CHECK (octet_length(peer_min) = 32),
  peer_max BYTEA NOT NULL CHECK (octet_length(peer_max) = 32),
  session_generation BIGINT NOT NULL CHECK (session_generation >= 0),
  vault_ids JSONB,
  device_ids JSONB,
  status TEXT NOT NULL CHECK (
    status IN ('OPEN', 'DECISION_RECORDED', 'COMMIT_LOCKED', 'ABORTED')
  ),
  winning_proposal_hash BYTEA CHECK (
    winning_proposal_hash IS NULL OR octet_length(winning_proposal_hash) = 32
  ),
  proposal_created_at_ms BIGINT,
  expires_at_ms BIGINT,
  relay_time_sig BYTEA CHECK (
    relay_time_sig IS NULL OR octet_length(relay_time_sig) = 64
  ),
  first_commit_sender BYTEA CHECK (
    first_commit_sender IS NULL OR octet_length(first_commit_sender) = 32
  ),
  first_commit_payload BYTEA,
  first_commit_payload_hash BYTEA CHECK (
    first_commit_payload_hash IS NULL OR octet_length(first_commit_payload_hash) = 32
  ),
  first_committed_at_ms BIGINT,
  second_commit_sender BYTEA CHECK (
    second_commit_sender IS NULL OR octet_length(second_commit_sender) = 32
  ),
  second_commit_payload BYTEA,
  second_commit_payload_hash BYTEA CHECK (
    second_commit_payload_hash IS NULL OR octet_length(second_commit_payload_hash) = 32
  ),
  second_committed_at_ms BIGINT,
  aborted_at_ms BIGINT,
  abort_reason TEXT,
  PRIMARY KEY (peer_min, peer_max, session_generation),
  CONSTRAINT relay_cas_peer_order_chk CHECK (peer_min < peer_max),
  CONSTRAINT relay_cas_commit_locked_evidence_chk CHECK (
    status <> 'COMMIT_LOCKED' OR (
      winning_proposal_hash IS NOT NULL AND
      first_commit_sender IS NOT NULL AND
      first_commit_payload IS NOT NULL AND
      first_commit_payload_hash IS NOT NULL AND
      first_committed_at_ms IS NOT NULL
    )
  ),
  CONSTRAINT relay_cas_aborted_clean_chk CHECK (
    status <> 'ABORTED' OR (
      first_commit_sender IS NULL AND
      first_commit_payload IS NULL AND
      first_commit_payload_hash IS NULL AND
      first_committed_at_ms IS NULL AND
      second_commit_sender IS NULL AND
      second_commit_payload IS NULL AND
      second_commit_payload_hash IS NULL AND
      second_committed_at_ms IS NULL
    )
  ),
  CONSTRAINT relay_cas_distinct_commit_senders_chk CHECK (
    second_commit_sender IS NULL OR second_commit_sender <> first_commit_sender
  )
);
