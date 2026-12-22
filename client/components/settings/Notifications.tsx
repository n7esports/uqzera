"use client";

import React, { useEffect, useState } from "react";
import {
  Bell,
  Volume2,
  EyeOff,
  Sparkles,
  Keyboard,
  Terminal,
} from "lucide-react";
import { useSettingsStore } from "../../store/useSettingsStore";
import {
  dispatchNotification,
  getNotificationPermissionState,
  isIosStandaloneHintNeeded,
  requestNotificationPermissionFromGesture,
  type NotificationPermissionState,
} from "../../lib/notifications";
import { useChatStore } from "../../store/useChatStore";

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

const KEYBOARD_SHORTCUTS = [
  { keys: "/", desc: "Focus search bar" },
  { keys: "Esc", desc: "Close open menu or panel" },
  { keys: "Shift + Esc", desc: "Trigger Quick-Hide privacy curtain" },
  { keys: "Alt + 1..5", desc: "Switch Chats, Add Person, Notes, Guide, Settings" },
];

export default function Notifications() {
  const notificationsEnabled = useSettingsStore((s) => s.notificationsEnabled);
  const setNotificationsEnabled = useSettingsStore((s) => s.setNotificationsEnabled);
  const notificationSounds = useSettingsStore((s) => s.notificationSounds);
  const setNotificationSounds = useSettingsStore((s) => s.setNotificationSounds);
  const hideNotificationPreviews = useSettingsStore((s) => s.hideNotificationPreviews);
  const setHideNotificationPreviews = useSettingsStore((s) => s.setHideNotificationPreviews);
  const reduceMotion = useSettingsStore((s) => s.reduceMotion);
  const setReduceMotion = useSettingsStore((s) => s.setReduceMotion);
  const cryptoInspectorMode = useSettingsStore((s) => s.cryptoInspectorMode);
  const setCryptoInspectorMode = useSettingsStore((s) => s.setCryptoInspectorMode);

  const [permission, setPermission] = useState<NotificationPermissionState>("default");
  const [showIosHint, setShowIosHint] = useState(false);
  const [testStatus, setTestStatus] = useState<string | null>(null);

  useEffect(() => {
    setPermission(getNotificationPermissionState());
    setShowIosHint(isIosStandaloneHintNeeded());
  }, []);

  const handleToggleDesktopAlerts = async () => {
    const next = !notificationsEnabled;
    if (next) {
      const current = getNotificationPermissionState();
      if (current === "default") {
        const result = await requestNotificationPermissionFromGesture();
        setPermission(result);
        setNotificationsEnabled(result === "granted");
        return;
      }
      setPermission(current);
      if (current === "denied" || current === "unsupported") {
        setNotificationsEnabled(false);
        return;
      }
    }
    setNotificationsEnabled(next);
  };

  const handleSendTestNotification = async () => {
    setTestStatus("Sending...");
    let current = getNotificationPermissionState();
    if (current === "default") {
      current = await requestNotificationPermissionFromGesture();
      setPermission(current);
    }
    useChatStore.getState().showToast({
      id: `test-notif-${Date.now()}`,
      message: "UQZERA test alert delivered",
      type: "info",
    });
    const res = await dispatchNotification({
      senderAlias: "UQZERA",
      preview: hideNotificationPreviews
        ? undefined
        : "Test notification delivered via local client pipeline.",
      privacyLevel: hideNotificationPreviews ? "hidden" : "preview",
      playSound: notificationSounds,
      enabled: true,
      forceSystem: true,
    });
    if (res.delivered) {
      setTestStatus(
        res.channel === "service-worker"
          ? "Delivered via Service Worker notification + in-app toast."
          : "Delivered via browser system notification + in-app toast.",
      );
    } else {
      setTestStatus(
        `In-app toast shown. System notification blocked (${res.reason ?? "unavailable"}).`,
      );
    }
  };

  const permissionBadgeLabel =
    permission === "granted"
      ? "Granted"
      : permission === "denied"
        ? "Denied"
        : permission === "unsupported"
          ? "Unsupported"
          : "Default";

  return (
    <div className="space-y-5">
      {/* Message Notifications (NO call alerts) */}
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-[var(--shadow-card)] space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              Message Notifications
            </h3>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
              Manage desktop message alerts, sounds, and lock-screen preview privacy.
            </p>
          </div>
          <span
            data-testid="notification-permission-status"
            className="inline-flex items-center rounded-md border border-[var(--border)] bg-[var(--surface-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]"
          >
            Permission: {permissionBadgeLabel}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4 border-t border-[var(--border)] pt-4">
          <div className="flex items-start gap-3 min-w-0">
            <Bell className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" strokeWidth={1.75} aria-hidden="true" />
            <div>
              <p className="text-sm font-medium text-[var(--text-primary)]">
                Desktop Message Alerts
              </p>
              <p className="text-xs text-[var(--text-secondary)]">
                Show browser notifications when encrypted messages arrive while this tab is unfocused or another thread is open.
              </p>
              {permission === "denied" && (
                <p className="mt-1 text-[11px] text-[var(--danger)]">
                  Notifications are blocked in your browser site settings. Re-enable them in site permissions to receive alerts.
                </p>
              )}
              {showIosHint && (
                <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                  On iOS Safari, tap Share, then Add to Home Screen, then launch UQZERA from your Home Screen to enable system notifications.
                </p>
              )}
            </div>
          </div>
          <ToggleSwitch
            checked={notificationsEnabled}
            onChange={() => void handleToggleDesktopAlerts()}
            label="Toggle Desktop Message Alerts"
            testId="toggle-desktop-notifications"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] pt-4">
          <div className="min-w-0">
            <p className="text-sm font-medium text-[var(--text-primary)]">
              Verify Alert Delivery
            </p>
            <p className="text-xs text-[var(--text-secondary)]">
              {testStatus ?? "Trigger a local test alert to confirm system notifications, toast, and sound."}
            </p>
          </div>
          <button
            type="button"
            data-testid="send-test-notification"
            onClick={() => void handleSendTestNotification()}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--hover)]"
          >
            Send Test Notification
          </button>
        </div>

        <div className="flex items-center justify-between gap-4 border-t border-[var(--border)] pt-4">
          <div className="flex items-start gap-3 min-w-0">
            <Volume2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" strokeWidth={1.75} aria-hidden="true" />
            <div>
              <p className="text-sm font-medium text-[var(--text-primary)]">
                Notification Sounds
              </p>
              <p className="text-xs text-[var(--text-secondary)]">
                Play a subtle chime for incoming messages.
              </p>
            </div>
          </div>
          <ToggleSwitch
            checked={notificationSounds}
            onChange={() => setNotificationSounds(!notificationSounds)}
            label="Toggle Notification Sounds"
          />
        </div>

        <div className="flex items-center justify-between gap-4 border-t border-[var(--border)] pt-4">
          <div className="flex items-start gap-3 min-w-0">
            <EyeOff className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" strokeWidth={1.75} aria-hidden="true" />
            <div>
              <p className="text-sm font-medium text-[var(--text-primary)]">
                Hide Notification Previews
              </p>
              <p className="text-xs text-[var(--text-secondary)]">
                Display only &ldquo;New encrypted message&rdquo; without sender name or message text.
              </p>
            </div>
          </div>
          <ToggleSwitch
            checked={hideNotificationPreviews}
            onChange={() => setHideNotificationPreviews(!hideNotificationPreviews)}
            label="Toggle Hide Notification Previews"
            testId="toggle-hide-previews"
          />
        </div>
      </section>

      {/* Motion & Advanced */}
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-[var(--shadow-card)] space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            Motion & Advanced
          </h3>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Control UI transitions and enable cryptographic session telemetry.
          </p>
        </div>

        <div className="flex items-center justify-between gap-4 border-t border-[var(--border)] pt-4">
          <div className="flex items-start gap-3 min-w-0">
            <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" strokeWidth={1.75} aria-hidden="true" />
            <div>
              <p className="text-sm font-medium text-[var(--text-primary)]">
                Reduce Motion
              </p>
              <p className="text-xs text-[var(--text-secondary)]">
                Disable slide, spring, and pop animations across the interface.
              </p>
            </div>
          </div>
          <ToggleSwitch
            checked={reduceMotion}
            onChange={() => setReduceMotion(!reduceMotion)}
            label="Toggle Reduce Motion"
            testId="toggle-reduce-motion"
          />
        </div>

        <div className="flex items-center justify-between gap-4 border-t border-[var(--border)] pt-4">
          <div className="flex items-start gap-3 min-w-0">
            <Terminal className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" strokeWidth={1.75} aria-hidden="true" />
            <div>
              <p className="text-sm font-medium text-[var(--text-primary)]">
                Live Crypto Inspector Mode
              </p>
              <p className="text-xs text-[var(--text-secondary)]">
                Display XChaCha20-Poly1305 cipher, ratchet counters, and Ed25519/X25519 telemetry in Contact Info.
              </p>
            </div>
          </div>
          <ToggleSwitch
            checked={cryptoInspectorMode}
            onChange={() => setCryptoInspectorMode(!cryptoInspectorMode)}
            label="Toggle Live Crypto Inspector Mode"
            testId="toggle-crypto-inspector"
          />
        </div>
      </section>

      {/* Keyboard Shortcuts Reference */}
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-[var(--shadow-card)] space-y-3">
        <div className="flex items-center gap-2">
          <Keyboard className="h-4 w-4 text-[var(--accent)]" strokeWidth={1.75} aria-hidden="true" />
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            Keyboard Shortcuts
          </h3>
        </div>
        <div className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)]">
          {KEYBOARD_SHORTCUTS.map((item) => (
            <div
              key={item.keys}
              className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
            >
              <span className="text-[var(--text-body)]">{item.desc}</span>
              <kbd className="shrink-0 rounded-md border border-[var(--border-strong)] bg-[var(--surface)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--text-primary)]">
                {item.keys}
              </kbd>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
