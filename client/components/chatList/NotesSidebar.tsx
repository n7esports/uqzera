"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Archive,
  FileText,
  Folder,
  FolderPlus,
  Lock,
  Pin,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useChatStore } from "../../store/useChatStore";
import type { Note } from "../../types";

const BUILTIN_TABS = ["All", "Pinned", "Keys & IDs"] as const;
const ARCHIVED_TAB = "Archived";
const FOLDERS_STORAGE_KEY = "uqzera.notes.folders";
const FOLDERS_EVENT = "uqzera:folders-updated";
const OPEN_FOLDERS_EVENT = "uqzera:open-folder-manager";
const ARCHIVED_STORAGE_KEY = "uqzera.notes.archived";
const ARCHIVED_EVENT = "uqzera:notes-archived-updated";
const SWIPE_ACTION_WIDTH = 128;
const SWIPE_SNAP_THRESHOLD = 48;

interface StoredFolderState {
  folders: string[];
  assignments: Record<string, string>;
}

function readFolderState(): StoredFolderState {
  if (typeof window === "undefined") {
    return { folders: [], assignments: {} };
  }
  try {
    const raw = window.localStorage.getItem(FOLDERS_STORAGE_KEY);
    if (!raw) return { folders: [], assignments: {} };
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) {
      return { folders: [], assignments: {} };
    }
    const candidate = parsed as Partial<StoredFolderState>;
    const folders = Array.isArray(candidate.folders)
      ? candidate.folders.filter((f): f is string => typeof f === "string" && f.trim().length > 0)
      : [];
    const assignments: Record<string, string> = {};
    if (candidate.assignments && typeof candidate.assignments === "object") {
      for (const [k, v] of Object.entries(candidate.assignments)) {
        if (typeof v === "string" && folders.includes(v)) {
          assignments[k] = v;
        }
      }
    }
    return { folders, assignments };
  } catch {
    return { folders: [], assignments: {} };
  }
}

function writeFolderState(state: StoredFolderState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(FOLDERS_STORAGE_KEY, JSON.stringify(state));
    window.dispatchEvent(new CustomEvent(FOLDERS_EVENT));
  } catch {
    // Ignore storage errors.
  }
}

function readArchivedIds(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(ARCHIVED_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is string => typeof id === "string" && id.length > 0);
  } catch {
    return [];
  }
}

function writeArchivedIds(ids: string[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(ARCHIVED_STORAGE_KEY, JSON.stringify(ids));
    window.dispatchEvent(new CustomEvent(ARCHIVED_EVENT));
  } catch {
    // Ignore storage errors.
  }
}

function formatTime(timestamp: number): string {
  const date = new Date(timestamp);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) {
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }
  return date.toLocaleDateString([], { month: "short", day: "numeric" });
}

interface SwipeableNoteRowProps {
  note: Note;
  isSelected: boolean;
  isArchived: boolean;
  isSwipedOpen: boolean;
  assignedFolder?: string;
  onSelect: () => void;
  onTogglePin: () => void;
  onToggleArchive: () => void;
  onSwipeOpen: () => void;
  onSwipeClose: () => void;
}

function SwipeableNoteRow({
  note,
  isSelected,
  isArchived,
  isSwipedOpen,
  assignedFolder,
  onSelect,
  onTogglePin,
  onToggleArchive,
  onSwipeOpen,
  onSwipeClose,
}: SwipeableNoteRowProps) {
  const [dragOffset, setDragOffset] = useState<number | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const gestureRef = useRef<{
    active: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    baseOffset: number;
    horizontalLocked: boolean;
    didSwipe: boolean;
  }>({
    active: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    baseOffset: 0,
    horizontalLocked: false,
    didSwipe: false,
  });

  const currentOffset = dragOffset !== null ? dragOffset : isSwipedOpen ? -SWIPE_ACTION_WIDTH : 0;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    gestureRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      baseOffset: isSwipedOpen ? -SWIPE_ACTION_WIDTH : 0,
      horizontalLocked: false,
      didSwipe: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = gestureRef.current;
    if (!g.active || g.pointerId !== e.pointerId) return;

    const dx = e.clientX - g.startX;
    const dy = e.clientY - g.startY;

    if (!g.horizontalLocked) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
        g.active = false;
        return;
      }
      if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy) * 1.15) {
        g.horizontalLocked = true;
        g.didSwipe = true;
        setIsDragging(true);
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Ignore pointer capture errors on synthetic events.
        }
      } else {
        return;
      }
    }

    const raw = g.baseOffset + dx;
    let clamped = Math.min(0, raw);
    if (clamped < -SWIPE_ACTION_WIDTH) {
      const overshoot = -SWIPE_ACTION_WIDTH - clamped;
      clamped = -SWIPE_ACTION_WIDTH - Math.min(20, overshoot * 0.25);
    }
    setDragOffset(clamped);
  };

  const finishGesture = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = gestureRef.current;
    if (!g.active || g.pointerId !== e.pointerId) return;
    g.active = false;

    if (g.horizontalLocked) {
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore release errors.
      }
      const finalOffset = dragOffset ?? currentOffset;
      if (finalOffset <= -SWIPE_SNAP_THRESHOLD) {
        onSwipeOpen();
      } else {
        onSwipeClose();
      }
    }

    setIsDragging(false);
    setDragOffset(null);
  };

  return (
    <div
      data-note-id={note.id}
      data-testid={`note-row-${note.id}`}
      className="relative shrink-0 overflow-hidden rounded-xl"
    >
      {/* Revealed Swipe-Left Action Tray (Pin + Archive) */}
      <div
        aria-hidden={!isSwipedOpen && dragOffset === null}
        className="absolute inset-y-0 right-0 flex w-32 items-stretch"
      >
        <button
          type="button"
          tabIndex={isSwipedOpen ? 0 : -1}
          data-testid={`note-swipe-pin-${note.id}`}
          aria-label={note.pinned ? "Unpin note" : "Pin note"}
          onClick={(e) => {
            e.stopPropagation();
            onTogglePin();
            onSwipeClose();
          }}
          className="flex w-16 flex-col items-center justify-center gap-1 bg-[var(--accent)] text-[var(--on-accent)] transition-colors hover:bg-[var(--accent-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--on-accent)]/60"
        >
          <Pin className="h-4 w-4" strokeWidth={1.9} aria-hidden="true" />
          <span className="text-[10px] font-semibold leading-none">
            {note.pinned ? "Unpin" : "Pin"}
          </span>
        </button>
        <button
          type="button"
          tabIndex={isSwipedOpen ? 0 : -1}
          data-testid={`note-swipe-archive-${note.id}`}
          aria-label={isArchived ? "Unarchive note" : "Archive note"}
          onClick={(e) => {
            e.stopPropagation();
            onToggleArchive();
            onSwipeClose();
          }}
          className="flex w-16 flex-col items-center justify-center gap-1 border-l border-[var(--border)] bg-[var(--surface)] text-[var(--text-primary)] transition-colors hover:bg-[var(--hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--accent)]/60"
        >
          <Archive className="h-4 w-4 text-[var(--text-secondary)]" strokeWidth={1.9} aria-hidden="true" />
          <span className="text-[10px] font-semibold leading-none">
            {isArchived ? "Restore" : "Archive"}
          </span>
        </button>
      </div>

      {/* Foreground Sliding Row Surface (GPU-only translate3d + spring snap-back) */}
      <div
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishGesture}
        onPointerCancel={finishGesture}
        style={{ transform: `translate3d(${currentOffset}px, 0, 0)` }}
        className={`relative z-10 w-full touch-pan-y select-none rounded-xl bg-[var(--sidebar)] ${
          isDragging ? "" : "uqz-swipe-spring"
        }`}
      >
        <button
          type="button"
          aria-pressed={isSelected}
          onClick={() => {
            if (gestureRef.current.didSwipe) {
              gestureRef.current.didSwipe = false;
              return;
            }
            if (isSwipedOpen) {
              onSwipeClose();
              return;
            }
            onSelect();
          }}
          className={`flex w-full flex-col gap-1 rounded-xl px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/60 ${
            isSelected
              ? "bg-[var(--selected)] text-[var(--accent)]"
              : "text-[var(--text-secondary)] hover:bg-[var(--hover)]"
          }`}
        >
          <span className="flex items-center justify-between gap-2">
            <span className="flex min-w-0 items-center gap-1.5 truncate text-sm font-medium">
              <span
                className={`truncate ${
                  isSelected ? "text-[var(--accent)]" : "text-[var(--text-primary)]"
                }`}
              >
                {note.title || "Untitled"}
              </span>
              {note.pinned && (
                <Pin className="h-3 w-3 shrink-0 text-[var(--accent)]" aria-label="Pinned" />
              )}
              {isArchived && (
                <Archive
                  className="h-3 w-3 shrink-0 text-[var(--text-secondary)]"
                  aria-label="Archived"
                />
              )}
            </span>
            <span className="flex shrink-0 items-center gap-1 font-mono text-[10px] tabular-nums text-[var(--text-secondary)]">
              <Lock className="h-2.5 w-2.5" aria-hidden="true" />
              {formatTime(note.updatedAt)}
            </span>
          </span>
          <span className="flex items-center justify-between gap-2">
            <span className="line-clamp-1 text-xs text-[var(--text-secondary)]">
              {note.snippet || "Empty note"}
            </span>
            {assignedFolder && (
              <span className="shrink-0 rounded border border-[var(--border)] bg-[var(--surface-subtle)] px-1.5 py-0.5 font-mono text-[9px] text-[var(--text-secondary)]">
                {assignedFolder}
              </span>
            )}
          </span>
        </button>
      </div>
    </div>
  );
}

export default function NotesSidebar() {
  const notes = useChatStore((s) => s.notes);
  const activeNoteId = useChatStore((s) => s.activeNoteId);
  const setActiveNoteId = useChatStore((s) => s.setActiveNoteId);
  const setNotesTab = useChatStore((s) => s.setNotesTab);
  const createNote = useChatStore((s) => s.createNote);
  const updateNote = useChatStore((s) => s.updateNote);

  const [query, setQuery] = useState("");
  const [selectedTab, setSelectedTab] = useState<string>("All");
  const [folderState, setFolderState] = useState<StoredFolderState>({
    folders: [],
    assignments: {},
  });
  const [archivedIds, setArchivedIds] = useState<string[]>([]);
  const [swipedNoteId, setSwipedNoteId] = useState<string | null>(null);
  const [showFolderManager, setShowFolderManager] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const listContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setFolderState(readFolderState());
    setArchivedIds(readArchivedIds());
    const syncFolders = () => setFolderState(readFolderState());
    const syncArchived = () => setArchivedIds(readArchivedIds());
    const openManager = () => setShowFolderManager(true);
    window.addEventListener(FOLDERS_EVENT, syncFolders);
    window.addEventListener(ARCHIVED_EVENT, syncArchived);
    window.addEventListener("storage", syncFolders);
    window.addEventListener("storage", syncArchived);
    window.addEventListener(OPEN_FOLDERS_EVENT, openManager);
    return () => {
      window.removeEventListener(FOLDERS_EVENT, syncFolders);
      window.removeEventListener(ARCHIVED_EVENT, syncArchived);
      window.removeEventListener("storage", syncFolders);
      window.removeEventListener("storage", syncArchived);
      window.removeEventListener(OPEN_FOLDERS_EVENT, openManager);
    };
  }, []);

  useEffect(() => {
    if (!swipedNoteId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSwipedNoteId(null);
    };
    const onPointerDownOutside = (e: PointerEvent) => {
      if (!listContainerRef.current?.contains(e.target as Node)) {
        setSwipedNoteId(null);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDownOutside);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDownOutside);
    };
  }, [swipedNoteId]);

  const archivedSet = useMemo(() => new Set(archivedIds), [archivedIds]);

  const archivedNotesCount = useMemo(
    () => notes.filter((n) => archivedSet.has(n.id)).length,
    [notes, archivedSet],
  );

  const activeNotesCount = notes.length - archivedNotesCount;

  useEffect(() => {
    if (selectedTab === ARCHIVED_TAB && archivedNotesCount === 0) {
      setSelectedTab("All");
    }
  }, [selectedTab, archivedNotesCount]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const filtered = notes.filter((note) => {
      const isArchived = archivedSet.has(note.id);
      if (selectedTab === ARCHIVED_TAB) {
        if (!isArchived) return false;
      } else {
        if (isArchived) return false;
        if (selectedTab === "Pinned" && !note.pinned) return false;
        if (
          selectedTab === "Keys & IDs" &&
          !note.body.includes("uqz1") &&
          !note.body.includes("KEY") &&
          !note.body.includes("ID")
        ) {
          return false;
        }
        if (
          selectedTab !== "All" &&
          selectedTab !== "Pinned" &&
          selectedTab !== "Keys & IDs" &&
          folderState.assignments[note.id] !== selectedTab
        ) {
          return false;
        }
      }
      if (!needle) return true;
      return (
        note.title.toLowerCase().includes(needle) ||
        note.body.toLowerCase().includes(needle) ||
        note.snippet.toLowerCase().includes(needle)
      );
    });

    return filtered.sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return b.updatedAt - a.updatedAt;
    });
  }, [notes, query, selectedTab, folderState.assignments, archivedSet]);

  const persistFolders = (next: StoredFolderState) => {
    setFolderState(next);
    writeFolderState(next);
  };

  const toggleArchiveNote = useCallback(
    (note: Note) => {
      const isCurrentlyArchived = archivedSet.has(note.id);
      const nextIds = isCurrentlyArchived
        ? archivedIds.filter((id) => id !== note.id)
        : [...archivedIds, note.id];
      setArchivedIds(nextIds);
      writeArchivedIds(nextIds);
      if (!isCurrentlyArchived) {
        if (note.pinned) {
          void updateNote(note.id, { pinned: false });
        }
        if (activeNoteId === note.id) {
          setActiveNoteId(null);
        }
        setStatusMessage("Note archived");
      } else {
        setStatusMessage("Note restored");
      }
    },
    [archivedIds, archivedSet, activeNoteId, setActiveNoteId, updateNote],
  );

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && query.trim() && visible.length === 0) {
      e.preventDefault();
      void createNote(query.trim(), "", true);
      setQuery("");
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const raw = await file.text();
      if (file.name.toLowerCase().endsWith(".json")) {
        const parsed: unknown = JSON.parse(raw);
        const list = Array.isArray(parsed) ? parsed : [parsed];
        let count = 0;
        for (const item of list) {
          if (typeof item !== "object" || item === null) continue;
          const record = item as Record<string, unknown>;
          const title =
            typeof record.title === "string"
              ? record.title
              : file.name.replace(/\.json$/i, "");
          const body = typeof record.body === "string" ? record.body : "";
          if (!title && !body) continue;
          await createNote(title, body, false);
          const createdId = useChatStore.getState().activeNoteId;
          if (createdId && typeof record.pinned === "boolean" && record.pinned) {
            await updateNote(createdId, { pinned: true });
          }
          count += 1;
        }
        setStatusMessage(
          count > 0 ? `Imported ${count} note${count === 1 ? "" : "s"}` : "No valid notes in file",
        );
      } else {
        const title = file.name.replace(/\.(md|markdown|txt)$/i, "") || "Imported Note";
        await createNote(title, raw, false);
        setStatusMessage("Imported 1 note");
      }
    } catch {
      setStatusMessage("Import failed");
    }
  };

  const handleAddFolder = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newFolderName.trim();
    if (
      !cleaned ||
      cleaned === ARCHIVED_TAB ||
      (BUILTIN_TABS as readonly string[]).includes(cleaned) ||
      folderState.folders.includes(cleaned)
    ) {
      return;
    }
    persistFolders({
      ...folderState,
      folders: [...folderState.folders, cleaned],
    });
    setNewFolderName("");
  };

  const handleDeleteFolder = (name: string) => {
    const nextAssignments: Record<string, string> = {};
    for (const [noteId, assigned] of Object.entries(folderState.assignments)) {
      if (assigned !== name) nextAssignments[noteId] = assigned;
    }
    persistFolders({
      folders: folderState.folders.filter((f) => f !== name),
      assignments: nextAssignments,
    });
    if (selectedTab === name) setSelectedTab("All");
  };

  const bgSurface = "bg-[var(--sidebar)]";
  const bgSubtle = "bg-[var(--surface-subtle)]";
  const bgInputSurface = "bg-[var(--surface)]";
  const borderColor = "border-[var(--border)]";
  const borderStrong = "border-[var(--border-strong)]";
  const textPrimary = "text-[var(--text-primary)]";
  const textSecondary = "text-[var(--text-secondary)]";
  const accentText = "text-[var(--accent)]";
  const accentBg = "bg-[var(--selected)]";
  const focusRing =
    "focus-within:border-[var(--accent)] focus-within:ring-1 focus-within:ring-[var(--accent)]";
  const hoverBg = "hover:bg-[var(--hover)]";
  const primaryBtn =
    "bg-[var(--accent)] text-[var(--on-accent)] hover:bg-[var(--accent-hover)]";

  const allTabs = [
    ...BUILTIN_TABS,
    ...folderState.folders,
    ...(archivedNotesCount > 0 ? [ARCHIVED_TAB] : []),
  ];

  return (
    <div className={`flex h-full min-h-0 flex-1 flex-col font-sans ${bgSurface}`}>
      <input
        ref={importInputRef}
        type="file"
        accept=".json,.md,.markdown,.txt"
        onChange={handleImportFile}
        className="hidden"
        aria-label="Import notes file"
      />

      {/* UQZERA Wordmark Header (matching /chats) */}
      <div className="shrink-0 px-4 pt-3 pb-2 md:pt-4 md:pb-3">
        <div className="flex h-12 items-center justify-between gap-3">
          <div
            className={`flex items-center select-none tracking-[0.14em] font-bold text-[15px] ${textPrimary}`}
          >
            <span>UQ</span>
            <span className={accentText}>Z</span>
            <span>ERA</span>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Import notes"
              title="Import notes"
              onClick={() => importInputRef.current?.click()}
              className={`flex h-8 w-8 items-center justify-center rounded-lg ${textSecondary} transition ${hoverBg}`}
            >
              <Upload className="h-4 w-4" strokeWidth={1.8} />
            </button>
            <button
              type="button"
              aria-label="Manage folders"
              title="Manage folders"
              aria-expanded={showFolderManager}
              onClick={() => setShowFolderManager((open) => !open)}
              className={`flex h-8 w-8 items-center justify-center rounded-lg transition ${
                showFolderManager ? `${accentBg} ${accentText}` : `${textSecondary} ${hoverBg}`
              }`}
            >
              <Folder className="h-4 w-4" strokeWidth={1.8} />
            </button>
            <button
              type="button"
              aria-label="New note"
              title="New note"
              onClick={() => void createNote("", "", true)}
              className={`flex h-8 w-8 items-center justify-center rounded-lg ${accentText} transition ${hoverBg}`}
            >
              <Plus className="h-4 w-4" strokeWidth={2} />
            </button>
          </div>
        </div>
      </div>

      {/* Search or create a note pill */}
      <div className="shrink-0 px-4 pb-2">
        <div
          className={`flex items-center gap-2.5 rounded-full border ${borderStrong} ${bgInputSurface} px-3.5 py-1.5 transition-colors ${focusRing}`}
        >
          <Search
            className={`h-4 w-4 shrink-0 ${textSecondary}`}
            strokeWidth={1.8}
            aria-hidden="true"
          />
          <input
            type="text"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={handleSearchKeyDown}
            placeholder="Search or create a note"
            aria-label="Search or create a note"
            className={`w-full border-none bg-transparent text-sm outline-none ring-0 placeholder:text-[var(--text-secondary)] focus:outline-none focus:ring-0 ${textPrimary}`}
          />
          {query && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => setQuery("")}
              className={`shrink-0 ${textSecondary}`}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Green/Teal outline Notes heading */}
      <div
        className={`flex shrink-0 items-center justify-between px-4 py-2 text-base font-semibold ${textPrimary}`}
      >
        <div className="flex min-w-0 items-center gap-2">
          <FileText
            className={`h-[18px] w-[18px] shrink-0 ${accentText}`}
            strokeWidth={1.8}
            aria-hidden="true"
          />
          <span className="truncate">Notes</span>
        </div>
        <span className={`font-mono text-[11px] font-normal ${textSecondary}`}>
          {selectedTab === ARCHIVED_TAB ? archivedNotesCount : activeNotesCount}
        </span>
      </div>

      {/* Inline Folder Manager */}
      {showFolderManager && (
        <div className={`mx-3 mb-2 rounded-xl border ${borderColor} ${bgSubtle} p-3 uqz-menu-pop`}>
          <div className="mb-2 flex items-center justify-between">
            <span className={`text-xs font-semibold ${textPrimary}`}>Manage folders</span>
            <button
              type="button"
              aria-label="Close folder manager"
              onClick={() => setShowFolderManager(false)}
              className={`rounded-full p-1 ${textSecondary} ${hoverBg}`}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <form onSubmit={handleAddFolder} className="flex gap-1.5">
            <input
              type="text"
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              maxLength={32}
              placeholder="New folder name..."
              aria-label="New folder name"
              className={`min-w-0 flex-1 rounded-lg border ${borderStrong} ${bgInputSurface} px-2.5 py-1.5 text-xs ${textPrimary} placeholder:text-[var(--text-secondary)] outline-none`}
            />
            <button
              type="submit"
              aria-label="Add folder"
              className={`inline-flex shrink-0 items-center justify-center rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${primaryBtn}`}
            >
              <FolderPlus className="h-3.5 w-3.5" />
            </button>
          </form>
          {folderState.folders.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {folderState.folders.map((folder) => (
                <span
                  key={folder}
                  className={`inline-flex items-center gap-1 rounded-md border ${borderColor} ${bgInputSurface} px-2 py-0.5 text-[11px] ${textSecondary}`}
                >
                  <span>{folder}</span>
                  <button
                    type="button"
                    aria-label={`Remove folder ${folder}`}
                    onClick={() => handleDeleteFolder(folder)}
                    className={`${textSecondary} hover:text-[var(--danger)]`}
                  >
                    <Trash2 className="h-2.5 w-2.5" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Folder & Archive Filter Chips */}
      <div className="custom-scrollbar flex shrink-0 gap-1.5 overflow-x-auto px-4 pb-2.5">
        {allTabs.map((tab) => {
          const active = selectedTab === tab;
          const isArchivedTab = tab === ARCHIVED_TAB;
          return (
            <button
              key={tab}
              type="button"
              data-testid={isArchivedTab ? "notes-tab-archived" : undefined}
              onClick={() => {
                setSelectedTab(tab);
                setSwipedNoteId(null);
              }}
              className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                active
                  ? `border-[var(--accent)]/40 ${accentBg} ${accentText}`
                  : `${borderColor} ${bgSubtle} ${textSecondary} ${hoverBg}`
              }`}
            >
              {isArchivedTab && <Archive className="h-3 w-3" strokeWidth={1.8} aria-hidden="true" />}
              <span>{isArchivedTab ? `${tab} (${archivedNotesCount})` : tab}</span>
            </button>
          );
        })}
      </div>

      {statusMessage && (
        <div
          className={`mx-4 mb-2 flex items-center justify-between rounded-lg border ${borderColor} ${bgSubtle} px-2.5 py-1.5 text-[11px] ${accentText} uqz-menu-pop`}
        >
          <span className="truncate">{statusMessage}</span>
          <button
            type="button"
            aria-label="Dismiss status"
            onClick={() => setStatusMessage(null)}
            className={textSecondary}
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}

      {/* Full-Height Notes List */}
      <div
        ref={listContainerRef}
        className="custom-scrollbar flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-2.5 pb-4"
      >
        {visible.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 py-12 text-center">
            <FileText
              className={`h-9 w-9 ${accentText} opacity-70`}
              strokeWidth={1.6}
              aria-hidden="true"
            />
            <p className={`text-sm font-medium ${textSecondary}`}>
              {notes.length === 0
                ? "No notes yet"
                : selectedTab === ARCHIVED_TAB
                  ? "No archived notes"
                  : "No matching notes"}
            </p>
            {query.trim() && (
              <button
                type="button"
                onClick={() => {
                  void createNote(query.trim(), "", true);
                  setQuery("");
                }}
                className={`rounded-lg border ${borderStrong} ${bgInputSurface} px-3 py-1.5 text-xs font-medium ${accentText} transition ${hoverBg}`}
              >
                Create &ldquo;{query.trim()}&rdquo;
              </button>
            )}
          </div>
        ) : (
          visible.map((note) => (
            <SwipeableNoteRow
              key={note.id}
              note={note}
              isSelected={note.id === activeNoteId}
              isArchived={archivedSet.has(note.id)}
              isSwipedOpen={swipedNoteId === note.id}
              assignedFolder={folderState.assignments[note.id]}
              onSelect={() => {
                setActiveNoteId(note.id);
                setNotesTab(note.isDraft ? "drafts" : "saved");
              }}
              onTogglePin={() => {
                void updateNote(note.id, { pinned: !note.pinned });
              }}
              onToggleArchive={() => toggleArchiveNote(note)}
              onSwipeOpen={() => setSwipedNoteId(note.id)}
              onSwipeClose={() => setSwipedNoteId((prev) => (prev === note.id ? null : prev))}
            />
          ))
        )}
      </div>
    </div>
  );
}
