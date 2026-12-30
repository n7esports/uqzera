"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  computeDerivedIdentityPreview,
  confirmAccountRecoveryKit,
  createCryptographicAccount,
  evaluatePassphraseStrength,
  isVaultSessionActive,
  isWebAuthnPrfSupported,
  loadLocalVaultAccount,
  restoreVaultFromRecoveryKit,
  unlockCryptographicAccountWithPasskey,
  unlockCryptographicAccountWithPassphrase,
  validateCrockfordCodeLive,
  type LocalVaultAccountManifest,
  type VaultAccessFactor,
} from "../../lib/vaultAuth";
import type { IdentityKeys } from "../../lib/crypto";
import type { PreparedRecoveryKit } from "../../lib/vault";
import { useVaultStore } from "../../store/useVaultStore";
import { useProfileStore } from "../../store/useProfileStore";

type AuthScreenMode = "create" | "unlock" | "restore";

function ShieldKeySvg({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M12 3l7 3v6c0 4.5-3 7.8-7 9-4-1.2-7-4.5-7-9V6l7-3z" />
      <circle cx="12" cy="11" r="2" />
      <path d="M12 13v3" />
    </svg>
  );
}

function PasskeySvg({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <circle cx="9" cy="9" r="3.5" />
      <path d="M3.5 19.5c.8-3 3.2-4.5 5.5-4.5s4.7 1.5 5.5 4.5" />
      <circle cx="18" cy="10" r="2" />
      <path d="M18 12v5m0-2h2" />
    </svg>
  );
}

function DownloadSvg({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M12 4v11" />
      <path d="M8 11l4 4 4-4" />
      <path d="M4 19h16" />
    </svg>
  );
}

function UploadSvg({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M12 16V5" />
      <path d="M8 9l4-4 4 4" />
      <path d="M4 19h16" />
    </svg>
  );
}

export function VaultAuthGate({
  standalone = false,
  initialMode,
  children,
}: {
  standalone?: boolean;
  initialMode?: AuthScreenMode;
  children?: React.ReactNode;
}) {
  const router = useRouter();
  const vaultReady = useVaultStore((s) => s.isReady);

  const [checking, setChecking] = useState(!standalone && !initialMode);
  const [gateVisible, setGateVisible] = useState(Boolean(standalone || initialMode));
  const [manifest, setManifest] = useState<LocalVaultAccountManifest | null>(null);
  const [mode, setMode] = useState<AuthScreenMode>(initialMode ?? "create");

  // Create wizard state (Steps 1, 2, 3)
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [alias, setAlias] = useState("");
  const [previewSeed] = useState(() => {
    if (typeof crypto === "undefined") return "00000000";
    const buf = crypto.getRandomValues(new Uint8Array(8));
    return Array.from(buf, (b) => b.toString(16).padStart(2, "0")).join("");
  });
  const [identityPreview, setIdentityPreview] = useState("uqz1.--------");
  const [accessFactor, setAccessFactor] = useState<VaultAccessFactor>(() =>
    isWebAuthnPrfSupported() ? "passkey" : "passphrase",
  );
  const [masterPassphrase, setMasterPassphrase] = useState("");
  const [confirmPassphrase, setConfirmPassphrase] = useState("");
  const [pendingKit, setPendingKit] = useState<PreparedRecoveryKit | null>(null);
  const [pendingVmk, setPendingVmk] = useState<Uint8Array | null>(null);
  const [pendingIdentity, setPendingIdentity] = useState<IdentityKeys | null>(null);
  const [kitConfirmCode, setKitConfirmCode] = useState("");
  const [downloadedKeyFile, setDownloadedKeyFile] = useState(false);

  // Unlock state
  const [unlockPassphrase, setUnlockPassphrase] = useState("");

  // Restore state
  const [restoreCode, setRestoreCode] = useState("");
  const [restoreAlias, setRestoreAlias] = useState("");
  const [restoreNewPassphrase, setRestoreNewPassphrase] = useState("");

  // Shared UI status
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const confirmFileRef = useRef<HTMLInputElement | null>(null);
  const restoreFileRef = useRef<HTMLInputElement | null>(null);

  const passkeyAvailable = isWebAuthnPrfSupported();
  const strength = useMemo(
    () => evaluatePassphraseStrength(masterPassphrase),
    [masterPassphrase],
  );
  const restoreCodeCheck = useMemo(
    () => validateCrockfordCodeLive(restoreCode),
    [restoreCode],
  );

  // Evaluate local vault state on mount (strictly no silent vault auto-creation)
  useEffect(() => {
    if (initialMode) {
      setManifest(loadLocalVaultAccount());
      setMode(initialMode);
      setGateVisible(true);
      setChecking(false);
      return;
    }

    const existing = loadLocalVaultAccount();
    setManifest(existing);

    if (existing) {
      if (existing.recoveryKitConfirmed && isVaultSessionActive() && vaultReady) {
        setGateVisible(standalone);
        setMode("unlock");
        setChecking(false);
        return;
      }
      if (!existing.recoveryKitConfirmed) {
        setMode("create");
        setStep(1);
        setAlias(existing.alias);
        setGateVisible(true);
        setChecking(false);
        return;
      }
      setMode("unlock");
      setGateVisible(true);
      setChecking(false);
      return;
    }

    setMode("create");
    setStep(1);
    setGateVisible(true);
    setChecking(false);
  }, [standalone, initialMode, vaultReady]);

  // Live derived identity hash preview in Step 1
  useEffect(() => {
    let active = true;
    void computeDerivedIdentityPreview(alias, previewSeed)
      .then((hash) => {
        if (active) setIdentityPreview(hash);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [alias, previewSeed]);

  const finishAuthFlow = (resolvedAlias?: string) => {
    const finalAlias = resolvedAlias?.trim() || loadLocalVaultAccount()?.alias || "Anonymous";
    try {
      useProfileStore.getState().completeSetup(finalAlias);
    } catch {
      // Best-effort profile mirror sync
    }
    setGateVisible(false);
    setError(null);
    if (standalone) {
      router.push("/chats");
    }
  };

  const triggerKeyFileDownload = (kit: PreparedRecoveryKit) => {
    const copy = new Uint8Array(kit.uqzeraKeyFileBytes.byteLength);
    copy.set(kit.uqzeraKeyFileBytes);
    const blob = new Blob([copy.buffer], { type: "application/octet-stream" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `uqzera-recovery-${kit.kitId}.uqzera-key`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setDownloadedKeyFile(true);
  };

  const handleCreateStep2Submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setStatusMessage(null);

    if (accessFactor === "passphrase") {
      if (masterPassphrase.length < 8) {
        setError("Master passphrase must be at least 8 characters.");
        return;
      }
      if (masterPassphrase !== confirmPassphrase) {
        setError("Passphrases do not match.");
        return;
      }
    }

    setBusy(true);
    try {
      const created = await createCryptographicAccount({
        alias: alias.trim() || "Anonymous",
        accessFactor,
        passphrase: accessFactor === "passphrase" ? masterPassphrase : undefined,
      });
      setManifest(created.manifest);
      setPendingKit(created.preparedKit);
      setPendingVmk(created.vmk);
      setPendingIdentity(created.identity);
      setMasterPassphrase("");
      setConfirmPassphrase("");
      setDownloadedKeyFile(false);
      setStep(3);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not create cryptographic identity.",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmKitViaFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !pendingVmk || !pendingIdentity) return;
    setBusy(true);
    setError(null);
    setStatusMessage(null);
    try {
      const buf = await file.arrayBuffer();
      await confirmAccountRecoveryKit({
        uqzeraKeyFileBytes: new Uint8Array(buf),
        vmk: pendingVmk,
        identity: pendingIdentity,
        alias: alias.trim() || "Anonymous",
      });
      finishAuthFlow();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Recovery file failed read-back verification.",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmKitViaCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !pendingVmk || !pendingIdentity) return;
    setBusy(true);
    setError(null);
    setStatusMessage(null);
    try {
      await confirmAccountRecoveryKit({
        crockfordCode: kitConfirmCode.trim(),
        vmk: pendingVmk,
        identity: pendingIdentity,
        alias: alias.trim() || "Anonymous",
      });
      setKitConfirmCode("");
      finishAuthFlow();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Recovery code failed CRC-10/ATM or unwrap verification.",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleUnlockPasskey = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setStatusMessage(null);
    try {
      await unlockCryptographicAccountWithPasskey();
      finishAuthFlow();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Passkey verification failed. Try again or restore with your Recovery Kit.",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleUnlockPassphrase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !unlockPassphrase) return;
    setBusy(true);
    setError(null);
    setStatusMessage(null);
    try {
      await unlockCryptographicAccountWithPassphrase(unlockPassphrase);
      setUnlockPassphrase("");
      finishAuthFlow();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Incorrect Master Passphrase.",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreFromFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setBusy(true);
    setError(null);
    setStatusMessage(null);
    try {
      const buf = await file.arrayBuffer();
      await restoreVaultFromRecoveryKit({
        uqzeraKeyFileBytes: new Uint8Array(buf),
        alias: restoreAlias.trim() || undefined,
        newPassphrase: restoreNewPassphrase.trim() || undefined,
      });
      setRestoreNewPassphrase("");
      finishAuthFlow();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not restore vault from .uqzera-key file.",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreFromCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !restoreCode.trim()) return;
    setBusy(true);
    setError(null);
    setStatusMessage(null);
    try {
      await restoreVaultFromRecoveryKit({
        crockfordCode: restoreCode.trim(),
        alias: restoreAlias.trim() || undefined,
        newPassphrase: restoreNewPassphrase.trim() || undefined,
      });
      setRestoreCode("");
      setRestoreNewPassphrase("");
      finishAuthFlow();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not restore vault from recovery code.",
      );
    } finally {
      setBusy(false);
    }
  };

  if (checking) {
    return <div className="min-h-[100dvh] w-full bg-[#080C14]" />;
  }

  if (!gateVisible) {
    return <>{children ?? null}</>;
  }

  const hasExistingAccount = Boolean(manifest && manifest.recoveryKitConfirmed);
  const strengthBarColors = [
    "bg-white/10",
    "bg-[#EF4444]",
    "bg-[#F59E0B]",
    "bg-[#0F766E]",
    "bg-[#10B981]",
  ];

  return (
    <div
      data-testid="vault-auth-gate"
      role="dialog"
      aria-modal="true"
      aria-label="UQZERA Cryptographic Vault Authentication"
      className="fixed inset-0 z-[150] flex items-center justify-center overflow-y-auto bg-[#080C14] px-4 py-8 text-[#F1F5F9]"
    >
      <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#121824] p-6 space-y-5">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#10B981]/30 bg-[#080C14] text-[#10B981]">
              <ShieldKeySvg className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-sm font-semibold tracking-tight text-[#F1F5F9]">
                UQZERA Sovereign Vault
              </h1>
              <p className="font-mono text-[10px] uppercase tracking-wider text-[#9CA3AF]">
                Protocol v1.11.3 · Zero-Knowledge Local Keys
              </p>
            </div>
          </div>
        </div>

        {/* Mode Switcher Tabs */}
        <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-white/10 bg-[#0A0D14] p-1">
          {hasExistingAccount ? (
            <button
              type="button"
              data-testid="auth-tab-unlock"
              onClick={() => {
                setMode("unlock");
                setError(null);
              }}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                mode === "unlock"
                  ? "bg-[#121824] text-[#10B981] border border-[#10B981]/30"
                  : "text-[#9CA3AF] hover:text-[#F1F5F9]"
              }`}
            >
              Unlock Vault
            </button>
          ) : (
            <button
              type="button"
              data-testid="auth-tab-create"
              onClick={() => {
                setMode("create");
                setError(null);
              }}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                mode === "create"
                  ? "bg-[#121824] text-[#10B981] border border-[#10B981]/30"
                  : "text-[#9CA3AF] hover:text-[#F1F5F9]"
              }`}
            >
              Create Identity
            </button>
          )}
          <button
            type="button"
            data-testid="auth-tab-restore"
            onClick={() => {
              setMode("restore");
              setError(null);
            }}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
              mode === "restore"
                ? "bg-[#121824] text-[#10B981] border border-[#10B981]/30"
                : "text-[#9CA3AF] hover:text-[#F1F5F9]"
            }`}
          >
            Restore Identity
          </button>
        </div>

        {/* CREATE IDENTITY WIZARD */}
        {mode === "create" && (
          <div data-testid="auth-create-panel" className="space-y-4">
            {/* Step Indicator */}
            <div className="flex items-center justify-between text-[11px] font-mono text-[#9CA3AF]">
              <span className={step === 1 ? "text-[#10B981] font-semibold" : ""}>
                1. Profile
              </span>
              <span className={step === 2 ? "text-[#10B981] font-semibold" : ""}>
                2. Access Factor
              </span>
              <span className={step === 3 ? "text-[#10B981] font-semibold" : ""}>
                3. Recovery Kit
              </span>
            </div>

            {step === 1 && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setError(null);
                  setStep(2);
                }}
                className="space-y-4"
              >
                <div className="space-y-1.5">
                  <label
                    htmlFor="create-alias-input"
                    className="block text-xs font-medium text-[#F1F5F9]"
                  >
                    Display Alias
                  </label>
                  <input
                    id="create-alias-input"
                    data-testid="create-alias-input"
                    type="text"
                    maxLength={48}
                    value={alias}
                    onChange={(e) => setAlias(e.target.value)}
                    placeholder="e.g. Alice, Studio Node"
                    className="w-full rounded-xl border border-white/10 bg-[#080C14] px-3.5 py-2.5 text-xs text-[#F1F5F9] placeholder:text-[#6B7280] focus:border-[#10B981] focus:outline-none"
                  />
                </div>

                <div className="rounded-xl border border-white/10 bg-[#0A0D14] p-3.5 space-y-1">
                  <p className="text-[10px] font-mono uppercase tracking-wider text-[#9CA3AF]">
                    Derived Identity Hash Preview
                  </p>
                  <p
                    data-testid="create-identity-preview"
                    className="font-mono text-xs text-[#10B981] break-all"
                  >
                    {identityPreview}
                  </p>
                </div>

                <button
                  type="submit"
                  data-testid="create-step1-next"
                  className="w-full rounded-xl bg-[#10B981] px-4 py-2.5 text-xs font-semibold text-[#04140E] transition-opacity hover:opacity-90"
                >
                  Continue to Access Factor
                </button>
              </form>
            )}

            {step === 2 && (
              <form onSubmit={handleCreateStep2Submit} className="space-y-4">
                <input
                  type="text"
                  name="username"
                  autoComplete="username"
                  value="uqzera-vault"
                  readOnly
                  tabIndex={-1}
                  className="sr-only"
                  aria-hidden="true"
                />
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    data-testid="factor-passkey-btn"
                    onClick={() => {
                      setAccessFactor("passkey");
                      setError(null);
                    }}
                    className={`rounded-xl border p-3 text-left transition-colors ${
                      accessFactor === "passkey"
                        ? "border-[#10B981] bg-[#10B981]/10 text-[#F1F5F9]"
                        : "border-white/10 bg-[#0A0D14] text-[#9CA3AF] hover:border-white/20"
                    }`}
                  >
                    <div className="flex items-center gap-1.5 text-xs font-semibold">
                      <PasskeySvg className="h-3.5 w-3.5 text-[#10B981]" />
                      <span>Passkey</span>
                    </div>
                    <p className="mt-1 text-[10px] text-[#9CA3AF]">
                      Recommended · WebAuthn prf-v1
                    </p>
                  </button>

                  <button
                    type="button"
                    data-testid="factor-passphrase-btn"
                    onClick={() => {
                      setAccessFactor("passphrase");
                      setError(null);
                    }}
                    className={`rounded-xl border p-3 text-left transition-colors ${
                      accessFactor === "passphrase"
                        ? "border-[#10B981] bg-[#10B981]/10 text-[#F1F5F9]"
                        : "border-white/10 bg-[#0A0D14] text-[#9CA3AF] hover:border-white/20"
                    }`}
                  >
                    <div className="text-xs font-semibold">Master Passphrase</div>
                    <p className="mt-1 text-[10px] text-[#9CA3AF]">
                      PBKDF2 + AES-GCM pw-v1
                    </p>
                  </button>
                </div>

                {accessFactor === "passkey" ? (
                  <div className="rounded-xl border border-white/10 bg-[#0A0D14] p-3.5 text-xs text-[#9CA3AF] space-y-1.5">
                    <p className="font-medium text-[#F1F5F9]">
                      Hardware-Bound WebAuthn Passkey (prf-v1 + root-prf-v1)
                    </p>
                    <p>
                      {passkeyAvailable
                        ? "Your device authenticator will create a resident Passkey and derive domain-separated wrapping keys for your local vault."
                        : "WebAuthn is unavailable in this browser context. Switch to Master Passphrase to continue."}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="space-y-1.5">
                      <label
                        htmlFor="create-master-passphrase"
                        className="block text-xs font-medium text-[#F1F5F9]"
                      >
                        Master Passphrase
                      </label>
                      <input
                        id="create-master-passphrase"
                        data-testid="create-passphrase-input"
                        type="password"
                        autoComplete="new-password"
                        value={masterPassphrase}
                        onChange={(e) => setMasterPassphrase(e.target.value)}
                        placeholder="Minimum 8 characters"
                        className="w-full rounded-xl border border-white/10 bg-[#080C14] px-3.5 py-2 text-xs text-[#F1F5F9] placeholder:text-[#6B7280] focus:border-[#10B981] focus:outline-none"
                      />
                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <div className="flex flex-1 gap-1">
                          {[1, 2, 3, 4].map((idx) => (
                            <span
                              key={idx}
                              className={`h-1 flex-1 rounded-full ${
                                strength.score >= idx
                                  ? strengthBarColors[strength.score]
                                  : "bg-white/10"
                              }`}
                            />
                          ))}
                        </div>
                        <span
                          data-testid="passphrase-strength-label"
                          className="font-mono text-[10px] text-[#9CA3AF]"
                        >
                          {strength.label}
                        </span>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="create-confirm-passphrase"
                        className="block text-xs font-medium text-[#F1F5F9]"
                      >
                        Confirm Master Passphrase
                      </label>
                      <input
                        id="create-confirm-passphrase"
                        data-testid="create-confirm-passphrase-input"
                        type="password"
                        autoComplete="new-password"
                        value={confirmPassphrase}
                        onChange={(e) => setConfirmPassphrase(e.target.value)}
                        placeholder="Re-enter Master Passphrase"
                        className="w-full rounded-xl border border-white/10 bg-[#080C14] px-3.5 py-2 text-xs text-[#F1F5F9] placeholder:text-[#6B7280] focus:border-[#10B981] focus:outline-none"
                      />
                    </div>
                  </div>
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setStep(1);
                      setError(null);
                    }}
                    className="rounded-xl border border-white/10 bg-[#0A0D14] px-3.5 py-2.5 text-xs font-medium text-[#9CA3AF] hover:text-[#F1F5F9]"
                  >
                    Back
                  </button>
                  <button
                    type="submit"
                    data-testid="create-step2-submit"
                    disabled={busy || (accessFactor === "passkey" && !passkeyAvailable)}
                    className="flex-1 rounded-xl bg-[#10B981] px-4 py-2.5 text-xs font-semibold text-[#04140E] transition-opacity hover:opacity-90 disabled:opacity-40"
                  >
                    {busy ? "Generating Keys..." : "Generate Vault & Recovery Kit"}
                  </button>
                </div>
              </form>
            )}

            {step === 3 && pendingKit && (
              <div data-testid="create-step3-recovery" className="space-y-4">
                <div className="rounded-xl border border-[#F59E0B]/30 bg-[#080C14] p-3.5 text-xs text-[#9CA3AF] space-y-1">
                  <p className="font-semibold text-[#F59E0B]">
                    Sovereign Account Notice
                  </p>
                  <p>
                    UQZERA has no password reset server. Download your encrypted{" "}
                    <span className="font-mono text-[#F1F5F9]">.uqzera-key</span> file or store the
                    28-character recovery code offline, then confirm read-back below to unlock Chats.
                  </p>
                </div>

                <div className="rounded-xl border border-[#10B981]/30 bg-[#080C14] p-3.5 space-y-1.5">
                  <p className="text-[10px] font-mono uppercase tracking-wider text-[#9CA3AF]">
                    28-Character Crockford Base32 + CRC-10/ATM Code
                  </p>
                  <p
                    data-testid="create-crockford-code"
                    className="select-all font-mono text-xs font-semibold tracking-wider text-[#10B981] break-all"
                  >
                    {pendingKit.crockfordCode}
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    data-testid="create-download-keyfile-btn"
                    onClick={() => triggerKeyFileDownload(pendingKit)}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#10B981] px-3.5 py-2 text-xs font-semibold text-[#04140E] hover:opacity-90"
                  >
                    <DownloadSvg className="h-3.5 w-3.5" />
                    {downloadedKeyFile ? "Download Again (.uqzera-key)" : "Download .uqzera-key"}
                  </button>

                  <button
                    type="button"
                    data-testid="create-confirm-keyfile-btn"
                    disabled={busy}
                    onClick={() => confirmFileRef.current?.click()}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-[#0A0D14] px-3.5 py-2 text-xs font-medium text-[#F1F5F9] hover:border-[#10B981]/50 disabled:opacity-50"
                  >
                    <UploadSvg className="h-3.5 w-3.5" />
                    Confirm via .uqzera-key
                  </button>

                  <input
                    ref={confirmFileRef}
                    data-testid="create-confirm-keyfile-input"
                    type="file"
                    accept=".uqzera-key,application/octet-stream"
                    onChange={(e) => void handleConfirmKitViaFile(e)}
                    className="hidden"
                  />
                </div>

                <form onSubmit={handleConfirmKitViaCode} className="space-y-2.5 border-t border-white/10 pt-3">
                  <label
                    htmlFor="create-confirm-code-input"
                    className="block text-[11px] font-medium text-[#9CA3AF]"
                  >
                    Or enter your 28-character recovery code to confirm backup:
                  </label>
                  <input
                    id="create-confirm-code-input"
                    data-testid="create-confirm-code-input"
                    type="text"
                    value={kitConfirmCode}
                    onChange={(e) => setKitConfirmCode(e.target.value)}
                    placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
                    className="w-full rounded-xl border border-white/10 bg-[#080C14] px-3 py-2 font-mono text-xs text-[#F1F5F9] placeholder:text-[#6B7280] focus:border-[#10B981] focus:outline-none"
                  />
                  <button
                    type="submit"
                    data-testid="create-confirm-code-submit"
                    disabled={busy || kitConfirmCode.trim().length < 28}
                    className="w-full rounded-xl border border-[#10B981]/40 bg-[#10B981]/12 px-4 py-2 text-xs font-semibold text-[#10B981] transition-colors hover:bg-[#10B981]/20 disabled:opacity-40"
                  >
                    {busy ? "Verifying Recovery Kit..." : "Verify Code & Enter Chats"}
                  </button>
                </form>
              </div>
            )}
          </div>
        )}

        {/* UNLOCK EXISTING VAULT */}
        {mode === "unlock" && manifest && (
          <div data-testid="auth-unlock-panel" className="space-y-4">
            <div className="rounded-xl border border-white/10 bg-[#0A0D14] p-3.5 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#F1F5F9]">
                  {manifest.alias}
                </span>
                <span className="rounded-full border border-[#10B981]/30 bg-[#10B981]/10 px-2 py-0.5 font-mono text-[10px] text-[#10B981]">
                  {manifest.accessFactor === "passkey" ? "prf-v1" : "pw-v1"}
                </span>
              </div>
              <p className="font-mono text-[11px] text-[#9CA3AF] truncate">
                {manifest.identityHash}
              </p>
            </div>

            {manifest.accessFactor === "passkey" && manifest.webAuthn ? (
              <div className="space-y-3">
                <button
                  type="button"
                  data-testid="unlock-passkey-btn"
                  disabled={busy}
                  onClick={() => void handleUnlockPasskey()}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#10B981] px-4 py-2.5 text-xs font-semibold text-[#04140E] transition-opacity hover:opacity-90 disabled:opacity-50"
                >
                  <PasskeySvg className="h-4 w-4" />
                  {busy ? "Verifying Passkey..." : "Use Device Passkey"}
                </button>
                <p className="text-center text-[11px] text-[#9CA3AF]">
                  Lost your authenticator? Switch to{" "}
                  <button
                    type="button"
                    onClick={() => {
                      setMode("restore");
                      setError(null);
                    }}
                    className="text-[#10B981] underline"
                  >
                    Restore Identity
                  </button>{" "}
                  using your Recovery Kit.
                </p>
              </div>
            ) : (
              <form onSubmit={handleUnlockPassphrase} className="space-y-3">
                <input
                  type="text"
                  name="username"
                  autoComplete="username"
                  value={manifest.alias}
                  readOnly
                  tabIndex={-1}
                  aria-hidden="true"
                  className="sr-only"
                />
                <div className="space-y-1.5">
                  <label
                    htmlFor="unlock-passphrase-input"
                    className="block text-xs font-medium text-[#F1F5F9]"
                  >
                    Master Passphrase
                  </label>
                  <input
                    id="unlock-passphrase-input"
                    data-testid="unlock-passphrase-input"
                    type="password"
                    autoComplete="current-password"
                    autoFocus
                    value={unlockPassphrase}
                    onChange={(e) => setUnlockPassphrase(e.target.value)}
                    placeholder="Enter Master Passphrase"
                    className="w-full rounded-xl border border-white/10 bg-[#080C14] px-3.5 py-2.5 text-xs text-[#F1F5F9] placeholder:text-[#6B7280] focus:border-[#10B981] focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  data-testid="unlock-passphrase-submit"
                  disabled={busy || unlockPassphrase.length < 8}
                  className="w-full rounded-xl bg-[#10B981] px-4 py-2.5 text-xs font-semibold text-[#04140E] transition-opacity hover:opacity-90 disabled:opacity-40"
                >
                  {busy ? "Unwrapping Vault..." : "Unlock Vault"}
                </button>
              </form>
            )}
          </div>
        )}

        {/* RESTORE / IMPORT IDENTITY */}
        {mode === "restore" && (
          <div data-testid="auth-restore-panel" className="space-y-4">
            <div className="rounded-xl border border-white/10 bg-[#0A0D14] p-3.5 space-y-2.5">
              <p className="text-xs font-medium text-[#F1F5F9]">
                Restore from .uqzera-key File
              </p>
              <p className="text-[11px] text-[#9CA3AF]">
                Unwraps your rk-v1 recovery slot (IK_root + VMK + anchor) directly on this device.
              </p>
              <button
                type="button"
                data-testid="restore-upload-keyfile-btn"
                disabled={busy}
                onClick={() => restoreFileRef.current?.click()}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#10B981] px-4 py-2.5 text-xs font-semibold text-[#04140E] transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                <UploadSvg className="h-4 w-4" />
                {busy ? "Restoring..." : "Upload .uqzera-key Recovery File"}
              </button>
              <input
                ref={restoreFileRef}
                data-testid="restore-upload-keyfile-input"
                type="file"
                accept=".uqzera-key,application/octet-stream"
                onChange={(e) => void handleRestoreFromFile(e)}
                className="hidden"
              />
            </div>

            <form
              onSubmit={handleRestoreFromCode}
              className="space-y-3 border-t border-white/10 pt-4"
            >
              <input
                type="text"
                name="username"
                autoComplete="username"
                value="uqzera-vault"
                readOnly
                tabIndex={-1}
                className="sr-only"
                aria-hidden="true"
              />
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="restore-crockford-input"
                    className="text-xs font-medium text-[#F1F5F9]"
                  >
                    28-Character Crockford Recovery Code
                  </label>
                  {restoreCode.trim().length > 0 && (
                    <span
                      data-testid="restore-crc-badge"
                      className={`font-mono text-[10px] ${
                        restoreCodeCheck.valid ? "text-[#10B981]" : "text-[#F59E0B]"
                      }`}
                    >
                      {restoreCodeCheck.valid ? "CRC-10 Valid" : "Check CRC-10"}
                    </span>
                  )}
                </div>
                <input
                  id="restore-crockford-input"
                  data-testid="restore-crockford-input"
                  type="text"
                  value={restoreCode}
                  onChange={(e) => setRestoreCode(e.target.value)}
                  placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
                  className="w-full rounded-xl border border-white/10 bg-[#080C14] px-3 py-2 font-mono text-xs text-[#F1F5F9] placeholder:text-[#6B7280] focus:border-[#10B981] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={restoreAlias}
                  onChange={(e) => setRestoreAlias(e.target.value)}
                  placeholder="Display alias (optional)"
                  aria-label="Restored display alias"
                  className="rounded-xl border border-white/10 bg-[#080C14] px-3 py-2 text-xs text-[#F1F5F9] placeholder:text-[#6B7280] focus:border-[#10B981] focus:outline-none"
                />
                <input
                  type="password"
                  autoComplete="new-password"
                  value={restoreNewPassphrase}
                  onChange={(e) => setRestoreNewPassphrase(e.target.value)}
                  placeholder="New passphrase (optional)"
                  aria-label="New vault passphrase"
                  className="rounded-xl border border-white/10 bg-[#080C14] px-3 py-2 text-xs text-[#F1F5F9] placeholder:text-[#6B7280] focus:border-[#10B981] focus:outline-none"
                />
              </div>

              <button
                type="submit"
                data-testid="restore-crockford-submit"
                disabled={busy || !restoreCodeCheck.valid}
                className="w-full rounded-xl border border-[#10B981]/40 bg-[#10B981]/12 px-4 py-2.5 text-xs font-semibold text-[#10B981] transition-colors hover:bg-[#10B981]/20 disabled:opacity-40"
              >
                {busy ? "Unwrapping rk-v1..." : "Restore Vault from Recovery Code"}
              </button>
            </form>
          </div>
        )}

        {statusMessage && (
          <p data-testid="auth-status-msg" className="text-xs text-[#10B981]">
            {statusMessage}
          </p>
        )}
        {error && (
          <p
            role="alert"
            data-testid="auth-error-msg"
            className="text-xs text-[#EF4444]"
          >
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
