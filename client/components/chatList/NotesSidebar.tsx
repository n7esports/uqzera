"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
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
import { useVaultStore } from "../../store/useVaultStore";
import { useSettingsStore } from "../../store/useSettingsStore";

const BUILTIN_TABS = ["All", "Pinned", "Keys & IDs"] as const;
const FOLDERS_STORAGE_KEY = "uqzera.notes.folders";
const FOLDERS_EVENT = "uqzera:folders-updated";
const OPEN_FOLDERS_EVENT = "uqzera:open-folder-manager";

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

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function formatTime(timestamp: number): string {
  const date = new Date(timestamp);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) {
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }
  return date.toLocaleDateString([], { month: "short", day: "numeric" });
}

export default function NotesSidebar() {
  const theme = useSettingsStore((s) => s.theme);
  const identity = useVaultStore((s) => s.identity);
  const isUnlocked = useVaultStore((s) => s.isUnlocked);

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
  const [showFolderManager, setShowFolderManager] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setFolderState(readFolderState());
    const syncFolders = () => setFolderState(readFolderState());
    const openManager = () => setShowFolderManager(true);
    window.addEventListener(FOLDERS_EVENT, syncFolders);
    window.addEventListener("storage", syncFolders);
    window.addEventListener(OPEN_FOLDERS_EVENT, openManager);
    return () => {
      window.removeEventListener(FOLDERS_EVENT, syncFolders);
      window.removeEventListener("storage", syncFolders);
      window.removeEventListener(OPEN_FOLDERS_EVENT, openManager);
    };
  }, []);

  const shortShareId = useMemo(() => {
    if (!identity) return "";
    const shareId = `uqz1.${bytesToHex(identity.encryptionPublicKey)}`;
    return `${shareId.slice(0, 11)}...${shareId.slice(-6)}`;
  }, [identity]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return notes.filter((note) => {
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
      if (!needle) return true;
      return (
        note.title.toLowerCase().includes(needle) ||
        note.body.toLowerCase().includes(needle) ||
        note.snippet.toLowerCase().includes(needle)
      );
    });
  }, [notes, query, selectedTab, folderState.assignments]);

  const persistFolders = (next: StoredFolderState) => {
    setFolderState(next);
    writeFolderState(next);
  };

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

  const isLight = theme === "light";
  const bgSurface = isLight ? "bg-white" : "bg-[#0A0D14]";
  const bgElevated = isLight ? "bg-[#F3F4F6]" : "bg-[#121824]";
  const borderColor = isLight ? "border-[#E5E7EB]" : "border-white/[0.08]";
  const textPrimary = isLight ? "text-[#111827]" : "text-[#F3F4F6]";
  const textSecondary = isLight ? "text-[#4B5563]" : "text-[#9CA3AF]";
  const textMuted = isLight ? "text-[#6B7280]" : "text-[#6B7280]";
  const accentText = isLight ? "text-[#0F766E]" : "text-[#10B981]";
  const accentBg = isLight ? "bg-[#0F766E]/10" : "bg-[#10B981]/10";
  const accentBorder = isLight ? "border-[#0F766E]/30" : "border-[#10B981]/30";
  const focusRing = isLight
    ? "focus-within:border-[#0F766E] focus-within:ring-[#0F766E]/20"
    : "focus-within:border-[#10B981] focus-within:ring-[#10B981]/20";
  const hoverBg = isLight ? "hover:bg-[#F3F4F6]" : "hover:bg-white/[0.04]";
  const primaryBtn = isLight
    ? "bg-[#0F766E] text-white hover:bg-[#0D6560]"
    : "bg-[#10B981] text-[#080C14] hover:bg-[#059669]";

  const allTabs = [...BUILTIN_TABS, ...folderState.folders];

  return (
    <div className={`flex min-h-0 flex-1 flex-col font-sans ${bgSurface}`}>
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
          className={`flex items-center gap-2.5 rounded-full border ${borderColor} ${bgElevated} px-3.5 py-1.5 transition-colors focus-within:ring-1 ${focusRing}`}
        >
          <Search className={`h-4 w-4 shrink-0 ${textSecondary}`} strokeWidth={1.8} aria-hidden="true" />
          <input
            type="text"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={handleSearchKeyDown}
            placeholder="Search or create a note"
            aria-label="Search or create a note"
            className={`w-full border-none bg-transparent text-sm outline-none ring-0 placeholder:text-[#6B7280] focus:outline-none focus:ring-0 ${textPrimary}`}
          />
          {query && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => setQuery("")}
              className={`shrink-0 ${textMuted}`}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Green/Teal outline Notes heading */}
      <div className={`flex shrink-0 items-center justify-between px-4 py-2 text-base font-semibold ${textPrimary}`}>
        <div className="flex min-w-0 items-center gap-2">
          <FileText className={`h-[18px] w-[18px] shrink-0 ${accentText}`} strokeWidth={1.8} aria-hidden="true" />
          <span className="truncate">Notes</span>
        </div>
        <span className={`font-mono text-[11px] font-normal ${textMuted}`}>{notes.length}</span>
      </div>

      {/* Inline Folder Manager */}
      {showFolderManager && (
        <div className={`mx-3 mb-2 rounded-xl border ${borderColor} ${bgElevated} p-3`}>
          <div className="mb-2 flex items-center justify-between">
            <span className={`text-xs font-semibold ${textPrimary}`}>Manage folders</span>
            <button
              type="button"
              aria-label="Close folder manager"
              onClick={() => setShowFolderManager(false)}
              className={`rounded p-0.5 ${textMuted} ${hoverBg}`}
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
              className={`min-w-0 flex-1 rounded-lg border ${borderColor} ${bgSurface} px-2.5 py-1.5 text-xs ${textPrimary} placeholder:text-[#6B7280] outline-none`}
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
                  className={`inline-flex items-center gap-1 rounded-md border ${borderColor} ${bgSurface} px-2 py-0.5 text-[11px] ${textSecondary}`}
                >
                  <span>{folder}</span>
                  <button
                    type="button"
                    aria-label={`Remove folder ${folder}`}
                    onClick={() => handleDeleteFolder(folder)}
                    className={`${textMuted} hover:text-red-400`}
                  >
                    <Trash2 className="h-2.5 w-2.5" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Folder Filter Chips */}
      <div className="custom-scrollbar flex shrink-0 gap-1.5 overflow-x-auto px-4 pb-2.5">
        {allTabs.map((tab) => {
          const active = selectedTab === tab;
          return (
            <button
              key={tab}
              type="button"
              onClick={() => setSelectedTab(tab)}
              className={`shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                active
                  ? `${accentBorder} ${accentBg} ${accentText}`
                  : `${borderColor} transparent ${textSecondary} ${hoverBg}`
              }`}
            >
              {tab}
            </button>
          );
        })}
      </div>

      {statusMessage && (
        <div
          className={`mx-4 mb-2 flex items-center justify-between rounded-lg border ${borderColor} ${bgElevated} px-2.5 py-1.5 text-[11px] ${accentText}`}
        >
          <span className="truncate">{statusMessage}</span>
          <button
            type="button"
            aria-label="Dismiss status"
            onClick={() => setStatusMessage(null)}
            className={textMuted}
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}

      {/* Notes List */}
      <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto px-2.5 space-y-1">
        {visible.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 py-12 text-center">
            <FileText
              className={`h-9 w-9 ${accentText} opacity-70`}
              strokeWidth={1.6}
              aria-hidden="true"
            />
            <p className={`text-sm font-medium ${textMuted}`}>
              {notes.length === 0 ? "No notes yet" : "No matching notes"}
            </p>
            {query.trim() && (
              <button
                type="button"
                onClick={() => {
                  void createNote(query.trim(), "", true);
                  setQuery("");
                }}
                className={`rounded-lg border ${borderColor} ${bgElevated} px-3 py-1.5 text-xs font-medium ${accentText} transition ${hoverBg}`}
              >
                Create &ldquo;{query.trim()}&rdquo;
              </button>
            )}
          </div>
        ) : (
          visible.map((note) => {
            const isSelected = note.id === activeNoteId;
            const assignedFolder = folderState.assignments[note.id];
            return (
              <button
                key={note.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => {
                  setActiveNoteId(note.id);
                  setNotesTab(note.isDraft ? "drafts" : "saved");
                }}
                className={`flex w-full flex-col gap-1 rounded-xl px-3 py-2.5 text-left transition ${
                  isSelected ? `${accentBg} ${textPrimary}` : `${textSecondary} ${hoverBg}`
                }`}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-1.5 truncate text-sm font-medium">
                    <span className={`truncate ${isSelected ? accentText : textPrimary}`}>
                      {note.title || "Untitled"}
                    </span>
                    {note.pinned && (
                      <Pin className={`h-3 w-3 shrink-0 ${accentText}`} aria-label="Pinned" />
                    )}
                  </span>
                  <span
                    className={`flex shrink-0 items-center gap-1 font-mono text-[10px] tabular-nums ${textMuted}`}
                  >
                    <Lock className="h-2.5 w-2.5" aria-hidden="true" />
                    {formatTime(note.updatedAt)}
                  </span>
                </span>
                <span className="flex items-center justify-between gap-2">
                  <span className={`line-clamp-1 text-xs ${textMuted}`}>
                    {note.snippet || "Empty note"}
                  </span>
                  {assignedFolder && (
                    <span
                      className={`shrink-0 rounded border ${borderColor} px-1.5 py-0.5 font-mono text-[9px] ${textMuted}`}
                    >
                      {assignedFolder}
                    </span>
                  )}
                </span>
              </button>
            );
          })
        )}
      </div>

      {/* Footer */}
      <div className={`shrink-0 border-t ${borderColor} px-4 py-2.5`}>
        <div className={`flex items-center justify-between gap-2 font-mono text-[10px] ${textMuted}`}>
          <span className="truncate">Local SQLite vault</span>
          <span className={`truncate ${isUnlocked && shortShareId ? accentText : textMuted}`}>
            {isUnlocked && shortShareId ? shortShareId : "Vault locked"}
          </span>
        </div>
      </div>
    </div>
  );
}
