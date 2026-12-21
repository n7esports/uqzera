import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import bcrypt from "bcryptjs";
import { jwtVerify } from "jose/jwt/verify";

const mockSingle = vi.fn();
const mockSelect = vi.fn(() => ({ single: mockSingle }));
const mockInsert = vi.fn(() => ({ select: mockSelect }));
const mockEq = vi.fn(() => ({ single: mockSingle }));
const mockFromSelect = vi.fn(() => ({ eq: mockEq }));
const mockFrom = vi.fn((_table: string) => ({
  select: mockFromSelect,
  insert: mockInsert,
}));
const mockCreateClient = vi.fn((_url: string, _key: string) => ({
  from: mockFrom,
}));
const mockResetPasswordForEmail = vi.fn();

vi.mock("@supabase/supabase-js", () => ({
  createClient: (url: string, key: string) => mockCreateClient(url, key),
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      resetPasswordForEmail: (email: string) => mockResetPasswordForEmail(email),
    },
  },
}));

const SESSION_SECRET = "s".repeat(48);
const SUPABASE_URL = "https://example.supabase.co";
const SERVICE_KEY = "test-service-role-key";

let ipCounter = 1;
function nextIp(): string {
  ipCounter += 1;
  return `10.1.${Math.floor(ipCounter / 250)}.${ipCounter % 250}`;
}

let idCounter = 1;
function nextAlias(prefix = "user"): string {
  idCounter += 1;
  return `${prefix}_${idCounter}`;
}

function nextEmail(prefix = "user"): string {
  idCounter += 1;
  return `${prefix}_${idCounter}@example.com`;
}

function jsonRequest(url: string, body: unknown, ip = nextIp()): Request {
  return new Request(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-forwarded-for": ip,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

let signinPOST: typeof import("@/app/api/auth/signin/route").POST;
let signupPOST: typeof import("@/app/api/auth/signup/route").POST;
let resetPOST: typeof import("@/app/api/auth/reset/route").POST;
let testPinHash: string;

beforeEach(async () => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", SUPABASE_URL);
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", SERVICE_KEY);
  vi.stubEnv("SESSION_SECRET", SESSION_SECRET);
  vi.clearAllMocks();

  if (!signinPOST) {
    testPinHash = await bcrypt.hash("123456", 4);
    signinPOST = (await import("@/app/api/auth/signin/route")).POST;
    signupPOST = (await import("@/app/api/auth/signup/route")).POST;
    resetPOST = (await import("@/app/api/auth/reset/route")).POST;
  }
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("POST /api/auth/signin", () => {
  it("runs bcrypt.compare against a dummy hash for nonexistent alias and returns 401", async () => {
    const compareSpy = vi.spyOn(bcrypt, "compare");
    mockSingle.mockResolvedValueOnce({ data: null, error: { message: "not found" } });

    const res = await signinPOST(
      jsonRequest("http://localhost/api/auth/signin", {
        alias: nextAlias("missing"),
        pin: "123456",
      })
    );

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "invalid credentials" });
    expect(compareSpy).toHaveBeenCalledTimes(1);
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it("returns identical 401 and runs bcrypt.compare once for wrong PIN", async () => {
    const compareSpy = vi.spyOn(bcrypt, "compare");
    const alias = nextAlias("real");
    mockSingle.mockResolvedValueOnce({
      data: {
        id: "uid-1",
        alias,
        profile_name: "Alice",
        created_at: "2026-01-01T00:00:00Z",
        pin_hash: testPinHash,
      },
      error: null,
    });

    const res = await signinPOST(
      jsonRequest("http://localhost/api/auth/signin", { alias, pin: "000000" })
    );

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "invalid credentials" });
    expect(compareSpy).toHaveBeenCalledTimes(1);
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it("sets HttpOnly SameSite=Strict session cookie and strips pin_hash on valid login", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const alias = nextAlias("valid");
    mockSingle.mockResolvedValueOnce({
      data: {
        id: "uid-42",
        alias,
        profile_name: "Alice",
        created_at: "2026-01-01T00:00:00Z",
        pin_hash: testPinHash,
      },
      error: null,
    });

    const res = await signinPOST(
      jsonRequest("http://localhost/api/auth/signin", { alias, pin: "123456" })
    );

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json).toEqual({
      user: {
        id: "uid-42",
        alias,
        profile_name: "Alice",
        created_at: "2026-01-01T00:00:00Z",
      },
    });
    expect(json.user.pin_hash).toBeUndefined();

    const setCookie = res.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain("uqzera_session=");
    expect(setCookie.toLowerCase()).toContain("httponly");
    expect(setCookie.toLowerCase()).toContain("samesite=strict");
    expect(setCookie.toLowerCase()).toContain("secure");
    expect(setCookie).toContain("Path=/");
    expect(setCookie).toContain("Max-Age=28800");

    const tokenMatch = setCookie.match(/uqzera_session=([^;]+)/);
    expect(tokenMatch).not.toBeNull();
    const { payload } = await jwtVerify(
      decodeURIComponent(tokenMatch![1]),
      new TextEncoder().encode(SESSION_SECRET),
      { issuer: "uqzera", audience: "uqzera-web" }
    );
    expect(payload.uid).toBe("uid-42");
    expect(payload.alias).toBe(alias);
  });

  it("fails closed with 500 if SESSION_SECRET is missing or too short", async () => {
    vi.stubEnv("SESSION_SECRET", "short");
    const alias = nextAlias("nosecret");
    mockSingle.mockResolvedValueOnce({
      data: {
        id: "uid-9",
        alias,
        profile_name: "Bob",
        created_at: "2026-01-01T00:00:00Z",
        pin_hash: testPinHash,
      },
      error: null,
    });

    const res = await signinPOST(
      jsonRequest("http://localhost/api/auth/signin", { alias, pin: "123456" })
    );

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "session misconfigured" });
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it("returns generic 500 without leaking stack traces when an exception is thrown", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mockCreateClient.mockImplementationOnce(() => {
      throw new Error("FATAL pg crash\n    at internal/db.ts:99:11");
    });

    const res = await signinPOST(
      jsonRequest("http://localhost/api/auth/signin", {
        alias: nextAlias("boom"),
        pin: "123456",
      })
    );

    expect(res.status).toBe(500);
    const bodyText = await res.text();
    expect(JSON.parse(bodyText)).toEqual({ error: "internal server error" });
    expect(bodyText).not.toContain("FATAL");
    expect(bodyText).not.toContain("internal/db.ts");
    expect(bodyText).not.toContain("stack");
  });

  it("rejects invalid JSON and missing fields with 400", async () => {
    const badJson = await signinPOST(
      jsonRequest("http://localhost/api/auth/signin", "{not-json")
    );
    expect(badJson.status).toBe(400);

    const missing = await signinPOST(
      jsonRequest("http://localhost/api/auth/signin", { alias: nextAlias("nopin") })
    );
    expect(missing.status).toBe(400);
    expect(await missing.json()).toEqual({ error: "alias and pin are required" });
  });

  it("rate limits after 5 attempts per alias with 429 and Retry-After", async () => {
    const alias = nextAlias("rl_signin");
    for (let i = 0; i < 5; i += 1) {
      const res = await signinPOST(
        jsonRequest("http://localhost/api/auth/signin", { alias }, nextIp())
      );
      expect(res.status).toBe(400);
    }

    const blocked = await signinPOST(
      jsonRequest("http://localhost/api/auth/signin", { alias }, nextIp())
    );
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("Retry-After")).toBeTruthy();
    expect(await blocked.json()).toEqual({
      error: "Too many attempts. Try again later.",
    });
  });
});

describe("POST /api/auth/signup", () => {
  it.each([
    ["ab", "123456"],
    ["a".repeat(33), "123456"],
    ["bad alias!", "123456"],
    ["../admin", "123456"],
    ["valid_user", "1234"],
    ["valid_user", "12345"],
    ["valid_user", "abcdefg"],
  ])("rejects invalid alias/pin (%s, %s) with 400", async (alias, pin) => {
    const res = await signupPOST(
      jsonRequest("http://localhost/api/auth/signup", { alias, pin })
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Invalid alias or PIN format" });
    expect(mockCreateClient).not.toHaveBeenCalled();
  });

  it("hashes the PIN, inserts user, and returns safe columns only", async () => {
    const alias = nextAlias("newuser");
    const safeRow = {
      id: "uid-100",
      alias,
      profile_name: null,
      created_at: "2026-01-01T00:00:00Z",
    };
    mockSingle.mockResolvedValueOnce({ data: safeRow, error: null });

    const res = await signupPOST(
      jsonRequest("http://localhost/api/auth/signup", {
        alias,
        pin: "correct-horse",
      })
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ user: safeRow });
    expect(mockInsert).toHaveBeenCalledTimes(1);
    const insertedArg = (mockInsert.mock.calls[0] as unknown[])[0] as {
      alias: string;
      pin_hash: string;
    };
    expect(insertedArg.alias).toBe(alias);
    expect(insertedArg.pin_hash).not.toBe("correct-horse");
    expect(insertedArg.pin_hash.startsWith("$2")).toBe(true);
    expect(mockSelect).toHaveBeenCalledWith("id, alias, profile_name, created_at");
  });

  it("returns generic error on DB failure without leaking DB details", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mockSingle.mockResolvedValueOnce({
      data: null,
      error: {
        code: "23505",
        message: 'duplicate key value violates unique constraint "users_alias_key"',
      },
    });

    const res = await signupPOST(
      jsonRequest("http://localhost/api/auth/signup", {
        alias: nextAlias("dup"),
        pin: "123456",
      })
    );

    expect(res.status).toBe(400);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ error: "Could not create account" });
    expect(text).not.toContain("23505");
    expect(text).not.toContain("duplicate key");
    expect(text).not.toContain("users_alias_key");
  });

  it("returns 500 when SUPABASE_SERVICE_ROLE_KEY is missing", async () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    const res = await signupPOST(
      jsonRequest("http://localhost/api/auth/signup", {
        alias: nextAlias("nokey"),
        pin: "123456",
      })
    );

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "missing service key" });
  });

  it("rate limits after 5 attempts per alias with 429 and Retry-After", async () => {
    const alias = nextAlias("rl_signup");
    for (let i = 0; i < 5; i += 1) {
      const res = await signupPOST(
        jsonRequest("http://localhost/api/auth/signup", { alias, pin: "12" }, nextIp())
      );
      expect(res.status).toBe(400);
    }

    const blocked = await signupPOST(
      jsonRequest("http://localhost/api/auth/signup", { alias, pin: "12" }, nextIp())
    );
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("Retry-After")).toBeTruthy();
    expect(await blocked.json()).toEqual({
      error: "Too many attempts. Try again later.",
    });
  });
});

describe("POST /api/auth/reset", () => {
  it("rejects invalid emails with 400 and does not call Supabase", async () => {
    for (const email of ["not-an-email", "", "a@b"]) {
      const res = await resetPOST(
        jsonRequest("http://localhost/api/auth/reset", { email })
      );
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "Valid email is required" });
    }
    expect(mockResetPasswordForEmail).not.toHaveBeenCalled();
  });

  it("rejects invalid JSON with 400", async () => {
    const res = await resetPOST(
      jsonRequest("http://localhost/api/auth/reset", "bad-json")
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Invalid JSON" });
  });

  it("returns { ok: true } when Supabase succeeds and trims email", async () => {
    mockResetPasswordForEmail.mockResolvedValueOnce({ error: null });
    const email = nextEmail("ok");
    const res = await resetPOST(
      jsonRequest("http://localhost/api/auth/reset", { email: `  ${email}  ` })
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(mockResetPasswordForEmail).toHaveBeenCalledWith(email);
  });

  it("always returns { ok: true } even when Supabase returns an error", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mockResetPasswordForEmail.mockResolvedValueOnce({
      error: { message: "User not found in auth.users" },
    });

    const email = nextEmail("err");
    const res = await resetPOST(
      jsonRequest("http://localhost/api/auth/reset", { email })
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  it("rate limits after 5 attempts per email with 429 and Retry-After", async () => {
    mockResetPasswordForEmail.mockResolvedValue({ error: null });
    const email = nextEmail("rl_reset");
    for (let i = 0; i < 5; i += 1) {
      const res = await resetPOST(
        jsonRequest("http://localhost/api/auth/reset", { email }, nextIp())
      );
      expect(res.status).toBe(200);
    }

    const blocked = await resetPOST(
      jsonRequest("http://localhost/api/auth/reset", { email }, nextIp())
    );
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("Retry-After")).toBeTruthy();
    expect(await blocked.json()).toEqual({
      error: "Too many attempts. Try again later.",
    });
  });
});
