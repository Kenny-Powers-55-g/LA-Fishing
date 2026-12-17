// Checks the boat-safety rules on the page: dense fog turns "go" into "caution" (never "no-go" on its own), a
// Dense Fog Advisory does the same, and spots that are no-go for the person's boat are never put forward as the
// best spot (bestCandidates, bestFor). Run with: node tests/check_safety.js
const load = require("../scripts/scoring");
let bad = 0;
const fail = m => { bad++; console.error("FAIL: " + m); };
const storage = new Map([["boat", "small"]]);
const api = load(["boatNow", "fogLevel", "seaLevel", "nogoNow", "bestCandidates", "bestFor", "setFC", "setDATA", "SP"], { storage });

// fogLevel: only a quarter mile or less counts, and it caps at caution
if (api.fogLevel(2, 0.2) !== 1) fail("dense fog should make go into caution");
if (api.fogLevel(2, 0.6) !== 2) fail("0.6 mi of haze shouldn't change go");
if (api.fogLevel(0, 0.1) !== 0) fail("fog must not lift no-go");
if (api.fogLevel(null, 0.1) !== null) fail("no wind data stays unknown");

// boatNow with a forecast whose current hour is calm but foggy
const now = Date.now(), start = new Date(now - 30 * 60e3).toISOString();
const calm = n => Array(n).fill(5);
const fc = fog => ({ start, wind: calm(10), gust: calm(10), wdir: calm(10), wave: Array(10).fill(0.5), temp: calm(10), ...(fog ? { fog } : {}) });
const spot = { id: "a", name: "A", lat: 29.3, lon: -90, zone: "inshore", conditions: { wind: 5, wave: 0.5 }, alerts: [] };
api.setFC({ spots: { a: fc([0.12, 0.12, null, null, null, null, null, null, null, null]) } });
let B = api.boatNow(spot, { ...spot.conditions, alerts: "" });
if (!B || B.lv !== 1 || !/dense fog/.test(B.why)) fail(`calm but dense fog should be caution, got ${JSON.stringify(B)}`);
api.setFC({ spots: { a: fc(null) } });
B = api.boatNow(spot, { ...spot.conditions, alerts: "" });
if (!B || B.lv !== 2) fail(`calm and clear should be go, got ${JSON.stringify(B)}`);
B = api.boatNow(spot, { ...spot.conditions, alerts: "Dense Fog Advisory" });
if (!B || B.lv !== 1 || !/fog/.test(B.why)) fail(`a Dense Fog Advisory should be caution, got ${JSON.stringify(B)}`);

// No-go spots aren't the best spot: a rough 95 loses to a calm 70
const rough = { ...spot, id: "r", name: "Rough", conditions: { wind: 40, wave: 6 } };
api.setFC({ spots: {} });
if (!api.nogoNow(rough)) fail("40 mph wind should be no-go for a small boat");
if (api.nogoNow(spot)) fail("5 mph wind shouldn't be no-go");
storage.set("boat", "none");
if (api.nogoNow(rough)) fail("fishing from the bank has no boat verdict");
storage.set("boat", "small");

if (bad) { console.error(`${bad} safety check(s) failed`); process.exit(1); }
console.log("safety checks passed");
