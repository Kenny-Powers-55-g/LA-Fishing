// Wind, boats and alerts in a real browser, for before/after comparisons when that code moves or changes: the
// Wind and waves section (small boat in mph, then a large boat in knots), boat verdicts, the alerts card opened
// from a spot with a rule added, and the wind layer's time bar and pins. Supabase and other outside data are
// blocked; the clock is fixed. Writes <out>.json and a screenshot.
//
//   node scripts/windflows.js <repo dir> <data dir> <out prefix>
//   diff <before>.json <after>.json
const { chromium } = require("playwright"), fs = require("fs"), path = require("path");
const [REPO, DATA, OUT] = process.argv.slice(2);
const T = { js: "text/javascript", html: "text/html", css: "text/css", json: "application/json", svg: "image/svg+xml", png: "image/png", woff2: "font/woff2", webp: "image/webp", jpg: "image/jpeg" };
(async () => {
  const b = await chromium.launch(), ctx = await b.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: "block" }), p = await ctx.newPage(), out = {}, errs = [];
  await p.clock.setFixedTime(new Date("2026-12-14T16:00:00Z"));
  await ctx.route("**/*", r => {
    const u = new URL(r.request().url());
    if (u.origin !== "https://oc.test") return /cdnjs|jsdelivr|unpkg|tile|arcgis|noaa|openstreetmap/.test(u.host) && !/supabase/.test(u.host) ? r.continue() : r.abort();
    const f = decodeURIComponent(u.pathname.slice(1)) || "map.html";
    const file = [path.join(DATA, f), path.join(REPO, f)].find(x => fs.existsSync(x) && fs.statSync(x).isFile());
    if (!file) return r.fulfill({ status: 404, body: "" });
    r.fulfill({ status: 200, contentType: T[f.split(".").pop()] || "application/octet-stream", body: fs.readFileSync(file) });
  });
  p.on("pageerror", e => errs.push(e.message));
  await p.addInitScript(() => { localStorage.setItem("oc-setup", "1"); localStorage.setItem("oc-welcomed", "1"); });
  await p.goto("https://oc.test/map.html#redfish/empire", { waitUntil: "load" }); await p.waitForTimeout(3000);
  const txt = sel => p.evaluate(s => { const e = document.querySelector(s); return e ? e.textContent.replace(/\s+/g, " ").trim().slice(0, 1500) : null; }, sel);
  out.windwaves = await txt("#windwaves");
  out.boatLine = await p.evaluate(() => typeof boatNow === "function" && DATA ? JSON.stringify(DATA.spots.slice(0, 12).map(s => boatNow(s, s.conditions || {}))) : null);
  // Alerts: open the card from the spot, add a rule, see what it matches
  await p.evaluate(() => { const b = document.querySelector("[data-alerts]"); if (b) b.click(); }); await p.waitForTimeout(800);
  out.alertCard = await txt("#alertbody");
  await p.evaluate(() => { const f = document.getElementById("alform"); if (f) f.requestSubmit(); }); await p.waitForTimeout(800);
  out.alertAfter = await txt("#alertbody");
  out.rules = await p.evaluate(() => JSON.parse(localStorage.getItem("oc-alerts") || "[]").map(r => ({ ...r, id: "x" })));
  out.hits = await p.evaluate(() => alertHits().map(h => [h.kind, h.spot.id, h.v, h.txt]));
  await p.evaluate(() => { const d = document.getElementById("alertdlg"); if (d && d.open) d.close(); });
  // Boat size change and the wind unit
  await p.evaluate(() => { setBoat("large"); setWindUnit("kt"); }); await p.waitForTimeout(500);
  out.windwavesLargeKt = await txt("#windwaves");
  // Wind layer on the map and its time bar
  await p.evaluate(() => { const c = document.querySelector('input[data-ov="wind"]'); if (c && !c.checked) c.click(); }); await p.waitForTimeout(1500);
  out.windbar = await txt("#windbar");
  for (let i = 0; i < 2; i++) { await p.evaluate(() => { const b = document.querySelector('#windbar [data-wstep="3"]'); if (b) b.click(); }); await p.waitForTimeout(400); }
  out.windbarStepped = await txt("#windbar");
  out.windPins = await p.evaluate(() => [...document.querySelectorAll(".leaflet-marker-icon")].slice(0, 30).map(e => e.innerText.replace(/\s+/g, " ").trim()).join(" | "));
  out.errors = errs;
  fs.writeFileSync(OUT + ".json", JSON.stringify(out, null, 1)); await p.screenshot({ path: OUT + ".png" });
  console.log(path.basename(OUT), "errors", errs.length, "rules", out.rules.length, "hits", out.hits.length, "windbar", (out.windbarStepped || "").slice(0, 60));
  await b.close();
})();
