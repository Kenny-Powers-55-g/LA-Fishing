// The "Grass beds" layer: grass.json is well formed (Louisiana only, every bed with a kind we describe and a photo
// year, no river-sized polygon), and a tap names the right bed, in the file's current and older ([kind, polygons]) form.
const fs = require("fs"), path = require("path"), assert = require("assert");
const root = path.join(__dirname, ".."), app = fs.readFileSync(path.join(root, "app.js"), "utf8");
const cut = (a, b) => { const i = app.indexOf(a), j = app.indexOf(b, i); assert(i >= 0 && j > i, `app.js: ${a} not found`); return app.slice(i, j); };
const { polyAcres, GRASS_FISH, grassText, grassYears } = new Function(
  cut("function inRing(", "// What the oyster layer has") + cut("const grassYears", "function grassOverlay") +
  cut("function polyAcres(", "// The bed under a tapped point") + "return{polyAcres,GRASS_FISH,grassText,grassYears}")();

const d = JSON.parse(fs.readFileSync(path.join(root, "grass.json"), "utf8"));
let n = 0;
for (const [kind, polys, year] of d.beds) {
  assert(GRASS_FISH[kind], `no tap text for ${kind}`);
  assert(year >= 2007 && year <= 2035, `${kind}: year ${year}`);
  for (const p of polys) {
    n++;
    for (const r of p) { assert(r.length >= 3); for (const [la, lo] of r) assert(la > 28.8 && la < 31 && lo > -94.1 && lo < -88.5, `${la},${lo}`); }
    const a = polyAcres(p);
    assert(a > 3 && a < 6000, `${kind} ${year}: a ${Math.round(a)} acre bed`);
  }
}
assert(n > 500, `only ${n} beds`);
assert(grassText(d, 29.91, -88.838, 6).startsWith("Seagrass bed, about "), "Chandeleur seagrass");
assert.equal(grassText(d, 28.95, -90, 6), "", "open Gulf");

const sq = [[[29, -90], [29.01, -90], [29.01, -89.99], [29, -89.99]], [[29.004, -89.996], [29.006, -89.996], [29.006, -89.994], [29.004, -89.994]]];
assert(Math.abs(polyAcres(sq) - 257) < 3, `acres ${polyAcres(sq)}`);
const one = { beds: [["Brackish grass", [sq], 2017]] };
assert.match(grassText(one, 29.001, -89.999, 0), /^Brackish grass bed, about 260 acres\..*2017 photos.*winter/);
assert.doesNotMatch(grassText(one, 29.001, -89.999, 6), /winter/);
assert.equal(grassText(one, 29.005, -89.995, 0), "", "inside the hole");
const old = { beds: [["Submerged grass beds", [sq]]] };
assert.match(grassText(old, 29.001, -89.999, 6), /^Submerged grass beds, about 260 acres\..*about 2008/);
assert.equal(grassYears(old.beds), "about 2008");
assert.equal(grassYears(d.beds), "2009 to 2023");
assert.equal(grassText(null, 29, -90, 0), "");
console.log(`grass: ok (${n} beds)`);
