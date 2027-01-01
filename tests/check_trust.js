// Checks that the page doesn't claim more than it knows: the Offshore list has a real order, an evening look at a fish
// that's good now still finds tomorrow's window, a logged trip keeps the readings from when it happened, old readings
// never say "now", and the daily forecast log saves once. Run with: node tests/check_trust.js
const load = require("../scripts/scoring"), fs = require("fs"), os = require("os"), path = require("path"), zlib = require("zlib");
let bad = 0;
const fail = m => { bad++; console.error("FAIL: " + m); };
const H = 36e5, iso = t => new Date(t).toISOString();
const NAMES = ["SP", "score", "bbRank", "bestCandidates", "alertHits", "fishableNow", "nowState", "lvNow", "readDay", "spotAt", "tripTs", "timeTxt", "tideWord", "cleanLog", "setDATA", "setFC", "setHIST"];
const N = 72, arr = v => Array(N).fill(v);
const cond = { temp: 70, sal: 18, wind: 5, tide: "Incoming", clar: "Stained", pres: "Steady", cloud: 30, trange: 1.2, dtemp: 0, front: 0, rain: 0, wl_anom: 0.5, wave: null };
const fcOf = t0 => ({ start: iso(t0), temp: arr(70), wind: arr(5), gust: arr(6), wdir: arr(90), cloud: arr(30), pres: arr("Steady"), tide: arr("Incoming"), trange: arr(1.2), front: arr(0), dtemp: arr(0), rain: arr(0), clar: arr("Stained"), wave: arr(0.5) });
const spot = (id, x = {}) => ({ id, name: id, lat: 29.27, lon: -89.95, zone: "inshore", alerts: [], quality: {}, conditions: { ...cond }, ...x });
// The page as it is at one moment, with data made `age` hours before
function page(now, { spots, age = 0.2, storage = new Map([["boat", "small"]]) }) {
  const api = load(NAMES, { now, storage }), made = now - age * H;
  api.setDATA({ generated: iso(made), spots });
  api.setFC({ generated: iso(made), spots: Object.fromEntries(spots.map(s => [s.id, fcOf(Math.ceil(made / H) * H)])) });
  return api;
}
const NOON = Date.parse("2026-12-05T18:00:00Z"), EVENING = Date.parse("2026-12-06T01:00:00Z");   // noon and 7 PM in Louisiana

// ---- Offshore has no launch point, so there's no distance: the order is the score's ----
{
  const off = (id, temp) => spot(id, { lat: 28.2, lon: -90.5, zone: "offshore", depth_ft: 300, conditions: { ...cond, temp, sal: null, tide: null, wave: 1, cur: 1, vis: 40, ssat: temp } });
  const api = page(NOON, { spots: [off("cold", 55), off("warm", 80), off("cool", 66)], storage: new Map([["boat", "large"]]) });
  for (const [n, list] of [["list", api.bbRank("blackfin", "offshore", "now")], ["picks", api.bestCandidates("blackfin", "offshore", 9)]]) {
    if (list.length < 2) { fail(`no Offshore ${n} to check`); continue; }
    if (list.some(o => !isFinite(o.rank) || o.mi != null && !isFinite(o.mi))) fail(`Offshore ${n} has a broken rank or distance: ${JSON.stringify(list.map(o => [o.rank, o.mi]))}`);
    if (list.some((o, i) => i && o.v > list[i - 1].v)) fail(`Offshore ${n} isn't best first: ${list.map(o => o.v)}`);
  }
}

// ---- Alerts: after dark, a fish that scores high looks ahead instead of saying "right now" ----
{
  const rule = sp => ({ id: "r" + sp, type: "score", sp, where: "barat", min: 55, days: "any", quiet: true });
  const hits = (now, x = {}) => page(now, { spots: [spot("barat", x.spot)], age: x.age, storage: new Map([["boat", "small"], ["oc-alerts", JSON.stringify([rule("redfish")])]]) }).alertHits();
  const day = hits(NOON), eve = hits(EVENING), old = hits(NOON, { age: 5 }), rough = hits(NOON, { spot: { alerts: [{ event: "Special Marine Warning", ends: iso(NOON + H) }] } });
  if (!(day.length === 1 && day[0].kind === "now")) fail("at noon a good score should be a 'right now' alert: " + JSON.stringify(day.map(h => h.txt)));
  if (!(eve.length === 1 && eve[0].kind === "soon" && eve[0].ts > EVENING + 8 * H)) fail("in the evening tomorrow's window should be found: " + JSON.stringify(eve.map(h => h.txt)));
  if (!(rough.length === 1 && rough[0].kind === "soon")) fail("while it's no-go for the boat a later window should be found: " + JSON.stringify(rough.map(h => h.txt)));
  if (old.some(h => h.kind === "now")) fail("readings 5 hours old can't say 'right now'");
  const api = page(EVENING, { spots: [spot("barat")] });
  if (!api.fishableNow(spot("barat"), "catfish", EVENING)) fail("catfish bite at night, so the evening counts as now");
}

// ---- Wording ----
{
  const s = [spot("barat")], a = page(NOON, { spots: s }), d = page(EVENING, { spots: s }), o = page(NOON, { spots: s, age: 30 });
  const w = (api, f) => api.lvNow(2, api.nowState(f, s[0]));
  if (w(a, "redfish") !== "Go now") fail("daytime: " + w(a, "redfish"));
  if (w(d, "redfish") !== "Wind OK now" || w(d, "catfish") !== "Go now") fail("after dark: " + w(d, "redfish") + ", catfish " + w(d, "catfish"));
  if (/now/i.test(w(o, "redfish")) || !/Dec 4/.test(o.readDay())) fail("30-hour-old readings: " + w(o, "redfish") + ", " + o.readDay());
}

// ---- A trip keeps the readings from when it happened ----
{
  const at = h => NOON - h * H, T = Array.from({ length: 13 }, (_, i) => at(12 - i));          // hourly since midnight
  const s = spot("barat", { tides: [{ t: iso(at(14)), v: 0, type: "L" }, { t: iso(at(4)), v: 1.2, type: "H" }, { t: iso(at(-6)), v: 0, type: "L" }] });
  s.conditions = { ...cond, wind: 20, temp: 64, tide: "Outgoing", tcur: 1, pres: "Falling" };
  const api = page(NOON, { spots: [s] });
  api.setHIST({ t: T.map(iso), spots: { barat: { temp: T.map((_, i) => 58 + i / 2), wind: T.map((_, i) => 4 + i), sal: T.map(() => null), vis: T.map(() => null), wl_anom: T.map(() => 0.1) } } });
  const six = api.spotAt(s, at(6), NOON).conditions;                                            // 6 AM, logged at noon
  if (six.temp !== 61 || six.wind !== 10 || six.tide !== "Incoming" || six.wl_anom !== 0.1) fail("6 AM readings: " + JSON.stringify(six));
  if (six.pres !== null || six.cloud !== null || six.tcur !== null) fail("hourly readings that weren't saved should be blank: " + JSON.stringify(six));
  if (six.rain !== 0 || six.sal !== 18 || six.trange !== 1.2) fail("daily readings should stay: " + JSON.stringify(six));
  if (api.spotAt(s, at(0.5), NOON) !== s) fail("a trip just finished uses the readings as they are");
  if (api.tideWord(s, at(4.2)) !== "Slack" || api.tideWord(s, at(20)) !== null) fail("tide direction: slack at a turn, unknown outside the table");
  api.setHIST(null);
  const none = api.spotAt(s, at(6), NOON).conditions;
  if (none.wind !== null || none.temp !== 64) fail("with no saved history the wind is unknown, not noon's: " + JSON.stringify(none));
  if (api.tripTs("2026-12-05", "06:00") !== at(6)) fail("6 AM in Louisiana: " + iso(api.tripTs("2026-12-05", "06:00")));
  if (api.tripTs("2026-07-04", "06:30") !== Date.parse("2026-07-04T11:30:00Z")) fail("summer time");
  if (api.tripTs("2027-03-14", "08:00") !== Date.parse("2027-03-14T13:00:00Z") || api.tripTs("2026-11-01", "08:00") !== Date.parse("2026-11-01T14:00:00Z")) fail("the days the clocks change");
  if (api.tripTs("2026-12-05", "") !== null || api.tripTs("2026-12-05", "25:00") !== null) fail("a missing or bad time is no time");
  if (api.timeTxt("00:05") !== "12:05 AM" || api.timeTxt("13:30") !== "1:30 PM") fail("time wording");
  const L = api.cleanLog({ id: "a", sp: "redfish", spot: "barat", date: "2026-12-05", result: "caught" }, 0), M = api.cleanLog({ id: "b", time: "<b>", at: "x" }, 1), K = api.cleanLog({ id: "c", time: "06:30", at: iso(NOON) }, 2);
  if (L.time !== null || M.time !== null || M.at !== null || K.time !== "06:30" || K.at !== iso(NOON)) fail("the log cleaner should keep good times, drop bad ones and load old catches");
}

// ---- The forecast log: saved once a day, never from old data ----
{
  const { archive } = require("../scripts/archive"), d = fs.mkdtempSync(path.join(os.tmpdir(), "oc-arc-")), to = path.join(d, "log");
  try {
    fs.writeFileSync(path.join(d, "latest.json"), JSON.stringify({ generated: iso(EVENING), spots: [spot("barat")] }));
    fs.writeFileSync(path.join(d, "forecast.json"), JSON.stringify({ generated: iso(EVENING), spots: { barat: fcOf(EVENING) } }));
    const old = archive(d, to, EVENING + 5 * H), a = archive(d, to, EVENING + H), b = archive(d, to, EVENING + H);
    if (!/^skipped/.test(old) || !/^saved: 2026-12-05/.test(a) || !/already/.test(b)) fail("forecast log: " + [old, a, b].join(" | "));
    const z = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(to, "2026", "2026-12-05", "scores.json.gz"))));
    if (!(z.now["barat|redfish"] > 0) || !(z.days["barat|redfish"] || []).length) fail("the forecast log should hold scores and each day's best hours");
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
}

// ---- Tropical storms: an old file never reads as "no storms", names aren't doubled, times are Louisiana's ----
{
  const T = ["tropIsOld", "tropAgo", "tropWhen", "tropName", "tropMph", "tropTip"], api = load(T, { now: NOON, storage: new Map() });
  if (api.tropIsOld(iso(NOON - 1.5 * H)) || !api.tropIsOld(iso(NOON - 4 * H)) || !api.tropIsOld(undefined)) fail("storm info over 3 hours old, or with no time, should count as old");
  if (api.tropAgo(7) !== "7 hours ago" || api.tropAgo(NaN) !== "at an unknown time") fail("storm age wording: " + api.tropAgo(7) + " / " + api.tropAgo(NaN));
  if (api.tropWhen("2021-08-30T00:00:00Z") !== "Sun 7 PM") fail("storm time should be Central: " + api.tropWhen("2021-08-30T00:00:00Z"));
  if (api.tropName("Hurricane Ida") !== "Ida" || api.tropName("Potential Tropical Cyclone Nine") !== "Nine") fail("storm name keeps its type");
  if (api.tropMph(75) !== 85 || api.tropMph(115) !== 130) fail("storm winds should round to 5 mph like NHC's");
  const s = { name: "<b>Hurricane Ida", type: "Hurricane" }, now = api.tropTip(s, [24.8, -86.1, 0, 75, "H", "10:00 AM Sat"]), later = api.tropTip(s, [28, -89.8, 24, 9999, "M", "7:00 AM Sun"]);
  if (!/Category 1 hurricane, 85 mph/.test(now) || /<b>Hurricane Ida/.test(now.slice(3))) fail("storm tip: " + now);
  if (/mph/.test(later) || !/storm's local time/.test(later)) fail("a forecast point with no wind or time (older file): " + later);
}

console.log(bad ? `${bad} problem(s)` : "trust checks OK");
process.exit(bad ? 1 : 0);
