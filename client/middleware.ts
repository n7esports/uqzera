import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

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
const PERMISSIONS_POLICY =
  "geolocation=(), payment=(), usb=(), camera=(self), microphone=(self)";
const HSTS_HEADER = "max-age=63072000; includeSubDomains; preload";

function generateCspNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function applyBaseSecurityHeaders(
  headers: Headers,
  isProduction: boolean,
  isLoopbackHost: boolean,
): void {
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Referrer-Policy", "no-referrer");
  headers.set("Cross-Origin-Opener-Policy", "same-origin");
  headers.set("Cross-Origin-Resource-Policy", "same-origin");
  headers.set("Permissions-Policy", PERMISSIONS_POLICY);
  if (isProduction && !isLoopbackHost) {
    headers.set("Strict-Transport-Security", HSTS_HEADER);
  }
}

const RELAY_ORIGIN_COOKIE = "uqzera_relay_origin";

function parseValidatedRelayOrigin(
  rawValue: string | undefined,
  options: { allowPath?: boolean } = {},
): string[] {
  if (!rawValue) return [];
  let candidate = rawValue;
  try {
    candidate = decodeURIComponent(rawValue);
  } catch {
    return [];
  }
  if (!candidate || /\s/.test(candidate)) return [];
  if (candidate.includes("?") || candidate.includes("#")) return [];

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return [];
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "wss:") {
    return [];
  }
  if (parsed.username || parsed.password) {
    return [];
  }
  if (!options.allowPath && parsed.pathname !== "" && parsed.pathname !== "/") {
    return [];
  }
  if (parsed.search || parsed.hash) {
    return [];
  }
  if (!parsed.hostname || /[\s;'"]/.test(parsed.host)) {
    return [];
  }

  return [`https://${parsed.host}`, `wss://${parsed.host}`];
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
    path.startsWith("/onboarding/") ||
    path === "/auth" ||
    path.startsWith("/auth/")
  ) {
    const redirectUrl = new URL("/chats", request.url);
    const response = NextResponse.redirect(redirectUrl);
    applyBaseSecurityHeaders(response.headers, isProduction, isLoopbackHost);
    return response;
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

  const nonce = generateCspNonce();
  const relayConnectOriginSet = new Set<string>([
    "https://uqzera-private-messenger.onrender.com",
    "wss://uqzera-private-messenger.onrender.com",
  ]);
  for (const origin of parseValidatedRelayOrigin(
    process.env.NEXT_PUBLIC_RELAY_URL?.trim(),
    { allowPath: true },
  )) {
    relayConnectOriginSet.add(origin);
  }
  const cookieRelayRaw = request.cookies.get(RELAY_ORIGIN_COOKIE)?.value;
  for (const origin of parseValidatedRelayOrigin(cookieRelayRaw)) {
    relayConnectOriginSet.add(origin);
  }
  const relayConnectOrigins = Array.from(relayConnectOriginSet);

  // Strict nonce-based CSP in production (no 'unsafe-inline' in script-src).
  // Restrict connect-src to 'self', the default Render relay, and at most one
  // strictly validated custom relay origin from the uqzera_relay_origin cookie.
  const cspDirectives = isProduction
    ? [
        "default-src 'self'",
        `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' 'wasm-unsafe-eval'`,
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "media-src 'self' blob:",
        isLoopbackHost
          ? `connect-src 'self' ${relayConnectOrigins.join(" ")} http://localhost:* http://127.0.0.1:* ws://localhost:* ws://127.0.0.1:*`
          : `connect-src 'self' ${relayConnectOrigins.join(" ")}`,
        "font-src 'self'",
        "object-src 'none'",
        "base-uri 'none'",
        "form-action 'self'",
        "frame-ancestors 'none'",
        ...(isLoopbackHost ? [] : ["upgrade-insecure-requests"]),
      ].join("; ")
    : "";

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  if (cspDirectives) {
    requestHeaders.set("Content-Security-Policy", cspDirectives);
  }
  const response = NextResponse.next({
    request: { headers: requestHeaders },
  });
  if (cspDirectives) {
    response.headers.set("Content-Security-Policy", cspDirectives);
  }
  response.headers.set("x-nonce", nonce);
  applyBaseSecurityHeaders(response.headers, isProduction, isLoopbackHost);
  return response;
}

export const config = {
  matcher: [
    "/maintenance",
    "/forbidden",
    "/((?!_next/static|_next/image|favicon|icon-|sitemap\\.xml|robots\\.txt|google).*)",
  ],
};
