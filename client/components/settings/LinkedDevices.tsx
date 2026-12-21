"use client";

import { useMemo } from "react";
import BoxQRCode from "../icons/BoxQRCode";
import IconCopy from "../icons/IconCopy";
import IconPhone from "../icons/IconPhone";
import type { DeviceSession } from "../../types";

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
  const pairingCode = useMemo(() => generatePairingCode(), []);

  const copyCode = () => {
    navigator.clipboard.writeText(pairingCode).catch(() => {});
    showToast({ id: crypto.randomUUID(), message: "Pairing code copied", type: "success" });
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Link new device */}
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5">
        <div className="flex items-center gap-2">
          <IconPhone size={16} className="text-[var(--accent)]" />
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">Link a new device</h2>
        </div>
        <p className="mt-1 text-xs text-[var(--text-muted)]">
          Scan the QR code with UQZERA on your phone, or enter the pairing code below.
        </p>
        <div className="mt-4 flex flex-col items-center gap-3 rounded-xl border border-[var(--accent)]/25 bg-[var(--canvas)] p-4">
          <BoxQRCode payload={pairingCode} size={168} />
          <div className="flex items-center gap-2">
            <span className="font-mono text-base tracking-[0.2em] text-[var(--accent)] sm:text-lg sm:tracking-[0.3em]">
              {pairingCode.slice(0, 3)}-{pairingCode.slice(3)}
            </span>
            <button
              type="button"
              onClick={copyCode}
              className="rounded-lg border border-[var(--border)] p-1.5 text-[var(--text-secondary)] transition hover:text-[var(--accent)]"
              aria-label="Copy pairing code"
            >
              <IconCopy size={14} />
            </button>
          </div>
          <p className="font-mono text-[10px] text-[var(--text-muted)]">
            Code expires after 10 minutes.
          </p>
        </div>
      </div>

      {/* Active sessions */}
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5">
        <h2 className="text-sm font-semibold text-[var(--text-primary)]">Active sessions</h2>
        <p className="mt-1 text-xs text-[var(--text-muted)]">Sessions tied to your identity keys.</p>
        <div className="mt-3 flex flex-col gap-2">
          {devices.length === 0 && (
            <p className="text-xs text-[var(--text-muted)]">No active sessions.</p>
          )}
          {devices.map((d) => (
            <div
              key={d.id}
              className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--canvas)] px-3 py-2.5"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span
                  className={`h-2 w-2 shrink-0 rounded-full ${
                    d.isCurrent ? "bg-[var(--accent)]" : "bg-[var(--text-disabled)]"
                  }`}
                />
                <div className="min-w-0">
                  <p className="truncate text-sm text-[var(--text-primary)]">{d.name}</p>
                  <p className="truncate font-mono text-[10px] text-[var(--text-muted)]">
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
                  className="shrink-0 rounded-lg border border-[var(--border)] px-2.5 py-1 text-[10px] font-medium text-[var(--text-secondary)] transition hover:border-[var(--danger)]/40 hover:bg-[var(--danger-bg)] hover:text-[var(--danger)]"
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
