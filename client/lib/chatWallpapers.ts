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

// 16 distinct 24x24 privacy, messaging & tech outline motifs (thin 1.15px stroke).
const MOTIFS: Record<string, string> = {
  lock: `<rect x="5" y="11" width="14" height="10" rx="2.2"/><path d="M8 11V7.5a4 4 0 0 1 8 0V11"/><circle cx="12" cy="16" r="1.1"/>`,
  key: `<circle cx="8" cy="12" r="4"/><path d="M12 12h9m-3 0v3m-3-3v2.5"/>`,
  shield: `<path d="M12 3l7.5 2.8V12c0 4.8-3.2 8.2-7.5 9.5C7.7 20.2 4.5 16.8 4.5 12V5.8L12 3z"/><path d="M9.2 12.2l1.9 1.9 3.8-4"/>`,
  bubble: `<path d="M4.5 11.2c0-3.7 3.4-6.7 7.5-6.7s7.5 3 7.5 6.7-3.4 6.7-7.5 6.7c-1.2 0-2.4-.3-3.4-.7L4.5 18.8l1.2-3.3a6.2 6.2 0 0 1-1.2-4.3z"/><path d="M9 11h6m-6 2.8h4"/>`,
  checks: `<path d="M3.5 12.5l3.2 3.2L13.5 9"/><path d="M9.5 12.5l3.2 3.2L20 8.5"/>`,
  plane: `<path d="M3.5 11.5L20.5 4.5 16 19.5l-4.2-5.2-8.3-2.8z"/><path d="M20.5 4.5L11.8 14.3"/>`,
  signal: `<path d="M5 17a9 9 0 0 1 14 0"/><path d="M7.8 14.5a5.5 5.5 0 0 1 8.4 0"/><circle cx="12" cy="18" r="1.2"/>`,
  clock: `<circle cx="12" cy="12" r="8"/><path d="M12 7.5V12l3.2 2"/>`,
  terminal: `<path d="M7 8l-4 4 4 4"/><path d="M17 8l4 4-4 4"/><path d="M13.5 6.5l-3 11"/>`,
  sparkle: `<path d="M12 3.5l1.8 5.2 5.2 1.8-5.2 1.8L12 17.5l-1.8-5.2-5.2-1.8 5.2-1.8L12 3.5z"/>`,
  crescent: `<path d="M17.5 14.8A7 7 0 0 1 9.2 6.5a7.2 7.2 0 1 0 8.3 8.3z"/>`,
  pin: `<path d="M15 4l5 5-3.5 2-2.5 5.5-2.5-2.5-5.5 5.5 5.5-5.5L9 11.5 14.5 9 15 4z"/>`,
  folder: `<path d="M3.5 7.5a2 2 0 0 1 2-2H10l2 2h6.5a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2V7.5z"/>`,
  qr: `<rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><path d="M14 14h2.5v2.5H14zm3.5 3.5H20V20h-2.5zm0-3.5H20v2"/>`,
  envelope: `<rect x="3.5" y="6" width="17" height="12" rx="2"/><path d="M4.2 7.2L12 13l7.8-5.8"/>`,
  nodes: `<circle cx="6" cy="7" r="2"/><circle cx="18" cy="6" r="2"/><circle cx="16" cy="18" r="2"/><circle cx="6" cy="17" r="1.8"/><path d="M8 6.8l8-.6m1.5 2l-1 7.8m-2.5 1.5l-6.2-.5M6.5 9l-.4 6.2"/>`,
};

// Organically scattered placements across a 512x512 seamless tile (36 motifs).
const PLACEMENTS: Array<[keyof typeof MOTIFS, number, number, number, number]> = [
  ["shield", 28, 26, -14, 1.05],
  ["bubble", 104, 18, 12, 0.96],
  ["key", 184, 34, -22, 0.92],
  ["plane", 268, 22, 16, 1.0],
  ["lock", 352, 30, -10, 0.95],
  ["terminal", 434, 24, 18, 0.98],
  ["sparkle", 488, 66, 8, 0.84],

  ["clock", 54, 96, 14, 0.95],
  ["qr", 140, 88, -8, 0.92],
  ["signal", 224, 98, 20, 0.96],
  ["crescent", 308, 90, -18, 0.9],
  ["folder", 392, 96, 11, 0.94],
  ["checks", 464, 126, -16, 1.0],

  ["envelope", 22, 168, -12, 0.96],
  ["nodes", 98, 164, 16, 0.98],
  ["pin", 182, 174, -20, 0.9],
  ["bubble", 266, 160, 9, 1.06],
  ["key", 346, 172, 22, 0.94],
  ["shield", 424, 176, -12, 0.98],

  ["lock", 60, 240, 15, 1.0],
  ["sparkle", 142, 236, -10, 0.88],
  ["clock", 216, 244, 18, 0.92],
  ["plane", 302, 234, -14, 1.04],
  ["terminal", 386, 246, 12, 0.96],
  ["qr", 466, 242, -18, 0.92],

  ["checks", 26, 314, 10, 1.02],
  ["folder", 108, 318, -16, 0.94],
  ["shield", 192, 310, 14, 1.0],
  ["envelope", 274, 322, -12, 0.95],
  ["signal", 356, 312, 20, 0.96],
  ["crescent", 438, 320, -15, 0.92],

  ["nodes", 64, 392, -18, 0.96],
  ["key", 148, 398, 12, 0.98],
  ["bubble", 232, 390, -10, 1.02],
  ["lock", 318, 400, 18, 0.96],
  ["pin", 402, 392, -14, 0.92],
  ["plane", 476, 404, 12, 0.94],

  ["clock", 32, 466, -8, 0.94],
  ["terminal", 116, 470, 16, 0.95],
  ["qr", 204, 464, -14, 0.92],
  ["sparkle", 288, 472, 20, 0.88],
  ["checks", 368, 466, -12, 1.0],
  ["envelope", 452, 470, 14, 0.94],
];

// Micro-fillers (dots, tiny rings, short dashes, plus crosses) to eliminate empty corridors.
const FILLERS: string = [
  // Tiny dots
  [76, 48], [156, 56], [244, 62], [332, 56], [414, 64], [494, 22],
  [24, 134], [116, 132], [202, 138], [288, 132], [374, 138], [456, 84],
  [74, 206], [158, 204], [246, 208], [330, 204], [412, 212], [496, 198],
  [26, 278], [112, 280], [198, 276], [284, 282], [372, 278], [454, 286],
  [78, 356], [164, 358], [250, 354], [336, 360], [420, 356], [496, 352],
  [30, 430], [118, 434], [206, 432], [292, 436], [378, 432], [464, 438],
]
  .map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.25" fill="currentColor" stroke="none"/>`)
  .join("");

const RINGS_AND_CROSSES: string = [
  // Micro rings
  `<circle cx="64" cy="18" r="3"/>`,
  `<circle cx="228" cy="54" r="2.6"/>`,
  `<circle cx="382" cy="58" r="3"/>`,
  `<circle cx="170" cy="134" r="2.8"/>`,
  `<circle cx="340" cy="130" r="2.6"/>`,
  `<circle cx="96" cy="210" r="3"/>`,
  `<circle cx="268" cy="204" r="2.6"/>`,
  `<circle cx="442" cy="214" r="3"/>`,
  `<circle cx="152" cy="284" r="2.6"/>`,
  `<circle cx="328" cy="286" r="3"/>`,
  `<circle cx="62" cy="356" r="2.8"/>`,
  `<circle cx="238" cy="354" r="2.6"/>`,
  `<circle cx="406" cy="360" r="3"/>`,
  `<circle cx="172" cy="434" r="2.8"/>`,
  `<circle cx="348" cy="434" r="2.6"/>`,
  // Micro plus crosses
  `<path d="M142 36v6m-3-3h6"/>`,
  `<path d="M312 46v6m-3-3h6"/>`,
  `<path d="M482 162v6m-3-3h6"/>`,
  `<path d="M36 206v6m-3-3h6"/>`,
  `<path d="M242 282v6m-3-3h6"/>`,
  `<path d="M416 286v6m-3-3h6"/>`,
  `<path d="M138 358v6m-3-3h6"/>`,
  `<path d="M308 360v6m-3-3h6"/>`,
  `<path d="M84 438v6m-3-3h6"/>`,
  `<path d="M258 438v6m-3-3h6"/>`,
  `<path d="M428 436v6m-3-3h6"/>`,
  // Micro angled dashes
  `<path d="M192 64l6-3"/>`,
  `<path d="M362 198l6 3"/>`,
  `<path d="M86 282l6-3"/>`,
  `<path d="M294 198l5 4"/>`,
  `<path d="M466 352l6-3"/>`,
  `<path d="M194 494l6 3"/>`,
].join("");

function buildDenseDoodleTile(stroke: string, opacity: number): string {
  const items = PLACEMENTS.map(([name, x, y, rot, scale]) => {
    const body = MOTIFS[name];
    return `<g transform="translate(${x} ${y}) rotate(${rot} 12 12) scale(${scale})">${body}</g>`;
  }).join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512" fill="none" stroke="${stroke}" color="${stroke}" stroke-width="1.15" stroke-linecap="round" stroke-linejoin="round" opacity="${opacity}">${items}${FILLERS}${RINGS_AND_CROSSES}</svg>`;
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
    description: "Dense privacy & messaging doodles in emerald",
    previewBg: "#080C14",
    accent: "#10B981",
    stroke: "#10B981",
    tileSvg: buildDenseDoodleTile("#10B981", 0.055),
  },
  {
    id: "cyber-cyan",
    name: "Cyber Cyan",
    description: "Dense network & cipher doodles in cyan",
    previewBg: "#07111F",
    accent: "#22D3EE",
    stroke: "#22D3EE",
    tileSvg: buildDenseDoodleTile("#22D3EE", 0.055),
  },
  {
    id: "midnight-magenta",
    name: "Midnight Slate",
    description: "Dense neutral slate outline doodles",
    previewBg: "#0A0D14",
    accent: "#94A3B8",
    stroke: "#94A3B8",
    tileSvg: buildDenseDoodleTile("#94A3B8", 0.05),
  },
  {
    id: "swiss-mint",
    name: "Swiss Mint",
    description: "Crisp teal outline doodles for light mode",
    previewBg: "#F3F4F6",
    accent: "#0F766E",
    stroke: "#0F766E",
    tileSvg: buildDenseDoodleTile("#0F766E", 0.065),
  },
  {
    id: "amber-sand",
    name: "Amber Sand",
    description: "Warm sand outline doodles for light mode",
    previewBg: "#FFFBEB",
    accent: "#B45309",
    stroke: "#B45309",
    tileSvg: buildDenseDoodleTile("#B45309", 0.06),
  },
  {
    id: "classic-teal",
    name: "Classic Teal",
    description: "Dense WhatsApp-style teal messaging doodles",
    previewBg: "#080C14",
    accent: "#0F766E",
    stroke: "#10B981",
    tileSvg: buildDenseDoodleTile("#10B981", 0.065),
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
      sizes.push("512px 512px");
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
