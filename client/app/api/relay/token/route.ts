import { createHmac, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { jwtVerify } from "jose/jwt/verify";
import { checkRateLimit } from "@/lib/rateLimit";

const TOKEN_TTL_MS = 5 * 60 * 1000;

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
  if (!secret || secret.length < 32) return false;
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
            "Cache-Control": "no-store",
            ...(rate.retryAfterMs
              ? { "Retry-After": String(Math.ceil(rate.retryAfterMs / 1000)) }
              : {}),
          },
        },
      );
    }

    const relaySecret = process.env.UQZERA_RELAY_TOKEN?.trim();
    // Allow anonymous access when relay token is not configured (local/dev).
    // The relay server also accepts anonymous connections when UQZERA_RELAY_TOKEN is unset.
    const requireAuth = Boolean(relaySecret) && process.env.NODE_ENV === "production";
    if (requireAuth && !(await hasValidSession(request))) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401, headers: { "Cache-Control": "no-store" } },
      );
    }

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
