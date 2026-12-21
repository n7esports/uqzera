"use client";

import { useMemo, useState } from "react";
import {
  Clock,
  Lock,
  MessageSquare,
  Pin,
  Send,
  Trash2,
  X,
} from "lucide-react";
import { useChatStore } from "../store/useChatStore";
import { useSettingsStore } from "../store/useSettingsStore";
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

  const sendMessage = useChatStore((state) => state.sendMessage);
  const replyTo = useChatStore((state) => state.replyTo);
  const setReplyTo = useChatStore((state) => state.setReplyTo);
  const ephemeralTtl = useChatStore((state) => state.ephemeralTtl);
  const setEphemeralTtl = useChatStore((state) => state.setEphemeralTtl);
  const toggleMessagePin = useChatStore((state) => state.toggleMessagePin);
  const deleteMessages = useChatStore((state) => state.deleteMessages);
  const updateChat = useChatStore((state) => state.updateChat);
  const setActiveChat = useChatStore((state) => state.setActiveChat);
  const showToast = useChatStore((state) => state.showToast);

  const [content, setContent] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [messageSearch, setMessageSearch] = useState("");
  const [contactInfoOpen, setContactInfoOpen] = useState(false);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const theme = useSettingsStore((state) => state.theme);
  const monospaceKeys = useSettingsStore((state) => state.monospaceKeys);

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

  const handleSend = async () => {
    if (!content.trim() || !chatId || chat?.blocked) return;
    try {
      await sendMessage(chatId, { content: content.trim() });
      setContent("");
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

  const isLight = theme === "light";
  const bgCanvas = isLight ? "bg-[#F3F4F6]" : "bg-[#0A0D14]";
  const bgFrame = isLight ? "bg-white" : "bg-[#080C14]";
  const bgPanel = isLight ? "bg-white" : "bg-[#121824]";
  const bgComposerDock = isLight ? "bg-[#E9EDF2]" : "bg-[#080C14]";
  const bgComposerInput = isLight ? "bg-white" : "bg-[#121824]";
  const borderColor = isLight ? "border-[#E5E7EB]" : "border-white/[0.08]";
  const textPrimary = isLight ? "text-[#111827]" : "text-[#F3F4F6]";
  const textSecondary = isLight ? "text-[#4B5563]" : "text-[#9CA3AF]";
  const textMuted = isLight ? "text-[#6B7280]" : "text-[#6B7280]";
  const accent = isLight ? "text-[#0F766E]" : "text-[#10B981]";
  const accentBg = isLight ? "bg-[#E6F4F1]" : "bg-[#0F766E]/20";
  const accentBorder = isLight ? "border-[#B2DFDB]" : "border-[#10B981]/25";
  const hoverBg = isLight ? "hover:bg-[#F3F4F6]" : "hover:bg-white/[0.06]";
  const placeholderText = isLight ? "placeholder:text-[#9CA3AF]" : "placeholder:text-[#6B7280]";
  const sendActiveBtn = isLight
    ? "bg-[#0F766E] text-white hover:bg-[#0D6560]"
    : "bg-[#10B981] text-[#080C14] hover:bg-[#34D399]";

  if (!chatId || !chat) {
    return (
      <div className={`flex-1 h-full flex flex-col items-center justify-center ${bgCanvas} ${textMuted} p-6`}>
        <MessageSquare className={`h-8 w-8 mb-3 ${accent}`} strokeWidth={1.6} aria-hidden="true" />
        <p className={`text-sm ${textSecondary}`}>Select a conversation to start messaging</p>
      </div>
    );
  }

  return (
    <div className={`flex flex-1 h-full min-h-0 overflow-hidden ${bgCanvas}`}>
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

        {/* Inline Thread Search Bar */}
        {searchOpen && (
          <div className={`shrink-0 flex items-center gap-2 border-b ${borderColor} ${bgFrame} px-4 py-2`}>
            <input
              type="text"
              value={messageSearch}
              onChange={(e) => setMessageSearch(e.target.value)}
              placeholder="Search in conversation..."
              aria-label="Search messages in conversation"
              className={`flex-1 rounded-lg border ${borderColor} ${bgComposerInput} px-3 py-1.5 text-xs ${textPrimary} ${placeholderText} outline-none focus:border-[#0F766E]`}
            />
            <button
              type="button"
              onClick={() => {
                setMessageSearch("");
                setSearchOpen(false);
              }}
              className={`flex h-7 w-7 items-center justify-center rounded-full border-0 bg-transparent ${textSecondary} ${hoverBg} transition-colors`}
              aria-label="Close search"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Pinned Message Banner */}
        {latestPinned && (
          <div
            className={`shrink-0 flex items-center justify-between gap-2 border-b ${borderColor} ${bgFrame} px-4 py-2`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <Pin className={`h-3.5 w-3.5 shrink-0 ${accent}`} aria-hidden="true" />
              <div className="min-w-0">
                <p className={`text-[10px] font-semibold uppercase tracking-wider ${accent}`}>
                  Pinned message{pinnedMessages.length > 1 ? ` (${pinnedMessages.length})` : ""}
                </p>
                <p className={`truncate text-xs ${textSecondary}`}>{latestPinned.content}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => toggleMessagePin(chat.id, latestPinned.id)}
              className={`shrink-0 rounded-md px-2 py-1 text-[11px] ${textSecondary} ${hoverBg} transition-colors`}
            >
              Unpin
            </button>
          </div>
        )}

        {/* Multi-select Delete Bar */}
        {selectMode && (
          <div
            className={`shrink-0 flex items-center justify-between gap-2 border-b ${borderColor} ${bgFrame} px-4 py-2`}
          >
            <span className={`text-xs font-medium ${textPrimary}`}>
              {selectedIds.length} selected
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={selectedIds.length === 0}
                onClick={handleDeleteSelected}
                className="inline-flex items-center gap-1.5 rounded-lg bg-red-500/15 px-3 py-1.5 text-xs font-medium text-red-500 hover:bg-red-500/25 disabled:opacity-40 transition-colors"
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
                className={`rounded-lg px-2.5 py-1.5 text-xs ${textSecondary} ${hoverBg} transition-colors`}
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* Message List */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 pb-20 md:pb-4 space-y-3 custom-scrollbar">
          <div className="flex justify-center mb-4">
            <div className={`rounded-full border ${borderColor} ${bgPanel} px-3 py-1 flex items-center gap-1.5`}>
              <Lock className={`h-3 w-3 ${accent}`} strokeWidth={2} aria-hidden="true" />
              <span className={`font-mono text-[10px] ${textSecondary} uppercase tracking-[0.08em]`}>
                End-to-end encrypted
              </span>
            </div>
          </div>

          {visibleMessages.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 text-center">
              <div className={`w-14 h-14 rounded-full ${accentBg} flex items-center justify-center mb-4 border ${accentBorder}`}>
                <span className={`text-xl font-semibold ${accent}`}>
                  {chat.alias[0]?.toUpperCase() || "U"}
                </span>
              </div>
              <h2 className={`text-base font-semibold ${textPrimary}`}>{chat.alias}</h2>
              <p className={`text-xs ${textSecondary} mt-1`}>
                {messageSearch ? "No matching messages." : "Direct secure channel established."}
              </p>
            </div>
          ) : (
            visibleMessages.map((msg: ChatMessage) => (
              <MessageBubble
                key={msg.id}
                message={msg}
                isMe={msg.outgoing}
                senderAlias={chat.alias}
                selectMode={selectMode}
                selected={selectedIds.includes(msg.id)}
                onToggleSelect={handleToggleSelect}
              />
            ))
          )}
        </div>

        {/* Composer Dock */}
        <div className={`shrink-0 px-4 py-3 ${bgComposerDock} border-t ${borderColor}`}>
          <div className="max-w-4xl mx-auto flex flex-col gap-2">
            {/* Quoted Reply Bar */}
            {replyTo && (
              <div
                className={`flex items-center justify-between gap-2 rounded-xl border ${borderColor} ${bgComposerInput} px-3 py-2`}
              >
                <div className={`min-w-0 border-l-2 ${isLight ? "border-[#0F766E]" : "border-[#10B981]"} pl-2.5`}>
                  <p className={`font-mono text-[10px] font-semibold ${accent}`}>
                    Replying to {replyTo.alias}
                  </p>
                  <p className={`truncate text-xs ${textSecondary}`}>{replyTo.excerpt}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setReplyTo(null)}
                  aria-label="Cancel reply"
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-0 bg-transparent ${textSecondary} ${hoverBg} transition-colors`}
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            )}

            {/* Blocked banner */}
            {chat.blocked ? (
              <div
                className={`flex items-center justify-between gap-2 rounded-xl border ${borderColor} ${bgComposerInput} px-3.5 py-2.5`}
              >
                <span className={`text-xs ${textSecondary}`}>
                  You blocked {chat.alias}. Unblock to send messages.
                </span>
                <button
                  type="button"
                  onClick={() => void updateChat(chat.id, { blocked: false })}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium ${accentBg} ${accent}`}
                >
                  Unblock
                </button>
              </div>
            ) : (
              <>
                <div
                  className={`flex items-end gap-2 ${bgComposerInput} border ${borderColor} rounded-2xl px-3 py-1.5 focus-within:border-[#0F766E]/60 transition-colors`}
                >
                  <textarea
                    value={content}
                    onChange={(e) => setContent(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        handleSend();
                      }
                    }}
                    placeholder="Secure message..."
                    aria-label="Secure message input"
                    rows={1}
                    className={`flex-1 bg-transparent border-none outline-none ${textPrimary} ${placeholderText} text-sm py-2 resize-none max-h-32 ${
                      monospaceKeys ? "font-mono" : ""
                    }`}
                  />
                  <button
                    type="button"
                    onClick={handleSend}
                    disabled={!content.trim()}
                    aria-label="Send message"
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-colors ${
                      content.trim()
                        ? sendActiveBtn
                        : `${textMuted} bg-transparent cursor-not-allowed`
                    }`}
                  >
                    <Send className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                  </button>
                </div>

                {/* Segmented TTL selector */}
                <div className="flex items-center justify-between gap-2 px-1">
                  <div className="flex items-center gap-1.5">
                    <Clock className={`h-3 w-3 ${ephemeralTtl > 0 ? accent : textMuted}`} aria-hidden="true" />
                    <span className={`font-mono text-[10px] ${textSecondary}`}>TTL</span>
                    <div
                      role="group"
                      aria-label="Disappearing message timer"
                      className={`inline-flex items-center rounded-lg border ${borderColor} ${bgComposerInput} p-0.5`}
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
                              active ? `${accentBg} ${accent}` : `${textSecondary} ${hoverBg}`
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <span className={`hidden sm:inline font-mono text-[10px] ${textMuted}`}>
                    E2EE · Zero-knowledge relay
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
