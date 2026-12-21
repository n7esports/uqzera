"use client";

import { useRef, useState, type ChangeEvent } from "react";
import { useRouter } from "next/navigation";
import QRCode from "qrcode";
import BoxQRCode from "../icons/BoxQRCode";
import IconCheck from "../icons/IconCheck";
import IconCopy from "../icons/IconCopy";
import IconDownload from "../icons/IconDownload";
import { CameraIcon } from "../icons/outline/CameraIcon";
import { DeleteForMeIcon } from "../icons/outline/DeleteForMeIcon";
import { QrShareIcon } from "../icons/outline/QrShareIcon";
import {
  getInitials,
  processAvatarFile,
  useProfileStore,
} from "../../store/useProfileStore";
import { useSettingsStore } from "../../store/useSettingsStore";
import { useVaultStore } from "../../store/useVaultStore";
import { wipeVaultDatabase } from "../../lib/vault";

import { buildShareId } from "../../lib/shareId";

type ToastPayload = {
  id: string;
  message: string;
  type?: "success" | "info" | "warning";
};

export default function AccountSettings({
  showToast,
}: {
  showToast?: (_toast: ToastPayload) => void;
}) {
  const router = useRouter();
  const {
    displayName,
    bio,
    avatarDataUrl,
    updatedAt,
    setDisplayName,
    setBio,
    setAvatarDataUrl,
    removeAvatar,
    resetProfile,
  } = useProfileStore();

  const setSettingsUsername = useSettingsStore((s) => s.setUsername);
  const setSettingsBio = useSettingsStore((s) => s.setBio);
  const setSettingsAvatar = useSettingsStore((s) => s.setAvatarDataUrl);

  const identity = useVaultStore((s) => s.identity);
  const exportIdentity = useVaultStore((s) => s.exportIdentity);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [avatarError, setAvatarError] = useState<string | null>(null);
  const [isProcessingAvatar, setIsProcessingAvatar] = useState(false);
  const [copiedId, setCopiedId] = useState(false);
  const [showQr, setShowQr] = useState(true);
  const [isExporting, setIsExporting] = useState(false);
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  const shareId = buildShareId(identity);
  const initials = getInitials(displayName);

  const notify = (message: string, type: ToastPayload["type"] = "info") => {
    showToast?.({
      id: crypto.randomUUID(),
      message,
      type,
    });
  };

  const handleDisplayNameChange = (value: string) => {
    setDisplayName(value);
    setSettingsUsername(value.slice(0, 64));
  };

  const handleBioChange = (value: string) => {
    setBio(value);
    setSettingsBio(value.slice(0, 240));
  };

  const handleAvatarUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setAvatarError(null);
    setIsProcessingAvatar(true);

    try {
      const processedDataUrl = await processAvatarFile(file);
      setAvatarDataUrl(processedDataUrl);
      setSettingsAvatar(processedDataUrl);
      notify("Profile photo updated locally", "success");
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Unable to process selected image.";
      setAvatarError(message);
      notify(message, "warning");
    } finally {
      setIsProcessingAvatar(false);
    }
  };

  const handleRemoveAvatar = () => {
    setAvatarError(null);
    removeAvatar();
    setSettingsAvatar(null);
    notify("Profile photo removed", "info");
  };

  const handleCopyShareId = async () => {
    if (!shareId) return;
    try {
      await navigator.clipboard.writeText(shareId);
      setCopiedId(true);
      notify("Share ID copied to clipboard", "success");
      setTimeout(() => setCopiedId(false), 1800);
    } catch {
      notify("Clipboard access denied", "warning");
    }
  };

  const handleExportLocalData = async () => {
    setIsExporting(true);
    setExportStatus(null);
    try {
      let encryptedIdentity: string | null = null;
      if (identity) {
        try {
          encryptedIdentity = await exportIdentity();
        } catch {
          encryptedIdentity = null;
        }
      }

      const payload = {
        schema: "uqzera.local-export.v1",
        exportedAt: new Date().toISOString(),
        profile: {
          displayName,
          bio,
          hasAvatar: Boolean(avatarDataUrl),
          avatarDataUrl,
          updatedAt,
        },
        shareId: shareId || null,
        encryptedIdentity,
      };

      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `uqzera-local-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);

      setExportStatus("Local backup downloaded.");
      notify("Local data exported", "success");
    } catch {
      setExportStatus("Export failed. Try again.");
      notify("Failed to export local data", "warning");
    } finally {
      setIsExporting(false);
    }
  };

  const handleConfirmReset = async () => {
    try {
      await wipeVaultDatabase();
    } catch {
      // continue clearing local profile/settings even if DB deletion fails
    }
    resetProfile();
    setSettingsUsername("");
    setSettingsBio("");
    setSettingsAvatar(null);
    setAvatarError(null);
    setConfirmResetOpen(false);
    notify("Local profile and vault reset", "info");
    router.replace("/chats");
  };

  const handleDownloadIdentityCard = () => {
    if (!shareId || typeof document === "undefined") return;
    try {
      const width = 640;
      const height = 820;
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      // Obsidian & Emerald identity card
      ctx.fillStyle = "#080C14";
      ctx.fillRect(0, 0, width, height);

      ctx.strokeStyle = "rgba(16, 185, 129, 0.35)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(24, 24, width - 48, height - 48, 28);
      ctx.stroke();

      ctx.font = "700 26px system-ui, -apple-system, sans-serif";
      ctx.textAlign = "center";
      ctx.fillStyle = "#F3F4F6";
      ctx.fillText("UQZERA", width / 2, 82);

      ctx.font = "600 28px system-ui, -apple-system, sans-serif";
      ctx.fillStyle = "#F3F4F6";
      const safeName = (displayName?.trim() || "UQZERA User").slice(0, 32);
      ctx.fillText(safeName, width / 2, 134);

      ctx.font = "500 14px ui-monospace, SFMono-Regular, monospace";
      ctx.fillStyle = "#10B981";
      ctx.fillText("END-TO-END ENCRYPTED IDENTITY", width / 2, 164);

      const qrBoxSize = 420;
      const qrBoxX = (width - qrBoxSize) / 2;
      const qrBoxY = 196;
      ctx.fillStyle = "#0B1219";
      ctx.beginPath();
      ctx.roundRect(qrBoxX, qrBoxY, qrBoxSize, qrBoxSize, 24);
      ctx.fill();
      ctx.strokeStyle = "rgba(16, 185, 129, 0.4)";
      ctx.lineWidth = 2;
      ctx.stroke();

      const qr = QRCode.create(shareId, { errorCorrectionLevel: "H" });
      const count = qr.modules.size;
      const pad = 30;
      const drawSize = qrBoxSize - pad * 2;
      const cell = drawSize / count;
      const centerStart = Math.floor(count * 0.4);
      const centerEnd = Math.ceil(count * 0.6);

      ctx.fillStyle = "#10B981";
      for (let r = 0; r < count; r += 1) {
        for (let c = 0; c < count; c += 1) {
          if (r >= centerStart && r < centerEnd && c >= centerStart && c < centerEnd) {
            continue;
          }
          if (qr.modules.get(r, c)) {
            const x = qrBoxX + pad + c * cell;
            const y = qrBoxY + pad + r * cell;
            ctx.beginPath();
            ctx.roundRect(
              x + 0.5,
              y + 0.5,
              Math.max(1, cell - 1),
              Math.max(1, cell - 1),
              Math.max(1, cell * 0.28),
            );
            ctx.fill();
          }
        }
      }

      const cutoutSize = 76;
      const cx = width / 2;
      const cy = qrBoxY + qrBoxSize / 2;
      ctx.fillStyle = "#0B1219";
      ctx.beginPath();
      ctx.roundRect(cx - cutoutSize / 2, cy - cutoutSize / 2, cutoutSize, cutoutSize, 18);
      ctx.fill();
      ctx.strokeStyle = "#10B981";
      ctx.lineWidth = 2.5;
      ctx.stroke();

      ctx.strokeStyle = "#10B981";
      ctx.lineWidth = 3.2;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.arc(cx - 10, cy, 10, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + 20, cy);
      ctx.moveTo(cx + 12, cy);
      ctx.lineTo(cx + 12, cy + 8);
      ctx.moveTo(cx + 19, cy);
      ctx.lineTo(cx + 19, cy + 7);
      ctx.stroke();

      const shortPrefix = `${shareId.slice(0, 26)}...${shareId.slice(-10)}`;
      ctx.fillStyle = "#121824";
      ctx.beginPath();
      ctx.roundRect(56, 650, width - 112, 64, 14);
      ctx.fill();
      ctx.strokeStyle = "rgba(255, 255, 255, 0.12)";
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.font = "500 16px ui-monospace, SFMono-Regular, monospace";
      ctx.fillStyle = "#F3F4F6";
      ctx.fillText(shortPrefix, width / 2, 688);

      ctx.font = "400 13px system-ui, -apple-system, sans-serif";
      ctx.fillStyle = "#9CA3AF";
      ctx.fillText("Scan to verify X25519 + Ed25519 keys · Zero server storage", width / 2, 756);

      const url = canvas.toDataURL("image/png");
      const link = document.createElement("a");
      link.href = url;
      link.download = `uqzera-identity-card-${safeName.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "user"}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      notify("Identity Card PNG downloaded", "success");
    } catch {
      notify("Could not generate Identity Card PNG", "warning");
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Profile Identity Card */}
      <section
        className="rounded-2xl border p-5"
        style={{
          backgroundColor: "var(--surface)",
          borderColor: "var(--border)",
        }}
      >
        <div className="mb-4 flex items-center justify-between gap-2">
          <div>
            <h3
              className="text-sm font-semibold"
              style={{ color: "var(--text-primary)" }}
            >
              Local Profile
            </h3>
            <p
              className="mt-0.5 text-xs"
              style={{ color: "var(--text-muted)" }}
            >
              Stored locally on this device. Photos are square-cropped to 256×256 WebP/PNG.
            </p>
          </div>
          {updatedAt && (
            <span
              className="font-mono text-[11px]"
              style={{ color: "var(--text-muted)" }}
            >
              {new Date(updatedAt).toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit",
              })}
            </span>
          )}
        </div>

        {/* Avatar Row */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <div
            className="relative flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl border text-lg font-semibold tracking-tight select-none"
            style={{
              backgroundColor: "var(--canvas)",
              borderColor: "var(--border-strong)",
              color: "var(--accent)",
            }}
          >
            {avatarDataUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={avatarDataUrl}
                alt="Profile avatar preview"
                className="h-full w-full object-cover"
              />
            ) : (
              <span>{initials}</span>
            )}
          </div>

          <div className="flex flex-1 flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
                onChange={handleAvatarUpload}
                className="hidden"
                aria-label="Upload profile photo"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isProcessingAvatar}
                className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                style={{
                  backgroundColor: "var(--accent)",
                  borderColor: "var(--accent)",
                  color: "var(--on-accent)",
                }}
              >
                <CameraIcon size={14} />
                {isProcessingAvatar ? "Processing..." : avatarDataUrl ? "Change Photo" : "Upload Photo"}
              </button>

              {avatarDataUrl && (
                <button
                  type="button"
                  onClick={handleRemoveAvatar}
                  className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition hover:opacity-85"
                  style={{
                    backgroundColor: "var(--input)",
                    borderColor: "var(--border)",
                    color: "var(--text-secondary)",
                  }}
                >
                  <DeleteForMeIcon size={14} />
                  Remove
                </button>
              )}
            </div>

            <p className="text-xs" style={{ color: "var(--text-muted)" }}>
              PNG, JPEG, WebP, GIF, or AVIF. SVG vectors are rejected.
            </p>

            {avatarError && (
              <p className="text-xs font-medium text-[var(--danger)]" role="alert">
                {avatarError}
              </p>
            )}
          </div>
        </div>

        {/* Display Name & Bio */}
        <div className="mt-5 grid grid-cols-1 gap-4">
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label
                htmlFor="account-display-name"
                className="text-xs font-medium"
                style={{ color: "var(--text-secondary)" }}
              >
                Display Name
              </label>
              <span
                className="font-mono text-[11px]"
                style={{ color: "var(--text-muted)" }}
              >
                {displayName.length}/64
              </span>
            </div>
            <input
              id="account-display-name"
              type="text"
              value={displayName}
              maxLength={64}
              onChange={(e) => handleDisplayNameChange(e.target.value)}
              placeholder="Anonymous"
              className="w-full rounded-xl border px-3 py-2 text-sm outline-none transition"
              style={{
                backgroundColor: "var(--input)",
                borderColor: "var(--border)",
                color: "var(--text-primary)",
              }}
            />
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label
                htmlFor="account-bio"
                className="text-xs font-medium"
                style={{ color: "var(--text-secondary)" }}
              >
                Bio / Status
              </label>
              <span
                className="font-mono text-[11px]"
                style={{ color: "var(--text-muted)" }}
              >
                {bio.length}/240
              </span>
            </div>
            <textarea
              id="account-bio"
              rows={3}
              value={bio}
              maxLength={240}
              onChange={(e) => handleBioChange(e.target.value)}
              placeholder="Add a short status or note..."
              className="w-full resize-none rounded-xl border px-3 py-2 text-sm outline-none transition"
              style={{
                backgroundColor: "var(--input)",
                borderColor: "var(--border)",
                color: "var(--text-primary)",
              }}
            />
          </div>
        </div>
      </section>

      {/* Deterministic Share ID & Inline QR */}
      <section
        className="rounded-2xl border p-5"
        style={{
          backgroundColor: "var(--surface)",
          borderColor: "var(--border)",
        }}
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3
              className="text-sm font-semibold"
              style={{ color: "var(--text-primary)" }}
            >
              Share ID
            </h3>
            <p
              className="mt-0.5 text-xs"
              style={{ color: "var(--text-muted)" }}
            >
              Deterministic cryptographic identifier derived from your local vault keys.
            </p>
          </div>
          {shareId && (
            <button
              type="button"
              onClick={() => setShowQr((prev) => !prev)}
              className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition hover:opacity-85"
              style={{
                backgroundColor: "var(--input)",
                borderColor: "var(--border)",
                color: "var(--text-secondary)",
              }}
            >
              <QrShareIcon size={14} />
              {showQr ? "Hide QR" : "Show QR"}
            </button>
          )}
        </div>

        {shareId ? (
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
            <div className="flex-1 min-w-0">
              <div
                className="rounded-xl border p-3 font-mono text-xs break-all select-all"
                style={{
                  backgroundColor: "var(--canvas)",
                  borderColor: "var(--border)",
                  color: "var(--text-primary)",
                }}
              >
                {shareId}
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyShareId}
                  className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition hover:opacity-90"
                  style={{
                    backgroundColor: "var(--accent)",
                    borderColor: "var(--accent)",
                    color: "var(--on-accent)",
                  }}
                >
                  {copiedId ? <IconCheck size={14} /> : <IconCopy size={14} />}
                  {copiedId ? "Copied" : "Copy Share ID"}
                </button>
                <button
                  type="button"
                  data-testid="download-identity-card"
                  onClick={handleDownloadIdentityCard}
                  className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition hover:opacity-90"
                  style={{
                    backgroundColor: "var(--surface-subtle)",
                    borderColor: "var(--border-strong)",
                    color: "var(--text-primary)",
                  }}
                >
                  <IconDownload size={14} />
                  Download Identity Card (PNG)
                </button>
              </div>
            </div>

            {showQr && (
              <div className="flex shrink-0 flex-col items-center gap-1.5">
                <BoxQRCode payload={shareId} size={164} />
                <span
                  className="font-mono text-[10px] uppercase tracking-wider"
                  style={{ color: "var(--text-muted)" }}
                >
                  Scan to add · EC-H
                </span>
              </div>
            )}
          </div>
        ) : (
          <div
            className="rounded-xl border p-3 text-xs"
            style={{
              backgroundColor: "var(--canvas)",
              borderColor: "var(--border)",
              color: "var(--text-muted)",
            }}
          >
            Preparing your deterministic{" "}
            <code className="font-mono">uqz1.*</code> Share ID…
          </div>
        )}
      </section>

      {/* Local Data Export & Inline Reset */}
      <section
        className="rounded-2xl border p-5"
        style={{
          backgroundColor: "var(--surface)",
          borderColor: "var(--border)",
        }}
      >
        <h3
          className="text-sm font-semibold"
          style={{ color: "var(--text-primary)" }}
        >
          Local Data
        </h3>
        <p
          className="mt-0.5 text-xs"
          style={{ color: "var(--text-muted)" }}
        >
          Export a local JSON backup or reset your profile fields and local vault on this device.
        </p>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportLocalData}
            disabled={isExporting}
            className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition hover:opacity-85 disabled:cursor-not-allowed disabled:opacity-50"
            style={{
              backgroundColor: "var(--input)",
              borderColor: "var(--border)",
              color: "var(--text-primary)",
            }}
          >
            <IconDownload size={14} />
            {isExporting ? "Exporting..." : "Export Local Data"}
          </button>

          {!confirmResetOpen && (
            <button
              type="button"
              onClick={() => setConfirmResetOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--danger)]/35 bg-[var(--danger-bg)] px-3 py-1.5 text-xs font-medium text-[var(--danger)] transition hover:opacity-90"
            >
              <DeleteForMeIcon size={14} />
              Reset Local Profile
            </button>
          )}
        </div>

        {exportStatus && (
          <p
            className="mt-2.5 text-xs"
            style={{ color: "var(--text-secondary)" }}
          >
            {exportStatus}
          </p>
        )}

        {confirmResetOpen && (
          <div
            className="mt-4 rounded-xl border border-[var(--danger)]/35 bg-[var(--danger-bg)] p-3.5"
            role="region"
            aria-label="Confirm local profile reset"
          >
            <p className="text-xs font-medium text-[var(--danger)]">
              Reset display name, bio, profile photo, and wipe local vault database?
            </p>
            <p
              className="mt-1 text-xs"
              style={{ color: "var(--text-muted)" }}
            >
              This permanently clears your local vault database and profile metadata on this device.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleConfirmReset}
                className="rounded-xl border border-[var(--danger)] bg-[var(--danger)] px-3 py-1.5 text-xs font-medium text-[var(--on-accent)] transition hover:opacity-90"
              >
                Confirm Reset
              </button>
              <button
                type="button"
                onClick={() => setConfirmResetOpen(false)}
                className="rounded-xl border px-3 py-1.5 text-xs font-medium transition hover:opacity-85"
                style={{
                  backgroundColor: "var(--input)",
                  borderColor: "var(--border)",
                  color: "var(--text-secondary)",
                }}
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
