import type { CSSProperties } from "react";
import type { CanvasTextureMode, ChatDoodleTheme } from "../store/useSettingsStore";

export interface DoodleThemeMeta {
  id: ChatDoodleTheme;
  name: string;
  description: string;
  previewBg: string;
  accent: string;
  stroke: string;
  tileSvg: string;
}

function encodeSvgDataUri(svg: string): string {
  return `url("data:image/svg+xml,${encodeURIComponent(svg.replace(/\s+/g, " ").trim())}")`;
}

export const CHAT_DOODLE_THEMES: DoodleThemeMeta[] = [
  {
    id: "none",
    name: "None",
    description: "Clean solid canvas",
    previewBg: "var(--canvas)",
    accent: "var(--accent)",
    stroke: "none",
    tileSvg: "",
  },
  {
    id: "obsidian-emerald",
    name: "Obsidian Emerald",
    description: "Shields, keyholes, keys, locks & planes",
    previewBg: "#0A0D14",
    accent: "#10B981",
    stroke: "#10B981",
    tileSvg: `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 160 160" fill="none" stroke="#10B981" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" opacity="0.11"><path d="M24 16l12 4v10c0 8-5 14-12 16-7-2-12-8-12-16V20l12-4z"/><circle cx="24" cy="28" r="2.2"/><path d="M98 24a6 6 0 1 0 0 12 6 6 0 0 0 0-12zm6 6h14m-5 0v4m4-4v3"/><rect x="118" y="88" width="18" height="14" rx="3"/><path d="M122 88v-4a5 5 0 0 1 10 0v4"/><path d="M22 108l24-10-8 22-5-8-11-4z"/><circle cx="80" cy="126" r="8"/><path d="M77 126h6m-3-3v6"/></svg>`,
  },
  {
    id: "cyber-cyan",
    name: "Cyber Cyan",
    description: "Binary, nodes, locks, envelopes & waves",
    previewBg: "#07111F",
    accent: "#22D3EE",
    stroke: "#22D3EE",
    tileSvg: `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 160 160" fill="none" stroke="#22D3EE" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" opacity="0.11"><circle cx="24" cy="26" r="3"/><circle cx="48" cy="18" r="3"/><circle cx="44" cy="42" r="3"/><path d="M27 25l18-6m-18 9l14 12m6-19l-2 18"/><rect x="102" y="20" width="24" height="16" rx="2"/><path d="M102 22l12 8 12-8"/><path d="M20 112c6-6 14-6 20 0m-16 6c4-4 8-4 12 0"/><rect x="108" y="102" width="18" height="14" rx="3"/><path d="M112 102v-4a5 5 0 0 1 10 0v4"/><path d="M72 72v12m8-12h6v12h-6z"/></svg>`,
  },
  {
    id: "midnight-magenta",
    name: "Midnight Magenta",
    description: "Hearts, stars, soundwaves, keys & bubbles",
    previewBg: "#120B16",
    accent: "#F472B6",
    stroke: "#F472B6",
    tileSvg: `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 160 160" fill="none" stroke="#F472B6" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" opacity="0.11"><path d="M30 36s-11-7-11-15a6 6 0 0 1 11-3 6 6 0 0 1 11 3c0 8-11 15-11 15z"/><path d="M116 18l3 7 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1 3-7z"/><path d="M20 104v8m6-12v16m6-20v24m6-16v12m6-8v4"/><path d="M102 106a10 8 0 1 1 16 6l2 5-6-2a10 8 0 0 1-12-9z"/><circle cx="78" cy="74" r="5"/><path d="M83 74h11m-4 0v4"/></svg>`,
  },
  {
    id: "swiss-mint",
    name: "Swiss Mint",
    description: "Notebooks, keys, locks, clocks & leaves",
    previewBg: "#ECFDF5",
    accent: "#0F766E",
    stroke: "#0F766E",
    tileSvg: `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 160 160" fill="none" stroke="#0F766E" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" opacity="0.12"><rect x="18" y="18" width="18" height="22" rx="3"/><path d="M23 25h8m-8 5h8m-8 5h5"/><circle cx="116" cy="28" r="10"/><path d="M116 23v5l3 3"/><path d="M28 118c0-10 8-16 18-16 0 10-8 16-18 16zm0 0l12-10"/><rect x="108" y="102" width="18" height="14" rx="3"/><path d="M112 102v-4a5 5 0 0 1 10 0v4"/><circle cx="74" cy="72" r="5"/><path d="M79 72h12m-4 0v4"/></svg>`,
  },
  {
    id: "amber-sand",
    name: "Amber Sand",
    description: "Lightbulbs, books, keys, clouds & stars",
    previewBg: "#FFFBEB",
    accent: "#B45309",
    stroke: "#B45309",
    tileSvg: `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 160 160" fill="none" stroke="#B45309" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" opacity="0.12"><path d="M28 18a8 8 0 0 0-5 14v4h10v-4a8 8 0 0 0-5-14zm-3 22h6"/><path d="M104 20h14a4 4 0 0 1 4 4v14h-18V20zm18 4h12v14h-12"/><path d="M22 114a6 6 0 0 1 2-12 8 8 0 0 1 15 1 5 5 0 0 1 1 11H22z"/><path d="M118 102l2.5 5.5 6 .8-4.5 4.2 1.2 6-5.2-2.8-5.2 2.8 1.2-6-4.5-4.2 6-.8L118 102z"/><circle cx="76" cy="74" r="5"/><path d="M81 74h11m-4 0v4"/></svg>`,
  },
  {
    id: "classic-teal",
    name: "Classic Teal",
    description: "Dense messenger doodles: cameras, locks & bubbles",
    previewBg: "#091B1E",
    accent: "#10B981",
    stroke: "#10B981",
    tileSvg: `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144" fill="none" stroke="#10B981" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" opacity="0.12"><rect x="14" y="18" width="22" height="16" rx="3"/><circle cx="25" cy="26" r="4"/><rect x="94" y="16" width="16" height="13" rx="3"/><path d="M98 16v-3a4 4 0 0 1 8 0v3"/><path d="M20 96a10 8 0 1 1 16 6l2 5-6-2a10 8 0 0 1-12-9z"/><rect x="96" y="88" width="10" height="16" rx="5"/><path d="M92 98a9 9 0 0 0 18 0m-9 9v5"/><path d="M62 58l16-6-5 15-4-5-7-4z"/></svg>`,
  },
];

export function getDoodleThemeMeta(id: ChatDoodleTheme): DoodleThemeMeta {
  return CHAT_DOODLE_THEMES.find((t) => t.id === id) ?? CHAT_DOODLE_THEMES[0];
}

export function getChatCanvasStyle(
  doodleTheme: ChatDoodleTheme,
  texture: CanvasTextureMode,
): CSSProperties {
  const images: string[] = [];
  const sizes: string[] = [];

  if (doodleTheme !== "none") {
    const meta = getDoodleThemeMeta(doodleTheme);
    if (meta.tileSvg) {
      images.push(encodeSvgDataUri(meta.tileSvg));
      sizes.push(doodleTheme === "classic-teal" ? "144px 144px" : "160px 160px");
    }
  }

  if (texture === "dots") {
    images.push("radial-gradient(var(--border-strong) 1px, transparent 1px)");
    sizes.push("18px 18px");
  } else if (texture === "grid") {
    images.push(
      "linear-gradient(to right, var(--border) 1px, transparent 1px)",
      "linear-gradient(to bottom, var(--border) 1px, transparent 1px)",
    );
    sizes.push("28px 28px", "28px 28px");
  }

  if (images.length === 0) {
    return {};
  }

  return {
    backgroundImage: images.join(", "),
    backgroundSize: sizes.join(", "),
    backgroundRepeat: "repeat",
  };
}
