"use client";

import { useRouter } from "next/navigation";
import { BookOpen, FileText, MessageCircle, Plus, Settings } from "lucide-react";
import { useChatStore } from "@/store/useChatStore";
import { useTheme } from "@/components/providers/ThemeProvider";

export interface MobileBottomBarProps {
  onChatsClick?: () => void;
  onNotesClick?: () => void;
  onAddContact?: () => void;
  onOpenGuide?: () => void;
  onOpenSettings?: () => void;
  guideActive?: boolean;
  hidden?: boolean;
}

export default function MobileBottomBar({
  onChatsClick,
  onNotesClick,
  onAddContact,
  onOpenGuide,
  onOpenSettings,
  guideActive: guideActiveProp,
  hidden = false,
}: MobileBottomBarProps) {
  const router = useRouter();
  const { theme } = useTheme();
  const isLight = theme === "light";
  const activeChatId = useChatStore((state) => state.activeChatId);
  const chats = useChatStore((state) => state.chats);
  const storeGuideActive = useChatStore((state) => state.guideActive);
  const setActiveChat = useChatStore((state) => state.setActiveChat);
  const setGuideActive = useChatStore((state) => state.setGuideActive);

  if (hidden) return null;

  const privateNotesId = chats.find((c) => c.alias === "Private Notes")?.id ?? null;
  const guideActive = guideActiveProp ?? storeGuideActive;
  const notesActive =
    !guideActive &&
    ((activeChatId === privateNotesId && privateNotesId !== null) ||
      activeChatId === "private-notes");
  const chatsActive = !notesActive && !guideActive;

  const handleChats = () => {
    setActiveChat(null);
    setGuideActive(false);
    onChatsClick?.();
  };

  const handleNotes = () => {
    setGuideActive(false);
    setActiveChat(privateNotesId ?? "private-notes");
    onNotesClick?.();
  };

  const handleAdd = () => {
    if (onAddContact) {
      onAddContact();
      return;
    }
    window.dispatchEvent(new CustomEvent("open-add-contact"));
  };

  const handleGuide = () => {
    if (onOpenGuide) {
      onOpenGuide();
      return;
    }
    setGuideActive(true);
  };

  const handleSettings = () => {
    if (onOpenSettings) {
      onOpenSettings();
      return;
    }
    router.push("/settings");
  };

  const tabClass = (active: boolean) =>
    `relative flex h-12 min-h-[44px] min-w-[44px] flex-1 flex-col items-center justify-center gap-0.5 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]/60 ${
      active
        ? "text-[#10B981]"
        : isLight
          ? "text-[#4B5563] hover:text-[#111827]"
          : "text-[#9CA3AF] hover:text-[#F3F4F6]"
    }`;

  return (
    <nav
      aria-label="Mobile navigation"
      className={`sticky inset-x-0 bottom-0 z-30 w-full shrink-0 border-t pb-[env(safe-area-inset-bottom)] md:hidden ${
        isLight
          ? "border-[#E2E8F0] bg-[#FFFFFF]"
          : "border-white/[0.08] bg-[#080C14]"
      }`}
    >
      <div className="mx-auto flex h-14 max-w-md items-center justify-around gap-0.5 px-1.5">
        <button
          type="button"
          onClick={handleChats}
          aria-current={chatsActive ? "page" : undefined}
          className={tabClass(chatsActive)}
        >
          {chatsActive && (
            <span
              aria-hidden="true"
              className="absolute top-0 h-0.5 w-6 rounded-full bg-[#10B981]"
            />
          )}
          <MessageCircle className="h-5 w-5" strokeWidth={1.85} aria-hidden="true" />
          <span className="text-[10px] font-medium leading-none">Chats</span>
        </button>

        <button
          type="button"
          onClick={handleNotes}
          aria-current={notesActive ? "page" : undefined}
          className={tabClass(notesActive)}
        >
          {notesActive && (
            <span
              aria-hidden="true"
              className="absolute top-0 h-0.5 w-6 rounded-full bg-[#10B981]"
            />
          )}
          <FileText className="h-5 w-5" strokeWidth={1.85} aria-hidden="true" />
          <span className="text-[10px] font-medium leading-none">Notes</span>
        </button>

        <button
          type="button"
          onClick={handleAdd}
          aria-label="Add contact"
          className="mx-1 flex h-11 w-11 min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl bg-[#10B981] text-[#080C14] transition-colors hover:bg-[#059669] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]/60"
        >
          <Plus className="h-5 w-5" strokeWidth={2.25} aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={handleGuide}
          aria-current={guideActive ? "page" : undefined}
          className={tabClass(guideActive)}
        >
          {guideActive && (
            <span
              aria-hidden="true"
              className="absolute top-0 h-0.5 w-6 rounded-full bg-[#10B981]"
            />
          )}
          <BookOpen className="h-5 w-5" strokeWidth={1.85} aria-hidden="true" />
          <span className="text-[10px] font-medium leading-none">Guide</span>
        </button>

        <button
          type="button"
          onClick={handleSettings}
          className={tabClass(false)}
        >
          <Settings className="h-5 w-5" strokeWidth={1.85} aria-hidden="true" />
          <span className="text-[10px] font-medium leading-none">Settings</span>
        </button>
      </div>
    </nav>
  );
}
