"use client";

import { useMemo, useState } from "react";
import { Lock, MessageSquare, PlusCircle, Send, X } from "lucide-react";
import { useChatStore } from "../store/useChatStore";
import { useSettingsStore } from "../store/useSettingsStore";
import { type ChatMessage } from "../types/index";
import MessageBubble from "./MessageBubble";
import { ChatHeader } from "./ChatHeader";

const EMPTY_MESSAGES: ChatMessage[] = [];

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
  const [content, setContent] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [messageSearch, setMessageSearch] = useState("");

  const theme = useSettingsStore((state) => state.theme);
  const monospaceKeys = useSettingsStore((state) => state.monospaceKeys);

  const visibleMessages = useMemo(() => {
    const q = messageSearch.trim().toLowerCase();
    if (!q) return messages;
    return messages.filter((msg: ChatMessage) =>
      msg.content.toLowerCase().includes(q),
    );
  }, [messages, messageSearch]);

  const handleSend = async () => {
    if (!content.trim() || !chatId) return;
    try {
      await sendMessage(chatId, { content: content.trim() });
      setContent("");
    } catch (error) {
      console.error("Send failed", error);
    }
  };

  const isLight = theme === "light";
  const bgPrimary = isLight ? "bg-white" : "bg-[#0A0D14]";
  const bgFrame = isLight ? "bg-white" : "bg-[#080C14]";
  const bgPanel = isLight ? "bg-[#F8F9FB]" : "bg-[#121824]";
  const borderColor = isLight ? "border-[#E5E7EB]" : "border-white/[0.08]";
  const textPrimary = isLight ? "text-[#111827]" : "text-[#F3F4F6]";
  const textSecondary = isLight ? "text-[#4B5563]" : "text-[#9CA3AF]";
  const textMuted = isLight ? "text-[#6B7280]" : "text-[#6B7280]";
  const accent = isLight ? "text-[#0F766E]" : "text-[#10B981]";
  const accentHover = isLight ? "hover:text-[#0D6560]" : "hover:text-[#34D399]";
  const placeholderText = isLight ? "placeholder:text-[#9CA3AF]" : "placeholder:text-[#6B7280]";

  if (!chatId || !chat) {
    return (
      <div className={`flex-1 h-full flex flex-col items-center justify-center ${bgPrimary} ${textMuted} p-6`}>
        <MessageSquare className={`h-8 w-8 mb-3 ${accent}`} strokeWidth={1.6} aria-hidden="true" />
        <p className={`text-sm ${textSecondary}`}>Select a conversation to start messaging</p>
      </div>
    );
  }

  return (
    <div className={`flex flex-1 h-full min-h-0 flex-col overflow-hidden ${bgPrimary}`}>
      <ChatHeader
        chat={chat}
        onBack={onBack}
        onOpenVerifyKey={onOpenVerifyKey}
        onOpenSettings={onOpenGuide}
        onOpenSearch={() => {
          setSearchOpen((prev) => {
            if (prev) setMessageSearch("");
            return !prev;
          });
        }}
      />

      {searchOpen && (
        <div className={`shrink-0 flex items-center gap-2 border-b ${borderColor} ${bgFrame} px-4 py-2`}>
          <input
            type="text"
            value={messageSearch}
            onChange={(e) => setMessageSearch(e.target.value)}
            placeholder="Search in conversation..."
            aria-label="Search messages in conversation"
            className={`flex-1 rounded-lg border ${borderColor} ${bgPanel} px-3 py-1.5 text-xs ${textPrimary} ${placeholderText} outline-none focus:border-[#10B981]`}
          />
          <button
            type="button"
            onClick={() => {
              setMessageSearch("");
              setSearchOpen(false);
            }}
            className={`flex h-7 w-7 items-center justify-center rounded-lg ${textSecondary} hover:bg-white/[0.05] transition-colors`}
            aria-label="Close search"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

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
            <div className={`w-14 h-14 rounded-xl ${bgPanel} flex items-center justify-center mb-4 border ${borderColor}`}>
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
            <MessageBubble key={msg.id} message={msg} isMe={msg.outgoing} />
          ))
        )}
      </div>

      <div className={`shrink-0 px-4 py-3 ${bgFrame} border-t ${borderColor}`}>
        <div
          className={`max-w-4xl mx-auto flex items-end gap-2 ${bgPanel} border ${borderColor} rounded-2xl px-2 py-1.5 focus-within:border-[#10B981]/60 transition-colors`}
        >
          <button
            type="button"
            className={`p-2 ${textSecondary} ${accentHover} transition-colors`}
            aria-label="Add attachment"
          >
            <PlusCircle className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />
          </button>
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
            className={`p-2 transition-colors ${
              content.trim()
                ? `${accent} ${accentHover}`
                : `${textMuted} cursor-not-allowed`
            }`}
          >
            <Send className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}

export default ChatView;
