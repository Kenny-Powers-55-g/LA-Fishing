// Screenshot check for the pages: opens the real map.html (in each panel state) and the site pages in
// light, dark and automatic-dark themes, on a desktop and a phone screen, and saves a JPEG of each.
// Reports page errors, console errors and any page wider than the screen; exits 1 if there were any.
//
//   node scripts/screens.js map   [outDir]     the map page, every state in STEPS below
//   node scripts/screens.js pages [outDir]     index, about, contact, privacy and the search pages
//
// Options (environment):
//   ONLY=regex      only the shots whose name matches, e.g. ONLY='spot-dark'
//   PAGES=a,b       pages for "pages" mode (default below)
//   DATA=dir        a folder checked first for data files (latest.json etc.)
//   FULL=1          full-height screenshots in "pages" mode
//   NOW=iso time    stop the page clock there (for comparing two versions shot by shot; map tiles that fade in,
//                   like the depth layer's, stay invisible with the clock stopped)
//   START=iso time  start the page clock there and let it run (for data from another time, e.g. tides)
//
// Files are served from this repo. Anything not found here (latest.json, forecast.json, spots/, fish/ ...,
// which the hourly job builds) is fetched from the live site, so run `python ingest.py once` and
// `node scripts/pages.js` first to check unreleased data changes. Map tiles load from their real servers;
// every other outside request is blocked. Needs Playwright (preinstalled in Claude cloud sessions).
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path");

const REPO = path.join(__dirname, "..");
const LIVE = "https://kenny-powers-55-g.github.io/LA-Fishing/";
const [mode = "map", out = path.join(REPO, "screens")] = process.argv.slice(2);
const only = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
const TYPES = { html: "text/html", css: "text/css", js: "text/javascript", json: "application/json", svg: "image/svg+xml",
  png: "image/png", webp: "image/webp", jpg: "image/jpeg", woff2: "font/woff2", webmanifest: "application/manifest+json" };
const DRAWN = /^https:\/\/(tigerweb\.geo\.census|gis\.charttools\.noaa|imagery\.nationalmap|gis\.ngdc\.noaa)\.gov\/.*\/export/;   // pictures of the map the page fetches; these servers answer any page
const TILES = /arcgis|openstreetmap|cdnjs|nauticalchart|seamlessrnc|noaa\.gov|gibs\.earthdata/;
const errs = [];
const liveCache = new Map();

async function serve(route) {
  const u = new URL(route.request().url());
  if (/supabase\.co$/.test(u.hostname) || /\/count\.js$/.test(u.pathname)) return route.abort();   // never touch live Supabase or the visit count (not account.js)
  if (u.origin !== "https://oc.test")   // map tiles and libraries only; outside data calls would fail CORS from this test origin
    return DRAWN.test(u.href) || TILES.test(u.href) && ["image", "script", "stylesheet", "font"].includes(route.request().resourceType()) ? route.continue() : route.abort();
  const p = decodeURIComponent(u.pathname.slice(1)) || "index.html";
  if (p.startsWith("LA-Fishing-depth/")) return serveDepth(route, p);
  const f = [process.env.DATA && path.join(process.env.DATA, p), path.join(REPO, p)]
    .find(f => f && fs.existsSync(f) && fs.statSync(f).isFile());
  let body = f ? fs.readFileSync(f) : null;
  if (!body) {
    if (!liveCache.has(p)) liveCache.set(p, fetch(LIVE + p).then(r => r.ok ? r.arrayBuffer().then(Buffer.from) : null).catch(() => null));
    body = await liveCache.get(p);
  }
  if (!body) return route.fulfill({ status: 404, body: "" });
  route.fulfill({ status: 200, contentType: TYPES[p.split(".").pop()] || "application/octet-stream", body });
}

// Depth tiles live in their own repository: a clone beside this one (or DEPTH=dir), else the live copy
const DEPTH = process.env.DEPTH || path.join(REPO, "..", "la-fishing-depth");
async function serveDepth(route, p) {
  const f = path.join(DEPTH, p.slice("LA-Fishing-depth/".length));
  let body = fs.existsSync(f) && fs.statSync(f).isFile() ? fs.readFileSync(f) : null;
  if (!body) body = await fetch("https://kenny-powers-55-g.github.io/" + p).then(r => r.ok ? r.arrayBuffer().then(Buffer.from) : null).catch(() => null);
  if (!body) return route.fulfill({ status: 404, body: "" });
  route.fulfill({ status: 200, contentType: TYPES[p.split(".").pop()] || "application/octet-stream", body });
}

// Map panel states. Each starts from the loaded map with the setup and tips already dismissed.
const row = p => p.click("#bblist .bb-row");
const pause = (p, ms) => p.waitForTimeout(ms);
const photo = async p => { await p.click("#layersbtn"); await pause(p, 300); if (await p.getAttribute("#morebtn", "aria-expanded") !== "true") await p.click("#morebtn");
  await p.check('[data-sat="photo"]'); await p.waitForFunction(() => document.getElementById("satpass") || /satellite photo/i.test((document.getElementById("satnote") || {}).textContent || ""), null, { timeout: 30000 }); };
const sat = async p => { await p.click("#layersbtn"); await pause(p, 300); await p.selectOption("#basesel", "sat"); };
const habitat = async p => { await p.click("#layersbtn"); await pause(p, 300); if (await p.getAttribute("#morebtn", "aria-expanded") !== "true") await p.click("#morebtn");
  await p.check('[data-ov="oysters"]'); await p.check('[data-ov="grass"]'); await p.keyboard.press("Escape"); await pause(p, 300);
  await p.evaluate(() => { MAP.setView([29.93, -89.62], 11); }); await pause(p, 2500); };
// The Layers sheet opened from the full map (the Map tab on phones), one layer on. Fails if anything covers its
// "Show map" button: the bottom bar did on the full map until v130.
const layersfull = async p => { const nav = await p.$('#bnav [data-nav="map"]'); if (nav && await nav.isVisible()) { await nav.click(); await pause(p, 800); }
  await p.click("#layersbtn"); await pause(p, 300); if (await p.getAttribute("#morebtn", "aria-expanded") !== "true") await p.click("#morebtn");
  await p.check('[data-ov="rigs"]'); await pause(p, 800);
  const covered = await p.evaluate(() => { const b = document.getElementById("layersshow"), r = b.getBoundingClientRect();
    if (!r.height) return null; const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return t === b || b.contains(t) ? null : (t.id || t.className || t.tagName); });
  if (covered) throw new Error(`"Show map" on the Layers sheet is covered by ${covered}`); };
const STEPS = {
  overview: async () => {},
  layersfull,
  habitat,
  structure: async p => { await p.evaluate(() => { MK.calc.fire("click"); }); await pause(p, 800);   // Calcasieu: oyster reef, seed ground, reef
    await p.evaluate(() => { const d = document.querySelector('details[data-sec="struct"]'); if (d) { d.open = true; d.scrollIntoView({ block: "center" }); } }); await pause(p, 600); },
  structmap: async p => { await STEPS.structure(p); await p.click('[data-structmap]'); await pause(p, 1200); },
  reefmap: async p => { await p.click("#layersbtn"); await pause(p, 300); if (await p.getAttribute("#morebtn", "aria-expanded") !== "true") await p.click("#morebtn");
    await p.check('[data-ov="reefs"]'); await p.keyboard.press("Escape"); await pause(p, 300);
    await p.evaluate(() => { MAP.setView([30.13, -90.05], 10); }); await pause(p, 2500);
    await p.locator(".leaflet-interactive").first().hover({ force: true }).catch(() => {}); await pause(p, 500); },
  depthmap: async p => { await p.click("#layersbtn"); await pause(p, 300); if (await p.getAttribute("#morebtn", "aria-expanded") !== "true") await p.click("#morebtn");
    await p.check('[data-ov="depth"]'); await p.keyboard.press("Escape"); await pause(p, 300);
    await p.evaluate(() => { MAP.setView([29.30, -89.98], 12); }); await pause(p, 3000); },
  depthlow: async p => { await STEPS.depthmap(p); await p.click('#ovnote [data-dmode="low"]'); await pause(p, 2500); },   // "At low tide" shading
  depthtap: async p => { await STEPS.depthmap(p); await p.evaluate(() => { MAP.setView([29.3600, -89.9400], 14); depthAt(L.latLng(29.3600, -89.9400)); });
    await pause(p, 3000); },   // Barataria Bay, inside the depth pilot
  habitattap: async p => { await habitat(p); await p.evaluate(() => { MAP.setView([30.0621, -89.3736], 14); depthAt(L.latLng(30.0621, -89.3736)); });
    await pause(p, 2500); },   // on an LDWF cultch plant inside the Primary Public seed ground
  spot: async p => { await row(p); },
  spotfull: async p => { await row(p); await pause(p, 500); await p.click(".nv-ph .nv-sz"); },
  next: async p => { await row(p); await pause(p, 500); await p.click('.nv-pg button[aria-label="Next spot"]'); },
  list: async p => { await p.click(".nv-all"); },
  listfull: async p => { await p.click(".nv-all"); await pause(p, 400); await p.click(".nv-ph .nv-sz"); },
  catches: async p => { await p.click('.nv-tab[data-nv="log"]'); },
  friends: async p => { await p.click('.nv-tab[data-nv="friends"]'); },
  more: async p => { await p.click(".nv-more"); },
  saved: async p => { await p.click('.nv-seg [data-seg="saved"]'); },
  savedone: async p => { await row(p); await pause(p, 500); await p.click(".nv-act button"); await pause(p, 300);
    await p.keyboard.press("Escape"); await pause(p, 300); await p.click('.nv-seg [data-seg="saved"]'); },
  key: async p => { await p.click(".nv-key"); },
  fish: async p => { await p.click(".nv-pf"); },
  pin: async p => { await p.locator(".pin.p-best span").first().dispatchEvent("click"); },   // the best pin can be off a phone screen
  closed: async p => { await row(p); await pause(p, 500); await p.keyboard.press("Escape"); },
  jumpwind: async p => { await row(p); await pause(p, 600); await p.click('.nv-jump button:has-text("Wind")'); },
  jump7: async p => { await row(p); await pause(p, 600); await p.click('.nv-jump button:has-text("7 days")'); },
  quickfish: async p => { await myFish(p, ["redfish", "trout", "flounder", "sheepshead"]); await p.click(".nv-qf button"); },
  pickfish: async p => { await myFish(p, ["redfish", "flounder"]); await p.click(".nv-pf"); await pause(p, 500);
    await p.click('#splist [data-k="sheepshead"]'); },
  dayspot: async p => { await p.click("#bbdays .bb-day:nth-child(3)"); await pause(p, 800); await row(p); },
  fullmap: async p => { await p.click("#mapsize"); },     // phones: the full-screen map; desktop: the big map
  satmap: async p => { await sat(p); await p.click("#layersclose"); await pause(p, 2500); },   // satellite base map
  satlayers: async p => { await sat(p); await pause(p, 2500); },                                 // ...with the layers panel and its note
  satzoom: async p => { await sat(p); await p.click("#layersclose"); await p.evaluate(() => MAP.setView([29.21, -90.03], 14)); await pause(p, 4000); },  // Grand Isle up close
  photo: async p => { await photo(p); await p.click("#layersclose"); await p.evaluate(() => MAP.setView([29.35, -89.9], 9)); await pause(p, 6000); },  // 30 m satellite photo overlay
  photolayers: async p => { await photo(p); await p.evaluate(() => document.getElementById("satnote").scrollIntoView({ block: "center" })); await pause(p, 2000); },                                                    // ...with its note and pass picker
  link: async p => { await row(p); await pause(p, 800); await p.reload(); await pause(p, 4500); },
};
const DESKTOP_ONLY = /^(spotfull|next|listfull|catches|friends|more)$/;
async function myFish(p, list) {
  await p.evaluate(l => { localStorage.setItem("oc-myfish", JSON.stringify(l)); history.replaceState(null, "", location.pathname); }, list);
  await p.reload(); await pause(p, 4500);
}
async function tilesLoaded(p) {
  for (let t = 0; t < 40; t++) {
    const ok = await p.evaluate(() => { const ts = [...document.querySelectorAll(".leaflet-tile-pane img.leaflet-tile")];
      return ts.length > 0 && ts.every(i => i.complete && i.naturalWidth > 0); });
    if (ok) return;
    await pause(p, 500);
  }
}

function jobs() {
  const list = [];
  if (mode === "map") {
    for (const th of ["light", "dark", "auto-dark"]) for (const st of Object.keys(STEPS)) {
      list.push({ name: `${st}-${th}`, th, st });
      if (!DESKTOP_ONLY.test(st)) list.push({ name: `${st}-${th}-phone`, th, st, phone: 1 });
    }
  } else {
    const pages = (process.env.PAGES || "index.html,about.html,contact.html,privacy.html,terms.html,spots/index.html,spots/empire.html,fish/redfish.html").split(",");
    for (const th of ["light", "dark"]) for (const phone of [0, 1]) for (const pg of pages)
      list.push({ name: pg.replace(/\//g, "_").replace(".html", "") + "-" + th + (phone ? "-phone" : ""), th, pg, phone });
  }
  return list.filter(j => !only || only.test(j.name));
}

async function shoot(browser, j) {
  const w = j.phone ? 390 : 1280;
  const ctx = await browser.newContext({ viewport: { width: w, height: j.phone ? 844 : 800 }, deviceScaleFactor: 1, serviceWorkers: "block",
    colorScheme: j.th === "light" ? "light" : "dark", ...(j.phone ? { isMobile: true, hasTouch: true } : {}) });
  await ctx.route("**/*", serve);
  const page = await ctx.newPage();
  if (process.env.NOW) await page.clock.setFixedTime(new Date(process.env.NOW));
  else if (process.env.START) { await page.clock.install({ time: new Date(process.env.START) }); await page.clock.resume(); }
  page.on("pageerror", e => errs.push(`${j.name}: ${e.message}`));
  page.on("console", m => { if (m.type() === "error" && !/Failed to load resource|net::/.test(m.text())) errs.push(`${j.name}: console ${m.text()}`); });
  if (mode === "map") {
    await page.addInitScript(([t, tip]) => {
      if (sessionStorage.getItem("_i")) return;            // only before the first load, so reloads keep what a step set
      sessionStorage.setItem("_i", 1);
      localStorage.setItem("oc-theme", t === "auto-dark" ? "auto" : t);
      for (const k of ["oc-setup", "oc-welcomed", "oc-myfish-asked"]) localStorage.setItem(k, "1");
      if (!tip) localStorage.setItem("oc-nvtip", "1");
    }, [j.th, j.st === "overview"]);
    await page.goto("https://oc.test/map.html", { waitUntil: "load" });
    await pause(page, 4500);
    try { await STEPS[j.st](page); } catch (e) { errs.push(`${j.name}: step failed: ${e.message.split("\n")[0]}`); }
    await pause(page, 1200); await tilesLoaded(page); await pause(page, 300);
  } else {
    await page.goto("https://oc.test/" + j.pg, { waitUntil: "load" });
    await pause(page, 900);
  }
  const sw = await page.evaluate(() => document.documentElement.scrollWidth);
  if (sw > w + 1) errs.push(`${j.name}: page wider than the screen (${sw}px)`);
  await page.screenshot({ path: path.join(out, j.name + ".jpg"), type: "jpeg", quality: 80, fullPage: mode !== "map" && !!process.env.FULL });
  await ctx.close();
}

(async () => {
  if (!["map", "pages"].includes(mode)) { console.error("usage: node scripts/screens.js map|pages [outDir]"); process.exit(2); }
  fs.mkdirSync(out, { recursive: true });
  const q = jobs(), n = q.length, browser = await chromium.launch();
  await Promise.all(Array.from({ length: 4 }, async () => { while (q.length) await shoot(browser, q.shift()); }));
  await browser.close();
  console.log(`${n} screenshots in ${out}`);
  console.log(errs.length ? errs.join("\n") : "no errors");
  process.exit(errs.length ? 1 : 0);
})();
