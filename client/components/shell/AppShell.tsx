"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Sun, Moon } from "lucide-react";
import { useChatStore, type ChatState } from "../../store/useChatStore";
import { getInitials, useProfileStore } from "../../store/useProfileStore";
import { useTheme } from "../providers/ThemeProvider";
import AcceptContactModal from "../modals/AcceptContactModal";
import ChatList from "../chatList/ChatList";
import NotesSidebar from "../chatList/NotesSidebar";
import IconRail from "./IconRail";
import MobileBottomBar from "./MobileBottomBar";
import { UqzeraWordmark } from "./UqzeraLogo";

export default function AppShell({
  onOpenIdentity,
  onOpenChat,
  onOpenChats,
  onOpenGuide,
  onOpenSettings,
  guideActive = false,
  onAddContactRequest,
  contactsActive = false,
}: {
  onOpenIdentity?: () => void;
  onOpenChat?: () => void;
  onOpenChats?: () => void;
  onOpenGuide?: () => void;
  onOpenSettings?: () => void;
  guideActive?: boolean;
  onAddContactRequest?: () => void;
  contactsActive?: boolean;
}) {
  const router = useRouter();
  const [acceptRequest, setAcceptRequest] = useState<{ senderKey: string; packet: unknown } | null>(null);
  const { theme, toggleTheme } = useTheme();
  const pendingRequests = useChatStore((s: ChatState) => s.pendingRequests);
  const activeChatId = useChatStore((s: ChatState) => s.activeChatId);
  const chats = useChatStore((s: ChatState) => s.chats);
  const setActiveChat = useChatStore((s: ChatState) => s.setActiveChat);
  const setGuideActive = useChatStore((s: ChatState) => s.setGuideActive);
  const dismissPendingRequest = useChatStore((s: ChatState) => s.dismissPendingRequest);
  const displayName = useProfileStore((s) => s.displayName);
  const avatarDataUrl = useProfileStore((s) => s.avatarDataUrl);

  const notesId = chats.find((chat) => chat.alias === "Private Notes")?.id ?? "private-notes";
  const notesActive = activeChatId === notesId || activeChatId === "private-notes";
  const avatarInitials = getInitials(displayName);

  return (
    <div className="flex h-[var(--app-height,100dvh)] md:h-full min-h-0 w-full flex-col overflow-hidden overflow-x-hidden bg-[var(--canvas)] md:w-auto md:flex-row">
      <IconRail
        onOpenChats={onOpenChats}
        onOpenContacts={onAddContactRequest}
        onOpenGuide={onOpenGuide}
        onOpenSettings={onOpenSettings}
        onOpenAccount={() => router.push("/settings?section=account")}
        onOpenIdentity={onOpenIdentity}
        addPersonActive={contactsActive}
        className="hidden w-16 shrink-0 md:flex"
      />
      <aside
        aria-label="Chats sidebar"
        className="flex min-h-0 w-full flex-1 flex-col overflow-hidden bg-[var(--sidebar)] md:h-full md:w-80 md:flex-none md:shrink-0 md:border-r md:border-[var(--border)]"
      >
        <div
          key={notesActive ? "notes-sidebar" : "chats-sidebar"}
          className="flex min-h-0 flex-1 flex-col uqz-fade-slide-in"
        >
          {!notesActive ? (
            <>
              <div className="shrink-0 px-4 pt-3 pb-2 md:pt-4 md:pb-3">
                <div className="flex h-12 items-center justify-between gap-2">
                  <UqzeraWordmark />
                  <div className="flex items-center gap-1.5 md:hidden">
                    <button
                      type="button"
                      onClick={toggleTheme}
                      aria-label={theme === "light" ? "Switch to dark theme" : "Switch to light theme"}
                      className="flex h-11 w-11 min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--text-secondary)] transition-colors hover:bg-[var(--hover)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/60"
                    >
                      {theme === "light" ? (
                        <Moon className="h-[18px] w-[18px]" strokeWidth={1.9} aria-hidden="true" />
                      ) : (
                        <Sun className="h-[18px] w-[18px]" strokeWidth={1.9} aria-hidden="true" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => router.push("/settings?section=account")}
                      aria-label="Account settings"
                      className="relative flex h-11 w-11 min-h-[44px] min-w-[44px] items-center justify-center overflow-hidden rounded-full border border-[var(--border-strong)] bg-[var(--surface)] text-[12px] font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/60"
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
                      <span className="absolute bottom-1 right-1 h-2 w-2 rounded-full bg-[var(--accent)] ring-2 ring-[var(--sidebar)]" />
                    </button>
                  </div>
                </div>
              </div>

              {pendingRequests.length > 0 && (
                <div className="shrink-0 px-4 pb-2">
                  {pendingRequests.map((req) => (
                    <div
                      key={req.senderEncryptionPubKey}
                      className="mb-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3 shadow-[var(--shadow-card)] uqz-menu-pop"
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
                          className="rounded-md bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-[var(--on-accent)] transition-colors hover:bg-[var(--accent-hover)]"
                        >
                          Accept
                        </button>
                        <button
                          type="button"
                          onClick={() => dismissPendingRequest(req.senderEncryptionPubKey)}
                          className="rounded-md border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-1.5 text-xs text-[var(--text-secondary)] transition-colors hover:bg-[var(--hover)] hover:text-[var(--text-primary)]"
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
          ) : (
            <NotesSidebar />
          )}
        </div>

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
          onOpenChats?.();
        }}
        onAddContact={onAddContactRequest}
        onOpenGuide={onOpenGuide}
        onOpenSettings={onOpenSettings}
        addPersonActive={contactsActive}
        guideActive={guideActive}
      />
    </div>
  );
}
