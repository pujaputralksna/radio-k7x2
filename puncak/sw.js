/* Puncak Nusantara offline cache. The whole game is one HTML file, so caching it is enough to play without signal.
   Stale-while-revalidate: open instantly from cache, fetch the newer copy in the background for next time.
   This origin also hosts the Gelombang radio, so only caches named puncak-* are ever touched here. */
const CACHE = "puncak-d7e372fc9d";
const SHELL = ["./", "index.html", "manifest.webmanifest", "icons/icon.svg", "icons/icon-180.png", "icons/icon-192.png", "icons/icon-512.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith("puncak-") && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then((c) =>
    c.match(req, { ignoreSearch: true }).then((hit) => {
      const net = fetch(req).then((r) => {
        if (r.ok && r.type === "basic") c.put(req, r.clone());
        return r;
      }).catch(() => hit || c.match("index.html"));
      if (hit) { e.waitUntil(net.catch(() => {})); return hit; }
      return net;
    })));
});
