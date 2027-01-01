// Keeps one copy a day of what the site said, so its forecasts can be checked later against what really happened.
// A forecast that isn't saved on the day can't be made again afterwards. Run by .github/workflows/archive.yml in the
// evening (Louisiana time); the files go on the "forecast-log" branch, away from the site's code.
//
//   node scripts/archive.js <folder with latest.json, forecast.json, community.json> <archive folder>
//
// Writes, for the Louisiana day the data is from:
//   <year>/<date>/latest.json.gz     every reading, as published
//   <year>/<date>/forecast.json.gz   the 7-day forecast, as published
//   <year>/<date>/scores.json.gz     { generated, model, now: { "spot|fish": score }, days: { "spot|fish":
//                                    [[date, best 3-hour score, its first hour UTC], ...] } } for a small boat
// Prints "saved" or "skipped: why". A day already saved is never changed. Data 3 hours old or more isn't saved: the
// next try that evening may find fresh data. Nothing personal is in any of it: public readings and the site's own scores.
const fs = require("fs"), path = require("path"), zlib = require("zlib");
const CT = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" });
const MAX_AGE_H = 3;

function archive(from, to, now = Date.now()) {
  const text = f => fs.readFileSync(path.join(from, f), "utf8");
  const lt = text("latest.json"), ft = text("forecast.json"), latest = JSON.parse(lt), fc = JSON.parse(ft);
  if (!Array.isArray(latest.spots) || !latest.spots.length || !fc.spots || !Object.keys(fc.spots).length) throw new Error("latest.json or forecast.json has no spots");
  const made = Date.parse(latest.generated), age = (now - made) / 36e5;
  if (!(age < MAX_AGE_H)) return `skipped: the live data is ${Math.round(age)} hours old`;
  const day = CT.format(made), dir = path.join(to, day.slice(0, 4), day);
  if (fs.existsSync(path.join(dir, "scores.json.gz"))) return `skipped: ${day} is already saved`;

  // Scored at the moment the data was made, the way the page does it with nobody's own settings
  const api = require("./scoring")(["SP", "score", "fcHours", "pickWindow", "MODEL_UPDATED", "setDATA", "setFC", "setCommunity"], { now: made });
  api.setDATA(structuredClone(latest)); api.setFC(fc);
  let comm = null; try { comm = JSON.parse(text("community.json")); } catch (e) {}
  api.setCommunity(comm);
  const nowS = {}, days = {};
  for (const s of latest.spots) for (const k of Object.keys(api.SP)) {
    if (s.user) continue;
    const r = api.score(k, s, made); if (r.gate || typeof r.total !== "number") continue;
    nowS[`${s.id}|${k}`] = r.total;
    const f = fc.spots[s.id]; if (!f || !f.temp) continue;
    const by = {}; for (const h of api.fcHours(s, k, f, made, Infinity)) (by[CT.format(h.ts)] = by[CT.format(h.ts)] || []).push(h);
    const out = Object.entries(by).map(([d, hs]) => { const w = api.pickWindow(hs); return w && [d, w.v, new Date(w.from).toISOString().slice(0, 13) + "Z"]; }).filter(Boolean);
    if (out.length) days[`${s.id}|${k}`] = out;
  }
  if (!Object.keys(nowS).length) throw new Error("nothing could be scored");
  fs.mkdirSync(dir, { recursive: true });
  const put = (f, t) => fs.writeFileSync(path.join(dir, f), zlib.gzipSync(t, { level: 9 }));
  put("latest.json.gz", lt); put("forecast.json.gz", ft);
  put("scores.json.gz", JSON.stringify({ generated: latest.generated, model: api.MODEL_UPDATED, now: nowS, days }));   // last: marks the day as done
  return `saved: ${day}, ${Object.keys(nowS).length} scores`;
}
module.exports = { archive };
if (require.main === module) {
  try { console.log(archive(process.argv[2], process.argv[3])); process.exit(0); }   // the page's code leaves timers behind
  catch (e) { console.error("archive: " + e.message); process.exit(1); }
}
