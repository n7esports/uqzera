import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as sqliteStore from "../sqliteStore";
import { transportManager } from "../transport";
import { useVaultStore } from "../../store/useVaultStore";
import {
  SANDBOX_CHAT_ID,
  isSandboxChat,
  useChatStore,
} from "../../store/useChatStore";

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

describe("UQZERA Sandbox conversation", () => {
  beforeEach(async () => {
    vi.stubGlobal("localStorage", createMemoryStorage());
    await sqliteStore.clearStore();
    useChatStore.setState({
      chats: [],
      messagesMap: {},
      notes: [],
      activeChatId: null,
      peerTypingByChat: {},
      error: null,
    });
    const dek = new Uint8Array(32).fill(7);
    useVaultStore.setState({
      isReady: true,
      vaultKey: dek,
      identity: null,
    });
  });

  afterEach(async () => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    await sqliteStore.clearStore();
    useVaultStore.setState({
      isReady: false,
      vaultKey: null,
      identity: null,
    });
    vi.unstubAllGlobals();
  });

  it("identifies the sandbox chat via SANDBOX_CHAT_ID and isSandboxChat", () => {
    expect(SANDBOX_CHAT_ID).toBe("sandbox-demo");
    expect(isSandboxChat({ id: SANDBOX_CHAT_ID })).toBe(true);
    expect(isSandboxChat({ id: "chat-direct-1" })).toBe(false);
    expect(isSandboxChat({ id: "private-notes" })).toBe(false);
    expect(isSandboxChat(null)).toBe(false);
    expect(isSandboxChat(undefined)).toBe(false);
  });

  it("seeds 3 pre-populated messages including a reply quote and a reaction", async () => {
    await useChatStore.getState().loadChats();

    const state = useChatStore.getState();
    const sandboxChat = state.chats.find((c) => c.id === SANDBOX_CHAT_ID);
    expect(sandboxChat).toBeDefined();
    expect(sandboxChat?.alias).toBe("UQZERA Sandbox");
    expect(isSandboxChat(sandboxChat)).toBe(true);

    const messages = state.messagesMap[SANDBOX_CHAT_ID] ?? [];
    expect(messages).toHaveLength(3);

    const withReaction = messages.find(
      (m) => Array.isArray(m.reactions) && m.reactions.length > 0,
    );
    expect(withReaction).toBeDefined();
    expect(withReaction?.reactions).toContain("👍");

    const withReplyQuote = messages.find((m) => Boolean(m.replyTo));
    expect(withReplyQuote).toBeDefined();
    expect(withReplyQuote?.replyTo?.id).toBe(messages[0]?.id);
    expect(withReplyQuote?.replyTo?.alias).toBe("UQZERA Sandbox");
    expect(withReplyQuote?.replyTo?.excerpt).toContain("UQZERA Sandbox");
  }, 30_000);

  it("delivers a local auto-reply without ever calling transportManager.sendEnvelope", async () => {
    await useChatStore.getState().loadChats();
    const sendSpy = vi
      .spyOn(transportManager, "sendEnvelope")
      .mockResolvedValue(undefined);

    vi.useFakeTimers();
    await useChatStore.getState().sendMessage(SANDBOX_CHAT_ID, {
      content: "hello sandbox",
    });

    expect(sendSpy).not.toHaveBeenCalled();

    const afterSend = useChatStore.getState().messagesMap[SANDBOX_CHAT_ID] ?? [];
    expect(afterSend).toHaveLength(4);
    const outgoing = afterSend[3];
    expect(outgoing?.outgoing).toBe(true);
    expect(outgoing?.content).toBe("hello sandbox");
    expect(outgoing?.status).toBe("sent");

    // Advance past delivered (220ms), read + typing (460ms), and auto-reply (1560ms).
    await vi.advanceTimersByTimeAsync(250);
    expect(
      useChatStore.getState().messagesMap[SANDBOX_CHAT_ID]?.find((m) => m.id === outgoing?.id)?.status,
    ).toBe("delivered");

    await vi.advanceTimersByTimeAsync(250);
    expect(
      useChatStore.getState().messagesMap[SANDBOX_CHAT_ID]?.find((m) => m.id === outgoing?.id)?.status,
    ).toBe("read");
    expect(useChatStore.getState().peerTypingByChat[SANDBOX_CHAT_ID]).toBe(true);

    await vi.advanceTimersByTimeAsync(1200);
    const finalMessages = useChatStore.getState().messagesMap[SANDBOX_CHAT_ID] ?? [];
    expect(finalMessages).toHaveLength(5);
    const reply = finalMessages[4];
    expect(reply?.outgoing).toBe(false);
    expect(reply?.content).toContain("UQZERA Sandbox");
    expect(useChatStore.getState().peerTypingByChat[SANDBOX_CHAT_ID]).toBeFalsy();
    expect(sendSpy).not.toHaveBeenCalled();
  }, 30_000);

  it("stays deleted after deleteChat and across subsequent reloads", async () => {
    await useChatStore.getState().loadChats();
    expect(
      useChatStore.getState().chats.some((c) => c.id === SANDBOX_CHAT_ID),
    ).toBe(true);

    await useChatStore.getState().deleteChat(SANDBOX_CHAT_ID);
    expect(
      useChatStore.getState().chats.some((c) => c.id === SANDBOX_CHAT_ID),
    ).toBe(false);
    expect(useChatStore.getState().messagesMap[SANDBOX_CHAT_ID]).toBeUndefined();

    // Simulate reload: close SQLite, clear in-memory store, and reload chats.
    await sqliteStore.closeSqliteStore();
    useChatStore.setState({
      chats: [],
      messagesMap: {},
      notes: [],
      activeChatId: null,
      error: null,
    });

    await useChatStore.getState().loadChats();
    expect(
      useChatStore.getState().chats.some((c) => c.id === SANDBOX_CHAT_ID),
    ).toBe(false);
  }, 30_000);
});
