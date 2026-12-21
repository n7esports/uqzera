"use client";

import React, { useState, useRef, useEffect, useCallback, useMemo } from "react";
import jsQR from "jsqr";
import {
  Camera,
  Upload,
  QrCode,
  UserCheck,
  Copy,
  Check,
  Shield,
  MessageSquare,
  Search,
  UserPlus,
  X,
  Loader2,
  AlertCircle,
  ArrowRight,
} from "lucide-react";
import { useChatStore } from "../../store/useChatStore";
import { useVaultStore } from "../../store/useVaultStore";
import { decodeBytes, encodeBytes } from "../../lib/protocol";
import { parseShareKey } from "../../lib/contracts/shareKey";
import { buildShareId } from "../../lib/shareId";
import BoxQRCode from "../icons/BoxQRCode";

export type AddPersonMode =
  | "empty"
  | "scan"
  | "upload"
  | "myid"
  | "pending"
  | "add"
  | "verify";

export interface AddPersonWorkspaceProps {
  initialMode?: AddPersonMode;
  initialVerifyPubKey?: string;
  initialVerifyAlias?: string;
  onClose?: () => void;
  onJumpToChat?: (_chatId: string) => void;
}

function formatFingerprint(pubKey: string): string {
  const raw = pubKey.slice(0, 32).toUpperCase();
  return raw.match(/.{1,4}/g)?.join(" ") ?? raw;
}

export default function AddPersonWorkspace({
  initialMode = "empty",
  initialVerifyPubKey,
  initialVerifyAlias,
  onClose,
  onJumpToChat,
}: AddPersonWorkspaceProps) {
  const chats = useChatStore((s) => s.chats);
  const pendingRequests = useChatStore((s) => s.pendingRequests);
  const addContact = useChatStore((s) => s.addContact);
  const acceptPendingRequest = useChatStore((s) => s.acceptPendingRequest);
  const dismissPendingRequest = useChatStore((s) => s.dismissPendingRequest);
  const setActiveChat = useChatStore((s) => s.setActiveChat);
  const showToast = useChatStore((s) => s.showToast);
  const identity = useVaultStore((s) => s.identity);
  const initializeVault = useVaultStore((s) => s.initializeVault);

  useEffect(() => {
    if (!identity) {
      void initializeVault().catch(() => {});
    }
  }, [identity, initializeVault]);

  const myShareId = useMemo(() => buildShareId(identity), [identity]);

  const [mode, setMode] = useState<AddPersonMode>(initialMode);
  const [searchOrPaste, setSearchOrPaste] = useState("");
  const [shareIdInput, setShareIdInput] = useState("");
  const [nicknameInput, setNicknameInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [addedChat, setAddedChat] = useState<{ id: string; alias: string; pubKey: string } | null>(null);

  // Camera state
  const [scanning, setScanning] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const animationRef = useRef<number>();
  const scanningRef = useRef(false);

  // Upload state
  const [decoding, setDecoding] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Copy state
  const [copiedId, setCopiedId] = useState(false);
  const [copiedFp, setCopiedFp] = useState(false);

  // Verify state
  const [verifyTargetKey, setVerifyTargetKey] = useState(initialVerifyPubKey ?? "");
  const [verifyTargetAlias, setVerifyTargetAlias] = useState(initialVerifyAlias ?? "");
  const [theirFingerprint, setTheirFingerprint] = useState("");
  const [verified, setVerified] = useState(false);
  const [verifyMismatch, setVerifyMismatch] = useState(false);

  // Pending request acceptance inline state
  const [pendingNicknames, setPendingNicknames] = useState<Record<string, string>>({});
  const [pendingBusyKey, setPendingBusyKey] = useState<string | null>(null);

  const stopCamera = useCallback(() => {
    scanningRef.current = false;
    if (animationRef.current) {
      cancelAnimationFrame(animationRef.current);
      animationRef.current = undefined;
    }
    if (videoRef.current?.srcObject) {
      const stream = videoRef.current.srcObject as MediaStream;
      stream.getTracks().forEach((track) => track.stop());
      videoRef.current.srcObject = null;
    }
    setScanning(false);
  }, []);

  useEffect(() => {
    if (mode !== "scan") {
      stopCamera();
    }
    return () => stopCamera();
  }, [mode, stopCamera]);

  const handleDecodedPayload = useCallback(
    (raw: string) => {
      const match = raw.match(/(uqz1\.[0-9a-fA-F]{128})/);
      const extracted = match ? match[1] : raw.trim();
      setShareIdInput(extracted);
      setFormError(null);
      setUploadError(null);
      setAddedChat(null);
      stopCamera();
      setMode("add");
    },
    [stopCamera],
  );

  const scanFrame = useCallback(() => {
    if (!scanningRef.current || !videoRef.current || !canvasRef.current) return;
    const video = videoRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });

    if (video.readyState === video.HAVE_ENOUGH_DATA && ctx && video.videoWidth > 0) {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);

      const code = jsQR(imageData.data, canvas.width, canvas.height);
      if (code?.data) {
        handleDecodedPayload(code.data);
        return;
      }

      if (typeof window !== "undefined" && "BarcodeDetector" in window) {
        try {
          const DetectorCtor = (window as unknown as {
            BarcodeDetector: new (_opts: { formats: string[] }) => {
              detect: (_img: ImageData) => Promise<Array<{ rawValue: string }>>;
            };
          }).BarcodeDetector;
          const detector = new DetectorCtor({ formats: ["qr_code"] });
          detector
            .detect(imageData)
            .then((codes) => {
              if (codes.length > 0 && codes[0].rawValue) {
                handleDecodedPayload(codes[0].rawValue);
              } else if (scanningRef.current) {
                animationRef.current = requestAnimationFrame(scanFrame);
              }
            })
            .catch(() => {
              if (scanningRef.current) {
                animationRef.current = requestAnimationFrame(scanFrame);
              }
            });
          return;
        } catch {
          // Fall through to next animation frame
        }
      }
    }

    if (scanningRef.current) {
      animationRef.current = requestAnimationFrame(scanFrame);
    }
  }, [handleDecodedPayload]);

  const startCamera = useCallback(async () => {
    setCameraError(null);
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setCameraError("Camera API is unavailable in this browser. Upload a QR screenshot instead.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
      });
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
        scanningRef.current = true;
        setScanning(true);
        animationRef.current = requestAnimationFrame(scanFrame);
      }
    } catch (err) {
      const message =
        err instanceof DOMException && err.name === "NotAllowedError"
          ? "Camera permission denied. Allow camera access or upload a QR screenshot."
          : "Unable to access camera. Check device permissions or upload a QR screenshot.";
      setCameraError(message);
    }
  }, [scanFrame]);

  const handleFileUpload = useCallback(
    async (file: File) => {
      setDecoding(true);
      setUploadError(null);
      const objectUrl = URL.createObjectURL(file);
      try {
        const img = document.createElement("img");
        await new Promise<void>((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = () => reject(new Error("Could not load image file."));
          img.src = objectUrl;
        });

        const canvas = document.createElement("canvas");
        canvas.width = img.naturalWidth || img.width;
        canvas.height = img.naturalHeight || img.height;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) throw new Error("Canvas context unavailable.");
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);

        let decoded: string | null = null;
        const qrResult = jsQR(imageData.data, canvas.width, canvas.height);
        if (qrResult?.data) {
          decoded = qrResult.data;
        }

        if (!decoded && typeof window !== "undefined" && "BarcodeDetector" in window) {
          try {
            const DetectorCtor = (window as unknown as {
              BarcodeDetector: new (_opts: { formats: string[] }) => {
                detect: (_img: ImageData) => Promise<Array<{ rawValue: string }>>;
              };
            }).BarcodeDetector;
            const detector = new DetectorCtor({ formats: ["qr_code"] });
            const codes = await detector.detect(imageData);
            if (codes.length > 0 && codes[0].rawValue) {
              decoded = codes[0].rawValue;
            }
          } catch {
            // Ignore detector errors
          }
        }

        if (decoded) {
          handleDecodedPayload(decoded);
        } else {
          setUploadError("No readable QR code found in this image. Try a clearer screenshot.");
        }
      } catch (err) {
        setUploadError(err instanceof Error ? err.message : "Failed to decode QR image.");
      } finally {
        URL.revokeObjectURL(objectUrl);
        setDecoding(false);
      }
    },
    [handleDecodedPayload],
  );

  const handleSearchOrPasteChange = (value: string) => {
    setSearchOrPaste(value);
    const trimmed = value.trim();
    if (trimmed.startsWith("uqz1.")) {
      setShareIdInput(trimmed);
      setFormError(null);
      setAddedChat(null);
      setMode("add");
    }
  };

  const handleSaveContact = useCallback(async () => {
    setFormError(null);
    const alias = nicknameInput.trim();
    if (alias.length < 1 || alias.length > 40) {
      setFormError("Nickname must be 1–40 characters.");
      return;
    }

    const pastedKey = shareIdInput.trim();
    let publicKey: Uint8Array;
    let peerSigningPubKey: string | undefined;

    if (pastedKey.startsWith("uqz1.")) {
      const parsed = parseShareKey(pastedKey, myShareId || undefined);
      if (!parsed.ok) {
        setFormError(
          parsed.reason === "self"
            ? "You cannot add your own identity as a contact."
            : "Enter a valid uqz1. ID or public key.",
        );
        return;
      }
      // Bytes 0..32: X25519 encryption public key; Bytes 32..64: Ed25519 signing public key
      publicKey = parsed.bytes.slice(0, 32);
      peerSigningPubKey = encodeBytes(parsed.bytes.slice(32, 64));
    } else {
      const legacyKey = pastedKey
        .replace(/[\s\u200B-\u200D\uFEFF]/g, "")
        .replace(/^(?:uqzera|cloak):/i, "");
      try {
        publicKey = /^[0-9a-f]{64}$/i.test(legacyKey)
          ? Uint8Array.from(
              legacyKey.match(/.{2}/g) ?? [],
              (byte) => Number.parseInt(byte, 16),
            )
          : decodeBytes(legacyKey);
      } catch {
        setFormError("Enter a valid uqz1. ID or public key.");
        return;
      }
      if (publicKey.length !== 32) {
        setFormError("Enter a valid uqz1. ID or public key.");
        return;
      }
    }

    let currentIdentity = identity;
    if (!currentIdentity) {
      try {
        await initializeVault();
        currentIdentity = useVaultStore.getState().identity;
      } catch {
        setFormError("Could not initialize local device keys. Please retry.");
        return;
      }
    }

    const recipientPubKey = encodeBytes(publicKey);
    const myEncPubKey = currentIdentity ? encodeBytes(currentIdentity.encryptionPublicKey) : "";
    if (myEncPubKey && recipientPubKey === myEncPubKey) {
      setFormError("You cannot add your own identity as a contact.");
      return;
    }

    const existing = chats.find((c) => c.recipientPubKey === recipientPubKey);
    if (existing) {
      setFormError("This contact is already in your contacts.");
      return;
    }

    setSaving(true);
    try {
      const created = peerSigningPubKey
        ? await addContact(alias, recipientPubKey, peerSigningPubKey)
        : await addContact(alias, recipientPubKey);
      showToast?.({
        id: "contact-added",
        message: `${alias} added to contacts.`,
        type: "success",
      });
      setAddedChat({
        id: created?.id ?? recipientPubKey,
        alias: created?.alias ?? alias,
        pubKey: recipientPubKey,
      });
      setShareIdInput("");
      setNicknameInput("");
      setSearchOrPaste("");
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Could not add contact.");
    } finally {
      setSaving(false);
    }
  }, [nicknameInput, shareIdInput, myShareId, identity, initializeVault, chats, addContact, showToast]);

  const handleJumpToChat = useCallback(
    (chatId: string) => {
      setActiveChat(chatId);
      if (onJumpToChat) {
        onJumpToChat(chatId);
      } else {
        onClose?.();
      }
    },
    [setActiveChat, onJumpToChat, onClose],
  );

  const handleCopyMyId = useCallback(async () => {
    if (!myShareId) return;
    try {
      await navigator.clipboard.writeText(myShareId);
      setCopiedId(true);
      showToast?.({
        id: "share-id-copied",
        message: "Share ID copied.",
        type: "success",
      });
      setTimeout(() => setCopiedId(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  }, [myShareId, showToast]);

  const activeVerifyPubKey = useMemo(() => {
    if (verifyTargetKey) return verifyTargetKey;
    if (chats.length > 0) return chats[0].recipientPubKey;
    return identity ? encodeBytes(identity.encryptionPublicKey) : "";
  }, [verifyTargetKey, chats, identity]);

  const safetyNumber = useMemo(
    () => (activeVerifyPubKey ? formatFingerprint(activeVerifyPubKey) : ""),
    [activeVerifyPubKey],
  );

  const handleCopyFingerprint = useCallback(async () => {
    if (!safetyNumber) return;
    try {
      await navigator.clipboard.writeText(safetyNumber);
      setCopiedFp(true);
      setTimeout(() => setCopiedFp(false), 1800);
    } catch {
      // Ignore
    }
  }, [safetyNumber]);

  const handleVerifySubmit = useCallback(() => {
    const normalizedInput = theirFingerprint.trim().replace(/\s+/g, "").toUpperCase();
    const normalizedExpected = safetyNumber.replace(/\s+/g, "").toUpperCase();
    if (!normalizedInput) return;
    if (normalizedInput === normalizedExpected) {
      setVerified(true);
      setVerifyMismatch(false);
    } else {
      setVerified(false);
      setVerifyMismatch(true);
    }
  }, [theirFingerprint, safetyNumber]);

  const filteredChats = useMemo(() => {
    const q = searchOrPaste.trim().toLowerCase();
    if (!q || q.startsWith("uqz1.")) return [];
    return chats.filter(
      (c) =>
        c.alias.toLowerCase().includes(q) ||
        c.recipientPubKey.toLowerCase().includes(q),
    );
  }, [chats, searchOrPaste]);

  const parsedPreview = useMemo(() => {
    const trimmed = shareIdInput.trim();
    if (!trimmed.startsWith("uqz1.")) return null;
    const parsed = parseShareKey(trimmed, myShareId || undefined);
    if (!parsed.ok) return { ok: false as const, reason: parsed.reason };
    return {
      ok: true as const,
      x25519: encodeBytes(parsed.bytes.slice(0, 32)),
      ed25519: encodeBytes(parsed.bytes.slice(32, 64)),
    };
  }, [shareIdInput, myShareId]);

  const navRows: Array<{
    id: AddPersonMode;
    label: string;
    sublabel: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
    testId?: string;
  }> = [
    {
      id: "add",
      label: "Paste Share ID",
      sublabel: "Add by uqz1. ID or key",
      icon: UserPlus,
      testId: "add-person-paste-row",
    },
    {
      id: "scan",
      label: "Scan QR code",
      sublabel: "Use device camera",
      icon: Camera,
    },
    {
      id: "upload",
      label: "Upload QR screenshot",
      sublabel: "Decode from image file",
      icon: Upload,
    },
    {
      id: "myid",
      label: "My Share ID",
      sublabel: "Copy or show QR code",
      icon: QrCode,
      testId: "add-person-myid-row",
    },
    {
      id: "pending",
      label: "Pending requests",
      sublabel: pendingRequests.length
        ? `${pendingRequests.length} waiting`
        : "No pending requests",
      icon: UserCheck,
      badge: pendingRequests.length || undefined,
    },
  ];

  return (
    <section
      aria-label="Add Person"
      className="flex h-full min-h-0 w-full flex-1 flex-col md:flex-row bg-[var(--canvas)] text-[var(--text-primary)]"
    >
      {/* Left Pane: Wordmark, Search/Paste, Green Outline Heading, Inline Rows */}
      <aside className="flex w-full md:w-[320px] lg:w-[360px] shrink-0 flex-col border-b md:border-b-0 md:border-r border-[var(--border)] bg-[var(--sidebar)]">
        <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-4">
          <div className="font-mono text-base font-bold tracking-[0.18em] text-[var(--text-primary)] select-none">
            UQ<span className="text-[var(--accent)]">Z</span>ERA
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Add Person"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-secondary)] transition-colors hover:bg-[var(--hover)] hover:text-[var(--text-primary)]"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="p-4 space-y-4 overflow-y-auto custom-scrollbar flex-1">
          {/* Paste Share ID or search */}
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="text"
              value={searchOrPaste}
              onChange={(e) => handleSearchOrPasteChange(e.target.value)}
              placeholder="Paste Share ID or search"
              aria-label="Paste Share ID or search"
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] py-2.5 pl-9 pr-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none transition-colors focus:border-[var(--accent)]"
            />
          </div>

          {/* Search matches with one-click jump to chat */}
          {filteredChats.length > 0 && (
            <div className="space-y-1.5">
              <p className="px-1 font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                Existing Contacts
              </p>
              {filteredChats.map((chat) => (
                <button
                  key={chat.id}
                  type="button"
                  onClick={() => handleJumpToChat(chat.id)}
                  className="flex w-full items-center justify-between rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-left transition-colors hover:border-[var(--accent)] hover:bg-[var(--hover)]"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-[var(--text-primary)]">
                      {chat.alias}
                    </p>
                    <p className="truncate font-mono text-[11px] text-[var(--text-muted)]">
                      {chat.recipientPubKey.slice(0, 16)}...
                    </p>
                  </div>
                  <span className="ml-2 inline-flex shrink-0 items-center gap-1 text-xs font-medium text-[var(--accent)]">
                    Chat
                    <ArrowRight className="h-3.5 w-3.5" />
                  </span>
                </button>
              ))}
            </div>
          )}

          {/* Green outline Add Person heading */}
          <div className="flex items-center justify-between rounded-xl border border-[var(--accent)] bg-[var(--selected)] px-3.5 py-2.5">
            <div className="flex items-center gap-2">
              <UserPlus className="h-4 w-4 text-[var(--accent)]" />
              <h1 className="text-sm font-semibold tracking-tight text-[var(--accent)]">
                Add Person
              </h1>
            </div>
            <button
              type="button"
              data-testid="add-person-paste-cta"
              onClick={() => {
                setFormError(null);
                setAddedChat(null);
                setMode("add");
              }}
              className="text-xs font-medium text-[var(--accent)] hover:underline"
            >
              Add Contact
            </button>
          </div>

          {/* Inline rows */}
          <nav aria-label="Add Person actions" className="space-y-1.5">
            {navRows.map((row) => {
              const Icon = row.icon;
              const active = mode === row.id;
              return (
                <button
                  key={row.id}
                  type="button"
                  data-testid={row.testId}
                  onClick={() => {
                    setMode(row.id);
                    setFormError(null);
                    setUploadError(null);
                  }}
                  className={`flex w-full items-center gap-3 rounded-xl border px-3.5 py-3 text-left transition-colors ${
                    active
                      ? "border-[var(--accent)] bg-[var(--selected)] text-[var(--text-primary)]"
                      : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-primary)] hover:bg-[var(--hover)]"
                  }`}
                >
                  <div
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${
                      active
                        ? "border-[var(--accent)] bg-[var(--selected)] text-[var(--accent)]"
                        : "border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-secondary)]"
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-medium">{row.label}</span>
                      {row.badge !== undefined && (
                        <span className="rounded-full bg-[var(--accent)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--on-accent)]">
                          {row.badge}
                        </span>
                      )}
                    </div>
                    <p className="truncate text-xs text-[var(--text-secondary)]">
                      {row.sublabel}
                    </p>
                  </div>
                </button>
              );
            })}
          </nav>
        </div>
      </aside>

      {/* Right Canvas */}
      <main className="flex flex-1 min-h-0 flex-col overflow-y-auto custom-scrollbar bg-[var(--canvas)] p-6">
        <div className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center">
          {/* Empty State with 4 compact CTAs */}
          {mode === "empty" && (
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 text-center">
              <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl border border-[var(--accent)] bg-[var(--selected)] text-[var(--accent)]">
                <UserPlus className="h-6 w-6" />
              </div>
              <h2 className="text-lg font-semibold text-[var(--text-primary)]">
                Connect with a contact
              </h2>
              <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
                Scan a QR code, upload a QR screenshot, paste a{" "}
                <code className="font-mono text-xs text-[var(--accent)]">uqz1.</code> Share ID, or verify a safety number.
              </p>

              <div className="mt-6 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <button
                  type="button"
                  onClick={() => setMode("scan")}
                  className="flex flex-col items-center justify-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] hover:bg-[var(--hover)]"
                >
                  <Camera className="h-4 w-4 text-[var(--accent)]" />
                  <span>Scan QR</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMode("upload")}
                  className="flex flex-col items-center justify-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] hover:bg-[var(--hover)]"
                >
                  <Upload className="h-4 w-4 text-[var(--accent)]" />
                  <span>Upload QR</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyMyId()}
                  className="flex flex-col items-center justify-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] hover:bg-[var(--hover)]"
                >
                  {copiedId ? (
                    <Check className="h-4 w-4 text-[var(--accent)]" />
                  ) : (
                    <Copy className="h-4 w-4 text-[var(--accent)]" />
                  )}
                  <span>{copiedId ? "Copied" : "Copy my ID"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMode("verify")}
                  className="flex flex-col items-center justify-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] hover:bg-[var(--hover)]"
                >
                  <Shield className="h-4 w-4 text-[var(--accent)]" />
                  <span>Verify key</span>
                </button>
              </div>
            </div>
          )}

          {/* Scan QR Camera View */}
          {mode === "scan" && (
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-semibold text-[var(--text-primary)]">
                    Scan QR code
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Point your camera at a UQZERA Share ID QR code.
                  </p>
                </div>
                {scanning ? (
                  <button
                    type="button"
                    onClick={stopCamera}
                    className="rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--hover)]"
                  >
                    Stop camera
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void startCamera()}
                    className="rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-[var(--on-accent)] hover:bg-[var(--accent-hover)]"
                  >
                    Start camera
                  </button>
                )}
              </div>

              <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] flex items-center justify-center">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  className={`h-full w-full object-cover ${scanning ? "block" : "hidden"}`}
                />
                <canvas ref={canvasRef} className="hidden" />
                {!scanning && (
                  <div className="flex flex-col items-center gap-2 p-6 text-center">
                    <Camera className="h-8 w-8 text-[var(--text-muted)]" />
                    <p className="text-sm text-[var(--text-secondary)]">
                      Camera preview is paused.
                    </p>
                  </div>
                )}
              </div>

              {cameraError && (
                <div className="flex items-start gap-2.5 rounded-xl border border-[var(--danger)] bg-[var(--danger-bg)] p-3 text-xs text-[var(--danger)]">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <div className="space-y-1">
                    <p>{cameraError}</p>
                    <button
                      type="button"
                      onClick={() => setMode("upload")}
                      className="font-medium underline"
                    >
                      Switch to Upload QR screenshot
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Upload QR Screenshot View */}
          {mode === "upload" && (
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 space-y-4">
              <div>
                <h2 className="text-base font-semibold text-[var(--text-primary)]">
                  Upload QR screenshot
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  Select a PNG, JPG, or WebP image containing a contact&apos;s QR code.
                </p>
              </div>

              <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--surface-subtle)] px-6 py-10 text-center transition-colors hover:border-[var(--accent)]">
                {decoding ? (
                  <>
                    <Loader2 className="h-7 w-7 animate-spin text-[var(--accent)]" />
                    <span className="text-sm text-[var(--text-secondary)]">
                      Decoding QR code...
                    </span>
                  </>
                ) : (
                  <>
                    <Upload className="h-7 w-7 text-[var(--accent)]" />
                    <span className="text-sm font-medium text-[var(--text-primary)]">
                      Choose QR image
                    </span>
                    <span className="text-xs text-[var(--text-muted)]">
                      Decoded locally in your browser
                    </span>
                  </>
                )}
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handleFileUpload(file);
                    e.target.value = "";
                  }}
                />
              </label>

              {uploadError && (
                <div className="flex items-start gap-2 rounded-xl border border-[var(--danger)] bg-[var(--danger-bg)] p-3 text-xs text-[var(--danger)]">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{uploadError}</span>
                </div>
              )}
            </div>
          )}

          {/* My Share ID View */}
          {mode === "myid" && (
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 space-y-5">
              <div>
                <h2 className="text-base font-semibold text-[var(--text-primary)]">
                  My Share ID
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  Share this ID or QR code so others can add you directly.
                </p>
              </div>

              {myShareId ? (
                <>
                  <div className="flex justify-center">
                    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
                      <BoxQRCode payload={myShareId} size={180} />
                    </div>
                  </div>
                  <div className="flex items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2.5">
                    <code
                      data-testid="add-person-share-id"
                      className="flex-1 truncate font-mono text-xs text-[var(--text-primary)]"
                    >
                      {myShareId}
                    </code>
                    <button
                      type="button"
                      onClick={() => void handleCopyMyId()}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-[var(--on-accent)] hover:bg-[var(--accent-hover)]"
                    >
                      {copiedId ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      {copiedId ? "Copied" : "Copy"}
                    </button>
                  </div>
                </>
              ) : (
                <div className="flex items-center justify-center gap-2 py-4 text-sm text-[var(--text-secondary)]">
                  <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" aria-hidden="true" />
                  <span>Preparing your Share ID…</span>
                </div>
              )}
            </div>
          )}

          {/* Pending Requests View */}
          {mode === "pending" && (
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 space-y-4">
              <div>
                <h2 className="text-base font-semibold text-[var(--text-primary)]">
                  Pending requests
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  Assign a nickname to accept an incoming contact request.
                </p>
              </div>

              {pendingRequests.length === 0 ? (
                <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] p-6 text-center text-sm text-[var(--text-muted)]">
                  No pending contact requests.
                </div>
              ) : (
                <div className="space-y-3">
                  {pendingRequests.map((req) => {
                    const key = req.senderEncryptionPubKey;
                    const nick = pendingNicknames[key] ?? "";
                    const busy = pendingBusyKey === key;
                    return (
                      <div
                        key={key}
                        className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] p-4 space-y-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <code className="truncate font-mono text-xs text-[var(--text-secondary)]">
                            {key.slice(0, 24)}...
                          </code>
                          <button
                            type="button"
                            onClick={() => dismissPendingRequest(key)}
                            className="text-xs text-[var(--text-muted)] hover:text-[var(--danger)]"
                          >
                            Dismiss
                          </button>
                        </div>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            maxLength={40}
                            value={nick}
                            onChange={(e) =>
                              setPendingNicknames((prev) => ({
                                ...prev,
                                [key]: e.target.value,
                              }))
                            }
                            placeholder="Nickname"
                            className="flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                          />
                          <button
                            type="button"
                            disabled={busy || !nick.trim()}
                            onClick={async () => {
                              setPendingBusyKey(key);
                              try {
                                await acceptPendingRequest(key, nick.trim());
                                showToast?.({
                                  id: "request-accepted",
                                  message: `${nick.trim()} accepted.`,
                                  type: "success",
                                });
                              } finally {
                                setPendingBusyKey(null);
                              }
                            }}
                            className="rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--on-accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50"
                          >
                            {busy ? "Saving..." : "Accept"}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Direct Add / Paste uqz1.* Share ID View */}
          {mode === "add" && (
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 space-y-4">
              <div>
                <h2 className="text-base font-semibold text-[var(--text-primary)]">
                  Add Contact
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  Paste a <code className="font-mono text-[var(--accent)]">uqz1.</code> Share ID to derive X25519 + Ed25519 keys.
                </p>
              </div>

              {addedChat ? (
                <div className="rounded-xl border border-[var(--accent)] bg-[var(--selected)] p-4 space-y-3">
                  <div className="flex items-center gap-2 text-sm font-semibold text-[var(--accent)]">
                    <Check className="h-4 w-4" />
                    <span>{addedChat.alias} added</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => handleJumpToChat(addedChat.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--on-accent)] hover:bg-[var(--accent-hover)]"
                    >
                      <MessageSquare className="h-3.5 w-3.5" />
                      Jump to chat
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setVerifyTargetKey(addedChat.pubKey);
                        setVerifyTargetAlias(addedChat.alias);
                        setMode("verify");
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-4 py-2 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent)]"
                    >
                      <Shield className="h-3.5 w-3.5 text-[var(--accent)]" />
                      Verify key
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <label className="block space-y-1.5">
                    <span className="text-xs font-medium text-[var(--text-secondary)]">
                      Contact Share ID
                    </span>
                    <input
                      data-testid="add-person-paste-input"
                      type="text"
                      value={shareIdInput}
                      onChange={(e) => {
                        setShareIdInput(e.target.value);
                        setFormError(null);
                      }}
                      placeholder="uqz1...."
                      className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2.5 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent)]"
                    />
                  </label>

                  {parsedPreview?.ok && (
                    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] p-3 font-mono text-[11px] text-[var(--text-secondary)] space-y-1">
                      <div className="truncate">
                        <span className="text-[var(--accent)]">X25519:</span>{" "}
                        {parsedPreview.x25519}
                      </div>
                      <div className="truncate">
                        <span className="text-[var(--accent)]">Ed25519:</span>{" "}
                        {parsedPreview.ed25519}
                      </div>
                    </div>
                  )}

                  <label className="block space-y-1.5">
                    <span className="text-xs font-medium text-[var(--text-secondary)]">
                      Nickname
                    </span>
                    <input
                      data-testid="add-person-nickname-input"
                      type="text"
                      maxLength={40}
                      value={nicknameInput}
                      onChange={(e) => {
                        setNicknameInput(e.target.value);
                        setFormError(null);
                      }}
                      placeholder="How you know them"
                      className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent)]"
                    />
                  </label>

                  {formError && (
                    <p className="text-xs text-[var(--danger)]">{formError}</p>
                  )}

                  <button
                    data-testid="add-person-save"
                    type="button"
                    disabled={saving}
                    onClick={() => void handleSaveContact()}
                    className="w-full rounded-xl bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-[var(--on-accent)] transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-50"
                  >
                    {saving ? "Saving..." : "Save Contact"}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Inline Safety-Number Verification View */}
          {mode === "verify" && (
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 space-y-4">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--accent)] bg-[var(--selected)] text-[var(--accent)]">
                  {verified ? <Check className="h-5 w-5" /> : <Shield className="h-5 w-5" />}
                </div>
                <div>
                  <h2 className="text-base font-semibold text-[var(--text-primary)]">
                    {verified ? "Safety Number Verified" : "Verify Safety Number"}
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {verifyTargetAlias
                      ? `Compare fingerprint for ${verifyTargetAlias}`
                      : "Compare safety numbers out-of-band to confirm identity."}
                  </p>
                </div>
              </div>

              {chats.length > 0 && (
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[var(--text-secondary)]">
                    Contact
                  </span>
                  <select
                    value={activeVerifyPubKey}
                    onChange={(e) => {
                      const chosen = chats.find((c) => c.recipientPubKey === e.target.value);
                      setVerifyTargetKey(e.target.value);
                      setVerifyTargetAlias(chosen?.alias ?? "");
                      setVerified(false);
                      setVerifyMismatch(false);
                    }}
                    className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                  >
                    {chats.map((c) => (
                      <option key={c.id} value={c.recipientPubKey}>
                        {c.alias}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] p-4">
                <div className="mb-2 flex items-center justify-between">
                  <span className="font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                    Safety Number
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyFingerprint()}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-[var(--accent)] hover:bg-[var(--hover)]"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    {copiedFp ? "Copied" : "Copy"}
                  </button>
                </div>
                <code className="block break-all font-mono text-sm tracking-wider text-[var(--text-primary)]">
                  {safetyNumber || "No key selected"}
                </code>
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Their Safety Number
                </label>
                <textarea
                  rows={2}
                  value={theirFingerprint}
                  onChange={(e) => {
                    setTheirFingerprint(e.target.value);
                    setVerified(false);
                    setVerifyMismatch(false);
                  }}
                  placeholder="Paste their safety number to compare"
                  className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent)]"
                />
                {verifyMismatch && (
                  <p className="text-xs text-[var(--danger)]">
                    Safety numbers do not match. Do not trust this channel until confirmed.
                  </p>
                )}
                {verified && (
                  <p className="text-xs font-medium text-[var(--accent)]">
                    Safety numbers match. Keys verified.
                  </p>
                )}
                <button
                  type="button"
                  disabled={!theirFingerprint.trim() || !safetyNumber}
                  onClick={handleVerifySubmit}
                  className="w-full rounded-xl bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-[var(--on-accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50"
                >
                  Verify
                </button>
              </div>
            </div>
          )}
        </div>
      </main>
    </section>
  );
}
