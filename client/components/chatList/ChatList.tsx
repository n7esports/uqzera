"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  Archive,
  Ban,
  Bell,
  BellOff,
  Check,
  ChevronDown,
  MessageCircle,
  Star,
  Trash2,
  X,
} from "lucide-react";
import {
  useChatStore,
  type ChatState,
  type ChatSummary,
} from "../../store/useChatStore";
import { useSettingsStore } from "../../store/useSettingsStore";
import { MuteChatIcon } from "../icons/outline/MuteChatIcon";
import { SearchChatsIcon } from "../icons/outline/SearchChatsIcon";
import { ChatBubbleIcon } from "../icons/outline/ChatBubbleIcon";
import { DocumentIcon } from "../icons/outline/DocumentIcon";

const MAX_PINNED_CHATS = 3;
const ARCHIVED_LIST_ID = "archived";

function formatTime(timestamp: number): string {
  const date = new Date(timestamp);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) {
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
  return date.toLocaleDateString([], { month: "short", day: "numeric" });
}

function initials(alias: string): string {
  return alias
    .split(/\s+/)
    .map((word) => word[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

function isMuted(chat: ChatSummary): boolean {
  return Boolean(
    chat.mutedForever ||
      (chat.mutedUntil !== undefined && chat.mutedUntil > Date.now()),
  );
}

export default function ChatList({
  onOpenChat,
}: {
  guideActive?: boolean;
  onOpenChat?: () => void;
  onOpenGuide?: () => void;
}) {
  const theme = useSettingsStore((s) => s.theme);
  const chats = useChatStore((state: ChatState) => state.chats);
  const messagesMap = useChatStore((state: ChatState) => state.messagesMap);
  const activeChatId = useChatStore((state: ChatState) => state.activeChatId);
  const searchQuery = useChatStore((state: ChatState) => state.searchQuery);
  const setSearchQuery = useChatStore((state: ChatState) => state.setSearchQuery);
  const setActiveChat = useChatStore((state: ChatState) => state.setActiveChat);
  const updateChat = useChatStore((state: ChatState) => state.updateChat);
  const clearChatMessages = useChatStore(
    (state: ChatState) => state.clearChatMessages,
  );
  const deleteChat = useChatStore((state: ChatState) => state.deleteChat);
  const showToast = useChatStore((state: ChatState) => state.showToast);

  const [menuChatId, setMenuChatId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [sheetChatId, setSheetChatId] = useState<string | null>(null);
  const [archivedExpanded, setArchivedExpanded] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressFired = useRef(false);

  const isLight = theme === "light";
  const bgSidebar = isLight ? "bg-white" : "bg-[#0A0D14]";
  const bgInput = isLight ? "bg-[#F3F4F6]" : "bg-[#121824]";
  const bgMenu = isLight ? "bg-white" : "bg-[#121824]";
  const borderColor = isLight ? "border-[#E5E7EB]" : "border-white/[0.08]";
  const dividerColor = isLight ? "bg-[#E5E7EB]" : "bg-white/[0.08]";
  const textPrimary = isLight ? "text-[#111827]" : "text-[#F3F4F6]";
  const textSecondary = isLight ? "text-[#4B5563]" : "text-[#9CA3AF]";
  const textMuted = isLight ? "text-[#6B7280]" : "text-[#6B7280]";
  const accent = isLight ? "text-[#0F766E]" : "text-[#10B981]";
  const accentBg = isLight ? "bg-[#E6F4F1]" : "bg-[#10B981]/10";
  const accentBorder = isLight ? "border-[#B2DFDB]" : "border-[#10B981]/25";
  const hoverBg = isLight ? "hover:bg-[#F3F4F6]" : "hover:bg-white/[0.05]";
  const unreadBg = isLight ? "bg-[#0F766E] text-white" : "bg-[#10B981] text-[#080C14]";

  useEffect(() => {
    if (!menuChatId && !sheetChatId) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMenuChatId(null);
        setConfirmDeleteId(null);
        setSheetChatId(null);
      }
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [menuChatId, sheetChatId]);

  useEffect(() => {
    const closeMenuOutsideList = (event: MouseEvent) => {
      if (!listRef.current?.contains(event.target as Node)) {
        setMenuChatId(null);
        setConfirmDeleteId(null);
      }
    };
    document.addEventListener("mousedown", closeMenuOutsideList);
    return () => document.removeEventListener("mousedown", closeMenuOutsideList);
  }, []);

  const { activeChats, archivedChats, pinnedChats, regularChats } = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    const matchesSearch = (chat: ChatSummary) =>
      !needle ||
      chat.alias.toLowerCase().includes(needle) ||
      chat.recipientPubKey.toLowerCase().includes(needle);

    const allUnarchived = chats.filter(
      (chat) => chat.listId !== ARCHIVED_LIST_ID && chat.id !== "private-notes",
    );
    const active = allUnarchived
      .filter(matchesSearch)
      .sort((left, right) => right.updatedAt - left.updatedAt);
    const pinned = active.filter((chat) => chat.pinned);
    const displayedPinned = pinned.slice(0, MAX_PINNED_CHATS);
    const pinnedIds = new Set(displayedPinned.map((chat) => chat.id));
    return {
      activeChats: active,
      archivedChats: chats
        .filter((chat) => chat.listId === ARCHIVED_LIST_ID && matchesSearch(chat))
        .sort((left, right) => right.updatedAt - left.updatedAt),
      pinnedChats: displayedPinned,
      regularChats: active.filter((chat) => !pinnedIds.has(chat.id)),
    };
  }, [chats, searchQuery]);

  const selectChat = (chatId: string) => {
    setActiveChat(chatId);
    onOpenChat?.();
    setMenuChatId(null);
    setConfirmDeleteId(null);
  };

  const toggleArchived = async (chat: ChatSummary) => {
    await updateChat(
      chat.id,
      chat.listId === ARCHIVED_LIST_ID
        ? { listId: undefined }
        : { listId: ARCHIVED_LIST_ID, pinned: false },
    );
    setMenuChatId(null);
  };

  const toggleMuted = async (chat: ChatSummary) => {
    await updateChat(
      chat.id,
      isMuted(chat)
        ? { mutedForever: false, mutedUntil: undefined }
        : { mutedForever: true, mutedUntil: undefined },
    );
    setMenuChatId(null);
  };

  const toggleBlocked = async (chat: ChatSummary) => {
    await updateChat(chat.id, { blocked: !chat.blocked });
    setMenuChatId(null);
  };

  const renderChat = (chat: ChatSummary) => {
    const messages = messagesMap[chat.id] ?? [];
    const lastMessage = messages[messages.length - 1];
    const timestamp = lastMessage?.timestamp ?? chat.updatedAt;
    const preview =
      lastMessage?.content ||
      (lastMessage?.type === "image"
        ? "Photo"
        : lastMessage?.type === "file"
          ? "File"
          : chat.kind === "notes"
            ? "Private Notes"
            : "No messages yet");
    const muted = isMuted(chat);
    const archived = chat.listId === ARCHIVED_LIST_ID;
    const menuOpen = menuChatId === chat.id;
    const isActive = activeChatId === chat.id;

    return (
      <li
        key={chat.id}
        data-chat-id={chat.id}
        className="group relative list-none"
        onContextMenu={(event) => {
          event.preventDefault();
          setMenuChatId(chat.id);
          setConfirmDeleteId(null);
        }}
        onPointerDown={() => {
          longPressFired.current = false;
          longPressTimer.current = setTimeout(() => {
            longPressFired.current = true;
            setSheetChatId(chat.id);
          }, 500);
        }}
        onPointerUp={() => {
          if (longPressTimer.current) clearTimeout(longPressTimer.current);
        }}
        onPointerLeave={() => {
          if (longPressTimer.current) clearTimeout(longPressTimer.current);
        }}
        onPointerCancel={() => {
          if (longPressTimer.current) clearTimeout(longPressTimer.current);
        }}
      >
        <motion.div
          className="relative flex items-center"
          initial={{ opacity: 0, x: -6 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.14 }}
        >
          <button
            type="button"
            onClick={() => {
              if (longPressFired.current) {
                longPressFired.current = false;
                return;
              }
              selectChat(chat.id);
            }}
            aria-pressed={isActive}
            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl overflow-hidden text-left transition-colors focus:outline-none focus:ring-1 focus:ring-[#0F766E] ${
              isActive ? accentBg : hoverBg
            }`}
          >
            {/* Clean Contact Avatar */}
            <span
              className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full border ${
                isActive ? `${accentBorder} ${accentBg}` : `${borderColor} ${bgInput}`
              }`}
            >
              {chat.alias === "Private Notes" ? (
                <DocumentIcon width={20} height={20} className={accent} />
              ) : (
                <span className={`text-xs font-semibold ${isActive ? accent : textPrimary}`}>
                  {initials(chat.alias) || "U"}
                </span>
              )}
            </span>

            <span className="flex-1 min-w-0 flex flex-col">
              <span className="flex items-center justify-between gap-2">
                <span className={`flex min-w-0 items-center gap-1.5 truncate text-sm font-medium ${textPrimary}`}>
                  <span className="truncate">{chat.alias}</span>
                  {chat.favorite && (
                    <Star className={`h-3 w-3 shrink-0 ${accent} fill-current`} aria-label="Favourite" />
                  )}
                  {muted && (
                    <span title="Muted" aria-label="Muted" className={`flex-shrink-0 ${textMuted}`}>
                      <MuteChatIcon width={13} height={13} aria-hidden="true" />
                    </span>
                  )}
                </span>
                <time
                  dateTime={new Date(timestamp).toISOString()}
                  aria-label={`${chat.alias} last message time`}
                  className={`shrink-0 font-mono text-[10px] tabular-nums ${textMuted}`}
                >
                  {formatTime(timestamp)}
                </time>
              </span>

              <span className="mt-0.5 flex items-center justify-between gap-2 pr-5">
                <span className={`truncate text-xs ${textSecondary}`}>
                  {lastMessage?.outgoing ? `You: ${preview}` : preview}
                </span>
                {chat.unreadCount > 0 && (
                  <span
                    aria-label={`${chat.unreadCount} unread messages`}
                    className={`flex h-5 min-w-[20px] px-1 flex-shrink-0 items-center justify-center rounded-full font-mono text-[10px] font-semibold ${unreadBg}`}
                  >
                    {chat.unreadCount > 99 ? "99+" : chat.unreadCount}
                  </span>
                )}
              </span>
            </span>
          </button>

          {/* Borderless Hover Chevron Trigger */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setMenuChatId((prev) => (prev === chat.id ? null : chat.id));
              setConfirmDeleteId(null);
            }}
            aria-label={`Options for ${chat.alias}`}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            className={`absolute right-2 bottom-2 flex h-6 w-6 items-center justify-center rounded-full border-0 bg-transparent ${textSecondary} ${hoverBg} transition-opacity ${
              menuOpen ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus:opacity-100"
            }`}
          >
            <ChevronDown className="h-4 w-4" aria-hidden="true" />
          </button>
        </motion.div>

        {/* Hairline-bordered Dropdown Menu */}
        {menuOpen && (
          <div
            role="menu"
            aria-label={`${chat.alias} options`}
            className={`absolute right-2 top-11 z-50 w-48 rounded-xl border ${borderColor} ${bgMenu} py-1.5 shadow-xl`}
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => void toggleArchived(chat)}
              className={`flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs ${textPrimary} ${hoverBg} transition-colors`}
            >
              <Archive className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{archived ? "Unarchive" : "Archive"}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => void toggleMuted(chat)}
              className={`flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs ${textPrimary} ${hoverBg} transition-colors`}
            >
              {muted ? (
                <Bell className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <BellOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              )}
              <span>{muted ? "Unmute" : "Mute"}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                void clearChatMessages(chat.id).then(() => {
                  setMenuChatId(null);
                  showToast({
                    id: crypto.randomUUID(),
                    message: "Chat cleared",
                    type: "info",
                  });
                });
              }}
              className={`flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs ${textPrimary} ${hoverBg} transition-colors`}
            >
              <X className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Clear chat</span>
            </button>

            <div className={`my-1 h-px ${dividerColor}`} role="separator" />

            <button
              type="button"
              role="menuitem"
              onClick={() => void toggleBlocked(chat)}
              className={`flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs ${textPrimary} ${hoverBg} transition-colors`}
            >
              <Ban className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{chat.blocked ? "Unblock" : "Block"}</span>
            </button>

            {confirmDeleteId !== chat.id ? (
              <button
                type="button"
                role="menuitem"
                onClick={() => setConfirmDeleteId(chat.id)}
                className={`flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs text-red-500 ${hoverBg} transition-colors`}
              >
                <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Delete chat</span>
              </button>
            ) : (
              <div className="flex items-center justify-between gap-2 px-3 py-2">
                <span className="text-[11px] font-medium text-red-500">Delete?</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(null)}
                    className={`rounded px-1.5 py-0.5 text-[11px] ${textSecondary} ${hoverBg}`}
                  >
                    No
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void deleteChat(chat.id).then(() => {
                        setMenuChatId(null);
                        setConfirmDeleteId(null);
                      });
                    }}
                    className="rounded bg-red-500/15 px-1.5 py-0.5 text-[11px] font-medium text-red-500 hover:bg-red-500/25"
                  >
                    <Check className="h-3 w-3 inline mr-0.5" aria-hidden="true" />
                    Yes
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </li>
    );
  };

  return (
    <>
      <div
        ref={listRef}
        role="region"
        aria-label="Chat list"
        className={`flex flex-1 min-h-0 flex-col overflow-y-auto px-2.5 space-y-1 custom-scrollbar ${bgSidebar}`}
      >
        {/* Clean Search bar (no extra + buttons) */}
        <div className="shrink-0 px-1.5 pt-3 pb-1.5">
          <div
            className={`flex items-center gap-2.5 ${bgInput} border ${borderColor} rounded-full px-3.5 py-1.5 focus-within:border-[#0F766E] transition-colors`}
          >
            <SearchChatsIcon width={16} height={16} className={`${textSecondary} flex-shrink-0`} />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search or start new chat"
              aria-label="Search or start new chat"
              className={`bg-transparent ${textPrimary} text-sm outline-none border-none ring-0 focus:outline-none focus:ring-0 w-full placeholder:text-[#6B7280]`}
            />
          </div>
        </div>

        {/* Clean Chats heading (no extra + buttons) */}
        <div className={`flex shrink-0 items-center justify-between px-3 py-2 text-base font-semibold ${textPrimary}`}>
          <div className="flex min-w-0 items-center gap-2">
            <ChatBubbleIcon width={18} height={18} className={`shrink-0 ${accent}`} />
            <span className="truncate">Chats</span>
          </div>
        </div>

        {pinnedChats.length > 0 && <ul className="shrink-0">{pinnedChats.map(renderChat)}</ul>}

        {regularChats.length > 0 && <ul className="shrink-0">{regularChats.map(renderChat)}</ul>}

        {regularChats.length === 0 && pinnedChats.length === 0 && (
          <div className="flex flex-1 -translate-y-6 flex-col items-center justify-center gap-3 py-12">
            <MessageCircle className={`h-9 w-9 ${accent} opacity-70`} strokeWidth={1.6} aria-hidden="true" />
            <p className={`text-sm font-medium ${textMuted}`}>No conversations found</p>
          </div>
        )}

        {/* Archived toggle bar */}
        {archivedChats.length > 0 && (
          <div className={`shrink-0 border-t ${borderColor} pt-1`}>
            <button
              type="button"
              onClick={() => setArchivedExpanded((v) => !v)}
              aria-expanded={archivedExpanded}
              className={`flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-xs font-semibold ${textSecondary} ${hoverBg} transition-colors`}
            >
              <span className="flex items-center gap-2">
                <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Archived</span>
              </span>
              <span className="font-mono">{archivedChats.length}</span>
            </button>
            {archivedExpanded && <ul className="mt-1">{archivedChats.map(renderChat)}</ul>}
          </div>
        )}
      </div>

      {/* Mobile Long-Press Sheet */}
      {sheetChatId && (
        <div className="fixed inset-0 z-50 md:hidden" onClick={() => setSheetChatId(null)}>
          <div className="absolute inset-0 bg-black/50" />
          <div
            className={`absolute bottom-0 left-0 right-0 rounded-t-2xl border-t ${borderColor} ${bgMenu} p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-current opacity-20" />
            {(() => {
              const chat = [...activeChats, ...archivedChats].find((c) => c.id === sheetChatId);
              if (!chat) return null;
              return (
                <>
                  <div className="mb-3">
                    <div className={`text-sm font-medium ${textPrimary}`}>{chat.alias}</div>
                  </div>
                  <div className="flex flex-col gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        void toggleArchived(chat);
                        setSheetChatId(null);
                      }}
                      className={`rounded-lg px-3 py-2 text-left text-sm ${textPrimary} ${hoverBg}`}
                    >
                      {chat.listId === ARCHIVED_LIST_ID ? "Unarchive" : "Archive"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void toggleMuted(chat);
                        setSheetChatId(null);
                      }}
                      className={`rounded-lg px-3 py-2 text-left text-sm ${textPrimary} ${hoverBg}`}
                    >
                      {isMuted(chat) ? "Unmute" : "Mute"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void clearChatMessages(chat.id);
                        setSheetChatId(null);
                      }}
                      className={`rounded-lg px-3 py-2 text-left text-sm ${textPrimary} ${hoverBg}`}
                    >
                      Clear chat
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void toggleBlocked(chat);
                        setSheetChatId(null);
                      }}
                      className={`rounded-lg px-3 py-2 text-left text-sm ${textPrimary} ${hoverBg}`}
                    >
                      {chat.blocked ? "Unblock" : "Block"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void deleteChat(chat.id);
                        setSheetChatId(null);
                      }}
                      className={`rounded-lg px-3 py-2 text-left text-sm text-red-500 ${hoverBg}`}
                    >
                      Delete chat
                    </button>
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      )}
    </>
  );
}
