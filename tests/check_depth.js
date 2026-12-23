// The depth tiles (built by scripts/depth_build.py, kept in the LA-Fishing-depth repository: a clone beside this one,
// or DEPTH=dir). index.json lists every region folder that's there; each region's box is its grid cell (id = the
// south-west corner, w9025n2915 = 90.25 W 29.15 N, 0.45 x 0.40 degrees); its sources.json lists every tile in the
// folder; each tile is a 256 px PNG; every source a tap can show has a name and a kind. Skipped when there's no clone.
// The older single-folder layout (sources.json at the top, no index.json) is checked as one region.
const fs = require("fs"), path = require("path");
const dir = process.env.DEPTH || path.join(__dirname, "..", "..", "la-fishing-depth");
const has = f => fs.existsSync(path.join(dir, f));
if (!has("index.json") && !has("sources.json")) { console.log("depth: no tiles here, skipped"); process.exit(0); }
const fail = msg => { console.error("depth: " + msg); process.exit(1); };
const read = f => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));

let regions;
if (has("index.json")) {
  const idx = read("index.json");
  if (idx.datum !== "MLLW" || idx.units !== "0.1 ft") fail("index datum/units changed: the page reads tenths of a foot below MLLW");
  regions = idx.regions.map(r => r.id);
  const folders = fs.readdirSync(dir).filter(d => fs.existsSync(path.join(dir, d, "sources.json")));
  const missing = folders.filter(d => !regions.includes(d)), gone = regions.filter(d => !folders.includes(d));
  if (missing.length) fail(`region folders not in index.json (run depth_build.py index): ${missing.join(", ")}`);
  if (gone.length) fail(`index.json lists missing regions: ${gone.join(", ")}`);
  for (const r of idx.regions) {
    const m = /^w(\d{4})n(\d{4})$/.exec(r.id);
    if (!m) fail(`${r.id} isn't a grid id`);
    const [w, s, e, n] = r.box, near = (a, b) => Math.abs(a - b) < 1e-6;
    if (!near(w, -m[1] / 100) || !near(s, m[2] / 100) || !near(e - w, 0.45) || !near(n - s, 0.40)) fail(`${r.id}: box ${r.box} isn't its grid cell`);
    if (read(path.join(r.id, "sources.json")).box.some((v, i) => !near(v, r.box[i]))) fail(`${r.id}: index box differs from sources.json`);
  }
} else regions = [""];

let n = 0, nsrc = 0;
for (const id of regions) {
  const rd = path.join(dir, id), m = JSON.parse(fs.readFileSync(path.join(rd, "sources.json"), "utf8")), at = id || "(top)";
  if (m.datum !== "MLLW" || m.units !== "0.1 ft") fail(`${at}: datum/units changed`);
  if (!Array.isArray(m.box) || m.box.length !== 4) fail(`${at}: no box`);
  if (m.sources[0] !== null || m.sources.length > 256) fail(`${at}: source 0 must be empty and there can be at most 255 sources`);
  m.sources.slice(1).forEach((s, i) => { if (!s || !s.n || !["survey", "estimated", "none"].includes(s.k)) fail(`${at}: source ${i + 1} has no name or kind`); });
  let listed = 0;
  for (const [z, list] of Object.entries(m.tiles)) for (const [x, y] of list) {
    const f = path.join(rd, z, String(x), y + ".png");
    if (!fs.existsSync(f)) fail(`${at}: ${z}/${x}/${y} is listed but missing`);
    const b = fs.readFileSync(f);
    if (b.readUInt32BE(0) !== 0x89504e47 || b.readUInt32BE(16) !== 256 || b.readUInt32BE(20) !== 256) fail(`${at}: ${z}/${x}/${y} isn't a 256 px PNG`);
    listed++;
  }
  const onDisk = fs.readdirSync(rd).filter(z => /^\d+$/.test(z)).reduce((a, z) => a + fs.readdirSync(path.join(rd, z)).reduce((b, x) => b + fs.readdirSync(path.join(rd, z, x)).length, 0), 0);
  if (onDisk !== listed) fail(`${at}: ${onDisk} tiles on disk but ${listed} listed`);
  n += listed; nsrc += m.sources.length - 1;
}
console.log(`depth: ${regions.length} region(s), ${n} tiles, ${nsrc} sources ok`);
