// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { useSettingsStore } from "../../store/useSettingsStore";
import { applyTabDisguise, TAB_DISGUISE_PRESETS } from "../tabDisguise";
import {
  exportPortableBackup,
  filterExpiredMessages,
  importPortableBackup,
  type PortableBackupData,
} from "../portableBackup";
import { CHAT_DOODLE_THEMES, getChatCanvasStyle } from "../chatWallpapers";

describe("settings store, stealth tab disguise, portable backup & auto-purge", () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.head.innerHTML = "";
    document.title = "UQZERA";
  });

  it("persists privacy, appearance, workspace, storage, and advanced settings in localStorage", () => {
    const store = useSettingsStore.getState();
    store.setPrivacyCurtain(true);
    store.setTabDisguise("docs");
    store.setDefaultTtl("1h");
    store.setChatDoodleTheme("obsidian-emerald");
    store.setChatDoodleOverride("chat-1", "cyber-cyan");
    store.setCanvasTexture("grid");
    store.setMessageDensity("compact");
    store.setTextSize("lg");
    store.setEnterToSend(false);
    store.setShowSandboxChat(false);
    store.setAutoPurgeDays(30);
    store.setHideNotificationPreviews(true);
    store.setReduceMotion(true);
    store.setCryptoInspectorMode(true);

    const raw = window.localStorage.getItem("uqzera-client-settings");
    expect(raw).toBeTruthy();
    const parsed = JSON.parse(raw!);
    expect(parsed.state.privacyCurtain).toBe(true);
    expect(parsed.state.tabDisguise).toBe("docs");
    expect(parsed.state.defaultTtl).toBe("1h");
    expect(parsed.state.chatDoodleTheme).toBe("obsidian-emerald");
    expect(parsed.state.perChatDoodleTheme["chat-1"]).toBe("cyber-cyan");
    expect(parsed.state.canvasTexture).toBe("grid");
    expect(parsed.state.messageDensity).toBe("compact");
    expect(parsed.state.textSize).toBe("lg");
    expect(parsed.state.enterToSend).toBe(false);
    expect(parsed.state.showSandboxChat).toBe(false);
    expect(parsed.state.autoPurgeDays).toBe(30);
    expect(parsed.state.hideNotificationPreviews).toBe(true);
    expect(parsed.state.reduceMotion).toBe(true);
    expect(parsed.state.cryptoInspectorMode).toBe(true);

    // Clear per-chat override
    useSettingsStore.getState().setChatDoodleOverride("chat-1", null);
    expect(useSettingsStore.getState().perChatDoodleTheme["chat-1"]).toBeUndefined();
  });

  it("applies Stealth Tab Disguise to document.title and favicon link", () => {
    for (const preset of ["notes", "workspace", "docs", "uqzera"] as const) {
      const cfg = applyTabDisguise(preset);
      expect(document.title).toBe(TAB_DISGUISE_PRESETS[preset].title);
      const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
      expect(link).not.toBeNull();
      expect(link?.getAttribute("href")).toBe(cfg.faviconHref);
    }
  });

  it("provides all 6 custom chat doodle themes plus none and CSS canvas textures", () => {
    expect(CHAT_DOODLE_THEMES.map((t) => t.id)).toEqual([
      "none",
      "obsidian-emerald",
      "cyber-cyan",
      "midnight-magenta",
      "swiss-mint",
      "amber-sand",
      "classic-teal",
    ]);
    const style = getChatCanvasStyle("obsidian-emerald", "dots");
    expect(String(style.backgroundImage)).toContain("data:image/svg+xml");
    expect(String(style.backgroundImage)).toContain("radial-gradient");
  });

  it("round-trips plain and AES-GCM passphrase-encrypted portable .uqz.json backups", async () => {
    const sample: PortableBackupData = {
      chats: [
        {
          id: "chat-1",
          recipientPubKey: "abc123",
          alias: "Alice",
          unreadCount: 0,
          updatedAt: 1700000000000,
          kind: "direct",
        },
      ],
      messagesMap: {
        "chat-1": [
          {
            id: "msg-1",
            chatId: "chat-1",
            senderPubKey: "abc123",
            content: "Secret backup check",
            type: "text",
            status: "delivered",
            timestamp: 1700000000000,
            outgoing: false,
          },
        ],
      },
      notes: [
        {
          id: "note-1",
          title: "Keys",
          body: "Local note body",
          snippet: "Local note body",
          updatedAt: 1700000000000,
          isDraft: false,
        },
      ],
      settings: { theme: "light", autoPurgeDays: 30 },
    };

    // Plain round-trip
    const plainJson = await exportPortableBackup(sample);
    const plainParsed = JSON.parse(plainJson);
    expect(plainParsed.encrypted).toBe(false);
    const plainRestored = await importPortableBackup(plainJson);
    expect(plainRestored).toEqual(sample);

    // AES-GCM encrypted round-trip
    const encJson = await exportPortableBackup(sample, "export-only-secret-phrase");
    expect(encJson).not.toContain("Secret backup check");
    const encParsed = JSON.parse(encJson);
    expect(encParsed.encrypted).toBe(true);
    expect(encParsed.cipher.alg).toBe("AES-GCM-256");

    await expect(importPortableBackup(encJson)).rejects.toThrow(/encrypted/i);
    await expect(importPortableBackup(encJson, "wrong-phrase")).rejects.toThrow(/decrypt/i);

    const encRestored = await importPortableBackup(encJson, "export-only-secret-phrase");
    expect(encRestored).toEqual(sample);
  });

  it("trims only expired messages for 7d/30d/90d retention and keeps all when Off (0)", () => {
    const now = 1_750_000_000_000;
    const dayMs = 24 * 60 * 60 * 1000;
    const msgs = [
      { id: "recent", timestamp: now - 2 * dayMs },
      { id: "two-weeks", timestamp: now - 14 * dayMs },
      { id: "two-months", timestamp: now - 60 * dayMs },
      { id: "ancient", timestamp: now - 120 * dayMs },
    ];

    expect(filterExpiredMessages(msgs, 0, now)).toEqual({ kept: msgs, removedCount: 0 });
    expect(filterExpiredMessages(msgs, 7, now).kept.map((m) => m.id)).toEqual(["recent"]);
    expect(filterExpiredMessages(msgs, 30, now).kept.map((m) => m.id)).toEqual([
      "recent",
      "two-weeks",
    ]);
    expect(filterExpiredMessages(msgs, 90, now).kept.map((m) => m.id)).toEqual([
      "recent",
      "two-weeks",
      "two-months",
    ]);
  });
});
