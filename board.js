// Landing page: the live card shows the best spot right now for a popular fish (or the visitor's own fish) from
// board.json (written each hour by scripts/snapshot.js), with chips to switch fish, the best time and the boat check.
// If the file can't be read, the card stays hidden: the page never shows made-up numbers.
(function () {
  "use strict";
  var card = document.getElementById("demo");
  if (!card) return;
  // The page holds the card's place; let it go if the scores can't be read or take too long
  function letGo() { card.classList.remove("wait"); }
  var late = setTimeout(letGo, 8000);
  function band(s) {
    return s >= 75 ? { w: "Excellent", k: "ex" } : s >= 55 ? { w: "Good", k: "gd" } : s >= 35 ? { w: "Fair", k: "fr" } : { w: "Poor", k: "po" };
  }
  function set(id, text) { var el = document.getElementById(id); if (el) el.textContent = text; }
  // The fish this visitor picked in the app (same site, same storage), if any
  function myFish() { try { var a = JSON.parse(localStorage.getItem("oc-myfish") || "[]"); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  // "Sat 12 PM–3 PM" -> "Today 12 PM–3 PM" / "Tomorrow …" when the day is today or tomorrow here
  function dayWord(t) {
    var m = /^([A-Z][a-z]{2}) (.*)$/.exec(t || ""); if (!m) return t || "";
    var d = new Date(), wd = function (x) { return x.toLocaleDateString("en-US", { weekday: "short" }); };
    if (m[1] === wd(d)) return "Today " + m[2];
    d.setDate(d.getDate() + 1);
    return m[1] === wd(d) ? "Tomorrow " + m[2] : t;
  }
  fetch("board.json?t=" + Date.now()).then(function (r) { return r.ok ? r.json() : null; }).then(function (b) {
    if (!b || !Array.isArray(b.spots) || !b.spots.length) return;
    var spots = b.spots.filter(function (x) { return /^[a-z]{2,20}$/.test(x.k || "") && typeof x.score === "number"; });
    if (!spots.length) return;
    var c = b.counts || {};
    if (c.spots > 0) [].forEach.call(document.querySelectorAll(".nspots"), function (e) { e.textContent = c.spots; });
    if (c.fish > 0) [].forEach.call(document.querySelectorAll(".nfish"), function (e) { e.textContent = c.fish; });
    var mine = myFish(), cur = spots[0];
    for (var i = 0; i < mine.length; i++) { var m = spots.filter(function (x) { return x.k === mine[i]; })[0]; if (m) { cur = m; break; } }
    var chips = document.getElementById("demofishes");
    var fresh = Date.now() - new Date(b.generated) < 3 * 36e5;   // on older readings nothing says "Go", "Live" or "right now"
    function show(s) {
      var k = band(s.score), score = document.getElementById("demoscore");
      score.textContent = s.score;
      score.className = "demo-score c-" + k.k;
      set("demoname", s.name);
      set("demofish", s.fish);
      var bd = document.getElementById("demoband");
      bd.className = "demo-band c-" + k.k;
      bd.textContent = k.w;
      set("demobest", s.best ? dayWord(s.best) : "See the spot for hours");
      set("demoboat", !fresh ? "Check the marine forecast first" : s.boat ? s.boat + " for a small boat" : "–");
      set("demowhy", s.reason ? "Why: " + s.reason : "");
      // Straight into the app at this fish and spot
      var go = document.getElementById("demogo");
      if (go && /^[A-Za-z0-9_-]{1,40}$/.test(s.id || "")) go.setAttribute("href", "map.html#" + s.k + "/" + s.id);
      if (chips) [].forEach.call(chips.children, function (x) { x.setAttribute("aria-pressed", x.getAttribute("data-k") === s.k ? "true" : "false"); });
    }
    if (chips) {
      chips.textContent = "";
      spots.forEach(function (s) {
        var bt = document.createElement("button");
        bt.type = "button"; bt.textContent = s.fish; bt.setAttribute("data-k", s.k);
        bt.addEventListener("click", function () {
          show(s);
          // the fish picked here comes along to the map
          [].forEach.call(document.querySelectorAll("a[data-cta]"), function (a) { a.setAttribute("href", "map.html#fish-" + s.k); });
        });
        chips.appendChild(bt);
      });
    }
    show(cur);
    // The day too when it isn't today's, and never "Live" or "right now" on readings 3 hours old or more
    var made = new Date(b.generated), today = made.toDateString() === new Date().toDateString();
    var when = (today ? "" : made.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" }) + ", ") + made.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    if (!fresh) {
      var lv = card.querySelector(".demo-live"); if (lv) { lv.textContent = "Last readings"; lv.className += " old"; }
      set("demowhen", "Best spot then for");
    }
    set("demoup", "Updated " + when + " · estimates, not guarantees");
    var ll = document.getElementById("liveline");
    if (ll && c.spots > 0) { ll.textContent = "Last updated " + (today ? "at " : "") + when + ": " + c.spots + " spots scored for " + c.fish + " fish."; ll.hidden = false; }
    card.hidden = false;
  }).catch(function () {}).then(function () { clearTimeout(late); letGo(); });
  // Save the app to this phone while they read, so it opens at once, even at a ramp with no signal. Not on a
  // connection that's slow or set to save data.
  var net = navigator.connection || {};
  if ("serviceWorker" in navigator && !net.saveData && !/2g$/.test(net.effectiveType || ""))
    window.addEventListener("load", function () { setTimeout(function () { navigator.serviceWorker.register("sw.js").catch(function () {}); }, 2000); });
})();
