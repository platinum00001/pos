/* Service worker: offline app shell + menu.json. Supabase/API calls go to the network
   (the menu is also cached in localStorage by pos-core.js, so it works offline). */
const VERSION = "pos-v2";
const SHELL = [
  "./", "index.html", "manifest.json", "menu.json",
  "shared/styles.css", "shared/config.js", "shared/pos-core.js",
  "pos/", "pos/index.html", "pos/pos.css", "pos/pos.js",
  "kiosk/", "kiosk/index.html", "kiosk/kiosk.js",
  "admin/", "admin/index.html", "admin/admin.css", "admin/admin.js",
  "icons/icon-192.png", "icons/icon-512.png", "icons/maskable-512.png", "icons/apple-touch-icon.png"
];
self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return; // Supabase / Square: network only
  // network-first (so menu/code updates show immediately), fall back to cache offline
  e.respondWith(
    fetch(req).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || caches.match(new URL("./index.html", self.registration.scope).href)))
  );
});
