import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const DEFAULT_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const DEFAULT_MAX_MESSAGES_PER_ROUTE = 200;
const DEFAULT_MAX_QUEUES = 100_000;
const DEFAULT_MAX_QUEUED_BYTES = 128 * 1024 * 1024;

export function queueEntryBytes(entry) {
  const message =
    typeof entry?.message === "string"
      ? entry.message
      : JSON.stringify(entry?.message ?? null);
  return (
    256 +
    Buffer.byteLength(String(entry?.id ?? ""), "utf8") +
    Buffer.byteLength(message, "utf8")
  );
}

/**
 * Persistent offline relay queue store backed by atomic JSON file writes.
 * Stores only opaque ciphertext envelopes, enforces 7-day TTL, per-route cap,
 * and global 128 MB LRU eviction, and purges acknowledged envelopes immediately.
 */
export function createQueueStore(options = {}) {
  const filePath =
    typeof options.filePath === "string" && options.filePath.trim() && options.filePath.trim() !== ":memory:"
      ? options.filePath.trim()
      : null;
  const ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
  const maxMessagesPerRoute = options.maxMessagesPerRoute ?? DEFAULT_MAX_MESSAGES_PER_ROUTE;
  const maxQueues = options.maxQueues ?? DEFAULT_MAX_QUEUES;
  const maxQueuedBytes = options.maxQueuedBytes ?? DEFAULT_MAX_QUEUED_BYTES;

  const routes = new Map();
  let queuedBytes = 0;

  function removeQueuedBytes(entries) {
    for (const entry of entries) {
      queuedBytes -= queueEntryBytes(entry);
    }
    if (queuedBytes < 0) queuedBytes = 0;
  }

  function persist() {
    if (!filePath) return;
    mkdirSync(dirname(filePath), { recursive: true });
    const serialized = JSON.stringify({
      version: 1,
      routes: Array.from(routes.entries()),
    });
    const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    try {
      writeFileSync(tmpPath, serialized, { encoding: "utf8", mode: 0o600 });
      renameSync(tmpPath, filePath);
    } catch (error) {
      try {
        unlinkSync(tmpPath);
      } catch {
        // Ignore cleanup errors on failed temp write.
      }
      throw error;
    }
  }

  function loadFromDisk() {
    if (!filePath) return;
    let raw;
    try {
      raw = readFileSync(filePath, "utf8");
    } catch (error) {
      if (error && error.code === "ENOENT") return;
      return;
    }

    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return;
    }

    if (!parsed || !Array.isArray(parsed.routes)) return;

    const cutoff = Date.now() - ttlMs;
    let modified = false;

    for (const item of parsed.routes) {
      if (!Array.isArray(item) || item.length !== 2) {
        modified = true;
        continue;
      }
      const [route, entries] = item;
      if (typeof route !== "string" || !Array.isArray(entries)) {
        modified = true;
        continue;
      }
      if (routes.size >= maxQueues) {
        modified = true;
        break;
      }

      const validEntries = [];
      for (const entry of entries) {
        if (
          !entry ||
          typeof entry !== "object" ||
          typeof entry.id !== "string" ||
          !Number.isSafeInteger(entry.createdAt) ||
          entry.createdAt <= cutoff
        ) {
          modified = true;
          continue;
        }
        const entryBytes = queueEntryBytes(entry);
        if (entryBytes > maxQueuedBytes) {
          modified = true;
          continue;
        }
        if (validEntries.length >= maxMessagesPerRoute) {
          const evicted = validEntries.shift();
          if (evicted) removeQueuedBytes([evicted]);
          modified = true;
        }
        if (queuedBytes + entryBytes > maxQueuedBytes) {
          modified = true;
          continue;
        }
        queuedBytes += entryBytes;
        validEntries.push({
          id: entry.id,
          message: entry.message,
          createdAt: entry.createdAt,
        });
      }

      if (validEntries.length > 0) {
        routes.set(route, validEntries);
      } else {
        modified = true;
      }
    }

    if (modified) {
      persist();
    }
  }

  loadFromDisk();

  function push(route, id, message, now = Date.now()) {
    let pending = routes.get(route);
    if (!pending) {
      if (routes.size >= maxQueues) return false;
      pending = [];
      routes.set(route, pending);
    }
    if (pending.some((entry) => entry.id === id)) return true;

    // LRU eviction when per-route cap (200) is reached.
    while (pending.length >= maxMessagesPerRoute) {
      const evicted = pending.shift();
      if (evicted) removeQueuedBytes([evicted]);
    }

    const entry = { id, message, createdAt: now };
    const entryBytes = queueEntryBytes(entry);
    if (entryBytes > maxQueuedBytes) return false;

    // Global 128 MB cap with LRU eviction across oldest routes.
    while (queuedBytes + entryBytes > maxQueuedBytes && routes.size > 0) {
      const oldestRouteKey = routes.keys().next().value;
      if (oldestRouteKey === undefined) break;
      const oldestList = routes.get(oldestRouteKey);
      if (oldestList && oldestList.length > 0) {
        const evicted = oldestList.shift();
        if (evicted) removeQueuedBytes([evicted]);
        if (oldestList.length === 0) routes.delete(oldestRouteKey);
      } else {
        routes.delete(oldestRouteKey);
      }
    }

    if (queuedBytes + entryBytes > maxQueuedBytes) return false;
    queuedBytes += entryBytes;
    pending.push(entry);
    persist();
    return true;
  }

  function get(route) {
    return routes.get(route) ?? [];
  }

  function ack(route, messageId) {
    const pending = routes.get(route);
    if (!pending) return false;
    const removed = pending.filter((entry) => entry.id === messageId);
    if (removed.length === 0) return false;
    const kept = pending.filter((entry) => entry.id !== messageId);
    removeQueuedBytes(removed);
    if (kept.length === 0) routes.delete(route);
    else routes.set(route, kept);
    persist();
    return true;
  }

  function pruneExpired(now = Date.now()) {
    const cutoff = now - ttlMs;
    let removedCount = 0;
    for (const [route, pending] of routes) {
      const kept = pending.filter((entry) => entry.createdAt > cutoff);
      const expired = pending.filter((entry) => entry.createdAt <= cutoff);
      if (expired.length > 0) {
        removedCount += expired.length;
        removeQueuedBytes(expired);
        if (kept.length === 0) routes.delete(route);
        else routes.set(route, kept);
      }
    }
    if (removedCount > 0) {
      persist();
    }
    return removedCount;
  }

  function stats() {
    return {
      routes: routes.size,
      queuedBytes,
      filePath,
    };
  }

  return {
    push,
    get,
    ack,
    pruneExpired,
    stats,
  };
}
