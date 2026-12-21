"use client";

import { useEffect } from "react";
import { useChatStore } from "../../store/useChatStore";
import { useSettingsStore } from "../../store/useSettingsStore";
import IconBellOff from "../icons/IconBellOff";

const PREVIEW_KEY = "uqzera.settings.notifications.preview";
const RINGTONE_KEY = "uqzera.settings.notifications.ringtone";

export default function NotificationSettings() {
  const theme = useSettingsStore((s) => s.theme);
  const preview = useSettingsStore((s) => s.showPreviews);
  const setPreview = useSettingsStore((s) => s.setShowPreviews);
  const ringtone = useSettingsStore((s) => s.notificationSounds);
  const setRingtone = useSettingsStore((s) => s.setNotificationSounds);
  const chats = useChatStore((s) => s.chats);

  useEffect(() => {
    localStorage.setItem(PREVIEW_KEY, String(preview));
  }, [preview]);

  useEffect(() => {
    localStorage.setItem(RINGTONE_KEY, String(ringtone));
  }, [ringtone]);

  const mutedChats = chats.filter(
    (c) => c.mutedForever || (c.mutedUntil && c.mutedUntil > Date.now()),
  );

  const isLight = theme === "light";
  const cardBg = isLight
    ? "border-[#E5E7EB] bg-[#F8F9FB]"
    : "border-white/[0.08] bg-[#121824]";
  const innerBg = isLight
    ? "border-[#E5E7EB] bg-white"
    : "border-white/[0.08] bg-[#0A0D14]";
  const textPrimary = isLight ? "text-[#111827]" : "text-gray-100";
  const textSecondary = isLight ? "text-[#4B5563]" : "text-gray-300";
  const textMuted = isLight ? "text-[#6B7280]" : "text-gray-400";

  return (
    <div className="flex flex-col gap-5">
      <div className={`rounded-2xl border p-4 ${cardBg}`}>
        <h2 className={`text-sm font-semibold ${textPrimary}`}>Message Preview</h2>
        <p className={`mt-1 text-xs ${textMuted}`}>
          Show message content in notifications.
        </p>
        <div className="mt-3 flex items-center justify-between gap-4">
          <span className={`text-xs ${textSecondary}`}>{preview ? "On" : "Off"}</span>
          <Toggle
            checked={preview}
            onChange={setPreview}
            isLight={isLight}
            label="Toggle message preview"
          />
        </div>
      </div>

      <div className={`rounded-2xl border p-4 ${cardBg}`}>
        <h2 className={`text-sm font-semibold ${textPrimary}`}>Notification Sounds</h2>
        <p className={`mt-1 text-xs ${textMuted}`}>
          Play a sound for incoming messages.
        </p>
        <div className="mt-3 flex items-center justify-between gap-4">
          <span className={`text-xs ${textSecondary}`}>{ringtone ? "On" : "Off"}</span>
          <Toggle
            checked={ringtone}
            onChange={setRingtone}
            isLight={isLight}
            label="Toggle notification sounds"
          />
        </div>
      </div>

      <div className={`rounded-2xl border p-4 ${cardBg}`}>
        <h2 className={`text-sm font-semibold ${textPrimary}`}>Muted Chats</h2>
        <p className={`mt-1 text-xs ${textMuted}`}>
          Conversations with notifications silenced.
        </p>
        {mutedChats.length === 0 ? (
          <p className={`mt-3 text-xs ${textMuted}`}>No muted chats.</p>
        ) : (
          <ul className="mt-3 flex flex-col gap-2">
            {mutedChats.map((c) => (
              <li
                key={c.id}
                className={`flex items-center justify-between gap-3 rounded-xl border px-3 py-2 ${innerBg}`}
              >
                <div className="min-w-0">
                  <p className={`truncate text-sm ${textPrimary}`}>{c.alias}</p>
                  <p className={`truncate font-mono text-[10px] ${textMuted}`}>
                    {c.mutedForever
                      ? "Muted forever"
                      : `Muted until ${c.mutedUntil ? new Date(c.mutedUntil).toLocaleString() : ""}`}
                  </p>
                </div>
                <IconBellOff size={14} className={`shrink-0 ${textMuted}`} />
              </li>
            ))}
          </ul>
        )}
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
