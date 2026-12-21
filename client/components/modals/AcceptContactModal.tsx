"use client";

import React, { useState } from "react";
import { X, UserCheck } from "lucide-react";
import { useChatStore } from "../../store/useChatStore";

interface AcceptContactModalProps {
  open: boolean;
  senderEncryptionPubKey: string;
  packet: unknown;
  onClose: () => void;
}

export default function AcceptContactModal({
  open,
  senderEncryptionPubKey,
  packet: _packet,
  onClose,
}: AcceptContactModalProps) {
  const [nickname, setNickname] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const acceptPendingRequest = useChatStore((s) => s.acceptPendingRequest);

  if (!open) return null;

  const handleSave = async () => {
    setError(null);
    const trimmed = nickname.trim();
    if (trimmed.length < 1 || trimmed.length > 40) {
      setError("Nickname must be 1–40 characters.");
      return;
    }
    setSaving(true);
    try {
      await acceptPendingRequest(senderEncryptionPubKey, trimmed);
      setNickname("");
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not accept contact.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section
      aria-label="Accept Contact"
      className="fixed inset-0 z-40 flex h-full w-full flex-col bg-[var(--bg-app)] text-[var(--text-primary)]"
    >
      <header className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--bg-sidebar)] px-6 py-4">
        <div className="flex items-center gap-2.5">
          <UserCheck className="h-5 w-5 text-[var(--accent)]" />
          <h2 className="text-base font-semibold text-[var(--text-primary)]">
            Accept Contact Request
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          <X className="h-4 w-4" />
        </button>
      </header>

      <div className="flex flex-1 items-center justify-center p-6">
        <div className="w-full max-w-md rounded-2xl border border-[var(--border)] bg-[var(--bg-panel)] p-6 space-y-4">
          <p className="text-xs text-[var(--text-secondary)]">
            New chat request from{" "}
            <code className="font-mono text-[var(--text-primary)]">
              {senderEncryptionPubKey.substring(0, 12)}...
            </code>
          </p>
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-[var(--text-secondary)]">
              Nickname
            </span>
            <input
              value={nickname}
              maxLength={40}
              onChange={(e) => setNickname(e.target.value)}
              placeholder="How you know them"
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg-app)] px-3 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent)]"
            />
          </label>
          {error && <p className="text-xs text-[var(--danger)]">{error}</p>}
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving}
            className="w-full rounded-xl bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-[var(--text-inverse)] transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-60"
          >
            {saving ? "Saving..." : "Save Contact"}
          </button>
        </div>
      </div>
    </section>
  );
}
