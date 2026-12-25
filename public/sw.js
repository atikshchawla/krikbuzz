const cacheName = "krikbuzz-shell-v1";
const shell = "/offline.html";

self.addEventListener("install", (event) => {
  const request = new Request(new URL(shell, self.location.origin), {
    credentials: "omit", cache: "reload", redirect: "error",
  });
  event.waitUntil(caches.open(cacheName).then((cache) => cache.add(request)));
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith("krikbuzz-shell-") && name !== cacheName) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

// Leave API calls, writes, assets and future push events independent of navigation.
self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET" || request.mode !== "navigate") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname !== "/") return;
  event.respondWith(fetch(request).catch(async (error) => {
    const cache = await caches.open(cacheName);
    const response = await cache.match(shell);
    if (!response) throw error;
    return response;
  }));
});
