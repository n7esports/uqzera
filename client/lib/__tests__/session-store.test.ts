// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { generateIdentity, initCrypto } from "../crypto";
import { database } from "../vault";

type SessionStore = typeof import("../../store/useSessionStore").useSessionStore;
type VaultStore = typeof import("../../store/useVaultStore").useVaultStore;

interface ExportedKeyfile {
  encryptionPublicKey: string;
  signingPublicKey: string;
  encryptionPrivateKey: string;
  signingPrivateKey: string;
  sessionId: string;
}

let useSessionStore!: SessionStore;
let useVaultStore!: VaultStore;

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function toBytes(text: string): Uint8Array {
  // jsdom replaces globalThis.Uint8Array while Node's TextEncoder returns a native-realm
  // Uint8Array, which fails libsodium's `instanceof Uint8Array` check.
  return Uint8Array.from(Buffer.from(text, "utf8"));
}

function makeStorage() {
  const store = new Map<string, string>();
  return {
    getItem: vi.fn((key: string) => store.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => {
      store.set(key, value);
    }),
    removeItem: vi.fn((key: string) => {
      store.delete(key);
    }),
    clear: vi.fn(() => {
      store.clear();
    }),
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
  ({ useSessionStore } = await import("../../store/useSessionStore"));
});

beforeEach(async () => {
  await database.open();
  await Promise.all(database.tables.map((table) => table.clear()));
});

afterEach(() => {
  useVaultStore.getState().clearMemoryKeys();
  useSessionStore.getState().hydrateFromVault();
  window.localStorage.clear();
  window.sessionStorage.clear();
});

afterAll(() => {
  database.close();
});

describe("useSessionStore", () => {
  it("starts with null key material and exportKeyfile() returns null when locked", () => {
    const state = useSessionStore.getState();
    expect(state.sessionEncryptionKey).toBeNull();
    expect(state.sessionSigningKey).toBeNull();
    expect(state.sessionEncryptionPubKey).toBeNull();
    expect(state.sessionSigningPubKey).toBeNull();
    expect(state.sessionId).toBe("");
    expect(state.sessionExpires).toBe(0);
    expect(state.exportKeyfile()).toBeNull();
  });

  it("has no hardcoded SSR fallback keys when window is undefined", async () => {
    vi.resetModules();
    vi.stubGlobal("window", undefined);
    try {
      const { useSessionStore: ssrSessionStore } = await import(
        "../../store/useSessionStore"
      );
      const initial = ssrSessionStore.getState();
      expect(initial.sessionEncryptionKey).toBeNull();
      expect(initial.sessionSigningKey).toBeNull();
      expect(initial.sessionEncryptionPubKey).toBeNull();
      expect(initial.sessionSigningPubKey).toBeNull();
      expect(initial.sessionId).toBe("");
      expect(initial.sessionExpires).toBe(0);
      expect(initial.exportKeyfile()).toBeNull();

      // SSR calls must no-op instead of fabricating hardcoded fallback keys.
      ssrSessionStore.getState().hydrateFromVault();
      await ssrSessionStore.getState().initializeSessionKeys();
      await ssrSessionStore.getState().rotateSessionKeys();
      const after = ssrSessionStore.getState();
      expect(after.sessionEncryptionKey).toBeNull();
      expect(after.sessionSigningKey).toBeNull();
      expect(after.sessionEncryptionPubKey).toBeNull();
      expect(after.sessionSigningPubKey).toBeNull();
      expect(after.exportKeyfile()).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("hydrateFromVault copies unlocked vault identity keys and clearMemoryKeys() zeroes and clears them", async () => {
    const identity = await generateIdentity();
    const expectedEncPriv = identity.encryptionPrivateKey.slice();
    const expectedSigPriv = identity.signingPrivateKey.slice();
    const expectedEncPub = identity.encryptionPublicKey.slice();
    const expectedSigPub = identity.signingPublicKey.slice();

    useVaultStore.setState({ isReady: true, identity });
    useSessionStore.getState().hydrateFromVault();

    const hydrated = useSessionStore.getState();
    expect(hydrated.sessionEncryptionKey).toEqual(expectedEncPriv);
    expect(hydrated.sessionSigningKey).toEqual(expectedSigPriv);
    expect(hydrated.sessionEncryptionPubKey).toEqual(expectedEncPub);
    expect(hydrated.sessionSigningPubKey).toEqual(expectedSigPub);
    // Must be copied buffers, not aliased references to vault identity buffers.
    expect(hydrated.sessionEncryptionKey).not.toBe(identity.encryptionPrivateKey);
    expect(hydrated.sessionSigningKey).not.toBe(identity.signingPrivateKey);
    expect(hydrated.sessionEncryptionPubKey).not.toBe(identity.encryptionPublicKey);
    expect(hydrated.sessionSigningPubKey).not.toBe(identity.signingPublicKey);
    expect(hydrated.sessionId).toMatch(/^[0-9a-f]{32}$/);
    expect(hydrated.sessionExpires).toBeGreaterThan(Date.now());

    // Keep references to verify in-place zeroization on lock.
    const sessionEncPrivRef = hydrated.sessionEncryptionKey!;
    const sessionSigPrivRef = hydrated.sessionSigningKey!;

    const exported = hydrated.exportKeyfile() as unknown as ExportedKeyfile;
    expect(exported).not.toBeNull();
    expect(exported.encryptionPrivateKey).toBe(bytesToHex(expectedEncPriv));
    expect(exported.signingPrivateKey).toBe(bytesToHex(expectedSigPriv));
    expect(exported.encryptionPublicKey).toBe(bytesToHex(expectedEncPub));
    expect(exported.signingPublicKey).toBe(bytesToHex(expectedSigPub));
    expect(exported.sessionId).toBe(hydrated.sessionId);

    // Lock the vault: both vault keys and session store keys must be zeroed and cleared.
    useVaultStore.getState().clearMemoryKeys();

    const locked = useSessionStore.getState();
    expect(locked.sessionEncryptionKey).toBeNull();
    expect(locked.sessionSigningKey).toBeNull();
    expect(locked.sessionEncryptionPubKey).toBeNull();
    expect(locked.sessionSigningPubKey).toBeNull();
    expect(locked.sessionId).toBe("");
    expect(locked.sessionExpires).toBe(0);
    expect(locked.exportKeyfile()).toBeNull();

    expect([...sessionEncPrivRef].every((b) => b === 0)).toBe(true);
    expect([...sessionSigPrivRef].every((b) => b === 0)).toBe(true);
    expect([...identity.encryptionPrivateKey].every((b) => b === 0)).toBe(true);
    expect([...identity.signingPrivateKey].every((b) => b === 0)).toBe(true);
  });

  it("hydrateFromVault clears and zeroes existing ephemeral keys when the vault is locked", async () => {
    await useSessionStore.getState().initializeSessionKeys();
    const before = useSessionStore.getState();
    const encPrivRef = before.sessionEncryptionKey!;
    const sigPrivRef = before.sessionSigningKey!;
    expect(encPrivRef).not.toBeNull();
    expect(sigPrivRef).not.toBeNull();

    useVaultStore.setState({ isReady: false, identity: null });
    useSessionStore.getState().hydrateFromVault();

    const after = useSessionStore.getState();
    expect(after.sessionEncryptionKey).toBeNull();
    expect(after.sessionSigningKey).toBeNull();
    expect(after.sessionEncryptionPubKey).toBeNull();
    expect(after.sessionSigningPubKey).toBeNull();
    expect(after.sessionId).toBe("");
    expect(after.sessionExpires).toBe(0);
    expect(after.exportKeyfile()).toBeNull();
    expect([...encPrivRef].every((b) => b === 0)).toBe(true);
    expect([...sigPrivRef].every((b) => b === 0)).toBe(true);
  });

  it("initializeSessionKeys generates mathematically linked libsodium X25519 and Ed25519 keypairs", async () => {
    const sodium = await initCrypto();
    await useSessionStore.getState().initializeSessionKeys();

    const state = useSessionStore.getState();
    const encPriv = state.sessionEncryptionKey!;
    const encPub = state.sessionEncryptionPubKey!;
    const sigPriv = state.sessionSigningKey!;
    const sigPub = state.sessionSigningPubKey!;

    expect(encPriv).toHaveLength(sodium.crypto_box_SECRETKEYBYTES);
    expect(encPub).toHaveLength(sodium.crypto_box_PUBLICKEYBYTES);
    expect(sigPriv).toHaveLength(sodium.crypto_sign_SECRETKEYBYTES);
    expect(sigPub).toHaveLength(sodium.crypto_sign_PUBLICKEYBYTES);

    // Ed25519 mathematical linkage: detached signature verifies with matching pubkey only.
    const message = toBytes("uqzera-session-key-proof");
    const signature = sodium.crypto_sign_detached(message, sigPriv);
    expect(sodium.crypto_sign_verify_detached(signature, message, sigPub)).toBe(true);

    const tampered = toBytes("uqzera-session-key-prooF");
    expect(sodium.crypto_sign_verify_detached(signature, tampered, sigPub)).toBe(false);

    // X25519 mathematical linkage: scalar multiplication and crypto_box_seal round-trip.
    expect(sodium.crypto_scalarmult_base(encPriv)).toEqual(encPub);
    const plaintext = toBytes("sealed-session-check");
    const sealed = sodium.crypto_box_seal(plaintext, encPub);
    const opened = sodium.crypto_box_seal_open(sealed, encPub, encPriv);
    expect(opened).toEqual(plaintext);
  });

  it("initializeSessionKeys delegates to vault identity when unlocked instead of replacing it", async () => {
    const identity = await generateIdentity();
    const expectedEncPub = identity.encryptionPublicKey.slice();
    const expectedSigPub = identity.signingPublicKey.slice();

    useVaultStore.setState({ isReady: true, identity });
    await useSessionStore.getState().initializeSessionKeys();

    const state = useSessionStore.getState();
    expect(state.sessionEncryptionPubKey).toEqual(expectedEncPub);
    expect(state.sessionSigningPubKey).toEqual(expectedSigPub);
  });

  it("rotateSessionKeys zeroes old keys and produces new mathematically linked keypairs", async () => {
    const sodium = await initCrypto();
    await useSessionStore.getState().initializeSessionKeys();

    const first = useSessionStore.getState();
    const oldEncPrivRef = first.sessionEncryptionKey!;
    const oldSigPrivRef = first.sessionSigningKey!;
    const oldEncPub = first.sessionEncryptionPubKey!.slice();
    const oldSigPub = first.sessionSigningPubKey!.slice();
    const oldSessionId = first.sessionId;

    await useSessionStore.getState().rotateSessionKeys();

    const second = useSessionStore.getState();
    const newEncPriv = second.sessionEncryptionKey!;
    const newEncPub = second.sessionEncryptionPubKey!;
    const newSigPriv = second.sessionSigningKey!;
    const newSigPub = second.sessionSigningPubKey!;

    // Old private keys were zeroed in place.
    expect([...oldEncPrivRef].every((b) => b === 0)).toBe(true);
    expect([...oldSigPrivRef].every((b) => b === 0)).toBe(true);

    // New keys and sessionId are distinct.
    expect(newEncPub).not.toEqual(oldEncPub);
    expect(newSigPub).not.toEqual(oldSigPub);
    expect(second.sessionId).not.toBe(oldSessionId);
    expect(second.sessionId).toMatch(/^[0-9a-f]{32}$/);

    // New Ed25519 keypair passes detached verification and does not match the old pubkey.
    const message = toBytes("uqzera-rotated-key-proof");
    const signature = sodium.crypto_sign_detached(message, newSigPriv);
    expect(sodium.crypto_sign_verify_detached(signature, message, newSigPub)).toBe(true);
    expect(sodium.crypto_sign_verify_detached(signature, message, oldSigPub)).toBe(false);

    // New X25519 keypair is mathematically linked and opens ciphertext sealed to newEncPub.
    expect(sodium.crypto_scalarmult_base(newEncPriv)).toEqual(newEncPub);
    const plaintext = toBytes("rotated-sealed-check");
    const sealed = sodium.crypto_box_seal(plaintext, newEncPub);
    expect(sodium.crypto_box_seal_open(sealed, newEncPub, newEncPriv)).toEqual(
      plaintext,
    );
  });
});
