import { NextResponse } from "next/server";
import { jwtVerify } from "jose/jwt/verify";
import { checkRateLimit } from "@/lib/rateLimit";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "application/pdf",
  "text/plain",
]);

function matchesMagicBytes(bytes: Uint8Array, mime: string): boolean {
  switch (mime) {
    case "image/png":
      return (
        bytes.length >= 8 &&
        bytes[0] === 0x89 &&
        bytes[1] === 0x50 &&
        bytes[2] === 0x4e &&
        bytes[3] === 0x47 &&
        bytes[4] === 0x0d &&
        bytes[5] === 0x0a &&
        bytes[6] === 0x1a &&
        bytes[7] === 0x0a
      );
    case "image/jpeg":
      return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    case "image/gif":
      return (
        bytes.length >= 6 &&
        bytes[0] === 0x47 &&
        bytes[1] === 0x49 &&
        bytes[2] === 0x46 &&
        bytes[3] === 0x38 &&
        (bytes[4] === 0x37 || bytes[4] === 0x39) &&
        bytes[5] === 0x61
      );
    case "image/webp":
      return (
        bytes.length >= 12 &&
        bytes[0] === 0x52 &&
        bytes[1] === 0x49 &&
        bytes[2] === 0x46 &&
        bytes[3] === 0x46 &&
        bytes[8] === 0x57 &&
        bytes[9] === 0x45 &&
        bytes[10] === 0x42 &&
        bytes[11] === 0x50
      );
    case "application/pdf":
      return (
        bytes.length >= 5 &&
        bytes[0] === 0x25 &&
        bytes[1] === 0x50 &&
        bytes[2] === 0x44 &&
        bytes[3] === 0x46 &&
        bytes[4] === 0x2d
      );
    case "text/plain":
      for (let i = 0; i < Math.min(bytes.length, 4096); i++) {
        if (bytes[i] === 0x00) return false;
      }
      return true;
    default:
      return false;
  }
}

function sanitizeFilename(rawName: string): string {
  const base = rawName.replace(/^.*[\\/]/, "").replace(/[^\w.-]+/g, "_");
  const trimmed = base.replace(/^\.+/, "").slice(0, 128);
  return trimmed || "upload";
}

// shortcut: virus scan is a stub; swap in a real scanner when the backend exists.
async function virusScanStub(_data: ArrayBuffer): Promise<boolean> {
  return Promise.resolve(true);
}

async function sign(payload: string): Promise<string> {
  const secret = process.env.UPLOAD_HMAC_SECRET;
  if (!secret) {
    throw new Error("UPLOAD_HMAC_SECRET is not configured");
  }
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  return Buffer.from(sig).toString("hex");
}

// Loose End 3: verify the app's HttpOnly session cookie (same jose verification
// logic as middleware.ts) instead of a Supabase Auth Bearer token.
async function hasValidSession(request: Request): Promise<boolean> {
  const cookieHeader = request.headers.get("cookie") || "";
  const match = cookieHeader.match(/(?:^|;\s*)uqzera_session=([^;]+)/);
  if (!match) return false;
  let token: string;
  try {
    token = decodeURIComponent(match[1]);
  } catch {
    return false;
  }
  if (!token) return false;
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) return false; // fail closed if misconfigured
  try {
    await jwtVerify(token, new TextEncoder().encode(secret), {
      issuer: "uqzera",
      audience: "uqzera-web",
      algorithms: ["HS256"],
    });
    return true;
  } catch {
    return false;
  }
}

export async function POST(request: Request) {
  try {
    const rate = await checkRateLimit(request);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Too many requests" },
        {
          status: 429,
          headers: {
            ...NO_STORE_HEADERS,
            ...(rate.retryAfterMs
              ? { "Retry-After": String(Math.ceil(rate.retryAfterMs / 1000)) }
              : {}),
          },
        }
      );
    }

    // F-06 fix: require a valid authenticated session before accepting uploads.
    if (!(await hasValidSession(request))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: NO_STORE_HEADERS });
    }

    // Reject oversized bodies before buffering multipart data.
    const declaredLength = Number(request.headers.get("content-length"));
    if (!Number.isFinite(declaredLength) || declaredLength <= 0) {
      return NextResponse.json({ error: "Content-Length required" }, { status: 411, headers: NO_STORE_HEADERS });
    }
    if (declaredLength > MAX_BYTES + 64 * 1024) {
      return NextResponse.json({ error: "File exceeds 5 MB limit" }, { status: 413, headers: NO_STORE_HEADERS });
    }

    const form = await request.formData();
    const rawFile = form.get("file");
    if (!rawFile || typeof rawFile === "string" || typeof rawFile.arrayBuffer !== "function") {
      return NextResponse.json({ error: "Missing file" }, { status: 400, headers: NO_STORE_HEADERS });
    }
    const file = rawFile as File;

    if (file.size > MAX_BYTES) {
      return NextResponse.json(
        { error: `File exceeds 5 MB limit (${(file.size / 1024 / 1024).toFixed(1)} MB)` },
        { status: 413, headers: NO_STORE_HEADERS }
      );
    }

    const mime = file.type.toLowerCase();
    if (!ALLOWED_MIME.has(mime)) {
      return NextResponse.json(
        { error: `MIME type ${mime.slice(0, 64)} is not allowed` },
        { status: 415, headers: NO_STORE_HEADERS }
      );
    }

    const buffer = await file.arrayBuffer();
    if (buffer.byteLength > MAX_BYTES) {
      return NextResponse.json({ error: "File exceeds 5 MB limit" }, { status: 413, headers: NO_STORE_HEADERS });
    }
    const bytes = new Uint8Array(buffer);
    if (!matchesMagicBytes(bytes, mime)) {
      return NextResponse.json(
        { error: "File contents do not match declared MIME type" },
        { status: 415, headers: NO_STORE_HEADERS }
      );
    }

    const clean = await virusScanStub(buffer);
    if (!clean) {
      return NextResponse.json({ error: "File failed virus scan" }, { status: 422, headers: NO_STORE_HEADERS });
    }

    const safeName = sanitizeFilename(file.name);
    const base64 = Buffer.from(buffer).toString("base64");
    const dataUrl = `data:${mime};base64,${base64}`;
    const payload = JSON.stringify({ name: safeName, mime, size: file.size, ts: Date.now() });
    const signature = await sign(payload);

    return NextResponse.json(
      {
        signedUrl: dataUrl,
        name: safeName,
        mime,
        size: file.size,
        signature,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch {
    return NextResponse.json({ error: "Upload failed" }, { status: 500, headers: NO_STORE_HEADERS });
  }
}
