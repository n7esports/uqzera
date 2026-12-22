"use client";

import React from "react";
import Link from "next/link";
import {
  ArrowLeft,
  HardDrive,
  Palette,
  QrCode,
  Scale,
  Settings,
  Shield,
  User,
  X,
} from "lucide-react";
import {
  CopyrightContent,
  PrivacyContent,
  TermsContent,
} from "./legal/LegalContent";
import AccountSettings from "./settings/AccountSettings";
import Privacy from "./settings/Privacy";
import Appearance from "./settings/Appearance";
import Notifications from "./settings/Notifications";
import StorageBackupSettings from "./settings/StorageBackupSettings";
import LinkedDevices from "./settings/LinkedDevices";
import NetworkRelay from "./settings/NetworkRelay";
import ChatsSettings from "./settings/ChatsSettings";
import { useChatStore } from "../store/useChatStore";

export type SettingsSection =
  | "linked-devices"
  | "account"
  | "appearance"
  | "storage"
  | "notifications"
  | "privacy"
  | "network"
  | "chat-input"
  | "terms"
  | "legal";

export function SettingsView({
  section,
  onSelectSection,
  onClose,
  onBack,
}: {
  section: SettingsSection | null;
  onSelectSection?: (_section: SettingsSection) => void;
  onClose?: () => void;
  onBack?: () => void;
}) {
  const devices = useChatStore((s) => s.devices);
  const removeDevice = useChatStore((s) => s.removeDevice);
  const showToast = useChatStore((s) => s.showToast);

  // Default state when no section is selected
  if (!section) {
    const quickCtas: {
      id: SettingsSection;
      testId: string;
      label: string;
      Icon: React.ComponentType<{ className?: string; strokeWidth?: string | number }>;
    }[] = [
      { id: "account", testId: "settings-cta-account", label: "Account", Icon: User },
      { id: "appearance", testId: "settings-cta-appearance", label: "Appearance", Icon: Palette },
      { id: "privacy", testId: "settings-cta-privacy", label: "Privacy", Icon: Shield },
      { id: "storage", testId: "settings-cta-storage", label: "Storage", Icon: HardDrive },
      { id: "terms", testId: "settings-cta-legal", label: "Legal & Terms", Icon: Scale },
    ];

    return (
      <div className="flex h-full w-full flex-col items-center justify-between overflow-y-auto bg-[var(--canvas)] px-6 py-10 custom-scrollbar">
        <div className="flex w-full justify-end">
          <button
            type="button"
            data-testid="settings-view-qr-shortcut"
            aria-label="My QR code"
            title="My QR code"
            onClick={() => onSelectSection?.("account")}
            className="inline-flex h-10 w-10 min-h-[40px] min-w-[40px] items-center justify-center rounded-full border-0 bg-transparent text-[var(--accent)] transition-[background-color,transform] duration-150 hover:bg-[var(--hover)] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/60"
          >
            <QrCode className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>

        <div className="flex flex-1 flex-col items-center justify-center text-center max-w-lg w-full">
          <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-card)]">
            <Settings className="h-6 w-6 text-[var(--accent)]" strokeWidth={1.75} aria-hidden="true" />
          </div>
          <h2 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            Settings
          </h2>
          <p className="mt-2 text-sm text-[var(--text-secondary)]">
            Manage your profile, theme, privacy, storage, and legal preferences.
          </p>

          <div className="mt-7 grid w-full grid-cols-2 gap-2.5 sm:grid-cols-5">
            {quickCtas.map(({ id, testId, label, Icon }) => (
              <button
                key={id}
                type="button"
                data-testid={testId}
                onClick={() => onSelectSection?.(id)}
                className="flex flex-col items-center justify-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-3.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--hover)]"
              >
                <Icon className="h-4 w-4 text-[var(--accent)]" strokeWidth={1.75} />
                <span className="truncate">{label}</span>
              </button>
            ))}
          </div>
        </div>

        <footer className="mt-8 flex flex-wrap items-center justify-center gap-1.5 text-xs text-[var(--text-secondary)]">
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

  const sectionTitles: Record<SettingsSection, { title: string; subtitle: string }> = {
    "linked-devices": {
      title: "Linked Devices",
      subtitle: "Manage devices associated with your local identity.",
    },
    account: {
      title: "Account",
      subtitle: "Profile photo, display name, Emerald QR & Identity Card.",
    },
    appearance: {
      title: "Appearance",
      subtitle: "Theme mode, custom chat doodle wallpapers, texture & workspace controls.",
    },
    storage: {
      title: "Storage & Backup",
      subtitle: "Local storage usage, portable .uqz.json backup, auto-purge & relay diagnostics.",
    },
    notifications: {
      title: "Notifications & Advanced",
      subtitle: "Message alerts, preview privacy, motion, shortcuts & Crypto Inspector.",
    },
    privacy: {
      title: "Privacy & Lock",
      subtitle: "App Lock PIN, Privacy Curtain, Quick-Hide, Stealth Tab Disguise, TTL & EXIF stripping.",
    },
    network: {
      title: "Network & Relay",
      subtitle: "Custom blind relay endpoint, PoP identity fingerprint, RTT sparkline & receipt diagnostics.",
    },
    "chat-input": {
      title: "Chat & Input",
      subtitle: "Send key behavior, safe inline Markdown, spellcheck, link confirmation & verified badges.",
    },
    terms: {
      title: "Terms & Conditions",
      subtitle: "Service rules and acceptable usage agreement.",
    },
    legal: {
      title: "Privacy Policy & Copyright",
      subtitle: "Zero-storage blind relay policy and © 2026 UQZERA.",
    },
  };

  const meta = sectionTitles[section];

  return (
    <div
      key={section}
      className="flex h-full w-full flex-col overflow-y-auto bg-[var(--canvas)] p-5 md:p-10 custom-scrollbar uqz-panel-slide-in"
    >
      <div className="mb-6 flex items-center justify-between gap-3 border-b border-[var(--border)] pb-5">
        <div className="flex min-w-0 items-center gap-2.5">
          {onBack && (
            <button
              type="button"
              data-testid="settings-back"
              onClick={onBack}
              aria-label="Back to settings list"
              className="inline-flex h-10 w-10 min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-full border-0 bg-transparent text-[var(--text-secondary)] transition-[background-color,color,transform] duration-150 hover:bg-[var(--hover)] hover:text-[var(--text-primary)] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/60"
            >
              <ArrowLeft className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
            </button>
          )}
          <div className="min-w-0">
            <h1 className="text-lg sm:text-xl font-semibold leading-snug text-[var(--text-primary)]">
              {meta.title}
            </h1>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
              {meta.subtitle}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {section !== "account" && onSelectSection && !onBack && (
            <button
              type="button"
              data-testid="settings-header-qr"
              onClick={() => onSelectSection("account")}
              aria-label="My QR code"
              title="My QR code"
              className="inline-flex h-10 w-10 min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-full border-0 bg-transparent text-[var(--accent)] transition-[background-color,transform] duration-150 hover:bg-[var(--hover)] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/60"
            >
              <QrCode className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
            </button>
          )}
          {onClose && !onBack && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close settings"
              className="inline-flex h-10 w-10 min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-full border-0 bg-transparent text-[var(--text-secondary)] transition-[background-color,color,transform] duration-150 hover:bg-[var(--hover)] hover:text-[var(--text-primary)] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/60"
            >
              <X className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      <div data-testid={`settings-panel-${section}`} className="mx-auto w-full max-w-3xl">
        {section === "linked-devices" && (
          <LinkedDevices
            devices={devices}
            removeDevice={removeDevice}
            showToast={showToast}
          />
        )}
        {section === "account" && <AccountSettings showToast={showToast} />}
        {section === "appearance" && <Appearance />}
        {section === "storage" && <StorageBackupSettings />}
        {section === "notifications" && <Notifications />}
        {section === "privacy" && <Privacy />}
        {section === "network" && <NetworkRelay />}
        {section === "chat-input" && <ChatsSettings />}
        {section === "terms" && (
          <div className="space-y-4">
            <TermsContent />
            <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-secondary)]">
              <Link href="/legal/terms" className="text-[var(--accent)] hover:underline">
                Open standalone Terms page →
              </Link>
            </div>
          </div>
        )}
        {section === "legal" && (
          <div className="space-y-6">
            <PrivacyContent />
            <CopyrightContent />
            <div className="flex flex-wrap items-center gap-4 text-xs text-[var(--text-secondary)]">
              <Link href="/legal/privacy" className="text-[var(--accent)] hover:underline">
                Open Privacy Policy →
              </Link>
              <Link href="/legal/copyright" className="text-[var(--accent)] hover:underline">
                Open Copyright Policy →
              </Link>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default SettingsView;
