import {
  compareBytesLexicographic,
  concatBytes,
  decodeDeterministicCbor,
  encodeDeterministicCbor,
  toNativeBytes,
  verifyRelayTimeSigClient,
} from "./cbor";
import { initCrypto, signMessage, verifySignature, zeroMemory } from "./crypto";
import {
  activateSessionInResetNamespace,
  createResetNamespaceState,
  deriveActivatedDoubleRatchetFromElection,
  deriveElectionRootKey,
  resolvePeerDominance,
  verifyPeerDeviceCertificate,
  type DoubleRatchetSession,
  type PeerDeviceCertificate,
  type SessionResetNamespaceState,
} from "./protocol";

export type ElectionState =
  | "UNDECIDED"
  | "ENDORSED_SUBORDINATE"
  | "PROPOSED_DOMINANT"
  | "COMMITTED"
  | "ACTIVATED"
  | "ABORTED";

const PROPOSAL_SIG_DOMAIN = new TextEncoder().encode("uqzera:v1.11.3:session-propose\x00");
const COMMIT_SIG_DOMAIN = new TextEncoder().encode("uqzera:v1.11.3:session-commit\x00");
const DECISION_SIG_DOMAIN = new TextEncoder().encode("uqzera:v1.11.3:election-decision\x00");

const ELECTION_IDB_NAME = "uqzera-session-election-v1";
const STORE_ELECTIONS = "elections";
const STORE_PEER_SESSIONS = "peerSessions";
const STORE_CONSUMED_PREKEYS = "consumedPrekeys";

export class SessionElectionError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "SessionElectionError";
    this.code = code;
  }
}

export function bytesToHex(bytes: Uint8Array): string {
  let hex = "";
  for (let i = 0; i < bytes.byteLength; i += 1) {
    hex += bytes[i].toString(16).padStart(2, "0");
  }
  return hex;
}

export function hexToBytes(hex: string): Uint8Array {
  if (!/^[0-9a-fA-F]*$/.test(hex) || hex.length % 2 !== 0) {
    throw new Error("Invalid hex string.");
  }
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.byteLength; i += 1) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function base64ToBytes(encoded: string): Uint8Array {
  const binary = atob(encoded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function sha256(bytes: Uint8Array): Promise<Uint8Array> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  const out = await crypto.subtle.digest("SHA-256", copy.buffer);
  return new Uint8Array(out);
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) return false;
  let diff = 0;
  for (let i = 0; i < a.byteLength; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export interface SessionProposalFrame {
  type: "SESSION_PROPOSE";
  sessionGeneration: bigint;
  sessionId: string;
  proposerId: Uint8Array; // 32B (vaultId || deviceId)
  responderId: Uint8Array; // 32B (vaultId || deviceId)
  proposerEphemeralPub: Uint8Array; // 32B X25519
  prekeyId: string;
  deviceCert: PeerDeviceCertificate;
  proposalHash: Uint8Array; // 32B SHA-256 of canonical proposal body
  proposalCreatedAtMs?: bigint;
  expiresAtMs?: bigint;
  relayTimeSig?: Uint8Array;
  signature: Uint8Array; // 64B Ed25519 by deviceCert.deviceSigningPubKey
}

export interface SessionCommitFrame {
  type: "SESSION_COMMIT";
  sessionGeneration: bigint;
  winningSessionId: string;
  winningProposalHash: Uint8Array; // 32B
  outcome: "PROPOSED_DOMINANT" | "ENDORSED_SUBORDINATE";
  senderId: Uint8Array; // 32B
  senderEphemeralPub: Uint8Array; // 32B
  prekeyId: string;
  deviceCert: PeerDeviceCertificate;
  signature: Uint8Array; // 64B Ed25519
}

export interface SignedElectionDecision {
  dominantId: Uint8Array;
  subordinateId: Uint8Array;
  sessionGeneration: bigint;
  decisionState: "PROPOSED_DOMINANT" | "ENDORSED_SUBORDINATE";
  winningSessionId: string;
  winningProposalHash: Uint8Array;
  prekeyId: string;
  signature: Uint8Array;
}

export function serializeCommitFramePayload(frame: SessionCommitFrame): Uint8Array {
  return encodeDeterministicCbor(
    new Map<number, unknown>([
      [0, frame.sessionGeneration],
      [1, frame.winningSessionId],
      [2, toNativeBytes(frame.winningProposalHash)],
      [3, frame.outcome],
      [4, toNativeBytes(frame.senderId)],
      [5, toNativeBytes(frame.senderEphemeralPub)],
      [6, frame.prekeyId],
      [
        7,
        new Map<number, unknown>([
          [0, toNativeBytes(frame.deviceCert.vaultId)],
          [1, toNativeBytes(frame.deviceCert.deviceId)],
          [2, toNativeBytes(frame.deviceCert.deviceSigningPubKey)],
          [3, toNativeBytes(frame.deviceCert.deviceEncryptionPubKey)],
          [4, frame.deviceCert.issuedEpoch],
          [5, frame.deviceCert.expiresAtMs],
          [6, toNativeBytes(frame.deviceCert.rootSignature)],
        ]),
      ],
      [8, toNativeBytes(frame.signature)],
    ]),
  );
}

export function deserializeCommitFramePayload(payloadBytes: Uint8Array): SessionCommitFrame {
  const map = decodeDeterministicCbor<Map<unknown, unknown>>(payloadBytes, {
    preferBigInt: true,
  });
  if (!(map instanceof Map)) {
    throw new SessionElectionError("MALFORMED_COMMIT_PAYLOAD", "Expected CBOR Map for commit frame.");
  }
  const certMap = map.get(BigInt(7));
  if (!(certMap instanceof Map)) {
    throw new SessionElectionError("MALFORMED_COMMIT_PAYLOAD", "Missing deviceCert CBOR Map.");
  }
  const outcome = map.get(BigInt(3));
  if (outcome !== "PROPOSED_DOMINANT" && outcome !== "ENDORSED_SUBORDINATE") {
    throw new SessionElectionError("MALFORMED_COMMIT_PAYLOAD", "Invalid commit outcome.");
  }
  return {
    type: "SESSION_COMMIT",
    sessionGeneration: BigInt(map.get(BigInt(0)) as bigint),
    winningSessionId: String(map.get(BigInt(1))),
    winningProposalHash: toNativeBytes(map.get(BigInt(2)) as Uint8Array),
    outcome,
    senderId: toNativeBytes(map.get(BigInt(4)) as Uint8Array),
    senderEphemeralPub: toNativeBytes(map.get(BigInt(5)) as Uint8Array),
    prekeyId: String(map.get(BigInt(6))),
    deviceCert: {
      vaultId: toNativeBytes(certMap.get(BigInt(0)) as Uint8Array),
      deviceId: toNativeBytes(certMap.get(BigInt(1)) as Uint8Array),
      deviceSigningPubKey: toNativeBytes(certMap.get(BigInt(2)) as Uint8Array),
      deviceEncryptionPubKey: toNativeBytes(certMap.get(BigInt(3)) as Uint8Array),
      issuedEpoch: BigInt(certMap.get(BigInt(4)) as bigint),
      expiresAtMs: BigInt(certMap.get(BigInt(5)) as bigint),
      rootSignature: toNativeBytes(certMap.get(BigInt(6)) as Uint8Array),
    },
    signature: toNativeBytes(map.get(BigInt(8)) as Uint8Array),
  };
}

export async function computeCanonicalProposalHash(params: {
  sessionGeneration: bigint;
  sessionId: string;
  proposerId: Uint8Array;
  responderId: Uint8Array;
  proposerEphemeralPub: Uint8Array;
  prekeyId: string;
}): Promise<Uint8Array> {
  const cbor = encodeDeterministicCbor(
    new Map<number, unknown>([
      [0, params.sessionGeneration],
      [1, params.sessionId],
      [2, toNativeBytes(params.proposerId)],
      [3, toNativeBytes(params.responderId)],
      [4, toNativeBytes(params.proposerEphemeralPub)],
      [5, params.prekeyId],
    ]),
  );
  return sha256(cbor);
}

function buildProposalSigningBytes(frame: Omit<SessionProposalFrame, "signature" | "proposalCreatedAtMs" | "expiresAtMs" | "relayTimeSig">): Uint8Array {
  return concatBytes(
    PROPOSAL_SIG_DOMAIN,
    encodeDeterministicCbor(
      new Map<number, unknown>([
        [0, frame.sessionGeneration],
        [1, frame.sessionId],
        [2, toNativeBytes(frame.proposerId)],
        [3, toNativeBytes(frame.responderId)],
        [4, toNativeBytes(frame.proposerEphemeralPub)],
        [5, frame.prekeyId],
        [6, toNativeBytes(frame.proposalHash)],
      ]),
    ),
  );
}

function buildCommitSigningBytes(frame: Omit<SessionCommitFrame, "signature">): Uint8Array {
  return concatBytes(
    COMMIT_SIG_DOMAIN,
    encodeDeterministicCbor(
      new Map<number, unknown>([
        [0, frame.sessionGeneration],
        [1, frame.winningSessionId],
        [2, toNativeBytes(frame.winningProposalHash)],
        [3, frame.outcome],
        [4, toNativeBytes(frame.senderId)],
        [5, toNativeBytes(frame.senderEphemeralPub)],
        [6, frame.prekeyId],
      ]),
    ),
  );
}

function buildDecisionSigningBytes(decision: Omit<SignedElectionDecision, "signature">): Uint8Array {
  return concatBytes(
    DECISION_SIG_DOMAIN,
    encodeDeterministicCbor(
      new Map<number, unknown>([
        [0, toNativeBytes(decision.dominantId)],
        [1, toNativeBytes(decision.subordinateId)],
        [2, decision.sessionGeneration],
        [3, decision.decisionState],
        [4, decision.winningSessionId],
        [5, toNativeBytes(decision.winningProposalHash)],
        [6, decision.prekeyId],
      ]),
    ),
  );
}

export async function verifyProposalFrame(
  frame: SessionProposalFrame,
  expectedPeerRootSigningPubKey: Uint8Array,
  relaySigningPublicKey?: Uint8Array,
  nowMs: bigint = BigInt(Date.now()),
): Promise<boolean> {
  const certOk = await verifyPeerDeviceCertificate(
    frame.deviceCert,
    expectedPeerRootSigningPubKey,
    nowMs,
  );
  if (!certOk) return false;

  const expectedComposite = concatBytes(frame.deviceCert.vaultId, frame.deviceCert.deviceId);
  if (!bytesEqual(expectedComposite, frame.proposerId)) return false;

  const expectedHash = await computeCanonicalProposalHash({
    sessionGeneration: frame.sessionGeneration,
    sessionId: frame.sessionId,
    proposerId: frame.proposerId,
    responderId: frame.responderId,
    proposerEphemeralPub: frame.proposerEphemeralPub,
    prekeyId: frame.prekeyId,
  });
  if (!bytesEqual(expectedHash, frame.proposalHash)) return false;

  const sigOk = await verifySignature(
    buildProposalSigningBytes(frame),
    frame.signature,
    frame.deviceCert.deviceSigningPubKey,
  );
  if (!sigOk) return false;

  if (relaySigningPublicKey) {
    if (
      frame.proposalCreatedAtMs === undefined ||
      frame.expiresAtMs === undefined ||
      !frame.relayTimeSig
    ) {
      return false;
    }
    const { dominantId, subordinateId } = resolvePeerDominance(
      frame.proposerId,
      frame.responderId,
    );
    const timeSigOk = await verifyRelayTimeSigClient({
      relaySigningPublicKey,
      peerMin: subordinateId,
      peerMax: dominantId,
      sessionGeneration: frame.sessionGeneration,
      proposalHash: frame.proposalHash,
      proposalCreatedAtMs: frame.proposalCreatedAtMs,
      expiresAtMs: frame.expiresAtMs,
      relayTimeSig: frame.relayTimeSig,
    });
    if (!timeSigOk) return false;
  }

  return true;
}

export async function verifyCommitFrame(
  frame: SessionCommitFrame,
  expectedPeerRootSigningPubKey: Uint8Array,
  nowMs: bigint = BigInt(Date.now()),
): Promise<boolean> {
  const certOk = await verifyPeerDeviceCertificate(
    frame.deviceCert,
    expectedPeerRootSigningPubKey,
    nowMs,
  );
  if (!certOk) return false;

  const expectedComposite = concatBytes(frame.deviceCert.vaultId, frame.deviceCert.deviceId);
  if (!bytesEqual(expectedComposite, frame.senderId)) return false;

  return verifySignature(
    buildCommitSigningBytes(frame),
    frame.signature,
    frame.deviceCert.deviceSigningPubKey,
  );
}

// ============================================================================
// Relay CAS Client Contract (connects directly to Phase 2 CAS Store or HTTP)
// ============================================================================

export interface RelayCasSlotView {
  peerMin: string; // hex
  peerMax: string; // hex
  sessionGeneration: string;
  slotStatus: "OPEN" | "DECISION_RECORDED" | "COMMIT_LOCKED" | "ABORTED";
  winningProposalHash: string | null; // hex
  proposalCreatedAtMs: string | null;
  expiresAtMs: string | null;
  relayTimeSig: string | null; // base64
  signedDecisionB64?: string | null;
  commitEvidence: {
    firstCommitSender: string; // hex
    winningProposalHash: string; // hex
    payloadBytes: string; // base64
    payloadHash: string; // hex
    committedAt: string;
    secondCommitSender?: string;
    secondPayloadBytes?: string;
    secondPayloadHash?: string;
    secondCommittedAt?: string;
  } | null;
}

export interface RelayCasTransport {
  readonly relaySigningPublicKey: Uint8Array;
  getSlot(_params: {
    idA: string;
    idB: string;
    sessionGeneration: string;
  }): Promise<RelayCasSlotView>;
  proposeSession(_params: {
    idA: string;
    idB: string;
    proposerId: string;
    sessionGeneration: string;
    proposalHash: string;
    signedDecisionB64?: string;
  }): Promise<{
    slotStatus: "DECISION_RECORDED";
    winningProposalHash: string;
    proposalCreatedAtMs: string;
    expiresAtMs: string;
    relayTimeSig: string;
    subordinateEndorsementRequired?: boolean;
  }>;
  commitSession(_params: {
    idA: string;
    idB: string;
    senderId: string;
    sessionGeneration: string;
    proposalHash: string;
    payloadBytes: string; // base64
    signedDecisionB64?: string;
  }): Promise<{
    slotStatus: "COMMIT_LOCKED";
    commitOrdinal: 1 | 2;
    bothCommitsPersisted: boolean;
    idempotentDuplicate: boolean;
    commitEvidence: NonNullable<RelayCasSlotView["commitEvidence"]>;
  }>;
  abortSession(_params: {
    idA: string;
    idB: string;
    senderId: string;
    sessionGeneration: string;
    reason?: string;
  }): Promise<{
    slotStatus: "ABORTED";
  }>;
}

// ============================================================================
// Native IndexedDB Storage for Single-Transaction Multi-Store Activation
// ============================================================================

export interface StoredElectionRecord {
  key: string; // `${peerHex}:${generation}`
  peerHex: string;
  sessionGeneration: string;
  electionState: ElectionState;
  hasPendingProposal: boolean;
  bothCommitsVerified: boolean;
  outcome: "PROPOSED_DOMINANT" | "ENDORSED_SUBORDINATE" | null;
  winningSessionId: string | null;
  winningProposalHashHex: string | null;
  prekeyId: string | null;
  localEphPubHex: string | null;
  localEphPrivHex: string | null;
  remoteEphPubHex: string | null;
  pendingProposalFrameB64: string | null;
  localCommitPayloadB64: string | null;
  remoteCommitPayloadB64: string | null;
  signedDecisionB64: string | null;
  relayCreatedAtMs: string | null;
  relayExpiresAtMs: string | null;
  relayTimeSigB64: string | null;
}

export interface StoredPeerSessionRecord {
  peerHex: string;
  activeSessionId: string;
  sessionGeneration: string;
  winningProposalHashHex: string;
  prekeyId: string;
  lastResetCounter: number;
  resetNamespace: {
    sessionGeneration: string;
    activeSessionId: string | null;
    perSessionLastResetCounter: Record<string, number>;
    retiredSessionIds: string[];
  };
  ratchetState: {
    remotePubKey: string;
    rootKeyHex: string;
    dhSendPrivHex: string;
    dhSendPubHex: string;
    dhRecvPubHex: string | null;
    sendChainKeyHex: string;
    receiveChainKeyHex: string;
    sendCounter: number;
    receiveCounter: number;
    prevSendChainLength: number;
  };
}

function openElectionIdb(dbName: string): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("IndexedDB is unavailable for session election storage."));
  }
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(dbName, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_ELECTIONS)) {
        db.createObjectStore(STORE_ELECTIONS, { keyPath: "key" });
      }
      if (!db.objectStoreNames.contains(STORE_PEER_SESSIONS)) {
        db.createObjectStore(STORE_PEER_SESSIONS, { keyPath: "peerHex" });
      }
      if (!db.objectStoreNames.contains(STORE_CONSUMED_PREKEYS)) {
        db.createObjectStore(STORE_CONSUMED_PREKEYS, { keyPath: "prekeyId" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("Failed to open session election IDB."));
  });
}

function idbReadOne<T>(db: IDBDatabase, storeName: string, key: string): Promise<T | null> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readonly");
    const req = tx.objectStore(storeName).get(key);
    req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
    req.onerror = () => reject(req.error || new Error(`Failed reading ${storeName}.`));
  });
}

function idbWriteOne(db: IDBDatabase, storeName: string, value: unknown): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    tx.objectStore(storeName).put(value);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error(`Failed writing ${storeName}.`));
    tx.onabort = () => reject(tx.error || new Error(`Aborted writing ${storeName}.`));
  });
}

export function serializeSignedDecision(decision: SignedElectionDecision): string {
  const bytes = encodeDeterministicCbor(
    new Map<number, unknown>([
      [0, toNativeBytes(decision.dominantId)],
      [1, toNativeBytes(decision.subordinateId)],
      [2, decision.sessionGeneration],
      [3, decision.decisionState],
      [4, decision.winningSessionId],
      [5, toNativeBytes(decision.winningProposalHash)],
      [6, decision.prekeyId],
      [7, toNativeBytes(decision.signature)],
    ]),
  );
  return bytesToBase64(bytes);
}

export function deserializeSignedDecision(b64: string): SignedElectionDecision {
  const map = decodeDeterministicCbor<Map<unknown, unknown>>(base64ToBytes(b64), {
    preferBigInt: true,
  });
  if (!(map instanceof Map)) {
    throw new SessionElectionError("INVALID_ELECTION_DECISION", "Malformed ElectionDecision CBOR.");
  }
  const decisionState = map.get(BigInt(3));
  if (decisionState !== "PROPOSED_DOMINANT" && decisionState !== "ENDORSED_SUBORDINATE") {
    throw new SessionElectionError("INVALID_ELECTION_DECISION", "Invalid decisionState.");
  }
  return {
    dominantId: toNativeBytes(map.get(BigInt(0)) as Uint8Array),
    subordinateId: toNativeBytes(map.get(BigInt(1)) as Uint8Array),
    sessionGeneration: BigInt(map.get(BigInt(2)) as bigint),
    decisionState,
    winningSessionId: String(map.get(BigInt(4))),
    winningProposalHash: toNativeBytes(map.get(BigInt(5)) as Uint8Array),
    prekeyId: String(map.get(BigInt(6))),
    signature: toNativeBytes(map.get(BigInt(7)) as Uint8Array),
  };
}

export async function verifySignedDecision(
  decision: SignedElectionDecision,
  dominantSigningPubKey: Uint8Array,
): Promise<boolean> {
  return verifySignature(
    buildDecisionSigningBytes(decision),
    decision.signature,
    dominantSigningPubKey,
  );
}

function serializeProposalFrame(frame: SessionProposalFrame): string {
  const entries: Array<[number, unknown]> = [
    [0, frame.sessionGeneration],
    [1, frame.sessionId],
    [2, toNativeBytes(frame.proposerId)],
    [3, toNativeBytes(frame.responderId)],
    [4, toNativeBytes(frame.proposerEphemeralPub)],
    [5, frame.prekeyId],
    [
      6,
      new Map<number, unknown>([
        [0, toNativeBytes(frame.deviceCert.vaultId)],
        [1, toNativeBytes(frame.deviceCert.deviceId)],
        [2, toNativeBytes(frame.deviceCert.deviceSigningPubKey)],
        [3, toNativeBytes(frame.deviceCert.deviceEncryptionPubKey)],
        [4, frame.deviceCert.issuedEpoch],
        [5, frame.deviceCert.expiresAtMs],
        [6, toNativeBytes(frame.deviceCert.rootSignature)],
      ]),
    ],
    [7, toNativeBytes(frame.proposalHash)],
    [8, toNativeBytes(frame.signature)],
  ];
  if (frame.proposalCreatedAtMs !== undefined) entries.push([9, frame.proposalCreatedAtMs]);
  if (frame.expiresAtMs !== undefined) entries.push([10, frame.expiresAtMs]);
  if (frame.relayTimeSig !== undefined) entries.push([11, toNativeBytes(frame.relayTimeSig)]);
  return bytesToBase64(encodeDeterministicCbor(new Map<number, unknown>(entries)));
}

function deserializeProposalFrame(b64: string): SessionProposalFrame {
  const map = decodeDeterministicCbor<Map<unknown, unknown>>(base64ToBytes(b64), {
    preferBigInt: true,
  });
  if (!(map instanceof Map)) {
    throw new Error("Malformed serialized SessionProposalFrame.");
  }
  const certMap = map.get(BigInt(6)) as Map<unknown, unknown>;
  const frame: SessionProposalFrame = {
    type: "SESSION_PROPOSE",
    sessionGeneration: BigInt(map.get(BigInt(0)) as bigint),
    sessionId: String(map.get(BigInt(1))),
    proposerId: toNativeBytes(map.get(BigInt(2)) as Uint8Array),
    responderId: toNativeBytes(map.get(BigInt(3)) as Uint8Array),
    proposerEphemeralPub: toNativeBytes(map.get(BigInt(4)) as Uint8Array),
    prekeyId: String(map.get(BigInt(5))),
    deviceCert: {
      vaultId: toNativeBytes(certMap.get(BigInt(0)) as Uint8Array),
      deviceId: toNativeBytes(certMap.get(BigInt(1)) as Uint8Array),
      deviceSigningPubKey: toNativeBytes(certMap.get(BigInt(2)) as Uint8Array),
      deviceEncryptionPubKey: toNativeBytes(certMap.get(BigInt(3)) as Uint8Array),
      issuedEpoch: BigInt(certMap.get(BigInt(4)) as bigint),
      expiresAtMs: BigInt(certMap.get(BigInt(5)) as bigint),
      rootSignature: toNativeBytes(certMap.get(BigInt(6)) as Uint8Array),
    },
    proposalHash: toNativeBytes(map.get(BigInt(7)) as Uint8Array),
    signature: toNativeBytes(map.get(BigInt(8)) as Uint8Array),
  };
  if (map.has(BigInt(9))) frame.proposalCreatedAtMs = BigInt(map.get(BigInt(9)) as bigint);
  if (map.has(BigInt(10))) frame.expiresAtMs = BigInt(map.get(BigInt(10)) as bigint);
  if (map.has(BigInt(11))) frame.relayTimeSig = toNativeBytes(map.get(BigInt(11)) as Uint8Array);
  return frame;
}

export interface ElectionFaultHooks {
  midActivationTx?: (_tx: IDBTransaction) => void;
  postCommitBeforeTransmit?: () => Promise<void> | void;
}

export interface ElectionPeerCoordinatorOptions {
  idbName?: string;
  localPeerId: Uint8Array; // 32B (vaultId || deviceId)
  localDeviceCert: PeerDeviceCertificate;
  localDeviceSigningPrivateKey: Uint8Array;
  remotePeerId: Uint8Array; // 32B (vaultId || deviceId)
  remoteRootSigningPubKey: Uint8Array;
  remoteDominantSigningPubKey?: Uint8Array;
  casTransport: RelayCasTransport;
  sendFrameToPeer: (_frame: SessionProposalFrame | SessionCommitFrame) => Promise<void>;
  expectExistingCasOnColdStart?: boolean;
  nowMs?: () => bigint;
}

/**
 * C-28 6-State Dominant Peer Two-Phase Session Election Coordinator with
 * Write-Before-Transmit, Fail-Closed Rollback Reconciliation, and Single-Tx
 * Atomic IndexedDB Activation.
 */
export function createSessionElectionCoordinator(options: ElectionPeerCoordinatorOptions) {
  const dbName = options.idbName ?? ELECTION_IDB_NAME;
  const localId = toNativeBytes(options.localPeerId);
  const remoteId = toNativeBytes(options.remotePeerId);
  const peerHex = bytesToHex(remoteId);
  const localHex = bytesToHex(localId);
  const { dominantId, subordinateId } = resolvePeerDominance(localId, remoteId);
  const isLocalDominant = compareBytesLexicographic(localId, dominantId) === 0;
  const nowFn = options.nowMs ?? (() => BigInt(Date.now()));

  function electionKey(gen: bigint): string {
    return `${peerHex}:${gen.toString()}`;
  }

  async function getCurrentPeerSession(db: IDBDatabase): Promise<StoredPeerSessionRecord | null> {
    return idbReadOne<StoredPeerSessionRecord>(db, STORE_PEER_SESSIONS, peerHex);
  }

  async function getExpectedNextGeneration(db: IDBDatabase): Promise<bigint> {
    const existing = await getCurrentPeerSession(db);
    return existing ? BigInt(existing.sessionGeneration) + BigInt(1) : BigInt(1);
  }

  async function getElectionStateSnapshot(gen: bigint): Promise<StoredElectionRecord | null> {
    const db = await openElectionIdb(dbName);
    try {
      return await idbReadOne<StoredElectionRecord>(db, STORE_ELECTIONS, electionKey(gen));
    } finally {
      db.close();
    }
  }

  async function isPrekeyConsumed(prekeyId: string): Promise<boolean> {
    const db = await openElectionIdb(dbName);
    try {
      const rec = await idbReadOne<{ prekeyId: string }>(db, STORE_CONSUMED_PREKEYS, prekeyId);
      return rec !== null;
    } finally {
      db.close();
    }
  }

  async function getActivatedRatchetSession(): Promise<{
    session: DoubleRatchetSession;
    resetNamespace: SessionResetNamespaceState;
    activeSessionId: string;
    sessionGeneration: bigint;
    winningProposalHash: Uint8Array;
    prekeyId: string;
  } | null> {
    const db = await openElectionIdb(dbName);
    try {
      const stored = await getCurrentPeerSession(db);
      if (!stored) return null;
      const r = stored.ratchetState;
      const session: DoubleRatchetSession = {
        remotePubKey: r.remotePubKey,
        rootKey: hexToBytes(r.rootKeyHex),
        dhSendPrivateKey: hexToBytes(r.dhSendPrivHex),
        dhSendPublicKey: hexToBytes(r.dhSendPubHex),
        dhRecvPublicKey: r.dhRecvPubHex ? hexToBytes(r.dhRecvPubHex) : null,
        sendChainKey: hexToBytes(r.sendChainKeyHex),
        receiveChainKey: hexToBytes(r.receiveChainKeyHex),
        sendCounter: r.sendCounter,
        receiveCounter: r.receiveCounter,
        prevSendChainLength: r.prevSendChainLength,
        drSkippedKeys: new Map(),
        sessionId: stored.activeSessionId,
        sessionGeneration: BigInt(stored.sessionGeneration),
        lastResetCounter: stored.lastResetCounter,
      };
      const resetNamespace = createResetNamespaceState({
        sessionGeneration: BigInt(stored.resetNamespace.sessionGeneration),
        activeSessionId: stored.resetNamespace.activeSessionId,
        perSessionLastResetCounter: stored.resetNamespace.perSessionLastResetCounter,
        retiredSessionIds: stored.resetNamespace.retiredSessionIds,
      });
      return {
        session,
        resetNamespace,
        activeSessionId: stored.activeSessionId,
        sessionGeneration: BigInt(stored.sessionGeneration),
        winningProposalHash: hexToBytes(stored.winningProposalHashHex),
        prekeyId: stored.prekeyId,
      };
    } finally {
      db.close();
    }
  }

  function makeInitialRecord(gen: bigint): StoredElectionRecord {
    return {
      key: electionKey(gen),
      peerHex,
      sessionGeneration: gen.toString(),
      electionState: "UNDECIDED",
      hasPendingProposal: false,
      bothCommitsVerified: false,
      outcome: null,
      winningSessionId: null,
      winningProposalHashHex: null,
      prekeyId: null,
      localEphPubHex: null,
      localEphPrivHex: null,
      remoteEphPubHex: null,
      pendingProposalFrameB64: null,
      localCommitPayloadB64: null,
      remoteCommitPayloadB64: null,
      signedDecisionB64: null,
      relayCreatedAtMs: null,
      relayExpiresAtMs: null,
      relayTimeSigB64: null,
    };
  }

  /**
   * Cold-start / missing-IDB rollback reconciliation against linearizable Relay CAS (T-54, T-58, T-63b):
   * - Queries relay CAS before leaving `UNDECIDED`.
   * - Verifies `relayTimeSig` and any signed `ElectionDecision` / `RelayCommitEvidence`.
   * - Restores `PROPOSED_DOMINANT`, `ENDORSED_SUBORDINATE`, `COMMITTED`, or `ABORTED`
   *   and NEVER resets an authoritative decision back to `UNDECIDED`.
   * - Fails closed if relay CAS is unreachable, wiped when expected, or carries an invalid signature.
   */
  async function reconcileFromRelayCas(
    targetGeneration?: bigint,
    optionsOverride?: { expectExistingDecision?: boolean },
  ): Promise<StoredElectionRecord> {
    const db = await openElectionIdb(dbName);
    let gen: bigint;
    let localRec: StoredElectionRecord | null;
    try {
      gen = targetGeneration ?? (await getExpectedNextGeneration(db));
      localRec = await idbReadOne<StoredElectionRecord>(db, STORE_ELECTIONS, electionKey(gen));
    } finally {
      db.close();
    }

    if (localRec && (localRec.electionState === "ACTIVATED" || localRec.electionState === "ABORTED")) {
      return localRec;
    }

    let slot: RelayCasSlotView;
    try {
      slot = await options.casTransport.getSlot({
        idA: localHex,
        idB: peerHex,
        sessionGeneration: gen.toString(),
      });
    } catch (err) {
      throw new SessionElectionError(
        "CAS_RECONCILIATION_UNAVAILABLE",
        err instanceof Error ? err.message : "Relay CAS unavailable during rollback reconciliation.",
      );
    }

    const expectDecision =
      optionsOverride?.expectExistingDecision ?? options.expectExistingCasOnColdStart ?? false;

    if (slot.slotStatus === "OPEN") {
      if (expectDecision || (localRec && localRec.electionState !== "UNDECIDED")) {
        throw new SessionElectionError(
          "CAS_STATE_LOST_FAIL_CLOSED",
          "Relay CAS returned OPEN for a generation with expected prior decision; failing closed.",
        );
      }
      return localRec ?? makeInitialRecord(gen);
    }

    if (slot.slotStatus === "ABORTED") {
      const aborted: StoredElectionRecord = {
        ...(localRec ?? makeInitialRecord(gen)),
        electionState: "ABORTED",
        hasPendingProposal: false,
      };
      const dbWrite = await openElectionIdb(dbName);
      try {
        await idbWriteOne(dbWrite, STORE_ELECTIONS, aborted);
      } finally {
        dbWrite.close();
      }
      return aborted;
    }

    // Verify relayTimeSig whenever proposal metadata is present on slot
    if (
      !slot.winningProposalHash ||
      !slot.proposalCreatedAtMs ||
      !slot.expiresAtMs ||
      !slot.relayTimeSig
    ) {
      throw new SessionElectionError(
        "CAS_INVALID_METADATA",
        "Relay CAS slot is missing winningProposalHash or relayTimeSig metadata.",
      );
    }

    const relayTimeOk = await verifyRelayTimeSigClient({
      relaySigningPublicKey: options.casTransport.relaySigningPublicKey,
      peerMin: subordinateId,
      peerMax: dominantId,
      sessionGeneration: gen,
      proposalHash: hexToBytes(slot.winningProposalHash),
      proposalCreatedAtMs: BigInt(slot.proposalCreatedAtMs),
      expiresAtMs: BigInt(slot.expiresAtMs),
      relayTimeSig: base64ToBytes(slot.relayTimeSig),
    });
    if (!relayTimeOk) {
      throw new SessionElectionError(
        "CAS_INVALID_RELAY_TIME_SIG",
        "Relay CAS slot failed Ed25519 relayTimeSig verification; failing closed.",
      );
    }

    let restoredDecision: SignedElectionDecision | null = null;
    if (slot.signedDecisionB64) {
      restoredDecision = deserializeSignedDecision(slot.signedDecisionB64);
      const dominantPub = isLocalDominant
        ? options.localDeviceCert.deviceSigningPubKey
        : options.remoteDominantSigningPubKey;
      if (!dominantPub) {
        throw new SessionElectionError(
          "CAS_MISSING_DOMINANT_KEY",
          "Missing dominant signing public key to verify stored ElectionDecision.",
        );
      }
      const decisionValid = await verifySignedDecision(restoredDecision, dominantPub);
      if (
        !decisionValid ||
        restoredDecision.sessionGeneration !== gen ||
        bytesToHex(restoredDecision.winningProposalHash) !== slot.winningProposalHash
      ) {
        throw new SessionElectionError(
          "CAS_INVALID_DECISION_SIGNATURE",
          "Stored ElectionDecision failed Ed25519 verification; failing closed.",
        );
      }
    }

    const base = localRec ?? makeInitialRecord(gen);

    if (slot.slotStatus === "DECISION_RECORDED") {
      // Only restore an authoritative Dominant decision when `restoredDecision`
      // (`signedDecisionB64` signed by Dominant) is actually recorded on the slot!
      // If Subordinate staged its own proposal first (`restoredDecision === null`),
      // Dominant remains `UNDECIDED` so it can either propose its own winning decision
      // (`PROPOSED_DOMINANT`) or endorse Subordinate (`ENDORSED_SUBORDINATE`).
      const nextState: ElectionState = isLocalDominant
        ? restoredDecision
          ? restoredDecision.decisionState
          : base.electionState
        : base.electionState;
      const restored: StoredElectionRecord = {
        ...base,
        electionState: nextState,
        outcome: restoredDecision?.decisionState ?? base.outcome,
        winningSessionId: restoredDecision?.winningSessionId ?? base.winningSessionId,
        winningProposalHashHex: restoredDecision
          ? slot.winningProposalHash
          : base.winningProposalHashHex,
        prekeyId: restoredDecision?.prekeyId ?? base.prekeyId,
        signedDecisionB64: slot.signedDecisionB64 ?? base.signedDecisionB64,
        relayCreatedAtMs: slot.proposalCreatedAtMs,
        relayExpiresAtMs: slot.expiresAtMs,
        relayTimeSigB64: slot.relayTimeSig,
      };
      const dbWrite = await openElectionIdb(dbName);
      try {
        await idbWriteOne(dbWrite, STORE_ELECTIONS, restored);
      } finally {
        dbWrite.close();
      }
      return restored;
    }

    // slot.slotStatus === "COMMIT_LOCKED"
    if (!slot.commitEvidence) {
      throw new SessionElectionError(
        "CAS_MISSING_COMMIT_EVIDENCE",
        "Relay CAS reported COMMIT_LOCKED without RelayCommitEvidence; failing closed.",
      );
    }

    const firstCommitBytes = base64ToBytes(slot.commitEvidence.payloadBytes);
    const computedFirstHash = bytesToHex(await sha256(firstCommitBytes));
    if (computedFirstHash !== slot.commitEvidence.payloadHash) {
      throw new SessionElectionError(
        "CAS_CORRUPTED_COMMIT_EVIDENCE",
        "RelayCommitEvidence payloadHash mismatch.",
      );
    }
    const firstFrame = deserializeCommitFramePayload(firstCommitBytes);
    const firstFromLocal = bytesEqual(firstFrame.senderId, localId);
    const firstExpectedRoot = firstFromLocal
      ? null
      : options.remoteRootSigningPubKey;
    if (!firstFromLocal) {
      const validPeerCommit = await verifyCommitFrame(
        firstFrame,
        firstExpectedRoot!,
        nowFn(),
      );
      if (!validPeerCommit || bytesToHex(firstFrame.winningProposalHash) !== slot.winningProposalHash) {
        throw new SessionElectionError(
          "CAS_INVALID_PEER_COMMIT",
          "Stored peer SESSION_COMMIT in RelayCommitEvidence failed signature check.",
        );
      }
    }

    let remoteCommitB64 = firstFromLocal ? base.remoteCommitPayloadB64 : slot.commitEvidence.payloadBytes;
    let localCommitB64 = firstFromLocal ? slot.commitEvidence.payloadBytes : base.localCommitPayloadB64;
    let remoteEphHex = firstFromLocal ? base.remoteEphPubHex : bytesToHex(firstFrame.senderEphemeralPub);

    if (slot.commitEvidence.secondPayloadBytes) {
      const secondBytes = base64ToBytes(slot.commitEvidence.secondPayloadBytes);
      const secondFrame = deserializeCommitFramePayload(secondBytes);
      const secondFromLocal = bytesEqual(secondFrame.senderId, localId);
      if (!secondFromLocal) {
        const validSecond = await verifyCommitFrame(
          secondFrame,
          options.remoteRootSigningPubKey,
          nowFn(),
        );
        if (!validSecond || bytesToHex(secondFrame.winningProposalHash) !== slot.winningProposalHash) {
          throw new SessionElectionError(
            "CAS_INVALID_SECOND_COMMIT",
            "Stored second SESSION_COMMIT failed signature check.",
          );
        }
        remoteCommitB64 = slot.commitEvidence.secondPayloadBytes;
        remoteEphHex = bytesToHex(secondFrame.senderEphemeralPub);
      } else {
        localCommitB64 = slot.commitEvidence.secondPayloadBytes;
      }
    }

    const bothPresentAndVerified = Boolean(localCommitB64 && remoteCommitB64);

    const committedRec: StoredElectionRecord = {
      ...base,
      electionState: "COMMITTED",
      hasPendingProposal: false,
      bothCommitsVerified: bothPresentAndVerified,
      outcome: firstFrame.outcome,
      winningSessionId: firstFrame.winningSessionId,
      winningProposalHashHex: slot.winningProposalHash,
      prekeyId: firstFrame.prekeyId,
      remoteEphPubHex: remoteEphHex,
      localCommitPayloadB64: localCommitB64,
      remoteCommitPayloadB64: remoteCommitB64,
      relayCreatedAtMs: slot.proposalCreatedAtMs,
      relayExpiresAtMs: slot.expiresAtMs,
      relayTimeSigB64: slot.relayTimeSig,
    };

    const dbWrite = await openElectionIdb(dbName);
    try {
      await idbWriteOne(dbWrite, STORE_ELECTIONS, committedRec);
    } finally {
      dbWrite.close();
    }

    return committedRec;
  }

  /**
   * Executes all cryptographic derivations OUTSIDE IndexedDB, then executes ONE
   * atomic `readwrite` transaction across `elections`, `peerSessions`, and `consumedPrekeys`.
   */
  async function finalizeActivationAtomically(
    rec: StoredElectionRecord,
    faultHooks?: ElectionFaultHooks,
  ): Promise<StoredElectionRecord> {
    if (!rec.bothCommitsVerified) {
      throw new SessionElectionError(
        "ACTIVATION_REQUIRES_BOTH_COMMITS",
        "Cannot transition COMMITTED -> ACTIVATED while bothCommitsVerified is false.",
      );
    }
    if (
      !rec.winningSessionId ||
      !rec.winningProposalHashHex ||
      !rec.prekeyId ||
      !rec.localEphPubHex ||
      !rec.localEphPrivHex ||
      !rec.remoteEphPubHex
    ) {
      throw new SessionElectionError(
        "INCOMPLETE_ACTIVATION_MATERIAL",
        "Missing ephemeral key or proposal metadata for atomic activation.",
      );
    }

    const sodium = await initCrypto();
    const gen = BigInt(rec.sessionGeneration);
    const localPub = hexToBytes(rec.localEphPubHex);
    const localPriv = hexToBytes(rec.localEphPrivHex);
    const remotePub = hexToBytes(rec.remoteEphPubHex);
    const winningProposalHash = hexToBytes(rec.winningProposalHashHex);

    const dominantEphemeralPub = isLocalDominant ? localPub : remotePub;
    const subordinateEphemeralPub = isLocalDominant ? remotePub : localPub;

    let rk0: Uint8Array | undefined;
    let activatedRatchet: DoubleRatchetSession;
    try {
      // 1. All X25519 + Transcript_final CBOR + HKDF outside IndexedDB!
      const derived = await deriveElectionRootKey({
        sessionGeneration: gen,
        winningSessionId: rec.winningSessionId,
        winningProposalHash,
        dominantId,
        subordinateId,
        dominantEphemeralPub,
        subordinateEphemeralPub,
        localPeerId: localId,
        localEphemeralPriv: localPriv,
        localEphemeralPub: localPub,
        remoteEphemeralPub: remotePub,
      });
      rk0 = derived.rk0;
      activatedRatchet = await deriveActivatedDoubleRatchetFromElection({
        rk0,
        isLocalDominant: derived.isLocalDominant,
        remotePubKey: peerHex,
        localEphemeralKeyPair: { publicKey: localPub, privateKey: localPriv },
        remoteEphemeralPub: remotePub,
        sessionId: rec.winningSessionId,
        sessionGeneration: gen,
      });
    } finally {
      zeroMemory(rk0, sodium);
    }

    // 2. Single atomic IndexedDB readwrite transaction across all 3 object stores!
    const db = await openElectionIdb(dbName);
    try {
      const activatedRecord = await new Promise<StoredElectionRecord>((resolve, reject) => {
        const tx = db.transaction(
          [STORE_ELECTIONS, STORE_PEER_SESSIONS, STORE_CONSUMED_PREKEYS],
          "readwrite",
        );
        const electionsStore = tx.objectStore(STORE_ELECTIONS);
        const sessionsStore = tx.objectStore(STORE_PEER_SESSIONS);
        const prekeysStore = tx.objectStore(STORE_CONSUMED_PREKEYS);

        let finalElectionRec: StoredElectionRecord;

        tx.oncomplete = () => resolve(finalElectionRec);
        tx.onerror = () =>
          reject(tx.error || new SessionElectionError("ACTIVATION_TX_FAILED", "IndexedDB activation transaction failed."));
        tx.onabort = () =>
          reject(tx.error || new SessionElectionError("ACTIVATION_TX_ABORTED", "IndexedDB activation transaction aborted."));

        const prekeyCheckReq = prekeysStore.get(rec.prekeyId!);
        prekeyCheckReq.onsuccess = () => {
          const existingPrekey = prekeyCheckReq.result as
            | { prekeyId: string; sessionId: string; sessionGeneration: string }
            | undefined;

          if (existingPrekey) {
            // Idempotent post-commit replay check: if already activated for the EXACT same winningSessionId, return cleanly
            if (
              existingPrekey.sessionId === rec.winningSessionId &&
              existingPrekey.sessionGeneration === rec.sessionGeneration
            ) {
              finalElectionRec = {
                ...rec,
                electionState: "ACTIVATED",
                localEphPrivHex: null,
              };
              electionsStore.put(finalElectionRec);
              return;
            }
            tx.abort();
            reject(
              new SessionElectionError(
                "PREKEY_ALREADY_CONSUMED",
                `Prekey '${rec.prekeyId}' was already consumed; aborting activation.`,
              ),
            );
            return;
          }

          const priorSessionReq = sessionsStore.get(peerHex);
          priorSessionReq.onsuccess = () => {
            const prior = priorSessionReq.result as StoredPeerSessionRecord | undefined;
            const prevNamespace = prior
              ? createResetNamespaceState({
                  sessionGeneration: BigInt(prior.resetNamespace.sessionGeneration),
                  activeSessionId: prior.resetNamespace.activeSessionId,
                  perSessionLastResetCounter: prior.resetNamespace.perSessionLastResetCounter,
                  retiredSessionIds: prior.resetNamespace.retiredSessionIds,
                })
              : createResetNamespaceState();

            const nextNamespace = activateSessionInResetNamespace(prevNamespace, {
              sessionGeneration: gen,
              sessionId: rec.winningSessionId!,
            });

            finalElectionRec = {
              ...rec,
              electionState: "ACTIVATED",
              hasPendingProposal: false,
              bothCommitsVerified: true,
              localEphPrivHex: null,
            };

            const nextPeerSession: StoredPeerSessionRecord = {
              peerHex,
              activeSessionId: rec.winningSessionId!,
              sessionGeneration: gen.toString(),
              winningProposalHashHex: rec.winningProposalHashHex!,
              prekeyId: rec.prekeyId!,
              lastResetCounter: 0,
              resetNamespace: {
                sessionGeneration: nextNamespace.sessionGeneration.toString(),
                activeSessionId: nextNamespace.activeSessionId,
                perSessionLastResetCounter: nextNamespace.perSessionLastResetCounter,
                retiredSessionIds: nextNamespace.retiredSessionIds,
              },
              ratchetState: {
                remotePubKey: activatedRatchet.remotePubKey,
                rootKeyHex: bytesToHex(activatedRatchet.rootKey),
                dhSendPrivHex: bytesToHex(activatedRatchet.dhSendPrivateKey),
                dhSendPubHex: bytesToHex(activatedRatchet.dhSendPublicKey),
                dhRecvPubHex: activatedRatchet.dhRecvPublicKey
                  ? bytesToHex(activatedRatchet.dhRecvPublicKey)
                  : null,
                sendChainKeyHex: bytesToHex(activatedRatchet.sendChainKey),
                receiveChainKeyHex: bytesToHex(activatedRatchet.receiveChainKey),
                sendCounter: activatedRatchet.sendCounter,
                receiveCounter: activatedRatchet.receiveCounter,
                prevSendChainLength: activatedRatchet.prevSendChainLength,
              },
            };

            electionsStore.put(finalElectionRec);
            sessionsStore.put(nextPeerSession);

            if (faultHooks?.midActivationTx) {
              // Fault injection mid-transaction BEFORE consumedPrekeys write completes (T-59):
              // throwing or calling tx.abort() must roll back electionsStore and sessionsStore too!
              faultHooks.midActivationTx(tx);
            }

            prekeysStore.put({
              prekeyId: rec.prekeyId!,
              sessionId: rec.winningSessionId!,
              sessionGeneration: gen.toString(),
              consumedAtMs: Date.now(),
            });
          };
        };
      });

      zeroMemory(localPriv, sodium);
      zeroMemory(activatedRatchet.rootKey, sodium);
      zeroMemory(activatedRatchet.dhSendPrivateKey, sodium);
      zeroMemory(activatedRatchet.sendChainKey, sodium);
      zeroMemory(activatedRatchet.receiveChainKey, sodium);

      return activatedRecord;
    } finally {
      db.close();
    }
  }

  /**
   * Initiates a new session proposal for `expectedNextGeneration`:
   * - Reconciles with Relay CAS first if `UNDECIDED`.
   * - If Dominant: signs `ElectionDecision(PROPOSED_DOMINANT)`, persists to Relay CAS + IDB
   *   BEFORE transmitting `SESSION_PROPOSE` (`electionState = "PROPOSED_DOMINANT"`).
   * - If Subordinate: keeps `electionState = "UNDECIDED"` with `hasPendingProposal = true`,
   *   registers stamped proposal time from Relay CAS, persists pending state to IDB,
   *   and transmits `SESSION_PROPOSE`.
   */
  async function initiateProposal(params: {
    sessionId: string;
    prekeyId: string;
    ephemeralKeyPair?: { publicKey: Uint8Array; privateKey: Uint8Array };
  }): Promise<{ record: StoredElectionRecord; transmittedFrame: SessionProposalFrame | null }> {
    const sodium = await initCrypto();
    const db = await openElectionIdb(dbName);
    let expectedGen: bigint;
    try {
      expectedGen = await getExpectedNextGeneration(db);
    } finally {
      db.close();
    }

    const reconciled = await reconcileFromRelayCas(expectedGen);
    if (reconciled.electionState !== "UNDECIDED") {
      return { record: reconciled, transmittedFrame: null };
    }

    const eph = params.ephemeralKeyPair
      ? {
          publicKey: params.ephemeralKeyPair.publicKey.slice(),
          privateKey: params.ephemeralKeyPair.privateKey.slice(),
        }
      : sodium.crypto_box_keypair();

    const proposalHash = await computeCanonicalProposalHash({
      sessionGeneration: expectedGen,
      sessionId: params.sessionId,
      proposerId: localId,
      responderId: remoteId,
      proposerEphemeralPub: eph.publicKey,
      prekeyId: params.prekeyId,
    });

    const unsignedFrame: Omit<SessionProposalFrame, "signature"> = {
      type: "SESSION_PROPOSE",
      sessionGeneration: expectedGen,
      sessionId: params.sessionId,
      proposerId: localId,
      responderId: remoteId,
      proposerEphemeralPub: eph.publicKey,
      prekeyId: params.prekeyId,
      deviceCert: options.localDeviceCert,
      proposalHash,
    };
    const signature = await signMessage(
      buildProposalSigningBytes(unsignedFrame),
      options.localDeviceSigningPrivateKey,
    );

    let signedDecisionB64: string | undefined;
    if (isLocalDominant) {
      const unsignedDecision: Omit<SignedElectionDecision, "signature"> = {
        dominantId,
        subordinateId,
        sessionGeneration: expectedGen,
        decisionState: "PROPOSED_DOMINANT",
        winningSessionId: params.sessionId,
        winningProposalHash: proposalHash,
        prekeyId: params.prekeyId,
      };
      const decSig = await signMessage(
        buildDecisionSigningBytes(unsignedDecision),
        options.localDeviceSigningPrivateKey,
      );
      signedDecisionB64 = serializeSignedDecision({
        ...unsignedDecision,
        signature: decSig,
      });
    }

    // Write-before-transmit Step 1: Relay CAS
    const casRes = await options.casTransport.proposeSession({
      idA: localHex,
      idB: peerHex,
      proposerId: localHex,
      sessionGeneration: expectedGen.toString(),
      proposalHash: bytesToHex(proposalHash),
      signedDecisionB64,
    });

    const relayTimeOk = await verifyRelayTimeSigClient({
      relaySigningPublicKey: options.casTransport.relaySigningPublicKey,
      peerMin: subordinateId,
      peerMax: dominantId,
      sessionGeneration: expectedGen,
      proposalHash: hexToBytes(casRes.winningProposalHash),
      proposalCreatedAtMs: BigInt(casRes.proposalCreatedAtMs),
      expiresAtMs: BigInt(casRes.expiresAtMs),
      relayTimeSig: base64ToBytes(casRes.relayTimeSig),
    });
    if (!relayTimeOk) {
      zeroMemory(eph.privateKey, sodium);
      throw new SessionElectionError(
        "INVALID_RELAY_TIME_SIG",
        "Relay returned invalid relayTimeSig on SESSION_PROPOSE.",
      );
    }

    // If Subordinate proposed AFTER Dominant already recorded a winning proposal in CAS,
    // Subordinate stays UNDECIDED and waits for / yields to Dominant's proposal.
    if (!isLocalDominant && casRes.winningProposalHash !== bytesToHex(proposalHash)) {
      zeroMemory(eph.privateKey, sodium);
      const yieldedRec: StoredElectionRecord = {
        ...reconciled,
        electionState: "UNDECIDED",
        hasPendingProposal: false,
        winningProposalHashHex: casRes.winningProposalHash,
        relayCreatedAtMs: casRes.proposalCreatedAtMs,
        relayExpiresAtMs: casRes.expiresAtMs,
        relayTimeSigB64: casRes.relayTimeSig,
      };
      const dbWrite = await openElectionIdb(dbName);
      try {
        await idbWriteOne(dbWrite, STORE_ELECTIONS, yieldedRec);
      } finally {
        dbWrite.close();
      }
      return { record: yieldedRec, transmittedFrame: null };
    }

    const fullProposalFrame: SessionProposalFrame = {
      ...unsignedFrame,
      proposalCreatedAtMs: BigInt(casRes.proposalCreatedAtMs),
      expiresAtMs: BigInt(casRes.expiresAtMs),
      relayTimeSig: base64ToBytes(casRes.relayTimeSig),
      signature,
    };

    // Write-before-transmit Step 2: IndexedDB
    const nextRec: StoredElectionRecord = {
      ...reconciled,
      electionState: isLocalDominant ? "PROPOSED_DOMINANT" : "UNDECIDED",
      hasPendingProposal: !isLocalDominant,
      outcome: isLocalDominant ? "PROPOSED_DOMINANT" : null,
      winningSessionId: params.sessionId,
      winningProposalHashHex: bytesToHex(proposalHash),
      prekeyId: params.prekeyId,
      localEphPubHex: bytesToHex(eph.publicKey),
      localEphPrivHex: bytesToHex(eph.privateKey),
      pendingProposalFrameB64: serializeProposalFrame(fullProposalFrame),
      signedDecisionB64: signedDecisionB64 ?? null,
      relayCreatedAtMs: casRes.proposalCreatedAtMs,
      relayExpiresAtMs: casRes.expiresAtMs,
      relayTimeSigB64: casRes.relayTimeSig,
    };

    const dbWrite = await openElectionIdb(dbName);
    try {
      await idbWriteOne(dbWrite, STORE_ELECTIONS, nextRec);
    } finally {
      dbWrite.close();
      zeroMemory(eph.privateKey, sodium);
    }

    // Step 3: Transmit after both Relay CAS and IDB writes succeeded
    await options.sendFrameToPeer(fullProposalFrame);
    return { record: nextRec, transmittedFrame: fullProposalFrame };
  }

  async function buildAndSignCommit(params: {
    sessionGeneration: bigint;
    winningSessionId: string;
    winningProposalHash: Uint8Array;
    outcome: "PROPOSED_DOMINANT" | "ENDORSED_SUBORDINATE";
    localEphPub: Uint8Array;
    prekeyId: string;
  }): Promise<SessionCommitFrame> {
    const unsigned: Omit<SessionCommitFrame, "signature"> = {
      type: "SESSION_COMMIT",
      sessionGeneration: params.sessionGeneration,
      winningSessionId: params.winningSessionId,
      winningProposalHash: params.winningProposalHash,
      outcome: params.outcome,
      senderId: localId,
      senderEphemeralPub: params.localEphPub,
      prekeyId: params.prekeyId,
      deviceCert: options.localDeviceCert,
    };
    const signature = await signMessage(
      buildCommitSigningBytes(unsigned),
      options.localDeviceSigningPrivateKey,
    );
    return { ...unsigned, signature };
  }

  /**
   * Handles an inbound `SESSION_PROPOSE` frame:
   * - Drops delayed proposals if that generation is already `ACTIVATED` or `ABORTED` (`T-52`).
   * - Rejects arbitrary generation jumps (`gen !== expectedNextGen`, `T-44`) or invalid `Cert_i` (`T-44`).
   * - If Local is Dominant:
   *   - If already `PROPOSED_DOMINANT` (or `COMMITTED`): ignores Subordinate's crossing proposal (`T-45`, `T-49`); Dominant's proposal wins.
   *   - If `UNDECIDED`: endorses Subordinate (`Outcome 2: ENDORSED_SUBORDINATE`), generates `responderEphPub`, writes signed decision + commit to Relay CAS (`COMMIT_LOCKED` -> `COMMITTED`) and IDB BEFORE transmitting `SESSION_COMMIT(responderEphPub)`.
   * - If Local is Subordinate:
   *   - Yields any pending Subordinate proposal (`hasPendingProposal = true`) to Dominant's valid proposal (`Outcome 1`), generates `responderEphPub`, persists to Relay CAS (`COMMIT_LOCKED` -> `COMMITTED`) and IDB, and transmits `SESSION_COMMIT(responderEphPub)`.
   */
  async function handleIncomingProposal(
    frame: SessionProposalFrame,
    responderEphemeralKeyPair?: { publicKey: Uint8Array; privateKey: Uint8Array },
  ): Promise<{ record: StoredElectionRecord; transmittedCommit: SessionCommitFrame | null }> {
    const sodium = await initCrypto();
    const db = await openElectionIdb(dbName);
    let expectedGen: bigint;
    let existingRec: StoredElectionRecord | null;
    try {
      expectedGen = await getExpectedNextGeneration(db);
      existingRec = await idbReadOne<StoredElectionRecord>(
        db,
        STORE_ELECTIONS,
        electionKey(frame.sessionGeneration),
      );
    } finally {
      db.close();
    }

    // T-52: Drop delayed proposals arriving after generation already activated or aborted
    if (
      frame.sessionGeneration < expectedGen ||
      existingRec?.electionState === "ACTIVATED" ||
      existingRec?.electionState === "ABORTED"
    ) {
      return {
        record: existingRec ?? { ...makeInitialRecord(frame.sessionGeneration), electionState: "ACTIVATED" },
        transmittedCommit: null,
      };
    }

    // T-44: Reject arbitrary sessionGeneration jumps (e.g., current + 10)
    if (frame.sessionGeneration !== expectedGen) {
      throw new SessionElectionError(
        "INVALID_GENERATION_JUMP",
        `Rejected sessionGeneration ${frame.sessionGeneration.toString()}; expected ${expectedGen.toString()}.`,
      );
    }

    // T-44: Verify Cert_i, proposalHash, Ed25519 signature, and relayTimeSig
    const validProposal = await verifyProposalFrame(
      frame,
      options.remoteRootSigningPubKey,
      options.casTransport.relaySigningPublicKey,
      nowFn(),
    );
    if (!validProposal) {
      throw new SessionElectionError(
        "INVALID_PROPOSAL_OR_CERT",
        "Incoming SESSION_PROPOSE failed Cert_i, proposalHash, or relayTimeSig verification.",
      );
    }

    let rec = existingRec ?? (await reconcileFromRelayCas(expectedGen));
    if (rec.electionState === "ACTIVATED" || rec.electionState === "ABORTED") {
      return { record: rec, transmittedCommit: null };
    }

    if (isLocalDominant) {
      // Crossing proposals: Dominant already persisted PROPOSED_DOMINANT -> Dominant wins; ignore Subordinate's proposal
      if (
        rec.electionState === "PROPOSED_DOMINANT" ||
        rec.electionState === "ENDORSED_SUBORDINATE" ||
        rec.electionState === "COMMITTED"
      ) {
        return { record: rec, transmittedCommit: null };
      }

      // Outcome 2 (ENDORSED_SUBORDINATE): Dominant is UNDECIDED and endorses Subordinate's proposal!
      const responderEph = responderEphemeralKeyPair
        ? {
            publicKey: responderEphemeralKeyPair.publicKey.slice(),
            privateKey: responderEphemeralKeyPair.privateKey.slice(),
          }
        : sodium.crypto_box_keypair();

      const unsignedDecision: Omit<SignedElectionDecision, "signature"> = {
        dominantId,
        subordinateId,
        sessionGeneration: expectedGen,
        decisionState: "ENDORSED_SUBORDINATE",
        winningSessionId: frame.sessionId,
        winningProposalHash: frame.proposalHash,
        prekeyId: frame.prekeyId,
      };
      const decSig = await signMessage(
        buildDecisionSigningBytes(unsignedDecision),
        options.localDeviceSigningPrivateKey,
      );
      const signedDecisionB64 = serializeSignedDecision({
        ...unsignedDecision,
        signature: decSig,
      });

      const commitFrame = await buildAndSignCommit({
        sessionGeneration: expectedGen,
        winningSessionId: frame.sessionId,
        winningProposalHash: frame.proposalHash,
        outcome: "ENDORSED_SUBORDINATE",
        localEphPub: responderEph.publicKey,
        prekeyId: frame.prekeyId,
      });
      const commitPayloadBytes = serializeCommitFramePayload(commitFrame);
      const commitPayloadB64 = bytesToBase64(commitPayloadBytes);

      // Persist ENDORSED_SUBORDINATE before Relay CAS commit-lock
      const endorsedRec: StoredElectionRecord = {
        ...rec,
        electionState: "ENDORSED_SUBORDINATE",
        hasPendingProposal: false,
        bothCommitsVerified: false,
        outcome: "ENDORSED_SUBORDINATE",
        winningSessionId: frame.sessionId,
        winningProposalHashHex: bytesToHex(frame.proposalHash),
        prekeyId: frame.prekeyId,
        localEphPubHex: bytesToHex(responderEph.publicKey),
        localEphPrivHex: bytesToHex(responderEph.privateKey),
        remoteEphPubHex: bytesToHex(frame.proposerEphemeralPub),
        localCommitPayloadB64: commitPayloadB64,
        signedDecisionB64,
      };
      {
        const dbEndorse = await openElectionIdb(dbName);
        try {
          await idbWriteOne(dbEndorse, STORE_ELECTIONS, endorsedRec);
        } finally {
          dbEndorse.close();
        }
      }

      // Lock COMMIT_LOCKED in Relay CAS (Write-Before-Transmit)
      await options.casTransport.commitSession({
        idA: localHex,
        idB: peerHex,
        senderId: localHex,
        sessionGeneration: expectedGen.toString(),
        proposalHash: bytesToHex(frame.proposalHash),
        payloadBytes: commitPayloadB64,
        signedDecisionB64,
      });

      const committedRec: StoredElectionRecord = {
        ...endorsedRec,
        electionState: "COMMITTED",
        bothCommitsVerified: false,
      };
      {
        const dbCommit = await openElectionIdb(dbName);
        try {
          await idbWriteOne(dbCommit, STORE_ELECTIONS, committedRec);
        } finally {
          dbCommit.close();
          zeroMemory(responderEph.privateKey, sodium);
        }
      }

      await options.sendFrameToPeer(commitFrame);
      return { record: committedRec, transmittedCommit: commitFrame };
    }

    // Local is Subordinate receiving Dominant's SESSION_PROPOSE (Outcome 1: PROPOSED_DOMINANT):
    // Subordinate yields any pending local proposal (zero election authority) and commits to Dominant's proposal!
    if (rec.localEphPrivHex) {
      const stalePriv = hexToBytes(rec.localEphPrivHex);
      zeroMemory(stalePriv, sodium);
    }

    const responderEph = responderEphemeralKeyPair
      ? {
          publicKey: responderEphemeralKeyPair.publicKey.slice(),
          privateKey: responderEphemeralKeyPair.privateKey.slice(),
        }
      : sodium.crypto_box_keypair();

    const commitFrame = await buildAndSignCommit({
      sessionGeneration: expectedGen,
      winningSessionId: frame.sessionId,
      winningProposalHash: frame.proposalHash,
      outcome: "PROPOSED_DOMINANT",
      localEphPub: responderEph.publicKey,
      prekeyId: frame.prekeyId,
    });
    const commitPayloadB64 = bytesToBase64(serializeCommitFramePayload(commitFrame));

    await options.casTransport.commitSession({
      idA: localHex,
      idB: peerHex,
      senderId: localHex,
      sessionGeneration: expectedGen.toString(),
      proposalHash: bytesToHex(frame.proposalHash),
      payloadBytes: commitPayloadB64,
    });

    const committedSubRec: StoredElectionRecord = {
      ...rec,
      electionState: "COMMITTED",
      hasPendingProposal: false,
      bothCommitsVerified: false,
      outcome: "PROPOSED_DOMINANT",
      winningSessionId: frame.sessionId,
      winningProposalHashHex: bytesToHex(frame.proposalHash),
      prekeyId: frame.prekeyId,
      localEphPubHex: bytesToHex(responderEph.publicKey),
      localEphPrivHex: bytesToHex(responderEph.privateKey),
      remoteEphPubHex: bytesToHex(frame.proposerEphemeralPub),
      localCommitPayloadB64: commitPayloadB64,
    };

    const dbCommit = await openElectionIdb(dbName);
    try {
      await idbWriteOne(dbCommit, STORE_ELECTIONS, committedSubRec);
    } finally {
      dbCommit.close();
      zeroMemory(responderEph.privateKey, sodium);
    }

    await options.sendFrameToPeer(commitFrame);
    return { record: committedSubRec, transmittedCommit: commitFrame };
  }

  /**
   * Handles an inbound `SESSION_COMMIT` frame:
   * - Verifies peer `Cert_i` and Ed25519 commit signature.
   * - Resolves conflicting commits in favor of Dominant (`T-51`).
   * - Emits our matching second `SESSION_COMMIT` if we have not yet sent one
   *   (Dominant in Outcome 1, or Subordinate in Outcome 2), persists to Relay CAS + IDB,
   *   sets `bothCommitsVerified = true`, and runs atomic IDB activation (`ACTIVATED`).
   */
  async function handleIncomingCommit(
    frame: SessionCommitFrame,
    faultHooks?: ElectionFaultHooks,
  ): Promise<{ record: StoredElectionRecord; transmittedCommit: SessionCommitFrame | null }> {
    const validCommit = await verifyCommitFrame(
      frame,
      options.remoteRootSigningPubKey,
      nowFn(),
    );
    if (!validCommit) {
      throw new SessionElectionError(
        "INVALID_COMMIT_OR_CERT",
        "Incoming SESSION_COMMIT failed Cert_i or Ed25519 signature verification.",
      );
    }

    const db = await openElectionIdb(dbName);
    let expectedGen: bigint;
    let rec: StoredElectionRecord | null;
    try {
      expectedGen = await getExpectedNextGeneration(db);
      rec = await idbReadOne<StoredElectionRecord>(
        db,
        STORE_ELECTIONS,
        electionKey(frame.sessionGeneration),
      );
    } finally {
      db.close();
    }

    // Already activated: if post-commit replay arrives, ignore safely
    if (rec?.electionState === "ACTIVATED") {
      return { record: rec, transmittedCommit: null };
    }
    if (frame.sessionGeneration !== expectedGen) {
      throw new SessionElectionError(
        "INVALID_GENERATION_JUMP",
        `Rejected commit for generation ${frame.sessionGeneration.toString()}; expected ${expectedGen.toString()}.`,
      );
    }

    rec = rec ?? (await reconcileFromRelayCas(expectedGen));
    if (rec.electionState === "ABORTED") {
      throw new SessionElectionError("GENERATION_ABORTED", "Generation is already ABORTED.");
    }

    const incomingHashHex = bytesToHex(frame.winningProposalHash);

    // T-51: Conflicting commit check
    if (rec.winningProposalHashHex && rec.winningProposalHashHex !== incomingHashHex) {
      if (isLocalDominant) {
        // Dominant never yields its persisted decision to a conflicting Subordinate commit!
        throw new SessionElectionError(
          "CONFLICTING_SUBORDINATE_COMMIT",
          "Subordinate sent a conflicting SESSION_COMMIT differing from Dominant decision.",
        );
      }
      // Subordinate without a matching pending proposal cannot derive ephemeral DH if it wasn't for its own proposal
      throw new SessionElectionError(
        "UNEXPECTED_PROPOSAL_HASH_IN_COMMIT",
        "Dominant committed to an unknown proposalHash.",
      );
    }

    const remoteCommitB64 = bytesToBase64(serializeCommitFramePayload(frame));
    let transmittedCommit: SessionCommitFrame | null = null;
    let localCommitB64 = rec.localCommitPayloadB64;

    // Need to send our matching final SESSION_COMMIT(proposerEphPub) if we haven't yet
    // (Dominant in Outcome 1, OR Subordinate in Outcome 2)
    if (!localCommitB64) {
      if (!rec.localEphPubHex || !rec.localEphPrivHex) {
        throw new SessionElectionError(
          "MISSING_PROPOSER_EPHEMERAL_KEY",
          "Cannot complete final SESSION_COMMIT without durable local proposer ephemeral key.",
        );
      }
      const finalCommit = await buildAndSignCommit({
        sessionGeneration: expectedGen,
        winningSessionId: frame.winningSessionId,
        winningProposalHash: frame.winningProposalHash,
        outcome: frame.outcome,
        localEphPub: hexToBytes(rec.localEphPubHex),
        prekeyId: frame.prekeyId,
      });
      localCommitB64 = bytesToBase64(serializeCommitFramePayload(finalCommit));

      await options.casTransport.commitSession({
        idA: localHex,
        idB: peerHex,
        senderId: localHex,
        sessionGeneration: expectedGen.toString(),
        proposalHash: incomingHashHex,
        payloadBytes: localCommitB64,
      });

      transmittedCommit = finalCommit;
    }

    const bothVerifiedRec: StoredElectionRecord = {
      ...rec,
      electionState: "COMMITTED",
      hasPendingProposal: false,
      bothCommitsVerified: true,
      outcome: frame.outcome,
      winningSessionId: frame.winningSessionId,
      winningProposalHashHex: incomingHashHex,
      prekeyId: frame.prekeyId,
      remoteEphPubHex: bytesToHex(frame.senderEphemeralPub),
      localCommitPayloadB64: localCommitB64,
      remoteCommitPayloadB64: remoteCommitB64,
    };

    {
      const dbCommit = await openElectionIdb(dbName);
      try {
        await idbWriteOne(dbCommit, STORE_ELECTIONS, bothVerifiedRec);
      } finally {
        dbCommit.close();
      }
    }

    // Activate atomically in IndexedDB BEFORE / WITH idempotent post-commit transmit
    const activated = await finalizeActivationAtomically(bothVerifiedRec, faultHooks);

    if (faultHooks?.postCommitBeforeTransmit) {
      await faultHooks.postCommitBeforeTransmit();
    }

    if (transmittedCommit) {
      await options.sendFrameToPeer(transmittedCommit);
    }

    return { record: activated, transmittedCommit };
  }

  /**
   * Resumes a disconnected or crashed peer against Relay CAS (`T-50`, `T-59` post-commit, `T-63b`):
   * - Reconciles local IDB state with Relay CAS.
   * - If `ACTIVATED` locally and `localCommitPayloadB64` exists, idempotently re-transmits
   *   the final `SESSION_COMMIT` to Relay CAS + peer without re-consuming `prekeyId` (`T-59`).
   * - If Relay CAS is `COMMIT_LOCKED` with Peer 1's commit and local Peer 2 has not sent its
   *   matching commit yet (`bothCommitsVerified === false`, `T-63b`), emits Peer 2's matching
   *   commit from durable local state, sets `bothCommitsVerified = true`, and activates!
   * - If `DECISION_RECORDED` (`PROPOSED_DOMINANT` or Subordinate pending), re-transmits
   *   pending `SESSION_PROPOSE` if needed.
   */
  async function resumeAfterReconnect(faultHooks?: ElectionFaultHooks): Promise<{
    record: StoredElectionRecord;
    retransmittedFrame: SessionProposalFrame | SessionCommitFrame | null;
  }> {
    const db = await openElectionIdb(dbName);
    let currentSession: StoredPeerSessionRecord | null;
    try {
      currentSession = await getCurrentPeerSession(db);
    } finally {
      db.close();
    }

    // Check if most recently activated generation needs post-commit re-transmission (T-59 part 2)
    if (currentSession) {
      const activeGen = BigInt(currentSession.sessionGeneration);
      const activeElection = await getElectionStateSnapshot(activeGen);
      if (activeElection?.electionState === "ACTIVATED" && activeElection.localCommitPayloadB64) {
        const slot = await options.casTransport.getSlot({
          idA: localHex,
          idB: peerHex,
          sessionGeneration: activeGen.toString(),
        });
        if (slot.slotStatus === "COMMIT_LOCKED") {
          const commitFrame = deserializeCommitFramePayload(
            base64ToBytes(activeElection.localCommitPayloadB64),
          );
          await options.casTransport.commitSession({
            idA: localHex,
            idB: peerHex,
            senderId: localHex,
            sessionGeneration: activeGen.toString(),
            proposalHash: activeElection.winningProposalHashHex!,
            payloadBytes: activeElection.localCommitPayloadB64,
          });
          await options.sendFrameToPeer(commitFrame);
          return { record: activeElection, retransmittedFrame: commitFrame };
        }
      }
    }

    const nextGen = currentSession
      ? BigInt(currentSession.sessionGeneration) + BigInt(1)
      : BigInt(1);
    const reconciled = await reconcileFromRelayCas(nextGen);

    if (reconciled.electionState === "COMMITTED") {
      // Case A: Both commits already verified (e.g., mid-activation crash recovery) -> finalize activation!
      if (reconciled.bothCommitsVerified) {
        const activated = await finalizeActivationAtomically(reconciled, faultHooks);
        if (faultHooks?.postCommitBeforeTransmit) {
          await faultHooks.postCommitBeforeTransmit();
        }
        let retransmitted: SessionCommitFrame | null = null;
        if (reconciled.localCommitPayloadB64) {
          retransmitted = deserializeCommitFramePayload(
            base64ToBytes(reconciled.localCommitPayloadB64),
          );
          await options.sendFrameToPeer(retransmitted);
        }
        return { record: activated, retransmittedFrame: retransmitted };
      }

      // Case B (T-63b): Relay recovered COMMIT_LOCKED + Peer 1's commit, and we have NOT sent our commit yet!
      if (!reconciled.localCommitPayloadB64 && reconciled.remoteCommitPayloadB64) {
        const peerCommitFrame = deserializeCommitFramePayload(
          base64ToBytes(reconciled.remoteCommitPayloadB64),
        );
        // Verify bothCommitsVerified is strictly false before emitting our matching commit
        if (reconciled.bothCommitsVerified !== false) {
          throw new SessionElectionError("INVARIANT_VIOLATION", "Expected bothCommitsVerified = false.");
        }
        const { record, transmittedCommit } = await handleIncomingCommit(
          peerCommitFrame,
          faultHooks,
        );
        return { record, retransmittedFrame: transmittedCommit };
      }

      // Case C: We sent the first commit, waiting for peer's second commit -> re-transmit our first commit
      if (reconciled.localCommitPayloadB64 && !reconciled.remoteCommitPayloadB64) {
        const commitFrame = deserializeCommitFramePayload(
          base64ToBytes(reconciled.localCommitPayloadB64),
        );
        await options.sendFrameToPeer(commitFrame);
        return { record: reconciled, retransmittedFrame: commitFrame };
      }
    }

    if (
      (reconciled.electionState === "PROPOSED_DOMINANT" || reconciled.hasPendingProposal) &&
      reconciled.pendingProposalFrameB64
    ) {
      const propFrame = deserializeProposalFrame(reconciled.pendingProposalFrameB64);
      await options.sendFrameToPeer(propFrame);
      return { record: reconciled, retransmittedFrame: propFrame };
    }

    return { record: reconciled, retransmittedFrame: null };
  }

  return {
    isLocalDominant,
    dominantId,
    subordinateId,
    getElectionStateSnapshot,
    isPrekeyConsumed,
    getActivatedRatchetSession,
    reconcileFromRelayCas,
    initiateProposal,
    handleIncomingProposal,
    handleIncomingCommit,
    resumeAfterReconnect,
  };
}
