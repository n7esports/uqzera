// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { beforeAll, describe, expect, it } from "vitest";
import {
  clearDEKMemory,
  decryptRow,
  findEncryptedRowsByScope,
  getOrCreateSeamlessDEK,
  storeEncryptedRow,
} from "../dek";
import { database, wipeVaultDatabase } from "../vault";

let originalDEK: Uint8Array;

beforeAll(async () => {
  originalDEK = await getOrCreateSeamlessDEK();
}, 30_000);

describe("device DEK storage", () => {
  it("loads the same seamless DEK on subsequent calls", async () => {
    const second = await getOrCreateSeamlessDEK();
    expect(second).toEqual(originalDEK);
  });

  it("rejects row AAD swaps and supports HMAC scope-tag lookup", async () => {
    const plaintext = new TextEncoder().encode("row payload");
    const table = "contacts";
    const rowId = "contact-1";
    await storeEncryptedRow(originalDEK, table, rowId, "owner", "self", plaintext);

    const stored = await database.encryptedRows.toCollection().first();
    expect(stored).toBeDefined();
    if (!stored) throw new Error("Encrypted row was not persisted.");
    expect(stored.id).toHaveLength(44);
    await expect(
      decryptRow(originalDEK, table, "contact-2", stored),
    ).rejects.toBeDefined();

    const matches = await findEncryptedRowsByScope(
      originalDEK,
      table,
      "owner",
      "self",
    );
    expect(matches).toHaveLength(1);
    expect(matches[0].rowId).toBe(rowId);
    expect(Array.from(matches[0].plaintext)).toEqual(Array.from(plaintext));
    await expect(
      findEncryptedRowsByScope(originalDEK, table, "owner", "other"),
    ).resolves.toEqual([]);
  });

  it("wipes persisted rows and zeroes in-memory DEKs", async () => {
    await storeEncryptedRow(
      originalDEK,
      "contacts",
      "wipe-check",
      "owner",
      "self",
      new TextEncoder().encode("must be erased"),
    );

    await wipeVaultDatabase();
    clearDEKMemory();
    await database.open();

    expect(await database.encryptedRows.count()).toBe(0);
    expect([...originalDEK].every((byte) => byte === 0)).toBe(true);
  });
});
