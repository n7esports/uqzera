"use client";

import { create } from "zustand";
import {
  decryptVaultPayload,
  encryptVaultPayload,
  initCrypto,
  type IdentityKeys,
} from "../lib/crypto";
import {
  clearDEKMemory,
  createDEKVault,
  findEncryptedRowsByScope,
  getOrCreateSeamlessDEK,
  setDEKLock,
  storeEncryptedRow,
  unlockDEKWithPin,
  unlockDEKWithRecovery,
} from "../lib/dek";
import {
  decryptIdentityWithVaultKey,
  database,
  getOrCreateDeviceIdentity,
  registerVaultWipeCleanup,
  saveIdentityWithVaultKey,
  type VaultRecord,
} from "../lib/vault";
import {
  validateVaultProfile,
  type VaultProfile,
} from "../lib/onboarding";

const LOCK_MINUTES_KEY = "UQZERA.lock.autoLockMinutes";
const LOCK_BACKGROUND_KEY = "UQZERA.lock.onBackground";
const PROFILE_TABLE = "vaultProfile";
const PROFILE_ID = "primary";

interface LockPreferences {
  autoLockMinutes: 0 | 15 | 30;
  lockOnBackground: boolean;
}

interface VaultState extends LockPreferences {
  isUnlocked: boolean;
  vaultExists: boolean;
  sessionRestored: boolean;
  sessionRestoreError: string | null;
  vaultKey: Uint8Array | null;
  identity: IdentityKeys | null;
  profile: VaultProfile | null;
  initializeVault: () => Promise<void>;
  createVault: (_pin: string, _recoveryPhrase: string, _profile: VaultProfile) => Promise<void>;
  unlockVault: (_pin: string) => Promise<void>;
  unlockWithRecoveryPhrase: (_phrase: string, _newLock: string) => Promise<void>;
  setProfile: (_profile: VaultProfile) => Promise<void>;
  setLockPreferences: (_preferences: LockPreferences) => void;
  lockVault: () => void;
  clearMemoryKeys: () => void;
  exportIdentity: () => Promise<string>;
  importIdentity: (_json: string) => Promise<void>;
}

let unlockGeneration = 0;
const memoryKeyCleanups = new Set<() => void>();

function readLockPreferences(): LockPreferences {
  if (typeof window === "undefined") {
    return { autoLockMinutes: 0, lockOnBackground: true };
  }
  const savedMinutes = Number(window.localStorage.getItem(LOCK_MINUTES_KEY) ?? "0");
  const autoLockMinutes: LockPreferences["autoLockMinutes"] =
    savedMinutes === 15 || savedMinutes === 30 ? savedMinutes : 0;
  const savedBackground = window.localStorage.getItem(LOCK_BACKGROUND_KEY);
  return {
    autoLockMinutes,
    lockOnBackground: savedBackground === null || savedBackground === "true",
  };
}

function zeroIdentity(identity: IdentityKeys | null | undefined): void {
  if (!identity) return;
  identity.signingPrivateKey.fill(0);
  identity.encryptionPrivateKey.fill(0);
  identity.signingPublicKey.fill(0);
  identity.encryptionPublicKey.fill(0);
}

function clearKeys(state: Pick<VaultState, "vaultKey" | "identity">): void {
  state.vaultKey?.fill(0);
  zeroIdentity(state.identity);
  clearDEKMemory();
  for (const cleanup of memoryKeyCleanups) {
    try {
      cleanup();
    } catch {
      // Never let a throwing subscriber block remaining key cleanups.
    }
  }
}

export function registerMemoryKeyCleanup(cleanup: () => void): () => void {
  memoryKeyCleanups.add(cleanup);
  return () => memoryKeyCleanups.delete(cleanup);
}

function serializeIdentity(
  identity: IdentityKeys,
  crypto: Awaited<ReturnType<typeof initCrypto>>,
): Uint8Array {
  const keys = [
    identity.signingPublicKey,
    identity.signingPrivateKey,
    identity.encryptionPublicKey,
    identity.encryptionPrivateKey,
  ];
  const expectedLengths = [
    crypto.crypto_sign_PUBLICKEYBYTES,
    crypto.crypto_sign_SECRETKEYBYTES,
    crypto.crypto_box_PUBLICKEYBYTES,
    crypto.crypto_box_SECRETKEYBYTES,
  ];
  if (keys.some((key, index) => key.length !== expectedLengths[index])) {
    throw new Error("Identity key material has an invalid length.");
  }

  const plaintext = new Uint8Array(
    expectedLengths.reduce((total, length) => total + length, 0),
  );
  let offset = 0;
  for (const key of keys) {
    plaintext.set(key, offset);
    offset += key.length;
  }
  return plaintext;
}

function decodeIdentity(
  plaintext: Uint8Array,
  crypto: Awaited<ReturnType<typeof initCrypto>>,
): IdentityKeys {
  const lengths = [
    crypto.crypto_sign_PUBLICKEYBYTES,
    crypto.crypto_sign_SECRETKEYBYTES,
    crypto.crypto_box_PUBLICKEYBYTES,
    crypto.crypto_box_SECRETKEYBYTES,
  ];
  if (plaintext.length !== lengths.reduce((total, length) => total + length, 0)) {
    throw new Error("The encrypted vault contains invalid identity data.");
  }

  let offset = 0;
  const keys = lengths.map((length) => {
    const key = plaintext.slice(offset, offset + length);
    offset += length;
    return key;
  });
  return {
    signingPublicKey: keys[0],
    signingPrivateKey: keys[1],
    encryptionPublicKey: keys[2],
    encryptionPrivateKey: keys[3],
  };
}

async function createIdentity(): Promise<IdentityKeys> {
  const sodium = await initCrypto();
  const signing = sodium.crypto_sign_keypair();
  const encryption = sodium.crypto_box_keypair();
  return {
    signingPublicKey: signing.publicKey,
    signingPrivateKey: signing.privateKey,
    encryptionPublicKey: encryption.publicKey,
    encryptionPrivateKey: encryption.privateKey,
  };
}

async function readProfile(dek: Uint8Array): Promise<VaultProfile | null> {
  const rows = await findEncryptedRowsByScope(
    dek,
    PROFILE_TABLE,
    "owner",
    "self",
  );
  if (rows.length === 0) return null;
  try {
    const profile: unknown = JSON.parse(new TextDecoder().decode(rows[0].plaintext));
    if (
      typeof profile !== "object" ||
      profile === null ||
      !("name" in profile) ||
      typeof profile.name !== "string" ||
      !("bio" in profile) ||
      typeof profile.bio !== "string"
    ) {
      throw new Error("The encrypted vault profile is invalid.");
    }
    return { name: profile.name, bio: profile.bio };
  } finally {
    rows.forEach((row) => row.plaintext.fill(0));
  }
}

async function persistProfile(dek: Uint8Array, profile: VaultProfile): Promise<void> {
  const validationError = validateVaultProfile(profile);
  if (validationError) throw new Error(validationError);
  const plaintext = new TextEncoder().encode(JSON.stringify({
    name: profile.name.trim(),
    bio: profile.bio,
  }));
  try {
    await storeEncryptedRow(
      dek,
      PROFILE_TABLE,
      PROFILE_ID,
      "owner",
      "self",
      plaintext,
    );
  } finally {
    plaintext.fill(0);
  }
}

async function restoreUnlockedVault(
  dek: Uint8Array,
  request: number,
): Promise<void> {
  const record: VaultRecord | undefined = await database.vault.get("primary");
  if (!record) throw new Error("The encrypted device identity is missing.");
  const identity = await decryptIdentityWithVaultKey(record, dek);
  let profile: VaultProfile | null;
  try {
    profile = await readProfile(dek);
  } catch (error) {
    zeroIdentity(identity);
    throw error;
  }
  if (request !== unlockGeneration) {
    dek.fill(0);
    zeroIdentity(identity);
    return;
  }
  const previous = useVaultStore.getState();
  if (previous.vaultKey && previous.vaultKey !== dek) {
    previous.vaultKey.fill(0);
  }
  if (previous.identity && previous.identity !== identity) {
    zeroIdentity(previous.identity);
  }
  useVaultStore.setState({
    isUnlocked: true,
    vaultExists: true,
    sessionRestored: true,
    sessionRestoreError: null,
    vaultKey: dek,
    identity,
    profile,
  });
}

async function unlockWithPin(pin: string): Promise<void> {
  const request = ++unlockGeneration;
  const dek = await unlockDEKWithPin(pin);
  try {
    await restoreUnlockedVault(dek, request);
  } catch (error) {
    dek.fill(0);
    throw error;
  }
}

let initializePromise: Promise<void> | null = null;

export const useVaultStore = create<VaultState>((set, get) => ({
  ...readLockPreferences(),
  isUnlocked: false,
  vaultExists: false,
  sessionRestored: false,
  sessionRestoreError: null,
  vaultKey: null,
  identity: null,
  profile: null,
  initializeVault: async () => {
    if (typeof window === "undefined") return;
    if (get().isUnlocked && get().identity && get().vaultKey) return;
    if (initializePromise) return initializePromise;

    const request = ++unlockGeneration;
    initializePromise = (async () => {
      try {
        const preferences = readLockPreferences();
        const dek = await getOrCreateSeamlessDEK();
        let identity: IdentityKeys;
        let profile: VaultProfile | null = null;
        try {
          identity = await getOrCreateDeviceIdentity(dek);
          try {
            profile = await readProfile(dek);
          } catch {
            profile = null;
          }
        } catch (error) {
          dek.fill(0);
          throw error;
        }
        if (request !== unlockGeneration) {
          dek.fill(0);
          zeroIdentity(identity);
          return;
        }
        const previous = get();
        if (previous.vaultKey && previous.vaultKey !== dek) {
          previous.vaultKey.fill(0);
        }
        if (previous.identity && previous.identity !== identity) {
          zeroIdentity(previous.identity);
        }
        set({
          ...preferences,
          isUnlocked: true,
          vaultExists: true,
          sessionRestored: true,
          sessionRestoreError: null,
          vaultKey: dek,
          identity,
          profile,
        });
      } catch (error) {
        if (request === unlockGeneration) {
          set({
            sessionRestored: true,
            sessionRestoreError:
              error instanceof Error ? error.message : "Could not initialize device keys.",
          });
        }
        throw error;
      } finally {
        initializePromise = null;
      }
    })();

    return initializePromise;
  },
  createVault: async (pin, recoveryPhrase, profile) => {
    const validationError = validateVaultProfile(profile);
    if (validationError) throw new Error(validationError);
    const request = ++unlockGeneration;
    const dek = await createDEKVault(pin, recoveryPhrase);
    let identity: IdentityKeys | undefined;
    try {
      identity = await createIdentity();
      await saveIdentityWithVaultKey(identity, dek);
      await persistProfile(dek, profile);
      if (request !== unlockGeneration) {
        dek.fill(0);
        zeroIdentity(identity);
        set({ vaultExists: true, sessionRestored: true });
        return;
      }
      set({
        isUnlocked: true,
        vaultExists: true,
        sessionRestored: true,
        sessionRestoreError: null,
        vaultKey: dek,
        identity,
        profile: { name: profile.name.trim(), bio: profile.bio },
      });
    } catch (error) {
      dek.fill(0);
      zeroIdentity(identity);
      set({
        isUnlocked: false,
        vaultExists: false,
        sessionRestored: true,
        vaultKey: null,
        identity: null,
        profile: null,
      });
      await Promise.all([
        database.dekVault.delete("primary"),
        database.vault.delete("primary"),
        database.encryptedRows
          .filter((row) => row.table === PROFILE_TABLE)
          .delete(),
      ]);
      throw error;
    }
  },
  unlockVault: unlockWithPin,
  unlockWithRecoveryPhrase: async (phrase, newLock) => {
    const request = ++unlockGeneration;
    const dek = await unlockDEKWithRecovery(phrase);
    try {
      await setDEKLock(dek, newLock);
      await restoreUnlockedVault(dek, request);
    } catch (error) {
      dek.fill(0);
      throw error;
    }
  },
  setProfile: async (profile) => {
    const { vaultKey, isUnlocked } = get();
    if (!isUnlocked || !vaultKey) throw new Error("Unlock the vault before editing your profile.");
    const request = unlockGeneration;
    const keyCopy = vaultKey.slice();
    try {
      await persistProfile(keyCopy, profile);
    } finally {
      keyCopy.fill(0);
    }
    if (request !== unlockGeneration || !get().isUnlocked) return;
    set({ profile: { name: profile.name.trim(), bio: profile.bio } });
  },
  setLockPreferences: (preferences) => {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(LOCK_MINUTES_KEY, String(preferences.autoLockMinutes));
      window.localStorage.setItem(LOCK_BACKGROUND_KEY, String(preferences.lockOnBackground));
    }
    set(preferences);
  },
  lockVault: () => {
    // Flush any debounced SQLite write and clear in-memory DB before keys are cleared.
    void import("../lib/sqliteStore")
      .then((store) => store.closeSqliteStore())
      .catch(() => {});
    unlockGeneration += 1;
    clearKeys(get());
    set({
      isUnlocked: false,
      sessionRestored: true,
      sessionRestoreError: null,
      vaultKey: null,
      identity: null,
      profile: null,
    });
  },
  clearMemoryKeys: () => {
    void import("../lib/sqliteStore")
      .then((store) => store.closeSqliteStore())
      .catch(() => {});
    unlockGeneration += 1;
    clearKeys(get());
    set({
      isUnlocked: false,
      sessionRestored: true,
      sessionRestoreError: null,
      vaultKey: null,
      identity: null,
      profile: null,
    });
  },
  exportIdentity: async () => {
    const { vaultKey, identity, isUnlocked } = get();
    if (!isUnlocked || !vaultKey || !identity) throw new Error("Unlock the vault before exporting identity.");
    const request = unlockGeneration;
    const keyCopy = vaultKey.slice();
    let plaintext: Uint8Array | undefined;
    try {
      const sodium = await initCrypto();
      if (request !== unlockGeneration || !get().isUnlocked || !get().identity) {
        throw new Error("Vault was locked during identity export.");
      }
      plaintext = serializeIdentity(get().identity!, sodium);
      const encrypted = await encryptVaultPayload(plaintext, keyCopy);
      const exportData = {
        version: 1,
        exportedAt: new Date().toISOString(),
        identity: {
          nonce: Array.from(encrypted.nonce),
          ciphertext: Array.from(encrypted.ciphertext),
        },
      };
      return JSON.stringify(exportData, null, 2);
    } finally {
      plaintext?.fill(0);
      keyCopy.fill(0);
    }
  },
  importIdentity: async (json: string) => {
    const { vaultKey, isUnlocked } = get();
    if (!isUnlocked || !vaultKey) throw new Error("Unlock the vault before importing identity.");
    let data: { version: number; identity: { nonce: number[]; ciphertext: number[] } };
    try {
      data = JSON.parse(json);
    } catch {
      throw new Error("Invalid identity file format.");
    }
    if (
      !data ||
      data.version !== 1 ||
      !data.identity ||
      !Array.isArray(data.identity.nonce) ||
      !Array.isArray(data.identity.ciphertext)
    ) {
      throw new Error("Unsupported identity file version.");
    }
    const request = unlockGeneration;
    const keyCopy = vaultKey.slice();
    const nonce = new Uint8Array(data.identity.nonce);
    const ciphertext = new Uint8Array(data.identity.ciphertext);
    let plaintext: Uint8Array | undefined;
    try {
      const sodium = await initCrypto();
      plaintext = await decryptVaultPayload(ciphertext, nonce, keyCopy);
      const identity = decodeIdentity(plaintext, sodium);
      if (request !== unlockGeneration || !get().isUnlocked) {
        zeroIdentity(identity);
        throw new Error("Vault was locked during identity import.");
      }
      await saveIdentityWithVaultKey(identity, keyCopy);
      if (request !== unlockGeneration || !get().isUnlocked) {
        zeroIdentity(identity);
        throw new Error("Vault was locked during identity import.");
      }
      const previousIdentity = get().identity;
      if (previousIdentity && previousIdentity !== identity) {
        zeroIdentity(previousIdentity);
      }
      set({ identity });
    } finally {
      plaintext?.fill(0);
      keyCopy.fill(0);
    }
  },
}));

registerVaultWipeCleanup(() => useVaultStore.getState().clearMemoryKeys());

export { readLockPreferences };
