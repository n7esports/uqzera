import type { Transition, Variants } from "framer-motion";

export const UQZ_SPRING: Transition = {
  type: "spring",
  stiffness: 440,
  damping: 34,
};

export const UQZ_SPRING_SNAPPY: Transition = {
  type: "spring",
  stiffness: 520,
  damping: 34,
};

export const UQZ_SPRING_INDICATOR: Transition = {
  type: "spring",
  stiffness: 450,
  damping: 36,
};

export const UQZ_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

export const UQZ_DURATIONS = {
  fast: 0.14,
  base: 0.18,
  medium: 0.22,
  send: 0.28,
} as const;

export const routeContentVariants: Variants = {
  initial: { opacity: 0, y: 4 },
  animate: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.16, ease: UQZ_EASE },
  },
};

export const messageRiseVariants: Variants = {
  initial: { opacity: 0, y: 8 },
  animate: {
    opacity: 1,
    y: 0,
    transition: { duration: UQZ_DURATIONS.medium, ease: UQZ_EASE },
  },
};

export const reactionPopVariants: Variants = {
  initial: { opacity: 0, scale: 0.6 },
  animate: {
    opacity: 1,
    scale: 1,
    transition: { type: "spring", stiffness: 500, damping: 24 },
  },
};

export const modalSurfaceVariants: Variants = {
  initial: { opacity: 0, y: 10, scale: 0.98 },
  animate: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: { duration: 0.2, ease: UQZ_EASE },
  },
  exit: {
    opacity: 0,
    y: 6,
    scale: 0.98,
    transition: { duration: 0.14, ease: UQZ_EASE },
  },
};

/**
 * Feature-detected View Transitions API wrapper.
 * Falls back cleanly to running the update synchronously on unsupported engines.
 */
export function runWithViewTransition(update: () => void): void {
  if (typeof document === "undefined") {
    update();
    return;
  }
  const doc = document as Document & {
    startViewTransition?: (_cb: () => void) => { finished: Promise<void> };
  };
  const reduced =
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!reduced && typeof doc.startViewTransition === "function") {
    try {
      doc.startViewTransition(update);
      return;
    } catch {
      // Fallback below
    }
  }
  update();
}
