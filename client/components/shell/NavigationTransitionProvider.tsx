"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { getNavDirection } from "../../lib/motion";
import { useSettingsStore } from "../../store/useSettingsStore";
import { WorkspaceSkeleton } from "./WorkspaceSkeleton";

const MIN_DISPLAY_MS = 240;
const SAFETY_TIMEOUT_MS = 2500;
const FADE_OUT_MS = 180;

export function getRouteLoadingLabel(href: string): string {
  const lower = href.toLowerCase();
  if (lower.includes("view=add-person") || lower.startsWith("/contacts")) {
    return "Opening Contacts";
  }
  if (lower.startsWith("/groups")) {
    return "Opening Groups";
  }
  if (lower.includes("view=guide") || lower.startsWith("/guide")) {
    return "Opening Guide";
  }
  if (lower.startsWith("/notes")) {
    return "Opening Notes";
  }
  if (lower.startsWith("/settings")) {
    return "Opening Settings";
  }
  if (lower.startsWith("/chats")) {
    return "Opening Chats";
  }
  return "Opening UQZERA";
}

interface NavigationTransitionContextValue {
  navigateWithLoader: (_href: string) => void;
  startLoader: (_href: string) => void;
  isTransitioning: boolean;
  navDirection: -1 | 0 | 1;
}

const NavigationTransitionContext = createContext<NavigationTransitionContextValue>({
  navigateWithLoader: () => {},
  startLoader: () => {},
  isTransitioning: false,
  navDirection: 0,
});

export function useNavigationTransition() {
  return useContext(NavigationTransitionContext);
}

let globalNavigateTrigger: ((_href: string) => void) | null = null;

export function navigateWithLoader(href: string): void {
  if (globalNavigateTrigger) {
    globalNavigateTrigger(href);
  } else if (typeof window !== "undefined") {
    window.location.assign(href);
  }
}

export function NavigationTransitionProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const routeTransitionStyle = useSettingsStore((s) => s.routeTransitionStyle);
  const currentKey = `${pathname ?? ""}${searchParams?.toString() ? `?${searchParams.toString()}` : ""}`;

  const [visible, setVisible] = useState(false);
  const [fadingOut, setFadingOut] = useState(false);
  const [label, setLabel] = useState("Opening UQZERA");
  const [navDirection, setNavDirection] = useState<-1 | 0 | 1>(0);

  const startedAtRef = useRef<number>(0);
  const targetKeyRef = useRef<string | null>(null);
  const safetyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const finishTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimers = useCallback(() => {
    if (safetyTimerRef.current) clearTimeout(safetyTimerRef.current);
    if (finishTimerRef.current) clearTimeout(finishTimerRef.current);
    safetyTimerRef.current = null;
    finishTimerRef.current = null;
  }, []);

  const dismissOverlay = useCallback(() => {
    clearTimers();
    setFadingOut(true);
    finishTimerRef.current = setTimeout(() => {
      setVisible(false);
      setFadingOut(false);
      targetKeyRef.current = null;
    }, FADE_OUT_MS);
  }, [clearTimers]);

  const startLoader = useCallback(
    (href: string) => {
      if (href === currentKey) return;
      setNavDirection(getNavDirection(currentKey, href));
      if (routeTransitionStyle !== "shield-slide") {
        return;
      }
      clearTimers();
      startedAtRef.current = Date.now();
      targetKeyRef.current = href;
      setLabel(getRouteLoadingLabel(href));
      setFadingOut(false);
      setVisible(true);
      safetyTimerRef.current = setTimeout(() => {
        dismissOverlay();
      }, SAFETY_TIMEOUT_MS);
    },
    [clearTimers, currentKey, dismissOverlay, routeTransitionStyle],
  );

  const triggerNavigate = useCallback(
    (href: string) => {
      if (href === currentKey) return;
      startLoader(href);
      router.push(href);
    },
    [currentKey, router, startLoader],
  );

  useEffect(() => {
    globalNavigateTrigger = triggerNavigate;
    return () => {
      if (globalNavigateTrigger === triggerNavigate) {
        globalNavigateTrigger = null;
      }
    };
  }, [triggerNavigate]);

  const prevKeyRef = useRef(currentKey);
  // Complete transition smoothly once route matches or updates
  useEffect(() => {
    const keyChanged = prevKeyRef.current !== currentKey;
    prevKeyRef.current = currentKey;
    if (!visible) return;
    if (!keyChanged && targetKeyRef.current && targetKeyRef.current !== currentKey) {
      return;
    }
    const elapsed = Date.now() - startedAtRef.current;
    const remaining = Math.max(0, MIN_DISPLAY_MS - elapsed);
    const timer = setTimeout(() => {
      dismissOverlay();
    }, remaining);
    return () => clearTimeout(timer);
  }, [currentKey, visible, dismissOverlay]);

  // Intercept internal <a> clicks and browser popstate transitions
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onDocumentClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }
      const target = (event.target as HTMLElement | null)?.closest("a[href]") as HTMLAnchorElement | null;
      if (!target || target.target === "_blank" || target.hasAttribute("download")) return;
      const href = target.getAttribute("href");
      if (!href || !href.startsWith("/") || href.startsWith("//")) return;
      if (href === currentKey) return;
      startLoader(href);
    };
    const onPopState = () => {
      const nextHref = `${window.location.pathname}${window.location.search}`;
      startLoader(nextHref);
    };
    document.addEventListener("click", onDocumentClick, true);
    window.addEventListener("popstate", onPopState);
    return () => {
      document.removeEventListener("click", onDocumentClick, true);
      window.removeEventListener("popstate", onPopState);
      clearTimers();
    };
  }, [clearTimers, currentKey, startLoader]);

  return (
    <NavigationTransitionContext.Provider
      value={{
        navigateWithLoader: triggerNavigate,
        startLoader,
        isTransitioning: visible,
        navDirection,
      }}
    >
      {children}
      {visible && (
        <div
          data-testid="fullpage-route-loader"
          className={`fixed inset-0 z-[9999] transition-opacity duration-[180ms] ${
            fadingOut ? "opacity-0 pointer-events-none" : "opacity-100"
          }`}
        >
          <WorkspaceSkeleton label={label} />
        </div>
      )}
    </NavigationTransitionContext.Provider>
  );
}
