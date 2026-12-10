/* Caches the app shell so Gelombang opens without signal. Only gelombang-* caches are cleared: this origin also hosts Puncak Nusantara.
   Station lists live in localStorage;
   audio streams and the radio-browser API always go to the network. */
const CACHE = "gelombang-v5";
const SHELL = ["./", "index.html", "styles.css?v=5", "app.js?v=5", "manifest.webmanifest",
  "fonts/jakarta.woff2", "icons/icon.svg", "icons/icon-180.png", "icons/icon-192.png", "icons/icon-512.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith("gelombang-") && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  // The login page and its redirect must always come from the server, never from cache.
  if (url.pathname.endsWith("/login.html")) return;
  // Network first so updates land; fall back to cache when offline.
  e.respondWith(
    fetch(e.request)
      .then((r) => {
        // Only keep real pages: a redirect to the login page must not be replayed offline.
        if (r.ok && r.type === "basic" && !r.redirected && !r.headers.get("x-gelombang-locked")) {
          const copy = r.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return r;
      })
      .catch(() => caches.match(e.request).then((r) => r || caches.match("index.html")))
  );
});
