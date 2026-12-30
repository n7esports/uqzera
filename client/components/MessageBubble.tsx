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
import { parseSafeMarkdown } from "../lib/safeMarkdown";
import { validateSafeExternalUrl } from "../lib/securityHardening";
import { applyPollVote, parsePollMessage, type PollPayload } from "../lib/slashCommands";
import { ClockPendingIcon } from "./icons/outline/ClockPendingIcon";
import { SingleTickSentIcon } from "./icons/outline/SingleTickSentIcon";
import { DoubleTickReadIcon } from "./icons/outline/DoubleTickReadIcon";
import { FailedMessageIcon } from "./icons/outline/FailedMessageIcon";

const EXTERNAL_URL_RE = /((?:https?|mailto|javascript|data|vbscript):[^\s<>]+)/gi;

function renderTextWithSafeLinks(text: string): React.ReactNode {
  if (!EXTERNAL_URL_RE.test(text)) return text;
  EXTERNAL_URL_RE.lastIndex = 0;
  const parts = text.split(EXTERNAL_URL_RE);
  return parts.map((part, idx) => {
    if (idx % 2 === 1) {
      const safeHref = validateSafeExternalUrl(part);
      if (safeHref) {
        return (
          <a
            key={idx}
            href={safeHref}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="underline underline-offset-2 hover:opacity-80"
          >
            {part}
          </a>
        );
      }
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

type DisplayStatus = ChatMessage["status"] | "failed";

const PRIMARY_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🙏"];
const EXTRA_REACTIONS = ["🔥", "🎉", "👏", "🤔", "👀", "💯"];

function formatEphemeral(seconds: number): string {
  if (seconds >= 3600) return `${Math.ceil(seconds / 3600)}h`;
  if (seconds >= 60) return `${Math.ceil(seconds / 60)}m`;
  return `${Math.max(0, Math.round(seconds))}s`;
}

function TimestampClock({
  timestamp,
  ephemeralSeconds,
  hour12 = true,
}: {
  timestamp: number;
  ephemeralSeconds?: number;
  hour12?: boolean;
}) {
  const formattedTime = new Date(timestamp).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
    hour12,
  });

  if (ephemeralSeconds && ephemeralSeconds > 0) {
    const radius = 4.6;
    const circumference = 2 * Math.PI * radius;
    const maxRef = ephemeralSeconds > 3600 ? 86400 : ephemeralSeconds > 300 ? 3600 : 300;
    const ratio = Math.min(1, Math.max(0.08, ephemeralSeconds / maxRef));
    const dashOffset = circumference * (1 - ratio);
    const ttlLabel = formatEphemeral(ephemeralSeconds);
    const title = `Disappears in ${ttlLabel} · Sent ${formattedTime}`;

    return (
      <span
        className="inline-flex items-center gap-1 text-[11px] font-normal tabular-nums text-[var(--text-secondary)]"
        title={title}
        aria-label={title}
      >
        <svg
          width="12"
          height="12"
          viewBox="0 0 12 12"
          fill="none"
          aria-hidden="true"
          className="shrink-0"
        >
          <circle
            cx="6"
            cy="6"
            r={radius}
            stroke="var(--border-strong)"
            strokeWidth="1.5"
          />
          <circle
            cx="6"
            cy="6"
            r={radius}
            stroke="var(--accent)"
            strokeWidth="1.5"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            strokeLinecap="round"
            transform="rotate(-90 6 6)"
          />
          <path
            d="M6 3.5V6L7.6 7"
            stroke="var(--accent)"
            strokeWidth="1.25"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        <span className="text-[10px] text-[var(--accent)]">{ttlLabel}</span>
        <span>{formattedTime}</span>
      </span>
    );
  }

  return (
    <span
      className="inline-flex items-center gap-1 text-[11px] font-normal tabular-nums text-[var(--text-secondary)]"
      title={`Sent ${new Date(timestamp).toLocaleString()}`}
    >
      <svg
        width="12"
        height="12"
        viewBox="0 0 12 12"
        fill="none"
        aria-hidden="true"
        className="shrink-0 opacity-75"
      >
        <circle cx="6" cy="6" r="4.6" stroke="currentColor" strokeWidth="1.5" />
        <path
          d="M6 3.5V6L7.7 7.1"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <span>{formattedTime}</span>
    </span>
  );
}

function DeliveryStatus({ status }: { status: DisplayStatus }) {
  const indicators = {
    queued: {
      label: "Sending",
      className: "inline-flex items-center text-[var(--text-secondary)]",
      icon: <ClockPendingIcon width={13} height={13} />,
    },
    relayAccepted: {
      label: "Sent",
      className: "inline-flex items-center text-[var(--text-secondary)]",
      icon: <SingleTickSentIcon width={14} height={14} />,
    },
    sent: {
      label: "Sent",
      className: "inline-flex items-center text-[var(--text-secondary)]",
      icon: <SingleTickSentIcon width={14} height={14} />,
    },
    delivered: {
      label: "Delivered",
      className: "inline-flex items-center text-[var(--text-secondary)]",
      icon: <DoubleTickReadIcon width={15} height={15} />,
    },
    read: {
      label: "Read",
      className: "inline-flex items-center text-[var(--tick-read)]",
      icon: <DoubleTickReadIcon width={15} height={15} />,
    },
    failed: {
      label: "Failed to send",
      className: "inline-flex items-center text-[var(--danger)]",
      icon: <FailedMessageIcon width={14} height={14} />,
    },
  } satisfies Record<DisplayStatus, { label: string; className: string; icon: React.ReactNode }>;
  const indicator = indicators[status];

  return (
    <span
      role="img"
      data-delivery-status={status}
      aria-label={indicator.label}
      className={indicator.className}
      title={indicator.label}
    >
      {indicator.icon}
    </span>
  );
}

const LONG_PRESS_MS = 420;
const MOVE_CANCEL_THRESHOLD = 8;

function MessageBubble({
  message,
  isMe,
  senderAlias,
  selectMode = false,
  selected = false,
  onToggleSelect,
  isFocused = false,
  onRequestFocus,
  onDismissFocus,
}: {
  message: ChatMessage;
  isMe: boolean;
  senderAlias?: string;
  selectMode?: boolean;
  selected?: boolean;
  onToggleSelect?: (_id: string) => void;
  isFocused?: boolean;
  onRequestFocus?: (_id: string) => void;
  onDismissFocus?: () => void;
}) {
  const density = useSettingsStore((s) => s.density);
  const corners = useSettingsStore((s) => s.corners);
  const monospaceKeys = useSettingsStore((s) => s.monospaceKeys);
  const inlineMarkdown = useSettingsStore((s) => s.inlineMarkdown);
  const timestampFormat = useSettingsStore((s) => s.timestampFormat);

  const [menuOpen, setMenuOpen] = useState(false);
  const [menuUpward, setMenuUpward] = useState(true);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [expandedPicker, setExpandedPicker] = useState(false);
  const [localFocused, setLocalFocused] = useState(false);
  const [localPollOverride, setLocalPollOverride] = useState<PollPayload | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const computeMenuUpward = () => {
    if (typeof window === "undefined" || !containerRef.current) return true;
    const rect = containerRef.current.getBoundingClientRect();
    const viewportH = window.innerHeight || 700;
    const spaceBelow = viewportH - rect.bottom;
    // Default upward whenever in lower 60% of viewport or lacking 260px clearance below
    return rect.top > viewportH * 0.4 || spaceBelow < 260;
  };
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pointerOriginRef = useRef<{ x: number; y: number } | null>(null);
  const prevFocusedRef = useRef(isFocused);

  const controlledFocus = Boolean(onRequestFocus);
  const focused = controlledFocus ? isFocused : localFocused;

  const dismissAll = () => {
    setMenuOpen(false);
    setPickerOpen(false);
    setExpandedPicker(false);
    if (controlledFocus) {
      onDismissFocus?.();
    } else {
      setLocalFocused(false);
    }
  };

  useEffect(() => {
    if (prevFocusedRef.current && !isFocused) {
      setMenuOpen(false);
      setPickerOpen(false);
      setExpandedPicker(false);
    }
    prevFocusedRef.current = isFocused;
  }, [isFocused]);

  useEffect(() => {
    if (!menuOpen && !pickerOpen && !focused) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
        setPickerOpen(false);
        setExpandedPicker(false);
        if (controlledFocus) {
          onDismissFocus?.();
        } else {
          setLocalFocused(false);
        }
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMenuOpen(false);
        setPickerOpen(false);
        setExpandedPicker(false);
        if (controlledFocus) {
          onDismissFocus?.();
        } else {
          setLocalFocused(false);
        }
      }
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [menuOpen, pickerOpen, focused, controlledFocus, onDismissFocus]);

  useEffect(() => {
    return () => {
      if (holdTimerRef.current) {
        clearTimeout(holdTimerRef.current);
      }
    };
  }, []);

  const alignment = isMe ? "justify-end" : "justify-start";

  const bubbleClasses = isMe
    ? "bg-[var(--bubble-out)] border border-[var(--bubble-out-border)] text-[var(--bubble-out-text)]"
    : "bg-[var(--surface)] border border-[var(--bubble-in-border)] text-[var(--text-primary)]";

  const radiusMap: Record<CornerMode, string> = {
    rounded: isMe ? "rounded-xl rounded-tr-sm rounded-br-xl" : "rounded-xl rounded-tl-sm rounded-bl-xl",
    crisp: "rounded-none",
  };
  const bubbleRadius = radiusMap[corners] || radiusMap.rounded;

  const densityMap: Record<DensityMode, string> = {
    compact: "px-3 py-2 text-xs",
    standard: "px-3.5 py-2.5 text-sm",
  };
  const densityClass = densityMap[density] || densityMap.standard;

  const maxWidthMap: Record<DensityMode, string> = {
    compact: "max-w-[68%] sm:max-w-[460px]",
    standard: "max-w-[75%] sm:max-w-[520px]",
  };
  const maxWidthClass = maxWidthMap[density] || maxWidthMap.standard;

  const minWidthMap: Record<DensityMode, string> = {
    compact: "min-w-[84px]",
    standard: "min-w-[96px]",
  };
  const minWidthClass = minWidthMap[density] || minWidthMap.standard;

  const status = message.status as DisplayStatus;
  const replyAuthor = isMe ? "You" : senderAlias || message.senderPubKey.slice(0, 8) || "Contact";

  const openFocusPopUp = () => {
    setPickerOpen(true);
    setMenuOpen(true);
    setExpandedPicker(false);
    if (controlledFocus) {
      onRequestFocus?.(message.id);
    } else {
      setLocalFocused(true);
    }
    containerRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  };

  const handleReact = (emoji: string) => {
    useChatStore.getState().toggleMessageReaction(message.chatId, message.id, emoji);
    dismissAll();
  };

  const handleReply = () => {
    useChatStore.getState().setReplyTo({
      id: message.id,
      alias: replyAuthor,
      excerpt: message.content,
    });
    dismissAll();
  };

  const handleCopy = () => {
    void navigator.clipboard.writeText(message.content);
    useChatStore.getState().showToast({
      id: crypto.randomUUID(),
      message: "Message copied",
      type: "info",
    });
    dismissAll();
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
    dismissAll();
  };

  const clearHold = () => {
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    pointerOriginRef.current = null;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (selectMode || e.button === 2) return;
    pointerOriginRef.current = { x: e.clientX, y: e.clientY };
    holdTimerRef.current = setTimeout(() => {
      holdTimerRef.current = null;
      openFocusPopUp();
    }, LONG_PRESS_MS);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointerOriginRef.current || !holdTimerRef.current) return;
    const dx = Math.abs(e.clientX - pointerOriginRef.current.x);
    const dy = Math.abs(e.clientY - pointerOriginRef.current.y);
    if (dx > MOVE_CANCEL_THRESHOLD || dy > MOVE_CANCEL_THRESHOLD) {
      clearHold();
    }
  };

  const reactions = Array.isArray(message.reactions) ? message.reactions : [];

  return (
    <>
      {/* Standalone backdrop blur fallback when MessageBubble is rendered outside ChatView */}
      {!controlledFocus && localFocused && (
        <div
          aria-hidden="true"
          onClick={dismissAll}
          className="fixed inset-0 z-40 bg-[var(--overlay-scrim)] backdrop-blur-sm uqz-fade-in"
        />
      )}

      <div
        ref={containerRef}
        data-message-id={message.id}
        data-message-ts={message.timestamp}
        className={`group relative flex items-center ${alignment} gap-2 ${
          focused ? "z-50" : ""
        } ${selectMode ? "cursor-pointer" : ""}`}
        onClick={() => {
          if (selectMode && onToggleSelect) {
            onToggleSelect(message.id);
          }
        }}
        onContextMenu={(e) => {
          if (selectMode) return;
          e.preventDefault();
          clearHold();
          openFocusPopUp();
        }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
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
            className="h-4 w-4 shrink-0 rounded accent-[var(--accent)] cursor-pointer"
          />
        )}

        {/* Floating emoji reaction trigger for outgoing messages (left of bubble) */}
        {isMe && !selectMode && !focused && (
          <div
            className={`flex items-center transition-opacity duration-150 ${
              pickerOpen ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus-within:opacity-100"
            }`}
          >
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setPickerOpen((o) => !o);
                setMenuOpen(false);
                setExpandedPicker(false);
              }}
              aria-label="React to message"
              className="flex h-7 w-7 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:bg-[var(--hover)] hover:text-[var(--text-primary)] transition-colors"
            >
              <Smile className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        <div className={`relative flex flex-col ${isMe ? "items-end" : "items-start"} ${maxWidthClass}`}>
          {/* Floating reaction pill */}
          {pickerOpen && (
            <div
              data-menu-surface="true"
              onClick={(e) => e.stopPropagation()}
              className={`uqz-pop-in absolute -top-12 ${isMe ? "right-0" : "left-0"} z-50 flex items-center gap-0.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-1.5 py-1 shadow-[var(--shadow-menu)] text-[var(--text-primary)]`}
            >
              {PRIMARY_REACTIONS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => handleReact(emoji)}
                  className="flex h-7 w-7 items-center justify-center rounded-full text-sm transition-transform duration-150 hover:scale-110 hover:bg-[var(--hover)]"
                  aria-label={`React with ${emoji}`}
                >
                  {emoji}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setExpandedPicker((v) => !v)}
                aria-label="More reactions"
                className="flex h-7 w-7 items-center justify-center rounded-full border-0 bg-transparent text-[var(--text-secondary)] hover:bg-[var(--hover)] transition-colors"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              {expandedPicker && (
                <div
                  data-menu-surface="true"
                  className={`uqz-pop-in absolute top-full mt-1 ${isMe ? "right-0" : "left-0"} z-50 flex items-center gap-0.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-1.5 py-1 shadow-[var(--shadow-menu)] text-[var(--text-primary)]`}
                >
                  {EXTRA_REACTIONS.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() => handleReact(emoji)}
                      className="flex h-7 w-7 items-center justify-center rounded-full text-sm transition-transform duration-150 hover:scale-110 hover:bg-[var(--hover)]"
                      aria-label={`React with ${emoji}`}
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Compact message action menu (opens upward in lower 60% of viewport to avoid composer clipping) */}
          {menuOpen && (
            <div
              role="menu"
              data-menu-surface="true"
              data-menu-direction={menuUpward ? "up" : "down"}
              onClick={(e) => e.stopPropagation()}
              className={`uqz-pop-in absolute ${
                menuUpward ? "bottom-full mb-1.5 origin-bottom-right" : "top-full mt-1.5 origin-top-right"
              } ${isMe ? "right-0" : "left-0"} z-50 w-48 max-w-[calc(100vw-2rem)] rounded-xl border border-[var(--border)] bg-[var(--surface)] py-1.5 shadow-[var(--shadow-menu)] text-[var(--text-primary)]`}
            >
              <button
                type="button"
                role="menuitem"
                onClick={handleReply}
                className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--hover)] transition-colors"
              >
                <Reply className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Reply</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={handleCopy}
                className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--hover)] transition-colors"
              >
                <Copy className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Copy</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={handleAddToNote}
                className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--hover)] transition-colors"
              >
                <FilePlus2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Add text to note</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  useChatStore.getState().toggleMessagePin(message.chatId, message.id);
                  dismissAll();
                }}
                className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--hover)] transition-colors"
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
                  dismissAll();
                }}
                className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--hover)] transition-colors"
              >
                <Star
                  className={`h-3.5 w-3.5 shrink-0 ${message.starred ? "text-[var(--accent)] fill-current" : ""}`}
                  aria-hidden="true"
                />
                <span>{message.starred ? "Unstar" : "Star"}</span>
              </button>

              <div className="my-1 h-px bg-[var(--border)]" role="separator" />

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  useChatStore.getState().deleteMessage(message.chatId, message.id, "me");
                  dismissAll();
                }}
                className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-xs text-[var(--danger)] hover:bg-[var(--danger-bg)] transition-colors"
              >
                <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Delete for me</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  useChatStore.getState().deleteMessage(message.chatId, message.id, "everyone");
                  dismissAll();
                }}
                className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-xs text-[var(--danger)] hover:bg-[var(--danger-bg)] transition-colors"
              >
                <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Delete for everyone</span>
              </button>
            </div>
          )}

          <motion.div
            className={`uqz-msg-in relative inline-flex flex-col ${bubbleRadius} ${densityClass} ${minWidthClass} ${bubbleClasses} break-words w-fit transition-transform duration-200 ${
              focused ? "scale-[1.015] shadow-[var(--shadow-menu)] ring-1 ring-[var(--accent)]" : ""
            }`}
            drag={isMe && !selectMode && !focused ? "x" : false}
            dragConstraints={{ left: 0, right: 0 }}
            onDragEnd={(_, info) => {
              if (isMe && info.offset.x < -50) {
                handleReply();
              }
            }}
          >
            {/* WhatsApp-style top-right inside-bubble hover menu chevron with soft corner fade */}
            {!selectMode && !focused && (
              <div
                className={`pointer-events-none absolute top-1 right-1 z-10 flex items-center justify-end rounded-tr-lg pl-4 pr-0.5 pt-0.5 pb-1 transition-opacity duration-150 ${
                  menuOpen
                    ? "opacity-100"
                    : "opacity-0 group-hover:opacity-100 focus-within:opacity-100"
                }`}
                style={{
                  background: isMe
                    ? "linear-gradient(225deg, var(--bubble-out) 55%, transparent 100%)"
                    : "linear-gradient(225deg, var(--surface) 55%, transparent 100%)",
                }}
              >
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setMenuUpward(computeMenuUpward());
                    setMenuOpen((o) => !o);
                    setPickerOpen(false);
                    setExpandedPicker(false);
                  }}
                  aria-label="Message actions"
                  className="pointer-events-auto flex h-5 w-5 items-center justify-center rounded-md text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
                >
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            )}

            {message.replyTo && (
              <div className="mb-2 rounded-lg border border-[var(--border)] border-l-2 border-l-[var(--accent)] bg-[var(--surface-subtle)] px-2.5 py-1.5 pr-6">
                <p className="font-mono text-[10px] font-medium text-[var(--accent)]">
                  {message.replyTo.alias}
                </p>
                <p className="line-clamp-1 text-xs text-[var(--text-secondary)]">
                  {message.replyTo.excerpt}
                </p>
              </div>
            )}

            {(() => {
              const parsedPoll = localPollOverride ?? parsePollMessage(message.content);
              if (parsedPoll) {
                const voteValues = Object.values(parsedPoll.votes);
                const totalVotes = voteValues.length;
                const myVote = parsedPoll.votes.me;
                return (
                  <div
                    data-testid="poll-card"
                    className="min-w-[220px] max-w-[320px] pr-5 space-y-2"
                  >
                    <p className="text-xs font-semibold text-[var(--text-primary)]">
                      {parsedPoll.question}
                    </p>
                    <div className="space-y-1.5">
                      {parsedPoll.options.map((option, idx) => {
                        const count = voteValues.filter((v) => v === idx).length;
                        const pct = totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
                        const chosen = myVote === idx;
                        return (
                          <button
                            key={`${parsedPoll.id}-${idx}`}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setLocalPollOverride(applyPollVote(parsedPoll, "me", idx));
                            }}
                            className={`relative w-full overflow-hidden rounded-lg border px-2.5 py-1.5 text-left text-xs transition-colors ${
                              chosen
                                ? "border-[#10B981] bg-[#10B981]/10 text-[var(--text-primary)]"
                                : "border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-primary)] hover:bg-[var(--hover)]"
                            }`}
                          >
                            <span
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-y-0 left-0 bg-[#10B981]/20 transition-transform duration-300 origin-left"
                              style={{ width: "100%", transform: `scaleX(${pct / 100})` }}
                            />
                            <span className="relative z-10 flex items-center justify-between gap-2">
                              <span className="truncate font-medium">{option}</span>
                              <span className="shrink-0 font-mono text-[10px] tabular-nums text-[var(--text-secondary)]">
                                {pct}%
                              </span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    <p className="font-mono text-[10px] tabular-nums text-[var(--text-secondary)]">
                      {totalVotes} {totalVotes === 1 ? "vote" : "votes"}
                    </p>
                  </div>
                );
              }

              if (inlineMarkdown) {
                const segments = parseSafeMarkdown(message.content);
                return (
                  <div
                    className={`whitespace-pre-wrap break-words pr-5 leading-relaxed ${
                      isMe ? "text-[var(--bubble-out-text)]" : "text-[var(--text-primary)]"
                    } ${monospaceKeys ? "font-mono" : ""}`}
                  >
                    {segments.map((seg, idx) => {
                      if (seg.type === "bold") {
                        return <strong key={idx} className="font-semibold">{seg.value}</strong>;
                      }
                      if (seg.type === "italic") {
                        return <em key={idx} className="italic">{seg.value}</em>;
                      }
                      if (seg.type === "strike") {
                        return <s key={idx} className="line-through opacity-80">{seg.value}</s>;
                      }
                      if (seg.type === "code") {
                        return (
                          <code
                            key={idx}
                            className="rounded bg-[var(--surface-subtle)] px-1 py-0.5 font-mono text-[0.9em]"
                          >
                            {seg.value}
                          </code>
                        );
                      }
                      if (seg.type === "codeblock") {
                        return (
                          <pre
                            key={idx}
                            className="my-1.5 overflow-x-auto rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] p-2 font-mono text-xs text-[var(--text-primary)]"
                          >
                            <code>{seg.value}</code>
                          </pre>
                        );
                      }
                      return <React.Fragment key={idx}>{renderTextWithSafeLinks(seg.value)}</React.Fragment>;
                    })}
                  </div>
                );
              }

              return (
                <p
                  className={`whitespace-pre-wrap break-words pr-5 leading-relaxed ${
                    isMe ? "text-[var(--bubble-out-text)]" : "text-[var(--text-primary)]"
                  } ${monospaceKeys ? "font-mono" : ""}`}
                >
                  {renderTextWithSafeLinks(message.content)}
                </p>
              );
            })()}

            <div className="mt-1.5 flex items-center justify-end gap-1.5">
              {message.pinned && (
                <Pin className="h-2.5 w-2.5 text-[var(--text-secondary)]" aria-label="Pinned" />
              )}
              {message.starred && (
                <Star className="h-2.5 w-2.5 text-[var(--accent)] fill-current" aria-label="Starred" />
              )}
              <TimestampClock
                timestamp={message.timestamp}
                ephemeralSeconds={message.ephemeralTimer}
                hour12={timestampFormat !== "24h"}
              />
              {isMe && <DeliveryStatus status={status} />}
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
                  className="uqz-pop-in inline-flex items-center rounded-full border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 text-xs shadow-sm transition-transform duration-150 hover:scale-105 hover:bg-[var(--hover)]"
                  aria-label={`Remove ${emoji} reaction`}
                >
                  {emoji}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Floating emoji reaction trigger for incoming messages (right of bubble) */}
        {!isMe && !selectMode && !focused && (
          <div
            className={`flex items-center transition-opacity duration-150 ${
              pickerOpen ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus-within:opacity-100"
            }`}
          >
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setPickerOpen((o) => !o);
                setMenuOpen(false);
                setExpandedPicker(false);
              }}
              aria-label="React to message"
              className="flex h-7 w-7 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:bg-[var(--hover)] hover:text-[var(--text-primary)] transition-colors"
            >
              <Smile className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
    </>
  );
}

export default memo(MessageBubble);
