// Checks what a map tap says with the Oyster reefs layer on (oysterTap, oysterTapHTML in app.js): the patch under the
// tap and that patch's own size, the nearest patch and its direction, the seed ground. Run: node tests/check_oysters.js
const assert = require("assert");
const api = require("../scripts/scoring")(["oysterTap", "oysterTapHTML"]);
const sq = (la, lo, d) => [[la, lo], [la + d, lo], [la + d, lo + d], [la, lo + d], [la, lo]];
const d = {
  // two patches in one record, whose 9,999 acres are for the whole record; the first has a hole
  reefs: [["LDWF oyster reef", 9999, [[sq(29.5, -90, .01), sq(29.504, -89.996, .002)], [sq(29.6, -90, .01)]]],
    ["LDWF cultch plant (limestone)", 12, [[sq(29.5, -90, .003)]]]],
  seed: [["Lake <b>Test Seed Ground", 1, [[sq(29.4, -90.1, .3)]]]],
};
const on = api.oysterTap(d, 29.608, -89.995);
assert.strictEqual(on.mi, 0);
assert(Math.abs(on.acres - 265) < 5, "acres of the patch, not the record: " + on.acres);   // .01 x .01 deg at 29.6 N
assert(Math.abs(api.oysterTap(d, 29.508, -89.995).acres - 265 * .96) < 5, "hole taken out");
assert(/limestone/.test(api.oysterTap(d, 29.501, -89.999).reef), "planted shell wins where they overlap");
const hole = api.oysterTap(d, 29.505, -89.995);
assert(hole.mi > 0, "a hole isn't reef");
const e = api.oysterTap(d, 29.605, -89.98);
assert.strictEqual(e.dir, "W"); assert(Math.abs(e.mi - .6) < .02, "0.01 deg of longitude: " + e.mi);
assert.strictEqual(api.oysterTap(d, 29.62, -89.995).dir, "S");
const none = api.oysterTap(d, 28, -90);
assert.strictEqual(none.mi, null); assert.strictEqual(none.seed, null);
assert(none.far && !/oyster|Taking/.test(api.oysterTapHTML(none)));          // far offshore: nothing to say
assert(/within 3 miles/.test(api.oysterTapHTML({ ...none, far: false })));
const h = api.oysterTapHTML(on);
assert(h.includes("265 acres") && h.includes("Lake &lt;b&gt;Test") && h.includes("written permission") && !h.includes("9,999"));
assert(/limestone planted by LDWF/.test(api.oysterTapHTML(api.oysterTap(d, 29.501, -89.999))));
console.log("oysters: ok");
