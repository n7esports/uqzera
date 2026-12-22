"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Ban,
  Bell,
  BellOff,
  Check,
  CheckSquare,
  Clock,
  Download,
  Info,
  MoreVertical,
  Palette,
  Search,
  ShieldCheck,
  Star,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { useSettingsStore } from "../store/useSettingsStore";
import { CHAT_DOODLE_THEMES } from "../lib/chatWallpapers";
import { isSandboxChat, useChatStore, type ChatSummary } from "../store/useChatStore";

interface ChatHeaderProps {
  chat: ChatSummary | null;
  onBack?: () => void;
  onOpenVerifyKey?: () => void;
  onOpenSettings?: () => void;
  onOpenSearch?: () => void;
  onOpenContactInfo?: () => void;
  onSelectMessages?: () => void;
  onExportChat?: () => void;
  onCloseChat?: () => void;
  isMobile?: boolean;
}

const TTL_OPTIONS: { value: number; label: string }[] = [
  { value: 0, label: "Off" },
  { value: 300, label: "5m" },
  { value: 3600, label: "1h" },
  { value: 86400, label: "24h" },
];

function deriveShareId(recipientPubKey: string | undefined): string {
  const raw = recipientPubKey?.trim() ?? "";
  if (!raw) return "";
  if (raw.startsWith("uqz1.")) return raw;
  try {
    const binary = atob(raw);
    const hex = Array.from(binary, (char) =>
      char.charCodeAt(0).toString(16).padStart(2, "0"),
    ).join("");
    return `uqz1.${hex}`;
  } catch {
    const bytes = new TextEncoder().encode(raw);
    const hex = Array.from(bytes, (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join("");
    return `uqz1.${hex}`;
  }
}

function formatTTL(ttl: number): string {
  if (ttl === 0) return "Off";
  if (ttl < 60) return `${ttl}s`;
  if (ttl < 3600) return `${Math.round(ttl / 60)}m`;
  if (ttl < 86400) return `${Math.round(ttl / 3600)}h`;
  return `${Math.round(ttl / 86400)}d`;
}

export function ChatHeader({
  chat,
  onBack,
  onOpenVerifyKey,
  onOpenSearch,
  onOpenContactInfo,
  onSelectMessages,
  onExportChat,
  onCloseChat,
  isMobile = false,
}: ChatHeaderProps) {
  const density = useSettingsStore((s) => s.density);
  const perChatDoodle = useSettingsStore((s) =>
    chat ? s.perChatDoodleTheme[chat.id] ?? null : null,
  );
  const setChatDoodleOverride = useSettingsStore((s) => s.setChatDoodleOverride);
  const ephemeralTtl = useChatStore((s) => s.ephemeralTtl);
  const setEphemeralTtl = useChatStore((s) => s.setEphemeralTtl);
  const updateChat = useChatStore((s) => s.updateChat);
  const clearChatMessages = useChatStore((s) => s.clearChatMessages);
  const deleteChat = useChatStore((s) => s.deleteChat);
  const setActiveChat = useChatStore((s) => s.setActiveChat);
  const showToast = useChatStore((s) => s.showToast);
  const relayStatus = useChatStore((s) => s.relayStatus);
  const reconnectRelay = useChatStore((s) => s.reconnectRelay);

  const [menuOpen, setMenuOpen] = useState(false);
  const [ttlOpen, setTtlOpen] = useState(false);
  const [wallpaperOpen, setWallpaperOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
        setTtlOpen(false);
        setConfirmDelete(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMenuOpen(false);
        setTtlOpen(false);
        setConfirmDelete(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [menuOpen]);

  const shareId = useMemo(
    () => deriveShareId(chat?.recipientPubKey),
    [chat?.recipientPubKey],
  );
  const shortShareId = shareId
    ? shareId.length > 18
      ? `${shareId.slice(0, 11)}...${shareId.slice(-4)}`
      : shareId
    : "Key Pending";

  const headerHeight = "h-14";
  const contentPadding = density === "compact" ? "px-3" : "px-4";
  const initials = (chat?.alias ?? "U")
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const isMuted = Boolean(
    chat?.mutedForever || (chat?.mutedUntil !== undefined && chat.mutedUntil > Date.now()),
  );
  const sandbox = isSandboxChat(chat);

  const closeMenu = () => {
    setMenuOpen(false);
    setTtlOpen(false);
    setConfirmDelete(false);
  };

  const relayDotColor =
    relayStatus === "connected"
      ? "bg-[#10B981]"
      : relayStatus === "connecting"
        ? "bg-[#F59E0B]"
        : "bg-[#6B7280]";
  const relayLabel =
    relayStatus === "connected"
      ? "Connected"
      : relayStatus === "connecting"
        ? "Reconnecting"
        : "Offline";

  return (
    <header
      className={`sticky top-0 z-20 flex shrink-0 items-center justify-between gap-2 ${headerHeight} ${contentPadding} bg-[var(--subbar)] border-b border-[var(--border)]`}
      role="banner"
    >
      {/* Left: Back + Avatar + Name + Demo/E2EE Pill */}
      <div className="flex items-center gap-2.5 min-w-0 flex-1">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className={`${isMobile ? "flex" : "flex md:hidden"} h-8 w-8 shrink-0 items-center justify-center rounded-full border-0 bg-transparent text-[var(--text-secondary)] hover:bg-[var(--hover)] transition-colors`}
            aria-label="Back to chats"
          >
            <ArrowLeft className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
          </button>
        )}

        <button
          type="button"
          onClick={onOpenContactInfo}
          className="flex items-center gap-2.5 min-w-0 text-left group"
          aria-label={onOpenContactInfo ? `Open contact info for ${chat?.alias || "contact"}` : undefined}
        >
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--bubble-out-border)] bg-[var(--selected)] text-xs font-semibold text-[var(--accent)]">
            {initials || "U"}
          </div>

          <div className="flex items-center gap-2 min-w-0">
            <h1 className="truncate text-sm font-semibold text-[var(--text-primary)] group-hover:underline">
              {chat?.alias || "Unknown"}
            </h1>

            {sandbox && (
              <span className="inline-flex shrink-0 items-center rounded-full border border-[var(--bubble-out-border)] bg-[var(--selected)] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--accent)]">
                Demo
              </span>
            )}
            {chat?.favorite && (
              <Star className="h-3.5 w-3.5 shrink-0 text-[var(--accent)] fill-current" aria-label="Favourite" />
            )}
            {isMuted && (
              <BellOff className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" aria-label="Muted" />
            )}
          </div>
        </button>

        {!sandbox && (
          <button
            type="button"
            data-testid="relay-status-pill"
            onClick={() => {
              if (relayStatus !== "connected") {
                reconnectRelay();
              }
            }}
            title={
              relayStatus === "connected"
                ? "Relay connected"
                : "Click to retry relay connection"
            }
            className="hidden sm:inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--hover)]"
          >
            <span className={`h-2 w-2 rounded-full ${relayDotColor}`} aria-hidden="true" />
            <span>{relayLabel}</span>
          </button>
        )}

        {!sandbox ? (
          <button
            type="button"
            onClick={onOpenVerifyKey}
            disabled={!onOpenVerifyKey}
            title={shareId ? `Verify key (${shortShareId})` : "Verification key pending"}
            aria-label={shareId ? "Verify E2EE fingerprint" : "E2EE key pending"}
            className={`hidden sm:inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--bubble-out-border)] bg-[var(--selected)] px-2 py-0.5 font-mono text-[10px] font-medium text-[var(--accent)] transition-colors ${
              onOpenVerifyKey ? "hover:opacity-90 cursor-pointer" : "cursor-default"
            }`}
          >
            <ShieldCheck className="h-3 w-3" strokeWidth={2} aria-hidden="true" />
            <span>{shareId ? "E2EE" : "Pending"}</span>
          </button>
        ) : (
          <span
            title="Local sandbox conversation stored in encrypted on-device SQLite"
            className="hidden sm:inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--surface-subtle)] px-2 py-0.5 font-mono text-[10px] font-medium text-[var(--text-secondary)]"
          >
            Local Only
          </span>
        )}
      </div>

      {/* Right: Borderless Search + Borderless Overflow Menu (NO Calling) */}
      <div className="flex items-center gap-1 shrink-0">
        {onOpenSearch && (
          <button
            type="button"
            onClick={onOpenSearch}
            className="flex h-8 w-8 items-center justify-center rounded-full border-0 bg-transparent text-[var(--text-secondary)] hover:bg-[var(--hover)] transition-colors"
            aria-label="Search messages"
          >
            <Search className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
          </button>
        )}

        <div className="relative" ref={menuRef}>
          <button
            type="button"
            onClick={() => {
              setMenuOpen((open) => !open);
              setTtlOpen(false);
              setConfirmDelete(false);
            }}
            className="flex h-8 w-8 items-center justify-center rounded-full border-0 bg-transparent text-[var(--text-secondary)] hover:bg-[var(--hover)] transition-colors"
            aria-label="Chat menu"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
          >
            <MoreVertical className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
          </button>

          {menuOpen && chat && (
            <div
              role="menu"
              data-menu-surface="true"
              className="uqz-pop-in absolute right-0 top-full mt-1.5 z-30 w-56 rounded-xl border border-[var(--border)] bg-[var(--surface)] py-1.5 shadow-[var(--shadow-menu)] text-[var(--text-primary)]"
            >
              {/* Group 1: Info, Search, Select */}
              {onOpenContactInfo && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    closeMenu();
                    onOpenContactInfo();
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--hover)] transition-colors"
                >
                  <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Contact info</span>
                </button>
              )}

              {onOpenSearch && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    closeMenu();
                    onOpenSearch();
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--hover)] transition-colors"
                >
                  <Search className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Search</span>
                </button>
              )}

              {onSelectMessages && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    closeMenu();
                    onSelectMessages();
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--hover)] transition-colors"
                >
                  <CheckSquare className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Select messages</span>
                </button>
              )}

              <div className="my-1 h-px bg-[var(--border)]" role="separator" />

              {/* Group 2: Mute, Disappearing TTL, Favourites, Export */}
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  void updateChat(
                    chat.id,
                    isMuted
                      ? { mutedForever: false, mutedUntil: undefined }
                      : { mutedForever: true, mutedUntil: undefined },
                  );
                  closeMenu();
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--hover)] transition-colors"
              >
                {isMuted ? (
                  <Bell className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                ) : (
                  <BellOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                )}
                <span>{isMuted ? "Unmute notifications" : "Mute notifications"}</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => setTtlOpen((open) => !open)}
                className="w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--hover)] transition-colors"
              >
                <span className="flex items-center gap-2.5">
                  <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Disappearing (TTL)</span>
                </span>
                <span className={`font-mono text-[11px] ${ephemeralTtl > 0 ? "text-[var(--accent)]" : "text-[var(--text-secondary)]"}`}>
                  {formatTTL(ephemeralTtl)}
                </span>
              </button>

              {ttlOpen && (
                <div className="mx-2 mb-1 grid grid-cols-4 gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] p-1">
                  {TTL_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => {
                        setEphemeralTtl(opt.value);
                        void updateChat(chat.id, {
                          disappearingMs: opt.value > 0 ? opt.value * 1000 : undefined,
                        });
                        closeMenu();
                      }}
                      className={`rounded-md py-1 text-center font-mono text-[11px] transition-colors ${
                        ephemeralTtl === opt.value
                          ? "bg-[var(--selected)] text-[var(--accent)] font-semibold"
                          : "text-[var(--text-secondary)] hover:bg-[var(--hover)]"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}

              <button
                type="button"
                role="menuitem"
                onClick={() => setWallpaperOpen((v) => !v)}
                className="flex w-full items-center justify-between gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--hover)] transition-colors"
              >
                <span className="flex items-center gap-2.5">
                  <Palette className="h-4 w-4 text-[var(--text-secondary)]" strokeWidth={1.75} aria-hidden="true" />
                  <span>Chat wallpaper</span>
                </span>
                <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                  {perChatDoodle ? perChatDoodle.split("-")[0] : "Default"}
                </span>
              </button>

              {wallpaperOpen && (
                <div className="mx-2 mb-1 grid grid-cols-2 gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] p-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setChatDoodleOverride(chat.id, null);
                      setWallpaperOpen(false);
                      closeMenu();
                    }}
                    className={`rounded-md px-2 py-1 text-left text-[11px] transition-colors ${
                      perChatDoodle === null
                        ? "bg-[var(--selected)] text-[var(--accent)] font-semibold"
                        : "text-[var(--text-secondary)] hover:bg-[var(--hover)]"
                    }`}
                  >
                    Default
                  </button>
                  {CHAT_DOODLE_THEMES.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setChatDoodleOverride(chat.id, item.id);
                        setWallpaperOpen(false);
                        closeMenu();
                      }}
                      className={`truncate rounded-md px-2 py-1 text-left text-[11px] transition-colors ${
                        perChatDoodle === item.id
                          ? "bg-[var(--selected)] text-[var(--accent)] font-semibold"
                          : "text-[var(--text-secondary)] hover:bg-[var(--hover)]"
                      }`}
                    >
                      {item.name}
                    </button>
                  ))}
                </div>
              )}

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  void updateChat(chat.id, { favorite: !chat.favorite });
                  closeMenu();
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--hover)] transition-colors"
              >
                <Star className={`h-3.5 w-3.5 shrink-0 ${chat.favorite ? "text-[var(--accent)]" : ""}`} aria-hidden="true" />
                <span>{chat.favorite ? "Remove from favourites" : "Add to favourites"}</span>
              </button>

              {onExportChat && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    closeMenu();
                    onExportChat();
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--hover)] transition-colors"
                >
                  <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Export chat</span>
                </button>
              )}

              <div className="my-1 h-px bg-[var(--border)]" role="separator" />

              {/* Group 3: Close, Block, Clear, Delete */}
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  closeMenu();
                  if (onCloseChat) {
                    onCloseChat();
                  } else {
                    setActiveChat(null);
                  }
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--hover)] transition-colors"
              >
                <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Close chat</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  void updateChat(chat.id, { blocked: !chat.blocked });
                  closeMenu();
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--hover)] transition-colors"
              >
                <Ban className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{chat.blocked ? "Unblock" : "Block"}</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  void clearChatMessages(chat.id).then(() => {
                    showToast({
                      id: crypto.randomUUID(),
                      message: "Chat cleared",
                      type: "info",
                    });
                  });
                  closeMenu();
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--hover)] transition-colors"
              >
                <X className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Clear chat</span>
              </button>

              {!confirmDelete ? (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => setConfirmDelete(true)}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-xs text-[var(--danger)] hover:bg-[var(--danger-bg)] transition-colors"
                >
                  <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Delete chat</span>
                </button>
              ) : (
                <div className="flex items-center justify-between gap-2 px-3 py-2">
                  <span className="text-[11px] font-medium text-[var(--danger)]">Confirm delete?</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      className="rounded px-1.5 py-0.5 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--hover)]"
                    >
                      No
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void deleteChat(chat.id);
                        closeMenu();
                      }}
                      className="rounded bg-[var(--danger-bg)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--danger)] hover:opacity-90"
                    >
                      <Check className="h-3 w-3 inline mr-0.5" aria-hidden="true" />
                      Yes
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

export default ChatHeader;
