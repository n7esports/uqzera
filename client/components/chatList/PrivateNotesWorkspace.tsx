"use client";

import React from "react";
import { ArrowLeft } from "lucide-react";
import { useChatStore } from "../../store/useChatStore";
import { useSettingsStore } from "../../store/useSettingsStore";
import NotesSidebar from "./NotesSidebar";
import PrivateNotesView from "../chat/PrivateNotesView";

export default function PrivateNotesWorkspace() {
  const theme = useSettingsStore((s) => s.theme);
  const activeNoteId = useChatStore((s) => s.activeNoteId);
  const setActiveNoteId = useChatStore((s) => s.setActiveNoteId);

  const isLight = theme === "light";
  const sidebarBg = isLight ? "bg-white" : "bg-[#0A0D14]";
  const canvasBg = isLight ? "bg-[#F3F4F6]" : "bg-[#0A0D14]";
  const borderColor = isLight ? "border-[#E5E7EB]" : "border-white/[0.08]";
  const textPrimary = isLight ? "text-[#111827]" : "text-[#F3F4F6]";
  const hoverBg = isLight ? "hover:bg-[#F3F4F6]" : "hover:bg-white/[0.05]";

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden md:flex-row">
      {/* Left Notes Sidebar */}
      <aside
        aria-label="Notes sidebar"
        className={`${
          activeNoteId ? "hidden md:flex" : "flex"
        } min-h-0 w-full shrink-0 flex-col border-b md:h-full md:w-80 md:border-b-0 md:border-r ${borderColor} ${sidebarBg}`}
      >
        <NotesSidebar />
      </aside>

      {/* Right Notes Canvas */}
      <main
        aria-label="Notes editor"
        className={`${
          activeNoteId ? "flex" : "hidden md:flex"
        } min-h-0 min-w-0 flex-1 flex-col overflow-hidden ${canvasBg}`}
      >
        {activeNoteId && (
          <div
            className={`flex shrink-0 items-center gap-2 border-b px-4 py-2.5 md:hidden ${borderColor} ${sidebarBg}`}
          >
            <button
              type="button"
              aria-label="Back to notes list"
              onClick={() => setActiveNoteId(null)}
              className={`flex h-8 w-8 items-center justify-center rounded-lg ${textPrimary} ${hoverBg}`}
            >
              <ArrowLeft className="h-4 w-4" strokeWidth={2} />
            </button>
            <span className={`text-sm font-medium ${textPrimary}`}>Notes</span>
          </div>
        )}
        <PrivateNotesView />
      </main>
    </div>
  );
}
