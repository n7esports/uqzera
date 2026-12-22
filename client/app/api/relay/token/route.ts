import { createHmac, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { checkRateLimit } from "@/lib/rateLimit";

const TOKEN_TTL_MS = 5 * 60 * 1000;

const DEFAULT_ALLOWED_ORIGINS = [
  "http://localhost:3000",
  "http://localhost:3001",
  "http://localhost:3002",
  "http://127.0.0.1:3000",
  "http://127.0.0.1:3001",
  "http://127.0.0.1:3002",
  "https://uqzera.vercel.app",
];

const VERCEL_PREVIEW_ORIGIN_RE =
  /^https:\/\/uqzera(?:-[a-z0-9-]+)?\.vercel\.app$/i;

function isAllowedOrigin(origin: string | null): boolean {
  if (!origin || origin === "null") return true; // allow missing/null Origin (mobile apps, some proxies)
  if (DEFAULT_ALLOWED_ORIGINS.includes(origin)) return true;
  if (VERCEL_PREVIEW_ORIGIN_RE.test(origin)) return true;
  const vercelUrl = process.env.VERCEL_URL?.trim();
  if (vercelUrl && origin === `https://${vercelUrl}`) return true;
  const extra = (process.env.UQZERA_ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
  return extra.includes(origin);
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
            "Cache-Control": "no-store",
            ...(rate.retryAfterMs
              ? { "Retry-After": String(Math.ceil(rate.retryAfterMs / 1000)) }
              : {}),
          },
        },
      );
    }

    // Origin check to prevent token minting abuse from unauthorized domains
    const origin = request.headers.get("origin");
    if (!isAllowedOrigin(origin)) {
      return NextResponse.json(
        { error: "Origin not allowed" },
        { status: 403, headers: { "Cache-Control": "no-store" } },
      );
    }

    const relaySecret = process.env.UQZERA_RELAY_TOKEN?.trim();
    if (!relaySecret) {
      if (process.env.NODE_ENV === "production") {
        return NextResponse.json(
          { error: "Relay authentication is not configured" },
          { status: 503, headers: { "Cache-Control": "no-store" } },
        );
      }
      return NextResponse.json(
        { token: null, expiresAt: null },
        { status: 200, headers: { "Cache-Control": "no-store" } },
      );
    }

    const expiresAt = Date.now() + TOKEN_TTL_MS;
    const nonce = randomBytes(16).toString("hex");
    const payload = `v1.${expiresAt}.${nonce}`;
    const sig = createHmac("sha256", relaySecret).update(payload).digest("base64url");
    const token = `${payload}.${sig}`;

    return NextResponse.json(
      { token, expiresAt },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
