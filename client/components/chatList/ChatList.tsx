"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Archive,
  Ban,
  Bell,
  BellOff,
  Check,
  CheckCheck,
  CheckSquare,
  ChevronDown,
  Mail,
  MailOpen,
  MessageCircle,
  MoreHorizontal,
  Pin,
  PinOff,
  Star,
  Trash2,
  X,
} from "lucide-react";
import {
  isSandboxChat,
  useChatStore,
  type ChatMessage,
  type ChatState,
  type ChatSummary,
} from "../../store/useChatStore";
import { useSettingsStore } from "../../store/useSettingsStore";
import { MuteChatIcon } from "../icons/outline/MuteChatIcon";
import { SearchChatsIcon } from "../icons/outline/SearchChatsIcon";
import { ChatBubbleIcon } from "../icons/outline/ChatBubbleIcon";
import { DocumentIcon } from "../icons/outline/DocumentIcon";

const MAX_PINNED_CHATS = 10;
const ARCHIVED_LIST_ID = "archived";
const LONG_PRESS_MS = 420;
const SWIPE_REVEAL_WIDTH = 144;
const SWIPE_OPEN_THRESHOLD = 60;
const MOVE_THRESHOLD = 8;

type FilterChip = "all" | "unread" | "favourites" | "pinned";

const CHAT_LIST_ANIMATION_STYLES = `
@keyframes uqz-list-pop {
  0% { opacity: 0; transform: scale(0.94) translate3d(0, 4px, 0); }
  100% { opacity: 1; transform: scale(1) translate3d(0, 0, 0); }
}
@keyframes uqz-list-fade {
  0% { opacity: 0; }
  100% { opacity: 1; }
}
.uqz-list-pop {
  animation: uqz-list-pop 180ms cubic-bezier(0.22, 1, 0.36, 1) both;
}
.uqz-list-fade {
  animation: uqz-list-fade 160ms cubic-bezier(0.22, 1, 0.36, 1) both;
}
.uqz-swipe-track {
  transition: transform 220ms cubic-bezier(0.22, 1, 0.36, 1);
  will-change: transform;
}
.uqz-swipe-track-dragging {
  transition: none;
  will-change: transform;
}
@media (prefers-reduced-motion: reduce) {
  .uqz-list-pop,
  .uqz-list-fade,
  .uqz-swipe-track {
    animation: none !important;
    transition: none !important;
  }
}
`;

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
  const markAllAsRead = useChatStore((state: ChatState) => state.markAllAsRead);
  const clearChatMessages = useChatStore(
    (state: ChatState) => state.clearChatMessages,
  );
  const deleteChat = useChatStore((state: ChatState) => state.deleteChat);
  const showToast = useChatStore((state: ChatState) => state.showToast);
  const showSandboxChat = useSettingsStore((state) => state.showSandboxChat);

  const [activeFilter, setActiveFilter] = useState<FilterChip>("all");
  const [quickMenuOpen, setQuickMenuOpen] = useState(false);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedChatIds, setSelectedChatIds] = useState<string[]>([]);
  const [menuChatId, setMenuChatId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [sheetChatId, setSheetChatId] = useState<string | null>(null);
  const [sheetConfirmDelete, setSheetConfirmDelete] = useState(false);
  const [archivedExpanded, setArchivedExpanded] = useState(false);

  // Swipe-left state
  const [openSwipeChatId, setOpenSwipeChatId] = useState<string | null>(null);
  const [draggingChatId, setDraggingChatId] = useState<string | null>(null);
  const [dragOffsetX, setDragOffsetX] = useState(0);

  const listRef = useRef<HTMLDivElement>(null);
  const quickMenuRef = useRef<HTMLDivElement>(null);
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressFired = useRef(false);
  const swipeMovedRef = useRef(false);
  const pointerStateRef = useRef<{
    chatId: string;
    startX: number;
    startY: number;
    startOffset: number;
    pointerId: number;
    lockedAxis: "none" | "x" | "y";
    currentOffset: number;
  } | null>(null);

  const bgSidebar = "bg-[var(--sidebar)]";
  const bgSubtle = "bg-[var(--surface-subtle)]";
  const bgMenu = "bg-[var(--surface)]";
  const borderColor = "border-[var(--border)]";
  const dividerColor = "bg-[var(--border)]";
  const textPrimary = "text-[var(--text-primary)]";
  const textSecondary = "text-[var(--text-secondary)]";
  const textMuted = "text-[var(--text-muted)]";
  const accent = "text-[var(--accent)]";
  const accentBg = "bg-[var(--selected)]";
  const accentBorder = "border-[var(--bubble-out-border)]";
  const hoverBg = "hover:bg-[var(--hover)]";
  const unreadBg = "bg-[var(--accent)] text-[var(--on-accent)]";

  useEffect(() => {
    if (!menuChatId && !sheetChatId && !quickMenuOpen) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMenuChatId(null);
        setConfirmDeleteId(null);
        setSheetChatId(null);
        setSheetConfirmDelete(false);
        setQuickMenuOpen(false);
      }
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [menuChatId, sheetChatId, quickMenuOpen]);

  useEffect(() => {
    const closeMenusOutside = (event: MouseEvent) => {
      if (!listRef.current?.contains(event.target as Node)) {
        setMenuChatId(null);
        setConfirmDeleteId(null);
        setOpenSwipeChatId(null);
      }
      if (
        quickMenuRef.current &&
        !quickMenuRef.current.contains(event.target as Node)
      ) {
        setQuickMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", closeMenusOutside);
    return () => document.removeEventListener("mousedown", closeMenusOutside);
  }, []);

  useEffect(() => {
    return () => {
      if (longPressTimer.current) clearTimeout(longPressTimer.current);
    };
  }, []);

  const totalPinnedCount = useMemo(
    () =>
      chats.filter(
        (chat) =>
          chat.listId !== ARCHIVED_LIST_ID &&
          chat.id !== "private-notes" &&
          chat.pinned,
      ).length,
    [chats],
  );

  const unreadChatsCount = useMemo(
    () =>
      chats.filter(
        (chat) =>
          chat.listId !== ARCHIVED_LIST_ID &&
          chat.id !== "private-notes" &&
          chat.unreadCount > 0,
      ).length,
    [chats],
  );

  const { archivedChats, pinnedChats, regularChats } = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    const matchesSearch = (chat: ChatSummary) =>
      !needle ||
      chat.alias.toLowerCase().includes(needle) ||
      chat.recipientPubKey.toLowerCase().includes(needle);

    const matchesFilter = (chat: ChatSummary) => {
      if (activeFilter === "unread") return chat.unreadCount > 0;
      if (activeFilter === "favourites") return Boolean(chat.favorite);
      if (activeFilter === "pinned") return Boolean(chat.pinned);
      return true;
    };

    const allUnarchived = chats.filter(
      (chat) =>
        chat.listId !== ARCHIVED_LIST_ID &&
        chat.id !== "private-notes" &&
        (showSandboxChat || !isSandboxChat(chat)),
    );
    const active = allUnarchived
      .filter((chat) => matchesSearch(chat) && matchesFilter(chat))
      .sort((left, right) => right.updatedAt - left.updatedAt);
    const pinned = active.filter((chat) => chat.pinned);
    const displayedPinned = pinned.slice(0, MAX_PINNED_CHATS);
    const pinnedIds = new Set(displayedPinned.map((chat) => chat.id));
    return {
      archivedChats: chats
        .filter((chat) => chat.listId === ARCHIVED_LIST_ID && matchesSearch(chat))
        .sort((left, right) => right.updatedAt - left.updatedAt),
      pinnedChats: displayedPinned,
      regularChats: active.filter((chat) => !pinnedIds.has(chat.id)),
    };
  }, [chats, searchQuery, activeFilter, showSandboxChat]);

  const selectChat = (chatId: string) => {
    if (selectMode) {
      setSelectedChatIds((prev) =>
        prev.includes(chatId)
          ? prev.filter((id) => id !== chatId)
          : [...prev, chatId],
      );
      return;
    }
    setActiveChat(chatId);
    onOpenChat?.();
    setMenuChatId(null);
    setConfirmDeleteId(null);
    setOpenSwipeChatId(null);
  };

  const togglePinned = async (chat: ChatSummary) => {
    if (!chat.pinned && totalPinnedCount >= MAX_PINNED_CHATS) {
      showToast({
        id: crypto.randomUUID(),
        message: `You can pin up to ${MAX_PINNED_CHATS} chats`,
        type: "info",
      });
      setOpenSwipeChatId(null);
      setMenuChatId(null);
      return;
    }
    await updateChat(chat.id, { pinned: !chat.pinned });
    setOpenSwipeChatId(null);
    setMenuChatId(null);
  };

  const toggleArchived = async (chat: ChatSummary) => {
    await updateChat(
      chat.id,
      chat.listId === ARCHIVED_LIST_ID
        ? { listId: undefined }
        : { listId: ARCHIVED_LIST_ID, pinned: false },
    );
    setOpenSwipeChatId(null);
    setMenuChatId(null);
  };

  const toggleFavorite = async (chat: ChatSummary) => {
    await updateChat(chat.id, { favorite: !chat.favorite });
    setMenuChatId(null);
  };

  const toggleUnread = async (chat: ChatSummary) => {
    await updateChat(chat.id, { unreadCount: chat.unreadCount > 0 ? 0 : 1 });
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

  const clearLongPress = () => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  };

  const handleBulkArchive = async () => {
    const ids = [...selectedChatIds];
    setSelectedChatIds([]);
    setSelectMode(false);
    for (const id of ids) {
      await updateChat(id, { listId: ARCHIVED_LIST_ID, pinned: false });
    }
    showToast({
      id: crypto.randomUUID(),
      message: `${ids.length} ${ids.length === 1 ? "chat" : "chats"} archived`,
      type: "info",
    });
  };

  const handleBulkMarkRead = async () => {
    const ids = [...selectedChatIds];
    setSelectedChatIds([]);
    setSelectMode(false);
    for (const id of ids) {
      await updateChat(id, { unreadCount: 0 });
    }
    showToast({
      id: crypto.randomUUID(),
      message: "Selected chats marked as read",
      type: "info",
    });
  };

  const handleBulkDelete = async () => {
    const ids = [...selectedChatIds];
    setSelectedChatIds([]);
    setSelectMode(false);
    for (const id of ids) {
      await deleteChat(id);
    }
    showToast({
      id: crypto.randomUUID(),
      message: `${ids.length} ${ids.length === 1 ? "chat" : "chats"} deleted`,
      type: "info",
    });
  };

  const renderChat = (chat: ChatSummary) => {
    const messages = (messagesMap[chat.id] ?? []) as ChatMessage[];
    const lastMessage = messages[messages.length - 1];
    const timestamp = lastMessage?.timestamp ?? chat.updatedAt;
    const preview =
      lastMessage?.content ||
      (lastMessage?.type === "attachment"
        ? lastMessage.attachment?.name || "Attachment"
        : chat.kind === "notes"
          ? "Private Notes"
          : "No messages yet");
    const muted = isMuted(chat);
    const archived = chat.listId === ARCHIVED_LIST_ID;
    const menuOpen = menuChatId === chat.id;
    const isActive = activeChatId === chat.id;
    const sandbox = isSandboxChat(chat);
    const isChecked = selectedChatIds.includes(chat.id);

    const isDraggingThis = draggingChatId === chat.id;
    const translateX = isDraggingThis
      ? dragOffsetX
      : openSwipeChatId === chat.id
        ? -SWIPE_REVEAL_WIDTH
        : 0;
    const swipeRevealed = translateX < -10;

    return (
      <li
        key={chat.id}
        data-chat-id={chat.id}
        className="group relative list-none"
        onContextMenu={(event) => {
          event.preventDefault();
          clearLongPress();
          setMenuChatId(chat.id);
          setConfirmDeleteId(null);
          setOpenSwipeChatId(null);
        }}
      >
        {/* Swipeable row wrapper (overflow-hidden only clips the swipe tray, not the dropdown menu) */}
        <div className="relative overflow-hidden rounded-xl">
          {/* Revealed Right-Side Action Pills (Pin & Archive) */}
          {!selectMode && (
            <div
              aria-hidden={!swipeRevealed}
              className={`absolute inset-y-0 right-0 flex items-center gap-1 pr-1 transition-opacity duration-150 ${
                swipeRevealed ? "opacity-100" : "opacity-0 pointer-events-none"
              }`}
            >
              <button
                type="button"
                tabIndex={openSwipeChatId === chat.id ? 0 : -1}
                onClick={(e) => {
                  e.stopPropagation();
                  void togglePinned(chat);
                }}
                aria-label={`${chat.pinned ? "Unpin" : "Pin"} ${chat.alias}`}
                className="flex h-[calc(100%-8px)] w-[66px] flex-col items-center justify-center gap-0.5 rounded-xl border border-[var(--bubble-out-border)] bg-[var(--selected)] text-[var(--accent)] hover:opacity-90 transition-opacity"
              >
                {chat.pinned ? (
                  <PinOff className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Pin className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span className="text-[10px] font-medium">
                  {chat.pinned ? "Unpin" : "Pin"}
                </span>
              </button>
              <button
                type="button"
                tabIndex={openSwipeChatId === chat.id ? 0 : -1}
                onClick={(e) => {
                  e.stopPropagation();
                  void toggleArchived(chat);
                }}
                aria-label={`${archived ? "Unarchive" : "Archive"} ${chat.alias}`}
                className="flex h-[calc(100%-8px)] w-[68px] flex-col items-center justify-center gap-0.5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-subtle)] text-[var(--text-primary)] hover:bg-[var(--hover)] transition-colors"
              >
                <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="text-[10px] font-medium">
                  {archived ? "Restore" : "Archive"}
                </span>
              </button>
            </div>
          )}

          {/* Sliding foreground row (GPU transform-only) */}
          <div
            className={`relative flex items-center bg-[var(--sidebar)] touch-pan-y ${
              isDraggingThis ? "uqz-swipe-track-dragging" : "uqz-swipe-track"
            }`}
            style={{ transform: `translate3d(${translateX}px, 0, 0)` }}
            onPointerDown={(event) => {
              if (selectMode || event.button === 2) return;
              // Ignore pointer start on the hover chevron button
              if ((event.target as HTMLElement).closest("[data-row-menu-trigger='true']")) {
                return;
              }
              longPressFired.current = false;
              swipeMovedRef.current = false;

              if (openSwipeChatId && openSwipeChatId !== chat.id) {
                setOpenSwipeChatId(null);
              }

              const startOffset = openSwipeChatId === chat.id ? -SWIPE_REVEAL_WIDTH : 0;
              pointerStateRef.current = {
                chatId: chat.id,
                startX: event.clientX,
                startY: event.clientY,
                startOffset,
                pointerId: event.pointerId,
                lockedAxis: "none",
                currentOffset: startOffset,
              };

              longPressTimer.current = setTimeout(() => {
                longPressFired.current = true;
                pointerStateRef.current = null;
                setDraggingChatId(null);
                setOpenSwipeChatId(null);
                setSheetConfirmDelete(false);
                setSheetChatId(chat.id);
              }, LONG_PRESS_MS);
            }}
            onPointerMove={(event) => {
              const st = pointerStateRef.current;
              if (!st || st.chatId !== chat.id) return;

              const dx = event.clientX - st.startX;
              const dy = event.clientY - st.startY;

              if (Math.abs(dx) > MOVE_THRESHOLD || Math.abs(dy) > MOVE_THRESHOLD) {
                clearLongPress();
              }

              if (st.lockedAxis === "none") {
                if (Math.abs(dx) > MOVE_THRESHOLD && Math.abs(dx) > Math.abs(dy)) {
                  st.lockedAxis = "x";
                  swipeMovedRef.current = true;
                  setDraggingChatId(chat.id);
                } else if (Math.abs(dy) > MOVE_THRESHOLD) {
                  st.lockedAxis = "y";
                  pointerStateRef.current = null;
                  return;
                }
              }

              if (st.lockedAxis === "x") {
                let nextOffset = st.startOffset + dx;
                if (nextOffset > 0) {
                  nextOffset = 0;
                } else if (nextOffset < -SWIPE_REVEAL_WIDTH) {
                  const overflow = -SWIPE_REVEAL_WIDTH - nextOffset;
                  nextOffset = -SWIPE_REVEAL_WIDTH - Math.min(20, overflow * 0.25);
                }
                st.currentOffset = nextOffset;
                setDragOffsetX(nextOffset);
              }
            }}
            onPointerUp={() => {
              clearLongPress();
              const st = pointerStateRef.current;
              pointerStateRef.current = null;
              if (st && st.chatId === chat.id && st.lockedAxis === "x") {
                setDraggingChatId(null);
                if (st.currentOffset <= -SWIPE_OPEN_THRESHOLD) {
                  setOpenSwipeChatId(chat.id);
                } else {
                  setOpenSwipeChatId(null);
                }
              }
            }}
            onPointerCancel={() => {
              clearLongPress();
              pointerStateRef.current = null;
              setDraggingChatId(null);
            }}
            onPointerLeave={() => {
              if (!pointerStateRef.current || pointerStateRef.current.lockedAxis !== "x") {
                clearLongPress();
              }
            }}
          >
            <button
              type="button"
              onClick={() => {
                if (longPressFired.current) {
                  longPressFired.current = false;
                  return;
                }
                if (swipeMovedRef.current) {
                  swipeMovedRef.current = false;
                  return;
                }
                if (openSwipeChatId === chat.id) {
                  setOpenSwipeChatId(null);
                  return;
                }
                selectChat(chat.id);
              }}
              aria-pressed={selectMode ? isChecked : isActive}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-r-xl border-l-2 overflow-hidden text-left transition-colors focus:outline-none focus:ring-1 focus:ring-[var(--accent)] ${
                isActive && !selectMode
                  ? `border-l-[#10B981] ${accentBg}`
                  : `border-l-transparent ${hoverBg}`
              }`}
            >
              {selectMode && (
                <span
                  aria-hidden="true"
                  className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
                    isChecked
                      ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                      : "border-[var(--border-strong)] bg-[var(--surface)]"
                  }`}
                >
                  {isChecked && <Check className="h-3 w-3" strokeWidth={2.5} />}
                </span>
              )}

              {/* Clean Contact Avatar */}
              <span
                className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full border ${
                  isActive ? `${accentBorder} ${accentBg}` : `${borderColor} ${bgSubtle}`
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
                    {sandbox && (
                      <span className="inline-flex shrink-0 items-center rounded-full border border-[var(--bubble-out-border)] bg-[var(--selected)] px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wide text-[var(--accent)]">
                        Demo
                      </span>
                    )}
                    {chat.pinned && (
                      <Pin className={`h-3 w-3 shrink-0 ${textSecondary}`} aria-label="Pinned" />
                    )}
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
                    {chat.draftText?.trim() ? (
                      <>
                        <span className="font-semibold text-[#10B981] mr-1">Draft:</span>
                        {chat.draftText.trim()}
                      </>
                    ) : lastMessage?.outgoing ? (
                      `You: ${preview}`
                    ) : (
                      preview
                    )}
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

            {/* Borderless Desktop Hover Chevron Trigger */}
            {!selectMode && (
              <button
                type="button"
                data-row-menu-trigger="true"
                onClick={(e) => {
                  e.stopPropagation();
                  setOpenSwipeChatId(null);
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
            )}
          </div>
        </div>

        {/* Hairline-bordered Desktop Dropdown Menu */}
        {menuOpen && (
          <div
            role="menu"
            data-menu-surface="true"
            aria-label={`${chat.alias} options`}
            className={`uqz-list-pop absolute right-2 top-11 z-50 w-52 rounded-xl border ${borderColor} ${bgMenu} py-1.5 shadow-[var(--shadow-menu)] ${textPrimary}`}
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => void toggleUnread(chat)}
              className={`flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs ${textPrimary} ${hoverBg} transition-colors`}
            >
              {chat.unreadCount > 0 ? (
                <MailOpen className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <Mail className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              )}
              <span>{chat.unreadCount > 0 ? "Mark as read" : "Mark as unread"}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => void togglePinned(chat)}
              className={`flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs ${textPrimary} ${hoverBg} transition-colors`}
            >
              {chat.pinned ? (
                <PinOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <Pin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              )}
              <span>{chat.pinned ? "Unpin" : "Pin"}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => void toggleFavorite(chat)}
              className={`flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs ${textPrimary} ${hoverBg} transition-colors`}
            >
              <Star
                className={`h-3.5 w-3.5 shrink-0 ${chat.favorite ? "text-[var(--accent)] fill-current" : ""}`}
                aria-hidden="true"
              />
              <span>{chat.favorite ? "Remove from Favourites" : "Add to Favourites"}</span>
            </button>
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
                className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs text-[var(--danger)] hover:bg-[var(--danger-bg)] transition-colors"
              >
                <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Delete chat</span>
              </button>
            ) : (
              <div className="flex items-center justify-between gap-2 px-3 py-2">
                <span className="text-[11px] font-medium text-[var(--danger)]">Delete?</span>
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
      </li>
    );
  };

  const sheetChat = useMemo(
    () => (sheetChatId ? chats.find((c) => c.id === sheetChatId) ?? null : null),
    [chats, sheetChatId],
  );
  const sheetMessages = useMemo(
    () => (sheetChat ? ((messagesMap[sheetChat.id] ?? []) as ChatMessage[]).slice(-3) : []),
    [sheetChat, messagesMap],
  );

  const filterChips: { id: FilterChip; label: string; count?: number }[] = [
    { id: "all", label: "All" },
    { id: "unread", label: "Unread", count: unreadChatsCount },
    { id: "favourites", label: "Favourites" },
    { id: "pinned", label: "Pinned" },
  ];

  return (
    <>
      <style>{CHAT_LIST_ANIMATION_STYLES}</style>

      <div
        ref={listRef}
        role="region"
        aria-label="Chat list"
        className={`flex flex-1 min-h-0 flex-col overflow-y-auto px-2.5 space-y-1 custom-scrollbar ${bgSidebar}`}
      >
        {/* Clean Search bar */}
        <div className="shrink-0 px-1.5 pt-3 pb-1">
          <div
            className="flex items-center gap-2.5 bg-[var(--surface)] border border-[var(--border-strong)] rounded-full px-3.5 py-1.5 focus-within:border-[var(--accent)] transition-colors"
          >
            <SearchChatsIcon width={16} height={16} className={`${textSecondary} flex-shrink-0`} />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search or start new chat"
              aria-label="Search or start new chat"
              className={`bg-transparent ${textPrimary} text-sm outline-none border-none ring-0 focus:outline-none focus:ring-0 w-full placeholder:text-[var(--text-secondary)]`}
            />
          </div>
        </div>

        {/* Chats Heading + Borderless ... Quick Menu */}
        <div className={`flex shrink-0 items-center justify-between px-2.5 py-1.5 text-base font-semibold ${textPrimary}`}>
          <div className="flex min-w-0 items-center gap-2">
            <ChatBubbleIcon width={18} height={18} className={`shrink-0 ${accent}`} />
            <span className="truncate">Chats</span>
          </div>

          <div className="relative" ref={quickMenuRef}>
            <button
              type="button"
              onClick={() => setQuickMenuOpen((prev) => !prev)}
              aria-label="Chats quick menu"
              aria-haspopup="menu"
              aria-expanded={quickMenuOpen}
              className={`flex h-7 w-7 items-center justify-center rounded-full border-0 bg-transparent ${textSecondary} ${hoverBg} transition-colors`}
            >
              <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
            </button>

            {quickMenuOpen && (
              <div
                role="menu"
                data-menu-surface="true"
                aria-label="Chats quick actions"
                className={`uqz-list-pop absolute right-0 top-full mt-1 z-50 w-44 rounded-xl border ${borderColor} ${bgMenu} py-1.5 shadow-[var(--shadow-menu)] ${textPrimary}`}
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setQuickMenuOpen(false);
                    setSelectMode((prev) => {
                      if (prev) setSelectedChatIds([]);
                      return !prev;
                    });
                  }}
                  className={`flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs font-normal ${textPrimary} ${hoverBg} transition-colors`}
                >
                  <CheckSquare className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{selectMode ? "Done selecting" : "Select chats"}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setQuickMenuOpen(false);
                    void markAllAsRead().then(() => {
                      showToast({
                        id: crypto.randomUUID(),
                        message: "All chats marked as read",
                        type: "info",
                      });
                    });
                  }}
                  className={`flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs font-normal ${textPrimary} ${hoverBg} transition-colors`}
                >
                  <CheckCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Mark all read</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Horizontal Filter Chips */}
        <div
          role="tablist"
          aria-label="Filter conversations"
          className="flex shrink-0 items-center gap-1.5 overflow-x-auto px-1.5 pb-1.5 custom-scrollbar"
        >
          {filterChips.map((chip) => {
            const active = activeFilter === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveFilter(chip.id)}
                className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] transition-colors ${
                  active
                    ? "border-[var(--bubble-out-border)] bg-[var(--selected)] font-semibold text-[var(--accent)]"
                    : "border-[var(--border)] bg-[var(--surface-subtle)] font-medium text-[var(--text-secondary)] hover:bg-[var(--hover)] hover:text-[var(--text-primary)]"
                }`}
              >
                <span>{chip.label}</span>
                {chip.count !== undefined && chip.count > 0 && (
                  <span className="font-mono text-[10px] opacity-85">
                    {chip.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Multi-select Bulk Actions Bar */}
        {selectMode && (
          <div className={`uqz-list-pop shrink-0 flex items-center justify-between gap-2 rounded-xl border ${borderColor} ${bgSubtle} px-2.5 py-1.5 mb-1`}>
            <span className={`text-[11px] font-medium ${textPrimary}`}>
              {selectedChatIds.length} selected
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={selectedChatIds.length === 0}
                onClick={() => void handleBulkMarkRead()}
                className={`rounded-md px-2 py-1 text-[11px] ${textSecondary} ${hoverBg} disabled:opacity-40 transition-colors`}
              >
                Read
              </button>
              <button
                type="button"
                disabled={selectedChatIds.length === 0}
                onClick={() => void handleBulkArchive()}
                className={`rounded-md px-2 py-1 text-[11px] ${textSecondary} ${hoverBg} disabled:opacity-40 transition-colors`}
              >
                Archive
              </button>
              <button
                type="button"
                disabled={selectedChatIds.length === 0}
                onClick={() => void handleBulkDelete()}
                className="rounded-md px-2 py-1 text-[11px] text-[var(--danger)] hover:bg-[var(--danger-bg)] disabled:opacity-40 transition-colors"
              >
                Delete
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectMode(false);
                  setSelectedChatIds([]);
                }}
                aria-label="Cancel selection"
                className={`flex h-6 w-6 items-center justify-center rounded-md ${textSecondary} ${hoverBg}`}
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        {pinnedChats.length > 0 && <ul className="shrink-0 space-y-0.5">{pinnedChats.map(renderChat)}</ul>}

        {regularChats.length > 0 && <ul className="shrink-0 space-y-0.5">{regularChats.map(renderChat)}</ul>}

        {regularChats.length === 0 && pinnedChats.length === 0 && (
          <div className="flex flex-1 -translate-y-4 flex-col items-center justify-center gap-2.5 py-12">
            <MessageCircle className={`h-8 w-8 ${accent} opacity-70`} strokeWidth={1.6} aria-hidden="true" />
            <p className={`text-sm font-medium ${textSecondary}`}>
              {activeFilter === "all" ? "No conversations found" : `No ${activeFilter} conversations`}
            </p>
            {activeFilter !== "all" && (
              <button
                type="button"
                onClick={() => setActiveFilter("all")}
                className="rounded-full border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-1 text-xs font-medium text-[var(--accent)] hover:bg-[var(--hover)] transition-colors"
              >
                Show all chats
              </button>
            )}
          </div>
        )}

        {/* Archived toggle bar */}
        {archivedChats.length > 0 && activeFilter === "all" && (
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
            {archivedExpanded && <ul className="mt-1 space-y-0.5">{archivedChats.map(renderChat)}</ul>}
          </div>
        )}
      </div>

      {/* Long-Press Blurred Chat Preview Card + Compact Action Sheet */}
      {sheetChat && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Preview and actions for ${sheetChat.alias}`}
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          onClick={() => {
            setSheetChatId(null);
            setSheetConfirmDelete(false);
          }}
        >
          <div className="uqz-list-fade absolute inset-0 bg-[var(--overlay-scrim)] backdrop-blur-md" />

          <div
            className="uqz-list-pop relative z-10 flex w-full max-w-sm flex-col gap-2.5"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Compact Latest Messages Preview Card */}
            <button
              type="button"
              data-menu-surface="true"
              onClick={() => {
                const targetId = sheetChat.id;
                setSheetChatId(null);
                setSheetConfirmDelete(false);
                selectChat(targetId);
              }}
              className={`w-full text-left rounded-2xl border ${borderColor} ${bgMenu} shadow-[var(--shadow-menu)] overflow-hidden transition-transform active:scale-[0.99]`}
            >
              <div className={`flex items-center justify-between gap-2 border-b ${borderColor} bg-[var(--surface-subtle)] px-3.5 py-2.5`}>
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--bubble-out-border)] bg-[var(--selected)] text-[11px] font-semibold text-[var(--accent)]">
                    {initials(sheetChat.alias) || "U"}
                  </span>
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className={`truncate text-sm font-semibold ${textPrimary}`}>
                      {sheetChat.alias}
                    </span>
                    {isSandboxChat(sheetChat) && (
                      <span className="inline-flex shrink-0 items-center rounded-full border border-[var(--bubble-out-border)] bg-[var(--selected)] px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase text-[var(--accent)]">
                        Demo
                      </span>
                    )}
                  </div>
                </div>
                <span className={`shrink-0 font-mono text-[10px] ${textSecondary}`}>
                  Tap to open
                </span>
              </div>

              <div className="flex flex-col gap-2 p-3.5 bg-[var(--canvas)] min-h-[108px] max-h-[200px] overflow-y-auto custom-scrollbar">
                {sheetMessages.length === 0 ? (
                  <p className={`py-6 text-center text-xs ${textSecondary}`}>
                    No messages yet
                  </p>
                ) : (
                  sheetMessages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`flex ${msg.outgoing ? "justify-end" : "justify-start"}`}
                    >
                      <div
                        className={`max-w-[84%] rounded-xl border px-2.5 py-1.5 text-xs ${
                          msg.outgoing
                            ? "border-[var(--bubble-out-border)] bg-[var(--bubble-out)] text-[var(--bubble-out-text)]"
                            : "border-[var(--bubble-in-border)] bg-[var(--surface)] text-[var(--text-primary)]"
                        }`}
                      >
                        <p className="line-clamp-2 leading-snug">{msg.content}</p>
                        <p className="mt-0.5 text-right font-mono text-[9px] text-[var(--text-secondary)]">
                          {formatTime(msg.timestamp)}
                        </p>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </button>

            {/* Compact Action Sheet (NO Lock chat) */}
            <div
              role="menu"
              data-menu-surface="true"
              aria-label={`Actions for ${sheetChat.alias}`}
              className={`rounded-2xl border ${borderColor} ${bgMenu} py-1.5 shadow-[var(--shadow-menu)] ${textPrimary}`}
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  void toggleUnread(sheetChat);
                  setSheetChatId(null);
                }}
                className={`flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-xs font-medium ${textPrimary} ${hoverBg} transition-colors`}
              >
                {sheetChat.unreadCount > 0 ? (
                  <MailOpen className="h-4 w-4 shrink-0 text-[var(--text-secondary)]" aria-hidden="true" />
                ) : (
                  <Mail className="h-4 w-4 shrink-0 text-[var(--text-secondary)]" aria-hidden="true" />
                )}
                <span>{sheetChat.unreadCount > 0 ? "Mark as read" : "Mark as unread"}</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  void togglePinned(sheetChat);
                  setSheetChatId(null);
                }}
                className={`flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-xs font-medium ${textPrimary} ${hoverBg} transition-colors`}
              >
                {sheetChat.pinned ? (
                  <PinOff className="h-4 w-4 shrink-0 text-[var(--text-secondary)]" aria-hidden="true" />
                ) : (
                  <Pin className="h-4 w-4 shrink-0 text-[var(--text-secondary)]" aria-hidden="true" />
                )}
                <span>{sheetChat.pinned ? "Unpin" : "Pin"}</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  void toggleArchived(sheetChat);
                  setSheetChatId(null);
                }}
                className={`flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-xs font-medium ${textPrimary} ${hoverBg} transition-colors`}
              >
                <Archive className="h-4 w-4 shrink-0 text-[var(--text-secondary)]" aria-hidden="true" />
                <span>{sheetChat.listId === ARCHIVED_LIST_ID ? "Unarchive" : "Archive"}</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  void toggleFavorite(sheetChat);
                  setSheetChatId(null);
                }}
                className={`flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-xs font-medium ${textPrimary} ${hoverBg} transition-colors`}
              >
                <Star
                  className={`h-4 w-4 shrink-0 ${
                    sheetChat.favorite ? "text-[var(--accent)] fill-current" : "text-[var(--text-secondary)]"
                  }`}
                  aria-hidden="true"
                />
                <span>{sheetChat.favorite ? "Remove from Favourites" : "Add to Favourites"}</span>
              </button>

              <div className={`my-1 h-px ${dividerColor}`} role="separator" />

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  void clearChatMessages(sheetChat.id).then(() => {
                    showToast({
                      id: crypto.randomUUID(),
                      message: "Chat cleared",
                      type: "info",
                    });
                  });
                  setSheetChatId(null);
                }}
                className={`flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-xs font-medium ${textPrimary} ${hoverBg} transition-colors`}
              >
                <X className="h-4 w-4 shrink-0 text-[var(--text-secondary)]" aria-hidden="true" />
                <span>Clear chat</span>
              </button>

              {!sheetConfirmDelete ? (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => setSheetConfirmDelete(true)}
                  className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-xs font-medium text-[var(--danger)] hover:bg-[var(--danger-bg)] transition-colors"
                >
                  <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Delete chat</span>
                </button>
              ) : (
                <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                  <span className="text-xs font-medium text-[var(--danger)]">Delete chat permanently?</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSheetConfirmDelete(false)}
                      className={`rounded-md px-2 py-1 text-xs ${textSecondary} ${hoverBg}`}
                    >
                      No
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void deleteChat(sheetChat.id);
                        setSheetChatId(null);
                        setSheetConfirmDelete(false);
                      }}
                      className="rounded-md bg-[var(--danger-bg)] px-2 py-1 text-xs font-medium text-[var(--danger)] hover:opacity-90"
                    >
                      Yes
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
