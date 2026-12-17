const CACHE_VERSION = "kmm-kra-barat-v2";
const APP_CACHE = `${CACHE_VERSION}-app`;
const RUNTIME_CACHE = `${CACHE_VERSION}-runtime`;
const APP_SHELL = [
  "./",
  "./index.html",
  "./app.js",
  "./style.css",
  "./manifest.json",
  "./logokmm.jpeg",
  "./icons/icon-192.png",
  "./icons/icon-512.png"
];
const OPTIONAL_EXTERNAL_ASSETS = [
  "https://cdn.tailwindcss.com/",
  "https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap"
];

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const appCache = await caches.open(APP_CACHE);
    await appCache.addAll(APP_SHELL);

    const runtimeCache = await caches.open(RUNTIME_CACHE);
    await Promise.all(OPTIONAL_EXTERNAL_ASSETS.map(async assetUrl => {
      try {
        const request = new Request(assetUrl, { mode: "no-cors" });
        const response = await fetch(request);
        if (response.ok || response.type === "opaque") {
          await runtimeCache.put(request, response);
        }
      } catch {
        // Optional remote styling; the local stylesheet remains available.
      }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const cacheNames = await caches.keys();
    await Promise.all(cacheNames
      .filter(name => name.startsWith("kmm-kra-barat-") && name !== APP_CACHE && name !== RUNTIME_CACHE)
      .map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

async function networkFirst(request) {
  try {
    const response = await fetch(request);
    if (response.ok) {
      const cache = await caches.open(APP_CACHE);
      await cache.put(request, response.clone());
    }
    return response;
  } catch {
    return (await caches.match(request)) ||
      (await caches.match(new URL("./index.html", self.registration.scope).href));
  }
}

async function cacheFirst(request, cacheName) {
  const cached = await caches.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok || response.type === "opaque") {
    const cache = await caches.open(cacheName);
    await cache.put(request, response.clone());
  }
  return response;
}

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);

  if (request.mode === "navigate") {
    event.respondWith(networkFirst(request));
    return;
  }

  if (url.origin === self.location.origin) {
    event.respondWith(cacheFirst(request, APP_CACHE));
    return;
  }

  if (url.hostname === "cdn.tailwindcss.com" || url.hostname === "fonts.googleapis.com") {
    event.respondWith(cacheFirst(request, RUNTIME_CACHE));
  }
});
