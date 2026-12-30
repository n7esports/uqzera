import { beforeEach, describe, expect, it } from "vitest";
import { generateIdentity, initCrypto } from "../crypto";
import {
  buildEnvelope,
  createRatchetSession,
  decryptDoubleRatchetMessage,
  dhRatchetStep,
  encodeBytes,
  encryptDoubleRatchetMessage,
  initDoubleRatchetSession,
  MAX_DOUBLE_RATCHET_SKIPPED_KEYS,
  openEnvelope,
  resetSeenEnvelopes,
  rotateSessionKey,
  type DoubleRatchetSession,
} from "../protocol";

function cloneDrSession(session: DoubleRatchetSession): DoubleRatchetSession {
  return {
    ...session,
    rootKey: session.rootKey.slice(),
    dhSendPrivateKey: session.dhSendPrivateKey.slice(),
    dhSendPublicKey: session.dhSendPublicKey.slice(),
    dhRecvPublicKey: session.dhRecvPublicKey ? session.dhRecvPublicKey.slice() : null,
    sendChainKey: session.sendChainKey.slice(),
    receiveChainKey: session.receiveChainKey.slice(),
    drSkippedKeys: new Map(
      Array.from(session.drSkippedKeys.entries(), ([k, v]) => [k, v.slice()]),
    ),
  };
}

async function createPairedSessions() {
  const sodium = await initCrypto();
  const alice = await generateIdentity();
  const bob = await generateIdentity();
  const sharedSecret = sodium.randombytes_buf(sodium.crypto_secretbox_KEYBYTES);

  const bobSession = await initDoubleRatchetSession({
    sharedSecret,
    remotePubKey: encodeBytes(alice.signingPublicKey),
    role: "responder",
  });
  const aliceSession = await initDoubleRatchetSession({
    sharedSecret,
    remotePubKey: encodeBytes(bob.signingPublicKey),
    role: "initiator",
    remoteDhPublicKey: bobSession.dhSendPublicKey,
  });

  return { sodium, alice, bob, aliceSession, bobSession };
}

describe("X25519 Double Ratchet", () => {
  beforeEach(() => {
    resetSeenEnvelopes();
  });

  it("completes multi-turn bidirectional messaging with rotating DH keys and replay protection", async () => {
    const { alice, bob } = await createPairedSessions();
    let { aliceSession, bobSession } = await createPairedSessions();
    const alicePub = encodeBytes(alice.signingPublicKey);
    const bobPub = encodeBytes(bob.signingPublicKey);

    // Turn 1: Alice -> Bob
    const m1 = await encryptDoubleRatchetMessage(
      aliceSession,
      { type: "text", content: "hello bob 1" },
      alice,
      bobPub,
      "dr-msg-1",
    );
    aliceSession = m1.session;
    const r1 = await decryptDoubleRatchetMessage(bobSession, m1.envelope);
    bobSession = r1.session;
    expect(r1.payload.content).toBe("hello bob 1");

    // Replaying the exact same envelope is rejected by SeenEnvelopeTracker
    await expect(
      decryptDoubleRatchetMessage(bobSession, m1.envelope),
    ).rejects.toThrow("Replayed");

    // Turn 2: Bob -> Alice (triggers DH ratchet on Alice)
    const m2 = await encryptDoubleRatchetMessage(
      bobSession,
      { type: "text", content: "hello alice 2" },
      bob,
      alicePub,
      "dr-msg-2",
    );
    bobSession = m2.session;
    const r2 = await decryptDoubleRatchetMessage(aliceSession, m2.envelope);
    aliceSession = r2.session;
    expect(r2.payload.content).toBe("hello alice 2");

    // Turn 3: Alice -> Bob (Alice has rotated her DH key)
    const m3 = await encryptDoubleRatchetMessage(
      aliceSession,
      { type: "text", content: "hello bob 3" },
      alice,
      bobPub,
      "dr-msg-3",
    );
    aliceSession = m3.session;
    expect(m3.envelope.header.dhPubKey).not.toBe(m1.envelope.header.dhPubKey);
    const r3 = await decryptDoubleRatchetMessage(bobSession, m3.envelope);
    bobSession = r3.session;
    expect(r3.payload.content).toBe("hello bob 3");

    // Tampering with ciphertext or header fails signature verification
    await expect(
      decryptDoubleRatchetMessage(
        bobSession,
        {
          ...m3.envelope,
          id: "dr-msg-3-tampered",
          header: { ...m3.envelope.header, counter: 99 },
        },
        { checkReplay: false },
      ),
    ).rejects.toThrow("signature is invalid");
  });

  it("enforces forward secrecy by zeroing old chain and DH private keys", async () => {
    const { alice, bob, aliceSession: initAlice, bobSession: initBob } =
      await createPairedSessions();
    let aliceSession = initAlice;
    let bobSession = initBob;
    const bobPub = encodeBytes(bob.signingPublicKey);

    const oldSendChainRef = aliceSession.sendChainKey;
    const m1 = await encryptDoubleRatchetMessage(
      aliceSession,
      { type: "text", content: "secret 1" },
      alice,
      bobPub,
      "fs-1",
    );
    aliceSession = m1.session;
    // Old sending chain key buffer must be zeroed in place
    expect(oldSendChainRef.every((b) => b === 0)).toBe(true);

    const r1 = await decryptDoubleRatchetMessage(bobSession, m1.envelope);
    bobSession = r1.session;
    expect(r1.payload.content).toBe("secret 1");

    // Capture old DH private key before a DH ratchet step
    const oldBobDhPrivRef = bobSession.dhSendPrivateKey;
    const oldBobRootRef = bobSession.rootKey;
    const freshKeypair = (await initCrypto()).crypto_box_keypair();
    const stepped = await dhRatchetStep(bobSession, freshKeypair.publicKey);
    expect(oldBobDhPrivRef.every((b) => b === 0)).toBe(true);
    expect(oldBobRootRef.every((b) => b === 0)).toBe(true);
    expect(stepped.dhSendPublicKey).not.toEqual(bobSession.dhSendPublicKey);

    // Later session state cannot decrypt an earlier message
    await expect(
      decryptDoubleRatchetMessage(bobSession, m1.envelope, { checkReplay: false }),
    ).rejects.toThrow();
  });

  it("self-heals after state compromise via a DH ratchet turn (post-compromise security)", async () => {
    const { alice, bob, aliceSession: initAlice, bobSession: initBob } =
      await createPairedSessions();
    let aliceSession = initAlice;
    let bobSession = initBob;
    const alicePub = encodeBytes(alice.signingPublicKey);
    const bobPub = encodeBytes(bob.signingPublicKey);

    // Initial message so both sides have active chains
    const m1 = await encryptDoubleRatchetMessage(
      aliceSession,
      { type: "text", content: "before compromise" },
      alice,
      bobPub,
      "pcs-1",
    );
    aliceSession = m1.session;
    const r1 = await decryptDoubleRatchetMessage(bobSession, m1.envelope);
    bobSession = r1.session;

    // Attacker steals a full snapshot of Bob's Double Ratchet state
    const compromisedBob = cloneDrSession(bobSession);

    // Bob replies (using his current DH key), Alice receives and rotates her DH key
    const m2 = await encryptDoubleRatchetMessage(
      bobSession,
      { type: "text", content: "bob reply" },
      bob,
      alicePub,
      "pcs-2",
    );
    bobSession = m2.session;
    const r2 = await decryptDoubleRatchetMessage(aliceSession, m2.envelope);
    aliceSession = r2.session;

    // Alice sends a message under her fresh DH key, Bob receives and rotates his DH key
    const m3 = await encryptDoubleRatchetMessage(
      aliceSession,
      { type: "text", content: "alice fresh dh" },
      alice,
      bobPub,
      "pcs-3",
    );
    aliceSession = m3.session;
    const r3 = await decryptDoubleRatchetMessage(bobSession, m3.envelope);
    bobSession = r3.session;

    // Bob now replies under his newly rotated DH key (unknown to attacker)
    const m4 = await encryptDoubleRatchetMessage(
      bobSession,
      { type: "text", content: "bob post-heal" },
      bob,
      alicePub,
      "pcs-4",
    );
    bobSession = m4.session;
    const r4 = await decryptDoubleRatchetMessage(aliceSession, m4.envelope);
    aliceSession = r4.session;

    // Alice sends a confidential message derived from the new DH exchange
    const m5 = await encryptDoubleRatchetMessage(
      aliceSession,
      { type: "text", content: "healed secret payload" },
      alice,
      bobPub,
      "pcs-5",
    );
    aliceSession = m5.session;

    // Legitimate Bob decrypts cleanly
    const r5 = await decryptDoubleRatchetMessage(bobSession, m5.envelope);
    expect(r5.payload.content).toBe("healed secret payload");

    // Attacker holding the compromised snapshot cannot decrypt the healed message
    await expect(
      decryptDoubleRatchetMessage(compromisedBob, m5.envelope, {
        checkReplay: false,
      }),
    ).rejects.toThrow();
  });

  it("delivers out-of-order messages and enforces bounded 1,000-entry FIFO eviction", async () => {
    const { alice, bob, aliceSession: initAlice, bobSession: initBob } =
      await createPairedSessions();
    let aliceSession = initAlice;
    let bobSession = initBob;
    const alicePub = encodeBytes(alice.signingPublicKey);
    const bobPub = encodeBytes(bob.signingPublicKey);

    // Send 4 messages from Alice and deliver them out of order: 3, 1, 0, 2
    const sent = [];
    for (let i = 0; i < 4; i += 1) {
      const res = await encryptDoubleRatchetMessage(
        aliceSession,
        { type: "text", content: `ooo-${i}` },
        alice,
        bobPub,
        `ooo-${i}`,
      );
      aliceSession = res.session;
      sent.push(res.envelope);
    }

    const d3 = await decryptDoubleRatchetMessage(bobSession, sent[3]);
    bobSession = d3.session;
    expect(d3.payload.content).toBe("ooo-3");
    expect(bobSession.drSkippedKeys.size).toBe(3);

    for (const idx of [1, 0, 2]) {
      const dec = await decryptDoubleRatchetMessage(bobSession, sent[idx]);
      bobSession = dec.session;
      expect(dec.payload.content).toBe(`ooo-${idx}`);
    }
    expect(bobSession.drSkippedKeys.size).toBe(0);

    // Bounded 1,000-entry FIFO eviction across two DH turns (600 + 600 skipped = 1,200)
    const turn1Envelopes = [];
    for (let i = 0; i < 601; i += 1) {
      const res = await encryptDoubleRatchetMessage(
        aliceSession,
        { type: "text", content: `t1-${i}` },
        alice,
        bobPub,
        `t1-${i}`,
      );
      aliceSession = res.session;
      turn1Envelopes.push(res.envelope);
    }
    // Deliver only the 601st message (skips 600 keys)
    const dTurn1Last = await decryptDoubleRatchetMessage(
      bobSession,
      turn1Envelopes[600],
    );
    bobSession = dTurn1Last.session;
    expect(bobSession.drSkippedKeys.size).toBe(600);

    // Ping-pong to rotate DH key
    const bobPing = await encryptDoubleRatchetMessage(
      bobSession,
      { type: "text", content: "ping" },
      bob,
      alicePub,
      "fifo-ping",
    );
    bobSession = bobPing.session;
    const alicePong = await decryptDoubleRatchetMessage(
      aliceSession,
      bobPing.envelope,
    );
    aliceSession = alicePong.session;

    // Turn 2: send 601 messages, deliver only the last (skips another 600 keys)
    const turn2Envelopes = [];
    for (let i = 0; i < 601; i += 1) {
      const res = await encryptDoubleRatchetMessage(
        aliceSession,
        { type: "text", content: `t2-${i}` },
        alice,
        bobPub,
        `t2-${i}`,
      );
      aliceSession = res.session;
      turn2Envelopes.push(res.envelope);
    }
    const dTurn2Last = await decryptDoubleRatchetMessage(
      bobSession,
      turn2Envelopes[600],
    );
    bobSession = dTurn2Last.session;

    // Cache must be capped at MAX_DOUBLE_RATCHET_SKIPPED_KEYS (1,000)
    expect(bobSession.drSkippedKeys.size).toBe(MAX_DOUBLE_RATCHET_SKIPPED_KEYS);

    // Oldest entry (turn1Envelopes[0]) was evicted by FIFO
    await expect(
      decryptDoubleRatchetMessage(bobSession, turn1Envelopes[0]),
    ).rejects.toThrow();

    // Newest skipped entry (turn2Envelopes[599]) is still cached and decryptable
    const dRecent = await decryptDoubleRatchetMessage(
      bobSession,
      turn2Envelopes[599],
    );
    expect(dRecent.payload.content).toBe("t2-599");
  });

  it("preserves backward compatibility with legacy v1 symmetric ratchet sessions", async () => {
    const alice = await generateIdentity();
    const bob = await generateIdentity();
    const aliceV1 = await createRatchetSession(
      alice.encryptionPublicKey,
      alice.encryptionPrivateKey,
      bob.encryptionPublicKey,
    );
    const bobV1 = await createRatchetSession(
      bob.encryptionPublicKey,
      bob.encryptionPrivateKey,
      alice.encryptionPublicKey,
    );

    const sendStep = await rotateSessionKey(aliceV1, "send");
    const recvStep = await rotateSessionKey(bobV1, "receive");
    const env = await buildEnvelope(
      { type: "text", content: "legacy v1 message" },
      bob.encryptionPublicKey,
      sendStep.messageKey,
    );
    const opened = await openEnvelope(env, bob, recvStep.messageKey);
    expect(opened.content).toBe("legacy v1 message");
  });
});
