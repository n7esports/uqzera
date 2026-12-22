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
  HardDrive,
  FileText,
  Scale,
  ShieldCheck,
  QrCode,
  Radio,
  MessageSquare,
  X,
} from "lucide-react";
import { useProfileStore } from "../../store/useProfileStore";
import { useVaultStore } from "../../store/useVaultStore";
import { buildShareId, truncateShareId } from "../../lib/shareId";
import { UqzeraWordmark } from "../shell/UqzeraLogo";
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
    subtitle: "Profile, Share ID & identity card",
    keywords: "account profile username bio avatar share id qr card backup export import",
    Icon: User,
  },
  {
    id: "privacy",
    label: "Privacy & Lock",
    subtitle: "App Lock, curtain, quick-hide & TTL",
    keywords: "privacy security lock pin duress curtain quick hide disguise tab typing safety number ttl exif",
    Icon: Shield,
  },
  {
    id: "network",
    label: "Network & Relay",
    subtitle: "Relay URL, PoP key, RTT & diagnostics",
    keywords: "network relay websocket pop fingerprint diagnostics receipts rtt ping jitter sealed sender",
    Icon: Radio,
  },
  {
    id: "appearance",
    label: "Appearance",
    subtitle: "Themes, chat doodles & density",
    keywords: "appearance theme dark light obsidian doodle wallpaper texture density text size workspace",
    Icon: Palette,
  },
  {
    id: "chat-input",
    label: "Chat & Input",
    subtitle: "Send key, Markdown, spellcheck & links",
    keywords: "chat input enter send markdown bold italic code spellcheck links verified badges",
    Icon: MessageSquare,
  },
  {
    id: "notifications",
    label: "Notifications & Sound",
    subtitle: "Alerts, tones, quiet hours & motion",
    keywords: "notifications messages sounds tones volume quiet hours previews motion shortcuts crypto inspector",
    Icon: Bell,
  },
  {
    id: "storage",
    label: "Storage & Backup",
    subtitle: "Quota, .uqz.enc backup & panic wipe",
    keywords: "storage backup export import encrypted purge persist panic wipe cache",
    Icon: HardDrive,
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

export function SettingsSidebar({
  active,
  onSelect,
}: {
  active: SettingsSection | null;
  onSelect: (_id: SettingsSection) => void;
}) {
  const [query, setQuery] = useState("");
  const profileDisplayName = useProfileStore((s) => s.displayName);
  const avatarDataUrl = useProfileStore((s) => s.avatarDataUrl);
  const identity = useVaultStore((s) => s.identity);

  const publicID = useMemo(() => buildShareId(identity), [identity]);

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

  const displayName = profileDisplayName?.trim() || "UQZERA User";
  const initial = displayName[0]?.toUpperCase() || "U";
  const displayShareId = publicID ? truncateShareId(publicID) : "Preparing ID…";

  return (
    <aside
      aria-label="Settings navigation"
      className="flex h-full w-full shrink-0 flex-col border-b border-[var(--border)] bg-[var(--sidebar)] md:w-80 md:border-b-0 md:border-r"
    >
      {/* Top wordmark + Search pill + Green outline Settings heading + QR shortcut */}
      <div className="shrink-0 space-y-3 px-4 pt-4 pb-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center select-none">
            <UqzeraWordmark />
          </div>
          <div className="flex items-center gap-1">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--accent)]/40 px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent)]">
              <Settings className="h-3 w-3" strokeWidth={1.75} />
              Settings
            </span>
            <button
              type="button"
              data-testid="settings-qr-shortcut"
              aria-label="My QR code"
              title="My QR code"
              onClick={() => onSelect("account")}
              className="inline-flex h-10 w-10 min-h-[40px] min-w-[40px] items-center justify-center rounded-full border-0 bg-transparent text-[var(--accent)] transition-[background-color,transform] duration-150 hover:bg-[var(--hover)] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/60"
            >
              <QrCode className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Live Search settings pill */}
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]"
            strokeWidth={1.75}
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search settings"
            aria-label="Search settings"
            className="w-full rounded-full border border-[var(--border)] bg-[var(--surface)] py-2 pl-9 pr-8 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none transition-colors focus:border-[var(--accent)]"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <X className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
          )}
        </div>

        {/* Clickable Profile Row */}
        <button
          type="button"
          onClick={() => onSelect("account")}
          className={`flex w-full items-center gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3 text-left transition-colors hover:border-[var(--accent)]/40 ${
            active === "account" ? "ring-1 ring-[var(--accent)]/40" : ""
          }`}
        >
          <div className="relative flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[var(--accent)]/40 bg-[var(--accent-tint)] text-[var(--accent)]">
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
              <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
                {displayName}
              </p>
              <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-[var(--accent-tint)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--accent)]">
                <ShieldCheck className="h-2.5 w-2.5" strokeWidth={2} />
                Verified E2EE
              </span>
            </div>
            <p className="mt-0.5 truncate font-mono text-[11px] text-[var(--text-muted)]">
              {displayShareId}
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
          <p className="px-3 py-6 text-center text-xs text-[var(--text-muted)]">
            No settings match &ldquo;{query}&rdquo;
          </p>
        ) : (
          filteredRows.map(({ id, label, subtitle, Icon }) => {
            const isActive = active === id;
            return (
              <button
                key={id}
                type="button"
                data-testid={`settings-row-${id}`}
                aria-current={isActive ? "page" : undefined}
                onClick={() => onSelect(id)}
                className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors ${
                  isActive
                    ? "border-[var(--accent)]/25 bg-[var(--selected)] text-[var(--accent)]"
                    : "border-transparent text-[var(--text-primary)] hover:bg-[var(--hover)]"
                }`}
              >
                <div
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${
                    isActive
                      ? "border-[var(--accent)]/30 bg-[var(--canvas)] text-[var(--accent)]"
                      : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)]"
                  }`}
                >
                  <Icon className="h-4 w-4" strokeWidth={1.5} />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{label}</p>
                  <p
                    className={`truncate text-[11px] ${
                      isActive ? "opacity-80" : "text-[var(--text-muted)]"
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
