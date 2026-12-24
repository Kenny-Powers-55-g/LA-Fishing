// Checks scoring rules that must stay right: closed seasons, the time-of-year factor and
// per-fish personal tuning. Loads the page's own scoring code the way scripts/snapshot.js does.
// Run with: node tests/check_scoring.js
let bad = 0;
const fail = m => { bad++; console.error("FAIL: " + m); };

// The page's own code, loaded the way the hourly scripts load it (its timers never fire here)
const loadScoring = require("../scripts/scoring");
const load = (store = {}) => loadScoring(["SP", "scoreC", "closedNow", "computeTune", "tuneFor", "SEASON", "SEASONS_CHECKED", "REGS", "REGS_CHECKED", "regFor", "keepCheck", "seasonOf", "FRESH_SP", "pickWindow"],
  { storage: new Map(Object.entries(store)), globals: { setTimeout: () => 0, clearTimeout() {} } });
const at = d => Date.parse(d + "T18:00:00Z");

// ---- Closed seasons ----
{
  const api = load();
  const cases = [["flounder", "2026-10-20", true], ["flounder", "2026-12-05", false],
    ["trigger", "2027-01-15", true], ["trigger", "2027-03-15", false], ["trigger", "2027-06-15", true], ["trigger", "2027-08-15", false],
    ["amberjack", "2026-10-13", false], ["amberjack", "2026-10-14", true], ["amberjack", "2027-08-31", true], ["amberjack", "2027-09-01", false],
    ["snapper", "2026-11-23", true],
    // standing closures once the dated rules run out, leap days, and Louisiana's calendar day
    ["amberjack", "2028-03-01", true], ["amberjack", "2028-09-15", false], ["trigger", "2028-02-29", true], ["trigger", "2028-03-01", false]];
  for (const [k, d, want] of cases) if (!!api.closedNow(api.SP[k], at(d)) !== want) fail(`${k} on ${d} should be ${want ? "closed" : "open"}`);
  // A closed fish is never scored, however good the water
  const c = { zone: "offshore", temp: 76, wind: 4, wave: 1, clar: "Clear", mon: 11, area: "offshore" };
  if (!api.scoreC("amberjack", c, {}, at("2026-11-23")).gate) fail("amberjack must show as closed in November 2026");
  // 10 pm on Oct 14 in Louisiana is Oct 15 in UTC: still open for flounder
  if (api.closedNow(api.SP.flounder, Date.parse("2027-10-15T03:00:00Z"))) fail("closures must follow Louisiana's calendar day, not the viewer's");
  // Seasons set one year at a time must be checked again before they run out
  const age = (Date.now() - Date.parse(api.SEASONS_CHECKED)) / 864e5;
  if (age > 300) console.warn(`Warning: the closed-season list (SEASON_RULES in scoring.js) was last checked ${Math.round(age)} days ago. Check LDWF and NOAA Fisheries.`);
}

// ---- Time of year counts in the score ----
{
  const api = load();
  for (const k of Object.keys(api.SEASON))
    if (!api.SP[k].factors.some(F => F.k === "mon")) fail(`${k} has a season guide but no time-of-year factor in its score`);
  const c = { zone: "offshore", temp: 76, wind: 4, wave: 1, clar: "Clear", vis: 20, area: "offshore" };
  const july = api.scoreC("cobia", { ...c, mon: 9 }, {}, at("2027-09-15")).total, nov = api.scoreC("cobia", { ...c, mon: 2 }, {}, at("2027-02-15")).total;
  // LA Creel 2019-25 catch per trip: Louisiana cobia peak in September, lowest in February
  if (!(nov < 90 && july - nov >= 8)) fail(`cobia should score clearly lower in February than September (September ${july}, February ${nov})`);
  // Mahi leave Louisiana waters in winter even when the blue water is still warm
  const bw = { zone: "offshore", temp: 72, wind: 6, wave: 2, cur: 0.5, vis: 40, light: "Dawn", bdepth: 2000 };
  const jan = api.scoreC("mahi", { ...bw, mon: 1 }, {}, at("2027-01-15")).total, jul = api.scoreC("mahi", { ...bw, temp: 86, mon: 7 }, {}, at("2027-07-15")).total;
  if (!(jan < 40 && jul >= 80)) fail(`mahi should be Poor in January and strong in July (January ${jan}, July ${jul})`);
  // White bass: the coastal survey catches them in summer; inland, the spring run up the rivers stays the curve
  const wb = api.SP.whitebass.factors.filter(F => F.k === "mon"), wc = wb.find(F => F.when && F.when({ trange: 1 })), wi = wb.find(F => F.when && F.when({ trange: null }));
  if (!(wc && wi && wc.f(7) > wc.f(3) && wi.f(3) > wi.f(7))) fail("white bass: coastal curve should peak in summer and inland curve in the spring run");
}

// ---- Ordinary Louisiana water never grades a fish's temperature at zero while it's in season ----
{
  const api = load();
  const T = { coast: [54, 57, 64, 72, 79, 85, 87, 88, 84, 76, 66, 58], fresh: [50, 53, 60, 68, 76, 83, 87, 87, 82, 73, 62, 53],
    shelf: [66, 65, 68, 73, 79, 84, 86, 87, 85, 80, 74, 69], deep: [72, 71, 72, 75, 80, 84, 86, 87, 86, 82, 78, 74] };
  const DEEP = new Set(["yft", "blackfin", "wahoo", "mahi", "marlin", "swordfish"]);
  for (const [k, p] of Object.entries(api.SP)) {
    const F = p.factors.find(f => f.k === "temp"), sea = api.seasonOf(k);
    const h = api.FRESH_SP.has(k) ? "fresh" : p.zone === "offshore" ? (DEEP.has(k) ? "deep" : "shelf") : "coast";
    for (let m = 0; m < 12; m++) if (F && sea && sea[m] >= 0.7 && F.f(T[h][m]) < 0.15)
      fail(`${k}: water at ${T[h][m]}°F (${h}, month ${m + 1}) grades ${F.f(T[h][m]).toFixed(2)} for temperature, in a month it's in season`);
  }
}

// ---- Where a fish can be scored ----
{
  const api = load(), d = at("2027-05-15");
  const inshore = { zone: "inshore", temp: 78, wind: 6, clar: "Stained", vis: 4, cloud: 30, tide: "Incoming", sal: 25, mon: 5, light: "Daytime" };
  const off = { zone: "offshore", temp: 78, wind: 6, wave: 1.5, cur: 0.5, vis: 30, mon: 5, light: "Daytime", oxy: "OK" };
  if (api.scoreC("cobia", { ...inshore, spot: "chandeleur" }, {}, d).gate) fail("cobia must be scored at the Chandeleur Islands");
  if (!api.scoreC("cobia", { ...inshore, spot: "pont" }, {}, d).gate) fail("cobia must not be scored in Lake Pontchartrain");
  if (api.scoreC("spanish", { ...off, spot: "shipshoal" }, {}, d).gate) fail("Spanish mackerel must be scored at Ship Shoal");
  if (!api.scoreC("drum", { ...off, spot: "off40" }, {}, d).gate) fail("black drum must not be scored 40 miles out");
  if (!api.scoreC("swordfish", { ...off, bdepth: 11 }, {}, d).gate) fail("swordfish must not be scored over 11 ft of water");
  if (api.scoreC("swordfish", { ...off, bdepth: 2500 }, {}, d).gate) fail("swordfish must be scored over 2,500 ft of water");
  if (!api.scoreC("spotbass", { ...inshore, sal: 0.1, tide: null, spot: "caddo" }, {}, d).gate) fail("spotted bass aren't a Caddo Lake fish");
  if (api.scoreC("spotbass", { ...inshore, sal: 0.1, tide: null, spot: "toledo" }, {}, d).gate) fail("spotted bass live in Toledo Bend");
  if (api.scoreC("redfish", { ...inshore, sal: 0.3, trange: 2.5 }, {}, d).gate) fail("redfish live in the fresh, tidal Atchafalaya delta");
  if (!api.scoreC("redfish", { ...inshore, sal: 0.1, trange: null }, {}, d).gate) fail("redfish aren't a freshwater-lake fish");
  if (api.scoreC("tarpon", { ...inshore, temp: 86, sal: 5, mon: 8 }, {}, at("2027-08-15")).gate) fail("tarpon are caught in low-salinity water at the delta");
  if (api.scoreC("catfish", { ...inshore, sal: 6, tide: null }, {}, d).gate) fail("blue catfish live in Pontchartrain at 6 ppt");
  const day = api.scoreC("trigger", { ...off, mon: 10 }, {}, at("2027-10-15")).total, night = api.scoreC("trigger", { ...off, mon: 10, light: "Night" }, {}, at("2027-10-15")).total;
  if (!(day - night >= 10)) fail(`triggerfish feed by day (day ${day}, night ${night})`);
  const r = api.scoreC("cobia", { ...off, temp: 60, mon: 4 }, {}, at("2027-04-15"));
  if (!/too cold/.test(r.reason || "") && /too warm/.test(r.reason || "")) fail(`60°F is too cold for cobia, not too warm ("${r.reason}")`);
  const cf = api.scoreC("catfish", { ...inshore, sal: 0.1, tide: null }, {}, d);
  if (/salinity/i.test(cf.reason)) fail(`fresh water shouldn't be a freshwater fish's headline reason ("${cf.reason}")`);
}

// ---- One weather event counted once; the moon only where and when there's evidence ----
{
  const api = load(), d = at("2027-03-10");
  for (const [k, p] of Object.entries(api.SP)) {
    let tot = 0, fr = 0;
    for (const F of p.factors) { if (F.months && !F.months.includes(3)) continue; tot += F.w; if (["pres", "front", "dtemp", "fphase"].includes(F.k)) fr += F.w; }
    if (fr / tot > 0.22) fail(`${k}: one cold front is ${Math.round(100 * fr / tot)}% of the score (pressure, front, water change and timing together)`);
  }
  const base = { zone: "inshore", sal: 0.1, wind: 8, clar: "Stained", cloud: 50, rain: 0, light: "Dawn", level: "Steady", temp: 52, mon: 12, pres: "Steady", front: 0, dtemp: 0 };
  const full = api.scoreC("chinquapin", { ...base, moon: { s: 1, illum: 1 } }, {}, at("2026-12-24")).total, quarter = api.scoreC("chinquapin", { ...base, moon: { s: .45, illum: .5 } }, {}, at("2026-12-10")).total;
  if (full !== quarter) fail(`the moon shouldn't move chinquapin in December (full ${full}, quarter ${quarter})`);
  const coast = { zone: "inshore", sal: 15, wind: 8, clar: "Stained", cloud: 50, rain: 0, light: "Dawn", trange: 1, tcur: .6, temp: 72, mon: 10, tide: "Incoming", pres: "Steady", front: 0, dtemp: 0, moon: { s: .6, illum: .5 } };
  const moving = api.scoreC("redfish", coast, {}, at("2027-10-10")).total, slack = api.scoreC("redfish", { ...coast, tide: "Slack" }, {}, at("2027-10-10")).total;
  if (moving - slack > 15) fail(`slack water shouldn't sink a redfish day (moving ${moving}, slack ${slack})`);
  const open = api.scoreC("trout", { ...coast, mon: 5, temp: 78, divert: { s: .05, txt: "Bonnet Carré Spillway: open" } }, {}, at("2027-05-10"));
  if (!(api.scoreC("trout", { ...coast, mon: 5, temp: 78 }, {}, at("2027-05-10")).total - open.total >= 20) || !/Bonnet/.test(open.reason)) fail(`an open Bonnet Carré must pull Pontchartrain trout down and say why (${open.total}, "${open.reason}")`);
  const muddy = { ...coast, clar: "Muddy" };
  {
    // With the month weighted x12 the totals can round alike, so check the weight itself and that the total doesn't drop
    const est = api.scoreC("drum", muddy, { estimated: ["clar"] }, d), meas = api.scoreC("drum", muddy, {}, d), cw = r => r.rows.find(x => x.k === "clar").w;
    if (!(cw(est) < cw(meas) && est.total >= meas.total)) fail("clarity estimated from the wind should count less than measured clarity");
  }
  if (!(api.scoreC("redfish", { ...coast, wl_anom: -1.8 }, {}, d).total < api.scoreC("redfish", { ...coast, wl_anom: -0.4 }, {}, d).total)) fail("a north-wind blowout should lower redfish scores");
  // The map library is the global L: the page must never declare its own
  if (/^(const|let|var)\s+L\s*=/m.test(loadScoring.pageScripts().scripts.map(s => s.code).join("\n"))) fail("the page scripts declare L, which hides the map library");
}

// ---- Per-fish seasons that depend on the spot or the front ----
{
  const api = load(), jan = at("2027-01-15");
  const off = { zone: "offshore", temp: 70, wave: 2, wind: 8, cur: .5, vis: 20, sbreak: .5, light: "Dawn", mon: 1, bdepth: 206 };
  const lump = api.scoreC("kingmack", { ...off, spot: "midlump" }, {}, jan).total, shelf = api.scoreC("kingmack", { ...off, spot: "off40" }, {}, jan).total;
  if (!(lump - shelf >= 10)) fail(`king mackerel winter at Midnight Lump (lump ${lump}, other shelf ${shelf})`);
  const rig = api.scoreC("pompano", { ...off, temp: 64, spot: "shipshoal" }, {}, jan).total;
  const beach = api.scoreC("pompano", { zone: "inshore", temp: 58, sal: 28, wind: 8, clar: "Stained", tide: "Incoming", light: "Dawn", mon: 1 }, {}, jan).total;
  if (!(rig - beach >= 20)) fail(`pompano winter on the nearshore rigs, not the beach (rigs ${rig}, beach ${beach})`);
  const fl = { zone: "inshore", temp: 62, sal: 18, wind: 8, clar: "Stained", tide: "Outgoing", trange: 1, light: "Dawn", mon: 12, dtemp: -2, front: -10 };
  const run = api.scoreC("flounder", { ...fl, fphase: { ph: "post1", s: .45 }, frun: { s: 1, txt: "" } }, {}, at("2027-12-03")).total;
  const calm = api.scoreC("flounder", { ...fl, fphase: { ph: "none", s: .75 }, frun: { s: .7, txt: "" } }, {}, at("2027-12-03")).total;
  if (!(run > calm)) fail(`a December front should move flounder through the passes (after front ${run}, settled ${calm})`);
}

// ---- Cubera gather around the full moon in summer ----
{
  const api = load(), off = { zone: "offshore", temp: 86, wave: 2, wind: 8, cur: .5, vis: 20, light: "Dusk", bdepth: 300, oxy: "OK" };
  const sc = (m, d) => api.scoreC("cubera", { ...off, mon: m, moon: { s: .6, illum: .9, dff: d } }, {}, at(`2027-${String(m).padStart(2, "0")}-15`)).total;
  if (!(sc(7, 4) - sc(7, -6) >= 5)) fail(`cubera should score higher in the week after a July full moon (in ${sc(7, 4)}, out ${sc(7, -6)})`);
  if (sc(12, 4) !== sc(12, -6)) fail("the cubera full-moon window applies only June to September");
}

// ---- New readings: oxygen, surf, river levels by season ----
{
  const api = load(), d = at("2027-03-10");
  const fresh = { zone: "inshore", sal: 0.1, wind: 8, clar: "Stained", cloud: 50, light: "Dawn", temp: 70, mon: 3, level: "Steady", pres: "Steady" };
  if (!(api.scoreC("catfish", { ...fresh, doxy: 6 }, {}, d).total - api.scoreC("catfish", { ...fresh, doxy: 1 }, {}, d).total >= 15)) fail("water with almost no oxygen must sink a catfish score");
  const beach = { zone: "inshore", sal: 30, temp: 75, wind: 8, clar: "Stained", tide: "Incoming", light: "Dawn", mon: 4 };
  if (!(api.scoreC("pompano", { ...beach, wave: 1 }, {}, at("2027-04-15")).wind.score > api.scoreC("pompano", { ...beach, wave: 5 }, {}, at("2027-04-15")).wind.score + 10)) fail("heavy surf should lower pompano's wind and waves score");
  const wb = m => api.scoreC("whitebass", { ...fresh, mon: m, temp: 62, level: "Rising" }, {}, at(`2027-${String(m).padStart(2, "0")}-15`)).total - api.scoreC("whitebass", { ...fresh, mon: m, temp: 62, level: "Falling" }, {}, at(`2027-${String(m).padStart(2, "0")}-15`)).total;
  if (!(wb(3) > wb(8))) fail(`rising water matters most for the spring white bass run (March ${wb(3)}, August ${wb(8)})`);
}

// ---- Blue-water fish favor a Loop Current or eddy edge ----
{
  const api = load(), off = { zone: "offshore", temp: 82, wave: 2, wind: 8, cur: .8, vis: 60, light: "Dawn", mon: 6, bdepth: 4000 };
  const edge = api.scoreC("yft", { ...off, ssh_edge: 1.2 }, {}, at("2027-06-15")).total, none = api.scoreC("yft", { ...off, ssh_edge: .3 }, {}, at("2027-06-15")).total;
  if (!(edge - none >= 4)) fail(`yellowfin should score higher near a current edge (edge ${edge}, none ${none})`);
}

// ---- Best windows: safe for the boat first; a flat day is "steady" ----
{
  const api = load(), t0 = Date.parse("2027-11-28T12:00:00Z"), H = 36e5;
  const hrs = (vals, lvs) => vals.map((v, i) => ({ ts: t0 + i * H, v, lv: lvs ? lvs[i] : 2 }));
  // the 3 highest hours are rough for the boat: the best safe window wins and the rough one is reported
  let w = api.pickWindow(hrs([70, 72, 74, 95, 96, 97, 80, 80, 80], [2, 2, 2, 1, 1, 1, 2, 2, 2]));
  if (!(w.safe && w.v === 80 && w.rough && w.rough.v === 96)) fail(`the best window must be safe for the boat (got ${JSON.stringify(w)})`);
  w = api.pickWindow(hrs([88, 89, 90, 89, 88, 90, 89, 88]));
  if (!w.steady) fail("a day within 3 points all day should read as steady");
  w = api.pickWindow(hrs([90, 91, 92], [0, 0, 0]));
  if (w.safe) fail("when no window is safe, the result must say so");
}

// ---- Personal tuning is per fish ----
{
  // 6 good and 4 slow bass trips where warm water matched the good days
  const logs = [];
  for (let i = 0; i < 10; i++) logs.push({ id: i + 1, sp: "bass", spot: "toledo", date: "2026-11-01", result: i < 6 ? "caught" : "slow", factors: { temp: i < 6 ? 0.9 : 0.3, wind: 0.6 } });
  let api = load({ "la-fish-catches-v1": JSON.stringify(logs) });
  api.computeTune();
  if (!api.tuneFor("bass")) fail("bass should be tuned from its own 10 trips");
  if (!api.tuneFor("crappie") || api.tuneFor("crappie").scope !== "group") fail("crappie (freshwater, no trips) should borrow the freshwater tuning");
  if (api.tuneFor("redfish")) fail("bass trips must not change how redfish are scored");
  const c = { zone: "inshore", temp: 75, tide: "Incoming", wind: 6, clar: "Stained", sal: 15, mon: 10, area: "terr" };
  const r = api.scoreC("redfish", c, {}, at("2026-10-15"));
  if (r.tuned) fail("a redfish score must not say 'Tuned to your catches' from bass trips");
  // Add 5 good and 3 slow redfish trips: redfish now has its own tuning
  for (let i = 0; i < 8; i++) logs.push({ id: 100 + i, sp: "redfish", spot: "barat", date: "2026-11-02", result: i < 5 ? "caught" : "none", factors: { tide: i < 5 ? 1 : 0.2, temp: 0.7 } });
  api = load({ "la-fish-catches-v1": JSON.stringify(logs) });
  api.computeTune();
  const T = api.tuneFor("redfish");
  if (!T || T.scope !== "fish" || !(T.t.tide > 1) || "wind" in T.t) fail(`redfish should be tuned from its own trips only (got ${JSON.stringify(T)})`);
  api = load({ "la-fish-catches-v1": JSON.stringify(logs), "la-fish-tune": "off" });
  api.computeTune();
  if (api.tuneFor("redfish")) fail("switching tuning off must stop it");
}

// ---- December 7 2026: wind and waves are their own score; redfish and sand trout basin months; yellowfin river weight 1 ----
{
  const api = load(), d = at("2026-10-15");
  const c = { zone: "inshore", sal: 15, clar: "Stained", cloud: 50, light: "Dawn", trange: 1, tcur: .6, temp: 72, mon: 10, tide: "Incoming", pres: "Steady" };
  const calm = api.scoreC("redfish", { ...c, wind: 5 }, {}, d), gale = api.scoreC("redfish", { ...c, wind: 30 }, {}, d);
  if (calm.total !== gale.total) fail(`wind must not change the fish score (calm ${calm.total}, 30 mph ${gale.total})`);
  if (calm.rows.some(x => x.k === "wind")) fail("wind must not be listed among the fish score's factors");
  if (!(calm.wind && gale.wind && calm.wind.score > gale.wind.score && gale.wind.score < 20)) fail(`the wind score must fall with wind (${JSON.stringify([calm.wind, gale.wind])})`);
  if (api.scoreC("redfish", c, {}, d).wind !== null) fail("no wind reading means no wind score");
  const off = { zone: "offshore", temp: 80, cur: .5, vis: 40, light: "Dawn", mon: 6, bdepth: 300, oxy: "OK", wind: 8 };
  const flat = api.scoreC("snapper", { ...off, wave: 1 }, {}, at("2026-06-15")), rough = api.scoreC("snapper", { ...off, wave: 7 }, {}, at("2026-06-15"));
  if (flat.gate || flat.total !== rough.total || flat.rows.some(x => x.k === "wave")) fail(`waves must not change the fish score (${flat.total}, ${rough.total})`);
  if (!(flat.wind.parts.length === 2 && flat.wind.score > rough.wind.score)) fail(`wind and waves must combine into one score that falls with waves (${JSON.stringify([flat.wind, rough.wind])})`);
  for (const k of ["redfish", "whitetrout", "trout"]) if (!api.SP[k].factors.some(F => F.k === "monb")) fail(`${k} should have a month curve for each basin`);
  const yf = api.SP.yft.factors.find(F => F.k === "mflow");
  if (!yf || yf.w !== 1) fail(`yellowfin's river-flow weight should be 1 (got ${yf && yf.w})`);
}

// ---- Size and bag limits (LDWF 2026) ----
{
  const api = load();
  for (const [k, R] of Object.entries(api.REGS)) {
    if (!api.SP[k]) fail(`REGS has "${k}", which isn't a fish in the app`);
    if (!R.bag) fail(`REGS.${k} has no daily limit`);
    for (const f of ["min", "max", "over"]) if (R[f] != null && !(Number.isInteger(R[f]) && R[f] >= 0)) fail(`REGS.${k}.${f} must be a whole number`);
    if (R.min && R.max && R.min >= R.max) fail(`REGS.${k}: minimum must be below maximum`);
    if ((R.min || R.max) && !R.len) fail(`REGS.${k}: say how it's measured (total length, fork length…)`);
  }
  const keep = (k, inches, spot) => (api.keepCheck(k, inches, spot) || {}).ok;
  const cases = [["redfish", 17, false], ["redfish", 18, true], ["redfish", 27, true], ["redfish", 28, false], ["trout", 12, false], ["trout", 22, true],
    ["drum", 30, true], ["cobia", 35, false], ["cobia", 40, true], ["bass", 11, true]];
  for (const [k, n, want] of cases) if (keep(k, n) !== want) fail(`${k} at ${n} in should be ${want ? "a keeper" : "released"}`);
  if (keep("bass", 11, { id: "verret" }) !== false) fail("bass under 12 in must be released at Lake Verret (from Aug. 1, 2026)");
  if (!api.regFor("bass", { id: "caddo" }).local) fail("Caddo Lake has its own bass rule");
  // Protected slots: fish inside must go back, fish above are keepers (counted against the over-slot allowance)
  for (const [n, spot, want] of [[16, "caddo", false], [14, "caddo", false], [18, "caddo", false], [12, "caddo", true], [20, "caddo", true], [17, "povertypoint", false], [21, "povertypoint", true]])
    if (keep("bass", n, { id: spot }) !== want) fail(`bass at ${n} in at ${spot} should be ${want ? "a keeper" : "released (protected slot)"}`);
  // Spotted bass follow the lake rules too
  if (keep("spotbass", 11, { id: "atch" }) !== false) fail("spotted bass under 12 in must be released in the Atchafalaya Basin (from Aug. 1, 2026)");
  if (keep("spotbass", 16, { id: "povertypoint" }) !== false) fail("spotted bass in Poverty Point's slot should be released");
  if (keep("spotbass", 11, { id: "toledo" }) !== true) fail("spotted bass have no size limit at Toledo Bend");
  // A lake's own note replaces the statewide one
  for (const l of ["caddo", "toledo"]) if (/12 in/.test(api.regFor("catfish", { id: l }).note)) fail(`the statewide catfish minimums must not show at ${l}`);
  for (const [k, R] of Object.entries(api.REGS)) for (const [l, x] of Object.entries(R.spots || {}))
    if ((x.min || x.max || x.slot) && !(x.len || R.len)) fail(`REGS.${k}.spots.${l}: say how it's measured`);
  const age = (Date.now() - Date.parse(api.REGS_CHECKED)) / 864e5;
  if (age > 300) console.warn(`Warning: the size and bag limits (REGS in scoring.js) were last checked ${Math.round(age)} days ago. Check LDWF's current regulations.`);
}

// ---- Speckled trout's day-level weather (v110) ----
{
  const api = loadScoring(["SP", "scoreC", "wxDayInfo", "TROUT_ADJ"], { globals: { setTimeout: () => 0, clearTimeout() {} } });
  // ten days of daily means: [date, wind mph, sea-level pressure hPa]
  const days = [["2027-03-01", 10, 1015], ["2027-03-02", 12.5, 1014], ["2027-03-03", 11, 1013.5], ["2027-03-04", 9, 1012],
    ["2027-03-05", 13.5, 1010.2], ["2027-03-06", null, 1011], ["2027-03-07", 14, 1016], ["2027-03-08", 6.4, 1019.1]];
  const W = api.wxDayInfo({ wxdays: days }, at("2027-03-08"));
  // whole mph, halves to the even number (as the tested history did); the week's mean of what it has (6 of 7 days)
  const wk = [10, 12, 11, 9, 14, 14].reduce((a, b) => a + b, 0) / 6;
  if (!W || W.wday !== 6 || Math.abs(W.wanom7 - (6 - wk)) > 1e-9) fail(`trout's day wind or its change on the week is wrong: ${JSON.stringify(W)}`);
  if (Math.abs(W.presd1 - (1019.1 - 1016)) > 1e-9) fail("trout's pressure change since yesterday is wrong");
  const W2 = api.wxDayInfo({ wxdays: days }, at("2027-03-04"));
  if (W2.wanom7 !== null) fail("the week's wind needs at least 4 earlier days");
  if (api.wxDayInfo({ wxdays: days }, at("2027-03-20")) !== null) fail("a day missing from the summary gives no day readings");
  // 6 pm Mar 8 UTC is still Mar 8 in Louisiana; 3 am Mar 9 UTC is 9 pm Mar 8 there
  if (api.wxDayInfo({ wxdays: days }, Date.parse("2027-03-09T03:00:00Z")).wday !== 6) fail("day readings must follow Louisiana's calendar day");
  // The trout score: calm, settled days beat a blustery one; never over 100; lethal water still cuts it
  const c = { zone: "inshore", spot: "cocodrie", temp: 68, sal: 18, clar: "Stained", trange: .6, dtemp: .5, mon: 4, tide: "Incoming" };
  const good = api.scoreC("trout", { ...c, wday: 6, wanom7: -2, presd1: 2 }, { estimated: ["clar"] }, at("2027-04-10"));
  const bad_ = api.scoreC("trout", { ...c, wday: 16, wanom7: 6, presd1: -4 }, { estimated: ["clar"] }, at("2027-04-10"));
  if (!(good.total > bad_.total + 10)) fail(`a calm, settled day should score well above a windy, falling one for trout (${good.total} vs ${bad_.total})`);
  if (good.total > 100) fail("trout's score must stay at or under 100");
  if (good.rows.filter(R => R.k === "temp").length !== 1) fail("trout shows its water temperature once (the limit-only grade is hidden)");
  if (!["wday", "wanom7", "presd1"].every(k => good.rows.some(R => R.k === k))) fail("trout's rows should list the day's wind, its change on the week and the pressure change");
  const cold = api.scoreC("trout", { ...c, temp: 40, wday: 6, wanom7: -2, presd1: 2 }, { estimated: ["clar"] }, at("2027-01-10"));
  if (!cold.limit) fail("lethal cold water must still cut the trout score");
  // the monthly level comes from the spot's own row, or the nearest one in its basin
  if (!api.TROUT_ADJ.cocodrie || api.TROUT_ADJ.cocodrie.length !== 12) fail("trout's monthly levels need a row of 12 months per history spot");
  // other fish don't use trout's week-on-week wind or pressure change
  if (api.SP.redfish.factors.some(F => ["wanom7", "presd1"].includes(F.k))) fail("only trout uses the week-on-week wind and the pressure change");
}

// ---- Redfish's day-level settings ----
{
  const api = loadScoring(["SP", "scoreC", "wxDayInfo", "salDayInfo", "REDFISH_ADJ"], { globals: { setTimeout: () => 0, clearTimeout() {} } });
  // the strongest wind two days back, from the 4th column of the daily summary; older summaries have none
  const days = [["2027-03-06", 9, 1015, 14.2], ["2027-03-07", 11, 1014, 21.5], ["2027-03-08", 8, 1016, 12.0]];
  if (api.wxDayInfo({ wxdays: days }, at("2027-03-08")).wmax2 !== 14.2) fail("redfish's strongest wind two days ago is wrong");
  if (api.wxDayInfo({ wxdays: days.map(d => d.slice(0, 3)) }, at("2027-03-08")).wmax2 !== null) fail("a summary without the highest wind gives no reading");
  // salinity against the 7 days before (at least 4 of them); a later day carries the latest day forward
  const sal = [["2027-03-01", 20], ["2027-03-02", 19], ["2027-03-03", null], ["2027-03-04", 18], ["2027-03-05", 18.5],
    ["2027-03-06", 17], ["2027-03-07", 16], ["2027-03-08", 14]];
  const wk = [16, 17, 18.5, 18, 19, 20].reduce((a, b) => a + b, 0) / 6;
  if (Math.abs(api.salDayInfo({ saldays: sal }, at("2027-03-08")) - (14 - wk)) > 1e-9) fail("redfish's salinity against the past week is wrong");
  if (api.salDayInfo({ saldays: sal }, at("2027-03-04")) !== null) fail("the week's salinity needs at least 4 earlier days");
  const wk2 = [14, 16, 17, 18.5, 18, null, 19].filter(v => v != null).reduce((a, b) => a + b, 0) / 6;
  if (Math.abs(api.salDayInfo({ saldays: sal }, at("2027-03-09")) - (14 - wk2)) > 1e-9) fail("a forecast day should carry the latest salinity forward");
  if (api.salDayInfo({ saldays: sal }, at("2027-02-20")) !== null) fail("a day before the summary gives no salinity reading");
  // The redfish score: falling salinity after a blow, on a light-wind day, beats steady salinity on a windy one
  const c = { zone: "inshore", spot: "lafitte", temp: 80, sal: 12, clar: "Stained", trange: .8, dtemp: .5, mon: 9, tide: "Outgoing" };
  const good = api.scoreC("redfish", { ...c, wday: 5, salanom7: -3, wmax2: 17 }, { estimated: ["clar"] }, at("2027-09-10"));
  const bad_ = api.scoreC("redfish", { ...c, wday: 14, salanom7: 1, wmax2: 6 }, { estimated: ["clar"] }, at("2027-09-10"));
  if (!(good.total > bad_.total + 10)) fail(`redfish should score falling salinity after a blow on a light-wind day well above a windy, steady one (${good.total} vs ${bad_.total})`);
  if (good.total > 100) fail("redfish's score must stay at or under 100");
  if (good.rows.filter(R => R.k === "temp").length !== 1) fail("redfish shows its water temperature once (the limit-only grade is hidden)");
  if (!["wday", "salanom7", "wmax2"].every(k => good.rows.some(R => R.k === k))) fail("redfish's rows should list the day's wind, salinity against the week and the wind two days ago");
  if (good.rows.some(R => R.k === "clar" || R.k === "fphase")) fail("redfish no longer scores clarity or the front timing");
  const cold = api.scoreC("redfish", { ...c, temp: 38, mon: 1, wday: 5, salanom7: -3, wmax2: 17 }, { estimated: ["clar"] }, at("2027-01-10"));
  if (!cold.limit) fail("lethal cold water must still cut the redfish score");
  const nos = api.scoreC("redfish", c, { estimated: ["clar"] }, at("2027-09-10"));
  if (nos.gate || !(nos.total > 0)) fail("redfish must still score without the day readings (a spot with no salinity gauge)");
  if (!api.REDFISH_ADJ.lafitte || api.REDFISH_ADJ.lafitte.length !== 12) fail("redfish's monthly levels need a row of 12 months per history spot");
}

// ---- Freshwater fish and bull reds stay where they live ----
{
  const api = load(), d = at("2026-12-23");
  const c = { zone: "inshore", temp: 60, wind: 8, clar: "Stained", tide: "Outgoing", trange: 2, mon: 12, area: "barataria" };
  // no salinity reading at the jetties: the spot's usual salinity gates freshwater fish
  for (const k of ["crappie", "bass", "catfish"]) if (!api.scoreC(k, { ...c, spot: "swpass", salTyp: 20 }, {}, d).gate) fail(`${k} must not be scored at Southwest Pass with no salinity reading`);
  if (api.scoreC("crappie", { ...c, spot: "verret" }, {}, d).gate) fail("crappie must still be scored where salinity is unknown and no usual value is set");
  if (!api.scoreC("bullred", { ...c, spot: "borgne", sal: 10 }, {}, d).gate) fail("bull reds must not be scored in Lake Borgne");
  if (api.scoreC("bullred", { ...c, spot: "barat", sal: 25 }, {}, d).gate) fail("bull reds must be scored at Grand Isle");
}

// ---- Cold-snap mode (v128): after a hard freeze, deep spots up and shallow spots down for trout and redfish ----
{
  const api = loadScoring(["SP", "scoreC", "wxDayInfo", "addCtx", "SPOT_DEEP_FT", "COLD_SNAP"], { globals: { setTimeout: () => 0, clearTimeout() {} } });
  // the 5th column of the daily summary is the day's lowest air temperature
  const days = [["2027-01-14", 8, 1020, 14, 41], ["2027-01-15", 15, 1030, 24, 26.5], ["2027-01-16", 9, 1031, 15, 30],
    ["2027-01-17", 6, 1027, 11, 38], ["2027-01-18", 7, 1024, 12, 44], ["2027-01-19", 8, 1021, 13, 50], ["2027-01-20", 9, 1019, 14, 52],
    ["2027-01-21", 9, 1018, 14, 55]];
  const F = d => (api.wxDayInfo({ wxdays: days }, at(d)) || {}).freeze;
  if (F("2027-01-14") !== null) fail("no freeze before the hard freeze");
  if (F("2027-01-15") !== 0 || F("2027-01-16") !== 1 || F("2027-01-20") !== 5) fail("days since the hard freeze are wrong");
  if (F("2027-01-21") !== null) fail("cold-snap mode lasts the freeze day and the 5 days after it");
  if (api.wxDayInfo({ wxdays: days.map(r => r.slice(0, 4)) }, at("2027-01-16")).freeze !== null) fail("a summary without the day's low gives no freeze");
  if (api.wxDayInfo({ wxdays: [["2027-01-15", 15, 1030, 24, 28]] }, at("2027-01-15")).freeze !== 0) fail("a low of exactly 28 F counts as a hard freeze");
  // the score: x1.10 where the water is deep within 2 km, x0.85 where it isn't, nothing for other fish or without a freeze
  const c = { zone: "inshore", spot: "lafitte", temp: 50, sal: 12, clar: "Stained", trange: .8, dtemp: -1, mon: 1, tide: "Outgoing", wday: 9, wanom7: 0, presd1: 1, wmax2: 15, salanom7: 0 };
  const d = at("2027-01-16"), q = { estimated: ["clar"] };
  for (const k of ["trout", "redfish"]) {
    const base = api.scoreC(k, c, q, d), deep = api.scoreC(k, { ...c, freeze: 1, deep: 40 }, q, d), shal = api.scoreC(k, { ...c, freeze: 1, deep: 6 }, q, d);
    if (base.snap || !deep.snap || !shal.snap) fail(`${k}: cold-snap mode should show only after a freeze`);
    if (Math.abs(deep.total - Math.min(100, Math.round(base.total * 1.1))) > 1 || Math.abs(shal.total - Math.round(base.total * .85)) > 1)
      fail(`${k}: cold-snap mode should be x1.10 deep, x0.85 shallow (${base.total}, ${deep.total}, ${shal.total})`);
    if (!/deep holes/.test(shal.reason) || !/40 ft/.test(deep.reason)) fail(`${k}: the reason line should say why (${shal.reason} | ${deep.reason})`);
    if (api.scoreC(k, { ...c, freeze: 1, deep: null }, q, d).snap) fail(`${k}: a spot with no depth gets no cold-snap change`);
    if (api.scoreC(k, { ...c, freeze: 0, deep: 40, temp: 72, mon: 10 }, q, at("2027-10-16")).total > 100) fail(`${k}: scores stay capped at 100`);
  }
  for (const k of ["flounder", "drum", "sheepshead", "whitetrout"])
    if (api.scoreC(k, { ...c, freeze: 1, deep: 6 }, q, d).total !== api.scoreC(k, c, q, d).total) fail(`${k} has no cold-snap mode`);
  // the depth table: coastal spots from the depth layer; deep passes and channels, shallow open bays
  // The Mississippi River next to Myrtle Grove and Pointe a la Hache doesn't count: across the levee, fresh and cold
  for (const [id, deep] of [["barat", true], ["calc", false], ["lafitte", true], ["timbalier", false], ["myrtlegrove", false], ["palh", false], ["empire", true], ["venice", true]])
    if ((api.SPOT_DEEP_FT[id] >= api.COLD_SNAP.deep) !== deep) fail(`${id} should be ${deep ? "deep" : "shallow"} in SPOT_DEEP_FT`);
  const cc = api.addCtx({ zone: "inshore", mon: 1 }, { id: "barat", zone: "inshore", wxdays: days }, d);
  if (cc.freeze !== 1 || cc.deep !== 140) fail(`the page's conditions should carry the freeze and the spot's depth (${cc.freeze}, ${cc.deep})`);
  if (api.addCtx({ zone: "inshore", mon: 1 }, { id: "mine1", base: "barat", user: true, zone: "inshore", wxdays: days }, d).deep !== null) fail("your own pins get no spot depth");
}

console.log(bad ? `${bad} problem(s)` : "scoring rules OK");
process.exit(bad ? 1 : 0);
