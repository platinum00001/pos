/* Service worker: offline app shell + menu.json. Supabase/API calls go to the network
   (the menu is also cached in localStorage by pos-core.js, so it works offline).
   Item photos (assets/items/*) are NOT precached: they load lazily and are kept in a
   separate runtime cache (cache-first) so they keep working offline once seen. */
const VERSION = "pos-v11-seasonal-menu";
const IMG_CACHE = "pos-img-v1";
const SHELL = [
  "./", "index.html", "manifest.json", "menu.json",
  "shared/styles.css", "shared/config.js", "shared/pos-core.js", "shared/ticket-pdf.js", "shared/square-pay.js", "css/theme-classic.css", "css/theme-syren.css",
  "pos/", "pos/index.html", "pos/pos.css", "pos/pos.js",
  "kiosk/", "kiosk/index.html", "kiosk/kiosk.js",
  "admin/", "admin/index.html", "admin/admin.css", "admin/admin.js",
  "icons/icon-192.png", "icons/icon-512.png", "icons/maskable-512.png", "icons/apple-touch-icon.png",
  "icons/favicon.ico", "icons/favicon-64.png",
  "assets/brand/syren-logo-160.webp", "assets/brand/syren-logo-320.webp", "assets/brand/syren-logo-320.png"
];
self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION && k !== IMG_CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  // Google Fonts: cache-first so the serif/sans faces survive offline after first load
  if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com") {
    e.respondWith(caches.open(IMG_CACHE).then(c => c.match(req).then(hit => hit || fetch(req).then(res => { if (res.ok || res.type === "opaque") c.put(req, res.clone()); return res; }))).catch(() => caches.match(req)));
    return;
  }
  if (url.origin !== location.origin) return; // Supabase / Square: network only
  // Item photos: cache-first runtime cache (lazy, not precached)
  if (/\/assets\/items\//.test(url.pathname)) {
    e.respondWith(caches.open(IMG_CACHE).then(c => c.match(req).then(hit => hit || fetch(req).then(res => { if (res.ok) c.put(req, res.clone()); return res; }))));
    return;
  }
  // everything else: network-first (so menu/code updates show immediately), fall back to cache offline
  e.respondWith(
    fetch(req).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || caches.match(new URL("./index.html", self.registration.scope).href)))
  );
});
