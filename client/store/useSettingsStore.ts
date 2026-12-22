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
export type AccentPreset = "emerald" | "teal" | "cyan";
export type TimestampFormat = "12h" | "24h";
export type AutoReconnectPolicy = "aggressive" | "balanced" | "manual";
export type BackupReminderCadence = "weekly" | "monthly" | "off";
export type NotificationToneSetting = "muted" | "soft-tick" | "clean-ping" | "double-tap";
export type NotificationPrivacySetting = "preview" | "sender" | "hidden";
export type RouteTransitionStyle = "shield-slide" | "directional-slide" | "instant";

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
  accentPreset: AccentPreset;
  setAccentPreset: (_preset: AccentPreset) => void;

  // Layout (legacy + new)
  density: DensityMode;
  setDensity: (_density: DensityMode) => void;
  corners: CornerMode;
  setCorners: (_corners: CornerMode) => void;
  monospaceKeys: boolean;
  setMonospaceKeys: (_enabled: boolean) => void;

  // Appearance (Phase 3 + Stage 4)
  chatDoodleTheme: ChatDoodleTheme;
  setChatDoodleTheme: (_theme: ChatDoodleTheme) => void;
  perChatDoodleTheme: Record<string, ChatDoodleTheme>;
  setChatDoodleOverride: (_chatId: string, _theme: ChatDoodleTheme | null) => void;
  canvasTexture: CanvasTextureMode;
  setCanvasTexture: (_texture: CanvasTextureMode) => void;
  wallpaperOpacity: number;
  setWallpaperOpacity: (_opacity: number) => void;
  messageDensity: MessageDensityMode;
  setMessageDensity: (_density: MessageDensityMode) => void;
  textSize: TextSizeMode;
  setTextSize: (_size: TextSizeMode) => void;
  timestampFormat: TimestampFormat;
  setTimestampFormat: (_format: TimestampFormat) => void;
  routeTransitionStyle: RouteTransitionStyle;
  setRouteTransitionStyle: (_style: RouteTransitionStyle) => void;

  // Privacy & Lock (Phase 2 + Stage 4)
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
  blockUnknownRequests: boolean;
  setBlockUnknownRequests: (_enabled: boolean) => void;
  appLockEnabled: boolean;
  setAppLockEnabled: (_enabled: boolean) => void;
  appLockTimeoutMinutes: number;
  setAppLockTimeoutMinutes: (_minutes: number) => void;
  sealedSenderEnabled: boolean;
  setSealedSenderEnabled: (_enabled: boolean) => void;

  // Chats / Input
  enterToSend: boolean;
  setEnterToSend: (_enabled: boolean) => void;
  inlineMarkdown: boolean;
  setInlineMarkdown: (_enabled: boolean) => void;
  spellcheckEnabled: boolean;
  setSpellcheckEnabled: (_enabled: boolean) => void;
  linkClickConfirm: boolean;
  setLinkClickConfirm: (_enabled: boolean) => void;
  showVerifiedBadges: boolean;
  setShowVerifiedBadges: (_enabled: boolean) => void;
  keepChatsArchived: boolean;
  setKeepChatsArchived: (_enabled: boolean) => void;
  showSandboxChat: boolean;
  setShowSandboxChat: (_enabled: boolean) => void;

  // Storage & Backup
  autoPurgeDays: AutoPurgeDays;
  setAutoPurgeDays: (_days: AutoPurgeDays) => void;
  backupReminderCadence: BackupReminderCadence;
  setBackupReminderCadence: (_cadence: BackupReminderCadence) => void;
  includeSettingsInBackup: boolean;
  setIncludeSettingsInBackup: (_enabled: boolean) => void;

  // Notifications / Sound / Motion / Advanced
  notificationsEnabled: boolean;
  setNotificationsEnabled: (_enabled: boolean) => void;
  notificationSounds: boolean;
  setNotificationSounds: (_enabled: boolean) => void;
  notificationTone: NotificationToneSetting;
  setNotificationTone: (_tone: NotificationToneSetting) => void;
  notificationVolume: number;
  setNotificationVolume: (_volume: number) => void;
  notificationPrivacy: NotificationPrivacySetting;
  setNotificationPrivacy: (_level: NotificationPrivacySetting) => void;
  quietHoursEnabled: boolean;
  setQuietHoursEnabled: (_enabled: boolean) => void;
  quietHoursFrom: string;
  setQuietHoursFrom: (_from: string) => void;
  quietHoursTo: string;
  setQuietHoursTo: (_to: string) => void;
  showPreviews: boolean;
  setShowPreviews: (_enabled: boolean) => void;
  hideNotificationPreviews: boolean;
  setHideNotificationPreviews: (_enabled: boolean) => void;
  reduceMotion: boolean;
  setReduceMotion: (_enabled: boolean) => void;
  cryptoInspectorMode: boolean;
  setCryptoInspectorMode: (_enabled: boolean) => void;

  // Network & Relay
  relayUrl: string;
  setRelayUrl: (_url: string) => void;
  autoReconnectPolicy: AutoReconnectPolicy;
  setAutoReconnectPolicy: (_policy: AutoReconnectPolicy) => void;
  coverTrafficJitter: boolean;
  setCoverTrafficJitter: (_enabled: boolean) => void;

  // Identity mirror (legacy compatibility)
  username: string;
  setUsername: (_name: string) => void;
  bio: string;
  setBio: (_bio: string) => void;
  avatarDataUrl: string | null;
  setAvatarDataUrl: (_url: string | null) => void;
}

const DEFAULT_RELAY = "wss://uqzera-private-messenger.onrender.com/";

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      // Theme
      theme: "dark",
      setTheme: (theme) => set({ theme }),
      accentPreset: "emerald",
      setAccentPreset: (accentPreset) => set({ accentPreset }),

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
      wallpaperOpacity: 0.085,
      setWallpaperOpacity: (wallpaperOpacity) =>
        set({ wallpaperOpacity: Math.min(0.12, Math.max(0.02, wallpaperOpacity)) }),
      messageDensity: "default",
      setMessageDensity: (messageDensity) =>
        set({
          messageDensity,
          density: messageDensity === "compact" ? "compact" : "standard",
        }),
      textSize: "md",
      setTextSize: (textSize) => set({ textSize }),
      timestampFormat: "12h",
      setTimestampFormat: (timestampFormat) => set({ timestampFormat }),
      routeTransitionStyle: "shield-slide",
      setRouteTransitionStyle: (routeTransitionStyle) => set({ routeTransitionStyle }),

      // Privacy & Lock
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
      blockUnknownRequests: false,
      setBlockUnknownRequests: (blockUnknownRequests) => set({ blockUnknownRequests }),
      appLockEnabled: false,
      setAppLockEnabled: (appLockEnabled) => set({ appLockEnabled }),
      appLockTimeoutMinutes: 5,
      setAppLockTimeoutMinutes: (appLockTimeoutMinutes) => set({ appLockTimeoutMinutes }),
      sealedSenderEnabled: false,
      setSealedSenderEnabled: (sealedSenderEnabled) => set({ sealedSenderEnabled }),

      // Chats / Input
      enterToSend: true,
      setEnterToSend: (enterToSend) => set({ enterToSend }),
      inlineMarkdown: true,
      setInlineMarkdown: (inlineMarkdown) => set({ inlineMarkdown }),
      spellcheckEnabled: true,
      setSpellcheckEnabled: (spellcheckEnabled) => set({ spellcheckEnabled }),
      linkClickConfirm: true,
      setLinkClickConfirm: (linkClickConfirm) => set({ linkClickConfirm }),
      showVerifiedBadges: true,
      setShowVerifiedBadges: (showVerifiedBadges) => set({ showVerifiedBadges }),
      keepChatsArchived: true,
      setKeepChatsArchived: (keepChatsArchived) => set({ keepChatsArchived }),
      showSandboxChat: true,
      setShowSandboxChat: (showSandboxChat) => set({ showSandboxChat }),

      // Storage & Backup
      autoPurgeDays: 0,
      setAutoPurgeDays: (autoPurgeDays) => set({ autoPurgeDays }),
      backupReminderCadence: "monthly",
      setBackupReminderCadence: (backupReminderCadence) => set({ backupReminderCadence }),
      includeSettingsInBackup: true,
      setIncludeSettingsInBackup: (includeSettingsInBackup) => set({ includeSettingsInBackup }),

      // Notifications / Sound / Motion / Advanced
      notificationsEnabled: true,
      setNotificationsEnabled: (notificationsEnabled) => set({ notificationsEnabled }),
      notificationSounds: true,
      setNotificationSounds: (notificationSounds) => set({ notificationSounds }),
      notificationTone: "soft-tick",
      setNotificationTone: (notificationTone) => set({ notificationTone }),
      notificationVolume: 0.5,
      setNotificationVolume: (notificationVolume) =>
        set({ notificationVolume: Math.min(1, Math.max(0, notificationVolume)) }),
      notificationPrivacy: "preview",
      setNotificationPrivacy: (notificationPrivacy) =>
        set({
          notificationPrivacy,
          hideNotificationPreviews: notificationPrivacy === "hidden",
          showPreviews: notificationPrivacy === "preview",
        }),
      quietHoursEnabled: false,
      setQuietHoursEnabled: (quietHoursEnabled) => set({ quietHoursEnabled }),
      quietHoursFrom: "22:00",
      setQuietHoursFrom: (quietHoursFrom) => set({ quietHoursFrom }),
      quietHoursTo: "07:00",
      setQuietHoursTo: (quietHoursTo) => set({ quietHoursTo }),
      showPreviews: true,
      setShowPreviews: (showPreviews) =>
        set({
          showPreviews,
          hideNotificationPreviews: !showPreviews,
          notificationPrivacy: showPreviews ? "preview" : "hidden",
        }),
      hideNotificationPreviews: false,
      setHideNotificationPreviews: (hideNotificationPreviews) =>
        set({
          hideNotificationPreviews,
          showPreviews: !hideNotificationPreviews,
          notificationPrivacy: hideNotificationPreviews ? "hidden" : "preview",
        }),
      reduceMotion: false,
      setReduceMotion: (reduceMotion) => set({ reduceMotion }),
      cryptoInspectorMode: false,
      setCryptoInspectorMode: (cryptoInspectorMode) => set({ cryptoInspectorMode }),

      // Network & Relay
      relayUrl: DEFAULT_RELAY,
      setRelayUrl: (relayUrl) => set({ relayUrl }),
      autoReconnectPolicy: "balanced",
      setAutoReconnectPolicy: (autoReconnectPolicy) => set({ autoReconnectPolicy }),
      coverTrafficJitter: false,
      setCoverTrafficJitter: (coverTrafficJitter) => set({ coverTrafficJitter }),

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
      version: 3,
    },
  ),
);