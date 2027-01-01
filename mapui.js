// mapui.js: the floating-panel layout for map.html (Open Water theme, calm mode).
// Runs after the page's main script and works through its globals (sp, sel, DATA, MAP, MK, SP,
// pick, showPanel, openPicker, renderBestBets, ...). Adds:
//   - header tabs (Map / My catches / Friends) and a More menu (desktop)
//   - the fish and area switcher in the "Right now" console
//   - Best now / Saved / Near me tabs over the spot cards, and "See all N spots"
//   - one floating panel on the left: the answer and spot list, or a spot, the full list, catches or friends
//     (with Back, a pager and a full-page mode)
//   - pin treatment: 8-step colours, the top 3 ringed and named, only the 10 best numbered
//   - a one-time tip, and a "?" score key with the map tools
(() => {
  "use strict";
  if (typeof renderBestBets !== "function" || typeof showPanel !== "function") return;
  const $ = id => document.getElementById(id), B = document.body;
  const phone = () => innerWidth < 900;
  const STEP = s => s >= 90 ? 7 : s >= 85 ? 6 : s >= 80 ? 5 : s >= 75 ? 4 : s >= 65 ? 3 : s >= 55 ? 2 : s >= 35 ? 1 : 0;
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const mk = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const btn = (cls, html, label) => { const b = mk("button", cls, html); b.type = "button"; if (label) b.setAttribute("aria-label", label); return b; };
  const paint = (el, v) => { const r = STEP(v); el.style.setProperty("--f", `var(--pr${r})`); el.style.setProperty("--i", `var(--pr${r}-ink)`); };
  const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } };
  const fishName = () => (SP[sp] && SP[sp].name) || "";
  const spotOf = id => DATA && DATA.spots && DATA.spots.find(x => x.id === id);
  // Spots in ranked order, for the pager: the day picked in the day strip, or now
  const rankIds = () => typeof BBDAY === "string" && BBDAY !== "now" && typeof bbRank === "function"
    ? bbRank(setupFish(), getArea(), BBDAY).map(o => o.x.id)
    : [...document.querySelectorAll("#ranks .rank[data-id]")].map(r => r.dataset.id);
  const UI = { panel: null, full: false, seg: "best", pos: null, posErr: "" };
  const MILES = (a, b, c, d) => { const R = 3958.8, t = Math.PI / 180, x = Math.sin((c - a) * t / 2) ** 2 + Math.cos(a * t) * Math.cos(c * t) * Math.sin((d - b) * t / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); };
  B.classList.add("nvb", "nv-calm");

  // ---------------- header: section tabs and More (desktop) ----------------
  const hdr = document.querySelector(".appbar .hdr-actions");
  const tabs = mk("nav", "nv-tabs"); tabs.setAttribute("aria-label", "Sections");
  [["Map", "map"], ["My catches", "log"], ["Friends", "friends"]].forEach(([l, k]) => {
    const b = btn("nv-tab" + (k === "map" ? " on" : ""), esc(l)); b.dataset.nv = k; b.setAttribute("aria-current", k === "map" ? "page" : "false"); tabs.appendChild(b);
  });
  const frDot = mk("span", "badge nv-frb"); frDot.hidden = true; tabs.lastChild.appendChild(frDot);
  hdr.parentNode.insertBefore(tabs, hdr);
  tabs.onclick = e => { const b = e.target.closest("[data-nv]"); if (!b) return; const k = b.dataset.nv; if (k === "map") closePanel(); else openPanel(k); };
  const syncTabs = () => tabs.querySelectorAll("[data-nv]").forEach(b => { const on = b.dataset.nv === (UI.panel === "log" || UI.panel === "friends" ? UI.panel : "map"); b.classList.toggle("on", on); b.setAttribute("aria-current", on ? "page" : "false"); });

  const more = btn("t nv-more", 'More <span aria-hidden="true">▾</span>'); more.setAttribute("aria-haspopup", "menu"); more.setAttribute("aria-expanded", "false");
  hdr.insertBefore(more, $("themebtn"));
  const menu = mk("div", "nv-menu"); menu.setAttribute("role", "menu"); menu.hidden = true;
  const items = [["Refresh data", () => $("refresh") && $("refresh").click()], ["Quick intro", () => $("aboutlink") && $("aboutlink").click()],
    ["How scores work", () => { const h = document.querySelector("[data-howto]"); if (h) h.click(); }],
    ["Season calendar", () => { openPanel("spot"); const d = $("seasoncal"); if (d) { d.open = true; setTimeout(() => d.scrollIntoView({ block: "start" }), 60); } }],
    ["Data health", () => { openPanel("spot"); const d = $("health"); if (d) { d.open = true; setTimeout(() => d.scrollIntoView({ block: "start" }), 60); } }]];
  items.forEach(([l, f]) => { const b = btn("", esc(l)); b.setAttribute("role", "menuitem"); b.onclick = () => { setMenu(false); f(); }; menu.appendChild(b); });
  menu.appendChild(mk("hr"));
  [["About", "about.html"], ["Contact", "contact.html"], ["Terms", "terms.html"], ["Privacy", "privacy.html"]].forEach(([l, h]) => { const a = mk("a", "", esc(l)); a.href = h; a.setAttribute("role", "menuitem"); menu.appendChild(a); });
  document.body.appendChild(menu);
  function setMenu(open) {
    menu.hidden = !open; more.setAttribute("aria-expanded", open);
    if (open) { const r = more.getBoundingClientRect(); menu.style.top = (r.bottom + 8) + "px"; menu.style.right = Math.max(8, innerWidth - r.right) + "px"; menu.querySelector("button").focus(); }
  }
  more.onclick = e => { e.stopPropagation(); setMenu(menu.hidden); };
  document.addEventListener("click", e => { if (!menu.hidden && !menu.contains(e.target)) setMenu(false); });
  menu.addEventListener("keydown", e => {
    const its = [...menu.querySelectorAll("[role=menuitem]")], i = its.indexOf(document.activeElement);
    if (e.key === "ArrowDown") { e.preventDefault(); its[(i + 1) % its.length].focus(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); its[(i - 1 + its.length) % its.length].focus(); }
  });

  // ---------------- choosing the fish and the area ----------------
  // The best-spots list follows the first of "my fish" when there are any, so a switch puts the new fish first there
  // too (and the picker's own choice does the same while it was opened from here).
  const bbFish = () => (typeof setupFish === "function" ? setupFish() : sp);
  function switchFish(k) {
    if (!Object.prototype.hasOwnProperty.call(SP, k)) return;
    const mf = getMyFish(); if (mf.length && mf[0] !== k) setMyFish([k, ...mf.filter(x => x !== k)].slice(0, 12));
    BBALL = false; setSpecies(k); renderBestBets();
  }
  function pickFish() { UI.fromSwitch = true; B.classList.add("nv-fishopen"); openPicker(); }
  function pickArea() { openSetup(); try { SU.step = 2; drawSetup(); } catch (e) {} }
  const _ss = setSpecies;
  window.setSpecies = function (k) {
    if (UI.fromSwitch) { UI.fromSwitch = false; const mf = getMyFish(); if (SP[k] && mf.length && mf[0] !== k) setMyFish([k, ...mf.filter(x => x !== k)].slice(0, 12)); BBALL = false; const r = _ss.apply(this, arguments); renderBestBets(); return r; }
    return _ss.apply(this, arguments);
  };
  function drawPick() {
    const bb = $("bestbets"); if (!bb) return;
    let box = bb.querySelector(".nv-pick");
    if (!box) {
      box = mk("div", "nv-pick"); box.setAttribute("role", "group"); box.setAttribute("aria-label", "Fish and area");
      box.innerHTML = '<div class="nv-pr"><button type="button" class="nv-pb nv-pf"></button><button type="button" class="nv-pb nv-pa"></button></div><div class="nv-qf"></div>';
      box.querySelector(".nv-pf").onclick = pickFish; box.querySelector(".nv-pa").onclick = pickArea;
      box.querySelector(".nv-qf").onclick = e => { const b = e.target.closest("[data-fish]"); if (b) switchFish(b.dataset.fish); };
      bb.prepend(box);
    }
    const f = bbFish(), a = typeof AREAS !== "undefined" && AREAS.find(x => x.k === getArea());
    const fn = (SP[f] && SP[f].name) || "", an = a ? a.n : "All areas";
    const pf = box.querySelector(".nv-pf"), pa = box.querySelector(".nv-pa");
    pf.innerHTML = `<span class="nv-pl">Fish</span><b>${esc(fn)}</b><span class="nv-car" aria-hidden="true">▾</span>`; pf.setAttribute("aria-label", `Fish: ${fn}. Change fish`);
    pa.innerHTML = `<span class="nv-pl">Area</span><b>${esc(an)}</b><span class="nv-car" aria-hidden="true">▾</span>`; pa.setAttribute("aria-label", `Area: ${an}. Change area`);
    const quick = [...new Set([...getMyFish(), ...(typeof getRecent === "function" ? getRecent() : [])])].filter(k => k !== f && SP[k]).slice(0, 4);
    box.querySelector(".nv-qf").innerHTML = quick.map(k => `<button type="button" data-fish="${esc(k)}">${esc(SP[k].name)}</button>`).join("");
    box.querySelector(".nv-qf").hidden = !quick.length;
  }

  // ---------------- the console, the timeline and the spot cards ----------------
  function decorateBest() {
    const ans = document.querySelector("#bbanswer .bb-ans");
    // fish and area: a clear switcher at the top of the panel, with one-tap chips for the fish used most
    drawPick();
    // big score and the readout grid (the grid shows when the console is expanded)
    if (ans && !ans.querySelector(".rd-sc")) {
      const v = parseInt(ans.querySelector(".score") && ans.querySelector(".score").textContent, 10);
      if (!isNaN(v)) { const sc = mk("span", "rd-sc"); sc.textContent = v; sc.setAttribute("aria-hidden", "true"); paint(sc, v); ans.prepend(sc); }
      const notes = [...ans.querySelectorAll(":scope > .note")], win = (notes[0] && notes[0].textContent || "").replace(/^Best window:\s*/, "");
      const go = ans.querySelector(".ww-b"), why = ((document.querySelector(`.bb-row[data-id="${CSS.escape(ans.dataset.id || "")}"] .bb-t .note`) || {}).textContent || "").split(" · ")[0];
      const dl = mk("dl", "rd-grid");
      [["Best window", win || "–"], ["Boat", go ? go.textContent : "–"], ["Why", why || "–"]].forEach(([k, x]) => { const d = mk("div", "", "<dt></dt><dd></dd>"); d.firstChild.textContent = k; d.lastChild.textContent = x; dl.appendChild(d); });
      notes.forEach(n => n.remove()); ans.appendChild(dl);
    }
    const ba = $("bbanswer");
    if (ba && !ba.querySelector(".nv-exp")) {
      const x = btn("nv-exp", '<span aria-hidden="true">▾</span>', "Show more"); x.setAttribute("aria-expanded", ba.classList.contains("nv-more"));
      x.onclick = () => { const o = ba.classList.toggle("nv-more"); x.setAttribute("aria-expanded", o); x.setAttribute("aria-label", o ? "Show less" : "Show more"); };
      ba.appendChild(x);
    }
    // day bars
    document.querySelectorAll("#bbdays .bb-day").forEach(d => { const v = parseInt(d.querySelector("b") && d.querySelector("b").textContent, 10); if (!isNaN(v)) { d.style.setProperty("--v", v); paint(d, v); } });
    // cards: one short reason, the gauge colour, the selected one outlined
    document.querySelectorAll("#bblist .bb-row").forEach(r => {
      const v = parseInt(r.querySelector(".bb-sc") && r.querySelector(".bb-sc").textContent, 10);
      if (!isNaN(v)) { r.style.setProperty("--v", v); paint(r, v); }
      const n = r.querySelector(".bb-t>.note:not(.bb-why)"); if (n && !n.dataset.trim) { n.dataset.trim = 1; n.title = n.textContent; n.textContent = n.textContent.split(" · ")[0]; }
      r.classList.toggle("nv-sel", UI.panel === "spot" && r.dataset.id === sel);
    });
    // the row of tabs over the cards
    const h = document.querySelector("#bestbets .bb-h");
    if (h && !h.querySelector(".nv-seg")) {
      [...h.children].forEach(c => c.hidden = true);
      const seg = mk("div", "nv-seg"); seg.setAttribute("role", "group"); seg.setAttribute("aria-label", "Which spots");
      [["best", "Best now"], ["saved", "Saved"], ["near", "Near me"]].forEach(([k, l]) => { const b = btn(k === UI.seg ? "on" : "", esc(l)); b.dataset.seg = k; b.setAttribute("aria-pressed", k === UI.seg); seg.appendChild(b); });
      seg.onclick = e => { const b = e.target.closest("[data-seg]"); if (b) setSeg(b.dataset.seg); };
      const all = btn("nv-all", ""); all.onclick = () => openPanel("list");
      h.append(seg, all);
    }
    const nowWord = (typeof BBDAY !== "string" || BBDAY === "now") && !(typeof nowState === "function" && nowState().old) ? "Best now" : "Best";
    const seg1 = document.querySelector('.nv-seg [data-seg="best"]'); if (seg1 && seg1.textContent !== nowWord) seg1.textContent = nowWord;
    const n = rankIds().length || (DATA && DATA.spots ? DATA.spots.filter(x => !x.user).length : 0);
    const all = document.querySelector(".nv-all"); if (all) { all.innerHTML = `All ${n} <span aria-hidden="true">→</span>`; all.setAttribute("aria-label", `See all ${n} spots`); }
    filterSeg();
    tip();
  }
  function setSeg(k) {
    UI.seg = k;
    document.querySelectorAll(".nv-seg [data-seg]").forEach(b => { b.classList.toggle("on", b.dataset.seg === k); b.setAttribute("aria-pressed", b.dataset.seg === k); });
    if (k === "near" && !UI.pos && navigator.geolocation) {
      UI.posErr = "Finding your location…";
      navigator.geolocation.getCurrentPosition(p => { UI.pos = { lat: p.coords.latitude, lon: p.coords.longitude }; UI.posErr = ""; renderBestBets(); },
        () => { UI.posErr = "Location is off, so spots near you can't be shown. Turn it on for this site, or pick a launch area instead."; renderBestBets(); }, { timeout: 12000, maximumAge: 6e5 });
    } else if (k === "near" && !navigator.geolocation) UI.posErr = "Location isn't available here. Pick a launch area instead.";
    renderBestBets();
  }
  // Saved and Near me reuse the ranked list (all of it), filtered or re-sorted
  function filterSeg() {
    const list = $("bblist"); if (!list) return;
    let empty = $("nvempty"); if (!empty) { empty = mk("p", "nv-empty note"); empty.id = "nvempty"; empty.setAttribute("role", "status"); list.after(empty); }
    let msg = "";
    const lis = [...list.children];
    if (UI.seg === "saved") {
      const f = getFavs(); lis.forEach(li => { const r = li.querySelector("[data-id]"); li.hidden = !r || !f.includes(r.dataset.id); });
      if (!lis.some(li => !li.hidden)) msg = f.length ? "None of your saved spots score for this fish right now." : "No saved spots yet. Open a spot and press ★ Save to keep it here.";
    } else if (UI.seg === "near") {
      if (!UI.pos) { lis.forEach(li => li.hidden = true); msg = UI.posErr || "Finding your location…"; }
      else {
        const d = li => { const s = spotOf(li.querySelector("[data-id]") && li.querySelector("[data-id]").dataset.id); return s && s.lat != null ? MILES(UI.pos.lat, UI.pos.lon, s.lat, s.lon) : 1e9; };
        lis.filter(li => { if (li.dataset.xfav) li.hidden = true; return !li.dataset.xfav; }).map(li => ({ li, m: d(li) })).sort((a, b) => a.m - b.m).forEach(({ li, m }, i) => {
          list.appendChild(li); li.hidden = i >= 8 || m > 150;
          const tr = li.querySelector(".bb-tr"), t = `${Math.round(m)} mi away`;
          if (tr) tr.textContent = t; else { const s = mk("span", "bb-tr nv-mi"); s.textContent = t; li.querySelector(".bb-t") && li.querySelector(".bb-t").appendChild(s); }
        });
        if (!lis.some(li => !li.hidden)) msg = "No scored spots within 150 miles of you for this fish.";
      }
    } else lis.forEach(li => li.hidden = !!li.dataset.xfav);
    empty.hidden = !msg; empty.textContent = msg;
    if (UI.seg !== "best") ["bbmore", "bbnogo"].forEach(id => { const x = $(id); if (x) x.hidden = true; });
  }
  const _rbb = renderBestBets;
  window.renderBestBets = function () { if (UI.seg !== "best") BBALL = true; const r = _rbb.apply(this, arguments); try { decorateBest(); } catch (e) { console.error(e); } return r; };

  // ---------------- pins ----------------
  let pinQ = 0;
  const PIN_ZOOM = 9;    // from this zoom in (about one bay across the screen), all pins show their score
  function tagScores() {
    pinQ = 0;
    document.querySelectorAll(".pin span[data-s], .score[data-s]").forEach(el => { const v = parseInt(el.textContent, 10); if (isNaN(v)) return; const r = String(STEP(v)); if (el.dataset.r !== r) el.dataset.r = r; });
    if (typeof MK !== "object" || !MK) return;
    const ps = [];
    for (const id in MK) { const el = MK[id] && MK[id]._icon; if (!el || !el.classList.contains("pin") || el.classList.contains("wpin") || el.classList.contains("na")) continue;
      const v = parseInt(el.firstElementChild && el.firstElementChild.textContent, 10); if (!isNaN(v)) ps.push({ id, el, v, m: MK[id] }); }
    ps.sort((a, b) => b.v - a.v); const best = ps.length ? ps[0].v : 0;
    const zoomedIn = typeof MAP === "object" && MAP && MAP.getZoom() >= PIN_ZOOM;
    if (MAP && !MAP._nvZoom) { MAP._nvZoom = 1; MAP.on("zoomend", () => { if (!pinQ) pinQ = requestAnimationFrame(tagScores); }); }
    ps.forEach((p, i) => {
      const top = i < 3, cl = p.el.classList;
      if (cl.contains("p-best") !== top) cl.toggle("p-best", top);
      // Zoomed out, only the leaders keep a number; zoomed in, every pin shows its score (pins that would
      // overlap still shrink to dots, see declutterPins in map.html)
      const far = !top && !zoomedIn && p.v < best - 10; if (cl.contains("p-far") !== far) cl.toggle("p-far", far);
      const dot = i >= 10 && !zoomedIn && p.id !== sel; if (cl.contains("nv-dot") !== dot) cl.toggle("nv-dot", dot);
      let lab = p.el.querySelector(".nv-lab");
      if (top) { const s = spotOf(p.id), t = s ? (s.name.length <= 16 ? s.name : s.name.split(" / ")[0]) : ""; if (!lab) { lab = mk("em", "nv-lab"); lab.setAttribute("aria-hidden", "true"); p.el.appendChild(lab); } if (lab.textContent !== t) lab.textContent = t; }
      else if (lab) lab.remove();
      if (!p.m._nvHook) { p.m._nvHook = 1; p.m.on("click", () => { if (!B.classList.contains("mapfull")) openPanel("spot"); }); }
    });
    // keep the Friends tab's request badge in step with the app's own
    const fb = $("frbadge"); if (fb) { frDot.hidden = fb.hidden; if (frDot.textContent !== fb.textContent) frDot.textContent = fb.textContent; }
  }
  new MutationObserver(() => { if (!pinQ) pinQ = requestAnimationFrame(tagScores); }).observe(B, { childList: true, subtree: true });

  // ---------------- the right-hand panel (spot, list, catches, friends) ----------------
  function head(title, pager) {
    document.querySelectorAll(".nv-ph").forEach(x => x.remove());
    const p = mk("div", "nv-ph");
    if (!phone()) { const bk = btn("nv-bk", '<span aria-hidden="true">‹</span> Back', "Back to the best spots"); bk.onclick = () => closePanel(); p.appendChild(bk); }
    p.appendChild(mk("div", "nv-pt", title));
    if (pager) {
      const pg = mk("div", "nv-pg");
      const prev = btn("", "‹", "Previous spot"), next = btn("", "›", "Next spot"), lab = mk("span", "", esc(pager));
      prev.onclick = () => step(-1); next.onclick = () => step(1);
      pg.append(prev, lab, next); p.appendChild(pg);
    }
    if (!phone()) {
      const sz = UI.full ? btn("nv-sz nv-back", '<span aria-hidden="true">⤡</span> Smaller', "Show the map again") : btn("nv-sz", '<span aria-hidden="true">⤢</span>', "Open as a full page");
      if (!UI.full) sz.title = "Full page";
      sz.onclick = () => { UI.full = !UI.full; B.classList.toggle("nv-full", UI.full); render1(); };
      p.appendChild(sz);
    }
    if (phone()) { const x = btn("nv-x", "✕", "Close"); x.onclick = () => closePanel(); p.appendChild(x); }
    return p;
  }
  const fishBtn = () => `<button type="button" class="nv-hf" aria-label="Fish: ${esc(fishName())}. Change fish">${esc(fishName())} <span aria-hidden="true">▾</span></button>`;
  document.addEventListener("click", e => { if (e.target.closest(".nv-hf")) pickFish(); });
  // ---- spot page: a row of jump buttons to its main parts; the one in view is lit ----
  const JUMPS = [["Now", () => document.querySelector("#detail .big")], ["Hourly", () => $("hourly")], ["Tides", () => sec(/^Tides/)],
    ["Wind", () => sec(/^Wind and waves/)], ["Rules", () => sec(/^Limits/)], ["7 days", () => $("outlook")]];   // page order
  function sec(re) { return [...document.querySelectorAll("#detail details.dsec")].find(d => re.test((d.querySelector("summary") || {}).textContent ? d.querySelector("summary").textContent.trim() : "")); }
  const scroller = () => phone() ? $("spotsheet") : $("main");
  function jumpOffset() {
    const ph = document.querySelector(".nv-ph"), sh = document.querySelector("#spotsheet .sheethead"), bar = document.querySelector(".nv-jump");
    const top = phone() ? (sh ? sh.offsetHeight : 0) : (ph ? ph.offsetHeight - 14 : 0);
    if (bar) bar.style.top = top + "px";
    return top + (bar ? bar.offsetHeight : 0) + 8;
  }
  function jumps() {
    document.querySelectorAll(".nv-jump").forEach(x => x.remove());
    const items = JUMPS.map(([l, f]) => [l, f()]).filter(([, el]) => el && el.getBoundingClientRect().height > 0);
    if (items.length < 2) return;
    const bar = mk("nav", "nv-jump"); bar.setAttribute("aria-label", "Jump to");
    items.forEach(([l, el], i) => { const b = btn(i ? "" : "on", esc(l)); b.onclick = () => {
      if (el.tagName === "DETAILS") el.open = true;
      el.style.scrollMarginTop = jumpOffset() + "px"; el.scrollIntoView({ block: "start", behavior: "smooth" });
      const h = el.querySelector("summary,h3,.dh"); if (h) { h.tabIndex = h.tabIndex < 0 ? -1 : h.tabIndex; }
    }; bar.appendChild(b); });
    const act = document.querySelector("#spotsheet .nv-act"); if (act) act.after(bar); else $("spotsheet").prepend(bar);
    jumpOffset(); lightJump();
  }
  function lightJump() {
    const bar = document.querySelector(".nv-jump"); if (!bar) return;
    const sc = scroller(), lim = sc.getBoundingClientRect().top + jumpOffset() + 4;
    const els = JUMPS.map(([l, f]) => [l, f()]).filter(([, el]) => el && el.getBoundingClientRect().height > 0);
    let cur = els.length ? els[0][0] : "";
    let best = -Infinity; els.forEach(([l, el]) => { const t = el.getBoundingClientRect().top; if (t <= lim && t > best) { best = t; cur = l; } });
    bar.querySelectorAll("button").forEach(b => { const on = b.textContent === cur; if (b.classList.contains("on") !== on) { b.classList.toggle("on", on); if (on) { const l = b.offsetLeft - bar.offsetLeft, r = l + b.offsetWidth; if (l < bar.scrollLeft || r > bar.scrollLeft + bar.clientWidth) bar.scrollLeft = l - 14; } /* not scrollIntoView: it would stop the panel's own smooth scroll */ } b.setAttribute("aria-current", on ? "true" : "false"); });
  }
  let jq = 0; const onScroll = () => { if (!jq) jq = requestAnimationFrame(() => { jq = 0; if (UI.panel === "spot") lightJump(); }); };
  $("main") && $("main").addEventListener("scroll", onScroll, { passive: true });
  $("spotsheet") && $("spotsheet").addEventListener("scroll", onScroll, { passive: true });
  function step(d) {
    const ids = rankIds(); if (!ids.length) return;
    let i = ids.indexOf(sel); i = (i + d + ids.length) % ids.length;
    sel = ids[i]; pick(true); openPanel("spot");
  }
  function actions() {
    document.querySelectorAll(".nv-act").forEach(x => x.remove());
    const a = mk("div", "nv-act"); a.setAttribute("role", "group"); a.setAttribute("aria-label", "Spot actions");
    const fav = getFavs().includes(sel);
    const save = btn(fav ? "on" : "", `<span aria-hidden="true">${fav ? "★" : "☆"}</span>${fav ? "Saved" : "Save"}`); save.setAttribute("aria-pressed", fav);
    save.onclick = () => { toggleFav(sel); actions(); };
    const dir = btn("", '<span aria-hidden="true">➜</span>Directions');
    dir.onclick = () => { const s = spotOf(sel); if (s && s.lat != null) open(`https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lon}`, "_blank", "noopener"); };
    const sh = btn("", '<span aria-hidden="true">↗</span>Share');
    sh.onclick = () => { const b = $("shareBtn"); if (b) b.click(); else if (navigator.share) navigator.share({ url: location.href }).catch(() => {}); };
    const log = btn("", '<span aria-hidden="true">+</span>Log a catch');
    log.onclick = () => { quickLog(sp, sel); if (!phone()) openPanel("log", true); };
    a.append(save, dir, sh, log);
    const s = document.querySelector("#spotsheet .sheethead"); if (s) s.after(a); else $("spotsheet").prepend(a);
  }
  // draw the panel for UI.panel (no data changes)
  function render1() {
    const k = UI.panel, n = rankIds().length;
    B.classList.toggle("nv-open", !!k && !phone() || k === "list");
    B.classList.toggle("nv-spot", k === "spot"); B.classList.toggle("nv-list", k === "list");
    B.classList.toggle("nv-log", k === "log"); B.classList.toggle("nv-friends", k === "friends");
    B.classList.toggle("nv-full", !!k && UI.full && !phone());
    document.querySelectorAll(".nv-ph").forEach(x => x.remove());
    if (k !== "spot") document.querySelectorAll(".nv-act").forEach(x => x.remove());
    if (k === "spot") {
      actions(); radarNear(spotOf(sel));
      if (!phone()) { const i = rankIds().indexOf(sel); $("panel-fish").prepend(head(`<span class="nv-k">${esc(($("bbtitle") || {}).textContent || "Best spots now")}</span>${fishBtn()}`, i >= 0 ? `${i + 1} of ${n}` : "")); }
      jumps();
    } else if (k === "list") $("panel-fish").prepend(head(`<b>All ${n} spots</b><span class="nv-k">Best first · ${fishBtn()}</span>`));
    else if (k === "log") $("panel-log").prepend(head('<b>My catches</b><span class="nv-k">Your log, on top of the map</span>'));
    else if (k === "friends") $("panel-friends").prepend(head('<b>Friends</b><span class="nv-k">Shared spots and catches</span>'));
    document.querySelectorAll("#bblist .bb-row").forEach(r => r.classList.toggle("nv-sel", k === "spot" && r.dataset.id === sel));
    syncTabs();
    try { MAP.invalidateSize(); } catch (e) {}
  }
  function openPanel(k, shown) {
    dismissTip();
    if (phone() && (k === "log" || k === "friends")) { showPanel(k); return; }   // phones keep the bottom bar's own sections
    const was = UI.panel; UI.panel = k;
    if (!shown) {
      const want = k === "spot" || k === "list" ? "fish" : k;
      const cur = ($("main") && $("main").dataset.panel) || "fish";   // unset until the first tab change
      if (cur !== want) showPanel(want);
    }
    if (phone() && k === "spot" && !B.classList.contains("spotopen")) { try { openSheet(); } catch (e) {} }
    render1();
    const p = k === "log" ? $("panel-log") : k === "friends" ? $("panel-friends") : $("panel-fish");
    if (p && !phone()) { if (was !== k || k === "spot") $("main").scrollTop = 0; const h = p.querySelector(".nv-ph .nv-pt"); if (h && was !== k) { h.tabIndex = -1; h.focus({ preventScroll: true }); } }
    if (k === "spot" && !phone()) { const s = spotOf(sel); try { if (s && s.lat != null) MAP.panTo(MAP.containerPointToLatLng(MAP.latLngToContainerPoint([s.lat, s.lon]).subtract([(parseFloat(getComputedStyle(B).getPropertyValue("--side")) || 408) / 2, 0]))); } catch (e) {} }
  }
  function closePanel() { 
    const was = UI.panel; UI.panel = null; UI.full = false;
    if (was === "log" || was === "friends") showPanel("fish");
    if (phone() && B.classList.contains("spotopen")) { try { closeSheet(); } catch (e) {} }
    render1();
    if (!phone()) $("main").scrollTop = 0;
  }
  // a tapped card, console, or row in the full list opens that spot (the page's own handlers set sel first)
  document.addEventListener("click", e => {
    if (e.target.closest(".nv-act,.nv-ph")) return;
    const row = e.target.closest("#bblist [data-id], #bbanswer .bb-ans, #bbanswer .bb-alt, #ranks .rk-open");
    if (!row) return;
    setTimeout(() => openPanel("spot"), 0);
  }, true);   // capture: the page's own handler redraws the cards, detaching the clicked one
  // phones: closing the spot page ends focus mode
  const _cs = closeSheet;
  window.closeSheet = function () { const r = _cs.apply(this, arguments); if (UI.panel === "spot" && phone()) { UI.panel = null; render1(); } return r; };
  // the spot page re-renders on every change; keep the panel's header and buttons in step
  const _render = render;
  // a link to one spot (shared, or this page reloaded) opens that spot's panel, as the page already does on phones;
  // the page sets OC_LINK when it followed one, which can be before or after this file runs
  let linkDone = false;
  const followLink = () => { if (linkDone || !window.OC_LINK) return; linkDone = true; if (!phone() && !UI.panel) setTimeout(() => openPanel("spot"), 0); };
  window.render = function () {
    const r = _render.apply(this, arguments);
    followLink();
    if (UI.panel === "spot" || UI.panel === "list") { try { render1(); } catch (e) {} }
    return r;
  };
  const _os = openSheet;   // phones: the page opens the spot sheet itself for a link; give it the panel's buttons too
  window.openSheet = function () { const r = _os.apply(this, arguments); if (phone() && UI.panel !== "spot") openPanel("spot"); return r; };
  document.addEventListener("keydown", e => {
    if (e.key !== "Escape" || document.querySelector("dialog[open]")) return;
    if (!menu.hidden) { setMenu(false); more.focus(); return; }
    if (UI.panel && !phone()) { if (UI.full) { UI.full = false; render1(); } else closePanel(); }
  });

  // ---------------- first-visit tip, score key ----------------
  let tipEl = null;
  function tip() {
    if (tipEl || phone() || store("oc-nvtip") || !store("oc-setup")) return;
    tipEl = mk("div", "nv-tip", '<span><b>New here?</b> Tap any pin or card for the details. Press <span class="k">⤢</span> on a panel to open it as a full page.</span>');
    tipEl.setAttribute("role", "status");
    const ok = btn("", "Got it"); ok.onclick = dismissTip; tipEl.appendChild(ok); B.appendChild(tipEl);
  }
  // tipEl is true once the tip has gone (so it isn't shown again); every panel open calls this, so check for that
  function dismissTip() { if (!tipEl || tipEl === true) return; tipEl.remove(); tipEl = true; store("oc-nvtip", "1"); }
  const mc = $("mapcard");
  if (mc && !mc.querySelector(".hud")) {
    const h = mk("div", "hud", '<span class="lab">Score</span><span class="ramp"></span><span class="ring"></span><span class="lab">Top 3</span>');
    h.id = "nvkey"; h.setAttribute("role", "note"); h.setAttribute("aria-label", "Score key: pin colours run from pale (0) to deep green (90 and up); the top 3 spots have an amber ring");
    [0, 35, 55, 65, 75, 80, 85, 90].forEach(v => { const i = mk("i"); i.textContent = v; paint(i, v); h.querySelector(".ramp").appendChild(i); });
    mc.appendChild(h);
  }
  const fabs = document.querySelector("#mapcard .fabs");
  if (fabs) {
    const k = btn("fab nv-key", "?", "Score key"); k.title = "What the pin colours mean"; k.setAttribute("aria-expanded", "false"); k.setAttribute("aria-controls", "nvkey");
    k.onclick = () => { const o = B.classList.toggle("nv-keyon"); k.setAttribute("aria-expanded", o); };
    fabs.appendChild(k);
  }

  const dlg = $("spdlg"); if (dlg) dlg.addEventListener("close", () => { B.classList.remove("nv-fishopen"); setTimeout(() => { UI.fromSwitch = false; }, 0); });
  // desktop: fit the start view in the open map beside the panel
  const _fit = fitStart;
  window.fitStart = function () { if (phone() || !MAP || !DATA) return _fit.apply(this, arguments); try { MAP.fitBounds(startPoints(), { paddingTopLeft: [460, 60], paddingBottomRight: [80, 60], maxZoom: 10 }); } catch (e) { return _fit.apply(this, arguments); } };
  // switching between phone and desktop widths: re-draw the panel for the new layout
  let wasPhone = phone();
  addEventListener("resize", () => { if (phone() === wasPhone) return; wasPhone = phone(); if (UI.panel && UI.panel !== "spot") closePanel(); else render1(); decorateBest(); });
  if (DATA) { renderBestBets(); tagScores(); followLink(); }
})();
