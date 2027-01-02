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
const BAD = /negro|negress|nigg|mulatto|mammy|chinam[ae]n|squaw|\bcoons?\b|\bjews?\b|redskin|half.?breed|dark(e)?y|\bjap\b|gypsy|historical/i;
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
