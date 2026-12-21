// Dumps every factor's daily subscore for one fish over the full-score test history, so that weight and curve
// changes can be re-scored in Python without re-running the page's scorer.
//   node dump.js MAP_REPO_DIR COND.json FISH OUT.json
// MAP_REPO_DIR: a checkout whose map.html is the model to dump (la-main for v1, origin/main for the live page).
// OUT: {factors:[{key,k,w}], days:[[spot, dayIndex, basin, year, month, gateSal, closed, total|null, {key: v}]]}
// total is scoreC's own total (null when scoreC gates the day); rows are computed even on closure days.
const fs = require("fs"), path = require("path");
const [, , REPO, IN, FISH, OUT, FRONTS] = process.argv;   // FRONTS (optional): fronts_build.py output
const api = require(path.resolve(REPO, "scripts/scoring"))(["SP", "scoreC", "shrimpInfo", "trap", "frontInfo", "frunInfo"]);
const D = JSON.parse(fs.readFileSync(IN, "utf8"));
const FR = FRONTS ? JSON.parse(fs.readFileSync(FRONTS, "utf8")) : null;
const P = api.SP[FISH];
const EST = ["clar"];
// Pages from Dec 7 2026 on score wind and waves separately and leave them out of the fish score; mirror whichever
// page this is, so the dump reproduces its scoreC.
const SKIP_WW = fs.readFileSync(path.resolve(REPO, "map.html"), "utf8").includes('usable=usable.filter(F=>F.k!=="wind"&&F.k!=="wave")');
const counts = {};
for (const F of P.factors) counts[F.k] = (counts[F.k] || 0) + 1;
const seen = {};
const facs = P.factors.map(F => {
  const i = (seen[F.k] = (seen[F.k] || 0) + 1);
  const key = counts[F.k] > 1 ? `${F.k}@${i}` : F.k;
  return { F, key, k: F.k, w: F.w * ((F.k === "clar" || F.k === "temp") && EST.includes(F.k) ? .5 : 1) };
});
const inClosure = (c, ts) => {
  if (!P.closed) return false;
  const d = new Date(ts), m = d.getUTCMonth() + 1, day = d.getUTCDate();
  const [[m1, d1], [m2, d2]] = P.closed, v = m * 100 + day;
  return v >= m1 * 100 + d1 && v <= m2 * 100 + d2;
};
const out = [];
let mism = 0, checked = 0;
for (const [sid, s] of Object.entries(D)) {
  s.c.forEach((c0, i) => {
    const day = s.days[i], ts = Date.parse(day + "T18:00:00Z");
    const c = { ...c0 };
    if (c.lacb && c.mon) c.monb = { m: c.mon, b: c.lacb };   // as the page's addCtx sets it
    if (c.temp != null && c.sal != null) c.ts = { t: c.temp, s: c.sal };
    if (FR) {                                   // as addCtx: front phase first, then the fall run, then shrimp
      c.fphase = api.frontInfo({ fronts: FR[sid] || [] }, ts);
      c.frun = c.zone === "offshore" ? null : api.frunInfo(c);
    }
    c.shrimp = c.zone === "offshore" ? null : api.shrimpInfo(c, ts);   // as addCtx: no shrimp, spillway or basin offshore
    if (c._bonnet) {
      const b = c._bonnet; delete c._bonnet;
      if (b.status === "Open") c.divert = { s: .05, txt: "" };
      else if (b.last_open) { const d = (ts - Date.parse(b.last_open)) / 864e5; c.divert = { s: d < 120 ? .3 + .7 * d / 120 : 1, txt: "" }; }
      else c.divert = { s: 1, txt: "" };
    }
    const r = api.scoreC(FISH, c, { estimated: EST }, ts);
    const gateSal = !!P.gate(c), closed = inClosure(c, ts);
    const V = {};
    let sw = 0, lg = 0, lv = 1;
    if (!gateSal) {
      for (const X of facs) {
        const F = X.F;
        if (F.months && !F.months.includes(c.mon)) continue;
        if (F.when && !F.when(c)) continue;
        if (c[F.k] == null) continue;
        if (SKIP_WW && (F.k === "wind" || F.k === "wave")) continue;
        const v = F.f(c[F.k]);
        V[X.key] = v; sw += X.w; lg += X.w * Math.log(Math.max(v, .02));
        if (F.k === "temp" || F.k === "doxy" || F.k === "storm" || (P.limits || []).includes(F.k)) lv = Math.min(lv, v);
      }
    }
    const total = r.gate ? null : r.total;
    if (total != null) {
      checked++;
      const mult = lv >= .5 ? 1 : .15 + .85 * lv / .5;
      if (Math.round(100 * Math.exp(lg / sw) * mult) !== total) mism++;
    }
    out.push([sid, i, s.basin, +day.slice(0, 4), +day.slice(5, 7), gateSal ? 1 : 0, closed ? 1 : 0, total, V]);
  });
}
fs.writeFileSync(OUT, JSON.stringify({ fish: FISH, factors: facs.map(X => ({ key: X.key, k: X.k, w: X.w })), days: out }));
console.log(`${FISH}: ${out.length} spot-days, ${checked} scored, ${mism} recomputed totals differ from scoreC`);
