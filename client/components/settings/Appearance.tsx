"use client";

import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";
import {
  useSettingsStore,
  type ThemeMode,
  type DensityMode,
  type CornerMode,
} from "../../store/useSettingsStore";
import { useTheme } from "../providers/ThemeProvider";

const FONT_KEY = "uqzera.settings.fontSize";
const LEGACY_FONT_KEY = "cloak.settings.fontSize";

type FontSize = "sm" | "md" | "lg";

const THEMES: { value: ThemeMode; label: string; desc: string }[] = [
  { value: "dark", label: "Obsidian Dark", desc: "Deep obsidian with emerald accents" },
  { value: "light", label: "UQZERA Light", desc: "Clean white with teal accents" },
];

const FONT_SIZES: { value: FontSize; label: string }[] = [
  { value: "sm", label: "Small" },
  { value: "md", label: "Medium" },
  { value: "lg", label: "Large" },
];

const DENSITIES: { value: DensityMode; label: string }[] = [
  { value: "standard", label: "Standard" },
  { value: "compact", label: "Compact" },
];

const CORNERS: { value: CornerMode; label: string }[] = [
  { value: "rounded", label: "Rounded" },
  { value: "crisp", label: "Crisp" },
];

export default function AppearanceSettings() {
  const { theme, setTheme } = useTheme();
  const density = useSettingsStore((s) => s.density);
  const setDensity = useSettingsStore((s) => s.setDensity);
  const corners = useSettingsStore((s) => s.corners);
  const setCorners = useSettingsStore((s) => s.setCorners);
  const monospaceKeys = useSettingsStore((s) => s.monospaceKeys);
  const setMonospaceKeys = useSettingsStore((s) => s.setMonospaceKeys);

  const [fontSize, setFontSize] = useState<FontSize>("md");

  useEffect(() => {
    const storedFont = (localStorage.getItem(FONT_KEY) ??
      localStorage.getItem(LEGACY_FONT_KEY)) as FontSize | null;
    if (storedFont === "sm" || storedFont === "md" || storedFont === "lg") {
      setFontSize(storedFont);
    }
  }, []);

  useEffect(() => {
    localStorage.setItem(FONT_KEY, fontSize);
    document.documentElement.setAttribute("data-font-size", fontSize);
  }, [fontSize]);

  const cardCls = "rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4";
  const inactiveBtn =
    "border-[var(--border)] bg-[var(--canvas)] text-[var(--text-secondary)] hover:bg-[var(--hover)]";
  const activeBtn =
    "border-[var(--accent)] bg-[var(--selected)] text-[var(--accent)]";

  return (
    <div className="flex flex-col gap-5">
      {/* Theme */}
      <div className={cardCls}>
        <h2 className="text-sm font-semibold text-[var(--text-primary)]">Theme</h2>
        <p className="mt-1 text-xs text-[var(--text-muted)]">
          Switch between Obsidian Dark and UQZERA Light.
        </p>
        <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {THEMES.map((t) => {
            const active = theme === t.value;
            const Icon = t.value === "dark" ? Moon : Sun;
            return (
              <button
                key={t.value}
                type="button"
                aria-pressed={active}
                onClick={() => setTheme(t.value)}
                className={`flex items-start gap-2.5 rounded-xl border p-3 text-left transition ${
                  active ? activeBtn : inactiveBtn
                }`}
              >
                <Icon className="mt-0.5 h-4 w-4 shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-semibold">{t.label}</p>
                  <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">{t.desc}</p>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Font Size */}
      <div className={cardCls}>
        <h2 className="text-sm font-semibold text-[var(--text-primary)]">Font Size</h2>
        <p className="mt-1 text-xs text-[var(--text-muted)]">Adjust the base text size.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {FONT_SIZES.map((f) => (
            <button
              key={f.value}
              type="button"
              aria-pressed={fontSize === f.value}
              onClick={() => setFontSize(f.value)}
              className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                fontSize === f.value ? activeBtn : inactiveBtn
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Density & Corners */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className={cardCls}>
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">Layout Density</h2>
          <p className="mt-1 text-xs text-[var(--text-muted)]">Control message spacing.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {DENSITIES.map((d) => (
              <button
                key={d.value}
                type="button"
                aria-pressed={density === d.value}
                onClick={() => setDensity(d.value)}
                className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                  density === d.value ? activeBtn : inactiveBtn
                }`}
              >
                {d.label}
              </button>
            ))}
          </div>
        </div>

        <div className={cardCls}>
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">Message Corners</h2>
          <p className="mt-1 text-xs text-[var(--text-muted)]">Choose bubble radius style.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {CORNERS.map((c) => (
              <button
                key={c.value}
                type="button"
                aria-pressed={corners === c.value}
                onClick={() => setCorners(c.value)}
                className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                  corners === c.value ? activeBtn : inactiveBtn
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Monospace Keys */}
      <div className={cardCls}>
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">Monospace Keys</h2>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              Display public keys and Share IDs in{" "}
              <span className="font-mono">JetBrains Mono</span>.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={monospaceKeys}
            aria-label="Toggle monospace keys"
            onClick={() => setMonospaceKeys(!monospaceKeys)}
            className={`inline-flex h-6 w-10 shrink-0 items-center rounded-full border p-0.5 transition-colors ${
              monospaceKeys
                ? "border-[var(--accent)] bg-[var(--accent)]"
                : "border-[var(--border-strong)] bg-[var(--canvas)]"
            }`}
          >
            <span
              className={`block h-4 w-4 rounded-full transition-transform ${
                monospaceKeys
                  ? "translate-x-4 bg-[var(--on-accent)]"
                  : "translate-x-0 bg-[var(--text-muted)]"
              }`}
            />
          </button>
        </div>
      </div>
    </div>
  );
}
