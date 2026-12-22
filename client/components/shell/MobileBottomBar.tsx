"use client";

import { usePathname } from "next/navigation";
import { BookOpen, FileText, MessageCircle, Settings, UserPlus } from "lucide-react";
import { useChatStore } from "@/store/useChatStore";
import { navigateWithLoader, useNavigationTransition } from "./NavigationTransitionProvider";

export interface MobileBottomBarProps {
  onChatsClick?: () => void;
  onNotesClick?: () => void;
  onAddContact?: () => void;
  onOpenGuide?: () => void;
  onOpenSettings?: () => void;
  addPersonActive?: boolean;
  guideActive?: boolean;
  hidden?: boolean;
}

export default function MobileBottomBar({
  onChatsClick,
  onNotesClick,
  onAddContact,
  onOpenGuide,
  onOpenSettings,
  addPersonActive = false,
  guideActive: guideActiveProp,
  hidden = false,
}: MobileBottomBarProps) {
  const pathname = usePathname();
  const { startLoader } = useNavigationTransition();
  const storeGuideActive = useChatStore((state) => state.guideActive);
  const setActiveChat = useChatStore((state) => state.setActiveChat);
  const setGuideActive = useChatStore((state) => state.setGuideActive);

  if (hidden) return null;

  const onChatsRoute = pathname === "/chats" || pathname?.startsWith("/chats/") || false;
  const onNotesRoute = pathname === "/notes" || pathname?.startsWith("/notes/") || false;
  const onSettingsRoute = pathname === "/settings" || pathname?.startsWith("/settings/") || false;

  const guideActive = (guideActiveProp ?? storeGuideActive) && onChatsRoute && !addPersonActive;
  const notesActive = onNotesRoute;
  const settingsActive = onSettingsRoute;
  const chatsActive = onChatsRoute && !guideActive && !addPersonActive;

  const handleChats = () => {
    setActiveChat(null);
    setGuideActive(false);
    if (onChatsRoute) {
      if (addPersonActive || guideActive) startLoader("/chats");
      onChatsClick?.();
      return;
    }
    navigateWithLoader("/chats");
  };

  const handleNotes = () => {
    setGuideActive(false);
    if (onNotesRoute) {
      onNotesClick?.();
      return;
    }
    navigateWithLoader("/notes");
  };

  const handleAdd = () => {
    setGuideActive(false);
    if (onChatsRoute && onAddContact) {
      if (!addPersonActive) startLoader("/chats?view=add-person");
      onAddContact();
      return;
    }
    navigateWithLoader("/chats?view=add-person");
  };

  const handleGuide = () => {
    if (onChatsRoute && onOpenGuide) {
      if (!guideActive) startLoader("/chats?view=guide");
      onOpenGuide();
      return;
    }
    navigateWithLoader("/chats?view=guide");
  };

  const handleSettings = () => {
    if (onOpenSettings) {
      startLoader("/settings");
      onOpenSettings();
      return;
    }
    navigateWithLoader("/settings");
  };

  const tabClass = (active: boolean) =>
    `relative flex h-12 min-h-[44px] min-w-[44px] flex-1 flex-col items-center justify-center gap-0.5 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/60 ${
      active
        ? "text-[var(--accent)]"
        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
    }`;

  return (
    <nav
      aria-label="Mobile navigation"
      className="sticky inset-x-0 bottom-0 z-30 w-full shrink-0 border-t border-[var(--border)] bg-[var(--surface)] pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      <div className="mx-auto flex h-14 max-w-md items-center justify-around gap-0.5 px-1.5">
        <button
          type="button"
          data-testid="mobile-chats"
          onClick={handleChats}
          aria-current={chatsActive ? "page" : undefined}
          className={tabClass(chatsActive)}
        >
          {chatsActive && (
            <span
              aria-hidden="true"
              className="absolute top-0 h-0.5 w-6 rounded-full bg-[var(--accent)]"
            />
          )}
          <MessageCircle className="h-5 w-5" strokeWidth={1.85} aria-hidden="true" />
          <span className="text-[10px] font-medium leading-none">Chats</span>
        </button>

        <button
          type="button"
          data-testid="mobile-notes"
          onClick={handleNotes}
          aria-current={notesActive ? "page" : undefined}
          className={tabClass(notesActive)}
        >
          {notesActive && (
            <span
              aria-hidden="true"
              className="absolute top-0 h-0.5 w-6 rounded-full bg-[var(--accent)]"
            />
          )}
          <FileText className="h-5 w-5" strokeWidth={1.85} aria-hidden="true" />
          <span className="text-[10px] font-medium leading-none">Notes</span>
        </button>

        <button
          type="button"
          data-testid="mobile-add"
          onClick={handleAdd}
          aria-label="Add person"
          aria-current={addPersonActive ? "page" : undefined}
          className="mx-1 flex h-11 w-11 min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl bg-[var(--accent)] text-[var(--on-accent)] transition-[background-color,transform] duration-150 hover:bg-[var(--accent-hover)] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/60"
        >
          <UserPlus className="h-5 w-5" strokeWidth={2} aria-hidden="true" />
        </button>

        <button
          type="button"
          data-testid="mobile-guide"
          onClick={handleGuide}
          aria-current={guideActive ? "page" : undefined}
          className={tabClass(guideActive)}
        >
          {guideActive && (
            <span
              aria-hidden="true"
              className="absolute top-0 h-0.5 w-6 rounded-full bg-[var(--accent)]"
            />
          )}
          <BookOpen className="h-5 w-5" strokeWidth={1.85} aria-hidden="true" />
          <span className="text-[10px] font-medium leading-none">Guide</span>
        </button>

        <button
          type="button"
          data-testid="mobile-settings"
          onClick={handleSettings}
          aria-current={settingsActive ? "page" : undefined}
          className={tabClass(settingsActive)}
        >
          {settingsActive && (
            <span
              aria-hidden="true"
              className="absolute top-0 h-0.5 w-6 rounded-full bg-[var(--accent)]"
            />
          )}
          <Settings className="h-5 w-5" strokeWidth={1.85} aria-hidden="true" />
          <span className="text-[10px] font-medium leading-none">Settings</span>
        </button>
      </div>
    </nav>
  );
}
