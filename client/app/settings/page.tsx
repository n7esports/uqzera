"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import IconRail from "@/components/shell/IconRail";
import MobileBottomBar from "@/components/shell/MobileBottomBar";
import { SettingsSidebar } from "@/components/settings/SettingsSidebar";
import { SettingsView, type SettingsSection } from "@/components/SettingsView";

const VALID_SECTIONS = new Set<SettingsSection>([
  "linked-devices",
  "account",
  "appearance",
  "notifications",
  "privacy",
  "terms",
  "legal",
]);

function SettingsPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [section, setSection] = useState<SettingsSection | null>(null);

  useEffect(() => {
    const param = searchParams?.get("section") as SettingsSection | null;
    if (param && VALID_SECTIONS.has(param)) {
      setSection(param);
    }
  }, [searchParams]);

  return (
    <div className="flex h-[100dvh] w-full flex-col overflow-hidden bg-[var(--canvas)] md:flex-row">
      {/* Left Icon Rail (3-pane shell, self-routing) */}
      <IconRail
        onOpenSettings={() => setSection(null)}
        onOpenAccount={() => setSection("account")}
        className="hidden w-16 shrink-0 md:flex"
      />

      {/* Middle Settings Sidebar */}
      <div
        className={`${
          section ? "hidden md:flex" : "flex"
        } min-h-0 flex-1 shrink-0 bg-[var(--sidebar)] md:h-full md:w-80 md:flex-none`}
      >
        <SettingsSidebar active={section} onSelect={setSection} />
      </div>

      {/* Right Settings Canvas */}
      <main
        className={`${
          section ? "flex" : "hidden md:flex"
        } min-h-0 min-w-0 flex-1 overflow-hidden bg-[var(--canvas)] pb-0`}
      >
        <SettingsView
          section={section}
          onSelectSection={setSection}
          onBack={() => setSection(null)}
          onClose={() => router.push("/chats")}
        />
      </main>

      {/* Mobile Bottom Bar (hidden when inspecting an open section so Back is uncluttered) */}
      <MobileBottomBar
        hidden={section !== null}
        onOpenSettings={() => setSection(null)}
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
