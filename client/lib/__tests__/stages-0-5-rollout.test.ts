// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { parseSafeMarkdown } from "../safeMarkdown";
import {
  applyPollVote,
  encodePollMessage,
  parsePollMessage,
  parseSlashCommand,
} from "../slashCommands";
import { createAppLockRecord, verifyAppLockPin } from "../appLock";
import { decryptBackupPayload, encryptBackupPayload } from "../encryptedBackup";
import {
  dispatchNotification,
  isWithinQuietHours,
} from "../notifications";
import {
  PENDING_REQUESTS_STORAGE_KEY,
  useChatStore,
} from "../../store/useChatStore";

describe("Stage 3: Safe Markdown XSS sanitization", () => {
  it("tokenizes bold, italic, strike, inline code, and fenced blocks without producing HTML", () => {
    const input =
      "Hello *bold* _italic_ ~strike~ `inline` <script>alert(1)</script>\n```ts\nconst x = 1;\n```";
    const segments = parseSafeMarkdown(input);
    expect(segments.some((s) => s.type === "bold" && s.value === "bold")).toBe(true);
    expect(segments.some((s) => s.type === "italic" && s.value === "italic")).toBe(true);
    expect(segments.some((s) => s.type === "strike" && s.value === "strike")).toBe(true);
    expect(segments.some((s) => s.type === "code" && s.value === "inline")).toBe(true);
    expect(
      segments.some((s) => s.type === "codeblock" && s.lang === "ts" && s.value === "const x = 1;"),
    ).toBe(true);
    // Raw script tag stays as inert text segment
    expect(
      segments.some((s) => s.type === "text" && s.value.includes("<script>alert(1)</script>")),
    ).toBe(true);
  });
});

describe("Stage 3: Slash commands and 1-on-1 polls", () => {
  it("parses /ttl, /poll, /verify, /export and rejects malformed inputs", () => {
    expect(parseSlashCommand("/ttl 1h")).toEqual({ kind: "ttl", seconds: 3600 });
    expect(parseSlashCommand("/ttl off")).toEqual({ kind: "ttl", seconds: 0 });
    expect(parseSlashCommand("/ttl bogus")?.kind).toBe("error");
    expect(parseSlashCommand("/verify")).toEqual({ kind: "verify" });
    expect(parseSlashCommand("/export")).toEqual({ kind: "export" });
    expect(parseSlashCommand("normal message")).toBeNull();

    const pollCmd = parseSlashCommand("/poll Lunch? | Ramen | Tacos");
    expect(pollCmd).toEqual({
      kind: "poll",
      question: "Lunch?",
      options: ["Ramen", "Tacos"],
    });
    expect(parseSlashCommand("/poll OnlyOneOption")?.kind).toBe("error");
  });

  it("encodes, parses, and updates 1-on-1 poll votes immutably", () => {
    const raw = encodePollMessage("Meet at 5?", ["Yes", "No"]);
    const parsed = parsePollMessage(raw);
    expect(parsed).not.toBeNull();
    expect(parsed?.question).toBe("Meet at 5?");
    expect(parsed?.options).toEqual(["Yes", "No"]);

    const voted = applyPollVote(parsed!, "me", 0);
    expect(voted.votes.me).toBe(0);
    const changed = applyPollVote(voted, "me", 1);
    expect(changed.votes.me).toBe(1);
  });
});

describe("Stage 4: App Lock PIN & Duress PIN", () => {
  it("verifies primary PIN, duress PIN, and rejects invalid PINs", async () => {
    const record = await createAppLockRecord("123456", "999999");
    expect(await verifyAppLockPin(record, "123456")).toBe("primary");
    expect(await verifyAppLockPin(record, "999999")).toBe("duress");
    expect(await verifyAppLockPin(record, "000000")).toBe("invalid");
  });

  it("rejects identical primary and duress PINs", async () => {
    await expect(createAppLockRecord("1234", "1234")).rejects.toThrow(/differ/i);
  });
});

describe("Stage 4: Encrypted .uqz.enc backup round-trip", () => {
  it("encrypts and decrypts backup payloads and rejects wrong passphrases", async () => {
    const sample = { version: 1, chats: [{ id: "c1", alias: "Alice" }], settings: { readReceipts: true } };
    const env = await encryptBackupPayload(sample, "correct-horse-battery");
    expect(env.format).toBe("uqzera-backup-enc-v1");
    expect(env.ciphertext).not.toContain("Alice");

    const restored = await decryptBackupPayload<typeof sample>(env, "correct-horse-battery");
    expect(restored).toEqual(sample);

    await expect(decryptBackupPayload(env, "wrong-passphrase")).rejects.toThrow();
  });
});

describe("Stage 0 & 4: Notifications dispatch, quiet hours, SW fallback & privacy levels", () => {
  const originalNotification = globalThis.Notification;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    Object.defineProperty(globalThis, "Notification", {
      value: originalNotification,
      configurable: true,
      writable: true,
    });
  });

  it("evaluates overnight and daytime quiet hours windows accurately", () => {
    expect(isWithinQuietHours(true, "22:00", "07:00", new Date(2026, 0, 1, 23, 30))).toBe(true);
    expect(isWithinQuietHours(true, "22:00", "07:00", new Date(2026, 0, 1, 6, 15))).toBe(true);
    expect(isWithinQuietHours(true, "22:00", "07:00", new Date(2026, 0, 1, 14, 0))).toBe(false);
    expect(isWithinQuietHours(true, "09:00", "17:00", new Date(2026, 0, 1, 12, 0))).toBe(true);
    expect(isWithinQuietHours(true, "09:00", "17:00", new Date(2026, 0, 1, 18, 0))).toBe(false);
    expect(isWithinQuietHours(false, "00:00", "23:59", new Date(2026, 0, 1, 12, 0))).toBe(false);
  });

  it("dispatches browser Notification fallback when SW is absent and respects privacyLevel", async () => {
    const instances: Array<{ title: string; options?: NotificationOptions }> = [];
    class MockNotification {
      static permission: NotificationPermission = "granted";
      onclick: (() => void) | null = null;
      close = vi.fn();
      constructor(title: string, options?: NotificationOptions) {
        instances.push({ title, options });
      }
    }
    Object.defineProperty(globalThis, "Notification", {
      value: MockNotification,
      configurable: true,
      writable: true,
    });

    const hiddenRes = await dispatchNotification({
      senderAlias: "Alice",
      preview: "Secret text",
      privacyLevel: "hidden",
      isDifferentThread: true,
      playSound: false,
      enabled: true,
    });
    expect(hiddenRes.delivered).toBe(true);
    expect(hiddenRes.channel).toBe("window");
    expect(instances[0]?.title).toBe("UQZERA");
    expect(instances[0]?.options?.body).toBe("New encrypted message");

    const senderOnlyRes = await dispatchNotification({
      senderAlias: "Alice",
      preview: "Secret text",
      privacyLevel: "sender-only",
      isDifferentThread: true,
      playSound: false,
      enabled: true,
    });
    expect(senderOnlyRes.delivered).toBe(true);
    expect(instances[1]?.title).toBe("Alice");
    expect(instances[1]?.options?.body).toBe("New encrypted message");
  });

  it("suppresses alerts during quiet hours unless forceSystem is true", async () => {
    class MockNotification {
      static permission: NotificationPermission = "granted";
    }
    Object.defineProperty(globalThis, "Notification", {
      value: MockNotification,
      configurable: true,
      writable: true,
    });

    const res = await dispatchNotification({
      senderAlias: "Bob",
      preview: "Hey",
      enabled: true,
      isDifferentThread: true,
      quietHoursEnabled: true,
      quietHoursFrom: "00:00",
      quietHoursTo: "23:59",
      playSound: false,
    });
    expect(res.delivered).toBe(false);
    expect(res.reason).toMatch(/quiet/i);
  });
});

describe("Stage 0: Live pending requests reactive store + cross-tab storage sync", () => {
  it("hydrates pendingRequests immediately from localStorage via syncPendingRequestsFromStorage", () => {
    const sample = [
      {
        senderEncryptionPubKey: "a".repeat(64),
        senderPubKey: "b".repeat(64),
        firstMessageId: "req-1",
        preview: "Hello from peer",
        timestamp: Date.now(),
        messages: [],
      },
    ];
    window.localStorage.setItem(PENDING_REQUESTS_STORAGE_KEY, JSON.stringify(sample));
    useChatStore.getState().syncPendingRequestsFromStorage();
    expect(useChatStore.getState().pendingRequests).toHaveLength(1);
    expect(useChatStore.getState().pendingRequests[0].senderEncryptionPubKey).toBe("a".repeat(64));
    window.localStorage.removeItem(PENDING_REQUESTS_STORAGE_KEY);
    useChatStore.getState().syncPendingRequestsFromStorage();
    expect(useChatStore.getState().pendingRequests).toHaveLength(0);
  });
});
