"use client";

import { useState } from "react";
import { MoreVertical } from "lucide-react";
import {
  MAX_PINNED_CHATS,
  canPinChat,
  setChatDisappearingTimer,
  setChatPinned,
} from "../../lib/chatMeta";
import { useChatStore } from "../../store/useChatStore";

interface ChatMenuProps {
  chatId: string;
  onClose?: () => void;
  onCloseChat?: () => void;
  buttonRef?: React.RefObject<HTMLButtonElement>;
}

const ITEM_CLASS =
  "flex w-full items-center px-4 py-2.5 text-left text-sm text-[#F3F4F6] hover:bg-white/[0.06] transition-colors";

export default function ChatMenu({ chatId, onClose, onCloseChat, buttonRef }: ChatMenuProps) {
  const [open, setOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{ x: number; y: number } | null>(null);
  const [showContactInfo, setShowContactInfo] = useState(false);
  const chats = useChatStore((state) => state.chats);
  const messagesMap = useChatStore((state) => state.messagesMap);
  const deleteChat = useChatStore((state) => state.deleteChat);
  const clearChatMessages = useChatStore((state) => state.clearChatMessages);
  const updateChat = useChatStore((state) => state.updateChat);
  const showToast = useChatStore((state) => state.showToast);
  const chat = chats.find((entry) => entry.id === chatId);

  if (!chat) return null;

  const messages = messagesMap[chatId] ?? [];

  const reportFailure = () =>
    showToast({
      id: crypto.randomUUID(),
      message: "Could not update this chat.",
      type: "warning",
    });

  const closeMenu = () => {
    setOpen(false);
    setMenuPos(null);
    onClose?.();
  };

  const openMenu = () => {
    setMenuPos(null);
    setOpen(true);
  };

  const openAtCursor = (event: React.MouseEvent) => {
    event.preventDefault();
    const x = Math.min(event.clientX, window.innerWidth - 236);
    const y = Math.min(event.clientY, window.innerHeight - 320);
    setMenuPos({ x, y });
    setOpen(true);
  };

  const togglePinned = async () => {
    const nextPinned = !chat.pinned;
    if (nextPinned && !canPinChat(chats, chat.id)) {
      showToast({
        id: crypto.randomUUID(),
        message: `You can pin up to ${MAX_PINNED_CHATS} chats.`,
        type: "warning",
      });
      return;
    }
    try {
      if (!(await setChatPinned(chat.id, nextPinned))) {
        reportFailure();
        return;
      }
      closeMenu();
    } catch {
      reportFailure();
    }
  };

  const chooseTimer = async (timer: number | null) => {
    try {
      await setChatDisappearingTimer(chat.id, timer);
      closeMenu();
    } catch {
      reportFailure();
    }
  };

  const confirmDelete = async () => {
    if (!window.confirm(`Delete the chat with ${chat.alias}? This cannot be undone.`)) return;
    try {
      await deleteChat(chat.id);
      closeMenu();
    } catch {
      reportFailure();
    }
  };

  const clearChat = async () => {
    if (!window.confirm("Clear all messages in this chat?")) return;
    try {
      await clearChatMessages(chat.id);
      closeMenu();
    } catch {
      reportFailure();
    }
  };

  const closeChat = () => {
    closeMenu();
    onCloseChat?.();
  };

  const toggleMute = async () => {
    try {
      await updateChat(
        chat.id,
        chat.mutedForever
          ? { mutedForever: false, mutedUntil: undefined }
          : { mutedForever: true, mutedUntil: undefined },
      );
      closeMenu();
    } catch {
      reportFailure();
    }
  };

  const exportChat = () => {
    const lines = messages.map((m) => {
      const sender = m.senderPubKey === "me" || m.outgoing ? "You" : chat.alias;
      const time = new Date(m.timestamp).toLocaleString();
      return `[${time}] ${sender}: ${m.content}`;
    });
    const blob = new Blob([lines.join("\n")], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${chat.alias}-chat.txt`;
    a.click();
    URL.revokeObjectURL(url);
    closeMenu();
  };

  const contactInfo = () => {
    setShowContactInfo(true);
    setOpen(false);
  };

  return (
    <div className="relative">
      <button
        type="button"
        ref={buttonRef}
        aria-label={`Chat options for ${chat.alias}`}
        aria-haspopup="menu"
        aria-expanded={open}
        className="flex h-8 w-8 items-center justify-center rounded-lg text-[#9CA3AF] hover:bg-white/[0.06] hover:text-[#F3F4F6] transition-colors"
        onClick={() => (open ? closeMenu() : openMenu())}
        onContextMenu={openAtCursor}
      >
        <MoreVertical className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
      </button>

      {open && (
        <div
          role="menu"
          aria-label={`Chat options for ${chat.alias}`}
          style={{
            top: menuPos ? `${menuPos.y}px` : "60px",
            left: menuPos ? `${menuPos.x}px` : undefined,
            right: menuPos ? undefined : "16px",
          }}
          className="fixed z-[9999] flex w-[220px] flex-col overflow-hidden rounded-xl border border-white/[0.08] bg-[#121824] py-2 shadow-xl"
        >
          <button type="button" role="menuitem" className={ITEM_CLASS} onClick={() => void togglePinned()}>
            {chat.pinned ? "Unpin chat" : "Pin chat"}
          </button>
          <button type="button" role="menuitem" className={ITEM_CLASS} onClick={() => void clearChat()}>
            Clear chat
          </button>
          <button type="button" role="menuitem" className={ITEM_CLASS} onClick={closeChat}>
            Close chat
          </button>
          <button type="button" role="menuitem" className={ITEM_CLASS} onClick={() => void toggleMute()}>
            {chat.mutedForever ? "Unmute notifications" : "Mute notifications"}
          </button>
          <button type="button" role="menuitem" className={ITEM_CLASS} onClick={contactInfo}>
            Contact info
          </button>

          <div className="my-1 border-t border-white/[0.08] px-4 py-2.5">
            <p className="pb-1.5 text-xs text-[#9CA3AF]">Disappearing messages</p>
            <input
              type="range"
              min="0"
              max="24"
              step="1"
              value={chat.disappearingMs ? chat.disappearingMs / 3600000 : 0}
              onChange={(e) => void chooseTimer(Number(e.target.value) * 3600000)}
              className="w-full accent-[#10B981]"
              aria-label="Disappearing messages timer"
            />
            <div className="flex justify-between font-mono text-[10px] text-[#6B7280]">
              <span>Off</span>
              <span>24h</span>
            </div>
          </div>

          <button type="button" role="menuitem" className={ITEM_CLASS} onClick={exportChat}>
            Export chat
          </button>
          <button
            type="button"
            role="menuitem"
            className="flex w-full items-center px-4 py-2.5 text-left text-sm text-red-400 hover:bg-white/[0.06] transition-colors"
            onClick={() => void confirmDelete()}
          >
            Delete chat
          </button>
        </div>
      )}

      {showContactInfo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-sm rounded-xl border border-white/[0.08] bg-[#121824] p-5 shadow-xl">
            <p className="text-sm font-semibold text-[#F3F4F6] mb-3">Contact info</p>
            <p className="text-xs text-[#9CA3AF] mb-1">
              Alias: <span className="text-[#F3F4F6]">{chat.alias}</span>
            </p>
            <p className="text-xs text-[#9CA3AF] mb-4">
              ID: <span className="font-mono text-[#10B981]">{chat.id.slice(0, 12)}…</span>
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="rounded-lg bg-[#10B981] px-3 py-1.5 text-xs font-semibold text-[#080C14] hover:bg-[#34D399] transition-colors"
                onClick={() => {
                  void navigator.clipboard.writeText(chat.id.slice(0, 12));
                  setShowContactInfo(false);
                }}
              >
                Copy ID
              </button>
              <button
                type="button"
                className="rounded-lg border border-white/[0.08] bg-[#0A0D14] px-3 py-1.5 text-xs font-medium text-[#F3F4F6] hover:bg-white/[0.06] transition-colors"
                onClick={() => setShowContactInfo(false)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
