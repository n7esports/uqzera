import { createHmac } from "node:crypto";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { SignJWT } from "jose/jwt/sign";
import { POST } from "@/app/api/relay/token/route";

const SESSION_SECRET = "r".repeat(48);
const RELAY_SECRET = "relay-hmac-secret-value";

let ipCounter = 1;
function nextIp(): string {
  ipCounter += 1;
  return `10.2.${Math.floor(ipCounter / 250)}.${ipCounter % 250}`;
}

async function mintSessionCookie(
  secret = SESSION_SECRET,
  opts?: { issuer?: string; audience?: string; expired?: boolean }
): Promise<string> {
  const token = await new SignJWT({ uid: "uid-1", alias: "relayuser" })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer(opts?.issuer ?? "uqzera")
    .setAudience(opts?.audience ?? "uqzera-web")
    .setIssuedAt()
    .setExpirationTime(opts?.expired ? Math.floor(Date.now() / 1000) - 60 : "1h")
    .sign(new TextEncoder().encode(secret));
  return `uqzera_session=${encodeURIComponent(token)}`;
}

function makeRequest(cookie?: string, ip = nextIp()): Request {
  const headers: Record<string, string> = { "x-forwarded-for": ip };
  if (cookie) {
    headers.cookie = cookie;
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
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("POST /api/relay/token", () => {
  it("returns { token: null, expiresAt: null } when UQZERA_RELAY_TOKEN is unset (no session required)", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("UQZERA_RELAY_TOKEN", "");
    vi.stubEnv("SESSION_SECRET", SESSION_SECRET);

    const res = await POST(makeRequest());
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({ token: null, expiresAt: null });
  });

  it("returns 401 with Cache-Control: no-store when uqzera_session cookie is missing or invalid and relay token is configured", async () => {
    vi.stubEnv("UQZERA_RELAY_TOKEN", RELAY_SECRET);
    vi.stubEnv("SESSION_SECRET", SESSION_SECRET);
    vi.stubEnv("NODE_ENV", "production");

    const missing = await POST(makeRequest());
    expect(missing.status).toBe(401);
    expect(missing.headers.get("Cache-Control")).toBe("no-store");
    expect(await missing.json()).toEqual({ error: "Unauthorized" });

    const garbage = await POST(makeRequest("uqzera_session=invalid.token.value"));
    expect(garbage.status).toBe(401);
    expect(garbage.headers.get("Cache-Control")).toBe("no-store");

    const expired = await POST(
      makeRequest(await mintSessionCookie(SESSION_SECRET, { expired: true }))
    );
    expect(expired.status).toBe(401);
    expect(expired.headers.get("Cache-Control")).toBe("no-store");

    const wrongIssuer = await POST(
      makeRequest(await mintSessionCookie(SESSION_SECRET, { issuer: "wrong" }))
    );
    expect(wrongIssuer.status).toBe(401);
    expect(wrongIssuer.headers.get("Cache-Control")).toBe("no-store");
  });

  it("fails closed with 401 when SESSION_SECRET is unset or shorter than 32 chars and relay token is configured", async () => {
    vi.stubEnv("UQZERA_RELAY_TOKEN", RELAY_SECRET);
    vi.stubEnv("SESSION_SECRET", "too-short");
    vi.stubEnv("NODE_ENV", "production");

    const cookie = await mintSessionCookie();

    const res = await POST(makeRequest(cookie));
    expect(res.status).toBe(401);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("mints a valid v1.<exp>.<nonce>.<hmac> token with Cache-Control: no-store", async () => {
    const cookie = await mintSessionCookie();
    const before = Date.now();
    const res = await POST(makeRequest(cookie));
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
    expect(expiresAt).toBeGreaterThanOrEqual(before + 5 * 60 * 1000);
    expect(expiresAt).toBeLessThanOrEqual(after + 5 * 60 * 1000);

    const expectedSig = createHmac("sha256", RELAY_SECRET)
      .update(`v1.${expStr}.${nonce}`)
      .digest("base64url");
    expect(sig).toBe(expectedSig);

    const res2 = await POST(makeRequest(cookie));
    const second = (await res2.json()) as { token: string };
    expect(second.token).not.toBe(token);
  });

  it("returns 503 in production when UQZERA_RELAY_TOKEN is unset or blank", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("UQZERA_RELAY_TOKEN", "   ");
    const cookie = await mintSessionCookie();

    const res = await POST(makeRequest(cookie));
    expect(res.status).toBe(503);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({
      error: "Relay authentication is not configured",
    });
  });

  it("returns { token: null, expiresAt: null } in non-production when UQZERA_RELAY_TOKEN is unset", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("UQZERA_RELAY_TOKEN", "");
    const cookie = await mintSessionCookie();

    const res = await POST(makeRequest(cookie));
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({ token: null, expiresAt: null });
  });

  it("rate limits after 20 requests per IP with 429, Retry-After, and Cache-Control: no-store", async () => {
    const ip = nextIp();
    const cookie = await mintSessionCookie();
    for (let i = 0; i < 20; i += 1) {
      const res = await POST(makeRequest(cookie, ip));
      expect(res.status).toBe(200);
    }

    const blocked = await POST(makeRequest(cookie, ip));
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("Cache-Control")).toBe("no-store");
    expect(blocked.headers.get("Retry-After")).toBeTruthy();
    expect(await blocked.json()).toEqual({ error: "Too many requests" });
  });
});
