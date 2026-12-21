"use client";

import { useEffect } from "react";
import IconRail from "../../components/shell/IconRail";
import MobileBottomBar from "../../components/shell/MobileBottomBar";
import PrivateNotesWorkspace from "../../components/chatList/PrivateNotesWorkspace";
import { startChatServices, stopChatServices, useChatStore } from "../../store/useChatStore";

export default function NotesPage() {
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

  return (
    <div className="flex h-[100dvh] min-h-0 w-full flex-col overflow-hidden bg-[var(--canvas)] font-sans md:flex-row">
      <IconRail className="hidden w-16 shrink-0 md:flex" />
      <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
        <PrivateNotesWorkspace />
      </div>
      <MobileBottomBar />
    </div>
  );
}
