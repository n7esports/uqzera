"use client";

import { useEffect } from "react";
import { useParams, useRouter } from "next/navigation";
import { ChatView } from "../../../components/ChatView";
import { startChatServices, useChatStore } from "../../../store/useChatStore";
import { useVaultStore } from "../../../store/useVaultStore";

export default function ChatRoute() {
  const router = useRouter();
  const params = useParams<{ chatId: string }>();
  const rawChatId = Array.isArray(params?.chatId) ? params.chatId[0] : (params?.chatId ?? "");
  const chatId = rawChatId ? decodeURIComponent(rawChatId) : "";
  const setActiveChat = useChatStore((state) => state.setActiveChat);
  const isLoading = useChatStore((state) => state.isLoading);
  const hasChat = useChatStore((state) => state.chats.some((c) => c.id === chatId));
  const vaultReady = useVaultStore((state) => state.isReady);

  useEffect(() => {
    if (!vaultReady) return;
    void startChatServices().catch(() => {});
  }, [vaultReady]);

  useEffect(() => {
    if (chatId) setActiveChat(chatId);
  }, [chatId, setActiveChat]);

  if (chatId && !hasChat && isLoading) {
    return <div className="h-[100dvh] w-full bg-[var(--canvas)]" />;
  }

  return <ChatView chatId={chatId} onBack={() => router.push("/chats")} />;
}
