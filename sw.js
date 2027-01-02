// Saves the app so it opens at once, with or without signal.
//   The app's own files (SET): always from the saved copy. They're saved together as one matching set when this file
//     changes, which the deploy makes sure of: it stamps BUILD below with an id made from all of those files. Until a
//     new set is complete, the old one keeps being used, so a page never runs with files from two versions.
//   Scores, forecast and the other data: the network first, the saved copy if that fails or takes too long.
//   Other pages: the same. The map library is saved the first time it loads.
const BUILD = "__OC_BUILD__";
const V = "la-fishing-v138-" + BUILD;
const DATA_CACHE = "la-fishing-data";           // the latest data files (kept across app versions)
const CDN_CACHE = "la-fishing-cdn-v2";          // kept across app versions
const TILE_CACHE = "la-fishing-tiles";          // map areas saved for offline (kept too)
const MARSH_CACHE = "la-fishing-marsh-2";        // our own map's tiles, kept as they are seen (new number when the map is rebuilt)
const MARSH_MAX = 4000;                          // the most tiles kept there (about 40 MB); past it the oldest go
const TILE_RE = /^https:\/\/(gis\.charttools\.noaa\.gov|gis\.ngdc\.noaa\.gov|basemap\.nationalmap\.gov|tigerweb\.geo\.census\.gov)\/.*(\/tile\/|exportImage|TIGERweb.*\/export)/;
// The app's own files. The deploy stamps every one with BUILD (.github/workflows/update.yml, same list).
const SET = ["map.html", "tokens.css", "app.css", "mapui.css", "scoring.js", "account.js", "wind.js", "myalerts.js", "catches.js", "app.js", "mapui.js", "config.js", "count.js", "site.css", "site.js", "forward.js", "board.js", "track.js"];
// Served from the saved copy too; these hardly ever change
const STILL = ["fonts/inter-tight.woff2", "fonts/jetbrains-mono.woff2", "manifest.webmanifest", "icon-192.png", "icon-512.png", "favicon.svg", "apple-touch-icon.png"];
// Saved for offline, but asked for from the network first. Only the smallest home-page photo: the larger ones
// (about 0.5 MB) are saved when first shown.
const PAGES = ["./", "index.html", "about.html", "contact.html", "terms.html", "privacy.html", "hero-800.webp"];
const DATA_RE = /\/(latest|forecast|status|history|scores-daily|board|ocean|rigs|chartrigs|reefs|habitat|grass|river|sources|index|launches|tropical|deadzone|community)\.json$/;
const CDN_RE = /^https:\/\/(cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net\/npm\/@supabase)\//;
const SLOW_MS = 4000;                            // data: give up waiting on the network after this
const SLOW_PAGE_MS = 2500;                       // pages: the same
// Saved at install too, so a phone that opened the map once has scores, the forecast (wind, waves and the boat
// verdict) and the map itself offline. The page's own first downloads happen before this worker runs.
const DATA_FIRST = ["latest.json", "forecast.json", "history.json", "scores-daily.json"];
const CDN_FIRST = ["https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js?oc=2",
                   "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css?oc=2"];

// One file of the set. The browser's own copy (the page has usually just loaded it) is used if it carries this
// build's stamp; if not, it's asked for again past every cache. Still the wrong one: throw, and try another day.
const TYPE = { html: "text/html; charset=utf-8", css: "text/css; charset=utf-8", js: "text/javascript; charset=utf-8" };
async function fetchOfSet(f) {
  for (const again of [false, true]) {
    const r = again ? await fetch(f + "?b=" + BUILD, { cache: "reload" }) : await fetch(f).catch(() => null);
    const text = r && r.ok ? await r.text() : "";
    if (text && (BUILD.startsWith("__") || text.includes(BUILD)))   // not stamped: a copy run from the repository
      return new Response(text, { headers: { "Content-Type": TYPE[f.split(".").pop()] } });
  }
  throw new Error(f + " isn't from build " + BUILD);
}

self.addEventListener("install", e => {
  // The set is all or nothing. Anything else is saved on its own, so one missing icon doesn't matter.
  e.waitUntil(Promise.all([
    Promise.all(SET.map(f => fetchOfSet(f).then(r => [f, r]))).then(got => caches.open(V).then(c => Promise.all(got.map(([f, r]) => c.put(f, r))))),
    caches.open(V).then(c => Promise.all(STILL.concat(PAGES).map(a => c.add(new Request(a, { cache: "no-cache" })).catch(() => null)))),
    caches.open(DATA_CACHE).then(c => Promise.all(DATA_FIRST.map(a => c.add(a).catch(() => null)))),
    caches.open(CDN_CACHE).then(c => Promise.all(CDN_FIRST.map(u => c.match(u).then(m => m ||
      fetch(u, { mode: "cors", credentials: "omit" }).then(r => (r.ok ? c.put(u, r) : null))).catch(() => null)))),
  ]));
  self.skipWaiting();
});

// Data saved by an older version (they kept it with the app's files): carried over if nothing newer was saved
const keepOldData = async old => {
  const to = await caches.open(DATA_CACHE);
  for (const k of old) { const c = await caches.open(k); for (const q of await c.keys()) if (DATA_RE.test(new URL(q.url).pathname) && !/\/marsh\//.test(q.url) && !(await to.match(q))) await to.put(q, await c.match(q)); }
};
self.addEventListener("activate", e => {
  const tidy = caches.keys().then(async keys => {
    const old = keys.filter(k => ![V, CDN_CACHE, TILE_CACHE, DATA_CACHE, MARSH_CACHE].includes(k));
    await keepOldData(old).catch(() => {});
    return Promise.all(old.map(k => caches.delete(k)));
  }).catch(() => {});
  // No page opens until this is done, so a slow clean-up gets 3 seconds and then finishes in the background
  e.waitUntil(Promise.race([tidy, new Promise(res => setTimeout(res, 3000))]).then(() => self.clients.claim()).then(() => { dropOpaqueTiles(); }));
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

// Network first. If the network fails, or is slower than SLOW_MS (SLOW_PAGE_MS for pages) and a saved copy exists,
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
      caches.open(mark ? DATA_CACHE : V).then(x => x.put(key, c)).then(() => { if (usedSaved) tellFresh(key); });
    }
    return r;
  });
  net.then(r => { if (!r.ok && usedSaved) tellFresh(key, "oc-failed"); }, () => { if (usedSaved) tellFresh(key, "oc-failed"); });
  const saved = () => caches.match(key).then(m => (m ? asSaved(m) : fallback ? fallback() : undefined));
  // A server error (say a GitHub Pages 503) counts as no answer when a saved copy exists
  const good = net.then(r => (r.ok || (r.status >= 300 && r.status < 400) ? r : caches.match(key).then(m => (m ? asSaved(m) : r))));
  good.then(() => { answered = true; }, () => {});
  const slow = new Promise(res => setTimeout(res, mark ? SLOW_MS : SLOW_PAGE_MS)).then(() => (answered ? null : caches.match(key)));
  return Promise.race([good.catch(saved), slow.then(m => (m ? asSaved(m) : good.catch(saved)))])
    .then(r => r || saved());
}

// A file of our own map: the copy kept since the last rebuild, else the network. An area saved for offline before the
// rebuild still has the older tiles: they're used only when the network has no answer (or none within SLOW_MS).
let marshPuts = 0;
async function marshFile(req) {
  const c = await caches.open(MARSH_CACHE), m = await c.match(req.url);
  if (m) return m;
  const net = fetch(new Request(req.url, { cache: "no-cache" })).then(r => {   // not the browser's own copy, which may be from before the rebuild
    if (r.ok) { c.put(req.url, r.clone()).catch(() => {}); if (++marshPuts % 200 === 0) trimMarsh(c); }
    return r;
  });
  const old = await caches.open(TILE_CACHE).then(t => t.match(req.url));
  if (!old) return net;
  return Promise.race([net.then(r => (r.ok ? r : old), () => old), new Promise(res => setTimeout(res, SLOW_MS, old))]);
}
const trimMarsh = async c => { const k = await c.keys(); for (const q of k.slice(0, Math.max(0, k.length - MARSH_MAX))) if (!/\.json$/.test(q.url)) await c.delete(q); };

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
  // Our own map's tiles: a saved copy first, and every one seen is kept (small, and they only change when the map is rebuilt)
  if (/\/marsh\/.*\.(png|webp|json)$/.test(u.pathname)) { e.respondWith(marshFile(req)); return; }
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

  const scope = new URL(self.registration.scope);
  // The app's own files: the saved set, straight away. (Not in it, which only happens if the browser cleared it: the network.)
  const own = u.pathname.startsWith(scope.pathname) ? u.pathname.slice(scope.pathname.length) : "";
  if (SET.includes(own) || STILL.includes(own)) {
    e.respondWith(caches.open(V).then(c => c.match(own)).then(m => m || fetch(req)));
    return;
  }

  // Data JSON: keyed by pathname so the ?t= cache-buster still finds the saved copy.
  // With nothing saved, answer 503 so the page shows its own "could not load" message.
  // (not the depth layer's index.json and sources.json: those aren't the forecast, and a slow one mustn't say "refresh failed")
  if (DATA_RE.test(u.pathname) && !u.pathname.startsWith("/LA-Fishing-depth/")) {
    e.respondWith(networkFirst(req, u.pathname, () =>
      new Response('{"error":"offline"}', { status: 503, headers: { "Content-Type": "application/json" } }), true));
    return;
  }

  // Every other page and picture. Offline, a page that wasn't saved gets the saved home page; in a subfolder (spots/, fish/) that's
  // a redirect to it, since the home page's relative links (site.css, images) would break under spots/.
  const offline = () => u.pathname.slice(0, u.pathname.lastIndexOf("/") + 1) === scope.pathname ? caches.match("index.html")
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
