// The map's Water color layer: NASA's rainbow colors turned back into chlorophyll, cloud gaps filled from earlier days,
// and the pictures to combine. Run with: node tests/check_watercolor.js
const load = require("../scripts/scoring");
const a = load(["chlStep", "chlVal", "chlIx", "chlClean", "chlMerge", "chlPick", "chlUseful", "chlWord"]);
let bad = 0;
const ok = (c, m) => { if (!c) { bad++; console.error("FAIL: " + m); } };

// 1. Colors from NASA's own table (gibs.earthdata.nasa.gov/colormaps/v1.3/VIIRS_Chlorophyll.xml, the same for PACE and MODIS): [rgb, low, high]
for (const [c, lo, hi] of [[[111, 0, 144], .0139, .0143], [[27, 0, 228], .0323, .0333], [[0, 26, 255], .0491, .0506], [[0, 101, 255], .0748, .0771], [[0, 255, 151], .264, .272],
  [[80, 255, 0], .613, .632], [[192, 255, 0], .934, .962], [[255, 231, 0], 1.422, 1.465], [[255, 119, 0], 3.297, 3.398], [[255, 7, 0], 7.647, 7.881], [[195, 0, 0], 11.646, 12.001]]) {
  const v = a.chlVal(a.chlStep(...c));
  ok(v >= lo * .995 && v <= hi * 1.005, `rgb(${c}) read as ${v.toFixed(4)}, NASA says ${lo}-${hi}`);
}
ok(a.chlStep(128, 128, 128) === 0, "grey isn't on the scale");

// 2. A lone pixel and a below-range reading are dropped; a solid patch stays
const n = 8, px = new Uint8Array(n * n * 4), put = (x, y, c) => px.set([...c, 255], (y * n + x) * 4);
put(1, 1, [255, 119, 0]); for (let y = 4; y < 8; y++) for (let x = 4; x < 8; x++) put(x, y, [80, 255, 0]); put(5, 1, [147, 0, 108]);
const t = a.chlClean(px, n);
ok(!t.a[n + 1], "a lone pixel should go"); ok(!t.a[n + 5], "a below-range reading should go"); ok(t.a[5 * n + 5] > 0, "a solid patch should stay");

// 3. The newest clear day wins, an older one fills the gap, and each pixel knows its day
const flat = (v, gap) => ({ a: Uint8Array.from({ length: n * n }, (_, i) => gap(i % n) ? 0 : v) });
const m = a.chlMerge([flat(100, x => x < 4), null, flat(200, () => false)], n);
ok(m.a[7] === 100 && m.from[7] === 1, "the newest day should be on top"); ok(m.a[0] === 200 && m.from[0] === 3, "an older day should fill the gap");

// 4. Newest first, PACE over NOAA on the same day, nothing more than 4 days older than the newest
const P = (id, date) => ({ id, date }), N = "VIIRS_NOAA21_Chlorophyll_a", O = "OCI_PACE_Chlorophyll_a";
const k = a.chlPick([P(N, "2026-12-31"), P(O, "2026-12-26"), P(O, "2026-12-31"), P(N, "2026-12-27")]);
ok(k.map(p => p.id.slice(0, 3) + p.date.slice(8)).join() === "OCI31,VII31,VII27", "wrong pictures or order: " + JSON.stringify(k));
ok(a.chlPick([]).length === 0, "no pictures, no list");

const big = (v, f) => ({ a: Uint8Array.from({ length: 65536 }, (_, i) => f(i) ? v : 0) });
const u = a.chlUseful([{ id: "a", date: "3", l: [big(9, i => i < 3e4), null] }, { id: "b", date: "2", l: [big(9, i => i < 30300), null] }, { id: "c", date: "1", l: [big(9, () => true), null] }]);
ok(u.map(p => p.id).join() === "a,c" && !("l" in u[0]), "a picture that adds almost nothing should be left out");

// 5. The words match the spot panel's bands
ok([.1, .6, 2, 4, 7, 15].map(v => a.chlWord(v)[1]).join("|") === "blue, very clear|blue|blue-green|green|green-brown|brown", "wrong words");

console.log(bad ? `${bad} problem(s)` : "water color OK");
process.exit(bad ? 1 : 0);
