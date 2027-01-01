// Walks the plan on the real map page the way a new visitor would: the questions, the answer card, changing one
// answer, no boat, an offshore fish from a home port, search, a fish brought over from the home page, and a shared
// spot link (which must not ask anything). Checks what each one leads to, saves a screenshot of each, exits 1 on a fault.
//
//   node scripts/planflows.js <data dir> <out dir>      (W=desktop for the wide layout; THEME=dark)
//
// The data dir holds latest.json, forecast.json etc.; the page clock starts half an hour after latest.json was made,
// or at the first 9 AM Central after it with MORNING=1.
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path");
const REPO = path.join(__dirname, ".."), [data, out] = process.argv.slice(2);
if (!data || !out) { console.error("usage: node scripts/planflows.js <data dir> <out dir>"); process.exit(2); }
const TYPES = { html: "text/html", css: "text/css", js: "text/javascript", json: "application/json", svg: "image/svg+xml", png: "image/png", woff2: "font/woff2", webmanifest: "application/manifest+json" };
const wide = process.env.W === "desktop", tag = (wide ? "desktop" : "phone") + (process.env.THEME ? "-" + process.env.THEME : "");
const made = Date.parse(JSON.parse(fs.readFileSync(path.join(data, "latest.json"), "utf8")).generated);
let T0 = made + 18e5; if (process.env.MORNING) { const d = new Date(made); d.setUTCHours(15, 0, 0, 0); T0 = +d < made ? +d + 864e5 : +d; }
const bad = []; const fail = m => { bad.push(m); console.error("FAIL " + m); };
fs.mkdirSync(out, { recursive: true });
(async () => {
  const browser = await chromium.launch();
  async function open(url, store = {}) {
    const ctx = await browser.newContext({ viewport: wide ? { width: 1440, height: 900 } : { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: !wide, hasTouch: !wide, timezoneId: "America/Chicago", serviceWorkers: "block",
      permissions: ["geolocation"], geolocation: { latitude: 29.6, longitude: -90.7 } });
    await ctx.route(u => u.hostname !== "oc.test" && !/cdnjs|openstreetmap|arcgis/.test(u.hostname), r => r.abort());
    await ctx.route(u => u.hostname === "oc.test", r => {
      const f = decodeURIComponent(new URL(r.request().url()).pathname).slice(1) || "index.html";
      for (const d of [data, REPO]) { const p = path.join(d, f); if (fs.existsSync(p) && fs.statSync(p).isFile()) return r.fulfill({ body: fs.readFileSync(p), contentType: TYPES[f.split(".").pop()] || "text/plain" }); }
      return r.fulfill({ status: 404, body: "" }); });
    const p = await ctx.newPage(); p.on("pageerror", e => fail(`${url}: ${e.message}`));
    await p.clock.install({ time: T0 });
    await p.addInitScript(([s, t]) => { if (sessionStorage._i) return; sessionStorage._i = 1; if (t) localStorage.setItem("oc-theme", t); localStorage.setItem("oc-nvtip", "1"); for (const k in s) localStorage.setItem(k, s[k]); }, [store, process.env.THEME || ""]);
    await p.goto("https://oc.test/" + url); return p;
  }
  const ready = async p => { await p.waitForSelector("#bblist li,#bbnone:not([hidden])", { timeout: 20000, state: "attached" }); await p.waitForFunction(() => document.querySelectorAll("#bbdays .bb-day").length > 2, null, { timeout: 20000 }); await p.waitForTimeout(900); };
  let n = 0; const shot = (p, name) => p.screenshot({ path: path.join(out, `${tag}-${String(++n).padStart(2, "0")}-${name}.png`) });
  const card = p => p.evaluate(() => ({ txt: document.getElementById("bbanswer").innerText.replace(/\s+/g, " "), ids: [...document.querySelectorAll("#bbanswer [data-id]")].map(b => b.dataset.id), ask: !document.getElementById("ask").hidden,
    wide: document.documentElement.scrollWidth - innerWidth, list: [...document.querySelectorAll("#bblist [data-id]")].map(b => b.dataset.id), none: document.getElementById("bbnone").innerText, rings: [...document.querySelectorAll(".pin.p-best .nv-lab")].map(x => x.textContent), all: (document.querySelector(".nv-all") || {}).innerText, ranks: document.querySelectorAll("#ranks .rank").length }));
  const SURF = ["gibeach", "elmers", "holly", "rutherford", "fourchonbeach"];
  const noSurf = (c, what) => { const s = [...c.ids, ...c.list].filter(i => SURF.includes(i)); if (s.length) fail(`${what}: a boat is sent to a beach: ${s}`); };
  // 1. A new visitor from Houma with a boat, for Saturday
  let p = await open("map.html"); await ready(p); let c = await card(p); await shot(p, "first-visit");
  if (!c.ask) fail("a new visitor isn't asked anything");
  await p.fill("#askq", "houma"); await p.waitForTimeout(200); await shot(p, "ask-town");
  let taps = 0; const tap = async s => { taps++; await p.click(s); await p.waitForTimeout(500); };
  await tap('[data-asktown="houma"]'); await shot(p, "ask-boat"); await tap('[data-askboat="small"]'); await shot(p, "ask-day");
  const sat = await p.evaluate(() => [...document.querySelectorAll("#ask [data-askday]")].find(b => /Sat/.test(b.textContent)).dataset.askday);
  await tap(`[data-askday="${sat}"]`); await p.waitForTimeout(1200); c = await card(p); await shot(p, "answer-saturday"); console.log("Houma, Saturday:", c.txt, "\n rings", c.rings, c.all, "rows", c.ranks);
  if (taps !== 3) fail(`took ${taps} taps`); if (c.ask) fail("still asking after the last answer");
  if (!/Saturday/i.test(c.txt) || !/from Houma/i.test(c.txt)) fail("the answer doesn't say Saturday and Houma"); if (c.ids.length < 3) fail("no two backups");
  if (!/When/.test(c.txt) || !/Ramp/.test(c.txt) || !/Water/.test(c.txt) || !/Boat/.test(c.txt)) fail("the answer is missing a row"); noSurf(c, "Houma");
  await p.evaluate(() => document.querySelector("#bbanswer").scrollIntoView()); await p.waitForTimeout(300); await shot(p, "answer-scrolled");
  // 2. One answer changed from the bar: no boat
  await p.click(".nv-pt3"); await p.waitForTimeout(400); await shot(p, "bar-boat"); await p.click('[data-askboat="none"]'); await p.waitForTimeout(1000);
  c = await card(p); console.log("No boat:", c.txt); await shot(p, "no-boat"); if (!/Fish from/.test(c.txt)) fail("no boat: doesn't say where to fish from"); if (/Ramp/.test(c.txt)) fail("no boat: shows a ramp");
  if (c.ids.includes("fourchonbeach") || c.list.includes("fourchonbeach")) fail("Fourchon Beach is closed but is offered");
  // it's remembered
  await p.reload(); await ready(p); c = await card(p); if (c.ask) fail("asks again on the next visit"); if (!/from Houma/i.test(c.txt)) fail("forgot the town");
  // 3. Offshore fish from the same port
  await p.evaluate(() => { localStorage.setItem("boat", "large"); setMyFish(["yft"]); replan(true); }); await p.waitForTimeout(1200); c = await card(p); console.log("Yellowfin from Houma:", c.txt || c.none); await shot(p, "offshore");
  if (!/mi from Houma/.test(c.txt) && !/too rough|No spots/.test(c.none)) fail("an offshore fish can't be planned from a home port");
  // 4. Search
  await p.click("#findbtn"); await p.fill("#findq", "sac a lait"); await p.waitForTimeout(200); await shot(p, "search-nickname"); if (!await p.$('[data-findfish="crappie"]')) fail("sac a lait doesn't find crappie");
  await p.fill("#findq", "venice"); await p.waitForTimeout(200); await shot(p, "search-venice"); if (!await p.$('#findlist [data-id="venice"]') || !await p.$('[data-findtown="venice"]')) fail("venice doesn't find the spot and the town");
  await p.click('[data-findtown="venice"]'); await p.waitForTimeout(1000); c = await card(p); if (!/Venice/i.test(c.txt + c.none)) fail("planning from Venice doesn't work"); console.log("Venice:", c.txt || c.none);
  await p.click("#findbtn"); await p.fill("#findq", "sac a lait"); await p.click('[data-findfish="crappie"]'); await p.waitForTimeout(1000); c = await card(p); console.log("Crappie from Venice:", c.txt || c.none); await shot(p, "fish-not-here");
  await p.click("#findbtn"); await p.fill("#findq", "toledo"); await p.click('#findlist [data-id="toledo"]'); await p.waitForTimeout(1200); await shot(p, "search-spot"); if (!/Toledo/.test(await p.evaluate(() => document.getElementById("spotsheet").innerText))) fail("a searched spot doesn't open");
  await p.context().close();
  // 5. Skip, with an area and location
  p = await open("map.html"); await ready(p); await p.click("[data-askskip]"); await p.waitForTimeout(500); c = await card(p); if (c.ask) fail("Skip doesn't close it"); noSurf(c, "skipped"); console.log("Skipped:", c.txt); await shot(p, "skipped"); await p.context().close();
  p = await open("map.html"); await ready(p); await p.click("[data-askloc]"); await p.waitForTimeout(800); if (!await p.$("[data-askboat]")) fail("location doesn't move on to the next question"); if (await p.evaluate(() => localStorage.getItem("oc-home")) !== "houma") fail("location didn't find Houma"); await p.context().close();
  // 6. A fish picked on the home page
  p = await open("index.html"); await p.waitForSelector("#demo:not([hidden])"); await p.click('#demofishes [data-k="crappie"]'); await p.click(".cta [data-cta]"); await ready(p); await shot(p, "from-home-page"); if (!/Crappie/.test(await p.evaluate(() => document.querySelector("[data-askfish]").textContent))) fail("the home page's fish is lost"); await p.context().close();
  // 7. A shared spot: straight to it, nothing asked
  p = await open("map.html#redfish/barat"); await ready(p); c = await card(p); await shot(p, "shared-link"); if (c.ask) fail("a shared link gets the questions"); await p.context().close();
  await browser.close(); console.log(bad.length ? `${bad.length} problem(s)` : "plan flows OK"); process.exit(bad.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
