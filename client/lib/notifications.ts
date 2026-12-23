"use client";

export type NotificationPermissionState =
  | "granted"
  | "denied"
  | "default"
  | "unsupported";

export type NotificationTone = "muted" | "soft-tick" | "clean-ping" | "double-tap";
export type NotificationPrivacyLevel = "preview" | "sender-only" | "hidden";

let sharedAudioCtx: AudioContext | null = null;
let audioUnlockAttached = false;

export function unlockNotificationAudio(): void {
  if (typeof window === "undefined") return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    if (!sharedAudioCtx) {
      sharedAudioCtx = new AudioCtx();
    }
    if (sharedAudioCtx.state === "suspended") {
      void sharedAudioCtx.resume().catch(() => {});
    }
  } catch {
    // Ignore AudioContext restrictions gracefully.
  }
}

export function attachAudioUnlockListeners(): () => void {
  if (typeof window === "undefined" || audioUnlockAttached) return () => {};
  audioUnlockAttached = true;
  const handler = () => {
    unlockNotificationAudio();
  };
  window.addEventListener("pointerdown", handler, { passive: true, once: true });
  window.addEventListener("keydown", handler, { passive: true, once: true });
  return () => {
    window.removeEventListener("pointerdown", handler);
    window.removeEventListener("keydown", handler);
    audioUnlockAttached = false;
  };
}

export function getNotificationPermissionState(): NotificationPermissionState {
  if (typeof window === "undefined" || typeof Notification === "undefined") {
    return "unsupported";
  }
  return Notification.permission;
}

export function isIosStandaloneHintNeeded(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return false;
  }
  const ua = navigator.userAgent || "";
  const isIos =
    /iPad|iPhone|iPod/.test(ua) ||
    (ua.includes("Macintosh") &&
      typeof navigator.maxTouchPoints === "number" &&
      navigator.maxTouchPoints > 1);
  if (!isIos) return false;
  const isStandalone =
    (window.navigator as unknown as { standalone?: boolean }).standalone === true ||
    (typeof window.matchMedia === "function" &&
      window.matchMedia("(display-mode: standalone)").matches);
  return !isStandalone || typeof Notification === "undefined";
}

export async function requestNotificationPermissionFromGesture(): Promise<NotificationPermissionState> {
  unlockNotificationAudio();
  if (typeof window === "undefined" || typeof Notification === "undefined") {
    return "unsupported";
  }
  try {
    const result = await Notification.requestPermission();
    return result;
  } catch {
    return Notification.permission;
  }
}

export function isWithinQuietHours(
  enabled: boolean,
  fromHHMM: string,
  toHHMM: string,
  now = new Date(),
): boolean {
  if (!enabled) return false;
  const parse = (val: string): number | null => {
    const m = /^(\d{2}):(\d{2})$/.exec(val.trim());
    if (!m) return null;
    const h = Number(m[1]);
    const min = Number(m[2]);
    if (h < 0 || h > 23 || min < 0 || min > 59) return null;
    return h * 60 + min;
  };
  const start = parse(fromHHMM);
  const end = parse(toHHMM);
  if (start === null || end === null || start === end) return false;
  const current = now.getHours() * 60 + now.getMinutes();
  if (start < end) {
    return current >= start && current < end;
  }
  // Spans midnight (e.g., 22:00 to 07:00)
  return current >= start || current < end;
}

export function playNotificationTone(
  tone: NotificationTone = "clean-ping",
  volume = 0.5,
): void {
  if (tone === "muted" || volume <= 0 || typeof window === "undefined") return;
  try {
    unlockNotificationAudio();
    const ctx = sharedAudioCtx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const peak = Math.max(0.005, Math.min(0.12, volume * 0.08));

    const playBeep = (startOffset: number, freqStart: number, freqEnd: number, dur: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = tone === "soft-tick" ? "triangle" : "sine";
      osc.frequency.setValueAtTime(freqStart, now + startOffset);
      osc.frequency.exponentialRampToValueAtTime(freqEnd, now + startOffset + dur * 0.6);
      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(peak, now + startOffset + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + dur + 0.01);
    };

    if (tone === "soft-tick") {
      playBeep(0, 520, 620, 0.07);
    } else if (tone === "double-tap") {
      playBeep(0, 620, 780, 0.09);
      playBeep(0.11, 740, 920, 0.11);
    } else {
      playBeep(0, 660, 880, 0.15);
    }
  } catch {
    // Ignore autoplay / AudioContext restrictions gracefully.
  }
}

export function playSubtleChime(): void {
  playNotificationTone("clean-ping", 0.5);
}

export interface IncomingNotificationOptions {
  senderAlias: string;
  preview?: string;
  chatId?: string;
  route?: string;
  playSound?: boolean;
  tone?: NotificationTone;
  volume?: number;
  enabled?: boolean;
  privacyLevel?: NotificationPrivacyLevel;
  isDifferentThread?: boolean;
  forceSystem?: boolean;
  quietHoursEnabled?: boolean;
  quietHoursFrom?: string;
  quietHoursTo?: string;
}

export interface NotificationDeliveryResult {
  delivered: boolean;
  channel: "service-worker" | "window" | "suppressed" | "blocked";
  reason?: string;
}

export async function notifyIncomingMessage(
  options: IncomingNotificationOptions,
): Promise<boolean> {
  const res = await dispatchNotification(options);
  return res.delivered;
}

export async function dispatchNotification(
  options: IncomingNotificationOptions,
): Promise<NotificationDeliveryResult> {
  if (
    !options.forceSystem &&
    isWithinQuietHours(
      Boolean(options.quietHoursEnabled),
      options.quietHoursFrom ?? "22:00",
      options.quietHoursTo ?? "07:00",
    )
  ) {
    return { delivered: false, channel: "suppressed", reason: "Quiet hours active" };
  }

  if (options.playSound) {
    playNotificationTone(options.tone ?? "clean-ping", options.volume ?? 0.5);
  }

  if (!options.enabled && !options.forceSystem) {
    return { delivered: false, channel: "suppressed", reason: "Notifications disabled" };
  }
  if (typeof window === "undefined" || typeof document === "undefined") {
    return { delivered: false, channel: "suppressed", reason: "No browser window" };
  }

  const hiddenOrUnfocused =
    document.visibilityState === "hidden" ||
    (typeof document.hasFocus === "function" && !document.hasFocus());
  if (!options.forceSystem && !hiddenOrUnfocused && !options.isDifferentThread) {
    return { delivered: false, channel: "suppressed", reason: "Thread already focused" };
  }

  if (typeof Notification === "undefined") {
    return {
      delivered: false,
      channel: "blocked",
      reason: "Browser Notification API is unavailable",
    };
  }
  if (Notification.permission !== "granted") {
    return {
      delivered: false,
      channel: "blocked",
      reason: `Notification permission is ${Notification.permission}`,
    };
  }

  const privacy = options.privacyLevel ?? (options.preview ? "preview" : "hidden");
  const title =
    privacy === "hidden"
      ? "UQZERA"
      : options.senderAlias || "UQZERA";
  const body =
    privacy === "preview" && options.preview
      ? options.preview.slice(0, 120)
      : privacy === "sender-only"
        ? "New encrypted message"
        : "New encrypted message";
  const targetUrl =
    options.route ?? (options.chatId ? `/chats/${options.chatId}` : "/chats");

  const notifOptions: NotificationOptions = {
    body,
    icon: "/android-chrome-192x192.png",
    badge: "/android-chrome-192x192.png",
    tag: options.chatId ? `uqzera-chat-${options.chatId}` : "uqzera-message",
    data: { url: targetUrl },
  };

  try {
    if ("serviceWorker" in navigator && navigator.serviceWorker?.ready) {
      const reg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 600)),
      ]);
      if (reg && typeof reg.showNotification === "function") {
        await reg.showNotification(title, notifOptions);
        return { delivered: true, channel: "service-worker" };
      }
    }
  } catch {
    // Fall back to Window Notification API below.
  }

  try {
    const notif = new Notification(title, notifOptions);
    if (notif && typeof window !== "undefined") {
      notif.onclick = () => {
        try {
          window.focus();
          if (targetUrl && window.location.pathname !== targetUrl) {
            window.location.assign(targetUrl);
          }
        } catch {
          // ignore
        }
      };
    }
    return { delivered: true, channel: "window" };
  } catch (err) {
    return {
      delivered: false,
      channel: "blocked",
      reason: err instanceof Error ? err.message : "Failed to display notification",
    };
  }
}
