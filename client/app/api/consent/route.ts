import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { consentSchema } from "@/lib/validations/consent";
import { checkRateLimit } from "@/lib/rateLimit";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

// Legacy /api/consent endpoint retained; the current client stores choices locally.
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

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON" }, { status: 400, headers: NO_STORE_HEADERS });
    }

    const parsed = consentSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Validation failed" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const { kind, granted } = parsed.data;
    const version = parsed.data.version.trim();
    if (version.length === 0 || version.length > 64) {
      return NextResponse.json(
        { error: "Validation failed" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const cookie = request.headers.get("cookie") || "";
    const match = cookie.match(/(?:^|;\s*)anon_id=([^;]+)/);
    let anon_id: string | undefined;
    if (match) {
      try {
        const decoded = decodeURIComponent(match[1]).trim();
        if (decoded.length > 0 && decoded.length <= 128 && /^[a-zA-Z0-9._-]+$/.test(decoded)) {
          anon_id = decoded;
        }
      } catch {
        anon_id = undefined;
      }
    }

    const authHeader = request.headers.get("authorization");
    let bearerMatch: string | undefined;
    if (authHeader !== null) {
      if (!authHeader.startsWith("Bearer ") || authHeader.slice(7).trim().length === 0) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: NO_STORE_HEADERS });
      }
      bearerMatch = authHeader.slice(7).trim();
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!supabaseUrl || !serviceKey) {
      return NextResponse.json(
        { error: "Server misconfigured" },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    let user_id: string | undefined;
    if (bearerMatch) {
      const admin = createClient(supabaseUrl, serviceKey);
      const { data: userData, error: authError } = await admin.auth.getUser(bearerMatch);
      if (authError || !userData?.user) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: NO_STORE_HEADERS });
      }
      user_id = userData.user.id;
    }

    const insertBody: Record<string, unknown> = {
      kind,
      version,
      granted,
      user_id: user_id || null,
      anon_id: anon_id || null,
    };

    const res = await fetch(`${supabaseUrl}/rest/v1/consent_log`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        Prefer: "return=representation",
      },
      body: JSON.stringify(insertBody),
    });

    if (!res.ok) {
      console.error("CONSENT DB ERROR: status", res.status);
      return NextResponse.json(
        { error: "Database insert failed" },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json({ ok: true }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error("CONSENT ERROR:", error instanceof Error ? error.message : "unknown");
    return NextResponse.json(
      { error: "internal server error" },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
