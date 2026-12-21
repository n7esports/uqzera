"use client";

import { useEffect } from "react";
import { useChatStore } from "../../store/useChatStore";
import { useSettingsStore } from "../../store/useSettingsStore";
import IconBellOff from "../icons/IconBellOff";

const PREVIEW_KEY = "uqzera.settings.notifications.preview";
const RINGTONE_KEY = "uqzera.settings.notifications.ringtone";

export default function NotificationSettings() {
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

  return (
    <div className="flex flex-col gap-5">
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <h2 className="text-sm font-semibold text-[var(--text-primary)]">Message Preview</h2>
        <p className="mt-1 text-xs text-[var(--text-muted)]">
          Show message content in notifications.
        </p>
        <div className="mt-3 flex items-center justify-between gap-4">
          <span className="text-xs text-[var(--text-secondary)]">{preview ? "On" : "Off"}</span>
          <Toggle
            checked={preview}
            onChange={setPreview}
            label="Toggle message preview"
          />
        </div>
      </div>

      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <h2 className="text-sm font-semibold text-[var(--text-primary)]">Notification Sounds</h2>
        <p className="mt-1 text-xs text-[var(--text-muted)]">
          Play a sound for incoming messages.
        </p>
        <div className="mt-3 flex items-center justify-between gap-4">
          <span className="text-xs text-[var(--text-secondary)]">{ringtone ? "On" : "Off"}</span>
          <Toggle
            checked={ringtone}
            onChange={setRingtone}
            label="Toggle notification sounds"
          />
        </div>
      </div>

      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <h2 className="text-sm font-semibold text-[var(--text-primary)]">Muted Chats</h2>
        <p className="mt-1 text-xs text-[var(--text-muted)]">
          Conversations with notifications silenced.
        </p>
        {mutedChats.length === 0 ? (
          <p className="mt-3 text-xs text-[var(--text-muted)]">No muted chats.</p>
        ) : (
          <ul className="mt-3 flex flex-col gap-2">
            {mutedChats.map((c) => (
              <li
                key={c.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--canvas)] px-3 py-2"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm text-[var(--text-primary)]">{c.alias}</p>
                  <p className="truncate font-mono text-[10px] text-[var(--text-muted)]">
                    {c.mutedForever
                      ? "Muted forever"
                      : `Muted until ${c.mutedUntil ? new Date(c.mutedUntil).toLocaleString() : ""}`}
                  </p>
                </div>
                <IconBellOff size={14} className="shrink-0 text-[var(--text-muted)]" />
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
  label,
}: {
  checked: boolean;
  onChange: (_v: boolean) => void;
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
          ? "border-[var(--accent)] bg-[var(--accent)]"
          : "border-[var(--border-strong)] bg-[var(--canvas)]"
      }`}
    >
      <span
        className={`block h-4 w-4 rounded-full transition-transform ${
          checked
            ? "translate-x-4 bg-[var(--on-accent)]"
            : "translate-x-0 bg-[var(--text-muted)]"
        }`}
      />
    </button>
  );
}
