"use client";

import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";

export type ThemeMode = "dark" | "light";
export type DensityMode = "standard" | "compact";
export type CornerMode = "rounded" | "crisp";

export interface SettingsState {
  // Theme
  theme: ThemeMode;
  setTheme: (_theme: ThemeMode) => void;

  // Layout
  density: DensityMode;
  setDensity: (_density: DensityMode) => void;

  // Message corners
  corners: CornerMode;
  setCorners: (_corners: CornerMode) => void;

  // Monospace keys
  monospaceKeys: boolean;
  setMonospaceKeys: (_enabled: boolean) => void;

  // Notifications
  notificationsEnabled: boolean;
  setNotificationsEnabled: (_enabled: boolean) => void;
  notificationSounds: boolean;
  setNotificationSounds: (_enabled: boolean) => void;
  showPreviews: boolean;
  setShowPreviews: (_enabled: boolean) => void;

  // Privacy
  readReceipts: boolean;
  setReadReceipts: (_enabled: boolean) => void;
  typingIndicators: boolean;
  setTypingIndicators: (_enabled: boolean) => void;
  linkPreviews: boolean;
  setLinkPreviews: (_enabled: boolean) => void;
  screenSecurity: boolean;
  setScreenSecurity: (_enabled: boolean) => void;

  // Network
  relayUrl: string;
  setRelayUrl: (_url: string) => void;

  // Identity (for Account tab)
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

      // Layout
      density: "standard",
      setDensity: (density) => set({ density }),

      // Corners
      corners: "rounded",
      setCorners: (corners) => set({ corners }),

      // Monospace keys
      monospaceKeys: true,
      setMonospaceKeys: (monospaceKeys) => set({ monospaceKeys }),

      // Notifications
      notificationsEnabled: true,
      setNotificationsEnabled: (notificationsEnabled) => set({ notificationsEnabled }),
      notificationSounds: true,
      setNotificationSounds: (notificationSounds) => set({ notificationSounds }),
      showPreviews: true,
      setShowPreviews: (showPreviews) => set({ showPreviews }),

      // Privacy
      readReceipts: true,
      setReadReceipts: (readReceipts) => set({ readReceipts }),
      typingIndicators: true,
      setTypingIndicators: (typingIndicators) => set({ typingIndicators }),
      linkPreviews: false,
      setLinkPreviews: (linkPreviews) => set({ linkPreviews }),
      screenSecurity: false,
      setScreenSecurity: (screenSecurity) => set({ screenSecurity }),

      // Network
      relayUrl: DEFAULT_RELAY,
      setRelayUrl: (relayUrl) => set({ relayUrl }),

      // Identity
      username: "Anonymous",
      setUsername: (username) => set({ username }),
      bio: "",
      setBio: (bio) => set({ bio }),
      avatarDataUrl: null,
      setAvatarDataUrl: (avatarDataUrl) => set({ avatarDataUrl }),
    }),
    {
      name: "uqzera-client-settings",
      storage: createJSONStorage(() => localStorage),
      version: 1,
    }
  )
);