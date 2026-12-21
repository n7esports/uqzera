"use client";

import { motion } from "framer-motion";
import { Menu, Shield } from "lucide-react";
import { useChatStore } from "../store/useChatStore";
import { useSettingsStore } from "../store/useSettingsStore";

const STATUS_META: Record<
  string,
  { label: string; dotColor: string; ringColor: string; pulse: boolean }
> = {
  connected: {
    label: "Secure",
    dotColor: "bg-[var(--accent)]",
    ringColor: "border-[var(--accent)]/30",
    pulse: true,
  },
  connecting: {
    label: "Connecting",
    dotColor: "bg-[var(--warning)]",
    ringColor: "border-[var(--warning)]/30",
    pulse: true,
  },
  disconnected: {
    label: "Offline",
    dotColor: "bg-[var(--text-disabled)]",
    ringColor: "border-transparent",
    pulse: false,
  },
  error: {
    label: "Error",
    dotColor: "bg-[var(--danger)]",
    ringColor: "border-[var(--danger)]/30",
    pulse: false,
  },
};

export function Header({ onMenuClick }: { onMenuClick?: () => void }) {
  const relayStatus = useChatStore((s) => s.relayStatus);
  const density = useSettingsStore((s) => s.density);
  const meta = STATUS_META[relayStatus] || STATUS_META.disconnected;

  const headerHeight = density === "compact" ? "py-2" : "py-3";
  const paddingX = density === "compact" ? "px-3" : "px-4";

  return (
    <header
      className={`flex items-center justify-between border-b border-[var(--border)] bg-[var(--subbar)] backdrop-blur-sm ${paddingX} ${headerHeight}`}
    >
      <div className="flex items-center gap-3">
        {onMenuClick && (
          <button
            type="button"
            onClick={onMenuClick}
            className="md:hidden flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--hover)] transition-colors"
            aria-label="Open menu"
          >
            <Menu className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
            Menu
          </button>
        )}
        <motion.div
          whileHover={{ scale: 1.02 }}
          whileTap={{ scale: 0.98 }}
          className="flex items-center gap-2.5 px-3 py-1 rounded-full border border-[var(--border)] bg-[var(--surface)] cursor-default"
        >
          <div className="relative flex items-center justify-center">
            <span
              className={`h-2 w-2 rounded-full ${meta.dotColor} ${meta.pulse ? "animate-pulse" : ""}`}
            />
            {meta.pulse && (
              <span
                className={`absolute -inset-1 rounded-full border ${meta.ringColor} animate-ping`}
              />
            )}
          </div>
          <span className="font-mono text-[11px] font-medium tracking-[0.08em] text-[var(--text-secondary)] uppercase">
            {meta.label}
          </span>
        </motion.div>
      </div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-label="Security status"
          className="grid h-9 w-9 place-items-center rounded-xl border border-transparent text-[var(--accent)] hover:bg-[var(--hover)] transition-colors"
        >
          <Shield className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
        </button>
      </div>
    </header>
  );
}
