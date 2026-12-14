// Anonymous visit counts (supabase/setup.sql, "Anonymous visit counts"). Loaded by every page.
// It sends plain counters to oc_count(): the page viewed; whether this device is new today, this week or this
// month (it remembers only those three dates, in its own storage); a new visit (once per browser tab session) and
// where it came from as a site name like "google" (never the full address); and, in the app, which fish, spots and
// parts were looked at, once per visit each. No cookies, no ids, never the person's sign-in.
// Nothing is counted when the browser asks not to be tracked (Do Not Track or Global Privacy Control), on a
// device where the owner switched counting off (Site stats), for automated browsers and crawlers, or without a
// Supabase project in config.js.
(function () {
  "use strict";
  var c = window.OC_CONFIG || {}, url = null;
  try { url = new URL(c.supabaseUrl).origin + "/rest/v1/rpc/oc_count"; } catch (e) {}
  var off = !url || !c.supabaseKey || navigator.globalPrivacyControl === true || navigator.doNotTrack === "1" || window.doNotTrack === "1";
  try { if (localStorage.getItem("oc-nocount") === "1") off = true; } catch (e) {}
  // Not people: automated browsers (test scripts, page checkers) and search-engine and link-preview crawlers. A
  // crawler runs the page with empty storage every time, so each page it fetched counted as a new visitor and visit.
  var BOT = /bot\b|bot\/|crawl|spider|slurp|headless|lighthouse|pagespeed|google-inspectiontool|chrome-lighthouse|preview|facebookexternalhit|embedly|pingdom|uptime|monitor|phantom|puppeteer|playwright|selenium|python-requests|curl\/|wget/i;
  try { var ua = navigator.userAgent || ""; if (navigator.webdriver || (BOT.test(ua) && !/cubot/i.test(ua))) off = true; } catch (e) {}   // (CUBOT: a phone brand)
  var NAME = /^[a-z0-9:_./-]{1,60}$/, q = { v: [], u: [], e: [], r: null }, timer = null, dead = false;
  // What this device remembers once a "u" item has been counted. It's only written after oc_count accepted the
  // batch, so a send that fails (no signal, server down) is tried again on the next page instead of being lost.
  var mark = {};
  function remember(u) {
    try {
      var s = JSON.parse(localStorage.getItem("oc-seen") || "{}") || {};
      u.forEach(function (k) {
        if (k === "visit") sessionStorage.setItem("oc-visit", "1");
        else if (mark[k]) s[k.charAt(0)] = mark[k];
      });
      s.v = 2;
      localStorage.setItem("oc-seen", JSON.stringify(s));
    } catch (e) {}
  }

  function flush() {
    timer = null;
    if (off || dead || !(q.v.length || q.u.length || q.e.length || q.r)) return;
    var b = {}, room = 25;
    ["u", "v", "e"].forEach(function (k) { if (q[k].length && room > 0) { b[k] = q[k].splice(0, room); room -= b[k].length; } });
    if (q.r && room > 0) { b.r = q.r; q.r = null; }
    try {
      fetch(url, { method: "POST", keepalive: true, credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer",
        headers: { apikey: c.supabaseKey, "Content-Type": "application/json" }, body: JSON.stringify({ p: b }) })
        .then(function (r) {
          if (r.status === 404) dead = true;                            // setup.sql not run yet: stop for this page
          else if (r.ok && b.u) remember(b.u);
        })
        .catch(function () {});
    } catch (e) {}
    if (q.v.length || q.u.length || q.e.length || q.r) timer = setTimeout(flush, 500);
  }
  function add(k, name) {
    name = String(name || "").toLowerCase();
    if (off || !NAME.test(name)) return;
    if (k === "r") q.r = name; else q[k].push(name);
    if (!timer) timer = setTimeout(flush, 3000);
  }
  // Once per visit (browser tab session) for each name
  function firstThisVisit(name) {
    try {
      var seen = JSON.parse(sessionStorage.getItem("oc-counted") || "[]");
      if (seen.indexOf(name) >= 0) return false;
      seen.push(name);
      sessionStorage.setItem("oc-counted", JSON.stringify(seen.slice(-300)));
      return true;
    } catch (e) { return true; }
  }

  if (!off) {
    // The page: "page:index", "page:map", "page:spots/barat", "page:fish/redfish"...
    var m = /(?:^|\/)(?:(spots|fish)\/)?([a-z0-9_-]+)?(?:\.html)?$/i.exec(location.pathname || "") || [];
    add("v", "page:" + (m[1] ? m[1] + "/" : "") + (m[2] || "index"));
    // New device today / this week (from Monday) / this month, by the Louisiana calendar. Only counted when this
    // device can remember it (a private window that forgets everything isn't counted as a visitor every page).
    try {
      var day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(new Date()),
          p = day.split("-").map(Number), d0 = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
      d0.setUTCDate(d0.getUTCDate() - ((d0.getUTCDay() + 6) % 7));
      var week = d0.toISOString().slice(0, 10), month = day.slice(0, 7);
      var s = JSON.parse(localStorage.getItem("oc-seen") || "{}") || {};
      // Before 4 Dec 2026 every send failed but the device still remembered being counted, so a device last seen
      // then was never counted for that week or month. Count it again.
      if (s.v !== 2 && !(s.d >= "2026-12-04")) { s.w = null; s.m = null; }
      mark = { day: day, week: week, month: month };
      if (s.d !== day) add("u", "day");
      if (s.w !== week) add("u", "week");
      if (s.m !== month) add("u", "month");
    } catch (e) {}
    // A new visit, and where it came from
    var newVisit = false;
    try { newVisit = !sessionStorage.getItem("oc-visit"); } catch (e) {}
    if (newVisit) {
      add("u", "visit");
      var ref = "direct";
      try {
        var h = document.referrer ? new URL(document.referrer).hostname.replace(/^www\./, "").toLowerCase() : "";
        if (h && h === location.hostname) ref = null;   // moving between this site's own pages
        else if (h) {
          var known = [["google", /(^|\.)google\./], ["bing", /(^|\.)bing\.com$/], ["duckduckgo", /duckduckgo\.com$/], ["yahoo", /(^|\.)yahoo\./],
            ["facebook", /(^|\.)(facebook\.com|fb\.com|fb\.me)$/], ["instagram", /instagram\.com$/], ["x", /(^|\.)(t\.co|twitter\.com|x\.com)$/],
            ["reddit", /reddit\.com$/], ["youtube", /youtube\.com$|youtu\.be$/], ["tiktok", /tiktok\.com$/]];
          ref = "other:" + h.replace(/[^a-z0-9.-]/g, "").slice(0, 50);
          for (var i = 0; i < known.length; i++) if (known[i][1].test(h)) { ref = known[i][0]; break; }
        }
      } catch (e) {}
      if (ref) add("r", ref);
    }
    addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") flush(); });
  }

  // For the app: ocCount.event("spot:barat"), counted once per visit. setOff(true) stops counting on this device.
  window.ocCount = {
    event: function (name) { name = String(name || "").toLowerCase(); if (!off && NAME.test(name) && firstThisVisit("e:" + name)) add("e", name); },
    isOff: function () { return off; },
    setOff: function (v) {
      try { if (v) localStorage.setItem("oc-nocount", "1"); else localStorage.removeItem("oc-nocount"); } catch (e) {}
      off = !!v || !url || !c.supabaseKey;
    }
  };
})();
