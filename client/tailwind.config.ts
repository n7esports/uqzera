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
        deepobsidian: "#080C14",
        deepobsidianPanel: "#0A0D14",
        "deepobsidian-elevated": "#121824",
        charcoalRail: "#161B22",
        composerLight: "#E9EDF2",

        cyberemerald: "#10B981",
        "cyberemerald-hover": "#059669",
        "cyberemerald-soft": "#34D399",
        accent: "#10B981",
        tealAccent: "#0F766E",

        onyx: "#0A0D14",
        obsidian: "#0A0D14",
        charcoal: "#121824",

        onyxText: "#F3F4F6",
        slate: "#6B7280",
        slateSoft: "#9CA3AF",

        border: "#E2E8F0",
        hairline: "rgba(255, 255, 255, 0.08)",
        "border-subtle": "rgba(255, 255, 255, 0.08)",
        "border-accent": "rgba(16, 185, 129, 0.25)",

        error: "#EF4444",
        success: "#10B981",
        warning: "#F59E0B",
      },
    },
  },
  plugins: [],
};
export default config;
