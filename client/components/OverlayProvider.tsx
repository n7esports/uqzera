"use client";

import React from "react";
import { useChatStore } from "../store/useChatStore";
import { Toast } from "./Toast";

export function OverlayProvider({ children }: { children: React.ReactNode }) {
  const toasts = useChatStore((s) => s.toasts);
  const dismissToast = useChatStore((s) => s.dismissToast);

  return (
    <>
      {children}

      {/* Toast Host */}
      <div className="pointer-events-none fixed left-4 right-4 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] md:left-auto md:bottom-6 md:right-6 z-[100] flex md:w-full md:max-w-sm flex-col gap-3">
        {toasts.map((toast) => (
          <Toast
            key={toast.id}
            id={toast.id}
            message={toast.message}
            type={toast.type}
            onDismiss={dismissToast}
          />
        ))}
      </div>
    </>
  );
}
