"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useVaultStore } from "../../store/useVaultStore";
import { recordFailedLockAttempt } from "../../lib/dek";

export default function LockPage() {
  const router = useRouter();
  const isUnlocked = useVaultStore((state) => state.isUnlocked);
  const vaultExists = useVaultStore((state) => state.vaultExists);
  const sessionRestored = useVaultStore((state) => state.sessionRestored);
  const initializeVault = useVaultStore((state) => state.initializeVault);
  const unlockVault = useVaultStore((state) => state.unlockVault);
  const [lockType, setLockType] = useState<"pin" | "passphrase">("pin");
  const [lockValue, setLockValue] = useState("");
  const [showLockValue, setShowLockValue] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [lockedUntil, setLockedUntil] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void initializeVault().catch(() => {
      setError("Could not read local vault state. Check browser storage and try again.");
    });
  }, [initializeVault]);

  useEffect(() => {
    if (!sessionRestored) return;
    if (!vaultExists) router.replace("/onboarding");
    else if (isUnlocked) router.replace("/chats");
  }, [isUnlocked, router, sessionRestored, vaultExists]);

  useEffect(() => {
    inputRef.current?.focus();
  }, [lockType]);

  useEffect(() => {
    if (!lockedUntil) return;
    const timer = setInterval(() => {
      if (Date.now() >= lockedUntil) setLockedUntil(0);
    }, 250);
    return () => clearInterval(timer);
  }, [lockedUntil]);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (busy || lockedUntil > Date.now()) return;
    setError(null);
    if (lockType === "pin" ? !/^\d{6}$/.test(lockValue) : lockValue.length < 8) {
      setError(lockType === "pin" ? "Enter your 6-digit PIN." : "Enter your passphrase.");
      return;
    }

    setBusy(true);
    try {
      await unlockVault(lockValue);
    } catch (unlockError) {
      if (unlockError instanceof DOMException && unlockError.name === "OperationError") {
        setLockValue("");
        try {
          const delay = recordFailedLockAttempt();
          if (delay > 0) setLockedUntil(Date.now() + delay);
          setError("Wrong PIN or passphrase");
        } catch {
          setError("Could not save the failed-attempt counter. Check browser storage and try again.");
        }
      } else {
        setError("Could not unlock the vault. Check browser storage and try again.");
      }
    } finally {
      setBusy(false);
    }
  }

  if (!sessionRestored) {
    return (
      <main className="flex min-h-screen w-full items-center justify-center bg-[#080C14] px-4">
        <p className="text-center font-mono text-sm text-[#9CA3AF]">
          {error ?? "Checking vault…"}
        </p>
      </main>
    );
  }

  const remainingSeconds = Math.max(0, Math.ceil((lockedUntil - Date.now()) / 1000));
  return (
    <main className="flex min-h-screen w-full items-center justify-center bg-[#080C14] px-4">
      <section className="w-full max-w-[400px] rounded-2xl border border-white/[0.08] bg-[#121824] px-6 py-8">
        <h1 className="font-sans text-2xl font-semibold text-[#F3F4F6]">
          Unlock your vault
        </h1>
        <p className="mt-2 text-sm text-[#9CA3AF]">
          Enter your PIN or passphrase.
        </p>
        <div className="mt-5 flex gap-2">
          <button
            type="button"
            aria-pressed={lockType === "pin"}
            onClick={() => {
              setLockType("pin");
              setLockValue("");
              setError(null);
            }}
            className={`flex-1 rounded-xl border px-3 py-2 text-sm font-medium transition ${
              lockType === "pin"
                ? "border-[#10B981] bg-[#10B981]/15 text-[#10B981]"
                : "border-white/[0.08] bg-[#0A0D14] text-[#9CA3AF] hover:text-[#F3F4F6]"
            }`}
          >
            PIN
          </button>
          <button
            type="button"
            aria-pressed={lockType === "passphrase"}
            onClick={() => {
              setLockType("passphrase");
              setLockValue("");
              setError(null);
            }}
            className={`flex-1 rounded-xl border px-3 py-2 text-sm font-medium transition ${
              lockType === "passphrase"
                ? "border-[#10B981] bg-[#10B981]/15 text-[#10B981]"
                : "border-white/[0.08] bg-[#0A0D14] text-[#9CA3AF] hover:text-[#F3F4F6]"
            }`}
          >
            Passphrase
          </button>
        </div>
        <form className="mt-5 space-y-4" onSubmit={(event) => void handleSubmit(event)}>
          <label className="block text-sm text-[#D1D5DB]">
            {lockType === "pin" ? "6-digit PIN" : "Passphrase"}
            <span className="mt-2 flex gap-2">
              <input
                ref={inputRef}
                aria-label={lockType === "pin" ? "PIN" : "Passphrase"}
                autoComplete="current-password"
                disabled={busy || remainingSeconds > 0}
                inputMode={lockType === "pin" ? "numeric" : undefined}
                maxLength={lockType === "pin" ? 6 : undefined}
                onChange={(event) =>
                  setLockValue(
                    lockType === "pin"
                      ? event.target.value.replace(/\D/g, "")
                      : event.target.value,
                  )
                }
                type={showLockValue ? "text" : "password"}
                value={lockValue}
                className={`h-11 min-w-0 flex-1 rounded-xl border border-white/[0.08] bg-[#0A0D14] px-4 text-center text-[#F3F4F6] outline-none transition focus:border-[#10B981] focus:ring-2 focus:ring-[#10B981]/20 ${
                  lockType === "pin" ? "font-mono tracking-[0.2em]" : ""
                }`}
              />
              {lockType === "passphrase" && (
                <button
                  type="button"
                  onClick={() => setShowLockValue(!showLockValue)}
                  className="rounded-xl border border-white/[0.08] bg-[#0A0D14] px-3 text-sm text-[#D1D5DB] transition hover:text-[#F3F4F6]"
                >
                  {showLockValue ? "Hide" : "Show"}
                </button>
              )}
            </span>
          </label>
          {remainingSeconds > 0 && (
            <p aria-live="polite" className="text-center font-mono text-sm text-red-400">
              Try again in {remainingSeconds} seconds.
            </p>
          )}
          {error && (
            <p role="alert" className="text-center text-sm text-red-400">
              {error}
            </p>
          )}
          <button
            type="submit"
            disabled={busy || remainingSeconds > 0}
            className="h-11 w-full rounded-xl bg-[#10B981] text-sm font-semibold text-[#080C14] transition hover:bg-[#34D399] disabled:opacity-40"
          >
            {busy ? "Unlocking…" : "Unlock"}
          </button>
        </form>
        <button
          type="button"
          onClick={() => router.push("/unlock/recovery")}
          className="mt-5 w-full text-sm text-[#10B981] transition hover:text-[#34D399]"
        >
          Forgot PIN or passphrase?
        </button>
      </section>
    </main>
  );
}
