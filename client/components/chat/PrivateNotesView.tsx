"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Bold,
  Check,
  CheckSquare,
  Code,
  Copy,
  Download,
  Edit,
  Eye,
  FileText,
  Folder,
  FolderPlus,
  Italic,
  Lock,
  Pin,
  Save,
  Trash2,
  X,
} from "lucide-react";
import { useChatStore } from "../../store/useChatStore";
import ContextMenu from "../ui/ContextMenu";

const FOLDERS_STORAGE_KEY = "uqzera.notes.folders";
const FOLDERS_EVENT = "uqzera:folders-updated";
const PENDING_SNIPPET_KEY = "uqzera.notes.pendingSnippet";
const ADD_SNIPPET_EVENT = "uqzera:add-note-snippet";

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

function triggerDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function renderInlineFormatting(text: string): React.ReactNode[] {
  const tokens = text.split(/(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*)/g);
  return tokens.map((token, index) => {
    if (token.startsWith("`") && token.endsWith("`") && token.length > 2) {
      return (
        <code
          key={index}
          className="rounded border border-[var(--border)] bg-[var(--code-bg)] px-1.5 py-0.5 font-mono text-xs text-[var(--accent)]"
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

export default function PrivateNotesView() {
  const notes = useChatStore((s) => s.notes);
  const error = useChatStore((s) => s.error);
  const activeNoteId = useChatStore((s) => s.activeNoteId);
  const setActiveNoteId = useChatStore((s) => s.setActiveNoteId);
  const createNote = useChatStore((s) => s.createNote);
  const updateNote = useChatStore((s) => s.updateNote);
  const deleteNote = useChatStore((s) => s.deleteNote);

  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [editMode, setEditMode] = useState(true);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [showFolderPanel, setShowFolderPanel] = useState(false);
  const [showExportPanel, setShowExportPanel] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [folderState, setFolderState] = useState<StoredFolderState>({
    folders: [],
    assignments: {},
  });
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const loadedNoteId = useRef<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  const currentNote = useMemo(
    () => (activeNoteId ? notes.find((note) => note.id === activeNoteId) ?? null : null),
    [notes, activeNoteId],
  );

  // Sync folder state
  useEffect(() => {
    setFolderState(readFolderState());
    const syncFolders = () => setFolderState(readFolderState());
    window.addEventListener(FOLDERS_EVENT, syncFolders);
    window.addEventListener("storage", syncFolders);
    return () => {
      window.removeEventListener(FOLDERS_EVENT, syncFolders);
      window.removeEventListener("storage", syncFolders);
    };
  }, []);

  // Receive snippets from "Add text to note" in Chats
  useEffect(() => {
    const applySnippet = async (snippetText: string, sourceTitle?: string) => {
      const cleaned = snippetText.trim();
      if (!cleaned) return;
      const state = useChatStore.getState();
      const target = state.activeNoteId
        ? state.notes.find((n) => n.id === state.activeNoteId)
        : null;
      if (target) {
        const nextBody = target.body ? `${target.body}\n\n${cleaned}` : cleaned;
        await state.updateNote(target.id, { body: nextBody });
        setBody(nextBody);
        setStatusMessage("Added snippet to current note");
      } else {
        await state.createNote(sourceTitle || "Chat Snippet", cleaned, false);
        setStatusMessage("Created note from chat snippet");
      }
    };

    const handleEvent = (e: Event) => {
      const detail = (e as CustomEvent<{ text?: string; title?: string }>).detail;
      if (detail?.text) {
        void applySnippet(detail.text, detail.title);
      }
    };

    window.addEventListener(ADD_SNIPPET_EVENT, handleEvent);

    try {
      const pending = window.localStorage.getItem(PENDING_SNIPPET_KEY);
      if (pending) {
        window.localStorage.removeItem(PENDING_SNIPPET_KEY);
        void applySnippet(pending);
      }
    } catch {
      // Ignore storage errors.
    }

    return () => {
      window.removeEventListener(ADD_SNIPPET_EVENT, handleEvent);
    };
  }, []);

  useEffect(() => {
    if (!currentNote) {
      loadedNoteId.current = null;
      setTitle("");
      setBody("");
      setConfirmDelete(false);
      return;
    }
    if (loadedNoteId.current === currentNote.id) return;
    loadedNoteId.current = currentNote.id;
    setTitle(currentNote.title);
    setBody(currentNote.body);
    setConfirmDelete(false);
    setShowExportPanel(false);
  }, [currentNote]);

  // Auto-save to SQLite via store
  useEffect(() => {
    if (!currentNote) return;
    if (title === currentNote.title && body === currentNote.body) return;
    const timer = setTimeout(() => {
      void updateNote(currentNote.id, { title, body });
    }, 600);
    return () => clearTimeout(timer);
  }, [title, body, currentNote, updateNote]);

  const persistFolders = (next: StoredFolderState) => {
    setFolderState(next);
    writeFolderState(next);
  };

  const handleSave = () => {
    if (!currentNote) return;
    void updateNote(currentNote.id, { title, body, isDraft: false });
    setStatusMessage("Note saved locally");
  };

  const handleDelete = () => {
    if (!currentNote) return;
    const deletedId = currentNote.id;
    void deleteNote(deletedId);
    if (folderState.assignments[deletedId]) {
      const nextAssignments = { ...folderState.assignments };
      delete nextAssignments[deletedId];
      persistFolders({ ...folderState, assignments: nextAssignments });
    }
    setConfirmDelete(false);
    setStatusMessage("Note deleted");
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
          const importedTitle =
            typeof record.title === "string"
              ? record.title
              : file.name.replace(/\.json$/i, "");
          const importedBody = typeof record.body === "string" ? record.body : "";
          if (!importedTitle && !importedBody) continue;
          await createNote(importedTitle, importedBody, false);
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
        const importedTitle = file.name.replace(/\.(md|markdown|txt)$/i, "") || "Imported Note";
        await createNote(importedTitle, raw, false);
        setStatusMessage("Imported Markdown note");
      }
    } catch {
      setStatusMessage("Could not import note file");
    }
  };

  const handleExportMarkdown = () => {
    if (currentNote) {
      const safeName = (title || "untitled").replace(/[^a-z0-9_-]/gi, "_");
      triggerDownload(`${safeName}.md`, `# ${title || "Untitled"}\n\n${body}`, "text/markdown");
      setStatusMessage("Exported note as .md");
      setShowExportPanel(false);
      return;
    }
    if (notes.length === 0) {
      setStatusMessage("No notes to export");
      return;
    }
    const combined = notes
      .map((n) => `# ${n.title || "Untitled"}\n\n${n.body}`)
      .join("\n\n---\n\n");
    triggerDownload("uqzera-notes.md", combined, "text/markdown");
    setStatusMessage(`Exported ${notes.length} note${notes.length === 1 ? "" : "s"} as .md`);
    setShowExportPanel(false);
  };

  const handleExportJson = () => {
    if (currentNote) {
      const safeName = (title || "untitled").replace(/[^a-z0-9_-]/gi, "_");
      triggerDownload(
        `${safeName}.json`,
        JSON.stringify({ ...currentNote, title, body }, null, 2),
        "application/json",
      );
      setStatusMessage("Exported note as .json");
      setShowExportPanel(false);
      return;
    }
    if (notes.length === 0) {
      setStatusMessage("No notes to export");
      return;
    }
    triggerDownload("uqzera-notes.json", JSON.stringify(notes, null, 2), "application/json");
    setStatusMessage(`Exported ${notes.length} note${notes.length === 1 ? "" : "s"} as .json`);
    setShowExportPanel(false);
  };

  const handleAddFolder = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newFolderName.trim();
    if (!cleaned || folderState.folders.includes(cleaned)) return;
    persistFolders({
      ...folderState,
      folders: [...folderState.folders, cleaned],
    });
    setNewFolderName("");
  };

  const handleDeleteFolder = (folderName: string) => {
    const nextAssignments: Record<string, string> = {};
    for (const [noteId, assigned] of Object.entries(folderState.assignments)) {
      if (assigned !== folderName) nextAssignments[noteId] = assigned;
    }
    persistFolders({
      folders: folderState.folders.filter((f) => f !== folderName),
      assignments: nextAssignments,
    });
  };

  const handleAssignFolder = (folderName: string) => {
    if (!currentNote) return;
    const nextAssignments = { ...folderState.assignments };
    if (!folderName) {
      delete nextAssignments[currentNote.id];
    } else {
      nextAssignments[currentNote.id] = folderName;
    }
    persistFolders({ ...folderState, assignments: nextAssignments });
  };

  const wrapSelection = (prefix: string, suffix = prefix) => {
    const el = textareaRef.current;
    if (!el) return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = body.slice(start, end);
    setBody(body.slice(0, start) + prefix + selected + suffix + body.slice(end));
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + prefix.length, end + prefix.length);
    });
  };

  const insertCodeBlock = () => {
    const el = textareaRef.current;
    if (!el) {
      setBody((prev) => `${prev ? `${prev}\n\n` : ""}\`\`\`\n\n\`\`\``);
      return;
    }
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = body.slice(start, end);
    const block = `\n\`\`\`\n${selected}\n\`\`\`\n`;
    setBody(body.slice(0, start) + block + body.slice(end));
  };

  const applyChecklist = () => {
    const el = textareaRef.current;
    if (!el) return;
    const start = el.selectionStart;
    const lineStart = body.lastIndexOf("\n", start - 1) + 1;
    const nextBreak = body.indexOf("\n", el.selectionEnd);
    const lineEnd = nextBreak === -1 ? body.length : nextBreak;
    const block = body.slice(lineStart, lineEnd);
    setBody(
      body.slice(0, lineStart) +
        block
          .split("\n")
          .map((line) => `- [ ] ${line}`)
          .join("\n") +
        body.slice(lineEnd),
    );
  };

  const canvasBg = "bg-[var(--canvas)]";
  const surfaceBg = "bg-[var(--surface)]";
  const subtleBg = "bg-[var(--surface-subtle)]";
  const barBg = "bg-[var(--sidebar)]";
  const codeBlockBg = "bg-[var(--code-bg)]";
  const borderColor = "border-[var(--border)]";
  const borderStrong = "border-[var(--border-strong)]";
  const textPrimary = "text-[var(--text-primary)]";
  const textBody = "text-[var(--text-body)]";
  const textSecondary = "text-[var(--text-secondary)]";
  const textMuted = "text-[var(--text-muted)]";
  const accentText = "text-[var(--accent)]";
  const accentBg = "bg-[var(--selected)]";
  const hoverBg = "hover:bg-[var(--hover)]";
  const hairlineCta =
    "border-[var(--border-strong)] bg-[var(--surface)] text-[var(--text-primary)] hover:border-[var(--accent)] hover:bg-[var(--hover)]";
  const primaryBtn =
    "bg-[var(--accent)] text-[var(--on-accent)] hover:bg-[var(--accent-hover)]";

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
          className={`my-2 overflow-hidden rounded-lg border ${borderColor} ${codeBlockBg}`}
        >
          {codeLang && (
            <div
              className={`border-b ${borderColor} px-3 py-1 font-mono text-[10px] uppercase tracking-wider ${textMuted}`}
            >
              {codeLang}
            </div>
          )}
          <pre className="overflow-x-auto p-3">
            <code className={`block whitespace-pre font-mono text-xs leading-relaxed ${textPrimary}`}>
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
      const checklistMatch = line.match(/^(?:- )?\[([ xX])\] (.+)$/);
      if (checklistMatch) {
        const checked = checklistMatch[1].toLowerCase() === "x";
        blocks.push(
          <div key={i} className="my-1 flex items-start gap-2">
            <input
              type="checkbox"
              checked={checked}
              readOnly
              className="mt-1 h-4 w-4 rounded accent-[var(--accent)]"
            />
            <span className={`text-sm ${checked ? `line-through ${textMuted}` : textBody}`}>
              {renderInlineFormatting(checklistMatch[2])}
            </span>
          </div>,
        );
        return;
      }
      if (line.startsWith("# ")) {
        blocks.push(
          <h1 key={i} className={`mt-2 mb-1 text-xl font-semibold ${textPrimary}`}>
            {renderInlineFormatting(line.slice(2))}
          </h1>,
        );
        return;
      }
      if (line.startsWith("## ")) {
        blocks.push(
          <h2 key={i} className={`mt-2 mb-1 text-base font-semibold ${textPrimary}`}>
            {renderInlineFormatting(line.slice(3))}
          </h2>,
        );
        return;
      }
      blocks.push(
        <p key={i} className={`text-sm leading-relaxed ${textBody}`}>
          {line ? renderInlineFormatting(line) : "\u00A0"}
        </p>,
      );
    });

    if (inCodeBlock) flushCodeBlock(lines.length);
    return <div className="space-y-1">{blocks}</div>;
  };

  const words = body.trim() ? body.trim().split(/\s+/).length : 0;

  return (
    <div className={`flex h-full min-h-0 w-full flex-col font-sans ${canvasBg}`}>
      <input
        ref={importInputRef}
        type="file"
        accept=".md,.markdown,.json,.txt"
        onChange={handleImportFile}
        className="hidden"
        aria-label="Import notes file"
      />

      {error && (
        <div
          role="alert"
          className={`flex flex-wrap items-center justify-between gap-2 border-b ${borderColor} ${barBg} px-6 py-2 text-xs ${textSecondary}`}
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void useChatStore.getState().loadChats()}
            className={`font-medium ${accentText} hover:underline`}
          >
            Retry
          </button>
        </div>
      )}

      {!currentNote ? (
        /* Right Canvas Empty State */
        <div
          className={`flex h-full w-full flex-col items-center justify-center p-8 text-center ${canvasBg} uqz-fade-slide-in`}
        >
          <div
            className={`mb-5 flex h-14 w-14 items-center justify-center rounded-xl border ${borderColor} ${surfaceBg}`}
          >
            <FileText className={`h-6 w-6 ${accentText}`} strokeWidth={1.6} aria-hidden="true" />
          </div>

          <h2 className={`mb-1.5 text-lg font-semibold tracking-tight ${textPrimary}`}>
            No note selected
          </h2>
          <p className={`mb-6 max-w-xs text-xs md:text-sm ${textSecondary}`}>
            Create an encrypted local note or select one from your list.
          </p>

          <div className="flex w-full max-w-lg flex-row flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => void createNote("", "", true)}
              className={`rounded-lg border px-3.5 py-1.5 text-xs font-medium transition-colors ${hairlineCta}`}
            >
              New note
            </button>
            <button
              type="button"
              onClick={() => importInputRef.current?.click()}
              className={`rounded-lg border px-3.5 py-1.5 text-xs font-medium transition-colors ${hairlineCta}`}
            >
              Import notes
            </button>
            <button
              type="button"
              onClick={() => {
                setShowExportPanel(false);
                setShowFolderPanel((v) => !v);
              }}
              className={`rounded-lg border px-3.5 py-1.5 text-xs font-medium transition-colors ${hairlineCta}`}
            >
              Manage folders
            </button>
            <button
              type="button"
              onClick={() => {
                setShowFolderPanel(false);
                setShowExportPanel((v) => !v);
              }}
              className={`rounded-lg border px-3.5 py-1.5 text-xs font-medium transition-colors ${hairlineCta}`}
            >
              Export
            </button>
          </div>

          {statusMessage && (
            <p className={`mt-4 font-mono text-xs ${accentText}`}>{statusMessage}</p>
          )}

          {showFolderPanel && (
            <div
              className={`mt-6 w-full max-w-sm rounded-xl border ${borderColor} ${surfaceBg} p-4 text-left uqz-menu-pop`}
            >
              <div className="mb-3 flex items-center justify-between">
                <span className={`flex items-center gap-1.5 text-xs font-semibold ${textPrimary}`}>
                  <Folder className={`h-3.5 w-3.5 ${accentText}`} />
                  Manage folders
                </span>
                <button
                  type="button"
                  aria-label="Close folder manager"
                  onClick={() => setShowFolderPanel(false)}
                  className={`inline-flex h-8 w-8 items-center justify-center rounded-full border-0 bg-transparent ${textMuted} ${hoverBg} active:scale-95 transition-[background-color,transform] duration-150`}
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
                  className={`min-w-0 flex-1 rounded-lg border ${borderStrong} ${surfaceBg} px-2.5 py-1.5 text-xs ${textPrimary} placeholder:text-[var(--text-secondary)] outline-none`}
                />
                <button
                  type="submit"
                  className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${primaryBtn}`}
                >
                  <FolderPlus className="h-3.5 w-3.5" />
                  Add
                </button>
              </form>
              {folderState.folders.length > 0 ? (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {folderState.folders.map((folder) => (
                    <span
                      key={folder}
                      className={`inline-flex items-center gap-1 rounded-md border ${borderColor} ${subtleBg} px-2 py-0.5 text-xs ${textSecondary}`}
                    >
                      {folder}
                      <button
                        type="button"
                        aria-label={`Remove folder ${folder}`}
                        onClick={() => handleDeleteFolder(folder)}
                        className={`${textMuted} hover:text-[var(--danger)]`}
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              ) : (
                <p className={`mt-3 text-xs ${textMuted}`}>No custom folders yet.</p>
              )}
            </div>
          )}

          {showExportPanel && (
            <div
              className={`mt-6 w-full max-w-sm rounded-xl border ${borderColor} ${surfaceBg} p-4 text-left uqz-menu-pop`}
            >
              <div className="mb-3 flex items-center justify-between">
                <span className={`flex items-center gap-1.5 text-xs font-semibold ${textPrimary}`}>
                  <Download className={`h-3.5 w-3.5 ${accentText}`} />
                  Export notes ({notes.length})
                </span>
                <button
                  type="button"
                  aria-label="Close export options"
                  onClick={() => setShowExportPanel(false)}
                  className={`inline-flex h-8 w-8 items-center justify-center rounded-full border-0 bg-transparent ${textMuted} ${hoverBg} active:scale-95 transition-[background-color,transform] duration-150`}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={handleExportMarkdown}
                  className={`flex-1 rounded-lg border px-3 py-2 text-xs font-medium transition ${hairlineCta}`}
                >
                  Export .md
                </button>
                <button
                  type="button"
                  onClick={handleExportJson}
                  className={`flex-1 rounded-lg border px-3 py-2 text-xs font-medium transition ${hairlineCta}`}
                >
                  Export .json
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        /* Active Note Editor */
        <ContextMenu
          items={[
            { label: "Save note", onClick: handleSave },
            { label: "Export Markdown (.md)", onClick: handleExportMarkdown },
            { label: "Export JSON (.json)", onClick: handleExportJson },
            { label: "New note", onClick: () => void createNote("", "", true) },
          ]}
        >
          <div
            key={currentNote.id}
            className={`flex h-full min-h-0 min-w-0 flex-1 flex-col ${canvasBg} uqz-panel-slide-in`}
          >
            {/* Top Bar */}
            <div
              className={`flex shrink-0 flex-wrap items-center justify-between gap-2 border-b ${borderColor} ${barBg} px-3 py-2.5 md:px-5`}
            >
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  data-testid="notes-back"
                  aria-label="Back to notes list"
                  onClick={() => setActiveNoteId(null)}
                  className={`inline-flex h-10 w-10 min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-full border-0 bg-transparent ${textSecondary} hover:text-[var(--text-primary)] ${hoverBg} active:scale-95 transition-[background-color,color,transform] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/60`}
                >
                  <ArrowLeft className="h-5 w-5" strokeWidth={1.85} />
                </button>
                <button
                  type="button"
                  onClick={() => setEditMode((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                    editMode ? `${accentBg} ${accentText} border-transparent` : hairlineCta
                  }`}
                >
                  {editMode ? <Edit className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  {editMode ? "Edit" : "Preview"}
                </button>
                {folderState.folders.length > 0 && (
                  <select
                    aria-label="Assign note folder"
                    value={folderState.assignments[currentNote.id] ?? ""}
                    onChange={(e) => handleAssignFolder(e.target.value)}
                    className={`rounded-lg border ${borderStrong} ${surfaceBg} px-2.5 py-1.5 text-xs ${textSecondary} outline-none`}
                  >
                    <option value="">No folder</option>
                    {folderState.folders.map((folder) => (
                      <option key={folder} value={folder}>
                        {folder}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  aria-label={currentNote.pinned ? "Unpin note" : "Pin note"}
                  onClick={() => void updateNote(currentNote.id, { pinned: !currentNote.pinned })}
                  className={`rounded-lg border p-1.5 transition ${
                    currentNote.pinned ? `${accentBg} ${accentText} border-transparent` : hairlineCta
                  }`}
                >
                  <Pin className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setShowExportPanel((v) => !v)}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${hairlineCta}`}
                >
                  <Download className="h-3.5 w-3.5" />
                  Export
                </button>
                {confirmDelete ? (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={handleDelete}
                      className="rounded-lg bg-[var(--danger-bg)] px-2.5 py-1.5 text-xs font-medium text-[var(--danger)] hover:opacity-90"
                    >
                      Confirm
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      className={`rounded-lg border px-2 py-1.5 text-xs ${hairlineCta}`}
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    aria-label="Delete note"
                    onClick={() => setConfirmDelete(true)}
                    className={`rounded-lg border p-1.5 transition ${hairlineCta} hover:text-[var(--danger)] hover:bg-[var(--danger-bg)]`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleSave}
                  className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${primaryBtn}`}
                >
                  <Save className="h-3.5 w-3.5" />
                  Save
                </button>
                <button
                  type="button"
                  data-testid="notes-close"
                  aria-label="Close note"
                  onClick={() => setActiveNoteId(null)}
                  className={`inline-flex h-10 w-10 min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-full border-0 bg-transparent ${textSecondary} hover:text-[var(--text-primary)] ${hoverBg} active:scale-95 transition-[background-color,color,transform] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/60`}
                >
                  <X className="h-5 w-5" strokeWidth={2} />
                </button>
              </div>
            </div>

            {showExportPanel && (
              <div
                className={`flex shrink-0 items-center justify-between gap-2 border-b ${borderColor} ${surfaceBg} px-5 py-2 text-xs uqz-menu-pop`}
              >
                <span className={textSecondary}>Export active note as:</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleExportMarkdown}
                    className={`rounded-lg border px-2.5 py-1 font-medium ${hairlineCta}`}
                  >
                    Markdown (.md)
                  </button>
                  <button
                    type="button"
                    onClick={handleExportJson}
                    className={`rounded-lg border px-2.5 py-1 font-medium ${hairlineCta}`}
                  >
                    JSON (.json)
                  </button>
                  <button
                    type="button"
                    aria-label="Close export bar"
                    onClick={() => setShowExportPanel(false)}
                    className={`inline-flex h-8 w-8 items-center justify-center rounded-full border-0 bg-transparent ${textMuted} ${hoverBg} active:scale-95`}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}

            {/* Formatting Toolbar */}
            <div
              className={`flex shrink-0 flex-wrap items-center gap-1 border-b ${borderColor} ${barBg} px-5 py-2`}
            >
              <button
                type="button"
                onClick={() => wrapSelection("**")}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs ${textSecondary} transition ${hoverBg}`}
                title="Bold"
              >
                <Bold className="h-3.5 w-3.5" />
                Bold
              </button>
              <button
                type="button"
                onClick={() => wrapSelection("*")}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs ${textSecondary} transition ${hoverBg}`}
                title="Italic"
              >
                <Italic className="h-3.5 w-3.5" />
                Italic
              </button>
              <button
                type="button"
                onClick={insertCodeBlock}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs ${textSecondary} transition ${hoverBg}`}
                title="Code block"
              >
                <Code className="h-3.5 w-3.5" />
                Code
              </button>
              <button
                type="button"
                onClick={applyChecklist}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs ${textSecondary} transition ${hoverBg}`}
                title="Checklist"
              >
                <CheckSquare className="h-3.5 w-3.5" />
                Checklist
              </button>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(body).catch(() => {});
                  setStatusMessage("Copied note content");
                }}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs ${textSecondary} transition ${hoverBg}`}
                title="Copy"
              >
                <Copy className="h-3.5 w-3.5" />
                Copy
              </button>
              {statusMessage && (
                <div className="ml-auto flex items-center gap-2">
                  <span className={`inline-flex items-center gap-1 font-mono text-[11px] ${accentText}`}>
                    <Check className="h-3 w-3" />
                    {statusMessage}
                  </span>
                </div>
              )}
            </div>

            {/* Editor / Preview Area */}
            <div className="custom-scrollbar mx-auto flex min-h-0 w-full max-w-4xl flex-1 flex-col overflow-y-auto px-6 py-6">
              <input
                type="text"
                aria-label="Note title"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="Untitled"
                className={`w-full bg-transparent text-2xl font-semibold focus:outline-none placeholder:text-[var(--text-secondary)] ${textPrimary}`}
              />
              <div className={`my-4 border-b ${borderColor}`} />
              {editMode ? (
                <textarea
                  ref={textareaRef}
                  aria-label="Note content"
                  value={body}
                  onChange={(event) => setBody(event.target.value)}
                  placeholder="Write Markdown notes... Use ``` for JetBrains Mono code blocks."
                  className={`min-h-[240px] w-full flex-1 resize-none bg-transparent font-mono text-sm leading-relaxed focus:outline-none placeholder:text-[var(--text-secondary)] ${textPrimary}`}
                  spellCheck={false}
                />
              ) : (
                <div className="min-h-[240px] flex-1">{renderMarkdown(body)}</div>
              )}
            </div>

            {/* Status Bar */}
            <div
              className={`flex shrink-0 items-center justify-between border-t ${borderColor} ${barBg} px-6 py-2.5 font-mono text-[11px] ${textMuted}`}
            >
              <span className="flex items-center gap-1.5">
                <Lock className={`h-3 w-3 ${accentText}`} aria-hidden="true" />
                AES-256-GCM Encrypted Locally
              </span>
              <span>
                {words} words · {body.length} chars ·{" "}
                {new Date(currentNote.updatedAt).toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </span>
            </div>
          </div>
        </ContextMenu>
      )}
    </div>
  );
}