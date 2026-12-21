"use client";

import React, { useMemo, useState } from "react";
import Image from "next/image";
import {
  Search,
  Settings,
  User,
  Shield,
  Palette,
  Bell,
  FileText,
  Scale,
  ShieldCheck,
  X,
} from "lucide-react";
import { useSettingsStore } from "../../store/useSettingsStore";
import { useVaultStore } from "../../store/useVaultStore";
import type { SettingsSection } from "../SettingsView";

interface SettingsRowItem {
  id: SettingsSection;
  label: string;
  subtitle: string;
  keywords: string;
  Icon: React.ComponentType<{ className?: string; strokeWidth?: string | number }>;
}

const SETTINGS_ROWS: SettingsRowItem[] = [
  {
    id: "account",
    label: "Account",
    subtitle: "Profile, Share ID & identity backup",
    keywords: "account profile username bio avatar share id backup export import",
    Icon: User,
  },
  {
    id: "privacy",
    label: "Privacy",
    subtitle: "Read receipts, typing & relay security",
    keywords: "privacy security read receipts typing link previews screen relay",
    Icon: Shield,
  },
  {
    id: "appearance",
    label: "Appearance",
    subtitle: "Dark & Light theme",
    keywords: "appearance theme dark light obsidian charcoal density corners monospace",
    Icon: Palette,
  },
  {
    id: "notifications",
    label: "Notifications",
    subtitle: "Message alerts & notification sounds",
    keywords: "notifications messages sounds previews muted alerts",
    Icon: Bell,
  },
  {
    id: "terms",
    label: "Terms & Conditions",
    subtitle: "Service rules & usage agreement",
    keywords: "terms conditions legal rules agreement",
    Icon: FileText,
  },
  {
    id: "legal",
    label: "Privacy Policy & Copyright",
    subtitle: "Zero-storage blind relay & © 2026 UQZERA",
    keywords: "privacy policy copyright legal blind relay zero storage",
    Icon: Scale,
  },
];

function truncateShareId(shareId: string): string {
  if (!shareId) return "uqz1.locked";
  if (shareId.length <= 18) return shareId;
  return `${shareId.slice(0, 12)}...${shareId.slice(-4)}`;
}

export function SettingsSidebar({
  active,
  onSelect,
}: {
  active: SettingsSection | null;
  onSelect: (_id: SettingsSection) => void;
}) {
  const [query, setQuery] = useState("");
  const theme = useSettingsStore((s) => s.theme);
  const username = useSettingsStore((s) => s.username);
  const avatarDataUrl = useSettingsStore((s) => s.avatarDataUrl);
  const identity = useVaultStore((s) => s.identity);

  const isLight = theme === "light";

  const publicID = useMemo(() => {
    if (!identity?.encryptionPublicKey) return "";
    return `uqz1.${Array.from(identity.encryptionPublicKey)
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("")}`;
  }, [identity]);

  const filteredRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return SETTINGS_ROWS;
    return SETTINGS_ROWS.filter(
      (row) =>
        row.label.toLowerCase().includes(q) ||
        row.subtitle.toLowerCase().includes(q) ||
        row.keywords.toLowerCase().includes(q),
    );
  }, [query]);

  const displayName = username?.trim() || "UQZERA User";
  const initial = displayName[0]?.toUpperCase() || "U";

  const asideBg = isLight
    ? "border-[#E5E7EB] bg-[#F8F9FB]"
    : "border-white/[0.08] bg-[#0A0D14]";
  const textPrimary = isLight ? "text-[#111827]" : "text-[#F3F4F6]";
  const textMuted = isLight ? "text-[#6B7280]" : "text-gray-400";
  const accentText = isLight ? "text-[#0F766E]" : "text-[#10B981]";
  const accentBorder = isLight ? "border-[#0F766E]/40" : "border-[#10B981]/40";
  const inputBg = isLight
    ? "border-[#E5E7EB] bg-white text-[#111827] placeholder:text-[#9CA3AF]"
    : "border-white/[0.08] bg-[#121824] text-[#F3F4F6] placeholder:text-gray-500";
  const profileCardBg = isLight
    ? "border-[#E5E7EB] bg-white hover:border-[#0F766E]/40"
    : "border-white/[0.08] bg-[#121824] hover:border-[#10B981]/40";

  return (
    <aside
      aria-label="Settings navigation"
      className={`flex h-full w-full shrink-0 flex-col border-b md:w-80 md:border-b-0 md:border-r ${asideBg}`}
    >
      {/* Top wordmark + Search pill + Green outline Settings heading */}
      <div className="shrink-0 space-y-3 px-4 pt-4 pb-3">
        <div className="flex items-center justify-between">
          <div
            className={`flex items-center select-none tracking-[0.14em] font-bold text-[15px] ${textPrimary}`}
          >
            <span>UQ</span>
            <span className={accentText}>Z</span>
            <span>ERA</span>
          </div>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${accentBorder} ${accentText}`}
          >
            <Settings className="h-3 w-3" strokeWidth={1.75} />
            Settings
          </span>
        </div>

        {/* Live Search settings pill */}
        <div className="relative">
          <Search
            className={`pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 ${textMuted}`}
            strokeWidth={1.75}
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search settings"
            aria-label="Search settings"
            className={`w-full rounded-full border py-2 pl-9 pr-8 text-xs outline-none transition-colors focus:border-[#10B981] ${inputBg}`}
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear search"
              className={`absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-0.5 ${textMuted} hover:${textPrimary}`}
            >
              <X className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
          )}
        </div>

        {/* Clickable Profile Row */}
        <button
          type="button"
          onClick={() => onSelect("account")}
          className={`flex w-full items-center gap-3 rounded-2xl border p-3 text-left transition-colors ${profileCardBg} ${
            active === "account"
              ? isLight
                ? "ring-1 ring-[#0F766E]/40"
                : "ring-1 ring-[#10B981]/40"
              : ""
          }`}
        >
          <div
            className={`relative flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full border ${
              isLight
                ? "border-[#0F766E]/40 bg-[#0F766E]/10 text-[#0F766E]"
                : "border-[#10B981]/40 bg-[#10B981]/10 text-[#10B981]"
            }`}
          >
            {avatarDataUrl ? (
              <Image
                src={avatarDataUrl}
                alt={displayName}
                width={44}
                height={44}
                unoptimized
                className="h-full w-full object-cover"
              />
            ) : (
              <span className="text-sm font-bold">{initial}</span>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <p className={`truncate text-sm font-semibold ${textPrimary}`}>
                {displayName}
              </p>
              <span
                className={`inline-flex shrink-0 items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
                  isLight
                    ? "bg-[#0F766E]/10 text-[#0F766E]"
                    : "bg-[#10B981]/15 text-[#10B981]"
                }`}
              >
                <ShieldCheck className="h-2.5 w-2.5" strokeWidth={2} />
                Verified E2EE
              </span>
            </div>
            <p className={`mt-0.5 truncate font-mono text-[11px] ${textMuted}`}>
              {truncateShareId(publicID)}
            </p>
          </div>
        </button>
      </div>

      {/* Settings rows */}
      <nav
        aria-label="Settings sections"
        className="custom-scrollbar flex-1 space-y-1 overflow-y-auto px-3 pb-4"
      >
        {filteredRows.length === 0 ? (
          <p className={`px-3 py-6 text-center text-xs ${textMuted}`}>
            No settings match &ldquo;{query}&rdquo;
          </p>
        ) : (
          filteredRows.map(({ id, label, subtitle, Icon }) => {
            const isActive = active === id;
            return (
              <button
                key={id}
                type="button"
                aria-current={isActive ? "page" : undefined}
                onClick={() => onSelect(id)}
                className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors ${
                  isActive
                    ? isLight
                      ? "border-[#0F766E]/25 bg-[#0F766E]/10 text-[#0F766E]"
                      : "border-[#10B981]/25 bg-[#10B981]/12 text-[#10B981]"
                    : isLight
                      ? "border-transparent text-[#111827] hover:bg-gray-200/60"
                      : "border-transparent text-gray-200 hover:bg-white/[0.04]"
                }`}
              >
                <div
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${
                    isActive
                      ? isLight
                        ? "border-[#0F766E]/30 bg-white text-[#0F766E]"
                        : "border-[#10B981]/30 bg-[#0A0D14] text-[#10B981]"
                      : isLight
                        ? "border-[#E5E7EB] bg-white text-[#4B5563]"
                        : "border-white/[0.08] bg-[#121824] text-gray-400"
                  }`}
                >
                  <Icon className="h-4 w-4" strokeWidth={1.5} />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{label}</p>
                  <p
                    className={`truncate text-[11px] ${
                      isActive ? "opacity-80" : textMuted
                    }`}
                  >
                    {subtitle}
                  </p>
                </div>
              </button>
            );
          })
        )}
      </nav>
    </aside>
  );
}
