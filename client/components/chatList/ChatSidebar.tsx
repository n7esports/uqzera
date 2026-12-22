"use client";

import React, { useMemo } from "react";
import {
  Search,
  ShieldCheck,
  MessageCircle,
  BookOpen,
  UserPlus,
  ArrowLeft,
  Plus,
  Settings,
  Lock,
} from "lucide-react";
import { useChatStore } from "../../store/useChatStore";

interface ChatSidebarProps {
  onOpenChat: () => void;
  onOpenGuide: () => void;
}

function formatTimestamp(timestamp: number): string {
  const date = new Date(timestamp);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  if (diffMins < 1) return "Just now";
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString([], { month: "short", day: "numeric" });
}

export default function ChatSidebar({ onOpenChat, onOpenGuide }: ChatSidebarProps) {
  const {
    chats,
    activeChatId,
    pendingRequests,
    setActiveChat,
    setGuideActive,
    guideActive,
    searchQuery,
    setSearchQuery,
    acceptPendingRequest,
    dismissPendingRequest,
  } = useChatStore();

  const privateNotesId = useMemo(
    () => chats.find((c) => c.alias === "Private Notes")?.id ?? "private-notes",
    [chats]
  );

  const isNotesActive = activeChatId === privateNotesId;
  const regularChats = useMemo(
    () => chats.filter((c) => c.kind !== "notes"),
    [chats]
  );

  const filteredChats = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    if (!needle) return regularChats;
    return regularChats.filter(
      (chat) =>
        chat.alias.toLowerCase().includes(needle) ||
        chat.recipientPubKey.toLowerCase().includes(needle)
    );
  }, [regularChats, searchQuery]);

  const sidebarWidth = "w-[320px]";
  const sidebarBg = "bg-[var(--sidebar)]";
  const sidebarBorder = "border-[var(--border)]";
  const elevatedBg = "bg-[var(--surface)]";
  const inputBg = "bg-[var(--surface)]";
  const textPrimary = "text-[var(--text-primary)]";
  const textSecondary = "text-[var(--text-secondary)]";
  const textMuted = "text-[var(--text-muted)]";
  const placeholderText = "placeholder:text-[var(--text-secondary)]";
  const accent = "text-[var(--accent)]";
  const accentBg = "bg-[var(--selected)]";
  const accentBorder = "border-[var(--bubble-out-border)]";
  const hoverBg = "hover:bg-[var(--hover)]";
  const activeBg = "bg-[var(--selected)]";
  const actionBtnClass =
    "border-[var(--border-strong)] bg-[var(--surface)] text-[var(--text-primary)] hover:bg-[var(--hover)]";
  const acceptBtnClass =
    "bg-[var(--accent)] text-[var(--on-accent)] hover:bg-[var(--accent-hover)]";

  const showStandby = activeChatId === null && !guideActive;

  if (isNotesActive) {
    return null;
  }

  return (
    <aside
      aria-label="Chats sidebar"
      className={`hidden h-full min-h-0 ${sidebarWidth} shrink-0 flex-col overflow-hidden border-r ${sidebarBorder} ${sidebarBg} md:flex`}
    >
      <div className="px-4 pt-4 pb-3 shrink-0 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="h-8 w-8 shrink-0 flex items-center justify-center">
            <svg
              width="28"
              height="28"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              className={accent}
              aria-hidden="true"
            >
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
              <path d="M9 12l2 2 4-4" />
            </svg>
          </div>
          <span className={`font-sans font-bold text-lg tracking-tight ${textPrimary}`}>
            UQZERA
          </span>
        </div>
        <button
          type="button"
          onClick={() => {
            const st = useChatStore.getState();
            if (st.relayStatus !== "connected") {
              st.reconnectRelay();
            }
          }}
          title="Relay connection status (click to retry when offline)"
          className={`inline-flex shrink-0 items-center gap-1.5 px-2.5 py-0.5 rounded-full border ${sidebarBorder} text-[11px] font-medium ${textSecondary} hover:bg-[var(--hover)] transition-colors`}
        >
          <span
            className={`inline-flex rounded-full h-2 w-2 ${
              useChatStore.getState().relayStatus === "connected"
                ? "bg-[#10B981]"
                : useChatStore.getState().relayStatus === "connecting"
                  ? "bg-[#F59E0B]"
                  : "bg-[#6B7280]"
            }`}
          />
          {useChatStore.getState().relayStatus === "connected"
            ? "Connected"
            : useChatStore.getState().relayStatus === "connecting"
              ? "Reconnecting"
              : "Offline"}
        </button>
      </div>

      {pendingRequests.length > 0 && (
        <div className="px-4 pb-2 space-y-2">
          {pendingRequests.map((req) => (
            <div
              key={req.senderEncryptionPubKey}
              className={`rounded-lg border ${sidebarBorder} ${elevatedBg} p-3`}
            >
              <p className={`text-xs ${textSecondary}`}>
                New chat request from{" "}
                <span className="font-mono">{req.senderEncryptionPubKey.substring(0, 8)}...</span>
              </p>
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    void acceptPendingRequest(req.senderEncryptionPubKey);
                  }}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${acceptBtnClass}`}
                >
                  Accept
                </button>
                <button
                  type="button"
                  onClick={() => dismissPendingRequest(req.senderEncryptionPubKey)}
                  className={`rounded-md border ${sidebarBorder} px-2.5 py-1 text-xs ${textSecondary} ${hoverBg} transition-colors`}
                >
                  Dismiss
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="px-4 pb-3 shrink-0">
        <div className="relative">
          <Search
            className={`absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 ${textMuted}`}
            aria-hidden="true"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search or start new chat"
            aria-label="Search or start new chat"
            className={`w-full pl-10 pr-4 py-2 rounded-lg border border-[var(--border-strong)] ${inputBg} text-sm ${textPrimary} ${placeholderText} outline-none focus:border-[var(--accent)] focus:ring-1 focus:ring-[var(--accent)] transition-colors`}
          />
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto custom-scrollbar">
        {showStandby ? (
          <div className="flex min-h-[calc(100%-120px)] flex-col items-center justify-center px-6 py-8 text-center">
            <div
              className={`mb-6 flex h-16 w-16 items-center justify-center rounded-full border ${accentBorder} ${accentBg} ${accent}`}
            >
              <MessageCircle className="h-8 w-8" strokeWidth={2} aria-hidden="true" />
            </div>
            <h2 className={`mb-2 text-lg font-semibold ${textPrimary}`}>No active session</h2>
            <p className={`mb-6 max-w-xs text-sm ${textSecondary}`}>
              Select a thread to establish an E2EE channel.
            </p>
            <div className="flex flex-col gap-2 w-full max-w-xs">
              <button
                type="button"
                onClick={onOpenChat}
                className={`flex items-center justify-center gap-2 rounded-lg border px-4 py-2.5 text-sm font-medium transition-colors ${actionBtnClass}`}
              >
                <Plus className={`h-4 w-4 ${accent}`} strokeWidth={2} aria-hidden="true" />
                Start chat
              </button>
              <button
                type="button"
                onClick={() => setGuideActive(true)}
                className={`flex items-center justify-center gap-2 rounded-lg border px-4 py-2.5 text-sm font-medium transition-colors ${actionBtnClass}`}
              >
                <BookOpen className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                Setting up
              </button>
              <button
                type="button"
                onClick={onOpenGuide}
                className={`flex items-center justify-center gap-2 rounded-lg border px-4 py-2.5 text-sm font-medium transition-colors ${actionBtnClass}`}
              >
                <UserPlus className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                Add contact
              </button>
              <button
                type="button"
                onClick={onOpenGuide}
                className={`flex items-center justify-center gap-2 rounded-lg border px-4 py-2.5 text-sm font-medium transition-colors ${actionBtnClass}`}
              >
                <Settings className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                Guide
              </button>
            </div>
          </div>
        ) : (
          <>
            {filteredChats.length === 0 && !searchQuery && (
              <p className={`px-4 py-8 text-center text-sm ${textMuted}`}>No conversations yet</p>
            )}
            {filteredChats.length === 0 && searchQuery && (
              <p className={`px-4 py-8 text-center text-sm ${textMuted}`}>No matches found</p>
            )}
            {filteredChats.map((chat) => {
              const isActive = activeChatId === chat.id;
              return (
                <button
                  key={chat.id}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => setActiveChat(chat.id)}
                  className={`flex w-full flex-col gap-1 border-b border-b-[var(--border)] border-l-2 px-4 py-3 text-left transition-colors ${
                    isActive
                      ? `border-l-[var(--accent)] ${activeBg} ${textPrimary}`
                      : `border-l-transparent ${textSecondary} ${hoverBg}`
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div className="relative shrink-0">
                        <div
                          className={`h-10 w-10 rounded-full border ${accentBorder} flex items-center justify-center text-sm font-semibold ${accentBg} ${accent}`}
                        >
                          {chat.alias
                            .split(/\s+/)
                            .map((w) => w[0])
                            .join("")
                            .slice(0, 2)
                            .toUpperCase()}
                        </div>
                        {chat.kind === "direct" && (
                          <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full bg-[var(--accent)] border-2 border-[var(--sidebar)]" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`truncate text-sm font-medium ${isActive ? textPrimary : "text-[var(--text-body)]"}`}
                          >
                            {chat.alias}
                          </span>
                          {chat.pinned && (
                            <ShieldCheck
                              className={`h-3.5 w-3.5 flex-shrink-0 ${accent}`}
                              aria-label="Pinned"
                            />
                          )}
                        </div>
                        <div className={`flex items-center gap-2 text-[11px] ${textMuted}`}>
                          <span className="truncate font-mono text-[11px]">
                            {chat.recipientPubKey.substring(0, 12)}...
                          </span>
                        </div>
                      </div>
                    </div>
                    <span className={`flex shrink-0 font-mono text-[10px] ${textMuted}`}>
                      {formatTimestamp(chat.updatedAt)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className={`line-clamp-1 text-xs ${textMuted} truncate`}>
                      {chat.kind === "notes" ? "Private Notes" : "End-to-end encrypted"}
                    </span>
                  </div>
                </button>
              );
            })}
          </>
        )}
      </div>

      <div className={`shrink-0 border-t ${sidebarBorder} px-4 py-3`}>
        <div className={`flex items-center justify-between font-mono text-[10px] ${textMuted}`}>
          <span className="inline-flex items-center gap-1.5">
            <Lock className={`h-3 w-3 ${accent}`} aria-hidden="true" />
            E2EE relay only
          </span>
          <span>0 B stored</span>
        </div>
      </div>

      {!showStandby && !guideActive && (
        <div className="shrink-0 px-4 pb-4">
          <button
            type="button"
            onClick={() => setActiveChat(null)}
            className={`flex w-full items-center justify-center gap-2 rounded-lg border px-4 py-2.5 text-sm font-medium transition-colors ${actionBtnClass}`}
          >
            <ArrowLeft className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
            Back to chats
          </button>
        </div>
      )}
    </aside>
  );
}
