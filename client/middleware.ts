import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { jwtVerify } from "jose/jwt/verify";

const CSS_VARS = `:root {
  --surface: #0f131c;
  --surface-low: #181c24;
  --surface-high: #262a33;
  --on-surface: #dfe2ee;
  --hairline: rgba(255, 255, 255, 0.08);
}`;

const MAINTENANCE_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>503 - Maintenance</title>
  <style>
    ${CSS_VARS}
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: "Geist", ui-sans-serif, system-ui, sans-serif; background: var(--surface); color: var(--on-surface); display: flex; align-items: center; justify-content: center; min-height: 100vh; }
    .shell { display: flex; width: 100%; min-height: 100vh; }
    .nav { width: 240px; border-right: 1px solid var(--hairline); background: var(--surface-low); padding: 16px; }
    .nav-brand { display: flex; align-items: center; gap: 12px; padding: 12px; }
    .nav-brand-icon { width: 32px; height: 32px; border-radius: 8px; background: var(--surface-high); display: flex; align-items: center; justify-content: center; color: var(--on-surface); font-weight: 700; font-size: 14px; }
    .nav-brand-text { font-size: 18px; font-weight: 600; color: var(--on-surface); }
    .main { flex: 1; display: flex; flex-direction: column; }
    .header { border-bottom: 1px solid var(--hairline); background: rgba(15,19,28,0.40); padding: 12px 24px; }
    .content { flex: 1; display: flex; align-items: center; justify-content: center; padding: 24px; }
    .card { text-align: center; }
    .code { font-size: 64px; font-weight: 700; color: var(--on-surface); }
    .msg { margin-top: 16px; color: rgba(223,226,238,0.70); }
    .footer { border-top: 1px solid var(--hairline); background: rgba(15,19,28,0.40); padding: 12px 24px; }
    .footer p { font-size: 12px; color: rgba(223,226,238,0.70); }
  </style>
</head>
<body>
  <div class="shell">
    <nav class="nav" aria-label="Main navigation">
      <div class="nav-brand">
        <div class="nav-brand-icon">C</div>
        <div class="nav-brand-text">UQZERA</div>
      </div>
    </nav>
    <div class="main">
      <header class="header" role="banner">
        <div style="font-size: 14px; font-weight: 600; color: var(--on-surface);">UQZERA Messenger</div>
      </header>
      <main class="content" role="main">
        <div class="card">
          <div class="code">503</div>
          <p class="msg">We will be back soon.</p>
        </div>
      </main>
      <footer class="footer" role="contentinfo">
        <p>UQZERA Messenger. E2EE. No logs.</p>
      </footer>
    </div>
  </div>
</body>
</html>`;

const FORBIDDEN_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>403 - Forbidden</title>
  <style>
    ${CSS_VARS}
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: "Geist", ui-sans-serif, system-ui, sans-serif; background: var(--surface); color: var(--on-surface); display: flex; align-items: center; justify-content: center; min-height: 100vh; }
    .shell { display: flex; width: 100%; min-height: 100vh; }
    .nav { width: 240px; border-right: 1px solid var(--hairline); background: var(--surface-low); padding: 16px; }
    .nav-brand { display: flex; align-items: center; gap: 12px; padding: 12px; }
    .nav-brand-icon { width: 32px; height: 32px; border-radius: 8px; background: var(--surface-high); display: flex; align-items: center; justify-content: center; color: var(--on-surface); font-weight: 700; font-size: 14px; }
    .nav-brand-text { font-size: 18px; font-weight: 600; color: var(--on-surface); }
    .main { flex: 1; display: flex; flex-direction: column; }
    .header { border-bottom: 1px solid var(--hairline); background: rgba(15,19,28,0.40); padding: 12px 24px; }
    .content { flex: 1; display: flex; align-items: center; justify-content: center; padding: 24px; }
    .card { text-align: center; }
    .code { font-size: 64px; font-weight: 700; color: var(--on-surface); }
    .msg { margin-top: 16px; color: rgba(223,226,238,0.70); }
    .footer { border-top: 1px solid var(--hairline); background: rgba(15,19,28,0.40); padding: 12px 24px; }
    .footer p { font-size: 12px; color: rgba(223,226,238,0.70); }
  </style>
</head>
<body>
  <div class="shell">
    <nav class="nav" aria-label="Main navigation">
      <div class="nav-brand">
        <div class="nav-brand-icon">C</div>
        <div class="nav-brand-text">UQZERA</div>
      </div>
    </nav>
    <div class="main">
      <header class="header" role="banner">
        <div style="font-size: 14px; font-weight: 600; color: var(--on-surface);">UQZERA Messenger</div>
      </header>
      <main class="content" role="main">
        <div class="card">
          <div class="code">403</div>
          <p class="msg">You do not have permission to access this page.</p>
        </div>
      </main>
      <footer class="footer" role="contentinfo">
        <p>UQZERA Messenger. E2EE. No logs.</p>
      </footer>
    </div>
  </div>
</body>
</html>`;

const STATIC_ERROR_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const PERMISSIONS_POLICY = "camera=(), microphone=(), geolocation=()";
const HSTS_HEADER = "max-age=31536000; includeSubDomains";

// Loose End 1 (F-02): verify the signed session cookie issued by /api/auth/signin.
async function hasValidSession(request: NextRequest): Promise<boolean> {
  const token = request.cookies.get("uqzera_session")?.value;
  if (!token) return false;
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) return false; // fail closed if misconfigured
  try {
    await jwtVerify(token, new TextEncoder().encode(secret), {
      issuer: "uqzera",
      audience: "uqzera-web",
      algorithms: ["HS256"],
    });
    return true;
  } catch {
    return false;
  }
}

function applyBaseSecurityHeaders(
  headers: Headers,
  isProduction: boolean,
  isLoopbackHost: boolean,
): void {
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Referrer-Policy", "no-referrer");
  headers.set("Permissions-Policy", PERMISSIONS_POLICY);
  if (isProduction && !isLoopbackHost) {
    headers.set("Strict-Transport-Security", HSTS_HEADER);
  }
}

export async function middleware(request: NextRequest) {
  const path = request.nextUrl.pathname;
  const isProduction = process.env.NODE_ENV === "production";
  const isLoopbackHost =
    request.nextUrl.hostname === "localhost" ||
    request.nextUrl.hostname === "127.0.0.1" ||
    request.nextUrl.hostname === "::1";

  // Redirect removed passphrase/lock/onboarding gates cleanly to /chats.
  if (
    path === "/lock" ||
    path.startsWith("/lock/") ||
    path === "/unlock" ||
    path.startsWith("/unlock/") ||
    path === "/setup" ||
    path.startsWith("/setup/") ||
    path === "/onboarding" ||
    path.startsWith("/onboarding/")
  ) {
    const redirectUrl = new URL("/chats", request.url);
    const response = NextResponse.redirect(redirectUrl);
    applyBaseSecurityHeaders(response.headers, isProduction, isLoopbackHost);
    return response;
  }

  // Loose End 1 (F-02): protect authenticated routes; redirect unauthenticated users to sign-in.
  if (process.env.NEXT_PUBLIC_LEGACY_AUTH === "true" && path.startsWith("/chats")) {
    if (!(await hasValidSession(request))) {
      const redirectUrl = new URL("/auth/sign-in", request.url);
      const response = NextResponse.redirect(redirectUrl);
      applyBaseSecurityHeaders(response.headers, isProduction, isLoopbackHost);
      return response;
    }
  }

  // Maintenance / forbidden pages (always enforce CSP, Permissions-Policy, and HSTS in prod)
  if (path === "/maintenance") {
    const response = new NextResponse(MAINTENANCE_HTML, {
      status: 503,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy": STATIC_ERROR_CSP,
      },
    });
    applyBaseSecurityHeaders(response.headers, isProduction, isLoopbackHost);
    return response;
  }
  if (path === "/forbidden") {
    const response = new NextResponse(FORBIDDEN_HTML, {
      status: 403,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy": STATIC_ERROR_CSP,
      },
    });
    applyBaseSecurityHeaders(response.headers, isProduction, isLoopbackHost);
    return response;
  }

  // CSP in production: allow self, Next.js static/RSC inline hydration scripts,
  // and WebAssembly (libsodium + sql.js); connect to Supabase and relay.
  // Applied unconditionally (no User-Agent crawler bypass).
  const cspDirectives = isProduction
    ? [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: https:",
        isLoopbackHost
          ? "connect-src 'self' https: wss: ws://localhost:* ws://127.0.0.1:*"
          : "connect-src 'self' https: wss:",
        "font-src 'self'",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "frame-ancestors 'none'",
        ...(isLoopbackHost ? [] : ["upgrade-insecure-requests"]),
      ].join("; ")
    : "";

  const response = NextResponse.next();
  if (cspDirectives) {
    response.headers.set("Content-Security-Policy", cspDirectives);
  }
  applyBaseSecurityHeaders(response.headers, isProduction, isLoopbackHost);
  return response;
}

export const config = {
  matcher: ["/maintenance", "/forbidden", "/((?!_next/static|_next/image|favicon|icon-).*)"],
};
