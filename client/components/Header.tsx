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
    dotColor: "bg-[#10B981]",
    ringColor: "border-[#10B981]/30",
    pulse: true,
  },
  connecting: {
    label: "Connecting",
    dotColor: "bg-amber-500",
    ringColor: "border-amber-500/30",
    pulse: true,
  },
  disconnected: {
    label: "Offline",
    dotColor: "bg-[#6B7280]",
    ringColor: "border-transparent",
    pulse: false,
  },
  error: {
    label: "Error",
    dotColor: "bg-red-500",
    ringColor: "border-red-500/30",
    pulse: false,
  },
};

export function Header({ onMenuClick }: { onMenuClick?: () => void }) {
  const relayStatus = useChatStore((s) => s.relayStatus);
  const { theme, density } = useSettingsStore();
  const meta = STATUS_META[relayStatus] || STATUS_META.disconnected;

  const isLight = theme === "light";
  const bgPrimary = isLight ? "bg-white/90" : "bg-[#080C14]/95";
  const borderColor = isLight ? "border-[#E5E7EB]" : "border-white/[0.08]";
  const textSecondary = isLight ? "text-[#4B5563]" : "text-[#9CA3AF]";
  const accent = isLight ? "text-[#0F766E]" : "text-[#10B981]";
  const surface = isLight ? "bg-[#F8F9FB]" : "bg-[#121824]";
  const hoverSurface = isLight ? "hover:bg-[#F3F4F6]" : "hover:bg-white/[0.05]";

  const headerHeight = density === "compact" ? "py-2" : "py-3";
  const paddingX = density === "compact" ? "px-3" : "px-4";

  return (
    <header
      className={`flex items-center justify-between border-b backdrop-blur-sm ${borderColor} ${bgPrimary} ${paddingX} ${headerHeight}`}
    >
      <div className="flex items-center gap-3">
        {onMenuClick && (
          <button
            type="button"
            onClick={onMenuClick}
            className={`md:hidden flex items-center gap-1.5 rounded-lg border ${borderColor} ${surface} px-3 py-1.5 text-xs font-medium ${textSecondary} ${hoverSurface} transition-colors`}
            aria-label="Open menu"
          >
            <Menu className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
            Menu
          </button>
        )}
        <motion.div
          whileHover={{ scale: 1.02 }}
          whileTap={{ scale: 0.98 }}
          className={`flex items-center gap-2.5 px-3 py-1 rounded-full border ${borderColor} ${surface} cursor-default`}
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
          <span
            className={`font-mono text-[11px] font-medium tracking-[0.08em] ${textSecondary} uppercase`}
          >
            {meta.label}
          </span>
        </motion.div>
      </div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-label="Security status"
          className={`grid h-9 w-9 place-items-center rounded-xl border border-transparent ${accent} ${hoverSurface} transition-colors`}
        >
          <Shield className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
        </button>
      </div>
    </header>
  );
}
