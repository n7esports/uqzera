// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { describe, expect, it, vi } from "vitest";
import {
  buildRelayTimeSigTranscript,
  compareBytesLexicographic,
  decodeDeterministicCbor,
} from "../cbor";
import { generateIdentity, initCrypto, signMessage } from "../crypto";
import {
  AllZeroDhError,
  buildFinalElectionTranscript,
  computeCompositePeerId,
  decryptDoubleRatchetMessage,
  deriveElectionRootKey,
  encryptDoubleRatchetMessage,
  ResetCounterRejectionError,
  resolvePeerDominance,
  signPeerDeviceCertificate,
  type PeerDeviceCertificate,
} from "../protocol";
import { WebSocketRelayClient } from "../relay/relayClient";
import {
  base64ToBytes,
  bytesToBase64,
  bytesToHex,
  computeCanonicalProposalHash,
  createSessionElectionCoordinator,
  hexToBytes,
  serializeCommitFramePayload,
  SessionElectionError,
  type RelayCasSlotView,
  type RelayCasTransport,
  type SessionCommitFrame,
  type SessionProposalFrame,
} from "../sessionElection";
import {
  buildConsistencyProof,
  buildInclusionProof,
  computeMerkleTreeHash,
  evaluateCheckpointWitnessProof,
  signTreeHead,
  verifyConsistencyProof,
  verifyInclusionProof,
  hashMerkleLeaf,
} from "../witness";
import { useVaultStore } from "../../store/useVaultStore";
import { useSessionStore } from "../../store/useSessionStore";

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  const digest = await crypto.subtle.digest("SHA-256", copy.buffer);
  return bytesToHex(new Uint8Array(digest));
}

async function makePeerBundle(vaultFill: number, deviceFill: number) {
  const rootIdentity = await generateIdentity();
  const deviceIdentity = await generateIdentity();
  const vaultId = new Uint8Array(16).fill(vaultFill);
  const deviceId = new Uint8Array(16).fill(deviceFill);
  const compositePeerId = computeCompositePeerId(vaultId, deviceId);
  const cert: PeerDeviceCertificate = await signPeerDeviceCertificate(
    {
      vaultId,
      deviceId,
      deviceSigningPubKey: deviceIdentity.signingPublicKey,
      deviceEncryptionPubKey: deviceIdentity.encryptionPublicKey,
      issuedEpoch: BigInt(1),
      expiresAtMs: BigInt(Date.now() + 3_600_000),
    },
    rootIdentity.signingPrivateKey,
  );
  return {
    rootIdentity,
    deviceIdentity,
    vaultId,
    deviceId,
    compositePeerId,
    peerHex: bytesToHex(compositePeerId),
    cert,
  };
}

/**
 * Linearizable in-memory Relay CAS test harness implementing the exact Phase 2
 * server semantics (Ed25519 relayTimeSig over RFC 8949 CBOR_det, atomic COMMIT_LOCKED
 * evidence, duplicate idempotency vs conflict rejection, and fault injection).
 */
async function createLinearizableMockCas(clock = () => BigInt(Date.now())) {
  const relayIdentity = await generateIdentity();
  const slots = new Map<string, RelayCasSlotView>();
  let offline = false;
  let corruptRelaySig = false;

  function canonicalPair(idA: string, idB: string): { peerMin: string; peerMax: string } {
    const bufA = hexToBytes(idA);
    const bufB = hexToBytes(idB);
    return compareBytesLexicographic(bufA, bufB) < 0
      ? { peerMin: idA, peerMax: idB }
      : { peerMin: idB, peerMax: idA };
  }

  function slotKey(peerMin: string, peerMax: string, gen: string): string {
    return `${peerMin}:${peerMax}:${gen}`;
  }

  const transport: RelayCasTransport = {
    relaySigningPublicKey: relayIdentity.signingPublicKey,

    async getSlot({ idA, idB, sessionGeneration }) {
      if (offline) throw new Error("503 SERVICE_UNAVAILABLE");
      const { peerMin, peerMax } = canonicalPair(idA, idB);
      const found = slots.get(slotKey(peerMin, peerMax, sessionGeneration));
      if (!found) {
        return {
          peerMin,
          peerMax,
          sessionGeneration,
          slotStatus: "OPEN",
          winningProposalHash: null,
          proposalCreatedAtMs: null,
          expiresAtMs: null,
          relayTimeSig: null,
          signedDecisionB64: null,
          commitEvidence: null,
        };
      }
      if (corruptRelaySig && found.relayTimeSig) {
        const bad = base64ToBytes(found.relayTimeSig);
        bad[0] ^= 0xff;
        return { ...found, relayTimeSig: bytesToBase64(bad) };
      }
      return structuredClone(found);
    },

    async proposeSession({ idA, idB, sessionGeneration, proposalHash, signedDecisionB64 }) {
      if (offline) throw new Error("503 SERVICE_UNAVAILABLE");
      const { peerMin, peerMax } = canonicalPair(idA, idB);
      const key = slotKey(peerMin, peerMax, sessionGeneration);
      const existing = slots.get(key);

      if (existing && existing.slotStatus !== "OPEN") {
        if (existing.slotStatus === "COMMIT_LOCKED") {
          throw new Error("409 GENERATION_COMMIT_LOCKED");
        }
        if (existing.slotStatus === "ABORTED") {
          throw new Error("409 GENERATION_ABORTED");
        }
        // If Dominant now records an authoritative signedDecision over an earlier Subordinate OPEN->DECISION_RECORDED,
        // or if Subordinate proposed second:
        if (signedDecisionB64 && !existing.signedDecisionB64) {
          // Dominant's authoritative decision wins if slot hasn't COMMIT_LOCKED yet
          const now = clock();
          const exp = now + BigInt(60_000);
          const transcript = buildRelayTimeSigTranscript({
            peerMin: hexToBytes(peerMin),
            peerMax: hexToBytes(peerMax),
            sessionGeneration: BigInt(sessionGeneration),
            proposalHash: hexToBytes(proposalHash),
            proposalCreatedAtMs: now,
            expiresAtMs: exp,
          });
          const sig = await signMessage(transcript, relayIdentity.signingPrivateKey);
          const updated: RelayCasSlotView = {
            peerMin,
            peerMax,
            sessionGeneration,
            slotStatus: "DECISION_RECORDED",
            winningProposalHash: proposalHash,
            proposalCreatedAtMs: now.toString(),
            expiresAtMs: exp.toString(),
            relayTimeSig: bytesToBase64(sig),
            signedDecisionB64,
            commitEvidence: null,
          };
          slots.set(key, updated);
          return {
            slotStatus: "DECISION_RECORDED",
            winningProposalHash: updated.winningProposalHash!,
            proposalCreatedAtMs: updated.proposalCreatedAtMs!,
            expiresAtMs: updated.expiresAtMs!,
            relayTimeSig: updated.relayTimeSig!,
          };
        }
        return {
          slotStatus: "DECISION_RECORDED",
          winningProposalHash: existing.winningProposalHash!,
          proposalCreatedAtMs: existing.proposalCreatedAtMs!,
          expiresAtMs: existing.expiresAtMs!,
          relayTimeSig: existing.relayTimeSig!,
          subordinateEndorsementRequired: existing.winningProposalHash !== proposalHash,
        };
      }

      const now = clock();
      const exp = now + BigInt(60_000);
      const transcript = buildRelayTimeSigTranscript({
        peerMin: hexToBytes(peerMin),
        peerMax: hexToBytes(peerMax),
        sessionGeneration: BigInt(sessionGeneration),
        proposalHash: hexToBytes(proposalHash),
        proposalCreatedAtMs: now,
        expiresAtMs: exp,
      });
      const sig = await signMessage(transcript, relayIdentity.signingPrivateKey);
      const created: RelayCasSlotView = {
        peerMin,
        peerMax,
        sessionGeneration,
        slotStatus: "DECISION_RECORDED",
        winningProposalHash: proposalHash,
        proposalCreatedAtMs: now.toString(),
        expiresAtMs: exp.toString(),
        relayTimeSig: bytesToBase64(sig),
        signedDecisionB64: signedDecisionB64 ?? null,
        commitEvidence: null,
      };
      slots.set(key, created);
      return {
        slotStatus: "DECISION_RECORDED",
        winningProposalHash: proposalHash,
        proposalCreatedAtMs: created.proposalCreatedAtMs!,
        expiresAtMs: created.expiresAtMs!,
        relayTimeSig: created.relayTimeSig!,
      };
    },

    async commitSession({ idA, idB, senderId, sessionGeneration, proposalHash, payloadBytes, signedDecisionB64 }) {
      if (offline) throw new Error("503 SERVICE_UNAVAILABLE");
      const { peerMin, peerMax } = canonicalPair(idA, idB);
      const key = slotKey(peerMin, peerMax, sessionGeneration);
      const existing = slots.get(key);
      if (!existing || existing.slotStatus === "OPEN") {
        throw new Error("409 NO_PROPOSAL_RECORDED");
      }
      if (existing.slotStatus === "ABORTED") {
        throw new Error("409 GENERATION_ABORTED");
      }
      const pHashHex = await sha256Hex(base64ToBytes(payloadBytes));
      const now = clock().toString();

      if (existing.slotStatus === "DECISION_RECORDED") {
        if (existing.winningProposalHash !== proposalHash) {
          throw new Error("409 COMMIT_PAYLOAD_CONFLICT");
        }
        const evidence: NonNullable<RelayCasSlotView["commitEvidence"]> = {
          firstCommitSender: senderId,
          winningProposalHash: proposalHash,
          payloadBytes,
          payloadHash: pHashHex,
          committedAt: now,
        };
        slots.set(key, {
          ...existing,
          slotStatus: "COMMIT_LOCKED",
          signedDecisionB64: signedDecisionB64 ?? existing.signedDecisionB64 ?? null,
          commitEvidence: evidence,
        });
        return {
          slotStatus: "COMMIT_LOCKED",
          commitOrdinal: 1,
          bothCommitsPersisted: false,
          idempotentDuplicate: false,
          commitEvidence: structuredClone(evidence),
        };
      }

      const ev = existing.commitEvidence!;
      if (ev.firstCommitSender === senderId) {
        if (ev.winningProposalHash === proposalHash && ev.payloadHash === pHashHex) {
          return {
            slotStatus: "COMMIT_LOCKED",
            commitOrdinal: 1,
            bothCommitsPersisted: Boolean(ev.secondCommitSender),
            idempotentDuplicate: true,
            commitEvidence: structuredClone(ev),
          };
        }
        throw new Error("409 COMMIT_PAYLOAD_CONFLICT");
      }

      if (ev.secondCommitSender === senderId) {
        if (ev.winningProposalHash === proposalHash && ev.secondPayloadHash === pHashHex) {
          return {
            slotStatus: "COMMIT_LOCKED",
            commitOrdinal: 2,
            bothCommitsPersisted: true,
            idempotentDuplicate: true,
            commitEvidence: structuredClone(ev),
          };
        }
        throw new Error("409 COMMIT_PAYLOAD_CONFLICT");
      }

      if (ev.winningProposalHash !== proposalHash) {
        throw new Error("409 COMMIT_PAYLOAD_CONFLICT");
      }

      const updatedEv: NonNullable<RelayCasSlotView["commitEvidence"]> = {
        ...ev,
        secondCommitSender: senderId,
        secondPayloadBytes: payloadBytes,
        secondPayloadHash: pHashHex,
        secondCommittedAt: now,
      };
      slots.set(key, {
        ...existing,
        commitEvidence: updatedEv,
      });
      return {
        slotStatus: "COMMIT_LOCKED",
        commitOrdinal: 2,
        bothCommitsPersisted: true,
        idempotentDuplicate: false,
        commitEvidence: structuredClone(updatedEv),
      };
    },

    async abortSession({ idA, idB, sessionGeneration }) {
      if (offline) throw new Error("503 SERVICE_UNAVAILABLE");
      const { peerMin, peerMax } = canonicalPair(idA, idB);
      const key = slotKey(peerMin, peerMax, sessionGeneration);
      const existing = slots.get(key);
      if (existing?.slotStatus === "COMMIT_LOCKED") {
        throw new Error("409 GENERATION_COMMIT_LOCKED");
      }
      slots.set(key, {
        peerMin,
        peerMax,
        sessionGeneration,
        slotStatus: "ABORTED",
        winningProposalHash: existing?.winningProposalHash ?? null,
        proposalCreatedAtMs: existing?.proposalCreatedAtMs ?? null,
        expiresAtMs: existing?.expiresAtMs ?? null,
        relayTimeSig: existing?.relayTimeSig ?? null,
        signedDecisionB64: existing?.signedDecisionB64 ?? null,
        commitEvidence: null,
      });
      return { slotStatus: "ABORTED" };
    },
  };

  return {
    transport,
    setOffline: (val: boolean) => {
      offline = val;
    },
    setCorruptRelaySig: (val: boolean) => {
      corruptRelaySig = val;
    },
    wipeSlots: () => slots.clear(),
  };
}

describe("UQZERA VAULT PROTOCOL v1.11.3 - Gate 3 Adversarial Suite", () => {
  it("T-31 & T-37: RFC 6962 witness inclusion/consistency proofs (including non-power-of-two sizes), equivocation detection, and WITNESS_INCLUSION_FAILED degradation", async () => {
    const witness = await generateIdentity();
    const logId = new Uint8Array(32).fill(0x71);

    // Non-power-of-two tree sizes: 3 leaves -> 7 leaves
    const leaves = Array.from({ length: 7 }, (_, idx) =>
      new TextEncoder().encode(`checkpoint-leaf-${idx}`),
    );

    for (const size of [1, 2, 3, 5, 6, 7]) {
      const subLeaves = leaves.slice(0, size);
      const root = await computeMerkleTreeHash(subLeaves);
      for (let i = 0; i < size; i += 1) {
        const auditPath = await buildInclusionProof(subLeaves, i);
        const leafHash = await hashMerkleLeaf(subLeaves[i]);
        expect(
          await verifyInclusionProof({
            leafHash,
            leafIndex: i,
            treeSize: size,
            auditPath,
            expectedRootHash: root,
          }),
        ).toBe(true);

        // Extra trailing node or wrong index MUST fail
        expect(
          await verifyInclusionProof({
            leafHash,
            leafIndex: i,
            treeSize: size,
            auditPath: [...auditPath, new Uint8Array(32).fill(9)],
            expectedRootHash: root,
          }),
        ).toBe(false);
      }
    }

    // Consistency proof from non-power-of-two treeSize 3 -> 7
    const root3 = await computeMerkleTreeHash(leaves.slice(0, 3));
    const root7 = await computeMerkleTreeHash(leaves);
    const consistency3to7 = await buildConsistencyProof(leaves, 3);
    expect(
      await verifyConsistencyProof({
        firstSize: 3,
        secondSize: 7,
        firstRoot: root3,
        secondRoot: root7,
        consistencyPath: consistency3to7,
      }),
    ).toBe(true);

    const sth3 = await signTreeHead(
      {
        logId,
        treeSize: BigInt(3),
        timestampMs: BigInt(1_700_000_000_000),
        rootHash: root3,
      },
      witness.signingPrivateKey,
    );
    const sth7 = await signTreeHead(
      {
        logId,
        treeSize: BigInt(7),
        timestampMs: BigInt(1_700_000_010_000),
        rootHash: root7,
      },
      witness.signingPrivateKey,
    );

    // Valid witnessed checkpoint at leafIndex 2 in treeSize 3
    const proof2in3 = await buildInclusionProof(leaves.slice(0, 3), 2);
    const evalOk1 = await useVaultStore.getState().verifyCheckpointWithWitness({
      checkpointBytes: leaves[2],
      pinnedWitnessPub: witness.signingPublicKey,
      sth: sth3,
      leafIndex: 2,
      inclusionProof: proof2in3,
    });
    expect(evalOk1.status).toBe("WITNESSED");
    expect(evalOk1.errorCode).toBeNull();

    // T-37: Valid STH (and valid consistency proof 3 -> 7), but OMITTED inclusion proof -> WITNESS_INCLUSION_FAILED + UNWITNESSED
    const evalMissingInc = await useVaultStore.getState().verifyCheckpointWithWitness({
      checkpointBytes: leaves[5],
      pinnedWitnessPub: witness.signingPublicKey,
      sth: sth7,
      leafIndex: 5,
      inclusionProof: null,
      consistencyProof: consistency3to7,
    });
    expect(evalMissingInc.status).toBe("UNWITNESSED");
    expect(evalMissingInc.errorCode).toBe("WITNESS_INCLUSION_FAILED");
    expect(evalMissingInc.warning).toMatch(/unwitnessed/i);

    // T-37: Valid STH, but INVALID/corrupted inclusion proof -> WITNESS_INCLUSION_FAILED + UNWITNESSED
    const proof5in7 = await buildInclusionProof(leaves, 5);
    const tamperedProof = proof5in7.map((n) => n.slice());
    tamperedProof[0][0] ^= 0xff;
    const evalBadInc = await evaluateCheckpointWitnessProof({
      checkpointBytes: leaves[5],
      pinnedWitnessPub: witness.signingPublicKey,
      sth: sth7,
      leafIndex: 5,
      inclusionProof: tamperedProof,
      priorTrustedSth: sth3,
      consistencyProof: consistency3to7,
    });
    expect(evalBadInc.status).toBe("UNWITNESSED");
    expect(evalBadInc.errorCode).toBe("WITNESS_INCLUSION_FAILED");

    // T-31: Witness split-view equivocation (same treeSize = 3, different rootHash, validly signed by witness!)
    const splitRoot3 = new Uint8Array(32).fill(0xee);
    const equivocatingSth3 = await signTreeHead(
      {
        logId,
        treeSize: BigInt(3),
        timestampMs: BigInt(1_700_000_005_000),
        rootHash: splitRoot3,
      },
      witness.signingPrivateKey,
    );
    const evalEquiv = await useVaultStore.getState().verifyCheckpointWithWitness({
      checkpointBytes: leaves[0],
      pinnedWitnessPub: witness.signingPublicKey,
      sth: equivocatingSth3,
      leafIndex: 0,
      inclusionProof: [],
    });
    expect(evalEquiv.status).toBe("EQUIVOCATION_DETECTED");
    expect(evalEquiv.errorCode).toBe("WITNESS_EQUIVOCATION");
    expect(evalEquiv.equivocationEvidence?.reason).toBe("SPLIT_VIEW_SAME_SIZE");
  });

  it("T-34: Stale-device 403 detection in WebSocketRelayClient and rekey catch-up reconciliation in useVaultStore", async () => {
    const staleEvents: Array<{ endpoint: string; code: string }> = [];
    const appliedPackages: string[] = [];
    let currentServerEpoch = BigInt(3);
    let ackedOnServer = BigInt(1);

    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      const devEpoch = BigInt(
        (init?.headers as Record<string, string>)?.["x-uqzera-device-epoch"] ?? "1",
      );
      if (
        devEpoch < currentServerEpoch &&
        url.pathname !== "/rekey/pending" &&
        url.pathname !== "/checkpoint/latest" &&
        url.pathname !== "/rekey/ack"
      ) {
        return new Response(
          JSON.stringify({
            status: "error",
            code: "STALE_DEVICE_REKEY_REQUIRED",
            message: "Stale device is restricted to rekey and checkpoint endpoints.",
          }),
          { status: 403 },
        );
      }
      if (url.pathname === "/rekey/pending") {
        return new Response(
          JSON.stringify({
            status: "ok",
            packages: [
              { id: "pkg-2", targetEpoch: "2", opaquePackage: btoa("epoch-2-key") },
              { id: "pkg-3", targetEpoch: "3", opaquePackage: btoa("epoch-3-key") },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.pathname === "/rekey/ack") {
        const body = JSON.parse(String(init?.body ?? "{}"));
        ackedOnServer = BigInt(body.ackedEpoch);
        return new Response(
          JSON.stringify({ status: "ok", ackedEpoch: ackedOnServer.toString() }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ status: "ok" }), { status: 200 });
    });

    const client = new WebSocketRelayClient("", {
      fetchImpl: mockFetch as unknown as typeof fetch,
      onStaleDeviceDetected: (info) => {
        staleEvents.push(info);
        useVaultStore.getState().markStaleDeviceQuarantined(true);
      },
    });
    // Configure URL without opening a live socket
    (client as unknown as { url: string }).url = "wss://relay.uqzera.test";

    const deviceCtx = {
      rootHashHex: "11".repeat(32),
      deviceIdHex: "22".repeat(32),
      deviceEpoch: 1,
    };

    // Attempt normal session propose while stale -> triggers 403 STALE_DEVICE_REKEY_REQUIRED
    await expect(
      client.proposeSessionCas(
        {
          idA: "11".repeat(32),
          idB: "33".repeat(32),
          proposerId: "11".repeat(32),
          sessionGeneration: "1",
          proposalHash: "44".repeat(32),
        },
        deviceCtx,
      ),
    ).rejects.toThrow(/Stale device/);

    expect(staleEvents).toHaveLength(1);
    expect(useVaultStore.getState().staleDeviceRekeyRequired).toBe(true);

    // Reconcile strictly via the allowed rekey endpoints
    const outcome = await useVaultStore.getState().reconcileStaleDeviceRekey({
      fetchPending: () => client.fetchPendingRekey(deviceCtx),
      applyRekeyPackage: async (pkg) => {
        appliedPackages.push(`${pkg.id}:${pkg.targetEpoch.toString()}`);
      },
      ackEpoch: async (epoch) => {
        await client.ackRekey(deviceCtx, epoch);
      },
    });

    expect(outcome.appliedCount).toBe(2);
    expect(outcome.newEpoch).toBe(BigInt(3));
    expect(appliedPackages).toEqual(["pkg-2:2", "pkg-3:3"]);
    expect(ackedOnServer).toBe(BigInt(3));
    expect(useVaultStore.getState().staleDeviceRekeyRequired).toBe(false);
    expect(useVaultStore.getState().deviceEpoch).toBe(BigInt(3));
  });

  it("T-39: C-19 per-sessionId resetCounter namespace accepts resetCounter = 0 on new (sessionGeneration + 1, newSessionId) while rejecting old-session replays", () => {
    const peerHex = "aa".repeat(32);

    // Activate generation 1 ("sess-gen-1")
    useSessionStore.getState().activatePeerSessionGeneration({
      peerHex,
      sessionGeneration: BigInt(1),
      sessionId: "sess-gen-1",
    });

    // Initial activation frame at resetCounter = 0 is accepted once
    useSessionStore.getState().validatePeerResetCounter({
      peerHex,
      sessionGeneration: BigInt(1),
      sessionId: "sess-gen-1",
      resetCounter: 0,
      isInitialSessionFrame: true,
    });

    // Non-initial reset frame with resetCounter <= 0 is rejected
    expect(() =>
      useSessionStore.getState().validatePeerResetCounter({
        peerHex,
        sessionGeneration: BigInt(1),
        sessionId: "sess-gen-1",
        resetCounter: 0,
      }),
    ).toThrow(ResetCounterRejectionError);

    // Advance resetCounter to 1, then 2 on sess-gen-1
    useSessionStore.getState().validatePeerResetCounter({
      peerHex,
      sessionGeneration: BigInt(1),
      sessionId: "sess-gen-1",
      resetCounter: 1,
    });
    const after2 = useSessionStore.getState().validatePeerResetCounter({
      peerHex,
      sessionGeneration: BigInt(1),
      sessionId: "sess-gen-1",
      resetCounter: 2,
    });
    expect(after2.perSessionLastResetCounter["sess-gen-1"]).toBe(2);

    // Replay of resetCounter <= 2 on sess-gen-1 is rejected
    expect(() =>
      useSessionStore.getState().validatePeerResetCounter({
        peerHex,
        sessionGeneration: BigInt(1),
        sessionId: "sess-gen-1",
        resetCounter: 2,
      }),
    ).toThrow(/resetCounter 2 <= lastResetCounter 2/);

    // Activate generation 2 ("sess-gen-2") -> resets counter namespace to 0 for sess-gen-2 and retires sess-gen-1
    const gen2State = useSessionStore.getState().activatePeerSessionGeneration({
      peerHex,
      sessionGeneration: BigInt(2),
      sessionId: "sess-gen-2",
    });
    expect(gen2State.perSessionLastResetCounter["sess-gen-2"]).toBe(0);
    expect(gen2State.retiredSessionIds).toContain("sess-gen-1");

    // New session accepts initial resetCounter = 0 AND resetCounter = 1 (even though sess-gen-1 was at 2!)
    useSessionStore.getState().validatePeerResetCounter({
      peerHex,
      sessionGeneration: BigInt(2),
      sessionId: "sess-gen-2",
      resetCounter: 0,
      isInitialSessionFrame: true,
    });
    useSessionStore.getState().validatePeerResetCounter({
      peerHex,
      sessionGeneration: BigInt(2),
      sessionId: "sess-gen-2",
      resetCounter: 1,
    });

    // Replay against retired "sess-gen-1" MUST fail with SESSION_RETIRED even with resetCounter = 99
    try {
      useSessionStore.getState().validatePeerResetCounter({
        peerHex,
        sessionGeneration: BigInt(2),
        sessionId: "sess-gen-1",
        resetCounter: 99,
      });
      throw new Error("Expected SESSION_RETIRED");
    } catch (err) {
      expect(err).toBeInstanceOf(ResetCounterRejectionError);
      expect((err as ResetCounterRejectionError).code).toBe("SESSION_RETIRED");
    }
  });

  it("T-60: Outcome 1 and Outcome 2 produce byte-for-byte identical Transcript_final and RK_0; mutated roles and all-zero X25519 DH are rejected", async () => {
    const sodium = await initCrypto();
    const peerSub = await makePeerBundle(0x10, 0x01); // 0x10... < 0x90... -> Subordinate
    const peerDom = await makePeerBundle(0x90, 0x01); // 0x90... > 0x10... -> Dominant
    const { dominantId, subordinateId } = resolvePeerDominance(
      peerSub.compositePeerId,
      peerDom.compositePeerId,
    );
    expect(dominantId).toEqual(peerDom.compositePeerId);
    expect(subordinateId).toEqual(peerSub.compositePeerId);

    const domEph = sodium.crypto_box_keypair();
    const subEph = sodium.crypto_box_keypair();
    const winningProposalHash = new Uint8Array(32).fill(0x5a);
    const winningSessionId = "session-canonical-t60";
    const sessionGeneration = BigInt(1);

    // Outcome 1 (PROPOSED_DOMINANT): Dominant proposed (proposerEph = domEph), Subordinate responded (responderEph = subEph)
    const outcome1Dom = await deriveElectionRootKey({
      sessionGeneration,
      winningSessionId,
      winningProposalHash,
      dominantId,
      subordinateId,
      dominantEphemeralPub: domEph.publicKey,
      subordinateEphemeralPub: subEph.publicKey,
      localPeerId: dominantId,
      localEphemeralPriv: domEph.privateKey,
      localEphemeralPub: domEph.publicKey,
      remoteEphemeralPub: subEph.publicKey,
    });
    const outcome1Sub = await deriveElectionRootKey({
      sessionGeneration,
      winningSessionId,
      winningProposalHash,
      dominantId,
      subordinateId,
      dominantEphemeralPub: domEph.publicKey,
      subordinateEphemeralPub: subEph.publicKey,
      localPeerId: subordinateId,
      localEphemeralPriv: subEph.privateKey,
      localEphemeralPub: subEph.publicKey,
      remoteEphemeralPub: domEph.publicKey,
    });

    // Outcome 2 (ENDORSED_SUBORDINATE): Subordinate proposed (proposerEph = subEph), Dominant responded (responderEph = domEph)
    // Transcript slots 5 & 6 map strictly by dominance role (5 = dominantEphemeralPub, 6 = subordinateEphemeralPub)!
    const outcome2Sub = await deriveElectionRootKey({
      sessionGeneration,
      winningSessionId,
      winningProposalHash,
      dominantId,
      subordinateId,
      dominantEphemeralPub: domEph.publicKey,
      subordinateEphemeralPub: subEph.publicKey,
      localPeerId: subordinateId,
      localEphemeralPriv: subEph.privateKey,
      localEphemeralPub: subEph.publicKey,
      remoteEphemeralPub: domEph.publicKey,
    });
    const outcome2Dom = await deriveElectionRootKey({
      sessionGeneration,
      winningSessionId,
      winningProposalHash,
      dominantId,
      subordinateId,
      dominantEphemeralPub: domEph.publicKey,
      subordinateEphemeralPub: subEph.publicKey,
      localPeerId: dominantId,
      localEphemeralPriv: domEph.privateKey,
      localEphemeralPub: domEph.publicKey,
      remoteEphemeralPub: subEph.publicKey,
    });

    expect(outcome1Dom.transcriptFinal).toEqual(outcome1Sub.transcriptFinal);
    expect(outcome1Dom.transcriptFinal).toEqual(outcome2Sub.transcriptFinal);
    expect(outcome1Dom.transcriptFinal).toEqual(outcome2Dom.transcriptFinal);
    expect(outcome1Dom.rk0).toEqual(outcome1Sub.rk0);
    expect(outcome1Dom.rk0).toEqual(outcome2Sub.rk0);
    expect(outcome1Dom.rk0).toEqual(outcome2Dom.rk0);

    // Verify exact CBOR integer keys 0..6
    const decoded = decodeDeterministicCbor<Map<unknown, unknown>>(outcome1Dom.transcriptFinal);
    expect([...decoded.keys()]).toEqual([0, 1, 2, 3, 4, 5, 6]);

    // Mutated / swapped dominantId < subordinateId MUST be rejected
    expect(() =>
      buildFinalElectionTranscript({
        sessionGeneration,
        winningSessionId,
        winningProposalHash,
        dominantId: subordinateId,
        subordinateId: dominantId,
        dominantEphemeralPub: domEph.publicKey,
        subordinateEphemeralPub: subEph.publicKey,
      }),
    ).toThrow(/dominantId must be strictly greater/);

    // Mutated ephemeral key role swap MUST be rejected
    await expect(
      deriveElectionRootKey({
        sessionGeneration,
        winningSessionId,
        winningProposalHash,
        dominantId,
        subordinateId,
        dominantEphemeralPub: subEph.publicKey,
        subordinateEphemeralPub: domEph.publicKey,
        localPeerId: dominantId,
        localEphemeralPriv: domEph.privateKey,
        localEphemeralPub: domEph.publicKey,
        remoteEphemeralPub: subEph.publicKey,
      }),
    ).rejects.toThrow(/do not match Dominant\/Subordinate transcript slots/);

    // All-zero X25519 low-order public key MUST hard-reject with AllZeroDhError
    const zeroPub = new Uint8Array(32);
    await expect(
      deriveElectionRootKey({
        sessionGeneration,
        winningSessionId,
        winningProposalHash,
        dominantId,
        subordinateId,
        dominantEphemeralPub: domEph.publicKey,
        subordinateEphemeralPub: zeroPub,
        localPeerId: dominantId,
        localEphemeralPriv: domEph.privateKey,
        localEphemeralPub: domEph.publicKey,
        remoteEphemeralPub: zeroPub,
      }),
    ).rejects.toThrow(AllZeroDhError);
  });

  it("T-44, T-45, T-49, T-51 & T-52: Generation jump/bad Cert_i rejection, concurrent crossing proposals (opposite order), conflicting commit resolution, and post-activation delayed proposal drop", async () => {
    const peerSub = await makePeerBundle(0x20, 0x02);
    const peerDom = await makePeerBundle(0xa0, 0x02);
    const mockCas = await createLinearizableMockCas();

    const domInbox: Array<SessionProposalFrame | SessionCommitFrame> = [];
    const subInbox: Array<SessionProposalFrame | SessionCommitFrame> = [];

    const domCoord = createSessionElectionCoordinator({
      idbName: "idb-dom-t45",
      localPeerId: peerDom.compositePeerId,
      localDeviceCert: peerDom.cert,
      localDeviceSigningPrivateKey: peerDom.deviceIdentity.signingPrivateKey,
      remotePeerId: peerSub.compositePeerId,
      remoteRootSigningPubKey: peerSub.rootIdentity.signingPublicKey,
      remoteDominantSigningPubKey: peerDom.deviceIdentity.signingPublicKey,
      casTransport: mockCas.transport,
      sendFrameToPeer: async (frame) => {
        subInbox.push(frame);
      },
    });

    const subCoord = createSessionElectionCoordinator({
      idbName: "idb-sub-t45",
      localPeerId: peerSub.compositePeerId,
      localDeviceCert: peerSub.cert,
      localDeviceSigningPrivateKey: peerSub.deviceIdentity.signingPrivateKey,
      remotePeerId: peerDom.compositePeerId,
      remoteRootSigningPubKey: peerDom.rootIdentity.signingPublicKey,
      remoteDominantSigningPubKey: peerDom.deviceIdentity.signingPublicKey,
      casTransport: mockCas.transport,
      sendFrameToPeer: async (frame) => {
        domInbox.push(frame);
      },
    });

    // --- T-44: Arbitrary sessionGeneration jump (current + 10 = 11) and invalid Cert_i rejected ---
    const badCert = { ...peerSub.cert, rootSignature: new Uint8Array(64).fill(0x11) };
    const forgedPropHash = await computeCanonicalProposalHash({
      sessionGeneration: BigInt(11),
      sessionId: "jump-sess",
      proposerId: peerSub.compositePeerId,
      responderId: peerDom.compositePeerId,
      proposerEphemeralPub: peerSub.deviceIdentity.encryptionPublicKey,
      prekeyId: "pk-jump",
    });
    const jumpFrame: SessionProposalFrame = {
      type: "SESSION_PROPOSE",
      sessionGeneration: BigInt(11),
      sessionId: "jump-sess",
      proposerId: peerSub.compositePeerId,
      responderId: peerDom.compositePeerId,
      proposerEphemeralPub: peerSub.deviceIdentity.encryptionPublicKey,
      prekeyId: "pk-jump",
      deviceCert: peerSub.cert,
      proposalHash: forgedPropHash,
      signature: new Uint8Array(64),
    };
    await expect(domCoord.handleIncomingProposal(jumpFrame)).rejects.toThrow(
      /Rejected sessionGeneration 11; expected 1/,
    );

    const badCertFrame: SessionProposalFrame = {
      ...jumpFrame,
      sessionGeneration: BigInt(1),
      deviceCert: badCert,
    };
    await expect(domCoord.handleIncomingProposal(badCertFrame)).rejects.toThrow(
      /failed Cert_i/,
    );

    // --- T-45 & T-49: Concurrent crossing proposals (Subordinate proposes first into CAS, Dominant proposes concurrently with authoritative decision, frames arrive in opposite order) ---
    const subPropOut = await subCoord.initiateProposal({
      sessionId: "sess-sub-attempt",
      prekeyId: "pk-sub-1",
    });
    // Subordinate MUST stay UNDECIDED with hasPendingProposal = true!
    expect(subPropOut.record.electionState).toBe("UNDECIDED");
    expect(subPropOut.record.hasPendingProposal).toBe(true);

    const domPropOut = await domCoord.initiateProposal({
      sessionId: "sess-dom-winner",
      prekeyId: "pk-dom-1",
    });
    expect(domPropOut.record.electionState).toBe("PROPOSED_DOMINANT");

    // Opposite-order delivery: Dominant receives Subordinate's proposal AFTER persisting PROPOSED_DOMINANT -> ignores it!
    const domAfterSubProp = await domCoord.handleIncomingProposal(
      domInbox.shift() as SessionProposalFrame,
    );
    expect(domAfterSubProp.record.electionState).toBe("PROPOSED_DOMINANT");
    expect(domAfterSubProp.transmittedCommit).toBeNull();

    // T-51: Conflicting Subordinate commit attempt against Dominant MUST be rejected by Dominant
    const rogueCommit: SessionCommitFrame = {
      type: "SESSION_COMMIT",
      sessionGeneration: BigInt(1),
      winningSessionId: "sess-sub-attempt",
      winningProposalHash: subPropOut.transmittedFrame!.proposalHash,
      outcome: "ENDORSED_SUBORDINATE",
      senderId: peerSub.compositePeerId,
      senderEphemeralPub: subPropOut.transmittedFrame!.proposerEphemeralPub,
      prekeyId: "pk-sub-1",
      deviceCert: peerSub.cert,
      signature: await signMessage(
        // sign valid commit over wrong winningProposalHash
        serializeCommitFramePayload({
          type: "SESSION_COMMIT",
          sessionGeneration: BigInt(1),
          winningSessionId: "sess-sub-attempt",
          winningProposalHash: subPropOut.transmittedFrame!.proposalHash,
          outcome: "ENDORSED_SUBORDINATE",
          senderId: peerSub.compositePeerId,
          senderEphemeralPub: subPropOut.transmittedFrame!.proposerEphemeralPub,
          prekeyId: "pk-sub-1",
          deviceCert: peerSub.cert,
          signature: new Uint8Array(64),
        }),
        peerSub.deviceIdentity.signingPrivateKey,
      ),
    };
    await expect(domCoord.handleIncomingCommit(rogueCommit)).rejects.toThrow(
      SessionElectionError,
    );

    // Subordinate receives Dominant's proposal -> yields pending proposal and commits to Dominant ("sess-dom-winner")!
    const subAfterDomProp = await subCoord.handleIncomingProposal(
      subInbox.shift() as SessionProposalFrame,
    );
    expect(subAfterDomProp.record.electionState).toBe("COMMITTED");
    expect(subAfterDomProp.record.bothCommitsVerified).toBe(false);
    expect(subAfterDomProp.record.winningSessionId).toBe("sess-dom-winner");

    // Dominant receives Subordinate's commit -> verifies, emits final commit, and activates!
    const domActivated = await domCoord.handleIncomingCommit(
      domInbox.shift() as SessionCommitFrame,
    );
    expect(domActivated.record.electionState).toBe("ACTIVATED");
    expect(domActivated.record.bothCommitsVerified).toBe(true);

    // Subordinate receives Dominant's final commit -> activates!
    const subActivated = await subCoord.handleIncomingCommit(
      subInbox.shift() as SessionCommitFrame,
    );
    expect(subActivated.record.electionState).toBe("ACTIVATED");
    expect(subActivated.record.bothCommitsVerified).toBe(true);

    // Verify both peers derived identical activeSessionId and working Double Ratchet channels!
    const domRatchet = (await domCoord.getActivatedRatchetSession())!;
    const subRatchet = (await subCoord.getActivatedRatchetSession())!;
    expect(domRatchet.activeSessionId).toBe("sess-dom-winner");
    expect(subRatchet.activeSessionId).toBe("sess-dom-winner");

    const encrypted = await encryptDoubleRatchetMessage(
      domRatchet.session,
      { type: "text", content: "hello across elected generation 1" },
      peerDom.deviceIdentity,
      peerSub.peerHex,
      "m-elected-1",
    );
    const decrypted = await decryptDoubleRatchetMessage(
      subRatchet.session,
      encrypted.envelope,
    );
    expect(decrypted.payload.content).toBe("hello across elected generation 1");

    // --- T-52: Delayed proposal arriving after activation is cleanly dropped ---
    const delayedRes = await domCoord.handleIncomingProposal(
      subPropOut.transmittedFrame!,
    );
    expect(delayedRes.record.electionState).toBe("ACTIVATED");
    expect(delayedRes.transmittedCommit).toBeNull();
  });

  it("T-54 & T-58: Dominant peer IDB rollback/deletion reconciles prior decision from Relay CAS and fails closed when CAS is offline, wiped, or invalid", async () => {
    const peerSub = await makePeerBundle(0x15, 0x03);
    const peerDom = await makePeerBundle(0xb5, 0x03);
    const mockCas = await createLinearizableMockCas();

    const domCoord1 = createSessionElectionCoordinator({
      idbName: "idb-dom-t54-initial",
      localPeerId: peerDom.compositePeerId,
      localDeviceCert: peerDom.cert,
      localDeviceSigningPrivateKey: peerDom.deviceIdentity.signingPrivateKey,
      remotePeerId: peerSub.compositePeerId,
      remoteRootSigningPubKey: peerSub.rootIdentity.signingPublicKey,
      casTransport: mockCas.transport,
      sendFrameToPeer: async () => {},
    });

    const initialProp = await domCoord1.initiateProposal({
      sessionId: "sess-t54-dom",
      prekeyId: "pk-t54-1",
    });
    expect(initialProp.record.electionState).toBe("PROPOSED_DOMINANT");

    // Simulate Dominant IndexedDB rollback / deletion by opening against a brand-new empty IDB!
    const domRolledBack = createSessionElectionCoordinator({
      idbName: "idb-dom-t54-wiped",
      localPeerId: peerDom.compositePeerId,
      localDeviceCert: peerDom.cert,
      localDeviceSigningPrivateKey: peerDom.deviceIdentity.signingPrivateKey,
      remotePeerId: peerSub.compositePeerId,
      remoteRootSigningPubKey: peerSub.rootIdentity.signingPublicKey,
      casTransport: mockCas.transport,
      sendFrameToPeer: async () => {},
      expectExistingCasOnColdStart: true,
    });

    // T-58a: Relay CAS unreachable -> MUST fail closed (never reset to UNDECIDED)
    mockCas.setOffline(true);
    await expect(domRolledBack.reconcileFromRelayCas(BigInt(1))).rejects.toMatchObject({
      code: "CAS_RECONCILIATION_UNAVAILABLE",
    });
    mockCas.setOffline(false);

    // T-58b: Relay CAS returns corrupted relayTimeSig -> MUST fail closed
    mockCas.setCorruptRelaySig(true);
    await expect(domRolledBack.reconcileFromRelayCas(BigInt(1))).rejects.toMatchObject({
      code: "CAS_INVALID_RELAY_TIME_SIG",
    });
    mockCas.setCorruptRelaySig(false);

    // T-54: Relay CAS healthy -> restores exact PROPOSED_DOMINANT decision (never resets to UNDECIDED!)
    const restored = await domRolledBack.reconcileFromRelayCas(BigInt(1));
    expect(restored.electionState).toBe("PROPOSED_DOMINANT");
    expect(restored.winningSessionId).toBe("sess-t54-dom");
    expect(restored.winningProposalHashHex).toBe(initialProp.record.winningProposalHashHex);

    // T-58c: If both IDB and Relay CAS lost state while cold-start expects an existing decision -> fails closed!
    mockCas.wipeSlots();
    const domBothLost = createSessionElectionCoordinator({
      idbName: "idb-dom-t58-both-lost",
      localPeerId: peerDom.compositePeerId,
      localDeviceCert: peerDom.cert,
      localDeviceSigningPrivateKey: peerDom.deviceIdentity.signingPrivateKey,
      remotePeerId: peerSub.compositePeerId,
      remoteRootSigningPubKey: peerSub.rootIdentity.signingPublicKey,
      casTransport: mockCas.transport,
      sendFrameToPeer: async () => {},
      expectExistingCasOnColdStart: true,
    });
    await expect(domBothLost.reconcileFromRelayCas(BigInt(1))).rejects.toMatchObject({
      code: "CAS_STATE_LOST_FAIL_CLOSED",
    });
  });

  it("T-50, T-59 (mid-tx and post-commit crash) & T-63b: Outcome 2 reconnect after COMMIT_LOCKED + atomic IDB rollback/idempotency", async () => {
    const peerSub = await makePeerBundle(0x18, 0x09);
    const peerDom = await makePeerBundle(0xc8, 0x09);
    const mockCas = await createLinearizableMockCas();

    const framesToDom: Array<SessionProposalFrame | SessionCommitFrame> = [];
    const framesToSub: Array<SessionProposalFrame | SessionCommitFrame> = [];

    const subCoord = createSessionElectionCoordinator({
      idbName: "idb-sub-t59-63b",
      localPeerId: peerSub.compositePeerId,
      localDeviceCert: peerSub.cert,
      localDeviceSigningPrivateKey: peerSub.deviceIdentity.signingPrivateKey,
      remotePeerId: peerDom.compositePeerId,
      remoteRootSigningPubKey: peerDom.rootIdentity.signingPublicKey,
      remoteDominantSigningPubKey: peerDom.deviceIdentity.signingPublicKey,
      casTransport: mockCas.transport,
      sendFrameToPeer: async (frame) => {
        framesToDom.push(frame);
      },
    });

    const domCoord = createSessionElectionCoordinator({
      idbName: "idb-dom-t59-63b",
      localPeerId: peerDom.compositePeerId,
      localDeviceCert: peerDom.cert,
      localDeviceSigningPrivateKey: peerDom.deviceIdentity.signingPrivateKey,
      remotePeerId: peerSub.compositePeerId,
      remoteRootSigningPubKey: peerSub.rootIdentity.signingPublicKey,
      remoteDominantSigningPubKey: peerDom.deviceIdentity.signingPublicKey,
      casTransport: mockCas.transport,
      sendFrameToPeer: async (frame) => {
        framesToSub.push(frame);
      },
    });

    // Outcome 2: Subordinate proposes generation 1 ("sess-outcome2-t63b") with prekey "pk-o2-1"
    await subCoord.initiateProposal({
      sessionId: "sess-outcome2-t63b",
      prekeyId: "pk-o2-1",
    });

    // Dominant receives Subordinate's proposal -> endorses Subordinate, locks COMMIT_LOCKED + first commit in CAS,
    // BUT network drops framesToSub (Subordinate disconnects right before receiving Dominant's commit)!
    const domEndorsed = await domCoord.handleIncomingProposal(
      framesToDom.shift() as SessionProposalFrame,
    );
    expect(domEndorsed.record.electionState).toBe("COMMITTED");
    expect(domEndorsed.record.outcome).toBe("ENDORSED_SUBORDINATE");
    expect(domEndorsed.record.bothCommitsVerified).toBe(false);
    framesToSub.length = 0; // Simulate dropped WS frame during disconnect (T-50 / T-63b)

    // --- T-63b: Subordinate reconnects after relay recovered COMMIT_LOCKED + Dominant's first commit payload ---
    // Step 1: Reconcile alone MUST move Subordinate to COMMITTED with bothCommitsVerified = false!
    const subReconciled = await subCoord.reconcileFromRelayCas(BigInt(1));
    expect(subReconciled.electionState).toBe("COMMITTED");
    expect(subReconciled.bothCommitsVerified).toBe(false);
    expect(await subCoord.getActivatedRatchetSession()).toBeNull();

    // --- T-59 Part 1: Inject mid-IDB-activation-tx crash on Subordinate during resume! ---
    await expect(
      subCoord.resumeAfterReconnect({
        midActivationTx: (tx) => {
          tx.abort();
        },
      }),
    ).rejects.toThrow();

    // Verify atomic IDB rollback: prekey "pk-o2-1" is NOT consumed, session is NOT activated, state remains COMMITTED!
    expect(await subCoord.isPrekeyConsumed("pk-o2-1")).toBe(false);
    expect(await subCoord.getActivatedRatchetSession()).toBeNull();
    const afterMidTxAbort = await subCoord.getElectionStateSnapshot(BigInt(1));
    expect(afterMidTxAbort?.electionState).toBe("COMMITTED");

    // --- T-59 Part 2: Inject post-IDB-commit crash BEFORE Subordinate transmits its final commit to Dominant! ---
    await expect(
      subCoord.resumeAfterReconnect({
        postCommitBeforeTransmit: () => {
          throw new Error("CRASH_POST_IDB_COMMIT_BEFORE_PEER_TX");
        },
      }),
    ).rejects.toThrow(/CRASH_POST_IDB_COMMIT_BEFORE_PEER_TX/);

    // Subordinate IS now atomically ACTIVATED and prekey "pk-o2-1" is consumed once, while Dominant still hasn't received the frame
    expect(await subCoord.isPrekeyConsumed("pk-o2-1")).toBe(true);
    expect((await subCoord.getActivatedRatchetSession())?.activeSessionId).toBe(
      "sess-outcome2-t63b",
    );
    expect(framesToDom).toHaveLength(0);

    // Resume Subordinate again: idempotently re-transmits final commit WITHOUT double-consuming prekey error!
    const subResumedClean = await subCoord.resumeAfterReconnect();
    expect(subResumedClean.record.electionState).toBe("ACTIVATED");
    expect(framesToDom).toHaveLength(1);

    // Dominant receives Subordinate's re-transmitted final commit -> converges to ACTIVATED!
    const domFinal = await domCoord.handleIncomingCommit(
      framesToDom.shift() as SessionCommitFrame,
    );
    expect(domFinal.record.electionState).toBe("ACTIVATED");
    expect(domFinal.record.bothCommitsVerified).toBe(true);
    expect(await domCoord.isPrekeyConsumed("pk-o2-1")).toBe(true);

    // Verify Subordinate <-> Dominant encrypted message round-trip on the Outcome 2 session
    const subSession = (await subCoord.getActivatedRatchetSession())!.session;
    const domSession = (await domCoord.getActivatedRatchetSession())!.session;
    const msgFromSub = await encryptDoubleRatchetMessage(
      subSession,
      { type: "text", content: "outcome 2 converged after crash recovery" },
      peerSub.deviceIdentity,
      peerDom.peerHex,
      "m-o2-1",
    );
    const openedOnDom = await decryptDoubleRatchetMessage(
      domSession,
      msgFromSub.envelope,
    );
    expect(openedOnDom.payload.content).toBe("outcome 2 converged after crash recovery");
  });
});
