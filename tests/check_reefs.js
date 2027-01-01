// The Artificial reefs map layer (app.js): labels from reefs.json read into plain words, today's file without
// "materials" or "port_nm" still works, and the grouping keeps every reef and keeps symbols apart.
const fs = require("fs"), path = require("path"), assert = require("assert");
const src = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");
const a = src.indexOf("const REEF_DEEP_FT"), b = src.indexOf("const REEF_DOME");
assert(a > 0 && b > a, "reef code not found in app.js");
const { reefInfo, reefFish, reefGroups } = new Function(src.slice(a, b) + ";return{reefInfo,reefFish,reefGroups}")();
const d = { port_nm: { "Eugene Island 276": 74 }, materials: ["Concrete Culverts"] };

let r = reefInfo([28.42, -91.46, 'Eugene Island 276, Cocodrie: EI-256 "A" (Base) (180 ft) · LDWF offshore reef'], d);
assert.deepStrictEqual([r.name, r.where, r.nm, r.depth, r.deep, r.kind, r.made],
  ["Eugene Island 276", "Cocodrie", 74, 180, true, "Offshore reef", "Sunken oil or gas platform, EI-256 A (base)"]);
assert(/red snapper/.test(reefFish(r)) && !/speckled/.test(reefFish(r)));
assert.strictEqual(reefInfo([1, 2, 'Eugene Island 276, Cocodrie: EI-256 "A" (180 ft) · LDWF offshore reef'], {}).nm, null);
r = reefInfo([30.3, -90.1, "St. Tammany (west), Lake Pontchartrain: Reef Balls · LDWF inshore reef"], d);
assert.deepStrictEqual([r.name, r.where, r.depth, r.deep, r.made], ["St. Tammany (west)", "Lake Pontchartrain", null, false, "Reef balls"]);
assert(/speckled trout/.test(reefFish(r)));
r = reefInfo([30, -88.5, "FH-13 (85 ft)", 0], d);
assert.deepStrictEqual([r.name, r.depth, r.deep, r.ldwf, r.made], ["FH-13", 85, false, false, "Concrete Culverts"]);
assert.strictEqual(reefInfo([30, -88, "Pmid 04-186 (102 ft)"], {}).name, "Pyramid 04-186");
assert.strictEqual(reefInfo([30, -88, null], {}).name, "Artificial reef");

const pts = []; for (let i = 0; i < 2000; i++) pts.push([(i * 7919) % 900, (i * 104729) % 700]);
const gs = reefGroups(pts, 32);
assert.strictEqual(new Set(gs.flat()).size, pts.length); assert.strictEqual(gs.flat().length, pts.length);
for (let i = 0; i < gs.length; i++) for (let j = 0; j < i; j++)
  assert(Math.hypot(pts[gs[i][0]][0] - pts[gs[j][0]][0], pts[gs[i][0]][1] - pts[gs[j][0]][1]) >= 32, "symbols overlap");
console.log("reefs: ok");
