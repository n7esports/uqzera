import type { Transition, Variants } from "framer-motion";

export const UQZ_SPRING_SNAPPY: Transition = {
  type: "spring",
  stiffness: 520,
  damping: 36,
  mass: 0.8,
};

export const UQZ_SPRING_LAYOUT: Transition = {
  type: "spring",
  stiffness: 440,
  damping: 34,
  mass: 0.9,
};

export const UQZ_SPRING_NAV: Transition = {
  type: "spring",
  stiffness: 420,
  damping: 32,
  mass: 1,
};

export const UQZ_SPRING_POP: Transition = {
  type: "spring",
  stiffness: 500,
  damping: 24,
  mass: 0.7,
};

// Backward-compatible aliases
export const UQZ_SPRING: Transition = UQZ_SPRING_LAYOUT;
export const UQZ_SPRING_INDICATOR: Transition = UQZ_SPRING_LAYOUT;

export const UQZ_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];
export const UQZ_EASE_EXIT: [number, number, number, number] = [0.4, 0, 1, 1];

export const UQZ_DURATIONS = {
  FAST: 0.14,
  BASE: 0.2,
  PANEL: 0.24,
  SEND: 0.28,
  BOOT: 0.6,
  // Backward-compatible lowercase aliases
  fast: 0.14,
  base: 0.2,
  medium: 0.24,
  send: 0.28,
} as const;

const NAV_ORDER = ["/chats", "/contacts", "/notes", "/guide", "/settings"] as const;

function resolveNavIndex(path: string): number {
  const lower = (path || "").toLowerCase();
  if (lower.includes("view=add-person") || lower.startsWith("/contacts")) return 1;
  if (lower.startsWith("/notes")) return 2;
  if (lower.includes("view=guide") || lower.startsWith("/guide")) return 3;
  if (lower.startsWith("/settings")) return 4;
  if (lower.startsWith("/chats")) return 0;
  const idx = NAV_ORDER.findIndex((prefix) => lower.startsWith(prefix));
  return idx >= 0 ? idx : 0;
}

/**
 * Computes directional slide polarity (-1, 0, 1) across the 5 primary routes:
 * ["/chats", "/contacts", "/notes", "/guide", "/settings"].
 */
export function getNavDirection(fromPath: string, toPath: string): -1 | 0 | 1 {
  const fromIdx = resolveNavIndex(fromPath);
  const toIdx = resolveNavIndex(toPath);
  if (toIdx > fromIdx) return 1;
  if (toIdx < fromIdx) return -1;
  return 0;
}

export const routeContentVariants: Variants = {
  initial: (direction: number = 0) => ({
    opacity: 0,
    x: direction === 0 ? 0 : direction > 0 ? 18 : -18,
    y: direction === 0 ? 4 : 0,
  }),
  animate: {
    opacity: 1,
    x: 0,
    y: 0,
    transition: { duration: UQZ_DURATIONS.PANEL, ease: UQZ_EASE },
  },
};

export const messageRiseVariants: Variants = {
  initial: { opacity: 0, y: 8 },
  animate: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.22, ease: UQZ_EASE },
  },
};

export const reactionPopVariants: Variants = {
  initial: { opacity: 0, scale: 0.6 },
  animate: {
    opacity: 1,
    scale: 1,
    transition: UQZ_SPRING_POP,
  },
};

export const modalSurfaceVariants: Variants = {
  initial: { opacity: 0, y: 10, scale: 0.97 },
  animate: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: { duration: UQZ_DURATIONS.BASE, ease: UQZ_EASE },
  },
  exit: {
    opacity: 0,
    y: 6,
    scale: 0.97,
    transition: { duration: UQZ_DURATIONS.FAST, ease: UQZ_EASE_EXIT },
  },
};

/**
 * Feature-detected View Transitions API wrapper.
 * Falls back cleanly to running the update synchronously on unsupported engines.
 */
export function runWithViewTransition(
  update: () => void,
  origin?: { x: number; y: number },
): void {
  if (typeof document === "undefined") {
    update();
    return;
  }
  const doc = document as Document & {
    startViewTransition?: (_cb: () => void) => { finished: Promise<void>; ready?: Promise<void> };
  };
  const reduced =
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  if (!reduced && typeof doc.startViewTransition === "function") {
    try {
      const vt = doc.startViewTransition(update);
      if (origin && vt?.ready && typeof window !== "undefined") {
        const maxRadius = Math.hypot(
          Math.max(origin.x, window.innerWidth - origin.x),
          Math.max(origin.y, window.innerHeight - origin.y),
        );
        void vt.ready
          .then(() => {
            document.documentElement.animate(
              {
                clipPath: [
                  `circle(0px at ${origin.x}px ${origin.y}px)`,
                  `circle(${Math.ceil(maxRadius)}px at ${origin.x}px ${origin.y}px)`,
                ],
              },
              {
                duration: 240,
                easing: "cubic-bezier(0.22, 1, 0.36, 1)",
                pseudoElement: "::view-transition-new(root)",
              },
            );
          })
          .catch(() => {});
      }
      return;
    } catch {
      // Fallback below
    }
  }
  update();
}
