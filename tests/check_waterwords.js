// The drawing and labels the water layers share: cloud gaps fade instead of stepping and no colour is made up far from a
// reading (satField), labels are spaced along a line and know their nearest point (lineSpots), and a place is measured
// from the nearest pass (passNear, passSay). Run with: node tests/check_waterwords.js
let bad = 0;
const ok = (c, m) => { if (!c) { bad++; console.error("FAIL: " + m); } };
let out;
const canvas = () => ({ getContext: () => ({ createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData: im => { out = im.data; } }) });
const MAP = { getSize: () => ({ x: 400, y: 600 }), latLngToContainerPoint: p => ({ x: p[1], y: p[0], distanceTo(b) { return Math.hypot(b.x - p[1], b.y - p[0]); } }) };
const api = require("../scripts/scoring")(["passNear", "passSay", "bearingTo", "sstScale"], { globals: { setTimeout: () => 0, clearTimeout() {} } });

const src = require("fs").readFileSync(require("path").join(__dirname, "..", "app.js"), "utf8"), k = src.indexOf("function satField(");
const satField = new Function("document", src.slice(k, src.indexOf("// Puts it on a map tile", k)) + ";return satField")({ createElement: canvas });
const lut = new Uint8Array(256 * 3).map((_, i) => i / 3 | 0), cell = (a, b) => (b < 0 ? undefined : a < 8 ? 100 : NaN);
satField(cell, 0, 0, 8, lut, 1);                                    // 32 cells across, drawn on a 128 px square: 4 px each
const at = (x, y) => [out[(y * 128 + x) * 4], out[(y * 128 + x) * 4 + 3]];
ok(String(at(4, 60)) === "100,255", "solid where there are readings: " + at(4, 60));
const edge = [...Array(20)].map((_, i) => at(26 + i, 60)[1]);
ok(edge[0] === 255 && edge[19] === 0 && edge.every((v, i) => !i || v <= edge[i - 1]) && edge.some(v => v > 20 && v < 235), "the edge fades: " + edge);
ok([...Array(8)].every((_, i) => at(8 * 4 + 8 + i, 60)[1] === 0), "nothing is drawn two cells from a reading");
ok(at(4, 0)[1] === 255, "a tile edge that isn't known yet isn't a gap");
satField(() => 100, 0, 0, 1, lut, 1); ok(out.length === 256 * 256 * 4 && out[3] === 255, "zoomed out: one cell a pixel");

const s = api.sstScale([...Array(300)].map((_, i) => 70 + i / 300), 3);
ok(Math.abs(s.hi - s.lo - 3) < .01 && s.ticks.length >= 3, "More contrast never goes under 3 degrees");

const line = [[100, -50], [100, 150], [100, 350], [100, 900]];          // y, x on a 400 x 600 screen
const i = src.indexOf("function lineSpots("), f = new Function("MAP", src.slice(i, src.indexOf("\nlet BreakLine", i)) + ";return lineSpots")(MAP);
const g = f(line, 200);
ok(g.length === 2 && g.flat().every(p => p.x >= 0 && p.x <= 400 && p.y === 100), "one list for each 200 px on screen: " + g.length);
ok(Math.abs(g[0][0].x - 100) < 20 && g[0][0].i === 1, "the middle first, with its nearest point: " + JSON.stringify(g[0][0]));
ok(f([[10, 10], [10, 40]], 200).length === 0, "a scrap too short for a label has none");

ok(Math.abs(api.bearingTo([28, -90], [27, -90]) - 180) < .01 && Math.abs(api.bearingTo([28, -90], [28, -89]) - 90) < .5, "headings");
ok(api.passNear(28.5, -89.43).n === "Southwest Pass" && /^28 miles south of Southwest Pass \(heading 180° true\)\.$/.test(api.passSay(28.5, -89.43)), api.passSay(28.5, -89.43));
ok(api.passSay(28.92, -89.43) === "Right off Southwest Pass.", "close in");
if (bad) process.exit(1);
console.log("water words: ok");
