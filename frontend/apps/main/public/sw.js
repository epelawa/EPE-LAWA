/*
 * EPE LAWA service worker for notifications and explicitly saved public stories.
 *
 * Notification permission is requested separately by the browser UI. Offline reading
 * never caches a network response or a signed-in page.
 */

self.addEventListener("install", (event) => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

// Same-origin paths only (the worker never follows absolute URLs).
const SAFE_PATH = /^\/[A-Za-z0-9/_?=&%.-]*$/;
const safePath = (value) => typeof value === "string" && value.length <= 600 && SAFE_PATH.test(value) && !value.startsWith("//") ? value : null;

self.addEventListener("push", (event) => {
  let title = "EPE LAWA";
  let options = { body: "", tag: null, data: { url: "/" } };
  try {
    const parsed = event.data ? event.data.json() : {};
    // Two shapes arrive here: our own VAPID payload {title, body, url, kind, image, tag}
    // and Firebase Cloud Messaging's {notification: {...}, data: {...}}.
    const fcm = parsed && typeof parsed.notification === "object" && parsed.notification ? parsed.notification : null;
    const extra = parsed && typeof parsed.data === "object" && parsed.data ? parsed.data : {};
    const raw = fcm ? { ...extra, ...fcm, url: extra.url, kind: extra.kind, tag: extra.tag, image: extra.image || fcm.image } : parsed;
    if (typeof raw.title === "string" && raw.title.trim().length > 0 && raw.title.length <= 140) {
      title = raw.title.trim();
    }
    if (typeof raw.body === "string" && raw.body.trim().length > 0 && raw.body.length <= 1000) {
      options.body = raw.body.trim();
    }
    const url = safePath(raw.url);
    if (url) options.data = { url };
    if (typeof raw.kind === "string" && raw.kind.length > 0 && raw.kind.length <= 40) {
      options.tag = `epelawa:${raw.kind}`;
    }
    // A per-story tag means the same story never shows twice on one device.
    if (typeof raw.tag === "string" && /^[A-Za-z0-9:_-]{1,120}$/.test(raw.tag)) options.tag = raw.tag;
    // The story's cover photo, served by this site (/news/{slug}/cover).
    const image = safePath(raw.image);
    if (image) options.image = image;
  } catch {
    // Keep the safe fallback payload above on anything unparseable.
  }
  options.body = options.body || "There is an update on EPE LAWA.";
  options.icon = "/brand-logo.webp";
  // Android masks the badge to its alpha channel: use the one-colour logo cut-out.
  options.badge = "/notification-badge.png";
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  let target = "/";
  const raw = event.notification.data && event.notification.data.url;
  if (safePath(raw)) target = raw;
  event.waitUntil((async () => {
    const clientList = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of clientList) {
      try {
        const path = new URL(client.url).pathname;
        if (path === target || path === target.split("?")[0]) {
          await client.focus();
          if (path !== target) await client.navigate(target);
          return;
        }
      } catch {
        // Uninspectable client; fall through to opening a new window.
      }
    }
    await self.clients.openWindow(target);
  })());
});

// Use the original URL for an explicitly saved article. No network response or
// signed-in page is ever added to this cache by the worker.
const STORY_CACHE = "epelawa-offline-stories-v1";
const STORY_NETWORK_MS = 8000;

async function savedStory(path) {
  try { return await caches.match(path, { cacheName: STORY_CACHE }); }
  catch { return undefined; } // denied/evicted browser storage is not a fatal error
}

function storyUnavailable() {
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Story unavailable offline | EPE LAWA</title><style>body{margin:0;background:#f1f4fa;color:#17264a;font:1rem/1.7 system-ui,sans-serif}main{max-width:38rem;margin:10vh auto;padding:24px}a{color:#294b91;display:inline-block;min-height:44px}h1{line-height:1.2}</style></head><body><main><p>EPE LAWA</p><h1>This story is unavailable offline.</h1><p>No saved copy could be opened on this browser. Reconnect and reload this address. Stories explicitly saved while online can be read here later; offline copies do not include later updates.</p><a href="">Try again</a></main></body></html>`, {
    status: 503,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
      "x-content-type-options": "nosniff",
      "x-robots-tag": "noindex",
    },
  });
}

async function readStory(request, path) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  request.signal.addEventListener("abort", abort, { once: true });
  if (request.signal.aborted) abort();
  const timer = setTimeout(abort, STORY_NETWORK_MS);
  try {
    // Bound waiting for network response headers. A normal online correction,
    // removal, auth refusal or rate limit wins; only temporary 5xx/network errors
    // fall back to the already-labelled, explicitly saved text-only copy.
    const response = await fetch(request, { signal: controller.signal });
    if (response.status === 404 || response.status === 410) {
      try { const cache = await caches.open(STORY_CACHE); await cache.delete(path); }
      catch { /* still show the authoritative removal even if storage is denied */ }
      return response;
    }
    if (response.status >= 500) {
      const saved = await savedStory(path);
      if (saved) {
        void response.body?.cancel().catch(() => undefined);
        return saved;
      }
    }
    return response;
  } catch {
    return await savedStory(path) || storyUnavailable();
  } finally {
    clearTimeout(timer);
    request.signal.removeEventListener("abort", abort);
  }
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || request.mode !== "navigate") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !/^\/news\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(url.pathname)) return;
  event.respondWith(readStory(request, url.pathname));
});
