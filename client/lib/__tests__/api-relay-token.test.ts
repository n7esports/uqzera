import { createHmac } from "node:crypto";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { POST } from "@/app/api/relay/token/route";

const SESSION_SECRET = "r".repeat(48);
const RELAY_SECRET = "relay-hmac-secret-value";

let ipCounter = 1;
function nextIp(): string {
  ipCounter += 1;
  return `10.2.${Math.floor(ipCounter / 250)}.${ipCounter % 250}`;
}

function makeRequest(
  cookie?: string,
  ip = nextIp(),
  origin?: string
): Request {
  const headers: Record<string, string> = { "x-forwarded-for": ip };
  if (cookie) {
    headers.cookie = cookie;
  }
  if (origin) {
    headers.origin = origin;
  }
  return new Request("http://localhost/api/relay/token", {
    method: "POST",
    headers,
  });
}

beforeEach(() => {
  vi.stubEnv("SESSION_SECRET", SESSION_SECRET);
  vi.stubEnv("UQZERA_RELAY_TOKEN", RELAY_SECRET);
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("UQZERA_ALLOWED_ORIGINS", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("POST /api/relay/token", () => {
  it("returns { token: null, expiresAt: null } when UQZERA_RELAY_TOKEN is unset (no session required)", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("UQZERA_RELAY_TOKEN", "");
    vi.stubEnv("SESSION_SECRET", SESSION_SECRET);

    const res = await POST(makeRequest(undefined, nextIp(), "http://localhost:3000"));
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({ token: null, expiresAt: null });
  });

  it("returns 403 when Origin header is from a disallowed domain", async () => {
    vi.stubEnv("UQZERA_RELAY_TOKEN", RELAY_SECRET);
    vi.stubEnv("NODE_ENV", "production");

    for (const badOrigin of [
      "https://evil.com",
      "https://evil.vercel.app",
      "https://uqzera.evil.vercel.app",
      "http://uqzera-git-testing-n7esports.vercel.app",
    ]) {
      const res = await POST(makeRequest(undefined, nextIp(), badOrigin));
      expect(res.status).toBe(403);
      expect(res.headers.get("Cache-Control")).toBe("no-store");
      expect(await res.json()).toEqual({ error: "Origin not allowed" });
    }
  });

  it("allows Vercel preview deployment origins for this project", async () => {
    vi.stubEnv("UQZERA_RELAY_TOKEN", RELAY_SECRET);
    vi.stubEnv("NODE_ENV", "production");

    for (const previewOrigin of [
      "https://uqzera.vercel.app",
      "https://uqzera-git-testing-n7esports.vercel.app",
      "https://uqzera-abc123def-n7esports-projects.vercel.app",
      "https://uqzera-private-messenger-abc123-wassay.vercel.app",
      "https://uqzera-private-messenger-git-main-wassay.vercel.app",
    ]) {
      const res = await POST(makeRequest(undefined, nextIp(), previewOrigin));
      expect(res.status).toBe(200);
      expect(res.headers.get("Cache-Control")).toBe("no-store");
      const { token } = (await res.json()) as { token: string; expiresAt: number };
      expect(token).toMatch(/^v1\.\d+\.[0-9a-f]{32}\.[A-Za-z0-9_-]+$/);
    }
  });

  it("rejects missing, empty, or null Origin headers with 403", async () => {
    vi.stubEnv("UQZERA_RELAY_TOKEN", RELAY_SECRET);
    vi.stubEnv("NODE_ENV", "production");

    for (const badOrigin of [undefined, "", "null"]) {
      const res = await POST(makeRequest(undefined, nextIp(), badOrigin));
      expect(res.status).toBe(403);
      expect(res.headers.get("Cache-Control")).toBe("no-store");
      expect(await res.json()).toEqual({ error: "Origin not allowed" });
    }
  });

  it("mints a valid token in production with UQZERA_RELAY_TOKEN set and NO uqzera_session cookie", async () => {
    vi.stubEnv("UQZERA_RELAY_TOKEN", RELAY_SECRET);
    vi.stubEnv("SESSION_SECRET", SESSION_SECRET);
    vi.stubEnv("NODE_ENV", "production");

    const before = Date.now();
    const res = await POST(makeRequest(undefined, nextIp(), "https://uqzera.vercel.app"));
    const after = Date.now();

    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");

    const { token, expiresAt } = (await res.json()) as {
      token: string;
      expiresAt: number;
    };
    expect(token).toMatch(/^v1\.\d+\.[0-9a-f]{32}\.[A-Za-z0-9_-]+$/);
    const [version, expStr, nonce, sig] = token.split(".");
    expect(version).toBe("v1");
    expect(Number(expStr)).toBe(expiresAt);
    expect(expiresAt).toBeGreaterThanOrEqual(before + 60 * 1000);
    expect(expiresAt).toBeLessThanOrEqual(after + 60 * 1000);

    const expectedSig = createHmac("sha256", RELAY_SECRET)
      .update(`v1.${expStr}.${nonce}`)
      .digest("base64url");
    expect(sig).toBe(expectedSig);
  });

  it("mints a valid token in development with UQZERA_RELAY_TOKEN set and NO uqzera_session cookie", async () => {
    vi.stubEnv("UQZERA_RELAY_TOKEN", RELAY_SECRET);
    vi.stubEnv("SESSION_SECRET", SESSION_SECRET);
    vi.stubEnv("NODE_ENV", "development");

    const before = Date.now();
    const res = await POST(makeRequest(undefined, nextIp(), "http://localhost:3000"));
    const after = Date.now();

    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");

    const { token, expiresAt } = (await res.json()) as {
      token: string;
      expiresAt: number;
    };
    expect(token).toMatch(/^v1\.\d+\.[0-9a-f]{32}\.[A-Za-z0-9_-]+$/);
    const [version, expStr, nonce, sig] = token.split(".");
    expect(version).toBe("v1");
    expect(Number(expStr)).toBe(expiresAt);
    expect(expiresAt).toBeGreaterThanOrEqual(before + 60 * 1000);
    expect(expiresAt).toBeLessThanOrEqual(after + 60 * 1000);

    const expectedSig = createHmac("sha256", RELAY_SECRET)
      .update(`v1.${expStr}.${nonce}`)
      .digest("base64url");
    expect(sig).toBe(expectedSig);
  });

  it("respects UQZERA_ALLOWED_ORIGINS env var for additional allowed origins", async () => {
    vi.stubEnv("UQZERA_RELAY_TOKEN", RELAY_SECRET);
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("UQZERA_ALLOWED_ORIGINS", "https://custom.example.com,https://another.example.com");

    const res1 = await POST(makeRequest(undefined, nextIp(), "https://custom.example.com"));
    expect(res1.status).toBe(200);

    const res2 = await POST(makeRequest(undefined, nextIp(), "https://another.example.com"));
    expect(res2.status).toBe(200);

    const res3 = await POST(makeRequest(undefined, nextIp(), "https://notallowed.example.com"));
    expect(res3.status).toBe(403);
  });

  it("returns 503 in production when UQZERA_RELAY_TOKEN is unset or blank", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("UQZERA_RELAY_TOKEN", "   ");

    const res = await POST(makeRequest(undefined, nextIp(), "https://uqzera.vercel.app"));
    expect(res.status).toBe(503);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({
      error: "Relay authentication is not configured",
    });
  });

  it("returns { token: null, expiresAt: null } in non-production when UQZERA_RELAY_TOKEN is unset", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("UQZERA_RELAY_TOKEN", "");

    const res = await POST(makeRequest(undefined, nextIp(), "http://localhost:3000"));
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({ token: null, expiresAt: null });
  });

  it("rate limits after 20 requests per IP with 429, Retry-After, and Cache-Control: no-store", async () => {
    const ip = nextIp();
    for (let i = 0; i < 20; i += 1) {
      const res = await POST(makeRequest(undefined, ip, "https://uqzera.vercel.app"));
      expect(res.status).toBe(200);
    }

    const blocked = await POST(makeRequest(undefined, ip, "https://uqzera.vercel.app"));
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("Cache-Control")).toBe("no-store");
    expect(blocked.headers.get("Retry-After")).toBeTruthy();
    expect(await blocked.json()).toEqual({ error: "Too many requests" });
  });

  it("generates unique tokens on each request", async () => {
    vi.stubEnv("UQZERA_RELAY_TOKEN", RELAY_SECRET);
    vi.stubEnv("NODE_ENV", "production");

    const res1 = await POST(makeRequest(undefined, nextIp(), "https://uqzera.vercel.app"));
    const res2 = await POST(makeRequest(undefined, nextIp(), "https://uqzera.vercel.app"));
    const t1 = (await res1.json()) as { token: string };
    const t2 = (await res2.json()) as { token: string };
    expect(t1.token).not.toBe(t2.token);
  });

  it("token is verifiable by server's isAuthorizedRelayRequest logic", async () => {
    vi.stubEnv("UQZERA_RELAY_TOKEN", RELAY_SECRET);
    vi.stubEnv("NODE_ENV", "production");

    const res = await POST(makeRequest(undefined, nextIp(), "https://uqzera.vercel.app"));
    const { token } = (await res.json()) as { token: string };

    // Simulate server-side verification (mirrors isAuthorizedRelayRequest)
    const match = /^v1\.(\d+)\.([0-9a-f]{32})\.([A-Za-z0-9_-]+)$/.exec(token);
    expect(match).not.toBeNull();
    const expiresAt = Number(match![1]);
    expect(expiresAt).toBeGreaterThan(Date.now());
    const payload = `v1.${match![1]}.${match![2]}`;
    const expectedSig = createHmac("sha256", RELAY_SECRET).update(payload).digest();
    const suppliedSig = Buffer.from(match![3], "base64url");
    expect(suppliedSig.length).toBe(expectedSig.length);
    expect(suppliedSig.toString("base64url")).toBe(match![3]);
    const timingSafeEqual = (a: Buffer, b: Buffer) => {
      if (a.length !== b.length) return false;
      let diff = 0;
      for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
      return diff === 0;
    };
    expect(timingSafeEqual(suppliedSig, expectedSig)).toBe(true);
  });
});