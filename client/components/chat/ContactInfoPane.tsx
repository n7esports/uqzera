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
  Terminal,
  Trash2,
  Ban,
  X,
} from "lucide-react";
import { isSandboxChat, useChatStore, type ChatSummary } from "../../store/useChatStore";
import { useSettingsStore } from "../../store/useSettingsStore";
import * as sqliteStore from "../../lib/sqliteStore";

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
  const updateChat = useChatStore((s) => s.updateChat);
  const clearChatMessages = useChatStore((s) => s.clearChatMessages);
  const deleteChat = useChatStore((s) => s.deleteChat);
  const ephemeralTtl = useChatStore((s) => s.ephemeralTtl);
  const setEphemeralTtl = useChatStore((s) => s.setEphemeralTtl);
  const showToast = useChatStore((s) => s.showToast);
  const cryptoInspectorMode = useSettingsStore((s) => s.cryptoInspectorMode);

  const [fingerprint, setFingerprint] = useState("Computing...");
  const [copied, setCopied] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [ratchetCounters, setRatchetCounters] = useState<{
    sendCounter: number;
    receiveCounter: number;
  } | null>(null);

  useEffect(() => {
    if (!cryptoInspectorMode) {
      setRatchetCounters(null);
      return;
    }
    let cancelled = false;
    sqliteStore
      .getSession(chat.id)
      .then((session) => {
        if (cancelled) return;
        if (session) {
          setRatchetCounters({
            sendCounter: session.sendCounter,
            receiveCounter: session.receiveCounter,
          });
        } else {
          setRatchetCounters({ sendCounter: 0, receiveCounter: 0 });
        }
      })
      .catch(() => {
        if (!cancelled) setRatchetCounters({ sendCounter: 0, receiveCounter: 0 });
      });
    return () => {
      cancelled = true;
    };
  }, [chat.id, cryptoInspectorMode]);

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
  const sandbox = isSandboxChat(chat);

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
      className="flex h-full w-full sm:w-80 shrink-0 flex-col border-l border-[var(--border)] bg-[var(--sidebar)] overflow-y-auto custom-scrollbar"
    >
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-[var(--border)] px-4">
        <h2 className="text-sm font-semibold text-[var(--text-primary)]">Contact info</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close contact info"
          className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--hover)] transition-colors"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="flex flex-col gap-4 p-4">
        {/* Identity */}
        <div className="flex flex-col items-center text-center py-2">
          <div className="mb-3 flex h-16 w-16 items-center justify-center rounded-full border border-[var(--bubble-out-border)] bg-[var(--selected)] text-lg font-semibold text-[var(--accent)]">
            {initials || "U"}
          </div>
          <div className="flex items-center gap-1.5">
            <h3 className="text-base font-semibold text-[var(--text-primary)]">{chat.alias}</h3>
            {sandbox && (
              <span className="inline-flex items-center rounded-full border border-[var(--bubble-out-border)] bg-[var(--selected)] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--accent)]">
                Demo
              </span>
            )}
          </div>
          <span className="mt-1.5 inline-flex items-center gap-1 rounded-full border border-[var(--bubble-out-border)] bg-[var(--selected)] px-2.5 py-0.5 font-mono text-[10px] font-medium text-[var(--accent)]">
            <ShieldCheck className="h-3 w-3" aria-hidden="true" />
            {sandbox ? "Local Demo Sandbox" : "End-to-end encrypted"}
          </span>
        </div>

        {/* Share ID / Public Key */}
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] p-3">
          <div className="flex items-center justify-between gap-2 mb-1">
            <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-secondary)]">
              Share ID
            </span>
            <button
              type="button"
              onClick={handleCopyKey}
              className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-[var(--accent)] hover:bg-[var(--hover)] transition-colors"
            >
              {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              <span>{copied ? "Copied" : "Copy"}</span>
            </button>
          </div>
          <p className="break-all font-mono text-[11px] text-[var(--text-primary)]">
            {chat.recipientPubKey || "Key pending"}
          </p>
        </div>

        {/* Security Fingerprint */}
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] p-3">
          <div className="flex items-center justify-between gap-2 mb-1">
            <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-secondary)]">
              Security fingerprint
            </span>
            {onOpenVerifyKey && (
              <button
                type="button"
                onClick={onOpenVerifyKey}
                className="text-[11px] font-medium text-[var(--accent)] hover:underline"
              >
                Verify QR
              </button>
            )}
          </div>
          <p className="break-words font-mono text-[11px] leading-relaxed text-[var(--text-secondary)]">
            {fingerprint}
          </p>
        </div>

        {/* Live Crypto Inspector Mode */}
        {cryptoInspectorMode && (
          <div
            data-testid="crypto-inspector-panel"
            className="rounded-xl border border-[var(--border)] bg-[var(--code-bg)] p-3 font-mono text-[11px] space-y-1.5"
          >
            <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-[var(--accent)]">
              <Terminal className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              Crypto Inspector
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--text-secondary)]">Cipher</span>
              <span className="text-[var(--text-primary)]">XChaCha20-Poly1305</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--text-secondary)]">Ratchet (Tx / Rx)</span>
              <span className="text-[var(--text-primary)]">
                {ratchetCounters
                  ? `${ratchetCounters.sendCounter} / ${ratchetCounters.receiveCounter}`
                  : "0 / 0"}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--text-secondary)]">Key Exchange</span>
              <span className="text-[var(--accent)]">
                {isSandboxChat(chat)
                  ? "Local Sandbox"
                  : chat.peerSigningPubKey
                    ? "X25519 + Ed25519 Pinned"
                    : "X25519 Active"}
              </span>
            </div>
          </div>
        )}

        {/* Disappearing messages TTL */}
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] p-3">
          <div className="flex items-center gap-1.5 mb-2">
            <Clock className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
            <span className="text-xs font-medium text-[var(--text-primary)]">Disappearing (TTL)</span>
          </div>
          <div className="grid grid-cols-4 gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] p-0.5">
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
                    active ? "bg-[var(--selected)] text-[var(--accent)]" : "text-[var(--text-secondary)] hover:bg-[var(--hover)]"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Quick toggles */}
        <div className="flex flex-col divide-y divide-[var(--border)] rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] overflow-hidden">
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
            className="flex items-center justify-between px-3 py-2.5 text-xs text-[var(--text-primary)] hover:bg-[var(--hover)] transition-colors"
          >
            <span className="flex items-center gap-2">
              {muted ? <BellOff className="h-3.5 w-3.5" /> : <Bell className="h-3.5 w-3.5" />}
              <span>{muted ? "Unmute notifications" : "Mute notifications"}</span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => void updateChat(chat.id, { favorite: !chat.favorite })}
            className="flex items-center justify-between px-3 py-2.5 text-xs text-[var(--text-primary)] hover:bg-[var(--hover)] transition-colors"
          >
            <span className="flex items-center gap-2">
              <Star className={`h-3.5 w-3.5 ${chat.favorite ? "text-[var(--accent)]" : ""}`} />
              <span>{chat.favorite ? "Remove from favourites" : "Add to favourites"}</span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => void updateChat(chat.id, { blocked: !chat.blocked })}
            className="flex items-center justify-between px-3 py-2.5 text-xs text-[var(--text-primary)] hover:bg-[var(--hover)] transition-colors"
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
            className="flex items-center justify-between px-3 py-2.5 text-xs text-[var(--text-primary)] hover:bg-[var(--hover)] transition-colors"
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
              className="flex items-center justify-between px-3 py-2.5 text-xs text-[var(--danger)] hover:bg-[var(--danger-bg)] transition-colors"
            >
              <span className="flex items-center gap-2">
                <Trash2 className="h-3.5 w-3.5" />
                <span>Delete chat</span>
              </span>
            </button>
          ) : (
            <div className="flex items-center justify-between gap-2 px-3 py-2.5">
              <span className="text-xs text-[var(--danger)] font-medium">Delete permanently?</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="rounded-md px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--hover)]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void deleteChat(chat.id).then(() => onClose());
                  }}
                  className="rounded-md bg-[var(--danger-bg)] px-2 py-1 text-[11px] font-medium text-[var(--danger)] hover:opacity-90"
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
