import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as sqliteStore from "../sqliteStore";
import { useVaultStore } from "../../store/useVaultStore";
import { useChatStore } from "../../store/useChatStore";

const STORAGE_KEY = "uqzera_sqlite_db_path";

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

describe("chat persistence across reload with vault DEK", () => {
  beforeEach(async () => {
    vi.stubGlobal("localStorage", createMemoryStorage());
    await sqliteStore.clearStore();
    useChatStore.setState({
      chats: [],
      messagesMap: {},
      notes: [],
      activeChatId: null,
      error: null,
    });
    useVaultStore.setState({
      isUnlocked: false,
      vaultKey: null,
      identity: null,
    });
  });

  afterEach(async () => {
    await sqliteStore.clearStore();
    useVaultStore.setState({
      isUnlocked: false,
      vaultKey: null,
      identity: null,
    });
    vi.unstubAllGlobals();
  });

  it("saves, closes, reloads, and decrypts chats and messages with the same DEK", async () => {
    const dek = new Uint8Array(32).fill(42);
    useVaultStore.setState({ isUnlocked: true, vaultKey: dek });

    const chat = await useChatStore.getState().addContact("Alice", "alice-pub-key");
    await useChatStore.getState().sendMessage(chat.id, {
      content: "hello across reload",
    });

    // Simulate page reload: flush & close in-memory SQLite and reset chat store.
    await sqliteStore.closeSqliteStore();
    useChatStore.setState({
      chats: [],
      messagesMap: {},
      notes: [],
      activeChatId: null,
      error: null,
    });

    const persisted = globalThis.localStorage.getItem(STORAGE_KEY);
    expect(persisted).toBeTruthy();
    expect(persisted).not.toContain("Alice");
    expect(persisted).not.toContain("hello across reload");

    // Reopen using the same vault DEK and confirm chat + message decrypt.
    await useChatStore.getState().loadChats();
    expect(useChatStore.getState().error).toBeNull();
    const reloadedChats = useChatStore.getState().chats;
    expect(reloadedChats.some((entry) => entry.id === chat.id && entry.alias === "Alice")).toBe(true);

    const reloadedMessages = await sqliteStore.getMessagesForChat(chat.id);
    expect(reloadedMessages).toHaveLength(1);
    expect(reloadedMessages[0]?.content).toBe("hello across reload");

    // Simulate another reload with the wrong DEK: decryption must fail.
    await sqliteStore.closeSqliteStore();
    const wrongDek = new Uint8Array(32).fill(99);
    const wrongPassphrase = await sqliteStore.deriveSqlitePassphrase(wrongDek);
    await expect(sqliteStore.initSqliteStore(wrongPassphrase)).rejects.toThrow();
  }, 30_000);
});
