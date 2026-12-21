import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { createClient } from "@supabase/supabase-js";
import { SignJWT } from "jose/jwt/sign";
import { checkRateLimit } from "@/lib/rateLimit";

// Loose End 1 (F-02): issue a real server-side session on successful sign-in.
function getSessionSecret(): Uint8Array | null {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) return null; // fail closed if misconfigured
  return new TextEncoder().encode(secret);
}

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

export async function POST(request: Request) {
  try {
    const rate = await checkRateLimit(request);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Too many attempts. Try again later." },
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
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON" }, { status: 400, headers: NO_STORE_HEADERS });
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ error: "alias and pin are required" }, { status: 400, headers: NO_STORE_HEADERS });
    }
    const { alias, pin } = body as Record<string, unknown>;
    if (
      typeof alias !== "string" ||
      typeof pin !== "string" ||
      alias.trim().length === 0 ||
      alias.length > 64 ||
      pin.length === 0 ||
      pin.length > 128
    ) {
      return NextResponse.json({ error: "alias and pin are required" }, { status: 400, headers: NO_STORE_HEADERS });
    }
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!supabaseUrl || !serviceKey) {
      return NextResponse.json({ error: "missing service key" }, { status: 500, headers: NO_STORE_HEADERS });
    }
    const admin = createClient(supabaseUrl, serviceKey);
    // Fetch pin_hash for comparison only; never return it to the client (F-01).
    const { data, error } = await admin.from("users").select("id, alias, profile_name, created_at, pin_hash").eq("alias", alias).single();
    // F-07 fix: alias-enumeration timing side-channel. Previously bcrypt.compare
    // ran ONLY when the alias existed, so a nonexistent alias returned far
    // faster than a wrong PIN on a real one, letting attackers enumerate
    // registered aliases. Always run one bcrypt comparison against a fixed dummy
    // hash so response time is constant regardless of whether the user exists.
    const DUMMY_PIN_HASH = "$2b$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy";
    if (error || !data) {
      await bcrypt.compare(pin, DUMMY_PIN_HASH);
      return NextResponse.json({ error: "invalid credentials" }, { status: 401, headers: NO_STORE_HEADERS });
    }
    const ok = await bcrypt.compare(pin, data.pin_hash);
    if (!ok) return NextResponse.json({ error: "invalid credentials" }, { status: 401, headers: NO_STORE_HEADERS });
    const secret = getSessionSecret();
    if (!secret) return NextResponse.json({ error: "session misconfigured" }, { status: 500, headers: NO_STORE_HEADERS });
    // Signed, HttpOnly session cookie. The client never sees pin_hash (F-01 preserved).
    const token = await new SignJWT({ uid: String(data.id), alias: String(data.alias) })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuer("uqzera")
      .setAudience("uqzera-web")
      .setIssuedAt()
      .setExpirationTime("8h")
      .sign(secret);
    const safeUser = (({ pin_hash: _pin_hash, ...rest }) => rest)(data);
    const response = NextResponse.json({ user: safeUser }, { status: 200, headers: NO_STORE_HEADERS });
    response.cookies.set("uqzera_session", token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: "/",
      maxAge: 8 * 60 * 60,
    });
    return response;
  } catch (error) {
    console.error("SIGNIN ERROR:", error instanceof Error ? error.message : "unknown");
    return NextResponse.json(
      { error: "internal server error" },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
