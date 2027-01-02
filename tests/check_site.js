// Checks the static pages (landing, About, Contact, Terms, Privacy) so a slip can't reach the live site.
// Run with: node tests/check_site.js
const fs = require("fs"), path = require("path"), vm = require("vm");
const ROOT = path.join(__dirname, "..");
const PAGES = ["index.html", "about.html", "contact.html", "terms.html", "privacy.html"];
const read = f => fs.readFileSync(path.join(ROOT, f), "utf8");
let bad = 0;
const fail = m => { bad++; console.error("FAIL: " + m); };
const block = (h, re) => ((re.exec(h) || [])[0] || "").replace(/\s*aria-current="page"/g, "");
const heads = new Set(), foots = new Set();

for (const f of PAGES) {
  const h = read(f);
  if (!/<meta http-equiv="Content-Security-Policy" content="[^"]*script-src 'self'/.test(h)) fail(`${f}: missing or loose CSP meta`);
  if (/<script(?![^>]*\bsrc=)[^>]*>/i.test(h)) fail(`${f}: inline <script>`);
  if (/<style[\s>]/i.test(h)) fail(`${f}: inline <style>`);
  if (/\sstyle=/i.test(h)) fail(`${f}: style= attribute`);
  if (/\son[a-z]+=/i.test(h.replace(/<svg[\s\S]*?<\/svg>/g, ""))) fail(`${f}: inline event handler`);
  if ((h.match(/<h1[\s>]/g) || []).length !== 1) fail(`${f}: needs exactly one <h1>`);
  const title = (/<title>([^<]*)<\/title>/.exec(h) || [])[1] || "";
  if (!title.includes("OceanCast")) fail(`${f}: title lacks OceanCast`);
  if (/Ocean Cast|Oceancast|Ocean cast|OCEANcast/.test(h.replace(/OCEAN<\/span>/g, ""))) fail(`${f}: inconsistent brand spelling`);
  for (const m of h.replace(/<!--[\s\S]*?-->/g, "").matchAll(/(?:href|src)="([^"#:?]+)(?:[#?][^"]*)?"/g)) {
    if (/^(spots|fish)\//.test(m[1])) continue;   // written by scripts/pages.js in the hourly job
    if (!fs.existsSync(path.join(ROOT, m[1]))) fail(`${f}: broken link ${m[1]}`);
  }
  if (!h.includes("Scores are estimates, not guarantees. Not for navigation or safety decisions.")) fail(`${f}: footer disclaimer missing`);
  if (/terms|privacy/.test(f) && !/DRAFT &ndash; needs legal review|DRAFT – needs legal review/.test(h)) fail(`${f}: DRAFT banner missing`);
  // A draft must stay out of search results (and the sitemap) until it's final
  if (/DRAFT &ndash; needs legal review|DRAFT – needs legal review/.test(h) && !/<meta name="robots" content="noindex">/.test(h)) fail(`${f}: a DRAFT page needs <meta name="robots" content="noindex">`);
  if (!/<script src="site\.js">/.test(h)) fail(`${f}: site.js missing`);
  if (f === "index.html" && h.indexOf("forward.js") > h.indexOf("site.js")) fail("index.html: forward.js must load before site.js");
  heads.add(block(h, /<header class="bar">[\s\S]*?<\/header>/));
  foots.add(block(h, /<footer class="foot">[\s\S]*?<\/footer>/));
}
if (heads.size !== 1) fail("headers differ between pages");
if (foots.size !== 1) fail("footers differ between pages");

// manifest and service worker
const man = JSON.parse(read("manifest.webmanifest"));
if (man.start_url !== "map.html") fail("manifest start_url should be map.html");
const sw = read("sw.js");
for (const f of [...PAGES, "map.html", "tokens.css", "app.css", "mapui.css", "scoring.js", "account.js", "wind.js", "myalerts.js", "catches.js", "app.js", "mapui.js", "fonts/inter-tight.woff2", "fonts/jetbrains-mono.woff2", "site.css", "site.js", "forward.js"]) if (!sw.includes(`"${f}"`)) fail(`sw.js ASSETS lacks ${f}`);
const wf = read(".github/workflows/update.yml");
for (const f of [...PAGES, "map.html", "tokens.css", "app.css", "mapui.css", "scoring.js", "account.js", "wind.js", "myalerts.js", "catches.js", "app.js", "mapui.js", "site.css", "site.js", "forward.js", "favicon.svg", "apple-touch-icon.png"]) if (!wf.includes(f)) fail(`update.yml does not publish ${f}`);
// The live nautical chart: a picture of exactly the area asked for, from a host the page's policy allows, with NOAA's settings as it
// takes them (whole numbers as numbers and sizes as text: anything else gets an error instead of a chart)
{ const a = read("app.js"), vb = /const viewBox=.*;\n/.exec(a)[0], i = a.indexOf("const CHART_LIVE="), f = new Function(vb + a.slice(i, a.indexOf("const NoaaChart=", i)) + ";return chartLiveUrl")();
  for (const z of [7, 8, 9, 10, 12, 13, 15, 16]) for (const d of [1, 2, 3]) {
    const u = new URL(f({ x: -10018754.17, y: 3400000 }, { x: -10000000, y: 3440000.55 }, 585, 1266, d, z)), q = u.searchParams, [w, h] = q.get("size").split(",").map(Number);
    if (q.get("bbox") !== "-10018754.2,3400000.0,-10000000.0,3440000.6" && q.get("bbox") !== "-10018754.2,3400000.0,-10000000.0,3440000.5") fail("live chart asks for the wrong area: " + q.get("bbox"));
    if (Math.abs(w / h - 585 / 1266) > .002 || w !== 585 * Math.min(d, 2)) fail(`live chart size at sharpness ${d}: ${w}x${h}`);
    const P = JSON.parse(q.get("display_params")).ECDISParameters.DynamicParameters, g = Object.fromEntries(P.ParameterGroup.map(x => [x.name, x.Parameter]));
    if (P.Parameter[0].name !== "HonorScamin" || P.Parameter[0].value !== (z > 9 ? 1 : 2)) fail(`live chart drops depths at zoom ${z}`);
    if (g.TextSize.some(x => typeof x.value !== "string") || g.PointSymbolSize.some(x => typeof x.value !== "string") || g.TextGroups[0].value !== (z < 13 ? 1 : 2)) fail(`live chart settings at zoom ${z}`);
    if (!/\.noaa\.gov$/.test(u.hostname) || !/img-src[^;]*https:\/\/\*\.noaa\.gov/.test(read("map.html"))) fail("live chart host is not allowed by map.html's policy"); }
  const big = new URL(f({ x: 0, y: 0 }, { x: 1, y: 1 }, 3840, 2160, 2, 12)).searchParams.get("size").split(",").map(Number); if (big[0] * big[1] > 4.1e6) fail("live chart asks for too big a picture"); }
// The page and app.js carry the build id the deploy stamps into both
if (!/<meta name="oc-build" content="__OC_BUILD__">/.test(read("map.html"))) fail("map.html lacks the oc-build stamp");
if (!read("app.js").includes('OC_BUILD="__OC_BUILD__"')) fail("app.js lacks the OC_BUILD stamp");
if (!read("scoring.js").includes('OC_BUILD_SCORING="__OC_BUILD__"')) fail("scoring.js lacks the OC_BUILD_SCORING stamp");
if (!read("account.js").includes('OC_BUILD_ACCOUNT="__OC_BUILD__"')) fail("account.js lacks the OC_BUILD_ACCOUNT stamp");
if (!read("wind.js").includes('OC_BUILD_WIND="__OC_BUILD__"')) fail("wind.js lacks the OC_BUILD_WIND stamp");
if (!read("myalerts.js").includes('OC_BUILD_ALERTS="__OC_BUILD__"')) fail("myalerts.js lacks the OC_BUILD_ALERTS stamp");
if (!read("catches.js").includes('OC_BUILD_CATCHES="__OC_BUILD__"')) fail("catches.js lacks the OC_BUILD_CATCHES stamp");
if (!/sed -i "s\/__OC_BUILD__\/\$build\/g" site\/map\.html site\/scoring\.js site\/account\.js site\/wind\.js site\/myalerts\.js site\/catches\.js site\/app\.js site\/sw\.js/.test(wf)) fail("update.yml does not stamp the build id");
// Every local script a page loads must be cached for offline use and published by the deploy
{
  const { pageScripts } = require("../scripts/scoring");
  const copied = (wf.match(/cp index\.html[^\n]*/) || [""])[0].split(/\s+/);
  for (const page of ["map.html", ...PAGES]) for (const s of pageScripts(page).scripts) {
    if (!s.src) continue;
    if (!sw.includes(`"${s.src}"`)) fail(`sw.js ASSETS lacks ${s.src} (loaded by ${page})`);
    if (!copied.includes(s.src)) fail(`update.yml does not publish ${s.src} (loaded by ${page})`);
  }
}

// forward.js: which links go on to the app
function run(hash, search, o = {}) {
  let to = null;
  const ctx = { location: { hash, search, replace: u => { to = u; } }, document: { referrer: o.ref || "", documentElement: {}, addEventListener: () => {} },
    matchMedia: () => ({ matches: !!o.standalone }), navigator: {} };
  vm.runInNewContext(read("forward.js"), ctx);
  return to;
}
const cases = [
  ["#redfish/calc", "", {}, null], ["#tropical", "", {}, null],
  ["#access_token=x&type=recovery", "", {}, "map.html#access_token=x&type=recovery"],
  ["#error=access_denied&error_code=otp_expired", "", {}, "map.html#error=access_denied&error_code=otp_expired"],
  ["", "?code=abc", {}, "map.html?code=abc"], ["", "", { standalone: true }, "map.html"],
  ["#how", "", {}, null], ["", "", {}, null], ["", "", { standalone: true, ref: "https://x/LA-Fishing/map.html" }, null]];
for (const [h, s, o, want] of cases) { const got = run(h, s, o); if (got !== want) fail(`forward.js ${JSON.stringify([h, s, o])}: got ${got}, want ${want}`); }

// the one-tap banner for an old app link
{
  let ready = null, href = null; const p = { hidden: true, querySelector: () => ({ setAttribute: (k, v) => { href = v; } }) };
  vm.runInNewContext(read("forward.js"), { location: { hash: "#redfish/calc", search: "", replace: () => fail("forwarded #redfish/calc") },
    document: { referrer: "", documentElement: {}, addEventListener: (e, f) => { ready = f; }, getElementById: () => p }, matchMedia: () => ({ matches: false }), navigator: {} });
  if (ready) ready();
  if (href !== "map.html#redfish/calc" || p.hidden) fail(`resume banner: href ${href}, hidden ${p.hidden}`);
  if (!/id="resume" hidden/.test(read("index.html"))) fail("index.html: resume banner missing");
}

// Search and sharing: every page has a title, a description, and preview tags
const BASE = "https://kenny-powers-55-g.github.io/LA-Fishing/";
for (const f of [...PAGES, "map.html"]) {
  const h = read(f);
  const title = (/<title>([^<]*)<\/title>/.exec(h) || [])[1] || "";
  const desc = (/<meta name="description" content="([^"]*)"/.exec(h) || [])[1] || "";
  if (title.length < 20 || title.length > 75) fail(`${f}: title length ${title.length}`);
  if (desc.length < 50 || desc.length > 170) fail(`${f}: description length ${desc.length}`);
  for (const tag of ['property="og:title"', 'property="og:description"', 'property="og:image"', 'name="twitter:card"', 'name="twitter:image"', 'rel="canonical"'])
    if (!h.includes(tag)) fail(`${f}: missing ${tag}`);
}
const sm = read("sitemap.xml");
const noindex = f => /<meta name="robots" content="noindex">/.test(read(f));
for (const p of ["", "map.html", ...PAGES.slice(1)]) {
  const listed = sm.includes(`<loc>${BASE}${p}</loc>`), hidden = p && noindex(p);
  if (!listed && !hidden) fail(`sitemap.xml lacks ${BASE}${p}`);
  if (listed && hidden) fail(`sitemap.xml lists ${p}, which is marked noindex`);
}
if (!/^Sitemap: https:\/\/.+\/sitemap\.xml$/m.test(read("robots.txt"))) fail("robots.txt needs a Sitemap line");
// The marsh map draws its own tiles (no tile addresses), so saving an area must go through marshUrls
if (!/async function saveMapOffline[\s\S]{0,1500}base==="marsh"[\s\S]{0,60}marshUrls\(/.test(fs.readFileSync(path.join(ROOT, "app.js"), "utf8"))) fail("saving an area offline doesn't handle the marsh map");
if (!fs.existsSync(path.join(ROOT, "og-image.png"))) fail("og-image.png missing");

console.log(bad ? `${bad} problem(s)` : `site pages OK (${PAGES.length} pages, forward.js ${cases.length} cases)`);
process.exit(bad ? 1 : 0);
