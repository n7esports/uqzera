"use client";

import React, { useState, useEffect, useRef, useMemo } from "react";
import {
  Send,
  Shield,
  ArrowLeft,
  Clock,
  Copy,
  Check,
  CheckCheck,
  AlertCircle,
} from "lucide-react";
import { useTheme } from "../providers/ThemeProvider";
import { useChatStore } from "../../store/useChatStore";

interface ChatThreadProps {
  chatId: string;
  onBackToChats: () => void;
  onOpenVerifyKey: () => void;
}

const TTL_OPTIONS = [
  { value: 0, label: "Off" },
  { value: 60, label: "1m" },
  { value: 300, label: "5m" },
  { value: 3600, label: "1h" },
] as const;

function formatTime(timestamp: number): string {
  const date = new Date(timestamp);
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function formatTTL(ttl: number): string {
  if (ttl >= 3600 && ttl % 3600 === 0) return `${ttl / 3600}h`;
  const mins = Math.floor(ttl / 60);
  const secs = ttl % 60;
  if (mins > 0) return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
  return `${secs}s`;
}

export default function ChatThread({ chatId, onBackToChats, onOpenVerifyKey }: ChatThreadProps) {
  const { theme } = useTheme();
  const { chats, messagesMap, ephemeralTtl, setEphemeralTtl, sendMessage } = useChatStore();

  const chat = chats.find((c) => c.id === chatId);
  const messages = useMemo(() => messagesMap[chatId] ?? [], [messagesMap, chatId]);
  const [messageText, setMessageText] = useState("");
  const [showTTLMenu, setShowTTLMenu] = useState(false);
  const [copiedId, setCopiedId] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isLight = theme === "light";
  const canvasBg = isLight ? "bg-white" : "bg-[#0A0D14]";
  const headerBg = isLight ? "bg-white" : "bg-[#080C14]";
  const footerBg = isLight ? "bg-white" : "bg-[#080C14]";
  const elevatedBg = isLight ? "bg-white" : "bg-[#121824]";
  const inputBg = isLight ? "bg-[#F8F9FB]" : "bg-[#121824]";
  const hairlineBorder = isLight ? "border-[#E5E7EB]" : "border-white/[0.08]";
  const textPrimary = isLight ? "text-[#111827]" : "text-[#F3F4F6]";
  const textMuted = isLight ? "text-[#6B7280]" : "text-[#6B7280]";
  const placeholderText = isLight ? "placeholder:text-[#9CA3AF]" : "placeholder:text-[#6B7280]";
  const accent = isLight ? "text-[#0F766E]" : "text-[#10B981]";
  const accentBg = isLight ? "bg-[#E6F4F2]" : "bg-[#10B981]/12";
  const accentBorder = isLight ? "border-[#0F766E]/25" : "border-[#10B981]/30";
  const hoverBg = isLight ? "hover:bg-[#F3F4F6]" : "hover:bg-white/[0.05]";
  const msgMeBg = isLight ? "bg-[#0F766E]" : "bg-[#10B981]/15";
  const msgMeBorder = isLight ? "border-transparent" : "border-[#10B981]/35";
  const msgMeText = isLight ? "text-white" : "text-[#F3F4F6]";
  const msgMeMeta = isLight ? "text-white/80" : "text-[#10B981]";
  const msgPeerBg = isLight ? "bg-white" : "bg-[#121824]";
  const msgPeerBorder = isLight ? "border-[#E5E7EB]" : "border-white/[0.08]";
  const msgPeerText = isLight ? "text-[#111827]" : "text-[#E5E7EB]";
  const noticeBg = isLight ? "bg-[#E6F4F2]/70" : "bg-[#0F766E]/15";
  const sendActive = isLight
    ? "bg-[#0F766E] text-white hover:bg-[#0D6560]"
    : "bg-[#10B981] text-[#080C14] hover:bg-[#34D399]";

  // Auto-scroll to bottom
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const handleCopyShareId = async () => {
    if (!chat) return;
    try {
      await navigator.clipboard.writeText(chat.recipientPubKey);
      setCopiedId(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedId(false), 1500);
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
  };

  const handleSendMessage = async () => {
    if (!messageText.trim() || !chat) return;
    const text = messageText;
    setMessageText("");
    try {
      await sendMessage(chatId, { content: text });
    } catch (error) {
      console.error("Failed to send message:", error);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  if (!chat) return null;

  return (
    <div className={`flex h-full min-h-0 flex-1 flex-col ${canvasBg}`}>
      {/* Chat Header */}
      <header
        className={`shrink-0 h-[68px] flex items-center justify-between gap-2 border-b ${hairlineBorder} ${headerBg} px-4`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBackToChats}
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${textMuted} hover:text-[#F3F4F6] ${hoverBg} transition-colors md:hidden`}
            aria-label="Back to chats"
          >
            <ArrowLeft className="h-5 w-5" strokeWidth={2} />
          </button>
          <div
            className={`h-10 w-10 shrink-0 rounded-full border ${accentBorder} flex items-center justify-center text-sm font-semibold ${accentBg} ${accent}`}
          >
            {chat.alias
              .split(/\s+/)
              .map((w) => w[0])
              .join("")
              .slice(0, 2)
              .toUpperCase()}
          </div>
          <div className="min-w-0">
            <h3 className={`truncate text-[15px] font-semibold ${textPrimary}`}>{chat.alias}</h3>
            <div className="flex items-center gap-2 text-[11px]">
              <span
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border ${accentBorder} text-[10px] font-medium ${accentBg} ${accent}`}
              >
                <Shield className="h-2.5 w-2.5" aria-hidden="true" />
                E2EE Active
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* Share ID */}
          <div className="hidden md:flex items-center gap-1.5">
            <span
              className={`font-mono text-xs ${textMuted} ${inputBg} border ${hairlineBorder} px-2 py-1 rounded-md`}
            >
              {chat.recipientPubKey.substring(0, 16)}...
            </span>
            <button
              type="button"
              onClick={handleCopyShareId}
              className={`p-1.5 rounded-md ${textMuted} ${isLight ? "hover:text-[#0F766E]" : "hover:text-[#10B981]"} ${hoverBg} transition-colors`}
              aria-label="Copy Share ID"
            >
              {copiedId ? (
                <Check className={`h-3.5 w-3.5 ${accent}`} aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>
          </div>

          {/* TTL Selector */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setShowTTLMenu(!showTTLMenu)}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border ${hairlineBorder} ${inputBg} text-xs font-medium ${textPrimary} ${hoverBg} transition-colors`}
              aria-label="Self-destruct timer"
            >
              <Clock className={`h-3.5 w-3.5 ${ephemeralTtl > 0 ? accent : textMuted}`} aria-hidden="true" />
              <span className={ephemeralTtl > 0 ? `font-mono ${accent}` : ""}>
                {ephemeralTtl > 0 ? formatTTL(ephemeralTtl) : "Off"}
              </span>
            </button>
            {showTTLMenu && (
              <div
                className={`absolute right-0 top-full mt-1.5 z-20 rounded-lg border ${hairlineBorder} ${elevatedBg} shadow-xl py-1 min-w-[100px]`}
              >
                {TTL_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      setEphemeralTtl(opt.value);
                      setShowTTLMenu(false);
                    }}
                    className={`w-full px-3 py-2 text-left text-xs font-mono transition-colors ${hoverBg} ${
                      ephemeralTtl === opt.value ? `${accentBg} ${accent} font-semibold` : textPrimary
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Verify Key Button */}
          <button
            type="button"
            onClick={onOpenVerifyKey}
            className={`hidden md:flex items-center gap-1.5 px-3 py-1.5 rounded-lg border ${hairlineBorder} ${elevatedBg} ${textPrimary} text-xs font-medium ${
              isLight ? "hover:bg-[#F3F4F6]" : "hover:bg-[#10B981]/10 hover:border-[#10B981]/30"
            } transition-colors`}
          >
            <Shield className={`h-3.5 w-3.5 ${accent}`} aria-hidden="true" />
            Verify key
          </button>
        </div>
      </header>

      {/* Encryption Notice */}
      <div className={`shrink-0 border-b ${hairlineBorder} ${noticeBg} px-4 py-2`}>
        <p className={`text-xs ${accent} flex items-center gap-1.5`}>
          <AlertCircle className="h-3.5 w-3.5 flex-shrink-0" aria-hidden="true" />
          Messages are encrypted on-device before relay. The backend handles P2P routing only and never stores message history.
        </p>
      </div>

      {/* Message Feed */}
      <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4 custom-scrollbar">
        {messages.length === 0 && (
          <div className="flex h-full items-center justify-center">
            <p className={`text-center text-sm ${textMuted}`}>No messages yet. Start the conversation.</p>
          </div>
        )}
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex ${msg.outgoing ? "justify-end" : "justify-start"}`}
          >
            <div
              className={`max-w-[75%] sm:max-w-[70%] rounded-2xl border px-4 py-2.5 ${
                msg.outgoing
                  ? `${msgMeBg} ${msgMeBorder} ${msgMeText} rounded-br-md`
                  : `${msgPeerBg} ${msgPeerBorder} ${msgPeerText} rounded-bl-md`
              }`}
            >
              <p className="text-sm whitespace-pre-wrap break-words leading-relaxed">{msg.content}</p>
              <div className="mt-1.5 flex items-center justify-end gap-1.5 text-[10px]">
                <span className={`font-mono ${msg.outgoing ? msgMeMeta : textMuted}`}>
                  {formatTime(msg.timestamp)}
                </span>
                {msg.outgoing && (
                  <>
                    {msg.status === "sent" && (
                      <Check className={`h-3.5 w-3.5 ${msgMeMeta}`} strokeWidth={2} aria-label="Sent" />
                    )}
                    {msg.status === "delivered" && (
                      <CheckCheck className={`h-3.5 w-3.5 ${msgMeMeta}`} strokeWidth={2} aria-label="Delivered" />
                    )}
                    {msg.status === "read" && (
                      <CheckCheck
                        className={`h-3.5 w-3.5 ${isLight ? "text-white" : "text-[#34D399]"}`}
                        strokeWidth={2}
                        aria-label="Read"
                      />
                    )}
                    {msg.ephemeralTimer && msg.ephemeralTimer > 0 && (
                      <span
                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-mono text-[10px] font-medium ${accentBg} ${accent}`}
                      >
                        <Clock className="h-2.5 w-2.5" aria-hidden="true" />
                        {formatTTL(msg.ephemeralTimer)}
                      </span>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
        ))}
        <div ref={messagesEndRef} />
      </div>

      {/* Composer Footer */}
      <footer className={`shrink-0 border-t ${hairlineBorder} ${footerBg} px-4 py-3`}>
        <div className="flex items-end gap-2">
          <div className="relative flex-1">
            <textarea
              value={messageText}
              onChange={(e) => setMessageText(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Write an end-to-end encrypted message…"
              rows={1}
              className={`w-full min-h-[44px] max-h-[120px] px-4 py-3 rounded-xl border ${hairlineBorder} ${inputBg} text-sm ${textPrimary} ${placeholderText} outline-none resize-none focus:border-[#10B981] focus:ring-1 focus:ring-[#10B981] transition-colors`}
              aria-label="Message input"
            />
          </div>
          <button
            type="button"
            onClick={handleSendMessage}
            disabled={!messageText.trim()}
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl transition-colors ${
              messageText.trim()
                ? sendActive
                : `${inputBg} border ${hairlineBorder} ${textMuted} cursor-not-allowed`
            }`}
            aria-label="Send message"
          >
            <Send className="h-4 w-4" strokeWidth={2} />
          </button>
        </div>
        <p className={`mt-2 text-center font-mono text-[11px] ${textMuted}`}>
          End-to-end encrypted · messages are not stored on the server
        </p>
      </footer>
    </div>
  );
}
