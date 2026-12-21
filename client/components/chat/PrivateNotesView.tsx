"use client";

import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import Link from "next/link";
import { DocumentIcon } from "../icons/outline/DocumentIcon";
import { useChatStore } from "../../store/useChatStore";
import ContextMenu from "../ui/ContextMenu";

export default function PrivateNotesView() {
  const notes = useChatStore((s) => s.notes);
  const error = useChatStore((s) => s.error);
  const activeNoteId = useChatStore((s) => s.activeNoteId);
  const setActiveNoteId = useChatStore((s) => s.setActiveNoteId);
  const createNote = useChatStore((s) => s.createNote);
  const updateNote = useChatStore((s) => s.updateNote);
  const activeTab = useChatStore((s) => s.notesTab);
  const setActiveTab = useChatStore((s) => s.setNotesTab);

  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const loadedKey = useRef<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const isDraftTab = activeTab === "drafts";
  const currentNote =
    notes.find((note) => note.id === activeNoteId && note.isDraft === isDraftTab) ??
    notes.find((note) => note.isDraft === isDraftTab);
  const currentNoteId = currentNote?.id;
  const key = currentNoteId ? `${activeTab}:${currentNoteId}` : activeTab;

  useEffect(() => {
    if (loadedKey.current === key) return;
    loadedKey.current = key;
    setTitle(currentNote?.title ?? "");
    setBody(currentNote?.body ?? "");
  }, [key, currentNote, setTitle, setBody]);

  useEffect(() => {
    if (!currentNoteId) return;
    const timer = setTimeout(() => {
      void updateNote(currentNoteId, { title, body, isDraft: isDraftTab });
    }, 1000);
    return () => clearTimeout(timer);
  }, [title, body, currentNoteId, isDraftTab, updateNote]);

  const ensureNote = () => {
    if (!currentNoteId) void createNote(title, body, isDraftTab);
  };

  const switchTab = (tab: "drafts" | "saved") => {
    const first = notes.find((note) => note.isDraft === (tab === "drafts"));
    if (first) setActiveNoteId(first.id);
    setActiveTab(tab);
  };

  const handleSave = () => {
    if (!currentNoteId) return;
    void updateNote(currentNoteId, { title, body, isDraft: false });
    setActiveNoteId(currentNoteId);
    setActiveTab("saved");
  };

  const handleExport = () => {
    const blob = new Blob([`${title || "Untitled"}\n\n${body}`], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${(title || "untitled").replace(/[^a-z0-9_-]/gi, "_")}.txt`;
    link.click();
    URL.revokeObjectURL(url);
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
        block.split("\n").map((line) => `- [ ] ${line}`).join("\n") +
        body.slice(lineEnd),
    );
  };

  const clearContent = () => {
    if (body && !window.confirm("Clear this note's content?")) return;
    setBody("");
  };

  const words = body.trim() ? body.trim().split(/\s+/).length : 0;

  return (
    <div className="flex h-full min-h-0 w-full flex-col" style={{ backgroundColor: 'var(--color-bg-primary, #080A0E)' }}>
      {error && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 border-b border-white/5 bg-[#0D1015] px-6 py-2 text-xs text-slate-300">
          <span>{error}</span>
          <Link href="/lock" className="font-medium text-[#10B981] hover:underline">Unlock</Link>
        </div>
      )}
    <ContextMenu
      items={[
        { label: "Save note", onClick: handleSave },
        { label: "Export note", onClick: handleExport },
        { label: "New note", onClick: () => void createNote("", "", isDraftTab) },
      ]}
    >
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.3 }}
        className="flex-1 min-w-0 flex flex-col h-full bg-[#080A0E]"
      >
        <div className="flex w-full items-center justify-between gap-4 border-b border-[#181C23] bg-[#0D1015] px-6 py-3">
          <div className="flex items-center gap-5">
            {(["drafts", "saved"] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => switchTab(tab)}
                className={`relative pb-1 text-sm capitalize transition-colors ${
                  activeTab === tab ? "font-medium text-[#10B981]" : "text-slate-400 hover:text-white"
                }`}
              >
                {tab}
                {activeTab === tab && <span className="absolute -bottom-3 left-0 right-0 h-0.5 bg-[#10B981]" />}
              </button>
            ))}
          </div>
          <div className="ml-4 flex items-center gap-2">
            <span className="mr-2 hidden items-center gap-1.5 text-[11px] text-slate-400 sm:flex">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#10B981" strokeWidth="2" aria-hidden="true">
                <rect x="5" y="10" width="14" height="10" rx="2" />
                <path d="M8 10V7a4 4 0 0 1 8 0v3" />
              </svg>
              Encrypted Locally
            </span>
            <button
              type="button"
              onClick={() => void createNote("", "", isDraftTab)}
              className="rounded-full border border-[#242B35] bg-[#161B22] px-2.5 py-1.5 text-xs text-slate-300 transition hover:bg-[#1E2530]"
            >
              + New Note
            </button>
            <button
              type="button"
              onClick={handleExport}
              className="rounded-full bg-[#161B22] border border-[#242B35] px-2.5 py-1.5 text-xs text-white transition hover:bg-white/15"
            >
              Export
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="rounded-lg bg-[#10B981] px-3 py-1.5 text-xs font-medium text-black transition hover:brightness-110"
            >
              Save
            </button>
          </div>
        </div>

        {/* Search and header section */}
        <div className="px-6 py-4">
          <div className="flex items-center gap-3">
            <span className="text-sm font-medium text-slate-300">UQZERA</span>
            <div className="flex-1">
              <input
                type="text"
                placeholder="Search notes..."
                className="flex-1 rounded-full bg-transparent border border-[#242B35] px-3 py-1.5 text-sm text-slate-300 placeholder:text-slate-500 focus:outline-none focus:border-[#10B981] focus:ring-1 focus:ring-[#10B981]/20 transition-colors"
              />
            </div>
            <button
              type="button"
              onClick={() => void createNote("", "", isDraftTab)}
              className="rounded-full bg-[#10B981] px-3 py-1.5 text-xs font-medium text-black transition hover:brightness-110"
            >
              + 
            </button>
          </div>
          <h2 className="mt-2 text-sm font-medium text-slate-100">Private Notes</h2>
        </div>

        {/* Empty state */}
        {notes.length === 0 && !activeNoteId && (
          <div className="mx-auto flex max-w-4l w-full min-h-0 flex-col items-center justify-center py-12 text-center">
            <DocumentIcon width={40} height={40} className="mb-3 text-[#10B981]" />
            <h3 className="text-lg font-semibold text-slate-100">No active note</h3>
            <p className="text-sm text-slate-500 mt-1">Select a note or create an encrypted entry.</p>
            <div className="mt-4 flex gap-2">
              <button className="px-4 py-2 text-xs rounded-full bg-[#161B22] border border-[#242B35]">New note</button>
              <button className="px-4 py-2 text-xs rounded-full bg-[#161B22] border border-[#242B35]">Quick scratchpad</button>
              <button className="px-4 py-2 text-xs rounded-full bg-[#161B22] border border-[#242B35]">Import markdown</button>
              <button className="px-4 py-2 text-xs rounded-full bg-[#161B22] border border-[#242B35]">Vault guide</button>
            </div>
          </div>
        )}

        <div className="mx-auto flex max-w-4xl w-full min-h-0 flex-1 flex-col overflow-y-auto custom-scrollbar px-8 py-6">
          <input
            type="text"
            aria-label="Note title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            onFocus={ensureNote}
            placeholder="Untitled"
            className="w-full bg-transparent text-2xl font-semibold text-slate-100 focus:outline-none placeholder:text-slate-500"
          />
          <div className="my-4 border-b border-white/[0.07]" />
          <div className="flex flex-wrap items-center gap-1 pb-4">
            {[
              { label: "Bold", action: () => wrapSelection("**") },
              { label: "Italic", action: () => wrapSelection("*") },
              { label: "Code", action: () => wrapSelection("`") },
              { label: "Checklist", action: applyChecklist },
              { label: "Copy", action: () => void navigator.clipboard.writeText(body) },
              { label: "Clear", action: clearContent },
            ].map((tool) => (
              <button
                key={tool.label}
                type="button"
                onClick={tool.action}
                className="rounded-md px-2.5 py-1 text-xs text-slate-400 transition hover:bg-white/5 hover:text-white"
              >
                {tool.label}
              </button>
            ))}
          </div>
          <textarea
            ref={textareaRef}
            aria-label="Note content"
            value={body}
            onChange={(event) => setBody(event.target.value)}
            onFocus={ensureNote}
            placeholder="Start typing... Notes are encrypted locally on this device and never sent to any server."
            className="min-h-[180px] w-full flex-1 resize-none overflow-y-auto bg-transparent leading-relaxed text-slate-200 focus:outline-none placeholder:text-slate-600"
          />
          <div className="flex items-center justify-between border-t border-white/[0.07] pt-3 text-[11px] text-slate-500">
            <span>{currentNote?.isDraft === false ? "Saved" : "Draft"}</span>
            <span>AES-256-GCM Local Storage</span>
            <span>{words} words · {body.length} characters</span>
          </div>
        </div>
      </motion.div>
    </ContextMenu>
    </div>
  );
}