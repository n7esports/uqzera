"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import IconRail from "../../components/shell/IconRail";
import PrivateNotesWorkspace from "../../components/chatList/PrivateNotesWorkspace";
import { startChatServices, stopChatServices, useChatStore } from "../../store/useChatStore";
import { useSettingsStore } from "../../store/useSettingsStore";

export default function NotesPage() {
  const router = useRouter();
  const theme = useSettingsStore((s) => s.theme);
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

  const isLight = theme === "light";

  return (
    <div
      className={`flex h-screen min-h-0 w-full overflow-hidden font-sans ${
        isLight ? "bg-[#F3F4F6]" : "bg-[#0A0D14]"
      }`}
    >
      <IconRail
        onOpenContacts={() => router.push("/chats")}
        onOpenGuide={() => router.push("/chats")}
        onOpenSettings={() => router.push("/settings")}
        className="hidden w-16 shrink-0 md:flex"
      />
      <PrivateNotesWorkspace />
    </div>
  );
}
