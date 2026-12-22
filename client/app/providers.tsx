"use client";

import React, { Suspense, useEffect } from "react";
import { MotionConfig } from "framer-motion";
import { ThemeProvider } from "../components/providers/ThemeProvider";
import { DeviceSetupGate } from "../components/onboarding/DeviceSetupGate";
import { WorkspaceEffectsProvider } from "../components/providers/WorkspaceEffectsProvider";
import { NavigationTransitionProvider } from "../components/shell/NavigationTransitionProvider";

export function Providers({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
      return;
    }

    const isLocalhost =
      window.location.hostname === "localhost" ||
      window.location.hostname === "127.0.0.1";

    if (process.env.NODE_ENV !== "production" || isLocalhost) {
      navigator.serviceWorker.getRegistrations().then((registrations) => {
        for (const registration of registrations) {
          void registration.unregister();
        }
      });
      if ("caches" in window) {
        caches.keys().then((keys) => {
          for (const key of keys) {
            void caches.delete(key);
          }
        });
      }
      return;
    }

    void navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .catch(() => {
        // A failed registration must not break the app; the next load retries.
      });
  }, []);

  return (
    <MotionConfig reducedMotion="user">
      <ThemeProvider>
        <Suspense fallback={null}>
          <NavigationTransitionProvider>
            <DeviceSetupGate>
              <WorkspaceEffectsProvider>{children}</WorkspaceEffectsProvider>
            </DeviceSetupGate>
          </NavigationTransitionProvider>
        </Suspense>
      </ThemeProvider>
    </MotionConfig>
  );
}

export default Providers;