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

function EphemeralRing({ seconds }: { seconds: number }) {
  const radius = 5;
  const circumference = 2 * Math.PI * radius;
  const maxRef = seconds > 3600 ? 86400 : seconds > 300 ? 3600 : 300;
  const ratio = Math.min(1, Math.max(0.08, seconds / maxRef));
  const dashOffset = circumference * (1 - ratio);

  return (
    <span
      className="inline-flex items-center gap-1 font-mono text-[10px] tabular-nums text-[var(--accent)]"
      title={`Self-destructs in ${formatEphemeral(seconds)}`}
      aria-label={`Self-destructs in ${formatEphemeral(seconds)}`}
    >
      <svg width="12" height="12" viewBox="0 0 12 12" className="-rotate-90" aria-hidden="true">
        <circle
          cx="6"
          cy="6"
          r={radius}
          fill="none"
          stroke="var(--border-strong)"
          strokeWidth="1.5"
        />
        <circle
          cx="6"
          cy="6"
          r={radius}
          fill="none"
          stroke="var(--accent)"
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

function DeliveryStatus({ status }: { status: DisplayStatus }) {
  const indicators = {
    queued: {
      label: "Sending",
      className: "text-[var(--text-secondary)]",
      icon: <ClockPendingIcon width={14} height={14} />,
    },
    relayAccepted: {
      label: "Relay accepted",
      className: "text-[var(--text-secondary)]",
      icon: <DoubleTickReadIcon width={14} height={14} />,
    },
    sent: {
      label: "Sent",
      className: "text-[var(--text-secondary)]",
      icon: <SingleTickSentIcon width={14} height={14} />,
    },
    delivered: {
      label: "Delivered",
      className: "text-[var(--accent)]",
      icon: <BlueTicksDeliveredIcon width={14} height={14} />,
    },
    read: {
      label: "Read",
      className: "text-[var(--accent-soft)]",
      icon: <DoubleTickReadIcon width={14} height={14} />,
    },
    failed: {
      label: "Failed to send",
      className: "text-[var(--danger)]",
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

  const [menuOpen, setMenuOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [expandedPicker, setExpandedPicker] = useState(false);
  const [localFocused, setLocalFocused] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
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

        {/* Hover triggers for outgoing messages (left of bubble) */}
        {isMe && !selectMode && !focused && (
          <div
            className={`flex items-center gap-0.5 transition-opacity duration-150 ${
              menuOpen || pickerOpen ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus-within:opacity-100"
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
              className="flex h-7 w-7 items-center justify-center rounded-full border-0 bg-transparent text-[var(--text-secondary)] hover:bg-[var(--hover)] transition-colors"
            >
              <Smile className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setMenuOpen((o) => !o);
                setPickerOpen(false);
                setExpandedPicker(false);
              }}
              aria-label="Message actions"
              className="flex h-7 w-7 items-center justify-center rounded-full border-0 bg-transparent text-[var(--text-secondary)] hover:bg-[var(--hover)] transition-colors"
            >
              <ChevronDown className="h-4 w-4" aria-hidden="true" />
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

          {/* Compact message action menu (below bubble, Forwarding disabled/omitted) */}
          {menuOpen && (
            <div
              role="menu"
              data-menu-surface="true"
              onClick={(e) => e.stopPropagation()}
              className={`uqz-pop-in absolute top-full mt-1.5 ${isMe ? "right-0" : "left-0"} z-50 w-48 rounded-xl border border-[var(--border)] bg-[var(--surface)] py-1.5 shadow-[var(--shadow-menu)] text-[var(--text-primary)]`}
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
            className={`uqz-msg-in inline-flex flex-col ${bubbleRadius} ${densityClass} ${minWidthClass} ${bubbleClasses} break-words w-fit transition-transform duration-200 ${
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
            {message.replyTo && (
              <div className="mb-2 rounded-lg border border-[var(--border)] border-l-2 border-l-[var(--accent)] bg-[var(--surface-subtle)] px-2.5 py-1.5">
                <p className="font-mono text-[10px] font-medium text-[var(--accent)]">
                  {message.replyTo.alias}
                </p>
                <p className="line-clamp-1 text-xs text-[var(--text-secondary)]">
                  {message.replyTo.excerpt}
                </p>
              </div>
            )}

            <p
              className={`whitespace-pre-wrap break-words leading-relaxed ${
                isMe ? "text-[var(--bubble-out-text)]" : "text-[var(--text-primary)]"
              } ${monospaceKeys ? "font-mono" : ""}`}
            >
              {message.content}
            </p>

            <div className="mt-1 flex items-center justify-end gap-1.5">
              {message.pinned && (
                <Pin className="h-2.5 w-2.5 text-[var(--text-secondary)]" aria-label="Pinned" />
              )}
              {message.starred && (
                <Star className="h-2.5 w-2.5 text-[var(--accent)] fill-current" aria-label="Starred" />
              )}
              {message.ephemeralTimer && message.ephemeralTimer > 0 && (
                <EphemeralRing seconds={message.ephemeralTimer} />
              )}
              <span className="font-mono text-[10px] text-[var(--text-secondary)] tabular-nums">
                {new Date(message.timestamp).toLocaleTimeString([], {
                  hour: "numeric",
                  minute: "2-digit",
                  hour12: true,
                })}
              </span>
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

        {/* Hover triggers for incoming messages (right of bubble) */}
        {!isMe && !selectMode && !focused && (
          <div
            className={`flex items-center gap-0.5 transition-opacity duration-150 ${
              menuOpen || pickerOpen ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus-within:opacity-100"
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
              className="flex h-7 w-7 items-center justify-center rounded-full border-0 bg-transparent text-[var(--text-secondary)] hover:bg-[var(--hover)] transition-colors"
            >
              <Smile className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setMenuOpen((o) => !o);
                setPickerOpen(false);
                setExpandedPicker(false);
              }}
              aria-label="Message actions"
              className="flex h-7 w-7 items-center justify-center rounded-full border-0 bg-transparent text-[var(--text-secondary)] hover:bg-[var(--hover)] transition-colors"
            >
              <ChevronDown className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
    </>
  );
}

export default memo(MessageBubble);
