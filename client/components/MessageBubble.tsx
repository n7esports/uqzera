"use client";

import React, { memo } from "react";
import { motion } from "framer-motion";
import ContextMenu from "./ui/ContextMenu";
import { useChatStore } from "../store/useChatStore";
import { useSettingsStore, type DensityMode, type CornerMode } from "../store/useSettingsStore";
import { type ChatMessage } from "../types/index";
import { ClockPendingIcon } from "./icons/outline/ClockPendingIcon";
import { SingleTickSentIcon } from "./icons/outline/SingleTickSentIcon";
import { DoubleTickReadIcon } from "./icons/outline/DoubleTickReadIcon";
import { BlueTicksDeliveredIcon } from "./icons/outline/BlueTicksDeliveredIcon";
import { FailedMessageIcon } from "./icons/outline/FailedMessageIcon";

type DisplayStatus = ChatMessage["status"] | "failed";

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
      className="inline-flex items-center gap-1 font-mono text-[10px] text-[#10B981] tabular-nums"
      title={`Self-destructs in ${formatEphemeral(seconds)}`}
      aria-label={`Self-destructs in ${formatEphemeral(seconds)}`}
    >
      <svg width="12" height="12" viewBox="0 0 12 12" className="-rotate-90" aria-hidden="true">
        <circle
          cx="6"
          cy="6"
          r={radius}
          fill="none"
          stroke="rgba(16, 185, 129, 0.2)"
          strokeWidth="1.5"
        />
        <circle
          cx="6"
          cy="6"
          r={radius}
          fill="none"
          stroke="#10B981"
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
      className: "text-[#9CA3AF]",
      icon: <ClockPendingIcon width={14} height={14} />,
    },
    relayAccepted: {
      label: "Relay accepted",
      className: "text-[#9CA3AF]",
      icon: <DoubleTickReadIcon width={14} height={14} />,
    },
    sent: {
      label: "Sent",
      className: "text-[#9CA3AF]",
      icon: <SingleTickSentIcon width={14} height={14} />,
    },
    delivered: {
      label: "Delivered",
      className: "text-[#10B981]",
      icon: <BlueTicksDeliveredIcon width={14} height={14} />,
    },
    read: {
      label: "Read",
      className: "text-[#34D399]",
      icon: <DoubleTickReadIcon width={14} height={14} />,
    },
    failed: {
      label: "Failed to send",
      className: "text-red-400",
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
}: {
  message: ChatMessage;
  isMe: boolean;
}) {
  const density = useSettingsStore((s) => s.density);
  const corners = useSettingsStore((s) => s.corners);
  const monospaceKeys = useSettingsStore((s) => s.monospaceKeys);
  const alignment = isMe ? "justify-end" : "justify-start";
  const bubbleMargin = isMe ? "ml-auto" : "mr-auto";
  const bubbleBg = isMe ? "bg-[#0F766E]/20" : "bg-[#121824]";
  const bubbleBorder = isMe ? "border border-[#10B981]/25" : "border border-white/[0.08]";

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
    compact: "max-w-[65%]",
    standard: "max-w-[72%]",
  };
  const maxWidthClass = maxWidthMap[density] || maxWidthMap.standard;

  const minWidthMap: Record<DensityMode, string> = {
    compact: "min-w-[60px]",
    standard: "min-w-[80px]",
  };
  const minWidthClass = minWidthMap[density] || minWidthMap.standard;

  const status = message.status as DisplayStatus;

  return (
    <ContextMenu
      items={[
        {
          label: "Reply",
          onClick: () =>
            useChatStore.getState().setReplyTo({
              id: message.id,
              alias: message.senderPubKey.slice(0, 8),
              excerpt: message.content,
            }),
        },
        { label: "Copy text", onClick: () => void navigator.clipboard.writeText(message.content) },
      ]}
    >
      <div className={`relative flex ${alignment} gap-2`}>
        <motion.div
          className={`inline-flex flex-col ${bubbleRadius} ${densityClass} ${maxWidthClass} ${minWidthClass} ${bubbleMargin} ${bubbleBg} ${bubbleBorder} break-words text-[#F3F4F6] w-fit`}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.16 }}
          drag={isMe ? "x" : false}
          dragConstraints={{ left: 0, right: 0 }}
          onDragEnd={(_, info) => {
            if (isMe && info.offset.x < -50) {
              useChatStore.getState().setReplyTo({
                id: message.id,
                alias: message.senderPubKey.slice(0, 8),
                excerpt: message.content,
              });
            }
          }}
        >
          {message.replyTo && (
            <div className="mb-2 rounded-lg border border-white/[0.08] bg-[#080C14]/70 px-3 py-1.5">
              <p className="font-mono text-[10px] font-medium text-[#10B981]">
                {message.replyTo.alias}
              </p>
              <p className="line-clamp-1 text-xs text-[#9CA3AF]">
                {message.replyTo.excerpt}
              </p>
            </div>
          )}

          <p
            className={`whitespace-pre-wrap break-words leading-relaxed text-[#F3F4F6] ${
              monospaceKeys ? "font-mono" : ""
            }`}
          >
            {message.content}
          </p>

          <div className="mt-1 flex items-center justify-end gap-1.5">
            {message.ephemeralTimer && message.ephemeralTimer > 0 && (
              <EphemeralRing seconds={message.ephemeralTimer} />
            )}
            <span className="font-mono text-[10px] text-[#9CA3AF] tabular-nums">
              {new Date(message.timestamp).toLocaleTimeString([], {
                hour: "numeric",
                minute: "2-digit",
                hour12: true,
              })}
            </span>
            {isMe && <DeliveryStatus status={status} />}
          </div>
        </motion.div>
      </div>
    </ContextMenu>
  );
}

export default memo(MessageBubble);
