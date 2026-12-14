// Checks count.js, the anonymous visit counter, in a made-up browser: what one page sends, that a device is
// counted once a day/week/month and a visit once per session, that in-app events count once per visit, and that
// "do not track" or the owner's switch sends nothing. Also that every page loads it and the deploy ships it.
// Run with: node tests/check_count.js
const fs = require("fs"), path = require("path"), vm = require("vm");
const ROOT = path.join(__dirname, ".."), SRC = fs.readFileSync(path.join(ROOT, "count.js"), "utf8");
let bad = 0;
const fail = m => { bad++; console.error("FAIL: " + m); };

// One page load. `local` and `session` are Maps that persist between calls (one device, one browser tab).
async function load({ pathname = "/LA-Fishing/map.html", referrer = "", local = new Map(), session = new Map(), now = "2026-12-02T18:00:00Z",
                      dnt = false, events = [], status = 204, ua = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1", webdriver = false } = {}) {
  const sent = [], timers = [];
  const store = m => ({ getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) });
  const RealDate = Date, fixed = Date.parse(now);
  class FakeDate extends RealDate { constructor(...a) { super(...(a.length ? a : [fixed])); } static now() { return fixed; } }
  const ctx = {
    window: {}, location: { pathname, hostname: "kenny-powers-55-g.github.io" }, document: { referrer, visibilityState: "visible", addEventListener() {} },
    navigator: { doNotTrack: dnt ? "1" : null, globalPrivacyControl: false, userAgent: ua, webdriver }, localStorage: store(local), sessionStorage: store(session),
    addEventListener() {}, setTimeout: fn => { timers.push(fn); return timers.length; }, URL, Intl, JSON, Date: FakeDate,
    fetch: (url, o) => {
      // PostgREST matches body keys to the function's argument names: oc_count(p jsonb) needs {"p": batch},
      // otherwise every call is a 404 (PGRST202) and nothing is ever counted.
      const raw = JSON.parse(o.body);
      if (Object.keys(raw).join() !== "p" || typeof raw.p !== "object") fail(`count body must be {"p": batch}, got ${o.body}`);
      sent.push({ url, body: raw.p || {}, headers: o.headers, credentials: o.credentials }); return Promise.resolve({ status, ok: status >= 200 && status < 300 }); },
  };
  ctx.window = ctx;
  ctx.window.OC_CONFIG = { supabaseUrl: "https://example.supabase.co", supabaseKey: "sb_publishable_test" };
  vm.createContext(ctx);
  vm.runInContext(SRC, ctx);
  for (const e of events) ctx.ocCount.event(e);
  while (timers.length) timers.shift()();          // let the batching timer fire
  for (let i = 0; i < 5; i++) await Promise.resolve();   // let the reply be handled
  return { sent, api: ctx.ocCount, local, session };
}
const all = sent => sent.reduce((a, s) => ({ v: [...a.v, ...(s.body.v || [])], u: [...a.u, ...(s.body.u || [])], e: [...a.e, ...(s.body.e || [])], r: s.body.r || a.r }), { v: [], u: [], e: [], r: null });

(async () => {
  const local = new Map();
  // 1. First visit of a new device, arriving from Google
  // 0. Crawlers and automated browsers aren't counted (they arrive with empty storage, so every page was a new visitor)
  for (const [ua, wd, who] of [["Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)", false, "Googlebot"],
    ["Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)", false, "Bingbot"],
    ["facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)", false, "Facebook link preview"],
    ["Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0 Safari/537.36", false, "headless Chrome"],
    ["Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36", true, "an automated browser (webdriver)"]]) {
    const b = await load({ ua, webdriver: wd, events: ["spot:barat"] });
    if (b.sent.length) fail(`${who} shouldn't be counted`);
  }
  let r = await load({ local, referrer: "https://www.google.com/search?q=redfish", events: ["spot:barat", "fish:redfish", "spot:barat"] });
  let a = all(r.sent);
  if (r.sent[0] && r.sent[0].url !== "https://example.supabase.co/rest/v1/rpc/oc_count") fail("sends to oc_count on the project in config.js");
  if (r.sent.some(s => s.credentials !== "omit" || !s.headers.apikey || s.headers.Authorization)) fail("sends with the public key only, never a sign-in or cookie");
  if (JSON.stringify(a.v) !== '["page:map"]') fail("page view: " + JSON.stringify(a.v));
  if (JSON.stringify(a.u.sort()) !== '["day","month","visit","week"]') fail("new device counts day, week, month and a visit: " + JSON.stringify(a.u));
  if (a.r !== "google") fail("referrer should be just 'google': " + a.r);
  if (JSON.stringify(a.e) !== '["spot:barat","fish:redfish"]') fail("events count once per visit: " + JSON.stringify(a.e));
  if (r.sent.some(s => JSON.stringify(s.body).includes("q=redfish"))) fail("the referring page's address must never be sent");
  const session = r.session;
  // 2. Another page in the same visit: just the page view
  r = await load({ local, session, pathname: "/LA-Fishing/spots/barat.html", referrer: "https://kenny-powers-55-g.github.io/LA-Fishing/map.html", events: ["spot:barat"] });
  a = all(r.sent);
  if (JSON.stringify(a.v) !== '["page:spots/barat"]' || a.u.length || a.r || a.e.length) fail("same visit, new page: only the view: " + JSON.stringify(a));
  // 3. Next day, new visit (same week, same month): a new day visitor, not a new week or month
  r = await load({ local, pathname: "/LA-Fishing/", now: "2026-12-03T15:00:00Z" });
  a = all(r.sent);
  if (JSON.stringify(a.u.sort()) !== '["day","visit"]' || a.r !== "direct" || JSON.stringify(a.v) !== '["page:index"]') fail("next day: " + JSON.stringify(a));
  // 4. Monday of the next week, same month: day and week, not month
  r = await load({ local, now: "2026-12-07T15:00:00Z" });
  if (JSON.stringify(all(r.sent).u.sort()) !== '["day","visit","week"]') fail("new week: " + JSON.stringify(all(r.sent).u));
  // 5. Louisiana dates: 11 PM in Louisiana on Dec 7 is still Dec 7 there (05:00 UTC on Dec 8)
  r = await load({ local, now: "2026-12-08T05:00:00Z" });
  if (all(r.sent).u.includes("day")) fail("the day turns over at midnight Louisiana time, not UTC");
  // 6. Do Not Track: nothing at all
  r = await load({ dnt: true, events: ["spot:barat"] });
  if (r.sent.length) fail("Do Not Track must send nothing");
  // 7. The owner's switch: nothing, and it sticks on this device
  r = await load({ local: new Map([["oc-nocount", "1"]]), events: ["spot:barat"] });
  if (r.sent.length || !r.api.isOff()) fail("the owner's 'don't count me' switch must send nothing");
  // 8. Odd names are dropped; batches stay within 25 items
  r = await load({ events: ["<b>", "a b", ...Array.from({ length: 40 }, (_, i) => "spot:s" + i)] });
  if (r.sent.some(s => (s.body.v || []).length + (s.body.u || []).length + (s.body.e || []).length + (s.body.r ? 1 : 0) > 25)) fail("a batch must hold at most 25 items");
  if (all(r.sent).e.some(e => !/^[a-z0-9:_./-]{1,60}$/.test(e))) fail("names that oc_count would refuse aren't sent");
  // 9. Other referrers
  for (const [ref, want] of [["https://m.facebook.com/", "facebook"], ["https://t.co/abc", "x"], ["https://www.fishingforum.net/thread/12", "other:fishingforum.net"]]) {
    r = await load({ referrer: ref });
    if (all(r.sent).r !== want) fail(`referrer ${ref} should count as ${want}, got ${all(r.sent).r}`);
  }

  // 10. A send that fails isn't remembered as counted: the next page tries again
  {
    const local = new Map(), session = new Map();
    r = await load({ local, session, status: 503 });
    if (local.has("oc-seen") || session.has("oc-visit")) fail("a failed send must not be remembered as counted");
    r = await load({ local, session, pathname: "/LA-Fishing/about.html", referrer: "https://kenny-powers-55-g.github.io/LA-Fishing/map.html" });
    if (JSON.stringify(all(r.sent).u.sort()) !== '["day","month","visit","week"]') fail("after a failed send the next page counts again: " + JSON.stringify(all(r.sent).u));
    r = await load({ local, session, pathname: "/LA-Fishing/terms.html" });
    if (all(r.sent).u.length) fail("once accepted, not counted again: " + JSON.stringify(all(r.sent).u));
  }
  // 11. Devices that "remembered" a count while every send failed (before 4 Dec 2026) are counted for the week and month
  r = await load({ local: new Map([["oc-seen", JSON.stringify({ d: "2026-12-02", w: "2026-11-30", m: "2026-12" })]]), now: "2026-12-06T18:00:00Z" });
  if (JSON.stringify(all(r.sent).u.sort()) !== '["day","month","visit","week"]') fail("an old record from before the fix counts week and month again: " + JSON.stringify(all(r.sent).u));
  r = await load({ local: new Map([["oc-seen", JSON.stringify({ d: "2026-12-05", w: "2026-11-30", m: "2026-12" })]]), now: "2026-12-06T18:00:00Z" });
  if (JSON.stringify(all(r.sent).u.sort()) !== '["day","visit"]') fail("a record from after the fix is trusted: " + JSON.stringify(all(r.sent).u));

  // Every page loads it, the policies allow the Supabase project, and the deploy ships it
  const cfg = fs.readFileSync(path.join(ROOT, "config.js"), "utf8"), origin = new URL((/supabaseUrl:\s*"([^"]*)"/.exec(cfg) || [])[1]).origin;
  for (const f of ["index.html", "about.html", "contact.html", "terms.html", "privacy.html", "map.html"]) {
    const h = fs.readFileSync(path.join(ROOT, f), "utf8");
    if (!/<script src="count\.js"/.test(h)) fail(`${f} doesn't load count.js`);
    if (!/<script src="config\.js"/.test(h)) fail(`${f} doesn't load config.js`);
    const csp = (/<meta http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(h) || [])[1] || "";
    const connect = ((/connect-src([^;]*)/.exec(csp) || [])[1] || "").trim().split(/\s+/);
    if (!connect.includes(origin)) fail(`${f}: connect-src doesn't allow ${origin}`);
  }
  if (!/<script src="\.\.\/count\.js"/.test(fs.readFileSync(path.join(ROOT, "scripts", "pages.js"), "utf8"))) fail("search pages don't load count.js");
  if (!/\bcount\.js\b/.test(fs.readFileSync(path.join(ROOT, ".github", "workflows", "update.yml"), "utf8"))) fail("the deploy doesn't copy count.js");
  if (!/"count\.js"/.test(fs.readFileSync(path.join(ROOT, "sw.js"), "utf8"))) fail("sw.js doesn't keep count.js for offline");

  console.log(bad ? `${bad} problem(s)` : "visit counts OK");
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
