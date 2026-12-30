"use client";

import React, { useState } from "react";
import { useVaultStore } from "../../store/useVaultStore";
import { exportVaultData } from "../../lib/vault";

export function VaultRecoveryGate() {
  const recoveryState = useVaultStore((s) => s.recoveryState);
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  if (recoveryState !== "RECOVERY_UNRECOVERABLE_KEY_LOSS") {
    return null;
  }

  const handleDownloadReadOnlyCiphertext = async () => {
    setExporting(true);
    setExportStatus(null);
    setExportError(null);
    try {
      const blob = await exportVaultData();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `uqzera-readonly-encrypted-vault-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      setExportStatus("Read-only encrypted archive downloaded. Local records remain untouched.");
    } catch (err) {
      setExportError(
        err instanceof Error
          ? err.message
          : "Could not export read-only encrypted vault archive.",
      );
    } finally {
      setExporting(false);
    }
  };

  return (
    <div
      data-testid="vault-unrecoverable-key-loss-gate"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="vault-recovery-gate-title"
      className="fixed inset-0 z-[160] flex items-center justify-center bg-[#080C14] px-4 py-8 text-[#F1F5F9]"
    >
      <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#121824] p-6 space-y-4">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-[#080C14] text-[#F59E0B]">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-5 w-5"
              aria-hidden="true"
            >
              <path d="M12 3l7 3v6c0 4.5-3 7.8-7 9-4-1.2-7-4.5-7-9V6l7-3z" />
              <path d="M12 8v4" />
              <circle cx="12" cy="15.5" r="0.75" fill="currentColor" />
            </svg>
          </div>
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2">
              <h2 id="vault-recovery-gate-title" className="text-sm font-semibold text-[#F1F5F9]">
                Encrypted Vault Locked in Read-Only Preservation
              </h2>
            </div>
            <p className="font-mono text-[10px] uppercase tracking-wider text-[#F59E0B]">
              RECOVERY_UNRECOVERABLE_KEY_LOSS
            </p>
          </div>
        </div>

        <p className="text-xs leading-relaxed text-[#9CA3AF]">
          Your committed vault keys cannot be recovered without an authorized unlock factor or
          confirmed Recovery Kit. To protect your history, encrypted local storage is preserved
          read-only. Silent resets and empty-vault initialization are blocked automatically.
        </p>

        <div className="rounded-xl border border-white/10 bg-[#080C14] p-3.5 text-xs text-[#9CA3AF] space-y-1.5">
          <p className="font-medium text-[#F1F5F9]">What is preserved on this device:</p>
          <p>
            Encrypted IndexedDB and SQLite ciphertext blocks remain intact on disk so you can
            archive them safely or restore later if you locate your Recovery Kit file.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <button
            type="button"
            data-testid="export-readonly-encrypted-archive"
            disabled={exporting}
            onClick={() => void handleDownloadReadOnlyCiphertext()}
            className="inline-flex items-center gap-2 rounded-xl border border-[#10B981]/40 bg-[#10B981]/12 px-3.5 py-2 text-xs font-semibold text-[#10B981] transition-colors hover:bg-[#10B981]/20 disabled:opacity-50"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-3.5 w-3.5"
              aria-hidden="true"
            >
              <path d="M12 4v11" />
              <path d="M8 11l4 4 4-4" />
              <path d="M4 19h16" />
            </svg>
            {exporting ? "Exporting Archive..." : "Export Read-Only Encrypted Archive"}
          </button>
        </div>

        {exportStatus && <p className="text-xs text-[#10B981]">{exportStatus}</p>}
        {exportError && (
          <p role="alert" className="text-xs text-[#EF4444]">
            {exportError}
          </p>
        )}
      </div>
    </div>
  );
}
