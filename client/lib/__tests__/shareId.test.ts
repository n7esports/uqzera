import { describe, expect, it } from "vitest";
import { buildShareId, truncateShareId } from "../shareId";
import { parseShareKey } from "../contracts/shareKey";

describe("shareId", () => {
  it("returns empty string for null or invalid key lengths", () => {
    expect(buildShareId(null)).toBe("");
    expect(
      buildShareId({
        encryptionPublicKey: new Uint8Array(16),
        signingPublicKey: new Uint8Array(32),
      }),
    ).toBe("");
    expect(
      buildShareId({
        encryptionPublicKey: new Uint8Array(32),
        signingPublicKey: new Uint8Array(16),
      }),
    ).toBe("");
  });

  it("builds a canonical 133-char uqz1.* Share ID that round-trips through parseShareKey", () => {
    const encryptionPublicKey = Uint8Array.from({ length: 32 }, (_, i) => i);
    const signingPublicKey = Uint8Array.from({ length: 32 }, (_, i) => 255 - i);
    const shareId = buildShareId({ encryptionPublicKey, signingPublicKey });

    expect(shareId).toMatch(/^uqz1\.[0-9a-f]{128}$/);
    expect(shareId.length).toBe(133);

    const parsed = parseShareKey(shareId);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.bytes.slice(0, 32)).toEqual(encryptionPublicKey);
      expect(parsed.bytes.slice(32, 64)).toEqual(signingPublicKey);
    }
  });

  it("truncates long Share IDs cleanly", () => {
    const shareId = `uqz1.${"ab".repeat(64)}`;
    expect(truncateShareId(shareId)).toBe("uqz1.abababa...abab");
    expect(truncateShareId("")).toBe("");
  });
});
