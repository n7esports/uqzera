export default function NotesLoading() {
  return (
    <div
      role="status"
      aria-label="Loading notes"
      className="flex h-full w-full overflow-hidden bg-[var(--canvas)]"
    >
      <div className="w-full md:w-[320px] shrink-0 border-r border-[var(--border)] bg-[var(--sidebar)] flex flex-col">
        <div className="h-14 border-b border-[var(--border)] px-4 flex items-center">
          <div className="h-4 w-28 rounded bg-[var(--hover)] animate-pulse" />
        </div>
        <div className="p-3 space-y-2.5">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 space-y-2">
              <div className="h-3.5 w-32 rounded bg-[var(--hover)] animate-pulse" />
              <div className="h-3 w-48 rounded bg-[var(--hover)] animate-pulse" />
            </div>
          ))}
        </div>
      </div>
      <div className="hidden md:flex flex-1 flex-col bg-[var(--canvas)]">
        <div className="h-14 border-b border-[var(--border)] bg-[var(--subbar)] px-6 flex items-center">
          <div className="h-4 w-40 rounded bg-[var(--hover)] animate-pulse" />
        </div>
        <div className="p-6 space-y-3">
          <div className="h-6 w-64 rounded bg-[var(--hover)] animate-pulse" />
          <div className="h-4 w-full max-w-xl rounded bg-[var(--hover)] animate-pulse" />
          <div className="h-4 w-full max-w-md rounded bg-[var(--hover)] animate-pulse" />
        </div>
      </div>
    </div>
  );
}
