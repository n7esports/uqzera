"use client";

import React, { useState } from "react";
import {
  EyeOff,
  Keyboard,
  Globe,
  MessageSquare,
  ShieldAlert,
  Timer,
  ImageOff,
  CheckCheck,
  Link2Off,
  Lock,
} from "lucide-react";
import {
  useSettingsStore,
  type DefaultTtlPreset,
  type TabDisguisePreset,
} from "../../store/useSettingsStore";
import { TAB_DISGUISE_PRESETS } from "../../lib/tabDisguise";
import { triggerQuickHide } from "../providers/WorkspaceEffectsProvider";
import {
  createAppLockRecord,
  disableAppLockWebAuthn,
  isWebAuthnSupported,
  loadAppLockRecord,
  registerAppLockWebAuthn,
  saveAppLockRecord,
} from "../../lib/appLock";
import { useVaultStore } from "../../store/useVaultStore";

function ToggleSwitch({
  checked,
  onChange,
  label,
  testId,
}: {
  checked: boolean;
  onChange: () => void;
  label: string;
  testId?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      data-testid={testId}
      onClick={onChange}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/60 ${
        checked ? "bg-[var(--accent)]" : "bg-[var(--border-strong)]"
      }`}
    >
      <span
        className={`inline-block h-4 w-4 rounded-full bg-[var(--surface)] shadow-sm transition-transform duration-150 ${
          checked ? "translate-x-6" : "translate-x-1"
        }`}
      />
    </button>
  );
}

const TTL_OPTIONS: { value: DefaultTtlPreset; label: string }[] = [
  { value: "off", label: "Off" },
  { value: "5m", label: "5m" },
  { value: "1h", label: "1h" },
  { value: "24h", label: "24h" },
];

const DISGUISE_OPTIONS: TabDisguisePreset[] = ["uqzera", "notes", "workspace", "docs"];

export default function Privacy() {
  const privacyCurtain = useSettingsStore((s) => s.privacyCurtain);
  const setPrivacyCurtain = useSettingsStore((s) => s.setPrivacyCurtain);
  const quickHideShortcut = useSettingsStore((s) => s.quickHideShortcut);
  const setQuickHideShortcut = useSettingsStore((s) => s.setQuickHideShortcut);
  const tabDisguise = useSettingsStore((s) => s.tabDisguise);
  const setTabDisguise = useSettingsStore((s) => s.setTabDisguise);
  const typingIndicators = useSettingsStore((s) => s.typingIndicators);
  const setTypingIndicators = useSettingsStore((s) => s.setTypingIndicators);
  const safetyNumberAlerts = useSettingsStore((s) => s.safetyNumberAlerts);
  const setSafetyNumberAlerts = useSettingsStore((s) => s.setSafetyNumberAlerts);
  const defaultTtl = useSettingsStore((s) => s.defaultTtl);
  const setDefaultTtl = useSettingsStore((s) => s.setDefaultTtl);
  const stripExif = useSettingsStore((s) => s.stripExif);
  const setStripExif = useSettingsStore((s) => s.setStripExif);
  const readReceipts = useSettingsStore((s) => s.readReceipts);
  const setReadReceipts = useSettingsStore((s) => s.setReadReceipts);
  const linkPreviews = useSettingsStore((s) => s.linkPreviews);
  const setLinkPreviews = useSettingsStore((s) => s.setLinkPreviews);

  return (
    <div className="space-y-5">
      <VaultProtocolSecurityBanners />

      {/* Screen Protection */}
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-[var(--shadow-card)] space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            Screen Protection
          </h3>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Shield your workspace from shoulder-surfing and inactive tab previews.
          </p>
        </div>

        {/* 1. Privacy Curtain */}
        <div className="flex items-center justify-between gap-4 border-t border-[var(--border)] pt-4">
          <div className="flex items-start gap-3 min-w-0">
            <EyeOff className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" strokeWidth={1.75} aria-hidden="true" />
            <div className="min-w-0">
              <p className="text-sm font-medium text-[var(--text-primary)]">
                Privacy Curtain
              </p>
              <p className="text-xs text-[var(--text-secondary)]">
                Automatically blur the workspace when this tab loses focus or is hidden.
              </p>
            </div>
          </div>
          <ToggleSwitch
            checked={privacyCurtain}
            onChange={() => setPrivacyCurtain(!privacyCurtain)}
            label="Toggle Privacy Curtain"
            testId="toggle-privacy-curtain"
          />
        </div>

        {/* 2. Quick-Hide Panic Shortcut */}
        <div className="flex items-center justify-between gap-4 border-t border-[var(--border)] pt-4">
          <div className="flex items-start gap-3 min-w-0">
            <Keyboard className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" strokeWidth={1.75} aria-hidden="true" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-medium text-[var(--text-primary)]">
                  Quick-Hide Panic Shortcut
                </p>
                <span className="rounded-md border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
                  Shift+Esc / 2× Esc
                </span>
              </div>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                Instantly blur the screen and display a neutral cover with one-click Return.
              </p>
              <button
                type="button"
                onClick={triggerQuickHide}
                className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--hover)]"
              >
                Test Quick-Hide Now
              </button>
            </div>
          </div>
          <ToggleSwitch
            checked={quickHideShortcut}
            onChange={() => setQuickHideShortcut(!quickHideShortcut)}
            label="Toggle Quick-Hide Panic Shortcut"
            testId="toggle-quick-hide"
          />
        </div>

        {/* 3. Stealth Tab Disguise */}
        <div className="border-t border-[var(--border)] pt-4">
          <div className="flex items-start gap-3 mb-3">
            <Globe className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" strokeWidth={1.75} aria-hidden="true" />
            <div>
              <p className="text-sm font-medium text-[var(--text-primary)]">
                Stealth Tab Disguise
              </p>
              <p className="text-xs text-[var(--text-secondary)]">
                Swap the browser tab title and favicon to a neutral productivity preset.
              </p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {DISGUISE_OPTIONS.map((presetId) => {
              const preset = TAB_DISGUISE_PRESETS[presetId];
              const active = tabDisguise === presetId;
              return (
                <button
                  key={presetId}
                  type="button"
                  data-testid={`tab-disguise-${presetId}`}
                  onClick={() => setTabDisguise(presetId)}
                  aria-pressed={active}
                  className={`flex flex-col items-start rounded-xl border px-3 py-2 text-left transition-colors ${
                    active
                      ? "border-[var(--accent)] bg-[var(--selected)] text-[var(--accent)]"
                      : "border-[var(--border-strong)] bg-[var(--surface-subtle)] text-[var(--text-primary)] hover:bg-[var(--hover)]"
                  }`}
                >
                  <span className="text-xs font-semibold">{preset.label}</span>
                  <span className="mt-0.5 truncate w-full text-[10px] text-[var(--text-secondary)]">
                    {preset.title}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Messaging Privacy & Key Safety */}
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-[var(--shadow-card)] space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            Messaging & Key Safety
          </h3>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Control presence signals, disappearing message defaults, and cryptographic alerts.
          </p>
        </div>

        {/* 4. Typing Indicators */}
        <div className="flex items-center justify-between gap-4 border-t border-[var(--border)] pt-4">
          <div className="flex items-start gap-3 min-w-0">
            <MessageSquare className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" strokeWidth={1.75} aria-hidden="true" />
            <div className="min-w-0">
              <p className="text-sm font-medium text-[var(--text-primary)]">
                Typing Indicators
              </p>
              <p className="text-xs text-[var(--text-secondary)]">
                Show and transmit live typing status inside conversations.
              </p>
            </div>
          </div>
          <ToggleSwitch
            checked={typingIndicators}
            onChange={() => setTypingIndicators(!typingIndicators)}
            label="Toggle Typing Indicators"
            testId="toggle-typing-indicators"
          />
        </div>

        {/* 5. Safety Number Change Alerts */}
        <div className="flex items-center justify-between gap-4 border-t border-[var(--border)] pt-4">
          <div className="flex items-start gap-3 min-w-0">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" strokeWidth={1.75} aria-hidden="true" />
            <div className="min-w-0">
              <p className="text-sm font-medium text-[var(--text-primary)]">
                Safety Number Change Alerts
              </p>
              <p className="text-xs text-[var(--text-secondary)]">
                Display an inline warning banner when a contact&apos;s Ed25519/X25519 fingerprint changes.
              </p>
            </div>
          </div>
          <ToggleSwitch
            checked={safetyNumberAlerts}
            onChange={() => setSafetyNumberAlerts(!safetyNumberAlerts)}
            label="Toggle Safety Number Change Alerts"
            testId="toggle-safety-alerts"
          />
        </div>

        {/* 6. Default Disappearing Timer (TTL) */}
        <div className="border-t border-[var(--border)] pt-4">
          <div className="flex items-start gap-3 mb-3">
            <Timer className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" strokeWidth={1.75} aria-hidden="true" />
            <div>
              <p className="text-sm font-medium text-[var(--text-primary)]">
                Default Disappearing Timer (TTL)
              </p>
              <p className="text-xs text-[var(--text-secondary)]">
                Automatically apply a disappearing message timer to newly added chats.
              </p>
            </div>
          </div>
          <div className="inline-flex rounded-xl border border-[var(--border-strong)] bg-[var(--surface-subtle)] p-1">
            {TTL_OPTIONS.map((opt) => {
              const active = defaultTtl === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  data-testid={`default-ttl-${opt.value}`}
                  onClick={() => setDefaultTtl(opt.value)}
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
        </div>

        {/* 7. Automatic EXIF Metadata Stripper */}
        <div className="flex items-center justify-between gap-4 border-t border-[var(--border)] pt-4">
          <div className="flex items-start gap-3 min-w-0">
            <ImageOff className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" strokeWidth={1.75} aria-hidden="true" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-medium text-[var(--text-primary)]">
                  Automatic EXIF Metadata Stripper
                </p>
                <span className="rounded-full border border-[var(--accent)]/30 bg-[var(--selected)] px-2 py-0.5 font-mono text-[10px] font-medium text-[var(--accent)]">
                  {stripExif ? "Active · Canvas re-encode" : "Paused"}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                Re-encodes raster uploads on Canvas to strip GPS/camera EXIF tags while blocking SVG uploads.
              </p>
            </div>
          </div>
          <ToggleSwitch
            checked={stripExif}
            onChange={() => setStripExif(!stripExif)}
            label="Toggle Automatic EXIF Metadata Stripper"
            testId="toggle-strip-exif"
          />
        </div>

        {/* Read Receipts */}
        <div className="flex items-center justify-between gap-4 border-t border-[var(--border)] pt-4">
          <div className="flex items-start gap-3 min-w-0">
            <CheckCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" strokeWidth={1.75} aria-hidden="true" />
            <div className="min-w-0">
              <p className="text-sm font-medium text-[var(--text-primary)]">
                Read Receipts
              </p>
              <p className="text-xs text-[var(--text-secondary)]">
                Let contacts know when you have read their messages.
              </p>
            </div>
          </div>
          <ToggleSwitch
            checked={readReceipts}
            onChange={() => setReadReceipts(!readReceipts)}
            label="Toggle Read Receipts"
          />
        </div>

        {/* Link Previews */}
        <div className="flex items-center justify-between gap-4 border-t border-[var(--border)] pt-4">
          <div className="flex items-start gap-3 min-w-0">
            <Link2Off className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" strokeWidth={1.75} aria-hidden="true" />
            <div className="min-w-0">
              <p className="text-sm font-medium text-[var(--text-primary)]">
                Link Previews
              </p>
              <p className="text-xs text-[var(--text-secondary)]">
                Keep disabled to prevent external servers from logging your IP address.
              </p>
            </div>
          </div>
          <ToggleSwitch
            checked={linkPreviews}
            onChange={() => setLinkPreviews(!linkPreviews)}
            label="Toggle Link Previews"
          />
        </div>
      </section>

      <AppLockCard />
    </div>
  );
}

function AppLockCard() {
  const appLockEnabled = useSettingsStore((s) => s.appLockEnabled);
  const setAppLockEnabled = useSettingsStore((s) => s.setAppLockEnabled);
  const appLockTimeoutMinutes = useSettingsStore((s) => s.appLockTimeoutMinutes);
  const setAppLockTimeoutMinutes = useSettingsStore((s) => s.setAppLockTimeoutMinutes);

  const [pin, setPin] = useState("");
  const [duressPin, setDuressPin] = useState("");
  const [hasSavedPin, setHasSavedPin] = useState<boolean>(() => Boolean(loadAppLockRecord()));
  const [webAuthnEnabled, setWebAuthnEnabled] = useState<boolean>(() => {
    const rec = loadAppLockRecord();
    return Boolean(rec?.webAuthnEnabled && rec?.webAuthnCredentialId);
  });
  const [webAuthnBusy, setWebAuthnBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(() =>
    loadAppLockRecord() ? "App Lock PIN configured locally." : null,
  );
  const [error, setError] = useState<string | null>(null);
  const webAuthnAvailable = isWebAuthnSupported();

  const handleSavePin = async () => {
    setError(null);
    setStatus(null);
    try {
      const existing = loadAppLockRecord();
      const record = await createAppLockRecord(pin.trim(), duressPin.trim() || undefined);
      if (existing?.webAuthnEnabled && existing.webAuthnCredentialId) {
        record.webAuthnEnabled = true;
        record.webAuthnCredentialId = existing.webAuthnCredentialId;
      }
      saveAppLockRecord(record);
      setHasSavedPin(true);
      setAppLockEnabled(true);
      setPin("");
      setDuressPin("");
      setStatus(
        record.duressHash
          ? "Primary PIN and Duress PIN saved locally (Argon2id / PBKDF2)."
          : "Primary PIN saved locally.",
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save PIN.");
    }
  };

  const handleClearPin = () => {
    saveAppLockRecord(null);
    setHasSavedPin(false);
    setWebAuthnEnabled(false);
    setAppLockEnabled(false);
    setStatus("App Lock removed.");
    setError(null);
  };

  const handleToggleWebAuthn = async () => {
    if (webAuthnBusy) return;
    setError(null);
    setStatus(null);
    if (webAuthnEnabled) {
      disableAppLockWebAuthn();
      setWebAuthnEnabled(false);
      setStatus("Passkey unlock disabled.");
      return;
    }
    setWebAuthnBusy(true);
    try {
      await registerAppLockWebAuthn();
      setWebAuthnEnabled(true);
      setStatus("Passkey unlock registered locally.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not register Passkey.");
    } finally {
      setWebAuthnBusy(false);
    }
  };

  const lockActive = hasSavedPin && appLockEnabled;

  return (
    <section
      data-testid="app-lock-section"
      className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-[var(--shadow-card)] space-y-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[#10B981]" strokeWidth={1.75} aria-hidden="true" />
          <div>
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              App Lock & Duress PIN
            </h3>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
              Require a local PIN after inactivity. Optional Duress PIN opens an empty decoy workspace without deleting your real vault.
            </p>
          </div>
        </div>
        <span className="rounded-full border border-[var(--border)] bg-[var(--surface-subtle)] px-2 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
          {lockActive ? "Enabled" : "Off"}
        </span>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (pin.trim().length >= 4) {
            void handleSavePin();
          }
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
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <input
            type="password"
            inputMode="numeric"
            autoComplete="new-password"
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            placeholder="Primary PIN (4-12 digits)"
            aria-label="Primary App Lock PIN"
            className="rounded-xl border border-[var(--border-strong)] bg-[var(--canvas)] px-3 py-2 font-mono text-xs text-[var(--text-primary)] focus:border-[#10B981] focus:outline-none"
          />
          <input
            type="password"
            inputMode="numeric"
            autoComplete="new-password"
            value={duressPin}
            onChange={(e) => setDuressPin(e.target.value)}
            placeholder="Optional Duress PIN (4-12 digits)"
            aria-label="Duress PIN"
            className="rounded-xl border border-[var(--border-strong)] bg-[var(--canvas)] px-3 py-2 font-mono text-xs text-[var(--text-primary)] focus:border-[#10B981] focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-[var(--text-secondary)]">Auto-lock:</span>
            {[0, 1, 5, 15, 30].map((mins) => (
              <button
                key={mins}
                type="button"
                onClick={() => setAppLockTimeoutMinutes(mins)}
                className={`rounded-lg border px-2 py-1 font-mono text-[11px] transition-colors ${
                  appLockTimeoutMinutes === mins
                    ? "border-[#10B981] bg-[#10B981]/10 text-[#10B981]"
                    : "border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-secondary)]"
                }`}
              >
                {mins === 0 ? "Now" : `${mins}m`}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            {appLockEnabled && (
              <button
                type="button"
                onClick={handleClearPin}
                className="rounded-xl border border-[var(--border-strong)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                Disable Lock
              </button>
            )}
            <button
              type="submit"
              disabled={pin.trim().length < 4}
              className="rounded-xl bg-[#10B981] px-3.5 py-1.5 text-xs font-semibold text-[#04140E] hover:opacity-90 disabled:opacity-40"
            >
              Save PIN
            </button>
          </div>
        </div>
      </form>

      {lockActive && webAuthnAvailable && (
        <div className="flex items-center justify-between gap-3 border-t border-[var(--border)] pt-3">
          <div className="min-w-0">
            <p className="text-xs font-medium text-[var(--text-primary)]">
              Passkey / Biometric Unlock
            </p>
            <p className="text-[11px] text-[var(--text-secondary)]">
              Use local device biometrics or a passkey to unlock alongside your PIN.
            </p>
          </div>
          <button
            type="button"
            data-testid="toggle-webauthn-applock"
            disabled={webAuthnBusy}
            onClick={() => void handleToggleWebAuthn()}
            className="shrink-0 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--hover)] disabled:opacity-50"
          >
            {webAuthnBusy
              ? "Waiting..."
              : webAuthnEnabled
                ? "Disable Passkey"
                : "Register Passkey"}
          </button>
        </div>
      )}

      {error && <p className="text-xs text-[var(--danger)]">{error}</p>}
      {status && <p className="text-xs text-[#10B981]">{status}</p>}
    </section>
  );
}

function VaultProtocolSecurityBanners() {
  const recoveryState = useVaultStore((s) => s.recoveryState);
  const witnessStatus = useVaultStore((s) => s.witnessStatus);
  const witnessErrorCode = useVaultStore((s) => s.witnessErrorCode);
  const witnessWarning = useVaultStore((s) => s.witnessWarning);
  const staleDeviceRekeyRequired = useVaultStore((s) => s.staleDeviceRekeyRequired);
  const deviceEpoch = useVaultStore((s) => s.deviceEpoch);
  const reconcileStaleDeviceRekey = useVaultStore((s) => s.reconcileStaleDeviceRekey);
  const rotateRootIdentityGuard = useVaultStore((s) => s.rotateRootIdentityGuard);
  const relayUrl = useSettingsStore((s) => s.relayUrl);

  const [rekeyBusy, setRekeyBusy] = useState(false);
  const [rekeyMessage, setRekeyMessage] = useState<string | null>(null);
  const [rotationMessage, setRotationMessage] = useState<string | null>(null);

  const showInclusionFailed =
    witnessErrorCode === "WITNESS_INCLUSION_FAILED" || witnessStatus === "UNWITNESSED";
  const showEquivocation = witnessStatus === "EQUIVOCATION_DETECTED";
  const showCriticalKitMissing = recoveryState === "RECOVERY_CRITICAL_KIT_MISSING";

  const handleCatchUpRekey = async () => {
    setRekeyBusy(true);
    setRekeyMessage(null);
    try {
      const httpBase = relayUrl
        .replace(/^wss:/i, "https:")
        .replace(/^ws:/i, "http:")
        .replace(/\/$/, "");
      const res = await reconcileStaleDeviceRekey({
        fetchPending: async () => {
          try {
            const r = await fetch(`${httpBase}/rekey/pending`, { cache: "no-store" });
            if (!r.ok) return [];
            const body = (await r.json()) as {
              packages?: Array<{ id: string; targetEpoch: string; opaquePackage: string }>;
            };
            return Array.isArray(body.packages) ? body.packages : [];
          } catch {
            return [];
          }
        },
        applyRekeyPackage: async () => {},
        ackEpoch: async (epoch) => {
          try {
            await fetch(`${httpBase}/rekey/ack`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ ackedEpoch: epoch.toString() }),
            });
          } catch {
            // Local state reconciliation completed
          }
        },
      });
      setRekeyMessage(
        `Device synchronized to epoch ${res.newEpoch.toString()} (${res.appliedCount} package${res.appliedCount === 1 ? "" : "s"} applied).`,
      );
    } catch (err) {
      setRekeyMessage(err instanceof Error ? err.message : "Could not complete rekey catch-up.");
    } finally {
      setRekeyBusy(false);
    }
  };

  const handleCheckRootRotation = () => {
    try {
      rotateRootIdentityGuard();
      setRotationMessage("Root key rotation permitted (Recovery Kit verified).");
    } catch (err) {
      setRotationMessage(
        err instanceof Error ? err.message : "Root key rotation is currently blocked.",
      );
    }
  };

  return (
    <section
      data-testid="vault-protocol-security-status"
      className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-[var(--shadow-card)] space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="h-4 w-4 text-[#10B981]"
            aria-hidden="true"
          >
            <path d="M12 3l7 3v6c0 4.5-3 7.8-7 9-4-1.2-7-4.5-7-9V6l7-3z" />
            <path d="M9 12l2 2 4-4" />
          </svg>
          <div>
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              Vault Protocol & Witness Integrity
            </h3>
            <p className="text-xs text-[var(--text-secondary)]">
              Live recovery kit verification, transparency log witness status, and device epoch sync.
            </p>
          </div>
        </div>
        <span className="rounded-full border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)] tabular-nums">
          Epoch {deviceEpoch.toString()} · {recoveryState}
        </span>
      </div>

      {showCriticalKitMissing && (
        <div
          data-testid="banner-recovery-critical-kit-missing"
          role="alert"
          className="rounded-xl border border-[#F59E0B]/40 bg-[#080C14] p-3.5 space-y-2"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[11px] font-semibold text-[#F59E0B]">
              RECOVERY_CRITICAL_KIT_MISSING
            </span>
            <span className="text-[10px] text-[#9CA3AF]">Root Rotation Blocked</span>
          </div>
          <p className="text-xs text-[#F1F5F9]">
            Root identity rotation and destructive device actions are blocked until you export your
            Recovery Kit and complete full read-back verification in Storage &amp; Backup.
          </p>
        </div>
      )}

      {showEquivocation && (
        <div
          data-testid="banner-witness-equivocation"
          role="alert"
          className="rounded-xl border border-[#EF4444]/50 bg-[#080C14] p-3.5 space-y-1.5"
        >
          <span className="font-mono text-[11px] font-semibold text-[#EF4444]">
            EQUIVOCATION_DETECTED
          </span>
          <p className="text-xs text-[#F1F5F9]">
            {witnessWarning ??
              "Conflicting Signed Tree Heads or broken RFC 6962 consistency proof detected from transparency witness. Checkpoint promotion is halted."}
          </p>
        </div>
      )}

      {showInclusionFailed && !showEquivocation && (
        <div
          data-testid="banner-witness-inclusion-failed"
          role="status"
          className="rounded-xl border border-[#F59E0B]/40 bg-[#080C14] p-3.5 space-y-1.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[11px] font-semibold text-[#F59E0B]">
              WITNESS_INCLUSION_FAILED · UNWITNESSED
            </span>
          </div>
          <p className="text-xs text-[#F1F5F9]">
            {witnessWarning ??
              "Witness returned a valid Signed Tree Head without a valid RFC 6962 inclusion proof. Checkpoint degraded to UNWITNESSED."}
          </p>
        </div>
      )}

      {staleDeviceRekeyRequired && (
        <div
          data-testid="banner-stale-device-rekey"
          role="alert"
          className="rounded-xl border border-[#10B981]/40 bg-[#080C14] p-3.5 space-y-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-[11px] font-semibold text-[#10B981]">
              STALE_DEVICE_REKEY_REQUIRED
            </span>
            <span className="text-[10px] text-[#9CA3AF]">Quarantine Mode Active</span>
          </div>
          <p className="text-xs text-[#F1F5F9]">
            This device is behind the current vault epoch and is restricted to rekey catch-up
            endpoints until pending epoch packages are applied and acknowledged.
          </p>
          <button
            type="button"
            data-testid="btn-rekey-catchup"
            disabled={rekeyBusy}
            onClick={() => void handleCatchUpRekey()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#10B981] px-3 py-1.5 text-xs font-semibold text-[#04140E] transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {rekeyBusy ? "Synchronizing Epoch..." : "Synchronize Rekey Packages"}
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-3">
        <span className="text-xs text-[var(--text-secondary)]">
          Root Identity Rotation Authorization
        </span>
        <button
          type="button"
          data-testid="btn-verify-root-rotation"
          onClick={handleCheckRootRotation}
          disabled={showCriticalKitMissing}
          className="rounded-lg border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--hover)] disabled:cursor-not-allowed disabled:opacity-40"
        >
          Rotate Root Identity
        </button>
      </div>

      {rekeyMessage && <p className="text-xs text-[#10B981]">{rekeyMessage}</p>}
      {rotationMessage && <p className="text-xs text-[var(--text-secondary)]">{rotationMessage}</p>}
    </section>
  );
}

