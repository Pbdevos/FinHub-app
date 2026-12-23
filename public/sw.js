// Service worker: de app werkt volledig offline + toont push-notificaties.
const CACHE = "finhub-v41";
const SHELL = ["./", "./index.html", "./manifest.json", "./icon-192.png", "./icon-512.png", "./runtime-config.js"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (url.pathname.includes("/api/")) return;
  // De app zelf (index.html / navigaties) NETWERK-EERST: een nieuwe versie op de
  // server verschijnt direct bij de volgende opening. Offline? Dan valt de SW
  // terug op de cache.
  const isRuntimeConfig = url.pathname.endsWith("runtime-config.js");
  const isShell = e.request.mode === "navigate" || url.pathname === "/" || url.pathname.endsWith("index.html");
  if (isRuntimeConfig) {
    e.respondWith(
      fetch(e.request).then((res) => {
        if (res.ok) {
          const clone = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, clone));
        }
        return res;
      }).catch(() =>
        caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || new Response(
          "window.FINHUB_CONFIG = null;",
          { status: 200, headers: { "Content-Type": "text/javascript; charset=utf-8" } }
        ))
      )
    );
    return;
  }
  if (isShell) {
    e.respondWith(
      fetch(e.request).then((res) => {
        if (res.ok) {
          const clone = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, clone));
        }
        return res;
      }).catch(() =>
        caches.match(e.request, { ignoreSearch: true }).then(
          (hit) => hit || caches.match("./index.html", { ignoreSearch: true })
        )
      )
    );
    return;
  }
  // Overige bestanden (iconen, manifest): cache-eerst
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then(
      (hit) =>
        hit ||
        fetch(e.request).then((res) => {
          if (res.ok && e.request.method === "GET") {
            const clone = res.clone();
            caches.open(CACHE).then((c) => c.put(e.request, clone));
          }
          return res;
        }).catch(() => new Response("niet gevonden", { status: 404 }))
    )
  );
});

// Push-notificaties (Web Push, VAPID)
// Push zonder versleutelde inhoud: de meldingstekst wordt door de service
// worker van de thuisserver opgehaald (werkt bewezen; omzeilt de verplichte
// versleuteling van push-inhoud volledig).
self.addEventListener("push", (e) => {
  e.waitUntil((async () => {
    let d = {};
    if (e.data) {
      try { d = e.data.json(); } catch (err) { d = {}; }
    } else {
      try {
        const res = await fetch("/api/laatste-melding", { headers: { "Cache-Control": "no-store" } });
        if (res.ok) d = await res.json();
      } catch (err) { d = {}; }
    }
    await self.registration.showNotification(d.titel || "Financiële Hub", {
      body: d.body || "Tik om de Financiële Hub te openen.",
      icon: "./icon-192.png",
      badge: "./icon-192.png",
      tag: d.tag || "finhub",
      data: { url: d.url || "./" },
    });
  })());
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then((cs) => {
      for (const c of cs) { if ("focus" in c) return c.focus(); }
      return clients.openWindow((e.notification.data && e.notification.data.url) || "./");
    })
  );
});
