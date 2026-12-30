// Service worker: de app werkt volledig offline + toont push-notificaties.
const CACHE = "finhub-v67";
const TAILSCALE_AUTH = false;
const SHELL = ["./", "./index.html", "./accounts.js", "./manifest.json", "./icon-192.png", "./icon-512.png", "./runtime-config.js"];

self.addEventListener("install", (e) => {
  if (TAILSCALE_AUTH) {
    e.waitUntil(self.skipWaiting());
    return;
  }
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => TAILSCALE_AUTH || k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  if (TAILSCALE_AUTH) return;
  const url = new URL(e.request.url);
  if (url.pathname.includes("/api/")) return;
  // De appcode (index.html, accounts.js en navigaties) NETWERK-EERST: een nieuwe versie op de
  // server verschijnt direct bij de volgende opening. Offline? Dan valt de SW
  // terug op de cache.
  const isRuntimeConfig = url.pathname.endsWith("runtime-config.js");
  const isCode = url.pathname.endsWith("/accounts.js");
  const isShell = e.request.mode === "navigate" || url.pathname === "/" || url.pathname.endsWith("index.html") || isCode;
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
          (hit) => hit || (isCode ? new Response("offline", { status: 504, headers: { "Content-Type": "text/javascript" } }) : caches.match("./index.html", { ignoreSearch: true }))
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

self.addEventListener("push", (e) => {
  e.waitUntil((async () => {
    let d = {};
    if (e.data) {
      try { d = e.data.json(); } catch (err) {
        try { d = { body: e.data.text() }; } catch (error) { d = {}; }
      }
    }
    if (!d || typeof d !== "object") d = {};
    await self.registration.showNotification(d.titel || "Financiële Hub", {
      body: d.body || "Tik om de Financiële Hub te openen.",
      icon: "./icon-192.png",
      badge: "./icon-192.png",
      tag: d.tag || d.id || "finhub",
      data: { url: d.url || "./", id: d.id || null },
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
