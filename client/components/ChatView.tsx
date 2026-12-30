"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Clock,
  Lock,
  MessageSquare,
  Pin,
  Send,
  ShieldAlert,
  Trash2,
  X,
} from "lucide-react";
import { isSandboxChat, useChatStore } from "../store/useChatStore";
import { useSettingsStore } from "../store/useSettingsStore";
import { getChatCanvasStyle } from "../lib/chatWallpapers";
import { encodePollMessage, parseSlashCommand } from "../lib/slashCommands";
import { type ChatMessage } from "../types/index";
import MessageBubble from "./MessageBubble";
import { ChatHeader } from "./ChatHeader";
import { ContactInfoPane } from "./chat/ContactInfoPane";

const EMPTY_MESSAGES: ChatMessage[] = [];

const COMPOSER_TTL_OPTIONS = [
  { value: 0, label: "Off" },
  { value: 300, label: "5m" },
  { value: 3600, label: "1h" },
  { value: 86400, label: "24h" },
] as const;

const CHAT_ANIMATION_STYLES = `
@keyframes uqz-msg-in {
  0% { opacity: 0; transform: translate3d(0, 8px, 0) scale(0.97); }
  100% { opacity: 1; transform: translate3d(0, 0, 0) scale(1); }
}
@keyframes uqz-pop-in {
  0% { opacity: 0; transform: scale(0.92) translate3d(0, 4px, 0); }
  100% { opacity: 1; transform: scale(1) translate3d(0, 0, 0); }
}
@keyframes uqz-fade-in {
  0% { opacity: 0; }
  100% { opacity: 1; }
}
@keyframes uqz-typing-dot {
  0%, 80%, 100% { opacity: 0.35; transform: translate3d(0, 0, 0); }
  40% { opacity: 1; transform: translate3d(0, -3px, 0); }
}
.uqz-msg-in {
  animation: uqz-msg-in 200ms cubic-bezier(0.22, 1, 0.36, 1) both;
}
.uqz-pop-in {
  animation: uqz-pop-in 180ms cubic-bezier(0.22, 1, 0.36, 1) both;
}
.uqz-fade-in {
  animation: uqz-fade-in 160ms cubic-bezier(0.22, 1, 0.36, 1) both;
}
.uqz-typing-dot {
  animation: uqz-typing-dot 1.1s ease-in-out infinite;
}
@media (prefers-reduced-motion: reduce) {
  .uqz-msg-in,
  .uqz-pop-in,
  .uqz-fade-in,
  .uqz-typing-dot {
    animation: none !important;
    transition: none !important;
  }
}
`;

function formatDatePill(timestamp: number): string {
  const date = new Date(timestamp);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) {
    return "Today";
  }
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) {
    return "Yesterday";
  }
  const sameYear = date.getFullYear() === now.getFullYear();
  return date.toLocaleDateString([], {
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
  });
}

function getDateKey(timestamp: number): string {
  const d = new Date(timestamp);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

export function ChatView({
  chatId: propChatId,
  onBack,
  _onAddContact,
  onOpenGuide,
  onOpenVerifyKey,
}: {
  chatId?: string | null;
  onBack?: () => void;
  _onAddContact?: () => void;
  onOpenGuide?: () => void;
  onOpenVerifyKey?: () => void;
}) {
  const activeChatId = useChatStore((state) => state.activeChatId);
  const chatId = propChatId || activeChatId;

  const messages = useChatStore((state) =>
    chatId ? state.messagesMap[chatId] ?? EMPTY_MESSAGES : EMPTY_MESSAGES,
  );
  const chat = useChatStore((state) =>
    chatId ? state.chats.find((entry) => entry.id === chatId) ?? null : null,
  );
  const isPeerTyping = useChatStore((state) =>
    chatId ? Boolean(state.peerTypingByChat?.[chatId]) : false,
  );

  const sendMessage = useChatStore((state) => state.sendMessage);
  const replyTo = useChatStore((state) => state.replyTo);
  const setReplyTo = useChatStore((state) => state.setReplyTo);
  const ephemeralTtl = useChatStore((state) => state.ephemeralTtl);
  const setEphemeralTtl = useChatStore((state) => state.setEphemeralTtl);
  const toggleMessagePin = useChatStore((state) => state.toggleMessagePin);
  const deleteMessages = useChatStore((state) => state.deleteMessages);
  const updateChat = useChatStore((state) => state.updateChat);
  const setDraftText = useChatStore((state) => state.setDraftText);
  const setActiveChat = useChatStore((state) => state.setActiveChat);
  const showToast = useChatStore((state) => state.showToast);
  const relayStatus = useChatStore((state) => state.relayStatus);
  const transportError = useChatStore((state) => state.transportError);
  const reconnectRelay = useChatStore((state) => state.reconnectRelay);

  const [content, setContent] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [messageSearch, setMessageSearch] = useState("");
  const [contactInfoOpen, setContactInfoOpen] = useState(false);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [focusedMessageId, setFocusedMessageId] = useState<string | null>(null);
  const [stickyDateLabel, setStickyDateLabel] = useState<string | null>(null);
  const [isScrolling, setIsScrolling] = useState(false);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const scrollIdleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const monospaceKeys = useSettingsStore((state) => state.monospaceKeys);
  const globalDoodleTheme = useSettingsStore((state) => state.chatDoodleTheme);
  const perChatDoodleTheme = useSettingsStore((state) =>
    chatId ? state.perChatDoodleTheme[chatId] : undefined,
  );
  const canvasTexture = useSettingsStore((state) => state.canvasTexture);
  const messageDensity = useSettingsStore((state) => state.messageDensity);
  const textSize = useSettingsStore((state) => state.textSize);
  const enterToSend = useSettingsStore((state) => state.enterToSend);
  const spellcheckEnabled = useSettingsStore((state) => state.spellcheckEnabled);
  const safetyNumberAlerts = useSettingsStore((state) => state.safetyNumberAlerts);
  const sandbox = isSandboxChat(chat);

  const effectiveDoodleTheme = perChatDoodleTheme ?? globalDoodleTheme;
  const chatCanvasStyle = useMemo(
    () => getChatCanvasStyle(effectiveDoodleTheme, canvasTexture),
    [effectiveDoodleTheme, canvasTexture],
  );
  const senderSwitchGap =
    messageDensity === "compact"
      ? "mt-2"
      : messageDensity === "comfortable"
        ? "mt-4"
        : "mt-3";
  const textSizeClass =
    textSize === "sm"
      ? "text-[13px]"
      : textSize === "lg"
        ? "text-[16px]"
        : "text-sm";

  // Safety Number Change Alerts: track baseline fingerprint per chat in localStorage
  const [safetyChanged, setSafetyChanged] = useState(false);
  const currentFingerprint = useMemo(() => {
    if (!chat || sandbox) return "";
    return `${chat.recipientPubKey}:${chat.peerSigningPubKey || ""}`;
  }, [chat, sandbox]);

  useEffect(() => {
    if (!chat || !currentFingerprint || !safetyNumberAlerts || typeof window === "undefined") {
      setSafetyChanged(false);
      return;
    }
    try {
      const storageKey = "uqzera.safety-fingerprints.v1";
      const raw = window.localStorage.getItem(storageKey);
      const map: Record<string, string> = raw ? JSON.parse(raw) : {};
      if (!map[chat.id]) {
        map[chat.id] = currentFingerprint;
        window.localStorage.setItem(storageKey, JSON.stringify(map));
        setSafetyChanged(false);
      } else if (map[chat.id] !== currentFingerprint) {
        setSafetyChanged(true);
      } else {
        setSafetyChanged(false);
      }
    } catch {
      setSafetyChanged(false);
    }
  }, [chat, currentFingerprint, safetyNumberAlerts]);

  const handleTrustNewSafetyNumber = useCallback(() => {
    if (!chat || !currentFingerprint || typeof window === "undefined") return;
    try {
      const storageKey = "uqzera.safety-fingerprints.v1";
      const raw = window.localStorage.getItem(storageKey);
      const map: Record<string, string> = raw ? JSON.parse(raw) : {};
      map[chat.id] = currentFingerprint;
      window.localStorage.setItem(storageKey, JSON.stringify(map));
    } catch {
      // ignore
    }
    setSafetyChanged(false);
  }, [chat, currentFingerprint]);

  const visibleMessages = useMemo(() => {
    const q = messageSearch.trim().toLowerCase();
    if (!q) return messages;
    return messages.filter((msg: ChatMessage) =>
      msg.content.toLowerCase().includes(q),
    );
  }, [messages, messageSearch]);

  const pinnedMessages = useMemo(
    () => messages.filter((msg: ChatMessage) => msg.pinned),
    [messages],
  );
  const latestPinned = pinnedMessages[pinnedMessages.length - 1] ?? null;

  const fallbackDateLabel = useMemo(() => {
    if (visibleMessages.length === 0) return null;
    return formatDatePill(visibleMessages[visibleMessages.length - 1].timestamp);
  }, [visibleMessages]);

  const updateStickyDate = useCallback(() => {
    const container = scrollContainerRef.current;
    if (!container || visibleMessages.length === 0) {
      setStickyDateLabel(null);
      return;
    }
    const containerTop = container.getBoundingClientRect().top;
    const nodes = container.querySelectorAll<HTMLElement>("[data-message-ts]");
    let topTs: number | null = null;
    for (const node of nodes) {
      const rect = node.getBoundingClientRect();
      if (rect.bottom >= containerTop + 32) {
        const parsed = Number(node.getAttribute("data-message-ts"));
        if (Number.isFinite(parsed)) {
          topTs = parsed;
          break;
        }
      }
    }
    if (topTs !== null) {
      setStickyDateLabel(formatDatePill(topTs));
    } else if (visibleMessages.length > 0) {
      setStickyDateLabel(formatDatePill(visibleMessages[0].timestamp));
    }
  }, [visibleMessages]);

  const [isScrolledUp, setIsScrolledUp] = useState(false);

  const handleScroll = useCallback(() => {
    updateStickyDate();
    const container = scrollContainerRef.current;
    if (container) {
      const distanceFromBottom =
        container.scrollHeight - container.scrollTop - container.clientHeight;
      setIsScrolledUp(distanceFromBottom > 140);
    }
    setIsScrolling(true);
    if (scrollIdleTimerRef.current) {
      clearTimeout(scrollIdleTimerRef.current);
    }
    scrollIdleTimerRef.current = setTimeout(() => {
      setIsScrolling(false);
    }, 1100);
  }, [updateStickyDate]);

  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    setIsScrolledUp(false);
  }, []);

  useEffect(() => {
    setFocusedMessageId(null);
    setSelectMode(false);
    setSelectedIds([]);
    setIsScrolledUp(false);
    const savedDraft = chatId
      ? useChatStore.getState().chats.find((c) => c.id === chatId)?.draftText ?? ""
      : "";
    setContent(savedDraft);
  }, [chatId]);

  useEffect(() => {
    updateStickyDate();
  }, [updateStickyDate, chatId]);

  useEffect(() => {
    if (!isScrolledUp) {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages.length, isPeerTyping, isScrolledUp]);

  useEffect(() => {
    return () => {
      if (scrollIdleTimerRef.current) {
        clearTimeout(scrollIdleTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!focusedMessageId) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setFocusedMessageId(null);
      }
    };
    document.addEventListener("keydown", handleEsc);
    return () => document.removeEventListener("keydown", handleEsc);
  }, [focusedMessageId]);

  const handleSend = async () => {
    const trimmed = content.trim();
    if (!trimmed || !chatId || chat?.blocked) return;

    const slash = parseSlashCommand(trimmed);
    if (slash) {
      if (slash.kind === "error") {
        showToast({ id: crypto.randomUUID(), message: slash.message, type: "info" });
        return;
      }
      setContent("");
      void setDraftText(chatId, "");
      if (slash.kind === "ttl") {
        setEphemeralTtl(slash.seconds);
        void updateChat(chatId, {
          disappearingMs: slash.seconds > 0 ? slash.seconds * 1000 : undefined,
        });
        showToast({
          id: crypto.randomUUID(),
          message:
            slash.seconds > 0
              ? `Disappearing timer set to ${slash.seconds}s`
              : "Disappearing timer turned off",
          type: "info",
        });
        return;
      }
      if (slash.kind === "verify") {
        if (onOpenVerifyKey) {
          onOpenVerifyKey();
        } else {
          setContactInfoOpen(true);
        }
        return;
      }
      if (slash.kind === "export") {
        handleExportChat();
        return;
      }
      if (slash.kind === "poll") {
        try {
          await sendMessage(chatId, {
            content: encodePollMessage(slash.question, slash.options),
          });
        } catch (error) {
          console.error("Poll send failed", error);
        }
        return;
      }
    }

    setContent("");
    void setDraftText(chatId, "");
    try {
      await sendMessage(chatId, { content: trimmed });
    } catch (error) {
      console.error("Send failed", error);
    }
  };

  const handleToggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handleDeleteSelected = () => {
    if (!chatId || selectedIds.length === 0) return;
    deleteMessages(chatId, selectedIds);
    setSelectedIds([]);
    setSelectMode(false);
    showToast({
      id: crypto.randomUUID(),
      message: "Selected messages deleted",
      type: "info",
    });
  };

  const handleExportChat = () => {
    if (!chat) return;
    const lines = messages.map((m) => {
      const ts = new Date(m.timestamp).toISOString();
      const author = m.outgoing ? "You" : chat.alias;
      return `[${ts}] ${author}: ${m.content}`;
    });
    const blob = new Blob([lines.join("\n") || "No messages."], {
      type: "text/plain;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${chat.alias.replace(/[^a-z0-9_-]/gi, "_")}_chat.txt`;
    link.click();
    URL.revokeObjectURL(url);
    showToast({
      id: crypto.randomUUID(),
      message: "Chat exported",
      type: "success",
    });
  };

  const handleRequestFocus = useCallback((id: string) => {
    setFocusedMessageId(id);
  }, []);

  const handleDismissFocus = useCallback(() => {
    setFocusedMessageId(null);
  }, []);

  if (!chatId || !chat) {
    return (
      <div className="flex-1 h-full flex flex-col items-center justify-center bg-[var(--canvas)] text-[var(--text-secondary)] p-6">
        <MessageSquare className="h-8 w-8 mb-3 text-[var(--accent)]" strokeWidth={1.6} aria-hidden="true" />
        <p className="text-sm text-[var(--text-secondary)]">Select a conversation to start messaging</p>
      </div>
    );
  }

  const activeDatePill = stickyDateLabel ?? fallbackDateLabel;

  return (
    <div className="flex flex-1 h-full min-h-0 overflow-hidden bg-[var(--canvas)]">
      <style>{CHAT_ANIMATION_STYLES}</style>

      {/* Main chat column */}
      <div className="flex flex-1 h-full min-h-0 min-w-0 flex-col overflow-hidden">
        <ChatHeader
          chat={chat}
          onBack={onBack}
          onOpenVerifyKey={onOpenVerifyKey}
          onOpenSettings={onOpenGuide}
          onOpenContactInfo={() => setContactInfoOpen((prev) => !prev)}
          onOpenSearch={() => {
            setSearchOpen((prev) => {
              if (prev) setMessageSearch("");
              return !prev;
            });
          }}
          onSelectMessages={() => {
            setSelectMode((prev) => {
              if (prev) setSelectedIds([]);
              return !prev;
            });
          }}
          onExportChat={handleExportChat}
          onCloseChat={() => {
            setContactInfoOpen(false);
            setActiveChat(null);
            onBack?.();
          }}
        />

        {/* Relay Connection Status Banner */}
        {!sandbox && (relayStatus === "disconnected" || relayStatus === "error" || Boolean(transportError)) && (
          <div
            role="status"
            data-testid="relay-connection-banner"
            className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-b border-[#F59E0B]/30 bg-[#080C14] px-4 py-2 text-xs text-[#F1F5F9]"
          >
            <div className="flex items-center gap-2 min-w-0">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-3.5 w-3.5 shrink-0 text-[#F59E0B]"
                aria-hidden="true"
              >
                <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                <line x1="12" y1="9" x2="12" y2="13" />
                <line x1="12" y1="17" x2="12.01" y2="17" />
              </svg>
              <span className="truncate">
                {transportError ||
                  "Relay connection interrupted or blocked. Outbound messages are queued locally until reconnected."}
              </span>
            </div>
            <button
              type="button"
              data-testid="relay-reconnect-btn"
              onClick={() => reconnectRelay()}
              className="shrink-0 rounded-lg border border-[#10B981]/40 bg-[#10B981]/12 px-2.5 py-1 text-[11px] font-semibold text-[#10B981] transition-colors hover:bg-[#10B981]/20"
            >
              Reconnect
            </button>
          </div>
        )}

        {/* Inline Thread Search Bar */}
        {searchOpen && (
          <div className="shrink-0 flex items-center gap-2 border-b border-[var(--border)] bg-[var(--surface-subtle)] px-4 py-2">
            <input
              type="text"
              value={messageSearch}
              onChange={(e) => setMessageSearch(e.target.value)}
              placeholder="Search in conversation..."
              aria-label="Search messages in conversation"
              className="flex-1 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] outline-none focus:border-[var(--accent)]"
            />
            <button
              type="button"
              onClick={() => {
                setMessageSearch("");
                setSearchOpen(false);
              }}
              className="flex h-7 w-7 items-center justify-center rounded-full border-0 bg-transparent text-[var(--text-secondary)] hover:bg-[var(--hover)] transition-colors"
              aria-label="Close search"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Pinned Message Banner */}
        {latestPinned && (
          <div className="shrink-0 flex items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--surface-subtle)] px-4 py-2">
            <div className="flex items-center gap-2 min-w-0">
              <Pin className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--accent)]">
                  Pinned message{pinnedMessages.length > 1 ? ` (${pinnedMessages.length})` : ""}
                </p>
                <p className="truncate text-xs text-[var(--text-secondary)]">{latestPinned.content}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => toggleMessagePin(chat.id, latestPinned.id)}
              className="shrink-0 rounded-md px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--hover)] transition-colors"
            >
              Unpin
            </button>
          </div>
        )}

        {/* Multi-select Delete Bar */}
        {selectMode && (
          <div className="shrink-0 flex items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--surface-subtle)] px-4 py-2">
            <span className="text-xs font-medium text-[var(--text-primary)]">
              {selectedIds.length} selected
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={selectedIds.length === 0}
                onClick={handleDeleteSelected}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--danger-bg)] px-3 py-1.5 text-xs font-medium text-[var(--danger)] hover:opacity-90 disabled:opacity-40 transition-colors"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                Delete selected
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectMode(false);
                  setSelectedIds([]);
                }}
                className="rounded-lg px-2.5 py-1.5 text-xs text-[var(--text-secondary)] hover:bg-[var(--hover)] transition-colors"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* Explicit Security Key Changed Verification Gate */}
        {chat.keyChangeWarning && (
          <div
            role="alert"
            data-testid="security-key-changed-card"
            className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--danger-bg)] px-4 py-2.5 text-xs text-[var(--text-primary)]"
          >
            <div className="flex items-center gap-2 min-w-0">
              <ShieldAlert className="h-4 w-4 shrink-0 text-[var(--danger)]" strokeWidth={1.75} aria-hidden="true" />
              <span className="truncate">
                Security Key Changed for {chat.alias}. Incoming messages from the new key are paused until you confirm.
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                data-testid="confirm-key-change-btn"
                onClick={() => void useChatStore.getState().confirmPeerKeyChange(chat.id)}
                className="rounded-lg bg-[var(--accent)] px-2.5 py-1 text-[11px] font-semibold text-[var(--on-accent)] hover:bg-[var(--accent-hover)] transition-colors"
              >
                Confirm New Key
              </button>
            </div>
          </div>
        )}

        {/* Safety Number Change Alert Banner */}
        {safetyChanged && safetyNumberAlerts && (
          <div
            role="alert"
            data-testid="safety-number-alert"
            className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--warning-bg)] px-4 py-2.5 text-xs text-[var(--text-primary)]"
          >
            <div className="flex items-center gap-2 min-w-0">
              <ShieldAlert className="h-4 w-4 shrink-0 text-[var(--warning)]" strokeWidth={1.75} aria-hidden="true" />
              <span className="truncate">
                Safety number changed for {chat.alias}. Verify their Ed25519/X25519 fingerprint before sharing sensitive messages.
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {onOpenVerifyKey && (
                <button
                  type="button"
                  onClick={onOpenVerifyKey}
                  className="rounded-lg bg-[var(--accent)] px-2.5 py-1 text-[11px] font-semibold text-[var(--on-accent)] hover:bg-[var(--accent-hover)] transition-colors"
                >
                  Verify key
                </button>
              )}
              <button
                type="button"
                onClick={handleTrustNewSafetyNumber}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--hover)] transition-colors"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* Message List */}
        <div className="relative flex-1 min-h-0 flex flex-col">
        <div
          ref={scrollContainerRef}
          onScroll={handleScroll}
          data-doodle-theme={effectiveDoodleTheme}
          data-canvas-texture={canvasTexture}
          style={chatCanvasStyle}
          className={`relative flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 md:px-8 py-4 pb-20 md:pb-4 ${textSizeClass} custom-scrollbar`}
        >
          {/* Focused Message Backdrop Blur Overlay (sits behind z-50 lifted bubble) */}
          {focusedMessageId && (
            <div
              role="presentation"
              aria-hidden="true"
              onClick={() => setFocusedMessageId(null)}
              className="fixed inset-0 z-40 bg-[var(--overlay-scrim)] backdrop-blur-sm uqz-fade-in"
            />
          )}

          {/* Sticky Floating Translucent Date Pill */}
          {activeDatePill && (
            <div className="sticky top-2 z-20 pointer-events-none flex justify-center mb-2">
              <div
                aria-live="polite"
                className={`rounded-full border border-[var(--border)] bg-[color-mix(in_srgb,var(--surface)_88%,transparent)] backdrop-blur-md px-3 py-1 text-[11px] font-medium text-[var(--text-secondary)] shadow-[var(--shadow-card)] transition-opacity duration-200 ${
                  isScrolling ? "opacity-100" : "opacity-90"
                }`}
              >
                {activeDatePill}
              </div>
            </div>
          )}

          <div className="flex justify-center mb-3">
            <div className="rounded-full border border-[var(--border)]/70 bg-[var(--surface-subtle)]/75 px-3 py-1 flex items-center gap-1.5 opacity-80">
              <Lock className="h-3 w-3 text-[var(--accent)]" strokeWidth={1.8} aria-hidden="true" />
              <span className="text-[11px] font-medium text-[var(--text-secondary)] tracking-wide">
                {sandbox ? "Local Demo Sandbox · Encrypted SQLite" : "End-to-end encrypted"}
              </span>
            </div>
          </div>

          {!sandbox && chat.kind === "direct" && chat.requestStatus === "pending" && (
            <div
              data-testid="pending-acceptance-banner"
              className="mx-auto mb-3 max-w-md rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)]/90 px-3.5 py-2 text-center text-xs text-[var(--text-secondary)]"
            >
              Pending acceptance. Messages are encrypted and queued until {chat.alias} accepts your contact request.
            </div>
          )}

          {visibleMessages.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 text-center">
              <div className="w-14 h-14 rounded-full bg-[var(--selected)] flex items-center justify-center mb-4 border border-[var(--bubble-out-border)]">
                <span className="text-xl font-semibold text-[var(--accent)]">
                  {chat.alias[0]?.toUpperCase() || "U"}
                </span>
              </div>
              <h2 className="text-base font-semibold text-[var(--text-primary)]">{chat.alias}</h2>
              <p className="text-xs text-[var(--text-secondary)] mt-1">
                {messageSearch
                  ? "No matching messages."
                  : sandbox
                    ? "Send a message below to test local replies, reactions, and pinning."
                    : "Direct secure channel established."}
              </p>
            </div>
          ) : (
            <div className="flex flex-col">
              {visibleMessages.map((msg: ChatMessage, index: number) => {
                const prevMsg = index > 0 ? visibleMessages[index - 1] : null;
                const showDayDivider =
                  prevMsg !== null && getDateKey(prevMsg.timestamp) !== getDateKey(msg.timestamp);
                const sameSenderAsPrev =
                  prevMsg !== null && !showDayDivider && prevMsg.outgoing === msg.outgoing;
                const spacingClass =
                  index === 0 ? "" : sameSenderAsPrev ? "mt-1" : senderSwitchGap;
                return (
                  <div key={msg.id} className={spacingClass}>
                    {showDayDivider && (
                      <div className="flex justify-center py-2">
                        <span className="rounded-full border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
                          {formatDatePill(msg.timestamp)}
                        </span>
                      </div>
                    )}
                    <MessageBubble
                      message={msg}
                      isMe={msg.outgoing}
                      senderAlias={chat.alias}
                      selectMode={selectMode}
                      selected={selectedIds.includes(msg.id)}
                      onToggleSelect={handleToggleSelect}
                      isFocused={focusedMessageId === msg.id}
                      onRequestFocus={handleRequestFocus}
                      onDismissFocus={handleDismissFocus}
                    />
                  </div>
                );
              })}
            </div>
          )}

          {/* Live Peer Typing Indicator */}
          {isPeerTyping && (
            <div
              role="status"
              aria-label={`${chat.alias} is typing`}
              className="uqz-msg-in mt-3 flex items-center justify-start"
            >
              <div className="inline-flex items-center gap-1.5 rounded-xl rounded-tl-sm border border-[var(--bubble-in-border)] bg-[var(--surface)] px-3.5 py-2.5 shadow-[var(--shadow-card)]">
                <span
                  className="uqz-typing-dot h-1.5 w-1.5 rounded-full bg-[var(--text-secondary)]"
                  style={{ animationDelay: "0ms" }}
                />
                <span
                  className="uqz-typing-dot h-1.5 w-1.5 rounded-full bg-[var(--text-secondary)]"
                  style={{ animationDelay: "160ms" }}
                />
                <span
                  className="uqz-typing-dot h-1.5 w-1.5 rounded-full bg-[var(--text-secondary)]"
                  style={{ animationDelay: "320ms" }}
                />
              </div>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* Floating Jump-to-Bottom Button */}
        {isScrolledUp && (
          <button
            type="button"
            data-testid="jump-to-bottom"
            onClick={scrollToBottom}
            aria-label="Scroll to latest messages"
            className="absolute bottom-4 right-5 z-20 flex h-9 items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--surface)] px-3 text-xs font-medium text-[var(--text-primary)] shadow-[var(--shadow-card)] transition-colors hover:bg-[var(--hover)]"
          >
            {chat.unreadCount > 0 && (
              <span className="flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#10B981] px-1 text-[10px] font-bold text-[#04140E] tabular-nums">
                {chat.unreadCount}
              </span>
            )}
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="m6 9 6 6 6-6" />
            </svg>
          </button>
        )}
        </div>

        {/* Composer Dock */}
        <div className="shrink-0 px-4 py-3 bg-[var(--composer-dock)] border-t border-[var(--border)]">
          <div className="max-w-4xl mx-auto flex flex-col gap-2">
            {/* Quoted Reply Bar */}
            {replyTo && (
              <div className="uqz-pop-in flex items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2">
                <div className="min-w-0 border-l-2 border-[var(--accent)] pl-2.5">
                  <p className="font-mono text-[10px] font-semibold text-[var(--accent)]">
                    Replying to {replyTo.alias}
                  </p>
                  <p className="truncate text-xs text-[var(--text-secondary)]">{replyTo.excerpt}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setReplyTo(null)}
                  aria-label="Cancel reply"
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-0 bg-transparent text-[var(--text-secondary)] hover:bg-[var(--hover)] transition-colors"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            )}

            {/* Blocked banner */}
            {chat.blocked ? (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3.5 py-2.5">
                <span className="text-xs text-[var(--text-secondary)]">
                  You blocked {chat.alias}. Unblock to send messages.
                </span>
                <button
                  type="button"
                  onClick={() => void updateChat(chat.id, { blocked: false })}
                  className="rounded-lg px-2.5 py-1 text-xs font-medium bg-[var(--selected)] text-[var(--accent)] hover:opacity-90 transition-colors"
                >
                  Unblock
                </button>
              </div>
            ) : (
              <>
                <div className="flex items-end gap-2 bg-[var(--composer-input)] border border-[var(--border-strong)] rounded-2xl px-3 py-1.5 focus-within:border-[var(--accent)] transition-colors">
                  <textarea
                    value={content}
                    onChange={(e) => {
                      const next = e.target.value;
                      setContent(next);
                      if (chatId) {
                        void setDraftText(chatId, next);
                      }
                    }}
                    spellCheck={spellcheckEnabled}
                    onKeyDown={(e) => {
                      if (enterToSend) {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          void handleSend();
                        }
                      } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                        e.preventDefault();
                        void handleSend();
                      }
                    }}
                    placeholder={
                      sandbox
                        ? "Message UQZERA Sandbox"
                        : "Enter message"
                    }
                    aria-label="Secure message input"
                    rows={1}
                    className={`flex-1 bg-transparent border-none outline-none text-[var(--composer-text)] placeholder:text-[var(--composer-placeholder)] text-sm py-2 resize-none max-h-32 ${
                      monospaceKeys ? "font-mono" : ""
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => void handleSend()}
                    disabled={!content.trim()}
                    aria-label="Send message"
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-colors ${
                      content.trim()
                        ? "bg-[var(--accent)] text-[var(--on-accent)] hover:bg-[var(--accent-hover)]"
                        : "text-[var(--text-disabled)] bg-transparent cursor-not-allowed"
                    }`}
                  >
                    <Send className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                  </button>
                </div>

                {/* Segmented TTL selector */}
                <div className="flex items-center justify-between gap-2 px-1">
                  <div className="flex items-center gap-1.5">
                    <Clock className={`h-3 w-3 ${ephemeralTtl > 0 ? "text-[var(--accent)]" : "text-[var(--text-secondary)]"}`} aria-hidden="true" />
                    <span className="font-mono text-[10px] text-[var(--text-secondary)]">TTL</span>
                    <div
                      role="group"
                      aria-label="Disappearing message timer"
                      className="inline-flex items-center rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] p-0.5"
                    >
                      {COMPOSER_TTL_OPTIONS.map((opt) => {
                        const active = ephemeralTtl === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => {
                              setEphemeralTtl(opt.value);
                              void updateChat(chat.id, {
                                disappearingMs: opt.value > 0 ? opt.value * 1000 : undefined,
                              });
                            }}
                            aria-pressed={active}
                            className={`rounded-md px-2 py-0.5 font-mono text-[10px] font-medium transition-colors ${
                              active ? "bg-[var(--selected)] text-[var(--accent)]" : "text-[var(--text-secondary)] hover:bg-[var(--hover)]"
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <span className="hidden sm:inline font-mono text-[10px] text-[var(--text-secondary)]">
                    {sandbox ? "Local Demo · Zero relay traffic" : "E2EE · Zero-knowledge relay"}
                  </span>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Inline Right Pane: Contact Info (NO popup modal) */}
      {contactInfoOpen && (
        <ContactInfoPane
          chat={chat}
          onClose={() => setContactInfoOpen(false)}
          onOpenVerifyKey={onOpenVerifyKey}
        />
      )}
    </div>
  );
}

export default ChatView;
