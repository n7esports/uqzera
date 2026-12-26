import {
  compareBytesLexicographic,
  concatBytes,
  encodeDeterministicCbor,
  toNativeBytes,
} from "./cbor";
import { signMessage, verifySignature } from "./crypto";

const LEAF_PREFIX = Uint8Array.of(0x00);
const NODE_PREFIX = Uint8Array.of(0x01);
const STH_SIG_DOMAIN = new TextEncoder().encode("uqzera:v1.11.3:witness-sth\x00");

async function sha256(data: Uint8Array): Promise<Uint8Array> {
  const copy = new Uint8Array(data.byteLength);
  copy.set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
  const digest = await crypto.subtle.digest("SHA-256", copy.buffer);
  return new Uint8Array(digest);
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) return false;
  let diff = 0;
  for (let i = 0; i < a.byteLength; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

function isPowerOfTwo(n: bigint): boolean {
  return n > BigInt(0) && (n & (n - BigInt(1))) === BigInt(0);
}

function countTrailingZerosBigInt(n: bigint): number {
  let count = 0;
  let v = n;
  while (v > BigInt(0) && (v & BigInt(1)) === BigInt(0)) {
    count += 1;
    v >>= BigInt(1);
  }
  return count;
}

/**
 * RFC 6962 Section 2.1 leaf hash: `SHA-256(0x00 || leafBytes)`.
 */
export async function hashMerkleLeaf(leafBytes: Uint8Array): Promise<Uint8Array> {
  return sha256(concatBytes(LEAF_PREFIX, toNativeBytes(leafBytes)));
}

/**
 * RFC 6962 Section 2.1 interior node hash: `SHA-256(0x01 || left || right)`.
 */
export async function hashMerkleChildren(
  left: Uint8Array,
  right: Uint8Array,
): Promise<Uint8Array> {
  if (left.byteLength !== 32 || right.byteLength !== 32) {
    throw new Error("Merkle interior children must each be 32-byte hashes.");
  }
  return sha256(concatBytes(NODE_PREFIX, toNativeBytes(left), toNativeBytes(right)));
}

/**
 * Computes an exact RFC 6962 Merkle Tree Head (MTH) for `leaves` (supports arbitrary
 * non-power-of-two tree sizes, plus empty tree `SHA-256("")`).
 */
export async function computeMerkleTreeHash(leaves: Uint8Array[]): Promise<Uint8Array> {
  if (leaves.length === 0) {
    return sha256(new Uint8Array(0));
  }
  if (leaves.length === 1) {
    return hashMerkleLeaf(leaves[0]);
  }
  // Largest power of two strictly less than leaves.length
  let k = 1;
  while (k * 2 < leaves.length) {
    k *= 2;
  }
  const left = await computeMerkleTreeHash(leaves.slice(0, k));
  const right = await computeMerkleTreeHash(leaves.slice(k));
  return hashMerkleChildren(left, right);
}

/**
 * Generates an RFC 6962 Section 2.1.1 audit path (inclusion proof) for `leafIndex`
 * in `leaves` (`0 <= leafIndex < leaves.length`).
 */
export async function buildInclusionProof(
  leaves: Uint8Array[],
  leafIndex: number,
): Promise<Uint8Array[]> {
  const n = leaves.length;
  if (!Number.isSafeInteger(leafIndex) || leafIndex < 0 || leafIndex >= n) {
    throw new RangeError("leafIndex out of bounds for buildInclusionProof.");
  }
  if (n === 1) return [];
  let k = 1;
  while (k * 2 < n) {
    k *= 2;
  }
  if (leafIndex < k) {
    const subPath = await buildInclusionProof(leaves.slice(0, k), leafIndex);
    const rightSibling = await computeMerkleTreeHash(leaves.slice(k));
    return [...subPath, rightSibling];
  }
  const subPath = await buildInclusionProof(leaves.slice(k), leafIndex - k);
  const leftSibling = await computeMerkleTreeHash(leaves.slice(0, k));
  return [...subPath, leftSibling];
}

async function buildSubproof(
  m: number,
  leaves: Uint8Array[],
  completeSubtree: boolean,
): Promise<Uint8Array[]> {
  const n = leaves.length;
  if (m === n) {
    if (completeSubtree) return [];
    return [await computeMerkleTreeHash(leaves)];
  }
  let k = 1;
  while (k * 2 < n) {
    k *= 2;
  }
  if (m <= k) {
    const sub = await buildSubproof(m, leaves.slice(0, k), completeSubtree);
    const rightHash = await computeMerkleTreeHash(leaves.slice(k));
    return [...sub, rightHash];
  }
  const sub = await buildSubproof(m - k, leaves.slice(k), false);
  const leftHash = await computeMerkleTreeHash(leaves.slice(0, k));
  return [...sub, leftHash];
}

/**
 * Generates an RFC 6962 Section 2.1.2 consistency proof between `firstSize` and
 * `leaves.length` (`1 <= firstSize <= leaves.length`).
 */
export async function buildConsistencyProof(
  leaves: Uint8Array[],
  firstSize: number,
): Promise<Uint8Array[]> {
  const n = leaves.length;
  if (!Number.isSafeInteger(firstSize) || firstSize < 1 || firstSize > n) {
    throw new RangeError("Invalid firstSize for buildConsistencyProof.");
  }
  return buildSubproof(firstSize, leaves, true);
}

/**
 * RFC 6962 Section 2.1.1 / RFC 9162 Section 2.1.3.2 Inclusion Proof Verifier.
 * Supports arbitrary non-power-of-two `treeSize` and rejects extra or missing path nodes.
 */
export async function verifyInclusionProof(params: {
  leafHash: Uint8Array;
  leafIndex: bigint | number;
  treeSize: bigint | number;
  auditPath: Uint8Array[];
  expectedRootHash: Uint8Array;
}): Promise<boolean> {
  const fn = BigInt(params.leafIndex);
  const snTotal = BigInt(params.treeSize);
  if (
    params.leafHash.byteLength !== 32 ||
    params.expectedRootHash.byteLength !== 32 ||
    fn < BigInt(0) ||
    snTotal <= BigInt(0) ||
    fn >= snTotal ||
    !Array.isArray(params.auditPath)
  ) {
    return false;
  }

  if (snTotal === BigInt(1)) {
    return params.auditPath.length === 0 && bytesEqual(params.leafHash, params.expectedRootHash);
  }

  let idx = fn;
  let lastNode = snTotal - BigInt(1);
  let r = toNativeBytes(params.leafHash);

  for (const rawSibling of params.auditPath) {
    if (!rawSibling || rawSibling.byteLength !== 32) return false;
    if (lastNode === BigInt(0)) {
      // Extra unconsumed sibling nodes in auditPath
      return false;
    }
    const sibling = toNativeBytes(rawSibling);
    if ((idx & BigInt(1)) === BigInt(1) || idx === lastNode) {
      if ((idx & BigInt(1)) === BigInt(1)) {
        r = await hashMerkleChildren(sibling, r);
      } else {
        // idx is even AND idx === lastNode: right-edge promoted node paired with left sibling
        // Wait: when idx is even and idx === lastNode, no right sibling exists at this level,
        // so we shift until idx is odd OR lastNode === 0!
        while ((idx & BigInt(1)) === BigInt(0) && lastNode > BigInt(0)) {
          idx >>= BigInt(1);
          lastNode >>= BigInt(1);
        }
        if (lastNode === BigInt(0)) return false;
        r = await hashMerkleChildren(sibling, r);
      }
    } else {
      r = await hashMerkleChildren(r, sibling);
    }
    idx >>= BigInt(1);
    lastNode >>= BigInt(1);
  }

  // Remaining levels where idx was the lone right-most promoted node (idx === lastNode === 0)
  while (lastNode > BigInt(0)) {
    if (idx !== lastNode) return false;
    idx >>= BigInt(1);
    lastNode >>= BigInt(1);
  }

  return idx === BigInt(0) && lastNode === BigInt(0) && bytesEqual(r, params.expectedRootHash);
}

/**
 * RFC 6962 Section 2.1.2 / RFC 9162 Section 2.1.4.2 Consistency Proof Verifier
 * against a previously trusted Signed Tree Head (`firstSize`, `firstRoot`).
 */
export async function verifyConsistencyProof(params: {
  firstSize: bigint | number;
  secondSize: bigint | number;
  firstRoot: Uint8Array;
  secondRoot: Uint8Array;
  consistencyPath: Uint8Array[];
}): Promise<boolean> {
  const first = BigInt(params.firstSize);
  const second = BigInt(params.secondSize);
  if (
    params.firstRoot.byteLength !== 32 ||
    params.secondRoot.byteLength !== 32 ||
    first < BigInt(0) ||
    second < first ||
    !Array.isArray(params.consistencyPath)
  ) {
    return false;
  }
  if (first === BigInt(0)) {
    return params.consistencyPath.length === 0;
  }
  if (first === second) {
    return (
      params.consistencyPath.length === 0 &&
      bytesEqual(params.firstRoot, params.secondRoot)
    );
  }
  if (params.consistencyPath.length === 0) {
    return false;
  }
  for (const node of params.consistencyPath) {
    if (!node || node.byteLength !== 32) return false;
  }

  const path = isPowerOfTwo(first)
    ? [toNativeBytes(params.firstRoot), ...params.consistencyPath.map(toNativeBytes)]
    : params.consistencyPath.map(toNativeBytes);

  let fn = first - BigInt(1);
  let sn = second - BigInt(1);
  if ((fn & BigInt(1)) === BigInt(1)) {
    const shift = BigInt(countTrailingZerosBigInt(fn + BigInt(1)));
    fn >>= shift;
    sn >>= shift;
  }

  let fr = path[0];
  let sr = path[0];

  for (let i = 1; i < path.length; i += 1) {
    const c = path[i];
    if (sn === BigInt(0)) return false;

    if ((fn & BigInt(1)) === BigInt(1) || fn === sn) {
      fr = await hashMerkleChildren(c, fr);
      sr = await hashMerkleChildren(c, sr);
      while (fn > BigInt(0) && (fn & BigInt(1)) === BigInt(0)) {
        fn >>= BigInt(1);
        sn >>= BigInt(1);
      }
    } else {
      sr = await hashMerkleChildren(sr, c);
    }
    fn >>= BigInt(1);
    sn >>= BigInt(1);
  }

  return (
    sn === BigInt(0) &&
    bytesEqual(fr, params.firstRoot) &&
    bytesEqual(sr, params.secondRoot)
  );
}

export interface SignedTreeHead {
  logId: Uint8Array;
  treeSize: bigint;
  timestampMs: bigint;
  rootHash: Uint8Array;
  signature: Uint8Array;
}

export function buildSthSigningBytes(sth: Omit<SignedTreeHead, "signature">): Uint8Array {
  if (sth.logId.byteLength !== 32 || sth.rootHash.byteLength !== 32) {
    throw new Error("STH logId and rootHash must each be 32 bytes.");
  }
  if (sth.treeSize < BigInt(0) || sth.timestampMs < BigInt(0)) {
    throw new Error("STH treeSize and timestampMs must be non-negative.");
  }
  const cbor = encodeDeterministicCbor(
    new Map<number, unknown>([
      [0, toNativeBytes(sth.logId)],
      [1, sth.treeSize],
      [2, sth.timestampMs],
      [3, toNativeBytes(sth.rootHash)],
    ]),
  );
  return concatBytes(STH_SIG_DOMAIN, cbor);
}

export async function signTreeHead(
  sth: Omit<SignedTreeHead, "signature">,
  witnessSigningPrivateKey: Uint8Array,
): Promise<SignedTreeHead> {
  const sig = await signMessage(buildSthSigningBytes(sth), witnessSigningPrivateKey);
  return {
    ...sth,
    logId: toNativeBytes(sth.logId),
    rootHash: toNativeBytes(sth.rootHash),
    signature: sig,
  };
}

export async function verifySignedTreeHead(
  sth: SignedTreeHead,
  pinnedWitnessPub: Uint8Array,
): Promise<boolean> {
  if (
    !sth ||
    pinnedWitnessPub.byteLength !== 32 ||
    sth.logId.byteLength !== 32 ||
    sth.rootHash.byteLength !== 32 ||
    sth.signature.byteLength !== 64 ||
    sth.treeSize < BigInt(0) ||
    sth.timestampMs < BigInt(0)
  ) {
    return false;
  }
  try {
    return await verifySignature(
      buildSthSigningBytes(sth),
      toNativeBytes(sth.signature),
      toNativeBytes(pinnedWitnessPub),
    );
  } catch {
    return false;
  }
}

export interface EquivocationEvidence {
  reason: "SPLIT_VIEW_SAME_SIZE" | "CONSISTENCY_PROOF_FAILED" | "TREE_SIZE_ROLLBACK";
  witnessPub: Uint8Array;
  priorSth: SignedTreeHead;
  conflictingSth: SignedTreeHead;
}

/**
 * C-12 / C-17 / T-31 Witness Equivocation Detector:
 * Verifies both STH signatures under `pinnedWitnessPub`, then detects split-view
 * equivocation (same treeSize with different rootHash, treeSize regression at newer
 * timestamp, or failed RFC 6962 consistency proof).
 */
export async function detectWitnessEquivocation(params: {
  pinnedWitnessPub: Uint8Array;
  priorSth: SignedTreeHead;
  candidateSth: SignedTreeHead;
  consistencyPath?: Uint8Array[];
}): Promise<EquivocationEvidence | null> {
  const [validPrior, validCandidate] = await Promise.all([
    verifySignedTreeHead(params.priorSth, params.pinnedWitnessPub),
    verifySignedTreeHead(params.candidateSth, params.pinnedWitnessPub),
  ]);
  if (!validPrior || !validCandidate) {
    throw new Error("Cannot evaluate equivocation on an unauthenticated STH.");
  }
  if (compareBytesLexicographic(params.priorSth.logId, params.candidateSth.logId) !== 0) {
    throw new Error("STH logId mismatch.");
  }

  if (params.candidateSth.treeSize === params.priorSth.treeSize) {
    if (!bytesEqual(params.candidateSth.rootHash, params.priorSth.rootHash)) {
      return {
        reason: "SPLIT_VIEW_SAME_SIZE",
        witnessPub: toNativeBytes(params.pinnedWitnessPub),
        priorSth: params.priorSth,
        conflictingSth: params.candidateSth,
      };
    }
    return null;
  }

  if (params.candidateSth.treeSize < params.priorSth.treeSize) {
    if (params.candidateSth.timestampMs >= params.priorSth.timestampMs) {
      return {
        reason: "TREE_SIZE_ROLLBACK",
        witnessPub: toNativeBytes(params.pinnedWitnessPub),
        priorSth: params.priorSth,
        conflictingSth: params.candidateSth,
      };
    }
    const consistentReverse = await verifyConsistencyProof({
      firstSize: params.candidateSth.treeSize,
      secondSize: params.priorSth.treeSize,
      firstRoot: params.candidateSth.rootHash,
      secondRoot: params.priorSth.rootHash,
      consistencyPath: params.consistencyPath ?? [],
    });
    if (!consistentReverse) {
      return {
        reason: "CONSISTENCY_PROOF_FAILED",
        witnessPub: toNativeBytes(params.pinnedWitnessPub),
        priorSth: params.priorSth,
        conflictingSth: params.candidateSth,
      };
    }
    return null;
  }

  const consistent = await verifyConsistencyProof({
    firstSize: params.priorSth.treeSize,
    secondSize: params.candidateSth.treeSize,
    firstRoot: params.priorSth.rootHash,
    secondRoot: params.candidateSth.rootHash,
    consistencyPath: params.consistencyPath ?? [],
  });
  if (!consistent) {
    return {
      reason: "CONSISTENCY_PROOF_FAILED",
      witnessPub: toNativeBytes(params.pinnedWitnessPub),
      priorSth: params.priorSth,
      conflictingSth: params.candidateSth,
    };
  }
  return null;
}

export type WitnessEvaluationStatus =
  | "WITNESSED"
  | "UNWITNESSED"
  | "EQUIVOCATION_DETECTED"
  | "INVALID_STH_SIGNATURE";

export interface WitnessCheckpointEvaluation {
  status: WitnessEvaluationStatus;
  errorCode:
    | null
    | "WITNESS_INCLUSION_FAILED"
    | "WITNESS_EQUIVOCATION"
    | "WITNESS_STH_INVALID";
  warning: string | null;
  trustedSth: SignedTreeHead | null;
  equivocationEvidence: EquivocationEvidence | null;
}

/**
 * C-12 / C-17 / T-37 Checkpoint Witness Proof Evaluator:
 * - Verifies Ed25519 STH against `pinnedWitnessPub`.
 * - Verifies consistency against `priorTrustedSth` (detecting equivocation).
 * - Verifies RFC 6962 inclusion proof for `checkpointBytes` at `leafIndex`.
 * - If STH is valid/consistent but `inclusionProof` is missing or invalid, records
 *   `WITNESS_INCLUSION_FAILED`, degrades checkpoint status to `"UNWITNESSED"`, and
 *   surfaces an explicit warning.
 */
export async function evaluateCheckpointWitnessProof(params: {
  checkpointBytes: Uint8Array;
  pinnedWitnessPub: Uint8Array;
  sth: SignedTreeHead;
  leafIndex?: bigint | number | null;
  inclusionProof?: Uint8Array[] | null;
  priorTrustedSth?: SignedTreeHead | null;
  consistencyProof?: Uint8Array[] | null;
}): Promise<WitnessCheckpointEvaluation> {
  const sthValid = await verifySignedTreeHead(params.sth, params.pinnedWitnessPub);
  if (!sthValid) {
    return {
      status: "INVALID_STH_SIGNATURE",
      errorCode: "WITNESS_STH_INVALID",
      warning: "Witness Signed Tree Head failed Ed25519 signature verification.",
      trustedSth: params.priorTrustedSth ?? null,
      equivocationEvidence: null,
    };
  }

  if (params.priorTrustedSth) {
    const equivocation = await detectWitnessEquivocation({
      pinnedWitnessPub: params.pinnedWitnessPub,
      priorSth: params.priorTrustedSth,
      candidateSth: params.sth,
      consistencyPath: params.consistencyProof ?? [],
    });
    if (equivocation) {
      return {
        status: "EQUIVOCATION_DETECTED",
        errorCode: "WITNESS_EQUIVOCATION",
        warning: `Witness equivocation detected (${equivocation.reason}); checkpoint rejected.`,
        trustedSth: params.priorTrustedSth,
        equivocationEvidence: equivocation,
      };
    }
  }

  if (
    params.leafIndex === undefined ||
    params.leafIndex === null ||
    !Array.isArray(params.inclusionProof)
  ) {
    return {
      status: "UNWITNESSED",
      errorCode: "WITNESS_INCLUSION_FAILED",
      warning: "Witness returned a valid STH without an inclusion proof; checkpoint degraded to unwitnessed.",
      trustedSth: params.priorTrustedSth ?? null,
      equivocationEvidence: null,
    };
  }

  const leafHash = await hashMerkleLeaf(params.checkpointBytes);
  const inclusionValid = await verifyInclusionProof({
    leafHash,
    leafIndex: params.leafIndex,
    treeSize: params.sth.treeSize,
    auditPath: params.inclusionProof,
    expectedRootHash: params.sth.rootHash,
  });

  if (!inclusionValid) {
    return {
      status: "UNWITNESSED",
      errorCode: "WITNESS_INCLUSION_FAILED",
      warning: "Witness RFC 6962 inclusion proof failed verification; checkpoint degraded to unwitnessed.",
      trustedSth: params.priorTrustedSth ?? null,
      equivocationEvidence: null,
    };
  }

  return {
    status: "WITNESSED",
    errorCode: null,
    warning: null,
    trustedSth: params.sth,
    equivocationEvidence: null,
  };
}
