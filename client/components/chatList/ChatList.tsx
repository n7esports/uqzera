"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  useChatStore,
  type ChatState,
  type ChatSummary,
} from "../../store/useChatStore";
import { MuteChatIcon } from "../icons/outline/MuteChatIcon";
import { SearchChatsIcon } from "../icons/outline/SearchChatsIcon";
import { ChatBubbleIcon } from "../icons/outline/ChatBubbleIcon";
import { MessageCircle, X } from "lucide-react";
import ContextMenu from "../ui/ContextMenu";
import { DocumentIcon } from "../icons/outline/DocumentIcon";
import { DeleteForMeIcon } from "../icons/outline/DeleteForMeIcon";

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
  const [menuChatId, setMenuChatId] = useState<string | null>(null);
  const [sheetChatId, setSheetChatId] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressFired = useRef(false);

  useEffect(() => {
    if (!menuChatId && !sheetChatId) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMenuChatId(null);
        setSheetChatId(null);
      }
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [menuChatId, sheetChatId]);

  const { activeChats, archivedChats, pinnedChats, regularChats, pinnedCount } = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    const matchesSearch = (chat: ChatSummary) =>
      !needle ||
      chat.alias.toLowerCase().includes(needle) ||
      chat.recipientPubKey.toLowerCase().includes(needle);

    const allUnarchived = chats.filter(
      (chat) => chat.listId !== ARCHIVED_LIST_ID && chat.id !== "private-notes",
    );
    const totalPinned = allUnarchived.filter((chat) => chat.pinned).length;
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
      pinnedCount: totalPinned,
    };
  }, [chats, searchQuery]);

  useEffect(() => {
    const closeMenuOutsideList = (event: MouseEvent) => {
      if (!listRef.current?.contains(event.target as Node)) setMenuChatId(null);
    };
    document.addEventListener("click", closeMenuOutsideList);
    return () => document.removeEventListener("click", closeMenuOutsideList);
  }, []);

  const selectChat = (chatId: string) => {
    setActiveChat(chatId);
    onOpenChat?.();
    setMenuChatId(null);
  };

  const togglePinned = async (chat: ChatSummary) => {
    if (!chat.pinned && chats.filter((entry) => entry.listId !== ARCHIVED_LIST_ID && entry.pinned).length >= MAX_PINNED_CHATS) {
      setMenuChatId(null);
      return;
    }
    await updateChat(chat.id, { pinned: !chat.pinned });
    setMenuChatId(null);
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

    return (
      <li
        key={chat.id}
        data-chat-id={chat.id}
        className="relative list-none"
        onContextMenu={(event) => {
          event.preventDefault();
          setMenuChatId(chat.id);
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
        <ContextMenu
          items={[
            { label: chat.pinned ? "Unpin chat" : "Pin chat", onClick: () => void togglePinned(chat) },
            { label: chat.mutedForever ? "Unmute" : "Mute", onClick: () => void toggleMuted(chat) },
            { label: chat.listId === ARCHIVED_LIST_ID ? "Unarchive" : "Archive", onClick: () => void toggleArchived(chat) },
            {
              label: "Delete chat",
              onClick: () => {
                if (window.confirm(`Delete the chat with ${chat.alias}?`)) void deleteChat(chat.id);
              },
            },
          ]}
        >
          <motion.div
            className="flex items-center pr-1"
            initial={{ opacity: 0, x: -8 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.16 }}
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
              aria-pressed={activeChatId === chat.id}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl overflow-hidden text-left transition-colors focus:outline-none focus:ring-1 focus:ring-[#10B981] ${
                activeChatId === chat.id ? "bg-[#10B981]/10" : "hover:bg-white/[0.04]"
              }`}
            >
              <span className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#121824] border border-white/[0.08]">
                {chat.alias === "Private Notes" ? (
                  <DocumentIcon width={20} height={20} className="text-[#10B981]" />
                ) : (
                  <span
                    className={`text-sm font-semibold ${
                      activeChatId === chat.id ? "text-[#10B981]" : "text-[#F3F4F6]"
                    }`}
                  >
                    {initials(chat.alias)}
                  </span>
                )}
              </span>
              <span className="flex-1 min-w-0 flex flex-col">
                <span className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-1.5 truncate text-sm font-medium text-[#F3F4F6]">
                    <span className="truncate">{chat.alias}</span>
                    {chat.pinned && (
                      <svg
                        width="13"
                        height="13"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.25"
                        className="text-[#9CA3AF] flex-shrink-0"
                        aria-hidden="true"
                      >
                        <path d="M12 17v5" />
                        <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" />
                      </svg>
                    )}
                    {muted && (
                      <span title="Muted" aria-label="Muted" className="flex-shrink-0 text-[#6B7280]">
                        <MuteChatIcon width={13} height={13} aria-hidden="true" />
                      </span>
                    )}
                  </span>
                  <time
                    dateTime={new Date(timestamp).toISOString()}
                    aria-label={`${chat.alias} last message time`}
                    className="shrink-0 font-mono text-[10px] tabular-nums text-[#6B7280]"
                  >
                    {formatTime(timestamp)}
                  </time>
                </span>
                <span className="mt-0.5 flex items-center justify-between gap-2">
                  <span className="truncate text-xs text-[#9CA3AF]">
                    {lastMessage?.outgoing ? `You: ${preview}` : preview}
                  </span>
                  {chat.unreadCount > 0 && (
                    <span
                      aria-label={`${chat.unreadCount} unread messages`}
                      className="flex h-5 min-w-[20px] px-1 flex-shrink-0 items-center justify-center rounded-full bg-[#10B981] font-mono text-[10px] font-semibold text-[#080C14]"
                    >
                      {chat.unreadCount > 99 ? "99+" : chat.unreadCount}
                    </span>
                  )}
                </span>
              </span>
            </button>
          </motion.div>
        </ContextMenu>
        {menuOpen && (
          <div
            role="group"
            aria-label={`${chat.alias} options`}
            className="absolute right-2 top-10 z-50 w-48 rounded-xl border border-white/[0.08] bg-[#121824] py-1 shadow-xl"
          >
            {!archived && (
              <button
                type="button"
                disabled={!chat.pinned && pinnedCount >= MAX_PINNED_CHATS}
                onClick={() => void togglePinned(chat)}
                className="flex w-full items-center px-3 py-2 text-left text-xs text-[#F3F4F6] hover:bg-white/[0.06] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {chat.pinned
                  ? "Unpin chat"
                  : pinnedCount >= MAX_PINNED_CHATS
                    ? "Pin limit reached (3)"
                    : "Pin chat"}
              </button>
            )}
            <button
              type="button"
              onClick={() => void toggleArchived(chat)}
              className="flex w-full items-center px-3 py-2 text-left text-xs text-[#F3F4F6] hover:bg-white/[0.06]"
            >
              {archived ? "Unarchive chat" : "Archive chat"}
            </button>
            <button
              type="button"
              onClick={() => void toggleMuted(chat)}
              className="flex w-full items-center px-3 py-2 text-left text-xs text-[#F3F4F6] hover:bg-white/[0.06]"
            >
              {muted ? "Unmute chat" : "Mute chat"}
            </button>
            <button
              type="button"
              onClick={() => {
                void clearChatMessages(chat.id).then(() => setMenuChatId(null));
              }}
              className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-[#F3F4F6] hover:bg-white/[0.06]"
            >
              <X width={14} height={14} aria-hidden="true" /> Clear chat
            </button>
            <button
              type="button"
              onClick={() => {
                if (!window.confirm(`Delete the chat with ${chat.alias}? This cannot be undone.`)) return;
                void deleteChat(chat.id).then(() => setMenuChatId(null));
              }}
              className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-red-400 hover:bg-white/[0.06]"
            >
              <DeleteForMeIcon width={14} height={14} aria-hidden="true" /> Delete chat
            </button>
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
        className="flex flex-1 min-h-0 flex-col overflow-y-auto px-2.5 space-y-1 custom-scrollbar bg-[#0A0D14]"
      >
        {/* Search bar */}
        <div className="shrink-0 px-2 pt-3 pb-1.5">
          <div className="flex items-center gap-2.5 bg-[#121824] border border-white/[0.08] rounded-full px-3.5 py-1.5 focus-within:border-[#10B981] focus-within:ring-1 focus-within:ring-[#10B981]/20 transition-colors">
            <SearchChatsIcon width={16} height={16} className="text-[#9CA3AF] flex-shrink-0" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search or start new chat"
              aria-label="Search or start new chat"
              className="bg-transparent text-[#F3F4F6] text-sm outline-none border-none ring-0 focus:outline-none focus:ring-0 w-full placeholder:text-[#6B7280]"
            />
          </div>
        </div>

        {/* Chats heading */}
        <div className="flex shrink-0 items-center justify-between px-3 py-2 text-base font-semibold text-[#F3F4F6]">
          <div className="flex min-w-0 items-center gap-2">
            <ChatBubbleIcon width={18} height={18} className="shrink-0 text-[#10B981]" />
            <span className="truncate">Chats</span>
          </div>
        </div>

        <ul className="shrink-0">{pinnedChats.map(renderChat)}</ul>

        {regularChats.length > 0 && <ul className="shrink-0">{regularChats.map(renderChat)}</ul>}

        {regularChats.length === 0 && pinnedChats.length === 0 && (
          <div className="flex flex-1 -translate-y-6 flex-col items-center justify-center gap-3 py-12">
            <MessageCircle className="h-9 w-9 text-[#10B981]/70" strokeWidth={1.6} aria-hidden="true" />
            <p className="text-sm font-medium text-[#6B7280]">No conversations found</p>
          </div>
        )}

        {archivedChats.length > 0 && (
          <details className="group shrink-0 border-t border-white/[0.08]">
            <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-3 text-xs font-semibold text-[#9CA3AF] hover:bg-white/[0.04]">
              <span>Archived</span>
              <span className="font-mono">{archivedChats.length}</span>
            </summary>
            <ul>{archivedChats.map(renderChat)}</ul>
          </details>
        )}
      </div>

      {sheetChatId && (
        <div className="fixed inset-0 z-50 md:hidden" onClick={() => setSheetChatId(null)}>
          <div className="absolute inset-0 bg-black/50" />
          <div
            className="absolute bottom-0 left-0 right-0 rounded-t-2xl border-t border-white/[0.08] bg-[#121824] p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/20" />
            {(() => {
              const chat = activeChats.find((c) => c.id === sheetChatId);
              if (!chat) return null;
              return (
                <>
                  <div className="mb-3">
                    <div className="text-sm font-medium text-[#F3F4F6]">{chat.alias}</div>
                    <div className="font-mono text-xs text-[#9CA3AF]">{chat.id.slice(0, 10)}…</div>
                  </div>
                  <div className="flex flex-col gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        void togglePinned(chat);
                        setSheetChatId(null);
                      }}
                      className="rounded-lg px-3 py-2 text-left text-sm text-[#F3F4F6] hover:bg-white/[0.06]"
                    >
                      {chat.pinned ? "Unpin" : "Pin"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void toggleMuted(chat);
                        setSheetChatId(null);
                      }}
                      className="rounded-lg px-3 py-2 text-left text-sm text-[#F3F4F6] hover:bg-white/[0.06]"
                    >
                      {isMuted(chat) ? "Unmute" : "Mute"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void toggleArchived(chat);
                        setSheetChatId(null);
                      }}
                      className="rounded-lg px-3 py-2 text-left text-sm text-[#F3F4F6] hover:bg-white/[0.06]"
                    >
                      {chat.listId === ARCHIVED_LIST_ID ? "Unarchive" : "Archive"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (window.confirm("Delete chat?")) void deleteChat(chat.id);
                        setSheetChatId(null);
                      }}
                      className="rounded-lg px-3 py-2 text-left text-sm text-red-400 hover:bg-white/[0.06]"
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
