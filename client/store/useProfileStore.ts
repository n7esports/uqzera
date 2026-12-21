"use client";

import { create } from "zustand";
import { persist, createJSONStorage, type StateStorage } from "zustand/middleware";

export const MAX_AVATAR_DIMENSION = 256;
export const MAX_AVATAR_FILE_BYTES = 10 * 1024 * 1024; // 10 MB raw input cap

export const ALLOWED_AVATAR_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "image/avif",
]);

export interface ProfileState {
  displayName: string;
  bio: string;
  avatarDataUrl: string | null;
  updatedAt: number | null;
  setDisplayName: (_name: string) => void;
  setBio: (_bio: string) => void;
  setAvatarDataUrl: (_dataUrl: string | null) => void;
  removeAvatar: () => void;
  resetProfile: () => void;
}

const DEFAULT_PROFILE = {
  displayName: "Anonymous",
  bio: "",
  avatarDataUrl: null as string | null,
  updatedAt: null as number | null,
};

const safeLocalStorage: StateStorage = {
  getItem: (name: string): string | null => {
    if (typeof window === "undefined") return null;
    try {
      return window.localStorage.getItem(name);
    } catch {
      return null;
    }
  },
  setItem: (name: string, value: string): void => {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(name, value);
    } catch {
      // Ignore storage quota or private-mode errors gracefully
    }
  },
  removeItem: (name: string): void => {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.removeItem(name);
    } catch {
      // Ignore storage errors gracefully
    }
  },
};

export function getInitials(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "UQ";
  const parts = trimmed.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return trimmed.slice(0, 2).toUpperCase();
}

export function isRasterImageFile(file: File): { valid: boolean; error?: string } {
  const mime = (file.type || "").toLowerCase().trim();
  const lowerName = (file.name || "").toLowerCase().trim();

  if (mime === "image/svg+xml" || lowerName.endsWith(".svg") || lowerName.endsWith(".svgz")) {
    return { valid: false, error: "SVG vector files are not allowed. Upload a PNG, JPEG, or WebP image." };
  }

  if (!ALLOWED_AVATAR_MIME_TYPES.has(mime)) {
    return { valid: false, error: "Unsupported file type. Please choose a PNG, JPEG, WebP, GIF, or AVIF image." };
  }

  if (file.size > MAX_AVATAR_FILE_BYTES) {
    return { valid: false, error: "Image is too large. Maximum file size is 10 MB." };
  }

  return { valid: true };
}

/**
 * Center-crops a raster image file to a square and resizes it to at most 256x256
 * using an offscreen Canvas, returning a local WebP (or PNG fallback) data URL.
 */
export async function processAvatarFile(file: File): Promise<string> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    throw new Error("Image processing is only available in the browser.");
  }

  const validation = isRasterImageFile(file);
  if (!validation.valid) {
    throw new Error(validation.error || "Invalid image file.");
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("Could not decode image file."));
      image.src = objectUrl;
    });

    const srcWidth = img.naturalWidth || img.width;
    const srcHeight = img.naturalHeight || img.height;
    if (srcWidth <= 0 || srcHeight <= 0) {
      throw new Error("Image has invalid dimensions.");
    }

    const cropSize = Math.min(srcWidth, srcHeight);
    const sx = Math.floor((srcWidth - cropSize) / 2);
    const sy = Math.floor((srcHeight - cropSize) / 2);
    const targetSize = Math.min(MAX_AVATAR_DIMENSION, cropSize);

    const canvas = document.createElement("canvas");
    canvas.width = targetSize;
    canvas.height = targetSize;

    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Canvas 2D context is unavailable.");
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, sx, sy, cropSize, cropSize, 0, 0, targetSize, targetSize);

    let dataUrl = canvas.toDataURL("image/webp", 0.86);
    if (!dataUrl.startsWith("data:image/webp")) {
      dataUrl = canvas.toDataURL("image/png");
    }

    if (!dataUrl.startsWith("data:image/webp") && !dataUrl.startsWith("data:image/png")) {
      throw new Error("Failed to encode raster avatar.");
    }

    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export const useProfileStore = create<ProfileState>()(
  persist(
    (set) => ({
      ...DEFAULT_PROFILE,
      setDisplayName: (displayName) =>
        set({
          displayName: displayName.slice(0, 64),
          updatedAt: Date.now(),
        }),
      setBio: (bio) =>
        set({
          bio: bio.slice(0, 240),
          updatedAt: Date.now(),
        }),
      setAvatarDataUrl: (avatarDataUrl) =>
        set({
          avatarDataUrl,
          updatedAt: Date.now(),
        }),
      removeAvatar: () =>
        set({
          avatarDataUrl: null,
          updatedAt: Date.now(),
        }),
      resetProfile: () => set({ ...DEFAULT_PROFILE }),
    }),
    {
      name: "uqzera-local-profile",
      storage: createJSONStorage(() => safeLocalStorage),
      version: 1,
    }
  )
);
