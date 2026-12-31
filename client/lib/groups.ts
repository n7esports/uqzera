import { parseShareKey } from "./contracts/shareKey";

export const GROUP_PAYLOAD_PREFIX = "UQZ_GRP_V1:";

export interface ValidatedGroupMemberKey {
  ok: true;
  encryptionPubKey: string;
  signingPubKey?: string;
  shortHash: string;
}

export interface InvalidGroupMemberKey {
  ok: false;
  error: string;
}

export type GroupMemberKeyValidation =
  | ValidatedGroupMemberKey
  | InvalidGroupMemberKey;

export type GroupWirePayload =
  | {
      type: "GROUP_INVITE";
      groupId: string;
      groupName: string;
      creatorPubKey: string;
      memberPubKeys: string[];
      memberSigningPubKeys?: Record<string, string>;
    }
  | {
      type: "GROUP_INVITE_ACCEPT";
      groupId: string;
      memberPubKey: string;
    }
  | {
      type: "GROUP_MESSAGE";
      groupId: string;
      body: string;
      senderAlias?: string;
    };

export function generateGroupId(): string {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let hex = "";
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, "0");
  }
  return `grp_${hex}`;
}

export function formatShortKeyHash(pubKey: string): string {
  const clean = pubKey.trim();
  if (clean.length <= 14) return clean;
  return `${clean.slice(0, 8)}...${clean.slice(-4)}`;
}

function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

function decodeBase64To32Bytes(raw: string): Uint8Array | null {
  try {
    const normalized = raw.replace(/-/g, "+").replace(/_/g, "/");
    const pad = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
    const bin = atob(normalized + pad);
    if (bin.length !== 32) return null;
    const out = new Uint8Array(32);
    for (let i = 0; i < 32; i += 1) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

/**
 * Validate a member public key for E2EE group creation or addition.
 * Accepts:
 *   - Canonical UQZERA Share ID (`uqz1.<128 hex>`)
 *   - Raw 32-byte X25519 encryption public key as 64-char hex or base64
 * Rejects invalid formats, duplicates, and the local user's own key.
 */
export function validateGroupMemberKey(
  rawInput: string,
  ownEncryptionPubKey: string | null | undefined,
  existingEncryptionPubKeys: string[],
): GroupMemberKeyValidation {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { ok: false, error: "Enter a public key or Share ID." };
  }

  let encryptionPubKey = "";
  let signingPubKey: string | undefined;

  if (trimmed.toLowerCase().startsWith("uqz1.")) {
    const parsed = parseShareKey(trimmed);
    if (!parsed.ok) {
      return { ok: false, error: "Invalid UQZERA Share ID format." };
    }
    encryptionPubKey = bytesToHex(parsed.bytes.slice(0, 32));
    signingPubKey = bytesToHex(parsed.bytes.slice(32, 64));
  } else if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    encryptionPubKey = trimmed.toLowerCase();
  } else {
    const b64 = decodeBase64To32Bytes(trimmed);
    if (!b64) {
      return {
        ok: false,
        error: "Invalid key format. Paste a uqz1.* Share ID or 32-byte public key.",
      };
    }
    encryptionPubKey = bytesToHex(b64);
  }

  const normalizedOwn = (ownEncryptionPubKey ?? "").trim().toLowerCase();
  if (normalizedOwn && encryptionPubKey === normalizedOwn) {
    return { ok: false, error: "You cannot add your own key as a member." };
  }

  const existingSet = new Set(
    existingEncryptionPubKeys.map((k) => k.trim().toLowerCase()),
  );
  if (existingSet.has(encryptionPubKey)) {
    return { ok: false, error: "This member key is already in the group." };
  }

  return {
    ok: true,
    encryptionPubKey,
    signingPubKey,
    shortHash: formatShortKeyHash(encryptionPubKey),
  };
}

export function encodeGroupWirePayload(payload: GroupWirePayload): string {
  return `${GROUP_PAYLOAD_PREFIX}${JSON.stringify(payload)}`;
}

export function parseGroupWirePayload(content: string): GroupWirePayload | null {
  if (typeof content !== "string" || !content.startsWith(GROUP_PAYLOAD_PREFIX)) {
    return null;
  }
  try {
    const parsed = JSON.parse(content.slice(GROUP_PAYLOAD_PREFIX.length));
    if (!parsed || typeof parsed !== "object") return null;
    if (
      parsed.type === "GROUP_INVITE" &&
      typeof parsed.groupId === "string" &&
      typeof parsed.groupName === "string" &&
      typeof parsed.creatorPubKey === "string" &&
      Array.isArray(parsed.memberPubKeys)
    ) {
      return parsed as GroupWirePayload;
    }
    if (
      parsed.type === "GROUP_INVITE_ACCEPT" &&
      typeof parsed.groupId === "string" &&
      typeof parsed.memberPubKey === "string"
    ) {
      return parsed as GroupWirePayload;
    }
    if (
      parsed.type === "GROUP_MESSAGE" &&
      typeof parsed.groupId === "string" &&
      typeof parsed.body === "string"
    ) {
      return parsed as GroupWirePayload;
    }
    return null;
  } catch {
    return null;
  }
}
