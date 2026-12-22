"use client";

import React from "react";
import { usePathname } from "next/navigation";
import {
  MessageCircle,
  UserPlus,
  FileText,
  BookOpen,
  Settings,
  Sun,
  Moon,
} from "lucide-react";
import { useChatStore } from "../../store/useChatStore";
import { getInitials, useProfileStore } from "../../store/useProfileStore";
import { useTheme } from "../providers/ThemeProvider";
import { UqzeraShieldLogo } from "./UqzeraLogo";
import { navigateWithLoader, useNavigationTransition } from "./NavigationTransitionProvider";

type IconRailProps = {
  onOpenChats?: () => void;
  onOpenContacts?: () => void;
  onOpenGuide?: () => void;
  onOpenSettings?: () => void;
  onOpenAccount?: () => void;
  onOpenIdentity?: () => void;
  addPersonActive?: boolean;
  settingsActive?: boolean;
  className?: string;
};

export default function IconRail({
  onOpenChats,
  onOpenContacts,
  onOpenGuide,
  onOpenSettings,
  onOpenAccount,
  onOpenIdentity,
  addPersonActive = false,
  settingsActive: settingsActiveProp,
  className,
}: IconRailProps) {
  const pathname = usePathname();
  const { startLoader } = useNavigationTransition();
  const { theme, toggleTheme } = useTheme();
  const displayName = useProfileStore((s) => s.displayName);
  const avatarDataUrl = useProfileStore((s) => s.avatarDataUrl);
  const setActiveChat = useChatStore((s) => s.setActiveChat);
  const guideActive = useChatStore((s) => s.guideActive);
  const setGuideActive = useChatStore((s) => s.setGuideActive);
  const totalUnread = useChatStore((s) =>
    s.chats.reduce((acc, chat) => acc + (chat.unreadCount || 0), 0),
  );
  const pendingRequestCount = useChatStore((s) => s.pendingRequests.length);

  const onChatsRoute = pathname === "/chats" || pathname?.startsWith("/chats/") || false;
  const onNotesRoute = pathname === "/notes" || pathname?.startsWith("/notes/") || false;
  const onSettingsRoute = pathname === "/settings" || pathname?.startsWith("/settings/") || false;

  const settingsActive = settingsActiveProp ?? onSettingsRoute;
  const notesActive = !settingsActive && onNotesRoute;
  const guideTabActive = !settingsActive && !addPersonActive && onChatsRoute && guideActive;
  const chatsActive =
    !settingsActive && !notesActive && !addPersonActive && !guideTabActive && onChatsRoute;

  const avatarInitials = getInitials(displayName);

  const itemClass = (active: boolean) =>
    `relative flex h-10 w-10 items-center justify-center rounded-[10px] border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--rail-active)]/60 ${
      active
        ? "border-[var(--rail-active-border)] bg-[var(--rail-active-bg)] text-[var(--rail-active)]"
        : "border-transparent text-[var(--rail-icon)] hover:bg-[var(--rail-hover)] hover:text-[var(--rail-icon-hover)]"
    }`;

  const handleChatsOrLogo = () => {
    setActiveChat(null);
    setGuideActive(false);
    if (onChatsRoute) {
      if (addPersonActive || guideTabActive) startLoader("/chats");
      onOpenChats?.();
      return;
    }
    navigateWithLoader("/chats");
  };

  const handleAddPerson = () => {
    setGuideActive(false);
    if (onChatsRoute && onOpenContacts) {
      if (!addPersonActive) startLoader("/chats?view=add-person");
      onOpenContacts();
      return;
    }
    navigateWithLoader("/chats?view=add-person");
  };

  const handleNotes = () => {
    setGuideActive(false);
    if (onNotesRoute) return;
    navigateWithLoader("/notes");
  };

  const handleGuide = () => {
    if (onChatsRoute && onOpenGuide) {
      if (!guideTabActive) startLoader("/chats?view=guide");
      onOpenGuide();
      return;
    }
    navigateWithLoader("/chats?view=guide");
  };

  const handleSettingsClick = () => {
    if (onOpenSettings) {
      startLoader("/settings");
      onOpenSettings();
      return;
    }
    navigateWithLoader("/settings");
  };

  const handleAccountClick = () => {
    if (onOpenAccount) {
      onOpenAccount();
      return;
    }
    if (onOpenIdentity) {
      onOpenIdentity();
      return;
    }
    navigateWithLoader("/settings?section=account");
  };

  return (
    <aside
      aria-label="Primary navigation"
      className={`z-20 flex w-16 shrink-0 flex-col items-center justify-between border-r border-[var(--rail-border)] bg-[var(--rail)] pb-3.5 transition-colors duration-150 ${className || ""}`}
    >
      <div className="flex w-full flex-col items-center gap-2">
        <div className="flex h-14 w-full items-center justify-center border-b border-[var(--rail-border)]">
          <button
            type="button"
            data-testid="rail-logo"
            onClick={handleChatsOrLogo}
            className="flex h-9 w-9 items-center justify-center rounded-[10px] border border-[var(--rail-active-border)] bg-[var(--rail-active-bg)] transition-colors hover:bg-[var(--rail-active-bg-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--rail-active)]/60"
            aria-label="UQZERA Home"
          >
            <UqzeraShieldLogo size={20} />
          </button>
        </div>

        <nav className="mt-1 flex w-full flex-col items-center gap-1.5 px-2">
          <button
            type="button"
            data-testid="rail-chats"
            aria-label={totalUnread > 0 ? `Chats (${totalUnread} unread)` : "Chats"}
            aria-current={chatsActive ? "page" : undefined}
            onClick={handleChatsOrLogo}
            className={itemClass(chatsActive)}
          >
            {chatsActive && (
              <span className="absolute -left-2 h-5 w-1 rounded-r-full bg-[var(--rail-active)]" />
            )}
            <MessageCircle className="h-[19px] w-[19px]" strokeWidth={1.9} aria-hidden="true" />
            {totalUnread > 0 && (
              <span
                data-testid="rail-unread-badge"
                className="absolute -right-0.5 -top-0.5 flex min-w-[16px] h-4 items-center justify-center rounded-full bg-[#10B981] px-1 text-[10px] font-bold text-[#04140E] tabular-nums"
              >
                {totalUnread > 99 ? "99+" : totalUnread}
              </span>
            )}
          </button>

          <button
            type="button"
            data-testid="rail-add-person"
            aria-label={
              pendingRequestCount > 0
                ? `Add person (${pendingRequestCount} pending requests)`
                : "Add person"
            }
            aria-current={addPersonActive ? "page" : undefined}
            onClick={handleAddPerson}
            className={itemClass(addPersonActive)}
          >
            {addPersonActive && (
              <span className="absolute -left-2 h-5 w-1 rounded-r-full bg-[var(--rail-active)]" />
            )}
            <UserPlus className="h-[19px] w-[19px]" strokeWidth={1.9} aria-hidden="true" />
            {pendingRequestCount > 0 && (
              <span
                data-testid="rail-requests-badge"
                className="absolute -right-0.5 -top-0.5 flex min-w-[16px] h-4 items-center justify-center rounded-full bg-[#10B981] px-1 text-[10px] font-bold text-[#04140E] tabular-nums"
              >
                {pendingRequestCount > 99 ? "99+" : pendingRequestCount}
              </span>
            )}
          </button>

          <button
            type="button"
            data-testid="rail-notes"
            aria-label="Private notes"
            aria-current={notesActive ? "page" : undefined}
            onClick={handleNotes}
            className={itemClass(notesActive)}
          >
            {notesActive && (
              <span className="absolute -left-2 h-5 w-1 rounded-r-full bg-[var(--rail-active)]" />
            )}
            <FileText className="h-[19px] w-[19px]" strokeWidth={1.9} aria-hidden="true" />
          </button>

          <button
            type="button"
            data-testid="rail-guide"
            aria-label="Guide"
            aria-current={guideTabActive ? "page" : undefined}
            onClick={handleGuide}
            className={itemClass(guideTabActive)}
          >
            {guideTabActive && (
              <span className="absolute -left-2 h-5 w-1 rounded-r-full bg-[var(--rail-active)]" />
            )}
            <BookOpen className="h-[19px] w-[19px]" strokeWidth={1.9} aria-hidden="true" />
          </button>
        </nav>
      </div>

      <div className="relative flex w-full flex-col items-center gap-2 px-2">
        <div className="mb-1 h-[1px] w-6 bg-[var(--rail-border)]" />

        <button
          type="button"
          data-testid="rail-theme"
          aria-label={theme === "light" ? "Switch to dark theme" : "Switch to light theme"}
          title={theme === "light" ? "Switch to dark theme" : "Switch to light theme"}
          onClick={toggleTheme}
          className={itemClass(false)}
        >
          {theme === "light" ? (
            <Moon className="h-[19px] w-[19px]" strokeWidth={1.9} aria-hidden="true" />
          ) : (
            <Sun className="h-[19px] w-[19px]" strokeWidth={1.9} aria-hidden="true" />
          )}
        </button>

        <button
          type="button"
          data-testid="rail-settings"
          aria-label="Settings"
          aria-current={settingsActive ? "page" : undefined}
          onClick={handleSettingsClick}
          className={itemClass(settingsActive)}
        >
          {settingsActive && (
            <span className="absolute -left-2 h-5 w-1 rounded-r-full bg-[var(--rail-active)]" />
          )}
          <Settings className="h-[19px] w-[19px]" strokeWidth={1.9} aria-hidden="true" />
        </button>

        <button
          type="button"
          data-testid="rail-avatar"
          aria-label="Account settings"
          title="Account settings"
          onClick={handleAccountClick}
          className="relative flex h-10 w-10 items-center justify-center overflow-hidden rounded-full border border-[var(--rail-border)] bg-[var(--rail-avatar-bg)] text-[12px] font-semibold text-[var(--rail-icon-hover)] transition-colors hover:border-[var(--rail-active)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--rail-active)]/60"
        >
          {avatarDataUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={avatarDataUrl}
              alt={displayName || "Profile"}
              className="h-full w-full object-cover"
            />
          ) : (
            avatarInitials
          )}
          <span className="absolute bottom-0.5 right-0.5 h-2 w-2 rounded-full bg-[var(--rail-active)] ring-2 ring-[var(--rail)]" />
        </button>
      </div>
    </aside>
  );
}
