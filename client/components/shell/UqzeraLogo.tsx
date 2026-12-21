"use client";

export function UqzeraShieldLogo({ size = 20 }: { size?: number }) {
  const accent = "#10B981";
  const fillTint = "rgba(16, 185, 129, 0.16)";
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <path
        d="M14 2.5L4.5 6.5V13.8C4.5 19.85 8.55 25.45 14 26.8C19.45 25.45 23.5 19.85 23.5 13.8V6.5L14 2.5Z"
        fill={fillTint}
        stroke={accent}
        strokeWidth="1.9"
        strokeLinejoin="round"
      />
      <circle cx="14" cy="12.2" r="2.3" fill={accent} />
      <path d="M12.6 13.8L12 18.2H16L15.4 13.8H12.6Z" fill={accent} />
    </svg>
  );
}

export function UqzeraWordmark({ className }: { className?: string }) {
  return (
    <span className={`font-sans text-[15px] font-bold tracking-[0.12em] text-[var(--text-primary)] ${className ?? ""}`}>
      UQ<span className="text-[var(--accent)]">Z</span>ERA
    </span>
  );
}
