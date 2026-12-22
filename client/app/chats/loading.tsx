export default function ChatsLoading() {
  return (
    <div
      role="status"
      aria-label="Loading chats"
      className="flex h-full w-full overflow-hidden bg-[var(--canvas)]"
    >
      <div className="hidden md:flex w-[64px] shrink-0 flex-col items-center gap-4 border-r border-[var(--rail-border)] bg-[var(--rail)] py-3">
        <div className="h-9 w-9 rounded-lg bg-white/10 animate-pulse" />
        <div className="h-8 w-8 rounded-lg bg-white/5 animate-pulse" />
        <div className="h-8 w-8 rounded-lg bg-white/5 animate-pulse" />
      </div>
      <div className="w-full md:w-[320px] shrink-0 border-r border-[var(--border)] bg-[var(--sidebar)] flex flex-col">
        <div className="h-14 border-b border-[var(--border)] px-4 flex items-center justify-between">
          <div className="h-4 w-24 rounded bg-[var(--hover)] animate-pulse" />
          <div className="h-6 w-16 rounded-full bg-[var(--hover)] animate-pulse" />
        </div>
        <div className="p-3 space-y-3">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="flex items-center gap-3 px-2 py-2">
              <div className="h-10 w-10 shrink-0 rounded-full bg-[var(--hover)] animate-pulse" />
              <div className="flex-1 space-y-2">
                <div className="h-3.5 w-28 rounded bg-[var(--hover)] animate-pulse" />
                <div className="h-3 w-44 rounded bg-[var(--hover)] animate-pulse" />
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="hidden md:flex flex-1 flex-col bg-[var(--canvas)]">
        <div className="h-14 border-b border-[var(--border)] bg-[var(--subbar)] px-4 flex items-center gap-3">
          <div className="h-9 w-9 rounded-full bg-[var(--hover)] animate-pulse" />
          <div className="space-y-1.5">
            <div className="h-3.5 w-32 rounded bg-[var(--hover)] animate-pulse" />
            <div className="h-2.5 w-20 rounded bg-[var(--hover)] animate-pulse" />
          </div>
        </div>
        <div className="flex-1 p-6 space-y-4">
          <div className="h-12 w-56 rounded-xl bg-[var(--surface)] border border-[var(--border)] animate-pulse" />
          <div className="ml-auto h-12 w-64 rounded-xl bg-[var(--surface)] border border-[var(--border)] animate-pulse" />
          <div className="h-10 w-44 rounded-xl bg-[var(--surface)] border border-[var(--border)] animate-pulse" />
        </div>
      </div>
    </div>
  );
}
