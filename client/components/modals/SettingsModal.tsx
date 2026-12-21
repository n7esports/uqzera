"use client";

import React, { useCallback, useEffect, useState } from "react";
import { SettingsSidebar } from "../settings/SettingsSidebar";
import { SettingsView, type SettingsSection } from "../SettingsView";
import { useSettingsStore } from "../../store/useSettingsStore";

interface SettingsModalProps {
  isOpen: boolean;
  _onClose?: () => void;
  onClose?: () => void;
}

export default function SettingsModal({
  isOpen,
  _onClose,
  onClose,
}: SettingsModalProps) {
  const [section, setSection] = useState<SettingsSection>("linked-devices");
  const theme = useSettingsStore((s) => s.theme);
  const handleClose = useCallback(() => {
    (onClose ?? _onClose)?.();
  }, [onClose, _onClose]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        handleClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, handleClose]);

  if (!isOpen) return null;

  const isLight = theme === "light";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-0 sm:p-3 md:p-6"
      onClick={handleClose}
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
    >
      <div
        className={`flex h-[100dvh] min-h-0 w-full max-w-5xl flex-col overflow-hidden sm:h-[88dvh] sm:rounded-2xl sm:border md:h-[80vh] md:flex-row shadow-2xl ${
          isLight
            ? "border-[#E5E7EB] bg-white"
            : "border-white/[0.08] bg-[#0A0D14]"
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <SettingsSidebar active={section} onSelect={setSection} />
        <div className="min-h-0 min-w-0 flex-1 overflow-hidden">
          <SettingsView section={section} onClose={handleClose} />
        </div>
      </div>
    </div>
  );
}
