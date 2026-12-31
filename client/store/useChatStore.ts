"use client";

import { create } from "zustand";
import { useVaultStore, registerMemoryKeyCleanup } from "./useVaultStore";
import { DEFAULT_TTL_SECONDS, useSettingsStore } from "./useSettingsStore";
import { type ChatMessage, type ChatSummary, type MessageStatus, type InnerPayload, type MessageAttachment, type MessageReplyRef, type PendingRequest, type Channel, type DeviceSession, type ToastNotification, type Note, type GroupMember, type GroupMetadata, type PendingGroupInvite } from "../types";
import * as sqliteStore from "../lib/sqliteStore";
import { getRelayUrl } from "../lib/contracts/relayClient";
import {
  encodeGroupWirePayload,
  formatShortKeyHash,
  generateGroupId,
  parseGroupWirePayload,
} from "../lib/groups";
import {
  buildEnvelope,
  buildSignedReceipt,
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
  type SignedReceipt,
} from "../lib/protocol";
import { transportManager } from "../lib/transport";
import { EncryptedOutbox } from "../lib/outbox";
import { filterExpiredMessages } from "../lib/portableBackup";

// Re-export types for use by other components
export type { ChatMessage, ChatSummary, MessageStatus, MessageReplyRef, PendingRequest, InnerPayload, MessageAttachment, GroupMember, GroupMetadata, PendingGroupInvite };

export const SANDBOX_CHAT_ID = "sandbox-demo";
export const SANDBOX_SEEDED_STORAGE_KEY = "uqzera.sandbox.seeded";
export const ACCEPTED_PEERS_STORAGE_KEY = "uqzera.accepted-peers.v1";
export const PENDING_REQUESTS_STORAGE_KEY = "uqzera.pending-requests.v1";
export const GROUPS_STORAGE_KEY = "uqzera.groups.v1";
export const PENDING_GROUP_INVITES_STORAGE_KEY = "uqzera.pending-group-invites.v1";
export const SYNC_BROADCAST_CHANNEL = "uqzera-sync";
const SANDBOX_PUBKEY = "uqz1.sandbox.local.demo";
const SANDBOX_SEED_MSG_1_ID = "sandbox-seed-1";
const SANDBOX_SEED_MSG_2_ID = "sandbox-seed-2";
const SANDBOX_SEED_MSG_3_ID = "sandbox-seed-3";

export interface ReceiptDiagnostics {
  receiptsSent: number;
  receiptsReceived: number;
  receiptsApplied: number;
  receiptsDropped: number;
  lastDropReason: string | null;
}

export const MESSAGE_STATUS_RANK: Record<MessageStatus, number> = {
  queued: 0,
  sent: 1,
  relayAccepted: 1,
  delivered: 2,
  read: 3,
};

export function advanceMessageStatus(
  current: MessageStatus,
  next: MessageStatus,
): MessageStatus {
  return (MESSAGE_STATUS_RANK[next] ?? 0) > (MESSAGE_STATUS_RANK[current] ?? 0)
    ? next
    : current;
}

export function isSandboxChat(
  chat: Pick<ChatSummary, "id"> | null | undefined,
): boolean {
  return Boolean(chat && chat.id === SANDBOX_CHAT_ID);
}

export interface ChatState {
  activeChatId: string | null;
  chats: ChatSummary[];
  messagesMap: Record<string, any[]>;
  pendingRequests: PendingRequest[];
  groups: GroupMetadata[];
  pendingGroupInvites: PendingGroupInvite[];
  isRelayConnected: boolean;
  relayStatus: "disconnected" | "connecting" | "connected" | "error";
  transportError: string | null;
  receiptDiagnostics: ReceiptDiagnostics;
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
  setGlobalSearch: (query: string) => void;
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
  createGroup: (
    groupName: string,
    members: Array<{ encryptionPubKey: string; signingPubKey?: string; alias?: string }>,
  ) => Promise<ChatSummary>;
  addGroupMembers: (
    groupId: string,
    newMembers: Array<{ encryptionPubKey: string; signingPubKey?: string; alias?: string }>,
  ) => Promise<GroupMetadata | null>;
  acceptGroupInvite: (groupId: string) => Promise<ChatSummary | null>;
  declineGroupInvite: (groupId: string) => void;
  syncPendingRequestsFromStorage: () => void;
  confirmPeerKeyChange: (chatId: string) => Promise<void>;
  setDraftText: (chatId: string, draft: string) => void;
  setRelayStatus: (status: "disconnected" | "connecting" | "connected" | "error") => void;
  reconnectRelay: () => void;
  setActiveChat: (chatId: string | null) => void;
  broadcastTyping: (chatId: string, isTyping: boolean) => void;
  setTyping: (chatId: string, isTyping: boolean) => void;
  addContact: (alias: string, recipientPubKey: string, peerSigningPubKey?: string) => Promise<ChatSummary>;
  sendMessage: (chatId: string, message: { content: string; attachment?: MessageAttachment }) => Promise<void>;
  loadChats: () => Promise<void>;
  deleteChat: (chatId: string) => Promise<void>;
  markAsRead: (chatId: string) => Promise<void>;
  flushReadReceipts: (chatId?: string | null) => Promise<void>;
  markAllAsRead: () => Promise<void>;
  ensurePrivateNotes: () => Promise<ChatSummary>;
  updateChat: (chatId: string, patch: Partial<ChatSummary>) => Promise<ChatSummary | null>;
  clearChatMessages: (chatId: string) => Promise<void>;
  toggleMessageReaction: (chatId: string, messageId: string, emoji: string) => void;
  toggleMessagePin: (chatId: string, messageId: string) => void;
  toggleMessageStar: (chatId: string, messageId: string) => void;
  deleteMessage: (chatId: string, messageId: string, scope: "me" | "everyone") => void;
  deleteMessages: (chatId: string, messageIds: string[]) => void;
  purgeExpiredMessages: (days: number) => Promise<number>;

  // Notes actions
  notes: Note[];
  activeNoteId: string | null;
  setActiveNoteId: (id: string | null) => void;
  createNote: (title: string, body: string, isDraft?: boolean) => Promise<void>;
  updateNote: (id: string, updates: Partial<Omit<Note, 'id'>>) => Promise<void>;
  deleteNote: (id: string) => Promise<void>;
}

const NOTE_KEYS_LOADING_MESSAGE = "Device keys are still initializing. Please try again.";
const DEVICE_KEYS_ERROR_MESSAGE = "Could not initialize local device keys.";
const DEFAULT_SETTINGS_RELAY = "wss://relay.uqzera.net";

let chatServicesStarted = false;
let transportStartedForKey: string | null = null;
let activeOutbox: EncryptedOutbox | null = null;
const sandboxTimers = new Set<ReturnType<typeof setTimeout>>();

function scheduleSandboxTimer(callback: () => void, delayMs: number): void {
  const timer = setTimeout(() => {
    sandboxTimers.delete(timer);
    callback();
  }, delayMs);
  sandboxTimers.add(timer);
}

function clearSandboxTimers(): void {
  for (const timer of sandboxTimers) {
    clearTimeout(timer);
  }
  sandboxTimers.clear();
}

function readSandboxSeededFlag(): boolean {
  if (typeof localStorage === "undefined") return false;
  try {
    return localStorage.getItem(SANDBOX_SEEDED_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function markSandboxSeededFlag(): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(SANDBOX_SEEDED_STORAGE_KEY, "1");
  } catch {
    // Ignore storage quota or restricted-context failures
  }
}

function buildSandboxSeed(now: number): {
  chat: ChatSummary;
  messages: ChatMessage[];
} {
  const msg1Content =
    "Welcome to UQZERA Sandbox. Test replies, reactions, pinning, swipe actions, and light/dark themes locally without needing a second device.";
  const msg2Content =
    "Does anything sent in this demo conversation leave my device?";
  const msg3Content =
    "Nothing leaves your device. Sandbox messages stay 100% local in your encrypted SQLite store, while real contacts use full X25519 + Ed25519 end-to-end encryption over the relay. Try long-pressing a message or sending a reply below.";

  const chat: ChatSummary = {
    id: SANDBOX_CHAT_ID,
    recipientPubKey: SANDBOX_PUBKEY,
    peerSigningPubKey: "",
    alias: "UQZERA Sandbox",
    unreadCount: 1,
    updatedAt: now - 60_000,
    kind: "system",
    pinned: false,
  };

  const messages: ChatMessage[] = [
    {
      id: SANDBOX_SEED_MSG_1_ID,
      chatId: SANDBOX_CHAT_ID,
      senderPubKey: SANDBOX_PUBKEY,
      content: msg1Content,
      type: "text",
      status: "read",
      timestamp: now - 180_000,
      outgoing: false,
      reactions: ["👍"],
    },
    {
      id: SANDBOX_SEED_MSG_2_ID,
      chatId: SANDBOX_CHAT_ID,
      senderPubKey: "local-user",
      content: msg2Content,
      type: "text",
      status: "read",
      timestamp: now - 120_000,
      outgoing: true,
      replyTo: {
        id: SANDBOX_SEED_MSG_1_ID,
        alias: "UQZERA Sandbox",
        excerpt: msg1Content,
      },
    },
    {
      id: SANDBOX_SEED_MSG_3_ID,
      chatId: SANDBOX_CHAT_ID,
      senderPubKey: SANDBOX_PUBKEY,
      content: msg3Content,
      type: "text",
      status: "delivered",
      timestamp: now - 60_000,
      outgoing: false,
    },
  ];

  return { chat, messages };
}

function hydrateSandboxSeedMetadata(messages: any[]): any[] {
  const seedMsg1 = messages.find((m) => m.id === SANDBOX_SEED_MSG_1_ID);
  return messages.map((msg) => {
    if (msg.id === SANDBOX_SEED_MSG_1_ID && !Array.isArray(msg.reactions)) {
      return { ...msg, reactions: ["👍"] };
    }
    if (msg.id === SANDBOX_SEED_MSG_2_ID && !msg.replyTo) {
      return {
        ...msg,
        replyTo: {
          id: SANDBOX_SEED_MSG_1_ID,
          alias: "UQZERA Sandbox",
          excerpt:
            seedMsg1?.content ??
            "Welcome to UQZERA Sandbox. Test replies, reactions, pinning, swipe actions, and light/dark themes locally without needing a second device.",
        },
      };
    }
    return msg;
  });
}

function buildSandboxReply(userText: string, messageCount: number): string {
  const lower = userText.toLowerCase();
  if (lower.includes("hello") || lower.includes("hi") || lower.includes("hey")) {
    return "Hello from UQZERA Sandbox. Your message was stored locally in encrypted SQLite without touching the WebSocket relay.";
  }
  if (lower.includes("react") || lower.includes("emoji")) {
    return "Long-press or right-click any bubble to pop open the blurred focus view and add or toggle reactions.";
  }
  if (lower.includes("pin") || lower.includes("star")) {
    return "You can pin messages to the top banner, star important lines, or swipe left on a chat row to pin and archive threads.";
  }
  if (lower.includes("ttl") || lower.includes("disappear") || lower.includes("timer")) {
    return "Disappearing timers attach a per-message TTL badge directly inside the bubble footer.";
  }
  if (lower.includes("note")) {
    return "Use 'Add text to note' from any message menu to copy its content straight into your local Private Notes.";
  }
  const rotatingReplies = [
    `Received "${userText.slice(0, 64)}${userText.length > 64 ? "..." : ""}" locally. Delivery ticked through sent, delivered, and read with zero relay traffic.`,
    "Local sandbox reply confirmed. Try swiping left on this chat in the sidebar, filtering by Unread or Pinned, or right-clicking this bubble.",
    "Everything here persists in your encrypted on-device SQLite store and can be cleared, pinned, archived, or deleted anytime.",
    "Sandbox echo ready. Real contacts continue using X25519 + Ed25519 end-to-end encryption over the zero-knowledge relay.",
  ];
  return rotatingReplies[messageCount % rotatingReplies.length];
}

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

const PRODUCTION_FALLBACK_RELAY = "wss://uqzera-private-messenger.onrender.com/";

function resolveRelayUrl(): string | undefined {
  const settingsUrl = getRelayUrl(useSettingsStore.getState().relayUrl);
  const envUrl = getRelayUrl(process.env.NEXT_PUBLIC_RELAY_URL);
  if (settingsUrl && settingsUrl !== DEFAULT_SETTINGS_RELAY) {
    return settingsUrl;
  }
  if (envUrl) return envUrl;
  if (
    typeof window !== "undefined" &&
    (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1")
  ) {
    return "ws://127.0.0.1:8080";
  }
  return PRODUCTION_FALLBACK_RELAY;
}

function stopTransport(): void {
  clearSandboxTimers();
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

function hasDeviceKeys(): boolean {
  const { isReady, vaultKey, identity } = useVaultStore.getState();
  return Boolean(isReady && vaultKey && identity);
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

const sentReceiptKeys = new Set<string>();
const pendingReceiptsQueue: Array<{
  chat: Pick<ChatSummary, "id" | "kind" | "recipientPubKey" | "peerSigningPubKey">;
  messageId: string;
  status: "delivered" | "read";
}> = [];

function bumpReceiptDiag(
  patch: Partial<ReceiptDiagnostics> & {
    incSent?: number;
    incReceived?: number;
    incApplied?: number;
    incDropped?: number;
  },
): void {
  useChatStore.setState((prev) => ({
    receiptDiagnostics: {
      receiptsSent: prev.receiptDiagnostics.receiptsSent + (patch.incSent ?? 0),
      receiptsReceived: prev.receiptDiagnostics.receiptsReceived + (patch.incReceived ?? 0),
      receiptsApplied: prev.receiptDiagnostics.receiptsApplied + (patch.incApplied ?? 0),
      receiptsDropped: prev.receiptDiagnostics.receiptsDropped + (patch.incDropped ?? 0),
      lastDropReason:
        patch.lastDropReason !== undefined
          ? patch.lastDropReason
          : prev.receiptDiagnostics.lastDropReason,
    },
  }));
}

function sanitizePendingRequestForStorage(r: PendingRequest): PendingRequest {
  const receivedAt =
    typeof r.receivedAt === "number" && Number.isFinite(r.receivedAt)
      ? r.receivedAt
      : Date.now();
  return {
    senderEncryptionPubKey: r.senderEncryptionPubKey,
    senderPubKey: r.senderPubKey,
    packet: null,
    packets: [],
    receivedAt,
  };
}

function readPendingRequestsFromStorage(): PendingRequest[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(PENDING_REQUESTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (r): r is PendingRequest =>
          Boolean(
            r &&
              typeof r === "object" &&
              typeof (r as PendingRequest).senderEncryptionPubKey === "string" &&
              typeof (r as PendingRequest).senderPubKey === "string",
          ),
      )
      .map(sanitizePendingRequestForStorage);
  } catch {
    return [];
  }
}

export function savePendingRequestsToStorage(requests: PendingRequest[]): void {
  if (typeof window === "undefined") return;
  try {
    const sanitized = requests.map(sanitizePendingRequestForStorage);
    window.localStorage.setItem(PENDING_REQUESTS_STORAGE_KEY, JSON.stringify(sanitized));
    if (typeof BroadcastChannel !== "undefined") {
      const ch = new BroadcastChannel(SYNC_BROADCAST_CHANNEL);
      ch.postMessage({ type: "pending_requests_updated", count: sanitized.length });
      ch.close();
    }
  } catch {
    // Ignore storage or BroadcastChannel errors.
  }
}

function persistPendingRequests(requests: PendingRequest[]): void {
  savePendingRequestsToStorage(requests);
}

function readAcceptedPeers(): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = window.localStorage.getItem(ACCEPTED_PEERS_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((v): v is string => typeof v === "string" && v.length > 0));
  } catch {
    return new Set();
  }
}

function markPeerAccepted(...keys: Array<string | undefined>): void {
  if (typeof window === "undefined") return;
  const valid = keys.filter((k): k is string => Boolean(k && k.trim()));
  if (valid.length === 0) return;
  try {
    const set = readAcceptedPeers();
    let changed = false;
    for (const k of valid) {
      if (!set.has(k)) {
        set.add(k);
        changed = true;
      }
    }
    if (changed) {
      window.localStorage.setItem(
        ACCEPTED_PEERS_STORAGE_KEY,
        JSON.stringify(Array.from(set)),
      );
    }
  } catch {
    // Ignore localStorage quota/private mode errors.
  }
}

function isPeerAccepted(recipientPubKey: string, peerSigningPubKey?: string): boolean {
  const accepted = readAcceptedPeers();
  return (
    accepted.has(recipientPubKey) ||
    Boolean(peerSigningPubKey && accepted.has(peerSigningPubKey))
  );
}

function isTabVisibleAndFocused(): boolean {
  if (typeof document === "undefined") return true;
  if (document.visibilityState !== "visible") return false;
  if (typeof document.hasFocus === "function") {
    return document.hasFocus();
  }
  return true;
}

async function emitReceiptForMessage(
  chat: Pick<ChatSummary, "id" | "kind" | "recipientPubKey" | "peerSigningPubKey">,
  messageId: string,
  status: "delivered" | "read",
): Promise<void> {
  if (isSandboxChat(chat) || chat.kind !== "direct") return;
  // Presence-oracle guard: never leak delivery/read timing to blocked or unaccepted peers.
  const fullChat = useChatStore.getState().chats.find((c) => c.id === chat.id);
  if (fullChat?.blocked || fullChat?.requestStatus === "pending") {
    return;
  }
  // Default readReceipts strictly to true if undefined in persisted settings.
  if (status === "read" && useSettingsStore.getState().readReceipts === false) {
    return;
  }
  const dedupeKey = `${status}:${messageId}`;
  if (sentReceiptKeys.has(dedupeKey)) return;
  const { identity } = useVaultStore.getState();
  if (!identity) return;
  const routeKey = chat.peerSigningPubKey || chat.recipientPubKey;
  const routeKeyBytes = routeKey ? tryDecode32ByteKey(routeKey) : null;
  if (!routeKeyBytes) return;

  if (!useChatStore.getState().isRelayConnected) {
    if (!pendingReceiptsQueue.some((q) => q.messageId === messageId && q.status === status)) {
      pendingReceiptsQueue.push({ chat, messageId, status });
      if (pendingReceiptsQueue.length > 200) pendingReceiptsQueue.shift();
    }
    routeKeyBytes.fill(0);
    return;
  }

  sentReceiptKeys.add(dedupeKey);
  if (sentReceiptKeys.size > 5000) {
    const oldest = sentReceiptKeys.values().next().value;
    if (oldest !== undefined) sentReceiptKeys.delete(oldest);
  }
  try {
    const receipt = await buildSignedReceipt(
      messageId,
      status,
      identity,
      routeKeyBytes,
    );
    await transportManager.sendReceipt(receipt);
    bumpReceiptDiag({ incSent: 1 });
  } catch {
    sentReceiptKeys.delete(dedupeKey);
    if (!pendingReceiptsQueue.some((q) => q.messageId === messageId && q.status === status)) {
      pendingReceiptsQueue.push({ chat, messageId, status });
    }
  } finally {
    routeKeyBytes.fill(0);
  }
}

async function flushPendingReceiptsQueue(): Promise<void> {
  if (!useChatStore.getState().isRelayConnected || pendingReceiptsQueue.length === 0) return;
  const items = pendingReceiptsQueue.splice(0, pendingReceiptsQueue.length);
  for (const item of items) {
    await emitReceiptForMessage(item.chat, item.messageId, item.status);
  }
}

async function flushReadReceiptsForChat(chatId: string): Promise<void> {
  if (!isTabVisibleAndFocused()) return;
  const state = useChatStore.getState();
  const chat = state.chats.find((c) => c.id === chatId);
  if (!chat || isSandboxChat(chat) || chat.kind !== "direct") return;
  const list = state.messagesMap[chatId] || [];
  const unreadIncoming = list.filter((m) => !m.outgoing && m.status !== "read");
  if (unreadIncoming.length === 0) return;

  const updatedIds = new Set<string>();
  for (const msg of unreadIncoming) {
    updatedIds.add(msg.id);
    void emitReceiptForMessage(chat, msg.id, "read");
  }

  const readAt = Date.now();
  useChatStore.setState((prev) => ({
    messagesMap: {
      ...prev.messagesMap,
      [chatId]: (prev.messagesMap[chatId] || []).map((m) =>
        updatedIds.has(m.id) ? { ...m, status: "read" as const, readAt } : m,
      ),
    },
  }));

  for (const msg of unreadIncoming) {
    void sqliteStore
      .saveMessage({ ...msg, status: "read", readAt } as any)
      .catch(() => {});
  }
}

async function handleIncomingReceipt(receipt: SignedReceipt): Promise<void> {
  bumpReceiptDiag({ incReceived: 1 });
  if (!hasDeviceKeys()) {
    bumpReceiptDiag({ incDropped: 1, lastDropReason: "vault_locked" });
    return;
  }
  const state = useChatStore.getState();
  const matchedChat = state.chats.find(
    (c) =>
      c.peerSigningPubKey === receipt.senderPubKey ||
      c.recipientPubKey === receipt.senderEncryptionPubKey,
  );
  if (!matchedChat) {
    bumpReceiptDiag({ incDropped: 1, lastDropReason: "unknown_chat" });
    return;
  }

  markPeerAccepted(matchedChat.recipientPubKey, matchedChat.peerSigningPubKey, receipt.senderPubKey);

  const list = state.messagesMap[matchedChat.id] || [];
  const target = list.find((m) => m.id === receipt.messageId && m.outgoing);
  if (!target) {
    bumpReceiptDiag({ incDropped: 1, lastDropReason: "unknown_msg" });
    return;
  }

  const nextStatus = advanceMessageStatus(target.status, receipt.status);
  const needsChatAccept = matchedChat.requestStatus !== "accepted";
  if (nextStatus === target.status && !needsChatAccept) {
    return;
  }

  const updatedMsg = {
    ...target,
    status: nextStatus,
    ...(nextStatus === "read" && !target.readAt ? { readAt: Date.now() } : {}),
  };
  const updatedChat: ChatSummary = needsChatAccept
    ? { ...matchedChat, requestStatus: "accepted" }
    : matchedChat;

  useChatStore.setState((prev) => ({
    chats: needsChatAccept
      ? prev.chats.map((c) => (c.id === matchedChat.id ? updatedChat : c))
      : prev.chats,
    messagesMap: {
      ...prev.messagesMap,
      [matchedChat.id]: (prev.messagesMap[matchedChat.id] || []).map((m) =>
        m.id === receipt.messageId ? updatedMsg : m,
      ),
    },
  }));
  bumpReceiptDiag({ incApplied: 1 });

  await initVaultSqlite().catch(() => {});
  await sqliteStore.saveMessage(updatedMsg as any).catch(() => {});
  if (needsChatAccept) {
    await sqliteStore.saveChat(updatedChat).catch(() => {});
  }
}

async function storeDecryptedIncomingMessage(
  chat: ChatSummary,
  packet: SignedEnvelope,
  payload: ProtocolInnerPayload,
): Promise<void> {
  if (!hasDeviceKeys()) {
    return;
  }
  const messageTimestamp = Number.isSafeInteger(packet.envelope.timestamp)
    ? packet.envelope.timestamp
    : Date.now();
  const isActive = useChatStore.getState().activeChatId === chat.id;
  const visibleAndFocused = isActive && isTabVisibleAndFocused();
  const newMessage = {
    id: packet.id,
    chatId: chat.id,
    senderPubKey: packet.senderPubKey,
    content: payload.content,
    type: payload.type === "system" ? "system" : payload.attachment ? "attachment" : "text",
    status: visibleAndFocused ? ("read" as const) : ("delivered" as const),
    timestamp: messageTimestamp,
    ...(visibleAndFocused ? { readAt: Date.now() } : {}),
    outgoing: false,
    ...(payload.ephemeralTimer !== undefined ? { ephemeralTimer: payload.ephemeralTimer } : {}),
  };

  await sqliteStore.saveMessage(newMessage as any);
  if (!hasDeviceKeys()) {
    return;
  }

  markPeerAccepted(chat.recipientPubKey, chat.peerSigningPubKey, packet.senderPubKey);

  const updatedChat: ChatSummary = {
    ...chat,
    peerSigningPubKey: chat.peerSigningPubKey || packet.senderPubKey,
    requestStatus: "accepted",
    updatedAt: Math.max(chat.updatedAt, messageTimestamp),
    unreadCount: visibleAndFocused ? 0 : chat.unreadCount + 1,
  };
  await sqliteStore.saveChat(updatedChat);
  if (!hasDeviceKeys()) {
    return;
  }

  let inserted = false;
  useChatStore.setState((state) => {
    const existing = state.messagesMap[chat.id] || [];
    if (existing.some((m) => m.id === packet.id)) {
      return state;
    }
    inserted = true;
    return {
      chats: state.chats.map((c) => (c.id === chat.id ? updatedChat : c)),
      messagesMap: {
        ...state.messagesMap,
        [chat.id]: [...existing, newMessage],
      },
    };
  });

  if (inserted) {
    // Emit delivered receipt immediately regardless of active route or tab visibility.
    void emitReceiptForMessage(updatedChat, packet.id, "delivered");
    if (visibleAndFocused) {
      void emitReceiptForMessage(updatedChat, packet.id, "read");
    } else if (typeof window !== "undefined") {
      // Trigger browser notification + toast + subtle chime when unfocused or different thread.
      const settings = useSettingsStore.getState();
      const showPreview = !settings.hideNotificationPreviews;
      if (!updatedChat.mutedForever && !(updatedChat.mutedUntil && updatedChat.mutedUntil > Date.now())) {
        useChatStore.getState().showToast({
          id: `msg-${packet.id}`,
          message: showPreview
            ? `${updatedChat.alias}: ${payload.content.slice(0, 60)}`
            : `New message from ${updatedChat.alias}`,
          type: "info",
        });
        void import("../lib/notifications")
          .then((mod) =>
            mod.notifyIncomingMessage({
              senderAlias: updatedChat.alias,
              preview: showPreview ? payload.content : undefined,
              chatId: updatedChat.id,
              playSound: settings.notificationSounds,
              enabled: settings.notificationsEnabled,
              isDifferentThread: !isActive,
            }),
          )
          .catch(() => {});
      }
    }
  }
}

function loadStoredGroups(): GroupMetadata[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(GROUPS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as GroupMetadata[]) : [];
  } catch {
    return [];
  }
}

function persistGroups(groups: GroupMetadata[]): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(GROUPS_STORAGE_KEY, JSON.stringify(groups));
  } catch {
    // ignore storage quota errors
  }
}

function loadStoredGroupInvites(): PendingGroupInvite[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(PENDING_GROUP_INVITES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PendingGroupInvite[]) : [];
  } catch {
    return [];
  }
}

function persistGroupInvites(invites: PendingGroupInvite[]): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(PENDING_GROUP_INVITES_STORAGE_KEY, JSON.stringify(invites));
  } catch {
    // ignore storage quota errors
  }
}

async function sendPairwiseGroupEnvelope(
  recipientEncPubKey: string,
  recipientSigningPubKey: string | undefined,
  wireContent: string,
  messageId: string,
  timestamp: number,
): Promise<boolean> {
  const { identity } = useVaultStore.getState();
  const recipientPubKeyBytes = tryDecode32ByteKey(recipientEncPubKey);
  if (!identity || !recipientPubKeyBytes) return false;

  const sessionKey = `grp-peer:${recipientEncPubKey.toLowerCase()}`;
  let messageKey: Uint8Array | undefined;
  let sendChainKey: Uint8Array | undefined;
  let receiveChainKey: Uint8Array | undefined;
  let nextSendChainKey: Uint8Array | undefined;
  try {
    const storedSession = await sqliteStore.getSession(sessionKey);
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
      content: wireContent,
    };

    const envelope = await buildEnvelope(
      payload,
      recipientPubKeyBytes,
      messageKey,
      timestamp,
      counter,
    );
    const validSigningPubKey =
      recipientSigningPubKey && tryDecode32ByteKey(recipientSigningPubKey)
        ? recipientSigningPubKey
        : undefined;
    const packet = await signEnvelope(
      envelope,
      identity,
      messageId,
      validSigningPubKey,
    );

    await sqliteStore.saveSession({
      id: sessionKey,
      remotePubKey: rotated.session.remotePubKey,
      sendChainKey: encodeBytes(rotated.session.sendChainKey),
      receiveChainKey: encodeBytes(rotated.session.receiveChainKey),
      sendCounter: rotated.session.sendCounter,
      receiveCounter: rotated.session.receiveCounter,
    });

    try {
      await transportManager.sendEnvelope(packet);
      return true;
    } catch {
      if (activeOutbox) {
        await activeOutbox.enqueue(packet).catch(() => {});
      }
      return false;
    }
  } finally {
    recipientPubKeyBytes.fill(0);
    messageKey?.fill(0);
    sendChainKey?.fill(0);
    receiveChainKey?.fill(0);
    nextSendChainKey?.fill(0);
  }
}

export async function handleIncomingEnvelope(packet: SignedEnvelope): Promise<void> {
  if (!(await verifySignedEnvelope(packet))) {
    return;
  }
  const { vaultKey, identity } = useVaultStore.getState();
  if (!vaultKey || !identity) {
    return;
  }

  let payload: ProtocolInnerPayload;
  try {
    payload = await openEnvelope(packet.envelope, identity);
  } catch {
    return;
  }
  if (!hasDeviceKeys()) {
    return;
  }

  await initVaultSqlite();
  if (!hasDeviceKeys()) {
    return;
  }

  // Handle E2EE Group control and message payloads before 1-to-1 routing
  const groupWire =
    payload.type === "text" ? parseGroupWirePayload(payload.content) : null;
  if (groupWire) {
    if (groupWire.type === "GROUP_INVITE") {
      const stateNow = useChatStore.getState();
      const alreadyJoined = stateNow.groups.some((g) => g.groupId === groupWire.groupId);
      if (alreadyJoined) return;
      let isNewInvite = false;
      let nextInvitesSnapshot: PendingGroupInvite[] | null = null;
      useChatStore.setState((prev) => {
        if (prev.pendingGroupInvites.some((inv) => inv.groupId === groupWire.groupId)) {
          return prev;
        }
        isNewInvite = true;
        const nextInvites: PendingGroupInvite[] = [
          ...prev.pendingGroupInvites,
          {
            groupId: groupWire.groupId,
            groupName: groupWire.groupName,
            creatorPubKey: groupWire.creatorPubKey,
            senderPubKey: packet.senderEncryptionPubKey,
            senderSigningPubKey: packet.senderPubKey,
            memberPubKeys: groupWire.memberPubKeys,
            memberSigningPubKeys: groupWire.memberSigningPubKeys,
            receivedAt: packet.envelope.timestamp || Date.now(),
          },
        ];
        nextInvitesSnapshot = nextInvites;
        return { pendingGroupInvites: nextInvites };
      });
      if (nextInvitesSnapshot) {
        persistGroupInvites(nextInvitesSnapshot);
      }
      if (isNewInvite && typeof window !== "undefined") {
        const settings = useSettingsStore.getState();
        useChatStore.getState().showToast({
          id: `grp-invite-${groupWire.groupId.slice(0, 12)}`,
          message: `Group invite received: ${groupWire.groupName}`,
          type: "info",
        });
        void import("../lib/notifications")
          .then((mod) =>
            mod.notifyIncomingMessage({
              senderAlias: groupWire.groupName,
              preview: settings.hideNotificationPreviews
                ? undefined
                : "New group invite request",
              route: "/chats?view=add-person",
              playSound: settings.notificationSounds,
              enabled: settings.notificationsEnabled,
              isDifferentThread: true,
            }),
          )
          .catch(() => {});
      }
      return;
    }

    if (groupWire.type === "GROUP_INVITE_ACCEPT") {
      useChatStore.setState((prev) => {
        const nextGroups = prev.groups.map((g) => {
          if (g.groupId !== groupWire.groupId) return g;
          const exists = g.members.some(
            (m) => m.encryptionPubKey.toLowerCase() === packet.senderEncryptionPubKey.toLowerCase(),
          );
          if (exists) return g;
          return {
            ...g,
            updatedAt: Date.now(),
            members: [
              ...g.members,
              {
                encryptionPubKey: packet.senderEncryptionPubKey,
                signingPubKey: packet.senderPubKey,
                addedAt: Date.now(),
              },
            ],
          };
        });
        persistGroups(nextGroups);
        return { groups: nextGroups };
      });
      return;
    }

    if (groupWire.type === "GROUP_MESSAGE") {
      const stateNow = useChatStore.getState();
      const groupChat = stateNow.chats.find(
        (c) => c.id === groupWire.groupId && c.kind === "group",
      );
      if (!groupChat) return;

      const existingMsgs = stateNow.messagesMap[groupChat.id] || [];
      if (existingMsgs.some((m) => m.id === packet.id)) return;

      const senderContact = stateNow.chats.find(
        (c) =>
          c.kind === "direct" &&
          c.recipientPubKey.toLowerCase() === packet.senderEncryptionPubKey.toLowerCase(),
      );
      const resolvedSenderAlias =
        groupWire.senderAlias ||
        senderContact?.alias ||
        formatShortKeyHash(packet.senderEncryptionPubKey);

      const ts = packet.envelope.timestamp || Date.now();
      const incomingMsg: ChatMessage = {
        id: packet.id,
        chatId: groupChat.id,
        senderPubKey: packet.senderEncryptionPubKey,
        senderAlias: resolvedSenderAlias,
        content: groupWire.body,
        type: "text",
        status: "delivered",
        timestamp: ts,
        outgoing: false,
      };
      const isActive = stateNow.activeChatId === groupChat.id;
      const updatedGroupChat: ChatSummary = {
        ...groupChat,
        updatedAt: Math.max(groupChat.updatedAt, ts),
        unreadCount: isActive ? 0 : (groupChat.unreadCount || 0) + 1,
      };

      useChatStore.setState((prev) => ({
        chats: prev.chats.map((c) => (c.id === groupChat.id ? updatedGroupChat : c)),
        messagesMap: {
          ...prev.messagesMap,
          [groupChat.id]: [...(prev.messagesMap[groupChat.id] || []), incomingMsg],
        },
      }));
      await sqliteStore.saveMessage(incomingMsg as any);
      await sqliteStore.saveChat(updatedGroupChat);
      return;
    }
  }

  const state = useChatStore.getState();
  const byEnc = state.chats.find(
    (c) => c.recipientPubKey === packet.senderEncryptionPubKey,
  );
  const bySign = state.chats.find(
    (c) => Boolean(c.peerSigningPubKey) && c.peerSigningPubKey === packet.senderPubKey,
  );

  // Enforce strict identity key pinning: pause silent acceptance and flag keyChangeWarning.
  if (
    byEnc &&
    byEnc.peerSigningPubKey &&
    byEnc.peerSigningPubKey !== packet.senderPubKey
  ) {
    const flagged: ChatSummary = {
      ...byEnc,
      keyChangeWarning: {
        newSigningPubKey: packet.senderPubKey,
        newEncryptionPubKey: packet.senderEncryptionPubKey,
        detectedAt: Date.now(),
      },
    };
    useChatStore.setState((prev) => ({
      chats: prev.chats.map((c) => (c.id === byEnc.id ? flagged : c)),
    }));
    void sqliteStore.saveChat(flagged).catch(() => {});
    useChatStore.getState().showToast({
      id: `key-mismatch-${byEnc.id}`,
      message: `Security key changed for ${byEnc.alias}. Verify their fingerprint before continuing.`,
      type: "warning",
    });
    return;
  }
  if (bySign && bySign.recipientPubKey !== packet.senderEncryptionPubKey) {
    const flagged: ChatSummary = {
      ...bySign,
      keyChangeWarning: {
        newSigningPubKey: packet.senderPubKey,
        newEncryptionPubKey: packet.senderEncryptionPubKey,
        detectedAt: Date.now(),
      },
    };
    useChatStore.setState((prev) => ({
      chats: prev.chats.map((c) => (c.id === bySign.id ? flagged : c)),
    }));
    void sqliteStore.saveChat(flagged).catch(() => {});
    useChatStore.getState().showToast({
      id: `key-mismatch-${bySign.id}`,
      message: `Security key changed for ${bySign.alias}. Verify their fingerprint before continuing.`,
      type: "warning",
    });
    return;
  }
  if (byEnc && bySign && byEnc.id !== bySign.id) {
    return;
  }

  const matchedChat = byEnc ?? bySign;

  if (!matchedChat) {
    let isBrandNewRequest = false;
    let nextRequestsSnapshot: PendingRequest[] | null = null;
    useChatStore.setState((prev) => {
      const existingIndex = prev.pendingRequests.findIndex(
        (r) =>
          r.senderPubKey === packet.senderPubKey ||
          r.senderEncryptionPubKey === packet.senderEncryptionPubKey,
      );
      if (existingIndex !== -1) {
        const existingReq = prev.pendingRequests[existingIndex];
        const prevPackets = Array.isArray(existingReq.packets)
          ? existingReq.packets
          : existingReq.packet
            ? [existingReq.packet]
            : [];
        if (prevPackets.some((p: any) => p?.id === packet.id)) {
          return prev;
        }
        const nextRequests = [...prev.pendingRequests];
        nextRequests[existingIndex] = {
          ...existingReq,
          packets: [...prevPackets, packet].slice(-50),
        };
        nextRequestsSnapshot = nextRequests;
        return { pendingRequests: nextRequests };
      }
      isBrandNewRequest = true;
      const nextRequests = [
        ...prev.pendingRequests,
        {
          senderEncryptionPubKey: packet.senderEncryptionPubKey,
          senderPubKey: packet.senderPubKey,
          packet,
          packets: [packet],
          receivedAt: packet.envelope.timestamp || Date.now(),
        },
      ];
      nextRequestsSnapshot = nextRequests;
      return { pendingRequests: nextRequests };
    });

    if (nextRequestsSnapshot) {
      persistPendingRequests(nextRequestsSnapshot);
    }

    if (isBrandNewRequest && typeof window !== "undefined") {
      const settings = useSettingsStore.getState();
      useChatStore.getState().showToast({
        id: `req-${packet.senderPubKey.slice(0, 12)}`,
        message: "New contact request received",
        type: "info",
      });
      void import("../lib/notifications")
        .then((mod) =>
          mod.notifyIncomingMessage({
            senderAlias: "UQZERA",
            preview: settings.hideNotificationPreviews
              ? undefined
              : "New contact request received",
            route: "/chats?view=add-person",
            playSound: settings.notificationSounds,
            enabled: settings.notificationsEnabled,
            isDifferentThread: true,
          }),
        )
        .catch(() => {});
    }
    return;
  }

  await storeDecryptedIncomingMessage(matchedChat, packet, payload);
}

function startTransportIfReady(): void {
  const { isReady, vaultKey, identity } = useVaultStore.getState();
  if (!isReady || !vaultKey || !identity) {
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
              if (m.id === messageId) {
                const nextStatus = advanceMessageStatus(m.status, "relayAccepted");
                if (nextStatus !== m.status) {
                  changed = true;
                  return { ...m, status: nextStatus };
                }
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
      onReceipt: (receipt) => handleIncomingReceipt(receipt),
      onConnectionChange: (status) => {
        useChatStore.setState((state) => ({
          relayStatus: status,
          isRelayConnected: status === "connected",
          transportError: status === "connected" ? null : state.transportError,
        }));
        if (status === "connected") {
          void activeOutbox?.flushNow().catch(() => {});
          void flushPendingReceiptsQueue();
          const activeId = useChatStore.getState().activeChatId;
          if (activeId) {
            void flushReadReceiptsForChat(activeId);
          }
        }
      },
      onError: (error) => {
        useChatStore.setState((state) => ({
          relayStatus: state.isRelayConnected ? state.relayStatus : "error",
          transportError: error.message,
        }));
      },
    },
    identity.signingPrivateKey,
    relayUrl,
  );
}

async function initVaultSqlite(): Promise<void> {
  let { vaultKey } = useVaultStore.getState();
  if (!vaultKey) {
    await useVaultStore.getState().initializeVault();
    ({ vaultKey } = useVaultStore.getState());
  }
  if (!vaultKey) {
    throw new Error(DEVICE_KEYS_ERROR_MESSAGE);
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
    set({ error: NOTE_KEYS_LOADING_MESSAGE });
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
  groups: [],
  pendingGroupInvites: [],
  isRelayConnected: false,
  relayStatus: "disconnected",
  transportError: null,
  receiptDiagnostics: {
    receiptsSent: 0,
    receiptsReceived: 0,
    receiptsApplied: 0,
    receiptsDropped: 0,
    lastDropReason: null,
  },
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
  setGlobalSearch: (globalSearch) => set({ globalSearch }),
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
    const peerSigningPubKey = request?.senderPubKey ?? senderKey;

    await initVaultSqlite();
    markPeerAccepted(recipientPubKey, peerSigningPubKey);

    const existingChat = get().chats.find(
      (c) =>
        c.recipientPubKey === recipientPubKey ||
        (Boolean(c.peerSigningPubKey) && c.peerSigningPubKey === peerSigningPubKey),
    );
    const targetChat: ChatSummary = existingChat
      ? { ...existingChat, requestStatus: "accepted", updatedAt: Date.now() }
      : {
          id: generateId("chat"),
          recipientPubKey,
          peerSigningPubKey,
          alias,
          unreadCount: 0,
          updatedAt: Date.now(),
          kind: "direct",
          pinned: false,
          requestStatus: "accepted",
        };

    await sqliteStore.saveChat(targetChat);
    const remainingRequests = get().pendingRequests.filter(
      (r) => r.senderPubKey !== senderKey && r.senderEncryptionPubKey !== senderKey,
    );
    persistPendingRequests(remainingRequests);
    set((state) => ({
      chats: existingChat
        ? state.chats.map((c) => (c.id === targetChat.id ? targetChat : c))
        : [...state.chats, targetChat],
      pendingRequests: remainingRequests,
      isLoading: false,
    }));

    const queuedPackets: SignedEnvelope[] = Array.isArray(request?.packets) && request.packets.length > 0
      ? (request.packets as SignedEnvelope[])
      : request?.packet
        ? [request.packet as SignedEnvelope]
        : [];
    if (queuedPackets.length > 0) {
      const { identity } = useVaultStore.getState();
      if (identity) {
        for (const packet of queuedPackets) {
          if (await verifySignedEnvelope(packet)) {
            try {
              const payload = await openEnvelope(packet.envelope, identity);
              await storeDecryptedIncomingMessage(targetChat, packet, payload);
            } catch {
              // Ignore unreadable initial packet while keeping the accepted contact.
            }
          }
        }
      }
    }
  },
  dismissPendingRequest: (senderKey) => {
    const remaining = get().pendingRequests.filter(
      (r) => r.senderPubKey !== senderKey && r.senderEncryptionPubKey !== senderKey,
    );
    persistPendingRequests(remaining);
    set({ pendingRequests: remaining });
  },
  createGroup: async (groupName, members) => {
    const trimmedName = groupName.trim();
    if (!trimmedName) {
      throw new Error("Group name is required.");
    }
    if (!members.length) {
      throw new Error("Add at least one member public key.");
    }
    const { identity } = useVaultStore.getState();
    const ownEncPubKey = identity ? encodeBytes(identity.encryptionPublicKey) : "";
    const groupId = generateGroupId();
    const now = Date.now();

    const normalizedMembers: GroupMember[] = members.map((m) => ({
      encryptionPubKey: m.encryptionPubKey.trim(),
      signingPubKey: m.signingPubKey?.trim(),
      alias: m.alias?.trim() || undefined,
      addedAt: now,
    }));

    const newGroup: GroupMetadata = {
      groupId,
      groupName: trimmedName,
      creatorPubKey: ownEncPubKey,
      members: normalizedMembers,
      createdAt: now,
      updatedAt: now,
    };

    const groupChat: ChatSummary = {
      id: groupId,
      recipientPubKey: groupId,
      alias: trimmedName,
      unreadCount: 0,
      updatedAt: now,
      kind: "group",
      pinned: false,
    };

    await initVaultSqlite();
    await sqliteStore.saveChat(groupChat);
    await sqliteStore.flushPendingPersist();

    set((state) => {
      const nextGroups = [newGroup, ...state.groups.filter((g) => g.groupId !== groupId)];
      persistGroups(nextGroups);
      return {
        groups: nextGroups,
        chats: [groupChat, ...state.chats.filter((c) => c.id !== groupId)],
        messagesMap: {
          ...state.messagesMap,
          [groupId]: state.messagesMap[groupId] || [],
        },
        error: null,
      };
    });

    // Fan out encrypted GROUP_INVITE to every added member
    const memberPubKeys = normalizedMembers.map((m) => m.encryptionPubKey);
    const memberSigningPubKeys: Record<string, string> = {};
    for (const m of normalizedMembers) {
      if (m.signingPubKey) {
        memberSigningPubKeys[m.encryptionPubKey] = m.signingPubKey;
      }
    }
    const inviteWire = encodeGroupWirePayload({
      type: "GROUP_INVITE",
      groupId,
      groupName: trimmedName,
      creatorPubKey: ownEncPubKey,
      memberPubKeys,
      ...(Object.keys(memberSigningPubKeys).length > 0 ? { memberSigningPubKeys } : {}),
    });

    for (const m of normalizedMembers) {
      await sendPairwiseGroupEnvelope(
        m.encryptionPubKey,
        m.signingPubKey,
        inviteWire,
        generateMessageId(),
        now,
      ).catch(() => false);
    }

    return groupChat;
  },
  addGroupMembers: async (groupId, newMembers) => {
    const existingGroup = get().groups.find((g) => g.groupId === groupId);
    if (!existingGroup || !newMembers.length) return null;
    const now = Date.now();
    const existingSet = new Set(
      existingGroup.members.map((m) => m.encryptionPubKey.toLowerCase()),
    );
    const added: GroupMember[] = [];
    for (const m of newMembers) {
      const key = m.encryptionPubKey.trim().toLowerCase();
      if (!key || existingSet.has(key)) continue;
      existingSet.add(key);
      added.push({
        encryptionPubKey: key,
        signingPubKey: m.signingPubKey?.trim().toLowerCase(),
        alias: m.alias?.trim() || undefined,
        addedAt: now,
      });
    }
    if (!added.length) return existingGroup;

    const updatedGroup: GroupMetadata = {
      ...existingGroup,
      members: [...existingGroup.members, ...added],
      updatedAt: now,
    };

    set((state) => {
      const nextGroups = state.groups.map((g) =>
        g.groupId === groupId ? updatedGroup : g,
      );
      persistGroups(nextGroups);
      return { groups: nextGroups };
    });

    const memberPubKeys = updatedGroup.members.map((m) => m.encryptionPubKey);
    const memberSigningPubKeys: Record<string, string> = {};
    for (const m of updatedGroup.members) {
      if (m.signingPubKey) {
        memberSigningPubKeys[m.encryptionPubKey] = m.signingPubKey;
      }
    }
    const inviteWire = encodeGroupWirePayload({
      type: "GROUP_INVITE",
      groupId: updatedGroup.groupId,
      groupName: updatedGroup.groupName,
      creatorPubKey: updatedGroup.creatorPubKey,
      memberPubKeys,
      ...(Object.keys(memberSigningPubKeys).length > 0 ? { memberSigningPubKeys } : {}),
    });

    for (const m of added) {
      await sendPairwiseGroupEnvelope(
        m.encryptionPubKey,
        m.signingPubKey,
        inviteWire,
        generateMessageId(),
        now,
      ).catch(() => false);
    }

    return updatedGroup;
  },
  acceptGroupInvite: async (groupId) => {
    const invite = get().pendingGroupInvites.find((inv) => inv.groupId === groupId);
    if (!invite) return null;
    const { identity } = useVaultStore.getState();
    const ownEncPubKey = identity
      ? encodeBytes(identity.encryptionPublicKey).toLowerCase()
      : "";
    const now = Date.now();

    // Build member roster excluding self, ensuring inviter/creator is included
    const keySet = new Set<string>();
    const roster: GroupMember[] = [];
    const candidates = [invite.creatorPubKey, invite.senderPubKey, ...invite.memberPubKeys];
    for (const rawKey of candidates) {
      const norm = (rawKey || "").trim().toLowerCase();
      if (!norm || norm === ownEncPubKey || keySet.has(norm)) continue;
      keySet.add(norm);
      roster.push({
        encryptionPubKey: norm,
        signingPubKey:
          norm === invite.senderPubKey.toLowerCase()
            ? invite.senderSigningPubKey
            : invite.memberSigningPubKeys?.[norm],
        addedAt: now,
      });
    }

    const joinedGroup: GroupMetadata = {
      groupId: invite.groupId,
      groupName: invite.groupName,
      creatorPubKey: invite.creatorPubKey,
      members: roster,
      createdAt: invite.receivedAt,
      updatedAt: now,
    };

    const groupChat: ChatSummary = {
      id: invite.groupId,
      recipientPubKey: invite.groupId,
      alias: invite.groupName,
      unreadCount: 0,
      updatedAt: now,
      kind: "group",
      pinned: false,
    };

    await initVaultSqlite();
    await sqliteStore.saveChat(groupChat);
    await sqliteStore.flushPendingPersist();

    const remainingInvites = get().pendingGroupInvites.filter(
      (inv) => inv.groupId !== groupId,
    );
    persistGroupInvites(remainingInvites);

    set((state) => {
      const nextGroups = [
        joinedGroup,
        ...state.groups.filter((g) => g.groupId !== groupId),
      ];
      persistGroups(nextGroups);
      return {
        pendingGroupInvites: remainingInvites,
        groups: nextGroups,
        chats: [groupChat, ...state.chats.filter((c) => c.id !== groupId)],
        messagesMap: {
          ...state.messagesMap,
          [groupId]: state.messagesMap[groupId] || [],
        },
      };
    });

    // Notify inviter that we accepted the group invite
    if (ownEncPubKey && invite.senderPubKey) {
      const acceptWire = encodeGroupWirePayload({
        type: "GROUP_INVITE_ACCEPT",
        groupId: invite.groupId,
        memberPubKey: ownEncPubKey,
      });
      await sendPairwiseGroupEnvelope(
        invite.senderPubKey,
        invite.senderSigningPubKey,
        acceptWire,
        generateMessageId(),
        now,
      ).catch(() => false);
    }

    return groupChat;
  },
  declineGroupInvite: (groupId) => {
    const remaining = get().pendingGroupInvites.filter(
      (inv) => inv.groupId !== groupId,
    );
    persistGroupInvites(remaining);
    set({ pendingGroupInvites: remaining });
  },
  syncPendingRequestsFromStorage: () => {
    const stored = readPendingRequestsFromStorage();
    const storedInvites = loadStoredGroupInvites();
    const storedGroups = loadStoredGroups();
    set({
      pendingRequests: stored,
      pendingGroupInvites: storedInvites,
      ...(storedGroups.length > 0 ? { groups: storedGroups } : {}),
    });
  },
  confirmPeerKeyChange: async (chatId) => {
    const chat = get().chats.find((c) => c.id === chatId);
    if (!chat || !chat.keyChangeWarning) return;
    const { newSigningPubKey, newEncryptionPubKey } = chat.keyChangeWarning;
    const updated: ChatSummary = {
      ...chat,
      recipientPubKey: newEncryptionPubKey,
      peerSigningPubKey: newSigningPubKey,
      keyChangeWarning: undefined,
    };
    set((state) => ({
      chats: state.chats.map((c) => (c.id === chatId ? updated : c)),
    }));
    await initVaultSqlite().catch(() => {});
    await sqliteStore.saveChat(updated).catch(() => {});
  },
  setDraftText: (chatId, draft) => {
    const chat = get().chats.find((c) => c.id === chatId);
    if (!chat) return;
    const nextDraft = draft.length > 0 ? draft : undefined;
    if (chat.draftText === nextDraft) return;
    const updated: ChatSummary = { ...chat, draftText: nextDraft };
    set((state) => ({
      chats: state.chats.map((c) => (c.id === chatId ? updated : c)),
    }));
    void sqliteStore.saveChat(updated).catch(() => {});
  },
  setRelayStatus: (status) =>
    set({ relayStatus: status, isRelayConnected: status === "connected" }),
  reconnectRelay: () => {
    transportStartedForKey = null;
    stopTransport();
    startTransportIfReady();
  },

  loadChats: async () => {
    try {
      await initVaultSqlite();
      const chats = await sqliteStore.getChats();
      const privateNotesChat = await get().ensurePrivateNotes();
      const notes = await sqliteStore.getNotes();
      let mergedChats = chats.some((c) => c.id === privateNotesChat.id)
        ? [...chats]
        : [...chats, privateNotesChat];

      const purgeDays = useSettingsStore.getState().autoPurgeDays;
      const messagesMap: Record<string, any[]> = {};
      for (const chat of mergedChats) {
        const storedMsgs = await sqliteStore.getMessagesForChat(chat.id);
        const hydrated = isSandboxChat(chat)
          ? hydrateSandboxSeedMetadata(storedMsgs)
          : storedMsgs;
        if (purgeDays > 0 && !isSandboxChat(chat)) {
          const { kept, removedCount } = filterExpiredMessages(hydrated, purgeDays);
          messagesMap[chat.id] = kept;
          if (removedCount > 0) {
            const keptIds = new Set(kept.map((m: ChatMessage) => m.id));
            for (const msg of hydrated) {
              if (!keptIds.has(msg.id)) {
                void sqliteStore.deleteMessage(msg.id).catch(() => {});
              }
            }
          }
        } else {
          messagesMap[chat.id] = hydrated;
        }
      }

      // Seed built-in UQZERA Sandbox demo conversation once on first initialization.
      const hasSandbox = mergedChats.some((c) => c.id === SANDBOX_CHAT_ID);
      if (hasSandbox) {
        markSandboxSeededFlag();
      } else if (!readSandboxSeededFlag()) {
        const seeded = buildSandboxSeed(Date.now());
        await sqliteStore.saveChat(seeded.chat);
        for (const msg of seeded.messages) {
          await sqliteStore.saveMessage(msg as any);
        }
        markSandboxSeededFlag();
        mergedChats = [seeded.chat, ...mergedChats];
        messagesMap[SANDBOX_CHAT_ID] = seeded.messages;
      }

      // Hydrate accepted peer status across reloads.
      const hydratedChats = mergedChats.map((c) => {
        if (c.kind !== "direct" || isSandboxChat(c)) return c;
        const hasIncoming = (messagesMap[c.id] || []).some((m) => !m.outgoing);
        if (hasIncoming || c.requestStatus === "accepted" || isPeerAccepted(c.recipientPubKey, c.peerSigningPubKey)) {
          markPeerAccepted(c.recipientPubKey, c.peerSigningPubKey);
          return c.requestStatus === "accepted" ? c : { ...c, requestStatus: "accepted" as const };
        }
        return c;
      });

      // Restore persisted pending requests not already present in chats.
      const storedRequests = readPendingRequestsFromStorage().filter(
        (r) =>
          !hydratedChats.some(
            (c) =>
              c.recipientPubKey === r.senderEncryptionPubKey ||
              (Boolean(c.peerSigningPubKey) && c.peerSigningPubKey === r.senderPubKey),
          ),
      );
      const mergedRequests = [...get().pendingRequests];
      for (const req of storedRequests) {
        if (
          !mergedRequests.some(
            (existing) =>
              existing.senderPubKey === req.senderPubKey ||
              existing.senderEncryptionPubKey === req.senderEncryptionPubKey,
          )
        ) {
          mergedRequests.push(req);
        }
      }

      set((prev) => {
        const byId = new Map<string, ChatSummary>();
        for (const c of hydratedChats) {
          byId.set(c.id, c);
        }
        // Preserve any chats optimistically added while loadChats() was in flight
        for (const existing of prev.chats) {
          if (!byId.has(existing.id)) {
            byId.set(existing.id, existing);
          }
        }
        return {
          chats: Array.from(byId.values()),
          messagesMap: { ...prev.messagesMap, ...messagesMap },
          pendingRequests: mergedRequests,
          notes,
          searchQuery: "",
          isLoading: false,
          error: null,
        };
      });
    } catch (error) {
      set({
        error: error instanceof Error ? error.message : "Failed to load chats",
        isLoading: false
      });
    }
  },

  addContact: async (alias: string, recipientPubKey: string, peerSigningPubKey?: string) => {
    const existing = get().chats.find(
      (c) =>
        c.recipientPubKey === recipientPubKey ||
        (Boolean(peerSigningPubKey) && c.peerSigningPubKey === peerSigningPubKey),
    );
    if (existing) {
      return existing;
    }

    const defaultTtlPreset = useSettingsStore.getState().defaultTtl;
    const defaultDisappearingMs = (DEFAULT_TTL_SECONDS[defaultTtlPreset] ?? 0) * 1000;
    const accepted = isPeerAccepted(recipientPubKey, peerSigningPubKey);
    const newChat: ChatSummary = {
      id: generateId("chat"),
      recipientPubKey,
      peerSigningPubKey: peerSigningPubKey ?? "", // Pinned from share key or first verified envelope
      alias,
      unreadCount: 0,
      updatedAt: Date.now(),
      kind: "direct",
      pinned: false,
      requestStatus: accepted ? "accepted" : "pending",
      ...(defaultDisappearingMs > 0 ? { disappearingMs: defaultDisappearingMs } : {}),
    };

    // Optimistic insert so contact appears immediately
    set((state) => ({
      chats: state.chats.some((c) => c.id === newChat.id)
        ? state.chats
        : [...state.chats, newChat],
      error: null,
    }));

    try {
      await initVaultSqlite();
      await sqliteStore.saveChat(newChat);
      await sqliteStore.flushPendingPersist();
      return newChat;
    } catch (error) {
      set((state) => ({
        chats: state.chats.filter((c) => c.id !== newChat.id),
        error: error instanceof Error ? error.message : "Failed to add chat",
      }));
      throw error;
    }
  },

  sendMessage: async (chatId: string, message: { content: string; attachment?: MessageAttachment }) => {
    const store = get();
    const chat = store.chats.find((c) => c.id === chatId);
    if (!chat) {
      const notFoundError = new Error("Chat not found");
      set({ error: notFoundError.message });
      throw notFoundError;
    }

    const { identity } = useVaultStore.getState();
    const messageId = generateMessageId();
    const timestamp = Date.now();
    const sandbox = isSandboxChat(chat);
    const recipientPubKeyBytes =
      !sandbox && chat.kind === "direct" ? tryDecode32ByteKey(chat.recipientPubKey) : null;

    let status: MessageStatus = recipientPubKeyBytes && identity ? "queued" : "sent";
    const activeReply = store.replyTo;
    const activeEphemeralTtl = store.ephemeralTtl;

    const newMessage: ChatMessage = {
      id: messageId,
      chatId,
      senderPubKey: identity ? encodeBytes(identity.signingPublicKey) : sandbox ? "local-user" : "",
      content: message.content,
      type: message.attachment ? "attachment" : "text",
      status,
      timestamp,
      outgoing: true,
      ...(message.attachment ? { attachment: message.attachment } : {}),
      ...(activeEphemeralTtl > 0 ? { ephemeralTimer: activeEphemeralTtl } : {}),
      ...(activeReply ? { replyTo: activeReply } : {}),
    };

    const updatedChat: ChatSummary = { ...chat, updatedAt: timestamp };

    // Optimistic immediate UI update before touching SQLite or transport
    set((state) => ({
      error: null,
      chats: state.chats.map((c) => (c.id === chatId ? updatedChat : c)),
      messagesMap: {
        ...state.messagesMap,
        [chatId]: [...(state.messagesMap[chatId] || []), newMessage],
      },
      replyTo: null,
    }));

    // Sandbox demo flow: 100% local, never touches transportManager or activeOutbox
    if (sandbox) {
      try {
        await initVaultSqlite();
        await sqliteStore.saveMessage(newMessage as any);
        await sqliteStore.saveChat(updatedChat);
      } catch (error) {
        set({
          error: error instanceof Error ? error.message : "Failed to save sandbox message",
        });
        throw error;
      }

      const updateSandboxMsgStatus = (nextStatus: MessageStatus) => {
        const current = get();
        const list = current.messagesMap[SANDBOX_CHAT_ID];
        if (!list || !current.chats.some((c) => c.id === SANDBOX_CHAT_ID)) return;
        const target = list.find((m) => m.id === messageId);
        if (!target) return;
        const updatedMsg = { ...target, status: nextStatus };
        set((state) => ({
          messagesMap: {
            ...state.messagesMap,
            [SANDBOX_CHAT_ID]: (state.messagesMap[SANDBOX_CHAT_ID] || []).map((m) =>
              m.id === messageId ? updatedMsg : m,
            ),
          },
        }));
        void sqliteStore.saveMessage(updatedMsg as any).catch(() => {});
      };

      scheduleSandboxTimer(() => {
        updateSandboxMsgStatus("delivered");
      }, 220);

      scheduleSandboxTimer(() => {
        updateSandboxMsgStatus("read");
        if (!get().chats.some((c) => c.id === SANDBOX_CHAT_ID)) return;
        if (useSettingsStore.getState().typingIndicators) {
          get().setTyping(SANDBOX_CHAT_ID, true);
        }
      }, 460);

      scheduleSandboxTimer(() => {
        const current = get();
        current.setTyping(SANDBOX_CHAT_ID, false);
        const liveChat = current.chats.find((c) => c.id === SANDBOX_CHAT_ID);
        if (!liveChat) return;

        const existingList = current.messagesMap[SANDBOX_CHAT_ID] || [];
        const replyTs = Date.now();
        const replyMsg: ChatMessage = {
          id: generateMessageId(),
          chatId: SANDBOX_CHAT_ID,
          senderPubKey: SANDBOX_PUBKEY,
          content: buildSandboxReply(message.content, existingList.length),
          type: "text",
          status: "delivered",
          timestamp: replyTs,
          outgoing: false,
        };
        const isActive = current.activeChatId === SANDBOX_CHAT_ID;
        const nextSandboxChat: ChatSummary = {
          ...liveChat,
          updatedAt: replyTs,
          unreadCount: isActive ? 0 : liveChat.unreadCount + 1,
        };

        set((state) => ({
          chats: state.chats.map((c) => (c.id === SANDBOX_CHAT_ID ? nextSandboxChat : c)),
          messagesMap: {
            ...state.messagesMap,
            [SANDBOX_CHAT_ID]: [...(state.messagesMap[SANDBOX_CHAT_ID] || []), replyMsg],
          },
        }));

        void sqliteStore.saveMessage(replyMsg as any).catch(() => {});
        void sqliteStore.saveChat(nextSandboxChat).catch(() => {});
      }, 1560);

      return;
    }

    try {
      await initVaultSqlite();

      if (recipientPubKeyBytes && identity) {
        let messageKey: Uint8Array | undefined;
        let sendChainKey: Uint8Array | undefined;
        let receiveChainKey: Uint8Array | undefined;
        let nextSendChainKey: Uint8Array | undefined;
        try {
          const validEphemeral =
            activeEphemeralTtl > 0 &&
            EPHEMERAL_TIMERS.includes(
              activeEphemeralTtl as (typeof EPHEMERAL_TIMERS)[number],
            )
              ? activeEphemeralTtl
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
          } catch (sendErr) {
            status = "queued";
            const msg =
              sendErr instanceof Error
                ? sendErr.message
                : "Relay unavailable; message queued locally for delivery.";
            set({ transportError: msg });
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
      } else if (chat.kind === "group" && identity) {
        const group = get().groups.find((g) => g.groupId === chat.id);
        const ownAlias = formatShortKeyHash(encodeBytes(identity.encryptionPublicKey));
        if (group && group.members.length > 0) {
          const wireContent = encodeGroupWirePayload({
            type: "GROUP_MESSAGE",
            groupId: chat.id,
            body: message.content,
            ...(ownAlias ? { senderAlias: ownAlias } : {}),
          });
          let anySent = false;
          for (const member of group.members) {
            const ok = await sendPairwiseGroupEnvelope(
              member.encryptionPubKey,
              member.signingPubKey,
              wireContent,
              `${messageId}:${member.encryptionPubKey.slice(0, 8)}`,
              timestamp,
            ).catch(() => false);
            if (ok) anySent = true;
          }
          status = anySent ? "relayAccepted" : "queued";
        }
      } else {
        recipientPubKeyBytes?.fill(0);
      }

      const finalMessage: ChatMessage =
        status === newMessage.status ? newMessage : { ...newMessage, status };

      if (finalMessage.status !== newMessage.status) {
        set((state) => ({
          messagesMap: {
            ...state.messagesMap,
            [chatId]: (state.messagesMap[chatId] || []).map((m) =>
              m.id === messageId ? finalMessage : m,
            ),
          },
        }));
      }

      await sqliteStore.saveMessage(finalMessage as any);
      await sqliteStore.saveChat(updatedChat);
    } catch (error) {
      set({
        error: error instanceof Error ? error.message : "Failed to send message",
      });
      throw error;
    }
  },

  deleteChat: async (chatId: string) => {
    const prevState = get();
    const prevChats = prevState.chats;
    const prevMessagesMap = prevState.messagesMap;
    const prevActiveChatId = prevState.activeChatId;

    if (chatId === SANDBOX_CHAT_ID) {
      markSandboxSeededFlag();
      clearSandboxTimers();
    }

    // Optimistic delete
    set((state) => {
      const newMessagesMap = { ...state.messagesMap };
      delete newMessagesMap[chatId];
      const peerTypingByChat = { ...state.peerTypingByChat };
      delete peerTypingByChat[chatId];

      return {
        chats: state.chats.filter((c) => c.id !== chatId),
        messagesMap: newMessagesMap,
        peerTypingByChat,
        activeChatId: state.activeChatId === chatId ? null : state.activeChatId,
        error: null,
      };
    });

    try {
      await initVaultSqlite();
      await sqliteStore.deleteChat(chatId);
      await sqliteStore.deleteSession(chatId);
    } catch (error) {
      set({
        chats: prevChats,
        messagesMap: prevMessagesMap,
        activeChatId: prevActiveChatId,
        error: error instanceof Error ? error.message : "Failed to delete chat",
      });
      throw error;
    }
  },

  setActiveChat: (chatId) => {
    const prev = get();
    const target = chatId ? prev.chats.find((c) => c.id === chatId) : null;
    if (chatId && target && target.unreadCount > 0) {
      set((state) => ({
        activeChatId: chatId,
        chats: state.chats.map((c) =>
          c.id === chatId ? { ...c, unreadCount: 0 } : c,
        ),
      }));
      void initVaultSqlite()
        .then(() => sqliteStore.saveChat({ ...target, unreadCount: 0 }))
        .catch(() => {});
    } else {
      set({ activeChatId: chatId });
    }
    if (chatId) {
      void flushReadReceiptsForChat(chatId);
    }
  },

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
    if (isTyping && !useSettingsStore.getState().typingIndicators) {
      return;
    }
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
    const prevChat = get().chats.find((c) => c.id === chatId);
    if (prevChat && prevChat.unreadCount !== 0) {
      set((state) => ({
        chats: state.chats.map((c) =>
          c.id === chatId ? { ...c, unreadCount: 0 } : c,
        ),
        error: null,
      }));
    }
    try {
      await initVaultSqlite();
      const stored = (await sqliteStore.getChats()).find((c) => c.id === chatId);
      if (stored && stored.unreadCount !== 0) {
        await sqliteStore.saveChat({ ...stored, unreadCount: 0 });
      }
      await flushReadReceiptsForChat(chatId);
    } catch (error) {
      set({
        error: error instanceof Error ? error.message : "Failed to mark as read",
      });
    }
  },

  flushReadReceipts: async (chatId) => {
    const targetId = chatId ?? get().activeChatId;
    if (!targetId) return;
    await flushReadReceiptsForChat(targetId);
  },

  markAllAsRead: async () => {
    const unreadChats = get().chats.filter((c) => c.unreadCount > 0);
    if (unreadChats.length === 0) return;

    set((state) => ({
      chats: state.chats.map((c) => (c.unreadCount > 0 ? { ...c, unreadCount: 0 } : c)),
      error: null,
    }));

    try {
      await initVaultSqlite();
      for (const chat of unreadChats) {
        await sqliteStore.saveChat({ ...chat, unreadCount: 0 });
      }
    } catch (error) {
      set({
        error: error instanceof Error ? error.message : "Failed to mark all as read",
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
    const existing = get().chats.find((c) => c.id === chatId) ?? null;
    const optimisticNext = existing ? { ...existing, ...patch } : null;

    if (optimisticNext) {
      set((state) => ({
        chats: state.chats.map((c) => (c.id === chatId ? optimisticNext : c)),
        error: null,
      }));
    }

    try {
      await initVaultSqlite();
      const stored = (await sqliteStore.getChats()).find((c) => c.id === chatId);
      const base = stored ?? existing;
      if (!base) {
        return null;
      }
      const next = { ...base, ...patch };
      await sqliteStore.saveChat(next);
      return next;
    } catch (error) {
      if (existing) {
        set((state) => ({
          chats: state.chats.map((c) => (c.id === chatId ? existing : c)),
          error: error instanceof Error ? error.message : "Failed to update chat",
        }));
      } else {
        set({
          error: error instanceof Error ? error.message : "Failed to update chat",
        });
      }
      throw error;
    }
  },

  clearChatMessages: async (chatId) => {
    const prevMessages = get().messagesMap[chatId];
    if (chatId === SANDBOX_CHAT_ID) {
      clearSandboxTimers();
    }

    set((state) => {
      const messagesMap = { ...state.messagesMap };
      delete messagesMap[chatId];
      const peerTypingByChat = { ...state.peerTypingByChat };
      delete peerTypingByChat[chatId];
      return { messagesMap, peerTypingByChat, error: null };
    });

    try {
      await initVaultSqlite();
      await sqliteStore.deleteMessagesForChat(chatId);
    } catch (error) {
      set((state) => ({
        messagesMap:
          prevMessages !== undefined
            ? { ...state.messagesMap, [chatId]: prevMessages }
            : state.messagesMap,
        error: error instanceof Error ? error.message : "Failed to clear chat messages",
      }));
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
    for (const id of messageIds) {
      void sqliteStore.deleteMessage(id).catch(() => {});
    }
  },

  purgeExpiredMessages: async (days) => {
    if (!Number.isFinite(days) || days <= 0) return 0;
    const state = get();
    const nextMap: Record<string, ChatMessage[]> = {};
    const toDeleteIds: string[] = [];
    let totalRemoved = 0;

    for (const [cid, list] of Object.entries(state.messagesMap)) {
      if (cid === SANDBOX_CHAT_ID) {
        nextMap[cid] = list;
        continue;
      }
      const { kept, removedCount } = filterExpiredMessages(list, days);
      nextMap[cid] = kept;
      if (removedCount > 0) {
        totalRemoved += removedCount;
        const keptIds = new Set(kept.map((m) => m.id));
        for (const msg of list) {
          if (!keptIds.has(msg.id)) {
            toDeleteIds.push(msg.id);
          }
        }
      }
    }

    if (totalRemoved > 0) {
      set({ messagesMap: nextMap });
      for (const id of toDeleteIds) {
        void sqliteStore.deleteMessage(id).catch(() => {});
      }
    }
    return totalRemoved;
  },

  setActiveNoteId: (id) => set({ activeNoteId: id }),
  createNote: async (title, body, isDraft = true) => {
    const note: Note = {
      id: generateId("note"),
      title,
      body,
      snippet: body.slice(0, 120),
      updatedAt: Date.now(),
      isDraft,
      pinned: false,
      checklist: [],
      shareIdBlock: '',
    };
    const prevActiveNoteId = get().activeNoteId;

    // Optimistic insert
    set((state) => ({ notes: [note, ...state.notes], activeNoteId: note.id, error: null }));

    if (!(await ensureNotesDb(set))) {
      set((state) => ({
        notes: state.notes.filter((n) => n.id !== note.id),
        activeNoteId: prevActiveNoteId,
      }));
      return;
    }
    try {
      await sqliteStore.saveNote(note);
    } catch {
      set((state) => ({
        notes: state.notes.filter((n) => n.id !== note.id),
        activeNoteId: prevActiveNoteId,
        error: NOTE_KEYS_LOADING_MESSAGE,
      }));
    }
  },
  updateNote: async (id, updates: Partial<Omit<Note, 'id'>>) => {
    const existing = get().notes.find((n) => n.id === id);
    const mappedUpdates: Partial<Note> = { ...updates, updatedAt: Date.now() };
    if ('title' in updates || 'body' in updates) {
      const nextTitle = 'title' in updates ? updates.title : existing?.title;
      const nextBody = 'body' in updates ? updates.body : existing?.body;
      mappedUpdates.snippet = (nextTitle || nextBody || "").slice(0, 120);
    }

    if (existing) {
      const optimisticNext = { ...existing, ...mappedUpdates };
      set((state) => ({
        notes: state.notes.map((n) => (n.id === id ? optimisticNext : n)),
        error: null,
      }));
    }

    if (!(await ensureNotesDb(set))) {
      if (existing) {
        set((state) => ({ notes: state.notes.map((n) => (n.id === id ? existing : n)) }));
      }
      return;
    }
    try {
      const note = existing ?? (await sqliteStore.getNotes()).find((n) => n.id === id);
      if (!note) return;
      const next = { ...note, ...mappedUpdates };
      await sqliteStore.saveNote(next);
      set((state) => ({ notes: state.notes.map((n) => (n.id === id ? next : n)) }));
    } catch {
      if (existing) {
        set((state) => ({
          notes: state.notes.map((n) => (n.id === id ? existing : n)),
          error: NOTE_KEYS_LOADING_MESSAGE,
        }));
      } else {
        set({ error: NOTE_KEYS_LOADING_MESSAGE });
      }
    }
  },
  deleteNote: async (id) => {
    const prevNotes = get().notes;
    const prevActiveNoteId = get().activeNoteId;

    // Optimistic delete
    set((state) => ({
      notes: state.notes.filter((n) => n.id !== id),
      activeNoteId: state.activeNoteId === id ? null : state.activeNoteId,
      error: null,
    }));

    if (!(await ensureNotesDb(set))) {
      set({ notes: prevNotes, activeNoteId: prevActiveNoteId });
      return;
    }
    try {
      await sqliteStore.deleteNote(id);
    } catch {
      set({
        notes: prevNotes,
        activeNoteId: prevActiveNoteId,
        error: NOTE_KEYS_LOADING_MESSAGE,
      });
    }
  },
}));

registerMemoryKeyCleanup(() => {
  clearSensitiveMemoryState();
});

useVaultStore.subscribe((state, prevState) => {
  if (!state.identity && prevState.identity) {
    clearSensitiveMemoryState();
    return;
  }
  if (
    chatServicesStarted &&
    state.isReady &&
    state.vaultKey &&
    state.identity &&
    (!prevState.isReady || prevState.identity !== state.identity)
  ) {
    startTransportIfReady();
  }
});

useSettingsStore.subscribe((state, prevState) => {
  if (
    chatServicesStarted &&
    state.relayUrl !== prevState.relayUrl &&
    useVaultStore.getState().isReady
  ) {
    startTransportIfReady();
  }
});