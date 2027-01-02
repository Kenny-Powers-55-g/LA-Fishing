// The marsh map's tiles and drawing (app.js): which stored tile a map square is drawn from with the old index and the
// new one, what stands in when a tile can't be had, what "Save this area for offline" lists, and that shores meet at
// tile edges and narrow cuts stay open.
// Run with: node tests/check_marsh.js
const load = require("../scripts/scoring");
let bad = 0; const fail = m => { bad++; console.error("FAIL: " + m); }, eq = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) fail(`${m}: ${JSON.stringify(a)}, not ${JSON.stringify(b)}`); };

// A stand-in canvas and picture: a "picture" is a function of its address giving 512 x 512 kinds, or null if it won't load
const KINDS = ["water", "marsh", "swamp", "land", "town", "road", "beach"], asked = [];
let INDEX = null, TILE = () => null;
class Img { set src(u) { asked.push(u); const d = TILE(u.replace(/^marsh\/|\.\w+$/g, "")); setTimeout(() => d ? (this.d = d, this.onload()) : this.onerror()); } }
const canvas = () => { const c = { width: 0, height: 0 }; let pic = null; c.getContext = () => ({
  drawImage: im => { pic = im.d; }, getImageData: () => { const o = new Uint8ClampedArray(512 * 512 * 4); for (let i = 0; i < pic.length; i++) o[i * 4] = pic[i] * 30; return { data: o }; },
  createImageData: (w, h) => ({ w, h, data: new Uint8ClampedArray(w * h * 4) }), fillRect() { c.px = new Uint32Array(c.width * c.height).fill(1); },
  putImageData(im, x, y) { c.px = c.px || new Uint32Array(c.width * c.height); const s = new Uint32Array(im.data.buffer); for (let j = 0; j < im.h; j++) c.px.set(s.subarray(j * im.w, j * im.w + im.w), (y + j) * c.width + x); } }); return c; };
const el = () => new Proxy({ style: {}, dataset: {}, classList: { toggle() {}, add() {}, remove() {}, contains: () => false } }, { get: (t, k) => (k in t ? t[k] : () => []), set: (t, k, v) => ((t[k] = v), true) });
const names = ["marshIndex", "marshHas", "marshSrc", "marshGet", "marshTile", "marshUrls", "marshKindAt", "marshMask", "MarshLayer", "MARSH_C"];
const ext = p => { const f = function () {}; f.prototype = p; f.extend = ext; return f; };
const COL = { water: "#0000ff", marsh: "#00ff00", land: "#ffffff", road: "#ff0000", shore: "#000000", rim: "#808080", edge: "#0000ff" };
const open = (index, tile, dpr = 3) => { INDEX = index; TILE = tile; asked.length = 0;
  return load(names, { globals: { Image: Img, devicePixelRatio: dpr, performance, URL, location: { href: "https://x.test/map.html", hash: "", pathname: "/", hostname: "" },
    L: new Proxy({}, { get: (_, k) => /^[A-Z]/.test(k) ? ext({}) : undefined }), getComputedStyle: () => ({ getPropertyValue: k => COL[k.slice(4)] || "" }),
    fetch: u => /marsh\/index\.json$/.test(u) ? Promise.resolve({ ok: true, json: async () => JSON.parse(JSON.stringify(INDEX)) }) : Promise.reject(new Error("no network")),
    navigator: { onLine: false }, document: { documentElement: { dataset: {}, classList: el().classList }, createElement: t => t === "canvas" ? canvas() : el(), getElementById: el, querySelector: el, querySelectorAll: () => [], addEventListener() {}, body: el() } } }); };
const CORE = [-94.55, 28.75, -88.25, 33.25], OLD = { zmin: 4, zmax: 11, kinds: KINDS.slice(0, 6), core: CORE, wide: [-99, 26.5, -83, 36.5], have: { 4: "3/6", 5: "7/13", 6: "15/26", 7: "31/53", 8: "63/106", 9: "127/212", 10: "254/425", 11: "508/851" } };
const NEW = { ...OLD, zmax: 14, kinds: KINDS, ext: "webp", have: { ...OLD.have, 12: "1016/1702 1017/1702", 13: "2032/3404 2033/3404", 14: "4064/6808" }, sparse: { 12: "1016/1703", 13: "2032/3405", 14: "4065/6808" } };
const flat = k => new Uint8Array(512 * 512).fill(k);

(async () => {
  { const a = open(OLD, () => flat(1)), ix = await a.marshIndex(), s = (x, y, z, sh) => { const r = a.marshSrc(ix, { x, y, z }, sh); return r && [r.name, r.k]; };
    eq(s(1016, 1702, 12, true), ["11/508/851", 2], "old index, zoom 12 from zoom 11");
    eq(s(16256, 27232, 16, true), ["11/508/851", 32], "old index, zoom 16 from zoom 11");
    eq(s(508, 851, 11, false), ["10/254/425", 2], "an ordinary screen takes the wider tile, two for one");
    eq(s(509, 851, 11, true), ["", 1], "old index: no tile means water");
    eq((await a.marshGet({ x: 509, y: 851, z: 11 }, true)).d, null, "open water needs no download"); eq(asked, [], "and none is asked for"); }
  { const a = open(NEW, () => flat(1)), ix = await a.marshIndex(), s = (x, y, z) => { const r = a.marshSrc(ix, { x, y, z }, true); return r && r.name; };
    eq(s(2032, 3404, 13), "13/2032/3404", "new index, a tile of its own");
    eq(s(2032, 3405, 13), "", "a listed all-water tile");
    eq(s(2034, 3404, 13), "12/1017/1702", "in neither list: the wider tile");
    eq(s(2036, 3408, 13), "", "nothing at 13 or 12: zoom 11 says water");
    eq(s(8128, 13616, 15), "14/4064/6808", "zoom 15 from zoom 14"); eq(s(8130, 13616, 15), "", "zoom 15 over all-water");
    await a.marshGet({ x: 2032, y: 3404, z: 13 }, true); eq(asked, ["marsh/13/2032/3404.webp"], "the file type comes from the index"); }
  { const a = open(NEW, n => /^1[1-4]\//.test(n) ? (n === "11/508/851" ? flat(6) : null) : flat(1)), r = await a.marshGet({ x: 4064, y: 6808, z: 14 }, true);
    eq([r.s.name, r.s.k, r.late], ["11/508/851", 8, true], "a tile that won't load: the next wider one that does");
    eq(asked.length, 4, "each is tried once with no signal"); const n = 2 ** 14;
    eq(await a.marshKindAt({ lng: 4064.5 / n * 360 - 180, lat: Math.atan(Math.sinh(Math.PI * (1 - 2 * 6808.5 / n))) * 180 / Math.PI }), "beach", "a tap falls back the same way"); }
  { const a = open(NEW, () => null); let threw = false; await a.marshGet({ x: 4064, y: 6808, z: 14 }, true).catch(() => { threw = true; });
    if (!threw) fail("with no tile at all, the square must say so, not show water"); eq(await a.marshMask({ x: 4064, y: 6808, z: 14 }, true), null, "no mask when nothing loads"); }

  // Offline: the sharp tiles, every wider one above them, no all-water ones, and the index
  const t = (lat, lon, z) => [Math.floor((lon + 180) / 360 * 2 ** z), Math.floor((1 - Math.log(Math.tan(lat * Math.PI / 180) + 1 / Math.cos(lat * Math.PI / 180)) / Math.PI) / 2 * 2 ** z)];
  const at = (x, y, z) => [Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 2 ** z))) * 180 / Math.PI, x / 2 ** z * 360 - 180], [n, w] = at(2032.1, 3404.1, 13), [s, e] = at(2033.9, 3405.4, 13);
  const box = { getNorth: () => n, getSouth: () => s, getWest: () => w, getEast: () => e };
  { const a = open(NEW, () => null), u = (await a.marshUrls(box, t, 12, 15)).map(x => x.replace("https://x.test/marsh/", "")).sort();
    eq(u, ["index.json", "names.json", "4/3/6.webp", "5/7/13.webp", "6/15/26.webp", "7/31/53.webp", "8/63/106.webp", "9/127/212.webp", "10/254/425.webp", "11/508/851.webp", "12/1016/1702.webp", "13/2032/3404.webp", "13/2033/3404.webp", "14/4064/6808.webp"].sort(), "tiles to save"); }
  { const a = open(OLD, () => null), u = await a.marshUrls(box, t, 12, 15); eq(u.length, 10, "the old index: zooms 4 to 11, the index and the names"); }

  // Drawing. Ground: a slanting shore, a one-pixel cut that steps down a diagonal, and a road over the water
  const SHORE = (X, Y) => X > 300 && X < 700 && X === Y + 190 ? 0 : Y > 260 + X * .15 ? 0 : 1;
  const world = (X, Y) => X === 900 || X === 901 ? 5 : SHORE(X, Y), tile = (tx, ty) => { const d = new Uint8Array(512 * 512); for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) d[y * 512 + x] = world(tx * 512 + x, ty * 512 + y); return d; };
  const Z = { ...NEW, have: { ...NEW.have, 12: "1016/1702 1017/1702", 13: "", 14: "" }, sparse: { 12: "1016/1703 1017/1703" } };
  const water = v => (v >>> 16 & 255) > 200 && (v >>> 8 & 255) < 60 && (v & 255) < 60, N = 512;
  for (const z of [12, 13, 15]) { const k = 2 ** (z - 12), a = open(Z, n => n === "12/1016/1702" ? tile(0, 0) : n === "12/1017/1702" ? tile(1, 0) : null), P = a.MarshLayer.prototype;
    await a.marshIndex(); const L1 = await a.marshTile("12/1016/1702"), yb = Math.floor((260 + 512 * .15) / 512 * k);
    const c1 = { x: 1017 * k - 1, y: 1702 * k + yb, z }, c2 = { x: 1017 * k, y: c1.y, z }, s1 = { name: "12/1016/1702", z: 12, x: 1016, y: 1702, k }, s2 = { ...s1, name: "12/1017/1702", x: 1017 };
    const el = canvas(), er = canvas(), ref = canvas(); for (const q of [el, er, ref]) q.width = q.height = N;
    const gap = P.paint(el, s1, L1, c1, N); eq(gap.map(g => g[0]), ["12/1017/1702"], `zoom ${z}: asks for the next tile's edge`);
    const L2 = await a.marshTile("12/1017/1702"); P.paint(er, s2, L2, c2, N); if (P.paint(ref, s1, L1, c1, N).length) fail(`zoom ${z}: nothing missing now`);
    const m = Math.min(N, 9 * k); P.paint(el, s1, L1, c1, N, { box: [N - m, 0, N, N] });
    let off = 0; for (let i = 0; i < N * N; i++) if (el.px[i] !== ref.px[i]) { off++; if (process.env.DBG) console.log(z, i % N, i / N | 0, el.px[i].toString(16), ref.px[i].toString(16)); } if (off) fail(`zoom ${z}: redrawing the edge strip leaves ${off} pixels different from a full drawing`);
    const first = (q, x) => { for (let y = N - 1; y >= 0; y--) if (!water(q.px[y * N + x])) return y; return -1; };
    const ya = first(ref, N - 1), yc = first(er, 0); if (ya < 0 || Math.abs(ya - yc) > Math.max(2, k / 2)) fail(`zoom ${z}: the shore jumps from ${ya} to ${yc} at the tile edge`); }
  { const a = open(Z, n => n === "12/1016/1702" ? tile(0, 0) : tile(1, 0)), P = a.MarshLayer.prototype; await a.marshIndex(); const d = await a.marshTile("12/1016/1702"); await a.marshTile("12/1017/1702");
    for (const z of [12, 14]) { const k = 2 ** (z - 12), el = canvas(), wet = new Uint8Array(N * N); el.width = el.height = N; let shut = 0;
      const c = { x: 1016 * k + Math.floor(400 * k / 512), y: 1702 * k + Math.floor(210 * k / 512), z }; P.paint(el, { name: "12/1016/1702", z: 12, x: 1016, y: 1702, k }, d, c, N, { wet });
      // follow the cut's middle, in steps of a quarter of a stored pixel
      for (let q = 0; q < 60; q += .25) { const x = Math.floor((400 + q + .5) * k - (c.x - 1016 * k) * 512), y = Math.floor((210 + q + .5) * k - (c.y - 1702 * k) * 512); if (x < 0 || y < 0 || x >= N || y >= N) continue; if (k > 1 && wet[y * N + x] < 100) shut++; if (k === 1 && q % 1 === 0 && wet[y * N + x] < 100) shut++; }
      if (shut) fail(`zoom ${z}: a one-pixel cut is closed in ${shut} places`); } }
  { const a = open(Z, n => tile(1, 0)), P = a.MarshLayer.prototype, el = canvas(); el.width = el.height = N; await a.marshIndex(); const d = await a.marshTile("12/1017/1702");
    P.paint(el, { name: "12/1017/1702", z: 12, x: 1017, y: 1702, k: 1 }, d, { x: 1017, y: 1702, z: 12 }, N); const v = el.px[490 * N + 388], w = el.px[490 * N + 380];
    if ((v & 255) < 200) fail("the road over the water isn't drawn"); if (!water(w)) fail("water beside a bridge is drawn as land"); }
  if (bad) process.exit(1);
})().catch(e => { console.error("FAIL:", e); process.exit(1); });
