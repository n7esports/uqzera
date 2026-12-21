"use client";

import { create } from "zustand";
import { persist, createJSONStorage, type StateStorage } from "zustand/middleware";

export type ThemeMode = "dark" | "light";
export type DensityMode = "standard" | "compact";
export type CornerMode = "rounded" | "crisp";

export type TabDisguisePreset = "uqzera" | "notes" | "workspace" | "docs";
export type DefaultTtlPreset = "off" | "5m" | "1h" | "24h";
export type ChatDoodleTheme =
  | "none"
  | "obsidian-emerald"
  | "cyber-cyan"
  | "midnight-magenta"
  | "swiss-mint"
  | "amber-sand"
  | "classic-teal";
export type CanvasTextureMode = "solid" | "dots" | "grid";
export type MessageDensityMode = "compact" | "default" | "comfortable";
export type TextSizeMode = "sm" | "md" | "lg";
export type AutoPurgeDays = 0 | 7 | 30 | 90;

export const DEFAULT_TTL_SECONDS: Record<DefaultTtlPreset, number> = {
  off: 0,
  "5m": 300,
  "1h": 3600,
  "24h": 86400,
};

const safeLocalStorage: StateStorage = {
  getItem: (name: string): string | null => {
    if (typeof window === "undefined") return null;
    try {
      return window.localStorage.getItem(name);
    } catch {
      return null;
    }
  },
  setItem: (name: string, value: string): void => {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(name, value);
    } catch {
      // Ignore storage quota / private mode errors
    }
  },
  removeItem: (name: string): void => {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.removeItem(name);
    } catch {
      // Ignore storage errors
    }
  },
};

export interface SettingsState {
  // Theme
  theme: ThemeMode;
  setTheme: (_theme: ThemeMode) => void;

  // Layout (legacy + new)
  density: DensityMode;
  setDensity: (_density: DensityMode) => void;
  corners: CornerMode;
  setCorners: (_corners: CornerMode) => void;
  monospaceKeys: boolean;
  setMonospaceKeys: (_enabled: boolean) => void;

  // Appearance (Phase 3)
  chatDoodleTheme: ChatDoodleTheme;
  setChatDoodleTheme: (_theme: ChatDoodleTheme) => void;
  perChatDoodleTheme: Record<string, ChatDoodleTheme>;
  setChatDoodleOverride: (_chatId: string, _theme: ChatDoodleTheme | null) => void;
  canvasTexture: CanvasTextureMode;
  setCanvasTexture: (_texture: CanvasTextureMode) => void;
  messageDensity: MessageDensityMode;
  setMessageDensity: (_density: MessageDensityMode) => void;
  textSize: TextSizeMode;
  setTextSize: (_size: TextSizeMode) => void;

  // Privacy & Screen Protection (Phase 2)
  privacyCurtain: boolean;
  setPrivacyCurtain: (_enabled: boolean) => void;
  quickHideShortcut: boolean;
  setQuickHideShortcut: (_enabled: boolean) => void;
  tabDisguise: TabDisguisePreset;
  setTabDisguise: (_preset: TabDisguisePreset) => void;
  readReceipts: boolean;
  setReadReceipts: (_enabled: boolean) => void;
  typingIndicators: boolean;
  setTypingIndicators: (_enabled: boolean) => void;
  safetyNumberAlerts: boolean;
  setSafetyNumberAlerts: (_enabled: boolean) => void;
  defaultTtl: DefaultTtlPreset;
  setDefaultTtl: (_ttl: DefaultTtlPreset) => void;
  stripExif: boolean;
  setStripExif: (_enabled: boolean) => void;
  linkPreviews: boolean;
  setLinkPreviews: (_enabled: boolean) => void;
  screenSecurity: boolean;
  setScreenSecurity: (_enabled: boolean) => void;

  // Chats / Workspace
  enterToSend: boolean;
  setEnterToSend: (_enabled: boolean) => void;
  keepChatsArchived: boolean;
  setKeepChatsArchived: (_enabled: boolean) => void;
  showSandboxChat: boolean;
  setShowSandboxChat: (_enabled: boolean) => void;

  // Storage
  autoPurgeDays: AutoPurgeDays;
  setAutoPurgeDays: (_days: AutoPurgeDays) => void;

  // Notifications / Motion / Advanced
  notificationsEnabled: boolean;
  setNotificationsEnabled: (_enabled: boolean) => void;
  notificationSounds: boolean;
  setNotificationSounds: (_enabled: boolean) => void;
  showPreviews: boolean;
  setShowPreviews: (_enabled: boolean) => void;
  hideNotificationPreviews: boolean;
  setHideNotificationPreviews: (_enabled: boolean) => void;
  reduceMotion: boolean;
  setReduceMotion: (_enabled: boolean) => void;
  cryptoInspectorMode: boolean;
  setCryptoInspectorMode: (_enabled: boolean) => void;

  // Network
  relayUrl: string;
  setRelayUrl: (_url: string) => void;

  // Identity mirror (legacy compatibility)
  username: string;
  setUsername: (_name: string) => void;
  bio: string;
  setBio: (_bio: string) => void;
  avatarDataUrl: string | null;
  setAvatarDataUrl: (_url: string | null) => void;
}

const DEFAULT_RELAY = "wss://relay.uqzera.net";

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      // Theme
      theme: "dark",
      setTheme: (theme) => set({ theme }),

      // Legacy layout
      density: "standard",
      setDensity: (density) =>
        set({
          density,
          messageDensity: density === "compact" ? "compact" : "default",
        }),
      corners: "rounded",
      setCorners: (corners) => set({ corners }),
      monospaceKeys: true,
      setMonospaceKeys: (monospaceKeys) => set({ monospaceKeys }),

      // Appearance
      chatDoodleTheme: "none",
      setChatDoodleTheme: (chatDoodleTheme) => set({ chatDoodleTheme }),
      perChatDoodleTheme: {},
      setChatDoodleOverride: (chatId, theme) =>
        set((state) => {
          const next = { ...state.perChatDoodleTheme };
          if (theme === null) {
            delete next[chatId];
          } else {
            next[chatId] = theme;
          }
          return { perChatDoodleTheme: next };
        }),
      canvasTexture: "solid",
      setCanvasTexture: (canvasTexture) => set({ canvasTexture }),
      messageDensity: "default",
      setMessageDensity: (messageDensity) =>
        set({
          messageDensity,
          density: messageDensity === "compact" ? "compact" : "standard",
        }),
      textSize: "md",
      setTextSize: (textSize) => set({ textSize }),

      // Privacy
      privacyCurtain: false,
      setPrivacyCurtain: (privacyCurtain) =>
        set({ privacyCurtain, screenSecurity: privacyCurtain }),
      quickHideShortcut: true,
      setQuickHideShortcut: (quickHideShortcut) => set({ quickHideShortcut }),
      tabDisguise: "uqzera",
      setTabDisguise: (tabDisguise) => set({ tabDisguise }),
      readReceipts: true,
      setReadReceipts: (readReceipts) => set({ readReceipts }),
      typingIndicators: true,
      setTypingIndicators: (typingIndicators) => set({ typingIndicators }),
      safetyNumberAlerts: true,
      setSafetyNumberAlerts: (safetyNumberAlerts) => set({ safetyNumberAlerts }),
      defaultTtl: "off",
      setDefaultTtl: (defaultTtl) => set({ defaultTtl }),
      stripExif: true,
      setStripExif: (stripExif) => set({ stripExif }),
      linkPreviews: false,
      setLinkPreviews: (linkPreviews) => set({ linkPreviews }),
      screenSecurity: false,
      setScreenSecurity: (screenSecurity) =>
        set({ screenSecurity, privacyCurtain: screenSecurity }),

      // Chats / Workspace
      enterToSend: true,
      setEnterToSend: (enterToSend) => set({ enterToSend }),
      keepChatsArchived: true,
      setKeepChatsArchived: (keepChatsArchived) => set({ keepChatsArchived }),
      showSandboxChat: true,
      setShowSandboxChat: (showSandboxChat) => set({ showSandboxChat }),

      // Storage
      autoPurgeDays: 0,
      setAutoPurgeDays: (autoPurgeDays) => set({ autoPurgeDays }),

      // Notifications / Motion / Advanced
      notificationsEnabled: true,
      setNotificationsEnabled: (notificationsEnabled) => set({ notificationsEnabled }),
      notificationSounds: true,
      setNotificationSounds: (notificationSounds) => set({ notificationSounds }),
      showPreviews: true,
      setShowPreviews: (showPreviews) =>
        set({ showPreviews, hideNotificationPreviews: !showPreviews }),
      hideNotificationPreviews: false,
      setHideNotificationPreviews: (hideNotificationPreviews) =>
        set({ hideNotificationPreviews, showPreviews: !hideNotificationPreviews }),
      reduceMotion: false,
      setReduceMotion: (reduceMotion) => set({ reduceMotion }),
      cryptoInspectorMode: false,
      setCryptoInspectorMode: (cryptoInspectorMode) => set({ cryptoInspectorMode }),

      // Network
      relayUrl: DEFAULT_RELAY,
      setRelayUrl: (relayUrl) => set({ relayUrl }),

      // Identity mirror
      username: "Anonymous",
      setUsername: (username) => set({ username }),
      bio: "",
      setBio: (bio) => set({ bio }),
      avatarDataUrl: null,
      setAvatarDataUrl: (avatarDataUrl) => set({ avatarDataUrl }),
    }),
    {
      name: "uqzera-client-settings",
      storage: createJSONStorage(() => safeLocalStorage),
      version: 2,
    },
  ),
);