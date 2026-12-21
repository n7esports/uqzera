import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { checkRateLimit } from "@/lib/rateLimit";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

const signupSchema = z.object({
  alias: z
    .string()
    .trim()
    .min(3, "Alias must be 3-32 characters")
    .max(32, "Alias must be 3-32 characters")
    .regex(/^[a-zA-Z0-9_.-]+$/, "Alias contains invalid characters"),
  pin: z
    .string()
    .max(128, "Passphrase is too long")
    .refine(
      (val) => /^\d{6}$/.test(val) || val.length >= 8,
      "Use a 6-digit PIN or a passphrase of at least 8 characters"
    ),
});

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

    const parsed = signupSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid alias or PIN format" }, { status: 400, headers: NO_STORE_HEADERS });
    }
    const { alias, pin } = parsed.data;

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!supabaseUrl || !serviceKey) {
      return NextResponse.json({ error: "missing service key" }, { status: 500, headers: NO_STORE_HEADERS });
    }
    const admin = createClient(supabaseUrl, serviceKey);
    const hash = await bcrypt.hash(pin, 10);
    // Insert the full row, but only ever return safe columns to the client (F-01).
    const { data, error } = await admin.from("users").insert({ alias, pin_hash: hash }).select("id, alias, profile_name, created_at").single();
    if (error) {
      console.error("SIGNUP ERROR:", error.message || "insert failed");
      return NextResponse.json({ error: "Could not create account" }, { status: 400, headers: NO_STORE_HEADERS });
    }
    return NextResponse.json({ user: data }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error("SIGNUP ERROR:", error instanceof Error ? error.message : "unknown");
    return NextResponse.json({ error: "internal server error" }, { status: 500, headers: NO_STORE_HEADERS });
  }
}
