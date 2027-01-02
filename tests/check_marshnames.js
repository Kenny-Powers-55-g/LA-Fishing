// The names on the marsh map: marsh/names.json is well formed (most important first, inside the map, no slurs, no
// "(historical)"), the waters anglers ask for are there and in the right place, the file stays small, and the page's
// own code reads it and lays a name along a channel the right way up. Run with: node tests/check_marshnames.js
const fs = require("fs"), path = require("path"), zlib = require("zlib"), assert = require("assert");
const root = path.join(__dirname, ".."), file = path.join(root, "marsh/names.json"), raw = fs.readFileSync(file), d = JSON.parse(raw);
const { marshNamesRead, marshLine, marshAlong, marshName, marshWith, mercX, mercY, MARSH_NAMES, TOWNS } = require("../scripts/scoring")(
  ["marshNamesRead", "marshLine", "marshAlong", "marshName", "marshWith", "mercX", "mercY", "MARSH_NAMES", "TOWNS"]);

const gz = zlib.gzipSync(raw, { level: 9 }).length;
assert(gz < 200 * 1024, `names.json is ${gz} bytes gzipped`);
assert(d.n.length > 3000, `only ${d.n.length} names`);
assert(MARSH_NAMES.length >= 18, "the built-in names show when the file can't load");
const BAD = /negro|negress|nigg|mulatto|mammy|chinam[ae]n|squaw|\bjews?\b(?!-harp)|redskin|half.?breed|dark(e)?y|\bjap\b|gypsy|historical/i;
let last = 0;
for (const f of ["s", "k", "w", "p"]) assert.equal(d[f].length, d.n.length, `list ${f} is as long as the names`);
for (const [i, n] of d.n.entries()) {
  const s = d.s[i], k = d.k[i], place = d.p[i], size = d.w[i];
  assert(n && n === n.trim() && n.length < 50, `name ${JSON.stringify(n)}`);
  assert(!BAD.test(n), `must not be shown: ${n}`);
  assert(s >= 60 && s <= 160 && s >= last, `${n}: start zoom ${s} after ${last}`); last = s;
  assert([0, 1, 2].includes(k), `${n}: kind ${k}`);
  assert(size >= 0 && size < 60000, `${n}: size ${size}`);
  for (const l of place.split(" ")) for (const [la, lo] of marshLine(l, d.q)) assert(la > 28 && la < 33.6 && lo > -94.9 && lo < -88, `${n}: ${la},${lo}`);
}

// [name, lat, lon, miles allowed]
const WANT = JSON.parse(fs.readFileSync(path.join(__dirname, "marshnames_known.json"), "utf8"));
const L = marshNamesRead(d), deg = e => e.p.flatMap(p => [...p.x].map((x, i) => [Math.atan(Math.sinh(Math.PI * (1 - 2 * p.y[i]))) * 180 / Math.PI, x * 360 - 180]));
for (const [n, la, lo, mi] of WANT) {
  const hit = L.filter(e => e.n === n).some(e => { const q = deg(e), c = Math.cos(la * Math.PI / 180);
    return q.some(([a, b], i) => { const p = q[i + 1] || [a, b], dx = (p[1] - b) * c, dy = p[0] - a, t = Math.max(0, Math.min(1, (((lo - b) * c) * dx + (la - a) * dy) / (dx * dx + dy * dy || 1)));
      return Math.hypot(a + t * dy - la, b * c + t * dx - lo * c) * 69 <= mi; }); });
  assert(hit, `${n} is missing or not near ${la}, ${lo}`);
}

// Reservoirs keep their own name: it shows from the zoom given at the latest, and no river or bayou is named across the lake
const LAKES = [["Toledo Bend", 8, 31.53, -93.75], ["Toledo Bend", 8, 31.78, -93.84], ["Caddo Lake", 9, 32.711, -94.02], ["Lake Bistineau", 9, 32.405, -93.419], ["Bayou D'Arbonne Lake", 9, 32.757, -92.429],
  ["Catahoula Lake", 9, 31.5, -92.134], ["Black Lake", 9, 31.904, -93.004], ["Cross Lake", 9, 32.508, -93.86], ["Lake Claiborne", 9, 32.76, -92.963], ["Caney Creek Reservoir", 9, 32.241, -92.529],
  ["False River", 10, 30.688, -91.437], ["Lake Verret", 10, 29.884, -91.152], ["Lake Concordia", 10, 31.655, -91.521], ["Henderson Lake (Lake Bigeux)", 10.5, 30.328, -91.753], ["Lake Fausse Pointe", 11, 29.964, -91.599],
  ["Lake Palourde", 11, 29.721, -91.138], ["Poverty Point Reservoir", 11, 32.514, -91.49], ["Vernon Lake", 11, 31.19, -93.361], ["Lake Bruin", 11, 32.006, -91.222], ["Larto Lake", 11.5, 31.381, -91.914],
  ["Kincaid Reservoir", 11.5, 31.275, -92.624], ["Cotile Lake", 11.5, 31.317, -92.734], ["Bundick Lake", 11.5, 30.74, -93.103], ["Lake Saint Joseph", 12, 32.032, -91.199], ["Lake Chicot", 12, 30.805, -92.273]];
const flat = (la, lo) => [mercX(lo), mercY(la)], far = (e, [x, y]) => Math.min(...e.p.flatMap(p => [...p.x].map((_, i) => {       // miles from a name's line or point
  const j = Math.min(i + 1, p.x.length - 1), dx = p.x[j] - p.x[i], dy = p.y[j] - p.y[i], t = Math.max(0, Math.min(1, ((x - p.x[i]) * dx + (y - p.y[i]) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p.x[i] + t * dx - x, p.y[i] + t * dy - y); }))) * 24901 * .855;
for (const [n, z, la, lo] of LAKES) {
  const q = flat(la, lo), e = L.find(e => e.n === n && e.k === 0 && far(e, q) < 1);
  assert(e, `${n} isn't named on the lake at ${la}, ${lo}`);
  assert(e.s <= z, `${n} starts at ${e.s}, not by ${z}`);
  const r = L.find(e => e.k === 1 && /\b(river|bayou|creek)\b/i.test(e.n) && far(e, q) < .15);
  assert(!r, `${r && r.n} is named across ${n}`);
}
for (const n of ["Bayou Saint John", "Schooner Bayou"]) assert(L.some(e => e.n === n), `${n} is missing`);   // wide bayous aren't lakes
// The same anywhere: inside a lake, bay or sound (a circle round its name, out towards its nearest shore) only charted ways through are named
const CHARTED = /\b(canal|channel|waterway|pass|passe|cut|cutoff|cut-off|coupe|rigolets?|outlet|inlet|ditch|chute)\b/i;
const wide = L.filter(e => e.k === 0 && e.w >= 600 && e.n !== "Gulf" && !/\bBar$/.test(e.n) && !CHARTED.test(e.n)), out = [];
for (const e of L) if (e.k === 1 && !CHARTED.test(e.n) && e.n !== "Irish Bayou") for (const b of wide) {
  const x = b.p[0].x[0], y = b.p[0].y[0], r = b.w * .8 / 1609;
  if (e.x1 < x - .001 || e.x0 > x + .001 || e.y1 < y - .001 || e.y0 > y + .001) continue;
  if (far(e, [x, y]) < r) out.push(`${e.n} in ${b.n}`);
}
assert(!out.length, `named out in open water: ${out.slice(0, 12).join("; ")} (${out.length})`);
assert(L.filter(e => e.n === "Tchefuncte River").every(e => far(e, flat(30.25, -90.15)) > 5), "the Tchefuncte runs out into Lake Pontchartrain");
const sabine = L.filter(e => e.n === "Sabine River");
for (const la of [31.25, 31.4, 31.53, 31.7, 31.85]) for (const e of sabine) assert(far(e, flat(la, la < 31.45 ? -93.63 : -93.79)) > 1, `Sabine River runs up Toledo Bend at ${la}`);

// The big rivers are named again and again along their length, the Atchafalaya down through the basin too
const along = (n, z, w, [n1, w1, s1, e1]) => { const W = 256 * 2 ** z, [x0, y0] = flat(n1, w1), [x1, y1] = flat(s1, e1);
  return L.filter(e => e.n === n && e.s <= z).flatMap(e => e.p.flatMap(p => marshAlong(p, W, w, x0 * W, y0 * W, (x1 - x0) * W, (y1 - y0) * W))).filter(g => g.some(([x, y]) => x > 0 && y > 0 && x < (x1 - x0) * W && y < (y1 - y0) * W)).length; };
const state = [33, -92.2, 29, -89], basin = [30.28, -91.8, 29.72, -91.2];
assert(along("Mississippi River", 9, 125, state) >= 3, "the Mississippi at zoom 9");
assert(along("Mississippi River", 10, 125, state) >= 6, "the Mississippi at zoom 10");
assert(along("Atchafalaya River", 9, 130, [31.1, -92, 29.7, -91.2]) >= 1, "the Atchafalaya at zoom 9");
assert(along("Atchafalaya River", 10, 130, [31.1, -92, 29.7, -91.2]) >= 2, "the Atchafalaya at zoom 10");
assert(along("Atchafalaya River", 11, 130, basin) >= 2, "the Atchafalaya through the basin at zoom 11");

// The owner's choice, January 2027: of 38 names first held back, these 21 are shown and the other 17 are not (BAD, above)
const YES = [["Bay Coon Road", 29.165, -90.675], ["Coon Bayou", 32.34, -91.141], ["Coon Bayou", 30.211, -91.381], ["Coon Bayou", 29.995, -93.79], ["Coon Branch", 30.709, -90.56], ["Coon Branch", 31.357, -93.36],
  ["Coon Branch", 30.978, -93.113], ["Coon Branch", 32.108, -93.623], ["Coon Branch", 30.663, -93.668], ["Coon Fork", 30.564, -89.962], ["Coon Gully", 30.269, -93.172], ["Coon Gully", 30.173, -93.567],
  ["Coon Island", 30.214, -93.276], ["Coon Island", 32.467, -92.199], ["Coon Island Lake", 31.977, -91.073], ["Coon Lake", 31.627, -91.429], ["Coon Lake", 31.861, -91.645], ["Coon Outside Pond", 29.252, -89.181],
  ["Coon Slough", 31.852, -93.235], ["Coons Creek", 31.627, -91.977], ["Jews-harp Lake", 30.978, -92.124]];
// (a creek is named halfway along, up to 4 miles from its mouth)
const shown = YES.map(([n, la, lo]) => { const e = L.filter(e => e.n === n).sort((a, b) => far(a, flat(la, lo)) - far(b, flat(la, lo)))[0]; assert(e && far(e, flat(la, lo)) < 4, `${n} near ${la}, ${lo} is missing`); return e; });
assert.equal(L.filter(e => /\bcoons?\b|jews-harp/i.test(e.n)).length, 21, "the 21 names the owner asked for");
assert(shown[0].s <= 11, "Bay Coon Road shows from zoom 11");
for (const n of ["Negro Bayou", "Bay Negresse", "Chinaman Bayou", "Mulatto Bayou", "Mammy Judy Bayou", "Jews Creek", "Free Negro Point"]) assert(BAD.test(n) && !d.n.includes(n), `${n} must not be shown`);

// A channel's name: along the line, never upside down, and not on a stretch too crooked to read along
const W = 256 * 2 ** 12, line = pts => marshName("x", 10, 1, 0, [pts]).p[0], x0 = mercX(-90.5) * W, y0 = mercY(29.6) * W;
for (const pts of [[[29.5, -90.5], [29.5, -90.3]], [[29.5, -90.3], [29.5, -90.5]], [[29.5, -90.4], [29.3, -90.4]], [[29.3, -90.3], [29.5, -90.5]]]) {
  const g = marshAlong(line(pts), W, 90, x0 - 50, y0 - 50, 900, 1400);
  assert(g.length, "a straight channel gets its name");
  for (const s of g) for (const [, , a] of s) assert(a > -Math.PI / 2 && a <= Math.PI / 2, `angle ${a}`);
}
assert(marshAlong(line([[29.5, -90.5], [29.5, -90.2]]), W * 4, 90, x0 * 4 - 50, y0 * 4, 3000, 2000).length >= 3, "a long channel repeats its name");
const zig = Array.from({ length: 60 }, (_, i) => [29.5 + (i % 2) * .02, -90.5 + i * .002]);
assert.equal(marshAlong(line(zig), W, 90, x0 - 50, y0 - 50, 900, 1400).length, 0, "no name on a zigzag");
assert.equal(marshAlong(line([[29.5, -90.5], [29.5, -90.49]]), W, 90, x0 - 50, y0 - 50, 900, 1400).length, 0, "no name longer than its channel");

// Towns join in, in order of start zoom
const all = marshWith(L, TOWNS);
assert.equal(all.length, L.length + TOWNS.length);
assert(all.every((e, i) => !i || e.s >= all[i - 1].s - .5), "in order of start zoom");
console.log(`marsh names: ok (${d.n.length} names, ${Math.round(gz / 1024)} KB gzipped)`);
