import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  encodeGroupWirePayload,
  parseGroupWirePayload,
  validateGroupMemberKey,
} from "../groups";
import {
  buildEnvelope,
  createRatchetSession,
  encodeBytes,
  rotateSessionKey,
  signEnvelope,
} from "../protocol";
import { generateIdentity, initCrypto } from "../crypto";
import { useVaultStore } from "../../store/useVaultStore";
import {
  handleIncomingEnvelope,
  useChatStore,
} from "../../store/useChatStore";
import * as sqliteStore from "../sqliteStore";
import { transportManager } from "../transport";

describe("Contact save persistence & E2EE Groups", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    if (typeof localStorage !== "undefined") {
      localStorage.clear();
    }
    useChatStore.setState({
      activeChatId: null,
      chats: [],
      messagesMap: {},
      pendingRequests: [],
      groups: [],
      pendingGroupInvites: [],
      isLoading: false,
      error: null,
    });
  });

  it("validates group member keys (valid uqz1, valid hex, duplicate, self-key, invalid)", () => {
    const ownEnc = "aa".repeat(32);
    const member1Enc = "bb".repeat(32);
    const member1Sign = "cc".repeat(32);
    const validShareId = `uqz1.${member1Enc}${member1Sign}`;

    const okShare = validateGroupMemberKey(validShareId, ownEnc, []);
    expect(okShare.ok).toBe(true);
    if (okShare.ok) {
      expect(okShare.encryptionPubKey).toBe(member1Enc);
      expect(okShare.signingPubKey).toBe(member1Sign);
    }

    const okHex = validateGroupMemberKey("dd".repeat(32), ownEnc, [member1Enc]);
    expect(okHex.ok).toBe(true);

    const dup = validateGroupMemberKey(member1Enc, ownEnc, [member1Enc]);
    expect(dup.ok).toBe(false);
    if (!dup.ok) expect(dup.error).toMatch(/already/i);

    const self = validateGroupMemberKey(ownEnc, ownEnc, []);
    expect(self.ok).toBe(false);
    if (!self.ok) expect(self.error).toMatch(/own key/i);

    const invalid = validateGroupMemberKey("not-a-valid-key", ownEnc, []);
    expect(invalid.ok).toBe(false);
  });

  it("regression: saved contact persists across concurrent loadChats() hydration and can send messages", async () => {
    await initCrypto();
    const myIdentity = await generateIdentity();
    const peerIdentity = await generateIdentity();
    useVaultStore.setState({
      vaultKey: new Uint8Array(32).fill(7),
      identity: myIdentity,
      isInitializing: false,
      initError: null,
    });

    vi.spyOn(sqliteStore, "initSqliteStore").mockResolvedValue(undefined as any);
    vi.spyOn(sqliteStore, "saveChat").mockResolvedValue(undefined as any);
    vi.spyOn(sqliteStore, "saveMessage").mockResolvedValue(undefined as any);
    vi.spyOn(sqliteStore, "saveSession").mockResolvedValue(undefined as any);
    vi.spyOn(sqliteStore, "getSession").mockResolvedValue(null as any);
    vi.spyOn(sqliteStore, "flushPendingPersist").mockResolvedValue(undefined as any);
    // Simulate stale SQLite snapshot returned by an in-flight loadChats()
    vi.spyOn(sqliteStore, "getChats").mockResolvedValue([] as any);
    vi.spyOn(sqliteStore, "getNotes").mockResolvedValue([] as any);
    vi.spyOn(transportManager, "sendEnvelope").mockResolvedValue(undefined as any);

    const peerEnc = encodeBytes(peerIdentity.encryptionPublicKey);
    const peerSign = encodeBytes(peerIdentity.signingPublicKey);

    const saved = await useChatStore.getState().addContact("Alice", peerEnc, peerSign);
    expect(saved.alias).toBe("Alice");
    expect(sqliteStore.flushPendingPersist).toHaveBeenCalled();

    // Even if loadChats() finishes after addContact() with stale storage, Alice remains in state
    await useChatStore.getState().loadChats();
    const found = useChatStore.getState().chats.find((c) => c.id === saved.id);
    expect(found).toBeDefined();
    expect(found?.alias).toBe("Alice");

    // Sending a message to the newly saved contact succeeds
    await useChatStore.getState().sendMessage(saved.id, { content: "Hello Alice" });
    const msgs = useChatStore.getState().messagesMap[saved.id] || [];
    expect(msgs.length).toBe(1);
    expect(msgs[0].content).toBe("Hello Alice");
  });

  it("creates a group, dispatches encrypted GROUP_INVITE to all members, accepts invite, and routes GROUP_MESSAGE", async () => {
    await initCrypto();
    const creator = await generateIdentity();
    const memberA = await generateIdentity();
    const memberB = await generateIdentity();

    useVaultStore.setState({
      vaultKey: new Uint8Array(32).fill(9),
      identity: creator,
      isInitializing: false,
      initError: null,
    });

    vi.spyOn(sqliteStore, "initSqliteStore").mockResolvedValue(undefined as any);
    vi.spyOn(sqliteStore, "saveChat").mockResolvedValue(undefined as any);
    vi.spyOn(sqliteStore, "saveMessage").mockResolvedValue(undefined as any);
    vi.spyOn(sqliteStore, "saveSession").mockResolvedValue(undefined as any);
    vi.spyOn(sqliteStore, "getSession").mockResolvedValue(null as any);
    vi.spyOn(sqliteStore, "flushPendingPersist").mockResolvedValue(undefined as any);
    const sendSpy = vi
      .spyOn(transportManager, "sendEnvelope")
      .mockResolvedValue(undefined as any);

    const memberAEnc = encodeBytes(memberA.encryptionPublicKey);
    const memberASign = encodeBytes(memberA.signingPublicKey);
    const memberBEnc = encodeBytes(memberB.encryptionPublicKey);
    const memberBSign = encodeBytes(memberB.signingPublicKey);

    const groupChat = await useChatStore.getState().createGroup("Core Ops", [
      { encryptionPubKey: memberAEnc, signingPubKey: memberASign, alias: "Member A" },
      { encryptionPubKey: memberBEnc, signingPubKey: memberBSign, alias: "Member B" },
    ]);

    expect(groupChat.kind).toBe("group");
    expect(groupChat.alias).toBe("Core Ops");
    // Dispatched 2 encrypted GROUP_INVITE envelopes (one per member)
    expect(sendSpy).toHaveBeenCalledTimes(2);
    const invitePacketForA = sendSpy.mock.calls[0][0];

    // Switch context to Member A receiving the invite
    useVaultStore.setState({
      isReady: true,
      vaultKey: new Uint8Array(32).fill(10),
      identity: memberA,
    });
    useChatStore.setState({
      chats: [],
      messagesMap: {},
      groups: [],
      pendingGroupInvites: [],
    });

    await handleIncomingEnvelope(invitePacketForA);
    expect(useChatStore.getState().pendingGroupInvites.length).toBe(1);
    expect(useChatStore.getState().pendingGroupInvites[0].groupName).toBe("Core Ops");

    // Accept the group invite
    const joined = await useChatStore.getState().acceptGroupInvite(groupChat.id);
    expect(joined?.id).toBe(groupChat.id);
    expect(useChatStore.getState().pendingGroupInvites.length).toBe(0);
    expect(useChatStore.getState().groups.some((g) => g.groupId === groupChat.id)).toBe(true);

    // Creator sends a GROUP_MESSAGE to Member A and Member A routes it by groupId
    const ratchet = await createRatchetSession(
      creator.encryptionPublicKey,
      creator.encryptionPrivateKey,
      memberA.encryptionPublicKey,
    );
    const { messageKey } = await rotateSessionKey(ratchet, "send");
    const wire = encodeGroupWirePayload({
      type: "GROUP_MESSAGE",
      groupId: groupChat.id,
      body: "Encrypted group ping",
      senderAlias: "Creator",
    });
    expect(parseGroupWirePayload(wire)?.type).toBe("GROUP_MESSAGE");

    const env = await buildEnvelope(
      { type: "text", content: wire },
      memberA.encryptionPublicKey,
      messageKey,
      Date.now(),
      0,
    );
    const signedGroupMsg = await signEnvelope(
      env,
      creator,
      "grp-msg-1",
      memberASign,
    );

    await handleIncomingEnvelope(signedGroupMsg);
    const groupMsgs = useChatStore.getState().messagesMap[groupChat.id] || [];
    expect(groupMsgs.length).toBe(1);
    expect(groupMsgs[0].content).toBe("Encrypted group ping");
    expect(groupMsgs[0].senderAlias).toBe("Creator");
  });
});
