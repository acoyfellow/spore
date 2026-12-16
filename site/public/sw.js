const CACHE_NAME = "spore-pwa-v3";
const PRECACHE_URLS = [
  "/manifest.webmanifest",
  "/favicon.ico",
  "/favicon.svg",
  "/apple-touch-icon.png",
  "/icon-192.png",
  "/icon-512.png",
  "/icon-maskable-192.png",
  "/icon-maskable-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("spore-pwa-") && k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (
    url.pathname.startsWith("/api/") ||
    url.pathname === "/api" ||
    url.pathname.startsWith("/mcp") ||
    url.pathname.startsWith("/ws") ||
    url.pathname.startsWith("/ssh")
  ) {
    return;
  }

  // HTML contains viewer-specific boot data. Never persist it or substitute
  // another route's document. The browser retains the exact URL for retry.
  if (req.mode === "navigate") {
    event.respondWith(fetch(req).catch(() => new Response(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Offline · Spore</title><style>
body{margin:0;background:#07100d;color:#e7f5ef;font:16px/1.6 system-ui}main{max-width:28rem;margin:18vh auto;padding:1.5rem}
strong{color:#9eeaba;font-family:monospace}h1{line-height:1.2}button{background:#a3f4ba;color:#07100d;font:inherit;font-weight:600;padding:.7rem 1.2rem;border:0;border-radius:.55rem;cursor:pointer}
</style></head><body><main><strong>SPORE</strong><h1>You're offline</h1><p>Reconnect to load this page. Your address is unchanged.</p>
<button type="button" onclick="location.reload()">Try again</button></main></body></html>`, {
      status:503, headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store"}
    })));
    return;
  }
  if (PRECACHE_URLS.includes(url.pathname) || /^\/(assets|fonts|brand)\//.test(url.pathname)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const hit = await cache.match(req);
      if (hit) {return hit;}
      const response = await fetch(req);
      if (response.status === 200 && !response.redirected && !/private|no-store/i.test(response.headers.get("cache-control") || "") &&
          !/text\/html/i.test(response.headers.get("content-type") || "")) {
        await cache.put(req,response.clone()).catch(()=>{});
      }
      return response;
    })());
  }
});

self.addEventListener("push", (event) => {
  let payload = { title: "Spore", body: "New repository activity", url: "/", tag: "spore" };
  try {
    if (event.data) {
      const parsed = event.data.json();
      if (parsed && typeof parsed === "object") {
        payload = { ...payload, ...parsed };
      }
    }
  } catch {
    try {
      const text = event.data ? event.data.text() : "";
      if (text) {payload.body = text;}
    } catch {}
  }
  event.waitUntil(
    self.registration.showNotification(payload.title || "Spore", {
      body: payload.body || "",
      icon: payload.icon || "/icon-192.png",
      badge: "/favicon-32x32.png",
      tag: payload.tag || "spore",
      data: { url: payload.url || "/" },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = (event.notification && event.notification.data && event.notification.data.url) || "/";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ("focus" in client) {
          client.navigate(targetUrl).catch(() => {});
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
