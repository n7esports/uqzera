"use client";

import React, { useEffect } from "react";
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from "lucide-react";

export interface ToastProps {
  id: string;
  message: string;
  type?: "success" | "info" | "warning" | "error";
  onDismiss: (_id: string) => void;
  duration?: number;
}

const BORDER_COLORS = {
  success: "border-[var(--accent)]/35 bg-[var(--surface)] text-[var(--accent)]",
  info: "border-[var(--border)] bg-[var(--surface)] text-[var(--text-primary)]",
  warning: "border-[var(--warning)]/35 bg-[var(--surface)] text-[var(--warning)]",
  error: "border-[var(--danger)]/35 bg-[var(--surface)] text-[var(--danger)]",
} as const;

const ICONS = {
  success: CheckCircle2,
  info: Info,
  warning: AlertTriangle,
  error: AlertCircle,
} as const;

export const Toast = React.memo(function Toast({
  id,
  message,
  type = "info",
  onDismiss,
  duration = 4000,
}: ToastProps) {
  useEffect(() => {
    if (!duration) return;
    const timer = setTimeout(() => {
      onDismiss(id);
    }, duration);
    return () => clearTimeout(timer);
  }, [id, duration, onDismiss]);

  const Icon = ICONS[type] || Info;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`pointer-events-auto flex items-center gap-3 rounded-xl border px-4 py-3 shadow-[var(--shadow-menu)] transition-all duration-300 ${
        BORDER_COLORS[type] || BORDER_COLORS.info
      }`}
    >
      <Icon className="h-4 w-4 shrink-0" strokeWidth={2} aria-hidden="true" />
      <p className="flex-1 text-sm font-medium leading-tight text-[var(--text-primary)]">{message}</p>
      <button
        type="button"
        onClick={() => onDismiss(id)}
        aria-label="Dismiss toast"
        className="grid h-7 w-7 place-items-center rounded-lg text-[var(--text-muted)] transition hover:bg-[var(--hover)] hover:text-[var(--text-primary)]"
      >
        <X className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
      </button>
    </div>
  );
});
