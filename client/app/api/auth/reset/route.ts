import { NextResponse } from "next/server";
import { z } from "zod";
import { supabase } from "@/lib/supabase";
import { checkRateLimit } from "@/lib/rateLimit";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

const resetSchema = z.object({
  email: z.string().trim().email().max(254),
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

    const parsed = resetSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Valid email is required" },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }

    const { error } = await supabase.auth.resetPasswordForEmail(parsed.data.email);
    if (error) {
      console.error("RESET ERROR:", error.message);
    }

    // Always return ok: true to prevent account/email enumeration.
    return NextResponse.json({ ok: true }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error("RESET ERROR:", error instanceof Error ? error.message : "unknown");
    return NextResponse.json(
      { error: "internal server error" },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
