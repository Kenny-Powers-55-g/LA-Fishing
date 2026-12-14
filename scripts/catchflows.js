// The catch log in a real browser, for before/after comparisons when that code moves or changes: logging a catch
// through the form (with a photo, a length checked against the limits, and the community-report tick box), the log
// list and summary, then Patterns once there are several trips. It starts with a first-time desktop visit: open a
// spot, then the My catches and Friends tabs (a dismissed first-visit tip used to stop every panel after the first). Supabase is answered inside the browser by a
// stand-in that records what a community report would send (nothing leaves the browser); other outside addresses
// are blocked and the clock is fixed. Writes <out>.json and a screenshot.
//
//   node scripts/catchflows.js <repo dir> <data dir> <out prefix>
//   diff <before>.json <after>.json
const { chromium } = require("playwright"), fs = require("fs"), path = require("path");
const [REPO, DATA, OUT] = process.argv.slice(2);
const T = { js: "text/javascript", html: "text/html", css: "text/css", json: "application/json", svg: "image/svg+xml", png: "image/png", woff2: "font/woff2", webp: "image/webp", jpg: "image/jpeg" };
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR4nGNgYGD4z4AFMBGSAQBfGgEJ4eR6uAAAAABJRU5ErkJggg==", "base64");
(async () => {
  const b = await chromium.launch(), ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: "block" }), p = await ctx.newPage();
  const out = {}, errs = [], sent = [];
  await p.clock.setFixedTime(new Date("2026-12-14T16:00:00Z"));
  await ctx.route("**/*", r => {
    const u = new URL(r.request().url());
    if (/supabase\.co/.test(u.host)) {
      if (r.request().method() !== "OPTIONS") sent.push({ m: r.request().method(), path: u.pathname, body: r.request().postDataJSON ? (() => { try { return r.request().postDataJSON(); } catch (e) { return r.request().postData(); } })() : null });
      return r.fulfill({ status: 201, contentType: "application/json", headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" }, body: "[]" });
    }
    if (u.origin !== "https://oc.test") return /cdnjs|jsdelivr|unpkg/.test(u.host) ? r.continue() : r.abort();
    const f = decodeURIComponent(u.pathname.slice(1)) || "map.html";
    const file = [path.join(DATA, f), path.join(REPO, f)].find(x => fs.existsSync(x) && fs.statSync(x).isFile());
    if (!file) return r.fulfill({ status: 404, body: "" });
    r.fulfill({ status: 200, contentType: T[f.split(".").pop()] || "application/octet-stream", body: fs.readFileSync(file) });
  });
  p.on("pageerror", e => errs.push(e.message));
  // First visit on a desktop: the "New here?" tip is up; open a spot, then two other panels
  {
    const c2 = await b.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: "block" }), q = await c2.newPage(), e2 = [];
    await c2.route("**/*", r => { const u = new URL(r.request().url()); if (u.origin !== "https://oc.test") return /cdnjs|jsdelivr|unpkg/.test(u.host) ? r.continue() : r.abort();
      const f = decodeURIComponent(u.pathname.slice(1)) || "map.html", file = [path.join(DATA, f), path.join(REPO, f)].find(x => fs.existsSync(x) && fs.statSync(x).isFile());
      if (!file) return r.fulfill({ status: 404, body: "" }); r.fulfill({ status: 200, contentType: T[f.split(".").pop()] || "application/octet-stream", body: fs.readFileSync(file) }); });
    q.on("pageerror", e => e2.push(e.message));
    await q.addInitScript(() => { localStorage.setItem("oc-setup", "1"); localStorage.setItem("oc-welcomed", "1"); });
    await q.goto("https://oc.test/map.html", { waitUntil: "load" }); await q.waitForTimeout(2500);
    const shown = id => q.evaluate(i => { const e = document.getElementById(i); return !!e && getComputedStyle(e).display !== "none" && e.getBoundingClientRect().width > 0; }, id);
    const fv = { tip: await q.evaluate(() => !!document.querySelector(".nv-tip")) };
    await q.click("#bblist .bb-row"); await q.waitForTimeout(600);
    await q.click('.nv-tab[data-nv="log"]'); await q.waitForTimeout(600); fv.catches = await shown("panel-log");
    await q.click('.nv-tab[data-nv="friends"]'); await q.waitForTimeout(600); fv.friends = await shown("panel-friends");
    fv.errors = e2; out.firstVisit = fv; await c2.close();
  }
  // (from here the first-visit tip is marked as seen)
  await p.addInitScript(() => { localStorage.setItem("oc-setup", "1"); localStorage.setItem("oc-welcomed", "1"); localStorage.setItem("oc-nvtip", "1"); });
  await p.goto("https://oc.test/map.html#redfish/empire", { waitUntil: "load" }); await p.waitForTimeout(3000);
  const txt = sel => p.evaluate(s => { const e = document.querySelector(s); return e ? e.textContent.replace(/\s+/g, " ").trim().slice(0, 2000) : null; }, sel);
  await p.evaluate(() => { const t = document.querySelector('.nv-tab[data-nv="log"]'); if (t) t.click(); }); await p.waitForTimeout(600);
  await p.evaluate(() => { const n = document.getElementById("lognew"); if (n && !n.hidden) n.click(); }); await p.waitForTimeout(400);
  out.formOpen = await txt("#logwrap");
  await p.evaluate(() => {
    const set = (id, v) => { const e = document.getElementById(id); if (!e) return; if (e.type === "checkbox") e.checked = v; else e.value = v; e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); };
    set("logSp", "redfish"); set("logSpot", "empire"); set("logResult", "caught"); set("logLen", "29"); set("logBait", "gold spoon"); set("logNotes", "test trip"); set("logShare", true);
  });
  await p.setInputFiles("#logPhoto", { name: "fish.png", mimeType: "image/png", buffer: PNG }).catch(() => {});
  await p.waitForTimeout(800);
  out.keep = await txt("#logKeep"); out.photoPreview = await p.evaluate(() => !!document.querySelector("#logPhotoPrev img, #logPhotoPrev canvas"));
  await p.evaluate(() => document.getElementById("logForm").requestSubmit()); await p.waitForTimeout(2500);
  out.msg = await txt("#logMsg"); out.list = await txt("#logList"); out.sum = await txt("#logSum");
  const norm = l => { const o = { ...l }; for (const k of ["id", "photo", "pid", "t", "saved"]) if (k in o) o[k] = typeof o[k]; return o; };
  out.saved = await p.evaluate(() => JSON.parse(localStorage.getItem("la-fish-catches-v1") || "[]")).then(a => a.map(norm));
  // Four more trips (two good, two slow) so Patterns has something to say
  await p.evaluate(() => {
    const a = JSON.parse(localStorage.getItem("la-fish-catches-v1") || "[]"); if (!a.length) return;
    const day = 864e5, base = a[0], more = [1, 2, 3, 4].map(i => ({ ...base, id: base.id + "x" + i, date: new Date(Date.parse(base.date || "2026-12-14") - i * day).toISOString().slice(0, 10), result: i % 2 ? "caught" : "slow", photo: undefined, share: false }));
    localStorage.setItem("la-fish-catches-v1", JSON.stringify([...a, ...more]));
  });
  await p.reload({ waitUntil: "load" }); await p.waitForTimeout(3000);
  await p.evaluate(() => { const t = document.querySelector('.nv-tab[data-nv="log"]'); if (t) t.click(); }); await p.waitForTimeout(800);
  out.list5 = await txt("#logList"); out.patterns = await txt("#logPatterns"); out.sum5 = await txt("#logSum");
  out.reports = sent.map(s => ({ ...s, body: JSON.parse(JSON.stringify(s.body || null, (k, v) => (/^(q|t|id|ts)$/.test(k) ? typeof v : v))) }));
  out.errors = errs;
  fs.writeFileSync(OUT + ".json", JSON.stringify(out, null, 1)); await p.screenshot({ path: OUT + ".png" });
  console.log(path.basename(OUT), "first visit", JSON.stringify(out.firstVisit), "errors", errs.length, "saved", out.saved.length, "reports", out.reports.length, "patterns", (out.patterns || "").slice(0, 70));
  await b.close();
})();
