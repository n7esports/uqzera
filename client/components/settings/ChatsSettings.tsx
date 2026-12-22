"use client";

import React from "react";
import { Keyboard, Link2, ShieldCheck, Type } from "lucide-react";
import { useSettingsStore } from "../../store/useSettingsStore";

export default function ChatsSettings() {
  const enterToSend = useSettingsStore((s) => s.enterToSend);
  const setEnterToSend = useSettingsStore((s) => s.setEnterToSend);
  const inlineMarkdown = useSettingsStore((s) => s.inlineMarkdown);
  const setInlineMarkdown = useSettingsStore((s) => s.setInlineMarkdown);
  const spellcheckEnabled = useSettingsStore((s) => s.spellcheckEnabled);
  const setSpellcheckEnabled = useSettingsStore((s) => s.setSpellcheckEnabled);
  const linkClickConfirm = useSettingsStore((s) => s.linkClickConfirm);
  const setLinkClickConfirm = useSettingsStore((s) => s.setLinkClickConfirm);
  const showVerifiedBadges = useSettingsStore((s) => s.showVerifiedBadges);
  const setShowVerifiedBadges = useSettingsStore((s) => s.setShowVerifiedBadges);

  const items = [
    {
      id: "enter-to-send",
      title: "Enter sends message",
      description: "Press Enter to send and Shift+Enter for a newline. Turn off to require Ctrl/Cmd+Enter.",
      checked: enterToSend,
      onChange: setEnterToSend,
      Icon: Keyboard,
    },
    {
      id: "inline-markdown",
      title: "Safe Inline Markdown",
      description: "Render *bold*, _italic_, ~strike~, `inline code`, and fenced code blocks without HTML injection.",
      checked: inlineMarkdown,
      onChange: setInlineMarkdown,
      Icon: Type,
    },
    {
      id: "spellcheck",
      title: "Composer Spellcheck",
      description: "Enable browser spellcheck in the message composer.",
      checked: spellcheckEnabled,
      onChange: setSpellcheckEnabled,
      Icon: Type,
    },
    {
      id: "link-confirm",
      title: "Link Click Confirmation",
      description: "Prompt before opening external URLs to avoid accidental IP leaks.",
      checked: linkClickConfirm,
      onChange: setLinkClickConfirm,
      Icon: Link2,
    },
    {
      id: "verified-badges",
      title: "Safety-Number Verified Badges",
      description: "Display verified key indicators next to confirmed contacts.",
      checked: showVerifiedBadges,
      onChange: setShowVerifiedBadges,
      Icon: ShieldCheck,
    },
  ];

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] divide-y divide-[var(--border)]">
        {items.map(({ id, title, description, checked, onChange, Icon }) => (
          <label
            key={id}
            className="flex items-center justify-between gap-4 p-4 cursor-pointer hover:bg-[var(--hover)]/50 transition-colors"
          >
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] text-[#10B981]">
                <Icon className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <p className="text-sm font-medium text-[var(--text-primary)]">{title}</p>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{description}</p>
              </div>
            </div>
            <input
              type="checkbox"
              data-testid={`setting-${id}`}
              checked={checked}
              onChange={(e) => onChange(e.target.checked)}
              className="h-4 w-4 shrink-0 accent-[#10B981]"
            />
          </label>
        ))}
      </section>
    </div>
  );
}
