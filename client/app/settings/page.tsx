"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { SettingsSidebar } from "@/components/settings/SettingsSidebar";
import { SettingsView, type SettingsSection } from "@/components/SettingsView";
import { useSettingsStore } from "@/store/useSettingsStore";

const DEFAULT_SECTION: SettingsSection = "linked-devices";

export default function SettingsPage() {
  const [section, setSection] = useState<SettingsSection>(DEFAULT_SECTION);
  const theme = useSettingsStore((s) => s.theme);
  const router = useRouter();
  const isLight = theme === "light";

  return (
    <div
      className={`flex h-[100dvh] w-full flex-col overflow-hidden md:flex-row ${
        isLight ? "bg-[#F8F9FB]" : "bg-[#080C14]"
      }`}
    >
      <SettingsSidebar active={section} onSelect={setSection} />
      <main
        className={`min-h-0 min-w-0 flex-1 overflow-hidden ${
          isLight ? "bg-white" : "bg-[#0A0D14]"
        }`}
      >
        <SettingsView section={section} onClose={() => router.push("/chats")} />
      </main>
    </div>
  );
}
