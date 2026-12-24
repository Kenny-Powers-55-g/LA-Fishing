// Checks the tide right now (tideNowAt in app.js), which "depth right now" adds to the depth below average low tide:
// the cosine curve between highs and lows, the measured difference from the tide table (left out when it's missing
// or stale), times outside the list, spots that must not be used, and the tap text and map shading built on it.
// Also checks the data job still asks NOAA for MLLW, the depth tiles' datum. Run with: node tests/check_tide.js
const fs = require("fs"), path = require("path");
let bad = 0;
const fail = m => { bad++; console.error("FAIL: " + m); };
const near = (a, b, tol = 0.005) => a != null && b != null && Math.abs(a - b) <= tol;

const api = require("../scripts/scoring")(["tideNowAt", "tideLevel", "tideExt", "tideNowText", "depthPilotText", "depthViewAt", "depthNote", "TIDE_NEAR_MI", "WL_FRESH_MIN"],
  { globals: { setTimeout: () => 0, clearTimeout() {} } });

const H = 36e5, T0 = Date.parse("2026-12-23T12:00:00Z");
const iso = t => new Date(t).toISOString();
// Grand Isle-like spot: low 0.0 ft at T0, high 1.0 ft at T0+12 h, low 0.2 ft at T0+24 h, high 1.2 ft at T0+36 h
function spot(over = {}) {
  return {
    id: "barat", name: "Barataria Bay (Grand Isle)", lat: 29.27, lon: -89.95, zone: "inshore", updated: iso(T0 + 5 * H),
    tides: [{ t: iso(T0), v: 0, type: "L" }, { t: iso(T0 + 12 * H), v: 1, type: "H" }, { t: iso(T0 + 24 * H), v: 0.2, type: "L" }, { t: iso(T0 + 36 * H), v: 1.2, type: "H" }],
    conditions: { wl_anom: 1.13 },
    quality: { sources: { tide: { source: "coops-predictions:8761724", age_min: 0 }, wl_anom: { source: "coops:8761724", age_min: 10 } } },
    ...over,
  };
}

// ---- The cosine curve between a low and a high ----
{
  const ex = api.tideExt(spot());
  if (!near(api.tideLevel(ex, T0), 0) || !near(api.tideLevel(ex, T0 + 12 * H), 1)) fail("the curve must pass through the highs and lows");
  if (!near(api.tideLevel(ex, T0 + 6 * H), 0.5)) fail(`half way from low to high should be half the range, got ${api.tideLevel(ex, T0 + 6 * H)}`);
  const q = (1 - Math.cos(Math.PI / 4)) / 2;   // a quarter of the way: 0.146 of the range, not 0.25 (a straight line)
  if (!near(api.tideLevel(ex, T0 + 3 * H), q)) fail(`a quarter of the way should follow the cosine curve (${q.toFixed(3)}), got ${api.tideLevel(ex, T0 + 3 * H)}`);
  if (!near(api.tideLevel(ex, T0 + 18 * H), 0.6)) fail("falling half way from 1.0 to 0.2 should be 0.6");
  if (api.tideLevel(ex, T0 - 1) !== null || api.tideLevel(ex, T0 + 36 * H + 1) !== null) fail("outside the list there's no tide");
  const two = api.tideExt(spot({ tides: [{ t: iso(T0), v: 1, type: "H" }, { t: iso(T0 + 12 * H), v: 1.1, type: "H" }] }));
  if (api.tideLevel(two, T0 + 6 * H) !== null) fail("two highs in a row (a low missing): no tide between them");
}

// ---- Tide now with a fresh measured difference ----
{
  const now = T0 + 6 * H, tn = api.tideNowAt(29.27, -89.95, [spot()], now);
  if (!tn) fail("a spot right here should give a tide");
  else {
    if (tn.name !== "Grand Isle" || tn.station !== "8761724") fail(`station should be Grand Isle 8761724, got ${tn.name} ${tn.station}`);
    if (!near(tn.tide, 0.5) || !near(tn.anom, 1.13) || !near(tn.total, 1.63)) fail(`tide 0.5 + 1.13 should be 1.63, got ${JSON.stringify(tn)}`);
    if (tn.anomAge !== 70) fail(`the reading was 10 min old at 17:00 and it's now 18:00: 70 min, got ${tn.anomAge}`);
    if (!tn.low || tn.low.t !== T0 + 24 * H || !near(tn.low.v, 0.2)) fail("next low should be the 0.2 ft low at T0+24 h");
    const txt = api.tideNowText(tn);
    if (txt !== "tide +0.5 ft at Grand Isle, water running 1.1 ft above the tide table") fail(`tide text: ${txt}`);
  }
  const below = api.tideNowAt(29.27, -89.95, [spot({ conditions: { wl_anom: -0.74 } })], now);
  if (!below || api.tideNowText(below) !== "tide +0.5 ft at Grand Isle, water running 0.7 ft below the tide table") fail(`below the table: ${below && api.tideNowText(below)}`);
  const even = api.tideNowAt(29.27, -89.95, [spot({ conditions: { wl_anom: 0.03 } })], now);
  if (!even || !/water right on the tide table$/.test(api.tideNowText(even))) fail("a difference that rounds to 0.0 is 'right on the tide table'");
}

// ---- Missing or stale measured difference: left out, and said so ----
{
  const now = T0 + 6 * H;
  const none = api.tideNowAt(29.27, -89.95, [spot({ conditions: { wl_anom: null } })], now);
  if (!none || none.anom !== null || none.anomAge !== null || !near(none.total, 0.5)) fail(`no reading: tide table only, got ${JSON.stringify(none)}`);
  else if (api.tideNowText(none) !== "tide +0.5 ft at Grand Isle, tide table only") fail(`no reading text: ${api.tideNowText(none)}`);
  // The reading was 10 min old when the job ran at 17:00; at 21:00 it's 250 min old: over the 3 h limit
  const stale = api.tideNowAt(29.27, -89.95, [spot()], T0 + 9 * H);
  if (!stale || stale.anom !== null || stale.anomAge !== 250) fail(`a 250 min old reading must be left out, got ${JSON.stringify(stale)}`);
  else {
    if (!near(stale.total, stale.tide)) fail("stale: the total is the tide table alone");
    if (!/^tide \+0\.\d ft at Grand Isle, tide table only: the last gauge reading is 4 h old$/.test(api.tideNowText(stale))) fail(`stale text: ${api.tideNowText(stale)}`);
  }
  const edge = api.tideNowAt(29.27, -89.95, [spot()], T0 + 5 * H + (api.WL_FRESH_MIN - 10) * 6e4);
  if (!edge || edge.anom == null) fail("a reading exactly at the freshness limit still counts");
  const noUpd = api.tideNowAt(29.27, -89.95, [spot({ updated: undefined })], now);
  if (!noUpd || noUpd.anom !== null) fail("with no update time the reading's age isn't known: leave it out");
}

// ---- Times outside the list ----
{
  if (api.tideNowAt(29.27, -89.95, [spot()], T0 - H) !== null) fail("before the first high or low: no tide");
  if (api.tideNowAt(29.27, -89.95, [spot()], T0 + 40 * H) !== null) fail("after the last high or low: no tide");
  // the nearest spot's list doesn't cover now, a farther one's does: use the farther one
  const old = spot({ id: "old", lat: 29.2633, lon: -89.9567, tides: spot().tides.slice(0, 2).map(x => ({ ...x, t: iso(Date.parse(x.t) - 48 * H) })) });
  const ok = spot({ id: "fourchon", lat: 29.2, lon: -90.05, quality: { sources: { tide: { source: "coops-predictions:8762075" } } } });
  const tn = api.tideNowAt(29.26, -89.96, [old, ok], T0 + 6 * H);
  if (!tn || tn.spot !== "fourchon" || tn.name !== "Port Fourchon") fail(`should skip the spot whose list is out of date, got ${tn && tn.spot}`);
}

// ---- Spots that must not be used, and nothing nearby ----
{
  const now = T0 + 6 * H;
  if (api.tideNowAt(29.55, -89.95, [spot()], now) !== null) fail(`about 19 miles away is over the ${api.TIDE_NEAR_MI} mile limit`);
  if (!api.tideNowAt(29.45, -89.95, [spot()], now)) fail("about 12 miles away should still count");
  if (api.tideNowAt(29.27, -89.95, [spot({ user: true })], now) !== null) fail("user pins borrow another spot's tide: skip them");
  if (api.tideNowAt(29.27, -89.95, [spot({ zone: "offshore" })], now) !== null) fail("offshore spots: skip them");
  if (api.tideNowAt(29.27, -89.95, [spot({ tides: null })], now) !== null) fail("freshwater lakes have no tides: skip them");
  if (api.tideNowAt(29.27, -89.95, [], now) !== null || api.tideNowAt(29.27, -89.95, null, now) !== null) fail("no spots: no tide");
  const nameless = api.tideNowAt(29.27, -89.95, [spot({ quality: {} })], now);
  if (!nameless || nameless.name !== "Barataria Bay (Grand Isle)") fail("a station without a known name is named by its spot");
  // the nearest usable spot wins
  const far = spot({ id: "far", lat: 29.37, lon: -89.95, quality: { sources: { tide: { source: "coops-predictions:8761899" } } } });
  const tn = api.tideNowAt(29.29, -89.95, [far, spot()], now);
  if (!tn || tn.spot !== "barat") fail("the nearest spot should be used");
}

// ---- Tap text ----
{
  const now = T0 + 6 * H, tn = api.tideNowAt(29.27, -89.95, [spot()], now);
  const survey = { k: "survey", n: "CPRA survey LA-0252", y: 2017 }, est = { k: "estimated", n: "NOAA BlueTopo", via: "NOAA" };
  const plain = api.depthPilotText({ ft: 8.2, src: survey }, null);
  if (plain !== "about 8 ft at average low tide (CPRA survey LA-0252, 2017). Check your depth finder.") fail(`no tide nearby: today's text, got ${plain}`);
  // 8.2 + 0.5 + 1.13 = 9.83 ft now; next low 8.2 + 0.2 + 1.13 = 9.53 ft (more than 12 h ahead: left out)
  const t1 = api.depthPilotText({ ft: 8.2, src: survey }, tn);
  if (t1 !== "About 10 ft right now (tide +0.5 ft at Grand Isle, water running 1.1 ft above the tide table) · about 8 ft at average low tide (CPRA survey LA-0252, 2017). Check your depth finder.")
    fail(`tap text: ${t1}`);
  const soon = api.tideNowAt(29.27, -89.95, [spot()], T0 + 15 * H);    // the next low is 9 h away
  const t2 = soon && api.depthPilotText({ ft: 8.2, src: survey }, { ...soon, anom: null, anomAge: null, total: soon.tide });
  if (!t2 || !/ · about 8 ft at the \d{1,2}:\d{2}\s?(am|pm) low\. Check your depth finder\.$/.test(t2)) fail(`the next low within 12 h: ${t2}`);
  const t3 = api.depthPilotText({ ft: 0.3, src: est }, { ...tn, tide: -0.9, total: -0.9, anom: null, anomAge: null });
  if (!/^Dry or under 1 ft right now \(tide -0\.9 ft at Grand Isle, tide table only\) · about under 1 ft at average low tide, estimated: no survey right here \(NOAA BlueTopo\)/.test(t3)) fail(`never a negative depth: ${t3}`);
  const t4 = api.depthPilotText({ ft: 0.3, src: survey }, { ...tn, tide: 0.3, total: 0.3, anom: null, anomAge: null });
  if (!/^Under 1 ft right now/.test(t4)) fail(`0.6 ft now should read under 1 ft: ${t4}`);
  if (/-\d+ ft right now|about -/.test(t3 + t4)) fail("a depth must never be negative");
  const t5 = api.depthPilotText({ ft: 0.4, src: survey }, { ...tn, tide: 1.0, total: 1.0, anom: null, anomAge: null, low: { t: now + 2 * H, v: -0.8 } });
  if (!/ · dry or under 1 ft at the .* low\./.test(t5)) fail(`a low below the bottom reads dry or under 1 ft: ${t5}`);
}

// ---- Map shading: right now, or at low tide ----
{
  const now = T0 + 6 * H, sp = [spot()];
  const d = api.depthViewAt(29.3, -89.98, null, sp, now);
  if (d.mode !== "now" || !near(d.shift, 1.6, 1e-9)) fail(`default with a tide nearby: right now, +1.6 ft; got ${d.mode} ${d.shift}`);
  const lo = api.depthViewAt(29.3, -89.98, "low", sp, now);
  if (lo.mode !== "low" || lo.shift !== 0) fail("the low tide choice adds nothing");
  const far = api.depthViewAt(28.5, -89.98, null, sp, now);
  if (far.mode !== "low" || far.shift !== 0 || far.want !== "now") fail("no tide nearby: shade at low tide");
  const regs = [{ id: "w9025n2915" }];
  const n1 = api.depthNote(regs, d), n2 = api.depthNote(regs, far), n3 = api.depthNote(regs, lo);
  if (!/data-dmode="now" aria-pressed="true"/.test(n1) || !/Depth right now, ft/.test(n1) || !/tide \+0\.5 ft at Grand Isle, water running 1\.1 ft above the tide table/.test(n1)) fail(`legend right now: ${n1}`);
  if (!/hatched = estimated/.test(n1) || !/hatched = estimated/.test(n3)) fail("the legend must keep the estimated hatching");
  if (!/Depth at average low tide, ft/.test(n2) || !/no tide station within 15 miles of the map centre/.test(n2)) fail(`legend with no tide nearby: ${n2}`);
  if (!/data-dmode="low" aria-pressed="true"/.test(n3) || /no tide station/.test(n3)) fail(`legend at low tide: ${n3}`);
}

// ---- The data job asks NOAA for MLLW, the datum the depth tiles use ----
{
  const src = f => fs.readFileSync(path.join(__dirname, "..", "oc_ingest", f), "utf8");
  const hilo = src("outlook.py").match(/def tide_pts[\s\S]*?return pts/), wl = src("marine.py").match(/def water_level_anomaly[\s\S]*?return out/),
    six = src("marine.py").match(/def six_minute_tide[\s\S]*?return None\n\n/);
  if (!hilo || !/datum="MLLW"/.test(hilo[0])) fail("tide_pts must ask for MLLW highs and lows");
  if (!wl || !/datum="MLLW"/.test(wl[0]) || !six || !/datum="MLLW"/.test(six[0])) fail("water_level_anomaly must compare MLLW readings with MLLW predictions");
}

if (bad) { console.error(`${bad} tide check(s) failed`); process.exit(1); }
console.log("tide: all checks passed");
