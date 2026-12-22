"use client";

import React from "react";
import {
  Check,
  Grid,
  Moon,
  Sun,
  Type,
  Rows3,
  CornerDownLeft,
  Archive,
  Sparkles,
  Code2,
} from "lucide-react";
import {
  useSettingsStore,
  type AccentPreset,
  type CanvasTextureMode,
  type MessageDensityMode,
  type RouteTransitionStyle,
  type TextSizeMode,
  type TimestampFormat,
} from "../../store/useSettingsStore";
import { useTheme } from "../providers/ThemeProvider";
import { CHAT_DOODLE_THEMES, getChatCanvasStyle } from "../../lib/chatWallpapers";
import { StatusTickSvg } from "../motion/MotionPrimitives";

function ToggleSwitch({
  checked,
  onChange,
  label,
  testId,
}: {
  checked: boolean;
  onChange: () => void;
  label: string;
  testId?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      data-testid={testId}
      onClick={onChange}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/60 ${
        checked ? "bg-[var(--accent)]" : "bg-[var(--border-strong)]"
      }`}
    >
      <span
        className={`inline-block h-4 w-4 rounded-full bg-[var(--surface)] shadow-sm transition-transform duration-150 ${
          checked ? "translate-x-6" : "translate-x-1"
        }`}
      />
    </button>
  );
}

const TEXTURE_OPTIONS: { value: CanvasTextureMode; label: string }[] = [
  { value: "solid", label: "Solid" },
  { value: "dots", label: "Subtle Dot Grid" },
  { value: "grid", label: "Fine Blueprint Grid" },
];

const DENSITY_OPTIONS: { value: MessageDensityMode; label: string }[] = [
  { value: "compact", label: "Compact" },
  { value: "default", label: "Default" },
  { value: "comfortable", label: "Comfortable" },
];

const TEXT_SIZE_OPTIONS: { value: TextSizeMode; label: string }[] = [
  { value: "sm", label: "Small" },
  { value: "md", label: "Medium" },
  { value: "lg", label: "Large" },
];

export default function Appearance() {
  const { theme, setTheme } = useTheme();
  const chatDoodleTheme = useSettingsStore((s) => s.chatDoodleTheme);
  const setChatDoodleTheme = useSettingsStore((s) => s.setChatDoodleTheme);
  const canvasTexture = useSettingsStore((s) => s.canvasTexture);
  const setCanvasTexture = useSettingsStore((s) => s.setCanvasTexture);
  const messageDensity = useSettingsStore((s) => s.messageDensity);
  const setMessageDensity = useSettingsStore((s) => s.setMessageDensity);
  const textSize = useSettingsStore((s) => s.textSize);
  const setTextSize = useSettingsStore((s) => s.setTextSize);
  const monospaceKeys = useSettingsStore((s) => s.monospaceKeys);
  const setMonospaceKeys = useSettingsStore((s) => s.setMonospaceKeys);
  const enterToSend = useSettingsStore((s) => s.enterToSend);
  const setEnterToSend = useSettingsStore((s) => s.setEnterToSend);
  const keepChatsArchived = useSettingsStore((s) => s.keepChatsArchived);
  const setKeepChatsArchived = useSettingsStore((s) => s.setKeepChatsArchived);
  const showSandboxChat = useSettingsStore((s) => s.showSandboxChat);
  const setShowSandboxChat = useSettingsStore((s) => s.setShowSandboxChat);

  return (
    <div className="space-y-5">
      {/* Theme Mode */}
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-[var(--shadow-card)]">
        <div className="mb-3">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">Theme</h3>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Switch between Obsidian Dark and UQZERA Light (Charcoal Rail).
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <button
            type="button"
            data-testid="theme-option-dark"
            onClick={() => setTheme("dark")}
            aria-pressed={theme === "dark"}
            className={`flex items-center justify-between rounded-xl border p-3.5 text-left transition-colors ${
              theme === "dark"
                ? "border-[var(--accent)] bg-[var(--selected)]"
                : "border-[var(--border-strong)] bg-[var(--surface-subtle)] hover:bg-[var(--hover)]"
            }`}
          >
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--accent)]">
                <Moon className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              </div>
              <div>
                <p className="text-sm font-semibold text-[var(--text-primary)]">Obsidian Dark</p>
                <p className="text-xs text-[var(--text-secondary)]">Deep obsidian & emerald</p>
              </div>
            </div>
            {theme === "dark" && (
              <Check className="h-4 w-4 shrink-0 text-[var(--accent)]" strokeWidth={2} aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            data-testid="theme-option-light"
            onClick={() => setTheme("light")}
            aria-pressed={theme === "light"}
            className={`flex items-center justify-between rounded-xl border p-3.5 text-left transition-colors ${
              theme === "light"
                ? "border-[var(--accent)] bg-[var(--selected)]"
                : "border-[var(--border-strong)] bg-[var(--surface-subtle)] hover:bg-[var(--hover)]"
            }`}
          >
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--accent)]">
                <Sun className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              </div>
              <div>
                <p className="text-sm font-semibold text-[var(--text-primary)]">UQZERA Light</p>
                <p className="text-xs text-[var(--text-secondary)]">Charcoal rail & crisp teal</p>
              </div>
            </div>
            {theme === "light" && (
              <Check className="h-4 w-4 shrink-0 text-[var(--accent)]" strokeWidth={2} aria-hidden="true" />
            )}
          </button>
        </div>
      </section>

      {/* 6 Custom Chat Doodle Themes */}
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-[var(--shadow-card)]">
        <div className="mb-3">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            Chat Doodle Themes
          </h3>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Seamless inline-SVG tile wallpapers tuned for crisp readability. You can also override per chat from the header menu.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
          {CHAT_DOODLE_THEMES.map((item) => {
            const active = chatDoodleTheme === item.id;
            const previewStyle = getChatCanvasStyle(item.id, "solid");
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`doodle-theme-${item.id}`}
                onClick={() => setChatDoodleTheme(item.id)}
                aria-pressed={active}
                className={`group flex flex-col overflow-hidden rounded-xl border text-left transition-colors ${
                  active
                    ? "border-[var(--accent)] ring-1 ring-[var(--accent)]/40"
                    : "border-[var(--border-strong)] hover:border-[var(--accent)]/60"
                }`}
              >
                <div
                  className="relative h-16 w-full border-b border-[var(--border)]"
                  style={{
                    backgroundColor: item.previewBg,
                    ...previewStyle,
                  }}
                >
                  {active && (
                    <span className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--on-accent)]">
                      <Check className="h-3 w-3" strokeWidth={2.25} aria-hidden="true" />
                    </span>
                  )}
                </div>
                <div className="bg-[var(--surface-subtle)] px-2.5 py-2">
                  <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                    {item.name}
                  </p>
                  <p className="truncate text-[10px] text-[var(--text-secondary)]">
                    {item.description}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Canvas Texture, Message Density & Text Size */}
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-[var(--shadow-card)] space-y-5">
        <div>
          <div className="mb-2 flex items-center gap-2">
            <Grid className="h-4 w-4 text-[var(--accent)]" strokeWidth={1.75} aria-hidden="true" />
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              Chat Canvas Texture
            </h3>
          </div>
          <div className="inline-flex flex-wrap rounded-xl border border-[var(--border-strong)] bg-[var(--surface-subtle)] p-1">
            {TEXTURE_OPTIONS.map((opt) => {
              const active = canvasTexture === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  data-testid={`canvas-texture-${opt.value}`}
                  onClick={() => setCanvasTexture(opt.value)}
                  aria-pressed={active}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                    active
                      ? "bg-[var(--selected)] text-[var(--accent)] font-semibold"
                      : "text-[var(--text-secondary)] hover:bg-[var(--hover)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 border-t border-[var(--border)] pt-4 sm:grid-cols-2">
          <div>
            <div className="mb-2 flex items-center gap-2">
              <Rows3 className="h-4 w-4 text-[var(--accent)]" strokeWidth={1.75} aria-hidden="true" />
              <p className="text-sm font-medium text-[var(--text-primary)]">Message Density</p>
            </div>
            <div className="inline-flex rounded-xl border border-[var(--border-strong)] bg-[var(--surface-subtle)] p-1">
              {DENSITY_OPTIONS.map((opt) => {
                const active = messageDensity === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    data-testid={`density-${opt.value}`}
                    onClick={() => setMessageDensity(opt.value)}
                    aria-pressed={active}
                    className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                      active
                        ? "bg-[var(--selected)] text-[var(--accent)] font-semibold"
                        : "text-[var(--text-secondary)] hover:bg-[var(--hover)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="mb-2 flex items-center gap-2">
              <Type className="h-4 w-4 text-[var(--accent)]" strokeWidth={1.75} aria-hidden="true" />
              <p className="text-sm font-medium text-[var(--text-primary)]">Text Size</p>
            </div>
            <div className="inline-flex rounded-xl border border-[var(--border-strong)] bg-[var(--surface-subtle)] p-1">
              {TEXT_SIZE_OPTIONS.map((opt) => {
                const active = textSize === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    data-testid={`text-size-${opt.value}`}
                    onClick={() => setTextSize(opt.value)}
                    aria-pressed={active}
                    className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                      active
                        ? "bg-[var(--selected)] text-[var(--accent)] font-semibold"
                        : "text-[var(--text-secondary)] hover:bg-[var(--hover)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* Workspace Controls */}
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-[var(--shadow-card)] space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            Workspace Controls
          </h3>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Tune composer shortcuts, archive behavior, and the local sandbox conversation.
          </p>
        </div>

        {/* Enter Key Behavior */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] pt-4">
          <div className="flex items-start gap-3 min-w-0">
            <CornerDownLeft className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" strokeWidth={1.75} aria-hidden="true" />
            <div>
              <p className="text-sm font-medium text-[var(--text-primary)]">Enter Key Behavior</p>
              <p className="text-xs text-[var(--text-secondary)]">
                Choose whether Enter sends immediately or requires Ctrl/Cmd + Enter.
              </p>
            </div>
          </div>
          <div className="inline-flex rounded-xl border border-[var(--border-strong)] bg-[var(--surface-subtle)] p-1">
            <button
              type="button"
              data-testid="enter-sends"
              onClick={() => setEnterToSend(true)}
              aria-pressed={enterToSend}
              className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                enterToSend
                  ? "bg-[var(--selected)] text-[var(--accent)] font-semibold"
                  : "text-[var(--text-secondary)] hover:bg-[var(--hover)]"
              }`}
            >
              Enter sends
            </button>
            <button
              type="button"
              data-testid="ctrl-enter-sends"
              onClick={() => setEnterToSend(false)}
              aria-pressed={!enterToSend}
              className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                !enterToSend
                  ? "bg-[var(--selected)] text-[var(--accent)] font-semibold"
                  : "text-[var(--text-secondary)] hover:bg-[var(--hover)]"
              }`}
            >
              Ctrl/Cmd + Enter
            </button>
          </div>
        </div>

        {/* Keep Chats Archived */}
        <div className="flex items-center justify-between gap-4 border-t border-[var(--border)] pt-4">
          <div className="flex items-start gap-3 min-w-0">
            <Archive className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" strokeWidth={1.75} aria-hidden="true" />
            <div>
              <p className="text-sm font-medium text-[var(--text-primary)]">Keep Chats Archived</p>
              <p className="text-xs text-[var(--text-secondary)]">
                Keep archived threads tucked away even when new messages arrive.
              </p>
            </div>
          </div>
          <ToggleSwitch
            checked={keepChatsArchived}
            onChange={() => setKeepChatsArchived(!keepChatsArchived)}
            label="Toggle Keep Chats Archived"
            testId="toggle-keep-archived"
          />
        </div>

        {/* UQZERA Sandbox Visibility */}
        <div className="flex items-center justify-between gap-4 border-t border-[var(--border)] pt-4">
          <div className="flex items-start gap-3 min-w-0">
            <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" strokeWidth={1.75} aria-hidden="true" />
            <div>
              <p className="text-sm font-medium text-[var(--text-primary)]">Show UQZERA Sandbox</p>
              <p className="text-xs text-[var(--text-secondary)]">
                Show or hide the built-in local demo conversation in your Chats list.
              </p>
            </div>
          </div>
          <ToggleSwitch
            checked={showSandboxChat}
            onChange={() => setShowSandboxChat(!showSandboxChat)}
            label="Toggle UQZERA Sandbox visibility"
            testId="toggle-sandbox-chat"
          />
        </div>

        {/* Monospace Keys */}
        <div className="flex items-center justify-between gap-4 border-t border-[var(--border)] pt-4">
          <div className="flex items-start gap-3 min-w-0">
            <Code2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" strokeWidth={1.75} aria-hidden="true" />
            <div>
              <p className="text-sm font-medium text-[var(--text-primary)]">Monospace Keys & IDs</p>
              <p className="text-xs text-[var(--text-secondary)]">
                Display Share IDs and fingerprints in JetBrains Mono.
              </p>
            </div>
          </div>
          <ToggleSwitch
            checked={monospaceKeys}
            onChange={() => setMonospaceKeys(!monospaceKeys)}
            label="Toggle monospace keys"
          />
        </div>
      </section>

      <AppearancePrecisionControls />
    </div>
  );
}

function AppearancePrecisionControls() {
  const accentPreset = useSettingsStore((s) => s.accentPreset);
  const setAccentPreset = useSettingsStore((s) => s.setAccentPreset);
  const routeTransitionStyle = useSettingsStore((s) => s.routeTransitionStyle);
  const setRouteTransitionStyle = useSettingsStore((s) => s.setRouteTransitionStyle);
  const wallpaperOpacity = useSettingsStore((s) => s.wallpaperOpacity);
  const setWallpaperOpacity = useSettingsStore((s) => s.setWallpaperOpacity);
  const timestampFormat = useSettingsStore((s) => s.timestampFormat);
  const setTimestampFormat = useSettingsStore((s) => s.setTimestampFormat);

  const sampleTime = timestampFormat === "24h" ? "15:07" : "3:07 PM";

  return (
    <section
      data-testid="appearance-precision-controls"
      className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-[var(--shadow-card)] space-y-5"
    >
      <div>
        <h3 className="text-sm font-semibold text-[var(--text-primary)]">
          Live Thread Preview & Accents
        </h3>
        <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
          Tune accent color, wallpaper opacity, route transitions, and timestamp format.
        </p>
      </div>

      {/* Live Mini-Thread Preview */}
      <div
        data-testid="appearance-live-preview"
        className="rounded-xl border border-[var(--border)] bg-[var(--bg-canvas)] p-3.5 space-y-2 transition-colors duration-200"
      >
        <div className="flex justify-start">
          <div className="max-w-[78%] rounded-2xl rounded-tl-sm border border-[var(--bubble-in-border)] bg-[var(--bubble-in)] px-3 py-1.5 text-xs text-[var(--text-primary)]">
            <p>Keys verified on both devices.</p>
            <span className="mt-0.5 block text-right text-[10px] tabular-nums text-[var(--text-secondary)]">
              {sampleTime}
            </span>
          </div>
        </div>
        <div className="flex justify-end">
          <div className="max-w-[78%] rounded-2xl rounded-tr-sm border border-[var(--bubble-out-border)] bg-[var(--bubble-out)] px-3 py-1.5 text-xs text-[var(--bubble-out-text)]">
            <p>Blind relay active with zero storage.</p>
            <span className="mt-0.5 inline-flex w-full items-center justify-end gap-1 text-[10px] tabular-nums text-[var(--text-secondary)]">
              <span>{sampleTime}</span>
              <StatusTickSvg status="read" />
            </span>
          </div>
        </div>
      </div>

      {/* Accent Preset */}
      <div className="space-y-2">
        <p className="text-xs font-medium text-[var(--text-primary)]">Accent Preset</p>
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              ["emerald", "Emerald", "#10B981"],
              ["teal", "Teal", "#0F766E"],
              ["cyan", "Cyan Slate", "#0EA5E9"],
            ] as [AccentPreset, string, string][]
          ).map(([id, label, swatch]) => (
            <button
              key={id}
              type="button"
              data-testid={`accent-preset-${id}`}
              aria-pressed={accentPreset === id}
              onClick={() => setAccentPreset(id)}
              className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium transition-colors ${
                accentPreset === id
                  ? "border-[var(--accent-border)] bg-[var(--selected)] text-[var(--accent)]"
                  : "border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              <span
                aria-hidden="true"
                className="h-2.5 w-2.5 rounded-full shrink-0"
                style={{ backgroundColor: swatch }}
              />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Route Transition Style */}
      <div className="space-y-2 border-t border-[var(--border)] pt-4">
        <p className="text-xs font-medium text-[var(--text-primary)]">Route Transition Style</p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {(
            [
              ["shield-slide", "Shield Loader + Slide"],
              ["directional-slide", "Directional Slide"],
              ["instant", "Instant"],
            ] as [RouteTransitionStyle, string][]
          ).map(([styleId, label]) => (
            <button
              key={styleId}
              type="button"
              data-testid={`transition-style-${styleId}`}
              aria-pressed={routeTransitionStyle === styleId}
              onClick={() => setRouteTransitionStyle(styleId)}
              className={`rounded-xl border px-3 py-2 text-xs font-medium transition-colors ${
                routeTransitionStyle === styleId
                  ? "border-[var(--accent-border)] bg-[var(--selected)] text-[var(--accent)]"
                  : "border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Wallpaper Opacity & Timestamp Format */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border-t border-[var(--border)] pt-4">
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-[var(--text-primary)]">Wallpaper Opacity</span>
            <span className="font-mono tabular-nums text-[var(--text-secondary)]">
              {Math.round(wallpaperOpacity * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={0.02}
            max={0.12}
            step={0.01}
            value={wallpaperOpacity}
            onChange={(e) => setWallpaperOpacity(Number(e.target.value))}
            aria-label="Wallpaper opacity"
            className="w-full accent-[var(--accent)]"
          />
        </div>

        <div className="space-y-2">
          <p className="text-xs font-medium text-[var(--text-primary)]">Timestamp Style</p>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ["12h", "12-hour"],
                ["24h", "24-hour"],
              ] as [TimestampFormat, string][]
            ).map(([fmt, label]) => (
              <button
                key={fmt}
                type="button"
                aria-pressed={timestampFormat === fmt}
                onClick={() => setTimestampFormat(fmt)}
                className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors ${
                  timestampFormat === fmt
                    ? "border-[var(--accent-border)] bg-[var(--selected)] text-[var(--accent)]"
                    : "border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
