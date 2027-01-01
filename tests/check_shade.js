// The Depth shading map (app.js): reads NOAA's heights (LERC) right, asks for the right square of sea floor, draws the
// right depth lines, and the named banks' tap text says what it should. The sample is NOAA NCEI's own answer for the
// 0.1 degree square round Sackett Bank (Jan 2027), with the same heights asked for as plain numbers beside it.
// Run with: node tests/check_shade.js
const api = require("../scripts/scoring")(["lercRead", "shadeSrc", "shadeUrl", "shadeLines", "shadeNameHTML", "SHADE_NAMES", "shadeLight", "SHADE_FT", "SHADE_RGB", "shadeNamed"]);
let bad = 0;const fail = m => { bad++; console.error("FAIL: " + m); };
const [B64, WANT] = ["Q250WkltYWdlIAsAAAAIAAAAFAAAABQAAACamZmZmZm5PwAAAAAAAAAAAAAAAAAAgD8CAAAAAgAAAK4BAAAbyoTCAUvR68KHZHrVcr2PS2eUlHrFEhaRy2YndOoLAw6PSssmTtfHAxKRjbBYDS3XCxKOUC9Z2U3XC6iYVi6xmW2X8SGZVFavGuBIBAKZnVoKjBUI0xEZiVivq0xm4yDEYosB10/3wodkCqViuY3KJhSSGcUODo/KZOEx2gMDDonCO6Ut18fr6XiGL5ktrTbD2Z1WL1lWSyabIaFYrqmVa/UjMqVUWrKapUd0UqUdlQ4L0IkV814fIBgpmzF7AFBQPAFvrgLDiWRlChUsRPkRcwouYrxUWbKEt1uK1ImCr2E3WaBA2tDYI0qK1AzpDhYmd2Zc9oiQHh8lUiPluHvBSiniY4dAcsBEUWjRoUyG8NjmDBgrbIxx40mRHjlIYbIkCxVCnqhBwwUXK1bIYOGChxAybLCgAQMFAAHZ4R3DiWTQYkqgjl1TJy0pV7op7Bi0rWHW2t27yRR1BDcGxMqXNCmvNtoMnD2FHomyxR/FmnwRq2YOmkCWWltncOFSvZxhtgVOotOkPetoVK5kkCXxAlcvW70Y6gTLqVJE0jJ1KpQjW+AghOgQDnAiWToARA4qAAAAAA==",[-99.2,-99.5,-100.0,-100.5,-101.1,-101.7,-102.3,-103.0,-103.6,-104.3,-105.2,-106.1,-106.9,-107.6,-107.7,-107.6,-108.3,-108.9,-109.6,-110.2,-100.2,-100.6,-101.1,-101.8,-102.4,-103.0,-103.5,-104.2,-104.9,-105.4,-106.1,-107.5,-108.5,-109.1,-109.0,-108.9,-109.5,-110.2,-110.9,-111.5,-101.4,-101.8,-102.4,-103.1,-103.8,-104.4,-105.1,-105.8,-106.4,-106.8,-107.4,-109.5,-110.2,-110.4,-110.0,-110.2,-110.9,-111.5,-112.2,-112.9,-102.5,-103.0,-103.6,-104.4,-105.1,-105.9,-106.6,-107.4,-108.1,-108.4,-108.8,-111.8,-111.7,-112.0,-111.4,-111.6,-112.2,-112.9,-113.6,-114.3,-103.9,-104.3,-105.0,-105.7,-106.5,-107.2,-107.9,-108.5,-110.0,-110.9,-110.3,-112.8,-112.5,-113.4,-113.1,-113.1,-113.6,-114.3,-115.0,-115.9,-105.0,-105.6,-106.3,-106.9,-107.9,-108.7,-109.3,-110.4,-113.7,-116.1,-113.5,-113.7,-113.7,-114.7,-114.6,-114.5,-114.9,-115.6,-116.5,-117.5,-106.0,-107.0,-107.7,-108.2,-109.5,-110.2,-110.8,-111.7,-115.0,-117.9,-115.1,-114.5,-115.0,-115.4,-115.2,-115.4,-116.0,-116.9,-118.0,-119.2,-107.4,-108.5,-109.4,-110.3,-111.5,-111.5,-111.2,-111.2,-113.2,-115.8,-113.0,-113.7,-114.7,-115.5,-115.3,-115.8,-116.8,-118.0,-119.3,-120.8,-108.9,-110.0,-111.0,-112.1,-113.0,-111.5,-109.4,-108.5,-109.1,-111.1,-108.9,-109.4,-111.2,-113.8,-114.8,-115.9,-117.3,-118.9,-120.5,-122.3,-110.9,-111.9,-112.5,-113.0,-113.0,-109.4,-104.2,-100.4,-100.3,-104.7,-102.3,-103.1,-105.8,-109.6,-112.8,-115.4,-117.6,-119.8,-121.7,-123.7,-113.1,-113.9,-114.1,-113.2,-111.0,-105.5,-98.3,-93.0,-91.5,-93.9,-93.8,-98.5,-102.4,-106.3,-111.1,-115.0,-118.1,-120.7,-123.0,-125.1,-114.0,-115.7,-115.7,-113.6,-109.5,-103.0,-94.0,-86.5,-76.8,-81.1,-84.8,-93.7,-100.8,-104.6,-110.6,-115.2,-118.8,-122.0,-124.7,-127.0,-114.5,-114.6,-114.7,-112.9,-108.7,-102.0,-91.1,-76.9,-66.4,-69.0,-82.1,-93.8,-101.2,-105.9,-111.0,-115.8,-119.9,-123.6,-126.8,-129.6,-116.8,-115.8,-115.5,-113.1,-106.8,-98.9,-90.1,-74.5,-67.8,-73.3,-89.4,-98.4,-104.7,-108.7,-113.0,-117.0,-121.4,-125.5,-129.3,-133.1,-118.5,-117.5,-116.4,-114.2,-109.5,-103.3,-97.7,-92.2,-81.2,-85.5,-96.1,-102.8,-108.2,-111.9,-115.2,-118.7,-123.3,-127.9,-132.0,-136.5,-118.8,-118.3,-116.9,-114.6,-111.4,-107.8,-104.9,-103.6,-102.9,-104.0,-104.6,-105.5,-110.9,-114.7,-116.6,-120.1,-124.9,-130.5,-135.4,-139.6,-118.9,-118.6,-117.4,-115.5,-113.4,-111.4,-110.0,-108.7,-108.6,-110.9,-113.8,-116.4,-115.8,-115.7,-117.7,-120.9,-125.2,-132.3,-139.0,-143.2,-119.9,-119.3,-118.5,-116.9,-116.1,-115.6,-115.5,-114.2,-114.9,-117.5,-117.9,-120.1,-121.5,-120.0,-119.9,-122.7,-126.5,-131.0,-136.9,-144.2,-122.3,-121.9,-121.4,-120.2,-120.0,-120.6,-122.1,-122.1,-121.3,-124.7,-125.0,-124.6,-125.6,-124.4,-124.6,-130.6,-135.6,-139.7,-143.9,-146.7,-126.1,-126.2,-126.3,-125.2,-125.7,-127.4,-128.8,-128.4,-128.0,-130.7,-130.9,-130.7,-130.8,-127.8,-128.9,-135.6,-141.0,-146.4,-151.5,-157.9]];
const buf = b => { const a = new Uint8Array(Buffer.from(b, "base64")); return a.buffer; };

const r = api.lercRead(buf(B64));
if (r.w !== 20 || r.h !== 20) fail(`size ${r.w} x ${r.h}`);
const off = Math.max(...WANT.map((v, i) => Math.abs(v - r.d[i])));
if (!(off <= 0.16)) fail(`heights are off by up to ${off} m (0.1 asked for)`);
for (const [n, b] of [["an error page", Buffer.from('{"error":{"code":500}}').toString("base64")], ["a cut-off file", B64.slice(0, 400)]]) {
  let threw = false; try { api.lercRead(buf(b)); } catch (e) { threw = true; } if (!threw) fail(`${n} must not read as heights`);
}

// The square asked for covers the map tile, plus 2 of its 256 steps on each side
const M = 20037508.342789244;
for (const c of [{ z: 7, x: 32, y: 53 }, { z: 11, x: 514, y: 856 }, { z: 14, x: 4115, y: 6850 }]) {
  const s = api.shadeSrc(c), u = new URL(api.shadeUrl(s)), [x0, y0, x1, y1] = u.searchParams.get("bbox").split(",").map(Number), w = 2 * M / 2 ** c.z, tx = -M + c.x * w, ty = M - c.y * w;
  if (!(x0 <= tx && x1 >= tx + w && y1 >= ty && y0 <= ty - w)) fail(`zoom ${c.z}: the square misses the tile`);
  if (Math.abs((x1 - x0) / (2 * M / 2 ** s.z) - 260 / 256) > 1e-6 || u.searchParams.get("size") !== "260,260") fail(`zoom ${c.z}: size`);
}
// The 600 ft line is at every zoom, and each list runs shallow to deep (the drawing relies on it)
for (let z = 4; z <= 14; z++) { const l = api.shadeLines(z); if (!l.includes(600) || l.some((v, i) => i && v <= l[i - 1])) fail(`depth lines at zoom ${z}`); }
for (const k of ["light", "dark"]) if (api.SHADE_RGB[k].length !== api.SHADE_FT.length) fail(`${k}: one colour per depth`);
// A bank rising to the south-east faces the light
{ const N = 260, d = new Float32Array(N * N); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) d[y * N + x] = -1000 + x + y;
  const l = api.shadeLight(d, { z: 7, x: 32, y: 53 }).l; if (!(l[N * 100 + 100] > 0)) fail("light comes from the north-west"); }
// Names: on the Gulf, tops shallower than what's round them, and the sanctuary rule only where it applies
for (const a of api.SHADE_NAMES) {
  const [n, la, lo, , top, round, s] = a, h = api.shadeNameHTML(a);
  if (!(la > 26 && la < 30 && lo > -95 && lo < -86)) fail(`${n}: position`);
  if (top != null && !(top < round)) fail(`${n}: top ${top}, round ${round}`);
  if (!!s !== /hook and line only/.test(h)) fail(`${n}: sanctuary line`);
  if (/undefined|NaN/.test(h)) fail(`${n}: ${h}`);
}
if (!/Rises to about 210 ft or shallower, with about 390 ft around it/.test(api.shadeNameHTML(api.SHADE_NAMES.find(a => /Sackett/.test(a[0]))))) fail("Sackett Bank's depths");
if (bad) process.exit(1);
console.log("depth shading: heights, squares, lines and names OK");
