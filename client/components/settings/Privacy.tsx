"use client";

import { useEffect, useState } from "react";
import { useSettingsStore } from "../../store/useSettingsStore";

const READ_RECEIPTS_KEY = "uqzera.settings.privacy.readReceipts";
const LAST_SEEN_KEY = "uqzera.settings.privacy.lastSeen";
const LEGACY_LAST_SEEN_KEY = "cloak.settings.privacy.lastSeen";

export default function PrivacySettings() {
  const theme = useSettingsStore((s) => s.theme);
  const readReceipts = useSettingsStore((s) => s.readReceipts);
  const setReadReceipts = useSettingsStore((s) => s.setReadReceipts);
  const [lastSeen, setLastSeen] = useState(true);

  useEffect(() => {
    const l =
      localStorage.getItem(LAST_SEEN_KEY) ??
      localStorage.getItem(LEGACY_LAST_SEEN_KEY);
    if (l !== null) setLastSeen(l === "true");
  }, []);

  useEffect(() => {
    localStorage.setItem(READ_RECEIPTS_KEY, String(readReceipts));
  }, [readReceipts]);

  useEffect(() => {
    localStorage.setItem(LAST_SEEN_KEY, String(lastSeen));
  }, [lastSeen]);

  const isLight = theme === "light";
  const cardBg = isLight
    ? "border-[#E5E7EB] bg-[#F8F9FB]"
    : "border-white/[0.08] bg-[#121824]";
  const textPrimary = isLight ? "text-[#111827]" : "text-gray-100";
  const textSecondary = isLight ? "text-[#4B5563]" : "text-gray-300";
  const textMuted = isLight ? "text-[#6B7280]" : "text-gray-400";

  return (
    <div className="flex flex-col gap-5">
      <div className={`rounded-2xl border p-4 ${cardBg}`}>
        <h2 className={`text-sm font-semibold ${textPrimary}`}>Read Receipts</h2>
        <p className={`mt-1 text-xs ${textMuted}`}>
          Let others know when you read their messages.
        </p>
        <div className="mt-3 flex items-center justify-between gap-4">
          <span className={`text-xs ${textSecondary}`}>
            {readReceipts ? "On" : "Off"}
          </span>
          <Toggle
            checked={readReceipts}
            onChange={setReadReceipts}
            isLight={isLight}
            label="Toggle read receipts"
          />
        </div>
      </div>

      <div className={`rounded-2xl border p-4 ${cardBg}`}>
        <h2 className={`text-sm font-semibold ${textPrimary}`}>Last Seen</h2>
        <p className={`mt-1 text-xs ${textMuted}`}>
          Show when you were last active.
        </p>
        <div className="mt-3 flex items-center justify-between gap-4">
          <span className={`text-xs ${textSecondary}`}>
            {lastSeen ? "On" : "Off"}
          </span>
          <Toggle
            checked={lastSeen}
            onChange={setLastSeen}
            isLight={isLight}
            label="Toggle last seen"
          />
        </div>
      </div>
    </div>
  );
}

function Toggle({
  checked,
  onChange,
  isLight,
  label,
}: {
  checked: boolean;
  onChange: (_v: boolean) => void;
  isLight: boolean;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`inline-flex h-6 w-10 shrink-0 items-center rounded-full border p-0.5 transition-colors ${
        checked
          ? isLight
            ? "border-[#0F766E] bg-[#0F766E]"
            : "border-[#10B981] bg-[#10B981]"
          : isLight
            ? "border-[#D1D5DB] bg-white"
            : "border-white/[0.08] bg-[#0A0D14]"
      }`}
    >
      <span
        className={`block h-4 w-4 rounded-full transition-transform ${
          checked
            ? "translate-x-4 bg-white"
            : isLight
              ? "translate-x-0 bg-[#6B7280]"
              : "translate-x-0 bg-gray-400"
        }`}
      />
    </button>
  );
}
