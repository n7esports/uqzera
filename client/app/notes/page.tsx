"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import IconRail from "../../components/shell/IconRail";
import MobileBottomBar from "../../components/shell/MobileBottomBar";
import { startChatServices, stopChatServices, useChatStore } from "../../store/useChatStore";

const PREFETCH_ROUTES = ["/chats", "/notes", "/settings"] as const;

function NotesWorkspaceSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading private notes workspace"
      className="flex h-full min-h-0 flex-1 flex-col overflow-hidden md:flex-row"
    >
      <aside className="flex min-h-0 w-full shrink-0 flex-col gap-3 border-b border-[var(--border)] bg-[var(--sidebar)] p-4 md:h-full md:w-80 md:border-b-0 md:border-r">
        <div className="h-8 w-36 animate-pulse rounded-md bg-[var(--surface)]" />
        <div className="h-10 w-full animate-pulse rounded-lg bg-[var(--surface)]" />
        <div className="h-16 w-full animate-pulse rounded-xl bg-[var(--surface)]" />
        <div className="h-16 w-full animate-pulse rounded-xl bg-[var(--surface)]" />
        <div className="h-16 w-full animate-pulse rounded-xl bg-[var(--surface)]" />
      </aside>
      <main className="hidden min-h-0 min-w-0 flex-1 flex-col gap-4 overflow-hidden bg-[var(--canvas)] p-6 md:flex">
        <div className="h-8 w-56 animate-pulse rounded-md bg-[var(--surface)]" />
        <div className="h-44 max-w-2xl animate-pulse rounded-xl border border-[var(--border)] bg-[var(--surface)]" />
      </main>
    </div>
  );
}

const LazyPrivateNotesWorkspace = dynamic(
  () => import("../../components/chatList/PrivateNotesWorkspace"),
  { ssr: false, loading: () => <NotesWorkspaceSkeleton /> },
);

export default function NotesPage() {
  const router = useRouter();
  const setActiveChat = useChatStore((s) => s.setActiveChat);
  const setGuideActive = useChatStore((s) => s.setGuideActive);

  useEffect(() => {
    void startChatServices();
    setActiveChat("private-notes");
    setGuideActive(false);
    return () => {
      stopChatServices();
    };
  }, [setActiveChat, setGuideActive]);

  useEffect(() => {
    const prefetchRoutes = () => {
      for (const route of PREFETCH_ROUTES) {
        router.prefetch(route);
      }
    };
    if (typeof window !== "undefined" && typeof window.requestIdleCallback === "function") {
      const idleId = window.requestIdleCallback(prefetchRoutes, { timeout: 1500 });
      return () => window.cancelIdleCallback(idleId);
    }
    const timer = setTimeout(prefetchRoutes, 300);
    return () => clearTimeout(timer);
  }, [router]);

  return (
    <div className="flex h-[var(--app-height,100dvh)] overflow-x-hidden min-h-0 w-full flex-col overflow-hidden bg-[var(--canvas)] font-sans md:flex-row">
      <IconRail className="hidden w-16 shrink-0 md:flex" />
      <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
        <LazyPrivateNotesWorkspace />
      </div>
      <MobileBottomBar />
    </div>
  );
}
