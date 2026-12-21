"use client";

import { DeleteForMeIcon as IconTrash } from "../icons/outline/DeleteForMeIcon";
import { KeyIcon as IconKey } from "../icons/outline/KeyIcon";
import IconRefresh from "../icons/IconRefresh";
import { ProfilePhotoIcon as IconUser } from "../icons/outline/ProfilePhotoIcon";
import { PrivacySettingsIcon as IconShield } from "../icons/outline/PrivacySettingsIcon";
import { useSettingsStore } from "../../store/useSettingsStore";

const ACCOUNT_ACTIONS = [
  {
    id: "delete-account",
    label: "Delete Account",
    description: "Permanently erase your identity, keys, and all stored data.",
    icon: IconTrash,
    variant: "danger" as const,
    disabled: true,
  },
  {
    id: "change-pin",
    label: "Change PIN",
    description: "Update your local vault unlock PIN.",
    icon: IconKey,
    variant: "default" as const,
    disabled: true,
  },
  {
    id: "renew-key",
    label: "Renew Key",
    description: "Rotate your identity signing key pair.",
    icon: IconRefresh,
    variant: "default" as const,
    disabled: true,
  },
  {
    id: "passkeys",
    label: "Passkeys",
    description: "Manage hardware-bound passkeys for vault unlock.",
    icon: IconShield,
    variant: "default" as const,
    disabled: true,
  },
  {
    id: "passwords",
    label: "Passwords",
    description: "Manage saved credentials and autofill settings.",
    icon: IconUser,
    variant: "default" as const,
    disabled: true,
  },
] as const;

export default function AccountSettings({
  showToast,
}: {
  showToast: (_toast: { id: string; message: string; type?: "success" | "info" | "warning" }) => void;
}) {
  const theme = useSettingsStore((s) => s.theme);
  const isLight = theme === "light";

  const handleAction = (id: string) => {
    showToast({
      id: crypto.randomUUID(),
      message: `${id.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())} ships later`,
      type: "info",
    });
  };

  return (
    <div className="flex flex-col gap-3">
      {ACCOUNT_ACTIONS.map(({ id, label, description, icon: Icon, variant, disabled }) => (
        <div
          key={id}
          className={`rounded-2xl border p-4 ${
            isLight
              ? "border-[#E5E7EB] bg-[#F8F9FB]"
              : "border-white/[0.08] bg-[#121824]"
          }`}
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-start gap-3">
              <div
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                  variant === "danger"
                    ? "bg-red-500/10 text-red-400"
                    : isLight
                      ? "bg-[#0F766E]/10 text-[#0F766E]"
                      : "bg-[#10B981]/10 text-[#10B981]"
                }`}
              >
                <Icon size={16} />
              </div>
              <div className="min-w-0">
                <p
                  className={`text-sm font-medium ${
                    variant === "danger"
                      ? "text-red-400"
                      : isLight
                        ? "text-[#111827]"
                        : "text-gray-100"
                  }`}
                >
                  {label}
                </p>
                <p
                  className={`mt-0.5 text-xs ${
                    isLight ? "text-[#6B7280]" : "text-gray-400"
                  }`}
                >
                  {description}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => handleAction(id)}
              disabled={disabled}
              title={disabled ? "Ships later" : undefined}
              className={`self-start shrink-0 rounded-xl border px-3 py-1.5 text-xs font-medium transition sm:self-auto ${
                variant === "danger"
                  ? "border-red-500/35 bg-red-500/10 text-red-400 hover:bg-red-500/20"
                  : isLight
                    ? "border-[#E5E7EB] bg-white text-[#4B5563] hover:bg-gray-100"
                    : "border-white/[0.08] bg-[#0A0D14] text-gray-300 hover:bg-white/[0.05] hover:text-gray-100"
              } disabled:cursor-not-allowed disabled:opacity-40`}
            >
              {label}
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
