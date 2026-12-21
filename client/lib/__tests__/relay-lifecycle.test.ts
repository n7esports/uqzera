import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { generateIdentity, type IdentityKeys } from "../crypto";
import {
  buildEnvelope,
  encodeBytes,
  openEnvelope,
  signEnvelope,
  verifySignedEnvelope,
  type SignedEnvelope,
} from "../protocol";
import * as sqliteStore from "../sqliteStore";
import { transportManager, type TransportCallbacks } from "../transport";
import {
  startChatServices,
  stopChatServices,
  useChatStore,
} from "../../store/useChatStore";
import { useVaultStore } from "../../store/useVaultStore";
import { useSettingsStore } from "../../store/useSettingsStore";

function createMemoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
    clear: () => {
      data.clear();
    },
    get length() {
      return data.size;
    },
    key: (index: number) => Array.from(data.keys())[index] ?? null,
  };
}

function cloneIdentity(id: IdentityKeys): IdentityKeys {
  return {
    signingPublicKey: id.signingPublicKey.slice(),
    signingPrivateKey: id.signingPrivateKey.slice(),
    encryptionPublicKey: id.encryptionPublicKey.slice(),
    encryptionPrivateKey: id.encryptionPrivateKey.slice(),
  };
}

describe("relay lifecycle (unlock -> start -> E2EE send/receive -> lock)", () => {
  beforeEach(async () => {
    vi.stubGlobal("localStorage", createMemoryStorage());
    await sqliteStore.clearStore();
    useSettingsStore.setState({ relayUrl: "ws://relay.test.local:8080" });
    useChatStore.setState({
      chats: [],
      messagesMap: {},
      pendingRequests: [],
      notes: [],
      activeChatId: null,
      activeNoteId: null,
      isRelayConnected: false,
      relayStatus: "disconnected",
      transportError: null,
      error: null,
    });
    useVaultStore.setState({
      isUnlocked: false,
      vaultKey: null,
      identity: null,
    });
  });

  afterEach(async () => {
    stopChatServices();
    vi.restoreAllMocks();
    await sqliteStore.clearStore();
    useVaultStore.setState({
      isUnlocked: false,
      vaultKey: null,
      identity: null,
    });
    vi.unstubAllGlobals();
  });

  it("starts transport with real Ed25519 signingPrivateKey, exchanges E2EE messages, rejects spoofed senders, and zeroes/clears state on lock", async () => {
    const alice = await generateIdentity();
    const aliceForVault = cloneIdentity(alice);
    const bob = await generateIdentity();
    const attacker = await generateIdentity();
    const dek = new Uint8Array(32).fill(77);

    let capturedCallbacks: TransportCallbacks | null = null;
    const sentPackets: SignedEnvelope[] = [];

    const startSpy = vi
      .spyOn(transportManager, "start")
      .mockImplementation((_vk, _pubKey, callbacks, _signPrivKey, _url) => {
        capturedCallbacks = callbacks;
        callbacks.onConnectionChange("connected");
      });
    const stopSpy = vi.spyOn(transportManager, "stop");
    const sendSpy = vi
      .spyOn(transportManager, "sendEnvelope")
      .mockImplementation(async (packet) => {
        sentPackets.push(packet);
      });

    // Unlock vault with Alice's real libsodium identity.
    useVaultStore.setState({
      isUnlocked: true,
      vaultKey: dek,
      identity: aliceForVault,
    });

    await startChatServices();

    expect(startSpy).toHaveBeenCalledTimes(1);
    const [calledDek, calledPubKey, , calledSigningPrivKey, calledUrl] =
      startSpy.mock.calls[0];
    expect(calledDek).toBe(dek);
    expect(calledPubKey).toBe(encodeBytes(alice.signingPublicKey));
    expect(calledSigningPrivKey).toBeInstanceOf(Uint8Array);
    expect(calledSigningPrivKey?.length).toBe(64);
    expect(Array.from(calledSigningPrivKey!)).toEqual(
      Array.from(alice.signingPrivateKey),
    );
    expect(calledUrl).toBe("ws://relay.test.local:8080");
    expect(useChatStore.getState().isRelayConnected).toBe(true);
    expect(capturedCallbacks).not.toBeNull();

    // Add Bob and send an E2EE message.
    const bobChat = await useChatStore
      .getState()
      .addContact("Bob", encodeBytes(bob.encryptionPublicKey));

    await useChatStore.getState().sendMessage(bobChat.id, {
      content: "Top secret hello Bob",
    });

    expect(sendSpy).toHaveBeenCalledTimes(1);
    const outboundPacket = sentPackets[0];
    expect(await verifySignedEnvelope(outboundPacket)).toBe(true);
    const decryptedByBob = await openEnvelope(outboundPacket.envelope, bob);
    expect(decryptedByBob.content).toBe("Top secret hello Bob");

    const localMsgs = useChatStore.getState().messagesMap[bobChat.id];
    expect(localMsgs).toHaveLength(1);
    expect(localMsgs[0].status).toBe("relayAccepted");

    // Offline fallback: message is stored locally as queued when send fails.
    sendSpy.mockRejectedValueOnce(new Error("Relay is offline"));
    await useChatStore.getState().sendMessage(bobChat.id, {
      content: "Queued while offline",
    });
    const afterOffline = useChatStore.getState().messagesMap[bobChat.id];
    expect(afterOffline).toHaveLength(2);
    expect(afterOffline[1].status).toBe("queued");

    // Legitimate incoming message from Bob decrypts, saves, and pins Bob's signing key.
    const bobEnv = await buildEnvelope(
      { type: "text", content: "Hi Alice from Bob" },
      alice.encryptionPublicKey,
      undefined,
      Date.now(),
      0,
    );
    const bobPacket = await signEnvelope(bobEnv, bob, "bob-msg-1");
    await capturedCallbacks!.onMessage(bobPacket);

    const afterBob = useChatStore.getState().messagesMap[bobChat.id];
    expect(afterBob).toHaveLength(3);
    expect(afterBob[2].content).toBe("Hi Alice from Bob");
    expect(afterBob[2].outgoing).toBe(false);

    // Attacker claims Bob's senderEncryptionPubKey and validly signs with attacker's Ed25519 key.
    const spoofEnv = await buildEnvelope(
      { type: "text", content: "Spoofed injection" },
      alice.encryptionPublicKey,
      undefined,
      Date.now(),
      1,
    );
    const spoofIdentity: IdentityKeys = {
      ...attacker,
      encryptionPublicKey: bob.encryptionPublicKey.slice(),
    };
    const spoofPacket = await signEnvelope(spoofEnv, spoofIdentity, "spoof-msg-1");
    expect(await verifySignedEnvelope(spoofPacket)).toBe(true);
    await capturedCallbacks!.onMessage(spoofPacket);

    expect(useChatStore.getState().messagesMap[bobChat.id]).toHaveLength(3);
    expect(useChatStore.getState().pendingRequests).toHaveLength(0);

    // Lock vault: transport stops, private keys are zeroed, plaintext state is wiped.
    useVaultStore.getState().lockVault();

    expect(stopSpy).toHaveBeenCalled();
    expect(useChatStore.getState().isRelayConnected).toBe(false);
    expect(useChatStore.getState().relayStatus).toBe("disconnected");
    expect(useChatStore.getState().chats).toHaveLength(0);
    expect(useChatStore.getState().messagesMap).toEqual({});
    expect(useChatStore.getState().pendingRequests).toHaveLength(0);
    expect(aliceForVault.signingPrivateKey.every((b) => b === 0)).toBe(true);
    expect(dek.every((b) => b === 0)).toBe(true);
  }, 30_000);
});
