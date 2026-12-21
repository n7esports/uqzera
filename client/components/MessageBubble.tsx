"use client";

import React, { memo, useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  ChevronDown,
  Copy,
  FilePlus2,
  Pin,
  PinOff,
  Plus,
  Reply,
  Smile,
  Star,
  Trash2,
} from "lucide-react";
import { useChatStore } from "../store/useChatStore";
import { useSettingsStore, type DensityMode, type CornerMode } from "../store/useSettingsStore";
import { type ChatMessage } from "../types/index";
import { ClockPendingIcon } from "./icons/outline/ClockPendingIcon";
import { SingleTickSentIcon } from "./icons/outline/SingleTickSentIcon";
import { DoubleTickReadIcon } from "./icons/outline/DoubleTickReadIcon";
import { BlueTicksDeliveredIcon } from "./icons/outline/BlueTicksDeliveredIcon";
import { FailedMessageIcon } from "./icons/outline/FailedMessageIcon";

type DisplayStatus = ChatMessage["status"] | "failed";

const PRIMARY_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🙏"];
const EXTRA_REACTIONS = ["🔥", "🎉", "👏", "🤔", "👀", "💯"];

function formatEphemeral(seconds: number): string {
  if (seconds >= 3600) return `${Math.ceil(seconds / 3600)}h`;
  if (seconds >= 60) return `${Math.ceil(seconds / 60)}m`;
  return `${Math.max(0, Math.round(seconds))}s`;
}

function EphemeralRing({ seconds, isLight }: { seconds: number; isLight: boolean }) {
  const radius = 5;
  const circumference = 2 * Math.PI * radius;
  const maxRef = seconds > 3600 ? 86400 : seconds > 300 ? 3600 : 300;
  const ratio = Math.min(1, Math.max(0.08, seconds / maxRef));
  const dashOffset = circumference * (1 - ratio);
  const strokeColor = isLight ? "#0F766E" : "#10B981";

  return (
    <span
      className={`inline-flex items-center gap-1 font-mono text-[10px] tabular-nums ${
        isLight ? "text-[#0F766E]" : "text-[#10B981]"
      }`}
      title={`Self-destructs in ${formatEphemeral(seconds)}`}
      aria-label={`Self-destructs in ${formatEphemeral(seconds)}`}
    >
      <svg width="12" height="12" viewBox="0 0 12 12" className="-rotate-90" aria-hidden="true">
        <circle
          cx="6"
          cy="6"
          r={radius}
          fill="none"
          stroke={isLight ? "rgba(15, 118, 110, 0.2)" : "rgba(16, 185, 129, 0.2)"}
          strokeWidth="1.5"
        />
        <circle
          cx="6"
          cy="6"
          r={radius}
          fill="none"
          stroke={strokeColor}
          strokeWidth="1.5"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          strokeLinecap="round"
        />
      </svg>
      <span>{formatEphemeral(seconds)}</span>
    </span>
  );
}

function DeliveryStatus({ status, isLight }: { status: DisplayStatus; isLight: boolean }) {
  const mutedColor = isLight ? "text-[#6B7280]" : "text-[#9CA3AF]";
  const deliveredColor = isLight ? "text-[#0F766E]" : "text-[#10B981]";
  const readColor = isLight ? "text-[#0F766E]" : "text-[#34D399]";

  const indicators = {
    queued: {
      label: "Sending",
      className: mutedColor,
      icon: <ClockPendingIcon width={14} height={14} />,
    },
    relayAccepted: {
      label: "Relay accepted",
      className: mutedColor,
      icon: <DoubleTickReadIcon width={14} height={14} />,
    },
    sent: {
      label: "Sent",
      className: mutedColor,
      icon: <SingleTickSentIcon width={14} height={14} />,
    },
    delivered: {
      label: "Delivered",
      className: deliveredColor,
      icon: <BlueTicksDeliveredIcon width={14} height={14} />,
    },
    read: {
      label: "Read",
      className: readColor,
      icon: <DoubleTickReadIcon width={14} height={14} />,
    },
    failed: {
      label: "Failed to send",
      className: "text-red-500",
      icon: <FailedMessageIcon width={14} height={14} />,
    },
  } satisfies Record<DisplayStatus, { label: string; className: string; icon: React.ReactNode }>;
  const indicator = indicators[status];

  return (
    <span
      role="img"
      aria-label={indicator.label}
      className={indicator.className}
      title={indicator.label}
    >
      {indicator.icon}
    </span>
  );
}

function MessageBubble({
  message,
  isMe,
  senderAlias,
  selectMode = false,
  selected = false,
  onToggleSelect,
}: {
  message: ChatMessage;
  isMe: boolean;
  senderAlias?: string;
  selectMode?: boolean;
  selected?: boolean;
  onToggleSelect?: (_id: string) => void;
}) {
  const theme = useSettingsStore((s) => s.theme);
  const density = useSettingsStore((s) => s.density);
  const corners = useSettingsStore((s) => s.corners);
  const monospaceKeys = useSettingsStore((s) => s.monospaceKeys);

  const [menuOpen, setMenuOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [expandedPicker, setExpandedPicker] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!menuOpen && !pickerOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
        setPickerOpen(false);
        setExpandedPicker(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMenuOpen(false);
        setPickerOpen(false);
        setExpandedPicker(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [menuOpen, pickerOpen]);

  const isLight = theme === "light";
  const alignment = isMe ? "justify-end" : "justify-start";

  const bubbleBg = isLight
    ? isMe
      ? "bg-[#E6F4F1]"
      : "bg-white"
    : isMe
      ? "bg-[#0F766E]/20"
      : "bg-[#121824]";
  const bubbleBorder = isLight
    ? isMe
      ? "border border-[#B2DFDB]"
      : "border border-[#E5E7EB]"
    : isMe
      ? "border border-[#10B981]/25"
      : "border border-white/[0.08]";
  const textPrimary = isLight ? "text-[#111827]" : "text-[#F3F4F6]";
  const textSecondary = isLight ? "text-[#4B5563]" : "text-[#9CA3AF]";
  const accent = isLight ? "text-[#0F766E]" : "text-[#10B981]";
  const menuBg = isLight ? "bg-white" : "bg-[#121824]";
  const menuBorder = isLight ? "border-[#E5E7EB]" : "border-white/[0.08]";
  const dividerColor = isLight ? "bg-[#E5E7EB]" : "bg-white/[0.08]";
  const hoverBg = isLight ? "hover:bg-[#F3F4F6]" : "hover:bg-white/[0.06]";
  const replyBoxBg = isLight ? "bg-black/[0.04] border-[#B2DFDB]" : "bg-[#080C14]/70 border-white/[0.08]";

  const radiusMap: Record<CornerMode, string> = {
    rounded: isMe ? "rounded-xl rounded-tr-sm rounded-br-xl" : "rounded-xl rounded-tl-sm rounded-bl-xl",
    crisp: "rounded-none",
  };
  const bubbleRadius = radiusMap[corners] || radiusMap.rounded;

  const densityMap: Record<DensityMode, string> = {
    compact: "px-2.5 py-1.5 text-xs",
    standard: "px-3.5 py-2 text-sm",
  };
  const densityClass = densityMap[density] || densityMap.standard;

  const maxWidthMap: Record<DensityMode, string> = {
    compact: "max-w-[68%]",
    standard: "max-w-[75%]",
  };
  const maxWidthClass = maxWidthMap[density] || maxWidthMap.standard;

  const minWidthMap: Record<DensityMode, string> = {
    compact: "min-w-[60px]",
    standard: "min-w-[80px]",
  };
  const minWidthClass = minWidthMap[density] || minWidthMap.standard;

  const status = message.status as DisplayStatus;
  const replyAuthor = isMe ? "You" : senderAlias || message.senderPubKey.slice(0, 8) || "Contact";

  const handleReact = (emoji: string) => {
    useChatStore.getState().toggleMessageReaction(message.chatId, message.id, emoji);
    setPickerOpen(false);
    setExpandedPicker(false);
    setMenuOpen(false);
  };

  const handleReply = () => {
    useChatStore.getState().setReplyTo({
      id: message.id,
      alias: replyAuthor,
      excerpt: message.content,
    });
    setMenuOpen(false);
    setPickerOpen(false);
  };

  const handleCopy = () => {
    void navigator.clipboard.writeText(message.content);
    useChatStore.getState().showToast({
      id: crypto.randomUUID(),
      message: "Message copied",
      type: "info",
    });
    setMenuOpen(false);
  };

  const handleAddToNote = () => {
    const title = `From ${replyAuthor}`;
    void useChatStore.getState().createNote(title, message.content, false).then(() => {
      useChatStore.getState().showToast({
        id: crypto.randomUUID(),
        message: "Saved to Private Notes",
        type: "success",
      });
    });
    setMenuOpen(false);
  };

  const handlePointerDown = () => {
    if (selectMode) return;
    holdTimerRef.current = setTimeout(() => {
      setPickerOpen(true);
      setMenuOpen(true);
    }, 450);
  };

  const clearHold = () => {
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  };

  const reactions = Array.isArray(message.reactions) ? message.reactions : [];

  return (
    <div
      ref={containerRef}
      className={`group relative flex items-center ${alignment} gap-2 ${
        selectMode ? "cursor-pointer" : ""
      }`}
      onClick={() => {
        if (selectMode && onToggleSelect) {
          onToggleSelect(message.id);
        }
      }}
      onContextMenu={(e) => {
        if (selectMode) return;
        e.preventDefault();
        setPickerOpen(true);
        setMenuOpen(true);
      }}
      onPointerDown={handlePointerDown}
      onPointerUp={clearHold}
      onPointerLeave={clearHold}
      onPointerCancel={clearHold}
    >
      {selectMode && (
        <input
          type="checkbox"
          checked={selected}
          onChange={() => onToggleSelect?.(message.id)}
          onClick={(e) => e.stopPropagation()}
          aria-label="Select message"
          className="h-4 w-4 shrink-0 rounded accent-[#0F766E] cursor-pointer"
        />
      )}

      {/* Hover triggers for outgoing messages (left of bubble) */}
      {isMe && !selectMode && (
        <div
          className={`flex items-center gap-0.5 transition-opacity ${
            menuOpen || pickerOpen ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus-within:opacity-100"
          }`}
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setPickerOpen((o) => !o);
              setMenuOpen(false);
            }}
            aria-label="React to message"
            className={`flex h-7 w-7 items-center justify-center rounded-full border-0 bg-transparent ${textSecondary} ${hoverBg} transition-colors`}
          >
            <Smile className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setMenuOpen((o) => !o);
              setPickerOpen(false);
            }}
            aria-label="Message actions"
            className={`flex h-7 w-7 items-center justify-center rounded-full border-0 bg-transparent ${textSecondary} ${hoverBg} transition-colors`}
          >
            <ChevronDown className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      <div className={`relative flex flex-col ${isMe ? "items-end" : "items-start"} ${maxWidthClass}`}>
        {/* Floating reaction pill */}
        {pickerOpen && (
          <div
            onClick={(e) => e.stopPropagation()}
            className={`absolute -top-11 ${isMe ? "right-0" : "left-0"} z-30 flex items-center gap-0.5 rounded-full border ${menuBorder} ${menuBg} px-1.5 py-1 shadow-lg`}
          >
            {PRIMARY_REACTIONS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => handleReact(emoji)}
                className={`flex h-7 w-7 items-center justify-center rounded-full text-sm transition-transform hover:scale-110 ${hoverBg}`}
                aria-label={`React with ${emoji}`}
              >
                {emoji}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setExpandedPicker((v) => !v)}
              aria-label="More reactions"
              className={`flex h-7 w-7 items-center justify-center rounded-full border-0 bg-transparent ${textSecondary} ${hoverBg} transition-colors`}
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            {expandedPicker && (
              <div
                className={`absolute top-full mt-1 ${isMe ? "right-0" : "left-0"} z-40 flex items-center gap-0.5 rounded-full border ${menuBorder} ${menuBg} px-1.5 py-1 shadow-lg`}
              >
                {EXTRA_REACTIONS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => handleReact(emoji)}
                    className={`flex h-7 w-7 items-center justify-center rounded-full text-sm transition-transform hover:scale-110 ${hoverBg}`}
                    aria-label={`React with ${emoji}`}
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Message context menu */}
        {menuOpen && (
          <div
            role="menu"
            onClick={(e) => e.stopPropagation()}
            className={`absolute top-full mt-1 ${isMe ? "right-0" : "left-0"} z-30 w-48 rounded-xl border ${menuBorder} ${menuBg} py-1.5 shadow-xl`}
          >
            <button
              type="button"
              role="menuitem"
              onClick={handleReply}
              className={`flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-xs ${textPrimary} ${hoverBg} transition-colors`}
            >
              <Reply className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Reply</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={handleCopy}
              className={`flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-xs ${textPrimary} ${hoverBg} transition-colors`}
            >
              <Copy className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Copy</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                useChatStore.getState().toggleMessagePin(message.chatId, message.id);
                setMenuOpen(false);
              }}
              className={`flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-xs ${textPrimary} ${hoverBg} transition-colors`}
            >
              {message.pinned ? (
                <PinOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <Pin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              )}
              <span>{message.pinned ? "Unpin" : "Pin"}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                useChatStore.getState().toggleMessageStar(message.chatId, message.id);
                setMenuOpen(false);
              }}
              className={`flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-xs ${textPrimary} ${hoverBg} transition-colors`}
            >
              <Star
                className={`h-3.5 w-3.5 shrink-0 ${message.starred ? `${accent} fill-current` : ""}`}
                aria-hidden="true"
              />
              <span>{message.starred ? "Unstar" : "Star"}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={handleAddToNote}
              className={`flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-xs ${textPrimary} ${hoverBg} transition-colors`}
            >
              <FilePlus2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Add text to note</span>
            </button>

            <div className={`my-1 h-px ${dividerColor}`} role="separator" />

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                useChatStore.getState().deleteMessage(message.chatId, message.id, "me");
                setMenuOpen(false);
              }}
              className={`flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-xs text-red-500 ${hoverBg} transition-colors`}
            >
              <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Delete for me</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                useChatStore.getState().deleteMessage(message.chatId, message.id, "everyone");
                setMenuOpen(false);
              }}
              className={`flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-xs text-red-500 ${hoverBg} transition-colors`}
            >
              <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Delete for everyone</span>
            </button>
          </div>
        )}

        <motion.div
          className={`inline-flex flex-col ${bubbleRadius} ${densityClass} ${minWidthClass} ${bubbleBg} ${bubbleBorder} break-words ${textPrimary} w-fit`}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.14 }}
          drag={isMe && !selectMode ? "x" : false}
          dragConstraints={{ left: 0, right: 0 }}
          onDragEnd={(_, info) => {
            if (isMe && info.offset.x < -50) {
              handleReply();
            }
          }}
        >
          {message.replyTo && (
            <div className={`mb-2 rounded-lg border-l-2 border ${replyBoxBg} px-2.5 py-1.5`}>
              <p className={`font-mono text-[10px] font-medium ${accent}`}>
                {message.replyTo.alias}
              </p>
              <p className={`line-clamp-1 text-xs ${textSecondary}`}>
                {message.replyTo.excerpt}
              </p>
            </div>
          )}

          <p
            className={`whitespace-pre-wrap break-words leading-relaxed ${textPrimary} ${
              monospaceKeys ? "font-mono" : ""
            }`}
          >
            {message.content}
          </p>

          <div className="mt-1 flex items-center justify-end gap-1.5">
            {message.pinned && (
              <Pin className={`h-2.5 w-2.5 ${textSecondary}`} aria-label="Pinned" />
            )}
            {message.starred && (
              <Star className={`h-2.5 w-2.5 ${accent} fill-current`} aria-label="Starred" />
            )}
            {message.ephemeralTimer && message.ephemeralTimer > 0 && (
              <EphemeralRing seconds={message.ephemeralTimer} isLight={isLight} />
            )}
            <span className={`font-mono text-[10px] ${textSecondary} tabular-nums`}>
              {new Date(message.timestamp).toLocaleTimeString([], {
                hour: "numeric",
                minute: "2-digit",
                hour12: true,
              })}
            </span>
            {isMe && <DeliveryStatus status={status} isLight={isLight} />}
          </div>
        </motion.div>

        {/* Reaction chips */}
        {reactions.length > 0 && (
          <div className={`mt-1 flex flex-wrap gap-1 ${isMe ? "justify-end" : "justify-start"}`}>
            {reactions.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleReact(emoji);
                }}
                className={`inline-flex items-center rounded-full border ${menuBorder} ${menuBg} px-1.5 py-0.5 text-xs shadow-sm transition-transform hover:scale-105`}
                aria-label={`Remove ${emoji} reaction`}
              >
                {emoji}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Hover triggers for incoming messages (right of bubble) */}
      {!isMe && !selectMode && (
        <div
          className={`flex items-center gap-0.5 transition-opacity ${
            menuOpen || pickerOpen ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus-within:opacity-100"
          }`}
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setPickerOpen((o) => !o);
              setMenuOpen(false);
            }}
            aria-label="React to message"
            className={`flex h-7 w-7 items-center justify-center rounded-full border-0 bg-transparent ${textSecondary} ${hoverBg} transition-colors`}
          >
            <Smile className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setMenuOpen((o) => !o);
              setPickerOpen(false);
            }}
            aria-label="Message actions"
            className={`flex h-7 w-7 items-center justify-center rounded-full border-0 bg-transparent ${textSecondary} ${hoverBg} transition-colors`}
          >
            <ChevronDown className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}

export default memo(MessageBubble);
