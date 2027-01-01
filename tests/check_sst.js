// Checks the Sea temperature layer (sst* in app.js): NASA's colours turn back into the right degrees, a colour that isn't
// NASA's is never given a temperature, the key's numbers match the colours drawn, ragged steps are smoothed but a real edge
// isn't, and what a tap says, with the gauge's reading close to shore. Run with: node tests/check_sst.js
let bad = 0;
const ok = (c, m) => { if (!c) { bad++; console.error("FAIL: " + m); } };
const api = require("../scripts/scoring")(["SST_NASA", "SST_KEY", "sstF", "sstScale", "sstRgb", "sstSmooth", "sstTapHTML", "sstKeyHTML"],
  { globals: { setTimeout: () => 0, clearTimeout() {} } });
const near = (a, b, t = 0.02) => Math.abs(a - b) <= t, f = c => c * 1.8 + 32;

// Rows copied from NASA's published colour map (GHRSST_Sea_Surface_Temperature.xml v1.3): each colour's range in °C
ok(api.SST_NASA.length === 215 * 6 && api.SST_KEY.size === 215, "215 different NASA colours");
for (const [r, g, b, lo, hi] of [[45, 0, 28, 0, .15], [30, 26, 90, 8.55, 8.7], [31, 35, 102, 9.15, 9.3], [35, 164, 133, 17.55, 17.7], [27, 165, 72, 18, 18.15]])
  ok(near(api.sstF(r, g, b), f((lo + hi) / 2)), `${r},${g},${b} is ${lo} to ${hi} C, got ${api.sstF(r, g, b)} F`);
ok(near(api.sstF(36, 164, 132), f(17.625)), "a colour the browser nudged by 1 still reads");
ok(Number.isNaN(api.sstF(255, 255, 255)) && Number.isNaN(api.sstF(200, 0, 255)), "a colour that isn't NASA's has no temperature");

// Winter: cold bays, and most of the water between 70 and 76
const winter = [...Array(4000)].map((_, i) => i < 800 ? 54 + i / 50 : 70 + (i - 800) / 3200 * 6), s = api.sstScale(winter.concat(NaN));
ok(s.lo > 53 && s.hi <= 76, "the scale covers that day's water");
for (let t = 55; t < 76; t += .5) ok(s.pos(t) > s.pos(t - .5), `warmer is always further along the key (${t})`);
ok(s.pos(76) - s.pos(70) > .4, "the offshore water gets a good share of the colours");
ok(s.ticks.length >= 4 && s.ticks.every(([t, p]) => near(p, s.pos(t), 1e-9) && String([...s.lut.slice(t * 30, t * 30 + 3)]) === String(api.sstRgb(p))), "each number on the key sits at the colour drawn for it");
const flat = api.sstScale([...Array(500)].map((_, i) => 86 + i / 500));
ok(near(flat.hi - flat.lo, 6, .001), "a one-degree day isn't stretched over every colour");
ok(api.sstScale([70, NaN]) === null, "too few readings: no scale");

// A 0.27 step is smoothed; a 2 degree edge and a gap stay
const a = new Float32Array(65536).fill(NaN);
for (let y = 100; y < 120; y++) for (let x = 100; x < 120; x++) a[y * 256 + x] = x < 106 ? 70 : x < 112 ? 70.27 : 72.27;
const o = api.sstSmooth(a), at = x => o[110 * 256 + x];
ok(at(105) > 70.02 && at(106) < 70.25, "the step is softened");
ok(near(at(112), 72.27) && near(at(111), 70.27), "the edge stays sharp");
ok(Number.isNaN(at(99)) && Number.isNaN(at(120)), "no reading is made up where there's none");

// The tap
const S = { date: new Date(Date.now() - 864e5).toISOString().slice(0, 10), scale: s }, ll = { lat: 29.3, lng: -89.95 };
const v = { f: 61, lo: { f: 60.5, mi: 3, dir: "N" }, hi: { f: 64.2, mi: 8.4, dir: "S" } };
const spot = (src, extra = {}) => ({ spots: [{ name: "Bay <b>", zone: "inshore", lat: 29.27, lon: -89.95, conditions: { temp: 58 }, quality: { sources: { temp_f: { source: src, age_min: 30, distance_mi: 1, ...extra } } } }] });
const g = api.sstTapHTML(v, S, ll, spot("usgs:1"));
ok(/61 °F/.test(g) && /warmest 64 °F 8 mi S/.test(g) && !/coolest/.test(g), "temperature, and the warmer water: " + g);
ok(/Bay &lt;b&gt; read 58 °F/.test(g), "the gauge, with its name escaped");
ok(!/gauge/.test(api.sstTapHTML(v, S, ll, spot("estimated from air temperature"))), "an estimate isn't called a gauge");
ok(!/gauge/.test(api.sstTapHTML(v, S, ll, spot("usgs:1", { distance_mi: 21 }))) && !/gauge/.test(api.sstTapHTML(v, S, ll, spot("usgs:1", { age_min: 900 }))), "nor is a far or old one used");
ok(/About the same/.test(api.sstTapHTML({ f: 61, lo: v.lo, hi: { f: 61.4, mi: 2, dir: "E" } }, S, ll, null)), "even water says so");
ok(/days old/.test(api.sstKeyHTML({ ...S, date: new Date(Date.now() - 5 * 864e5).toISOString().slice(0, 10) })), "an old map says how old");

if (bad) process.exit(1);
console.log("sst: ok");
