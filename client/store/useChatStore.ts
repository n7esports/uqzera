"use client";

import { create } from "zustand";
import { useVaultStore, registerMemoryKeyCleanup } from "./useVaultStore";
import { useSettingsStore } from "./useSettingsStore";
import { type ChatSummary, type MessageStatus, type InnerPayload, type MessageAttachment, type MessageReplyRef, type PendingRequest, type Channel, type DeviceSession, type ToastNotification, type Note } from "../types";
import * as sqliteStore from "../lib/sqliteStore";
import { getRelayUrl } from "../lib/contracts/relayClient";
import {
  buildEnvelope,
  createRatchetSession,
  decodeBytes,
  encodeBytes,
  EPHEMERAL_TIMERS,
  openEnvelope,
  rotateSessionKey,
  signEnvelope,
  verifySignedEnvelope,
  type InnerPayload as ProtocolInnerPayload,
  type RatchetSession,
  type SignedEnvelope,
} from "../lib/protocol";
import { transportManager } from "../lib/transport";
import { EncryptedOutbox } from "../lib/outbox";

// Re-export types for use by other components
export type { ChatSummary, MessageStatus, MessageReplyRef, PendingRequest, InnerPayload, MessageAttachment };

export interface ChatState {
  activeChatId: string | null;
  chats: ChatSummary[];
  messagesMap: Record<string, any[]>;
  pendingRequests: PendingRequest[];
  isRelayConnected: boolean;
  relayStatus: "disconnected" | "connecting" | "connected" | "error";
  transportError: string | null;
  typingByChat: Record<string, boolean>;
  peerTypingByChat: Record<string, boolean>;
  isLoading: boolean;
  error: string | null;
  // Extended Slices
  channels: Channel[];
  devices: DeviceSession[];
  ephemeralTtl: number;
  toasts: ToastNotification[];
  globalSearch: string;
  vaultModalOpen: boolean;
  securityModalOpen: boolean;

  setGlobalSearch: (query: string) => void;
  setVaultModalOpen: (open: boolean) => void;
  setSecurityModalOpen: (open: boolean) => void;
  addToast: (toast: ToastNotification) => void;
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  guideActive: boolean;
  setGuideActive: (active: boolean) => void;
  notesTab: "drafts" | "saved";
  setNotesTab: (tab: "drafts" | "saved") => void;

  // Modal state
  sidebarOpen: boolean;
  replyTo: MessageReplyRef | null;
  setSidebarOpen: (open: boolean) => void;
  setReplyTo: (reply: MessageReplyRef | null) => void;

  // Actions
  setEphemeralTtl: (ttl: number) => void;
  addChannel: (channel: Channel) => void;
  removeDevice: (deviceId: string) => void;
  panicShred: () => void;
  showToast: (toast: ToastNotification) => void;
  dismissToast: (toastId: string) => void;
  acceptPendingRequest: (senderKey: string, nickname?: string) => Promise<void>;
  dismissPendingRequest: (senderKey: string) => void;
  setRelayStatus: (status: "disconnected" | "connecting" | "connected" | "error") => void;
  setActiveChat: (chatId: string | null) => void;
  broadcastTyping: (chatId: string, isTyping: boolean) => void;
  setTyping: (chatId: string, isTyping: boolean) => void;
  addContact: (alias: string, recipientPubKey: string, peerSigningPubKey?: string) => Promise<ChatSummary>;
  sendMessage: (chatId: string, message: { content: string; attachment?: MessageAttachment }) => Promise<void>;
  loadChats: () => Promise<void>;
  deleteChat: (chatId: string) => Promise<void>;
  markAsRead: (chatId: string) => Promise<void>;
  ensurePrivateNotes: () => Promise<ChatSummary>;
  updateChat: (chatId: string, patch: Partial<ChatSummary>) => Promise<ChatSummary | null>;
  clearChatMessages: (chatId: string) => Promise<void>;
  toggleMessageReaction: (chatId: string, messageId: string, emoji: string) => void;
  toggleMessagePin: (chatId: string, messageId: string) => void;
  toggleMessageStar: (chatId: string, messageId: string) => void;
  deleteMessage: (chatId: string, messageId: string, scope: "me" | "everyone") => void;
  deleteMessages: (chatId: string, messageIds: string[]) => void;

  // Notes actions
  notes: Note[];
  activeNoteId: string | null;
  setActiveNoteId: (id: string | null) => void;
  createNote: (title: string, body: string, isDraft?: boolean) => Promise<void>;
  updateNote: (id: string, updates: Partial<Omit<Note, 'id'>>) => Promise<void>;
  deleteNote: (id: string) => Promise<void>;
}

const NOTE_UNLOCK_MESSAGE = "Unlock the vault to open private notes.";
const VAULT_LOCKED_MESSAGE = "Unlock the vault to access encrypted chats.";
const DEFAULT_SETTINGS_RELAY = "wss://relay.uqzera.net";

let chatServicesStarted = false;
let transportStartedForKey: string | null = null;
let activeOutbox: EncryptedOutbox | null = null;

function generateId(prefix?: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    const id = crypto.randomUUID();
    return prefix ? `${prefix}-${id}` : id;
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return prefix ? `${prefix}-${hex}` : hex;
}

function generateMessageId(): string {
  return generateId();
}

function tryDecode32ByteKey(encoded: string): Uint8Array | null {
  if (!encoded) return null;
  try {
    const bytes = decodeBytes(encoded);
    return bytes.length === 32 ? bytes : null;
  } catch {
    return null;
  }
}

function resolveRelayUrl(): string | undefined {
  const settingsUrl = getRelayUrl(useSettingsStore.getState().relayUrl);
  const envUrl = getRelayUrl(process.env.NEXT_PUBLIC_RELAY_URL);
  if (settingsUrl && settingsUrl !== DEFAULT_SETTINGS_RELAY) {
    return settingsUrl;
  }
  return envUrl ?? settingsUrl;
}

function stopTransport(): void {
  transportStartedForKey = null;
  activeOutbox?.stop();
  activeOutbox = null;
  transportManager.stop();
  useChatStore.setState({
    isRelayConnected: false,
    relayStatus: "disconnected",
    transportError: null,
  });
}

function isVaultOpen(): boolean {
  const { isUnlocked, vaultKey, identity } = useVaultStore.getState();
  return Boolean(isUnlocked && vaultKey && identity);
}

function clearSensitiveMemoryState(): void {
  stopTransport();
  useChatStore.setState({
    chats: [],
    messagesMap: {},
    pendingRequests: [],
    notes: [],
    activeChatId: null,
    activeNoteId: null,
    typingByChat: {},
    peerTypingByChat: {},
    replyTo: null,
    toasts: [],
  });
}

async function storeDecryptedIncomingMessage(
  chat: ChatSummary,
  packet: SignedEnvelope,
  payload: ProtocolInnerPayload,
): Promise<void> {
  if (!isVaultOpen()) {
    return;
  }
  const messageTimestamp = Number.isSafeInteger(packet.envelope.timestamp)
    ? packet.envelope.timestamp
    : Date.now();
  const newMessage = {
    id: packet.id,
    chatId: chat.id,
    senderPubKey: packet.senderPubKey,
    content: payload.content,
    type: payload.type === "system" ? "system" : payload.attachment ? "attachment" : "text",
    status: "delivered" as const,
    timestamp: messageTimestamp,
    outgoing: false,
    ...(payload.ephemeralTimer !== undefined ? { ephemeralTimer: payload.ephemeralTimer } : {}),
  };

  await sqliteStore.saveMessage(newMessage as any);
  if (!isVaultOpen()) {
    return;
  }

  const isActive = useChatStore.getState().activeChatId === chat.id;
  const updatedChat: ChatSummary = {
    ...chat,
    peerSigningPubKey: chat.peerSigningPubKey || packet.senderPubKey,
    updatedAt: Math.max(chat.updatedAt, messageTimestamp),
    unreadCount: isActive ? 0 : chat.unreadCount + 1,
  };
  await sqliteStore.saveChat(updatedChat);
  if (!isVaultOpen()) {
    return;
  }

  useChatStore.setState((state) => {
    const existing = state.messagesMap[chat.id] || [];
    if (existing.some((m) => m.id === packet.id)) {
      return state;
    }
    return {
      chats: state.chats.map((c) => (c.id === chat.id ? updatedChat : c)),
      messagesMap: {
        ...state.messagesMap,
        [chat.id]: [...existing, newMessage],
      },
    };
  });
}

async function handleIncomingEnvelope(packet: SignedEnvelope): Promise<void> {
  if (!(await verifySignedEnvelope(packet))) {
    return;
  }
  const { isUnlocked, vaultKey, identity } = useVaultStore.getState();
  if (!isUnlocked || !vaultKey || !identity) {
    return;
  }

  let payload: ProtocolInnerPayload;
  try {
    payload = await openEnvelope(packet.envelope, identity);
  } catch {
    return;
  }
  if (!isVaultOpen()) {
    return;
  }

  await initVaultSqlite();
  if (!isVaultOpen()) {
    return;
  }

  const state = useChatStore.getState();
  const byEnc = state.chats.find(
    (c) => c.recipientPubKey === packet.senderEncryptionPubKey,
  );
  const bySign = state.chats.find(
    (c) => Boolean(c.peerSigningPubKey) && c.peerSigningPubKey === packet.senderPubKey,
  );

  // Enforce strict identity key pinning: reject spoofed encryption/signing key mismatches.
  if (
    byEnc &&
    byEnc.peerSigningPubKey &&
    byEnc.peerSigningPubKey !== packet.senderPubKey
  ) {
    return;
  }
  if (bySign && bySign.recipientPubKey !== packet.senderEncryptionPubKey) {
    return;
  }
  if (byEnc && bySign && byEnc.id !== bySign.id) {
    return;
  }

  const matchedChat = byEnc ?? bySign;

  if (!matchedChat) {
    useChatStore.setState((prev) => {
      if (
        prev.pendingRequests.some(
          (r) =>
            r.senderPubKey === packet.senderPubKey ||
            r.senderEncryptionPubKey === packet.senderEncryptionPubKey,
        )
      ) {
        return prev;
      }
      return {
        pendingRequests: [
          ...prev.pendingRequests,
          {
            senderEncryptionPubKey: packet.senderEncryptionPubKey,
            senderPubKey: packet.senderPubKey,
            packet,
            receivedAt: packet.envelope.timestamp || Date.now(),
          },
        ],
      };
    });
    return;
  }

  await storeDecryptedIncomingMessage(matchedChat, packet, payload);
}

function startTransportIfReady(): void {
  const { isUnlocked, vaultKey, identity } = useVaultStore.getState();
  if (!isUnlocked || !vaultKey || !identity) {
    stopTransport();
    return;
  }

  const relayUrl = resolveRelayUrl();
  if (!relayUrl) {
    stopTransport();
    return;
  }

  const ownSigningPubKey = encodeBytes(identity.signingPublicKey);
  const startKey = `${ownSigningPubKey}|${relayUrl}`;
  if (transportStartedForKey === startKey) return;
  transportStartedForKey = startKey;

  useChatStore.setState({ relayStatus: "connecting", transportError: null });

  activeOutbox?.stop();
  activeOutbox = new EncryptedOutbox(
    vaultKey,
    (packet) => transportManager.sendEnvelope(packet),
    {
      onPublished: (messageId) => {
        useChatStore.setState((state) => {
          const nextMap: Record<string, any[]> = {};
          let changed = false;
          for (const [cid, list] of Object.entries(state.messagesMap)) {
            nextMap[cid] = list.map((m) => {
              if (m.id === messageId && m.status === "queued") {
                changed = true;
                return { ...m, status: "relayAccepted" as const };
              }
              return m;
            });
          }
          return changed ? { messagesMap: nextMap } : state;
        });
      },
    },
  );
  void activeOutbox.start().catch(() => {});

  transportManager.start(
    vaultKey,
    ownSigningPubKey,
    {
      onMessage: (packet) => handleIncomingEnvelope(packet),
      onConnectionChange: (status) => {
        useChatStore.setState((state) => ({
          relayStatus: status,
          isRelayConnected: status === "connected",
          transportError: status === "connected" ? null : state.transportError,
        }));
      },
      onError: (error) => {
        useChatStore.setState({
          relayStatus: "error",
          isRelayConnected: false,
          transportError: error.message,
        });
      },
    },
    identity.signingPrivateKey,
    relayUrl,
  );
}

async function initVaultSqlite(): Promise<void> {
  const { isUnlocked, vaultKey } = useVaultStore.getState();
  if (!isUnlocked || !vaultKey) {
    throw new Error(VAULT_LOCKED_MESSAGE);
  }
  const passphrase = await sqliteStore.deriveSqlitePassphrase(vaultKey);
  await sqliteStore.initSqliteStore(passphrase);
}

async function ensureNotesDb(set: (partial: Partial<ChatState>) => void): Promise<boolean> {
  try {
    await initVaultSqlite();
    set({ error: null });
    return true;
  } catch {
    set({ error: NOTE_UNLOCK_MESSAGE });
    return false;
  }
}

export const startChatServices = async () => {
  chatServicesStarted = true;
  await useChatStore.getState().loadChats();
  startTransportIfReady();
};

export const stopChatServices = () => {
  chatServicesStarted = false;
  stopTransport();
};

export const useChatStore = create<ChatState>((set, get) => ({
  activeChatId: null,
  chats: [],
  messagesMap: {},
  pendingRequests: [],
  isRelayConnected: false,
  relayStatus: "disconnected",
  transportError: null,
  typingByChat: {},
  peerTypingByChat: {},
  isLoading: false,
  error: null,
  ephemeralTtl: 0,
  searchQuery: "",
  guideActive: false,
  notesTab: "drafts",
  activeNoteId: null,
  notes: [],

  channels: [],
  devices: [],
  toasts: [],
  globalSearch: "",
  vaultModalOpen: false,
  securityModalOpen: false,

  setGlobalSearch: (globalSearch) => set({ globalSearch }),
  setVaultModalOpen: (vaultModalOpen) => set({ vaultModalOpen }),
  setSecurityModalOpen: (securityModalOpen) => set({ securityModalOpen }),
  addToast: (toast) => set((state) => ({ toasts: [...state.toasts, toast] })),

  sidebarOpen: false,
  replyTo: null,
  setSearchQuery: (query) => set({ searchQuery: query }),
  setGuideActive: (active) => set({ guideActive: active }),
  setNotesTab: (tab) => set({ notesTab: tab }),
  setSidebarOpen: (open) => set({ sidebarOpen: open }),
  setReplyTo: (reply) => set({ replyTo: reply }),

  addChannel: (channel) => set((state) => ({ channels: [...state.channels, channel] })),
  setEphemeralTtl: (ttl) => set({ ephemeralTtl: ttl }),
  removeDevice: (deviceId) => set((state) => ({ devices: state.devices.filter(d => d.id !== deviceId) })),
  panicShred: async () => {
    // Security: Stop transport & wipe all data
    stopTransport();
    await sqliteStore.clearStore();
    set({
      chats: [],
      messagesMap: {},
      pendingRequests: [],
      channels: [],
      devices: [],
      notes: [],
      activeNoteId: null,
      activeChatId: null,
      typingByChat: {},
      peerTypingByChat: {},
      toasts: [],
      isRelayConnected: false,
      relayStatus: "disconnected",
      transportError: null,
    });
  },
  showToast: (toast) => {
    set((state) => ({
      toasts: [...state.toasts.filter((t) => t.id !== toast.id), toast],
    }));
  },
  dismissToast: (toastId) => {
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== toastId),
    }));
  },
  acceptPendingRequest: async (senderKey, nickname) => {
    set({ error: null });
    const request = get().pendingRequests.find(
      (r) => r.senderPubKey === senderKey || r.senderEncryptionPubKey === senderKey,
    );
    const alias =
      nickname?.trim() || `Contact ${senderKey.slice(0, 8)}`;
    const recipientPubKey = request?.senderEncryptionPubKey ?? senderKey;

    await initVaultSqlite();
    const newChat: ChatSummary = {
      id: generateId("chat"),
      recipientPubKey,
      peerSigningPubKey: request?.senderPubKey ?? senderKey,
      alias,
      unreadCount: 0,
      updatedAt: Date.now(),
      kind: "direct",
      pinned: false,
    };

    await sqliteStore.saveChat(newChat);
    set((state) => ({
      chats: [...state.chats, newChat],
      pendingRequests: state.pendingRequests.filter(
        (r) => r.senderPubKey !== senderKey && r.senderEncryptionPubKey !== senderKey,
      ),
      isLoading: false,
    }));

    if (request?.packet) {
      const packet = request.packet as SignedEnvelope;
      const { identity } = useVaultStore.getState();
      if (identity && (await verifySignedEnvelope(packet))) {
        try {
          const payload = await openEnvelope(packet.envelope, identity);
          await storeDecryptedIncomingMessage(newChat, packet, payload);
        } catch {
          // Ignore unreadable initial packet while keeping the accepted contact.
        }
      }
    }
  },
  dismissPendingRequest: (senderKey) => {
    set((state) => ({
      pendingRequests: state.pendingRequests.filter(
        (r) => r.senderPubKey !== senderKey && r.senderEncryptionPubKey !== senderKey,
      ),
    }));
  },
  setRelayStatus: (status) =>
    set({ relayStatus: status, isRelayConnected: status === "connected" }),

  loadChats: async () => {
    try {
      await initVaultSqlite();
      const chats = await sqliteStore.getChats();
      const privateNotesChat = await get().ensurePrivateNotes();
      const notes = await sqliteStore.getNotes();
      const mergedChats = chats.some((c) => c.id === privateNotesChat.id)
        ? chats
        : [...chats, privateNotesChat];
      const messagesMap: Record<string, any[]> = {};
      for (const chat of mergedChats) {
        messagesMap[chat.id] = await sqliteStore.getMessagesForChat(chat.id);
      }
      set({ chats: mergedChats, messagesMap, notes, searchQuery: "", isLoading: false, error: null });
    } catch (error) {
      set({
        error: error instanceof Error ? error.message : "Failed to load chats",
        isLoading: false
      });
    }
  },

  addContact: async (alias: string, recipientPubKey: string, peerSigningPubKey?: string) => {
    set({ isLoading: true, error: null });
    try {
      await initVaultSqlite();
      const newChat: ChatSummary = {
        id: generateId("chat"),
        recipientPubKey,
        peerSigningPubKey: peerSigningPubKey ?? "", // Pinned from share key or first verified envelope
        alias,
        unreadCount: 0,
        updatedAt: Date.now(),
        kind: "direct",
        pinned: false,
      };

      await sqliteStore.saveChat(newChat);
      set((state) => ({ chats: [...state.chats, newChat], isLoading: false }));
      return newChat;
    } catch (error) {
      set({
        error: error instanceof Error ? error.message : "Failed to add chat",
        isLoading: false
      });
      throw error;
    }
  },

  sendMessage: async (chatId: string, message: { content: string; attachment?: MessageAttachment }) => {
    set({ error: null });
    try {
      await initVaultSqlite();
      const store = useChatStore.getState();
      const chat = store.chats.find(c => c.id === chatId);
      if (!chat) {
        throw new Error("Chat not found");
      }

      const { identity } = useVaultStore.getState();
      const messageId = generateMessageId();
      const timestamp = Date.now();
      let status: MessageStatus = "sent";

      const recipientPubKeyBytes =
        chat.kind === "direct" ? tryDecode32ByteKey(chat.recipientPubKey) : null;

      if (recipientPubKeyBytes && identity) {
        let messageKey: Uint8Array | undefined;
        let sendChainKey: Uint8Array | undefined;
        let receiveChainKey: Uint8Array | undefined;
        let nextSendChainKey: Uint8Array | undefined;
        try {
          const validEphemeral =
            store.ephemeralTtl > 0 &&
            EPHEMERAL_TIMERS.includes(
              store.ephemeralTtl as (typeof EPHEMERAL_TIMERS)[number],
            )
              ? store.ephemeralTtl
              : undefined;

          const storedSession = await sqliteStore.getSession(chat.id);
          let ratchetSession: RatchetSession;
          if (storedSession) {
            sendChainKey = decodeBytes(storedSession.sendChainKey);
            receiveChainKey = decodeBytes(storedSession.receiveChainKey);
            ratchetSession = {
              remotePubKey: storedSession.remotePubKey,
              sendChainKey,
              receiveChainKey,
              sendCounter: storedSession.sendCounter,
              receiveCounter: storedSession.receiveCounter,
            };
          } else {
            ratchetSession = await createRatchetSession(
              identity.encryptionPublicKey,
              identity.encryptionPrivateKey,
              recipientPubKeyBytes,
            );
            sendChainKey = ratchetSession.sendChainKey;
            receiveChainKey = ratchetSession.receiveChainKey;
          }

          const counter = ratchetSession.sendCounter;
          const rotated = await rotateSessionKey(ratchetSession, "send");
          messageKey = rotated.messageKey;
          nextSendChainKey = rotated.session.sendChainKey;

          const payload: ProtocolInnerPayload = {
            type: "text",
            content: message.content,
            ...(validEphemeral !== undefined ? { ephemeralTimer: validEphemeral } : {}),
          };

          const envelope = await buildEnvelope(
            payload,
            recipientPubKeyBytes,
            messageKey,
            timestamp,
            counter,
          );
          const recipientSigningPubKey =
            chat.peerSigningPubKey && tryDecode32ByteKey(chat.peerSigningPubKey)
              ? chat.peerSigningPubKey
              : undefined;
          const packet = await signEnvelope(
            envelope,
            identity,
            messageId,
            recipientSigningPubKey,
          );

          await sqliteStore.saveSession({
            id: chat.id,
            remotePubKey: rotated.session.remotePubKey,
            sendChainKey: encodeBytes(rotated.session.sendChainKey),
            receiveChainKey: encodeBytes(rotated.session.receiveChainKey),
            sendCounter: rotated.session.sendCounter,
            receiveCounter: rotated.session.receiveCounter,
          });

          try {
            await transportManager.sendEnvelope(packet);
            status = "relayAccepted";
          } catch {
            status = "queued";
            if (activeOutbox) {
              await activeOutbox.enqueue(packet).catch(() => {});
            }
          }
        } finally {
          recipientPubKeyBytes.fill(0);
          messageKey?.fill(0);
          sendChainKey?.fill(0);
          receiveChainKey?.fill(0);
          nextSendChainKey?.fill(0);
        }
      } else {
        recipientPubKeyBytes?.fill(0);
      }

      const newMessage = {
        id: messageId,
        chatId,
        senderPubKey: identity ? encodeBytes(identity.signingPublicKey) : "",
        content: message.content,
        type: message.attachment ? "attachment" as const : "text" as const,
        status,
        timestamp,
        outgoing: true,
        attachment: message.attachment,
        ...(store.ephemeralTtl > 0 ? { ephemeralTimer: store.ephemeralTtl } : {}),
        ...(store.replyTo ? { replyTo: store.replyTo } : {}),
      };

      await sqliteStore.saveMessage(newMessage as any);
      const updatedChat: ChatSummary = { ...chat, updatedAt: timestamp };
      await sqliteStore.saveChat(updatedChat);
      set((state) => ({
        chats: state.chats.map((c) => (c.id === chatId ? updatedChat : c)),
        messagesMap: {
          ...state.messagesMap,
          [chatId]: [...(state.messagesMap[chatId] || []), newMessage],
        },
        replyTo: null,
      }));
    } catch (error) {
      set({
        error: error instanceof Error ? error.message : "Failed to send message",
      });
      throw error;
    }
  },

  deleteChat: async (chatId: string) => {
    set({ isLoading: true, error: null });
    try {
      await initVaultSqlite();
      await sqliteStore.deleteChat(chatId);
      await sqliteStore.deleteSession(chatId);

      set((state) => {
        const newMessagesMap = { ...state.messagesMap };
        delete newMessagesMap[chatId];

        return {
          chats: state.chats.filter(c => c.id !== chatId),
          messagesMap: newMessagesMap,
          activeChatId: state.activeChatId === chatId ? null : state.activeChatId,
          isLoading: false,
        };
      });
    } catch (error) {
      set({
        error: error instanceof Error ? error.message : "Failed to delete chat",
        isLoading: false
      });
      throw error;
    }
  },

  setActiveChat: (chatId) => set({ activeChatId: chatId }),

  broadcastTyping: (chatId, isTyping) => {
    set((state) => {
      const typingByChat = { ...state.typingByChat };
      if (isTyping) {
        typingByChat[chatId] = true;
      } else {
        delete typingByChat[chatId];
      }
      return { typingByChat };
    });
  },

  setTyping: (chatId, isTyping) => {
    set((state) => {
      const peerTypingByChat = { ...state.peerTypingByChat };
      if (isTyping) {
        peerTypingByChat[chatId] = true;
      } else {
        delete peerTypingByChat[chatId];
      }
      return { peerTypingByChat };
    });
  },

  markAsRead: async (chatId) => {
    set({ isLoading: true, error: null });
    try {
      await initVaultSqlite();
      const stored = (await sqliteStore.getChats()).find((c) => c.id === chatId);
      if (stored && stored.unreadCount !== 0) {
        await sqliteStore.saveChat({ ...stored, unreadCount: 0 });
      }
      set((state) => ({
        chats: state.chats.map((c) =>
          c.id === chatId ? { ...c, unreadCount: 0 } : c,
        ),
        isLoading: false,
      }));
    } catch (error) {
      set({
        error: error instanceof Error ? error.message : "Failed to mark as read",
        isLoading: false,
      });
    }
  },

  ensurePrivateNotes: async () => {
    set({ isLoading: true, error: null });
    try {
      await initVaultSqlite();

      // Check if already exists in DB
      const existingChats = await sqliteStore.getChats();
      const existing = existingChats.find((c: any) => c.id === "private-notes");
      if (existing) {
        set({ isLoading: false });
        return existing;
      }

      const summary: ChatSummary = {
        id: "private-notes",
        recipientPubKey: "",
        alias: "Private Notes",
        unreadCount: 0,
        updatedAt: Date.now(),
        kind: "notes",
        pinned: true,
      };

      // Save private notes chat to SQLite (pinned for visibility)
      await sqliteStore.saveChat(summary);

      set({ isLoading: false });
      return summary;
    } catch (error) {
      set({
        error: error instanceof Error ? error.message : "Failed to ensure private notes",
        isLoading: false
      });
      throw error;
    }
  },

  updateChat: async (chatId, patch) => {
    set({ isLoading: true, error: null });
    try {
      await initVaultSqlite();
      const stored = (await sqliteStore.getChats()).find((c) => c.id === chatId);
      if (!stored) {
        set({ isLoading: false });
        return null;
      }
      const next = { ...stored, ...patch };
      await sqliteStore.saveChat(next);
      set((state) => ({
        chats: state.chats.map((c) => (c.id === chatId ? { ...c, ...patch } : c)),
        isLoading: false,
      }));
      return next;
    } catch (error) {
      set({
        error: error instanceof Error ? error.message : "Failed to update chat",
        isLoading: false
      });
      throw error;
    }
  },

  clearChatMessages: async (chatId) => {
    set({ isLoading: true, error: null });
    try {
      await initVaultSqlite();
      await sqliteStore.deleteMessagesForChat(chatId);
      set((state) => {
        const messagesMap = { ...state.messagesMap };
        delete messagesMap[chatId];
        return { messagesMap, isLoading: false };
      });
    } catch (error) {
      set({
        error: error instanceof Error ? error.message : "Failed to clear chat messages",
        isLoading: false,
      });
      throw error;
    }
  },

  toggleMessageReaction: (chatId, messageId, emoji) => {
    set((state) => {
      const list = state.messagesMap[chatId] || [];
      const nextList = list.map((msg) => {
        if (msg.id !== messageId) return msg;
        const current: string[] = Array.isArray(msg.reactions) ? msg.reactions : [];
        const exists = current.includes(emoji);
        const reactions = exists ? current.filter((e) => e !== emoji) : [...current, emoji];
        return { ...msg, reactions };
      });
      return {
        messagesMap: {
          ...state.messagesMap,
          [chatId]: nextList,
        },
      };
    });
  },

  toggleMessagePin: (chatId, messageId) => {
    set((state) => {
      const list = state.messagesMap[chatId] || [];
      const nextList = list.map((msg) =>
        msg.id === messageId ? { ...msg, pinned: !msg.pinned } : msg,
      );
      return {
        messagesMap: {
          ...state.messagesMap,
          [chatId]: nextList,
        },
      };
    });
  },

  toggleMessageStar: (chatId, messageId) => {
    set((state) => {
      const list = state.messagesMap[chatId] || [];
      const nextList = list.map((msg) =>
        msg.id === messageId ? { ...msg, starred: !msg.starred } : msg,
      );
      return {
        messagesMap: {
          ...state.messagesMap,
          [chatId]: nextList,
        },
      };
    });
  },

  deleteMessage: (chatId, messageId, scope) => {
    set((state) => {
      const list = state.messagesMap[chatId] || [];
      const nextList =
        scope === "everyone"
          ? list.filter((msg) => msg.id !== messageId)
          : list.filter((msg) => msg.id !== messageId);
      return {
        messagesMap: {
          ...state.messagesMap,
          [chatId]: nextList,
        },
      };
    });
  },

  deleteMessages: (chatId, messageIds) => {
    const idSet = new Set(messageIds);
    set((state) => {
      const list = state.messagesMap[chatId] || [];
      return {
        messagesMap: {
          ...state.messagesMap,
          [chatId]: list.filter((msg) => !idSet.has(msg.id)),
        },
      };
    });
  },

  setActiveNoteId: (id) => set({ activeNoteId: id }),
  createNote: async (title, body, isDraft = true) => {
    if (!(await ensureNotesDb(set))) return;
    try {
      const note: Note = {
        id: `note-${Date.now()}`,
        title,
        body,
        snippet: body.slice(0, 120),
        updatedAt: Date.now(),
        isDraft,
        pinned: false,
        checklist: [],
        shareIdBlock: '',
      };
      await sqliteStore.saveNote(note);
      set((state) => ({ notes: [note, ...state.notes], activeNoteId: note.id }));
    } catch {
      set({ error: NOTE_UNLOCK_MESSAGE });
    }
  },
  updateNote: async (id, updates: Partial<Omit<Note, 'id'>>) => {
    if (!(await ensureNotesDb(set))) return;
    try {
      const note = (await sqliteStore.getNotes()).find((n) => n.id === id);
      if (!note) return;
      const mappedUpdates: Partial<Note> = { ...updates, updatedAt: Date.now() };
      if ('title' in updates || 'body' in updates) {
        mappedUpdates.snippet = (updates.title || updates.body || "").slice(0, 120);
      }
      const next = { ...note, ...mappedUpdates };
      await sqliteStore.saveNote(next);
      set((state) => ({ notes: state.notes.map((n) => (n.id === id ? next : n)) }));
    } catch {
      set({ error: NOTE_UNLOCK_MESSAGE });
    }
  },
  deleteNote: async (id) => {
    if (!(await ensureNotesDb(set))) return;
    try {
      await sqliteStore.deleteNote(id);
      set((state) => ({
        notes: state.notes.filter((n) => n.id !== id),
        activeNoteId: state.activeNoteId === id ? null : state.activeNoteId,
      }));
    } catch {
      set({ error: NOTE_UNLOCK_MESSAGE });
    }
  },
}));

registerMemoryKeyCleanup(() => {
  clearSensitiveMemoryState();
});

useVaultStore.subscribe((state, prevState) => {
  if (!state.isUnlocked && prevState.isUnlocked) {
    clearSensitiveMemoryState();
    return;
  }
  if (
    chatServicesStarted &&
    state.isUnlocked &&
    state.vaultKey &&
    state.identity &&
    (!prevState.isUnlocked || prevState.identity !== state.identity)
  ) {
    startTransportIfReady();
  }
});

useSettingsStore.subscribe((state, prevState) => {
  if (
    chatServicesStarted &&
    state.relayUrl !== prevState.relayUrl &&
    useVaultStore.getState().isUnlocked
  ) {
    startTransportIfReady();
  }
});