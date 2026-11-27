// Oflayn ishlash uchun: ilova fayllari keshda saqlanadi. Supabase so'rovlari keshlanmaydi.
const CACHE = "davomat-v5";
const SHELL = ["./", "./index.html", "./styles.css", "./config.js", "./i18n.js", "./app.js", "./icon.svg", "./manifest.webmanifest",
  "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"];
self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => Promise.allSettled(SHELL.map(u => c.add(u)))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.hostname.endsWith("supabase.co")) return;
  // Avval tarmoq, bo'lmasa kesh
  e.respondWith(
    fetch(e.request, url.origin === location.origin ? { cache: "no-cache" } : undefined).then(r => {
      if (r.ok && (url.origin === location.origin || url.hostname === "cdn.jsdelivr.net")) {
        const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy));
      }
      return r;
    }).catch(() => caches.match(e.request).then(m => m || caches.match("./index.html")))
  );
});
