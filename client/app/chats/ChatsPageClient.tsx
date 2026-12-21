"use client";

import { useEffect, useState } from "react";
import AppShell from "../../components/shell/AppShell";
import { ChatView } from "../../components/ChatView";
import GuideConversation from "../../components/chatList/GuideConversation";
import {
  DeferredAddContactModal,
  DeferredMyIdentityModal,
  DeferredVerifyKeyModal,
} from "../../components/chat/DeferredChatPanels";
import { startChatServices, stopChatServices, useChatStore } from "../../store/useChatStore";
import EmptyState from "../../components/EmptyState";
import { SettingsSidebar } from "../../components/settings/SettingsSidebar";
import { SettingsView, type SettingsSection } from "../../components/SettingsView";

type MobileView = "list" | "chat";

export default function ChatsPageClient() {
  const activeChatId = useChatStore((state) => state.activeChatId);
  const guideActive = useChatStore((state) => state.guideActive);
  const setGuideActive = useChatStore((state) => state.setGuideActive);
  const [mobileView, setMobileView] = useState<MobileView>("list");
  const [addContactOpen, setAddContactOpen] = useState(false);
  const [identityOpen, setIdentityOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<SettingsSection>("linked-devices");
  const [verifyKeyOpen, setVerifyKeyOpen] = useState(false);
  const [verifyKeyContact, setVerifyKeyContact] = useState<{ pubKey: string; alias: string } | null>(null);

  const handleOpenVerifyKey = (pubKey: string, alias: string) => {
    setVerifyKeyContact({ pubKey, alias });
    setVerifyKeyOpen(true);
  };

  useEffect(() => {
    void startChatServices();
    return () => {
      stopChatServices();
    };
  }, []);

  return (
    <div className="flex h-full min-h-0 w-full overflow-hidden bg-[#080C14]">
      <div className="hidden h-full min-h-0 md:flex">
        <AppShell
          onOpenIdentity={() => setIdentityOpen(true)}
          onOpenChat={() => setGuideActive(false)}
          onOpenGuide={() => setGuideActive(true)}
          onOpenSettings={() => setSettingsOpen(true)}
          guideActive={guideActive}
          onAddContactRequest={() => setAddContactOpen(true)}
          contactsActive={addContactOpen}
        />
      </div>

      <div className="flex min-h-0 w-full flex-col md:hidden">
        {mobileView === "list" ? (
          <div className="min-h-0 flex-1">
            <AppShell
              onOpenIdentity={() => setIdentityOpen(true)}
              onOpenChat={() => {
                setGuideActive(false);
                setMobileView("chat");
              }}
              onOpenGuide={() => {
                setGuideActive(true);
                setMobileView("chat");
              }}
              onOpenSettings={() => setSettingsOpen(true)}
              guideActive={guideActive}
              onAddContactRequest={() => setAddContactOpen(true)}
              contactsActive={addContactOpen}
            />
          </div>
        ) : (
          <div className="min-h-0 flex-1">
            {guideActive ? (
              <GuideConversation onBack={() => setMobileView("list")} />
            ) : (
              <ChatView
                chatId={activeChatId}
                onBack={() => setMobileView("list")}
                onOpenGuide={() => setGuideActive(true)}
                _onAddContact={() => setAddContactOpen(true)}
                onOpenVerifyKey={() => verifyKeyContact && handleOpenVerifyKey(verifyKeyContact.pubKey, verifyKeyContact.alias)}
              />
            )}
          </div>
        )}
      </div>

      <main className="hidden min-h-0 min-w-0 flex-1 md:flex">
        {guideActive ? (
          <GuideConversation />
        ) : activeChatId ? (
          <ChatView
            chatId={activeChatId}
            onOpenGuide={() => setGuideActive(true)}
            _onAddContact={() => setAddContactOpen(true)}
            onOpenVerifyKey={() => {
              const chat = useChatStore.getState().chats.find((c) => c.id === activeChatId);
              if (chat) handleOpenVerifyKey(chat.recipientPubKey, chat.alias);
            }}
          />
        ) : (
          <EmptyState
            onNewChat={() => setAddContactOpen(true)}
            onSettings={() => setSettingsOpen(true)}
            onContacts={() => setAddContactOpen(true)}
            onGuide={() => setGuideActive(true)}
          />
        )}
      </main>

      {settingsOpen && (
        <>
          <div className="fixed inset-0 z-40 bg-black/80" onClick={() => setSettingsOpen(false)} />
          <div className="fixed inset-0 z-50 flex items-center justify-center p-3 md:p-4">
            <div className="flex h-[88vh] md:h-[80vh] min-h-0 w-full max-w-5xl flex-col md:flex-row overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0A0D14] shadow-2xl">
              <SettingsSidebar active={settingsSection} onSelect={setSettingsSection} />
              <main className="min-h-0 flex-1 overflow-hidden bg-[#0A0D14]">
                <SettingsView section={settingsSection} onClose={() => setSettingsOpen(false)} />
              </main>
            </div>
          </div>
        </>
      )}
      <DeferredMyIdentityModal open={identityOpen} onClose={() => setIdentityOpen(false)} />
      <DeferredAddContactModal isOpen={addContactOpen} onClose={() => setAddContactOpen(false)} />
      <DeferredVerifyKeyModal
        isOpen={verifyKeyOpen}
        onClose={() => {
          setVerifyKeyOpen(false);
          setVerifyKeyContact(null);
        }}
        contactPubKey={verifyKeyContact?.pubKey}
        contactAlias={verifyKeyContact?.alias}
      />
    </div>
  );
}