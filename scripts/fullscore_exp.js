// Scores one fish over the full-score test history with changes to the model, for honest before/after tests.
//   node scripts/fullscore_exp.js COND.json FISH CONFIG.json OUT.json
// CONFIG: {"mon":[12 weights] | null, "lacb":{"C":..,"V":..,"T":..,"B":..,"P":..} | null,
//          "w":{"factor_key": multiplier, ...}, "drop":["factor_key", ...],
//          "trap":{"factor_key":[a,b,c,d], ...}}       (trap replaces a factor's curve with a trapezoid)
// OUT: basin|year|month -> mean daily score
const fs = require("fs");
const api = require("./scoring")(["SP", "scoreC", "shrimpInfo", "trap"]);
const [, , IN, FISH, CFG, OUT] = process.argv;
const D = JSON.parse(fs.readFileSync(IN, "utf8")), C = JSON.parse(fs.readFileSync(CFG, "utf8"));
const P = api.SP[FISH];
for (const F of P.factors) {
  if (C.w && C.w[F.k] != null) F.w = F.w * C.w[F.k];
  if (C.trap && C.trap[F.k]) { const b = C.trap[F.k]; F.f = v => api.trap(v, b); }
  if (C.mon && F.k === "mon") { const m = C.mon; F.f = v => m[v - 1]; }
  if (C.lacb && F.k === "lacb") { const t = C.lacb; F.f = v => .7 + .3 * (t[v] ?? .5); }
}
const drop = new Set(C.drop || []);
const acc = {};
for (const [sid, s] of Object.entries(D)) {
  s.c.forEach((c0, i) => {
    const day = s.days[i], ts = Date.parse(day + "T18:00:00Z");
    const c = { ...c0 };
    if (c.lacb && c.mon) c.monb = { m: c.mon, b: c.lacb };   // as the page's addCtx sets it
    if (c.temp != null && c.sal != null) c.ts = { t: c.temp, s: c.sal };
    c.shrimp = api.shrimpInfo(c, ts);
    if (c._bonnet) {
      const b = c._bonnet; delete c._bonnet;
      if (b.status === "Open") c.divert = { s: .05, txt: "" };
      else if (b.last_open) { const d = (ts - Date.parse(b.last_open)) / 864e5; c.divert = { s: d < 120 ? .3 + .7 * d / 120 : 1, txt: "" }; }
      else c.divert = { s: 1, txt: "" };
    }
    for (const k of drop) delete c[k];
    const r = api.scoreC(FISH, c, { estimated: ["clar"] }, ts);
    if (r.gate) return;
    const key = `${s.basin}|${day.slice(0, 4)}|${+day.slice(5, 7)}`;
    (acc[key] = acc[key] || [0, 0]); acc[key][0] += r.total; acc[key][1]++;
  });
}
fs.writeFileSync(OUT, JSON.stringify(Object.fromEntries(Object.entries(acc).filter(([, v]) => v[1] >= 30).map(([k, v]) => [k, v[0] / v[1]]))));
