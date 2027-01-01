// The plan: which spots are put forward for where you launch and what you fish from, and the facts it shows with them.
// None of it may change a score.
const fs = require("fs"), path = require("path");
const load = require("../scripts/scoring");
const store = new Map();
const api = load(["ACCESS", "TOWNS", "AREAS", "NICK", "SP", "areaOf", "homeTown", "homeOf", "homeName", "nearHome", "fitsYou", "shutOn", "fishFinds", "findIn", "bbRank", "bestCandidates", "score", "setDATA", "waterFor", "satQuad", "satWhen", "satCloseUrl", "BASES", "ctDay", "ctKeyStart", "milesJS"], { storage: store });
let bad = 0; const fail = m => { bad++; console.error("FAIL " + m); }, ok = (x, m) => { if (!x) fail(m); };
const cfg = fs.readFileSync(path.join(__dirname, "..", "oc_ingest", "config.py"), "utf8");
const spots = [...cfg.matchAll(/\{"id": "(\w+)"[\s\S]*?"lat": ([-\d.]+), "lon": ([-\d.]+)([\s\S]*?)(?=\n {4}\{"id"|\n\])/g)].map(m => ({ id: m[1], lat: +m[2], lon: +m[3], surf: /"surf": True/.test(m[4]) }));
ok(spots.length > 70, `only ${spots.length} spots read from config.py`);
// The page's list of places matches the spots the site really has
for (const k in api.ACCESS) ok(spots.some(s => s.id === k), `ACCESS has ${k}, which isn't a spot`);
for (const s of spots) ok(!!(api.ACCESS[s.id] || {}).surf === s.surf, `${s.id}: surf is ${s.surf} in config.py but not on the page`);
for (const k in api.ACCESS) ok(api.ACCESS[k].bank, `${k} has no words for the plan`);
for (const k in api.NICK) ok(api.SP[k], `nicknames for an unknown fish ${k}`);
ok(new Set(api.TOWNS.map(t => t.k)).size === api.TOWNS.length, "two towns share a key");
for (const t of api.TOWNS) ok(t.lat > 28.9 && t.lat < 33.1 && t.lon > -94.1 && t.lon < -88.9, `${t.n} isn't in Louisiana`);
// Boats never get a beach; no boat only gets places with known bank access; closed places go to nobody
const jul = Date.parse("2027-07-10T17:00:00Z"), jan = Date.parse("2027-01-10T18:00:00Z"), S = id => ({ id, zone: "inshore" });
for (const b of ["small", "mid", "large"]) { store.set("boat", b); for (const s of spots) if (s.surf) ok(!api.fitsYou(S(s.id), jul), `${b} boat sent to ${s.id}`); ok(api.fitsYou(S("lafitte"), jul), "a boat can't fish Lafitte"); ok(api.fitsYou(S("rockefeller"), jan), "the closed road keeps boats out of Rockefeller"); }
store.set("boat", "none");
ok(api.fitsYou(S("elmers"), jul), "no boat: Elmer's Island missing"); ok(!api.fitsYou(S("fourchonbeach"), jul), "no boat: sent to the closed Fourchon Beach"); ok(!api.fitsYou(S("chandeleur"), jul), "no boat: sent to the Chandeleurs"); ok(!api.fitsYou({ id: "off40", zone: "offshore" }, jul), "no boat: sent offshore");
ok(!api.fitsYou(S("cameron"), jul), "no boat: sent to the closed Cameron pier");
ok(!api.fitsYou(S("rockefeller"), jan) && api.fitsYou(S("rockefeller"), jul), "Price Lake Road's winter closure is ignored");
ok(api.fitsYou({ id: "u1", user: true }, jul), "your own pins are never left out");
// Home town: its area, distances from it, and offshore spots within reach
store.set("boat", "small"); store.set("oc-home", "houma");
const cond = { temp: 62, sal: 14, wind: 6, clar: "Stained", tide: "Incoming", trange: 1, wave: .5, pres: "Steady", cloud: 30, dtemp: 0, front: 0, rain: 0, wl_anom: 0 }, sp = (id, lat, lon, x = {}) => ({ id, name: id, lat, lon, zone: "inshore", alerts: [], quality: {}, conditions: { ...cond }, ...x });
const near = [["lafitte", 29.67, -90.11], ["cocodrie", 29.25, -90.66], ["dulac", 29.38, -90.71], ["leeville", 29.25, -90.21], ["houma", 29.58, -90.72], ["pac", 29.43, -90.44]].map(a => sp(...a));
const data = { generated: new Date().toISOString(), spots: [...near, sp("gibeach", 29.235, -90), sp("calc", 29.9, -93.3), sp("off90", 28.3, -90.7, { zone: "offshore" }), sp("offw", 27.9, -94, { zone: "offshore" })] };
api.setDATA(structuredClone(data));
ok(api.homeName("terr") === "Houma" && api.homeName("sw") !== "Houma", "the home town isn't behind its own area only");
ok(!api.nearHome(data.spots[7], "terr"), "Calcasieu is near Houma"); ok(api.nearHome(data.spots[0], "terr"), "Lafitte isn't near Houma");
ok(api.nearHome(data.spots[8], "terr") && !api.nearHome(data.spots[9], "terr"), "offshore spots aren't picked by the run from the home port");
const list = api.bbRank("redfish", "terr", "now"); ok(list.length >= 4 && !list.some(o => ["gibeach", "calc"].includes(o.x.id)), `Houma list: ${list.map(o => o.x.id)}`);
for (const o of list) { const v = api.score("redfish", o.x).total; ok(o.v === v, `${o.x.id}: the plan shows ${o.v}, the score is ${v}`); }
ok(list.every(o => Math.abs(o.mi - api.milesJS(29.596, -90.719, o.x.lat, o.x.lon)) < .01), "distances aren't from Houma");
// "Can I get in?": a front in the days ahead, only where the tide matters
{ const day = api.ctDay(Date.now() + 2 * 864e5), t = new Date(api.ctKeyStart(day) + 9 * 36e5).toISOString(), f = [{ t, nwind: 24 }];
  const m = api.waterFor(sp("a", 29.3, -90.6, { fronts: f }), day); ok(m && m.lv === 1 && /drain/.test(m.txt), "a front that day isn't mentioned");
  const c = api.waterFor(sp("a", 29.3, -90.6, { fronts: [] }), day); ok(c && c.lv === 2, "no front that day isn't said");
  ok(api.waterFor(sp("a", 32, -93, { fronts: f, quality: { not_applicable: ["tide"] } }), day) === null, "a lake is told the marsh will drain"); }
// Local names
for (const [q, k] of [["reds", "redfish"], ["specks", "trout"], ["sac-a-lait", "crappie"], ["sac a lait", "crappie"], ["white perch", "crappie"], ["green trout", "bass"], ["goujon", "catfish"], ["lemonfish", "cobia"], ["ling", "cobia"], ["brim", "bream"], ["gou", "gaspergou"], ["Dorado", "mahi"]]) ok(api.fishFinds(k, q), `"${q}" doesn't find ${k}`);
ok(!api.fishFinds("bass", "zzz") && !api.fishFinds("bass", ""), "search matches nothing it should");
// Satellite map: the photo's date, one picture of a sane size, tiles that can be saved, and hosts the page lets in
{ const at = t => ({ attributes: { acquisition_date: t } });
  ok(api.satWhen({ features: [at(Date.parse("2023-04-30")), at(Date.parse("2023-05-01"))] }) === "May 2023", "photo date: not the newest, or off by a day");
  ok(api.satWhen({ features: [] }) === "" && api.satWhen({ features: [at(null)] }) === "", "a photo date made up from nothing");
  ok(api.satQuad(29.263, -89.957) === api.satQuad(29.3, -89.94) && api.satQuad(29.263, -89.957) !== api.satQuad(29.263, -89.93), "photo blocks are 1/16 degree");
  const size = (w, h, d) => /size=(\d+),(\d+)/.exec(api.satCloseUrl({ x: 1, y: 2 }, { x: 3, y: 4 }, w, h, d)).slice(1).map(Number);
  ok(String(size(400, 800, 3)) === "800,1600", "phone close-up isn't drawn at twice the screen's size"); { const [w, h] = size(3000, 1800, 2); ok(w * h < 2.6e6, `close-up too big: ${w}x${h}`); }
  const root = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8"), csp = root("map.html"), tile = new RegExp(/TILE_RE = \/(.*)\/;/.exec(root("sw.js"))[1]);
  ok(tile.test("https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/15/1/2"), "saved photo tiles aren't read back with no signal"); ok(api.BASES.sat.save === 16, "saving would ask for photo tiles that don't exist");
  for (const d of ["img-src", "connect-src"]) for (const h of ["basemap", "imagery"]) ok(new RegExp(`${d} [^;]*https://${h}\\.nationalmap\\.gov`).test(csp), `${d} blocks ${h}.nationalmap.gov`); }
console.log(bad ? `${bad} problem(s)` : "plan OK"); process.exit(bad ? 1 : 0);
