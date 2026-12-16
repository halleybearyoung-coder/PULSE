/*
 * Pulse's service worker. It makes Pulse installable as an app, lets it open without a
 * connection (chats still need one), and shows notifications on phones, where only a
 * service worker may show them.
 *
 * Only this site's own files are cached. Firebase, Google and everything else from other
 * sites always go straight to the network.
 */
const CACHE = 'pulse-shell-v1';
const ASSETS = 'pulse-assets-v1';
const MAX_ASSETS = 80;
const SHELL = ['./', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png', './pulse.svg'];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE).then((cache) => Promise.all(SHELL.map((url) => cache.add(url).catch(() => {})))),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key !== CACHE && key !== ASSETS) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const scope = new URL(self.registration.scope).pathname;
  if (!url.pathname.startsWith(scope)) return;

  // Pages: always try the network first so a new version shows up right away.
  if (req.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const res = await fetch(req);
          if (res.ok) (await caches.open(CACHE)).put('./', res.clone());
          return res;
        } catch {
          return (await caches.match('./', { cacheName: CACHE })) || Response.error();
        }
      })(),
    );
    return;
  }

  // Built files have their content's fingerprint in the name, so a cached copy is never stale.
  if (url.pathname.startsWith(scope + 'assets/')) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(ASSETS);
        const hit = await cache.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok) {
          await cache.put(req, res.clone());
          const keys = await cache.keys();
          for (const old of keys.slice(0, Math.max(0, keys.length - MAX_ASSETS))) await cache.delete(old);
        }
        return res;
      })(),
    );
    return;
  }

  // Icons, manifest: network, falling back to the cached copy.
  event.respondWith(
    (async () => {
      try {
        const res = await fetch(req);
        if (res.ok && SHELL.some((p) => new URL(p, self.registration.scope).href === url.href)) (await caches.open(CACHE)).put(req, res.clone());
        return res;
      } catch {
        return (await caches.match(req)) || Response.error();
      }
    })(),
  );
});

// Clicking a notification: bring Pulse to the front and open that chat.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const scope = self.registration.scope;
      const client = windows.find((c) => c.url.startsWith(scope)) || windows[0];
      if (client) {
        await client.focus();
        client.postMessage({ type: 'pulse-notification-click', tag: event.notification.tag, channelId: data.channelId || null });
        return;
      }
      await self.clients.openWindow(data.channelId ? `${scope}?open=${encodeURIComponent(data.channelId)}` : scope);
    })(),
  );
});
