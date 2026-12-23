"use client";

import { useEffect, useMemo, useState, type CSSProperties } from "react";
import QRCode from "qrcode";
import { KeyIcon } from "./outline/KeyIcon";
import { useSettingsStore } from "../../store/useSettingsStore";

type QRThemeMode = "dark" | "light";

const QR_PALETTES: Record<
  QRThemeMode,
  {
    bg: string;
    fg: string;
    finder: string;
    border: string;
    keyBg: string;
    keyBorder: string;
    keyFg: string;
    surfaceClass: string;
  }
> = {
  dark: {
    bg: "#08090C",
    fg: "#E6FFF6",
    finder: "#10B981",
    border: "rgba(16, 185, 129, 0.34)",
    keyBg: "#111318",
    keyBorder: "rgba(16, 185, 129, 0.34)",
    keyFg: "#10B981",
    surfaceClass: "bg-[#08090C]",
  },
  light: {
    bg: "#FFFFFF",
    fg: "#08090C",
    finder: "#0F766E",
    border: "#CBD5E1",
    keyBg: "#FFFFFF",
    keyBorder: "rgba(15, 118, 110, 0.32)",
    keyFg: "#0F766E",
    surfaceClass: "bg-white",
  },
};

const HIGH_CONTRAST_PALETTE = {
  bg: "#FFFFFF",
  fg: "#08090C",
  finder: "#08090C",
  border: "rgba(16, 185, 129, 0.34)",
  keyBg: "#FFFFFF",
  keyBorder: "#CBD5E1",
  keyFg: "#0F766E",
  surfaceClass: "bg-white",
};

const QUIET_ZONE_MODULES = 4;

function isFinderCell(row: number, col: number, count: number): boolean {
  const inTop = row < 7;
  const inLeft = col < 7;
  const inRight = col >= count - 7;
  const inBottom = row >= count - 7;
  return (inTop && inLeft) || (inTop && inRight) || (inBottom && inLeft);
}

function roundedSquarePath(x: number, y: number, side: number, radius: number): string {
  const straight = side - radius * 2;
  return `M${(x + radius).toFixed(2)},${y.toFixed(2)}h${straight.toFixed(2)}a${radius},${radius} 0 0 1 ${radius},${radius}v${straight.toFixed(2)}a${radius},${radius} 0 0 1 -${radius},${radius}h-${straight.toFixed(2)}a${radius},${radius} 0 0 1 -${radius},-${radius}v-${straight.toFixed(2)}a${radius},${radius} 0 0 1 ${radius},-${radius}z`;
}

export interface BoxQRCodeProps {
  payload: string;
  size?: number;
  className?: string;
  highContrast?: boolean;
}

export default function BoxQRCode({
  payload,
  size = 256,
  className = "",
  highContrast = false,
}: BoxQRCodeProps) {
  const storeTheme = useSettingsStore((s) => s.theme);
  const [domTheme, setDomTheme] = useState<QRThemeMode | null>(null);

  useEffect(() => {
    if (typeof document === "undefined") return;
    const syncThemeAttr = () => {
      const attr = document.documentElement.getAttribute("data-theme");
      if (attr === "light" || attr === "dark") {
        setDomTheme(attr);
      }
    };
    syncThemeAttr();
    const observer = new MutationObserver(syncThemeAttr);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    return () => observer.disconnect();
  }, []);

  const themeMode: QRThemeMode = domTheme ?? (storeTheme === "light" ? "light" : "dark");
  const palette = highContrast ? HIGH_CONTRAST_PALETTE : QR_PALETTES[themeMode];

  const qrModel = useMemo(() => {
    if (!payload) return null;
    try {
      const qr = QRCode.create(payload, { errorCorrectionLevel: "H" });
      const count = qr.modules.size;
      const total = count + QUIET_ZONE_MODULES * 2;

      // Center cutout (~18-20% of QR width, odd module count for exact symmetry, safe under EC Level H 30% redundancy)
      let cutoutModules = Math.round(total * 0.195);
      if (cutoutModules % 2 === 0) cutoutModules += 1;
      cutoutModules = Math.max(5, Math.min(cutoutModules, Math.floor(count * 0.22)));
      if (cutoutModules % 2 === 0) cutoutModules -= 1;

      const cutoutStart = Math.floor((count - cutoutModules) / 2);
      const cutoutEnd = cutoutStart + cutoutModules - 1;

      const segments: string[] = [];
      const moduleSide = 0.9;
      const moduleInset = (1 - moduleSide) / 2;
      const moduleRadius = 0.25;

      for (let r = 0; r < count; r += 1) {
        for (let c = 0; c < count; c += 1) {
          if (isFinderCell(r, c, count)) continue;
          if (r >= cutoutStart && r <= cutoutEnd && c >= cutoutStart && c <= cutoutEnd) continue;
          if (!qr.modules.get(r, c)) continue;
          segments.push(
            roundedSquarePath(
              c + QUIET_ZONE_MODULES + moduleInset,
              r + QUIET_ZONE_MODULES + moduleInset,
              moduleSide,
              moduleRadius,
            ),
          );
        }
      }

      const finders: Array<{ x: number; y: number; key: string }> = [
        { x: QUIET_ZONE_MODULES, y: QUIET_ZONE_MODULES, key: "tl" },
        { x: QUIET_ZONE_MODULES + count - 7, y: QUIET_ZONE_MODULES, key: "tr" },
        { x: QUIET_ZONE_MODULES, y: QUIET_ZONE_MODULES + count - 7, key: "bl" },
      ];

      return {
        total,
        modulesPath: segments.join(""),
        finders,
        cutoutPercent: (cutoutModules / total) * 100,
      };
    } catch {
      return null;
    }
  }, [payload]);

  if (!payload || !qrModel) return null;

  const qrCssVars: CSSProperties & Record<`--${string}`, string> = {
    width: size,
    height: size,
    maxWidth: "100%",
    maxHeight: "100%",
    "--qr-bg": palette.bg,
    "--qr-fg": palette.fg,
    "--qr-finder": palette.finder,
    "--qr-border": palette.border,
    "--qr-key-bg": palette.keyBg,
    "--qr-key-border": palette.keyBorder,
    "--qr-key-fg": palette.keyFg,
    backgroundColor: "var(--qr-bg)",
    borderColor: "var(--qr-border)",
  };

  const keyIconSize = Math.max(12, Math.round(size * 0.105));

  return (
    <div
      data-qr-box="true"
      data-qr-ec="H"
      data-qr-theme={themeMode}
      role="img"
      aria-label="UQZERA Share ID QR code"
      className={`relative flex shrink-0 items-center justify-center overflow-hidden rounded-2xl border p-2.5 ${palette.surfaceClass} ${className}`.trim()}
      style={qrCssVars}
    >
      <div className="relative h-full w-full">
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox={`0 0 ${qrModel.total} ${qrModel.total}`}
          className="block h-full w-full"
          shapeRendering="geometricPrecision"
          aria-hidden="true"
        >
          <rect width={qrModel.total} height={qrModel.total} fill="var(--qr-bg)" />

          {qrModel.finders.map((finder) => (
            <g key={finder.key}>
              <rect
                x={finder.x + 0.5}
                y={finder.y + 0.5}
                width={6}
                height={6}
                rx={1.35}
                fill="none"
                stroke="var(--qr-finder)"
                strokeWidth={1}
              />
              <rect
                x={finder.x + 2}
                y={finder.y + 2}
                width={3}
                height={3}
                rx={0.7}
                fill="var(--qr-finder)"
              />
            </g>
          ))}

          <path d={qrModel.modulesPath} fill="var(--qr-fg)" />
        </svg>

        <div
          className="pointer-events-none absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-xl border"
          style={{
            width: `${qrModel.cutoutPercent.toFixed(2)}%`,
            height: `${qrModel.cutoutPercent.toFixed(2)}%`,
            backgroundColor: "var(--qr-key-bg)",
            borderColor: "var(--qr-key-border)",
          }}
        >
          <KeyIcon
            data-testid="qr-center-key"
            size={keyIconSize}
            strokeWidth={2.2}
            style={{ color: "var(--qr-key-fg)" }}
          />
        </div>
      </div>
    </div>
  );
}
