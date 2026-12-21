// In-memory rate limiter: 5 per email/alias / 20 per IP per 15 min per route.
// shortcut: single-process memory only; replace with Redis when scaling to multiple instances.

type Bucket = { emails: Map<string, number[]>; ips: Map<string, number[]> };
const bucket: Bucket = { emails: new Map(), ips: new Map() };
const WINDOW_MS = 15 * 60 * 1000;
const EMAIL_LIMIT = 5;
const IP_LIMIT = 20;
const MAX_ENTRIES = 10_000;

function prune(entries: Map<string, number[]>, now: number): void {
  for (const [key, timestamps] of entries) {
    const recent = timestamps.filter((t) => now - t < WINDOW_MS);
    if (recent.length === 0) entries.delete(key);
    else entries.set(key, recent);
  }
  while (entries.size >= MAX_ENTRIES) {
    const oldestKey = entries.keys().next().value;
    if (oldestKey === undefined) break;
    entries.delete(oldestKey);
  }
}

function getScope(request: Request): string {
  try {
    return new URL(request.url).pathname || "default";
  } catch {
    return "default";
  }
}

export async function checkRateLimit(request: Request): Promise<{ allowed: boolean; retryAfterMs?: number }> {
  const scope = getScope(request);
  const forwarded = request.headers.get("x-forwarded-for");
  const ip = forwarded ? forwarded.split(",")[0].trim() || "unknown" : "unknown";
  const ipKey = `${scope}:${ip}`;

  let body: { email?: unknown; alias?: unknown } = {};
  const contentType = (request.headers.get("content-type") || "").toLowerCase();
  const skipBodyParse =
    contentType.includes("multipart/form-data") ||
    contentType.includes("application/octet-stream");
  if (!skipBodyParse) {
    try {
      const parsed = await request.clone().json().catch(() => ({}));
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        body = parsed as { email?: unknown; alias?: unknown };
      }
    } catch {
      /* ignore */
    }
  }

  const rawIdentifier =
    typeof body.email === "string"
      ? body.email
      : typeof body.alias === "string"
        ? body.alias
        : undefined;
  const normalizedId = rawIdentifier ? rawIdentifier.trim().toLowerCase() : undefined;
  const emailKey = normalizedId ? `${scope}:${normalizedId}` : undefined;

  const now = Date.now();
  if (emailKey) prune(bucket.emails, now);
  prune(bucket.ips, now);

  const emailHits = emailKey ? (bucket.emails.get(emailKey) ?? []) : [];
  const ipHits = bucket.ips.get(ipKey) ?? [];

  if (emailHits.length >= EMAIL_LIMIT || ipHits.length >= IP_LIMIT) {
    const blockingTimestamps: number[] = [];
    if (emailHits.length >= EMAIL_LIMIT && emailHits.length > 0) {
      blockingTimestamps.push(emailHits[0]);
    }
    if (ipHits.length >= IP_LIMIT && ipHits.length > 0) {
      blockingTimestamps.push(ipHits[0]);
    }
    const oldest = blockingTimestamps.length > 0 ? Math.min(...blockingTimestamps) : now;
    return { allowed: false, retryAfterMs: Math.max(1000, WINDOW_MS - (now - oldest)) };
  }

  if (emailKey) {
    const prev = bucket.emails.get(emailKey) ?? [];
    prev.push(now);
    bucket.emails.set(emailKey, prev);
  }
  const prevIp = bucket.ips.get(ipKey) ?? [];
  prevIp.push(now);
  bucket.ips.set(ipKey, prevIp);

  return { allowed: true };
}
