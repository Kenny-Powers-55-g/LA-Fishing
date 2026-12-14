// Before/after check for code moves: writes everything the scoring code works out from one fixed set of data,
// with the clock stopped, so the same code always writes the same files. Run it on the old code and on the new,
// then compare the two folders; any difference means the move changed what people see.
//
//   node scripts/golden.js <data dir> <out dir> [--at <ISO time>]
//   diff -r <out dir before> <out dir after>
//
// <data dir> holds latest.json, forecast.json and (if there is one) community.json, e.g. copies of the live
// files. The clock is stopped at latest.json's "generated" time (or --at, e.g. a daytime hour so alerts aren't held
// for quiet hours) and Louisiana time is used throughout.
// It writes: scores.json (every public spot and fish, the whole result), windows.json (best 3-hour window for
// each), variants.json (scores with community tuning off, with personal tuning, and for other boats and depths),
// alerts.json (alert matches and notifications for sample devices), and the output of snapshot.js and pages.js.
const fs = require("fs"), path = require("path"), cp = require("child_process");
const TZ = "America/Chicago";
if (process.env.TZ !== TZ) {   // the page's local times depend on it; start again with it set
  const r = cp.spawnSync(process.execPath, [__filename, ...process.argv.slice(2)], { stdio: "inherit", env: { ...process.env, TZ } });
  process.exit(r.status == null ? 1 : r.status);
}
const args = process.argv.slice(2), atI = args.indexOf("--at"), at = atI >= 0 ? args.splice(atI, 2)[1] : null;
const [dataDir, outDir] = args.map(d => d && path.resolve(d));
if (!dataDir || !outDir) { console.error("usage: node scripts/golden.js <data dir> <out dir>"); process.exit(2); }
const readJSON = f => { try { return JSON.parse(fs.readFileSync(path.join(dataDir, f), "utf8")); } catch (e) { return null; } };
const latest = readJSON("latest.json"), fc = readJSON("forecast.json"), comm = readJSON("community.json");
if (!latest || !Array.isArray(latest.spots)) { console.error(`no latest.json in ${dataDir}`); process.exit(2); }
const NOW = Date.parse(at || latest.generated);
if (!isFinite(NOW)) { console.error("latest.json has no generated time"); process.exit(2); }

// Stop this script's own clock too (push.js and the child scripts read it)
const loader = require("./scoring");
global.Date = loader.frozenDate(NOW);
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
// Functions drop out; numbers are rounded so float noise from a reordered sum doesn't show as a change
const clean = v => JSON.parse(JSON.stringify(v, (k, x) => (typeof x === "number" ? Math.round(x * 1e6) / 1e6 : x)));
const write = (f, v) => fs.writeFileSync(path.join(outDir, f), JSON.stringify(clean(v), null, 1) + "\n");
const tryRun = fn => { try { return fn(); } catch (e) { return { error: String(e && e.message || e) }; } };

const NAMES = ["SP", "score", "bestWindowFor", "winTxt", "setCommunity", "setFC", "setDATA", "setTune", "setCommOn",
  "resetAlerts", "alertHits", "boatNow", "lightNow", "BOAT_OPTS", "MODEL_UPDATED", "AREAS"];

(async () => {
  const store = new Map(), api = loader(NAMES, { storage: store, now: NOW });
  await new Promise(r => setTimeout(r, 20));   // let the page's own start-up (which fails: no network) finish first
  api.setCommunity(comm); api.setFC(fc); api.setDATA(latest);
  api.__data = latest;
  const spots = latest.spots.filter(s => !s.user), fish = Object.keys(api.SP).sort();
  const each = fn => { const o = {}; for (const s of spots) for (const k of fish) o[`${s.id}|${k}`] = tryRun(() => fn(s, k)); return o; };
  const total = r => (r && !r.error ? (r.gate ? `gate: ${r.gate}` : r.total) : r);

  write("meta.json", { now: new Date(NOW).toISOString(), generated: latest.generated, model: api.MODEL_UPDATED, spots: spots.length, fish });
  write("scores.json", each((s, k) => api.score(k, s, NOW)));
  write("windows.json", each((s, k) => { const w = api.bestWindowFor(s, k, 36); return w ? { ...w, txt: api.winTxt(w) } : null; }));

  const variants = {};
  api.setCommOn(false); variants.commOff = each((s, k) => total(api.score(k, s, NOW))); api.setCommOn(true);
  api.setTune({ fish: { redfish: { tide: 1.3, temp: 0.8 }, trout: { wind: 0.7 } }, group: { inshore: { clar: 1.2 } } });
  variants.tuned = each((s, k) => total(api.score(k, s, NOW)));
  api.setTune(null);
  for (const b of Object.keys(api.BOAT_OPTS)) {
    store.set("boat", b);
    variants[`boat:${b}`] = Object.fromEntries(spots.map(s => [s.id, tryRun(() => api.boatNow(s, s.conditions || {}))]));
    variants[`window:${b}`] = Object.fromEntries(spots.map(s => [s.id, tryRun(() => api.bestWindowFor(s, "redfish", 36))]));
  }
  store.delete("boat");
  store.set("la-fish-depth", "40"); variants.depth40 = each((s, k) => total(api.score(k, s, NOW))); store.delete("la-fish-depth");
  write("variants.json", variants);

  // Alerts and the notifications they would send, for a few kinds of device
  const push = require("./push"), ids = new Set(spots.map(s => s.id));
  const area = (api.AREAS.find(a => a.k === "terr") || api.AREAS[0]).k;
  const devices = [
    { device_id: "any", watch: { rules: fish.slice(0, 8).map((k, i) => ({ id: `r${i}`, type: "score", sp: k, where: "mine", min: 55, days: "any" })), favs: spots.slice(0, 12).map(s => s.id) } },
    { device_id: "area", watch: { rules: [{ id: "a1", type: "score", sp: "redfish", where: `area:${area}`, min: 55, days: "any" }, { id: "a2", type: "score", sp: "trout", where: `area:${area}`, min: 75, days: "weekend" }] } },
    { device_id: "warn", watch: { rules: [{ id: "w1", type: "warn", where: "mine" }], favs: spots.map(s => s.id) } },
    { device_id: "bank", watch: { rules: [{ id: "k1", type: "score", sp: "redfish", where: "mine", min: 55, days: "any" }], favs: spots.slice(0, 30).map(s => s.id), boat: "none", depth: 6, comm: false,
      tune: { fish: { redfish: { tide: 1.2 } } } } },
  ];
  const alerts = {};
  for (const d of devices) alerts[d.device_id] = tryRun(() => {
    const r = push.newFor(api, store, { ...d, sent: {} }, ids, NOW);
    return { held: r.held, items: r.items, hits: api.alertHits().map(h => ({ kind: h.kind, rule: h.rule.id, spot: h.spot.id, v: h.v, ts: h.ts, txt: h.txt })) };
  });
  write("alerts.json", alerts);

  // The hourly scripts that write files, run as the workflow runs them, on copies of the data
  const pre = path.join(outDir, ".freeze.js");
  fs.writeFileSync(pre, `const L=require(${JSON.stringify(path.join(__dirname, "scoring.js"))});global.Date=L.frozenDate(${NOW});`);
  for (const [script, envKey] of [["snapshot.js", "SNAPSHOT_DIR"], ["pages.js", "PAGES_DIR"]]) {
    const dir = path.join(outDir, script.replace(".js", ""));
    fs.mkdirSync(dir, { recursive: true });
    for (const f of ["latest.json", "forecast.json", "community.json"]) if (fs.existsSync(path.join(dataDir, f))) fs.copyFileSync(path.join(dataDir, f), path.join(dir, f));
    const r = cp.spawnSync(process.execPath, ["-r", pre, path.join(__dirname, script)], { cwd: dir, encoding: "utf8",
      env: { ...process.env, [envKey]: dir, OC_FROZEN_NOW: String(NOW) } });
    fs.writeFileSync(path.join(dir, "_log.txt"), `exit ${r.status}\n${r.stdout}${r.stderr}`);
    for (const f of ["latest.json", "forecast.json", "community.json"]) fs.rmSync(path.join(dir, f), { force: true });
  }
  fs.rmSync(pre);
  const n = fs.readdirSync(outDir, { recursive: true }).length;
  console.log(`golden: ${spots.length} spots x ${fish.length} fish at ${new Date(NOW).toISOString()} -> ${outDir} (${n} files)`);
  process.exit(0);   // the page's timers would otherwise keep this running
})().catch(e => { console.error(e); process.exit(1); });
