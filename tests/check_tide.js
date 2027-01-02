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

let fetches = 0, fetchOk = false;
const RINGS = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "river.json"), "utf8"));
const api = require("../scripts/scoring")(["tideNowAt", "tideHere", "tideLevel", "tideExt", "tideNowText", "depthPilotText", "depthViewAt",
  "depthNote", "stationTide", "stationLow", "stationAnom", "inRings", "TIDE_NEAR_MI", "depthTideNow", "depthTideBlend", "depthTideGrid", "depthTapHTML", "depthNumbers", "depthNoneText", "depthShoal", "depthSay",
  "riverRings", "clock", "atchRise"], { globals: { setTimeout: () => 0, clearTimeout() {},
  fetch: () => { fetches++; return Promise.resolve(fetchOk ? { ok: true, json: () => Promise.resolve(RINGS) } : { ok: false, json: () => Promise.reject(0) }); } } });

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
  // the dip's bottom between hours: lowest hour 30, but the bottom 0.4 h later (30.4) or earlier (29.6)
  const dipAt = b => Array.from({ length: 72 }, (_, i) => 100 + 4 * (i - b) ** 2);        // a parabola: its bottom exactly at b
  const cvAt = b => ({ ...d, tidecurves: { "8761819": { t0: iso(T0 - 18 * H), v: dipAt(b) } } }), hr = h => T0 - 18 * H + h * H;
  const late = api.stationLow(ST[1], cvAt(30.4), hr(30.2));       // now between the lowest hour and the bottom: still ahead
  if (!late || !(late.t > hr(30.2)) || Math.abs(late.t - hr(30.4)) > 0.01 * H) fail(`a bottom after now in the hour now is in: ${late && (late.t - hr(0)) / H}`);
  const early = api.stationLow(ST[1], cvAt(29.6), hr(29.8));      // the bottom (29.6) just passed: none ahead in the curve
  if (early && !(early.t > hr(29.8))) fail(`a low in the past: ${(early.t - hr(0)) / H}`);
  if (early) fail(`the next dip is past the curve's end, so no low: ${(early.t - hr(0)) / H}`);
  const two = Array.from({ length: 72 }, (_, i) => 100 + Math.round(60 * Math.cos(2 * Math.PI * (i - 29.6 - 12.4) / 24.8)));   // bottoms at 29.6, 54.4
  const nx = api.stationLow(ST[1], { ...d, tidecurves: { "8761819": { t0: iso(T0 - 18 * H), v: two } } }, hr(29.8));
  if (!nx || Math.abs(nx.t - hr(54.4)) > 0.1 * H) fail(`a passed bottom is skipped for the next one: ${nx && (nx.t - hr(0)) / H}`);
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
  if (api.tideNowText(stale) !== "tide +1.8 ft at Grand Isle, under 1 mi away (tide table only: wind can move this a foot or more)") fail(`stale text: ${api.tideNowText(stale)}`);
  // Bay Gardene: no reading of its own; Grand Isle's is 20 miles off, Shell Beach's 19: borrows Shell Beach's
  const g = api.tideNowAt(29.6, -89.62, d, T0);
  if (!g || g.anomFrom !== "Shell Beach" || !near(g.anom, -0.42)) fail(`Bay Gardene borrows the nearest reading: ${JSON.stringify(g)}`);
  // nothing within 20 miles: no reading; far + no reading + no c: 0.3 + 0.5 + 0.4 + 0.3 = 1.5
  const lone = api.tideNowAt(29.6, -89.62, data({ spots: d.spots.filter(s => s.id === "blackbay") }), T0, 22);
  if (!lone || lone.anom !== null) fail("no reading within 20 miles: none borrowed");
  const far = api.tideNowAt(29.5, -89.7, data({ spots: d.spots.filter(s => s.id === "blackbay") }), T0);
  if (!far || far.range !== 1.5) fail(`the widest range: ${JSON.stringify(far)}`);
}

// ---- Tap text: {head, src, more} ----
{
  const d = data(), tn = api.tideNowAt(29.27, -89.96, d, T0);
  const survey = { k: "survey", n: "CPRA monitoring survey LA-0252", y: 2017 }, est = { k: "estimated", n: "NOAA BlueTopo estimate between surveys", via: "NOAA BlueTopo" };
  const P = (ft, src, t) => api.depthPilotText({ ft, src }, t), all = t => [t.head, t.src, t.more].join(" | ");
  const SRC = "CPRA monitoring survey LA-0252, 2017. Not for navigation.";
  const plain = P(8.2, survey, null);
  if (plain.head !== "About 8 ft at average low tide" || plain.src !== SRC || plain.more !== "") fail(`no station list: ${all(plain)}`);
  // 8.2 + 1.8 + 0.64 = 10.64 now; the one tide number is what's added (1.8 + 0.64 = +2.4); the 6 am low (T0 + 18 h)
  // is over 12 h ahead: left out
  const t1 = P(8.2, survey, tn);
  if (t1.head !== "About 11 ft right now (tide ±0.5 ft) · about 8 ft at average low tide" || t1.src !== SRC
    || t1.more !== "Tide +2.4 ft at Grand Isle, under 1 mi away (counting the water 0.6 ft above the tide table 30 min ago). Wind and old surveys can make it shallower.")
    fail(`tap text: ${all(t1)}`);
  const soon = api.tideNowAt(29.27, -89.96, data({ generated: iso(T0 + 8 * H - 20 * M) }), T0 + 8 * H);   // the low 10 h away: 8.2 + 0.2 + 0.64
  const t2 = soon && P(8.2, survey, soon);
  if (!t2 || !/\)\. About 9 ft at the 12:00 am CT low\. Wind/.test(t2.more)) fail(`the next low within 12 h, in Louisiana's time: ${t2 && all(t2)}`);
  if (api.clock(Date.parse("2026-07-04T20:31:00Z")) !== "3:31 pm CT" || api.clock(T0) !== "6:00 am CT") fail(`clock times in CT: ${api.clock(Date.parse("2026-07-04T20:31:00Z"))}`);
  const t3 = P(0.3, est, { ...tn, tide: -0.9, total: -0.9, anom: null, anomAge: null, low: null });
  if (t3.head !== "Dry or under 1 ft right now (tide ±0.5 ft) · under 1 ft at average low tide" || t3.src !== "Estimated: no survey right here (NOAA BlueTopo estimate between surveys). Not for navigation."
    || !/^Tide -0\.9 ft at Grand Isle, under 1 mi away \(tide table only: wind can move this a foot or more\)\./.test(t3.more)) fail(`never a negative depth: ${all(t3)}`);
  const t4 = P(0.3, survey, { ...tn, total: 0.3, low: null });
  if (!/^Under 1 ft right now/.test(t4.head)) fail(`0.6 ft now reads under 1 ft: ${all(t4)}`);
  if (/-\d+ ft right now|about -/i.test(all(t3) + all(t4))) fail("a depth must never be negative");
  const t5 = P(0.4, survey, { ...tn, low: { t: T0 + 2 * H, v: -1.5 } });
  if (!/\. Dry or under 1 ft at the .* low\./.test(t5.more)) fail(`a low below the bottom reads dry or under 1 ft: ${all(t5)}`);
  // Hackberry Bay: 0.4 + 0.64 - 0.2 = +0.84, named as on this map's level
  const t6 = P(8.2, survey, { ...api.tideNowAt(29.4, -90.04, d, T0), low: null });
  if (!/^About 9 ft right now \(tide ±0\.5 ft\)/.test(t6.head) || !/^Tide \+0\.8 ft at Hackberry Bay, under 1 mi away \(on this map's low-tide level, counting the water 0\.6 ft above the tide table at Grand Isle 30 min ago\)\./.test(t6.more)) fail(`borrowed reading: ${all(t6)}`);
  // Shell Beach: 1.0 - 0.42 - 0.66 = -0.08; the numbers add up: 3.2 - 0.1 = about 3
  const sb = P(3.2, survey, { ...api.tideNowAt(29.87, -89.67, d, T0), low: null });
  if (sb.head !== "About 3 ft right now (tide ±0.5 ft) · about 3 ft at average low tide" || !/^Tide -0\.1 ft at Shell Beach, under 1 mi away \(on this map's low-tide level, counting the water 0\.4 ft below the tide table 27 min ago\)\./.test(sb.more)) fail(`Shell Beach: ${all(sb)}`);
  const far = P(8.2, survey, "far"), nod = P(8.2, survey, "nodata");
  if (far.head !== "About 8 ft at average low tide; the tide usually adds 0-2 ft" || far.more !== "No tide station near enough here; strong north winds can leave less.") fail(`no station near enough: ${all(far)}`);
  if (nod.more !== "No tide prediction here right now; strong north winds can leave less.") fail(`stations near, none predicting now: ${all(nod)}`);
  const riv = P(48, survey, "river");
  if (riv.head !== "About 48 ft at average low tide" || riv.more !== "On the Mississippi River the depth follows the river stage, not the tide.") fail(`on the river: ${all(riv)}`);
  // deep water: the depth alone, whatever the tide
  for (const t of [tn, "far", "nodata"]) { const dp = P(630.4, survey, t); if (dp.head !== "About 630 ft" || dp.more !== "") fail(`deep water: ${all(dp)}`); }
  for (const t of [plain, t1, t2, t3, t4, t5, t6, sb, far, nod, riv]) {
    if (!/ Not for navigation\.$/.test(t.src)) fail(`every tap says "Not for navigation.": ${all(t)}`);
    if (!/^[A-Z]/.test(t.head) || (t.more && !/^[A-Z]/.test(t.more))) fail(`capitalised: ${all(t)}`);
  }
  // the Atchafalaya basin lakes: below the river's usual low, plus the river's rise at Morgan City
  const lake = { k: "survey", n: "USGS sonar survey of the Atchafalaya Basin lakes, 2014-17", ref: "atch", refgage: 2.1, via: "USGS (Kroes 2022)" };
  const rd = { rivers: { atch: { stage: 3.3, time: iso(T0 - 50 * M) } } };
  const rise = api.atchRise(lake, rd, T0);
  if (!rise || !near(rise.add, 1.2) || rise.age !== 50) fail(`the river's rise: ${JSON.stringify(rise)}`);
  if (api.atchRise(lake, { rivers: { atch: { stage: 3.3, time: iso(T0 - 7 * H) } } }, T0) !== null) fail("a river reading over 6 h old isn't used");
  if (api.atchRise(lake, {}, T0) !== null) fail("no river reading: null");
  const lk = api.depthPilotText({ ft: 9.4, src: lake }, tn);   // DATA has no river here: shown at the usual low
  if (lk.head !== "About 9 ft at the river's usual low level" || lk.label !== "River" || !/rise and fall with the Atchafalaya, not the tide\. No recent reading/.test(lk.more)
    || lk.src !== "USGS sonar survey of the Atchafalaya Basin lakes, 2014-17; via USGS (Kroes 2022). Not for navigation.") fail(`lake tap: ${all(lk)}`);
  // which of those a tap gets: none listed (older data), none near, near but none predicting now
  if (api.tideHere(29.27, -89.96, { ...d, tidestations: undefined }, T0) !== null) fail("no station list: null");
  if (api.tideHere(28.5, -89.95, d, T0) !== "far") fail("no station within reach: far");
  if (api.tideHere(29.27, -89.96, { ...d, tidecurves: {}, spots: [] }, T0) !== "nodata") fail("stations near, none with a prediction now: nodata");
  if (!api.tideHere(29.27, -89.96, d, T0).id) fail("a station near: its tide");
  const h = api.depthTapHTML({ head: "A <b>", src: "S", more: "M" }, "29° N");
  if (!/^<b class="dnow">A &lt;b&gt;<\/b><span class="dsrc">S<\/span><details class="dmore"><summary>Tide details<\/summary>M<\/details><span class="dpos">29° N<\/span>$/.test(h)) fail(`tap box: ${h}`);
  if (/<details/.test(api.depthTapHTML({ head: "A", src: "S", more: "" }, "p"))) fail("no tide details: no fold");
}

// ---- Map shading: right now, or at low tide ----
{
  const d = data();
  const v = api.depthViewAt(29.3, -89.98, null, d, T0);
  if (v.mode !== "now" || v.want !== "now" || v.tn.id !== "8761724") fail(`default with a station nearby: right now, Grand Isle; got ${v.mode}`);
  const lo = api.depthViewAt(29.3, -89.98, "low", d, T0);
  if (lo.mode !== "low" || lo.tn) fail("the low tide choice");
  const far = api.depthViewAt(28.5, -89.98, null, d, T0);
  if (far.mode !== "now" || far.tn !== null) fail("no station near the map centre: still right now (shaded at low tide where none is near)");
  const regs = [{ id: "w9025n2915", box: [-90.25, 29.15, -90.0, 29.4], zmin: 10 }, { id: "w8890n2875", box: [-88.9, 28.75, -88.45, 29.15], zmin: 10 }];
  const n1 = api.depthNote(regs, v, 12), n2 = api.depthNote(regs, far, 12), n3 = api.depthNote(regs, lo, 12);
  const why = api.depthSay(regs, v, 12, false), plain = h => h.replace(/<[^>]+>/g, "");
  if (!/data-dmode="now" aria-pressed="true"/.test(n1) || !/aria-label="Depth right now: /.test(n1) || !/Tide \+2\.4 ±0\.5 ft at Grand Isle, 6:00 am CT\./.test(plain(n1))) fail(`legend right now: ${n1}`);
  if (!/class="dhat"[^>]*><\/span>Estimated\. Not for navigation\./.test(n1) || !/No color = not known/.test(why)) fail("the legend must explain the estimated stripes and water with no colour");
  if (!/Each area uses its nearest tide station/.test(why) || !/not known: past about 28\.75° N and 88\.45° W, Lake Verret, White Lake and most inland lakes/.test(why)) fail(`what "More about these depths" says: ${why}`);
  if (!/data-dmode="now" aria-pressed="true"/.test(n2) || !/No tide station near: shown at low tide/.test(plain(n2))) fail(`legend with no station nearby: ${n2}`);
  if (!/data-dmode="low" aria-pressed="true"/.test(n3) || /tide station/.test(n3) || !/At average low tide\./.test(plain(n3))) fail(`legend at low tide: ${n3}`);
  if (!/data-dwhy aria-expanded="false"/.test(n1) || n1.includes("Each area")) fail("the long explanation stays folded until asked for");
  // numbers from zoom 13, but not on the nautical chart (it has its own); tiles that failed to load are said
  if (!/Zoom in for numbers/.test(why) || !/Numbers are surveyed depths in feet/.test(api.depthSay(regs, v, 13, false)) || /umbers/.test(api.depthSay(regs, v, 13, true))) fail("legend: numbers");
  if (/didn't load/.test(n1) || !/Some depths didn't load/.test(api.depthNote(regs, v, 12, true))) fail("legend: failed tiles");
  const old = api.depthNote(regs, api.depthViewAt(29.3, -89.98, null, { ...d, tidestations: undefined }, T0), 12);
  if (/data-dmode|tide station/.test(old) || !/At average low tide/.test(old)) fail(`older data with no stations: no switch, low tide: ${old}`);
  if (!/^Water depth: zoom in to see it, Louisiana coast only <button[^>]*data-dzoom>Zoom in/.test(api.depthNote(regs, v, 8)) || /data-dzoom/.test(api.depthNote(regs, v, 9))) fail("zoomed out past the tiles");
  // numbers printed on a tile: inside it, whole feet, none next to the shore or an estimate (NaN)
  const deep = new Float32Array(65536).fill(12.4), ns = api.depthNumbers(deep);
  if (ns.length !== 16 || ns.some(([x, y, t]) => t !== "12" || x < 14 || x > 242 || y < 10 || y > 246)) fail(`numbers on open water: ${JSON.stringify(ns)}`);
  if (api.depthNumbers(new Float32Array(65536).fill(0.4))[0][2] !== "<1") fail("under a foot is <1");
  if (api.depthNumbers(new Float32Array(65536).fill(NaN)).length) fail("no numbers where there's no surveyed depth");
  const shore = deep.slice(); for (let y = 0; y < 256; y++) for (let x = ns[0][0] + 6; x < 256; x++) shore[y * 256 + x] = NaN;
  if (api.depthNumbers(shore).some(([x]) => x >= ns[0][0])) fail("no number over the shore");
  // a boxed number marks a hole or a channel: the deepest spot with clearly shallower water on both sides, never a slope
  const field = f => { const a = new Float32Array(65536); for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) a[y * 256 + x] = f(x, y); return a; }, boxed = f => api.depthNumbers(field(f)).filter(n => n[4]);
  const hole = boxed((x, y) => 6 + 12 * Math.exp(-((x - 60) ** 2 + (y - 60) ** 2) / 150)), chan = boxed(x => Math.abs(x - 70) < 8 ? 20 : 5);
  if (hole.length !== 1 || Math.hypot(hole[0][0] - 60, hole[0][1] - 60) > 3 || hole[0][2] !== "18") fail(`a hole gets one boxed number: ${JSON.stringify(hole)}`);
  if (!chan.length || chan.some(n => n[2] !== "20" || Math.abs(n[0] - 70) > 8)) fail(`a channel gets boxed numbers: ${JSON.stringify(chan)}`);
  if (boxed(x => 3 + x / 8).length || boxed(() => 12).length || boxed(x => x < 128 ? 5 : 20).length || boxed((x, y) => x === 60 && y === 60 ? 40 : 8).length) fail("a slope, flat bottom, one-sided drop or a single odd reading gets no box");
  // the "Mark shallow" line of a tap: off, over, under, and within the tide's range of it
  const sh = (ft, tn) => api.depthShoal(ft, tn, 3);
  if (api.depthShoal(1, null, 0) || sh(5, { total: 0, range: .5 }) || sh(3, null)) fail("no warning when it's off or the water is deeper");
  if (!/^Under your 3 ft mark right now/.test(sh(2, { total: .4, range: .5 })) || !/^Under your 3 ft mark at low tide/.test(sh(2, "far")) || !/^Could be under your 3 ft mark: .*±0\.5 ft/.test(sh(3, { total: .2, range: .5 }))) fail("shallow warnings");
  // a tap's box shows the warning, escaped, before the source
  if (!/A<\/b><b class="dwarn">W&lt;<\/b><span class="dsrc">S/.test(api.depthTapHTML({ head: "A", src: "S", more: "", warn: "W<" }, "p"))) fail("warning in the tap box");
  // a tap with no depth says what's there; never another lake's bottom for a tap on dry ground
  const dry = api.depthNoneText("swamp", "Lake Verret", 6), wet = api.depthNoneText("water", "Lake Verret", 6);
  if (!/this is swamp/.test(dry.head) || /Verret/.test(dry.src) || !/not known/.test(wet.head) || !/Lake Verret averages about 6 ft/.test(wet.src)) fail("a tap with no depth");
  // the scale: 14 colours, labels that don't run together
  if ((n1.match(/class="dsw"/g) || []).length !== 14 || /<i>60<\/i>/.test(n1) || !/<i>100\+<\/i>/.test(n1)) fail("scale: 14 colours, 60 unlabelled next to 100+");

  // the shading: stations blended by inverse distance, fading out at the edge of their reach; a tap uses one
  const T = api.depthTideNow(d, T0), tot = Object.fromEntries(T.live.map(x => [x.id, x.v]));
  if (!near(tot["8761724"], 2.4, 1e-9) || !near(tot["8761305"], -0.1, 1e-9) || tot["8761108"] == null) fail(`tide per station: ${JSON.stringify(tot)}`);
  if (api.depthTideNow({ ...d, tidestations: undefined }, T0) !== null) fail("no station list: no tide shading");
  for (const [la, lo] of [[29.2633, -89.9567], [29.4017, -90.0383], [29.8681, -89.6732], [29.27, -89.96]]) {
    const tn = api.tideNowAt(la, lo, d, T0, 5), [sh] = api.depthTideBlend(la, lo, T);
    if (Math.abs(sh - tn.total) > 0.15) fail(`by a station, the shading is its tide, as a tap says: ${la}, ${lo}: ${sh} vs ${tn.total}`);
  }
  const mid = api.depthTideBlend(29.333, -89.997, T)[0];      // half way between Grand Isle (2.4) and Hackberry Bay (0.8)
  if (!(mid > 0.9 && mid < 2.3)) fail(`between two stations, a blend: ${mid}`);
  if (api.depthTideBlend(29.45, -90.4, T)[0] !== 0 || api.depthTideBlend(28.5, -89.95, T)[1] !== 0) fail("no station in reach: shaded at low tide (0)");
  // fading out over the last 3 miles of the 12: along a line south from Grand Isle, no jump bigger than 0.25 ft a quarter mile (2.4 ft over 3 mi)
  let prev = null, jump = 0;
  for (let k = 0; k <= 80; k++) { const la = 29.2633 - k * 0.25 / 69, v2 = api.depthTideBlend(la, -89.9567, T)[0]; if (prev != null) jump = Math.max(jump, Math.abs(v2 - prev)); prev = v2; }
  if (jump > 0.25 || prev !== 0) fail(`the shading fades smoothly to nothing at a station's reach: biggest step ${jump}, at 20 mi ${prev}`);
  // a zoom 10 tile: 9 x 9 points; neighbouring tiles share their edge exactly
  const z = 10, K = 2 ** z, tx = Math.floor((-90 + 180) / 360 * K), r = 29.33 * Math.PI / 180, ty = Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * K);
  const g = api.depthTideGrid(tx, ty, z, T), g2 = api.depthTideGrid(tx + 1, ty, z, T), g3 = api.depthTideGrid(tx, ty + 1, z, T);
  if (g.length !== 162) fail(`grid size ${g.length}`);
  for (let i = 0; i < 9; i++) for (const dp of [0, 1]) {
    if (g[(i * 9 + 8) * 2 + dp] !== g2[(i * 9) * 2 + dp]) fail("tiles side by side must meet exactly");
    if (g[(8 * 9 + i) * 2 + dp] !== g3[i * 2 + dp]) fail("tiles one above the other must meet exactly");
  }
  const gv = [...g].filter((x, i) => i % 2 === 0);
  if (Math.max(...gv) < 1.5 || Math.min(...gv) > 1.2) fail(`one tile, two stations' tides: ${Math.min(...gv)}..${Math.max(...gv)}`);
}

// ---- The river outline: a failed fetch isn't kept ----
(async () => {
  fetches = 0; fetchOk = false;
  const a = await api.riverRings();
  fetchOk = true;
  const b = await api.riverRings(), c = await api.riverRings();
  if (a !== null || !b || !Array.isArray(b.rings) || fetches !== 2 || c !== b) fail(`river.json: a failed fetch is tried again, a good one kept (${fetches} fetches)`);
  finish();
})();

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

function finish() {
  if (bad) { console.error(`${bad} tide check(s) failed`); process.exit(1); }
  console.log("tide: all checks passed");
}
