"use client";

import React, { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { useProfileHydrated, useProfileStore } from "@/store/useProfileStore";
import { useVaultStore } from "@/store/useVaultStore";
import { UqzeraShieldLogo, UqzeraWordmark } from "@/components/shell/UqzeraLogo";

const APP_ROUTE_PREFIXES = ["/chats", "/notes", "/settings"];

function isAppRoute(pathname: string | null): boolean {
  if (!pathname) return false;
  return APP_ROUTE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

export function DeviceSetupGate({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const hydrated = useProfileHydrated();
  const setupComplete = useProfileStore((s) => s.setupComplete);
  const completeSetup = useProfileStore((s) => s.completeSetup);

  const [nameInput, setNameInput] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const requiresGate = isAppRoute(pathname);

  useEffect(() => {
    if (!requiresGate || !hydrated || !setupComplete) return;
    void useVaultStore.getState().initializeVault().catch(() => {});
  }, [requiresGate, hydrated, setupComplete]);

  if (!requiresGate) {
    return <>{children}</>;
  }

  if (!hydrated) {
    return <div className="min-h-[100dvh] w-full bg-[var(--canvas)]" />;
  }

  if (setupComplete) {
    return <>{children}</>;
  }

  const trimmed = nameInput.trim();
  const canContinue = trimmed.length >= 1 && !submitting;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submitting) return;
    setError(null);

    const candidate = nameInput.trim();
    if (!candidate) {
      setError("Please enter a display name.");
      return;
    }

    setSubmitting(true);
    try {
      await useVaultStore.getState().initializeVault();
      const result = completeSetup(nameInput);
      if (!result.ok) {
        setError(result.error ?? "Please enter a display name.");
        return;
      }
      if (!isAppRoute(pathname)) {
        router.replace("/chats");
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not generate device keys. Please retry.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-[100dvh] w-full items-center justify-center bg-[var(--canvas)] px-4 py-10 text-[var(--text-primary)]">
      <div className="w-full max-w-sm rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-7 shadow-[var(--shadow-card)]">
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)]">
            <UqzeraShieldLogo size={26} />
          </div>
          <UqzeraWordmark className="mb-2" />
          <h1 className="text-xl font-semibold tracking-tight text-[var(--text-primary)]">
            Welcome to UQZERA
          </h1>
          <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
            Choose a display name. It stays on this device.
          </p>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div>
            <label
              htmlFor="uqzera-display-name"
              className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]"
            >
              Display name
            </label>
            <input
              id="uqzera-display-name"
              type="text"
              aria-label="Display name"
              value={nameInput}
              onChange={(e) => {
                setNameInput(e.target.value);
                if (error) setError(null);
              }}
              maxLength={40}
              autoFocus
              placeholder="Enter your name"
              className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/20"
            />
          </div>

          {error && (
            <p role="alert" className="text-xs font-medium text-[var(--danger)]">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={!canContinue}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-[var(--on-accent)] transition-colors hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span>Generating keys…</span>
              </>
            ) : (
              <span>Continue</span>
            )}
          </button>
        </form>

        <p className="mt-5 text-center font-mono text-[11px] text-[var(--text-secondary)]">
          Keys are generated and stored only in this browser.
        </p>
      </div>
    </div>
  );
}
