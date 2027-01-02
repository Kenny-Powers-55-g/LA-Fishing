// Color lines on the map: the tap text names the cleaner side, place and date; the legend dates match; an ocean.json
// from before those were added still works; too-old pictures aren't drawn.
const fs = require("fs"), path = require("path"), vm = require("vm"), assert = require("assert");
const src = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");
const a = src.indexOf("// Color lines: where satellite chlorophyll"), b = src.indexOf("// Rigs, from rigs.json");
assert(a > 0 && b > a, "color line code not found in app.js");
const milesJS = (la, lo, lb, lp) => Math.hypot((la - lb) * 69, (lo - lp) * 69 * Math.cos(la * Math.PI / 180));
const ctx = vm.createContext({ milesJS, esc: s => String(s).replace(/</g, "&lt;"), OVCOL: {}, Math, Object, Number,
  DATA: { spots: [{ name: "Bay <b>", lat: 29, lon: -90, zone: "inshore" }, { name: "Rig", lat: 28.1, lon: -90, zone: "offshore" }] },
  Date: class extends Date { static now() { return Date.parse("2026-12-31T12:00:00Z"); } },
  ovDate: t => new Date(t).toISOString().slice(5, 10) });
vm.runInContext(src.slice(a, b) + ";this.f={colorTipHTML,colorWhen,colorOverlay}", ctx);
const { colorTipHTML, colorWhen, colorOverlay } = ctx.f;
// the line runs west, so its left (the cleaner side) is south
const line = [[28, -89.8], [28, -89.9], [28, -90], [28, -90.1], [28, -90.2]];
const c = { time: "2026-12-29T12:00:00Z", clean: "left", levels: { "0.3": [line], "1": [] }, ages: { "0.3": ["22226"], "1": [] } };
const t = colorTipHTML(c, "0.3", 28, -90);
assert(/Blue water edge/.test(t) && /Cleaner water: south side/.test(t), t);
assert(/71 miles southwest of Southwest Pass \(heading 209° true\)/.test(t), t);
assert(/12-27, 4 days ago/.test(t), t);
assert.equal(colorWhen(c), "mostly 12-27, oldest 12-23");
const old = { time: c.time, levels: c.levels };                       // before the side and ages were added
assert(!/Cleaner water:/.test(colorTipHTML(old, "0.3", 28, -90)) && /may be older/.test(colorTipHTML(old, "0.3", 28, -90)));
assert(/newest picture 12-29/.test(colorWhen(old)));
assert.equal(colorOverlay(undefined).layer, null);
assert(/too old/.test(colorOverlay({ ...c, time: "2026-12-10T12:00:00Z" }).note));
console.log("color lines: ok");
