"use client";

import React from "react";
import { useChatStore } from "../../store/useChatStore";
import NotesSidebar from "./NotesSidebar";
import PrivateNotesView from "../chat/PrivateNotesView";

export default function PrivateNotesWorkspace() {
  const activeNoteId = useChatStore((s) => s.activeNoteId);

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden md:flex-row">
      {/* Left Notes Sidebar */}
      <aside
        aria-label="Notes sidebar"
        className={`${
          activeNoteId ? "hidden md:flex" : "flex uqz-fade-slide-in"
        } h-full min-h-0 w-full flex-1 flex-col bg-[var(--sidebar)] md:w-80 md:flex-none md:shrink-0 md:border-r md:border-[var(--border)]`}
      >
        <NotesSidebar />
      </aside>

      {/* Right Notes Canvas */}
      <main
        aria-label="Notes editor"
        className={`${
          activeNoteId ? "flex uqz-panel-slide-in" : "hidden md:flex"
        } min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[var(--canvas)]`}
      >
        <PrivateNotesView />
      </main>
    </div>
  );
}
