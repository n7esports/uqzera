import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { SignJWT } from "jose/jwt/sign";
import { POST as uploadPOST } from "@/app/api/upload/route";

const SESSION_SECRET = "u".repeat(48);
const UPLOAD_HMAC_SECRET = "h".repeat(32);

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


beforeEach(() => {
  vi.stubEnv("SESSION_SECRET", SESSION_SECRET);
  vi.stubEnv("UPLOAD_HMAC_SECRET", UPLOAD_HMAC_SECRET);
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

