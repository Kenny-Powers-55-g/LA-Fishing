// Checks what a tap on a temperature break says (breakNear and breakText in app.js) and the layer's empty notes.
// Run with: node tests/check_breaks.js
const fs = require("fs"), path = require("path");
const src = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");
const a = src.indexOf("const breakAge="), b = src.indexOf("// Adds the break under a tap");
let bad = 0;
const ok = (c, m) => { if (!c) { bad++; console.error("FAIL: " + m); } };
ok(a > 0 && b > a, "the temperature break code moved");
const milesJS = (la1, lo1, la2, lo2) => Math.hypot((la2 - la1) * 69, (lo2 - lo1) * 69 * Math.cos(la1 * Math.PI / 180));
const ovDate = t => t.slice(0, 10), OVCOL = { breaks: "#f00", breakcool: "#00f" };
const dir8line = src.slice(src.indexOf("const bearingTo="), src.indexOf("// What a tap on a line says"));   // compass words and passes, shared with Color lines
const P = new Function("milesJS", "ovDate", "OVCOL", dir8line + ";" + src.slice(a, b) + ";return{breakNear,breakText,breakOverlay}")(milesJS, ovDate, OVCOL);

const time = new Date(Date.now() - 2.5 * 864e5).toISOString();
const brk = { lines: [[[28.585, -90.5], [28.585, -90]]], sides: [[[66, 69.2, 10, 180], [65, 67.4, 10, 135]]] };
const px = ([la, lo]) => ({ x: (lo + 91) * 100, y: (29 - la) * 100 });
const h = P.breakNear(brk, { x: 78, y: 45 }, 12, px);
ok(h && Math.abs(h.lo + 90.22) < .001 && Math.abs(h.d - 3.5) < .01 && h.s[0] === 65, "the nearest point on the line, with the nearer end's readings");
ok(P.breakNear(brk, { x: 78, y: 70 }, 12, px) === null, "a tap away from the line finds nothing");
const t = P.breakText(h, time);
for (const w of ["about 2 °F", "Warm side is southeast, near 67 °F", "Cool side is near 65 °F", "35 miles south of Belle Pass", "(2 days old)"]) ok(t.includes(w), `tap text lacks "${w}": ${t}`);
ok(!/undefined|NaN|Warm side/.test(P.breakText({ ...h, s: null }, time)), "older data files have no sides, so the text leaves them out");
ok(/no satellite sea temperature/.test(P.breakOverlay({}).note), "no data says so");
ok(/none strong enough/.test(P.breakOverlay({ sst_breaks: { time, lines: [] } }).note), "no breaks says so");
if (bad) process.exit(1);
console.log("temperature breaks: OK");
