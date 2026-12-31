"use client";

import React from "react";
import { usePathname } from "next/navigation";
import { motion } from "framer-motion";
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
import {
  runWithViewTransition,
  UQZ_EASE,
  UQZ_SPRING_NAV,
} from "../../lib/motion";
import { DigitRoll } from "../motion/MotionPrimitives";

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
  const relayStatus = useChatStore((s) => s.relayStatus);
  const totalUnread = useChatStore((s) =>
    s.chats.reduce((acc, chat) => acc + (chat.unreadCount || 0), 0),
  );
  const pendingRequestCount = useChatStore(
    (s) => s.pendingRequests.length + s.pendingGroupInvites.length,
  );

  const onChatsRoute = pathname === "/chats" || pathname?.startsWith("/chats/") || false;
  const onGroupsRoute = pathname === "/groups" || pathname?.startsWith("/groups/") || false;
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
        ? "border-transparent text-[var(--rail-active)]"
        : "border-transparent text-[var(--rail-icon)] hover:bg-[var(--rail-hover)] hover:text-[var(--rail-icon-hover)]"
    }`;

  const renderActiveLayers = (active: boolean) =>
    active ? (
      <>
        <motion.span
          layoutId="rail-active-pill"
          aria-hidden="true"
          transition={UQZ_SPRING_NAV}
          className="pointer-events-none absolute inset-0 rounded-[10px] border border-[var(--rail-active-border)] bg-[var(--rail-active-bg)]"
        />
        <motion.span
          layoutId="rail-active-bar"
          aria-hidden="true"
          transition={UQZ_SPRING_NAV}
          className="pointer-events-none absolute -left-2 h-5 w-[2px] rounded-r-full bg-[var(--rail-active)]"
        />
      </>
    ) : null;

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

  const handleThemeToggle = (event: React.MouseEvent<HTMLButtonElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    runWithViewTransition(toggleTheme, {
      x: Math.round(rect.left + rect.width / 2),
      y: Math.round(rect.top + rect.height / 2),
    });
  };

  const relayDotClass =
    relayStatus === "connected"
      ? "bg-[#10B981]"
      : relayStatus === "connecting"
        ? "bg-[#F59E0B] animate-pulse"
        : "bg-[#EF4444]";

  return (
    <aside
      aria-label="Primary navigation"
      className={`z-20 flex w-16 shrink-0 flex-col items-center justify-between border-r border-[var(--rail-border)] bg-[var(--rail)] pb-[calc(0.875rem+env(safe-area-inset-bottom))] transition-colors duration-150 ${className || ""}`}
    >
      <div className="flex w-full flex-col items-center gap-2">
        <div className="flex h-14 w-full items-center justify-center border-b border-[var(--rail-border)]">
          <motion.button
            type="button"
            data-testid="rail-logo"
            whileTap={{ scale: 0.92 }}
            onClick={handleChatsOrLogo}
            className="flex h-9 w-9 items-center justify-center rounded-[10px] border border-[var(--rail-active-border)] bg-[var(--rail-active-bg)] transition-colors hover:bg-[var(--rail-active-bg-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--rail-active)]/60"
            aria-label="UQZERA Home"
            title="UQZERA Home"
          >
            <UqzeraShieldLogo size={20} />
          </motion.button>
        </div>

        <nav className="mt-1 flex w-full flex-col items-center gap-1.5 px-2">
          <motion.button
            type="button"
            data-testid="rail-chats"
            whileTap={{ scale: 0.9 }}
            aria-label={totalUnread > 0 ? `Chats (${totalUnread} unread)` : "Chats"}
            title="Chats (Alt+1)"
            aria-current={chatsActive ? "page" : undefined}
            onClick={handleChatsOrLogo}
            className={itemClass(chatsActive)}
          >
            {renderActiveLayers(chatsActive)}
            <motion.span
              className="relative z-10 inline-flex"
              animate={
                chatsActive
                  ? { scale: [0.9, 1.08, 1], rotate: [-5, 0] }
                  : { scale: 1, rotate: 0 }
              }
              transition={{ duration: 0.24, ease: UQZ_EASE }}
            >
              <MessageCircle className="h-[19px] w-[19px]" strokeWidth={1.9} aria-hidden="true" />
            </motion.span>
            {totalUnread > 0 && (
              <span
                data-testid="rail-unread-badge"
                className="absolute -right-0.5 -top-0.5 z-20 flex min-w-[16px] h-4 items-center justify-center rounded-full bg-[#10B981] px-1 text-[10px] font-bold text-[#04140E]"
              >
                <DigitRoll value={totalUnread} />
              </span>
            )}
          </motion.button>

          <motion.button
            type="button"
            data-testid="rail-add-person"
            whileTap={{ scale: 0.9 }}
            aria-label={
              pendingRequestCount > 0
                ? `Add person (${pendingRequestCount} pending requests)`
                : "Add person"
            }
            title="Contacts & QR (Alt+2)"
            aria-current={addPersonActive ? "page" : undefined}
            onClick={handleAddPerson}
            className={itemClass(addPersonActive)}
          >
            {renderActiveLayers(addPersonActive)}
            <motion.span
              className="relative z-10 inline-flex"
              animate={addPersonActive ? { scale: [0.9, 1.06, 1] } : { scale: 1 }}
              transition={{ duration: 0.2, ease: UQZ_EASE }}
            >
              <UserPlus className="h-[19px] w-[19px]" strokeWidth={1.9} aria-hidden="true" />
            </motion.span>
            {pendingRequestCount > 0 && (
              <span
                data-testid="rail-requests-badge"
                className="absolute -right-0.5 -top-0.5 z-20 flex min-w-[16px] h-4 items-center justify-center rounded-full bg-[#10B981] px-1 text-[10px] font-bold text-[#04140E]"
              >
                <DigitRoll value={pendingRequestCount} />
              </span>
            )}
          </motion.button>

          <motion.button
            type="button"
            data-testid="rail-notes"
            whileTap={{ scale: 0.9 }}
            aria-label="Private notes"
            title="Private Notes (Alt+3)"
            aria-current={notesActive ? "page" : undefined}
            onClick={handleNotes}
            className={itemClass(notesActive)}
          >
            {renderActiveLayers(notesActive)}
            <motion.span
              className="relative z-10 inline-flex"
              animate={notesActive ? { y: [-2, 0] } : { y: 0 }}
              transition={{ duration: 0.2, ease: UQZ_EASE }}
            >
              <FileText className="h-[19px] w-[19px]" strokeWidth={1.9} aria-hidden="true" />
            </motion.span>
          </motion.button>

          <motion.button
            type="button"
            data-testid="rail-groups"
            whileTap={{ scale: 0.9 }}
            aria-label="Groups"
            title="Groups (Alt+4)"
            aria-current={onGroupsRoute ? "page" : undefined}
            onClick={() => {
              setGuideActive(false);
              if (onGroupsRoute) return;
              navigateWithLoader("/groups");
            }}
            className={itemClass(onGroupsRoute)}
          >
            {renderActiveLayers(onGroupsRoute)}
            <motion.span
              className="relative z-10 inline-flex"
              animate={onGroupsRoute ? { scaleX: [0.85, 1.05, 1] } : { scaleX: 1 }}
              transition={{ duration: 0.22, ease: UQZ_EASE }}
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-[19px] w-[19px]"
                aria-hidden="true"
              >
                <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                <circle cx="9" cy="7" r="4" />
                <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                <path d="M16 3.13a4 4 0 0 1 0 7.75" />
              </svg>
            </motion.span>
          </motion.button>
        </nav>
      </div>

      <div className="relative flex w-full flex-col items-center gap-2 px-2">
        <div className="mb-1 h-[1px] w-6 bg-[var(--rail-border)]" />

        <motion.button
          type="button"
          data-testid="rail-theme"
          whileTap={{ scale: 0.9 }}
          aria-label={theme === "light" ? "Switch to dark theme" : "Switch to light theme"}
          title={theme === "light" ? "Switch to dark theme" : "Switch to light theme"}
          onClick={handleThemeToggle}
          className={itemClass(false)}
        >
          <motion.span
            key={theme}
            initial={{ rotate: -180, scale: 0.85, opacity: 0.5 }}
            animate={{ rotate: 0, scale: 1, opacity: 1 }}
            transition={{ duration: 0.24, ease: UQZ_EASE }}
            className="inline-flex"
          >
            {theme === "light" ? (
              <Moon className="h-[19px] w-[19px]" strokeWidth={1.9} aria-hidden="true" />
            ) : (
              <Sun className="h-[19px] w-[19px]" strokeWidth={1.9} aria-hidden="true" />
            )}
          </motion.span>
        </motion.button>

        <motion.button
          type="button"
          data-testid="rail-settings"
          whileTap={{ scale: 0.9 }}
          aria-label="Settings"
          title="Settings (Alt+5)"
          aria-current={settingsActive ? "page" : undefined}
          onClick={handleSettingsClick}
          className={itemClass(settingsActive)}
        >
          {renderActiveLayers(settingsActive)}
          <motion.span
            className="relative z-10 inline-flex"
            animate={{ rotate: settingsActive ? 90 : 0 }}
            transition={{ duration: 0.26, ease: UQZ_EASE }}
          >
            <Settings className="h-[19px] w-[19px]" strokeWidth={1.9} aria-hidden="true" />
          </motion.span>
        </motion.button>

        <motion.button
          type="button"
          data-testid="rail-avatar"
          whileTap={{ scale: 0.92 }}
          aria-label="Account settings"
          title={`Account settings (Relay: ${relayStatus})`}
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
          <span
            data-testid="rail-relay-dot"
            className={`absolute bottom-0.5 right-0.5 h-2 w-2 rounded-full ring-2 ring-[var(--rail)] ${relayDotClass}`}
          />
        </motion.button>
      </div>
    </aside>
  );
}
