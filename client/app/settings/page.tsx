"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import dynamic from "next/dynamic";
import IconRail from "@/components/shell/IconRail";
import MobileBottomBar from "@/components/shell/MobileBottomBar";
import type { SettingsSection } from "@/components/SettingsView";

const PREFETCH_ROUTES = ["/chats", "/notes", "/settings"] as const;

const VALID_SECTIONS = new Set<SettingsSection>([
  "linked-devices",
  "account",
  "appearance",
  "storage",
  "notifications",
  "privacy",
  "terms",
  "legal",
]);

function SettingsSidebarSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading settings sidebar"
      className="flex h-full min-h-0 w-full flex-col gap-2.5 bg-[var(--sidebar)] p-4"
    >
      <div className="mb-2 h-7 w-28 animate-pulse rounded-md bg-[var(--surface)]" />
      <div className="h-12 w-full animate-pulse rounded-xl bg-[var(--surface)]" />
      <div className="h-12 w-full animate-pulse rounded-xl bg-[var(--surface)]" />
      <div className="h-12 w-full animate-pulse rounded-xl bg-[var(--surface)]" />
      <div className="h-12 w-full animate-pulse rounded-xl bg-[var(--surface)]" />
    </div>
  );
}

function SettingsViewSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading settings panel"
      className="flex h-full min-h-0 w-full flex-1 flex-col gap-4 bg-[var(--canvas)] p-6"
    >
      <div className="h-7 w-40 animate-pulse rounded-md bg-[var(--surface)]" />
      <div className="h-28 max-w-2xl animate-pulse rounded-xl border border-[var(--border)] bg-[var(--surface)]" />
      <div className="h-36 max-w-2xl animate-pulse rounded-xl border border-[var(--border)] bg-[var(--surface)]" />
    </div>
  );
}

const LazySettingsSidebar = dynamic(
  () =>
    import("@/components/settings/SettingsSidebar").then(
      (mod) => mod.SettingsSidebar,
    ),
  { ssr: false, loading: () => <SettingsSidebarSkeleton /> },
);

const LazySettingsView = dynamic(
  () => import("@/components/SettingsView").then((mod) => mod.SettingsView),
  { ssr: false, loading: () => <SettingsViewSkeleton /> },
);

function SettingsPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [section, setSection] = useState<SettingsSection | null>(null);

  const handleClearSection = useCallback(() => {
    setSection(null);
  }, []);

  const handleOpenAccount = useCallback(() => {
    setSection("account");
  }, []);

  const handleClose = useCallback(() => {
    router.push("/chats");
  }, [router]);

  useEffect(() => {
    const param = searchParams?.get("section") as SettingsSection | null;
    if (param && VALID_SECTIONS.has(param)) {
      setSection(param);
    }
  }, [searchParams]);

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
    <div className="flex h-[var(--app-height,100dvh)] overflow-x-hidden w-full flex-col overflow-hidden bg-[var(--canvas)] md:flex-row">
      {/* Left Icon Rail (3-pane shell, self-routing) */}
      <IconRail
        onOpenSettings={handleClearSection}
        onOpenAccount={handleOpenAccount}
        className="hidden w-16 shrink-0 md:flex"
      />

      {/* Middle Settings Sidebar */}
      <div
        className={`${
          section ? "hidden md:flex" : "flex"
        } min-h-0 flex-1 shrink-0 bg-[var(--sidebar)] md:h-full md:w-80 md:flex-none`}
      >
        <LazySettingsSidebar active={section} onSelect={setSection} />
      </div>

      {/* Right Settings Canvas */}
      <main
        className={`${
          section ? "flex" : "hidden md:flex"
        } min-h-0 min-w-0 flex-1 overflow-hidden bg-[var(--canvas)] pb-0`}
      >
        <LazySettingsView
          section={section}
          onSelectSection={setSection}
          onBack={handleClearSection}
          onClose={handleClose}
        />
      </main>

      {/* Mobile Bottom Bar (hidden when inspecting an open section so Back is uncluttered) */}
      <MobileBottomBar
        hidden={section !== null}
        onOpenSettings={handleClearSection}
      />
    </div>
  );
}

export default function SettingsPage() {
  return (
    <Suspense fallback={<div className="h-[100dvh] w-full bg-[var(--canvas)]" />}>
      <SettingsPageInner />
    </Suspense>
  );
}
