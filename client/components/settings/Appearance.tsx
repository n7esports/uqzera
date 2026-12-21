"use client";

import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";
import {
  useSettingsStore,
  type ThemeMode,
  type DensityMode,
  type CornerMode,
} from "../../store/useSettingsStore";

const THEME_STORAGE_KEY = "uqzera-theme";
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
  const theme = useSettingsStore((s) => s.theme);
  const setThemeStore = useSettingsStore((s) => s.setTheme);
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
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem(FONT_KEY, fontSize);
    document.documentElement.setAttribute("data-font-size", fontSize);
  }, [fontSize]);

  const handleSelectTheme = (nextTheme: ThemeMode) => {
    setThemeStore(nextTheme);
    localStorage.setItem(THEME_STORAGE_KEY, nextTheme);
    document.documentElement.setAttribute("data-theme", nextTheme);
  };

  const isLight = theme === "light";
  const cardBg = isLight
    ? "border-[#E5E7EB] bg-[#F8F9FB]"
    : "border-white/[0.08] bg-[#121824]";
  const textPrimary = isLight ? "text-[#111827]" : "text-gray-100";
  const textMuted = isLight ? "text-[#6B7280]" : "text-gray-400";
  const inactiveBtn = isLight
    ? "border-[#E5E7EB] bg-white text-[#4B5563] hover:bg-gray-100"
    : "border-white/[0.08] bg-[#0A0D14] text-gray-300 hover:bg-white/[0.05]";
  const activeBtn = isLight
    ? "border-[#0F766E] bg-[#0F766E]/10 text-[#0F766E]"
    : "border-[#10B981] bg-[#10B981]/15 text-[#10B981]";

  return (
    <div className="flex flex-col gap-5">
      {/* Theme */}
      <div className={`rounded-2xl border p-4 ${cardBg}`}>
        <h2 className={`text-sm font-semibold ${textPrimary}`}>Theme</h2>
        <p className={`mt-1 text-xs ${textMuted}`}>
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
                onClick={() => handleSelectTheme(t.value)}
                className={`flex items-start gap-2.5 rounded-xl border p-3 text-left transition ${
                  active ? activeBtn : inactiveBtn
                }`}
              >
                <Icon className="mt-0.5 h-4 w-4 shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-semibold">{t.label}</p>
                  <p className={`mt-0.5 text-[11px] ${textMuted}`}>{t.desc}</p>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Font Size */}
      <div className={`rounded-2xl border p-4 ${cardBg}`}>
        <h2 className={`text-sm font-semibold ${textPrimary}`}>Font Size</h2>
        <p className={`mt-1 text-xs ${textMuted}`}>Adjust the base text size.</p>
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
        <div className={`rounded-2xl border p-4 ${cardBg}`}>
          <h2 className={`text-sm font-semibold ${textPrimary}`}>Layout Density</h2>
          <p className={`mt-1 text-xs ${textMuted}`}>Control message spacing.</p>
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

        <div className={`rounded-2xl border p-4 ${cardBg}`}>
          <h2 className={`text-sm font-semibold ${textPrimary}`}>Message Corners</h2>
          <p className={`mt-1 text-xs ${textMuted}`}>Choose bubble radius style.</p>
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
      <div className={`rounded-2xl border p-4 ${cardBg}`}>
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className={`text-sm font-semibold ${textPrimary}`}>Monospace Keys</h2>
            <p className={`mt-1 text-xs ${textMuted}`}>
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
                ? isLight
                  ? "border-[#0F766E] bg-[#0F766E]"
                  : "border-[#10B981] bg-[#10B981]"
                : isLight
                  ? "border-[#D1D5DB] bg-white"
                  : "border-white/[0.08] bg-[#0A0D14]"
            }`}
          >
            <span
              className={`block h-4 w-4 rounded-full transition-transform ${
                monospaceKeys
                  ? "translate-x-4 bg-white"
                  : isLight
                    ? "translate-x-0 bg-[#6B7280]"
                    : "translate-x-0 bg-gray-400"
              }`}
            />
          </button>
        </div>
      </div>
    </div>
  );
}
