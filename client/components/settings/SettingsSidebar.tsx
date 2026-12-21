"use client";

import { MultiDeviceIcon as IconWifi } from "../icons/outline/MultiDeviceIcon";
import { ProfilePhotoIcon as IconUser } from "../icons/outline/ProfilePhotoIcon";
import { ReadReceiptsToggleIcon as IconEye } from "../icons/outline/ReadReceiptsToggleIcon";
import { NotificationsIcon as IconBell } from "../icons/outline/NotificationsIcon";
import { PrivacySettingsIcon as IconShield } from "../icons/outline/PrivacySettingsIcon";
import { useSettingsStore } from "../../store/useSettingsStore";

const SECTIONS = [
  { id: "linked-devices", label: "Linked Devices", Icon: IconWifi },
  { id: "account", label: "Account", Icon: IconUser },
  { id: "appearance", label: "Appearance", Icon: IconEye },
  { id: "notifications", label: "Notifications", Icon: IconBell },
  { id: "privacy", label: "Privacy", Icon: IconShield },
] as const;

type SectionId = (typeof SECTIONS)[number]["id"];

export function SettingsSidebar({
  active,
  onSelect,
}: {
  active: SectionId;
  onSelect: (_id: SectionId) => void;
}) {
  const theme = useSettingsStore((s) => s.theme);
  const isLight = theme === "light";

  return (
    <aside
      className={`flex w-full shrink-0 flex-col border-b md:h-full md:w-60 md:border-b-0 md:border-r ${
        isLight
          ? "border-[#E5E7EB] bg-[#F8F9FB]"
          : "border-white/[0.08] bg-[#080C14]"
      }`}
    >
      {/* Header */}
      <div className="flex items-center gap-3 px-4 py-3 md:py-4">
        <div
          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
            isLight ? "bg-[#0F766E]" : "bg-[#10B981]"
          }`}
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke={isLight ? "#FFFFFF" : "#080C14"}
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
          </svg>
        </div>
        <span
          className={`text-sm font-semibold ${
            isLight ? "text-[#111827]" : "text-gray-100"
          }`}
        >
          Settings
        </span>
      </div>

      <div
        className={`mx-4 hidden border-t md:block ${
          isLight ? "border-[#E5E7EB]" : "border-white/[0.08]"
        }`}
      />

      {/* Nav list */}
      <nav
        aria-label="Settings sections"
        className="custom-scrollbar flex flex-row gap-1 overflow-x-auto px-2 pb-2 md:mt-2 md:flex-col md:pb-0"
      >
        {SECTIONS.map(({ id, label, Icon }) => {
          const isActive = active === id;
          return (
            <button
              key={id}
              type="button"
              aria-current={isActive ? "page" : undefined}
              onClick={() => onSelect(id)}
              className={`flex shrink-0 items-center gap-2 rounded-xl border px-3 py-2 text-left text-xs transition md:gap-2.5 md:text-sm ${
                isActive
                  ? isLight
                    ? "border-[#0F766E]/25 bg-[#0F766E]/10 text-[#0F766E]"
                    : "border-[#10B981]/25 bg-[#10B981]/15 text-[#10B981]"
                  : isLight
                    ? "border-transparent text-[#4B5563] hover:bg-gray-200/60 hover:text-[#111827]"
                    : "border-transparent text-gray-400 hover:bg-white/[0.05] hover:text-gray-100"
              }`}
            >
              <Icon size={16} />
              <span className="whitespace-nowrap font-medium">{label}</span>
            </button>
          );
        })}
      </nav>
    </aside>
  );
}
