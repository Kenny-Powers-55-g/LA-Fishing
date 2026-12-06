// Scores every test spot and day with the site's own scorer, as a full score and as an environment-only
// score (the LA Creel month and basin factors removed). Writes daily scores for fullscore_test.py.
//   node scripts/fullscore_score.js COND.json OUT.json
const fs = require("fs");
const api = require("./scoring")(["SP", "scoreC", "shrimpInfo", "setDATA"]);
const [, , IN, OUT] = process.argv;
const D = JSON.parse(fs.readFileSync(IN, "utf8"));
const FISH = ["trout", "redfish", "flounder", "drum", "sheepshead", "whitetrout"];
const ENV_DROP = new Set(["mon", "lacb"]);
const out = {};
for (const [sid, s] of Object.entries(D)) {
  out[sid] = { basin: s.basin, days: s.days, full: {}, env: {} };
  for (const f of FISH) { out[sid].full[f] = []; out[sid].env[f] = []; }
  s.c.forEach((c0, i) => {
    const ts = Date.parse(s.days[i] + "T18:00:00Z");
    const c = { ...c0 };
    if (c.temp != null && c.sal != null) c.ts = { t: c.temp, s: c.sal };
    c.shrimp = api.shrimpInfo(c, ts);
    if (c._bonnet) {
      // the page reads diversion status from DATA.diversions; give it this day's Bonnet Carre status
      const b = c._bonnet; delete c._bonnet;
      const DIV_V = { Open: .05 };
      if (b.status === "Open") c.divert = { s: DIV_V.Open, txt: "" };
      else if (b.last_open) { const days = (ts - Date.parse(b.last_open)) / 864e5; c.divert = { s: days < 120 ? .3 + .7 * days / 120 : 1, txt: "" }; }
      else c.divert = { s: 1, txt: "" };
    }
    const q = { estimated: ["clar"] };
    for (const f of FISH) {
      const r = api.scoreC(f, c, q, ts);
      out[sid].full[f].push(r.gate ? null : r.total);
      const ce = Object.fromEntries(Object.entries(c).filter(([k]) => !ENV_DROP.has(k)));
      const re = api.scoreC(f, ce, q, ts);
      out[sid].env[f].push(re.gate ? null : re.total);
    }
  });
}
fs.writeFileSync(OUT, JSON.stringify(out));
console.log("scored", Object.keys(out).length, "spots");
