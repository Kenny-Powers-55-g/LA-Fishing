// The satellite photo layer (app.js photoOrder, photoBlend): newest clear pass first, cloud and gaps filled from older
// passes, glint pinholes filled from the same pass, and each pixel remembering which pass (so which date) it shows.
const fs = require("fs"), path = require("path"), assert = require("assert");
const app = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");
const a = app.indexOf("const PHOTO_MAX="), b = app.indexOf("const photoImg=");
assert(a > 0 && b > a, "photo code not found in app.js");
const { photoOrder, photoBlend } = new Function(app.slice(a, b) + ";return{photoOrder,photoBlend}")();

const P = (date, clear, cloud) => ({ date, clear, cloud });
const p = [P("2026-12-28", .2, .2), P("2026-12-27", .15, 0), P("2026-12-25", .4, 0), P("2026-12-22", .1, .01), P("2026-12-20", .01, 0)];
assert.deepStrictEqual(photoOrder(p, [p[2], p[0]]).map(x => x.date.slice(8)), ["27", "25", "22", "28"]);   // cloudy last, slivers left out
const many = Array.from({ length: 16 }, (_, i) => P(`2026-12-${10 + i}`, .3, 0));
const o = photoOrder(many, [many[0]]);
assert(o.length === 8 && o[0] === many[15] && o.includes(many[0]), "newest first, at most 8, the job's stack always kept");

const W = 16, fill = f => { const d = new Uint8ClampedArray(W * W * 4); for (let i = 0; i < W * W; i++) d.set(f(i % W, i / W | 0), i * 4); return d; };
const tile = () => ({ px: new Uint8ClampedArray(W * W * 4), have: new Uint8Array(W * W), ix: new Uint8Array(W * W) });
const water = [20, 60, 60, 255], mud = [95, 100, 70, 255], cloud = [220, 220, 220, 255], none = [0, 0, 0, 0];
let t = tile();   // newest pass: cloud in the top-left block, no imagery in the right half, one pinhole
assert(photoBlend(t, fill((x, y) => x >= 8 ? none : x === 3 && y === 12 ? none : y < 8 ? cloud : water), 0, W) < .4);
assert.strictEqual(t.have[0], 1); assert.strictEqual(t.have[12 * W + 3], 2); assert.strictEqual(t.ix[12 * W + 3], 1);
assert.strictEqual(t.have[14], 0);
assert.strictEqual(photoBlend(t, fill(() => mud), 1, W), 1);      // the older pass fills the cloud and the gap only
assert.strictEqual(t.ix[0], 2); assert.strictEqual(t.ix[14], 2); assert.strictEqual(t.ix[12 * W + 1], 1);
t = tile(); photoBlend(t, fill(() => cloud), 0, W); photoBlend(t, fill(() => cloud), 1, W);
assert(t.ix[0] === 1 && t.have[0] === 1, "cloud everywhere: the newest pass shows, marked as cloud");
const one = f => { const t = tile(); photoBlend(t, fill(f), 0, W); return [...t.px.slice(0, 3)]; };
assert.deepStrictEqual(one(() => [50, 50, 35, 128]), one(() => [100, 100, 70, 255]));   // zoomed-out pixels averaged with black
console.log("photo: ok");
