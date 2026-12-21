"use client";

import React from "react";
import {
  MessageCircle,
  UserPlus,
  FileText,
  Shield,
  Clock,
  Zap,
  EyeOff,
  WifiOff,
  Database,
  ArrowRight,
  Check,
} from "lucide-react";
import { useTheme } from "../providers/ThemeProvider";
import { useChatStore } from "../../store/useChatStore";

interface GuideViewProps {
  onOpenChats: () => void;
  onOpenScanQR: () => void;
  onOpenPrivateNotes: () => void;
  onArmTTL: () => void;
  onOpenVerifyKey: () => void;
  onOpenAccountSettings: () => void;
}

const SECTIONS = [
  {
    id: "getting-started",
    title: "GETTING STARTED",
    items: [
      {
        icon: MessageCircle,
        title: "Start a conversation",
        description: "Tap the Chats icon, then press \"Start chat\" to begin an E2EE session.",
        action: { label: "Open Chats", onClick: "onOpenChats" },
      },
      {
        icon: UserPlus,
        title: "Add a contact",
        description: "Scan their QR code or paste their Share ID to exchange keys.",
        action: { label: "Scan QR", onClick: "onOpenScanQR" },
      },
      {
        icon: FileText,
        title: "Create a Private Note",
        description: "Your local encrypted vault for keys, passwords, and thoughts.",
        action: { label: "Open Notes", onClick: "onOpenPrivateNotes" },
      },
    ],
  },
  {
    id: "privacy-controls",
    title: "PRIVACY CONTROLS",
    items: [
      {
        icon: Clock,
        title: "Self-destruct timer",
        description: "Set messages to auto-delete after 1 min, 5 min, or 1 hour.",
        action: { label: "Arm 1 min timer", onClick: "onArmTTL" },
      },
      {
        icon: Shield,
        title: "Verify safety fingerprint",
        description: "Compare fingerprints out-of-band to confirm identity.",
        action: { label: "Verify now", onClick: "onOpenVerifyKey" },
      },
      {
        icon: EyeOff,
        title: "Hide plaintext in notifications",
        description: "Prevent message content from appearing in system notifications.",
        action: { label: "Open Settings", onClick: "onOpenAccountSettings" },
      },
    ],
  },
  {
    id: "using-the-app",
    title: "USING THE APP",
    items: [
      {
        icon: Zap,
        title: "P2P Relay",
        description: "Messages route peer-to-peer; the relay never sees plaintext.",
      },
      {
        icon: WifiOff,
        title: "Strict P2P Mode",
        description: "Disable relay fallback for maximum privacy (may affect delivery).",
      },
      {
        icon: Database,
        title: "Zero server storage",
        description: "0 bytes of messages, notes, or keys ever touch our servers.",
      },
    ],
  },
] as const;

export default function GuideView({
  onOpenChats,
  onOpenScanQR,
  onOpenPrivateNotes,
  onArmTTL,
  onOpenVerifyKey,
  onOpenAccountSettings,
}: GuideViewProps) {
  const { theme } = useTheme();
  const guideActive = useChatStore((s) => s.guideActive);

  const isLight = theme === "light";
  const canvasBg = isLight ? "bg-white" : "bg-[#0A0D14]";
  const cardBg = isLight ? "bg-white" : "bg-[#121824]";
  const cardBorder = isLight ? "border-[#E5E7EB]" : "border-white/[0.08]";
  const textPrimary = isLight ? "text-[#111827]" : "text-[#F3F4F6]";
  const textSecondary = isLight ? "text-[#4B5563]" : "text-[#9CA3AF]";
  const textMuted = isLight ? "text-[#6B7280]" : "text-[#6B7280]";
  const accent = isLight ? "text-[#0F766E]" : "text-[#10B981]";
  const accentBg = isLight ? "bg-[#E6F4F2]" : "bg-[#10B981]/12";
  const accentBorder = isLight ? "border-[#0F766E]/25" : "border-[#10B981]/30";
  const hoverBg = isLight ? "hover:bg-[#F8F9FB]" : "hover:bg-[#161E2C] hover:border-[#10B981]/30";
  const ctaClass = isLight
    ? "bg-[#0F766E] text-white hover:bg-[#0D6560]"
    : "bg-[#10B981] text-[#080C14] hover:bg-[#34D399]";

  const actions: Record<string, () => void> = {
    onOpenChats,
    onOpenScanQR,
    onOpenPrivateNotes,
    onArmTTL,
    onOpenVerifyKey,
    onOpenAccountSettings,
  };

  if (!guideActive) return null;

  return (
    <div className={`flex h-full min-h-0 flex-1 flex-col overflow-y-auto p-6 ${canvasBg} custom-scrollbar`}>
      <div className="max-w-2xl mx-auto w-full space-y-8">
        {/* Header */}
        <div className="text-center py-4">
          <div
            className={`mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl border ${accentBorder} ${accentBg} ${accent}`}
          >
            <Shield className="h-8 w-8" strokeWidth={2} aria-hidden="true" />
          </div>
          <h1 className={`text-2xl font-bold tracking-tight ${textPrimary}`}>Welcome to UQZERA</h1>
          <p className={`mt-2 text-sm ${textSecondary}`}>
            End-to-end encrypted messaging. Zero server storage.
          </p>
        </div>

        {/* Sections */}
        {SECTIONS.map((section) => (
          <section key={section.id} className="space-y-4">
            <h2 className={`font-mono text-[11px] font-semibold uppercase tracking-[0.06em] ${textMuted}`}>
              {section.title}
            </h2>
            <div className="space-y-3">
              {section.items.map((item, idx) => (
                <div
                  key={`${section.id}-${idx}`}
                  className={`group flex items-start gap-4 p-4 rounded-xl border ${cardBorder} ${cardBg} transition-colors ${hoverBg}`}
                >
                  <div
                    className={`shrink-0 flex h-10 w-10 items-center justify-center rounded-lg border ${accentBorder} ${accentBg} ${accent}`}
                  >
                    <item.icon className="h-5 w-5" strokeWidth={2} aria-hidden="true" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <h3 className={`font-medium ${textPrimary}`}>{item.title}</h3>
                    <p className={`mt-1 text-sm ${textSecondary}`}>{item.description}</p>
                    {"action" in item && item.action && (
                      <button
                        type="button"
                        onClick={actions[item.action.onClick]}
                        className={`mt-2 inline-flex items-center gap-1 text-sm font-medium ${accent} hover:underline`}
                      >
                        {item.action.label}
                        <ArrowRight className="h-3.5 w-3.5" strokeWidth={2.5} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                  {"action" in item && item.action && (
                    <div className="shrink-0 opacity-0 group-hover:opacity-100 transition-opacity">
                      <Check className={`h-5 w-5 ${accent}`} strokeWidth={2.5} aria-hidden="true" />
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>
        ))}

        {/* Bottom CTA */}
        <div className={`mt-8 pt-6 border-t ${cardBorder} text-center`}>
          <p className={`text-sm ${textSecondary}`}>Ready to start messaging securely?</p>
          <button
            type="button"
            onClick={onOpenChats}
            className={`mt-4 inline-flex items-center gap-2 px-6 py-3 rounded-xl font-semibold transition-colors ${ctaClass}`}
          >
            <MessageCircle className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
            Open Chats
          </button>
        </div>
      </div>
    </div>
  );
}
