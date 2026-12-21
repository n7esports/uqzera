"use client";

import React from "react";
import { usePathname, useRouter } from "next/navigation";
import { MessageCircle, UserPlus, FileText, BookOpen, Settings, Sun, Moon } from "lucide-react";
import { useChatStore } from "../../store/useChatStore";
import { useSettingsStore } from "../../store/useSettingsStore";
import { useTheme } from "../providers/ThemeProvider";

const UqzeraShieldLogo = ({ size = 20 }: { size?: number }) => {
  const accent = "#10B981";
  const fillTint = "rgba(16, 185, 129, 0.16)";
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <path
        d="M14 2.5L4.5 6.5V13.8C4.5 19.85 8.55 25.45 14 26.8C19.45 25.45 23.5 19.85 23.5 13.8V6.5L14 2.5Z"
        fill={fillTint}
        stroke={accent}
        strokeWidth="1.9"
        strokeLinejoin="round"
      />
      <circle cx="14" cy="12.2" r="2.3" fill={accent} />
      <path d="M12.6 13.8L12 18.2H16L15.4 13.8H12.6Z" fill={accent} />
    </svg>
  );
};

type IconRailProps = {
  onOpenContacts?: () => void;
  onOpenGuide?: () => void;
  onOpenSettings?: () => void;
  onOpenAccount?: () => void;
  onOpenIdentity?: () => void;
  settingsActive?: boolean;
  className?: string;
};

export default function IconRail({
  onOpenContacts,
  onOpenGuide,
  onOpenSettings,
  onOpenAccount,
  onOpenIdentity,
  settingsActive: settingsActiveProp,
  className,
}: IconRailProps) {
  const router = useRouter();
  const pathname = usePathname();
  const { theme, toggleTheme } = useTheme();
  const username = useSettingsStore((s) => s.username);
  const setActiveChat = useChatStore((s) => s.setActiveChat);
  const activeChatId = useChatStore((s) => s.activeChatId);
  const guideActive = useChatStore((s) => s.guideActive);
  const setGuideActive = useChatStore((s) => s.setGuideActive);
  const chats = useChatStore((s) => s.chats);
  const privateNotesId = chats.find((c) => c.alias === "Private Notes")?.id ?? null;

  const settingsActive = settingsActiveProp ?? pathname?.startsWith("/settings") ?? false;
  const notesActive =
    !settingsActive &&
    ((activeChatId === privateNotesId && privateNotesId !== null) || activeChatId === "private-notes");
  const chatsActive = !settingsActive && !guideActive && !notesActive;
  const avatarInitial = (username?.trim()[0] || "U").toUpperCase();

  const isLight = theme === "light";

  const itemClass = (active: boolean) => {
    const base =
      "relative flex h-10 w-10 items-center justify-center rounded-[10px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]/60";
    if (active) {
      return isLight
        ? `${base} bg-[#0F766E]/25 text-[#2DD4BF] border border-[#0F766E]/50`
        : `${base} bg-[#10B981]/[0.12] text-[#10B981] border border-[#10B981]/30`;
    }
    return isLight
      ? `${base} text-[#9CA3AF] hover:text-[#F3F4F6] hover:bg-white/[0.06]`
      : `${base} text-[#9CA3AF] hover:text-[#F3F4F6] hover:bg-[#121824]`;
  };

  const handleSettingsClick = () => {
    if (onOpenSettings) {
      onOpenSettings();
      return;
    }
    router.push("/settings");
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
    router.push("/settings?section=account");
  };

  return (
    <aside
      aria-label="Primary navigation"
      className={`z-20 flex w-16 shrink-0 flex-col items-center justify-between border-r border-white/[0.08] bg-[var(--rail)] py-3.5 transition-colors duration-150 ${className || ""}`}
    >
      <div className="flex w-full flex-col items-center gap-2">
        <button
          type="button"
          onClick={() => {
            setActiveChat(null);
            setGuideActive(false);
            if (pathname?.startsWith("/settings")) {
              router.push("/chats");
            }
          }}
          className={`mb-2 flex h-9 w-9 items-center justify-center rounded-[10px] border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]/60 ${
            isLight
              ? "border-[#10B981]/35 bg-[#10B981]/15 hover:bg-[#10B981]/25"
              : "border-white/[0.08] bg-[#121824] hover:border-[#10B981]/50"
          }`}
          aria-label="UQZERA Home"
        >
          <UqzeraShieldLogo size={20} />
        </button>

        <div className="mb-2 h-[1px] w-6 bg-white/[0.08]" />

        <nav className="flex w-full flex-col items-center gap-1.5 px-2">
          <button
            type="button"
            aria-label="Chats"
            aria-current={chatsActive ? "page" : undefined}
            onClick={() => {
              setActiveChat(null);
              setGuideActive(false);
              if (pathname?.startsWith("/settings")) {
                router.push("/chats");
              }
            }}
            className={itemClass(chatsActive)}
          >
            {chatsActive && !isLight && (
              <span className="absolute -left-2 h-5 w-1 rounded-r-full bg-[#10B981]" />
            )}
            <MessageCircle className="h-[19px] w-[19px]" strokeWidth={1.9} aria-hidden="true" />
          </button>

          <button
            type="button"
            aria-label="Add person"
            onClick={onOpenContacts}
            className={itemClass(false)}
          >
            <UserPlus className="h-[19px] w-[19px]" strokeWidth={1.9} aria-hidden="true" />
          </button>

          <button
            type="button"
            aria-label="Private notes"
            aria-current={!guideActive && notesActive ? "page" : undefined}
            onClick={() => {
              setActiveChat(privateNotesId ?? "private-notes");
              setGuideActive(false);
              if (pathname?.startsWith("/settings")) {
                router.push("/chats");
              }
            }}
            className={itemClass(!guideActive && notesActive)}
          >
            {!guideActive && notesActive && !isLight && (
              <span className="absolute -left-2 h-5 w-1 rounded-r-full bg-[#10B981]" />
            )}
            <FileText className="h-[19px] w-[19px]" strokeWidth={1.9} aria-hidden="true" />
          </button>

          <button
            type="button"
            aria-label="Guide"
            aria-current={!settingsActive && guideActive ? "page" : undefined}
            onClick={() => {
              if (onOpenGuide) {
                onOpenGuide();
                return;
              }
              setGuideActive(true);
            }}
            className={itemClass(!settingsActive && guideActive)}
          >
            {!settingsActive && guideActive && !isLight && (
              <span className="absolute -left-2 h-5 w-1 rounded-r-full bg-[#10B981]" />
            )}
            <BookOpen className="h-[19px] w-[19px]" strokeWidth={1.9} aria-hidden="true" />
          </button>
        </nav>
      </div>

      <div className="relative flex w-full flex-col items-center gap-2 px-2">
        <div className="mb-1 h-[1px] w-6 bg-white/[0.08]" />

        <button
          type="button"
          aria-label={isLight ? "Switch to dark theme" : "Switch to light theme"}
          title={isLight ? "Switch to dark theme" : "Switch to light theme"}
          onClick={toggleTheme}
          className={itemClass(false)}
        >
          {isLight ? (
            <Moon className="h-[19px] w-[19px]" strokeWidth={1.9} aria-hidden="true" />
          ) : (
            <Sun className="h-[19px] w-[19px]" strokeWidth={1.9} aria-hidden="true" />
          )}
        </button>

        <button
          type="button"
          aria-label="Settings"
          aria-current={settingsActive ? "page" : undefined}
          onClick={handleSettingsClick}
          className={itemClass(settingsActive)}
        >
          {settingsActive && !isLight && (
            <span className="absolute -left-2 h-5 w-1 rounded-r-full bg-[#10B981]" />
          )}
          <Settings className="h-[19px] w-[19px]" strokeWidth={1.9} aria-hidden="true" />
        </button>

        <button
          type="button"
          aria-label="Account settings"
          title="Account settings"
          onClick={handleAccountClick}
          className={`relative flex h-10 w-10 items-center justify-center border border-white/[0.08] bg-[#121824] text-[13px] font-semibold text-[#F3F4F6] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]/60 ${
            isLight
              ? "rounded-[10px] bg-white/[0.08] hover:border-[#0F766E]"
              : "rounded-full hover:border-[#10B981]"
          }`}
        >
          {avatarInitial}
          <span
            className={`absolute bottom-1 right-1 h-2 w-2 rounded-full ring-2 ${
              isLight ? "bg-[#0F766E] ring-[#161B22]" : "bg-[#10B981] ring-[#080C14]"
            }`}
          />
        </button>
      </div>
    </aside>
  );
}
