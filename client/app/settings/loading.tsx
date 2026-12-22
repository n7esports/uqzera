export default function SettingsLoading() {
  return (
    <div
      role="status"
      aria-label="Loading settings"
      className="flex h-full w-full overflow-hidden bg-[var(--canvas)]"
    >
      <div className="w-full md:w-[300px] shrink-0 border-r border-[var(--border)] bg-[var(--sidebar)] flex flex-col">
        <div className="h-14 border-b border-[var(--border)] px-4 flex items-center">
          <div className="h-4 w-24 rounded bg-[var(--hover)] animate-pulse" />
        </div>
        <div className="p-3 space-y-2">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="h-10 w-full rounded-xl bg-[var(--hover)] animate-pulse" />
          ))}
        </div>
      </div>
      <div className="hidden md:flex flex-1 flex-col bg-[var(--canvas)]">
        <div className="h-14 border-b border-[var(--border)] bg-[var(--subbar)] px-6 flex items-center">
          <div className="h-4 w-36 rounded bg-[var(--hover)] animate-pulse" />
        </div>
        <div className="p-6 max-w-2xl space-y-4">
          <div className="h-32 w-full rounded-2xl border border-[var(--border)] bg-[var(--surface)] animate-pulse" />
          <div className="h-40 w-full rounded-2xl border border-[var(--border)] bg-[var(--surface)] animate-pulse" />
        </div>
      </div>
    </div>
  );
}
