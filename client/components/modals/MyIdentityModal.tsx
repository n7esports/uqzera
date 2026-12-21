"use client";

import { useState, useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import { useVaultStore } from "../../store/useVaultStore";
import { useSettingsStore } from "../../store/useSettingsStore";
import { encodeBytes } from "../../lib/protocol";
import IconCopy from "../icons/IconCopy";
import BoxQRCode from "../icons/BoxQRCode";

export function MyIdentityModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const theme = useSettingsStore((s) => s.theme);
  const identity = useVaultStore((s) => s.identity);
  const profile = useVaultStore((s) => s.profile);
  const setProfile = useVaultStore((s) => s.setProfile);
  const lockVault = useVaultStore((s) => s.lockVault);

  const isLight = theme === "light";
  const modalBg = isLight ? "bg-white" : "bg-[#121824]";
  const surfaceBg = isLight ? "bg-[#F8F9FB]" : "bg-[#0A0D14]";
  const borderCol = isLight ? "border-[#E5E7EB]" : "border-white/[0.08]";
  const textPrimary = isLight ? "text-[#111827]" : "text-gray-100";
  const textSecondary = isLight ? "text-[#4B5563]" : "text-gray-300";
  const textMuted = isLight ? "text-[#6B7280]" : "text-gray-400";
  const accent = isLight ? "text-[#0F766E]" : "text-[#10B981]";
  const accentSolid = isLight
    ? "bg-[#0F766E] text-white hover:bg-[#0D6560]"
    : "bg-[#10B981] text-[#080C14] hover:bg-[#059669]";
  const focusBorder = isLight ? "focus:border-[#0F766E]" : "focus:border-[#10B981]";
  const hoverBg = isLight ? "hover:bg-slate-100" : "hover:bg-white/5";

  const publicKey = useMemo(() => {
    if (!identity) return "";
    return encodeBytes(identity.encryptionPublicKey);
  }, [identity]);
  const publicID = identity
    ? `uqz1.${[...identity.encryptionPublicKey, ...identity.signingPublicKey]
        .map((byte) => byte.toString(16).padStart(2, "0"))
        .join("")}`
    : "";

  // QR payload rotates on a 5-minute timer so the canvas re-renders with a
  // fresh timestamp. shortcut: visible QR doesn't change, only the embedded ts.
  const [name, setName] = useState("");
  const [bio, setBio] = useState("");
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setName(profile?.name ?? "");
      setBio(profile?.bio ?? "");
    }
  }, [open, profile]);

  const handleCopy = async () => {
    if (!publicKey) return;
    try {
      await navigator.clipboard.writeText(publicID);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
      setError(null);
    } catch (copyError) {
      setError(copyError instanceof Error ? copyError.message : "Could not copy the ID.");
    }
  };

  const handleSaveProfile = async () => {
    setError(null);
    try {
      await setProfile({ name, bio });
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Could not save your profile.");
    }
  };

  const handleSignOut = () => {
    lockVault();
    router.replace("/lock");
  };

  const deviceInfo = useMemo(() => {
    if (typeof navigator === "undefined") return "Unavailable";
    return navigator.userAgent;
  }, []);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="my-identity-title"
        className={`w-full max-w-sm ${modalBg} border ${borderCol} rounded-2xl p-6 max-h-[90vh] overflow-y-auto custom-scrollbar`}
      >
        <div className={`mb-4 pb-3 border-b ${borderCol}`}>
          <div className="flex items-center justify-between">
            <h2 id="my-identity-title" className={`text-lg font-semibold ${textPrimary}`}>
              Identity
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className={`rounded-lg p-1.5 ${textMuted} transition ${hoverBg} ${isLight ? "hover:text-[#111827]" : "hover:text-gray-100"}`}
            >
              <X className="h-5 w-5" strokeWidth={2} />
            </button>
          </div>
          <p className={`mt-1 text-[11px] font-mono tracking-wider ${textMuted} uppercase`}>
            E2EE Identity • Local Vault
          </p>
        </div>

        <div className="flex flex-col gap-4">
          {/* Device info */}
          <div>
            <p className={`mb-1 text-xs font-medium ${textMuted}`}>Device</p>
            <p className={`text-xs ${textSecondary} break-all`}>{deviceInfo}</p>
          </div>

          {/* Public key with copy */}
          {publicKey && (
            <div>
              <p className={`mb-1 text-[11px] font-medium uppercase tracking-wide ${textMuted}`}>
                Share ID • X25519
              </p>
              <div className={`flex items-center gap-2 rounded-xl border ${borderCol} ${surfaceBg} px-3 py-2`}>
                <code className={`flex-1 truncate font-mono text-xs ${textPrimary} break-all`}>
                  {publicID}
                </code>
                <button
                  type="button"
                  onClick={handleCopy}
                  className={`rounded-lg p-1.5 ${accent} transition ${hoverBg}`}
                  title="Copy share ID"
                  aria-label="Copy share ID"
                >
                  <IconCopy size={16} />
                </button>
              </div>
              <div className="mt-3 flex justify-center">
                <div className={`rounded-xl border ${borderCol} ${isLight ? "bg-white" : "bg-[#080C14]"} p-3`}>
                  <BoxQRCode payload={publicID} size={160} />
                </div>
              </div>
              {copied && (
                <p className={`mt-1 text-xs ${accent}`}>Copied to clipboard.</p>
              )}
            </div>
          )}

          {/* Key fingerprint */}
          {publicKey && (
            <div>
              <p className={`mb-1 text-[11px] font-medium uppercase tracking-wide ${textMuted}`}>
                Key Fingerprint • X25519
              </p>
              <div className={`rounded-xl border ${borderCol} ${surfaceBg} px-3 py-2`}>
                <code className={`font-mono text-xs ${textPrimary} break-all`}>
                  {publicKey.slice(0, 32).match(/.{1,8}/g)?.join(" ") || publicKey.slice(0, 32)}
                </code>
              </div>
            </div>
          )}

          {/* Profile */}
          <div>
            <label className={`mb-1 block text-xs font-medium ${textMuted}`}>Name</label>
            <input
              value={name}
              maxLength={40}
              onChange={(e) => setName(e.target.value)}
              className={`w-full rounded-xl border ${borderCol} ${surfaceBg} px-3 py-2 text-sm ${textPrimary} outline-none ${focusBorder}`}
            />
            <label className={`mb-1 mt-3 block text-xs font-medium ${textMuted}`}>Bio</label>
            <textarea
              value={bio}
              maxLength={160}
              rows={3}
              onChange={(e) => setBio(e.target.value)}
              className={`w-full rounded-xl border ${borderCol} ${surfaceBg} px-3 py-2 text-sm ${textPrimary} outline-none ${focusBorder} resize-none`}
            />
            <button
              type="button"
              onClick={() => void handleSaveProfile()}
              className={`mt-2 w-full rounded-xl px-4 py-2 text-xs font-semibold transition-colors ${accentSolid}`}
            >
              Save profile
            </button>
          </div>

          {/* Key rotation is not available in the DEK-backed vault flow. */}
          <div className="flex flex-col gap-2">
            <button
              type="button"
              disabled
              className={`rounded-xl border ${borderCol} ${surfaceBg} px-4 py-2.5 text-xs font-medium ${textMuted} opacity-50 cursor-not-allowed`}
            >
              Change Key (unavailable)
            </button>
            {error && <p className="text-xs text-red-400">{error}</p>}
          </div>

          {/* Sign Out */}
          <button
            type="button"
            onClick={handleSignOut}
            className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs font-medium text-red-400 transition hover:bg-red-500/20"
          >
            Sign Out
          </button>
        </div>
      </div>
    </div>
  );
}
