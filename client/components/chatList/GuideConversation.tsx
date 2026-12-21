"use client";

import React from "react";
import { guideIntro, guideOutro, guideSections } from "../../lib/guideContent";
import PrivacyBackdrop from "../shell/PrivacyBackdrop";


const GuideConversation = React.memo(function GuideConversation({
  onBack,
}: {
  onBack?: () => void;
}) {
  return (
    <article className="flex h-full min-h-0 w-full flex-col bg-[var(--canvas)]">
      <header className="flex items-center gap-3 border-b border-[var(--border)] px-6 py-4 bg-[var(--canvas)]">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to chats"
            className="flex md:hidden h-9 w-9 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--hover)] hover:text-[var(--text-primary)]"
          >
            <span aria-hidden="true">←</span>
          </button>
        )}
        <div>
          <h1 className="text-base font-semibold text-[var(--text-primary)]">Guide</h1>
          <p className="text-xs text-[var(--text-secondary)]">Pinned quick-start guide</p>
        </div>
      </header>
    <PrivacyBackdrop>
      <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar px-6 py-6 bg-[var(--canvas)]">
        <div className="mx-auto w-full max-w-5xl">
          <p className="mb-6 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 text-sm leading-6 text-[var(--text-secondary)]">
            {guideIntro}
          </p>
          <div className="space-y-6">
            {guideSections.map((section) => (
              <section key={section.heading}>
                <h2 className="mt-8 mb-3 text-sm font-semibold text-[var(--text-primary)]">
                  {section.heading}
                </h2>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  {section.caption}
                </p>
                <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2">
                  {section.items.map((item) => {
                    const ItemIcon = item.icon;
                    return (
                      <article
                        key={item.title}
                        className="rounded-xl border border-[var(--border)] p-4 bg-[var(--surface)] shadow-sm"
                      >
                        <div className="flex items-center gap-2">
                          <ItemIcon
                            className="h-5 w-5 text-[var(--accent)]"
                          />
                          <h3 className="text-sm font-medium text-[var(--text-primary)]">
                            {item.title}
                          </h3>
                        </div>
                        <p className="mt-2 text-xs leading-5 text-[var(--text-secondary)]">
                          {item.body}
                        </p>
                      </article>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
          <div className="mt-6 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              {guideOutro.title}
            </h2>
            <p className="mt-2 text-xs leading-5 text-[var(--text-secondary)]">
              {guideOutro.body}
            </p>
          </div>
        </div>
        <div className="mt-6 flex justify-center">
          <button
            type="button"
            className="rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] px-4 py-2 text-sm text-[var(--on-accent)] font-medium transition-all"
            onClick={() => {
              if (typeof window !== "undefined") {
                localStorage.setItem("uqzera.guide.confirmed", "1");
              }
            }}
          >
            Read & confirm
          </button>
        </div>
      </div>
    </PrivacyBackdrop>
    </article>
  );
});

export default GuideConversation;