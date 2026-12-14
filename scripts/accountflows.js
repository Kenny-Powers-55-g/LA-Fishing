// Account flows in a real browser, for before/after comparisons when account code moves or changes. Supabase is
// never contacted: its address is answered inside the browser by a stand-in (one fake signed-in user, an empty
// account), and every other outside address except the script CDNs is blocked. Writes <out>.json (what the
// account dialog shows at each step, the Supabase calls made, page errors) and a few screenshots.
//
//   node scripts/accountflows.js <repo dir> <data dir> <out prefix>
//   diff <before>.json <after>.json
//
// <data dir> holds latest.json and forecast.json (see scripts/golden.js).
const { chromium } = require("playwright"), fs = require("fs"), path = require("path");
const [REPO, DATA, OUT] = process.argv.slice(2);
const T = { js: "text/javascript", html: "text/html", css: "text/css", json: "application/json", svg: "image/svg+xml", png: "image/png", woff2: "font/woff2", webp: "image/webp", jpg: "image/jpeg" };
(async () => {
  const b = await chromium.launch(), out = {}, errs = [], hits = [];
  // A stand-in for Supabase that never leaves this browser: one signed-in user, an empty account
  const UID = "00000000-0000-4000-8000-000000000001", USER = { id: UID, aud: "authenticated", role: "authenticated", email: "tester@example.com", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
  const b64 = o => Buffer.from(JSON.stringify(o)).toString("base64url");
  const JWT = b64({ alg: "HS256", typ: "JWT" }) + "." + b64({ sub: UID, exp: 4102444800, role: "authenticated", aud: "authenticated" }) + ".x";
  function fake(r, u) {
    const j = (v, st = 200) => r.fulfill({ status: st, contentType: "application/json", headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" }, body: JSON.stringify(v) });
    if (r.request().method() === "OPTIONS") return j({});
    if (u.pathname === "/auth/v1/user") return j(USER);
    if (u.pathname.startsWith("/auth/v1/token")) return j({ access_token: JWT, refresh_token: "r", expires_in: 3600, expires_at: 4102444800, token_type: "bearer", user: USER });
    if (u.pathname.startsWith("/rest/v1/rpc/")) return j(/pending|upcoming|friends|links/.test(u.pathname) ? [] : null);
    if (u.pathname.startsWith("/rest/v1/")) return j(r.request().method() === "GET" ? [] : [], r.request().method() === "GET" ? 200 : 201);
    if (u.pathname.startsWith("/realtime")) return r.abort();
    return j({});
  }
  async function open(hash = "", signedIn = false) {
    const ctx = await b.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: "block" }), p = await ctx.newPage();
    await p.clock.setFixedTime(new Date("2026-12-14T16:00:00Z"));
    await ctx.route("**/*", r => {
      const u = new URL(r.request().url());
      if (/supabase\.co/.test(u.host)) { hits.push(r.request().method() + " " + u.pathname); return fake(r, u); }
      if (u.origin !== "https://oc.test") return /cdnjs|jsdelivr|unpkg/.test(u.host) ? r.continue() : r.abort();
      const f = decodeURIComponent(u.pathname.slice(1)) || "map.html";
      const file = [path.join(DATA, f), path.join(REPO, f)].find(x => fs.existsSync(x) && fs.statSync(x).isFile());
      if (!file) return r.fulfill({ status: 404, body: "" });
      r.fulfill({ status: 200, contentType: T[f.split(".").pop()] || "application/octet-stream", body: fs.readFileSync(file) });
    });
    p.on("pageerror", e => errs.push(e.message));
    if (signedIn) await p.addInitScript(([k, v]) => { if (!localStorage.getItem("oc-seeded")) { localStorage.setItem(k, v); localStorage.setItem("oc-seeded", "1"); } },
      ["sb-qpbqepzdxkadmulkmfbj-auth-token", JSON.stringify({ access_token: JWT, refresh_token: "r", expires_in: 3600, expires_at: 4102444800, token_type: "bearer", user: USER })]);
    await p.goto("https://oc.test/map.html" + hash, { waitUntil: "load" }); await p.waitForTimeout(2500);
    return p;
  }
  const body = p => p.evaluate(() => { const d = document.getElementById("acctdlg"); return { open: !!(d && d.open), html: (document.getElementById("acctbody") || {}).innerHTML || "" }; });
  let p = await open();
  await p.click("#acctbtn"); await p.waitForTimeout(2500);
  out.signin = await body(p); await p.screenshot({ path: OUT + "-signin.png" });
  for (const m of ["signup", "link", "signin"]) { await p.click(`#acctbody [data-mode="${m}"]`); await p.waitForTimeout(400); out[m + "2"] = await body(p); }
  // A sign-in attempt: Supabase is unreachable, so this shows the page's own error message
  const inputs = await p.$$("#acctbody form input");
  if (inputs[0]) { await inputs[0].fill("someone"); if (inputs[1]) await inputs[1].fill("password123"); await p.click('#acctbody form button[type="submit"]'); await p.waitForTimeout(3000); }
  out.tried = await body(p); await p.screenshot({ path: OUT + "-tried.png" });
  out.storage = await p.evaluate(() => Object.keys(localStorage).sort());
  // An invite link
  p = await open("#add/fishfriend");
  out.invite = { ...(await body(p)), stored: await p.evaluate(() => sessionStorage.getItem("oc-invite")), hash: await p.evaluate(() => location.hash) };
  // Signed in (fake session): the account panel, a sync, and the Friends panel
  p = await open("", true); await p.waitForTimeout(3000);
  await p.click("#acctbtn"); await p.waitForTimeout(2500);
  out.signedIn = await body(p); await p.screenshot({ path: OUT + "-signedin.png" });
  out.acctState = await p.evaluate(() => ({ state: ACCT.state, user: !!ACCT.user, msg: ACCT.msg }));
  out.errors = errs; out.supabaseCalls = [...new Set(hits)].sort();
  fs.writeFileSync(OUT + ".json", JSON.stringify(out, null, 1));
  console.log(path.basename(OUT), "errors:", errs.length, "supabase calls blocked:", hits.length, "dialog open:", out.signin.open, out.invite.open);
  await b.close();
})();
