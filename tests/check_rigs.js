// Checks the Rigs layer's names, distances and grouping (app.js, from RIG_AREA to OVLAYER's oyster code), with today's rows
// and the older ones that stop after the name. Run with: node tests/check_rigs.js
const fs = require("fs"), path = require("path"), vm = require("vm");
const read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
let bad = 0;
const is = (a, b, what) => { if (JSON.stringify(a) !== JSON.stringify(b)) { bad++; console.error(`FAIL: ${what}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); } };
const app = read("app.js"), sc = read("scoring.js");
const part = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i); if (i < 0 || j < 0) throw new Error("not found: " + a); return s.slice(i, j); };
const c = { HAS_L: false, home: null, esc: s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;") };
vm.createContext(c);
vm.runInContext(part(sc, "function milesJS", "\n") + part(sc, "const TOWNS=", "\n// The town picked") + "const homeTown=()=>home;" + part(app, "const dm=", "\n") +
  part(app, "const bearingTo=", "\n") + part(app, "const PASSES=", "function passNear") + part(app, "const boxHit=", "function pinBoxes") +
  part(app, "const RIG_AREA=", "// Temperature breaks (ocean.json") + ";this.api={rigName,rigTitle,rigMarks,rigRun,rigHTML,passRun,boxHit,pinDrop,TOWNS};", c);
const A = c.api, title = n => A.rigTitle([0, 0, n]);

is(title("SS 129 A-AUX"), "Ship Shoal 129 · A-AUX", "block and platform");
is(title("HI A 368 A"), "High Island A 368 · A", "block with a letter");
is(title("MC 807 A (Mars)"), "Mars (Mississippi Canyon 807)", "nickname");
is(title("GC 254 A(Allegheny Sea"), "Allegheny (Green Canyon 254)", "nickname BOEM cut short");
is(title("MC 778 A(Thunder Horse"), "Thunder Horse (Mississippi Canyon 778)", "nickname cut at its end");
is(title("21411"), "21411", "a name that isn't a block");
is(title(""), "Oil and gas platform", "no name");

const rows = [[28.5, -90.5, "SS 1 A", 50, "C", 1990, 0], [28.5, -90.5005, "SS 1 B", 50, "P", 1990, 1], [28.9, -90.1, "ST 2 A", 90, "P", null, 0]];
let m = A.rigMarks(rows, 7, 8);
is([m.length, m.reduce((n, x) => n + x.list.length, 0)], [2, 3], "near rigs share a mark and none is lost");
is(m.find(x => x.list.length === 2).r[2], "SS 1 B", "the platform stands for the well pipe beside it");
is(A.rigMarks(rows, 16, 12).length, 3, "zoomed in, each has its own mark");
is(A.rigMarks(rows.map(r => r.slice(0, 3)), 7, 8).length, 2, "older rows group too");

is(A.rigRun(28.75, -90.25), "25 mi S of Port Fourchon", "distance and heading from the nearest port");
c.home = A.TOWNS.find(t => t.n === "Grand Isle");
is(/Port Fourchon, \d+ mi SSW of Grand Isle$/.test(A.rigRun(28.75, -90.25)), true, "and from a home port");
c.home = A.TOWNS.find(t => t.n === "Houma");
is(A.rigRun(28.75, -90.25), "25 mi S of Port Fourchon", "an inland home town isn't a port");

const h = A.rigHTML({ r: rows[1], list: rows.slice(0, 2) }), o = A.rigHTML({ r: [28.5, -90.5, "SS 1 <b>"], list: [1] });
is([/about 50 ft/.test(h), /put in 1990/.test(h), /May be taken out/.test(h), /1 more structure close by/.test(h)], [true, true, true, true], "card");
is([/ft of water|put in|taken out|undefined|NaN|null|<b>\s*</.test(o)], [false], "card from an older row says only what it knows");
// State water (chartrigs.json): never told as if an agency keeps the list, and behind BOEM's rigs when they share a mark
const n = A.rigHTML({ r: [29.3, -89.9, "WA30 <i>", null, "N", 2007, 0], list: [1] }), x = A.rigHTML({ r: [29.3, -89.9, "", null, "X", null, 0], list: [1] });
is([/Rig in state water/.test(n), /may be gone/.test(n), /2007 survey/.test(n), /put in|BOEM|<i>/.test(n), /WA30 &lt;i>/.test(n)], [true, true, true, false, true], "charted rig");
is([/in ruins/.test(x), /Hazard/.test(x), /null|undefined| as /.test(x)], [true, true, false], "ruins");
is(A.rigMarks([[28.9, -90.1, "", null, "X", 2000, 0], [28.9, -90.1002, "", null, "N", 2000, 0], [28.9, -90.1004, "ST 2 A", 90, "P", null, 0]], 10, 8).map(q => q.r[4] + q.list.length), ["P3"], "BOEM's rig stands for charted ones beside it");
const ch = JSON.parse(read("chartrigs.json"));
is(ch.rigs.length > 2000 && ch.rigs.every(r => r[0] > 28.8 && r[0] < 30.5 && r[1] > -94 && r[1] < -88.7 && /^[NX]$/.test(r[2])), true, "chartrigs.json rows");
// The course from a pass: only out past it
is(A.passRun(28.9593, -90.0189), " 15 mi from Belle Pass (Fourchon), course 125° true.", "course from the pass");
is([A.passRun(29.5, -89.9), A.passRun(30.2, -90.1)], ["", ""], "none in the bays");
// A launch badge under a score pin hangs below it
const pins = [[82, 64, 118, 102], [38, 100, 162, 126]];
is([A.pinDrop({ x: 300, y: 100 }, 15, 34, 2, pins), A.pinDrop({ x: 100, y: 100 }, 15, 34, 2, pins), A.pinDrop({ x: 100, y: 100 }, 15, 34, 2, [pins[0]])], [0, 30, 8], "badge below a pin");
if (bad) process.exit(1);
console.log("rigs: all checks passed");
