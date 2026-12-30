"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Lock } from "lucide-react";
import {
  checkAppLockThrottle,
  isWebAuthnSupported,
  loadAppLockRecord,
  recordFailedAppLockAttempt,
  resetAppLockThrottle,
  verifyAppLockPin,
  verifyAppLockWebAuthn,
} from "../../lib/appLock";
import { useSettingsStore } from "../../store/useSettingsStore";
import { useChatStore } from "../../store/useChatStore";

export function AppLockGate() {
  const appLockEnabled = useSettingsStore((s) => s.appLockEnabled);
  const appLockTimeoutMinutes = useSettingsStore((s) => s.appLockTimeoutMinutes);

  const [locked, setLocked] = useState<boolean>(() => {
    if (!appLockEnabled) return false;
    return loadAppLockRecord() !== null;
  });
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const engageLock = useCallback(() => {
    if (!useSettingsStore.getState().appLockEnabled) return;
    if (!loadAppLockRecord()) return;
    useChatStore.setState({ messagesMap: {} });
    setPin("");
    setError(null);
    setLocked(true);
  }, []);

  // Engage lock on initial mount (page reload) or when enabled with a saved PIN
  useEffect(() => {
    if (!appLockEnabled || !loadAppLockRecord()) {
      setLocked(false);
      return;
    }
    engageLock();
  }, [appLockEnabled, engageLock]);

  // Inactivity timer or immediate lock on visibility hidden (timeout === 0)
  useEffect(() => {
    if (!appLockEnabled || locked || !loadAppLockRecord()) {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      return;
    }

    if (appLockTimeoutMinutes === 0) {
      const onVisibilityChange = () => {
        if (document.hidden || document.visibilityState === "hidden") {
          engageLock();
        }
      };
      document.addEventListener("visibilitychange", onVisibilityChange);
      return () => {
        document.removeEventListener("visibilitychange", onVisibilityChange);
      };
    }

    const timeoutMs = Math.max(1, appLockTimeoutMinutes) * 60_000;
    const resetTimer = () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
      timerRef.current = setTimeout(() => {
        engageLock();
      }, timeoutMs);
    };

    resetTimer();
    window.addEventListener("pointerdown", resetTimer, { passive: true });
    window.addEventListener("keydown", resetTimer, { passive: true });

    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      window.removeEventListener("pointerdown", resetTimer);
      window.removeEventListener("keydown", resetTimer);
    };
  }, [appLockEnabled, appLockTimeoutMinutes, locked, engageLock]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (verifying) return;

    const record = loadAppLockRecord();
    if (!record) {
      setLocked(false);
      return;
    }

    const now = Date.now();
    const throttle = checkAppLockThrottle(now);
    if (throttle.locked) {
      const seconds = Math.max(1, Math.ceil(throttle.retryAfterMs / 1000));
      setError(`Too many attempts. Try again in ${seconds}s.`);
      return;
    }

    setVerifying(true);
    setError(null);
    try {
      const verdict = await verifyAppLockPin(record, pin.trim());
      if (verdict === "primary") {
        resetAppLockThrottle();
        setPin("");
        setError(null);
        setLocked(false);
        void useChatStore.getState().loadChats().catch(() => {});
      } else if (verdict === "duress") {
        resetAppLockThrottle();
        setPin("");
        setError(null);
        setLocked(false);
        useChatStore.setState({
          chats: [],
          messagesMap: {},
          pendingRequests: [],
          activeChatId: null,
        });
      } else {
        const nextThrottle = recordFailedAppLockAttempt(Date.now());
        setPin("");
        if (nextThrottle.lockedUntilMs > Date.now()) {
          const seconds = Math.max(
            1,
            Math.ceil((nextThrottle.lockedUntilMs - Date.now()) / 1000),
          );
          setError(`Too many attempts. Try again in ${seconds}s.`);
        } else {
          setError("Incorrect PIN. Please try again.");
        }
      }
    } finally {
      setVerifying(false);
    }
  };

  const handlePasskeyUnlock = async () => {
    if (verifying) return;
    const record = loadAppLockRecord();
    if (!record) {
      setLocked(false);
      return;
    }

    setVerifying(true);
    setError(null);
    try {
      const ok = await verifyAppLockWebAuthn(record);
      if (ok) {
        resetAppLockThrottle();
        setPin("");
        setError(null);
        setLocked(false);
        void useChatStore.getState().loadChats().catch(() => {});
      } else {
        setError("Passkey verification failed. Use your PIN to unlock.");
      }
    } finally {
      setVerifying(false);
    }
  };

  if (!locked) return null;

  const activeRecord = loadAppLockRecord();
  const canUsePasskey = Boolean(
    activeRecord?.webAuthnEnabled &&
      activeRecord?.webAuthnCredentialId &&
      isWebAuthnSupported(),
  );

  return (
    <div
      data-testid="app-lock-gate"
      role="dialog"
      aria-modal="true"
      aria-label="App Lock"
      className="fixed inset-0 z-[200] flex items-center justify-center bg-[#08090C] px-4 text-[#F3F4F6]"
    >
      <div className="w-full max-w-sm rounded-2xl border border-[#232732] bg-[#111318] p-6">
        <div className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-xl border border-[#232732] bg-[#08090C] text-[#10B981]">
          <Lock className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
        </div>
        <h2 className="text-center text-base font-semibold text-[#F3F4F6]">
          Workspace Locked
        </h2>
        <p className="mt-1.5 text-center text-xs text-[#9CA3AF]">
          Enter your App Lock PIN to unlock local encrypted chats.
        </p>

        <form onSubmit={handleSubmit} className="mt-5 space-y-3">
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
            inputMode="numeric"
            autoComplete="off"
            autoFocus
            data-testid="app-lock-pin-input"
            aria-label="App Lock PIN"
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            placeholder="Enter PIN"
            disabled={verifying}
            className="w-full rounded-xl border border-[#232732] bg-[#08090C] px-3.5 py-2.5 text-center font-mono text-sm tracking-widest text-[#F3F4F6] placeholder:text-[#6B7280] focus:border-[#10B981] focus:outline-none"
          />

          {error && (
            <p
              data-testid="app-lock-error"
              role="alert"
              className="text-center text-xs text-[#F87171]"
            >
              {error}
            </p>
          )}

          <button
            type="submit"
            data-testid="app-lock-submit"
            disabled={verifying || pin.trim().length === 0}
            className="inline-flex w-full items-center justify-center rounded-xl bg-[#10B981] px-4 py-2.5 text-xs font-semibold text-[#04140E] transition-colors hover:bg-[#059669] disabled:opacity-50"
          >
            {verifying ? "Verifying..." : "Unlock"}
          </button>

          {canUsePasskey && (
            <button
              type="button"
              data-testid="app-lock-passkey-button"
              disabled={verifying}
              onClick={() => void handlePasskeyUnlock()}
              className="inline-flex w-full items-center justify-center rounded-xl border border-[#232732] bg-[#08090C] px-4 py-2.5 text-xs font-medium text-[#F3F4F6] transition-colors hover:border-[#343A4A] disabled:opacity-50"
            >
              Unlock with Passkey
            </button>
          )}
        </form>
      </div>
    </div>
  );
}
