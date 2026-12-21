"use client";

import React from "react";
import { useTheme } from "../providers/ThemeProvider";

interface WordmarkProps {
  className?: string;
  size?: "sm" | "md" | "lg";
}

export function Wordmark({ className = "", size = "md" }: WordmarkProps) {
  const { theme } = useTheme();

  const sizes = {
    sm: { fontSize: "text-lg", letterSpacing: "tracking-tight" },
    md: { fontSize: "text-xl", letterSpacing: "tracking-tight" },
    lg: { fontSize: "text-2xl", letterSpacing: "tracking-tight" },
  };

  const textColor = theme === "light" ? "text-[var(--light-text-primary)]" : "text-[var(--text-primary)]";

  return (
    <span
      className={`font-bold ${sizes[size].fontSize} ${sizes[size].letterSpacing} ${textColor} ${className}`}
      style={{ fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" }}
    >
      UQZERA
    </span>
  );
}

export function ShieldLogo({ className = "", size = 28 }: ShieldLogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
      <path d="M9 12l2 2 4-4" />
    </svg>
  );
}

interface ShieldLogoProps {
  className?: string;
  size?: number;
}