"use client";

import { memo, useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import dynamic from "next/dynamic";
import AppShell from "../../components/shell/AppShell";
import MobileBottomBar from "../../components/shell/MobileBottomBar";
import { navigateWithLoader } from "../../components/shell/NavigationTransitionProvider";
import { ChatView } from "../../components/ChatView";
import { startChatServices, useChatStore } from "../../store/useChatStore";
import { useVaultStore } from "../../store/useVaultStore";
import EmptyState from "../../components/EmptyState";
import type { AddPersonMode } from "../../components/contacts/AddPersonWorkspace";
import type { SettingsSection } from "../../components/SettingsView";

const PREFETCH_ROUTES = ["/chats", "/notes", "/settings"] as const;

function AddPersonSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading contacts workspace"
      className="flex h-full min-h-0 w-full flex-col gap-5 overflow-hidden bg-[var(--canvas)] p-6"
    >
      <div className="flex items-center justify-between border-b border-[var(--border)] pb-4">
        <div className="h-6 w-44 animate-pulse rounded-md bg-[var(--surface)]" />
        <div className="h-9 w-9 animate-pulse rounded-lg bg-[var(--surface)]" />
      </div>
      <div className="grid max-w-2xl grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="h-24 animate-pulse rounded-xl border border-[var(--border)] bg-[var(--surface)]" />
        <div className="h-24 animate-pulse rounded-xl border border-[var(--border)] bg-[var(--surface)]" />
      </div>
      <div className="h-48 max-w-2xl animate-pulse rounded-xl border border-[var(--border)] bg-[var(--surface)]" />
    </div>
  );
}

function GuideSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading guide"
      className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-[var(--canvas)]"
    >
      <div className="flex h-16 shrink-0 items-center gap-3 border-b border-[var(--border)] bg-[var(--surface)] px-5">
        <div className="h-9 w-9 animate-pulse rounded-full bg-[var(--surface-subtle)]" />
        <div className="flex flex-col gap-1.5">
          <div className="h-4 w-32 animate-pulse rounded bg-[var(--surface-subtle)]" />
          <div className="h-3 w-48 animate-pulse rounded bg-[var(--surface-subtle)]" />
        </div>
      </div>
      <div className="flex flex-1 flex-col gap-4 p-6">
        <div className="h-20 w-3/4 max-w-lg animate-pulse rounded-2xl border border-[var(--border)] bg-[var(--surface)]" />
        <div className="h-28 w-4/5 max-w-xl animate-pulse rounded-2xl border border-[var(--border)] bg-[var(--surface)]" />
      </div>
    </div>
  );
}

function SettingsSidebarSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading settings navigation"
      className="flex h-full min-h-0 w-full shrink-0 flex-col gap-2.5 bg-[var(--sidebar)] p-4 md:w-80 md:border-r md:border-[var(--border)]"
    >
      <div className="mb-2 h-7 w-28 animate-pulse rounded-md bg-[var(--surface)]" />
      <div className="h-12 w-full animate-pulse rounded-xl bg-[var(--surface)]" />
      <div className="h-12 w-full animate-pulse rounded-xl bg-[var(--surface)]" />
      <div className="h-12 w-full animate-pulse rounded-xl bg-[var(--surface)]" />
      <div className="h-12 w-full animate-pulse rounded-xl bg-[var(--surface)]" />
    </div>
  );
}

function SettingsViewSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading settings panel"
      className="flex h-full min-h-0 w-full flex-1 flex-col gap-4 bg-[var(--canvas)] p-6"
    >
      <div className="h-7 w-40 animate-pulse rounded-md bg-[var(--surface)]" />
      <div className="h-28 max-w-2xl animate-pulse rounded-xl border border-[var(--border)] bg-[var(--surface)]" />
      <div className="h-36 max-w-2xl animate-pulse rounded-xl border border-[var(--border)] bg-[var(--surface)]" />
    </div>
  );
}

const LazyAddPersonWorkspace = dynamic(
  () => import("../../components/contacts/AddPersonWorkspace"),
  { ssr: false, loading: () => <AddPersonSkeleton /> },
);

const LazyGuideConversation = dynamic(
  () => import("../../components/chatList/GuideConversation"),
  { ssr: false, loading: () => <GuideSkeleton /> },
);

const LazySettingsSidebar = dynamic(
  () =>
    import("../../components/settings/SettingsSidebar").then(
      (mod) => mod.SettingsSidebar,
    ),
  { ssr: false, loading: () => <SettingsSidebarSkeleton /> },
);

const LazySettingsView = dynamic(
  () =>
    import("../../components/SettingsView").then((mod) => mod.SettingsView),
  { ssr: false, loading: () => <SettingsViewSkeleton /> },
);

const MemoAppShell = memo(AppShell);
const MemoChatView = memo(ChatView);
const MemoEmptyState = memo(EmptyState);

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
    (mode: AddPersonMode = "add", verifyContact?: { pubKey: string; alias: string } | null) => {
      setGuideActive(false);
      setVerifyKeyContact(verifyContact ?? null);
      setAddPersonMode(mode);
      setWorkspaceMode("add-person");
      setMobileView("chat");
    },
    [setGuideActive],
  );

  const openEmptyAddPerson = useCallback(() => {
    openAddPerson("add");
  }, [openAddPerson]);

  const openIdentity = useCallback(() => {
    navigateWithLoader("/settings?section=account");
  }, []);

  const openSettings = useCallback(() => {
    navigateWithLoader("/settings");
  }, []);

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

  const handleBackToList = useCallback(() => {
    setMobileView("list");
  }, []);

  const handleSettingsBack = useCallback(() => {
    setSettingsSection(null);
  }, []);

  const handleCloseSettings = useCallback(() => {
    setWorkspaceMode("chat");
    setMobileView("list");
  }, []);

  const handleCloseAddPerson = useCallback(() => {
    setWorkspaceMode("chat");
    setVerifyKeyContact(null);
    setMobileView("list");
  }, []);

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
    if (!useVaultStore.getState().isReady) return;
    void startChatServices();
  }, []);

  useEffect(() => {
    const prefetchRoutes = () => {
      for (const route of PREFETCH_ROUTES) {
        router.prefetch(route);
      }
    };
    if (typeof window !== "undefined" && typeof window.requestIdleCallback === "function") {
      const idleId = window.requestIdleCallback(prefetchRoutes, { timeout: 1500 });
      return () => window.cancelIdleCallback(idleId);
    }
    const timer = setTimeout(prefetchRoutes, 300);
    return () => clearTimeout(timer);
  }, [router]);

  useEffect(() => {
    const view = searchParams?.get("view");
    if (!view) return;
    if (view === "add-person") {
      openAddPerson("empty");
      router.replace("/chats");
    } else if (view === "myid") {
      openAddPerson("myid");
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
              onBack={handleSettingsBack}
              onClose={handleCloseSettings}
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
          onClose={handleCloseAddPerson}
          onJumpToChat={handleJumpToChat}
        />
      );
    }

    if (guideActive) {
      return <LazyGuideConversation onBack={handleBackToList} />;
    }

    if (activeChatId) {
      return (
        <MemoChatView
          chatId={activeChatId}
          onBack={handleBackToList}
          onOpenGuide={openGuide}
          _onAddContact={openEmptyAddPerson}
          onOpenVerifyKey={handleOpenVerifyKey}
        />
      );
    }

    return (
      <MemoEmptyState
        onNewChat={openEmptyAddPerson}
        onSettings={openSettings}
        onContacts={openEmptyAddPerson}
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
        <MemoAppShell
          onOpenIdentity={openIdentity}
          onOpenChat={openChat}
          onOpenChats={openChatsList}
          onOpenGuide={openGuide}
          onOpenSettings={openSettings}
          guideActive={guideActive}
          onAddContactRequest={openEmptyAddPerson}
          contactsActive={workspaceMode === "add-person"}
        />
      </div>

      <main
        className={`${
          mobileView === "chat" ? "flex" : "hidden"
        } min-h-0 min-w-0 flex-1 flex-col md:flex md:flex-row`}
      >
        <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
          {renderMainWorkspace()}
        </div>
        {(workspaceMode === "add-person" || guideActive) && (
          <MobileBottomBar
            onChatsClick={() => {
              setActiveChat(null);
              openChatsList();
            }}
            onAddContact={openEmptyAddPerson}
            onOpenGuide={openGuide}
            onOpenSettings={openSettings}
            addPersonActive={workspaceMode === "add-person"}
            guideActive={guideActive}
          />
        )}
      </main>
    </div>
  );
}