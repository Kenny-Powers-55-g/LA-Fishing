// Syntax-checks every script map.html runs (inline blocks and its own files) so a typo can't reach the live site.
// Run with: node tests/check_page.js
const fs = require("fs"), path = require("path");
const html = fs.readFileSync(path.join(__dirname, "..", "map.html"), "utf8");
const list = require("../scripts/scoring").pageScripts().scripts, scripts = list.map(s => s.code);
if (!list.some(s => !s.src)) { console.error("No inline scripts found in map.html"); process.exit(1); }
// The page and every script it runs, for the checks below that look for code wherever it lives
const code = html + "\n" + scripts.join("\n");
let bad = 0;
list.forEach(s => {
  try { new Function(s.code); }
  catch (e) { bad++; console.error(`${s.name}: ${e.message}`); }
});
for (const id of ["map", "detail", "ranks", "tabs", "outlook", "status"]) {
  if (!html.includes(`id="${id}"`)) { bad++; console.error(`Missing element #${id}`); }
}
// Security policy: inline scripts only run if their fingerprints are listed. The deploy refreshes
// them, so a stale list here is only a warning (it must never block the hourly data update).
if (!/<meta http-equiv="Content-Security-Policy"/.test(html)) { bad++; console.error("Missing the Content-Security-Policy meta tag"); }
else {
  const r = require("child_process").spawnSync(process.execPath, [path.join(__dirname, "..", "scripts", "csp.js"), "--check", path.join(__dirname, "..", "map.html")], { encoding: "utf8" });
  if (r.status !== 0) console.warn("Warning: " + (r.stderr || r.stdout).trim());
}
// Data files must be loaded through dataPath() so the iPhone app can load them from the live site. The one
// exception is map.html's early website-only request (window.OC_EARLY), which app.js ignores in the app.
const rawData = code.match(/(?<!OC_EARLY=)fetch\(\s*["'`][a-z_]+\.json/g);
if (rawData) { bad++; console.error(`Data file loaded without dataPath(): ${rawData.join(", ")}`); }
if (!/fetch\(dataPath\(f\)/.test(code)) { bad++; console.error("Map-layer data isn't loaded through dataPath()"); }
// config.js dataUrl (used only by the app) must be an https address ending in "/", and allowed by the policy
{
  const cfg = fs.readFileSync(path.join(__dirname, "..", "config.js"), "utf8"), m = /dataUrl:\s*"([^"]*)"/.exec(cfg);
  if (!m || !/^https:\/\/[^\s"'<>]+\/$/.test(m[1])) { bad++; console.error(`config.js dataUrl must be an https address ending in "/" (found ${m ? m[1] : "none"})`); }
  else {
    const csp = (/<meta http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(html) || [])[1] || "";
    const connect = (/connect-src([^;]*)/.exec(csp) || [])[1] || "", origin = new URL(m[1]).origin;
    if (!connect.split(/\s+/).includes(origin)) { bad++; console.error(`The security policy's connect-src doesn't allow config.js dataUrl (${origin})`); }
  }
}
// The policy names exact script files and this site's own Supabase project, never whole sites or *.supabase.co
{
  const csp = (/<meta http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(html) || [])[1] || "";
  const scriptSrc = ((/script-src([^;]*)/.exec(csp) || [])[1] || "").trim().split(/\s+/), connect = ((/connect-src([^;]*)/.exec(csp) || [])[1] || "").trim().split(/\s+/);
  for (const src of scriptSrc) if (/^https:\/\/[^/]+\/?$/.test(src)) { bad++; console.error(`script-src allows a whole site (${src}); list the exact script file instead`); }
  const used = [...html.matchAll(/<script src="(https:[^"?]*)/g), ...code.matchAll(/loadScript\("(https:[^"?]*)/g)].map(m => m[1]);
  for (const u of used) if (!scriptSrc.some(src => src === u || (src.endsWith("/") && u.startsWith(src)))) { bad++; console.error(`script-src doesn't list ${u}, which the page loads`); }
  if (connect.some(c => c.includes("*.supabase.co"))) { bad++; console.error("connect-src allows every Supabase project; list this site's own project"); }
  const cfg = fs.readFileSync(path.join(__dirname, "..", "config.js"), "utf8"), su = (/supabaseUrl:\s*"([^"]*)"/.exec(cfg) || [])[1];
  if (su) { const o = new URL(su).origin; for (const want of [o, o.replace(/^https:/, "wss:")]) if (!connect.includes(want)) { bad++; console.error(`connect-src doesn't allow ${want} (config.js supabaseUrl)`); } }
}
// The street and satellite maps: the policy must let them show (img-src) and be saved for offline (connect-src), and sw.js must
// hand the saved copies back. OpenStreetMap's own tile server doesn't allow saving and may drop commercial sites: don't go back to it.
{
  const csp = (/<meta http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(html) || [])[1] || "", sw = fs.readFileSync(path.join(__dirname, "..", "sw.js"), "utf8");
  for (const d of ["img-src", "connect-src"]) if (!((new RegExp(d + "([^;]*)").exec(csp) || [])[1] || "").split(/\s+/).includes("https://basemap.nationalmap.gov")) { bad++; console.error(`${d} doesn't allow the USGS satellite map`); }
  const re = new RegExp((/const TILE_RE = \/(.*)\/;/.exec(sw) || [])[1] || "$^");
  for (const d of ["img-src", "connect-src"]) if (!new RegExp(d + "[^;]*https://tigerweb\\.geo\\.census\\.gov").test(csp)) { bad++; console.error(`${d} doesn't allow the street names`); }
  // Saved street squares: read back with no signal, and each 512 px of map with 48 px round it
  const f = new Function("MERC", ["const viewBox=", "const STREET_LOOK=", "const streetAsk=", "const streetUrl="].map(k => { const i = code.indexOf(k); return code.slice(i, code.indexOf(";\n", i) + 1 || undefined); }).join("\n") + ";return streetUrl")(20037508.342789244), u = f({ x: 1031, y: 1700, z: 13 }, true);
  if (!re.test(u)) { bad++; console.error("sw.js doesn't hand back saved street names"); }
  const q = new URL(u).searchParams.get("bbox").split(",").map(Number), w = 2 * 20037508.342789244 / 4096;
  if (Math.abs(q[2] - q[0] - w * 608 / 512) > .01 || Math.abs(q[0] + w * 48 / 512 - (-20037508.342789244 + 1031 * w)) > .01 || Math.abs(q[3] - w * 48 / 512 - (20037508.342789244 - 1700 * w)) > .01) { bad++; console.error("a saved street square is in the wrong place"); }
  if (/tile\.openstreetmap\.org/.test(code + csp)) { bad++; console.error("The map uses OpenStreetMap's own tile server; use our own street map"); }
}
for (const m of html.matchAll(/<script src="https:[^"]*"[^>]*>/g))
  if (!/integrity="sha(256|384|512)-/.test(m[0])) { bad++; console.error(`External script without an integrity hash: ${m[0]}`); }
// First-time-user basics: the plain tab name, the three layer groups, and a plain explanation for every extra layer
if (!/data-panel="fish">Today<\/button>/.test(html)) { bad++; console.error('The first tab should be called "Today"'); }
for (const g of ["Water", "Structure", "Weather"]) if (!new RegExp(`<h4 id="lyg-${g.toLowerCase()}">${g}</h4>`).test(html)) { bad++; console.error(`Layer group "${g}" missing`); }
for (const m of html.matchAll(/<input type="checkbox" (?:data-ov|data-sat)="(\w+)"/g)) {
  if (m[1] === "friends") continue;
  if (!new RegExp(`<p class="lyr-x" id="lyx-${m[1]}" hidden>[^<]{20,}</p>`).test(html)) { bad++; console.error(`Layer "${m[1]}" has no plain-language explanation`); }
}
// Code that ended up on the end of a // comment never runs (it lost the offline depth tiles and your own pins' forecast once)
for (const f of fs.readdirSync(path.join(__dirname, "..")).filter(f => f.endsWith(".js")))
  fs.readFileSync(path.join(__dirname, "..", f), "utf8").split("\n").forEach((l, i) => {
    const c = (/(?:^|[\s;{}])\/\/(.*)$/.exec(l) || [])[1];
    if (c && /\w(?:const|let|var)[\s\[{]\S*\s*=|\w(?:for|if|while)\((?:const|let|var|!)|;\s*(?:const|let|var)\s+\w+\s*=/.test(c)) { bad++; console.error(`${f}:${i + 1} has code inside a comment`); }
  });
// "Save this area for offline" with the Depth layer on: lists the depth tiles in view
{
  const src = /async function depthOfflineUrls[\s\S]*?\n return out\.map[^\n]*\}/.exec(code)[0];
  const t = (lat, lon, z) => [Math.floor((lon + 180) / 360 * 2 ** z), Math.floor((1 - Math.log(Math.tan(lat * Math.PI / 180) + 1 / Math.cos(lat * Math.PI / 180)) / Math.PI) / 2 * 2 ** z)];
  const [x, y] = t(29.25, -90, 12), region = { zmax: 14, have: { 12: new Set([x + "/" + y]) } };
  const b = { getWest: () => -90.1, getEast: () => -89.9, getSouth: () => 29.2, getNorth: () => 29.3 };
  const fn = new Function("depthIndex", "depthRegion", "depthPath", "DEPTH_DIR", "MAP", "location", src + ";return depthOfflineUrls")(
    async () => [{ id: "r", box: [-91, 29, -89, 30] }], async () => region, id => "depth/" + id + "/", "depth/", { getZoom: () => 11 }, { href: "https://x.test/map.html" });
  fn(b, t).then(u => { if (!u.includes(`https://x.test/depth/r/12/${x}/${y}.png`)) throw new Error("no depth tile in the list: " + u); })
    .catch(e => { console.error("Saving the Depth layer for offline fails: " + e.message); process.exit(1); });
}
// The "Last changed" date written in the page must match MODEL_UPDATED
{
  const mu = (/const MODEL_UPDATED="(\d{4}-\d\d-\d\d)"/.exec(code) || [])[1];
  const shown = (/Last changed <b id="modeldate">([^<]+)<\/b>/.exec(html) || [])[1];
  const want = mu && new Date(mu + "T12:00:00").toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
  if (!shown || shown !== want) { bad++; console.error(`"Last changed" date is "${shown}", expected "${want}" (MODEL_UPDATED)`); }
}
// Wind and waves: the card is drawn inside the spot details, the map has a wind layer and its time bar
if (/Sea state and go windows/.test(html)) { bad++; console.error('The old "Sea state and go windows" card should be gone'); }
if (!/id="windwaves"/.test(code)) { bad++; console.error("Missing the Wind and waves section"); }
if (!/data-wu="kt"/.test(code)) { bad++; console.error("Missing the mph/kt switch"); }
for (const id of ["windbar", "wbrange", "wbnow"]) if (!html.includes(`id="${id}"`)) { bad++; console.error(`Missing #${id}`); }
if (!/data-ov="wind"/.test(html)) { bad++; console.error("Missing the Wind forecast layer"); }
// First-visit questions, the answer and search
for (const id of ["ask", "bestbets", "bbanswer", "bblist", "finddlg", "findq"]) if (!html.includes(`id="${id}"`)) { bad++; console.error(`Missing #${id}`); }
if (/Best right now/.test(code)) { bad++; console.error('"Best right now" should be replaced by Today\'s best bets'); }
if (!code.includes('"scores-daily.json"')) { bad++; console.error("Map does not load scores-daily.json for the trend numbers"); }
console.log(bad ? `${bad} problem(s)` : `map.html OK (${scripts.length} script${scripts.length > 1 ? "s" : ""})`);
process.exit(bad ? 1 : 0);
