// The Boat launches layer (app.js): what it leaves out and adds to launches.json, ramps mapped twice, how ramps group
// when zoomed out, and that a tapped ramp only says what the lists say.
// Run with: node tests/check_launches.js
const fs = require("fs"), path = require("path"), vm = require("vm");
const api = require("../scripts/scoring")(["launchList", "launchGroups", "launchHTML", "LAUNCH_EXTRA", "LAUNCH_NOT"]);
let bad = 0; const fail = m => { bad++; console.error("FAIL: " + m); };
const py = fs.readFileSync(path.join(__dirname, "../oc_ingest/places.py"), "utf8");

// The two lists the page shares with the hourly job say the same thing
const ex = vm.runInNewContext(py.match(/EXTRA_RAMPS = (\[\[[\s\S]*?\]\])/)[1]);
if (JSON.stringify(ex) !== JSON.stringify(api.LAUNCH_EXTRA)) fail("LAUNCH_EXTRA and EXTRA_RAMPS differ");
if (py.match(/NOT_PUBLIC = re\.compile\(r"(.*?)"/)[1] !== api.LAUNCH_NOT.source) fail("LAUNCH_NOT and NOT_PUBLIC differ");

// Old four-part rows and new six-part rows both work
const d = { launches: [[30.19048, -93.26745, "Boat launch", ""], [30.19048, -93.26756, "City Park Boat Ramp", "free"],   // one ramp, mapped twice
  [29.71173, -91.33277, "seaplane taxiway", ""], [29.53526, -89.72008, "Mardi Gras Pass", ""], [29.26, -89.96, "U.S. Coast Guard - Station Grand Isle", ""],
  [32.73684, -92.18915, "Boat launch", "", "2 lanes, concrete ramp", 2018], [32.73724, -92.19, "Ferry Road Landing", "fee"],
  [30.34736, -91.07827, "Kayak <b>Launch</b>", "free"]] };
const l = api.launchList(d), names = l.map(r => r.n);
if (l.length !== 4 + 3) fail(`${l.length} ramps, wanted 7: ${names.join(" | ")}`);
if (names.some(n => /taxiway|Mardi|Guard/.test(n))) fail("something that isn't a public ramp got through");
if (!names.includes("Leeville public boat launch")) fail("ramps OpenStreetMap lacks should be added");
const city = l.find(r => r.n === "City Park Boat Ramp"); if (!city || city.fee !== "free") fail("a ramp mapped twice keeps its name and fee");
if (api.launchList({ launches: [...d.launches, [29.2474, -90.2100, "Leeville launch", "free"]] }).filter(r => /Leeville/.test(r.n)).length !== 1) fail("an added ramp gives way once it's mapped");
for (const x of [null, {}, { launches: [] }, { launches: "x" }]) if (api.launchList(x).length) fail("no data means no ramps, not just our three");

// Every ramp is in exactly one group at every zoom, and they all stand alone close in
for (let z = 4; z <= 18; z++) {
  const g = api.launchGroups(l, z); if (g.reduce((a, x) => a + x.m.length, 0) !== l.length) fail(`zoom ${z}: ramps lost or doubled`);
  if (z >= 14 && g.length !== l.length) fail(`zoom ${z}: ramps should stand alone`);
  if (z === 5 && g.length >= l.length) fail("zoomed out, ramps should group");
}

// A ramp with no name says what water it's by, when the file knows
const wl = api.launchList({ launches: [[29.45, -90.47, "Boat launch", "", "", null, "Bayou Pointe au Chien"], [29.9, -90.1, "Boat launch", ""]] });
if (!/Boat launch near Bayou Pointe au Chien/.test(api.launchHTML(wl.find(r => r.w))) || /near undefined/.test(api.launchHTML(wl.find(r => !r.w && !r.extra)))) fail("water by an unnamed ramp");
if (!/data-gps="29\.45000, -90\.47000"/.test(api.launchHTML(wl.find(r => r.w)))) fail("GPS to copy");

// Tap text
const t = r => api.launchHTML(r).replace(/\s+/g, " ");
const plain = t(l.find(r => r.yr === 2018));
if (!/Public boat launch/.test(plain) || !/No name/.test(plain) || !/Fee not listed · 2 lanes, concrete ramp/.test(plain) || !/last edited in 2018/.test(plain) || !/miles? \w+ of Farmerville/.test(plain)) fail("unnamed ramp: " + plain);
if (!/Free/.test(t(city)) || !/dir\/\?api=1&destination=30\.19048,-93\.26756/.test(t(city))) fail("named ramp: " + t(city));
if (!/Charges a fee/.test(t(l.find(r => r.n === "Ferry Road Landing")))) fail("fee");
const kayak = t(l.find(r => /Kayak/.test(r.n))); if (/<b>Launch/.test(kayak) || !/may not take a trailer/.test(kayak)) fail("names are escaped and kayak launches say so");
if (/OpenStreetMap/.test(t(l.find(r => r.extra)))) fail("our added ramps aren't OpenStreetMap's");

console.log(bad ? `${bad} problem(s)` : "boat launches: all good");
process.exit(bad ? 1 : 0);
