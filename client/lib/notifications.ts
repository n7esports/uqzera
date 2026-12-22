"use client";

export type NotificationPermissionState =
  | "granted"
  | "denied"
  | "default"
  | "unsupported";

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
    (ua.includes("Macintosh") && typeof navigator.maxTouchPoints === "number" && navigator.maxTouchPoints > 1);
  if (!isIos) return false;
  const isStandalone =
    (window.navigator as unknown as { standalone?: boolean }).standalone === true ||
    (typeof window.matchMedia === "function" &&
      window.matchMedia("(display-mode: standalone)").matches);
  return !isStandalone || typeof Notification === "undefined";
}

export async function requestNotificationPermissionFromGesture(): Promise<NotificationPermissionState> {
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

export function playSubtleChime(): void {
  if (typeof window === "undefined") return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(660, now);
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.08);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.04, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.17);
    osc.onended = () => {
      void ctx.close().catch(() => {});
    };
  } catch {
    // Ignore autoplay / AudioContext restrictions gracefully.
  }
}

export interface IncomingNotificationOptions {
  senderAlias: string;
  preview?: string;
  chatId?: string;
  playSound?: boolean;
  enabled?: boolean;
}

export async function notifyIncomingMessage(
  options: IncomingNotificationOptions,
): Promise<boolean> {
  if (options.playSound) {
    playSubtleChime();
  }
  if (!options.enabled) return false;
  if (typeof window === "undefined" || typeof document === "undefined") {
    return false;
  }
  const hiddenOrUnfocused =
    document.visibilityState === "hidden" ||
    (typeof document.hasFocus === "function" && !document.hasFocus());
  if (!hiddenOrUnfocused) return false;
  if (typeof Notification === "undefined" || Notification.permission !== "granted") {
    return false;
  }

  const title = options.preview ? options.senderAlias : "UQZERA";
  const body = options.preview
    ? options.preview.slice(0, 120)
    : "New encrypted message";
  const notifOptions: NotificationOptions = {
    body,
    icon: "/icon-192.png",
    badge: "/icon-192.png",
    tag: options.chatId ? `uqzera-chat-${options.chatId}` : "uqzera-message",
    data: { url: options.chatId ? `/chats/${options.chatId}` : "/chats" },
  };

  try {
    if ("serviceWorker" in navigator) {
      const reg = await navigator.serviceWorker.ready;
      if (reg && typeof reg.showNotification === "function") {
        await reg.showNotification(title, notifOptions);
        return true;
      }
    }
  } catch {
    // Fall back to Window Notification API below.
  }

  try {
    new Notification(title, notifOptions);
    return true;
  } catch {
    return false;
  }
}
