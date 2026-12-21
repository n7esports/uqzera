"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import IconRail from "@/components/shell/IconRail";
import { SettingsSidebar } from "@/components/settings/SettingsSidebar";
import { SettingsView, type SettingsSection } from "@/components/SettingsView";
import { useSettingsStore } from "@/store/useSettingsStore";

export default function SettingsPage() {
  const [section, setSection] = useState<SettingsSection | null>(null);
  const theme = useSettingsStore((s) => s.theme);
  const router = useRouter();
  const isLight = theme === "light";

  return (
    <div
      className={`flex h-[100dvh] w-full flex-col overflow-hidden md:flex-row ${
        isLight ? "bg-[#F8F9FB]" : "bg-[#080C14]"
      }`}
    >
      {/* Left Icon Rail (3-pane shell) */}
      <IconRail
        onOpenContacts={() => router.push("/chats")}
        onOpenGuide={() => router.push("/chats")}
        onOpenSettings={() => setSection(null)}
        onOpenIdentity={() => setSection("account")}
        className="hidden md:flex w-16 shrink-0"
      />

      {/* Middle Settings Sidebar */}
      <div
        className={`${
          section ? "hidden md:flex" : "flex"
        } h-full w-full shrink-0 md:w-80`}
      >
        <SettingsSidebar active={section} onSelect={setSection} />
      </div>

      {/* Right Settings Canvas */}
      <main
        className={`${
          section ? "flex" : "hidden md:flex"
        } min-h-0 min-w-0 flex-1 overflow-hidden ${
          isLight ? "bg-white" : "bg-[#0A0D14]"
        }`}
      >
        <SettingsView
          section={section}
          onSelectSection={setSection}
          onBack={() => setSection(null)}
          onClose={() => router.push("/chats")}
        />
      </main>
    </div>
  );
}
