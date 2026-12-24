// Caches the app so it opens offline. Data files and the page are network-first with the
// saved copy as backup; on a weak connection the saved copy is used after a few seconds.
// The map library is cached the first time it loads.
const V = "la-fishing-v129";
const CDN_CACHE = "la-fishing-cdn-v2";          // kept across app versions
const TILE_CACHE = "la-fishing-tiles";          // map areas saved for offline (kept too)
const TILE_RE = /^https:\/\/(gis\.charttools\.noaa\.gov|gis\.ngdc\.noaa\.gov)\/.*(\/tile\/|exportImage)/;
// Saved at install. Only the smallest home-page photo: the larger ones (about 0.5 MB) are saved when first shown.
const ASSETS = ["./", "index.html", "map.html", "tokens.css", "app.css", "mapui.css", "scoring.js", "account.js", "wind.js", "myalerts.js", "catches.js", "app.js", "mapui.js", "fonts/inter-tight.woff2", "fonts/jetbrains-mono.woff2", "about.html", "contact.html", "terms.html", "privacy.html", "site.css", "site.js", "count.js", "forward.js", "board.js", "track.js", "hero-800.webp", "config.js", "manifest.webmanifest", "icon-192.png", "icon-512.png", "favicon.svg", "apple-touch-icon.png"];
const DATA_RE = /\/(latest|forecast|status|history|scores-daily|board|ocean|rigs|reefs|habitat|grass|river|sources|index|launches|tropical|deadzone|community)\.json$/;
const CDN_RE = /^https:\/\/(cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net\/npm\/@supabase)\//;
const SLOW_MS = 4000;                            // give up waiting on the network after this
// Saved at install too, so a phone that opened the map once has scores, the forecast (wind, waves and the boat
// verdict) and the map itself offline. The page's own first downloads happen before this worker runs.
const DATA_FIRST = ["latest.json", "forecast.json", "history.json", "scores-daily.json"];
const CDN_FIRST = ["https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js?oc=2",
                   "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css?oc=2"];

self.addEventListener("install", e => {
  // Cache each file on its own so one missing file (say, an icon) doesn't break offline mode
  e.waitUntil(Promise.all([
    caches.open(V).then(c => Promise.all(ASSETS.concat(DATA_FIRST).map(a => c.add(a).catch(() => null)))),
    caches.open(CDN_CACHE).then(c => Promise.all(CDN_FIRST.map(u => c.match(u).then(m => m ||
      fetch(u, { mode: "cors", credentials: "omit" }).then(r => (r.ok ? c.put(u, r) : null))).catch(() => null)))),
  ]));
  self.skipWaiting();
});

self.addEventListener("activate", e => {
  e.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== V && k !== CDN_CACHE && k !== TILE_CACHE).map(k => caches.delete(k)))
    ).then(() => self.clients.claim()).then(dropOpaqueTiles)
  );
});
// Map areas saved before v125 were unreadable ("opaque") copies, which browsers count at about 1 MB each against
// the site's storage: drop them (the area can be saved again, at its real size)
const dropOpaqueTiles = () => caches.open(TILE_CACHE).then(async c => {
  for (const k of await c.keys()) { const r = await c.match(k); if (r && r.type === "opaque") await c.delete(k); }
}).catch(() => {});

// A saved copy handed to the page in place of a download is marked, so the page says "Saved" instead of
// showing it as fresh. When the download then arrives, the page is told so it can swap it in.
const markSaved = m => {
  const h = new Headers(m.headers); h.set("X-OC-Saved", "1");
  return new Response(m.body, { status: m.status, statusText: m.statusText, headers: h });
};
const tellFresh = (key, type = "oc-fresh") => self.clients.matchAll({ type: "window" })
  .then(cs => cs.forEach(c => c.postMessage({ type, path: String(key) })));

// Network first. If the network fails, or is slower than SLOW_MS and a saved copy exists,
// use the saved copy. The network response still updates the cache when it arrives.
// mark: data files, whose saved copies are marked (above).
function networkFirst(req, key, fallback, mark) {
  let answered = false, usedSaved = false;
  const asSaved = m => { if (!m || !mark) return m; usedSaved = true; return markSaved(m); };
  // Always ask the server whether the file changed ("no-cache" revalidates; it doesn't skip the cache),
  // so a new version shows up on the next open instead of up to 10 minutes later.
  let fresh = req;
  try {
    fresh = req.mode === "navigate"
      ? new Request(req.url, { cache: "no-cache", credentials: "same-origin" })
      : new Request(req, { cache: "no-cache" });
  } catch (e) {}
  const net = fetch(fresh).then(r => {
    // A page that redirects (/spots -> /spots/): fetch() followed it, and a browser won't take a followed
    // redirect as a page load, so send the browser there itself
    if (r.redirected && req.mode === "navigate") return Response.redirect(r.url, 302);
    if (r.ok) {
      const c = r.clone();
      caches.open(V).then(x => x.put(key, c)).then(() => { if (usedSaved) tellFresh(key); });
    }
    return r;
  });
  net.then(r => { if (!r.ok && usedSaved) tellFresh(key, "oc-failed"); }, () => { if (usedSaved) tellFresh(key, "oc-failed"); });
  const saved = () => caches.match(key).then(m => (m ? asSaved(m) : fallback ? fallback() : undefined));
  // A server error (say a GitHub Pages 503) counts as no answer when a saved copy exists
  const good = net.then(r => (r.ok || (r.status >= 300 && r.status < 400) ? r : caches.match(key).then(m => (m ? asSaved(m) : r))));
  good.then(() => { answered = true; }, () => {});
  const slow = new Promise(res => setTimeout(res, SLOW_MS)).then(() => (answered ? null : caches.match(key)));
  return Promise.race([good.catch(saved), slow.then(m => (m ? asSaved(m) : good.catch(saved)))])
    .then(r => r || saved());
}

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const u = new URL(req.url);

  // Map library and fonts: serve the saved copy, refresh it in the background
  if (CDN_RE.test(req.url)) {
    e.respondWith(caches.open(CDN_CACHE).then(c => c.match(req).then(m => {
      const net = fetch(req).then(r => { if (r.ok || r.type === "opaque") c.put(req, r.clone()); return r; });
      // A script or stylesheet with an integrity hash needs a readable copy: an "opaque" saved
      // copy would be rejected by the browser, so go to the network for those instead.
      if (m && m.type === "opaque" && req.mode === "cors") return net.catch(() => m);
      return m || net;
    })));
    return;
  }
  // Chart and depth tiles: a saved copy (from "Save this area for offline") first, else the network
  if (TILE_RE.test(req.url)) {
    e.respondWith(caches.open(TILE_CACHE).then(c => c.match(req.url)).then(m => m || fetch(req)));
    return;
  }
  if (u.origin !== location.origin) return;
  // Our depth tiles (the LA-Fishing-depth repository's Pages site, region/z/x/y.png): a saved copy first, else the network, like the chart tiles; not kept in
  // the app's cache, so moving around the map doesn't fill it
  if (/^\/LA-Fishing-depth\/(?:w\d{4}n\d{4}\/)?\d+\/\d+\/\d+\.png$/.test(u.pathname)) {
    e.respondWith(caches.open(TILE_CACHE).then(c => c.match(req.url)).then(m => m || fetch(req)));
    return;
  }
  // its index.json and sources.json: the network (they change with each rebuild), else a copy saved for offline
  if (u.pathname.startsWith("/LA-Fishing-depth/")) {
    e.respondWith(fetch(req).catch(() => caches.open(TILE_CACHE).then(c => c.match(req.url))
      .then(m => m || new Response('{"error":"offline"}', { status: 503, headers: { "Content-Type": "application/json" } }))));
    return;
  }

  // Data JSON: keyed by pathname so the ?t= cache-buster still finds the saved copy.
  // With nothing saved, answer 503 so the page shows its own "could not load" message.
  // Site settings (config.js): network first so a change shows up on the next visit
  if (u.pathname.endsWith("/config.js")) {
    e.respondWith(networkFirst(req, u.pathname));
    return;
  }
  // (not the depth layer's index.json and sources.json: those aren't the forecast, and a slow one mustn't say "refresh failed")
  if (DATA_RE.test(u.pathname) && !u.pathname.startsWith("/LA-Fishing-depth/")) {
    e.respondWith(networkFirst(req, u.pathname, () =>
      new Response('{"error":"offline"}', { status: 503, headers: { "Content-Type": "application/json" } }), true));
    return;
  }

  // App shell. Offline, a page that wasn't saved gets the saved home page; in a subfolder (spots/, fish/) that's
  // a redirect to it, since the home page's relative links (site.css, images) would break under spots/.
  const scope = new URL(self.registration.scope);
  const offline = () => u.pathname.endsWith("/map.html") ? caches.match("map.html")
    : u.pathname.slice(0, u.pathname.lastIndexOf("/") + 1) === scope.pathname ? caches.match("index.html")
    : Response.redirect(new URL("index.html", scope).href, 302);
  e.respondWith(networkFirst(req, req, req.mode === "navigate" ? offline : null));
});

// Phone notifications (sent by scripts/push.js): show each one, and open the spot it's about when tapped.
// Every push must show a notification (browsers stop delivering to sites whose pushes show nothing).
self.addEventListener("push", e => {
  let m = {};
  try { m = e.data ? e.data.json() : {}; } catch (x) {}
  const str = (v, n) => (typeof v === "string" ? v.slice(0, n) : "");
  const home = new URL("map.html", self.registration.scope).href;
  let url = home;
  try { const u = new URL(str(m.url, 300) || "map.html", self.registration.scope); if (u.origin === location.origin) url = u.href; } catch (x) {}
  const tag = str(m.tag, 64);
  e.waitUntil(self.registration.showNotification(str(m.title, 120) || "OceanCast", {
    body: str(m.body, 500), icon: "icon-192.png", data: { url },
    ...(tag ? { tag, renotify: true } : {}),
  }));
});

self.addEventListener("notificationclick", e => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || new URL("map.html", self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(list => {
    // An open OceanCast window: bring it forward and go to the spot; otherwise open a new one
    const w = list.find(c => new URL(c.url).pathname.endsWith("/map.html")) || list[0];
    if (w) return w.focus().then(f => (f && f.navigate ? f.navigate(url) : f)).catch(() => self.clients.openWindow(url));
    return self.clients.openWindow(url);
  }));
});
