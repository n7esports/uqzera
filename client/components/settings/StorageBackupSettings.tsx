"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  Download,
  HardDrive,
  RefreshCw,
  Trash2,
  Upload,
  Clock,
  ShieldCheck,
} from "lucide-react";
import {
  useSettingsStore,
  type AutoPurgeDays,
} from "../../store/useSettingsStore";
import { useChatStore } from "../../store/useChatStore";
import { useVaultStore } from "../../store/useVaultStore";
import {
  exportPortableBackup,
  importPortableBackup,
} from "../../lib/portableBackup";
import { encryptBackupPayload } from "../../lib/encryptedBackup";
import { PressHoldButton } from "../motion/MotionPrimitives";
import * as sqliteStore from "../../lib/sqliteStore";

const PURGE_OPTIONS: { value: AutoPurgeDays; label: string }[] = [
  { value: 0, label: "Off" },
  { value: 7, label: "7d" },
  { value: 30, label: "30d" },
  { value: 90, label: "90d" },
];

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

function toShortFingerprint(bytes?: Uint8Array | null): string {
  if (!bytes || bytes.length === 0) return "Generating…";
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
  return `${hex.slice(0, 8)} ${hex.slice(8, 16)} ${hex.slice(16, 24)} ${hex.slice(24, 32)}`;
}

export default function StorageBackupSettings() {
  const autoPurgeDays = useSettingsStore((s) => s.autoPurgeDays);
  const setAutoPurgeDays = useSettingsStore((s) => s.setAutoPurgeDays);
  const relayUrl = useSettingsStore((s) => s.relayUrl);

  const chats = useChatStore((s) => s.chats);
  const messagesMap = useChatStore((s) => s.messagesMap);
  const notes = useChatStore((s) => s.notes);
  const relayStatus = useChatStore((s) => s.relayStatus);
  const purgeExpiredMessages = useChatStore((s) => s.purgeExpiredMessages);
  const loadChats = useChatStore((s) => s.loadChats);
  const showToast = useChatStore((s) => s.showToast);

  const identity = useVaultStore((s) => s.identity);

  // Storage estimate
  const [usageBytes, setUsageBytes] = useState<number>(0);
  const [quotaBytes, setQuotaBytes] = useState<number>(0);
  const [confirmClearCache, setConfirmClearCache] = useState(false);
  const [cacheStatus, setCacheStatus] = useState<string | null>(null);

  // Backup state
  const [backupPassphrase, setBackupPassphrase] = useState("");
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupStatus, setBackupStatus] = useState<string | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Relay ping latency
  const [pingMs, setPingMs] = useState<number | null>(null);
  const [pinging, setPinging] = useState(false);

  const refreshStorageEstimate = useCallback(async () => {
    if (typeof navigator === "undefined" || !navigator.storage?.estimate) return;
    try {
      const est = await navigator.storage.estimate();
      setUsageBytes(est.usage ?? 0);
      setQuotaBytes(est.quota ?? 0);
    } catch {
      // ignore unsupported storage estimate
    }
  }, []);

  const measureRelayPing = useCallback(async () => {
    if (typeof window === "undefined") return;
    setPinging(true);
    const started = performance.now();
    try {
      const target =
        window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1"
          ? "http://127.0.0.1:8080/health"
          : relayUrl.replace(/^wss:/i, "https:").replace(/^ws:/i, "http:").replace(/\/$/, "") + "/health";
      await fetch(target, { mode: "no-cors", cache: "no-store" });
      setPingMs(Math.max(1, Math.round(performance.now() - started)));
    } catch {
      setPingMs(null);
    } finally {
      setPinging(false);
    }
  }, [relayUrl]);

  useEffect(() => {
    void refreshStorageEstimate();
    void measureRelayPing();
  }, [refreshStorageEstimate, measureRelayPing]);

  const usagePercent = useMemo(() => {
    if (quotaBytes <= 0) return 0;
    return Math.min(100, Math.max(0.5, (usageBytes / quotaBytes) * 100));
  }, [usageBytes, quotaBytes]);

  const handleClearMediaCache = async () => {
    const prevUsage = usageBytes;
    try {
      if (typeof window !== "undefined" && "caches" in window) {
        const keys = await window.caches.keys();
        const mediaKeys = keys.filter((k) => !k.startsWith("UQZERA-shell-"));
        await Promise.all(mediaKeys.map((k) => window.caches.delete(k)));
      }
      setConfirmClearCache(false);
      setCacheStatus("Browser media cache cleared.");
      if (typeof navigator !== "undefined" && navigator.storage?.estimate) {
        const est = await navigator.storage.estimate();
        const nextUsage = est.usage ?? 0;
        // Avoid Chromium lazy-GC journal spike displaying a higher number right after clearing
        setUsageBytes(prevUsage > 0 ? Math.min(prevUsage, nextUsage) : nextUsage);
        setQuotaBytes(est.quota ?? quotaBytes);
      }
      showToast?.({
        id: "media-cache-cleared",
        message: "Media cache cleared",
        type: "success",
      });
    } catch {
      setCacheStatus("Could not clear browser caches.");
    }
  };

  const handleExportBackup = async () => {
    setBackupBusy(true);
    setBackupError(null);
    setBackupStatus(null);
    try {
      const settingsSnapshot = useSettingsStore.getState();
      const raw = await exportPortableBackup(
        {
          chats,
          messagesMap,
          notes,
          settings: {
            theme: settingsSnapshot.theme,
            chatDoodleTheme: settingsSnapshot.chatDoodleTheme,
            canvasTexture: settingsSnapshot.canvasTexture,
            messageDensity: settingsSnapshot.messageDensity,
            textSize: settingsSnapshot.textSize,
            defaultTtl: settingsSnapshot.defaultTtl,
            autoPurgeDays: settingsSnapshot.autoPurgeDays,
            enterToSend: settingsSnapshot.enterToSend,
            keepChatsArchived: settingsSnapshot.keepChatsArchived,
            showSandboxChat: settingsSnapshot.showSandboxChat,
            tabDisguise: settingsSnapshot.tabDisguise,
          },
        },
        backupPassphrase,
      );

      const blob = new Blob([raw], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `uqzera-backup-${new Date().toISOString().slice(0, 10)}.uqz.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      setBackupStatus(
        backupPassphrase.trim()
          ? "Encrypted .uqz.json backup downloaded."
          : "Portable .uqz.json backup downloaded.",
      );
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : "Export failed.");
    } finally {
      setBackupBusy(false);
    }
  };

  const handleImportFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setBackupBusy(true);
    setBackupError(null);
    setBackupStatus(null);
    try {
      const rawText = await file.text();
      const restored = await importPortableBackup(rawText, backupPassphrase);

      for (const chat of restored.chats) {
        await sqliteStore.saveChat(chat);
      }
      for (const list of Object.values(restored.messagesMap)) {
        if (Array.isArray(list)) {
          for (const msg of list) {
            await sqliteStore.saveMessage(msg as never);
          }
        }
      }
      for (const note of restored.notes) {
        await sqliteStore.saveNote(note);
      }

      await loadChats();
      setBackupStatus(
        `Restored ${restored.chats.length} chats and ${restored.notes.length} notes.`,
      );
      showToast?.({
        id: "backup-restored",
        message: "Portable backup restored",
        type: "success",
      });
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : "Restore failed.");
    } finally {
      setBackupBusy(false);
    }
  };

  const handlePurgeChange = async (days: AutoPurgeDays) => {
    setAutoPurgeDays(days);
    if (days > 0) {
      const removed = await purgeExpiredMessages(days);
      if (removed > 0) {
        showToast?.({
          id: "auto-purge-trimmed",
          message: `Purged ${removed} expired message${removed === 1 ? "" : "s"}`,
          type: "info",
        });
      }
    }
  };

  const statusLabel =
    relayStatus === "connected"
      ? "Connected"
      : relayStatus === "connecting"
        ? "Reconnecting"
        : relayStatus === "error"
          ? "Reconnecting"
          : "Standby";

  return (
    <div className="space-y-5">
      <RecoveryKitVerificationCard />

      {/* Local Storage Meter */}
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-[var(--shadow-card)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <HardDrive className="h-4 w-4 text-[var(--accent)]" strokeWidth={1.75} aria-hidden="true" />
            <div>
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Local Storage Meter
              </h3>
              <p className="text-xs text-[var(--text-secondary)]">
                Encrypted SQLite messages, notes, and browser cache on this device.
              </p>
            </div>
          </div>
          <span className="font-mono text-xs text-[var(--text-secondary)]">
            {formatBytes(usageBytes)} / {quotaBytes > 0 ? formatBytes(quotaBytes) : "Browser managed"}
          </span>
        </div>

        <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--surface-subtle)] border border-[var(--border)]">
          <div
            className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-300"
            style={{ width: `${usagePercent}%` }}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          {!confirmClearCache ? (
            <button
              type="button"
              data-testid="clear-media-cache"
              onClick={() => setConfirmClearCache(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--hover)] transition-colors"
            >
              <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              Clear Media Cache
            </button>
          ) : (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2">
              <span className="text-xs text-[var(--text-primary)]">
                Clear cached assets? Your encrypted chats remain intact.
              </span>
              <button
                type="button"
                onClick={() => void handleClearMediaCache()}
                className="rounded-lg bg-[var(--accent)] px-2.5 py-1 text-xs font-semibold text-[var(--on-accent)] hover:bg-[var(--accent-hover)]"
              >
                Confirm
              </button>
              <button
                type="button"
                onClick={() => setConfirmClearCache(false)}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1 text-xs text-[var(--text-secondary)] hover:bg-[var(--hover)]"
              >
                Cancel
              </button>
            </div>
          )}
          {cacheStatus && (
            <span className="text-xs text-[var(--accent)]">{cacheStatus}</span>
          )}
        </div>
      </section>

      {/* Portable Backup Export & Import */}
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-[var(--shadow-card)] space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            Portable Backup (.uqz.json)
          </h3>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Export contacts, chats, notes, and settings. Optional export-only AES-GCM passphrase keeps daily usage completely lock-free.
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!backupBusy) void handleExportBackup();
          }}
          className="space-y-4"
        >
          <input
            type="text"
            name="username"
            autoComplete="username"
            value="uqzera-vault"
            readOnly
            tabIndex={-1}
            className="sr-only"
            aria-hidden="true"
          />
          <div>
            <label
              htmlFor="backup-passphrase"
              className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]"
            >
              Optional Export / Import Passphrase
            </label>
            <input
              id="backup-passphrase"
              type="password"
              autoComplete="new-password"
              value={backupPassphrase}
              onChange={(e) => setBackupPassphrase(e.target.value)}
              placeholder="Optional passphrase (.uqz.enc)"
              className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] outline-none focus:border-[var(--accent)]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="submit"
              data-testid="export-portable-backup"
              disabled={backupBusy}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3.5 py-2 text-xs font-semibold text-[var(--on-accent)] transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              {backupPassphrase.trim().length > 0 ? "Export .uqz.enc" : "Export .uqz.json"}
            </button>

            <button
              type="button"
              data-testid="import-portable-backup"
              disabled={backupBusy}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--hover)] disabled:opacity-50"
            >
              <Upload className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              Restore from .uqz.json
            </button>

            <input
              ref={fileInputRef}
              type="file"
              accept=".json,.uqz.json,application/json"
              onChange={(e) => void handleImportFile(e)}
              className="hidden"
            />
          </div>
        </form>

        {backupStatus && (
          <p className="text-xs font-medium text-[var(--accent)]">{backupStatus}</p>
        )}
        {backupError && (
          <p role="alert" className="text-xs font-medium text-[var(--danger)]">
            {backupError}
          </p>
        )}
      </section>

      {/* Auto-Purge Old Messages */}
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-[var(--shadow-card)] space-y-3">
        <div className="flex items-start gap-2.5">
          <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" strokeWidth={1.75} aria-hidden="true" />
          <div>
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              Auto-Purge Old Messages
            </h3>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
              Automatically trim local messages older than the selected retention window.
            </p>
          </div>
        </div>

        <div className="inline-flex rounded-xl border border-[var(--border-strong)] bg-[var(--surface-subtle)] p-1">
          {PURGE_OPTIONS.map((opt) => {
            const active = autoPurgeDays === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                data-testid={`auto-purge-${opt.value}`}
                onClick={() => void handlePurgeChange(opt.value)}
                aria-pressed={active}
                className={`rounded-lg px-3.5 py-1.5 font-mono text-xs font-medium transition-colors ${
                  active
                    ? "bg-[var(--selected)] text-[var(--accent)] font-semibold"
                    : "text-[var(--text-secondary)] hover:bg-[var(--hover)] hover:text-[var(--text-primary)]"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* Live Relay Status & Key Fingerprints */}
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-[var(--shadow-card)] space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-[var(--accent)]" strokeWidth={1.75} aria-hidden="true" />
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              Live Relay Diagnostics
            </h3>
          </div>
          <button
            type="button"
            onClick={() => void measureRelayPing()}
            disabled={pinging}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--hover)] transition-colors"
          >
            <RefreshCw className={`h-3 w-3 ${pinging ? "animate-spin" : ""}`} strokeWidth={1.75} aria-hidden="true" />
            Ping
          </button>
        </div>

        <div className="rounded-xl border border-[var(--border)] bg-[var(--code-bg)] p-3.5 font-mono text-xs space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[var(--text-secondary)]">Relay State</span>
            <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--accent)]">
              <span className="h-2 w-2 rounded-full bg-[var(--accent)]" />
              {statusLabel}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[var(--text-secondary)]">Ping Latency</span>
            <span className="text-[var(--text-primary)] tabular-nums">
              {pingMs !== null ? `${pingMs} ms` : "N/A"}
            </span>
          </div>
          <div className="border-t border-[var(--border)] pt-2 space-y-1.5">
            <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-[var(--text-secondary)]">
              <ShieldCheck className="h-3.5 w-3.5 text-[var(--accent)]" strokeWidth={1.75} aria-hidden="true" />
              Local Device Key Fingerprints
            </div>
            <div className="flex flex-col gap-0.5 sm:flex-row sm:justify-between">
              <span className="text-[var(--text-secondary)]">X25519 (E2EE)</span>
              <span className="text-[var(--text-primary)]">
                {toShortFingerprint(identity?.encryptionPublicKey)}
              </span>
            </div>
            <div className="flex flex-col gap-0.5 sm:flex-row sm:justify-between">
              <span className="text-[var(--text-secondary)]">Ed25519 (PoP)</span>
              <span className="text-[var(--text-primary)]">
                {toShortFingerprint(identity?.signingPublicKey)}
              </span>
            </div>
          </div>
        </div>
      </section>

      <PersistentStorageAndWipeCard />
    </div>
  );
}

function PersistentStorageAndWipeCard() {
  const recoveryState = useVaultStore((s) => s.recoveryState);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [encPassphrase, setEncPassphrase] = useState("");
  const [encStatus, setEncStatus] = useState<string | null>(null);
  const [wipeStatus, setWipeStatus] = useState<string | null>(null);

  const wipeBlockedByRecovery = recoveryState === "RECOVERY_CRITICAL_KIT_MISSING";

  useEffect(() => {
    if (typeof navigator !== "undefined" && navigator.storage?.persisted) {
      void navigator.storage.persisted().then(setPersisted).catch(() => setPersisted(null));
    }
  }, []);

  const handleRequestPersist = async () => {
    if (typeof navigator === "undefined" || !navigator.storage?.persist) return;
    try {
      const granted = await navigator.storage.persist();
      setPersisted(granted);
    } catch {
      setPersisted(false);
    }
  };

  const handleExportEncrypted = async () => {
    setEncStatus(null);
    try {
      const chats = useChatStore.getState().chats;
      const notes = useChatStore.getState().notes;
      const envelope = await encryptBackupPayload(
        { exportedAt: Date.now(), chats, notes },
        encPassphrase,
      );
      const blob = new Blob([JSON.stringify(envelope, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `uqzera-backup-${new Date().toISOString().slice(0, 10)}.uqz.enc`;
      a.click();
      URL.revokeObjectURL(url);
      setEncPassphrase("");
      setEncStatus("Encrypted .uqz.enc backup downloaded.");
    } catch (err) {
      setEncStatus(err instanceof Error ? err.message : "Encrypted backup failed.");
    }
  };

  const handlePanicWipe = async () => {
    if (wipeBlockedByRecovery) {
      setWipeStatus(
        "Blocked: finalize your Recovery Kit read-back verification above before executing destructive wipes.",
      );
      return;
    }
    setWipeStatus("Wiping local workspace...");
    try {
      await useVaultStore.getState().resetLocalIdentity();
      if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
      }
      if (typeof caches !== "undefined") {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
      if (typeof window !== "undefined") {
        window.localStorage.clear();
      }
      setWipeStatus("Local storage, keys, service workers, and caches wiped cleanly.");
    } catch (err) {
      setWipeStatus(
        err instanceof Error ? err.message : "Wipe completed with partial browser restrictions.",
      );
    }
  };

  return (
    <section
      data-testid="storage-persist-and-wipe"
      className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-[var(--shadow-card)] space-y-5"
    >
      {/* Persistent Storage Lock */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            Persistent Storage Lock
          </h3>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Ask the browser not to evict local encrypted IndexedDB records under storage pressure.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded-full border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]">
            {persisted === true ? "Protected" : persisted === false ? "Best-effort" : "Unknown"}
          </span>
          <button
            type="button"
            onClick={() => void handleRequestPersist()}
            className="rounded-lg border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--hover)]"
          >
            Lock Storage
          </button>
        </div>
      </div>

      {/* Encrypted .uqz.enc Backup */}
      <div className="space-y-2 border-t border-[var(--border)] pt-4">
        <p className="text-sm font-medium text-[var(--text-primary)]">
          Passphrase-Encrypted Backup (.uqz.enc)
        </p>
        <p className="text-xs text-[var(--text-secondary)]">
          Encrypts your local chats and notes with PBKDF2-SHA256 + AES-GCM-256 before downloading.
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (encPassphrase.length >= 6) void handleExportEncrypted();
          }}
          className="flex flex-wrap gap-2"
        >
          <input
            type="text"
            name="username"
            autoComplete="username"
            value="uqzera-vault"
            readOnly
            tabIndex={-1}
            className="sr-only"
            aria-hidden="true"
          />
          <input
            type="password"
            autoComplete="new-password"
            value={encPassphrase}
            onChange={(e) => setEncPassphrase(e.target.value)}
            placeholder="Backup passphrase (min 6 chars)"
            aria-label="Encrypted backup passphrase"
            className="flex-1 min-w-[200px] rounded-xl border border-[var(--border-strong)] bg-[var(--canvas)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
          />
          <button
            type="submit"
            disabled={encPassphrase.length < 6}
            className="rounded-xl bg-[var(--accent)] px-3.5 py-2 text-xs font-semibold text-[var(--on-accent)] hover:bg-[var(--accent-hover)] disabled:opacity-40"
          >
            Export .uqz.enc
          </button>
        </form>
        {encStatus && <p className="text-xs text-[var(--accent)]">{encStatus}</p>}
      </div>

      {/* Press-and-Hold 1.2s Panic Wipe */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] pt-4">
        <div>
          <p className="text-sm font-medium text-[var(--danger)]">
            Panic Wipe Local Device Data
          </p>
          <p className="text-xs text-[var(--text-secondary)]">
            {wipeBlockedByRecovery
              ? "Blocked while RECOVERY_CRITICAL_KIT_MISSING is active. Confirm your Recovery Kit read-back first."
              : "Hold for 1.2 seconds to erase IndexedDB, local keys, caches, and localStorage. Releasing early cancels safely."}
          </p>
        </div>
        {wipeBlockedByRecovery ? (
          <button
            type="button"
            data-testid="panic-wipe-blocked-btn"
            disabled
            className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3.5 py-2 text-xs font-semibold text-[var(--text-secondary)] opacity-50 cursor-not-allowed"
          >
            Wipe Blocked Until Kit Verified
          </button>
        ) : (
          <PressHoldButton
            label="Hold 1.2s to Wipe"
            holdingLabel="Keep holding to wipe..."
            durationMs={1200}
            onConfirm={() => void handlePanicWipe()}
            testId="panic-wipe-hold-btn"
          />
        )}
      </div>
      {wipeStatus && <p className="text-xs text-[var(--text-secondary)]">{wipeStatus}</p>}
    </section>
  );
}

function RecoveryKitVerificationCard() {
  const recoveryState = useVaultStore((s) => s.recoveryState);
  const provisionalKit = useVaultStore((s) => s.provisionalRecoveryKit);
  const finalizedKitId = useVaultStore((s) => s.finalizedRecoveryKitId);
  const prepareVaultRecoveryKit = useVaultStore((s) => s.prepareVaultRecoveryKit);
  const finalizeVaultRecoveryKit = useVaultStore((s) => s.finalizeVaultRecoveryKit);

  const [busy, setBusy] = useState(false);
  const [scanCodeInput, setScanCodeInput] = useState("");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const readBackFileRef = useRef<HTMLInputElement | null>(null);

  const handlePrepareAndDownload = async () => {
    setBusy(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const prepared = await prepareVaultRecoveryKit();
      const copy = new Uint8Array(prepared.uqzeraKeyFileBytes.byteLength);
      copy.set(prepared.uqzeraKeyFileBytes);
      const blob = new Blob([copy.buffer], { type: "application/octet-stream" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `uqzera-recovery-${prepared.kitId}.uqzera-key`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setStatusMsg(
        "Provisional Recovery Kit staged. Re-upload the .uqzera-key file or enter the 28-character recovery code below to verify and finalize.",
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not generate Recovery Kit.");
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyKeyFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setBusy(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const buf = await file.arrayBuffer();
      const res = await finalizeVaultRecoveryKit({
        uqzeraKeyFileBytes: new Uint8Array(buf),
      });
      setScanCodeInput("");
      setStatusMsg(
        `Recovery Kit ${res.finalizedKitId} verified via full .uqzera-key file read-back (AEAD tag + canonical CBOR + slot unwrap).`,
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Recovery Kit .uqzera-key read-back verification failed.",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyCrockfordCode = async () => {
    setBusy(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const res = await finalizeVaultRecoveryKit({
        crockfordCode: scanCodeInput.trim(),
      });
      setScanCodeInput("");
      setStatusMsg(
        `Recovery Kit ${res.finalizedKitId} verified via Crockford Base32 + CRC-10/ATM scan-back and slot unwrap.`,
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Recovery code failed CRC-10/ATM or slot unwrap verification.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      data-testid="recovery-kit-card"
      className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-[var(--shadow-card)] space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="mt-0.5 h-4 w-4 shrink-0 text-[#10B981]"
            aria-hidden="true"
          >
            <circle cx="8" cy="15" r="4" />
            <path d="M10.85 12.15L19 4" />
            <path d="M18 5l2 2" />
            <path d="M15 8l2 2" />
          </svg>
          <div>
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              Vault Recovery Kit (.uqzera-key &amp; Crockford Code)
            </h3>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
              Generates an authenticated rk-v1 recovery slot and requires full export read-back
              verification before confirming the kit.
            </p>
          </div>
        </div>

        <span
          data-testid="recovery-kit-status-badge"
          className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold ${
            recoveryState === "RECOVERY_CRITICAL_KIT_MISSING"
              ? "border-[#F59E0B]/40 bg-[#F59E0B]/10 text-[#F59E0B]"
              : finalizedKitId
                ? "border-[#10B981]/40 bg-[#10B981]/10 text-[#10B981]"
                : "border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-secondary)]"
          }`}
        >
          {recoveryState === "RECOVERY_CRITICAL_KIT_MISSING"
            ? "RECOVERY_CRITICAL_KIT_MISSING"
            : finalizedKitId
              ? `Confirmed (${finalizedKitId})`
              : "Not Exported"}
        </span>
      </div>

      {provisionalKit && (
        <div
          data-testid="provisional-recovery-code-box"
          className="rounded-xl border border-[#10B981]/30 bg-[#080C14] p-3.5 space-y-1.5"
        >
          <p className="text-[11px] font-medium text-[#9CA3AF]">
            28-Character Crockford Base32 + CRC-10/ATM Recovery Code (save offline):
          </p>
          <p
            data-testid="provisional-crockford-code"
            className="select-all font-mono text-xs font-semibold tracking-wider text-[#10B981]"
          >
            {provisionalKit.crockfordCode}
          </p>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          data-testid="btn-prepare-recovery-kit"
          disabled={busy}
          onClick={() => void handlePrepareAndDownload()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#10B981] px-3.5 py-2 text-xs font-semibold text-[#04140E] transition-opacity hover:opacity-90 disabled:opacity-50"
        >
          {provisionalKit ? "Regenerate .uqzera-key Kit" : "Prepare & Export .uqzera-key"}
        </button>

        <button
          type="button"
          data-testid="btn-verify-uqzera-key-file"
          disabled={busy}
          onClick={() => readBackFileRef.current?.click()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--hover)] disabled:opacity-50"
        >
          Verify .uqzera-key File Read-Back
        </button>

        <input
          ref={readBackFileRef}
          data-testid="input-uqzera-key-file"
          type="file"
          accept=".uqzera-key,application/octet-stream"
          onChange={(e) => void handleVerifyKeyFile(e)}
          className="hidden"
        />
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border)] pt-3">
        <input
          type="text"
          data-testid="input-verify-crockford-code"
          value={scanCodeInput}
          onChange={(e) => setScanCodeInput(e.target.value)}
          placeholder="Enter 28-char Crockford code (XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX)"
          aria-label="Verify Crockford recovery code"
          className="flex-1 min-w-[230px] rounded-xl border border-[var(--border-strong)] bg-[var(--canvas)] px-3 py-2 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[#10B981] focus:outline-none"
        />
        <button
          type="button"
          data-testid="btn-verify-crockford-code"
          disabled={busy || scanCodeInput.trim().length < 28}
          onClick={() => void handleVerifyCrockfordCode()}
          className="rounded-xl border border-[#10B981]/40 bg-[#10B981]/12 px-3.5 py-2 text-xs font-semibold text-[#10B981] transition-colors hover:bg-[#10B981]/20 disabled:opacity-40"
        >
          Verify Code Scan-Back
        </button>
      </div>

      {statusMsg && (
        <p data-testid="recovery-kit-status-msg" className="text-xs font-medium text-[#10B981]">
          {statusMsg}
        </p>
      )}
      {errorMsg && (
        <p
          role="alert"
          data-testid="recovery-kit-error-msg"
          className="text-xs font-medium text-[var(--danger)]"
        >
          {errorMsg}
        </p>
      )}
    </section>
  );
}

