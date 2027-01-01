// Checks the Weedlines layer (weed* in app.js): marks read back at the right place, distance and heading, what the legend
// and a tap say when there is weed, only faint marks, none, no image here, an old image or an old data file.
// Run with: node tests/check_weeds.js
let bad = 0;
const ok = (c, m) => { if (!c) { bad++; console.error("FAIL: " + m); } };
const api = require("../scripts/scoring")(["weedRead", "weedBearing", "weedDir", "weedNearest", "weedFromPass", "weedSeen", "weedTapHTML", "weedOverlay"],
  { globals: { setTimeout: () => 0, clearTimeout() {}, L: undefined } });
const day = n => new Date(Date.now() - n * 864e5).toISOString();
const map = { time: "2026-07-10T12:00:00Z", lat0: 26.4, lon0: -92, step: [.015, .015], marks: [[100, 100, 20, 101, 110, 4], [40, 200, 5]],
  seen: [[[28.5, -92], [28.5, -87.5]]], mask: [...Array(90)].map((_, i) => (i < 47 ? "1" : "0").repeat(100)), mask_n: 3, west: -92, clear: .9 };
const m = api.weedRead(map);
ok(m.list[0].clear && !m.list[1].clear, "8 pixels or more is a clear mark, fewer is faint");
ok(Math.abs(m.list[0].runs[0][0] - 27.9) < 1e-9 && Math.abs(m.list[0].runs[0][1] + 90.5075) < 1e-9 && Math.abs(m.list[0].runs[0][2] + 90.2075) < 1e-9, "a run covers its pixels edge to edge");
ok(Math.abs(api.weedBearing(28, -90, 27, -90) - 180) < .01 && Math.abs(api.weedBearing(28, -90, 28, -89) - 90) < .5, "headings: south is 180, east is 90");
ok(api.weedDir(359) === "N" && api.weedDir(201) === "SSW", "compass points");
ok(/^83 mi S of Belle Pass$/.test(api.weedFromPass(27.885, -90.25).txt), "distance from the nearest pass: " + api.weedFromPass(27.885, -90.25).txt);
const spot = [{ zone: "offshore", lat: 27.8, lon: -90.6, conditions: { cur: .5 } }];
let t = api.weedTapHTML(m, 27.8, -90.3, { spots: spot });
ok(/<b>Weed marked 7 mi N<\/b>/.test(t) && /about 18 mi across/.test(t) && /14 mi a day/.test(t) && /mahi and tripletail sit/.test(t), "a tap near a clear mark: " + t);
t = api.weedTapHTML(m, 27, -89, null);
ok(/may not be weed/.test(t) && !/Fish the edges/.test(t), "a faint mark is never sold as a place to fish: " + t);
ok(/No weed seen<\/b> within 40 mi/.test(api.weedTapHTML(m, 26.6, -91.5, null)), "clear water, nothing there");
ok(/can't check for weed right here/.test(api.weedTapHTML(m, 29.5, -90, null)), "muddy water or land isn't called weed-free");
ok(/stops at 92° W/.test(api.weedTapHTML(m, 28, -93.5, null)), "west of the image says so");
ok(/mahi and tripletail are fewer/.test(api.weedTapHTML({ ...m, time: "2026-12-30T12:00:00Z" }, 27.8, -90.3, null)), "winter advice");
ok(/next hourly update/.test(api.weedOverlay({ time: day(1), age_days: 1, patches: [[28, -90, 3]] }).note), "an old data file draws nothing");
ok(/no recent/.test(api.weedOverlay(undefined).note), "no image at all");
ok(api.weedOverlay({ map: { ...map, time: day(14) } }).layer === null && /14 days old/.test(api.weedOverlay({ map: { ...map, time: day(14) } }).note), "an old image isn't drawn");
if (bad) process.exit(1);
console.log("weedlines OK");
