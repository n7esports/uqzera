"use client";

export interface AppLockRecord {
  version: 1;
  salt: string;
  pinHash: string;
  duressSalt?: string;
  duressHash?: string;
  webAuthnEnabled?: boolean;
  webAuthnCredentialId?: string;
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

export interface AppLockThrottleState {
  failedAttempts: number;
  lockedUntilMs: number;
}

const APP_LOCK_THROTTLE_KEY = "uqzera.app-lock-throttle.v1";
const LOCKOUT_AFTER_ATTEMPTS = 5;

export function getAppLockThrottleState(): AppLockThrottleState {
  if (typeof window === "undefined") return { failedAttempts: 0, lockedUntilMs: 0 };
  try {
    const raw = window.localStorage.getItem(APP_LOCK_THROTTLE_KEY);
    if (!raw) return { failedAttempts: 0, lockedUntilMs: 0 };
    const parsed = JSON.parse(raw) as Partial<AppLockThrottleState>;
    return {
      failedAttempts: Number(parsed.failedAttempts) || 0,
      lockedUntilMs: Number(parsed.lockedUntilMs) || 0,
    };
  } catch {
    return { failedAttempts: 0, lockedUntilMs: 0 };
  }
}

export function checkAppLockThrottle(now = Date.now()): {
  locked: boolean;
  retryAfterMs: number;
  failedAttempts: number;
} {
  const st = getAppLockThrottleState();
  if (st.lockedUntilMs > now) {
    return {
      locked: true,
      retryAfterMs: st.lockedUntilMs - now,
      failedAttempts: st.failedAttempts,
    };
  }
  return { locked: false, retryAfterMs: 0, failedAttempts: st.failedAttempts };
}

export function recordFailedAppLockAttempt(now = Date.now()): AppLockThrottleState {
  const st = getAppLockThrottleState();
  const nextAttempts = st.failedAttempts + 1;
  let lockedUntilMs = st.lockedUntilMs;
  if (nextAttempts >= LOCKOUT_AFTER_ATTEMPTS) {
    const exponent = Math.min(6, nextAttempts - LOCKOUT_AFTER_ATTEMPTS);
    const delayMs = 30_000 * Math.pow(2, exponent);
    lockedUntilMs = now + delayMs;
  }
  const next: AppLockThrottleState = { failedAttempts: nextAttempts, lockedUntilMs };
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(APP_LOCK_THROTTLE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  }
  return next;
}

export function resetAppLockThrottle(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(APP_LOCK_THROTTLE_KEY);
  } catch {
    // ignore
  }
}

export function isWebAuthnSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.PublicKeyCredential !== "undefined" &&
    typeof navigator !== "undefined" &&
    typeof navigator.credentials?.create === "function" &&
    typeof navigator.credentials?.get === "function"
  );
}

export async function registerAppLockWebAuthn(): Promise<string> {
  if (!isWebAuthnSupported()) {
    throw new Error("Passkey unlock is not supported in this browser.");
  }
  const existing = loadAppLockRecord();
  if (!existing) {
    throw new Error("Configure an App Lock PIN before enabling Passkey unlock.");
  }

  const challenge = crypto.getRandomValues(new Uint8Array(32));
  const userId = crypto.getRandomValues(new Uint8Array(16));
  const hostname =
    typeof window !== "undefined" && window.location?.hostname
      ? window.location.hostname
      : undefined;

  const credential = (await navigator.credentials.create({
    publicKey: {
      challenge,
      rp: {
        name: "UQZERA",
        ...(hostname ? { id: hostname } : {}),
      },
      user: {
        id: userId,
        name: "uqzera-local-vault",
        displayName: "UQZERA Local Vault",
      },
      pubKeyCredParams: [
        { type: "public-key", alg: -7 },
        { type: "public-key", alg: -257 },
      ],
      authenticatorSelection: {
        userVerification: "required",
      },
      timeout: 60_000,
      attestation: "none",
    },
  })) as PublicKeyCredential | null;

  if (!credential) {
    throw new Error("Passkey registration was cancelled.");
  }

  const credentialId = credential.rawId
    ? bytesToBase64(new Uint8Array(credential.rawId))
    : credential.id;
  if (!credentialId) {
    throw new Error("Passkey registration returned an empty credential ID.");
  }

  saveAppLockRecord({
    ...existing,
    webAuthnEnabled: true,
    webAuthnCredentialId: credentialId,
  });

  return credentialId;
}

export function disableAppLockWebAuthn(): void {
  const existing = loadAppLockRecord();
  if (!existing) return;
  const next: AppLockRecord = { ...existing, webAuthnEnabled: false };
  delete next.webAuthnCredentialId;
  saveAppLockRecord(next);
}

export async function verifyAppLockWebAuthn(
  record: AppLockRecord,
): Promise<boolean> {
  if (
    !record.webAuthnEnabled ||
    !record.webAuthnCredentialId ||
    !isWebAuthnSupported()
  ) {
    return false;
  }

  try {
    const rawCredId = base64ToBytes(record.webAuthnCredentialId);
    const credIdBuffer = new Uint8Array(rawCredId.byteLength);
    credIdBuffer.set(rawCredId);
    const challenge = crypto.getRandomValues(new Uint8Array(32));

    const assertion = await navigator.credentials.get({
      publicKey: {
        challenge,
        allowCredentials: [
          {
            id: credIdBuffer.buffer,
            type: "public-key",
          },
        ],
        userVerification: "required",
        timeout: 60_000,
      },
    });
    return assertion !== null;
  } catch {
    return false;
  }
}
