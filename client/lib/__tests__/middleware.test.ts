import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { middleware } from "../../middleware";

function makeRequest(
  url: string,
  headers: Record<string, string> = {},
): NextRequest {
  return new NextRequest(url, { headers });
}

describe("hardened client/middleware.ts", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("enforces CSP, HSTS, and all security headers even for crawler User-Agents", async () => {
    vi.stubEnv("NODE_ENV", "production");

    for (const ua of [
      "Googlebot/2.1 (+http://www.google.com/bot.html)",
      "Mozilla/5.0 (compatible; CustomCrawler/1.0)",
      "evil-spider",
    ]) {
      const res = await middleware(
        makeRequest("https://uqzera.vercel.app/chats", { "user-agent": ua }),
      );

      expect(res.status).toBe(200);
      const csp = res.headers.get("Content-Security-Policy");
      expect(csp).toBeTruthy();
      expect(csp).toContain("default-src 'self'");
      expect(csp).toContain("frame-ancestors 'none'");
      expect(csp).toContain("upgrade-insecure-requests");
      expect(csp).not.toContain("ws://localhost:*");

      expect(res.headers.get("Strict-Transport-Security")).toBe(
        "max-age=63072000; includeSubDomains; preload",
      );
      expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
      expect(res.headers.get("X-Frame-Options")).toBe("DENY");
      expect(res.headers.get("Referrer-Policy")).toBe("no-referrer");
      expect(res.headers.get("Permissions-Policy")).toBe(
        "geolocation=(), payment=(), usb=(), camera=(self), microphone=(self)",
      );
      expect(res.headers.get("x-nonce")).toBeTruthy();
    }
  });

  it("allows loopback ws connect-src and omits HSTS on localhost in production", async () => {
    vi.stubEnv("NODE_ENV", "production");

    const res = await middleware(makeRequest("http://localhost:3000/chats"));
    const csp = res.headers.get("Content-Security-Policy") ?? "";
    expect(csp).toContain("ws://localhost:* ws://127.0.0.1:*");
    expect(csp).not.toContain("upgrade-insecure-requests");
    expect(res.headers.get("Strict-Transport-Security")).toBeNull();
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
  });

  it("allows custom https:/wss: relay origins in connect-src while enforcing strict nonce script-src", async () => {
    vi.stubEnv("NODE_ENV", "production");

    const res = await middleware(makeRequest("https://uqzera.vercel.app/chats"));
    const csp = res.headers.get("Content-Security-Policy") ?? "";
    const nonce = res.headers.get("x-nonce");

    expect(nonce).toBeTruthy();
    expect(csp).toContain(
      `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' 'wasm-unsafe-eval'`,
    );
    expect(csp).not.toMatch(/script-src[^;]*'unsafe-inline'/);
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toMatch(/connect-src[^;]*https: wss:/);
    expect(csp).not.toMatch(/connect-src[^;]*http:\/\/localhost:\*/);
  });

  it("redirects removed /lock, /unlock, /setup, and /onboarding routes to /chats with security headers", async () => {
    vi.stubEnv("NODE_ENV", "production");

    for (const legacyPath of [
      "/lock",
      "/lock/reset",
      "/unlock",
      "/setup",
      "/onboarding/step-1",
    ]) {
      const res = await middleware(
        makeRequest(`https://uqzera.vercel.app${legacyPath}`),
      );
      expect(res.status).toBe(307);
      expect(res.headers.get("location")).toBe("https://uqzera.vercel.app/chats");
      expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
      expect(res.headers.get("X-Frame-Options")).toBe("DENY");
      expect(res.headers.get("Referrer-Policy")).toBe("no-referrer");
      expect(res.headers.get("Permissions-Policy")).toBe(
        "geolocation=(), payment=(), usb=(), camera=(self), microphone=(self)",
      );
      expect(res.headers.get("Strict-Transport-Security")).toBe(
        "max-age=63072000; includeSubDomains; preload",
      );
    }
  });

  it("includes CSP, Permissions-Policy, and HSTS on /maintenance (503) and /forbidden (403)", async () => {
    vi.stubEnv("NODE_ENV", "production");

    const maintenance = await middleware(
      makeRequest("https://uqzera.vercel.app/maintenance"),
    );
    expect(maintenance.status).toBe(503);
    expect(maintenance.headers.get("Content-Security-Policy")).toContain(
      "default-src 'none'",
    );
    expect(maintenance.headers.get("Permissions-Policy")).toBe(
      "geolocation=(), payment=(), usb=(), camera=(self), microphone=(self)",
    );
    expect(maintenance.headers.get("Strict-Transport-Security")).toBe(
      "max-age=63072000; includeSubDomains; preload",
    );

    const forbidden = await middleware(
      makeRequest("https://uqzera.vercel.app/forbidden"),
    );
    expect(forbidden.status).toBe(403);
    expect(forbidden.headers.get("Content-Security-Policy")).toContain(
      "default-src 'none'",
    );
    expect(forbidden.headers.get("Permissions-Policy")).toBe(
      "geolocation=(), payment=(), usb=(), camera=(self), microphone=(self)",
    );
    expect(forbidden.headers.get("Strict-Transport-Security")).toBe(
      "max-age=63072000; includeSubDomains; preload",
    );
  });
});
