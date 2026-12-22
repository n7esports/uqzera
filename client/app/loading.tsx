export default function Loading() {
  return (
    <div
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[var(--bg-canvas)] text-[var(--text-primary)]"
      role="status"
      aria-live="polite"
      aria-label="Loading UQZERA"
    >
      <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-panel)]">
        <svg
          width="30"
          height="30"
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M12 3L19.5 6V12C19.5 16.6 16.3 20.1 12 21.5C7.7 20.1 4.5 16.6 4.5 12V6L12 3Z"
            stroke="var(--accent)"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="12" cy="10.8" r="1.8" stroke="var(--accent)" strokeWidth="1.6" />
          <path
            d="M12 12.6V15.5"
            stroke="var(--accent)"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </svg>
      </div>

      <p className="text-sm font-medium tracking-tight text-[var(--text-primary)]">
        Establishing secure channel
      </p>
      <p className="mt-1 font-mono text-[11px] uppercase tracking-[0.08em] text-[var(--text-secondary)]">
        End-to-end encrypted
      </p>
      <span className="sr-only">Loading</span>
    </div>
  );
}