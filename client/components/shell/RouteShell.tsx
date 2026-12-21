"use client";

import React from "react";
import { usePathname } from "next/navigation";
import IconRail from "./IconRail";
import MobileBottomBar from "./MobileBottomBar";

export function RouteShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  return (
    <div className="flex h-[var(--app-height,100dvh)] w-full flex-col overflow-hidden overflow-x-hidden bg-[var(--canvas)] text-[var(--text-primary)] md:flex-row">
      <IconRail className="hidden w-16 shrink-0 md:flex" />
      <main className="min-h-0 min-w-0 flex-1 overflow-y-auto bg-[var(--canvas)]">
        <div key={pathname} className="min-h-full w-full uqz-fade-slide-in">
          {children}
        </div>
      </main>
      <MobileBottomBar />
    </div>
  );
}
