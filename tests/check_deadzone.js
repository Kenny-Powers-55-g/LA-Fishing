// Dead zone layer: in season a tap points to the edge and up off the bottom; out of season (or with an old survey) the
// words say it's history; outside it only speaks up close by and in season.
const fs = require("fs"), path = require("path"), vm = require("vm"), assert = require("assert");
const src = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");
const cut = (a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i); assert(i > 0 && j > i, a); return src.slice(i, j) };
const ctx = vm.createContext({ milesJS: (a, b, c, d) => Math.hypot((a - c) * 69, (b - d) * 69 * Math.cos(a * Math.PI / 180)), ctParts: () => ({ y: 2026, mo: 8 }) });
vm.runInContext(cut("const bearingTo", "// What a tap on a line says") + "\n" + cut("function inRing(", "const inPolys") +
  cut("const DZ_COL", "// Adds the dead zone under a tap") + ";this.f={dzText,dzWhen,dzNow,dzRing,dzToday}", ctx);
const { dzText, dzWhen, dzNow, dzRing } = ctx.f;
const d = { year: 2026, cruise: "2026-07-24/2026-07-30" }, sq = [[[28.5, -91], [29, -91], [29, -90], [28.5, -90]]];
const aug = { y: 2026, mo: 8 }, dec = { y: 2026, mo: 12 }, jan = { y: 2027, mo: 1 }, jun = { y: 2027, mo: 6 };
assert.equal(dzWhen(d), "July 24 to 30, 2026");
assert.equal(dzWhen({ cruise: "2026-07-28/2026-08-02" }), "July 28 to August 2, 2026");
assert.equal(dzWhen({ year: 2025 }), "summer 2025"); assert.equal(dzWhen({}), "a past summer");
assert(dzNow(d, aug) && !dzNow(d, dec) && !dzNow(d, jan) && !dzNow(d, jun));
let t = dzText(d, sq, 28.9, -90.5, aug);
assert(/Fish higher up/.test(t) && /the edge, about 7 miles north/.test(t), t);
for (const c of [dec, jan]) { t = dzText(d, sq, 28.9, -90.5, c); assert(/no need to stay away now/.test(t) && !/Fish higher up/.test(t), t) }
t = dzText(d, sq, 28.9, -90.5, jun); assert(/last summer/.test(t) && /can be back now/.test(t) && !/Fish higher up/.test(t), t);
t = dzText(d, sq, 28.46, -90.5, aug); assert(/Just outside/.test(t) && /about 3 miles north/.test(t), t);
assert.equal(dzText(d, sq, 28.46, -90.5, dec), ""); assert.equal(dzText(d, sq, 28.2, -90.5, aug), "");
t = dzText(d, sq, 28.9, -90.5, { y: 2026, mo: 10 }); assert(/may have broken it up/.test(t), t);
assert.equal(dzText(d, [], 28.9, -90.5, aug), "");                     // contour lines only, no areas
assert.equal(dzRing(sq[0]).length, 16);
console.log("dead zone: ok");
