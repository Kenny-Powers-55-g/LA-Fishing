// Checks the tide right now (tideNowAt in app.js), which "depth right now" adds to the depth below average low tide:
// one station, the nearest (to the station itself) within 12 miles, 40 in deep water; its hourly curve or, for a
// subordinate station, the cosine between its highs and lows; the measured difference from the tide table (its
// own, or borrowed within 20 miles; full weight to 3 hours, a wider range to 6, then left out); the datum
// correction c; the range; the tap text and map shading built on it; the Mississippi River outline. Also checks the
// data job still asks NOAA for MLLW, the depth tiles' datum. Run with: node tests/check_tide.js
const fs = require("fs"), path = require("path");
let bad = 0;
const fail = m => { bad++; console.error("FAIL: " + m); };
const near = (a, b, tol = 0.005) => a != null && b != null && Math.abs(a - b) <= tol;

const api = require("../scripts/scoring")(["tideNowAt", "tideLevel", "tideExt", "tideNowText", "depthPilotText", "depthViewAt",
  "depthNote", "stationTide", "stationLow", "stationAnom", "inRings", "TIDE_NEAR_MI"], { globals: { setTimeout: () => 0, clearTimeout() {} } });

const H = 36e5, M = 6e4, T0 = Date.parse("2026-12-23T12:00:00Z");
const iso = t => new Date(t).toISOString();
// Stations: Grand Isle (Gulf, hourly curve, no NAVD88 so c unknown), Hackberry Bay (basin, hourly curve, c known),
// Shell Beach (c = 0.66), Bay Gardene (subordinate: highs and lows from the spot that uses it)
const ST = [
  { id: "8761724", name: "Grand Isle", lat: 29.2633, lon: -89.9567, kind: "harmonic", basin: false, c: null },
  { id: "8761819", name: "Hackberry Bay", lat: 29.4017, lon: -90.0383, kind: "harmonic", basin: true, c: 0.2 },
  { id: "8761305", name: "Shell Beach", lat: 29.8681, lon: -89.6732, kind: "harmonic", basin: false, c: 0.66 },
  { id: "8761108", name: "Bay Gardene", lat: 29.5983, lon: -89.6183, kind: "subordinate", basin: false, c: null },
];
// Hourly curves from T0 - 18 h: Grand Isle rises 0.1 ft an hour from 0 (so at T0 it's 1.8 ft); the others flat
const ramp = Array.from({ length: 72 }, (_, i) => i * 10), flat = v => Array.from({ length: 72 }, () => v);
const CV = { "8761724": { t0: iso(T0 - 18 * H), v: ramp }, "8761819": { t0: iso(T0 - 18 * H), v: flat(40) }, "8761305": { t0: iso(T0 - 18 * H), v: flat(100) } };
const lowHigh = [{ t: iso(T0 - 6 * H), v: 0, type: "L" }, { t: iso(T0 + 6 * H), v: 1, type: "H" }, { t: iso(T0 + 18 * H), v: 0.2, type: "L" }];
function data(over = {}) {
  return {
    generated: iso(T0 - 20 * M), tidestations: ST, tidecurves: CV,
    spots: [
      { id: "barat", lat: 29.27, lon: -89.95, tide_st: "8761724", tides: lowHigh, conditions: { wl_anom: 0.64 },
        quality: { sources: { wl_anom: { source: "coops:8761724", age_min: 10 } } } },
      { id: "blackbay", lat: 29.6, lon: -89.55, tide_st: "8761108", tides: lowHigh, conditions: { wl_anom: null }, quality: { sources: {} } },
      { id: "borgne", lat: 30.03, lon: -89.6, tide_st: "8761305", tides: lowHigh, conditions: { wl_anom: -0.42 },
        quality: { sources: { wl_anom: { source: "coops:8761305", age_min: 7 } } } },
    ],
    ...over,
  };
}

// ---- Curves: straight lines between hourly values; cosine between highs and lows ----
{
  const d = data(), gi = ST[0];
  if (!near(api.stationTide(gi, d, T0), 1.8) || !near(api.stationTide(gi, d, T0 + 30 * M), 1.85)) fail("hourly curve: 1.8 ft at T0, 1.85 half an hour on");
  if (api.stationTide(gi, { ...d, spots: [] }, T0 + 60 * H) !== null) fail("past the curve's end with no highs and lows: no tide");
  if (!near(api.stationTide(gi, { ...d, tidecurves: {} }, T0), 0.5)) fail("no curve: falls back to its spot's highs and lows");
  const ex = api.tideExt({ tides: lowHigh });
  if (!near(api.tideLevel(ex, T0), 0.5) || !near(api.tideLevel(ex, T0 - 3 * H), (1 - Math.cos(Math.PI / 4)) / 2)) fail("cosine between low and high");
  if (api.tideLevel(api.tideExt({ tides: [{ t: iso(T0), v: 1, type: "H" }, { t: iso(T0 + 12 * H), v: 1.1, type: "H" }] }), T0 + 6 * H) !== null)
    fail("two highs in a row (a low missing): no tide between them");
  if (!near(api.stationTide(ST[3], d, T0), 0.5)) fail("subordinate station: its spot's highs and lows (0.5 ft half way)");
  // next low from the curve when no spot has its highs and lows: a dip at hour 30 (T0 + 12 h)
  const dip = Array.from({ length: 72 }, (_, i) => 100 + Math.abs(i - 30) * 10);
  const lw = api.stationLow(ST[1], { ...d, tidecurves: { "8761819": { t0: iso(T0 - 18 * H), v: dip } } }, T0);
  if (!lw || Math.abs(lw.t - (T0 + 12 * H)) > 1 || !near(lw.v, 1)) fail(`next low from the curve: ${JSON.stringify(lw)}`);
}

// ---- The nearest station, by the station's own position, within the limits ----
{
  const d = data();
  const a = api.tideNowAt(29.27, -89.96, d, T0);
  if (!a || a.id !== "8761724" || a.name !== "Grand Isle") fail(`by Grand Isle: ${a && a.id}`);
  const b = api.tideNowAt(29.39, -90.03, d, T0);
  if (!b || b.id !== "8761819") fail(`up the bay, Hackberry Bay is nearer than Grand Isle: ${b && b.id}`);
  // a spot near the point whose station is far away doesn't decide it: the station's position does
  const c = api.tideNowAt(29.6, -89.56, d, T0);
  if (!c || c.id !== "8761108") fail(`Black Bay: Bay Gardene (the nearest station): ${c && c.id}`);
  if (api.tideNowAt(29.45, -90.4, d, T0) !== null) fail("over 12 miles from every station inshore: none");
  const deep = api.tideNowAt(29.45, -90.4, d, T0, 22);
  if (!deep || deep.id !== "8761819") fail("over 15 ft deep: up to 40 miles");
  if (api.tideNowAt(28.5, -89.95, d, T0, 22) !== null) fail("over 40 miles: none, even in deep water");
  if (api.tideNowAt(29.27, -89.96, { ...d, tidestations: undefined }, T0) !== null) fail("no station list (older data): none");
  // the nearest has no usable curve or highs and lows: the next nearest, never a blend
  const e = api.tideNowAt(29.27, -89.96, { ...d, tidecurves: { "8761819": CV["8761819"] }, spots: d.spots.filter(s => s.id !== "barat") }, T0);
  if (!e || e.id !== "8761819") fail(`Grand Isle unusable: the next station alone: ${e && e.id}`);
}

// ---- Anomaly, datum correction and range ----
{
  const d = data();
  // Grand Isle: own reading 10 + 20 min old; c unknown (0, +0.3); 0.4 mi away: 0.3 + 0.3 = 0.6 -> +/-0.5
  const a = api.tideNowAt(29.27, -89.96, d, T0);
  if (!near(a.tide, 1.8) || !near(a.anom, 0.64) || a.anomAge !== 30 || a.anomFrom !== "" || a.c !== null || !near(a.total, 2.44) || a.range !== 0.5)
    fail(`Grand Isle: ${JSON.stringify(a)}`);
  // Hackberry Bay: basin, borrows Grand Isle's reading (11 mi), c 0.2: 0.3 + 0.4 = 0.7 -> 0.5; total 0.4 + 0.64 - 0.2
  const b = api.tideNowAt(29.4, -90.04, d, T0);
  if (!b || b.anomFrom !== "Grand Isle" || !near(b.total, 0.84) || b.range !== 0.5) fail(`Hackberry Bay: ${JSON.stringify(b)}`);
  // Shell Beach: c 0.66 takes water away (its MLLW is below the tiles')
  const c = api.tideNowAt(29.87, -89.67, d, T0);
  if (!c || !near(c.total, 1 - 0.42 - 0.66)) fail(`Shell Beach: ${JSON.stringify(c)}`);
  // 4 h old reading: still used, range +0.5; 7 h: dropped, tide table only
  const old = api.tideNowAt(29.27, -89.96, data({ generated: iso(T0 - 230 * M) }), T0);
  if (!old || !near(old.anom, 0.64) || old.anomAge !== 240 || old.range !== 1) fail(`4 h old reading: ${JSON.stringify(old)}`);
  const stale = api.tideNowAt(29.27, -89.96, data({ generated: iso(T0 - 7 * H) }), T0);
  if (!stale || stale.anom !== null || stale.anomAge !== null || !near(stale.total, 1.8) || stale.range !== 1) fail(`7 h old reading: ${JSON.stringify(stale)}`);
  if (!/tide table only: wind can move this a foot or more$/.test(api.tideNowText(stale))) fail(`stale text: ${api.tideNowText(stale)}`);
  // Bay Gardene: no reading of its own; Grand Isle's is 20 miles off, Shell Beach's 19: borrows Shell Beach's
  const g = api.tideNowAt(29.6, -89.62, d, T0);
  if (!g || g.anomFrom !== "Shell Beach" || !near(g.anom, -0.42)) fail(`Bay Gardene borrows the nearest reading: ${JSON.stringify(g)}`);
  // nothing within 20 miles: no reading; far + no reading + no c: 0.3 + 0.5 + 0.4 + 0.3 = 1.5
  const lone = api.tideNowAt(29.6, -89.62, data({ spots: d.spots.filter(s => s.id === "blackbay") }), T0, 22);
  if (!lone || lone.anom !== null) fail("no reading within 20 miles: none borrowed");
  const far = api.tideNowAt(29.5, -89.7, data({ spots: d.spots.filter(s => s.id === "blackbay") }), T0);
  if (!far || far.range !== 1.5) fail(`the widest range: ${JSON.stringify(far)}`);
}

// ---- Tap text ----
{
  const d = data(), tn = api.tideNowAt(29.27, -89.96, d, T0);
  const survey = { k: "survey", n: "CPRA monitoring survey LA-0252", y: 2017 }, est = { k: "estimated", n: "NOAA BlueTopo estimate between surveys", via: "NOAA BlueTopo" };
  const plain = api.depthPilotText({ ft: 8.2, src: survey }, null);
  if (plain !== "about 8 ft at average low tide (CPRA monitoring survey LA-0252, 2017). Check your depth finder.") fail(`no station list: today's text, got ${plain}`);
  // 8.2 + 1.8 + 0.64 = 10.64 now; the 6 am low (T0 + 18 h) is over 12 h ahead: left out
  const t1 = api.depthPilotText({ ft: 8.2, src: survey }, tn);
  if (t1 !== "About 11 ft right now (±0.5 ft): tide +1.8 ft at Grand Isle, under 1 mi away; water 0.6 ft above the tide table 30 min ago. About 8 ft at average low tide (CPRA monitoring survey LA-0252, 2017). Wind and old surveys can make it shallower. Not for navigation.")
    fail(`tap text: ${t1}`);
  const soon = api.tideNowAt(29.27, -89.96, data({ generated: iso(T0 + 8 * H - 20 * M) }), T0 + 8 * H);   // the low 10 h away: 8.2 + 0.2 + 0.64
  const t2 = soon && api.depthPilotText({ ft: 8.2, src: survey }, soon);
  if (!t2 || !/\. About 8 ft at average low tide \(CPRA monitoring survey LA-0252, 2017\) · about 9 ft at the \d{1,2}:\d{2}\s?(am|pm) low\. Wind/.test(t2)) fail(`the next low within 12 h: ${t2}`);
  const t3 = api.depthPilotText({ ft: 0.3, src: est }, { ...tn, tide: -0.9, total: -0.9, anom: null, anomAge: null, low: null });
  if (!/^Dry or under 1 ft right now \(±0\.5 ft\): tide -0\.9 ft at Grand Isle, under 1 mi away; tide table only: wind can move this a foot or more\. Under 1 ft at average low tide, estimated: no survey right here \(NOAA BlueTopo estimate between surveys\)/.test(t3)) fail(`never a negative depth: ${t3}`);
  const t4 = api.depthPilotText({ ft: 0.3, src: survey }, { ...tn, total: 0.3, low: null });
  if (!/^Under 1 ft right now/.test(t4)) fail(`0.6 ft now reads under 1 ft: ${t4}`);
  if (/-\d+ ft right now|about -/.test(t3 + t4)) fail("a depth must never be negative");
  const t5 = api.depthPilotText({ ft: 0.4, src: survey }, { ...tn, low: { t: T0 + 2 * H, v: -1.5 } });
  if (!/ · dry or under 1 ft at the .* low\./.test(t5)) fail(`a low below the bottom reads dry or under 1 ft: ${t5}`);
  const t6 = api.depthPilotText({ ft: 8.2, src: survey }, { ...api.tideNowAt(29.4, -90.04, d, T0), low: null });
  if (!/: tide \+0\.4 ft at Hackberry Bay, under 1 mi away; water 0\.6 ft above the tide table at Grand Isle 30 min ago\./.test(t6)) fail(`borrowed reading: ${t6}`);
  if (api.depthPilotText({ ft: 8.2, src: survey }, "far") !== "about 8 ft at average low tide (CPRA monitoring survey LA-0252, 2017); add 0-2 ft for the tide (no tide station near enough here). Check your depth finder.")
    fail("no station near enough: the low tide depth and 0-2 ft for the tide");
  if (!/On the Mississippi River the depth follows the river stage, not the tide\./.test(api.depthPilotText({ ft: 48, src: survey }, "river"))) fail("on the river: river stage, not tide");
}

// ---- Map shading: right now, or at low tide ----
{
  const d = data();
  const v = api.depthViewAt(29.3, -89.98, null, d, T0);
  if (v.mode !== "now" || !near(v.shift, 2.4, 1e-9) || v.tn.id !== "8761724") fail(`default with a station nearby: right now, +2.4 ft at Grand Isle; got ${v.mode} ${v.shift}`);
  const lo = api.depthViewAt(29.3, -89.98, "low", d, T0);
  if (lo.mode !== "low" || lo.shift !== 0) fail("the low tide choice adds nothing");
  const far = api.depthViewAt(28.5, -89.98, null, d, T0);
  if (far.mode !== "low" || far.shift !== 0 || far.want !== "now") fail("no station near the map centre: shade at low tide");
  const regs = [{ id: "w9025n2915" }], n1 = api.depthNote(regs, v), n2 = api.depthNote(regs, far), n3 = api.depthNote(regs, lo);
  if (!/data-dmode="now" aria-pressed="true"/.test(n1) || !/Depth right now, ft \(±0\.5 ft\)/.test(n1) || !/tide \+1\.8 ft at Grand Isle, 3 mi from the map centre; water 0\.6 ft above the tide table 30 min ago/.test(n1)) fail(`legend right now: ${n1}`);
  if (!/hatched = estimated/.test(n1) || !/hatched = estimated/.test(n3)) fail("the legend must keep the estimated hatching");
  if (!/Depth at average low tide, ft:/.test(n2) || !/no tide station within 12 miles of the map centre/.test(n2)) fail(`legend with no station nearby: ${n2}`);
  if (!/data-dmode="low" aria-pressed="true"/.test(n3) || /no tide station/.test(n3)) fail(`legend at low tide: ${n3}`);
  const old = api.depthNote(regs, api.depthViewAt(29.3, -89.98, null, { ...d, tidestations: undefined }, T0));
  if (/data-dmode|no tide station/.test(old) || !/Depth at average low tide, ft:/.test(old)) fail(`older data with no stations: no switch, low tide: ${old}`);
}

// ---- The Mississippi River outline (river.json) ----
{
  const rings = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "river.json"), "utf8")).rings;
  for (const [n, la, lo] of [["New Orleans, Algiers Point", 29.9575, -90.0565], ["Belle Chasse", 29.86, -89.978], ["Baton Rouge bridge", 30.4365, -91.1976]])
    if (!api.inRings(rings, la, lo)) fail(`${n} should be on the river`);
  for (const [n, la, lo] of [["Lake Pontchartrain", 30.1, -90.1], ["Barataria Bay", 29.36, -89.94], ["Lake Borgne", 30.03, -89.6], ["the French Quarter", 29.958, -90.065]])
    if (api.inRings(rings, la, lo)) fail(`${n} isn't the river`);
}

// ---- The data job asks NOAA for MLLW, the datum the depth tiles use ----
{
  const src = f => fs.readFileSync(path.join(__dirname, "..", "oc_ingest", f), "utf8");
  const hilo = src("outlook.py").match(/def tide_pts[\s\S]*?return pts/), hr = src("outlook.py").match(/def tide_hourly[\s\S]*?return \{/),
    wl = src("marine.py").match(/def water_level_anomaly[\s\S]*?return out/), six = src("marine.py").match(/def six_minute_tide[\s\S]*?return None\n\n/);
  if (!hilo || !/datum="MLLW"/.test(hilo[0]) || !hr || !/datum="MLLW"/.test(hr[0])) fail("tide_pts and tide_hourly must ask for MLLW");
  if (!wl || !/datum="MLLW"/.test(wl[0]) || !six || !/datum="MLLW"/.test(six[0])) fail("water_level_anomaly must compare MLLW readings with MLLW predictions");
  const st = JSON.parse(src("tide_stations.json")).stations;
  for (const s of st) if (!s.id || !s.name || !isFinite(s.lat) || !isFinite(s.lon) || !["harmonic", "subordinate"].includes(s.kind) || (s.c != null && !(s.c >= -0.3 && s.c <= 1.5)))
    fail(`tide_stations.json: ${JSON.stringify(s)}`);
}

if (bad) { console.error(`${bad} tide check(s) failed`); process.exit(1); }
console.log("tide: all checks passed");
