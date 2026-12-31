// The scores the hourly job saves (home page, trends, search pages, ntfy alerts) must be the ones the map works out
// from the same latest.json. They differed when a script didn't hand the page's code the full data (setDATA).
// Run with: node tests/check_same_score.js
const fs = require("fs"), path = require("path"), os = require("os"), cp = require("child_process");
const load = require("../scripts/scoring");
let bad = 0;
const fail = m => { bad++; console.error("FAIL: " + m); };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oc-same-"));
const now = Date.now();
try {
  const cond = { temp: 60, wind: 8, tide: "Incoming", sal: 8, clar: "Stained", pres: "Steady", cloud: 30, trange: 1.2, dtemp: 0, front: 0, rain: 0 };
  // The real spot list, so spots that take settings from a neighbour or sit near a river diversion are covered
  const src = fs.readFileSync(path.join(__dirname, "..", "oc_ingest", "config.py"), "utf8");
  const spots = [...src.matchAll(/\bid="([\w-]+)"/g), ...src.matchAll(/"id":\s*"([\w-]+)"/g)].map(m => m[1]);
  const ids = [...new Set(spots)];
  if (ids.length < 50) fail(`only ${ids.length} spots read from config.py`);
  const latest = { generated: new Date(now).toISOString(), 
    spots: ids.map((id, i) => ({ id, name: id, lat: 29.2 + (i % 10) * 0.05, lon: -90.5 + (i % 7) * 0.1, zone: "inshore", conditions: cond, quality: {}, alerts: [] })) };
  fs.writeFileSync(path.join(dir, "latest.json"), JSON.stringify(latest));
  const env = { ...process.env, SNAPSHOT_DIR: dir };
  const r = cp.spawnSync(process.execPath, [path.join(__dirname, "..", "scripts", "snapshot.js")], { env, encoding: "utf8" });
  if (r.status !== 0) fail("snapshot.js failed: " + (r.stderr || r.stdout));
  const saved = JSON.parse(fs.readFileSync(path.join(dir, "scores-daily.json"), "utf8")), day = Object.keys(saved).find(k => /^\d{4}-/.test(k));
  const at = Date.parse(JSON.parse(fs.readFileSync(path.join(dir, "board.json"), "utf8")).generated);   // the moment it scored
  const api = load(["SP", "score", "setDATA"], { now: at });
  api.setDATA(structuredClone(latest));
  let n = 0;
  for (const s of latest.spots) for (const k in api.SP) {
    const want = api.score(k, s, at), got = saved[day][`${s.id}|${k}`];
    if (want.gate || got == null) continue;
    n++; if (got !== want.total) fail(`${k} at ${s.id}: saved ${got}, map ${want.total}`);
  }
  if (n < 100) fail(`only ${n} scores compared`);
  for (const f of ["snapshot.js", "pages.js", "alerts.js", "push.js"])
    if (!/api\.setDATA\(/.test(fs.readFileSync(path.join(__dirname, "..", "scripts", f), "utf8"))) fail(`scripts/${f} scores without setDATA, so its scores won't match the map's`);
  if (!bad) console.log(`saved scores match the map's (${n} compared)`);
} finally { fs.rmSync(dir, { recursive: true, force: true }); }
process.exit(bad ? 1 : 0);
