import { describe, expect, it } from "vitest";
import {
  generateIdentity,
  initCrypto,
  type IdentityKeys,
} from "../crypto";
import {
  buildEnvelope,
  createRatchetSession,
  decodeBytes,
  deriveAndSkipReceiveKey,
  encodeBytes,
  MAX_SKIPPED_KEYS,
  openEnvelope,
  rotateSessionKey,
  signEnvelope,
  verifySignedEnvelope,
  type InnerPayload,
  type RatchetSession,
  type SignedEnvelope,
} from "../protocol";

function cloneSession(session: RatchetSession): RatchetSession {
  return {
    ...session,
    sendChainKey: new Uint8Array(session.sendChainKey),
    receiveChainKey: new Uint8Array(session.receiveChainKey),
    ...(session.skippedKeys
      ? {
          skippedKeys: new Map(
            Array.from(session.skippedKeys.entries(), ([counter, key]) => [
              counter,
              new Uint8Array(key),
            ]),
          ),
        }
      : {}),
  };
}

function flipFirstByte(base64: string): string {
  const bytes = decodeBytes(base64);
  bytes[0] ^= 0xff;
  return encodeBytes(bytes);
}

async function sendSignedMessage(
  senderIdentity: IdentityKeys,
  senderSession: RatchetSession,
  recipientPubKey: Uint8Array,
  payload: InnerPayload,
  id: string,
  timestamp = Date.now(),
): Promise<{ packet: SignedEnvelope; session: RatchetSession }> {
  const counter = senderSession.sendCounter;
  const { messageKey, session } = await rotateSessionKey(senderSession, "send");
  try {
    const envelope = await buildEnvelope(
      payload,
      recipientPubKey,
      messageKey,
      timestamp,
      counter,
    );
    const packet = await signEnvelope(envelope, senderIdentity, id);
    return { packet, session };
  } finally {
    messageKey.fill(0);
  }
}

async function receiveSignedMessage(
  recipientIdentity: IdentityKeys,
  expectedSenderSigningPubKey: Uint8Array,
  recipientSession: RatchetSession,
  packet: SignedEnvelope,
  existingSkipped?: Map<number, Uint8Array>,
): Promise<{
  payload: InnerPayload;
  session: RatchetSession;
  skippedKeys: Array<[number, number[]]>;
}> {
  const sodium = await initCrypto();
  const isValid = await verifySignedEnvelope(packet);
  if (!isValid) {
    throw new Error("Envelope signature verification failed.");
  }
  const actualSenderKey = decodeBytes(packet.senderPubKey);
  if (
    actualSenderKey.length !== expectedSenderSigningPubKey.length ||
    !sodium.memcmp(actualSenderKey, expectedSenderSigningPubKey)
  ) {
    throw new Error("Envelope sender does not match expected peer identity.");
  }

  const skippedInput = existingSkipped ?? recipientSession.skippedKeys ?? new Map<number, Uint8Array>();
  const { messageKey, session, skippedKeys } = await deriveAndSkipReceiveKey(
    recipientSession,
    packet.envelope.counter,
    skippedInput,
  );
  // deriveAndSkipReceiveKey returns the cached Uint8Array reference on a skip-map hit
  // (shallow Map copy), so avoid zeroing the caller's input entry inside this helper.
  const isCachedAlias = skippedInput.get(packet.envelope.counter) === messageKey;
  try {
    const payload = await openEnvelope(
      packet.envelope,
      recipientIdentity,
      messageKey,
    );
    return { payload, session, skippedKeys };
  } finally {
    if (!isCachedAlias) {
      messageKey.fill(0);
    }
  }
}

function snapshotSkippedMap(map: Map<number, Uint8Array>): Array<[number, Uint8Array]> {
  return Array.from(map.entries(), ([counter, key]) => [counter, new Uint8Array(key)]);
}

describe("E2EE relay flow (Alice <-> Bob)", () => {
  it("completes a full bidirectional in-order exchange with distinct directional chains", async () => {
    const alice = await generateIdentity();
    const bob = await generateIdentity();

    let aliceSession = await createRatchetSession(
      alice.encryptionPublicKey,
      alice.encryptionPrivateKey,
      bob.encryptionPublicKey,
    );
    let bobSession = await createRatchetSession(
      bob.encryptionPublicKey,
      bob.encryptionPrivateKey,
      alice.encryptionPublicKey,
    );

    // Directional chain isolation and mirrored peer pairing.
    expect(aliceSession.sendChainKey).not.toEqual(aliceSession.receiveChainKey);
    expect(aliceSession.sendChainKey).toEqual(bobSession.receiveChainKey);
    expect(aliceSession.receiveChainKey).toEqual(bobSession.sendChainKey);

    // Alice -> Bob (message 0)
    const a0Payload: InnerPayload = {
      type: "text",
      content: "Hello Bob — from Alice (0)",
      ephemeralTimer: 60_000,
    };
    const a0 = await sendSignedMessage(
      alice,
      aliceSession,
      bob.encryptionPublicKey,
      a0Payload,
      "alice-msg-0",
    );
    aliceSession = a0.session;
    expect(a0.packet.envelope.counter).toBe(0);
    expect(aliceSession.sendCounter).toBe(1);
    expect(aliceSession.receiveCounter).toBe(0);

    const bRecv0 = await receiveSignedMessage(
      bob,
      alice.signingPublicKey,
      bobSession,
      a0.packet,
    );
    bobSession = bRecv0.session;
    expect(bRecv0.payload).toEqual(a0Payload);
    expect(bobSession.receiveCounter).toBe(1);
    expect(bobSession.sendCounter).toBe(0);

    // Bob -> Alice (message 0)
    const b0Payload: InnerPayload = {
      type: "text",
      content: "Hi Alice — from Bob (0)",
      replyTo: {
        id: "alice-msg-0",
        alias: "Alice",
        excerpt: "Hello Bob",
      },
    };
    const b0 = await sendSignedMessage(
      bob,
      bobSession,
      alice.encryptionPublicKey,
      b0Payload,
      "bob-msg-0",
    );
    bobSession = b0.session;
    expect(b0.packet.envelope.counter).toBe(0);
    expect(bobSession.sendCounter).toBe(1);

    const aRecv0 = await receiveSignedMessage(
      alice,
      bob.signingPublicKey,
      aliceSession,
      b0.packet,
    );
    aliceSession = aRecv0.session;
    expect(aRecv0.payload).toEqual(b0Payload);
    expect(aliceSession.receiveCounter).toBe(1);

    // Alice -> Bob (message 1) with an inline attachment
    const a1Payload: InnerPayload = {
      type: "image",
      content: "Photo: pixel.png (4 B)",
      attachment: {
        name: "pixel.png",
        mime: "image/png",
        size: 4,
        data: "data:image/png;base64,iVBORw==",
      },
    };
    const a1 = await sendSignedMessage(
      alice,
      aliceSession,
      bob.encryptionPublicKey,
      a1Payload,
      "alice-msg-1",
    );
    aliceSession = a1.session;
    expect(a1.packet.envelope.counter).toBe(1);

    const bRecv1 = await receiveSignedMessage(
      bob,
      alice.signingPublicKey,
      bobSession,
      a1.packet,
    );
    bobSession = bRecv1.session;
    expect(bRecv1.payload).toEqual(a1Payload);
    expect(bobSession.receiveCounter).toBe(2);

    // Bob -> Alice (message 1)
    const b1Payload: InnerPayload = {
      type: "text",
      content: "Got the photo, thanks!",
    };
    const b1 = await sendSignedMessage(
      bob,
      bobSession,
      alice.encryptionPublicKey,
      b1Payload,
      "bob-msg-1",
    );
    bobSession = b1.session;

    const aRecv1 = await receiveSignedMessage(
      alice,
      bob.signingPublicKey,
      aliceSession,
      b1.packet,
    );
    aliceSession = aRecv1.session;
    expect(aRecv1.payload).toEqual(b1Payload);
    expect(aliceSession.receiveCounter).toBe(2);
    expect(bRecv0.skippedKeys).toHaveLength(0);
    expect(bRecv1.skippedKeys).toHaveLength(0);
  });

  it("handles out-of-order delivery with skipped keys without rolling back receiveCounter or mutating existingSkipped", async () => {
    const alice = await generateIdentity();
    const bob = await generateIdentity();

    let aliceSession = await createRatchetSession(
      alice.encryptionPublicKey,
      alice.encryptionPrivateKey,
      bob.encryptionPublicKey,
    );
    let bobSession = await createRatchetSession(
      bob.encryptionPublicKey,
      bob.encryptionPrivateKey,
      alice.encryptionPublicKey,
    );

    // Alice emits 5 sequential messages (counters 0..4).
    const sent: SignedEnvelope[] = [];
    for (let i = 0; i < 5; i += 1) {
      const out = await sendSignedMessage(
        alice,
        aliceSession,
        bob.encryptionPublicKey,
        { type: "text", content: `msg-${i}` },
        `a-${i}`,
      );
      aliceSession = out.session;
      sent.push(out.packet);
    }

    // Also confirm Bob can reply normally while his receive queue has gaps.
    const bobReply = await sendSignedMessage(
      bob,
      bobSession,
      alice.encryptionPublicKey,
      { type: "text", content: "bob-interleaved" },
      "b-0",
    );
    bobSession = bobReply.session;
    const aliceGotReply = await receiveSignedMessage(
      alice,
      bob.signingPublicKey,
      aliceSession,
      bobReply.packet,
    );
    aliceSession = aliceGotReply.session;
    expect(aliceGotReply.payload.content).toBe("bob-interleaved");

    // 1. Bob receives counter 0 in order.
    const initialSkipped = new Map<number, Uint8Array>();
    const r0 = await receiveSignedMessage(
      bob,
      alice.signingPublicKey,
      bobSession,
      sent[0],
      initialSkipped,
    );
    bobSession = r0.session;
    expect(r0.payload.content).toBe("msg-0");
    expect(bobSession.receiveCounter).toBe(1);
    expect(initialSkipped.size).toBe(0);

    // 2. Bob receives counter 3 out of order (skips 1 and 2).
    const preSkipMap = new Map<number, Uint8Array>();
    const preSkipSnapshot = snapshotSkippedMap(preSkipMap);
    const r3 = await receiveSignedMessage(
      bob,
      alice.signingPublicKey,
      bobSession,
      sent[3],
      preSkipMap,
    );
    bobSession = r3.session;
    expect(r3.payload.content).toBe("msg-3");
    expect(bobSession.receiveCounter).toBe(4);
    expect(r3.skippedKeys.map(([c]) => c)).toEqual([1, 2]);
    // Caller-supplied existingSkipped MUST NOT be mutated in place.
    expect(preSkipMap.size).toBe(0);
    expect(snapshotSkippedMap(preSkipMap)).toEqual(preSkipSnapshot);

    // Returned session carries the newly skipped keys for 1 and 2.
    expect(bobSession.skippedKeys?.has(1)).toBe(true);
    expect(bobSession.skippedKeys?.has(2)).toBe(true);

    // 3. Deliver late counter 2 using an explicit external skipped map reference.
    const skippedBeforeLate2 = new Map(bobSession.skippedKeys);
    const snapshotBeforeLate2 = snapshotSkippedMap(skippedBeforeLate2);
    const r2 = await receiveSignedMessage(
      bob,
      alice.signingPublicKey,
      bobSession,
      sent[2],
      skippedBeforeLate2,
    );
    bobSession = r2.session;
    expect(r2.payload.content).toBe("msg-2");
    // receiveCounter MUST NEVER roll backwards from 4 to 3.
    expect(bobSession.receiveCounter).toBe(4);
    // existingSkipped MUST NOT be mutated in place when cached key is consumed.
    expect(skippedBeforeLate2.size).toBe(2);
    expect(skippedBeforeLate2.has(2)).toBe(true);
    expect(snapshotSkippedMap(skippedBeforeLate2)).toEqual(snapshotBeforeLate2);
    // The returned session's skippedKeys removes consumed counter 2 and retains counter 1.
    expect(bobSession.skippedKeys?.has(2)).toBe(false);
    expect(bobSession.skippedKeys?.has(1)).toBe(true);

    // 4. Replaying already-consumed counter 2 against the updated session MUST be rejected.
    await expect(
      receiveSignedMessage(
        bob,
        alice.signingPublicKey,
        bobSession,
        sent[2],
      ),
    ).rejects.toThrow("skip range");

    // 5. Deliver late counter 1.
    const skippedBeforeLate1 = new Map(bobSession.skippedKeys);
    const r1 = await receiveSignedMessage(
      bob,
      alice.signingPublicKey,
      bobSession,
      sent[1],
      skippedBeforeLate1,
    );
    bobSession = r1.session;
    expect(r1.payload.content).toBe("msg-1");
    // receiveCounter stays at 4.
    expect(bobSession.receiveCounter).toBe(4);
    // Original map reference still holds counter 1 (not mutated in place).
    expect(skippedBeforeLate1.has(1)).toBe(true);
    // Updated session map is now empty.
    expect(bobSession.skippedKeys?.size).toBe(0);

    // 6. Deliver counter 4 normally; ratchet resumes cleanly.
    const r4 = await receiveSignedMessage(
      bob,
      alice.signingPublicKey,
      bobSession,
      sent[4],
    );
    bobSession = r4.session;
    expect(r4.payload.content).toBe("msg-4");
    expect(bobSession.receiveCounter).toBe(5);
  });

  it("rejects tampered signatures, ciphertexts, metadata, wrong senders, and wrong recipients", async () => {
    const alice = await generateIdentity();
    const bob = await generateIdentity();
    const charlie = await generateIdentity();

    const aliceSession = await createRatchetSession(
      alice.encryptionPublicKey,
      alice.encryptionPrivateKey,
      bob.encryptionPublicKey,
    );
    const bobSession = await createRatchetSession(
      bob.encryptionPublicKey,
      bob.encryptionPrivateKey,
      alice.encryptionPublicKey,
    );

    const { packet } = await sendSignedMessage(
      alice,
      aliceSession,
      bob.encryptionPublicKey,
      { type: "text", content: "authenticated secret" },
      "sec-1",
    );

    // Baseline valid verification.
    expect(await verifySignedEnvelope(packet)).toBe(true);

    // Tampered signature byte.
    const badSig: SignedEnvelope = {
      ...packet,
      signature: flipFirstByte(packet.signature),
    };
    expect(await verifySignedEnvelope(badSig)).toBe(false);
    await expect(
      receiveSignedMessage(bob, alice.signingPublicKey, cloneSession(bobSession), badSig),
    ).rejects.toThrow("signature verification failed");

    // Tampered ciphertext fails both signature verification and AEAD decryption.
    const badCiphertextEnvelope = {
      ...packet.envelope,
      ciphertext: flipFirstByte(packet.envelope.ciphertext),
    };
    const badCiphertextPacket: SignedEnvelope = {
      ...packet,
      envelope: badCiphertextEnvelope,
    };
    expect(await verifySignedEnvelope(badCiphertextPacket)).toBe(false);

    const { messageKey: bobMsgKey } = await rotateSessionKey(
      cloneSession(bobSession),
      "receive",
    );
    try {
      await expect(
        openEnvelope(badCiphertextEnvelope, bob, bobMsgKey),
      ).rejects.toThrow();
    } finally {
      bobMsgKey.fill(0);
    }

    // Tampered nonce fails signature verification and decryption.
    const badNonceEnvelope = {
      ...packet.envelope,
      nonce: flipFirstByte(packet.envelope.nonce),
    };
    expect(
      await verifySignedEnvelope({ ...packet, envelope: badNonceEnvelope }),
    ).toBe(false);
    const { messageKey: bobMsgKey2 } = await rotateSessionKey(
      cloneSession(bobSession),
      "receive",
    );
    try {
      await expect(
        openEnvelope(badNonceEnvelope, bob, bobMsgKey2),
      ).rejects.toThrow();
    } finally {
      bobMsgKey2.fill(0);
    }

    // Tampered counter, timestamp, message id, and senderEncryptionPubKey.
    expect(
      await verifySignedEnvelope({
        ...packet,
        envelope: { ...packet.envelope, counter: packet.envelope.counter + 1 },
      }),
    ).toBe(false);
    expect(
      await verifySignedEnvelope({
        ...packet,
        envelope: { ...packet.envelope, timestamp: packet.envelope.timestamp + 1 },
      }),
    ).toBe(false);
    expect(await verifySignedEnvelope({ ...packet, id: "sec-1-forged" })).toBe(false);
    expect(
      await verifySignedEnvelope({
        ...packet,
        senderEncryptionPubKey: encodeBytes(charlie.encryptionPublicKey),
      }),
    ).toBe(false);

    // Impersonated senderPubKey fails verification.
    expect(
      await verifySignedEnvelope({
        ...packet,
        senderPubKey: encodeBytes(charlie.signingPublicKey),
      }),
    ).toBe(false);

    // Valid packet signed by Charlie (not Alice) is rejected when expecting Alice.
    const charliePacket = await signEnvelope(packet.envelope, charlie, packet.id);
    expect(await verifySignedEnvelope(charliePacket)).toBe(true);
    await expect(
      receiveSignedMessage(
        bob,
        alice.signingPublicKey,
        cloneSession(bobSession),
        charliePacket,
      ),
    ).rejects.toThrow("expected peer identity");

    // Valid envelope addressed to Bob fails when opened by Charlie.
    await expect(openEnvelope(packet.envelope, charlie)).rejects.toThrow(
      "different recipient",
    );

    // Valid envelope fails when expectedSessionKey does not match the ratchet.
    const wrongKey = new Uint8Array(32).fill(0xab);
    await expect(
      openEnvelope(packet.envelope, bob, wrongKey),
    ).rejects.toThrow("does not match");
  });

  it("enforces MAX_SKIPPED_KEYS DoS boundaries, invalid counters, and bounded eviction", async () => {
    const alice = await generateIdentity();
    const bob = await generateIdentity();

    const baseBobSession = await createRatchetSession(
      bob.encryptionPublicKey,
      bob.encryptionPrivateKey,
      alice.encryptionPublicKey,
    );

    // Exact boundary: receiveCounter + MAX_SKIPPED_KEYS is tolerated and stashes MAX_SKIPPED_KEYS keys.
    const atBoundary = await deriveAndSkipReceiveKey(
      cloneSession(baseBobSession),
      MAX_SKIPPED_KEYS,
    );
    expect(atBoundary.skippedKeys).toHaveLength(MAX_SKIPPED_KEYS);
    expect(atBoundary.session.receiveCounter).toBe(MAX_SKIPPED_KEYS + 1);
    expect(atBoundary.session.skippedKeys?.size).toBe(MAX_SKIPPED_KEYS);
    atBoundary.messageKey.fill(0);

    // Verify the message key at the boundary actually decrypts Alice's corresponding envelope.
    let aliceWalk = await createRatchetSession(
      alice.encryptionPublicKey,
      alice.encryptionPrivateKey,
      bob.encryptionPublicKey,
    );
    let boundaryPacket: SignedEnvelope | undefined;
    for (let i = 0; i <= MAX_SKIPPED_KEYS; i += 1) {
      const out = await sendSignedMessage(
        alice,
        aliceWalk,
        bob.encryptionPublicKey,
        { type: "text", content: `boundary-${i}` },
        `b-${i}`,
      );
      aliceWalk = out.session;
      if (i === MAX_SKIPPED_KEYS) boundaryPacket = out.packet;
    }
    expect(boundaryPacket).toBeDefined();
    const boundaryRecv = await receiveSignedMessage(
      bob,
      alice.signingPublicKey,
      cloneSession(baseBobSession),
      boundaryPacket!,
    );
    expect(boundaryRecv.payload.content).toBe(`boundary-${MAX_SKIPPED_KEYS}`);
    expect(boundaryRecv.session.receiveCounter).toBe(MAX_SKIPPED_KEYS + 1);

    // One past boundary: receiveCounter + MAX_SKIPPED_KEYS + 1 MUST be rejected.
    const overBoundarySession = cloneSession(baseBobSession);
    await expect(
      deriveAndSkipReceiveKey(overBoundarySession, MAX_SKIPPED_KEYS + 1),
    ).rejects.toThrow("skip range");

    // Huge DoS jump counter MUST be rejected without advancing state.
    await expect(
      deriveAndSkipReceiveKey(cloneSession(baseBobSession), 1_000_000),
    ).rejects.toThrow("skip range");

    // Invalid counters: negative, non-integer, NaN, Infinity.
    for (const invalid of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      await expect(
        deriveAndSkipReceiveKey(cloneSession(baseBobSession), invalid),
      ).rejects.toThrow("skip range");
    }

    // Counter behind current receiveCounter with no stashed key MUST be rejected.
    await expect(
      deriveAndSkipReceiveKey(boundaryRecv.session, MAX_SKIPPED_KEYS),
    ).rejects.toThrow("skip range");

    // Cumulative overflow eviction: when skipped keys exceed MAX_SKIPPED_KEYS,
    // oldest entries are evicted and existingSkipped is NOT mutated in place.
    const existing = new Map<number, Uint8Array>(boundaryRecv.session.skippedKeys);
    const existingSnapshot = snapshotSkippedMap(existing);
    const furtherSkip = await deriveAndSkipReceiveKey(
      cloneSession(boundaryRecv.session),
      MAX_SKIPPED_KEYS + 5,
      existing,
    );
    furtherSkip.messageKey.fill(0);
    // Size stays capped at MAX_SKIPPED_KEYS.
    expect(furtherSkip.session.skippedKeys?.size).toBe(MAX_SKIPPED_KEYS);
    // Oldest entries (0..3) were evicted to make room for newly skipped counters (129..132).
    expect(furtherSkip.session.skippedKeys?.has(0)).toBe(false);
    expect(furtherSkip.session.skippedKeys?.has(1)).toBe(false);
    expect(furtherSkip.session.skippedKeys?.has(2)).toBe(false);
    expect(furtherSkip.session.skippedKeys?.has(3)).toBe(false);
    expect(furtherSkip.session.skippedKeys?.has(MAX_SKIPPED_KEYS + 4)).toBe(true);
    // Original existingSkipped map was untouched.
    expect(existing.size).toBe(MAX_SKIPPED_KEYS);
    expect(existing.has(0)).toBe(true);
    expect(snapshotSkippedMap(existing)).toEqual(existingSnapshot);
  });
});
