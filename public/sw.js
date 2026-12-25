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

// Leave API calls, writes, assets and push events independent of navigation.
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

self.addEventListener("push", (event) => {
  let data;
  try {
    data = event.data?.json();
  } catch {
    return;
  }
  if (!Number.isSafeInteger(data?.seq) || data.seq < 1 || typeof data.body !== "string" ||
      !Number.isFinite(data.timestamp) || Date.now() - data.timestamp > 30000) return;
  event.waitUntil(self.registration.showNotification("Wicket! · Krikbuzz Live", {
    body: data.body, icon: "/ball-192.png", tag: "wicket-demo-" + data.seq,
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const match = windows.find((client) => client.url === self.location.origin + "/");
    return match ? match.focus() : self.clients.openWindow("/");
  })());
});
