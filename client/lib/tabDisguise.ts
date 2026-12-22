import type { TabDisguisePreset } from "../store/useSettingsStore";

export interface TabDisguiseConfig {
  id: TabDisguisePreset;
  label: string;
  title: string;
  faviconHref: string;
}

function makeFaviconDataUri(svgMarkup: string): string {
  return `data:image/svg+xml,${encodeURIComponent(svgMarkup)}`;
}

export const TAB_DISGUISE_PRESETS: Record<TabDisguisePreset, TabDisguiseConfig> = {
  uqzera: {
    id: "uqzera",
    label: "UQZERA",
    title: "UQZERA",
    faviconHref: "/favicon.ico",
  },
  notes: {
    id: "notes",
    label: "Notes",
    title: "Notes - Scratchpad",
    faviconHref: makeFaviconDataUri(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#F59E0B"/><path d="M9 11h14M9 16h14M9 21h9" stroke="#FFFFFF" stroke-width="2.5" stroke-linecap="round"/></svg>',
    ),
  },
  workspace: {
    id: "workspace",
    label: "Workspace",
    title: "Workspace - Dashboard",
    faviconHref: makeFaviconDataUri(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#3B82F6"/><rect x="7" y="7" width="8" height="8" rx="2" fill="#FFFFFF"/><rect x="17" y="7" width="8" height="8" rx="2" fill="#FFFFFF" opacity="0.75"/><rect x="7" y="17" width="8" height="8" rx="2" fill="#FFFFFF" opacity="0.75"/><rect x="17" y="17" width="8" height="8" rx="2" fill="#FFFFFF"/></svg>',
    ),
  },
  docs: {
    id: "docs",
    label: "Docs",
    title: "Docs - Untitled Document",
    faviconHref: makeFaviconDataUri(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#2563EB"/><path d="M10 8h9l5 5v11a2 2 0 0 1-2 2H10a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2z" fill="#FFFFFF"/><path d="M12 16h8M12 20h6" stroke="#2563EB" stroke-width="2" stroke-linecap="round"/></svg>',
    ),
  },
};

export function applyTabDisguise(preset: TabDisguisePreset): TabDisguiseConfig {
  const config = TAB_DISGUISE_PRESETS[preset] ?? TAB_DISGUISE_PRESETS.uqzera;
  if (typeof document === "undefined") {
    return config;
  }

  document.title = config.title;

  let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (!link) {
    link = document.createElement("link");
    link.rel = "icon";
    document.head.appendChild(link);
  }
  link.href = config.faviconHref;
  return config;
}
