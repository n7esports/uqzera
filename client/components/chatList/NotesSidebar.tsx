"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Folder,
  FolderPlus,
  Lock,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useChatStore } from "../../store/useChatStore";
import { useVaultStore } from "../../store/useVaultStore";
import { useSettingsStore } from "../../store/useSettingsStore";

const FOLDERS_STORAGE_KEY = "uqzera.notes.folders";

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
  } catch {
    // Ignore storage errors.
  }
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function formatTime(timestamp: number): string {
  const date = new Date(timestamp);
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
  const [selectedFolder, setSelectedFolder] = useState<string>("All");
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
  }, []);

  const shortShareId = useMemo(() => {
    if (!identity) return "";
    const shareId = `uqz1.${bytesToHex(identity.encryptionPublicKey)}`;
    return `${shareId.slice(0, 11)}...${shareId.slice(-6)}`;
  }, [identity]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return notes.filter((note) => {
      const matchesFolder =
        selectedFolder === "All" ||
        folderState.assignments[note.id] === selectedFolder;
      if (!matchesFolder) return false;
      return (
        !needle ||
        note.title.toLowerCase().includes(needle) ||
        note.snippet.toLowerCase().includes(needle)
      );
    });
  }, [notes, query, selectedFolder, folderState.assignments]);

  const persistFolders = (next: StoredFolderState) => {
    setFolderState(next);
    writeFolderState(next);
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
    if (!cleaned || cleaned === "All" || folderState.folders.includes(cleaned)) {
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
    if (selectedFolder === name) setSelectedFolder("All");
  };

  const isLight = theme === "light";
  const bgSurface = isLight ? "bg-white" : "bg-[#0A0D14]";
  const bgElevated = isLight ? "bg-[#F8F9FB]" : "bg-[#121824]";
  const bgDeep = isLight ? "bg-[#F8F9FB]" : "bg-[#080C14]";
  const borderColor = isLight ? "border-[#E5E7EB]" : "border-white/[0.08]";
  const textPrimary = isLight ? "text-[#111827]" : "text-gray-100";
  const textSecondary = isLight ? "text-[#4B5563]" : "text-gray-300";
  const textMuted = isLight ? "text-[#6B7280]" : "text-gray-400";
  const accentText = isLight ? "text-[#0F766E]" : "text-[#10B981]";
  const accentBg = isLight ? "bg-[#0F766E]/10" : "bg-[#10B981]/10";
  const hoverBg = isLight ? "hover:bg-gray-100" : "hover:bg-white/[0.04]";
  const primaryBtn = isLight
    ? "bg-[#0F766E] text-white hover:bg-[#0D6560]"
    : "bg-[#10B981] text-[#080C14] hover:bg-[#059669]";

  return (
    <div className={`flex min-h-0 flex-1 flex-col ${bgSurface}`}>
      <input
        ref={importInputRef}
        type="file"
        accept=".json,.md,.markdown,.txt"
        onChange={handleImportFile}
        className="hidden"
        aria-label="Import notes file"
      />

      {/* Header */}
      <div className={`flex items-center justify-between border-b ${borderColor} px-4 py-3`}>
        <div className="min-w-0">
          <h2 className={`truncate text-sm font-semibold ${textPrimary}`}>Private Notes</h2>
          <p className={`truncate font-mono text-[10px] ${textMuted}`}>
            {isUnlocked && shortShareId ? shortShareId : "Vault locked"}
          </p>
        </div>
        <button
          type="button"
          aria-label="Create new note"
          title="Create new note"
          onClick={() => void createNote("", "", true)}
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${accentText} transition ${hoverBg}`}
        >
          <Plus className="h-4 w-4" strokeWidth={2} />
        </button>
      </div>

      {/* Compact Note CTAs */}
      <div className={`grid grid-cols-3 gap-1.5 border-b ${borderColor} ${bgDeep} px-3 py-2`}>
        <button
          type="button"
          onClick={() => void createNote("", "", true)}
          className={`inline-flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-semibold transition ${primaryBtn}`}
        >
          <Plus className="h-3 w-3 shrink-0" />
          <span className="truncate">Create new note</span>
        </button>
        <button
          type="button"
          onClick={() => importInputRef.current?.click()}
          className={`inline-flex items-center justify-center gap-1 rounded-lg border ${borderColor} ${bgElevated} px-2 py-1.5 text-[11px] font-medium ${textSecondary} transition ${hoverBg}`}
        >
          <Upload className="h-3 w-3 shrink-0" />
          <span className="truncate">Import notes</span>
        </button>
        <button
          type="button"
          onClick={() => setShowFolderManager((open) => !open)}
          aria-expanded={showFolderManager}
          className={`inline-flex items-center justify-center gap-1 rounded-lg border ${
            showFolderManager
              ? "border-[#10B981]/40 bg-[#10B981]/10 text-[#10B981]"
              : `${borderColor} ${bgElevated} ${textSecondary} ${hoverBg}`
          } px-2 py-1.5 text-[11px] font-medium transition`}
        >
          <Folder className="h-3 w-3 shrink-0" />
          <span className="truncate">Manage folders</span>
        </button>
      </div>

      {/* Inline Folder Manager */}
      {showFolderManager && (
        <div className={`border-b ${borderColor} ${bgDeep} px-3 py-2.5`}>
          <div className="mb-2 flex items-center justify-between">
            <span className={`text-[11px] font-semibold ${textPrimary}`}>Folders</span>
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
              placeholder="New folder..."
              aria-label="New folder name"
              className={`min-w-0 flex-1 rounded-lg border ${borderColor} ${bgElevated} px-2.5 py-1.5 text-xs ${textPrimary} placeholder:text-gray-500 outline-none focus:border-[#10B981]`}
            />
            <button
              type="submit"
              aria-label="Add folder"
              className={`inline-flex shrink-0 items-center justify-center rounded-lg px-2.5 py-1.5 text-xs font-semibold ${primaryBtn}`}
            >
              <FolderPlus className="h-3.5 w-3.5" />
            </button>
          </form>
          {folderState.folders.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1">
              {folderState.folders.map((folder) => (
                <span
                  key={folder}
                  className={`inline-flex items-center gap-1 rounded-md border ${borderColor} ${bgElevated} px-2 py-0.5 text-[11px] ${textSecondary}`}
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

      {/* Search */}
      <div className="relative px-3 py-2.5">
        <Search
          className={`pointer-events-none absolute left-6 top-1/2 h-3.5 w-3.5 -translate-y-1/2 ${textMuted}`}
        />
        <input
          type="text"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search notes..."
          aria-label="Search notes"
          className={`w-full rounded-lg border ${borderColor} ${bgElevated} py-2 pl-9 pr-3 text-xs ${textPrimary} outline-none placeholder:text-gray-500 focus:border-[#10B981]/60`}
        />
      </div>

      {/* Folder Filter Pills */}
      {folderState.folders.length > 0 && (
        <div className="custom-scrollbar flex gap-1 overflow-x-auto px-3 pb-2">
          {["All", ...folderState.folders].map((folder) => (
            <button
              key={folder}
              type="button"
              onClick={() => setSelectedFolder(folder)}
              className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-medium transition ${
                selectedFolder === folder
                  ? `${accentBg} ${accentText}`
                  : `${textMuted} ${hoverBg}`
              }`}
            >
              {folder}
            </button>
          ))}
        </div>
      )}

      {statusMessage && (
        <div className={`mx-3 mb-2 flex items-center justify-between rounded-lg border ${borderColor} ${bgElevated} px-2.5 py-1.5 text-[11px] ${accentText}`}>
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
      <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto">
        {visible.length === 0 && (
          <p className={`px-4 py-8 text-center text-xs ${textMuted}`}>
            No notes found
          </p>
        )}
        {visible.map((note) => (
          <button
            key={note.id}
            type="button"
            aria-pressed={note.id === activeNoteId}
            onClick={() => {
              setActiveNoteId(note.id);
              setNotesTab(note.isDraft ? "drafts" : "saved");
            }}
            className={`flex w-full flex-col gap-1 border-b border-l-2 ${borderColor} px-4 py-3 text-left transition ${
              note.id === activeNoteId
                ? `border-l-[#10B981] ${accentBg} ${accentText}`
                : `border-l-transparent ${textSecondary} ${hoverBg}`
            }`}
          >
            <span className="flex items-center justify-between gap-2">
              <span className="truncate text-sm font-medium">
                {note.title || "Untitled"}
              </span>
              <span
                className={`flex shrink-0 items-center gap-1 font-mono text-[10px] ${textMuted}`}
              >
                <Lock className="h-2.5 w-2.5" aria-hidden="true" />
                {formatTime(note.updatedAt)}
              </span>
            </span>
            <span className={`line-clamp-1 text-xs ${textMuted}`}>
              {note.snippet || "Empty note"}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
