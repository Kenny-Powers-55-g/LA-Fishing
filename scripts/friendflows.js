// The Friends section in a real browser with a stand-in for Supabase (never contacted): a signed-in user with two
// friends who share spots and catches, a pending request, and single shares that are saved as they're picked.
// Clicks through Activity, Trips, Friends, one friend's page, the share sheet from the catch log and from a friend's
// page, and screenshots each step (desktop and phone, light and dark). Prints page errors and the writes made.
//
//   node scripts/friendflows.js <repo dir> <data dir> <out dir>
//
// <data dir> holds latest.json and forecast.json (see scripts/golden.js).
const { chromium, devices } = require("playwright"), fs = require("fs"), path = require("path");
const [REPO, DATA, OUT] = process.argv.slice(2);
fs.mkdirSync(OUT, { recursive: true });
const T = { js: "text/javascript", html: "text/html", css: "text/css", json: "application/json", svg: "image/svg+xml", png: "image/png", woff2: "font/woff2", webp: "image/webp", jpg: "image/jpeg" };
const ME = "00000000-0000-4000-8000-000000000001", BOB = "b0000000-0000-4000-8000-000000000002", CAL = "c0000000-0000-4000-8000-000000000003", DEE = "d0000000-0000-4000-8000-000000000004";
const USER = { id: ME, aud: "authenticated", role: "authenticated", email: "tester@example.com", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
const b64 = o => Buffer.from(JSON.stringify(o)).toString("base64url");
const JWT = b64({ alg: "HS256", typ: "JWT" }) + "." + b64({ sub: ME, exp: 4102444800, role: "authenticated", aud: "authenticated" }) + ".x";
const NOW = Date.parse("2026-12-14T16:00:00Z"), hAgo = h => new Date(NOW - h * 36e5).toISOString();
const MYSPOTS = [{ id: "uaaa1", name: "Back of Lake Boudreaux", lat: 29.36, lon: -90.68, depth_ft: 4 }, { id: "uaaa2", name: "Pipeline crossing", lat: 29.25, lon: -90.66, depth_ft: 9 }];
const MYLOG = [{ id: "c1", sp: "redfish", spot: "cocodrie", date: "2026-12-13", result: "caught", scoreAtLog: 78, lenIn: 26, notes: "under the birds" },
  { id: "c2", sp: "trout", spot: "uaaa2", date: "2026-12-10", result: "slow", scoreAtLog: 52 },
  { id: "c3", sp: "redfish", spot: "cocodrie", date: "2026-11-22", result: "caught", lenIn: 29, bait: "gold spoon" },
  { id: "c4", sp: "trout", spot: "cocodrie", date: "2026-11-08", result: "none" }];
function state() {
  return {
    items: [{ owner: ME, viewer: BOB, kind: "spot", item: "uaaa1" }],
    links: [{ requester: ME, addressee: BOB, status: "accepted", created_at: "2026-03-02T00:00:00Z" },
      { requester: CAL, addressee: ME, status: "accepted", created_at: "2026-08-20T00:00:00Z" },
      { requester: DEE, addressee: ME, status: "pending", created_at: "2026-12-13T00:00:00Z" }],
    fdata: [
      { user_id: BOB, username: "bayou_bob", spots: null, catches: null, items: [
        { kind: "spot", at: hAgo(3), item: { id: "ub1", name: "Bob's oyster reef", lat: 29.21, lon: -90.55, depth_ft: 5 } },
        { kind: "catch", at: hAgo(20), item: { id: "bc1", sp: "redfish", spot: "ub1", date: "2026-12-13", result: "caught", scoreAtLog: 81, depth: 5 } },
        { kind: "spot", at: hAgo(200), item: { id: "ub2", name: "Old rig inside", lat: 29.05, lon: -90.4 } }] },
      { user_id: CAL, username: "cal_casts", spots: [{ id: "uc1", name: "Cal's marsh pond", lat: 29.4, lon: -90.9, depth_ft: 3 }],
        catches: [{ id: "cc1", sp: "trout", spot: "cocodrie", date: "2026-12-12", result: "caught", scoreAtLog: 70 }, { id: "cc2", sp: "redfish", spot: "uc1", date: "2026-12-08", result: "none" }], items: [] }],
    writes: [],
  };
}
(async () => {
  const b = await chromium.launch(), errs = [], shots = [];
  async function run(name, ctxOpts, dark, steps) {
    const S = state();
    const ctx = await b.newContext({ ...ctxOpts, colorScheme: dark ? "dark" : "light", serviceWorkers: "block" }), p = await ctx.newPage();
    await p.clock.setFixedTime(new Date(NOW));
    const j = (r, v, st = 200) => r.fulfill({ status: st, contentType: "application/json", headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "*" }, body: v === undefined ? "" : JSON.stringify(v) });
    const filt = (u, rows) => { for (const [k, v] of u.searchParams) { if (k === "select" || k === "on_conflict" || k === "columns") continue;
      const m = /^(eq|in)\.(.*)$/.exec(v); if (!m) continue; const vals = m[1] === "eq" ? [m[2]] : m[2].replace(/^\(|\)$/g, "").split(",").map(x => x.replace(/^"|"$/g, ""));
      rows = rows.filter(r => vals.includes(String(r[k]))); } return rows; };
    await ctx.route("**/*", async r => {
      const u = new URL(r.request().url()), M = r.request().method(), one = /vnd\.pgrst\.object/.test(r.request().headers()["accept"] || "");
      if (/supabase\.co/.test(u.host)) {
        if (M === "OPTIONS") return j(r, {});
        if (u.pathname === "/auth/v1/user") return j(r, USER);
        if (u.pathname.startsWith("/auth/v1/token")) return j(r, { access_token: JWT, refresh_token: "r", expires_in: 3600, expires_at: 4102444800, token_type: "bearer", user: USER });
        if (u.pathname === "/rest/v1/rpc/oc_friend_data") return j(r, S.fdata);
        if (u.pathname.startsWith("/rest/v1/rpc/")) return j(r, /pending|upcoming|friends|links/.test(u.pathname) ? [] : null);
        const t = u.pathname.replace("/rest/v1/", "");
        if (t === "oc_profiles" && M === "PATCH") { S.writes.push("defaults " + r.request().postData()); return j(r, undefined, 204); }
        if (t === "oc_profiles") { const all = [{ user_id: ME, username: "me_fishes", share_spots: true, share_catches: false }, { user_id: BOB, username: "bayou_bob" }, { user_id: CAL, username: "cal_casts" }, { user_id: DEE, username: "dee_drifts" }];
          const rows = filt(u, all); return j(r, one ? rows[0] || null : rows); }
        if (t === "oc_friends") return j(r, S.links);
        if (t === "oc_shares" && M === "POST") { for (const x of [].concat(JSON.parse(r.request().postData() || "[]"))) S.writes.push(`all ${x.spots && x.catches ? "on" : "off"} -> ${x.viewer.slice(0, 1)}`); return j(r, undefined, 201); }
        if (t === "oc_item_shares") {
          if (M === "GET") return j(r, S.items);
          if (M === "POST") { const add = JSON.parse(r.request().postData() || "[]"); for (const x of [].concat(add)) { S.writes.push("share " + x.kind + " " + x.item + " -> " + x.viewer.slice(0, 1));
            if (!S.items.some(y => y.viewer === x.viewer && y.kind === x.kind && y.item === x.item)) S.items.push({ owner: x.owner, viewer: x.viewer, kind: x.kind, item: x.item }); } return j(r, undefined, 201); }
          if (M === "DELETE") { const gone = filt(u, S.items); S.items = S.items.filter(x => !gone.includes(x)); gone.forEach(x => S.writes.push("unshare " + x.kind + " " + x.item + " -> " + x.viewer.slice(0, 1))); return j(r, undefined, 204); }
        }
        if (t === "oc_trips") return j(r, M === "GET" ? [{ id: "t1", owner: BOB, spot_id: "cocodrie", spot_name: "Cocodrie", sp: "redfish", day: "2026-12-19", from_h: 6, to_h: 10, score: 74, note: "Room for one more", created_at: hAgo(5) }] : [], M === "GET" ? 200 : 201);
        if (t === "oc_trip_going") return j(r, M === "GET" ? [{ trip_id: "t1", user_id: CAL }] : [], 201);
        if (t === "oc_user_data") return j(r, M === "GET" ? (one ? null : []) : [], M === "GET" ? 200 : 201);
        return j(r, M === "GET" ? [] : [], M === "GET" ? 200 : 201);
      }
      if (u.pathname.startsWith("/realtime")) return r.abort();
      if (u.origin !== "https://oc.test") return /cdnjs|jsdelivr|unpkg/.test(u.host) ? r.continue() : r.abort();
      const f = decodeURIComponent(u.pathname.slice(1)) || "map.html";
      const file = [path.join(DATA, f), path.join(REPO, f)].find(x => fs.existsSync(x) && fs.statSync(x).isFile());
      if (!file) return r.fulfill({ status: 404, body: "" });
      r.fulfill({ status: 200, contentType: T[f.split(".").pop()] || "application/octet-stream", body: fs.readFileSync(file) });
    });
    p.on("pageerror", e => errs.push(name + ": " + e.message));
    await p.addInitScript(([tok, spots, log, theme]) => { if (localStorage.getItem("oc-seeded")) return; localStorage.setItem("oc-theme", theme);
      localStorage.setItem("sb-qpbqepzdxkadmulkmfbj-auth-token", tok); localStorage.setItem("la-fish-myspots", spots); localStorage.setItem("la-fish-catches-v1", log);
      localStorage.setItem("oc-seeded", "1"); localStorage.setItem("oc-fseen", String(Date.parse("2026-12-14T06:00:00Z"))); },
      [JSON.stringify({ access_token: JWT, refresh_token: "r", expires_in: 3600, expires_at: 4102444800, token_type: "bearer", user: USER }), JSON.stringify(MYSPOTS), JSON.stringify(MYLOG), dark ? "dark" : "light"]);
    await p.goto("https://oc.test/map.html", { waitUntil: "load" }); await p.waitForTimeout(3000);
    for (const [label, fn] of steps) { await fn(p); await p.waitForTimeout(700); const f = path.join(OUT, `${name}-${label}.png`); await p.screenshot({ path: f }); shots.push(f);
      const ov = await p.evaluate(() => { const el = document.getElementById("friendsbody"), d = document.getElementById("sharedlg"); const w = x => x && x.scrollWidth > x.clientWidth + 1;
        const wide = x => [...x.querySelectorAll("*")].filter(c => c.getBoundingClientRect().right > x.getBoundingClientRect().right + 1 && !c.closest(".fstrip")).slice(0, 2).map(c => c.tagName + "." + c.className).join(",");
        return (w(el) ? "friends " + wide(el) : "") + (d && d.open && w(d) ? " sheet " + wide(d) : ""); });
      if (ov) errs.push(`${name}-${label}: sideways overflow in ${ov}`); }
    console.log(name, "writes:", S.writes.join("; ") || "none");
    await ctx.close();
  }
  const phone = { ...devices["iPhone 13"] }, desk = { viewport: { width: 1280, height: 860 } };
  const openFriends = async p => { const t = await p.$('.nv-tab[data-nv="friends"]'); if (t && await t.isVisible()) await t.click(); else await p.click('#bnav [data-panel="friends"]'); await p.waitForTimeout(1500); };
  const openLog = async p => { const t = await p.$('.nv-tab[data-nv="log"]'); if (t && await t.isVisible()) await t.click(); else await p.click('#bnav [data-panel="log"]'); await p.waitForTimeout(800); };
  const steps = [
    ["activity", openFriends],
    ["trips", p => p.click('#friendsbody [data-ftab="trips"]')],
    ["friends", p => p.click('#friendsbody [data-ftab="friends"]')],
    ["bob", p => p.click('#friendsbody .fline[data-fview]')],
    ["pick", p => p.click('#friendsbody [data-fpick]')],
    ["picked", async p => { await p.check('#shbody [data-pk="catch"][data-pid="c1"]'); await p.click("#shbody [data-shsave]"); }],
    ["unpicked", p => p.click('#friendsbody [data-unpick^="spot|uaaa1"]')],
    ["sharenew", async p => { await p.click("#friendsbody [data-fback]"); await p.click("#friendsbody [data-ftab=feed]"); await p.click("#friendsbody [data-fsharenew]"); }],
    ["everything", async p => { await p.uncheck('#shbody [data-shf="' + CAL + '"]'); await p.check('#shbody [data-shf="' + BOB + '"]'); await p.click("#shbody [data-shsave]"); }],
    ["choose", async p => { await p.click("#friendsbody [data-fsharenew]"); await p.check('#shbody input[value="pick"]'); await p.click('#shbody [data-siall="catch"]'); await p.check('#shbody [data-sik="spot"][data-sid="uaaa2"]'); await p.check('#shbody [data-shf="' + CAL + '"]'); }],
    ["chosen", p => p.click("#shbody [data-shsave]")],
    ["logmany", async p => { await openLog(p); await p.click("#logSum [data-sharemany]"); }],
    ["logshare", async p => { await p.keyboard.press("Escape"); await openLog(p); await p.click('#logList .log-item:has([data-logshare="c2"]) summary'); await p.click('#logList .lg-pop [data-logshare="c2"]'); }],
    ["logshared", async p => { await p.check('#shbody [data-shf="' + CAL + '"]'); await p.click("#shbody [data-shsave]"); }],
    ["logtop", async p => { await p.evaluate(() => { const m = document.getElementById("main"); if (m) m.scrollTop = 0; scrollTo(0, 0); document.getElementById("logSum").scrollIntoView(); }); }],
    ["logedit", async p => { await p.click('#logList .log-item:has([data-logedit="c2"]) summary'); await p.click('#logList .lg-pop [data-logedit="c2"]'); }],
    ["logedited", async p => { await p.click('#logForm [data-res="caught"]'); await p.evaluate(() => document.querySelector("#logForm details.logmore").open = true); await p.fill("#logLen", "18"); await p.click("#logSave");
      const c2 = await p.evaluate(() => JSON.parse(localStorage.getItem("la-fish-catches-v1")).find(x => x.id === "c2"));
      const n = await p.evaluate(() => JSON.parse(localStorage.getItem("la-fish-catches-v1")).length);
      if (c2.result !== "caught" || c2.lenIn !== 18 || c2.spot !== "uaaa2" || c2.scoreAtLog !== 52 || n !== 4) errs.push("edit didn't save right: " + JSON.stringify(c2) + " count " + n); }],
    ["tripsplan", async p => { await openFriends(p); await p.click('#friendsbody [data-ftab="trips"]'); }],
  ];
  for (const [n, o] of [["desk", desk], ["phone", phone]]) for (const dark of [false, true]) await run(`${n}-${dark ? "dark" : "light"}`, o, dark, steps);
  console.log("screenshots:", shots.length, "errors:", errs.length ? "\n " + errs.join("\n ") : "none");
  await b.close();
})();
