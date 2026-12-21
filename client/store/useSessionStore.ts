"use client";

import { create } from "zustand";
import { initCrypto } from "../lib/crypto";
import { registerMemoryKeyCleanup, useVaultStore } from "./useVaultStore";

interface SessionState {
  currentUserAlias: string;
  setCurrentUserAlias: (_alias: string) => void;
  isOnline: boolean;
  setIsOnline: (_status: boolean) => void;
  lastSeen: number;
  setLastSeen: (_time: number) => void;

  // Dynamic session key material (real X25519 / Ed25519 keys, hydrated from unlocked vault)
  sessionEncryptionKey: Uint8Array | null;
  sessionSigningKey: Uint8Array | null;
  sessionEncryptionPubKey: Uint8Array | null;
  sessionSigningPubKey: Uint8Array | null;
  sessionId: string;
  sessionExpires: number;
  hydrateFromVault: () => void;
  initializeSessionKeys: () => Promise<void>;
  rotateSessionKeys: () => Promise<void>;
  exportKeyfile: () => JSON | null;
  setRelayUrl: (_url: string) => void;
}

const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
let sessionCleanupGeneration = 0;

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function generateSessionId(): string {
  if (typeof window === "undefined" || !window.crypto) return "";
  return bytesToHex(window.crypto.getRandomValues(new Uint8Array(16)));
}

function clearPrivateKeys(state: Pick<SessionState, "sessionEncryptionKey" | "sessionSigningKey">): void {
  state.sessionEncryptionKey?.fill(0);
  state.sessionSigningKey?.fill(0);
}

async function generateLibsodiumKeypairs() {
  const sodium = await initCrypto();
  const encryption = sodium.crypto_box_keypair();
  const signing = sodium.crypto_sign_keypair();
  return {
    enc: encryption.privateKey,
    sig: signing.privateKey,
    encPub: encryption.publicKey,
    sigPub: signing.publicKey,
  };
}

export const useSessionStore = create<SessionState>()((set, get) => ({
  currentUserAlias:
    typeof window !== "undefined"
      ? window.localStorage.getItem("uqzera.onboarding.alias") || "User"
      : "User",
  setCurrentUserAlias: (alias) => {
    if (typeof window !== "undefined") {
      window.localStorage.setItem("uqzera.onboarding.alias", alias);
    }
    set({ currentUserAlias: alias });
  },
  isOnline: true,
  setIsOnline: (status) => set({ isOnline: status }),
  lastSeen: 0,
  setLastSeen: (time) => set({ lastSeen: time }),

  sessionEncryptionKey: null,
  sessionSigningKey: null,
  sessionEncryptionPubKey: null,
  sessionSigningPubKey: null,
  sessionId: "",
  sessionExpires: 0,

  hydrateFromVault: () => {
    if (typeof window === "undefined") return;
    const { isUnlocked, identity } = useVaultStore.getState();
    if (isUnlocked && identity) {
      const current = get();
      clearPrivateKeys(current);
      set({
        sessionEncryptionKey: identity.encryptionPrivateKey.slice(),
        sessionSigningKey: identity.signingPrivateKey.slice(),
        sessionEncryptionPubKey: identity.encryptionPublicKey.slice(),
        sessionSigningPubKey: identity.signingPublicKey.slice(),
        sessionId: current.sessionId || generateSessionId(),
        sessionExpires: Date.now() + SESSION_TTL_MS,
      });
      return;
    }

    sessionCleanupGeneration += 1;
    clearPrivateKeys(get());
    set({
      sessionEncryptionKey: null,
      sessionSigningKey: null,
      sessionEncryptionPubKey: null,
      sessionSigningPubKey: null,
      sessionId: "",
      sessionExpires: 0,
    });
  },

  initializeSessionKeys: async () => {
    if (typeof window === "undefined") return;
    const { isUnlocked, identity } = useVaultStore.getState();
    if (isUnlocked && identity) {
      get().hydrateFromVault();
      return;
    }

    const generation = sessionCleanupGeneration;
    const keys = await generateLibsodiumKeypairs();
    if (generation !== sessionCleanupGeneration) {
      keys.enc.fill(0);
      keys.sig.fill(0);
      return;
    }
    clearPrivateKeys(get());
    set({
      sessionEncryptionKey: keys.enc,
      sessionSigningKey: keys.sig,
      sessionEncryptionPubKey: keys.encPub,
      sessionSigningPubKey: keys.sigPub,
      sessionId: get().sessionId || generateSessionId(),
      sessionExpires: Date.now() + SESSION_TTL_MS,
    });
  },

  rotateSessionKeys: async () => {
    if (typeof window === "undefined") return;
    const generation = sessionCleanupGeneration;
    const keys = await generateLibsodiumKeypairs();
    if (generation !== sessionCleanupGeneration) {
      keys.enc.fill(0);
      keys.sig.fill(0);
      return;
    }
    clearPrivateKeys(get());
    set({
      sessionEncryptionKey: keys.enc,
      sessionSigningKey: keys.sig,
      sessionEncryptionPubKey: keys.encPub,
      sessionSigningPubKey: keys.sigPub,
      sessionId: generateSessionId(),
      sessionExpires: Date.now() + SESSION_TTL_MS,
    });
  },

  exportKeyfile: () => {
    if (typeof window === "undefined") return null;
    const state = get();
    if (
      !state.sessionEncryptionPubKey ||
      !state.sessionSigningPubKey ||
      !state.sessionEncryptionKey ||
      !state.sessionSigningKey
    ) {
      return null;
    }
    const keypair = {
      encryptionPublicKey: bytesToHex(state.sessionEncryptionPubKey),
      signingPublicKey: bytesToHex(state.sessionSigningPubKey),
      encryptionPrivateKey: bytesToHex(state.sessionEncryptionKey),
      signingPrivateKey: bytesToHex(state.sessionSigningKey),
      sessionId: state.sessionId || "unknown",
    };
    return keypair as unknown as JSON;
  },

  setRelayUrl: (url: string) => {
    if (typeof window !== "undefined") {
      window.localStorage.setItem("uqzera.relay.url", url);
    }
  },
}));

// Keep session keys synchronized with the vault lifecycle (one-way import).
useVaultStore.subscribe((state, prevState) => {
  if (state.isUnlocked !== prevState.isUnlocked || state.identity !== prevState.identity) {
    useSessionStore.getState().hydrateFromVault();
  }
});

registerMemoryKeyCleanup(() => {
  sessionCleanupGeneration += 1;
  clearPrivateKeys(useSessionStore.getState());
  useSessionStore.setState({
    sessionEncryptionKey: null,
    sessionSigningKey: null,
    sessionEncryptionPubKey: null,
    sessionSigningPubKey: null,
    sessionId: "",
    sessionExpires: 0,
  });
});
