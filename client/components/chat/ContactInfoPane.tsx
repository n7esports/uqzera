"use client";

import { useEffect, useState } from "react";
import {
  Bell,
  BellOff,
  Clock,
  Copy,
  Check,
  ShieldCheck,
  Star,
  Trash2,
  Ban,
  X,
} from "lucide-react";
import { useChatStore, type ChatSummary } from "../../store/useChatStore";
import { useSettingsStore } from "../../store/useSettingsStore";

const TTL_OPTIONS = [
  { value: 0, label: "Off" },
  { value: 300, label: "5m" },
  { value: 3600, label: "1h" },
  { value: 86400, label: "24h" },
] as const;

export function ContactInfoPane({
  chat,
  onClose,
  onOpenVerifyKey,
}: {
  chat: ChatSummary;
  onClose: () => void;
  onOpenVerifyKey?: () => void;
}) {
  const theme = useSettingsStore((s) => s.theme);
  const updateChat = useChatStore((s) => s.updateChat);
  const clearChatMessages = useChatStore((s) => s.clearChatMessages);
  const deleteChat = useChatStore((s) => s.deleteChat);
  const ephemeralTtl = useChatStore((s) => s.ephemeralTtl);
  const setEphemeralTtl = useChatStore((s) => s.setEphemeralTtl);
  const showToast = useChatStore((s) => s.showToast);

  const [fingerprint, setFingerprint] = useState("Computing...");
  const [copied, setCopied] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const isLight = theme === "light";
  const bgPane = isLight ? "bg-white" : "bg-[#080C14]";
  const bgCard = isLight ? "bg-[#F8F9FB]" : "bg-[#121824]";
  const borderColor = isLight ? "border-[#E5E7EB]" : "border-white/[0.08]";
  const textPrimary = isLight ? "text-[#111827]" : "text-[#F3F4F6]";
  const textSecondary = isLight ? "text-[#4B5563]" : "text-[#9CA3AF]";
  const accent = isLight ? "text-[#0F766E]" : "text-[#10B981]";
  const accentBg = isLight ? "bg-[#E6F4F1]" : "bg-[#0F766E]/20";
  const accentBorder = isLight ? "border-[#B2DFDB]" : "border-[#10B981]/25";
  const hoverBg = isLight ? "hover:bg-[#F3F4F6]" : "hover:bg-white/[0.05]";

  useEffect(() => {
    let cancelled = false;
    const key = chat.peerSigningPubKey || chat.recipientPubKey || chat.id;
    crypto.subtle
      .digest("SHA-256", new TextEncoder().encode(key))
      .then((buffer) => {
        if (cancelled) return;
        const hex = Array.from(new Uint8Array(buffer))
          .map((byte) => byte.toString(16).padStart(2, "0"))
          .join("");
        setFingerprint(hex.match(/.{1,4}/g)?.join(" ") ?? hex);
      })
      .catch(() => {
        if (!cancelled) setFingerprint("Unavailable");
      });
    return () => {
      cancelled = true;
    };
  }, [chat.id, chat.peerSigningPubKey, chat.recipientPubKey]);

  const muted = Boolean(
    chat.mutedForever || (chat.mutedUntil !== undefined && chat.mutedUntil > Date.now()),
  );

  const initials = chat.alias
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const handleCopyKey = async () => {
    if (!chat.recipientPubKey) return;
    try {
      await navigator.clipboard.writeText(chat.recipientPubKey);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard may be unavailable
    }
  };

  return (
    <aside
      aria-label={`Contact info for ${chat.alias}`}
      className={`flex h-full w-full sm:w-80 shrink-0 flex-col border-l ${borderColor} ${bgPane} overflow-y-auto custom-scrollbar`}
    >
      <div className={`flex h-14 shrink-0 items-center justify-between border-b ${borderColor} px-4`}>
        <h2 className={`text-sm font-semibold ${textPrimary}`}>Contact info</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close contact info"
          className={`flex h-8 w-8 items-center justify-center rounded-lg ${textSecondary} ${hoverBg} transition-colors`}
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="flex flex-col gap-4 p-4">
        {/* Identity */}
        <div className="flex flex-col items-center text-center py-2">
          <div
            className={`mb-3 flex h-16 w-16 items-center justify-center rounded-full border ${accentBorder} ${accentBg} text-lg font-semibold ${accent}`}
          >
            {initials || "U"}
          </div>
          <h3 className={`text-base font-semibold ${textPrimary}`}>{chat.alias}</h3>
          <span
            className={`mt-1.5 inline-flex items-center gap-1 rounded-full border ${accentBorder} ${accentBg} px-2.5 py-0.5 font-mono text-[10px] font-medium ${accent}`}
          >
            <ShieldCheck className="h-3 w-3" aria-hidden="true" />
            End-to-end encrypted
          </span>
        </div>

        {/* Share ID / Public Key */}
        <div className={`rounded-xl border ${borderColor} ${bgCard} p-3`}>
          <div className="flex items-center justify-between gap-2 mb-1">
            <span className={`font-mono text-[10px] uppercase tracking-wider ${textSecondary}`}>
              Share ID
            </span>
            <button
              type="button"
              onClick={handleCopyKey}
              className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] ${accent} ${hoverBg} transition-colors`}
            >
              {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              <span>{copied ? "Copied" : "Copy"}</span>
            </button>
          </div>
          <p className={`break-all font-mono text-[11px] ${textPrimary}`}>
            {chat.recipientPubKey || "Key pending"}
          </p>
        </div>

        {/* Security Fingerprint */}
        <div className={`rounded-xl border ${borderColor} ${bgCard} p-3`}>
          <div className="flex items-center justify-between gap-2 mb-1">
            <span className={`font-mono text-[10px] uppercase tracking-wider ${textSecondary}`}>
              Security fingerprint
            </span>
            {onOpenVerifyKey && (
              <button
                type="button"
                onClick={onOpenVerifyKey}
                className={`text-[11px] font-medium ${accent} hover:underline`}
              >
                Verify QR
              </button>
            )}
          </div>
          <p className={`break-words font-mono text-[11px] leading-relaxed ${textSecondary}`}>
            {fingerprint}
          </p>
        </div>

        {/* Disappearing messages TTL */}
        <div className={`rounded-xl border ${borderColor} ${bgCard} p-3`}>
          <div className="flex items-center gap-1.5 mb-2">
            <Clock className={`h-3.5 w-3.5 ${accent}`} aria-hidden="true" />
            <span className={`text-xs font-medium ${textPrimary}`}>Disappearing (TTL)</span>
          </div>
          <div className={`grid grid-cols-4 gap-1 rounded-lg border ${borderColor} p-0.5`}>
            {TTL_OPTIONS.map((opt) => {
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
                  className={`rounded-md py-1 font-mono text-[11px] font-medium transition-colors ${
                    active ? `${accentBg} ${accent}` : `${textSecondary} ${hoverBg}`
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Quick toggles */}
        <div className={`flex flex-col divide-y ${isLight ? "divide-[#E5E7EB]" : "divide-white/[0.08]"} rounded-xl border ${borderColor} ${bgCard} overflow-hidden`}>
          <button
            type="button"
            onClick={() =>
              void updateChat(
                chat.id,
                muted
                  ? { mutedForever: false, mutedUntil: undefined }
                  : { mutedForever: true, mutedUntil: undefined },
              )
            }
            className={`flex items-center justify-between px-3 py-2.5 text-xs ${textPrimary} ${hoverBg} transition-colors`}
          >
            <span className="flex items-center gap-2">
              {muted ? <BellOff className="h-3.5 w-3.5" /> : <Bell className="h-3.5 w-3.5" />}
              <span>{muted ? "Unmute notifications" : "Mute notifications"}</span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => void updateChat(chat.id, { favorite: !chat.favorite })}
            className={`flex items-center justify-between px-3 py-2.5 text-xs ${textPrimary} ${hoverBg} transition-colors`}
          >
            <span className="flex items-center gap-2">
              <Star className={`h-3.5 w-3.5 ${chat.favorite ? accent : ""}`} />
              <span>{chat.favorite ? "Remove from favourites" : "Add to favourites"}</span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => void updateChat(chat.id, { blocked: !chat.blocked })}
            className={`flex items-center justify-between px-3 py-2.5 text-xs ${textPrimary} ${hoverBg} transition-colors`}
          >
            <span className="flex items-center gap-2">
              <Ban className="h-3.5 w-3.5" />
              <span>{chat.blocked ? "Unblock contact" : "Block contact"}</span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              void clearChatMessages(chat.id).then(() => {
                showToast({
                  id: crypto.randomUUID(),
                  message: "Chat history cleared",
                  type: "info",
                });
              });
            }}
            className={`flex items-center justify-between px-3 py-2.5 text-xs ${textPrimary} ${hoverBg} transition-colors`}
          >
            <span className="flex items-center gap-2">
              <X className="h-3.5 w-3.5" />
              <span>Clear chat</span>
            </span>
          </button>

          {!confirmDelete ? (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className={`flex items-center justify-between px-3 py-2.5 text-xs text-red-500 ${hoverBg} transition-colors`}
            >
              <span className="flex items-center gap-2">
                <Trash2 className="h-3.5 w-3.5" />
                <span>Delete chat</span>
              </span>
            </button>
          ) : (
            <div className="flex items-center justify-between gap-2 px-3 py-2.5">
              <span className="text-xs text-red-500 font-medium">Delete permanently?</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className={`rounded-md px-2 py-1 text-[11px] ${textSecondary} ${hoverBg}`}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void deleteChat(chat.id).then(() => onClose());
                  }}
                  className="rounded-md bg-red-500/15 px-2 py-1 text-[11px] font-medium text-red-500 hover:bg-red-500/25"
                >
                  Confirm
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}

export default ContactInfoPane;
