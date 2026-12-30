"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Eye, Search, Shield, X } from "lucide-react";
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
import { useNavigationTransition } from "../shell/NavigationTransitionProvider";
import { AppLockGate } from "../shell/AppLockGate";
import { VaultRecoveryGate } from "../shell/VaultRecoveryGate";
import { VaultAuthGate } from "../auth/VaultAuthGate";

export const QUICK_HIDE_EVENT = "uqzera:quick-hide";

export function triggerQuickHide(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(QUICK_HIDE_EVENT));
  }
}

export function WorkspaceEffectsProvider({ children }: { children: React.ReactNode }) {
  const { navigateWithLoader } = useNavigationTransition();
  const privacyCurtain = useSettingsStore((s) => s.privacyCurtain);
  const quickHideShortcut = useSettingsStore((s) => s.quickHideShortcut);
  const tabDisguise = useSettingsStore((s) => s.tabDisguise);
  const reduceMotion = useSettingsStore((s) => s.reduceMotion);
  const vaultReady = useVaultStore((s) => s.isReady);
  const chats = useChatStore((s) => s.chats);
  const totalUnread = chats.reduce((acc, chat) => acc + (chat.unreadCount || 0), 0);

  const [curtainActive, setCurtainActive] = useState(false);
  const [panicActive, setPanicActive] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState("");
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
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

  // Sync Reduce Motion and Accent Preset attributes on <html>
  const accentPreset = useSettingsStore((s) => s.accentPreset);
  useEffect(() => {
    if (typeof document === "undefined") return;
    if (reduceMotion) {
      document.documentElement.setAttribute("data-reduce-motion", "true");
    } else {
      document.documentElement.removeAttribute("data-reduce-motion");
    }
    if (accentPreset && accentPreset !== "emerald") {
      document.documentElement.setAttribute("data-accent", accentPreset);
    } else {
      document.documentElement.removeAttribute("data-accent");
    }
  }, [reduceMotion, accentPreset]);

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

  // Global keyboard shortcuts: Ctrl/Cmd+K, ?, Alt+U, Alt+1..5, Shift+Esc / Double-tap Esc
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setShortcutsOpen(false);
        setPaletteOpen((prev) => !prev);
        setPaletteQuery("");
        return;
      }

      if (event.key === "Escape") {
        if (paletteOpen || shortcutsOpen) {
          event.preventDefault();
          setPaletteOpen(false);
          setShortcutsOpen(false);
          return;
        }
        if (quickHideShortcut) {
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
      }

      const target = event.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable);

      if (!isEditable && !event.ctrlKey && !event.metaKey && !event.altKey && event.key === "?") {
        event.preventDefault();
        setPaletteOpen(false);
        setShortcutsOpen((prev) => !prev);
        return;
      }

      if (event.altKey && !event.ctrlKey && !event.metaKey && !isEditable) {
        if (event.key.toLowerCase() === "u") {
          event.preventDefault();
          const state = useChatStore.getState();
          const unreadChat = state.chats.find((c) => c.unreadCount > 0 && c.id !== state.activeChatId)
            ?? state.chats.find((c) => c.unreadCount > 0);
          if (unreadChat) {
            state.setActiveChat(unreadChat.id);
            navigateWithLoader("/chats");
          }
          return;
        }
        if (event.key === "1") {
          event.preventDefault();
          navigateWithLoader("/chats");
        } else if (event.key === "2") {
          event.preventDefault();
          navigateWithLoader("/chats?view=add-person");
        } else if (event.key === "3") {
          event.preventDefault();
          navigateWithLoader("/notes");
        } else if (event.key === "4") {
          event.preventDefault();
          navigateWithLoader("/chats?view=guide");
        } else if (event.key === "5") {
          event.preventDefault();
          navigateWithLoader("/settings");
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [quickHideShortcut, navigateWithLoader, paletteOpen, shortcutsOpen]);

  const handleReturn = useCallback(() => {
    setPanicActive(false);
    setCurtainActive(false);
  }, []);

  const showBlur = curtainActive || panicActive;
  const filteredChats = paletteQuery.trim()
    ? chats.filter((c) => c.alias.toLowerCase().includes(paletteQuery.trim().toLowerCase()))
    : chats.slice(0, 6);

  return (
    <>
      <div
        className={showBlur ? "h-full w-full transition-[filter] duration-150 blur-xl select-none pointer-events-none" : "h-full w-full"}
      >
        {children}
      </div>

      {/* Command Palette (Ctrl/Cmd + K) */}
      {paletteOpen && (
        <div
          data-testid="command-palette"
          role="dialog"
          aria-modal="true"
          aria-label="Quick command palette"
          onClick={() => setPaletteOpen(false)}
          className="fixed inset-0 z-[120] flex items-start justify-center bg-black/50 pt-20 px-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3 shadow-[var(--shadow-card)]"
          >
            <div className="flex items-center gap-2 border-b border-[var(--border)] pb-2.5 px-1">
              <Search className="h-4 w-4 text-[#10B981]" aria-hidden="true" />
              <input
                type="text"
                autoFocus
                value={paletteQuery}
                onChange={(e) => setPaletteQuery(e.target.value)}
                placeholder="Jump to chat or section..."
                className="flex-1 bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setPaletteOpen(false)}
                aria-label="Close palette"
                className="rounded-md p-1 text-[var(--text-secondary)] hover:bg-[var(--hover)]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <div className="mt-2 max-h-64 overflow-y-auto space-y-1">
              {[
                { label: "Chats", href: "/chats" },
                { label: "Contacts & QR", href: "/chats?view=add-person" },
                { label: "Notes to Self", href: "/notes" },
                { label: "Guide", href: "/chats?view=guide" },
                { label: "Settings", href: "/settings" },
              ]
                .filter((item) =>
                  item.label.toLowerCase().includes(paletteQuery.trim().toLowerCase()),
                )
                .map((item) => (
                  <button
                    key={item.href}
                    type="button"
                    onClick={() => {
                      setPaletteOpen(false);
                      navigateWithLoader(item.href);
                    }}
                    className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--hover)]"
                  >
                    <span>{item.label}</span>
                    <span className="font-mono text-[10px] text-[var(--text-secondary)]">
                      {item.href}
                    </span>
                  </button>
                ))}
              {filteredChats.length > 0 && (
                <div className="pt-1 border-t border-[var(--border)]">
                  {filteredChats.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        setPaletteOpen(false);
                        useChatStore.getState().setActiveChat(c.id);
                        navigateWithLoader("/chats");
                      }}
                      className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--hover)]"
                    >
                      <span className="truncate">{c.alias}</span>
                      {c.unreadCount > 0 && (
                        <span className="rounded-full bg-[#10B981] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#04140E]">
                          {c.unreadCount}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Keyboard Shortcuts Modal (?) */}
      {shortcutsOpen && (
        <div
          data-testid="shortcuts-modal"
          role="dialog"
          aria-modal="true"
          aria-label="Keyboard shortcuts"
          onClick={() => setShortcutsOpen(false)}
          className="fixed inset-0 z-[120] flex items-center justify-center bg-black/50 px-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-[var(--shadow-card)]"
          >
            <div className="flex items-center justify-between pb-3 border-b border-[var(--border)]">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Keyboard Shortcuts
              </h2>
              <button
                type="button"
                onClick={() => setShortcutsOpen(false)}
                aria-label="Close shortcuts"
                className="rounded-md p-1 text-[var(--text-secondary)] hover:bg-[var(--hover)]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <ul className="mt-3 space-y-2 text-xs text-[var(--text-secondary)]">
              {[
                ["Ctrl / Cmd + K", "Quick command palette"],
                ["Alt + U", "Jump to next unread thread"],
                ["Alt + 1..5", "Switch main sections"],
                ["Shift + Esc", "Quick-Hide privacy curtain"],
                ["?", "Toggle this shortcut guide"],
              ].map(([keys, desc]) => (
                <li key={keys} className="flex items-center justify-between gap-2">
                  <span>{desc}</span>
                  <kbd className="rounded border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-primary)]">
                    {keys}
                  </kbd>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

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

      <AppLockGate />
      <VaultRecoveryGate />
      <VaultAuthGate />
    </>
  );
}
