"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  UQZ_DURATIONS,
  UQZ_EASE,
  UQZ_SPRING_POP,
} from "../../lib/motion";

export function PanelSlide({
  children,
  direction = 0,
  className = "",
}: {
  children: React.ReactNode;
  direction?: -1 | 0 | 1;
  className?: string;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, x: direction === 0 ? 0 : direction > 0 ? 18 : -18 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: UQZ_DURATIONS.PANEL, ease: UQZ_EASE }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function CollapsibleGrid({
  open,
  children,
  className = "",
}: {
  open: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      data-open={open ? "true" : "false"}
      className={`uqz-grid-collapse ${className}`}
    >
      <div>{children}</div>
    </div>
  );
}

export function DigitRoll({
  value,
  className = "",
}: {
  value: number | string;
  className?: string;
}) {
  const display = typeof value === "number" && value > 99 ? "99+" : String(value);
  return (
    <span className={`relative inline-flex overflow-hidden tabular-nums ${className}`}>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={display}
          initial={{ y: -8, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 8, opacity: 0 }}
          transition={UQZ_SPRING_POP}
          className="inline-block"
        >
          {display}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

export function StatusTickSvg({
  status,
}: {
  status: "queued" | "sent" | "delivered" | "read";
}) {
  if (status === "queued") {
    return (
      <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
        <circle cx="6" cy="6" r="4.5" stroke="var(--tick-sent)" strokeWidth="1.4" />
        <path d="M6 3.5V6L7.6 7" stroke="var(--tick-sent)" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    );
  }
  if (status === "sent") {
    return (
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path
          d="M3.5 8.5L6.5 11.5L12.5 4.5"
          stroke="var(--tick-sent)"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  const color = status === "read" ? "var(--tick-read)" : "var(--tick-delivered)";
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 18 16"
      fill="none"
      aria-hidden="true"
      className={status === "read" ? "uqz-tick-pop" : undefined}
    >
      <path
        d="M2.2 8.5L5.2 11.5L11.2 4.5"
        stroke={color}
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M6.8 8.5L9.8 11.5L15.8 4.5"
        stroke={color}
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function PressHoldButton({
  label,
  holdingLabel = "Keep holding...",
  durationMs = 1200,
  onConfirm,
  testId,
  className = "",
}: {
  label: string;
  holdingLabel?: string;
  durationMs?: number;
  onConfirm: () => void;
  testId?: string;
  className?: string;
}) {
  const [holding, setHolding] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancel = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setHolding(false);
  }, []);

  const start = useCallback(() => {
    cancel();
    setHolding(true);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      setHolding(false);
      onConfirm();
    }, durationMs);
  }, [cancel, durationMs, onConfirm]);

  useEffect(() => cancel, [cancel]);

  return (
    <button
      type="button"
      data-testid={testId}
      onPointerDown={start}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onPointerCancel={cancel}
      onKeyDown={(e) => {
        if ((e.key === " " || e.key === "Enter") && !e.repeat) {
          e.preventDefault();
          start();
        }
      }}
      onKeyUp={(e) => {
        if (e.key === " " || e.key === "Enter") {
          e.preventDefault();
          cancel();
        }
      }}
      className={`relative overflow-hidden select-none rounded-xl border border-[var(--danger)]/40 bg-[var(--danger-bg)] px-3.5 py-2 text-xs font-semibold text-[var(--danger)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--danger)] ${className}`}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-0 w-full origin-left bg-[var(--danger)]/25"
        style={{
          transform: holding ? "scaleX(1)" : "scaleX(0)",
          transition: holding
            ? `transform ${durationMs}ms linear`
            : "transform 160ms cubic-bezier(0.22, 1, 0.36, 1)",
        }}
      />
      <span className="relative z-10">{holding ? holdingLabel : label}</span>
    </button>
  );
}

export function SkeletonBar({
  className = "h-3 w-full rounded-md",
}: {
  className?: string;
}) {
  return <div aria-hidden="true" className={`uqz-skeleton-bar ${className}`} />;
}
