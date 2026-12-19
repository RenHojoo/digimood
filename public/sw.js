// The build id below is replaced at build time (vite.config.ts) with a hash of
// the build output, so every new build gets its own cache and old ones are purged.
const CACHE = "digimood-__BUILD_ID__";
const SHELL = ["./", "./icon.png", "./manifest.json"];

// Precache the shell plus the hashed JS/CSS that index.html references, so the
// app also works offline right after its first visit.
self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const html = await (await fetch("./", { cache: "reload" })).text();
    const assets = [...html.matchAll(/(?:src|href)="(\.?\/?assets\/[^"]+)"/g)].map(m => m[1].replace(/^\//, "./"));
    await cache.addAll([...SHELL, ...assets]);
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const { request } = event;
  if (request.method !== "GET" || new URL(request.url).origin !== self.location.origin) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (request.mode === "navigate") {
      // Network-first so an updated shell reaches installed clients immediately.
      // Only the app root is cached — other pages (privacy.html) must never
      // overwrite the saved shell, or offline starts would show them instead.
      try {
        const response = await fetch(request);
        if (response.ok && new URL(request.url).pathname.endsWith("/")) cache.put("./", response.clone());
        return response;
      } catch {
        return (await cache.match("./")) ?? Response.error();
      }
    }
    const cached = await cache.match(request);
    if (cached) return cached;
    const response = await fetch(request);
    if (response.ok) cache.put(request, response.clone());
    return response;
  })());
});
