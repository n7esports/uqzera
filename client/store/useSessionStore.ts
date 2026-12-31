"use client";

import { create } from "zustand";
import { initCrypto, zeroMemory } from "../lib/crypto";
import {
  activateSessionInResetNamespace,
  createResetNamespaceState,
  validateAndAdvanceResetCounter,
  type SessionResetNamespaceState,
} from "../lib/protocol";
import {
  createSessionElectionCoordinator,
  type ElectionPeerCoordinatorOptions,
  type ElectionState,
  type StoredElectionRecord,
} from "../lib/sessionElection";
import { registerMemoryKeyCleanup, useVaultStore } from "./useVaultStore";

interface SessionState {
  currentUserAlias: string;
  setCurrentUserAlias: (_alias: string) => void;
  isOnline: boolean;
  setIsOnline: (_status: boolean) => void;
  lastSeen: number;
  setLastSeen: (_time: number) => void;

  // Dynamic session key material (real X25519 / Ed25519 keys, hydrated from device identity)
  sessionEncryptionKey: Uint8Array | null;
  sessionSigningKey: Uint8Array | null;
  sessionEncryptionPubKey: Uint8Array | null;
  sessionSigningPubKey: Uint8Array | null;
  sessionId: string;
  sessionExpires: number;

  // Phase 3 C-28 election snapshots & C-19 per-peer resetCounter namespaces
  electionSnapshots: Record<string, StoredElectionRecord>;
  peerResetNamespaces: Record<string, SessionResetNamespaceState>;
  recordElectionSnapshot: (_record: StoredElectionRecord) => void;
  getElectionStateForPeer: (_peerHex: string, _generation: bigint) => ElectionState;
  createPeerElectionCoordinator: (
    _options: ElectionPeerCoordinatorOptions,
  ) => ReturnType<typeof createSessionElectionCoordinator>;
  activatePeerSessionGeneration: (_params: {
    peerHex: string;
    sessionGeneration: bigint;
    sessionId: string;
  }) => SessionResetNamespaceState;
  validatePeerResetCounter: (_params: {
    peerHex: string;
    sessionGeneration: bigint;
    sessionId: string;
    resetCounter: number;
    isInitialSessionFrame?: boolean;
  }) => SessionResetNamespaceState;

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
  zeroMemory(state.sessionEncryptionKey);
  zeroMemory(state.sessionSigningKey);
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

  electionSnapshots: {},
  peerResetNamespaces: {},

  recordElectionSnapshot: (record) => {
    set((state) => ({
      electionSnapshots: {
        ...state.electionSnapshots,
        [record.key]: record,
      },
    }));
  },

  getElectionStateForPeer: (peerHex, generation) => {
    const rec = get().electionSnapshots[`${peerHex}:${generation.toString()}`];
    return rec?.electionState ?? "UNDECIDED";
  },

  createPeerElectionCoordinator: (options) => {
    const coordinator = createSessionElectionCoordinator(options);
    return {
      ...coordinator,
      reconcileFromRelayCas: async (...args) => {
        const rec = await coordinator.reconcileFromRelayCas(...args);
        get().recordElectionSnapshot(rec);
        return rec;
      },
      initiateProposal: async (...args) => {
        const res = await coordinator.initiateProposal(...args);
        get().recordElectionSnapshot(res.record);
        return res;
      },
      handleIncomingProposal: async (...args) => {
        const res = await coordinator.handleIncomingProposal(...args);
        get().recordElectionSnapshot(res.record);
        return res;
      },
      handleIncomingCommit: async (...args) => {
        const res = await coordinator.handleIncomingCommit(...args);
        get().recordElectionSnapshot(res.record);
        return res;
      },
      resumeAfterReconnect: async (...args) => {
        const res = await coordinator.resumeAfterReconnect(...args);
        get().recordElectionSnapshot(res.record);
        return res;
      },
    };
  },

  activatePeerSessionGeneration: ({ peerHex, sessionGeneration, sessionId }) => {
    const current = get().peerResetNamespaces[peerHex] ?? createResetNamespaceState();
    const updated = activateSessionInResetNamespace(current, {
      sessionGeneration,
      sessionId,
    });
    set((state) => ({
      peerResetNamespaces: {
        ...state.peerResetNamespaces,
        [peerHex]: updated,
      },
    }));
    return updated;
  },

  validatePeerResetCounter: ({
    peerHex,
    sessionGeneration,
    sessionId,
    resetCounter,
    isInitialSessionFrame,
  }) => {
    const current = get().peerResetNamespaces[peerHex] ?? createResetNamespaceState();
    const updated = validateAndAdvanceResetCounter(current, {
      sessionGeneration,
      sessionId,
      resetCounter,
      isInitialSessionFrame,
    });
    set((state) => ({
      peerResetNamespaces: {
        ...state.peerResetNamespaces,
        [peerHex]: updated,
      },
    }));
    return updated;
  },

  hydrateFromVault: () => {
    if (typeof window === "undefined") return;
    const { identity } = useVaultStore.getState();
    if (identity) {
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
      electionSnapshots: {},
      peerResetNamespaces: {},
    });
  },

  initializeSessionKeys: async () => {
    if (typeof window === "undefined") return;
    let { identity } = useVaultStore.getState();
    if (!identity) {
      await useVaultStore.getState().initializeVault();
      ({ identity } = useVaultStore.getState());
    }
    if (identity) {
      get().hydrateFromVault();
      return;
    }
  },

  rotateSessionKeys: async () => {
    if (typeof window === "undefined") return;
    const generation = sessionCleanupGeneration;
    const keys = await generateLibsodiumKeypairs();
    if (generation !== sessionCleanupGeneration) {
      zeroMemory(keys.enc);
      zeroMemory(keys.sig);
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

// Keep session keys synchronized with the device identity store (one-way import).
useVaultStore.subscribe((state, prevState) => {
  if (state.isReady !== prevState.isReady || state.identity !== prevState.identity) {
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
    electionSnapshots: {},
    peerResetNamespaces: {},
  });
});
