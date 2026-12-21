"use client";

import { useEffect, useState } from "react";
import { useSettingsStore } from "../../store/useSettingsStore";

const READ_RECEIPTS_KEY = "uqzera.settings.privacy.readReceipts";
const LAST_SEEN_KEY = "uqzera.settings.privacy.lastSeen";
const LEGACY_LAST_SEEN_KEY = "cloak.settings.privacy.lastSeen";

export default function PrivacySettings() {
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

  return (
    <div className="flex flex-col gap-5">
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <h2 className="text-sm font-semibold text-[var(--text-primary)]">Read Receipts</h2>
        <p className="mt-1 text-xs text-[var(--text-muted)]">
          Let others know when you read their messages.
        </p>
        <div className="mt-3 flex items-center justify-between gap-4">
          <span className="text-xs text-[var(--text-secondary)]">
            {readReceipts ? "On" : "Off"}
          </span>
          <Toggle
            checked={readReceipts}
            onChange={setReadReceipts}
            label="Toggle read receipts"
          />
        </div>
      </div>

      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <h2 className="text-sm font-semibold text-[var(--text-primary)]">Last Seen</h2>
        <p className="mt-1 text-xs text-[var(--text-muted)]">
          Show when you were last active.
        </p>
        <div className="mt-3 flex items-center justify-between gap-4">
          <span className="text-xs text-[var(--text-secondary)]">
            {lastSeen ? "On" : "Off"}
          </span>
          <Toggle
            checked={lastSeen}
            onChange={setLastSeen}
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
