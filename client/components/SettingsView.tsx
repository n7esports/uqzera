"use client";

import React, { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Wifi,
  Copy,
  QrCode,
  Download,
  Upload,
  Check,
  X,
  Moon,
  Sun,
  Smartphone,
  Laptop,
  Tablet,
  Trash2,
  Edit2,
  Settings,
  User,
  Palette,
  Shield,
  Scale,
  ExternalLink,
  ArrowLeft,
} from "lucide-react";
import { useSettingsStore } from "../store/useSettingsStore";
import { useVaultStore } from "../store/useVaultStore";
import BoxQRCode from "./icons/BoxQRCode";
import {
  TermsContent,
  PrivacyContent,
  CopyrightContent,
} from "./legal/LegalContent";

export type SettingsSection =
  | "linked-devices"
  | "account"
  | "appearance"
  | "notifications"
  | "privacy"
  | "terms"
  | "legal";

export function SettingsView({
  section,
  onSelectSection,
  onClose,
  onBack,
}: {
  section: SettingsSection | null;
  onSelectSection?: (_section: SettingsSection | null) => void;
  onClose?: () => void;
  onBack?: () => void;
}) {
  const router = useRouter();
  const {
    theme,
    setTheme,
    density,
    setDensity,
    corners,
    setCorners,
    monospaceKeys,
    setMonospaceKeys,
    notificationsEnabled,
    setNotificationsEnabled,
    notificationSounds,
    setNotificationSounds,
    showPreviews,
    setShowPreviews,
    readReceipts,
    setReadReceipts,
    typingIndicators,
    setTypingIndicators,
    linkPreviews,
    setLinkPreviews,
    screenSecurity,
    setScreenSecurity,
    relayUrl,
    setRelayUrl,
    username,
    setUsername,
    bio,
    setBio,
    avatarDataUrl,
    setAvatarDataUrl,
  } = useSettingsStore();

  const { identity, setProfile, exportIdentity, importIdentity, lockVault } =
    useVaultStore();

  const [copied, setCopied] = useState(false);
  const [relayUrlInput, setRelayUrlInput] = useState(relayUrl);
  const [importJson, setImportJson] = useState("");
  const [importError, setImportError] = useState<string | null>(null);
  const [importSuccess, setImportSuccess] = useState(false);
  const [exportData, setExportData] = useState<string | null>(null);
  const [showExportModal, setShowExportModal] = useState(false);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);

  const publicID = identity
    ? `uqz1.${Array.from(identity.encryptionPublicKey)
        .map((byte) => byte.toString(16).padStart(2, "0"))
        .join("")}`
    : "";

  const isLight = theme === "light";
  const bgPrimary = isLight ? "bg-white" : "bg-[#0A0D14]";
  const bgPanel = isLight ? "bg-[#F8F9FB]" : "bg-[#121824]";
  const bgInput = isLight ? "bg-[#F8F9FB]" : "bg-[#121824]";
  const borderColor = isLight ? "border-[#E5E7EB]" : "border-white/[0.08]";
  const textPrimary = isLight ? "text-[#111827]" : "text-gray-100";
  const textSecondary = isLight ? "text-[#4B5563]" : "text-gray-300";
  const textMuted = isLight ? "text-[#6B7280]" : "text-gray-400";
  const accent = isLight ? "text-[#0F766E]" : "text-[#10B981]";
  const accentBg = isLight ? "bg-[#0F766E]/10" : "bg-[#10B981]/10";
  const accentHover = isLight ? "hover:bg-[#0D6560]" : "hover:bg-[#059669]";
  const accentSolid = isLight ? "bg-[#0F766E] text-white" : "bg-[#10B981] text-[#080C14]";
  const hoverBg = isLight ? "hover:bg-slate-50" : "hover:bg-white/5";

  const handleCopy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore
    }
  };

  const handleExportIdentity = async () => {
    try {
      const data = await exportIdentity();
      setExportData(data);
      setShowExportModal(true);
    } catch (err) {
      console.error("Export failed:", err);
    }
  };

  const handleImportIdentity = async (e: React.FormEvent) => {
    e.preventDefault();
    setImportError(null);
    setImportSuccess(false);
    try {
      await importIdentity(importJson);
      setImportSuccess(true);
      setImportJson("");
    } catch (err) {
      setImportError(
        err instanceof Error ? err.message : "Invalid identity file",
      );
    }
  };

  const handleAvatarChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setAvatarFile(file);
      const reader = new FileReader();
      reader.onload = (event) => {
        setAvatarPreview(event.target?.result as string);
      };
      reader.readAsDataURL(file);
    }
  };

  const handleSaveAvatar = () => {
    if (!avatarPreview) return;
    setAvatarDataUrl(avatarPreview);
    setAvatarFile(null);
    setAvatarPreview(null);
  };

  const handleSignOut = () => {
    lockVault();
    router.replace("/chats");
  };

  const deviceModel =
    typeof navigator !== "undefined" ? navigator.userAgent : "Current browser";

  const renderLinkedDevices = () => (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className={`text-base font-semibold ${textPrimary}`}>
            Linked Devices
          </h3>
          <p className={`text-xs ${textSecondary} mt-1`}>
            Manage devices connected to your identity
          </p>
        </div>
        <button
          type="button"
          className={`flex items-center gap-2 px-3 py-2 rounded-lg border ${borderColor} ${bgInput} ${textPrimary} font-medium text-xs ${hoverBg} transition-colors`}
        >
          <Wifi className="h-4 w-4" />
          Link New Device
        </button>
      </div>

      <div className="space-y-3">
        {[
          {
            name: "Current Device",
            model: deviceModel,
            lastActive: "Just now",
            current: true,
          },
          {
            name: "Desktop - Chrome",
            model: "Windows 11",
            lastActive: "2 hours ago",
            current: false,
          },
          {
            name: "Mobile - Safari",
            model: "iOS 17",
            lastActive: "1 day ago",
            current: false,
          },
        ].map((device, idx) => (
          <div
            key={idx}
            className={`flex items-center gap-4 p-4 rounded-xl border ${borderColor} ${bgPanel} transition-colors`}
          >
            <div
              className={`flex h-10 w-10 items-center justify-center rounded-lg ${accentBg} ${accent} flex-shrink-0`}
            >
              {device.current ? (
                <Smartphone className="h-5 w-5" />
              ) : idx === 1 ? (
                <Laptop className="h-5 w-5" />
              ) : (
                <Tablet className="h-5 w-5" />
              )}
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <p className={`font-medium text-sm ${textPrimary} truncate`}>
                  {device.name}
                </p>
                {device.current && (
                  <span
                    className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-medium ${accentBg} ${accent}`}
                  >
                    This device
                  </span>
                )}
              </div>
              <p className={`text-xs ${textMuted} truncate`}>{device.model}</p>
            </div>
            <div className="text-right shrink-0">
              <p className={`text-xs ${textSecondary}`}>Last active</p>
              <p className={`font-mono text-[11px] ${textMuted}`}>
                {device.lastActive}
              </p>
            </div>
            {!device.current && (
              <button
                type="button"
                className={`p-2 rounded-lg ${textMuted} ${hoverBg} transition-colors`}
                aria-label="Remove device"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
          </div>
        ))}
      </div>

      <div className={`pt-4 border-t ${borderColor} space-y-2 text-xs ${textMuted}`}>
        <p>Devices are linked via QR code scan</p>
        <p>Remove a device to revoke its access</p>
        <p>All linked devices share the same identity</p>
      </div>
    </div>
  );

  const renderAccount = () => (
    <div className="space-y-6 max-w-xl">
      {/* Avatar */}
      <div className="flex flex-col items-center gap-4">
        <div className="relative">
          <div
            className={`h-24 w-24 rounded-full overflow-hidden border-2 border-[#10B981] flex items-center justify-center ${bgPanel}`}
          >
            {avatarPreview || avatarDataUrl ? (
              <Image
                src={(avatarPreview || avatarDataUrl)!}
                alt="Avatar"
                width={96}
                height={96}
                unoptimized
                className="h-full w-full object-cover"
              />
            ) : (
              <span className={`text-3xl font-bold ${accent}`}>
                {username?.[0]?.toUpperCase() || "U"}
              </span>
            )}
          </div>
          <label className="absolute bottom-0 right-0 cursor-pointer">
            <input
              type="file"
              accept="image/*"
              onChange={handleAvatarChange}
              className="sr-only"
            />
            <div
              className={`h-8 w-8 rounded-full ${accentSolid} flex items-center justify-center shadow-lg border-2 border-[#0A0D14]`}
            >
              <Edit2 className="h-4 w-4" />
            </div>
          </label>
        </div>
        {avatarFile && (
          <button
            type="button"
            onClick={handleSaveAvatar}
            className={`px-4 py-2 rounded-lg ${accentSolid} text-sm font-semibold ${accentHover} transition-colors`}
          >
            Save Avatar
          </button>
        )}
      </div>

      {/* Username */}
      <div className="space-y-2">
        <label className={`block text-sm font-medium ${textPrimary}`}>
          Username
        </label>
        <input
          type="text"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          maxLength={40}
          className={`w-full rounded-lg border ${borderColor} ${bgInput} px-3 py-2 text-sm ${textPrimary} placeholder:text-gray-500 outline-none focus:border-[#10B981]`}
          placeholder="Enter your display name"
        />
      </div>

      {/* Bio */}
      <div className="space-y-2">
        <label className={`block text-sm font-medium ${textPrimary}`}>Bio</label>
        <textarea
          value={bio}
          onChange={(e) => setBio(e.target.value)}
          maxLength={160}
          rows={3}
          className={`w-full rounded-lg border ${borderColor} ${bgInput} px-3 py-2 text-sm ${textPrimary} placeholder:text-gray-500 outline-none focus:border-[#10B981] resize-none`}
          placeholder="Add a short bio..."
        />
        <p className={`font-mono text-xs ${textMuted} text-right`}>
          {bio.length}/160
        </p>
      </div>

      <button
        type="button"
        onClick={async () => {
          try {
            await setProfile({ name: username, bio });
          } catch (err) {
            console.error("Failed to save profile:", err);
          }
        }}
        className={`w-full py-2 rounded-lg ${accentSolid} font-semibold text-sm ${accentHover} transition-colors`}
      >
        Save Profile
      </button>

      <div className={`pt-4 border-t ${borderColor} space-y-4`}>
        <h4 className={`font-medium ${textPrimary}`}>Share ID</h4>
        <div className="space-y-3">
          <div
            className={`flex items-start gap-2 rounded-lg border ${borderColor} ${bgInput} p-3`}
          >
            <QrCode className={`h-5 w-5 ${accent} flex-shrink-0 mt-0.5`} />
            <code className={`flex-1 font-mono text-xs break-all ${textPrimary}`}>
              {publicID || "Unlock vault to view your Share ID"}
            </code>
            <button
              type="button"
              disabled={!publicID}
              onClick={() => handleCopy(publicID)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium transition-colors disabled:opacity-50 ${
                copied ? `${accentBg} ${accent}` : `${textMuted} ${hoverBg}`
              }`}
              aria-label="Copy Share ID"
            >
              <Copy className="h-3.5 w-3.5" />
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
          {publicID && (
            <div className="flex justify-center">
              <div className={`rounded-xl border ${borderColor} bg-[#080C14] p-3`}>
                <BoxQRCode payload={publicID} size={128} />
              </div>
            </div>
          )}
        </div>
      </div>

      <div className={`pt-4 border-t ${borderColor} space-y-4`}>
        <h4 className={`font-medium ${textPrimary}`}>Identity Backup</h4>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={handleExportIdentity}
            className={`flex items-center justify-center gap-2 px-4 py-3 rounded-lg border ${borderColor} ${bgInput} ${textPrimary} text-sm ${hoverBg} transition-colors`}
          >
            <Download className="h-4 w-4" />
            Export Identity
          </button>
          <button
            type="button"
            onClick={() => {
              setImportError(null);
              setImportSuccess(false);
              document.getElementById("import-file")?.click();
            }}
            className={`flex items-center justify-center gap-2 px-4 py-3 rounded-lg border ${borderColor} ${bgInput} ${textPrimary} text-sm ${hoverBg} transition-colors`}
          >
            <Upload className="h-4 w-4" />
            Import Identity
          </button>
        </div>
        <input
          id="import-file"
          type="file"
          accept=".json"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) {
              const reader = new FileReader();
              reader.onload = (event) =>
                setImportJson(event.target?.result as string);
              reader.readAsText(file);
            }
          }}
        />
      </div>

      {showExportModal && exportData && (
        <div
          className={`w-full rounded-2xl border ${borderColor} ${bgPanel} overflow-hidden`}
        >
          <div
            className={`flex items-center justify-between border-b ${borderColor} px-4 py-3`}
          >
            <h3 className={`text-sm font-semibold ${textPrimary}`}>
              Export Identity
            </h3>
            <button
              type="button"
              onClick={() => setShowExportModal(false)}
              aria-label="Close export panel"
              className={`flex h-7 w-7 items-center justify-center rounded-lg ${textMuted} ${hoverBg}`}
            >
              <X className="h-4 w-4" strokeWidth={2} />
            </button>
          </div>
          <div className="p-4 space-y-3">
            <p className={`text-xs ${textSecondary}`}>
              Save this file securely. It contains your encrypted identity.
            </p>
            <textarea
              value={exportData}
              readOnly
              rows={6}
              className={`w-full font-mono text-xs rounded-lg border ${borderColor} ${bgPrimary} px-3 py-2 ${textPrimary} outline-none`}
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard.writeText(exportData);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }}
                className={`flex-1 py-2 rounded-lg border ${borderColor} ${bgPrimary} ${textPrimary} text-xs font-medium ${hoverBg}`}
              >
                Copy to Clipboard
              </button>
              <button
                type="button"
                onClick={() => {
                  const blob = new Blob([exportData], {
                    type: "application/json",
                  });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = `uqzera-identity-${Date.now()}.json`;
                  a.click();
                  URL.revokeObjectURL(url);
                  setShowExportModal(false);
                }}
                className={`flex-1 py-2 rounded-lg ${accentSolid} text-xs font-semibold ${accentHover}`}
              >
                Download
              </button>
            </div>
          </div>
        </div>
      )}

      {importJson && (
        <div
          className={`w-full rounded-2xl border ${borderColor} ${bgPanel} overflow-hidden`}
        >
          <div
            className={`flex items-center justify-between border-b ${borderColor} px-4 py-3`}
          >
            <h3 className={`text-sm font-semibold ${textPrimary}`}>
              Import Identity
            </h3>
            <button
              type="button"
              onClick={() => setImportJson("")}
              aria-label="Close import panel"
              className={`flex h-7 w-7 items-center justify-center rounded-lg ${textMuted} ${hoverBg}`}
            >
              <X className="h-4 w-4" strokeWidth={2} />
            </button>
          </div>
          <div className="p-4 space-y-3">
            <p className={`text-xs ${textSecondary}`}>
              Paste the exported identity JSON or select a file.
            </p>
            <textarea
              value={importJson}
              onChange={(e) => setImportJson(e.target.value)}
              rows={5}
              className={`w-full font-mono text-xs rounded-lg border ${borderColor} ${bgPrimary} px-3 py-2 ${textPrimary} outline-none focus:border-[#10B981]`}
              placeholder="Paste identity JSON here..."
            />
            {importError && (
              <p className="text-xs text-red-400">{importError}</p>
            )}
            {importSuccess && (
              <p className={`text-xs ${accent}`}>
                Identity imported successfully!
              </p>
            )}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setImportJson("")}
                className={`flex-1 py-2 rounded-lg border ${borderColor} ${bgPrimary} ${textPrimary} text-xs font-medium ${hoverBg}`}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleImportIdentity}
                disabled={importSuccess}
                className={`flex-1 py-2 rounded-lg ${accentSolid} text-xs font-semibold ${accentHover} disabled:opacity-50`}
              >
                {importSuccess ? "Imported" : "Import Identity"}
              </button>
            </div>
          </div>
        </div>
      )}

      <div className={`pt-4 border-t ${borderColor} space-y-2`}>
        <button
          type="button"
          onClick={handleSignOut}
          className="w-full py-2 rounded-lg border border-red-500/30 bg-red-500/10 text-red-400 font-medium text-sm hover:bg-red-500/20 transition-colors"
        >
          Lock Vault / Sign Out
        </button>
      </div>
    </div>
  );

  const renderAppearance = () => (
    <div className="space-y-6 max-w-2xl">
      {/* Theme Selector */}
      <div className="space-y-4">
        <h4 className={`font-medium ${textPrimary}`}>Theme</h4>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {[
            {
              id: "dark",
              name: "Obsidian Dark",
              icon: Moon,
              desc: "Deep obsidian with emerald accents",
            },
            {
              id: "light",
              name: "UQZERA Light",
              icon: Sun,
              desc: "Clean white with teal accents",
            },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTheme(t.id as "dark" | "light")}
              className={`relative group p-4 rounded-xl border-2 text-left transition-all ${
                theme === t.id
                  ? "border-[#10B981] bg-[#10B981]/10"
                  : `${borderColor} ${bgPanel} ${hoverBg}`
              }`}
            >
              <div className="flex items-center gap-3 mb-3">
                <div
                  className={`h-8 w-8 rounded-lg flex items-center justify-center ${
                    theme === t.id
                      ? "bg-[#10B981] text-[#080C14]"
                      : `${bgInput} ${accent}`
                  }`}
                >
                  <t.icon className="h-4 w-4" />
                </div>
                <div>
                  <p className={`font-medium text-sm ${textPrimary}`}>{t.name}</p>
                  <p className={`text-xs ${textMuted}`}>{t.desc}</p>
                </div>
              </div>
              <div
                className={`rounded-lg border ${borderColor} p-3 ${
                  t.id === "light" ? "bg-slate-100" : "bg-[#080C14]"
                } overflow-hidden`}
              >
                <div className="space-y-1.5">
                  <div className={`h-2 w-3/4 rounded ${accentBg}`} />
                  <div className="h-2 w-1/2 rounded bg-white/10" />
                  <div className="h-2 w-5/6 rounded bg-white/10" />
                  <div className={`h-2 w-full rounded ${accentBg}`} />
                </div>
              </div>
              {theme === t.id && (
                <div className="absolute top-2 right-2 h-5 w-5 rounded-full bg-[#10B981] flex items-center justify-center">
                  <Check className="h-3 w-3 text-[#080C14]" strokeWidth={2.5} />
                </div>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* Layout Density */}
      <div className={`space-y-4 pt-4 border-t ${borderColor}`}>
        <h4 className={`font-medium ${textPrimary}`}>Layout Density</h4>
        <div className="grid grid-cols-2 gap-4">
          {[
            { id: "standard", name: "Standard", desc: "Comfortable spacing" },
            { id: "compact", name: "Compact", desc: "More content on screen" },
          ].map((d) => (
            <button
              key={d.id}
              type="button"
              onClick={() => setDensity(d.id as "standard" | "compact")}
              className={`p-4 rounded-xl border-2 transition-all text-left ${
                density === d.id
                  ? "border-[#10B981] bg-[#10B981]/10"
                  : `${borderColor} ${bgPanel} ${hoverBg}`
              }`}
            >
              <p className={`font-medium text-sm ${textPrimary}`}>{d.name}</p>
              <p className={`text-xs ${textMuted} mt-1`}>{d.desc}</p>
              {density === d.id && (
                <div className="mt-2 h-0.5 w-full bg-[#10B981] rounded" />
              )}
            </button>
          ))}
        </div>
      </div>

      {/* Message Corners */}
      <div className={`space-y-4 pt-4 border-t ${borderColor}`}>
        <h4 className={`font-medium ${textPrimary}`}>Message Corners</h4>
        <div className="grid grid-cols-2 gap-4">
          {[
            { id: "rounded", name: "Rounded", desc: "Soft, friendly bubbles" },
            { id: "crisp", name: "Crisp", desc: "Sharp, squared corners" },
          ].map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setCorners(c.id as "rounded" | "crisp")}
              className={`p-4 rounded-xl border-2 transition-all text-left ${
                corners === c.id
                  ? "border-[#10B981] bg-[#10B981]/10"
                  : `${borderColor} ${bgPanel} ${hoverBg}`
              }`}
            >
              <p className={`font-medium text-sm ${textPrimary}`}>{c.name}</p>
              <p className={`text-xs ${textMuted} mt-1`}>{c.desc}</p>
              {corners === c.id && (
                <div className="mt-2 h-0.5 w-full bg-[#10B981] rounded" />
              )}
            </button>
          ))}
        </div>
      </div>

      {/* Monospace Keys */}
      <div className={`space-y-4 pt-4 border-t ${borderColor}`}>
        <label className="flex items-center justify-between gap-4 cursor-pointer">
          <div>
            <p className={`font-medium text-sm ${textPrimary}`}>
              Monospace Keys
            </p>
            <p className={`text-xs ${textMuted}`}>
              Display public keys and Share IDs in JetBrains Mono
            </p>
          </div>
          <button
            type="button"
            onClick={() => setMonospaceKeys(!monospaceKeys)}
            className={`relative h-6 w-11 shrink-0 rounded-full transition-colors flex items-center p-1 ${
              monospaceKeys ? "bg-[#10B981]" : "bg-[#121824] border border-white/[0.08]"
            }`}
            role="switch"
            aria-checked={monospaceKeys}
          >
            <span
              className={`h-4 w-4 rounded-full bg-white transition-transform ${
                monospaceKeys ? "translate-x-5" : "translate-x-0"
              }`}
            />
          </button>
        </label>
      </div>
    </div>
  );

  const renderNotifications = () => (
    <div className="space-y-6 max-w-xl">
      <div className="space-y-4">
        <h4 className={`font-medium ${textPrimary}`}>Notifications</h4>
        <div className="space-y-3">
          {[
            {
              id: "enabled",
              label: "Push Notifications",
              desc: "Receive notifications for new messages",
              value: notificationsEnabled,
              onChange: setNotificationsEnabled,
            },
            {
              id: "sounds",
              label: "Notification Sounds",
              desc: "Play a sound when a message arrives",
              value: notificationSounds,
              onChange: setNotificationSounds,
            },
            {
              id: "previews",
              label: "Message Previews",
              desc: "Show message content in notifications",
              value: showPreviews,
              onChange: setShowPreviews,
            },
          ].map((item) => (
            <label
              key={item.id}
              className="flex items-center justify-between gap-4 cursor-pointer"
            >
              <div>
                <p className={`font-medium text-sm ${textPrimary}`}>
                  {item.label}
                </p>
                <p className={`text-xs ${textMuted}`}>{item.desc}</p>
              </div>
              <button
                type="button"
                onClick={() => item.onChange(!item.value)}
                className={`relative h-6 w-11 shrink-0 rounded-full transition-colors flex items-center p-1 ${
                  item.value ? "bg-[#10B981]" : "bg-[#121824] border border-white/[0.08]"
                }`}
                role="switch"
                aria-checked={item.value}
              >
                <span
                  className={`h-4 w-4 rounded-full bg-white transition-transform ${
                    item.value ? "translate-x-5" : "translate-x-0"
                  }`}
                />
              </button>
            </label>
          ))}
        </div>
      </div>

      <div className={`pt-4 border-t ${borderColor} space-y-2 text-xs ${textMuted}`}>
        <p>Notifications are processed locally on your device</p>
        <p>No message content leaves your device for push</p>
        <p>System notification settings may override these</p>
      </div>
    </div>
  );

  const renderPrivacy = () => (
    <div className="space-y-6 max-w-xl">
      <div className="space-y-4">
        <h4 className={`font-medium ${textPrimary}`}>Privacy & Security</h4>
        <div className="space-y-3">
          {[
            {
              id: "readReceipts",
              label: "Read Receipts",
              desc: "Let contacts see when you've read their messages",
              value: readReceipts,
              onChange: setReadReceipts,
            },
            {
              id: "typing",
              label: "Typing Indicators",
              desc: "Show when you're typing a message",
              value: typingIndicators,
              onChange: setTypingIndicators,
            },
            {
              id: "linkPreviews",
              label: "Link Previews",
              desc: "Automatically generate previews for shared links",
              value: linkPreviews,
              onChange: setLinkPreviews,
            },
            {
              id: "screenSecurity",
              label: "Screen Security",
              desc: "Prevent screenshots and screen recording",
              value: screenSecurity,
              onChange: setScreenSecurity,
            },
          ].map((item) => (
            <label
              key={item.id}
              className="flex items-center justify-between gap-4 cursor-pointer"
            >
              <div>
                <p className={`font-medium text-sm ${textPrimary}`}>
                  {item.label}
                </p>
                <p className={`text-xs ${textMuted}`}>{item.desc}</p>
              </div>
              <button
                type="button"
                onClick={() => item.onChange(!item.value)}
                className={`relative h-6 w-11 shrink-0 rounded-full transition-colors flex items-center p-1 ${
                  item.value ? "bg-[#10B981]" : "bg-[#121824] border border-white/[0.08]"
                }`}
                role="switch"
                aria-checked={item.value}
              >
                <span
                  className={`h-4 w-4 rounded-full bg-white transition-transform ${
                    item.value ? "translate-x-5" : "translate-x-0"
                  }`}
                />
              </button>
            </label>
          ))}
        </div>
      </div>

      <div className={`space-y-4 pt-4 border-t ${borderColor}`}>
        <h4 className={`font-medium ${textPrimary}`}>Network</h4>
        <div className="space-y-3">
          <div className="space-y-2">
            <label className={`block text-sm font-medium ${textPrimary}`}>
              Relay Server
            </label>
            <input
              type="url"
              value={relayUrlInput}
              onChange={(e) => setRelayUrlInput(e.target.value)}
              className={`w-full rounded-lg border ${borderColor} ${bgInput} px-3 py-2 font-mono text-xs ${textPrimary} placeholder:text-gray-500 outline-none focus:border-[#10B981]`}
              placeholder="wss://relay.example.com"
            />
            <p className={`text-xs ${textMuted}`}>
              WebSocket endpoint for E2EE message routing
            </p>
          </div>
          <button
            type="button"
            onClick={() => setRelayUrl(relayUrlInput)}
            className={`px-4 py-2 rounded-lg border ${borderColor} ${bgInput} ${textPrimary} text-sm font-medium ${hoverBg} transition-colors`}
          >
            Save Relay URL
          </button>
        </div>
      </div>

      <div className={`pt-4 border-t ${borderColor} space-y-2 text-xs ${textMuted}`}>
        <p>Read receipts and typing are E2EE</p>
        <p>Link previews are fetched locally when enabled</p>
        <p>Screen security uses OS-level protections</p>
      </div>
    </div>
  );

  const renderTerms = () => (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Link
          href="/legal/terms"
          className={`inline-flex items-center gap-1.5 text-xs font-medium ${accent} hover:underline`}
        >
          Open standalone page
          <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.6} />
        </Link>
      </div>
      <TermsContent />
    </div>
  );

  const renderLegal = () => (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-end gap-4">
        <Link
          href="/legal/privacy"
          className={`inline-flex items-center gap-1.5 text-xs font-medium ${accent} hover:underline`}
        >
          Standalone Privacy Policy
          <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.6} />
        </Link>
        <Link
          href="/legal/copyright"
          className={`inline-flex items-center gap-1.5 text-xs font-medium ${accent} hover:underline`}
        >
          Standalone Copyright Policy
          <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.6} />
        </Link>
      </div>
      <PrivacyContent />
      <CopyrightContent />
    </div>
  );

  if (!section) {
    const quickCtas: {
      id: SettingsSection;
      label: string;
      Icon: React.ComponentType<{ className?: string; strokeWidth?: string | number }>;
    }[] = [
      { id: "account", label: "Account", Icon: User },
      { id: "appearance", label: "Appearance", Icon: Palette },
      { id: "privacy", label: "Privacy", Icon: Shield },
      { id: "terms", label: "Legal & Terms", Icon: Scale },
    ];

    return (
      <div
        className={`flex h-full w-full flex-col items-center justify-between ${bgPrimary} px-6 py-10 overflow-y-auto custom-scrollbar`}
      >
        <div className="flex flex-1 flex-col items-center justify-center text-center max-w-md w-full">
          <div
            className={`mb-5 flex h-16 w-16 items-center justify-center rounded-2xl border ${borderColor} ${bgPanel}`}
          >
            <Settings className={`h-8 w-8 ${accent}`} strokeWidth={1.5} />
          </div>
          <h1 className={`text-2xl font-semibold tracking-tight ${textPrimary}`}>
            Settings
          </h1>
          <p className={`mt-2 text-sm ${textMuted}`}>
            Manage your profile, theme, privacy, and legal preferences.
          </p>

          <div className="mt-7 grid w-full grid-cols-2 gap-2.5 sm:grid-cols-4">
            {quickCtas.map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => onSelectSection?.(id)}
                className={`flex flex-col items-center justify-center gap-2 rounded-xl border px-3 py-3.5 text-xs font-medium transition-colors ${borderColor} ${bgPanel} ${textPrimary} ${hoverBg}`}
              >
                <Icon className={`h-4 w-4 ${accent}`} strokeWidth={1.6} />
                <span className="truncate">{label}</span>
              </button>
            ))}
          </div>
        </div>

        <footer className={`mt-8 flex flex-wrap items-center justify-center gap-1.5 text-xs ${textMuted}`}>
          <span>© 2026 UQZERA</span>
          <span>·</span>
          <Link href="/legal/terms" className="hover:underline">
            Terms
          </Link>
          <span>·</span>
          <Link href="/legal/privacy" className="hover:underline">
            Privacy Policy
          </Link>
          <span>·</span>
          <Link href="/legal/copyright" className="hover:underline">
            Copyright
          </Link>
        </footer>
      </div>
    );
  }

  const sectionTitles: Record<SettingsSection, string> = {
    "linked-devices": "Linked Devices",
    account: "Account",
    appearance: "Appearance",
    notifications: "Notifications",
    privacy: "Privacy",
    terms: "Terms & Conditions",
    legal: "Privacy Policy & Copyright",
  };

  return (
    <div
      className={`flex h-full w-full flex-col ${bgPrimary} p-5 md:p-10 overflow-y-auto custom-scrollbar`}
    >
      <div
        className={`flex items-center justify-between mb-6 pb-5 border-b ${borderColor}`}
      >
        <div className="flex items-center gap-3">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to settings list"
              className={`grid h-9 w-9 place-items-center rounded-xl border md:hidden ${borderColor} ${bgPanel} ${hoverBg} ${textSecondary} transition`}
            >
              <ArrowLeft className="h-4 w-4" strokeWidth={1.75} />
            </button>
          )}
          <div>
            <h1 className={`text-xl font-semibold ${textPrimary}`}>
              {sectionTitles[section]}
            </h1>
            <p className={`text-xs ${textSecondary} mt-1`}>
              Configure your secure workspace parameters.
            </p>
          </div>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className={`grid h-10 w-10 place-items-center rounded-xl border ${borderColor} ${bgPanel} ${hoverBg} ${textSecondary} transition`}
          >
            <X className="h-5 w-5" strokeWidth={2} />
          </button>
        )}
      </div>

      <div className="max-w-3xl mx-auto w-full">
        {section === "linked-devices" && renderLinkedDevices()}
        {section === "account" && renderAccount()}
        {section === "appearance" && renderAppearance()}
        {section === "notifications" && renderNotifications()}
        {section === "privacy" && renderPrivacy()}
        {section === "terms" && renderTerms()}
        {section === "legal" && renderLegal()}
      </div>
    </div>
  );
}

export default SettingsView;
