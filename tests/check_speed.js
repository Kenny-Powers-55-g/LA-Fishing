// Checks that the speed shortcuts never change an answer: the remembered Louisiana clock matches the browser's own,
// best hours already worked out are dropped when what they came from changes, and the files phones save as one set
// (sw.js) are the ones the page loads and the deploy stamps. Run with: node tests/check_speed.js
const load = require("../scripts/scoring"), fs = require("fs"), path = require("path");
let bad = 0;
const fail = m => { bad++; console.error("FAIL: " + m); };
const H = 36e5, iso = t => new Date(t).toISOString();
const read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

// ---- The clock: two years of odd minutes, and every minute around the clock changes ----
{
  const api = load(["ctParts", "ctDay", "ctMidnight"], {}), WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const P = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", weekday: "short" });
  const D = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" });
  const times = [];
  for (let t = Date.UTC(2026, 0, 1); t < Date.UTC(2028, 0, 1); t += 7 * H + 11 * 6e4 + 1234) times.push(t);
  for (const d of ["2026-03-08T07:00Z", "2026-11-01T06:00Z", "2027-03-14T07:00Z", "2026-12-31T23:00Z", "2027-01-01T05:00Z"]) for (let m = 0; m < 180; m++) times.push(Date.parse(d) + m * 6e4);
  let n = 0;
  for (const t of times) {
    const o = Object.fromEntries(P.formatToParts(t).map(x => [x.type, x.value])), want = [+o.year, +o.month, +o.day, +o.hour % 24, +o.minute, WD.indexOf(o.weekday), D.format(t)].join();
    const g = api.ctParts(t), got = [g.y, g.mo, g.d, g.h, g.mi, g.wd, api.ctDay(t)].join();
    if (got !== want && n++ < 3) fail(`${iso(t)}: the clock says ${got}, not ${want}`);
  }
}

// ---- Best hours: remembered while nothing changes, worked out again when something does ----
{
  const NOW = Date.parse("2026-12-05T18:00:00Z"), N = 96, arr = v => Array(N).fill(v), storage = new Map([["boat", "large"]]);
  const cond = { temp: 70, sal: 18, wind: 5, tide: "Incoming", clar: "Stained", pres: "Steady", cloud: 30, trange: 1.2, dtemp: 0, front: 0, rain: 0, wl_anom: 0.5, wave: null };
  const fcOf = (wind, temp) => ({ start: iso(NOW - 12 * H), temp: arr(temp), wind: arr(wind), gust: arr(wind + 1), wdir: arr(90), cloud: arr(30), pres: arr("Steady"), tide: arr("Incoming"), trange: arr(1.2), front: arr(0), dtemp: arr(0), rain: arr(0), clar: arr("Stained"), wave: arr(0.5) });
  const api = load(["bbRank", "bestWindowFor", "dayScore", "ctDay", "setDATA", "setFC", "setCommunity"], { now: NOW, storage });
  const spot = { id: "barat", name: "barat", lat: 29.27, lon: -89.95, zone: "inshore", alerts: [], quality: {}, conditions: { ...cond } };
  const data = x => ({ generated: iso(NOW), spots: [{ ...spot, ...x }] }), fc = (w, t) => ({ generated: iso(NOW), spots: { barat: fcOf(w, t) } });
  const d = data(); api.setDATA(d); api.setFC(fc(5, 70));
  const day = api.ctDay(NOW + 24 * H), list = k => api.bbRank("redfish", "", k), sig = () => JSON.stringify([list("now"), list(day)].map(l => l.map(o => [o.v, o.lv, o.win])));
  const first = list(day), a = sig();
  if (!first.length) fail("no spot to check");
  if (list(day) !== first || api.bestWindowFor(d.spots[0], "redfish") !== api.bestWindowFor(d.spots[0], "redfish")) fail("nothing changed, but the best hours were worked out again");
  const expect = (what, changed) => { const b = sig(); if (changed === (b === a)) fail(`${what}: the list ${changed ? "kept its old answer" : "changed"} ${b}`); };
  storage.set("boat", "small"); api.setFC(fc(22, 70)); expect("a windier forecast and a smaller boat", true);
  const rough = list(day)[0].lv; storage.set("boat", "none"); if (list(day)[0].lv === rough) fail("a changed boat kept the old boat verdict");
  storage.set("boat", "large"); api.setFC(fc(5, 48)); expect("a colder forecast", true);
  api.setFC(fc(5, 70)); expect("the same forecast again", false);
  api.setDATA(data({ conditions: { ...cond, temp: 45 } })); expect("new readings", true);
  api.setDATA(data()); expect("the same readings again", false);
}

// ---- The saved set: what the page loads, what the deploy stamps, and what it asks for early are the same files ----
{
  const sw = read("sw.js"), wf = read(".github/workflows/update.yml"), map = read("map.html");
  const set = JSON.parse(/const SET = (\[[^\]]*\])/.exec(sw)[1]), own = (/own="([^"]*)"/.exec(wf) || [, ""])[1].split(" ");
  if ([...set].sort().join() !== [...own].sort().join()) fail(`sw.js SET and update.yml "own" differ:\n  ${set}\n  ${own}`);
  for (const page of ["map.html", "index.html", "about.html", "contact.html", "terms.html", "privacy.html"])
    for (const m of read(page).matchAll(/<(?:script src|link rel="stylesheet" href)="([^":']+)"/g)) if (!set.includes(m[1])) fail(`${page} loads ${m[1]}, which isn't in sw.js SET`);
  const tags = re => [...map.matchAll(re)].map(m => m[1]).sort().join();
  const js = [tags(/<script src="([^"']+)"/g), tags(/<link rel="preload" href="([^"]+)" as="script"/g)];
  const css = [tags(/<link rel="stylesheet" href="([^":]+)"/g), tags(/<link rel="preload" href="([^"]+)" as="style"/g)];
  if (js[0] !== js[1]) fail(`map.html asks early for other scripts than it runs:\n  ${js.join("\n  ")}`);
  if (css[0] !== css[1]) fail(`map.html asks early for other stylesheets than it uses:\n  ${css.join("\n  ")}`);
  const lf = [...map.matchAll(/leaflet\.min\.js\?oc=2"[^>]*integrity="([^"]+)"/g)].map(m => m[1]);
  if (lf.length !== 2 || lf[0] !== lf[1]) fail("the map library's early request and its script tag need the same integrity hash");
}
if (bad) process.exit(1);
console.log("Speed checks OK");
process.exit(0);   // the page's own timers would go on running
