"use client";

import React from "react";
import { usePathname } from "next/navigation";
import { VaultAuthGate } from "@/components/auth/VaultAuthGate";

const APP_ROUTE_PREFIXES = ["/chats", "/groups", "/notes", "/settings"];

function isAppRoute(pathname: string | null): boolean {
  if (!pathname) return false;
  return APP_ROUTE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

/**
 * Enforces the UQZERA Vault Protocol v1.11.3 cryptographic authentication gate
 * (`VaultAuthGate`) on all application routes. Never silently initializes a
 * vault or renders `/chats` until the user creates, unlocks, or restores a vault.
 */
export function DeviceSetupGate({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  if (!isAppRoute(pathname)) {
    return <>{children}</>;
  }
  return <VaultAuthGate>{children}</VaultAuthGate>;
}
