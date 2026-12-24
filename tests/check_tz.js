// Forecast days and hours are Louisiana's whatever time zone the phone is set to. Runs the page code with the
// clock stopped at a few moments, under several time zones, and checks every zone gives the same days, the same
// Louisiana midnights and the same hour labels. Run with: node tests/check_tz.js
const { execFileSync } = require("child_process");
const ZONES = ["America/Chicago", "UTC", "Asia/Tokyo", "America/Los_Angeles", "America/New_York", "Pacific/Auckland"];
const MOMENTS = [
  ["Dec 24, 3 PM CT", Date.parse("2026-12-24T21:00:00Z")],
  ["Dec 24, 8 PM CT (after dark: today drops off the hour chart)", Date.parse("2026-12-25T02:00:00Z")],
  ["Mar 8, the spring-forward day", Date.parse("2026-03-08T17:00:00Z")],
  ["Nov 1, the fall-back day", Date.parse("2026-11-01T17:00:00Z")],
];

if (process.argv[2] === "--child") {
  const now = +process.argv[3];
  const load = require("../scripts/scoring");
  const api = load(["ctParts", "ctDay", "ctHour", "ctMidnight", "ctKeyStart", "hsDays", "bbDays", "dayLong", "setFC", "SP"], { now });
  const start = api.ctMidnight(now, -1), n = 24 * 9;
  const f = { start: new Date(start).toISOString(), temp: Array(n).fill(70), wind: Array(n).fill(8), gust: Array(n).fill(12), wdir: Array(n).fill(90), wave: Array(n).fill(1) };
  api.setFC({ spots: { a: f } });
  const mids = [0, 1, 2, 3].map(d => api.ctMidnight(now, d));
  const out = {
    day: api.ctDay(now), hour: api.ctHour(now),
    midnights: mids.map(t => [new Date(t).toISOString(), api.ctHour(t), api.ctDay(t)]),
    keyStart: api.ctKeyStart(api.ctDay(now)) === mids[0],
    hsDays: api.hsDays(f).map(d => [d.n, new Date(d.k).toISOString()]),
    bbDays: api.bbDays().map(d => [d.k, d.n]),
    dayLong: [api.dayLong(api.ctDay(now)), api.dayLong(api.ctDay(mids[1]))],
    hourLabel: new Date(mids[0] + 6 * 36e5).toLocaleTimeString([], { timeZone: "America/Chicago", hour: "numeric" }),
  };
  process.stdout.write(JSON.stringify(out));
  process.exit(0);
}

let bad = 0;
const fail = m => { bad++; console.error("FAIL: " + m); };
for (const [label, now] of MOMENTS) {
  const res = {};
  for (const tz of ZONES) res[tz] = execFileSync(process.execPath, [__filename, "--child", String(now)], { env: { ...process.env, TZ: tz } }).toString();
  const base = res["America/Chicago"], b = JSON.parse(base);
  for (const tz of ZONES) if (res[tz] !== base) fail(`${label}: ${tz} differs from Chicago:\n  ${res[tz]}\n  ${base}`);
  for (const [iso, h, day] of b.midnights) if (h !== 0) fail(`${label}: Louisiana midnight ${iso} (${day}) is hour ${h}`);
  if (!b.keyStart) fail(`${label}: ctKeyStart of today isn't today's midnight`);
  if (b.dayLong[0] !== "Today") fail(`${label}: dayLong(today) is ${b.dayLong[0]}`);
  if (!/spring|fall/.test(label) && b.hourLabel !== "6 AM") fail(`${label}: 6 hours after midnight reads ${b.hourLabel}`);   // 5 or 7 AM on the clock-change days
}
// The day strip on Dec 24 at 3 PM: Thursday is today, then Fri 25...
{
  const b = JSON.parse(execFileSync(process.execPath, [__filename, "--child", String(MOMENTS[0][1])], { env: { ...process.env, TZ: "Asia/Tokyo" } }).toString());
  if (b.day !== "2026-12-24") fail(`Tokyo phone: Louisiana's date should be 2026-12-24, got ${b.day}`);
  if (!b.bbDays.some(d => d[0] === "2026-12-25" && /Fri 25/.test(d[1]))) fail(`Tokyo phone: day strip lacks Fri 25: ${JSON.stringify(b.bbDays)}`);
  if (b.hsDays[0][0] !== "Today" || b.hsDays[0][1] !== "2026-12-24T06:00:00.000Z") fail(`Tokyo phone: hour chart should start today at Louisiana midnight: ${JSON.stringify(b.hsDays[0])}`);
  const late = JSON.parse(execFileSync(process.execPath, [__filename, "--child", String(MOMENTS[1][1])], { env: { ...process.env, TZ: "UTC" } }).toString());
  if (late.day !== "2026-12-24" || late.hsDays[0][0] !== "Tomorrow") fail(`8 PM CT on a UTC phone: still Dec 24 and the chart starts tomorrow: ${JSON.stringify(late.hsDays[0])} ${late.day}`);
  const spring = JSON.parse(execFileSync(process.execPath, [__filename, "--child", String(MOMENTS[2][1])], { env: { ...process.env, TZ: "UTC" } }).toString());
  if (spring.midnights[0][0] !== "2026-03-08T06:00:00.000Z" || spring.midnights[1][0] !== "2026-03-09T05:00:00.000Z") fail(`spring forward midnights: ${JSON.stringify(spring.midnights)}`);
}
if (bad) { console.error(`${bad} time zone check(s) failed`); process.exit(1); }
console.log(`time zone checks passed (${ZONES.length} zones, ${MOMENTS.length} moments)`);
