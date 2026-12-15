// What the map does when one of its script files fails to load, in a real browser: each file refused once (it should
// be fetched again at once and the page load normally, without a reload), then refused every time (one reload, then a
// plain "didn't load" message with a Reload button, never a reload loop or a page stuck on "Loading").
//
//   node scripts/loadfail.js <repo dir> <data dir>

const { chromium } = require("playwright"), fs = require("fs"), path = require("path");
const [REPO, DATA] = process.argv.slice(2);
const T = { js: "text/javascript", html: "text/html", css: "text/css", json: "application/json", svg: "image/svg+xml", png: "image/png", woff2: "font/woff2" };
(async () => {
  const b = await chromium.launch();
  for (const file of ["scoring.js", "account.js", "wind.js", "myalerts.js", "catches.js", "none"]) for (const mode of file === "none" ? ["-"] : ["once", "always"]) {
    const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: "block" }), p = await ctx.newPage(), errs = [];
    let refused = 0, navs = 0;
    await ctx.route("**/*", r => {
      const u = new URL(r.request().url());
      if (u.origin !== "https://oc.test") return /cdnjs|jsdelivr/.test(u.host) ? r.continue() : r.abort();
      const f = decodeURIComponent(u.pathname.slice(1)) || "map.html";
      if (f === file && (mode === "always" || refused === 0)) { refused++; return r.abort("connectionreset"); }
      const fp = [path.join(DATA, f), path.join(REPO, f)].find(x => fs.existsSync(x) && fs.statSync(x).isFile());
      if (!fp) return r.fulfill({ status: 404, body: "" });
      r.fulfill({ status: 200, contentType: T[f.split(".").pop()] || "application/octet-stream", body: fs.readFileSync(fp) });
    });
    p.on("pageerror", e => errs.push(e.message.slice(0, 60)));
    p.on("framenavigated", fr => { if (fr === p.mainFrame()) navs++; });
    await p.goto("https://oc.test/map.html", { waitUntil: "load" }).catch(() => {}); await p.waitForTimeout(5000);
    const st = await p.evaluate(() => ({ rows: document.querySelectorAll("#bblist .bb-row").length, status: ((document.getElementById("status") || {}).textContent || "").trim().slice(0, 40), msg: ((document.getElementById("ocfail") || {}).textContent || "").trim().slice(0, 90) })).catch(e => ({ err: e.message.slice(0, 60) }));
    console.log(`${file.padEnd(12)} ${mode.padEnd(6)} loads ${navs} refused ${refused} rows ${st.rows} status "${st.status}"${st.msg ? ` message "${st.msg}"` : ""} errors ${errs.length}${errs.length ? ": " + [...new Set(errs)].slice(0, 2).join(" | ") : ""}`);
    await ctx.close();
  }
  await b.close();
})();
