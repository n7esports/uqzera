"use client";

import React from "react";
import IconRail from "./IconRail";
import MobileBottomBar from "./MobileBottomBar";

export function RouteShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-[100dvh] w-full flex-col overflow-hidden bg-[var(--canvas)] text-[var(--text-primary)] md:flex-row">
      <IconRail className="hidden w-16 shrink-0 md:flex" />
      <main className="min-h-0 min-w-0 flex-1 overflow-y-auto bg-[var(--canvas)]">
        {children}
      </main>
      <MobileBottomBar />
    </div>
  );
}
