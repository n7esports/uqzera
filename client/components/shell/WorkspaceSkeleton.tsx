import React from "react";

export interface WorkspaceSkeletonProps {
  label?: string;
  className?: string;
}

const CHAT_ROW_PLACEHOLDERS = [
  { nameWidth: "w-28", previewWidth: "w-44", timeWidth: "w-9" },
  { nameWidth: "w-24", previewWidth: "w-40", timeWidth: "w-8" },
  { nameWidth: "w-32", previewWidth: "w-36", timeWidth: "w-10" },
  { nameWidth: "w-20", previewWidth: "w-44", timeWidth: "w-9" },
  { nameWidth: "w-28", previewWidth: "w-32", timeWidth: "w-8" },
  { nameWidth: "w-24", previewWidth: "w-40", timeWidth: "w-10" },
  { nameWidth: "w-32", previewWidth: "w-36", timeWidth: "w-9" },
];

const MESSAGE_PLACEHOLDERS = [
  { align: "incoming", width: "w-60", height: "h-12" },
  { align: "outgoing", width: "w-72", height: "h-14" },
  { align: "incoming", width: "w-48", height: "h-10" },
  { align: "outgoing", width: "w-64", height: "h-12" },
  { align: "incoming", width: "w-56", height: "h-11" },
] as const;

export function WorkspaceSkeleton({
  label = "Loading workspace",
  className = "",
}: WorkspaceSkeletonProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={label}
      data-testid="workspace-skeleton"
      className={`flex h-full min-h-screen w-full flex-col overflow-hidden bg-[#F3F4F6] text-slate-900 dark:bg-[#080C14] dark:text-slate-100 md:flex-row ${className}`.trim()}
    >
      {/* Left icon rail (desktop) */}
      <aside
        aria-hidden="true"
        data-testid="skeleton-rail"
        className="hidden w-14 shrink-0 flex-col items-center justify-between border-r border-slate-900/[0.08] bg-[#FFFFFF] py-3 dark:border-white/[0.07] dark:bg-[#0A0D14] md:flex"
      >
        <div className="flex flex-col items-center gap-3">
          <div className="h-9 w-9 rounded-xl bg-[#E5E7EB] animate-pulse motion-reduce:animate-none dark:bg-[#121824]" />
          <div className="my-1 h-px w-6 bg-slate-900/[0.08] dark:bg-white/[0.07]" />
          <div className="h-8 w-8 rounded-lg bg-[#E5E7EB] animate-pulse motion-reduce:animate-none dark:bg-[#121824]" />
          <div className="h-8 w-8 rounded-lg bg-[#E5E7EB] animate-pulse motion-reduce:animate-none dark:bg-[#121824]" />
          <div className="h-8 w-8 rounded-lg bg-[#E5E7EB] animate-pulse motion-reduce:animate-none dark:bg-[#121824]" />
          <div className="h-8 w-8 rounded-lg bg-[#E5E7EB] animate-pulse motion-reduce:animate-none dark:bg-[#121824]" />
        </div>
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 rounded-lg bg-[#E5E7EB] animate-pulse motion-reduce:animate-none dark:bg-[#121824]" />
          <div className="h-8 w-8 rounded-full bg-[#E5E7EB] animate-pulse motion-reduce:animate-none dark:bg-[#121824]" />
        </div>
      </aside>

      {/* Secondary chat list sidebar */}
      <section
        aria-hidden="true"
        data-testid="skeleton-sidebar"
        className="flex w-full shrink-0 flex-1 flex-col border-r border-slate-900/[0.08] bg-[#FFFFFF] dark:border-white/[0.07] dark:bg-[#0A0D14] md:w-80 md:flex-none"
      >
        <div
          data-testid="skeleton-sidebar-header"
          className="flex h-14 shrink-0 items-center justify-between border-b border-slate-900/[0.08] px-4 dark:border-white/[0.07]"
        >
          <div className="h-4 w-24 rounded bg-[#E5E7EB] animate-pulse motion-reduce:animate-none dark:bg-[#121824]" />
          <div className="flex items-center gap-2">
            <div className="h-7 w-7 rounded-lg bg-[#E5E7EB] animate-pulse motion-reduce:animate-none dark:bg-[#121824]" />
            <div className="h-7 w-7 rounded-lg bg-[#E5E7EB] animate-pulse motion-reduce:animate-none dark:bg-[#121824]" />
          </div>
        </div>

        <div className="border-b border-slate-900/[0.08] p-3 dark:border-white/[0.07]">
          <div className="h-9 w-full rounded-lg border border-slate-900/[0.08] bg-[#F3F4F6] animate-pulse motion-reduce:animate-none dark:border-white/[0.07] dark:bg-[#121824]" />
        </div>

        <div className="flex-1 divide-y divide-slate-900/[0.05] overflow-hidden dark:divide-white/[0.04]">
          {CHAT_ROW_PLACEHOLDERS.map((row, index) => (
            <div
              key={index}
              data-testid="skeleton-chat-row"
              className="flex items-center gap-3 px-4 py-3"
            >
              <div className="h-10 w-10 shrink-0 rounded-full bg-[#E5E7EB] animate-pulse motion-reduce:animate-none dark:bg-[#121824]" />
              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div
                    className={`h-3.5 ${row.nameWidth} rounded bg-[#E5E7EB] animate-pulse motion-reduce:animate-none dark:bg-[#121824]`}
                  />
                  <div
                    className={`h-2.5 ${row.timeWidth} rounded bg-[#E5E7EB] animate-pulse motion-reduce:animate-none dark:bg-[#121824]`}
                  />
                </div>
                <div
                  className={`h-3 ${row.previewWidth} max-w-full rounded bg-[#E5E7EB] animate-pulse motion-reduce:animate-none dark:bg-[#121824]`}
                />
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Main message canvas */}
      <main
        aria-hidden="true"
        data-testid="skeleton-canvas"
        className="hidden min-w-0 flex-1 flex-col bg-[#F3F4F6] dark:bg-[#080C14] md:flex"
      >
        <div
          data-testid="skeleton-canvas-header"
          className="flex h-14 shrink-0 items-center justify-between border-b border-slate-900/[0.08] bg-[#FFFFFF] px-5 dark:border-white/[0.07] dark:bg-[#0A0D14]"
        >
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-full bg-[#E5E7EB] animate-pulse motion-reduce:animate-none dark:bg-[#121824]" />
            <div className="space-y-1.5">
              <div className="h-3.5 w-32 rounded bg-[#E5E7EB] animate-pulse motion-reduce:animate-none dark:bg-[#121824]" />
              <div className="h-2.5 w-20 rounded bg-[#E5E7EB] animate-pulse motion-reduce:animate-none dark:bg-[#121824]" />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <div className="h-8 w-8 rounded-lg bg-[#E5E7EB] animate-pulse motion-reduce:animate-none dark:bg-[#121824]" />
            <div className="h-8 w-8 rounded-lg bg-[#E5E7EB] animate-pulse motion-reduce:animate-none dark:bg-[#121824]" />
          </div>
        </div>

        <div className="flex flex-1 flex-col justify-end gap-4 p-6">
          {MESSAGE_PLACEHOLDERS.map((msg, index) => (
            <div
              key={index}
              data-testid={`skeleton-message-${msg.align}`}
              className={`flex ${msg.align === "outgoing" ? "justify-end" : "justify-start"}`}
            >
              <div
                className={`${msg.height} ${msg.width} max-w-[75%] rounded-2xl border border-slate-900/[0.08] animate-pulse motion-reduce:animate-none dark:border-white/[0.07] ${
                  msg.align === "outgoing"
                    ? "bg-[#E5E7EB] dark:bg-[#121824]"
                    : "bg-[#FFFFFF] dark:bg-[#0A0D14]"
                }`}
              />
            </div>
          ))}
        </div>

        <div
          data-testid="skeleton-composer"
          className="border-t border-slate-900/[0.08] bg-[#FFFFFF] px-5 py-3 dark:border-white/[0.07] dark:bg-[#0A0D14]"
        >
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 shrink-0 rounded-lg bg-[#E5E7EB] animate-pulse motion-reduce:animate-none dark:bg-[#121824]" />
            <div className="h-10 flex-1 rounded-xl border border-slate-900/[0.08] bg-[#F3F4F6] animate-pulse motion-reduce:animate-none dark:border-white/[0.07] dark:bg-[#121824]" />
            <div className="h-9 w-9 shrink-0 rounded-lg bg-[#E5E7EB] animate-pulse motion-reduce:animate-none dark:bg-[#121824]" />
          </div>
        </div>
      </main>

      {/* Bottom dock placeholder (mobile) */}
      <nav
        aria-hidden="true"
        data-testid="skeleton-mobile-dock"
        className="flex h-14 shrink-0 items-center justify-around border-t border-slate-900/[0.08] bg-[#FFFFFF] px-4 dark:border-white/[0.07] dark:bg-[#0A0D14] md:hidden"
      >
        <div className="h-7 w-7 rounded-lg bg-[#E5E7EB] animate-pulse motion-reduce:animate-none dark:bg-[#121824]" />
        <div className="h-7 w-7 rounded-lg bg-[#E5E7EB] animate-pulse motion-reduce:animate-none dark:bg-[#121824]" />
        <div className="h-7 w-7 rounded-lg bg-[#E5E7EB] animate-pulse motion-reduce:animate-none dark:bg-[#121824]" />
        <div className="h-7 w-7 rounded-lg bg-[#E5E7EB] animate-pulse motion-reduce:animate-none dark:bg-[#121824]" />
      </nav>

      <span className="sr-only">{label}</span>
    </div>
  );
}
