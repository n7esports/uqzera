"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import dynamic from "next/dynamic";
import AppShell from "../../components/shell/AppShell";
import { ChatView } from "../../components/ChatView";
import { startChatServices, stopChatServices, useChatStore } from "../../store/useChatStore";
import EmptyState from "../../components/EmptyState";
import type { AddPersonMode } from "../../components/contacts/AddPersonWorkspace";
import type { SettingsSection } from "../../components/SettingsView";

const LazyAddPersonWorkspace = dynamic(
  () => import("../../components/contacts/AddPersonWorkspace"),
  { ssr: false },
);

const LazyGuideConversation = dynamic(
  () => import("../../components/chatList/GuideConversation"),
  { ssr: false },
);

const LazySettingsSidebar = dynamic(
  () =>
    import("../../components/settings/SettingsSidebar").then(
      (mod) => mod.SettingsSidebar,
    ),
  { ssr: false },
);

const LazySettingsView = dynamic(
  () =>
    import("../../components/SettingsView").then((mod) => mod.SettingsView),
  { ssr: false },
);

type MobileView = "list" | "chat";
type WorkspaceMode = "chat" | "add-person" | "settings";

export default function ChatsPageClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const activeChatId = useChatStore((state) => state.activeChatId);
  const guideActive = useChatStore((state) => state.guideActive);
  const setGuideActive = useChatStore((state) => state.setGuideActive);
  const setActiveChat = useChatStore((state) => state.setActiveChat);

  const [mobileView, setMobileView] = useState<MobileView>("list");
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>("chat");
  const [addPersonMode, setAddPersonMode] = useState<AddPersonMode>("empty");
  const [settingsSection, setSettingsSection] = useState<SettingsSection | null>(null);
  const [verifyKeyContact, setVerifyKeyContact] = useState<{ pubKey: string; alias: string } | null>(null);

  const openAddPerson = useCallback(
    (mode: AddPersonMode = "empty", verifyContact?: { pubKey: string; alias: string } | null) => {
      setGuideActive(false);
      setVerifyKeyContact(verifyContact ?? null);
      setAddPersonMode(mode);
      setWorkspaceMode("add-person");
      setMobileView("chat");
    },
    [setGuideActive],
  );

  const openSettings = useCallback(() => {
    router.push("/settings");
  }, [router]);

  const openGuide = useCallback(() => {
    setWorkspaceMode("chat");
    setGuideActive(true);
    setMobileView("chat");
  }, [setGuideActive]);

  const openChat = useCallback(() => {
    setWorkspaceMode("chat");
    setGuideActive(false);
    setMobileView("chat");
  }, [setGuideActive]);

  const openChatsList = useCallback(() => {
    setWorkspaceMode("chat");
    setGuideActive(false);
    setMobileView("list");
  }, [setGuideActive]);

  const handleOpenVerifyKey = useCallback(() => {
    const state = useChatStore.getState();
    const chat = state.chats.find((c) => c.id === state.activeChatId);
    if (chat) {
      openAddPerson("verify", { pubKey: chat.recipientPubKey, alias: chat.alias });
    }
  }, [openAddPerson]);

  const handleJumpToChat = useCallback(
    (chatId: string) => {
      setActiveChat(chatId);
      setGuideActive(false);
      setWorkspaceMode("chat");
      setMobileView("chat");
    },
    [setActiveChat, setGuideActive],
  );

  useEffect(() => {
    void startChatServices();
    return () => {
      stopChatServices();
    };
  }, []);

  useEffect(() => {
    const view = searchParams?.get("view");
    if (!view) return;
    if (view === "add-person") {
      openAddPerson("empty");
      router.replace("/chats");
    } else if (view === "guide") {
      openGuide();
      router.replace("/chats");
    } else if (view === "settings") {
      router.replace("/settings");
    }
  }, [searchParams, openAddPerson, openGuide, router]);

  const renderMainWorkspace = () => {
    if (workspaceMode === "settings") {
      return (
        <div className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-[var(--canvas)] md:flex-row">
          <LazySettingsSidebar active={settingsSection} onSelect={setSettingsSection} />
          <div className="min-h-0 flex-1 overflow-hidden bg-[var(--canvas)]">
            <LazySettingsView
              section={settingsSection}
              onSelectSection={setSettingsSection}
              onBack={() => setSettingsSection(null)}
              onClose={() => {
                setWorkspaceMode("chat");
                setMobileView("list");
              }}
            />
          </div>
        </div>
      );
    }

    if (workspaceMode === "add-person") {
      return (
        <LazyAddPersonWorkspace
          key={`${addPersonMode}:${verifyKeyContact?.pubKey ?? ""}`}
          initialMode={addPersonMode}
          initialVerifyPubKey={verifyKeyContact?.pubKey}
          initialVerifyAlias={verifyKeyContact?.alias}
          onClose={() => {
            setWorkspaceMode("chat");
            setVerifyKeyContact(null);
            setMobileView("list");
          }}
          onJumpToChat={handleJumpToChat}
        />
      );
    }

    if (guideActive) {
      return (
        <LazyGuideConversation
          onBack={() => setMobileView("list")}
        />
      );
    }

    if (activeChatId) {
      return (
        <ChatView
          chatId={activeChatId}
          onBack={() => setMobileView("list")}
          onOpenGuide={openGuide}
          _onAddContact={() => openAddPerson("empty")}
          onOpenVerifyKey={handleOpenVerifyKey}
        />
      );
    }

    return (
      <EmptyState
        onNewChat={() => openAddPerson("empty")}
        onSettings={openSettings}
        onContacts={() => openAddPerson("empty")}
        onGuide={openGuide}
      />
    );
  };

  return (
    <div className="flex h-full min-h-0 w-full overflow-hidden bg-[var(--canvas)]">
      <div
        className={`${
          mobileView === "list" ? "flex w-full" : "hidden"
        } h-full min-h-0 md:flex md:w-auto`}
      >
        <AppShell
          onOpenIdentity={() => router.push("/settings?section=account")}
          onOpenChat={openChat}
          onOpenChats={openChatsList}
          onOpenGuide={openGuide}
          onOpenSettings={openSettings}
          guideActive={guideActive}
          onAddContactRequest={() => openAddPerson("empty")}
          contactsActive={workspaceMode === "add-person"}
        />
      </div>

      <main
        className={`${
          mobileView === "chat" ? "flex" : "hidden"
        } min-h-0 min-w-0 flex-1 md:flex`}
      >
        {renderMainWorkspace()}
      </main>
    </div>
  );
}