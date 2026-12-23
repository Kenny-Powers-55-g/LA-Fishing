// The depth tiles (built by scripts/depth_build.py, kept in the LA-Fishing-depth repository: a clone beside this one,
// or DEPTH=dir): sources.json lists every tile that's there, each tile is a 256 px PNG, and every source a tap can
// show has a name and a kind. Skipped when there's no clone.
const fs = require("fs"), path = require("path");
const dir = process.env.DEPTH || path.join(__dirname, "..", "..", "la-fishing-depth");
if (!fs.existsSync(path.join(dir, "sources.json"))) { console.log("depth: no tiles here, skipped"); process.exit(0); }
const m = JSON.parse(fs.readFileSync(path.join(dir, "sources.json"), "utf8"));
const fail = msg => { console.error("depth: " + msg); process.exit(1); };
if (m.datum !== "MLLW" || m.units !== "0.1 ft") fail("datum/units changed: the page reads tenths of a foot below MLLW");
if (!Array.isArray(m.box) || m.box.length !== 4) fail("no box");
if (m.sources[0] !== null || m.sources.length > 256) fail("source 0 must be empty and there can be at most 255 sources");
m.sources.slice(1).forEach((s, i) => { if (!s || !s.n || !["survey", "estimated", "none"].includes(s.k)) fail(`source ${i + 1} has no name or kind`); });
let n = 0;
for (const [z, list] of Object.entries(m.tiles)) for (const [x, y] of list) {
  const f = path.join(dir, z, String(x), y + ".png"), b = fs.readFileSync(f);
  if (b.readUInt32BE(0) !== 0x89504e47 || b.readUInt32BE(16) !== 256 || b.readUInt32BE(20) !== 256) fail(`${z}/${x}/${y} isn't a 256 px PNG`);
  n++;
}
const onDisk = fs.readdirSync(dir).filter(z => /^\d+$/.test(z)).reduce((a, z) => a + fs.readdirSync(path.join(dir, z)).reduce((b, x) => b + fs.readdirSync(path.join(dir, z, x)).length, 0), 0);
if (onDisk !== n) fail(`${onDisk} tiles on disk but ${n} listed`);
console.log(`depth: ${n} tiles, ${m.sources.length - 1} sources ok`);
