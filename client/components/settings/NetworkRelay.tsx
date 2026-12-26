"use client";

import React, { useCallback, useMemo, useState } from "react";
import { Activity, Check, Copy, Radio, RefreshCw, ShieldCheck } from "lucide-react";
import { useSettingsStore, type AutoReconnectPolicy } from "../../store/useSettingsStore";
import { useChatStore } from "../../store/useChatStore";
import { useVaultStore } from "../../store/useVaultStore";
import { copyWithAutoClear } from "../../lib/securityHardening";

const DEFAULT_RELAY_URL = "wss://uqzera-private-messenger.onrender.com/";
const DEFAULT_RELAY_HOST = "uqzera-private-messenger.onrender.com";
const RELAY_ORIGIN_COOKIE = "uqzera_relay_origin";

function syncRelayOriginCookie(rawUrl: string | null): void {
  if (typeof document === "undefined" || typeof window === "undefined") return;
  const secureFlag = window.location.protocol === "https:" ? "; Secure" : "";
  if (!rawUrl) {
    document.cookie = `${RELAY_ORIGIN_COOKIE}=; Max-Age=0; Path=/; SameSite=Lax${secureFlag}`;
    return;
  }
  const trimmed = rawUrl.trim();
  if (!trimmed || /\s/.test(trimmed) || trimmed.includes("?") || trimmed.includes("#")) {
    document.cookie = `${RELAY_ORIGIN_COOKIE}=; Max-Age=0; Path=/; SameSite=Lax${secureFlag}`;
    return;
  }
  try {
    const parsed = new URL(trimmed);
    const validScheme = parsed.protocol === "https:" || parsed.protocol === "wss:";
    const noPath = parsed.pathname === "" || parsed.pathname === "/";
    const noCreds = !parsed.username && !parsed.password;
    const noExtras = !parsed.search && !parsed.hash;
    if (!validScheme || !noPath || !noCreds || !noExtras || !parsed.hostname) {
      document.cookie = `${RELAY_ORIGIN_COOKIE}=; Max-Age=0; Path=/; SameSite=Lax${secureFlag}`;
      return;
    }
    if (parsed.host === DEFAULT_RELAY_HOST) {
      document.cookie = `${RELAY_ORIGIN_COOKIE}=; Max-Age=0; Path=/; SameSite=Lax${secureFlag}`;
      return;
    }
    const originValue = encodeURIComponent(`https://${parsed.host}`);
    document.cookie = `${RELAY_ORIGIN_COOKIE}=${originValue}; Path=/; SameSite=Lax${secureFlag}`;
  } catch {
    document.cookie = `${RELAY_ORIGIN_COOKIE}=; Max-Age=0; Path=/; SameSite=Lax${secureFlag}`;
  }
}

export default function NetworkRelay() {
  const relayUrl = useSettingsStore((s) => s.relayUrl);
  const setRelayUrl = useSettingsStore((s) => s.setRelayUrl);
  const autoReconnectPolicy = useSettingsStore((s) => s.autoReconnectPolicy);
  const setAutoReconnectPolicy = useSettingsStore((s) => s.setAutoReconnectPolicy);
  const coverTrafficJitter = useSettingsStore((s) => s.coverTrafficJitter);
  const setCoverTrafficJitter = useSettingsStore((s) => s.setCoverTrafficJitter);
  const sealedSenderEnabled = useSettingsStore((s) => s.sealedSenderEnabled);
  const setSealedSenderEnabled = useSettingsStore((s) => s.setSealedSenderEnabled);

  const relayStatus = useChatStore((s) => s.relayStatus);
  const receiptDiagnostics = useChatStore((s) => s.receiptDiagnostics);
  const reconnectRelay = useChatStore((s) => s.reconnectRelay);
  const identity = useVaultStore((s) => s.identity);

  const [urlDraft, setUrlDraft] = useState(relayUrl);
  const [copiedFp, setCopiedFp] = useState(false);
  const [rttHistory, setRttHistory] = useState<number[]>([]);
  const [pinging, setPinging] = useState(false);

  const popHex = useMemo(() => {
    const raw = identity?.signingPublicKey;
    if (!raw) return "";
    if (typeof raw === "string") return raw;
    return Array.from(raw, (b) => b.toString(16).padStart(2, "0")).join("");
  }, [identity]);

  const popFingerprint = useMemo(() => {
    if (!popHex) return "Initializing local PoP key...";
    return popHex.match(/.{1,8}/g)?.slice(0, 6).join(" ") ?? popHex;
  }, [popHex]);

  const handleSaveRelay = () => {
    const trimmed = urlDraft.trim();
    if (!trimmed) return;
    setRelayUrl(trimmed);
    syncRelayOriginCookie(trimmed);
  };

  const handleResetRelay = () => {
    setUrlDraft(DEFAULT_RELAY_URL);
    setRelayUrl(DEFAULT_RELAY_URL);
    syncRelayOriginCookie(null);
  };

  const handleCopyFingerprint = async () => {
    if (!popHex) return;
    const { copied } = await copyWithAutoClear(popHex);
    if (copied) {
      setCopiedFp(true);
      setTimeout(() => setCopiedFp(false), 1500);
    }
  };

  const handlePingRelay = useCallback(async () => {
    setPinging(true);
    const start = performance.now();
    try {
      await fetch("/api/relay/token", { method: "POST" });
      const elapsed = Math.max(1, Math.round(performance.now() - start));
      setRttHistory((prev) => [...prev.slice(-11), elapsed]);
    } catch {
      setRttHistory((prev) => [...prev.slice(-11), 0]);
    } finally {
      setPinging(false);
    }
  }, []);

  const sparklinePoints = useMemo(() => {
    if (rttHistory.length < 2) return "";
    const maxVal = Math.max(50, ...rttHistory);
    return rttHistory
      .map((val, idx) => {
        const x = (idx / Math.max(1, rttHistory.length - 1)) * 180;
        const y = 32 - Math.min(28, (val / maxVal) * 26);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");
  }, [rttHistory]);

  const statusColor =
    relayStatus === "connected"
      ? "bg-[#10B981]"
      : relayStatus === "connecting"
        ? "bg-amber-400 animate-pulse"
        : "bg-red-500";

  return (
    <div className="space-y-6">
      {/* Relay Endpoint & Status */}
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Radio className="h-4 w-4 text-[#10B981]" aria-hidden="true" />
            <div>
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Blind Relay Endpoint
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Zero-storage WebSocket relay carrying end-to-end encrypted envelopes only.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className={`h-2 w-2 rounded-full ${statusColor}`} aria-hidden="true" />
            <span className="font-mono text-[11px] capitalize text-[var(--text-secondary)]">
              {relayStatus}
            </span>
            <button
              type="button"
              onClick={() => void reconnectRelay()}
              aria-label="Reconnect relay"
              className="rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] p-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="flex gap-2">
          <input
            type="url"
            value={urlDraft}
            onChange={(e) => setUrlDraft(e.target.value)}
            aria-label="Custom relay WebSocket URL"
            placeholder="wss://uqzera-private-messenger.onrender.com/"
            className="flex-1 rounded-xl border border-[var(--border-strong)] bg-[var(--canvas)] px-3 py-2 font-mono text-xs text-[var(--text-primary)] focus:border-[#10B981] focus:outline-none"
          />
          <button
            type="button"
            onClick={handleSaveRelay}
            className="rounded-xl bg-[#10B981] px-3.5 py-2 text-xs font-semibold text-[#04140E] hover:opacity-90 transition-opacity"
          >
            Save
          </button>
          <button
            type="button"
            onClick={handleResetRelay}
            className="rounded-xl border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-3 py-2 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
          >
            Reset
          </button>
        </div>

        {/* Auto-reconnect policy */}
        <div className="pt-2 border-t border-[var(--border)]">
          <p className="text-xs font-medium text-[var(--text-primary)] mb-2">
            Auto-Reconnect Policy
          </p>
          <div className="grid grid-cols-3 gap-2">
            {(["aggressive", "balanced", "manual"] as AutoReconnectPolicy[]).map((policy) => (
              <button
                key={policy}
                type="button"
                onClick={() => setAutoReconnectPolicy(policy)}
                aria-pressed={autoReconnectPolicy === policy}
                className={`rounded-xl border px-3 py-2 text-xs font-medium capitalize transition-colors ${
                  autoReconnectPolicy === policy
                    ? "border-[#10B981] bg-[#10B981]/10 text-[#10B981]"
                    : "border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                {policy}
              </button>
            ))}
          </div>
        </div>

        {/* Cover traffic jitter & Sealed sender */}
        <div className="space-y-3 pt-2 border-t border-[var(--border)]">
          <label className="flex items-center justify-between gap-3 cursor-pointer">
            <div>
              <p className="text-xs font-medium text-[var(--text-primary)]">
                Cover-Traffic Timing Jitter
              </p>
              <p className="text-[11px] text-[var(--text-secondary)]">
                Add small randomized dispatch jitter to obscure outbound packet cadence.
              </p>
            </div>
            <input
              type="checkbox"
              checked={coverTrafficJitter}
              onChange={(e) => setCoverTrafficJitter(e.target.checked)}
              className="h-4 w-4 accent-[#10B981]"
            />
          </label>

          <label className="flex items-center justify-between gap-3 cursor-pointer">
            <div>
              <p className="text-xs font-medium text-[var(--text-primary)]">
                Sealed-Sender Envelope Mode
              </p>
              <p className="text-[11px] text-[var(--text-secondary)]">
                Embed sender metadata inside encrypted payload when sending to compatible peers.
              </p>
            </div>
            <input
              type="checkbox"
              checked={sealedSenderEnabled}
              onChange={(e) => setSealedSenderEnabled(e.target.checked)}
              className="h-4 w-4 accent-[#10B981]"
            />
          </label>
        </div>
      </section>

      {/* PoP Identity Fingerprint */}
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[#10B981]" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              PoP Identity Fingerprint
            </h2>
          </div>
          <button
            type="button"
            onClick={() => void handleCopyFingerprint()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--hover)]"
          >
            {copiedFp ? (
              <>
                <Check className="h-3.5 w-3.5 text-[#10B981]" aria-hidden="true" />
                Copied
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                Copy
              </>
            )}
          </button>
        </div>
        <p className="rounded-xl border border-[var(--border)] bg-[var(--canvas)] p-3 font-mono text-xs text-[var(--text-primary)] break-all">
          {popFingerprint}
        </p>
      </section>

      {/* Diagnostics Drawer */}
      <section
        data-testid="network-diagnostics"
        className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-4"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-[#10B981]" aria-hidden="true" />
            <div>
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Relay & Receipt Diagnostics
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Plaintext-free counters for delivery receipts, crypto runtime, and token RTT.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handlePingRelay()}
            disabled={pinging}
            className="rounded-lg border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--hover)] disabled:opacity-50"
          >
            {pinging ? "Pinging..." : "Ping Token API"}
          </button>
        </div>

        {rttHistory.length > 0 && (
          <div className="flex items-center justify-between rounded-xl border border-[var(--border)] bg-[var(--canvas)] px-3.5 py-2.5">
            <div>
              <p className="text-[11px] text-[var(--text-secondary)]">Latest RTT</p>
              <p className="font-mono text-sm font-semibold text-[#10B981] tabular-nums">
                {rttHistory[rttHistory.length - 1]} ms
              </p>
            </div>
            {sparklinePoints && (
              <svg width="180" height="36" viewBox="0 0 180 36" aria-label="RTT sparkline">
                <polyline
                  fill="none"
                  stroke="#10B981"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={sparklinePoints}
                />
              </svg>
            )}
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {[
            ["Receipts Sent", receiptDiagnostics.receiptsSent],
            ["Receipts Recv", receiptDiagnostics.receiptsReceived],
            ["Receipts Applied", receiptDiagnostics.receiptsApplied],
            ["Receipts Dropped", receiptDiagnostics.receiptsDropped],
          ].map(([label, value]) => (
            <div
              key={String(label)}
              className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2"
            >
              <p className="text-[10px] text-[var(--text-secondary)]">{label}</p>
              <p className="mt-0.5 font-mono text-sm font-semibold text-[var(--text-primary)] tabular-nums">
                {value}
              </p>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[var(--text-secondary)] pt-2 border-t border-[var(--border)]">
          <span>WebCrypto: {typeof crypto !== "undefined" && Boolean(crypto.subtle) ? "OK" : "Unavailable"}</span>
          <span>SW Cache: UQZERA-shell-v3</span>
          <span>Last Drop: {receiptDiagnostics.lastDropReason || "none"}</span>
        </div>
      </section>
    </div>
  );
}
