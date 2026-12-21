"use client";

import { motion } from "framer-motion";

export default function EmptyState({
  onNewChat,
  onSettings,
  onContacts,
  onGuide,
}: {
  onNewChat?: () => void;
  onSettings?: () => void;
  onContacts?: () => void;
  onGuide?: () => void;
}) {
  return (
    <div className="flex h-full flex-col items-center justify-center p-8 bg-[var(--canvas)] text-center w-full">
      <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--accent)]">
        <svg
          width="28"
          height="28"
          viewBox="0 0 28 28"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
        >
          <path
            d="M14 3.5L5.5 7V13.3C5.5 18.6 9.1 23.4 14 24.8C18.9 23.4 22.5 18.6 22.5 13.3V7L14 3.5Z"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <rect
            x="10.75"
            y="13"
            width="6.5"
            height="5"
            rx="1.2"
            stroke="currentColor"
            strokeWidth="1.5"
          />
          <path
            d="M12.25 13V11.4C12.25 10.4 13.03 9.6 14 9.6C14.97 9.6 15.75 10.4 15.75 11.4V13"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </svg>
      </div>

      <h2 className="text-lg font-semibold tracking-tight text-[var(--text-primary)] mb-1.5">
        No active session
      </h2>
      <p className="text-[var(--text-secondary)] mb-6 text-xs md:text-sm max-w-xs">
        Select a thread to establish an E2EE channel.
      </p>

      <div className="flex flex-row items-center justify-center gap-2 w-full max-w-lg flex-wrap">
        {[
          { label: "Start chat", onClick: onNewChat },
          { label: "Setting up", onClick: onSettings },
          { label: "Add contact", onClick: onContacts },
          { label: "Guide", onClick: onGuide },
        ].map((item) => (
          <motion.button
            key={item.label}
            type="button"
            onClick={item.onClick}
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.98 }}
            transition={{ type: "spring", stiffness: 400, damping: 25 }}
            className="px-3.5 py-1.5 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-[var(--text-primary)] text-xs font-medium transition-colors hover:border-[var(--accent)]/40 hover:bg-[var(--selected)]"
          >
            {item.label}
          </motion.button>
        ))}
      </div>
    </div>
  );
}
