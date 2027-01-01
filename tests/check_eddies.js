// The Loop Current & eddies layer: what it makes of the sea height contours in ocean.json. Run with: node tests/check_eddies.js
const load = require("../scripts/scoring");
let bad = 0; const ok = (c, m) => { if (!c) { bad++; console.error("FAIL: " + m); } };
const api = load(["sshShapes", "sshTap", "sshNearest", "sshNote", "sshOverlay"], {});
const ring = (la, lo, mi, n = 24, dir = 1) => { const p = Array.from({ length: n }, (_, i) => { const a = dir * 2 * Math.PI * i / n; return [la + mi / 2 / 69.1 * Math.sin(a), lo + mi / 2 / 69.1 / Math.cos(la * Math.PI / 180) * Math.cos(a)]; }); return [...p, p[0].slice()]; };
const area = l => l.slice(1).reduce((s, p, i) => s + l[i][1] * p[0] - p[1] * l[i][0], 0);          // over 0 = counterclockwise
const loop = [[25, -80], [24.5, -83], [26.5, -86], [25, -87.5], [21.9, -86.5]];                      // from Florida back to Yucatan
const coast = [[29.5, -94.5], [28.5, -94.6], [27.2, -94.5], [27, -93.5], [27, -92.5], [27.3, -91.5], [28.5, -91.4], [29.3, -91.5]];   // cold, runs up on the shelf
const h = { time: "2026-12-30T00:00:00Z", warm: [ring(26, -90, 100), ring(25, -94, 15), loop], cold: [ring(27, -87, 60), ring(29, -85, 60), coast] };

for (const dir of [1, -1]) {
  const s = api.sshShapes({ ...h, warm: [ring(26, -90, 100, 24, dir), loop], cold: [ring(27, -87, 60, 24, dir)] });
  ok(s.length === 3, "three shapes");
  ok(area(s.find(x => x.t === "warm").line) < 0, "warm eddies turn clockwise");
  ok(area(s.find(x => x.t === "cold").line) > 0, "cold eddies turn counterclockwise");
  ok(s.find(x => x.t === "loop").line[0][0] === 21.9, "the Loop Current comes in by Yucatan");
}
const s = api.sshShapes(h);
ok(s.filter(x => x.t === "warm").length === 1, "a 15-mile warm eddy is too small to trust");
ok(!s.some(x => x.line.some(p => p[0] > 28.9)), "nothing on the shelf: " + s.map(x => x.t));
const part = s.find(x => x.part);
ok(part && part.t === "cold" && part.line.every(p => p[0] < 28), "cold water on the shelf keeps its deep edge only");
ok(part && part.line[0][1] < part.line[part.line.length - 1][1], "along the south edge of cold water the current runs east");
const w = s.find(x => x.t === "warm"); ok(Math.abs(w.mi - 100) < 3 && Math.abs(w.c[0] - 26) < .05 && Math.abs(w.c[1] + 90) < .05, "size and centre: " + [w.mi, w.c]);
const hug = [[29.6, -88.2], [29.1, -88.1], [28.9, -87.8], [29.1, -87.4], [29.9, -86.9], [30.2, -87.5]];
ok(api.sshShapes({ cold: [hug] }).length === 0, "a line that just follows the shelf edge isn't drawn");
// taps
ok(/^Inside a warm eddy/.test(api.sshTap(s, 26, -90)), "inside: " + api.sshTap(s, 26, -90));
const top = api.sshTap(s, 26 + 50 / 69.1, -90); ok(/^On the edge of a warm eddy/.test(top) && /runs E\b/.test(top), "top edge runs east: " + top);
ok(/^Nearest/.test(api.sshTap(s, 27.5, -88.9)), "outside: " + api.sshTap(s, 27.5, -88.9));
ok(api.sshTap(s, 29.1, -90.2) === "" && api.sshTap([], 26, -90) === "", "quiet inshore");
// current speed and the week before, when the data has them
const k = api.sshShapes({ ...h, warm: [ring(26, -90, 100)], warm_kt: [Array(25).fill(1.6)], week: { warm: [[26, -89.2, 98]], cold: [] } });
ok(/about 1\.6 knots, running E/.test(api.sshTap(k, 26 + 50 / 69.1, -90)), "speed: " + api.sshTap(k, 26 + 50 / 69.1, -90));
ok(/moved about 50 miles W in the last week/.test(api.sshTap(k, 26, -90)), "moved: " + api.sshTap(k, 26, -90));
ok(!/undefined|NaN|null/.test([26, 26.7, 27.5].map(la => api.sshTap(s, la, -90)).join()), "no blanks in the words");
// legend
ok(/No edge within 100 miles/.test(api.sshNote(api.sshShapes({ warm: [ring(25, -90, 100)] }), "Dec 30", 1)), "honest when it's far off");
ok(/Nearest edge: a warm eddy/.test(api.sshNote(api.sshShapes({ warm: [ring(27.3, -89.5, 60)] }), "Dec 30", 1)), "near");
const at = Date.parse("2026-12-31T06:00:00Z");
ok(api.sshOverlay({}, at).layer === null && api.sshOverlay({ ssh: h }, at + 15 * 864e5).layer === null, "no data, or data over 10 days old, draws nothing");
ok(/Dec 30/.test(api.sshOverlay({ ssh: { ...h, warm: [], cold: [] } }, at).note), "the date is the data's own UTC day");
if (bad) process.exit(1); console.log("eddies: ok");
