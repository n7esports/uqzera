"use client";

import React, { useState, useRef, useEffect, useCallback, useMemo } from "react";
import { motion } from "framer-motion";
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
  ChevronRight,
  KeyRound,
  ClipboardPaste,
} from "lucide-react";
import { useChatStore } from "../../store/useChatStore";
import { useVaultStore } from "../../store/useVaultStore";
import { decodeBytes, encodeBytes } from "../../lib/protocol";
import { parseShareKey } from "../../lib/contracts/shareKey";
import { buildShareId } from "../../lib/shareId";
import { copyWithAutoClear } from "../../lib/securityHardening";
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

type ShareIdValidation =
  | { status: "ready"; x25519: string; ed25519: string }
  | {
      status: "duplicate";
      existingId: string;
      existingAlias: string;
      x25519: string;
      ed25519: string;
    }
  | { status: "self" }
  | { status: "incomplete"; length: number }
  | { status: "invalid" };

const SHARE_ID_EXPECTED_LENGTH = 133;
const EMPTY_PENDING_REQUESTS: Array<{ senderEncryptionPubKey: string }> = [];

function formatFingerprint(pubKey: string): string {
  const raw = pubKey.slice(0, 32).toUpperCase();
  return raw.match(/.{1,4}/g)?.join(" ") ?? raw;
}

function getAliasInitials(alias: string): string {
  const words = alias.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

function analyzeShareId(
  raw: string,
  myShareId: string,
  chats: Array<{ id: string; alias: string; recipientPubKey: string }>,
): ShareIdValidation | null {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("uqz1.")) return null;

  const parsed = parseShareKey(trimmed, myShareId || undefined);
  if (parsed.ok) {
    const x25519 = encodeBytes(parsed.bytes.slice(0, 32));
    const ed25519 = encodeBytes(parsed.bytes.slice(32, 64));
    const existing = chats.find((c) => c.recipientPubKey === x25519);
    if (existing) {
      return {
        status: "duplicate",
        existingId: existing.id,
        existingAlias: existing.alias,
        x25519,
        ed25519,
      };
    }
    return { status: "ready", x25519, ed25519 };
  }

  if (parsed.reason === "self") {
    return { status: "self" };
  }

  if (
    trimmed.length < SHARE_ID_EXPECTED_LENGTH &&
    /^uqz1\.[0-9a-fA-F]*$/.test(trimmed)
  ) {
    return { status: "incomplete", length: trimmed.length };
  }

  return { status: "invalid" };
}

export default function AddPersonWorkspace({
  initialMode = "empty",
  initialVerifyPubKey,
  initialVerifyAlias,
  onClose,
  onJumpToChat,
}: AddPersonWorkspaceProps) {
  const chats = useChatStore((s) => s.chats);
  const pendingRequests = useChatStore((s) => s.pendingRequests) ?? EMPTY_PENDING_REQUESTS;
  const pendingGroupInvites = useChatStore((s) => s.pendingGroupInvites);
  const addContact = useChatStore((s) => s.addContact);
  const acceptPendingRequest = useChatStore((s) => s.acceptPendingRequest);
  const dismissPendingRequest = useChatStore((s) => s.dismissPendingRequest);
  const acceptGroupInvite = useChatStore((s) => s.acceptGroupInvite);
  const declineGroupInvite = useChatStore((s) => s.declineGroupInvite);
  const setActiveChat = useChatStore((s) => s.setActiveChat);
  const showToast = useChatStore((s) => s.showToast);
  const identity = useVaultStore((s) => s.identity);
  const initializeVault = useVaultStore((s) => s.initializeVault);
  const resetLocalIdentity = useVaultStore((s) => s.resetLocalIdentity);
  const initError = useVaultStore((s) => s.initError);
  const initErrorCode = useVaultStore((s) => s.initErrorCode);
  const [resettingIdentity, setResettingIdentity] = useState(false);

  useEffect(() => {
    if (!identity && !initError) {
      void initializeVault().catch(() => {});
    }
  }, [identity, initError, initializeVault]);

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
  const [isDragging, setIsDragging] = useState(false);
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

  const [highContrastQr, setHighContrastQr] = useState(false);
  const scanTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const detectorRef = useRef<{
    detect: (_img: ImageData) => Promise<Array<{ rawValue: string }>>;
  } | null>(null);

  const stopCamera = useCallback(() => {
    scanningRef.current = false;
    if (animationRef.current) {
      cancelAnimationFrame(animationRef.current);
      animationRef.current = undefined;
    }
    if (scanTimerRef.current) {
      clearTimeout(scanTimerRef.current);
      scanTimerRef.current = null;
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

  const extractShareIdPayload = useCallback((raw: string): string | null => {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    // Direct uqz1.<128 hex> match (case-insensitive, works inside URLs, query params, or text)
    const uqzMatch = trimmed.match(/(uqz1\.[0-9a-fA-F]{128})/);
    if (uqzMatch) return uqzMatch[1].toLowerCase();
    // JSON payload fallback: { shareId / id / key }
    if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
      try {
        const parsed = JSON.parse(trimmed) as Record<string, unknown>;
        for (const k of ["shareId", "share_id", "id", "key", "pubKey"]) {
          if (typeof parsed[k] === "string") {
            const inner = parsed[k].trim();
            const m = inner.match(/(uqz1\.[0-9a-fA-F]{128})/);
            if (m) return m[1].toLowerCase();
          }
        }
      } catch {
        // Not valid JSON
      }
    }
    return trimmed;
  }, []);

  const handleDecodedPayload = useCallback(
    (raw: string) => {
      const extracted = extractShareIdPayload(raw);
      if (!extracted) {
        setCameraError("QR code did not contain a valid UQZERA Share ID.");
        return;
      }
      setShareIdInput(extracted);
      setFormError(null);
      setUploadError(null);
      setCameraError(null);
      setAddedChat(null);
      stopCamera();
      setMode("add");
    },
    [extractShareIdPayload, stopCamera],
  );

  const scheduleNextScan = useCallback((fn: () => void) => {
    if (!scanningRef.current) return;
    scanTimerRef.current = setTimeout(() => {
      scanTimerRef.current = null;
      fn();
    }, 150);
  }, []);

  const scanFrame = useCallback(() => {
    if (!scanningRef.current || !videoRef.current || !canvasRef.current) return;
    const video = videoRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });

    if (video.readyState >= 2 && ctx && video.videoWidth > 0 && video.videoHeight > 0) {
      const vw = video.videoWidth;
      const vh = video.videoHeight;
      const scale = Math.min(1, 640 / Math.max(vw, vh));
      const dw = Math.max(1, Math.round(vw * scale));
      const dh = Math.max(1, Math.round(vh * scale));
      canvas.width = dw;
      canvas.height = dh;
      ctx.drawImage(video, 0, 0, dw, dh);
      const fullFrame = ctx.getImageData(0, 0, dw, dh);

      const code = jsQR(fullFrame.data, dw, dh, {
        inversionAttempts: "attemptBoth",
      });
      if (code?.data) {
        handleDecodedPayload(code.data);
        return;
      }

      // Centered square ROI crop fallback for distant/small QR codes
      const side = Math.min(dw, dh);
      const roiSize = Math.round(side * 0.72);
      if (roiSize >= 120) {
        const rx = Math.floor((dw - roiSize) / 2);
        const ry = Math.floor((dh - roiSize) / 2);
        const roiData = ctx.getImageData(rx, ry, roiSize, roiSize);
        const roiCode = jsQR(roiData.data, roiSize, roiSize, {
          inversionAttempts: "attemptBoth",
        });
        if (roiCode?.data) {
          handleDecodedPayload(roiCode.data);
          return;
        }
      }

      if (typeof window !== "undefined" && "BarcodeDetector" in window) {
        try {
          if (!detectorRef.current) {
            const DetectorCtor = (window as unknown as {
              BarcodeDetector: new (_opts: { formats: string[] }) => {
                detect: (_img: ImageData) => Promise<Array<{ rawValue: string }>>;
              };
            }).BarcodeDetector;
            detectorRef.current = new DetectorCtor({ formats: ["qr_code"] });
          }
          detectorRef.current
            .detect(fullFrame)
            .then((codes) => {
              if (codes.length > 0 && codes[0].rawValue) {
                handleDecodedPayload(codes[0].rawValue);
              } else {
                scheduleNextScan(scanFrame);
              }
            })
            .catch(() => {
              scheduleNextScan(scanFrame);
            });
          return;
        } catch {
          // Fall through to throttled jsQR loop
        }
      }
    }

    scheduleNextScan(scanFrame);
  }, [handleDecodedPayload, scheduleNextScan]);

  const startCamera = useCallback(async () => {
    setCameraError(null);
    if (typeof window !== "undefined" && !window.isSecureContext && window.location.hostname !== "localhost") {
      setCameraError("Camera access requires HTTPS. Upload a QR screenshot instead.");
      return;
    }
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setCameraError("Camera API is unavailable in this browser. Upload a QR screenshot instead.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
      });
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.setAttribute("playsinline", "true");
        videoRef.current.muted = true;
        await videoRef.current.play().catch(() => undefined);
        scanningRef.current = true;
        setScanning(true);
        scheduleNextScan(scanFrame);
      } else {
        stream.getTracks().forEach((t) => t.stop());
      }
    } catch (err) {
      const message =
        err instanceof DOMException && err.name === "NotAllowedError"
          ? "Camera permission denied. Allow camera access in browser settings or upload a QR screenshot."
          : err instanceof DOMException && err.name === "NotFoundError"
            ? "No camera device found. Upload a QR screenshot instead."
            : "Unable to access camera. Check device permissions or upload a QR screenshot.";
      setCameraError(message);
    }
  }, [scanFrame, scheduleNextScan]);

  const handleFileUpload = useCallback(
    async (file: File) => {
      const mime = (file.type || "").toLowerCase();
      const lowerName = (file.name || "").toLowerCase();
      if (
        mime === "image/svg+xml" ||
        lowerName.endsWith(".svg") ||
        lowerName.endsWith(".svgz") ||
        (mime && !/^image\/(?:png|jpeg|webp|gif|avif|bmp)$/i.test(mime))
      ) {
        setUploadError("Unsupported image format. Please upload a PNG, JPEG, or WebP QR screenshot.");
        return;
      }
      setDecoding(true);
      setUploadError(null);
      const objectUrl = URL.createObjectURL(file);
      try {
        const img = document.createElement("img");
        await new Promise<void>((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = () =>
            reject(new Error("Unreadable image file. Please choose a valid PNG, JPEG, or WebP screenshot."));
          img.src = objectUrl;
        });

        const naturalW = img.naturalWidth || img.width;
        const naturalH = img.naturalHeight || img.height;
        if (!naturalW || !naturalH) {
          throw new Error("Unreadable image dimensions.");
        }

        const boostContrast = (data: Uint8ClampedArray): Uint8ClampedArray => {
          const out = new Uint8ClampedArray(data.length);
          for (let i = 0; i < data.length; i += 4) {
            const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
            const v = lum > 128 ? 255 : 0;
            out[i] = v;
            out[i + 1] = v;
            out[i + 2] = v;
            out[i + 3] = 255;
          }
          return out;
        };

        const decodeAtMaxDim = async (
          maxDim: number,
          applyContrastBoost: boolean,
        ): Promise<string | null> => {
          const scale = Math.min(1, maxDim / Math.max(naturalW, naturalH));
          const width = Math.max(1, Math.round(naturalW * scale));
          const height = Math.max(1, Math.round(naturalH * scale));
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d", { willReadFrequently: true });
          if (!ctx) throw new Error("Canvas context unavailable.");
          ctx.fillStyle = "#FFFFFF";
          ctx.fillRect(0, 0, width, height);
          ctx.drawImage(img, 0, 0, width, height);
          const imageData = ctx.getImageData(0, 0, width, height);
          const pixels = applyContrastBoost ? boostContrast(imageData.data) : imageData.data;

          const qrResult = jsQR(pixels, width, height, {
            inversionAttempts: "attemptBoth",
          });
          if (qrResult?.data) return qrResult.data;

          if (!applyContrastBoost && typeof window !== "undefined" && "BarcodeDetector" in window) {
            try {
              const DetectorCtor = (window as unknown as {
                BarcodeDetector: new (_opts: { formats: string[] }) => {
                  detect: (_img: ImageData) => Promise<Array<{ rawValue: string }>>;
                };
              }).BarcodeDetector;
              const detector = new DetectorCtor({ formats: ["qr_code"] });
              const codes = await detector.detect(imageData);
              if (codes.length > 0 && codes[0].rawValue) {
                return codes[0].rawValue;
              }
            } catch {
              // Ignore detector errors and fall back to next pass
            }
          }
          return null;
        };

        // Multi-scale passes: 1600px -> 960px -> 640px, then contrast-boosted 960px.
        let decoded = await decodeAtMaxDim(1600, false);
        if (!decoded && Math.max(naturalW, naturalH) > 960) {
          decoded = await decodeAtMaxDim(960, false);
        }
        if (!decoded && Math.max(naturalW, naturalH) > 640) {
          decoded = await decodeAtMaxDim(640, false);
        }
        if (!decoded) {
          decoded = await decodeAtMaxDim(960, true);
        }

        if (decoded) {
          handleDecodedPayload(decoded);
        } else {
          setUploadError("No QR code found in this image. Try cropping closer or using a clearer screenshot.");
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
        if (!currentIdentity) {
          await initializeVault();
          currentIdentity = useVaultStore.getState().identity;
        }
      } catch {
        setFormError("Could not initialize local device keys. Please retry.");
        return;
      }
      if (!currentIdentity) {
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
    const { copied } = await copyWithAutoClear(myShareId);
    if (copied) {
      setCopiedId(true);
      showToast?.({
        id: "share-id-copied",
        message: "Share ID copied.",
        type: "success",
      });
      setTimeout(() => setCopiedId(false), 1800);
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
    const { copied } = await copyWithAutoClear(safetyNumber);
    if (copied) {
      setCopiedFp(true);
      setTimeout(() => setCopiedFp(false), 1800);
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

  const searchValidation = useMemo(
    () => analyzeShareId(searchOrPaste, myShareId, chats),
    [searchOrPaste, myShareId, chats],
  );

  const inputValidation = useMemo(
    () => analyzeShareId(shareIdInput, myShareId, chats),
    [shareIdInput, myShareId, chats],
  );

  const handlePasteClipboardToForm = useCallback(async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text) return;
      const trimmed = text.trim();
      setShareIdInput(trimmed);
      setFormError(null);
      setAddedChat(null);
    } catch {
      // Clipboard read may require permission; keep input interactive
    }
  }, []);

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
      {/* Left Pane: Wordmark, Search/Paste + Live Validation Pill, Add Person Header, Quick-Action Cards */}
      <aside className="flex w-full md:w-[328px] lg:w-[364px] shrink-0 flex-col border-b md:border-b-0 md:border-r border-[var(--border)] bg-[var(--sidebar)]">
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-[var(--border)] px-5">
          <div className="flex items-center gap-2.5 select-none">
            <span className="font-mono text-base font-bold tracking-[0.18em] text-[var(--text-primary)]">
              UQ<span className="text-[var(--accent)]">Z</span>ERA
            </span>
            <span className="rounded-full border border-[var(--border)] bg-[var(--surface-subtle)] px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
              Contacts
            </span>
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Add Person"
              className="flex h-8 w-8 items-center justify-center rounded-lg border-0 bg-transparent text-[var(--text-secondary)] transition-colors hover:bg-[var(--hover)] hover:text-[var(--text-primary)]"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="p-4 space-y-3.5 overflow-y-auto custom-scrollbar flex-1">
          {/* Paste Share ID or search + instant live validation pill */}
          <div className="space-y-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="text"
                value={searchOrPaste}
                onChange={(e) => handleSearchOrPasteChange(e.target.value)}
                placeholder="Paste Share ID or search"
                aria-label="Paste Share ID or search"
                className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] py-2.5 pl-9 pr-8 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none transition-colors focus:border-[var(--accent)]"
              />
              {searchOrPaste && (
                <button
                  type="button"
                  onClick={() => setSearchOrPaste("")}
                  aria-label="Clear search or Share ID"
                  className="absolute right-2 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md border-0 bg-transparent text-[var(--text-muted)] transition-colors hover:bg-[var(--hover)] hover:text-[var(--text-primary)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {searchValidation && (
              <div
                data-testid="add-person-live-validation"
                role="status"
                aria-live="polite"
                className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
                  searchValidation.status === "ready"
                    ? "border-[var(--bubble-out-border)] bg-[var(--selected)] text-[var(--accent)]"
                    : searchValidation.status === "duplicate"
                      ? "border-[var(--border-strong)] bg-[var(--surface)] text-[var(--text-primary)]"
                      : searchValidation.status === "incomplete"
                        ? "border-[var(--warning)]/35 bg-[var(--warning-bg)] text-[var(--warning)]"
                        : "border-[var(--danger)]/35 bg-[var(--danger-bg)] text-[var(--danger)]"
                }`}
              >
                <div className="flex min-w-0 items-center gap-1.5">
                  {searchValidation.status === "ready" ? (
                    <>
                      <Check className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate font-medium">
                        X25519 + Ed25519 keys ready
                      </span>
                    </>
                  ) : searchValidation.status === "duplicate" ? (
                    <>
                      <UserCheck className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                      <span className="truncate">
                        Already added as {searchValidation.existingAlias}
                      </span>
                    </>
                  ) : searchValidation.status === "self" ? (
                    <>
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">This is your own Share ID</span>
                    </>
                  ) : searchValidation.status === "incomplete" ? (
                    <>
                      <KeyRound className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate font-mono text-[11px]">
                        {searchValidation.length}/{SHARE_ID_EXPECTED_LENGTH} chars · paste full uqz1. ID
                      </span>
                    </>
                  ) : (
                    <>
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">Invalid uqz1. Share ID format</span>
                    </>
                  )}
                </div>

                {searchValidation.status === "duplicate" && (
                  <button
                    type="button"
                    onClick={() => handleJumpToChat(searchValidation.existingId)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[var(--accent)] px-2 py-1 text-[11px] font-semibold text-[var(--on-accent)] transition-colors hover:bg-[var(--accent-hover)]"
                  >
                    Open
                    <ArrowRight className="h-3 w-3" />
                  </button>
                )}
              </div>
            )}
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
                  className="flex w-full items-center justify-between gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-left transition-colors hover:border-[var(--accent)] hover:bg-[var(--hover)]"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--bubble-out-border)] bg-[var(--selected)] font-mono text-xs font-semibold text-[var(--accent)]">
                      {getAliasInitials(chat.alias)}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-[var(--text-primary)]">
                        {chat.alias}
                      </p>
                      <p className="truncate font-mono text-[11px] text-[var(--text-muted)]">
                        {chat.recipientPubKey.slice(0, 16)}...
                      </p>
                    </div>
                  </div>
                  <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-[var(--accent)]">
                    Chat
                    <ArrowRight className="h-3.5 w-3.5" />
                  </span>
                </button>
              ))}
            </div>
          )}

          {/* Emerald Add Person heading bar (desktop only; hidden on mobile so 5-icon row sits directly below input) */}
          <div
            data-testid="add-person-desktop-banner"
            className="hidden md:flex items-center justify-between rounded-xl border border-[var(--accent-border)] bg-[var(--selected)] px-3.5 py-2.5"
          >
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
              className="rounded-lg px-2 py-0.5 text-xs font-semibold text-[var(--accent)] transition-colors hover:bg-[var(--hover)]"
            >
              Add Contact
            </button>
          </div>

          {/* Mobile (< md) compact 5-icon horizontal action row */}
          <nav
            aria-label="Mobile contact actions"
            data-testid="mobile-contacts-action-bar"
            className="grid grid-cols-5 gap-2 md:hidden"
          >
            {navRows.map((row) => {
              const Icon = row.icon;
              const active = mode === row.id;
              return (
                <button
                  key={`mobile-${row.id}`}
                  type="button"
                  data-testid={`mobile-contact-action-${row.id}`}
                  aria-label={row.label}
                  aria-pressed={active}
                  title={row.label}
                  onClick={() => {
                    setMode(row.id);
                    setFormError(null);
                    setUploadError(null);
                  }}
                  className={`relative flex h-12 min-h-[44px] items-center justify-center rounded-xl border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                    active
                      ? "border-[var(--accent-border)] bg-[var(--selected)] text-[var(--accent)]"
                      : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:bg-[var(--hover)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <Icon className="h-5 w-5" aria-hidden="true" />
                  {row.badge !== undefined && row.badge > 0 && (
                    <span
                      data-testid="mobile-pending-badge"
                      className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[var(--accent)] px-1 font-mono text-[10px] font-bold tabular-nums text-[var(--on-accent)]"
                    >
                      {row.badge > 99 ? "99+" : row.badge}
                    </span>
                  )}
                  {active && (
                    <motion.span
                      layoutId="contacts-mobile-active-bar"
                      aria-hidden="true"
                      className="absolute bottom-0 left-2.5 right-2.5 h-[2px] rounded-full bg-[var(--accent)]"
                      transition={{ type: "spring", stiffness: 440, damping: 34 }}
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Desktop (>= md) vertical quick-action list with sliding 2px emerald left accent bar */}
          <nav aria-label="Add Person actions" className="hidden md:block space-y-1.5">
            {navRows.map((row) => {
              const Icon = row.icon;
              const active = mode === row.id;
              return (
                <button
                  key={row.id}
                  type="button"
                  data-testid={row.testId}
                  aria-pressed={active}
                  onClick={() => {
                    setMode(row.id);
                    setFormError(null);
                    setUploadError(null);
                  }}
                  className={`group relative flex w-full items-center gap-3 overflow-hidden rounded-xl border px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                    active
                      ? "border-[var(--border-strong)] bg-[var(--selected)] text-[var(--text-primary)]"
                      : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--hover)]"
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="contacts-desktop-active-bar"
                      aria-hidden="true"
                      className="absolute left-0 top-1.5 bottom-1.5 w-[2px] rounded-r bg-[var(--accent)]"
                      transition={{ type: "spring", stiffness: 440, damping: 34 }}
                    />
                  )}
                  <div
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition-colors ${
                      active
                        ? "border-[var(--accent-border)] bg-[var(--surface)] text-[var(--accent)]"
                        : "border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-secondary)] group-hover:text-[var(--accent)]"
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-medium">{row.label}</span>
                      {row.badge !== undefined && (
                        <span className="rounded-full bg-[var(--accent)] px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-[var(--on-accent)]">
                          {row.badge}
                        </span>
                      )}
                    </div>
                    <p className="truncate text-xs text-[var(--text-secondary)]">
                      {row.sublabel}
                    </p>
                  </div>
                  <ChevronRight
                    className={`h-4 w-4 shrink-0 transition-transform ${
                      active
                        ? "translate-x-0.5 text-[var(--accent)]"
                        : "text-[var(--text-muted)] group-hover:translate-x-0.5 group-hover:text-[var(--text-secondary)]"
                    }`}
                  />
                </button>
              );
            })}
          </nav>
        </div>
      </aside>

      {/* Right Canvas with mobile safe-area bottom clearance */}
      <main
        data-testid="contacts-detail-pane"
        className="flex flex-1 min-h-0 flex-col overflow-y-auto custom-scrollbar bg-[var(--canvas)] p-5 sm:p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))]"
      >
        <div className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center">
          {/* Empty State with scannable quick actions */}
          {mode === "empty" && (
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 text-center space-y-5">
              <div>
                <div className="mx-auto mb-3.5 flex h-12 w-12 items-center justify-center rounded-xl border border-[var(--accent)] bg-[var(--selected)] text-[var(--accent)]">
                  <UserPlus className="h-6 w-6" />
                </div>
                <h2 className="text-lg font-semibold tracking-tight text-[var(--text-primary)]">
                  Connect with a contact
                </h2>
                <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
                  Scan a QR code, upload a screenshot, paste a{" "}
                  <code className="rounded bg-[var(--surface-subtle)] px-1.5 py-0.5 font-mono text-xs text-[var(--accent)]">
                    uqz1.
                  </code>{" "}
                  Share ID, or verify a safety number.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <button
                  type="button"
                  onClick={() => setMode("scan")}
                  className="flex flex-col items-center justify-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-3.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] hover:bg-[var(--hover)]"
                >
                  <Camera className="h-4 w-4 text-[var(--accent)]" />
                  <span>Scan QR</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMode("upload")}
                  className="flex flex-col items-center justify-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-3.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] hover:bg-[var(--hover)]"
                >
                  <Upload className="h-4 w-4 text-[var(--accent)]" />
                  <span>Upload QR</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyMyId()}
                  className="flex flex-col items-center justify-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-3.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] hover:bg-[var(--hover)]"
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
                  className="flex flex-col items-center justify-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-3.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] hover:bg-[var(--hover)]"
                >
                  <Shield className="h-4 w-4 text-[var(--accent)]" />
                  <span>Verify key</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-2 border-t border-[var(--border)] pt-4">
                <button
                  type="button"
                  onClick={() => {
                    setFormError(null);
                    setAddedChat(null);
                    setMode("add");
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--on-accent)] transition-colors hover:bg-[var(--accent-hover)]"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  Paste Share ID
                </button>
                <button
                  type="button"
                  onClick={() => setMode("myid")}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-4 py-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] hover:bg-[var(--hover)]"
                >
                  <QrCode className="h-3.5 w-3.5 text-[var(--accent)]" />
                  Show my QR
                </button>
              </div>
            </div>
          )}

          {/* Scan QR Camera View */}
          {mode === "scan" && (
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 space-y-4">
              <div className="flex items-center justify-between gap-3">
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
                    className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--hover)]"
                  >
                    Stop camera
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void startCamera()}
                    className="rounded-xl bg-[var(--accent)] px-3.5 py-1.5 text-xs font-semibold text-[var(--on-accent)] transition-colors hover:bg-[var(--accent-hover)]"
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
                  autoPlay
                  className={`h-full w-full object-cover ${scanning ? "block" : "hidden"}`}
                />
                <canvas ref={canvasRef} className="hidden" />
                {scanning && (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                    <div className="relative h-44 w-44">
                      <span className="absolute left-0 top-0 h-5 w-5 rounded-tl-lg border-l-2 border-t-2 border-[var(--accent)]" />
                      <span className="absolute right-0 top-0 h-5 w-5 rounded-tr-lg border-r-2 border-t-2 border-[var(--accent)]" />
                      <span className="absolute bottom-0 left-0 h-5 w-5 rounded-bl-lg border-b-2 border-l-2 border-[var(--accent)]" />
                      <span className="absolute bottom-0 right-0 h-5 w-5 rounded-br-lg border-b-2 border-r-2 border-[var(--accent)]" />
                    </div>
                  </div>
                )}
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
                <div className="flex items-start gap-2.5 rounded-xl border border-[var(--danger)]/40 bg-[var(--danger-bg)] p-3 text-xs text-[var(--danger)]">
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
                  Drop or select a PNG, JPG, or WebP image containing a contact&apos;s QR code.
                </p>
              </div>

              <label
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  const droppedFile = e.dataTransfer.files?.[0];
                  if (droppedFile) void handleFileUpload(droppedFile);
                }}
                className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-6 py-10 text-center transition-colors ${
                  isDragging
                    ? "border-[var(--accent)] bg-[var(--selected)]"
                    : "border-[var(--border-strong)] bg-[var(--surface-subtle)] hover:border-[var(--accent)]"
                }`}
              >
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
                      Choose or drop QR image
                    </span>
                    <span className="text-xs text-[var(--text-muted)]">
                      Decoded locally in your browser · nothing uploaded
                    </span>
                  </>
                )}
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handleFileUpload(file);
                    e.target.value = "";
                  }}
                />
              </label>

              {uploadError && (
                <div className="flex items-start gap-2 rounded-xl border border-[var(--danger)]/40 bg-[var(--danger-bg)] p-3 text-xs text-[var(--danger)]">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{uploadError}</span>
                </div>
              )}
            </div>
          )}

          {/* My Share ID View */}
          {mode === "myid" && (
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-[var(--text-primary)]">
                    My Share ID
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Share this ID or scan the Emerald QR code so others can add you directly.
                  </p>
                </div>
                <span className="inline-flex items-center gap-1 rounded-full border border-[var(--bubble-out-border)] bg-[var(--selected)] px-2.5 py-1 font-mono text-[10px] font-medium text-[var(--accent)]">
                  <KeyRound className="h-3 w-3" />
                  EC-H · X25519 + Ed25519
                </span>
              </div>

              {myShareId ? (
                <>
                  <div className="flex flex-col items-center gap-3 py-1">
                    <BoxQRCode
                      payload={myShareId}
                      size={212}
                      highContrast={highContrastQr}
                    />
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <p className="font-mono text-[11px] text-[var(--text-muted)]">
                        High error-correction QR · scannable on any camera
                      </p>
                      <button
                        type="button"
                        data-testid="qr-high-contrast-toggle"
                        aria-pressed={highContrastQr}
                        onClick={() => setHighContrastQr((v) => !v)}
                        className={`rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                          highContrastQr
                            ? "border-[var(--accent)] bg-[var(--selected)] text-[var(--accent)]"
                            : "border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:bg-[var(--hover)]"
                        }`}
                      >
                        {highContrastQr ? "High-contrast: On" : "High-contrast mode"}
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2.5">
                    <code
                      data-testid="add-person-share-id"
                      className="flex-1 truncate font-mono text-xs text-[var(--text-primary)] select-all"
                    >
                      {myShareId}
                    </code>
                    <button
                      type="button"
                      onClick={() => void handleCopyMyId()}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-[var(--on-accent)] transition-colors hover:bg-[var(--accent-hover)]"
                    >
                      {copiedId ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      {copiedId ? "Copied" : "Copy"}
                    </button>
                  </div>
                </>
              ) : initError ? (
                <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-4 py-6 text-center text-sm text-[var(--text-secondary)]">
                  <AlertCircle className="h-5 w-5 text-[var(--danger)]" aria-hidden="true" />
                  <p className="max-w-sm text-xs leading-relaxed text-[var(--text-primary)]">
                    {initError}
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      disabled={resettingIdentity}
                      onClick={() => {
                        setResettingIdentity(true);
                        void resetLocalIdentity()
                          .catch(() => {})
                          .finally(() => setResettingIdentity(false));
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 py-1.5 text-xs font-semibold text-[var(--on-accent)] transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-50"
                    >
                      {resettingIdentity ? "Resetting..." : "Reset local identity"}
                    </button>
                    {initErrorCode !== "key_mismatch" && (
                      <button
                        type="button"
                        disabled={resettingIdentity}
                        onClick={() => {
                          void initializeVault().catch(() => {});
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs text-[var(--text-primary)] transition-colors hover:bg-[var(--border)] disabled:opacity-50"
                      >
                        Retry
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-center gap-2 py-6 text-sm text-[var(--text-secondary)]">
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

              {pendingRequests.length === 0 && pendingGroupInvites.length === 0 ? (
                <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] p-6 text-center text-sm text-[var(--text-muted)]">
                  No pending contact or group requests.
                </div>
              ) : (
                <div className="space-y-3">
                  {pendingGroupInvites.map((invite) => (
                    <div
                      key={invite.groupId}
                      data-testid={`inbox-group-invite-${invite.groupId}`}
                      className="rounded-xl border border-[var(--accent-border)] bg-[var(--surface-subtle)] p-4 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <div className="text-xs font-semibold text-[var(--text-primary)]">
                            Group Invite: {invite.groupName}
                          </div>
                          <div className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                            Invited by{" "}
                            <code className="font-mono">
                              {invite.senderPubKey.slice(0, 12)}...{invite.senderPubKey.slice(-4)}
                            </code>{" "}
                            ({invite.memberPubKeys.length + 1} members)
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={async () => {
                            const joined = await acceptGroupInvite(invite.groupId);
                            if (joined) {
                              setActiveChat(joined.id);
                              onJumpToChat?.(joined.id);
                            }
                          }}
                          className="rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-white hover:opacity-90"
                        >
                          Accept Group
                        </button>
                        <button
                          type="button"
                          onClick={() => declineGroupInvite(invite.groupId)}
                          className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--danger)]"
                        >
                          Decline
                        </button>
                      </div>
                    </div>
                  ))}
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
                            className="text-xs text-[var(--text-muted)] transition-colors hover:text-[var(--danger)]"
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
                            className="flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text-primary)] outline-none transition-colors focus:border-[var(--accent)]"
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
                            className="rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--on-accent)] transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-50"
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
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-[var(--text-primary)]">
                    Add Contact
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Paste a{" "}
                    <code className="font-mono text-[var(--accent)]">uqz1.</code>{" "}
                    Share ID to derive X25519 + Ed25519 keys.
                  </p>
                </div>
                {!addedChat && inputValidation?.status === "ready" && (
                  <span
                    data-testid="add-person-key-ready-pill"
                    className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--bubble-out-border)] bg-[var(--selected)] px-2.5 py-1 font-mono text-[10px] font-semibold text-[var(--accent)]"
                  >
                    <Check className="h-3 w-3" />
                    Keys ready
                  </span>
                )}
              </div>

              {addedChat ? (
                <div className="rounded-xl border border-[var(--accent)] bg-[var(--selected)] p-4 space-y-4">
                  <div className="flex items-center gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--accent)] bg-[var(--surface)] font-mono text-sm font-semibold text-[var(--accent)]">
                      {getAliasInitials(addedChat.alias)}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-sm font-semibold text-[var(--accent)]">
                        <Check className="h-4 w-4 shrink-0" />
                        <span className="truncate">{addedChat.alias} added</span>
                      </div>
                      <p className="font-mono text-[11px] text-[var(--text-secondary)]">
                        Encrypted channel ready · X25519 + Ed25519
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => handleJumpToChat(addedChat.id)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--on-accent)] transition-colors hover:bg-[var(--accent-hover)]"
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
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent)]"
                    >
                      <Shield className="h-3.5 w-3.5 text-[var(--accent)]" />
                      Verify key
                    </button>
                    <button
                      type="button"
                      onClick={() => setAddedChat(null)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border)] bg-transparent px-3 py-2 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--hover)] hover:text-[var(--text-primary)]"
                    >
                      Add another
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <div className="relative">
                      <label className="block space-y-1.5">
                        <span className="block pr-16 text-xs font-medium text-[var(--text-secondary)]">
                          Contact Share ID
                        </span>
                        <input
                          id="add-person-share-id-input"
                          data-testid="add-person-paste-input"
                          type="text"
                          value={shareIdInput}
                          onChange={(e) => {
                            setShareIdInput(e.target.value);
                            setFormError(null);
                          }}
                          placeholder="uqz1...."
                          className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2.5 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none transition-colors focus:border-[var(--accent)]"
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => void handlePasteClipboardToForm()}
                        className="absolute right-0 top-0 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-[var(--accent)] transition-colors hover:bg-[var(--hover)]"
                      >
                        <ClipboardPaste className="h-3 w-3" />
                        Paste
                      </button>
                    </div>
                  </div>

                  {/* Live X25519 + Ed25519 key readiness readout */}
                  {inputValidation && (
                    <div
                      className={`rounded-xl border p-3 text-xs ${
                        inputValidation.status === "ready"
                          ? "border-[var(--bubble-out-border)] bg-[var(--selected)]"
                          : inputValidation.status === "duplicate"
                            ? "border-[var(--border-strong)] bg-[var(--surface-subtle)]"
                            : inputValidation.status === "incomplete"
                              ? "border-[var(--warning)]/35 bg-[var(--warning-bg)] text-[var(--warning)]"
                              : "border-[var(--danger)]/35 bg-[var(--danger-bg)] text-[var(--danger)]"
                      }`}
                    >
                      {inputValidation.status === "ready" ? (
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 font-medium text-[var(--accent)]">
                              <Check className="h-3.5 w-3.5" />
                              Valid uqz1 Share ID
                            </span>
                            <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--accent)]">
                              Ready to pair
                            </span>
                          </div>
                          <div className="grid grid-cols-1 gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2.5 font-mono text-[11px] text-[var(--text-secondary)]">
                            <div className="flex items-center justify-between gap-2">
                              <span className="shrink-0 font-semibold text-[var(--accent)]">
                                X25519
                              </span>
                              <span className="truncate">{inputValidation.x25519}</span>
                            </div>
                            <div className="flex items-center justify-between gap-2">
                              <span className="shrink-0 font-semibold text-[var(--accent)]">
                                Ed25519
                              </span>
                              <span className="truncate">{inputValidation.ed25519}</span>
                            </div>
                          </div>
                        </div>
                      ) : inputValidation.status === "duplicate" ? (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[var(--text-primary)]">
                            Already in contacts as{" "}
                            <strong className="font-semibold">
                              {inputValidation.existingAlias}
                            </strong>
                          </span>
                          <button
                            type="button"
                            onClick={() => handleJumpToChat(inputValidation.existingId)}
                            className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[var(--accent)] px-2.5 py-1 text-[11px] font-semibold text-[var(--on-accent)] transition-colors hover:bg-[var(--accent-hover)]"
                          >
                            Jump to chat
                            <ArrowRight className="h-3 w-3" />
                          </button>
                        </div>
                      ) : inputValidation.status === "self" ? (
                        <div className="flex items-center gap-1.5">
                          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                          <span>You cannot add your own identity as a contact.</span>
                        </div>
                      ) : inputValidation.status === "incomplete" ? (
                        <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                          <span>Waiting for full uqz1. Share ID</span>
                          <span>
                            {inputValidation.length}/{SHARE_ID_EXPECTED_LENGTH}
                          </span>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5">
                          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                          <span>Invalid uqz1. Share ID format (expected 128 hex chars).</span>
                        </div>
                      )}
                    </div>
                  )}

                  <label className="block space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-[var(--text-secondary)]">
                        Nickname
                      </span>
                      <span className="font-mono text-[11px] text-[var(--text-muted)]">
                        {nicknameInput.length}/40
                      </span>
                    </div>
                    <input
                      data-testid="add-person-nickname-input"
                      type="text"
                      maxLength={40}
                      value={nicknameInput}
                      onChange={(e) => {
                        setNicknameInput(e.target.value);
                        setFormError(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !saving) {
                          e.preventDefault();
                          void handleSaveContact();
                        }
                      }}
                      placeholder="How you know them"
                      className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none transition-colors focus:border-[var(--accent)]"
                    />
                  </label>

                  {formError && (
                    <p className="text-xs text-[var(--danger)]" role="alert">
                      {formError}
                    </p>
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
                    className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 text-sm text-[var(--text-primary)] outline-none transition-colors focus:border-[var(--accent)]"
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
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-[var(--accent)] transition-colors hover:bg-[var(--hover)]"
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
                  className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none transition-colors focus:border-[var(--accent)]"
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
                  className="w-full rounded-xl bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-[var(--on-accent)] transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-50"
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
