// Per-factor diagnostics for the full-score test. For every test spot, day and fish, scores the day with the
// site's own scorer and keeps, per basin-month: the full score, the score with each factor left out in turn,
// each factor's mean subscore, the month+basin-only score, and the pieces needed to re-weight the month and
// basin factors later (sum of w*log s and sum of w for the environment part and the month/basin part).
//   node scripts/fullscore_diag.js COND.json OUT.json
const fs = require("fs");
const api = require("./scoring")(["SP", "scoreC", "shrimpInfo"]);
const [, , IN, OUT] = process.argv;
const D = JSON.parse(fs.readFileSync(IN, "utf8"));
const FISH = ["trout", "redfish", "flounder", "drum", "sheepshead", "whitetrout"];
const MB = new Set(["mon", "lacb"]);
const RAW = ["temp", "sal", "wind", "rain", "trange", "cold", "dtemp"];
const agg = {};   // fish -> bucket -> sums
const add = (o, k, v) => { if (v == null || !isFinite(v)) return; o[k] = o[k] || [0, 0]; o[k][0] += v; o[k][1]++; };
const daily = {}; // fish -> spot -> arrays for re-weighting (env L, env W, mb L, mb W, limit multiplier)

function prep(c0, ts) {
  const c = { ...c0 };
  if (c.temp != null && c.sal != null) c.ts = { t: c.temp, s: c.sal };
  c.shrimp = api.shrimpInfo(c, ts);
  if (c._bonnet) {
    const b = c._bonnet; delete c._bonnet;
    if (b.status === "Open") c.divert = { s: .05, txt: "" };
    else if (b.last_open) { const d = (ts - Date.parse(b.last_open)) / 864e5; c.divert = { s: d < 120 ? .3 + .7 * d / 120 : 1, txt: "" }; }
    else c.divert = { s: 1, txt: "" };
  }
  return c;
}

for (const f of FISH) { agg[f] = {}; daily[f] = {}; }
for (const [sid, s] of Object.entries(D)) {
  for (const f of FISH) daily[f][sid] = { mon: [], b: s.basin, days: s.days, envL: [], envW: [], mbL: [], mbW: [], mult: [] };
  s.c.forEach((c0, i) => {
    const day = s.days[i], ts = Date.parse(day + "T18:00:00Z"), key = `${s.basin}|${day.slice(0, 4)}|${+day.slice(5, 7)}`;
    const c = prep(c0, ts), q = { estimated: ["clar"] };
    for (const f of FISH) {
      const A = (agg[f][key] = agg[f][key] || {}), DD = daily[f][sid];
      const r = api.scoreC(f, c, q, ts);
      if (r.gate) { DD.envL.push(null); DD.envW.push(null); DD.mbL.push(null); DD.mbW.push(null); DD.mult.push(null); continue; }
      add(A, "full", r.total);
      let eL = 0, eW = 0, mL = 0, mW = 0;
      for (const R of r.rows) {
        add(A, "f:" + R.k, R.v);
        const l = R.w * Math.log(Math.max(R.v, .02));
        if (MB.has(R.k)) { mL += l; mW += R.w; } else { eL += l; eW += R.w; }
      }
      DD.envL.push(eL); DD.envW.push(eW); DD.mbL.push(mL); DD.mbW.push(mW); DD.mult.push(r.limit == null ? 1 : r.limit);
      for (const k of new Set(r.rows.map(R => R.k))) {
        const ck = { ...c }; delete ck[k];
        const rk = api.scoreC(f, ck, q, ts);
        add(A, "drop:" + k, rk.gate ? null : rk.total);
      }
      const ce = Object.fromEntries(Object.entries(c).filter(([k]) => !MB.has(k)));
      const re = api.scoreC(f, ce, q, ts); add(A, "env", re.gate ? null : re.total);
      const cm = { zone: c.zone, spot: c.spot, mon: c.mon, lacb: c.lacb, sal: c.sal };
      const rm = api.scoreC(f, cm, q, ts); add(A, "mb", rm.gate ? null : rm.total);
      if (f === "trout") for (const k of RAW) add(A, "raw:" + k, c[k]);
      if (f === "trout") add(A, "raw:muddy", c.clar == null ? null : c.clar === "Muddy" ? 1 : 0);
      if (f === "trout") add(A, "raw:riv", c.riv ? c.riv.pct : null);
    }
  });
}
const out = {};
for (const f of FISH) {
  out[f] = {};
  for (const [k, A] of Object.entries(agg[f])) out[f][k] = Object.fromEntries(Object.entries(A).map(([n, [s, c]]) => [n, [s / c, c]]));
}
fs.writeFileSync(OUT, JSON.stringify({ agg: out, daily }));
console.log("done");
