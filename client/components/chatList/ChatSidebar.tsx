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
import { useTheme } from "../providers/ThemeProvider";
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
  const { theme } = useTheme();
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

  const isLight = theme === "light";
  const sidebarWidth = isLight ? "w-[320px]" : "w-[310px]";
  const sidebarBg = isLight ? "bg-white" : "bg-[#0A0D14]";
  const sidebarBorder = isLight ? "border-[#E5E7EB]" : "border-white/[0.08]";
  const elevatedBg = isLight ? "bg-[#F8F9FB]" : "bg-[#121824]";
  const inputBg = isLight ? "bg-[#F8F9FB]" : "bg-[#121824]";
  const textPrimary = isLight ? "text-[#111827]" : "text-[#F3F4F6]";
  const textSecondary = isLight ? "text-[#4B5563]" : "text-[#9CA3AF]";
  const textMuted = isLight ? "text-[#6B7280]" : "text-[#6B7280]";
  const placeholderText = isLight ? "placeholder:text-[#9CA3AF]" : "placeholder:text-[#6B7280]";
  const accent = isLight ? "text-[#0F766E]" : "text-[#10B981]";
  const accentBg = isLight ? "bg-[#E6F4F2]" : "bg-[#10B981]/12";
  const accentBorder = isLight ? "border-[#0F766E]/25" : "border-[#10B981]/30";
  const hoverBg = isLight ? "hover:bg-[#F8F9FB]" : "hover:bg-white/[0.04]";
  const activeBg = isLight ? "bg-[#E6F4F2]" : "bg-[#10B981]/10";
  const actionBtnClass = isLight
    ? "border-[#E5E7EB] bg-[#F8F9FB] text-[#111827] hover:bg-[#E5E7EB]/60"
    : "border-white/[0.08] bg-[#121824] text-[#F3F4F6] hover:bg-[#161E2C] hover:border-[#10B981]/30";
  const acceptBtnClass = isLight
    ? "bg-[#0F766E] text-white hover:bg-[#0D6560]"
    : "bg-[#10B981] text-[#080C14] hover:bg-[#34D399]";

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
        <span
          className={`inline-flex shrink-0 items-center gap-1.5 px-2 py-0.5 rounded-full border ${accentBorder} font-mono text-[10px] font-medium ${accentBg} ${accent}`}
        >
          <span className="relative flex h-1.5 w-1.5">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-current opacity-75" />
            <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-current" />
          </span>
          P2P Relay
        </span>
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
            className={`w-full pl-10 pr-4 py-2 rounded-lg border ${sidebarBorder} ${inputBg} text-sm ${textPrimary} ${placeholderText} outline-none focus:border-[#10B981] focus:ring-1 focus:ring-[#10B981] transition-colors`}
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
                  className={`flex w-full flex-col gap-1 border-b border-l-2 ${sidebarBorder} px-4 py-3 text-left transition-colors ${
                    isActive
                      ? `${isLight ? "border-l-[#0F766E]" : "border-l-[#10B981]"} ${activeBg} ${textPrimary}`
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
                          <span
                            className={`absolute bottom-0 right-0 h-3 w-3 rounded-full bg-[#10B981] border-2 ${
                              isLight ? "border-white" : "border-[#0A0D14]"
                            }`}
                          />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`truncate text-sm font-medium ${isActive ? textPrimary : textSecondary}`}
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
