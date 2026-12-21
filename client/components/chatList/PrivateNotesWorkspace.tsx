"use client";

import React from "react";
import { ArrowLeft } from "lucide-react";
import { useChatStore } from "../../store/useChatStore";
import NotesSidebar from "./NotesSidebar";
import PrivateNotesView from "../chat/PrivateNotesView";

export default function PrivateNotesWorkspace() {
  const activeNoteId = useChatStore((s) => s.activeNoteId);
  const setActiveNoteId = useChatStore((s) => s.setActiveNoteId);

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden md:flex-row">
      {/* Left Notes Sidebar */}
      <aside
        aria-label="Notes sidebar"
        className={`${
          activeNoteId ? "hidden md:flex" : "flex"
        } min-h-0 w-full shrink-0 flex-col border-b md:h-full md:w-80 md:border-b-0 md:border-r border-[var(--border)] bg-[var(--sidebar)]`}
      >
        <NotesSidebar />
      </aside>

      {/* Right Notes Canvas */}
      <main
        aria-label="Notes editor"
        className={`${
          activeNoteId ? "flex" : "hidden md:flex"
        } min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[var(--canvas)]`}
      >
        {activeNoteId && (
          <div className="flex shrink-0 items-center gap-2 border-b px-4 py-2.5 md:hidden border-[var(--border)] bg-[var(--sidebar)]">
            <button
              type="button"
              aria-label="Back to notes list"
              onClick={() => setActiveNoteId(null)}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-primary)] hover:bg-[var(--hover)]"
            >
              <ArrowLeft className="h-4 w-4" strokeWidth={2} />
            </button>
            <span className="text-sm font-medium text-[var(--text-primary)]">Notes</span>
          </div>
        )}
        <PrivateNotesView />
      </main>
    </div>
  );
}
