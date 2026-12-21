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
      <div className="pointer-events-none fixed bottom-6 right-6 z-[100] flex w-full max-w-sm flex-col gap-3">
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
