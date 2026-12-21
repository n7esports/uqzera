import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { SignJWT } from "jose/jwt/sign";
import { POST as uploadPOST } from "@/app/api/upload/route";
import { POST as consentPOST } from "@/app/api/consent/route";

const mockGetUser = vi.fn();
const mockCreateClient = vi.fn((_url: string, _key: string) => ({
  auth: {
    getUser: (token: string) => mockGetUser(token),
  },
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: (url: string, key: string) => mockCreateClient(url, key),
}));

const SESSION_SECRET = "u".repeat(48);
const UPLOAD_HMAC_SECRET = "h".repeat(32);
const SUPABASE_URL = "https://example.supabase.co";
const SERVICE_KEY = "test-service-role-key";

const VALID_PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);

async function mintSessionCookie(
  secret = SESSION_SECRET,
  opts?: { issuer?: string; audience?: string; expired?: boolean }
): Promise<string> {
  const jwt = new SignJWT({ uid: "uid-1", alias: "tester" })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer(opts?.issuer ?? "uqzera")
    .setAudience(opts?.audience ?? "uqzera-web")
    .setIssuedAt()
    .setExpirationTime(opts?.expired ? Math.floor(Date.now() / 1000) - 60 : "1h");
  const token = await jwt.sign(new TextEncoder().encode(secret));
  return `uqzera_session=${encodeURIComponent(token)}`;
}

async function buildUploadRequest(options: {
  file?: File;
  cookie?: string;
  contentLength?: string | null;
}): Promise<Request> {
  const form = new FormData();
  if (options.file) {
    form.append("file", options.file);
  }
  const serialized = new Response(form);
  const contentType = serialized.headers.get("content-type")!;
  const body = await serialized.arrayBuffer();

  const headers = new Headers({ "content-type": contentType });
  if (options.cookie) {
    headers.set("cookie", options.cookie);
  }
  if (options.contentLength === undefined) {
    headers.set("content-length", String(body.byteLength));
  } else if (options.contentLength !== null) {
    headers.set("content-length", options.contentLength);
  }

  return new Request("http://localhost/api/upload", {
    method: "POST",
    headers,
    body,
  });
}

function makeForgedJwt(sub: string): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({ sub, role: "authenticated" })).toString("base64url");
  return `${header}.${payload}.forged-signature`;
}

beforeEach(() => {
  vi.stubEnv("SESSION_SECRET", SESSION_SECRET);
  vi.stubEnv("UPLOAD_HMAC_SECRET", UPLOAD_HMAC_SECRET);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", SUPABASE_URL);
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", SERVICE_KEY);
  vi.clearAllMocks();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("POST /api/upload", () => {
  it("rejects unauthenticated requests with 401", async () => {
    const file = new File([VALID_PNG], "ok.png", { type: "image/png" });

    const noCookie = await uploadPOST(await buildUploadRequest({ file }));
    expect(noCookie.status).toBe(401);

    const badCookie = await uploadPOST(
      await buildUploadRequest({ file, cookie: "uqzera_session=not-a-jwt" })
    );
    expect(badCookie.status).toBe(401);

    const expiredCookie = await mintSessionCookie(SESSION_SECRET, { expired: true });
    const expired = await uploadPOST(
      await buildUploadRequest({ file, cookie: expiredCookie })
    );
    expect(expired.status).toBe(401);

    const wrongAudCookie = await mintSessionCookie(SESSION_SECRET, { audience: "other" });
    const wrongAud = await uploadPOST(
      await buildUploadRequest({ file, cookie: wrongAudCookie })
    );
    expect(wrongAud.status).toBe(401);
  });

  it("rejects missing or invalid Content-Length with 411", async () => {
    const cookie = await mintSessionCookie();
    const file = new File([VALID_PNG], "ok.png", { type: "image/png" });

    const missing = await uploadPOST(
      await buildUploadRequest({ file, cookie, contentLength: null })
    );
    expect(missing.status).toBe(411);
    expect(await missing.json()).toEqual({ error: "Content-Length required" });

    const zero = await uploadPOST(
      await buildUploadRequest({ file, cookie, contentLength: "0" })
    );
    expect(zero.status).toBe(411);
  });

  it("rejects files over 5 MB with 413 (both header and actual file size)", async () => {
    const cookie = await mintSessionCookie();
    const smallFile = new File([VALID_PNG], "ok.png", { type: "image/png" });

    const headerTooBig = await uploadPOST(
      await buildUploadRequest({
        file: smallFile,
        cookie,
        contentLength: String(5 * 1024 * 1024 + 64 * 1024 + 1),
      })
    );
    expect(headerTooBig.status).toBe(413);
    expect((await headerTooBig.json()).error).toContain("5 MB limit");

    const bigBytes = new Uint8Array(5 * 1024 * 1024 + 1024);
    bigBytes.set(VALID_PNG, 0);
    const bigFile = new File([bigBytes], "big.png", { type: "image/png" });
    const bodyTooBig = await uploadPOST(
      await buildUploadRequest({
        file: bigFile,
        cookie,
        contentLength: String(5 * 1024 * 1024),
      })
    );
    expect(bodyTooBig.status).toBe(413);
    expect((await bodyTooBig.json()).error).toContain("5 MB limit");
  });

  it("rejects image/svg+xml with 415", async () => {
    const cookie = await mintSessionCookie();
    const svg = new File(['<svg onload="alert(1)"></svg>'], "xss.svg", {
      type: "image/svg+xml",
    });

    const res = await uploadPOST(await buildUploadRequest({ file: svg, cookie }));
    expect(res.status).toBe(415);
    expect((await res.json()).error).toContain("image/svg+xml");
  });

  it("rejects magic-byte mismatch with 415", async () => {
    const cookie = await mintSessionCookie();
    const fakePng = new File([new TextEncoder().encode("not really a png")], "fake.png", {
      type: "image/png",
    });

    const res = await uploadPOST(await buildUploadRequest({ file: fakePng, cookie }));
    expect(res.status).toBe(415);
    expect(await res.json()).toEqual({
      error: "File contents do not match declared MIME type",
    });

    const nullByteTxt = new File([new Uint8Array([0x41, 0x00, 0x42])], "bin.txt", {
      type: "text/plain",
    });
    const txtRes = await uploadPOST(
      await buildUploadRequest({ file: nullByteTxt, cookie })
    );
    expect(txtRes.status).toBe(415);
  });

  it("rejects request missing file field with 400", async () => {
    const cookie = await mintSessionCookie();
    const res = await uploadPOST(await buildUploadRequest({ cookie }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Missing file" });
  });

  it("accepts valid PNG magic bytes, signs response, and sanitizes path-traversal filenames", async () => {
    const cookie = await mintSessionCookie();
    const file = new File([VALID_PNG], "../../evil.png", { type: "image/png" });

    const res = await uploadPOST(await buildUploadRequest({ file, cookie }));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.name).toBe("evil.png");
    expect(json.mime).toBe("image/png");
    expect(json.size).toBe(VALID_PNG.byteLength);
    expect(json.signedUrl).toBe(
      `data:image/png;base64,${Buffer.from(VALID_PNG).toString("base64")}`
    );
    expect(json.signature).toMatch(/^[0-9a-f]{64}$/);
  });

  it("sanitizes Windows traversal and special characters in filenames", async () => {
    const cookie = await mintSessionCookie();
    const file = new File([VALID_PNG], "..\\..\\<script>bad.png", {
      type: "image/png",
    });

    const res = await uploadPOST(await buildUploadRequest({ file, cookie }));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.name).toBe("_script_bad.png");
  });

  it("returns generic 500 without leaking config details when UPLOAD_HMAC_SECRET is unset", async () => {
    vi.stubEnv("UPLOAD_HMAC_SECRET", "");
    const cookie = await mintSessionCookie();
    const file = new File([VALID_PNG], "ok.png", { type: "image/png" });

    const res = await uploadPOST(await buildUploadRequest({ file, cookie }));
    expect(res.status).toBe(500);
    const body = await res.text();
    expect(JSON.parse(body)).toEqual({ error: "Upload failed" });
    expect(body).not.toContain("UPLOAD_HMAC_SECRET");
  });
});

describe("POST /api/consent", () => {
  it("rejects invalid JSON and invalid schema payloads with 400", async () => {
    const badJson = await consentPOST(
      new Request("http://localhost/api/consent", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{bad",
      })
    );
    expect(badJson.status).toBe(400);
    expect(await badJson.json()).toEqual({ error: "Invalid JSON" });

    const badSchema = await consentPOST(
      new Request("http://localhost/api/consent", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kind: "invalid_kind", version: "1.0", granted: true }),
      })
    );
    expect(badSchema.status).toBe(400);
    expect((await badSchema.json()).error).toBe("Validation failed");
  });

  it("rejects invalid Bearer JWT with 401 without trusting unverified sub claim", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    mockGetUser.mockResolvedValueOnce({
      data: { user: null },
      error: { message: "invalid JWT" },
    });

    const forged = makeForgedJwt("spoofed-admin-id");
    const res = await consentPOST(
      new Request("http://localhost/api/consent", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${forged}`,
        },
        body: JSON.stringify({ kind: "privacy", version: "1.0", granted: true }),
      })
    );

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Unauthorized" });
    expect(mockGetUser).toHaveBeenCalledWith(forged);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("uses verified user.id from Supabase Auth instead of untrusted token claims", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("[]", { status: 201 }));
    mockGetUser.mockResolvedValueOnce({
      data: { user: { id: "verified-user-123" } },
      error: null,
    });

    const token = makeForgedJwt("untrusted-sub");
    const res = await consentPOST(
      new Request("http://localhost/api/consent", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${token}`,
          cookie: "anon_id=anon-abc",
        },
        body: JSON.stringify({ kind: "tos", version: "2.0", granted: true }),
      })
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe(`${SUPABASE_URL}/rest/v1/consent_log`);
    expect(JSON.parse(String(init?.body))).toEqual({
      kind: "tos",
      version: "2.0",
      granted: true,
      user_id: "verified-user-123",
      anon_id: "anon-abc",
    });
  });

  it("accepts anonymous consent with null user_id", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("[]", { status: 201 }));

    const res = await consentPOST(
      new Request("http://localhost/api/consent", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: "anon_id=anon-only",
        },
        body: JSON.stringify({ kind: "cookies", version: "1.0", granted: false }),
      })
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    const [, init] = fetchSpy.mock.calls[0];
    expect(JSON.parse(String(init?.body))).toEqual({
      kind: "cookies",
      version: "1.0",
      granted: false,
      user_id: null,
      anon_id: "anon-only",
    });
  });

  it("does not leak raw DB errors on non-ok REST response", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response('ERROR: relation "consent_log" failed at pg_exec.c:44', {
        status: 500,
      })
    );

    const res = await consentPOST(
      new Request("http://localhost/api/consent", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kind: "privacy", version: "1.0", granted: true }),
      })
    );

    expect(res.status).toBe(500);
    const body = await res.text();
    expect(JSON.parse(body)).toEqual({ error: "Database insert failed" });
    expect(body).not.toContain("consent_log");
    expect(body).not.toContain("pg_exec");
  });

  it("does not leak stack traces when fetch throws", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(
      new Error("connect ECONNREFUSED 10.0.0.5:5432\n    at internal/net.ts:12")
    );

    const res = await consentPOST(
      new Request("http://localhost/api/consent", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kind: "marketing", version: "1.0", granted: false }),
      })
    );

    expect(res.status).toBe(500);
    const body = await res.text();
    expect(JSON.parse(body)).toEqual({ error: "internal server error" });
    expect(body).not.toContain("ECONNREFUSED");
    expect(body).not.toContain("10.0.0.5");
    expect(body).not.toContain("internal/net.ts");
  });
});
