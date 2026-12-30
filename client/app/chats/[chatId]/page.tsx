"use client";

import { useEffect } from "react";
import { useParams, useRouter } from "next/navigation";
import { ChatView } from "../../../components/ChatView";
import { startChatServices, useChatStore } from "../../../store/useChatStore";

export default function ChatRoute() {
  const router = useRouter();
  const params = useParams<{ chatId: string }>();
  const chatId = Array.isArray(params?.chatId) ? params.chatId[0] : (params?.chatId ?? "");
  const setActiveChat = useChatStore((state) => state.setActiveChat);

  useEffect(() => {
    startChatServices();
  }, []);

  useEffect(() => {
    if (chatId) setActiveChat(chatId);
  }, [chatId, setActiveChat]);

  return <ChatView chatId={chatId} onBack={() => router.push("/chats")} />;
}
