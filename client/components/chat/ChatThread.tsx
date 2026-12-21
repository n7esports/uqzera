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
  const { chats, messagesMap, ephemeralTtl, setEphemeralTtl, sendMessage } = useChatStore();

  const chat = chats.find((c) => c.id === chatId);
  const messages = useMemo(() => messagesMap[chatId] ?? [], [messagesMap, chatId]);
  const [messageText, setMessageText] = useState("");
  const [showTTLMenu, setShowTTLMenu] = useState(false);
  const [copiedId, setCopiedId] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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
    <div className="flex h-full min-h-0 flex-1 flex-col bg-[var(--canvas)]">
      {/* Chat Header */}
      <header className="shrink-0 h-[68px] flex items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--subbar)] px-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBackToChats}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--hover)] transition-colors md:hidden"
            aria-label="Back to chats"
          >
            <ArrowLeft className="h-5 w-5" strokeWidth={2} />
          </button>
          <div className="h-10 w-10 shrink-0 rounded-full border border-[var(--bubble-out-border)] flex items-center justify-center text-sm font-semibold bg-[var(--selected)] text-[var(--accent)]">
            {chat.alias
              .split(/\s+/)
              .map((w) => w[0])
              .join("")
              .slice(0, 2)
              .toUpperCase()}
          </div>
          <div className="min-w-0">
            <h3 className="truncate text-[15px] font-semibold text-[var(--text-primary)]">{chat.alias}</h3>
            <div className="flex items-center gap-2 text-[11px]">
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-[var(--bubble-out-border)] text-[10px] font-medium bg-[var(--selected)] text-[var(--accent)]">
                <Shield className="h-2.5 w-2.5" aria-hidden="true" />
                E2EE Active
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* Share ID */}
          <div className="hidden md:flex items-center gap-1.5">
            <span className="font-mono text-xs text-[var(--text-secondary)] bg-[var(--surface-subtle)] border border-[var(--border)] px-2 py-1 rounded-md">
              {chat.recipientPubKey.substring(0, 16)}...
            </span>
            <button
              type="button"
              onClick={handleCopyShareId}
              className="p-1.5 rounded-md text-[var(--text-secondary)] hover:text-[var(--accent)] hover:bg-[var(--hover)] transition-colors"
              aria-label="Copy Share ID"
            >
              {copiedId ? (
                <Check className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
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
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--hover)] transition-colors"
              aria-label="Self-destruct timer"
            >
              <Clock className={`h-3.5 w-3.5 ${ephemeralTtl > 0 ? "text-[var(--accent)]" : "text-[var(--text-secondary)]"}`} aria-hidden="true" />
              <span className={ephemeralTtl > 0 ? "font-mono text-[var(--accent)]" : ""}>
                {ephemeralTtl > 0 ? formatTTL(ephemeralTtl) : "Off"}
              </span>
            </button>
            {showTTLMenu && (
              <div
                data-menu-surface="true"
                className="absolute right-0 top-full mt-1.5 z-20 rounded-lg border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-menu)] text-[var(--text-primary)] py-1 min-w-[100px]"
              >
                {TTL_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      setEphemeralTtl(opt.value);
                      setShowTTLMenu(false);
                    }}
                    className={`w-full px-3 py-2 text-left text-xs font-mono transition-colors hover:bg-[var(--hover)] ${
                      ephemeralTtl === opt.value ? "bg-[var(--selected)] text-[var(--accent)] font-semibold" : "text-[var(--text-primary)]"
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
            className="hidden md:flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--text-primary)] text-xs font-medium hover:bg-[var(--hover)] transition-colors"
          >
            <Shield className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
            Verify key
          </button>
        </div>
      </header>

      {/* Encryption Notice */}
      <div className="shrink-0 border-b border-[var(--border)] bg-[var(--selected)] px-4 py-2">
        <p className="text-xs text-[var(--accent)] flex items-center gap-1.5">
          <AlertCircle className="h-3.5 w-3.5 flex-shrink-0" aria-hidden="true" />
          Messages are encrypted on-device before relay. The backend handles P2P routing only and never stores message history.
        </p>
      </div>

      {/* Message Feed */}
      <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4 custom-scrollbar">
        {messages.length === 0 && (
          <div className="flex h-full items-center justify-center">
            <p className="text-center text-sm text-[var(--text-secondary)]">No messages yet. Start the conversation.</p>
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
                  ? "bg-[var(--bubble-out)] border-[var(--bubble-out-border)] text-[var(--bubble-out-text)] rounded-br-md"
                  : "bg-[var(--surface)] border-[var(--border)] text-[var(--text-primary)] rounded-bl-md"
              }`}
            >
              <p className="text-sm whitespace-pre-wrap break-words leading-relaxed">{msg.content}</p>
              <div className="mt-1.5 flex items-center justify-end gap-1.5 text-[10px]">
                <span className={`font-mono ${msg.outgoing ? "text-[var(--accent)]" : "text-[var(--text-secondary)]"}`}>
                  {formatTime(msg.timestamp)}
                </span>
                {msg.outgoing && (
                  <>
                    {msg.status === "sent" && (
                      <Check className="h-3.5 w-3.5 text-[var(--accent)]" strokeWidth={2} aria-label="Sent" />
                    )}
                    {msg.status === "delivered" && (
                      <CheckCheck className="h-3.5 w-3.5 text-[var(--accent)]" strokeWidth={2} aria-label="Delivered" />
                    )}
                    {msg.status === "read" && (
                      <CheckCheck
                        className="h-3.5 w-3.5 text-[var(--accent-soft)]"
                        strokeWidth={2}
                        aria-label="Read"
                      />
                    )}
                    {msg.ephemeralTimer && msg.ephemeralTimer > 0 && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-mono text-[10px] font-medium bg-[var(--selected)] text-[var(--accent)]">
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
      <footer className="shrink-0 border-t border-[var(--border)] bg-[var(--composer-dock)] px-4 py-3">
        <div className="flex items-end gap-2">
          <div className="relative flex-1">
            <textarea
              value={messageText}
              onChange={(e) => setMessageText(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Write an end-to-end encrypted message…"
              rows={1}
              className="w-full min-h-[44px] max-h-[120px] px-4 py-3 rounded-xl border border-[var(--border-strong)] bg-[var(--composer-input)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] outline-none resize-none focus:border-[var(--accent)] focus:ring-1 focus:ring-[var(--accent)] transition-colors"
              aria-label="Message input"
            />
          </div>
          <button
            type="button"
            onClick={handleSendMessage}
            disabled={!messageText.trim()}
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl transition-colors ${
              messageText.trim()
                ? "bg-[var(--accent)] text-[var(--on-accent)] hover:bg-[var(--accent-hover)]"
                : "bg-[var(--surface-subtle)] border border-[var(--border)] text-[var(--text-disabled)] cursor-not-allowed"
            }`}
            aria-label="Send message"
          >
            <Send className="h-4 w-4" strokeWidth={2} />
          </button>
        </div>
        <p className="mt-2 text-center font-mono text-[11px] text-[var(--text-secondary)]">
          End-to-end encrypted · messages are not stored on the server
        </p>
      </footer>
    </div>
  );
}
