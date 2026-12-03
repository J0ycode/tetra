/* Tetra service worker: offline shell for the salesman order flow. Bump VERSION to drop old caches. */
const VERSION = "v1";
const STATIC = `tetra-static-${VERSION}`;
const PAGES = `tetra-pages-${VERSION}`;
const OFFLINE_URL = "/sales/order/offline";
const PRECACHE = [OFFLINE_URL, "/sales/order/new", "/manifest.webmanifest"];

/** Cache only real, same-origin, successful responses (never login redirects). */
const cacheable = (res) => res && res.ok && !res.redirected && res.type === "basic";

/** Caches an HTML page plus the /_next/static scripts and styles it references. */
async function precachePage(url) {
  try {
    const res = await fetch(url, { credentials: "same-origin", cache: "no-store" });
    if (!cacheable(res)) return;
    const html = await res.clone().text();
    await (await caches.open(PAGES)).put(url, res);
    const assets = [...new Set(html.match(/\/_next\/static\/[^"'\s)\\]+/g) || [])];
    const statics = await caches.open(STATIC);
    await Promise.all(assets.map((a) => statics.match(a).then((hit) => hit || statics.add(a).catch(() => undefined))));
  } catch {
    // Offline or signed out: try again on a later navigation.
  }
}

async function ensureShell() {
  if (!(await caches.match(OFFLINE_URL))) await Promise.all(PRECACHE.map(precachePage));
}

self.addEventListener("install", (event) => {
  event.waitUntil(Promise.all(PRECACHE.map(precachePage)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("tetra-") && k !== STATIC && k !== PAGES).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  // Server Actions, auth and every other non-GET go straight to the network.
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/auth") || url.pathname.startsWith("/api")) return;

  // Hashed build assets never change: cache-first.
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (cacheable(res)) {
              const copy = res.clone();
              caches.open(STATIC).then((c) => c.put(req, copy));
            }
            return res;
          }),
      ),
    );
    return;
  }

  if (req.mode === "navigate") {
    // Visiting /login means signed out or session expired: drop cached pages of the previous user.
    if (url.pathname.startsWith("/login")) {
      event.waitUntil(caches.delete(PAGES));
      return;
    }
    if (!url.pathname.startsWith("/sales")) return;
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (cacheable(res)) {
            const copy = res.clone();
            event.waitUntil(caches.open(PAGES).then((c) => c.put(req, copy)).then(ensureShell));
          }
          return res;
        })
        .catch(async () => (await caches.match(req)) || (await caches.match(OFFLINE_URL)) || Response.error()),
    );
  }
});
