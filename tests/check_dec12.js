// Checks for the bugs fixed on Dec 12-13, 2026: a "steady" window across no-go hours, forecast hours after
// dark, the shrimp factor following the device's time zone, and the trend-vs-yesterday day key.
// Run with: node tests/check_dec12.js   (also try TZ=UTC or TZ=Asia/Tokyo: the results must not change)
const load = require("../scripts/scoring");
let bad = 0;
const fail = m => { bad++; console.error("FAIL: " + m); };
const a = load(["pickWindow", "shrimpInfo", "lightNow", "sunMins", "ymd", "todayOpen"]);

// 1. Safe windows on both sides of two no-go hours are not one "steady" stretch
const t0 = Date.UTC(2026, 11, 14, 12), hs = [];
for (let i = 0; i < 12; i++) hs.push({ ts: t0 + i * 36e5, v: 70 + (i % 2), lv: i === 5 || i === 6 ? 0 : 2, dark: false });
const w = a.pickWindow(hs);
if (!w) fail("pickWindow found no window");
else if (w.steady && hs.some(h => h.lv === 0 && h.ts >= w.steady.from && h.ts < w.steady.to)) fail("the steady stretch runs through no-go hours");
// ...while an unbroken day still counts as steady
const ok = a.pickWindow(hs.map(h => ({ ...h, lv: 2 })));
if (!ok || !ok.steady) fail("an even, all-safe day should still be steady");

// 2. The shrimp factor uses the Louisiana date: 7 PM CST Nov 30 is still November (01:00Z Dec 1)
const ts = Date.UTC(2026, 11, 1, 1), c = { tide: "Outgoing", sal: 15, temp: 65 };
const s = a.shrimpInfo(c, ts), s2 = a.shrimpInfo(c, Date.UTC(2026, 10, 30, 20));
if (Math.abs(s.s - s2.s) > 0.05) fail(`shrimp factor at 7 PM Nov 30 Central (${s.s}) should match earlier that day (${s2.s})`);

// 3. "Yesterday" is the Louisiana date: at 8 PM CST Dec 12 (02:00Z Dec 13) today is Dec 12
if (a.ymd(Date.UTC(2026, 11, 13, 2)) !== "2026-12-12") fail("ymd should give the Louisiana date");

// 4. An hour that ends more than ~40 min after sunset isn't a daylight hour (Grand Isle, Feb 20 2027, sunset 23:52Z)
const spot = { lat: 29.24, lon: -90.0 };
const dark = t => a.lightNow(spot, t) === "Night" || a.lightNow(spot, t + 80 * 6e4) === "Night";
if (dark(Date.UTC(2027, 1, 20, 23))) fail("the hour ending 8 min after sunset should still count");
if (!dark(Date.UTC(2027, 1, 21, 0))) fail("the hour ending 68 min after sunset should not count");

// 5. "Today" in the best-spots days follows sunset, not a fixed hour (Dec sunset ~5 PM CST, June ~8 PM CDT)
if (!a.todayOpen(undefined, undefined, Date.UTC(2026, 11, 14, 19))) fail("1 PM in December should still offer today");
if (a.todayOpen(undefined, undefined, Date.UTC(2026, 11, 14, 21))) fail("3 PM in December leaves no 3-hour window before dark");
if (!a.todayOpen(undefined, undefined, Date.UTC(2027, 5, 15, 21))) fail("4 PM in June should still offer today");

console.log(bad ? `${bad} problem(s)` : "Dec 12 fixes OK");
process.exit(bad ? 1 : 0);
