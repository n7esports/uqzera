"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { KeyIcon as IconKey } from "./outline/KeyIcon";

export default function BoxQRCode({ payload, size = 256 }: { payload: string; size?: number }) {
  const [svgString, setSvgString] = useState<string | null>(null);

  useEffect(() => {
    if (!payload) return;
    QRCode.toString(payload, { type: "svg", width: size, margin: 1, errorCorrectionLevel: 'H', color: { dark: '#0A0D14', light: '#FFFFFF' } }, (err, string) => {
      if (!err && string) {
        setSvgString(string);
      }
    });
  }, [payload, size]);

  if (!payload) return null;

  return (
    <div className="relative flex overflow-hidden rounded-2xl border border-[var(--border)] bg-white p-2" style={{ width: size, height: size, maxWidth: "100%", maxHeight: "100%" }}>
      {svgString ? (
        <div
          className="w-full h-full flex items-center justify-center [&>svg]:w-full [&>svg]:h-full"
          dangerouslySetInnerHTML={{ __html: svgString }}
        />
      ) : (
        <div className="w-full h-full flex items-center justify-center text-xs text-[var(--text-muted)]">Generating QR...</div>
      )}
      <div className="pointer-events-none absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)] p-2">
        <IconKey size={Math.round(size * 0.16)} className="text-[var(--accent)]" />
      </div>
    </div>
  );
}
