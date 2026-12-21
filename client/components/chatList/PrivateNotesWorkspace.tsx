"use client";

import React, { useState, useMemo, useEffect, useRef } from "react";
import {
  Pin,
  Tag,
  Share2,
  Download,
  Upload,
  Folder,
  FolderPlus,
  Trash2,
  Edit,
  Eye,
  CheckSquare,
  Type,
  Code,
  Bold,
  Italic,
  Plus,
  X,
  Shield,
  AlertTriangle,
  FileText,
  Search,
  ServerOff,
  ArrowLeft,
  Save,
} from "lucide-react";
import { useChatStore } from "../../store/useChatStore";
import { useVaultStore } from "../../store/useVaultStore";
import { useSettingsStore } from "../../store/useSettingsStore";

const BUILTIN_TABS = ["All", "Pinned", "Keys & IDs"] as const;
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
    // Ignore quota or storage restriction errors.
  }
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function renderInlineFormatting(text: string, isLight: boolean): React.ReactNode[] {
  const tokens = text.split(/(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*)/g);
  return tokens.map((token, index) => {
    if (token.startsWith("`") && token.endsWith("`") && token.length > 2) {
      return (
        <code
          key={index}
          className={`rounded border px-1.5 py-0.5 font-mono text-xs ${
            isLight
              ? "border-[#E5E7EB] bg-[#F8F9FB] text-[#0F766E]"
              : "border-white/[0.08] bg-[#121824] text-[#10B981]"
          }`}
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    if (token.startsWith("**") && token.endsWith("**") && token.length > 4) {
      return (
        <strong key={index} className="font-semibold">
          {token.slice(2, -2)}
        </strong>
      );
    }
    if (token.startsWith("*") && token.endsWith("*") && token.length > 2) {
      return (
        <em key={index} className="italic">
          {token.slice(1, -1)}
        </em>
      );
    }
    return <React.Fragment key={index}>{token}</React.Fragment>;
  });
}

interface ImportedNotePayload {
  title: string;
  body: string;
  pinned?: boolean;
  checklist?: Array<{ id: string; text: string; done: boolean }>;
}

function parseImportedNotes(filename: string, rawText: string): ImportedNotePayload[] {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".json")) {
    const parsed: unknown = JSON.parse(rawText);
    const list = Array.isArray(parsed) ? parsed : [parsed];
    const normalized: ImportedNotePayload[] = [];
    for (const item of list) {
      if (typeof item !== "object" || item === null) continue;
      const obj = item as Record<string, unknown>;
      const title = typeof obj.title === "string" ? obj.title : filename.replace(/\.json$/i, "");
      const body = typeof obj.body === "string" ? obj.body : "";
      const pinned = typeof obj.pinned === "boolean" ? obj.pinned : false;
      const checklist = Array.isArray(obj.checklist)
        ? obj.checklist
            .filter(
              (c): c is { id?: unknown; text: string; done?: unknown } =>
                typeof c === "object" &&
                c !== null &&
                typeof (c as Record<string, unknown>).text === "string",
            )
            .map((c) => ({
              id: typeof c.id === "string" && c.id ? c.id : `checklist-${crypto.randomUUID()}`,
              text: c.text,
              done: Boolean(c.done),
            }))
        : undefined;
      if (title || body) {
        normalized.push({ title, body, pinned, checklist });
      }
    }
    return normalized;
  }

  const fallbackTitle = filename.replace(/\.(md|markdown|txt)$/i, "") || "Imported Note";
  return [{ title: fallbackTitle, body: rawText }];
}

export default function PrivateNotesWorkspace() {
  const theme = useSettingsStore((s) => s.theme);
  const identity = useVaultStore((s) => s.identity);
  const profile = useVaultStore((s) => s.profile);
  const isUnlocked = useVaultStore((s) => s.isUnlocked);

  const notes = useChatStore((s) => s.notes);
  const activeNoteId = useChatStore((s) => s.activeNoteId);
  const setActiveNoteId = useChatStore((s) => s.setActiveNoteId);
  const createNote = useChatStore((s) => s.createNote);
  const updateNote = useChatStore((s) => s.updateNote);
  const deleteNote = useChatStore((s) => s.deleteNote);

  const [query, setQuery] = useState("");
  const [filterTab, setFilterTab] = useState<string>("All");
  const [editMode, setEditMode] = useState(true);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showFoldersModal, setShowFoldersModal] = useState(false);
  const [folderState, setFolderState] = useState<StoredFolderState>({
    folders: [],
    assignments: {},
  });
  const [newFolderName, setNewFolderName] = useState("");
  const [noteTitle, setNoteTitle] = useState("");
  const [noteBody, setNoteBody] = useState("");
  const [checklistItems, setChecklistItems] = useState<
    Array<{ id: string; text: string; done: boolean }>
  >([]);
  const [showKeyBlock, setShowKeyBlock] = useState(false);
  const [keyBlockContent, setKeyBlockContent] = useState("");
  const [toast, setToast] = useState<{
    message: string;
    type: "success" | "error";
  } | null>(null);

  const importInputRef = useRef<HTMLInputElement | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setFolderState(readFolderState());
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const activeNote = useMemo(
    () => notes.find((n) => n.id === activeNoteId) || null,
    [notes, activeNoteId],
  );

  const shareId = useMemo(
    () => (identity ? `uqz1.${bytesToHex(identity.encryptionPublicKey)}` : ""),
    [identity],
  );

  const shortShareId = useMemo(
    () => (shareId ? `${shareId.slice(0, 11)}...${shareId.slice(-6)}` : ""),
    [shareId],
  );

  const filteredNotes = useMemo(() => {
    let result = notes;
    const needle = query.trim().toLowerCase();
    if (needle) {
      result = result.filter(
        (note) =>
          note.title.toLowerCase().includes(needle) ||
          note.body.toLowerCase().includes(needle) ||
          note.snippet.toLowerCase().includes(needle),
      );
    }
    if (filterTab === "Pinned") {
      result = result.filter((n) => n.pinned);
    } else if (filterTab === "Keys & IDs") {
      result = result.filter(
        (n) =>
          n.body.includes("uqz1") ||
          n.body.includes("KEY") ||
          n.body.includes("ID"),
      );
    } else if (filterTab !== "All") {
      result = result.filter((n) => folderState.assignments[n.id] === filterTab);
    }
    return result;
  }, [notes, query, filterTab, folderState.assignments]);

  const pinnedCount = useMemo(() => notes.filter((n) => n.pinned).length, [notes]);
  const totalCount = notes.length;

  useEffect(() => {
    if (activeNote) {
      setNoteTitle(activeNote.title);
      setNoteBody(activeNote.body);
      setEditMode(true);
      setChecklistItems(activeNote.checklist || []);
    } else {
      setNoteTitle("");
      setNoteBody("");
      setChecklistItems([]);
    }
  }, [activeNote]);

  const isLight = theme === "light";
  const sidebarBg = isLight ? "bg-white" : "bg-[#0A0D14]";
  const sidebarBorder = isLight ? "border-[#E5E7EB]" : "border-white/[0.08]";
  const inputBg = isLight ? "bg-[#F8F9FB]" : "bg-[#121824]";
  const inputBorder = isLight ? "border-[#E5E7EB]" : "border-white/[0.08]";
  const textPrimary = isLight ? "text-[#111827]" : "text-gray-100";
  const textSecondary = isLight ? "text-[#4B5563]" : "text-gray-300";
  const textMuted = isLight ? "text-[#6B7280]" : "text-gray-400";
  const accent = isLight ? "text-[#0F766E]" : "text-[#10B981]";
  const accentBg = isLight ? "bg-[#0F766E]/10" : "bg-[#10B981]/10";
  const hoverBg = isLight ? "hover:bg-gray-100" : "hover:bg-white/[0.05]";
  const activeBg = isLight ? "bg-[#0F766E]/10" : "bg-[#10B981]/10";
  const canvasBg = isLight ? "bg-white" : "bg-[#0A0D14]";
  const subbarBg = isLight ? "bg-[#F8F9FB]" : "bg-[#080C14]";
  const elevatedBg = isLight ? "bg-white" : "bg-[#121824]";
  const codeBlockBg = isLight ? "bg-[#F8F9FB]" : "bg-[#080C14]";
  const primaryBtn = isLight
    ? "bg-[#0F766E] text-white hover:bg-[#0D6560]"
    : "bg-[#10B981] text-[#080C14] hover:bg-[#059669]";

  const showToast = (message: string, type: "success" | "error") => {
    setToast({ message, type });
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 3000);
  };

  const persistFolders = (next: StoredFolderState) => {
    setFolderState(next);
    writeFolderState(next);
  };

  const handleCreateNote = () => {
    void createNote("", "", true);
  };

  const handleTriggerImport = () => {
    importInputRef.current?.click();
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const text = await file.text();
      const imported = parseImportedNotes(file.name, text);
      if (imported.length === 0) {
        showToast("No valid notes found in file", "error");
        return;
      }
      for (const entry of imported) {
        await createNote(entry.title, entry.body, false);
        const newestId = useChatStore.getState().activeNoteId;
        if (newestId && (entry.pinned || (entry.checklist && entry.checklist.length > 0))) {
          await updateNote(newestId, {
            pinned: Boolean(entry.pinned),
            ...(entry.checklist ? { checklist: entry.checklist } : {}),
          });
        }
      }
      showToast(
        imported.length === 1
          ? "Imported 1 encrypted note"
          : `Imported ${imported.length} encrypted notes`,
        "success",
      );
    } catch {
      showToast("Could not import note file", "error");
    }
  };

  const handleAddFolder = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newFolderName.trim();
    if (!cleaned) return;
    if (
      (BUILTIN_TABS as readonly string[]).includes(cleaned) ||
      folderState.folders.includes(cleaned)
    ) {
      showToast("Folder already exists", "error");
      return;
    }
    persistFolders({
      ...folderState,
      folders: [...folderState.folders, cleaned],
    });
    setNewFolderName("");
    showToast(`Created folder "${cleaned}"`, "success");
  };

  const handleDeleteFolder = (folderName: string) => {
    const nextAssignments: Record<string, string> = {};
    for (const [noteId, assigned] of Object.entries(folderState.assignments)) {
      if (assigned !== folderName) {
        nextAssignments[noteId] = assigned;
      }
    }
    persistFolders({
      folders: folderState.folders.filter((f) => f !== folderName),
      assignments: nextAssignments,
    });
    if (filterTab === folderName) {
      setFilterTab("All");
    }
    showToast(`Removed folder "${folderName}"`, "success");
  };

  const handleAssignActiveNoteFolder = (folderName: string) => {
    if (!activeNoteId) return;
    const nextAssignments = { ...folderState.assignments };
    if (!folderName) {
      delete nextAssignments[activeNoteId];
    } else {
      nextAssignments[activeNoteId] = folderName;
    }
    persistFolders({
      ...folderState,
      assignments: nextAssignments,
    });
  };

  const handleSaveNote = () => {
    if (!activeNoteId) return;
    void updateNote(activeNoteId, {
      title: noteTitle,
      body: noteBody,
      checklist: checklistItems,
      isDraft: false,
    });
    showToast("Note saved", "success");
  };

  const handleTogglePin = () => {
    if (!activeNoteId) return;
    void updateNote(activeNoteId, { pinned: !activeNote?.pinned });
    showToast(activeNote?.pinned ? "Unpinned" : "Pinned", "success");
  };

  const handleDeleteNote = () => {
    if (!activeNoteId) return;
    const deletedId = activeNoteId;
    void deleteNote(deletedId);
    if (folderState.assignments[deletedId]) {
      const nextAssignments = { ...folderState.assignments };
      delete nextAssignments[deletedId];
      persistFolders({ ...folderState, assignments: nextAssignments });
    }
    setShowDeleteConfirm(false);
    showToast("Note deleted", "success");
  };

  const handleExportJSON = () => {
    if (!activeNote) return;
    const data = JSON.stringify(activeNote, null, 2);
    const blob = new Blob([data], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `uqzera-note-${activeNote.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast("Exported as JSON", "success");
  };

  const handleShareViaP2P = () => {
    if (!activeNote) return;
    const summary = `${activeNote.title}\n\n${activeNote.body}`;
    void navigator.clipboard.writeText(summary).catch(() => {});
    showToast("Copied for P2P sharing", "success");
  };

  const handleInsertShareId = () => {
    if (!identity || !shareId) {
      showToast("Unlock vault to insert your Share ID", "error");
      return;
    }
    setNoteBody((prev) => `${prev ? `${prev}\n\n` : ""}Share ID: \`${shareId}\``);
  };

  const handleInsertChecklist = () => {
    const newItem = {
      id: `checklist-${crypto.randomUUID()}`,
      text: "",
      done: false,
    };
    setChecklistItems((prev) => [...prev, newItem]);
  };

  const handleToggleChecklist = (id: string) => {
    setChecklistItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, done: !item.done } : item)),
    );
  };

  const handleUpdateChecklistText = (id: string, text: string) => {
    setChecklistItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, text } : item)),
    );
  };

  const handleRemoveChecklistItem = (id: string) => {
    setChecklistItems((prev) => prev.filter((item) => item.id !== id));
  };

  const handleShowKeyBlock = () => {
    if (!identity || !shareId) {
      showToast("Unlock vault to view identity keys", "error");
      return;
    }
    const signPubHex = bytesToHex(identity.signingPublicKey);
    const lines = [
      "UQZERA PUBLIC IDENTITY KEYS",
      ...(profile?.name ? [`Profile: ${profile.name}`] : []),
      `X25519 Share ID: ${shareId}`,
      `Ed25519 Verify Key: ${signPubHex}`,
    ];
    setKeyBlockContent(lines.join("\n"));
    setShowKeyBlock(true);
  };

  const renderMarkdown = (content: string) => {
    const lines = content.split("\n");
    const blocks: React.ReactNode[] = [];
    let inCodeBlock = false;
    let codeLang = "";
    let codeBuffer: string[] = [];

    const flushCodeBlock = (key: number) => {
      blocks.push(
        <div
          key={`code-${key}`}
          className={`my-2 overflow-hidden rounded-lg border ${inputBorder} ${codeBlockBg}`}
        >
          {codeLang && (
            <div
              className={`border-b ${sidebarBorder} px-3 py-1 font-mono text-[10px] uppercase tracking-wider ${textMuted}`}
            >
              {codeLang}
            </div>
          )}
          <pre className="overflow-x-auto p-3">
            <code
              className={`block whitespace-pre font-mono text-xs leading-relaxed ${textPrimary}`}
            >
              {codeBuffer.join("\n")}
            </code>
          </pre>
        </div>,
      );
      codeBuffer = [];
      codeLang = "";
    };

    lines.forEach((line, i) => {
      const trimmed = line.trimStart();
      if (trimmed.startsWith("```")) {
        if (inCodeBlock) {
          flushCodeBlock(i);
          inCodeBlock = false;
        } else {
          inCodeBlock = true;
          codeLang = trimmed.slice(3).trim();
        }
        return;
      }

      if (inCodeBlock) {
        codeBuffer.push(line);
        return;
      }

      const checklistMatch = line.match(/^\[([ xX])\] (.+)$/);
      if (checklistMatch) {
        const checked = checklistMatch[1].toLowerCase() === "x";
        blocks.push(
          <div key={i} className="my-1 flex items-start gap-2">
            <input
              type="checkbox"
              checked={checked}
              readOnly
              className="mt-1 h-4 w-4 rounded border-white/[0.08] accent-[#10B981]"
            />
            <span
              className={`text-sm ${checked ? `line-through ${textMuted}` : textPrimary}`}
            >
              {renderInlineFormatting(checklistMatch[2], isLight)}
            </span>
          </div>,
        );
        return;
      }

      blocks.push(
        <p key={i} className={`text-sm leading-relaxed ${textPrimary}`}>
          {line ? renderInlineFormatting(line, isLight) : "\u00A0"}
        </p>,
      );
    });

    if (inCodeBlock) {
      flushCodeBlock(lines.length);
    }

    return <div className="max-w-none space-y-1">{blocks}</div>;
  };

  const formatTime = (timestamp: number): string => {
    const date = new Date(timestamp);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMs / 3600000);
    const diffDays = Math.floor(diffMs / 86400000);

    if (diffMins < 1) return "Just now";
    if (diffMins < 60) return `${diffMins}m ago`;
    if (diffHours < 24) return `${diffHours}h ago`;
    if (diffDays < 7) return `${diffDays}d ago`;
    return date.toLocaleDateString([], { month: "short", day: "numeric" });
  };

  const allTabs = [...BUILTIN_TABS, ...folderState.folders];

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden md:flex-row">
      <input
        ref={importInputRef}
        type="file"
        accept=".json,.md,.markdown,.txt"
        onChange={handleImportFile}
        className="hidden"
        aria-label="Import notes file"
      />

      {/* Left Notes Sidebar */}
      <div
        className={`${
          activeNote ? "hidden md:flex" : "flex"
        } min-h-0 w-full shrink-0 flex-col border-b md:w-[300px] md:border-b-0 md:border-r lg:w-[320px] ${sidebarBorder} ${sidebarBg}`}
      >
        {/* Header */}
        <div
          className={`flex items-center justify-between border-b ${sidebarBorder} px-4 py-3`}
        >
          <div className="min-w-0">
            <h2 className={`truncate text-sm font-semibold ${textPrimary}`}>
              Private Notes
            </h2>
            <p className={`truncate font-mono text-[11px] ${textMuted}`}>
              {totalCount} notes · {pinnedCount} pinned
            </p>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Import notes"
              title="Import notes"
              onClick={handleTriggerImport}
              className={`flex h-7 w-7 items-center justify-center rounded-lg ${textSecondary} transition ${hoverBg}`}
            >
              <Upload className="h-3.5 w-3.5" strokeWidth={2} />
            </button>
            <button
              type="button"
              aria-label="Manage folders"
              title="Manage folders"
              onClick={() => setShowFoldersModal(true)}
              className={`flex h-7 w-7 items-center justify-center rounded-lg ${textSecondary} transition ${hoverBg}`}
            >
              <Folder className="h-3.5 w-3.5" strokeWidth={2} />
            </button>
            <button
              type="button"
              aria-label="Create new note"
              title="Create new note"
              onClick={handleCreateNote}
              className={`flex h-7 w-7 items-center justify-center rounded-lg ${accent} transition ${hoverBg}`}
            >
              <Plus className="h-4 w-4" strokeWidth={2} />
            </button>
          </div>
        </div>

        {/* Search */}
        <div className="relative px-3 py-2.5">
          <Search
            className={`pointer-events-none absolute left-6 top-1/2 h-3.5 w-3.5 -translate-y-1/2 ${textMuted}`}
          />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search notes..."
            aria-label="Search notes"
            className={`w-full rounded-lg border ${inputBorder} ${inputBg} py-2 pl-9 pr-3 text-xs ${textPrimary} placeholder:text-gray-500 outline-none focus:border-[#10B981] focus:ring-1 focus:ring-[#10B981]/30`}
          />
        </div>

        {/* Filter & Folder Pills */}
        <div className="custom-scrollbar flex gap-1 overflow-x-auto px-3 pb-2">
          {allTabs.map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilterTab(tab)}
              className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
                filterTab === tab
                  ? `${accentBg} ${accent}`
                  : `${textMuted} ${hoverBg}`
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        {/* Notes List */}
        <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto">
          {filteredNotes.length === 0 && (
            <p className={`px-4 py-8 text-center text-xs ${textMuted}`}>
              No notes found
            </p>
          )}
          {filteredNotes.map((note) => {
            const assignedFolder = folderState.assignments[note.id];
            return (
              <button
                key={note.id}
                type="button"
                aria-pressed={note.id === activeNoteId}
                onClick={() => setActiveNoteId(note.id)}
                className={`flex w-full flex-col gap-1 border-b border-l-2 ${sidebarBorder} px-4 py-3 text-left transition ${
                  note.id === activeNoteId
                    ? `border-l-[#10B981] ${activeBg} ${textPrimary}`
                    : `border-l-transparent ${textSecondary} ${hoverBg}`
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-1 truncate text-sm font-medium">
                    <span className="truncate">{note.title || "Untitled"}</span>
                    {note.pinned && (
                      <Pin
                        className={`h-3 w-3 shrink-0 ${accent}`}
                        aria-label="Pinned"
                      />
                    )}
                    <Shield
                      className={`h-3 w-3 shrink-0 ${accent}`}
                      aria-label="Encrypted"
                    />
                  </span>
                  <span
                    className={`flex shrink-0 items-center gap-1 font-mono text-[10px] ${textMuted}`}
                  >
                    {formatTime(note.updatedAt)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className={`line-clamp-1 text-xs ${textMuted}`}>
                    {note.snippet || "Empty note"}
                  </span>
                  {assignedFolder && (
                    <span
                      className={`shrink-0 rounded border ${sidebarBorder} px-1.5 py-0.5 font-mono text-[9px] ${textMuted}`}
                    >
                      {assignedFolder}
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>

        {/* Footer */}
        <div className={`shrink-0 border-t ${sidebarBorder} px-4 py-2.5`}>
          <div
            className={`flex items-center justify-between gap-2 font-mono text-[10px] ${textMuted}`}
          >
            <span className="flex items-center gap-1 truncate">
              <ServerOff className="h-3 w-3 shrink-0" />
              <span className="truncate">Local vault only</span>
            </span>
            <span className={`truncate ${isUnlocked && shortShareId ? accent : textMuted}`}>
              {isUnlocked && shortShareId ? shortShareId : "Vault locked"}
            </span>
          </div>
        </div>
      </div>

      {/* Right Notes Editor */}
      <div
        className={`${
          activeNote ? "flex" : "hidden md:flex"
        } min-h-0 min-w-0 flex-1 flex-col overflow-hidden ${canvasBg}`}
      >
        {activeNote ? (
          <>
            {/* Editor Header */}
            <div
              className={`shrink-0 border-b ${sidebarBorder} ${subbarBg} px-4 py-3`}
            >
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-label="Back to notes list"
                  onClick={() => setActiveNoteId(null)}
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg md:hidden ${textMuted} ${hoverBg}`}
                >
                  <ArrowLeft className="h-4 w-4" strokeWidth={2} />
                </button>
                <input
                  type="text"
                  value={noteTitle}
                  onChange={(e) => setNoteTitle(e.target.value)}
                  placeholder="Note title"
                  className={`min-w-0 w-full rounded-lg border ${inputBorder} ${inputBg} px-3 py-2 text-sm font-medium ${textPrimary} placeholder:text-gray-500 outline-none focus:border-[#10B981] focus:ring-1 focus:ring-[#10B981]/30`}
                />
                {folderState.folders.length > 0 && (
                  <select
                    aria-label="Assign note folder"
                    value={folderState.assignments[activeNote.id] ?? ""}
                    onChange={(e) => handleAssignActiveNoteFolder(e.target.value)}
                    className={`hidden h-9 shrink-0 rounded-lg border ${inputBorder} ${inputBg} px-2 text-xs ${textSecondary} outline-none focus:border-[#10B981] sm:block`}
                  >
                    <option value="">No folder</option>
                    {folderState.folders.map((folder) => (
                      <option key={folder} value={folder}>
                        {folder}
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  aria-label="Save note"
                  onClick={handleSaveNote}
                  className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition ${primaryBtn}`}
                >
                  <Save className="h-3.5 w-3.5" strokeWidth={2} />
                  <span className="hidden sm:inline">Save</span>
                </button>
              </div>
              <p className={`mt-1 text-xs ${textMuted}`}>
                Encrypted locally · Stored strictly on device · Zero server storage
              </p>
            </div>

            {/* Toolbar */}
            <div
              className={`flex shrink-0 flex-wrap items-center gap-1 border-b ${sidebarBorder} ${subbarBg} px-3 py-2`}
            >
              <div
                className={`mr-1 flex items-center gap-1 border-r ${sidebarBorder} pr-2`}
              >
                <button
                  type="button"
                  onClick={() => setEditMode(!editMode)}
                  className={`rounded px-2 py-1 text-xs font-medium transition ${
                    editMode ? `${accentBg} ${accent}` : `${textMuted} ${hoverBg}`
                  }`}
                  title={editMode ? "Switch to Preview" : "Switch to Edit"}
                  aria-label={editMode ? "Switch to Preview" : "Switch to Edit"}
                >
                  {editMode ? (
                    <Edit className="h-3.5 w-3.5" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>

              <div
                className={`mr-1 flex items-center gap-1 border-r ${sidebarBorder} pr-2`}
              >
                <button
                  type="button"
                  onClick={handleTogglePin}
                  className={`rounded px-2 py-1 text-xs font-medium transition ${
                    activeNote.pinned
                      ? `${accentBg} ${accent}`
                      : `${textMuted} ${hoverBg}`
                  }`}
                  title={activeNote.pinned ? "Unpin" : "Pin"}
                  aria-label={activeNote.pinned ? "Unpin note" : "Pin note"}
                >
                  <Pin className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleShareViaP2P}
                  className={`rounded px-2 py-1 text-xs font-medium ${textMuted} ${hoverBg}`}
                  title="Copy note for P2P sharing"
                  aria-label="Copy note for P2P sharing"
                >
                  <Share2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleExportJSON}
                  className={`rounded px-2 py-1 text-xs font-medium ${textMuted} ${hoverBg}`}
                  title="Export JSON"
                  aria-label="Export note as JSON"
                >
                  <Download className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setShowDeleteConfirm(true)}
                  className={`rounded px-2 py-1 text-xs font-medium ${textMuted} ${hoverBg} hover:text-red-400`}
                  title="Delete"
                  aria-label="Delete note"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* Zero-knowledge banner */}
              <div className="hidden flex-1 items-center justify-center sm:flex">
                <span
                  className={`flex items-center gap-1 rounded px-2 py-1 font-mono text-[10px] font-medium ${accentBg} ${accent}`}
                >
                  <Shield className="h-3 w-3" />
                  E2EE · Zero server storage · AES-256-GCM
                </span>
              </div>

              <div
                className={`flex items-center gap-1 sm:ml-1 sm:border-l ${sidebarBorder} sm:pl-2`}
              >
                <button
                  type="button"
                  onClick={() => setNoteBody((prev) => `${prev ? `${prev}\n` : ""}**bold**`)}
                  className={`rounded px-2 py-1 text-xs ${textMuted} ${hoverBg}`}
                  title="Bold"
                  aria-label="Insert bold text"
                >
                  <Bold className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setNoteBody((prev) => `${prev ? `${prev}\n` : ""}*italic*`)}
                  className={`rounded px-2 py-1 text-xs ${textMuted} ${hoverBg}`}
                  title="Italic"
                  aria-label="Insert italic text"
                >
                  <Italic className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setNoteBody((prev) => `${prev ? `${prev}\n` : ""}\`\`\`\ncode\n\`\`\``)
                  }
                  className={`rounded px-2 py-1 text-xs ${textMuted} ${hoverBg}`}
                  title="Code block"
                  aria-label="Insert code block"
                >
                  <Code className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleInsertChecklist}
                  className={`rounded px-2 py-1 text-xs ${textMuted} ${hoverBg}`}
                  title="Add checklist item"
                  aria-label="Add checklist item"
                >
                  <CheckSquare className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleInsertShareId}
                  className={`rounded px-2 py-1 text-xs ${textMuted} ${hoverBg}`}
                  title="Insert Share ID"
                  aria-label="Insert Share ID"
                >
                  <Type className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleShowKeyBlock}
                  className={`rounded px-2 py-1 text-xs ${textMuted} ${hoverBg}`}
                  title="View identity keys"
                  aria-label="View identity keys"
                >
                  <Tag className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Key/ID Block Modal */}
            {showKeyBlock && (
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
                <div
                  className={`w-full max-w-md rounded-xl border ${sidebarBorder} ${elevatedBg} p-4`}
                >
                  <div className="mb-3 flex items-center justify-between">
                    <h3 className={`text-sm font-semibold ${textPrimary}`}>
                      Identity Public Keys
                    </h3>
                    <button
                      type="button"
                      aria-label="Close identity keys modal"
                      onClick={() => setShowKeyBlock(false)}
                      className={`rounded-lg p-1 ${textMuted} ${hoverBg}`}
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="relative mb-3">
                    <textarea
                      value={keyBlockContent}
                      readOnly
                      className={`h-36 w-full resize-none rounded-lg border ${inputBorder} ${codeBlockBg} p-3 font-mono text-xs ${textPrimary}`}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard
                          .writeText(keyBlockContent)
                          .catch(() => {});
                        showToast("Copied to clipboard", "success");
                      }}
                      className={`absolute bottom-2 right-2 rounded px-2 py-1 text-xs font-medium ${accentBg} ${accent}`}
                    >
                      Copy
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowKeyBlock(false)}
                    className={`w-full rounded-lg border ${sidebarBorder} ${inputBg} py-2 text-xs font-medium ${textPrimary} ${hoverBg}`}
                  >
                    Done
                  </button>
                </div>
              </div>
            )}

            {/* Editor Content */}
            <div className="custom-scrollbar flex-1 overflow-y-auto p-4">
              {editMode ? (
                <textarea
                  value={noteBody}
                  onChange={(e) => setNoteBody(e.target.value)}
                  placeholder="Start writing your encrypted note..."
                  className={`h-full min-h-[300px] w-full resize-none border-none bg-transparent font-mono text-sm leading-relaxed outline-none ${textPrimary} placeholder:text-gray-500`}
                  spellCheck={false}
                />
              ) : (
                <div className={`min-h-[300px] w-full ${textPrimary}`}>
                  {renderMarkdown(noteBody)}
                </div>
              )}

              {/* Verification Checklist */}
              {checklistItems.length > 0 && (
                <div className={`mt-6 border-t ${sidebarBorder} pt-4`}>
                  <h4
                    className={`micro-label mb-3 text-xs font-semibold ${textPrimary}`}
                  >
                    Verification Checklist
                  </h4>
                  <div className="space-y-2">
                    {checklistItems.map((item) => (
                      <div key={item.id} className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={item.done}
                          onChange={() => handleToggleChecklist(item.id)}
                          aria-label={item.text || "Checklist item"}
                          className={`h-4 w-4 shrink-0 rounded ${inputBorder} accent-[#10B981]`}
                        />
                        {editMode ? (
                          <input
                            type="text"
                            value={item.text}
                            onChange={(e) =>
                              handleUpdateChecklistText(item.id, e.target.value)
                            }
                            placeholder="Checklist item..."
                            className={`min-w-0 flex-1 rounded border ${inputBorder} ${inputBg} px-2 py-1 text-xs ${
                              item.done
                                ? `line-through ${textMuted}`
                                : textPrimary
                            } outline-none focus:border-[#10B981]`}
                          />
                        ) : (
                          <span
                            className={`text-sm ${
                              item.done
                                ? `line-through ${textMuted}`
                                : textSecondary
                            }`}
                          >
                            {item.text || "Checklist item"}
                          </span>
                        )}
                        {editMode && (
                          <button
                            type="button"
                            aria-label="Remove checklist item"
                            onClick={() => handleRemoveChecklistItem(item.id)}
                            className={`rounded p-1 ${textMuted} hover:text-red-400`}
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Status Bar */}
            <div
              className={`shrink-0 border-t ${sidebarBorder} ${subbarBg} px-4 py-2`}
            >
              <p
                className={`flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] ${textMuted}`}
              >
                <span>
                  {isUnlocked
                    ? `Local Vault Active${profile?.name ? ` · ${profile.name}` : ""} · 0 bytes server storage`
                    : "Vault locked · Unlock to persist changes"}
                </span>
                <span>ID: {activeNote.id.slice(0, 8)}</span>
              </p>
            </div>

            {/* Delete Confirmation Modal */}
            {showDeleteConfirm && (
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
                <div
                  className={`w-full max-w-md rounded-xl border ${sidebarBorder} ${elevatedBg} p-4`}
                >
                  <div className={`mb-3 flex items-center gap-2 ${textPrimary}`}>
                    <AlertTriangle className="h-4 w-4 text-amber-500" />
                    <h3 className="text-sm font-semibold">Delete Note</h3>
                  </div>
                  <p className={`mb-4 text-xs ${textSecondary}`}>
                    Are you sure you want to delete this note? This action cannot
                    be undone.
                  </p>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowDeleteConfirm(false)}
                      className={`rounded-lg border ${sidebarBorder} ${inputBg} px-3.5 py-2 text-xs font-medium ${textPrimary} ${hoverBg}`}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleDeleteNote}
                      className="rounded-lg bg-red-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-red-700"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              </div>
            )}
          </>
        ) : (
          /* Empty State */
          <div className="flex h-full items-center justify-center p-6">
            <div className="w-full max-w-sm text-center">
              <div
                className={`mx-auto flex h-12 w-12 items-center justify-center rounded-xl border ${sidebarBorder} ${elevatedBg}`}
              >
                <FileText
                  className={`h-5 w-5 ${accent}`}
                  strokeWidth={1.75}
                />
              </div>
              <h3 className={`mt-4 text-base font-semibold ${textPrimary}`}>
                No note selected
              </h3>
              <p className={`mt-1.5 text-xs leading-relaxed ${textSecondary}`}>
                Select an encrypted note from the sidebar, import existing notes,
                or organize folders locally.
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={handleCreateNote}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${primaryBtn}`}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Create new note
                </button>
                <button
                  type="button"
                  onClick={handleTriggerImport}
                  className={`inline-flex items-center gap-1.5 rounded-lg border ${sidebarBorder} ${elevatedBg} px-3.5 py-2 text-xs font-medium ${textPrimary} transition ${hoverBg}`}
                >
                  <Upload className="h-3.5 w-3.5" />
                  Import notes
                </button>
                <button
                  type="button"
                  onClick={() => setShowFoldersModal(true)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border ${sidebarBorder} ${elevatedBg} px-3.5 py-2 text-xs font-medium ${textPrimary} transition ${hoverBg}`}
                >
                  <Folder className="h-3.5 w-3.5" />
                  Manage folders
                </button>
              </div>
              {isUnlocked && shortShareId && (
                <p className={`mt-4 font-mono text-[10px] ${textMuted}`}>
                  Vault key: {shortShareId}
                </p>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Manage Folders Modal */}
      {showFoldersModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={() => setShowFoldersModal(false)}
        >
          <div
            className={`w-full max-w-md rounded-xl border ${sidebarBorder} ${elevatedBg} p-4`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Folder className={`h-4 w-4 ${accent}`} />
                <h3 className={`text-sm font-semibold ${textPrimary}`}>
                  Manage folders
                </h3>
              </div>
              <button
                type="button"
                aria-label="Close folders modal"
                onClick={() => setShowFoldersModal(false)}
                className={`rounded-lg p-1 ${textMuted} ${hoverBg}`}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleAddFolder} className="mb-4 flex gap-2">
              <input
                type="text"
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                maxLength={32}
                placeholder="New folder name..."
                aria-label="New folder name"
                className={`min-w-0 flex-1 rounded-lg border ${inputBorder} ${codeBlockBg} px-3 py-2 text-xs ${textPrimary} placeholder:text-gray-500 outline-none focus:border-[#10B981]`}
              />
              <button
                type="submit"
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition ${primaryBtn}`}
              >
                <FolderPlus className="h-3.5 w-3.5" />
                Add
              </button>
            </form>

            <div className="space-y-1.5">
              {folderState.folders.length === 0 ? (
                <p className={`py-4 text-center text-xs ${textMuted}`}>
                  No custom folders yet. Create one to group local notes.
                </p>
              ) : (
                folderState.folders.map((folder) => {
                  const count = Object.values(folderState.assignments).filter(
                    (assigned) => assigned === folder,
                  ).length;
                  return (
                    <div
                      key={folder}
                      className={`flex items-center justify-between rounded-lg border ${sidebarBorder} ${codeBlockBg} px-3 py-2`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setFilterTab(folder);
                          setShowFoldersModal(false);
                        }}
                        className={`flex min-w-0 flex-1 items-center gap-2 text-left text-xs font-medium ${textPrimary}`}
                      >
                        <Folder className={`h-3.5 w-3.5 shrink-0 ${accent}`} />
                        <span className="truncate">{folder}</span>
                        <span className={`font-mono text-[10px] ${textMuted}`}>
                          ({count})
                        </span>
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete folder ${folder}`}
                        onClick={() => handleDeleteFolder(folder)}
                        className={`rounded p-1 ${textMuted} hover:text-red-400`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Toast */}
      {toast && (
        <div className="fixed bottom-20 right-4 z-50 md:bottom-4">
          <div
            className={`flex items-center gap-2 rounded-lg px-3.5 py-2.5 text-xs font-medium shadow-lg ${
              toast.type === "success"
                ? "bg-[#10B981] text-[#080C14]"
                : "bg-red-600 text-white"
            }`}
          >
            {toast.message}
          </div>
        </div>
      )}
    </div>
  );
}
