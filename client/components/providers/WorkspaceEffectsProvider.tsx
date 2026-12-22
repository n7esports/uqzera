"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, Shield } from "lucide-react";
import { useSettingsStore } from "../../store/useSettingsStore";
import {
  PENDING_REQUESTS_STORAGE_KEY,
  startChatServices,
  SYNC_BROADCAST_CHANNEL,
  useChatStore,
} from "../../store/useChatStore";
import { useVaultStore } from "../../store/useVaultStore";
import { applyTabDisguise } from "../../lib/tabDisguise";
import { attachAudioUnlockListeners } from "../../lib/notifications";

export const QUICK_HIDE_EVENT = "uqzera:quick-hide";

export function triggerQuickHide(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(QUICK_HIDE_EVENT));
  }
}

export function WorkspaceEffectsProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const privacyCurtain = useSettingsStore((s) => s.privacyCurtain);
  const quickHideShortcut = useSettingsStore((s) => s.quickHideShortcut);
  const tabDisguise = useSettingsStore((s) => s.tabDisguise);
  const reduceMotion = useSettingsStore((s) => s.reduceMotion);
  const vaultReady = useVaultStore((s) => s.isReady);
  const totalUnread = useChatStore((s) =>
    s.chats.reduce((acc, chat) => acc + (chat.unreadCount || 0), 0),
  );

  const [curtainActive, setCurtainActive] = useState(false);
  const [panicActive, setPanicActive] = useState(false);
  const lastEscRef = useRef<number>(0);

  // Mount WebSocket relay and incoming packet dispatcher globally across all routes
  useEffect(() => {
    if (!vaultReady) return;
    void startChatServices().catch(() => {});
  }, [vaultReady]);

  // Unlock Web Audio on first user interaction for Safari notification chimes
  useEffect(() => attachAudioUnlockListeners(), []);

  // Cross-tab BroadcastChannel + localStorage sync for pending requests
  useEffect(() => {
    if (typeof window === "undefined") return;
    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      try {
        channel = new BroadcastChannel(SYNC_BROADCAST_CHANNEL);
        channel.onmessage = (event) => {
          if (event.data?.type === "pending_requests_updated") {
            useChatStore.getState().syncPendingRequestsFromStorage();
          }
        };
      } catch {
        channel = null;
      }
    }
    const onStorage = (event: StorageEvent) => {
      if (event.key === PENDING_REQUESTS_STORAGE_KEY) {
        useChatStore.getState().syncPendingRequestsFromStorage();
      }
    };
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("storage", onStorage);
      channel?.close();
    };
  }, []);

  // Sync Stealth Tab Disguise & Unread Document Title Counter
  useEffect(() => {
    applyTabDisguise(tabDisguise);
    if (typeof document !== "undefined" && tabDisguise === "uqzera") {
      document.title = totalUnread > 0 ? `(${totalUnread}) UQZERA` : "UQZERA";
    }
  }, [tabDisguise, totalUnread]);

  // Flush read receipts on focus and pause repeating CSS animations when tab is hidden
  useEffect(() => {
    if (typeof window === "undefined" || typeof document === "undefined") return;
    const syncVisibility = () => {
      const hidden = document.visibilityState === "hidden";
      if (hidden) {
        document.documentElement.setAttribute("data-tab-hidden", "true");
      } else {
        document.documentElement.removeAttribute("data-tab-hidden");
        void useChatStore.getState().flushReadReceipts().catch(() => {});
      }
    };
    const handleFocus = () => {
      if (document.visibilityState === "visible") {
        void useChatStore.getState().flushReadReceipts().catch(() => {});
      }
    };
    syncVisibility();
    document.addEventListener("visibilitychange", syncVisibility);
    window.addEventListener("focus", handleFocus);
    return () => {
      document.removeEventListener("visibilitychange", syncVisibility);
      window.removeEventListener("focus", handleFocus);
      document.documentElement.removeAttribute("data-tab-hidden");
    };
  }, []);

  // Sync Reduce Motion attribute on <html>
  useEffect(() => {
    if (typeof document === "undefined") return;
    if (reduceMotion) {
      document.documentElement.setAttribute("data-reduce-motion", "true");
    } else {
      document.documentElement.removeAttribute("data-reduce-motion");
    }
  }, [reduceMotion]);

  // iOS VisualViewport lock: prevent keyboard scroll-shift and pinch-zoom jitter
  useEffect(() => {
    if (typeof window === "undefined" || typeof document === "undefined") return;

    const syncViewport = () => {
      const vv = window.visualViewport;
      const height = vv ? Math.round(vv.height) : window.innerHeight;
      if (height > 0) {
        document.documentElement.style.setProperty("--app-height", `${height}px`);
      }
      if (window.scrollY !== 0 || window.scrollX !== 0) {
        window.scrollTo(0, 0);
      }
    };

    const preventGesture = (event: Event) => {
      event.preventDefault();
    };

    syncViewport();
    const vv = window.visualViewport;
    vv?.addEventListener("resize", syncViewport);
    vv?.addEventListener("scroll", syncViewport);
    window.addEventListener("resize", syncViewport);
    document.addEventListener("gesturestart", preventGesture, { passive: false });

    return () => {
      vv?.removeEventListener("resize", syncViewport);
      vv?.removeEventListener("scroll", syncViewport);
      window.removeEventListener("resize", syncViewport);
      document.removeEventListener("gesturestart", preventGesture);
    };
  }, []);

  // Privacy Curtain on visibilitychange / window blur
  useEffect(() => {
    if (!privacyCurtain) {
      setCurtainActive(false);
      return;
    }

    const onVisibility = () => {
      if (document.hidden) {
        setCurtainActive(true);
      } else {
        setCurtainActive(false);
      }
    };
    const onBlur = () => setCurtainActive(true);
    const onFocus = () => setCurtainActive(false);

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", onFocus);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", onFocus);
    };
  }, [privacyCurtain]);

  // Quick-Hide custom event listener
  useEffect(() => {
    const onQuickHide = () => setPanicActive(true);
    window.addEventListener(QUICK_HIDE_EVENT, onQuickHide);
    return () => window.removeEventListener(QUICK_HIDE_EVENT, onQuickHide);
  }, []);

  // Global keyboard shortcuts: Shift+Esc / Double-tap Esc quick-hide + Alt+1..5 section nav
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // Quick-Hide Panic Shortcut
      if (quickHideShortcut && event.key === "Escape") {
        if (event.shiftKey) {
          event.preventDefault();
          setPanicActive(true);
          return;
        }
        const now = Date.now();
        if (now - lastEscRef.current <= 450) {
          lastEscRef.current = 0;
          setPanicActive(true);
          return;
        }
        lastEscRef.current = now;
      }

      // Alt+1..5 section navigation (ignore when typing inside an input/textarea)
      const target = event.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable);

      if (event.altKey && !event.ctrlKey && !event.metaKey && !isEditable) {
        if (event.key === "1") {
          event.preventDefault();
          router.push("/chats");
        } else if (event.key === "2") {
          event.preventDefault();
          router.push("/chats?view=add-person");
        } else if (event.key === "3") {
          event.preventDefault();
          router.push("/notes");
        } else if (event.key === "4") {
          event.preventDefault();
          router.push("/chats?view=guide");
        } else if (event.key === "5") {
          event.preventDefault();
          router.push("/settings");
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [quickHideShortcut, router]);

  const handleReturn = useCallback(() => {
    setPanicActive(false);
    setCurtainActive(false);
  }, []);

  const showBlur = curtainActive || panicActive;

  return (
    <>
      <div
        className={showBlur ? "h-full w-full transition-[filter] duration-150 blur-xl select-none pointer-events-none" : "h-full w-full"}
      >
        {children}
      </div>

      {showBlur && (
        <div
          data-testid="privacy-curtain-overlay"
          role="region"
          aria-label="Workspace hidden"
          className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[var(--canvas)]/90 backdrop-blur-md px-6 text-center"
        >
          <div className="w-full max-w-sm rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-[var(--shadow-card)]">
            <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--accent)]">
              <Shield className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
            </div>
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              Workspace Hidden
            </h2>
            <p className="mt-1.5 text-xs text-[var(--text-secondary)]">
              {panicActive
                ? "Quick-Hide screen protection is active. Your session stays intact in memory."
                : "Privacy Curtain blurred the workspace while this tab was inactive."}
            </p>
            <button
              type="button"
              data-testid="privacy-curtain-return"
              onClick={handleReturn}
              className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-2.5 text-xs font-semibold text-[var(--on-accent)] transition-colors hover:bg-[var(--accent-hover)]"
            >
              <Eye className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              Return to workspace
            </button>
          </div>
        </div>
      )}
    </>
  );
}
