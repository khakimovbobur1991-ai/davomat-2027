// Oflayn ishlash uchun: ilova fayllari keshda saqlanadi. Supabase so'rovlari keshlanmaydi.
const CACHE = "davomat-v21";
const SHELL = ["./", "./index.html", "./styles.css", "./config.js", "./i18n.js", "./js/core.js", "./js/kirish.js", "./js/davomat.js", "./js/bosh.js", "./js/xodimlar.js", "./js/tabel.js", "./js/hisobot.js", "./js/vazifalar.js", "./js/profil.js", "./js/tatil_grafik.js", "./js/tuzilma.js", "./js/sozlamalar.js", "./js/main.js", "./icon.svg", "./icon-192.png", "./icon-512.png", "./apple-touch-icon.png", "./js/ornatish.js", "./js/koshirish.js", "./img/elektrokara.webp", "./manifest.webmanifest",
  "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.0"];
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
