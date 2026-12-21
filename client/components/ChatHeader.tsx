"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Shield,
  ShieldCheck,
  Copy,
  Clock,
  Check,
  ArrowLeft,
  Search,
  MoreVertical,
} from "lucide-react";
import { useSettingsStore } from "../store/useSettingsStore";
import { useChatStore } from "../store/useChatStore";

interface ChatHeaderProps {
  chat: {
    id: string;
    alias: string;
    recipientPubKey: string;
  } | null;
  onBack?: () => void;
  onOpenVerifyKey?: () => void;
  onOpenSettings?: () => void;
  onOpenSearch?: () => void;
  isMobile?: boolean;
}

const TTL_OPTIONS: { value: number; label: string }[] = [
  { value: 0, label: "Off" },
  { value: 300, label: "5 min" },
  { value: 3600, label: "1 hour" },
  { value: 86400, label: "1 day" },
  { value: 604800, label: "1 week" },
];

function deriveShareId(recipientPubKey: string | undefined): string {
  const raw = recipientPubKey?.trim() ?? "";
  if (!raw) return "";
  if (raw.startsWith("uqz1.")) return raw;
  try {
    const binary = atob(raw);
    const hex = Array.from(binary, (char) =>
      char.charCodeAt(0).toString(16).padStart(2, "0"),
    ).join("");
    return `uqz1.${hex}`;
  } catch {
    const bytes = new TextEncoder().encode(raw);
    const hex = Array.from(bytes, (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join("");
    return `uqz1.${hex}`;
  }
}

function formatTTL(ttl: number): string {
  if (ttl === 0) return "Off";
  if (ttl < 60) return `${ttl}s`;
  if (ttl < 3600) return `${ttl / 60}m`;
  if (ttl < 86400) return `${ttl / 3600}h`;
  return `${ttl / 86400}d`;
}

export function ChatHeader({
  chat,
  onBack,
  onOpenVerifyKey,
  onOpenSettings,
  onOpenSearch,
  isMobile = false,
}: ChatHeaderProps) {
  const { theme, density } = useSettingsStore();
  const { ephemeralTtl, setEphemeralTtl } = useChatStore();

  const [menuOpen, setMenuOpen] = useState(false);
  const [ttlOpen, setTtlOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const shareId = useMemo(
    () => deriveShareId(chat?.recipientPubKey),
    [chat?.recipientPubKey],
  );
  const shortShareId = shareId
    ? shareId.length > 18
      ? `${shareId.slice(0, 11)}...${shareId.slice(-4)}`
      : shareId
    : "Key Pending";

  const isLight = theme === "light";
  const bgPrimary = isLight ? "bg-white" : "bg-[#080C14]";
  const bgPanel = isLight ? "bg-[#F8F9FB]" : "bg-[#121824]";
  const borderColor = isLight ? "border-[#E5E7EB]" : "border-white/[0.08]";
  const textPrimary = isLight ? "text-[#111827]" : "text-[#F3F4F6]";
  const textSecondary = isLight ? "text-[#4B5563]" : "text-[#9CA3AF]";
  const accent = isLight ? "text-[#0F766E]" : "text-[#10B981]";
  const accentBg = isLight ? "bg-[#E6F4F2]" : "bg-[#10B981]/10";
  const accentBorder = isLight ? "border-[#0F766E]/25" : "border-[#10B981]/25";
  const hoverBg = isLight ? "hover:bg-[#F3F4F6]" : "hover:bg-white/[0.05]";

  const handleCopyShareId = async () => {
    if (!shareId) return;
    try {
      await navigator.clipboard.writeText(shareId);
      setCopied(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard API may be unavailable
    }
  };

  const headerHeight = density === "compact" ? "h-12" : "h-14";
  const contentPadding = density === "compact" ? "px-3" : "px-4";
  const initials = (chat?.alias ?? "U")
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <header
      className={`sticky top-0 z-10 flex shrink-0 items-center justify-between gap-2 ${headerHeight} ${contentPadding} ${bgPrimary} border-b ${borderColor}`}
      role="banner"
    >
      {/* Left: Back + Avatar + Name + Clickable E2EE Pill */}
      <div className="flex items-center gap-2.5 min-w-0 flex-1">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className={`${isMobile ? "flex" : "flex md:hidden"} h-8 w-8 shrink-0 items-center justify-center rounded-lg ${textSecondary} ${hoverBg} transition-colors`}
            aria-label="Back to chats"
          >
            <ArrowLeft className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
          </button>
        )}

        <div
          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border ${accentBorder} ${bgPanel} text-xs font-semibold ${accent}`}
        >
          {initials}
        </div>

        <div className="flex items-center gap-2 min-w-0">
          <h1 className={`truncate text-sm font-semibold ${textPrimary}`}>
            {chat?.alias || "Unknown"}
          </h1>

          <button
            type="button"
            onClick={onOpenVerifyKey}
            disabled={!onOpenVerifyKey}
            title={shareId ? `Verify key (${shortShareId})` : "Verification key pending"}
            aria-label={shareId ? "Verify E2EE fingerprint" : "E2EE key pending"}
            className={`hidden sm:inline-flex shrink-0 items-center gap-1 rounded-full border ${accentBorder} ${accentBg} px-2 py-0.5 font-mono text-[10px] font-medium ${accent} transition-colors ${
              onOpenVerifyKey ? "hover:border-[#10B981]/50 cursor-pointer" : "cursor-default"
            }`}
          >
            <ShieldCheck className="h-3 w-3" strokeWidth={2} aria-hidden="true" />
            <span>{shareId ? "E2EE" : "Pending"}</span>
          </button>
        </div>
      </div>

      {/* Right: Search + Overflow Menu */}
      <div className="flex items-center gap-1 shrink-0">
        {onOpenSearch && (
          <button
            type="button"
            onClick={onOpenSearch}
            className={`flex h-8 w-8 items-center justify-center rounded-lg ${textSecondary} ${hoverBg} transition-colors`}
            aria-label="Search messages"
          >
            <Search className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
          </button>
        )}

        {/* Overflow menu */}
        <div className="relative">
          <button
            type="button"
            onClick={() => {
              setMenuOpen((open) => !open);
              setTtlOpen(false);
            }}
            className={`flex h-8 w-8 items-center justify-center rounded-lg ${textSecondary} ${hoverBg} transition-colors`}
            aria-label="Chat menu"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
          >
            <MoreVertical className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
          </button>

          {menuOpen && (
            <div
              role="menu"
              className={`absolute right-0 top-full mt-1.5 z-30 w-56 rounded-xl border ${borderColor} ${bgPanel} py-1.5 shadow-xl`}
            >
              <div className={`px-3 py-1.5 border-b ${borderColor}`}>
                <p className={`font-mono text-[10px] uppercase tracking-[0.06em] ${textSecondary}`}>
                  Share ID
                </p>
                <p className={`mt-0.5 truncate font-mono text-[11px] ${textPrimary}`}>
                  {shortShareId}
                </p>
              </div>

              <button
                type="button"
                role="menuitem"
                disabled={!shareId}
                onClick={handleCopyShareId}
                className={`w-full flex items-center gap-2 px-3 py-2 text-left text-xs ${textPrimary} ${hoverBg} disabled:opacity-40 transition-colors`}
              >
                {copied ? (
                  <Check className={`h-3.5 w-3.5 ${accent}`} aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{copied ? "Copied Share ID" : "Copy Share ID"}</span>
              </button>

              {onOpenVerifyKey && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenVerifyKey();
                  }}
                  className={`w-full flex items-center gap-2 px-3 py-2 text-left text-xs ${textPrimary} ${hoverBg} transition-colors`}
                >
                  <Shield className={`h-3.5 w-3.5 ${accent}`} aria-hidden="true" />
                  <span>Verify key / QR</span>
                </button>
              )}

              <button
                type="button"
                role="menuitem"
                onClick={() => setTtlOpen((open) => !open)}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-xs ${textPrimary} ${hoverBg} transition-colors`}
              >
                <span className="flex items-center gap-2">
                  <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Self-destruct timer</span>
                </span>
                <span className={`font-mono text-[11px] ${ephemeralTtl > 0 ? accent : textSecondary}`}>
                  {formatTTL(ephemeralTtl)}
                </span>
              </button>

              {ttlOpen && (
                <div className={`mx-2 mb-1 rounded-lg border ${borderColor} ${bgPrimary} py-1`}>
                  {TTL_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => {
                        setEphemeralTtl(opt.value);
                        setTtlOpen(false);
                        setMenuOpen(false);
                      }}
                      className={`w-full flex items-center justify-between px-3 py-1.5 text-left font-mono text-[11px] ${hoverBg} ${
                        ephemeralTtl === opt.value ? `${accent} font-semibold` : textSecondary
                      }`}
                    >
                      <span>{opt.label}</span>
                      {ephemeralTtl === opt.value && (
                        <Check className={`h-3 w-3 ${accent}`} strokeWidth={2.5} aria-hidden="true" />
                      )}
                    </button>
                  ))}
                </div>
              )}

              {onOpenSettings && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenSettings();
                  }}
                  className={`w-full flex items-center gap-2 px-3 py-2 text-left text-xs ${textPrimary} ${hoverBg} border-t ${borderColor} mt-1 pt-2 transition-colors`}
                >
                  <span>Chat guide &amp; settings</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

export default ChatHeader;
