// client/app/loading.tsx

import { Lock } from "lucide-react";

export const metaMetadata = {
  title: "Loading — UQZERA",
};

export default function Loading() {
  return (
    <div
      className="fixed inset-0 z-50 flex flex-col items-center justify-center"
      style={{ backgroundColor: "var(--color-bg-primary, #0A0D14)" }}
      role="status"
      aria-live="polite"
      aria-label="Loading UQZERA"
    >
      {/* Brand mark / lock icon with pulsing emerald ring */}
      <div className="relative mb-6 h-20 w-20">
        <div
          className="flex h-full w-full items-center justify-center rounded-2xl border"
          style={{
            backgroundColor: "#121824",
            borderColor: "rgba(255, 255, 255, 0.08)",
          }}
        >
          <Lock className="h-8 w-8 text-[#10B981]" strokeWidth={1.8} aria-hidden="true" />
        </div>

        {/* Expanding emerald ring */}
        <span
          className="pointer-events-none absolute inset-0 rounded-2xl border animate-ping"
          style={{
            borderColor: "rgba(16, 185, 129, 0.4)",
            animationDuration: "1.6s",
          }}
        />
      </div>

      {/* Label */}
      <p
        className="mb-1 font-medium tracking-tight"
        style={{
          color: "var(--color-text-primary, #E5E7EB)",
          fontFamily: "var(--font-inter, Inter, sans-serif)",
        }}
      >
        Establishing secure channel
      </p>

      <p
        className="text-xs tracking-wider uppercase"
        style={{
          color: "var(--color-text-secondary, #6B7280)",
          fontFamily: "var(--font-mono, 'JetBrains Mono', monospace)",
          letterSpacing: "0.08em",
        }}
      >
        End-to-end encrypted
      </p>

      {/* Sequential emerald dots */}
      <div className="mt-5 flex items-center gap-1.5">
        {[0, 150, 300].map((delay) => (
          <span
            key={delay}
            className="h-1.5 w-1.5 rounded-full animate-pulse"
            style={{
              backgroundColor: "var(--color-accent, #10B981)",
              animationDelay: `${delay}ms`,
              animationDuration: "1.2s",
            }}
          />
        ))}
      </div>

      {/* Screen-reader fallback */}
      <span className="sr-only">Loading…</span>
    </div>
  );
}