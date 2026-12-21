// UQZERA service worker.
//
// Strategy:
//  - WebSocket upgrades are never touched (the relay is a live socket).
//  - /api/ and any streaming response is network-only (never cache it).
//  - Navigations and the manifest are network-first with a clean offline fallback.
//  - Other assets use stale-while-revalidate. Nothing stores message content.

const SHELL_CACHE = 'UQZERA-shell-v1';
const SHELL_ASSETS = ['/', '/manifest.json', '/favicon.svg'];
// F-42: strict TTL for the offline navigation fallback (1 hour).
const SHELL_TTL_MS = 60 * 60 * 1000;

function offlineShell() {
  return new Response(
    '<!doctype html><meta charset="utf-8"><title>UQZERA</title><p>Offline. Reconnect to open UQZERA.</p>',
    { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
  );
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then(async (cache) => {
        await cache.addAll(SHELL_ASSETS);
        await cache.put('/__shell_cached_at', new Response(String(Date.now())));
      })
      .catch(() => {
        // A failed shell warm-up must not block installation; the fetch
        // handler will populate the cache lazily on first visit.
      })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names
            .filter((name) => name.startsWith('UQZERA-shell-') && name !== SHELL_CACHE)
            .map((name) => caches.delete(name))
        )
      )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (
    url.pathname.startsWith('/_next/webpack-hmr') ||
    url.pathname.startsWith('/__nextjs') ||
    url.searchParams.has('_rsc')
  ) return;

  const isWebSocket =
    url.protocol === 'ws:' ||
    url.protocol === 'wss:' ||
    request.mode === 'websocket' ||
    request.headers.get('upgrade')?.toLowerCase() === 'websocket';
  if (isWebSocket) return;

  const bypassCache =
    url.pathname.startsWith('/api/') ||
    request.headers.get('accept')?.includes('text/event-stream');
  if (bypassCache) {
    event.respondWith(fetch(request, { cache: 'no-store' }));
    return;
  }

  // Navigations and manifest: network-first. F-39/F-42: authenticated HTML is
  // never persisted; only cacheable responses get a TTL-stamped offline copy.
  if (request.mode === 'navigate' || url.pathname === '/manifest.json') {
    const isManifest = url.pathname === '/manifest.json';
    const key = isManifest ? '/manifest.json' : '/';
    event.respondWith(
      fetch(request)
        .then((response) => {
          const cacheControl = (response.headers.get('cache-control') || '').toLowerCase();
          const mustNotStore =
            !response.ok ||
            cacheControl.includes('no-store') ||
            cacheControl.includes('no-cache') ||
            cacheControl.includes('private');
          if (!mustNotStore) {
            const copy = response.clone();
            void caches.open(SHELL_CACHE).then((cache) =>
              cache.put(key, copy).then(() =>
                isManifest
                  ? undefined
                  : cache.put('/__shell_cached_at', new Response(String(Date.now())))
              )
            );
          }
          return response;
        })
        .catch(async () => {
          const cache = await caches.open(SHELL_CACHE);
          const cached = await cache.match(key);
          if (!cached) return isManifest ? Response.error() : offlineShell();
          if (isManifest) return cached;
          const stamp = await cache.match('/__shell_cached_at');
          const cachedAt = stamp ? Number(await stamp.text()) : 0;
          // Expired shells are dropped instead of served as stale HTML.
          if (!cachedAt || Date.now() - cachedAt > SHELL_TTL_MS) {
            void cache.delete('/');
            void cache.delete('/__shell_cached_at');
            return offlineShell();
          }
          return cached;
        })
    );
    return;
  }

  // Static assets: stale-while-revalidate.
  event.respondWith(
    caches.match(request).then((cached) => {
      const network = fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            void caches
              .open(SHELL_CACHE)
              .then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => cached ?? Response.error());
      return cached || network;
    })
  );
});

self.addEventListener('push', (event) => {
  // F-42: never render push payload content. The server sends opaque signals
  // only; even if a malicious/misconfigured payload carried text, we ignore
  // event.data entirely so no message content can leak onto the lock screen.
  event.waitUntil(
    self.registration.showNotification('UQZERA', {
      body: 'New encrypted message received',
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      data: { url: '/' },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(
      (clients) => {
        const existingClient = clients.find(
          (client) => 'focus' in client
        );
        if (existingClient) {
          return existingClient.focus();
        }
        return self.clients.openWindow(
          event.notification.data?.url || '/'
        );
      }
    )
  );
});
