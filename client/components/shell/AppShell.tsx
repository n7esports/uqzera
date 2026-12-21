"use client";

import { useState } from "react";
import { Sun, Moon } from "lucide-react";
import { useChatStore, type ChatState } from "../../store/useChatStore";
import { useSettingsStore } from "../../store/useSettingsStore";
import { useTheme } from "../providers/ThemeProvider";
import AcceptContactModal from "../modals/AcceptContactModal";
import ChatList from "../chatList/ChatList";
import NotesSidebar from "../chatList/NotesSidebar";
import IconRail from "./IconRail";
import MobileBottomBar from "./MobileBottomBar";

const UqzeraWordmark = ({ isLight = false, onDarkSidebar = false }) => (
  <div
    className={`flex items-center select-none tracking-[0.14em] font-bold text-[15px] ${
      isLight && !onDarkSidebar ? "text-[#111827]" : "text-[#F3F4F6]"
    }`}
  >
    <span>UQ</span>
    <span className={isLight ? (onDarkSidebar ? "text-[#2DD4BF]" : "text-[#0F766E]") : "text-[#10B981]"}>Z</span>
    <span>ERA</span>
  </div>
);

export default function AppShell({
  onOpenIdentity,
  onOpenChat,
  onOpenGuide,
  onOpenSettings,
  guideActive = false,
  onAddContactRequest,
  contactsActive: _contactsActive = false,
}: {
  onOpenIdentity?: () => void;
  onOpenChat?: () => void;
  onOpenGuide?: () => void;
  onOpenSettings?: () => void;
  guideActive?: boolean;
  onAddContactRequest?: () => void;
  contactsActive?: boolean;
}) {
  const [acceptRequest, setAcceptRequest] = useState<{ senderKey: string; packet: unknown } | null>(null);
  const { theme, toggleTheme } = useTheme();
  const isLight = theme === "light";
  const pendingRequests = useChatStore((s: ChatState) => s.pendingRequests);
  const activeChatId = useChatStore((s: ChatState) => s.activeChatId);
  const chats = useChatStore((s: ChatState) => s.chats);
  const setActiveChat = useChatStore((s: ChatState) => s.setActiveChat);
  const setGuideActive = useChatStore((s: ChatState) => s.setGuideActive);
  const dismissPendingRequest = useChatStore((s: ChatState) => s.dismissPendingRequest);
  const username = useSettingsStore((s) => s.username);

  const notesId = chats.find((chat) => chat.alias === "Private Notes")?.id ?? "private-notes";
  const notesActive = activeChatId === notesId || activeChatId === "private-notes";
  const avatarInitial = (username?.trim()[0] || "U").toUpperCase();

  return (
    <div className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-[var(--rail)] md:w-auto md:flex-row">
      <IconRail
        onOpenContacts={onAddContactRequest}
        onOpenGuide={onOpenGuide}
        onOpenSettings={onOpenSettings}
        onOpenIdentity={onOpenIdentity}
        className="hidden md:flex w-16 shrink-0"
      />
      <aside
        aria-label="Chats sidebar"
        className="flex min-h-0 w-full flex-1 flex-col overflow-hidden bg-[var(--sidebar)] md:h-full md:w-80 md:flex-none md:shrink-0 md:border-r md:border-[var(--border)]"
      >
        {!notesActive && (
          <>
            <div className="shrink-0 px-4 pt-3 pb-2 md:pt-4 md:pb-3">
              <div className="flex h-12 items-center justify-between gap-2">
                <UqzeraWordmark isLight={isLight} onDarkSidebar={false} />
                <div className="flex items-center gap-1.5 md:hidden">
                  <button
                    type="button"
                    onClick={toggleTheme}
                    aria-label={isLight ? "Switch to dark theme" : "Switch to light theme"}
                    className="flex h-11 w-11 min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[var(--border)] bg-[var(--elevated)] text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]/60"
                  >
                    {isLight ? (
                      <Moon className="h-[18px] w-[18px]" strokeWidth={1.9} aria-hidden="true" />
                    ) : (
                      <Sun className="h-[18px] w-[18px]" strokeWidth={1.9} aria-hidden="true" />
                    )}
                  </button>
                  {onOpenIdentity && (
                    <button
                      type="button"
                      onClick={onOpenIdentity}
                      aria-label="Account settings"
                      className="relative flex h-11 w-11 min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[var(--border)] bg-[var(--elevated)] text-[13px] font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]/60"
                    >
                      {avatarInitial}
                      <span
                        className={`absolute bottom-1.5 right-1.5 h-2 w-2 rounded-full ring-2 ${
                          isLight ? "bg-[#0F766E] ring-white" : "bg-[#10B981] ring-[#0A0D14]"
                        }`}
                      />
                    </button>
                  )}
                </div>
              </div>
            </div>

            {pendingRequests.length > 0 && (
              <div className="shrink-0 px-4 pb-2">
                {pendingRequests.map((req) => (
                  <div
                    key={req.senderEncryptionPubKey}
                    className="mb-2 rounded-lg border border-[var(--border)] bg-[var(--elevated)] p-3"
                  >
                    <p className="font-mono text-xs text-[var(--text-primary)]">
                      New chat request from {req.senderEncryptionPubKey.substring(0, 8)}...
                    </p>
                    <div className="mt-2 flex gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setAcceptRequest({
                            senderKey: req.senderEncryptionPubKey,
                            packet: req.packet,
                          })
                        }
                        className="rounded-md bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[var(--accent-hover)]"
                      >
                        Accept
                      </button>
                      <button
                        type="button"
                        onClick={() => dismissPendingRequest(req.senderEncryptionPubKey)}
                        className="rounded-md border border-[var(--border)] px-3 py-1.5 text-xs text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
                      >
                        Dismiss
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <ChatList
              guideActive={guideActive}
              onOpenChat={onOpenChat}
              onOpenGuide={onOpenGuide}
            />
          </>
        )}
        {notesActive && <NotesSidebar />}

        <div className="mx-4 hidden border-t border-[var(--border)] md:block" />

        <AcceptContactModal
          open={!!acceptRequest}
          senderEncryptionPubKey={acceptRequest?.senderKey || ""}
          packet={acceptRequest?.packet || null}
          onClose={() => setAcceptRequest(null)}
        />
      </aside>

      <MobileBottomBar
        onChatsClick={() => {
          setActiveChat(null);
          setGuideActive(false);
        }}
        onNotesClick={() => {
          setGuideActive(false);
          setActiveChat(notesId);
        }}
        onAddContact={onAddContactRequest}
        onOpenGuide={onOpenGuide}
        onOpenSettings={onOpenSettings}
        guideActive={guideActive}
      />
    </div>
  );
}
