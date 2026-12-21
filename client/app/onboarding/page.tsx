"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useChatStore, type ChatState } from "../../store/useChatStore";
import { useSessionStore } from "../../store/useSessionStore";

const ALIAS_STORAGE_KEY = "uqzera.onboarding.alias";

export default function OnboardingPage() {
  const router = useRouter();
  const mountRef = useRef(false);
  const [alias, setAlias] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const updateChat = useChatStore((s: ChatState) => s.updateChat);
  const chats = useChatStore((s: ChatState) => s.chats);

  useEffect(() => {
    mountRef.current = true;
    return () => {
      mountRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!mountRef.current) return;

    // Check if alias already exists
    const savedAlias = localStorage.getItem(ALIAS_STORAGE_KEY);
    if (savedAlias) {
      setAlias(savedAlias);
    }
  }, []);

  const handleContinue = async () => {
    if (!alias.trim()) {
      setError("Please enter your name.");
      return;
    }

    const trimmedAlias = alias.trim();
    if (trimmedAlias.length < 1 || trimmedAlias.length > 40) {
      setError("Name must be 1-40 characters.");
      return;
    }

    setLoading(true);
    setError(null);

    try {
      // Update profile in "Private Notes" chat
      const notesChat = chats.find((c) => c.alias === "Private Notes");
      if (notesChat) {
        await updateChat(notesChat.id, { alias: trimmedAlias });
      }

      if (!mountRef.current) return;

      localStorage.setItem(ALIAS_STORAGE_KEY, trimmedAlias);
      useSessionStore.getState().setCurrentUserAlias(trimmedAlias);
      router.replace("/chats");
    } catch (saveError) {
      if (!mountRef.current) return;

      setError(saveError instanceof Error ? saveError.message : "Could not save your profile.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="flex min-h-screen w-full items-center justify-center bg-[#080C14] px-4 py-8">
      <div className="w-full max-w-lg">
        <div className="mb-8 text-center">
          <Image
            src="/keyhole-512.png"
            alt="UQZERA"
            width={64}
            height={64}
            priority
            className="mx-auto mb-4 h-16 w-16"
          />
          <h1 className="font-sans text-2xl font-semibold text-[#F3F4F6]">
            Welcome to UQZERA
          </h1>
          <p className="mt-2 text-sm text-[#9CA3AF]">
            Enter your alias to get started
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleContinue();
          }}
        >
          <div className="rounded-2xl border border-white/[0.08] bg-[#121824] p-6">
            <label
              htmlFor="onboarding-alias"
              className="mb-2 block text-sm font-medium text-[#D1D5DB]"
            >
              Alias
            </label>
            <input
              id="onboarding-alias"
              type="text"
              value={alias}
              onChange={(e) => setAlias(e.target.value)}
              placeholder="Enter your name"
              className="w-full rounded-xl border border-white/[0.08] bg-[#0A0D14] px-4 py-3 text-base text-[#F3F4F6] placeholder-[#6B7280] outline-none transition focus:border-[#10B981] focus:ring-2 focus:ring-[#10B981]/20"
              maxLength={40}
            />
            {error && (
              <p role="alert" className="mt-2 text-xs text-red-400">
                {error}
              </p>
            )}
            <p className="mt-3 text-xs text-[#9CA3AF]">
              Your alias is how others will see you. It&apos;s always private.
            </p>
          </div>

          <div className="mt-6 flex justify-end">
            <button
              type="submit"
              disabled={loading}
              className="rounded-xl bg-[#10B981] px-6 py-3 text-sm font-semibold text-[#080C14] transition hover:bg-[#34D399] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {loading ? "Saving..." : "Continue"}
            </button>
          </div>
        </form>
      </div>
    </main>
  );
}