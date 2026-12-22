// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { database } from "../vault";

let useVaultStore!: typeof import("../../store/useVaultStore").useVaultStore;

function makeStorage() {
  return {
    getItem: vi.fn(() => null),
    setItem: vi.fn(),
    removeItem: vi.fn(),
    clear: vi.fn(),
  };
}

beforeAll(async () => {
  Object.defineProperty(window, "localStorage", {
    configurable: true,
    value: makeStorage(),
  });
  Object.defineProperty(window, "sessionStorage", {
    configurable: true,
    value: makeStorage(),
  });
  ({ useVaultStore } = await import("../../store/useVaultStore"));
});

beforeEach(async () => {
  await database.open();
  await Promise.all(database.tables.map((table) => table.clear()));
});

afterEach(async () => {
  useVaultStore.setState({
    isReady: false,
    initError: null,
    vaultKey: null,
    identity: null,
    profile: null,
  });
  window.sessionStorage.clear();
  window.localStorage.clear();
});

afterAll(() => database.close());

describe("device identity store", () => {
  it("starts uninitialized with no lock flags", () => {
    const state = useVaultStore.getState();
    expect(state.isReady).toBe(false);
    expect(state.initError).toBeNull();
    expect("isUnlocked" in state).toBe(false);
    expect("lockVault" in state).toBe(false);
  });

  it("seamlessly initializes and persists a device identity on first open", async () => {
    await useVaultStore.getState().initializeVault();

    expect(useVaultStore.getState().isReady).toBe(true);
    expect(useVaultStore.getState().identity).not.toBeNull();
    expect(useVaultStore.getState().vaultKey).not.toBeNull();
    expect(await database.vault.get("primary")).toBeDefined();
  });

  it("clears and zeroes in-memory keys on clearMemoryKeys", () => {
    const key = new Uint8Array(32).fill(7);
    useVaultStore.setState({ isReady: true, vaultKey: key });

    useVaultStore.getState().clearMemoryKeys();

    expect(useVaultStore.getState().isReady).toBe(false);
    expect(useVaultStore.getState().vaultKey).toBeNull();
    expect([...key].every((byte) => byte === 0)).toBe(true);
  });

  it("recovers cleanly on fresh tab when localStorage contains a stale or corrupted wrapped key", async () => {
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.deleteDatabase("cloak-vault-wrapper");
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
    const getItemSpy = vi.spyOn(window.localStorage, "getItem").mockReturnValue(
      JSON.stringify({ version: 1, iv: "AAAAAAAAAAAAAAAA", ciphertext: "corrupted" }),
    );
    const removeItemSpy = vi.spyOn(window.localStorage, "removeItem");

    try {
      await useVaultStore.getState().initializeVault();
      expect(useVaultStore.getState().isReady).toBe(true);
      expect(useVaultStore.getState().initError).toBeNull();
      expect(useVaultStore.getState().identity).not.toBeNull();
      expect(removeItemSpy).toHaveBeenCalledWith("cloak.vault-key.v1");
    } finally {
      getItemSpy.mockRestore();
      removeItemSpy.mockRestore();
    }
  });
});
