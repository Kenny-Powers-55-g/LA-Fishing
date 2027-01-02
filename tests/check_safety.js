// Checks the boat-safety rules on the page: dense fog turns "go" into "caution" (never "no-go" on its own), a
// Dense Fog Advisory does the same, and spots that are no-go for the person's boat are never put forward as the
// best spot (bestCandidates, bestFor). Run with: node tests/check_safety.js
const load = require("../scripts/scoring");
let bad = 0;
const fail = m => { bad++; console.error("FAIL: " + m); };
const storage = new Map([["boat", "small"]]);
const api = load(["boatNow", "stormWarn", "suddenUntil", "fogLevel", "seaLevel", "nogoNow", "bestCandidates", "bestFor", "setFC", "setDATA", "SP", "radarDbz", "radarParse", "radarPick","radarFine","RADAR_BAND","windNext","windBlend","tropReach", "radarGrid", "radarXY", "radarNearest", "radarStep", "radarSay", "confLabel", "waterAccess", "goNoGo", "fcHours", "windLevel", "windIdx", "windRef", "windDayI", "windNowI", "ctKeyStart"], { storage });

// fogLevel: only a quarter mile or less counts, and it caps at caution
if (api.fogLevel(2, 0.2) !== 1) fail("dense fog should make go into caution");
if (api.fogLevel(2, 0.6) !== 2) fail("0.6 mi of haze shouldn't change go");
if (api.fogLevel(0, 0.1) !== 0) fail("fog must not lift no-go");
if (api.fogLevel(null, 0.1) !== null) fail("no wind data stays unknown");

// boatNow with a forecast whose current hour is calm but foggy
const now = Date.now(), start = new Date(now - 30 * 60e3).toISOString();
const calm = n => Array(n).fill(5);
const fc = fog => ({ start, wind: calm(10), gust: calm(10), wdir: calm(10), wave: Array(10).fill(0.5), temp: calm(10), ...(fog ? { fog } : {}) });
const spot = { id: "a", name: "A", lat: 29.3, lon: -90, zone: "inshore", conditions: { wind: 5, wave: 0.5 }, alerts: [] };
api.setFC({ spots: { a: fc([0.12, 0.12, null, null, null, null, null, null, null, null]) } });
let B = api.boatNow(spot, { ...spot.conditions, alerts: "" });
if (!B || B.lv !== 1 || !/dense fog/.test(B.why)) fail(`calm but dense fog should be caution, got ${JSON.stringify(B)}`);
api.setFC({ spots: { a: fc(null) } });
B = api.boatNow(spot, { ...spot.conditions, alerts: "" });
if (!B || B.lv !== 2) fail(`calm and clear should be go, got ${JSON.stringify(B)}`);
B = api.boatNow(spot, { ...spot.conditions, alerts: "Dense Fog Advisory" });
if (!B || B.lv !== 1 || !/fog/.test(B.why)) fail(`a Dense Fog Advisory should be caution, got ${JSON.stringify(B)}`);

// Every sudden or severe warning is no-go, however calm the forecast is; warnings that couldn't be looked up are
// never "Go" (null = unknown, [] = none)
for (const ev of ["Special Marine Warning", "Tornado Warning", "Severe Thunderstorm Warning", "Gale Warning", "Hazardous Seas Warning"]) {
  const s = { ...spot, alerts: [{ event: ev }] }, r = api.boatNow(s, { ...spot.conditions, alerts: ev });
  if (!r || r.lv !== 0) fail(`${ev} should be no-go, got ${JSON.stringify(r)}`);
  const g = api.goNoGo({ ...s, zone: "offshore" }, { ...spot.conditions, alerts: ev });
  if (!g || g.lvl !== "nogo") fail(`${ev} should be no-go offshore with no forecast, got ${JSON.stringify(g)}`);
}
// A hurricane or tropical storm warning on the coast is no-go for every spot by it, even when the spot's own alert is missing
{ const gen = new Date(now).toISOString(), coast = [[29.2, -91.5], [29.05, -90.8], [29.3, -89.9]];
  const T = (warn, level = "warning", rank = 6) => api.setDATA({ generated: gen, spots: [], tropical: { generated: gen, level, rank, warn } });
  const say = s => api.boatNow(s, { ...s.conditions, alerts: "" });
  T([["H", coast]]);
  let r = say(spot); if (!r || r.lv !== 0 || r.why !== "hurricane warning") fail(`hurricane warning with no spot alert should be no-go, got ${JSON.stringify(r)}`);
  if (!(api.suddenUntil(spot) > now + 30 * 36e5)) fail("best windows should be no-go while the warning is up");
  const north = { ...spot, lat: 32.5, lon: -92 }; r = say(north); if (!r || r.lv !== 2) fail(`north Louisiana isn't under a coast warning, got ${JSON.stringify(r)}`);
  r = say({ ...spot, lat: 29.8, lon: -93.3 }); if (!r || r.lv !== 2) fail(`Calcasieu is 100 miles from this warning, got ${JSON.stringify(r)}`);
  T([["T", coast]]); r = say(spot); if (!r || r.lv !== 0 || r.why !== "tropical storm warning") fail(`tropical storm warning, got ${JSON.stringify(r)}`);
  T([], "cone", 4); r = say(spot); if (!r || r.lv !== 2) fail(`in the cone with no warning stays on the forecast inshore, got ${JSON.stringify(r)}`);
  T(null, "cone", 4); r = say(spot); if (!r || r.lv !== 1 || !/storm warnings/.test(r.why)) fail(`storm warnings that couldn't be read are caution, got ${JSON.stringify(r)}`);
  api.setDATA({ generated: gen, spots: [], tropical: { generated: gen, level: "warning", rank: 6, warn: [["H", coast]], warn_unsure: true } });   // two storms, one not read
  r = say({ ...spot, lat: 29.8, lon: -93.3 }); if (!r || r.lv !== 1 || !/storm warnings/.test(r.why)) fail(`another storm's warnings didn't load: caution away from the known ones, got ${JSON.stringify(r)}`);
  r = say(spot); if (!r || r.lv !== 0) fail(`the warning that did load still counts, got ${JSON.stringify(r)}`);
  T(undefined); r = say(spot); if (!r || r.lv !== 0) fail(`warning level with no list is no-go on the coast, got ${JSON.stringify(r)}`);
  api.setDATA(null); }
for (const unknown of [null, undefined]) {
  B = api.boatNow({ ...spot, alerts: unknown }, { ...spot.conditions, alerts: "" });
  if (!B || B.lv !== 1 || !/couldn't check/.test(B.why)) fail(`unknown warnings should be caution and say so, got ${JSON.stringify(B)}`);
  const g = api.goNoGo({ ...spot, zone: "offshore", alerts: unknown }, spot.conditions);
  if (!g || g.lvl !== "caution") fail(`unknown warnings offshore should be caution, got ${JSON.stringify(g)}`);
}
// The hours before a sudden warning ends are no-go for the best time to fish too, and the later ones aren't
{
  const long = { start, ...Object.fromEntries(["wind", "gust", "wdir", "temp"].map(k => [k, calm(10)])), wave: Array(10).fill(0.5) };
  const end = now + 3 * 36e5, s = { ...spot, alerts: [{ event: "Special Marine Warning", ends: new Date(end).toISOString() }] };
  const hrs = api.fcHours(s, "redfish", long, now - 36e5, now + 9 * 36e5);
  if (!hrs.length || hrs.some(h => (h.ts < end) !== (h.lv === 0))) fail(`hours before a warning ends should be no-go, got ${JSON.stringify(hrs.map(h => [h.ts < end, h.lv]))}`);
}

// No-go spots aren't the best spot: a rough 95 loses to a calm 70
const rough = { ...spot, id: "r", name: "Rough", conditions: { wind: 40, wave: 6 } };
api.setFC({ spots: {} });
if (!api.nogoNow(rough)) fail("40 mph wind should be no-go for a small boat");
if (api.nogoNow(spot)) fail("5 mph wind shouldn't be no-go");
storage.set("boat", "none");
if (api.nogoNow(rough)) fail("fishing from the bank has no boat verdict");
storage.set("boat", "small");

// Readings more than 6 hours old (the hourly update stopped): the boat verdict never says Go, and the card says
// "Old data" instead of "Solid data". Run after the page's own first load has finished (it fails: no network here),
// so that load doesn't go on to draw the page with this test's data.
setTimeout(() => {
  // The wind layer's pin colours: now they match boatNow (warnings included); a later hour they match the hourly view
  {
    const sea = k => ({ ...Object.fromEntries(["temp", "wdir"].map(x => [x, calm(10)])), start, wind: [5, 5, 16, 25, 5, 5, 5, 5, 5, 5], gust: [5, 5, 16, 25, 21, 5, 5, 5, 5, 5],
      wave: [.5, .5, .5, .5, .5, null, .5, .5, .5, .5], fog: [null, null, null, null, null, null, 0.1, null, null, null] });
    const f = sea(), s = { ...spot, alerts: [] };
    api.setDATA({ generated: new Date(now).toISOString(), spots: [s] });
    api.setFC({ spots: { a: f } });
    const ni = api.windNowI(api.windRef()), t0 = Date.parse(start);
    if (api.windIdx() !== ni) fail("the wind layer should start at now");
    if (api.windLevel(s, ni).lv !== api.boatNow(s, { ...s.conditions, alerts: "" }).lv) fail("wind pin now should match boatNow");
    const w = { ...s, alerts: [{ event: "Small Craft Advisory" }] }, W = api.windLevel(w, ni);
    if (W.lv !== 1 || W.why !== "small craft advisory") fail(`an advisory should colour the pin and say why, got ${JSON.stringify(W)}`);
    const hrs = api.fcHours(s, "redfish", f, t0, t0 + 9 * 36e5);
    for (let i = ni + 1; i < 10; i++) if (api.windLevel(s, i).lv !== hrs[i].lv) fail(`hour ${i}: pin ${api.windLevel(s, i).lv}, hourly view ${hrs[i].lv}`);
    if ([2, 3, 4, 5, 6].map(i => api.windLevel(s, i).lv).join() !== "1,0,1,,1") fail("caution, no-go, gusts, unknown waves and fog pins");
    storage.set("boat", "none");
    if (api.windLevel(s, 3).lv !== null) fail("no boat verdict on the wind pins without a boat");
    storage.set("boat", "small");
    const day = "2030-01-05", r = { t0: api.ctKeyStart(day), n: 48 };
    api.setFC(null);
    if (api.windDayI(r, "now") !== -1 || api.windDayI(r, day) !== 12) fail("a picked day with no best window should open at noon");
    api.setFC({ spots: { a: { ...f, start: new Date(now - 20 * 36e5).toISOString() } } });
    if (api.windRef() !== null) fail("a forecast that has run out shouldn't be drawn as now");
  }
  const gen = h => new Date(Date.now() - h * 36e5).toISOString();
  api.setFC({ spots: { a: fc(null) } });
  api.setDATA({ generated: gen(30), spots: [spot] });
  const S = api.boatNow(spot, { ...spot.conditions, alerts: "" });
  if (!S || S.lv !== 1 || !/30 hr old/.test(S.why) || !S.old) fail(`calm but 30-hour-old readings should be caution with the age, got ${JSON.stringify(S)}`);
  if (api.confLabel(0.9) !== "Old data") fail(`30-hour-old readings should be "Old data", got ${api.confLabel(0.9)}`);
  const R = api.boatNow(rough, { ...rough.conditions, alerts: "" });
  if (!R || R.lv !== 0) fail(`old readings must not lift a no-go, got ${JSON.stringify(R)}`);
  for (const [h, lv] of [[3.1, 1], [5.5, 1], [2, 2]]) {
    api.setDATA({ generated: gen(h), spots: [spot] });
    const o = api.boatNow(spot, { ...spot.conditions, alerts: "" });
    if (!o || o.lv !== lv || !/ago|old/.test(o.why)) fail(`${h}-hour-old readings in calm wind should be level ${lv} and show their age, got ${JSON.stringify(o)}`);
  }
  api.setDATA({ generated: gen(1), spots: [spot] });
  const F = api.boatNow(spot, { ...spot.conditions, alerts: "" });
  if (!F || F.lv !== 2) fail(`1-hour-old readings and calm wind should be go, got ${JSON.stringify(F)}`);
  if (api.confLabel(0.9) !== "Solid data") fail(`fresh readings should be "Solid data", got ${api.confLabel(0.9)}`);
  // A strong north-wind front: "coming" before it arrives, "passed" in the 6 hours after
  const fr = h => ({ ...spot, id: "fr", conditions: {}, fronts: [{ t: new Date(Date.now() + h * 36e5).toISOString(), nwind: 22 }] });
  const W1 = api.waterAccess(fr(8)), W2 = api.waterAccess(fr(-2));
  if (!W1 || W1.label !== "Front coming") fail(`a front in 8 hours should be "Front coming", got ${JSON.stringify(W1)}`);
  if (!W2 || W2.label !== "Front passed" || !/passed/.test(W2.txt)) fail(`a front 2 hours ago should be "Front passed", got ${JSON.stringify(W2)}`);
  api.setDATA({ generated: gen(1), spots: [spot] });

// Radar near a spot: the NWS service gives a pixel's colour ("R, G, B, A"), not its dBZ. These pairs are NWS
// colours and the raw NOAA MRMS dBZ at the same place and 2-minute frame (Dec 24 2026). The old code read the red
// number as dBZ, so light green rain (41, 214, 77) showed as a 41 dBZ storm and bright red (255, 0, 0) as nothing.
const RADAR_PAIRS = [["207,209,180",-9.5],["183,188,180",-6],["148,155,181",0],["104,122,169",4.5],["67,94,159",10],
  ["86,149,193",13.5],["88,194,185",17],["83,210,167",19.5],["68,214,134",21],["41,214,77",23],["13,191,19",26.5],
  ["11,144,16",29.5],["10,107,11",33],["9,98,10",34.5],["107,147,5",37],["230,213,1",39.5],["255,206,0",42],
  ["255,159,0",45.5],["255,89,0",47.5],["255,18,0",49.5],["255,0,0",50],["239,0,0",51],["216,0,0",52.5],["185,0,0",54.5]];
for (const [px, d] of RADAR_PAIRS) {
  const got = api.radarDbz(px + ", 255");
  if (got == null || Math.abs(got - d) > 0.5) fail(`radar colour ${px} should be about ${d} dBZ, got ${got}`);
}
if (api.radarDbz("41, 214, 77, 255") >= 40) fail("light green rain must not read as a storm");
if (!(api.radarDbz("255, 0, 0, 255") >= 50)) fail("bright red must read as a thunderstorm");
for (const px of ["130, 0, 0, 255", "255, 0, 255, 255", "160, 60, 200, 255", "255, 255, 255, 255"])
  if (!(api.radarDbz(px) >= 55)) fail(`${px} is past the top of the red scale and must read as a thunderstorm`);
for (const px of ["NoData", "", null, "0, 0, 0, 0", "146, 139, 101, 255"])
  if (api.radarDbz(px) != null) fail(`${JSON.stringify(px)} is no rain reading, got ${api.radarDbz(px)}`);

// The radar's picture times, and the last hour's steps (a gap in NOAA's pictures is skipped, not filled)
{
  const end = Date.UTC(2027, 0, 1, 17, 16, 12), all = Array.from({ length: 60 }, (_, k) => end - k * 2 * 60e3).reverse();
  const xml = `<Dimension name="time" default="x" units="ISO8601" nearestValue="1">${all.map(t => new Date(t).toISOString()).join(",")}</Dimension>`;
  const ts = api.radarParse(xml), pick = api.radarPick(ts);
  if (ts.length !== 60 || ts[59] !== end) fail("radar picture times not read");
  if (pick.length !== 7 || pick[6] !== end || pick[0] !== end - 60 * 60e3) fail("the radar loop should be 7 pictures over the last hour");
  if (api.radarPick(ts.filter(t => t > end - 15 * 60e3)).length !== 2) fail("missing radar pictures must be left out of the loop");
  let threw = false; try { api.radarParse("<html>down</html>"); } catch (e) { threw = true; }
  if (!threw) fail("a radar answer without times is a failure, not an empty radar");
}
// How far the nearest storm is, and which way; a lone cell is an echo, not a storm
{
  const la = 29.3, lo = -90, [x, y] = api.radarXY(la, lo), g = api.radarGrid(x, y, 9e4, 9e4, 1113), d = new Uint8Array(g.w * g.h);
  const put = (la2, lo2, v, n) => { const [a, b] = api.radarXY(la2, lo2), i = Math.floor((g.y1 - b) / 1113) * g.w + Math.floor((a - g.x0) / 1113); for (let k = 0; k < n; k++) d[i + k] = v; };
  put(29.35, -90, 55, 1);
  if (api.radarNearest(g, d, la, lo, 40)) fail("one lone radar cell must not count as a storm");
  put(29.3 + 20 / 69, -90, 45, 2);
  const n = api.radarNearest(g, d, la, lo, 40);
  if (!n || Math.abs(n.mi - 20) > 1 || n.dir !== "north") fail(`storm 20 miles north read as ${JSON.stringify(n)}`);
  put(29.3, -90 - 12 / 60.3, 45, 2);
  const w = api.radarNearest(g, d, la, lo, 40);
  if (!w || Math.abs(w.mi - 12) > 1.5 || w.dir !== "west") fail(`storm 12 miles west read as ${JSON.stringify(w)}`);
}
if (api.radarStep(19) || api.radarStep(40)[2] !== "Heavy" || api.radarStep(54)[2] !== "Storm" || api.radarStep(60)[2] !== "Danger") fail("radar colour steps are off");
// What the spot page says: danger first, old or missing radar never reads as "no rain"
{
  const t = Date.UTC(2027, 0, 1, 18), say = (o, min = 4) => api.radarSay({ t, storm: null, heavy: null, rain: null, was: undefined, ...o }, t + min * 60e3), at = mi => ({ mi, dir: "south" });
  const has = (got, re, what) => { if (!re.test(got)) fail(`${what}: ${got}`); };
  has(say({}), /^No rain on radar within 10 miles/, "clear radar");
  has(say({ storm: at(4), heavy: at(3), rain: at(1) }), /nogo.*get off the water/, "storm close by");
  has(say({ heavy: at(8), rain: at(1) }), /caution.*Watch for lightning/, "heavy rain close by");
  has(say({ heavy: at(22), was: at(31) }), /caution.*22 miles south, closer than 30 minutes ago \(31 miles\)/, "storm coming closer");
  has(say({ heavy: at(30), was: at(22) }), /No rain.*farther than 30 minutes ago/, "storm moving off");
  if (/ago/.test(say({ heavy: at(22) }))) fail("no earlier picture, no claim about which way the storm moves");
  for (const g of [say({}, 30), api.radarSay(null)]) if (/No rain/.test(g)) fail("old or missing radar must not read as no rain: " + g);
}

// Radar drawn finer than its cells: no strength is ever drawn smaller than its cells, and dry cells stay dry away from rain
{
  const w = 12, h = 12, n = 6, d = new Uint8Array(w * h), ink = Uint32Array.from([0, 1, 2, 3, 4, 5]), area = (o, k) => o.reduce((a, v) => a + (v >= k), 0) / n / n;
  d[5 * w + 5] = 52;                                                  // one storm cell alone
  let o = api.radarFine({ w, h }, d, n, ink);
  if (area(o, 4) < 1) fail("a lone storm cell shrank when smoothed: " + area(o, 4));
  if (o[0] || o[o.length - 1] || o[(5 * n + 3) * w * n + 9 * n]) fail("smoothing must not put rain in dry cells");
  for (let y = 2; y < 9; y++) for (let x = 2; x < 9 - (y % 3); x++) d[y * w + x] = x > 3 && y > 3 ? 56 : 42;
  o = api.radarFine({ w, h }, d, n, ink);
  for (const k of [3, 5]) { const cells = d.reduce((a, v) => a + (api.RADAR_BAND[v] >= k), 0); if (area(o, k) < cells) fail(`step ${k} drawn smaller than its ${cells} cells: ${area(o, k)}`); }
  for (let i = 0; i < d.length; i++) if (d[i] >= 50 && o[((i / w | 0) * n + 3) * w * n + (i % w) * n + 3] < api.RADAR_BAND[d[i]]) fail("the middle of a storm cell must keep its color");
  const end = Date.UTC(2027, 0, 1, 18), ts = Array.from({ length: 60 }, (_, i) => end - (59 - i) * 120e3);
  if (api.radarPick(ts, 5).length !== 13) fail("the fast loop should be 13 pictures: " + api.radarPick(ts, 5).length);
}
// Wind layer: what changes next (worse counts at once, better only if it lasts), and arrows only near a forecast
{
  const d = [140, 140, 140, 140, 350, 140, 340, 345, 350, 0], w = d.map(() => 12);
  const a = api.windNext(d, w, [2, 2, 1, 2, 2, 2, 2, 2, 2, 2], 0), b = api.windNext(d, w, [0, 2, 0, 0, 1, 1, 1, 1, 1, 1], 0);
  if (a.turn !== 6 || a.lv !== 2) fail("wind shift or first rougher hour missed: " + JSON.stringify(a));
  if (b.lv !== 4) fail("one better hour isn't the wind easing: " + b.lv);
  if (api.windNext(d, w, [2, null, null], 0).lv !== null) fail("an unknown hour is not a change for the better or worse");
  const pts = [[29, -90, 10, 350], [29.3, -90, 20, 10]], m = api.windBlend(pts, 29.15, -90);
  if (!m || m.w < 10 || m.w > 20 || Math.min(m.d, 360 - m.d) > 3) fail("blended wind is off: " + JSON.stringify(m));
  if (api.windBlend(pts, 28, -90)) fail("no arrow 69 miles from any forecast");
  if (api.windBlend([[29, -90, 10, 0], [29.1, -90, 10, 180]], 29.05, -90)) fail("forecasts that disagree must not blend into an arrow");
}
// Hurricane wind reach: NHC's four distances, in the right quarters, moving with the storm
{
  const s = { points: [[25, -86, 0], [27, -88, 12]], winds: [[0, [120, 60, 60, 60], null], [12, [120, 60, 60, 60], [30, 30, 30, 30]]] };
  const r = api.tropReach(s, 1), top = Math.max(...r[0].map(p => p[0])), low = Math.min(...r[0].map(p => p[0]));
  if (Math.abs(top - 27) > .01 || Math.abs(low - 24) > .01) fail(`wind reach of 120 and 60 nautical miles drawn wrong: ${top} ${low}`);
  if (Math.abs(Math.max(...r[r.length - 1].map(p => p[0])) - 29) > .01 || api.tropReach(s, 2).length !== 1) fail("the last forecast's wind reach is missing");
  if (api.tropReach({ points: [[25, -86, 0]] }, 1).length) fail("a storm file without wind reach must still draw");
}

if (bad) { console.error(`${bad} safety check(s) failed`); process.exit(1); }
console.log("safety checks passed");
}, 50);
