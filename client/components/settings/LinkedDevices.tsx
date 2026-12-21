"use client";

import { useMemo } from "react";
import BoxQRCode from "../icons/BoxQRCode";
import IconCopy from "../icons/IconCopy";
import IconPhone from "../icons/IconPhone";
import type { DeviceSession } from "../../types";
import { useSettingsStore } from "../../store/useSettingsStore";

function generatePairingCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no I/O/0/1
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return Array.from(bytes).map((b) => chars[b % chars.length]).join("");
}

export default function LinkedDevices({
  devices,
  removeDevice,
  showToast,
}: {
  devices: DeviceSession[];
  removeDevice: (_id: string) => void;
  showToast: (_toast: { id: string; message: string; type?: "success" | "info" | "warning" }) => void;
}) {
  const theme = useSettingsStore((s) => s.theme);
  const isLight = theme === "light";
  const pairingCode = useMemo(() => generatePairingCode(), []);

  const copyCode = () => {
    navigator.clipboard.writeText(pairingCode).catch(() => {});
    showToast({ id: crypto.randomUUID(), message: "Pairing code copied", type: "success" });
  };

  const cardBg = isLight
    ? "border-[#E5E7EB] bg-[#F8F9FB]"
    : "border-white/[0.08] bg-[#121824]";
  const innerBg = isLight
    ? "border-[#E5E7EB] bg-white"
    : "border-white/[0.08] bg-[#0A0D14]";
  const textPrimary = isLight ? "text-[#111827]" : "text-gray-100";
  const textMuted = isLight ? "text-[#6B7280]" : "text-gray-400";
  const accentText = isLight ? "text-[#0F766E]" : "text-[#10B981]";

  return (
    <div className="flex flex-col gap-5">
      {/* Link new device */}
      <div className={`rounded-2xl border p-4 sm:p-5 ${cardBg}`}>
        <div className="flex items-center gap-2">
          <IconPhone size={16} className={accentText} />
          <h2 className={`text-sm font-semibold ${textPrimary}`}>Link a new device</h2>
        </div>
        <p className={`mt-1 text-xs ${textMuted}`}>
          Scan the QR code with UQZERA on your phone, or enter the pairing code below.
        </p>
        <div
          className={`mt-4 flex flex-col items-center gap-3 rounded-xl border p-4 ${
            isLight
              ? "border-[#0F766E]/25 bg-white"
              : "border-[#10B981]/20 bg-[#0A0D14]"
          }`}
        >
          <div className="rounded-xl border border-white/[0.08] bg-[#080C14] p-3.5 sm:p-4">
            <BoxQRCode payload={pairingCode} size={168} />
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`font-mono text-base tracking-[0.2em] sm:text-lg sm:tracking-[0.3em] ${accentText}`}
            >
              {pairingCode.slice(0, 3)}-{pairingCode.slice(3)}
            </span>
            <button
              type="button"
              onClick={copyCode}
              className={`rounded-lg border p-1.5 transition ${
                isLight
                  ? "border-[#E5E7EB] text-[#4B5563] hover:text-[#0F766E]"
                  : "border-white/[0.08] text-gray-300 hover:text-[#10B981]"
              }`}
              aria-label="Copy pairing code"
            >
              <IconCopy size={14} />
            </button>
          </div>
          <p className={`font-mono text-[10px] ${textMuted}`}>
            Code expires after 10 minutes.
          </p>
        </div>
      </div>

      {/* Active sessions */}
      <div className={`rounded-2xl border p-4 sm:p-5 ${cardBg}`}>
        <h2 className={`text-sm font-semibold ${textPrimary}`}>Active sessions</h2>
        <p className={`mt-1 text-xs ${textMuted}`}>Sessions tied to your identity keys.</p>
        <div className="mt-3 flex flex-col gap-2">
          {devices.length === 0 && (
            <p className={`text-xs ${textMuted}`}>No active sessions.</p>
          )}
          {devices.map((d) => (
            <div
              key={d.id}
              className={`flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5 ${innerBg}`}
            >
              <div className="flex min-w-0 items-center gap-3">
                <span
                  className={`h-2 w-2 shrink-0 rounded-full ${
                    d.isCurrent ? "bg-[#10B981]" : "bg-gray-600"
                  }`}
                />
                <div className="min-w-0">
                  <p className={`truncate text-sm ${textPrimary}`}>{d.name}</p>
                  <p className={`truncate font-mono text-[10px] ${textMuted}`}>
                    {d.platform} · {d.lastSeen}
                  </p>
                </div>
              </div>
              {!d.isCurrent && (
                <button
                  type="button"
                  onClick={() => {
                    removeDevice(d.id);
                    showToast({
                      id: crypto.randomUUID(),
                      message: `Revoked ${d.name}`,
                      type: "warning",
                    });
                  }}
                  className={`shrink-0 rounded-lg border px-2.5 py-1 text-[10px] font-medium transition ${
                    isLight
                      ? "border-[#E5E7EB] text-[#4B5563] hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-500"
                      : "border-white/[0.08] text-gray-300 hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-400"
                  }`}
                >
                  Revoke
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
