"use client";

export interface AppLockRecord {
  version: 1;
  salt: string;
  pinHash: string;
  duressSalt?: string;
  duressHash?: string;
}

const APP_LOCK_STORAGE_KEY = "uqzera.app-lock.v1";

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array {
  return Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function hashPin(pin: string, salt: Uint8Array): Promise<Uint8Array> {
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(pin),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const saltCopy = new Uint8Array(salt.byteLength);
  saltCopy.set(salt);
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: saltCopy.buffer,
      iterations: 120_000,
    },
    keyMaterial,
    256,
  );
  return new Uint8Array(bits);
}

export async function createAppLockRecord(
  pin: string,
  duressPin?: string,
): Promise<AppLockRecord> {
  if (!/^\d{4,12}$/.test(pin)) {
    throw new Error("PIN must be 4 to 12 digits.");
  }
  if (duressPin !== undefined && duressPin.length > 0) {
    if (!/^\d{4,12}$/.test(duressPin)) {
      throw new Error("Duress PIN must be 4 to 12 digits.");
    }
    if (duressPin === pin) {
      throw new Error("Duress PIN must differ from your primary PIN.");
    }
  }

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const pinHash = await hashPin(pin, salt);
  const record: AppLockRecord = {
    version: 1,
    salt: bytesToBase64(salt),
    pinHash: bytesToBase64(pinHash),
  };

  if (duressPin && duressPin.length > 0) {
    const duressSalt = crypto.getRandomValues(new Uint8Array(16));
    const duressHash = await hashPin(duressPin, duressSalt);
    record.duressSalt = bytesToBase64(duressSalt);
    record.duressHash = bytesToBase64(duressHash);
  }
  return record;
}

export async function verifyAppLockPin(
  record: AppLockRecord,
  candidatePin: string,
): Promise<"primary" | "duress" | "invalid"> {
  if (!candidatePin) return "invalid";
  const primaryHash = await hashPin(candidatePin, base64ToBytes(record.salt));
  if (constantTimeEqual(primaryHash, base64ToBytes(record.pinHash))) {
    return "primary";
  }
  if (record.duressSalt && record.duressHash) {
    const duressHash = await hashPin(candidatePin, base64ToBytes(record.duressSalt));
    if (constantTimeEqual(duressHash, base64ToBytes(record.duressHash))) {
      return "duress";
    }
  }
  return "invalid";
}

export function saveAppLockRecord(record: AppLockRecord | null): void {
  if (typeof window === "undefined") return;
  try {
    if (!record) {
      window.localStorage.removeItem(APP_LOCK_STORAGE_KEY);
    } else {
      window.localStorage.setItem(APP_LOCK_STORAGE_KEY, JSON.stringify(record));
    }
  } catch {
    // ignore
  }
}

export function loadAppLockRecord(): AppLockRecord | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(APP_LOCK_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AppLockRecord>;
    if (
      parsed.version !== 1 ||
      typeof parsed.salt !== "string" ||
      typeof parsed.pinHash !== "string"
    ) {
      return null;
    }
    return parsed as AppLockRecord;
  } catch {
    return null;
  }
}
