import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: ["selector", '[data-theme="dark"]'],
  content: [
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-geist)", "ui-sans-serif", "system-ui", "sans-serif"],
        mono: ["var(--font-jetbrains-mono)", "'JetBrains Mono'", "ui-monospace", "monospace"],
      },
      colors: {
        // Semantic theme-aware tokens
        rail: "var(--rail)",
        sidebar: "var(--sidebar)",
        canvas: "var(--canvas)",
        surface: "var(--surface)",
        "surface-subtle": "var(--surface-subtle)",
        hairline: "var(--border)",
        strong: "var(--border-strong)",
        hover: "var(--hover)",
        selected: "var(--selected)",
        accent: "var(--accent)",
        "accent-hover": "var(--accent-hover)",
        "on-accent": "var(--on-accent)",
        fg: "var(--text-primary)",
        "fg-body": "var(--text-body)",
        muted: "var(--text-secondary)",

        // Legacy palette aliases (kept for compatibility; prefer semantic tokens)
        deepobsidian: "var(--rail)",
        deepobsidianPanel: "var(--canvas)",
        "deepobsidian-elevated": "var(--surface)",
        charcoalRail: "#161B22",
        composerLight: "#E9EDF2",
        cyberemerald: "#10B981",
        "cyberemerald-hover": "#059669",
        "cyberemerald-soft": "#34D399",
        tealAccent: "#0F766E",
        onyx: "var(--canvas)",
        obsidian: "var(--canvas)",
        charcoal: "var(--surface)",
        onyxText: "var(--text-primary)",
        slate: "var(--text-secondary)",
        slateSoft: "var(--text-secondary)",
        border: "var(--border)",
        "border-subtle": "var(--border)",
        "border-accent": "var(--bubble-out-border)",
        error: "var(--danger)",
        success: "var(--accent)",
        warning: "var(--warning)",
      },
    },
  },
  plugins: [],
};
export default config;
