// Loads the site's own code the way map.html does (scoring.js, then app.js), so the hourly scripts (alerts.js, snapshot.js, pages.js)
// score exactly the way the page does. The page's scripts run in a sandbox with a do-nothing stand-in for
// the browser, and the pieces each script asks for by name are handed back.
//
//   const api = require("./scoring")(["SP", "score", "setCommunity"]);
//
// opts.storage (a Map) stands in for the page's saved settings, so a script can score as one person's
// device would (scripts/push.js sets each device's alerts, starred spots and boat before asking).
// opts.globals replaces browser stand-ins (tests stop the page's timers this way). opts.now, or the
// OC_FROZEN_NOW environment variable (ms), stops the page's clock at that moment: only scripts/golden.js uses it.
const fs = require("fs"), path = require("path"), vm = require("vm");

// Setters a script can ask for by name. They run inside the page's code, so they can replace its own state.
const SETTERS = {
  setFC: "f=>{FC=f}",                                          // the 7-day forecast the page would have fetched
  setDATA: "d=>{DATA=deepClean(d)}",                           // latest.json, cleaned the way the page cleans it
  setHIST: "h=>{HIST=h}",                                      // history.json, the last two weeks of readings
  setTune: "t=>{TUNE={fish:{},group:{},n:{},...(t||{})};TUNE_ON=[...Object.values(TUNE.fish),...Object.values(TUNE.group)].some(x=>x&&Object.keys(x).length)}",
  setCommOn: "v=>{COMM_ON=v!==false}",                         // community tuning on or off (My catches)
  resetAlerts: "()=>{AL_CACHE={k:'',hits:[]}}",                // forget the last device's alert matches
};

// The page's scripts in the order map.html loads them: inline blocks and local files, each run on its own like
// the browser runs them (so a later file sees an earlier one's top-level names). Third-party scripts (Leaflet) and
// the ones that only touch the screen or the network are left out.
const ROOT = path.join(__dirname, "..");
const SKIP = new Set(["config.js", "count.js", "mapui.js"]);
function pageScripts(file = "map.html") {
  const html = fs.readFileSync(path.join(ROOT, file), "utf8");
  const out = [];
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
    const attrs = m[1], src = (attrs.match(/\bsrc="([^"]+)"/) || [])[1];
    if (/\btype="(?!text\/javascript)/.test(attrs)) continue;         // JSON-LD and the like
    if (!src) { out.push({ name: `${file}#inline${out.filter(x => !x.src).length + 1}`, code: m[2] }); continue; }
    if (/^(https?:)?\/\//.test(src)) continue;                        // CDN
    const local = src.replace(/[?#].*$/, "").replace(/^\.\//, "");
    out.push({ name: local, src: local, skip: SKIP.has(local), code: fs.readFileSync(path.join(ROOT, local), "utf8") });
  }
  return { html, scripts: out };
}

// A Date whose "now" never moves, for runs that must give the same answer twice
function frozenDate(now) {
  return class extends Date {
    constructor(...a) { if (a.length) super(...a); else super(now); }
    static now() { return now; }
  };
}

module.exports = function loadScoring(names, opts = {}) {
  if (!names.every(n => /^[A-Za-z_$][\w$]*$/.test(n))) throw new Error("bad name in loadScoring");
  const { scripts } = pageScripts();
  const run = scripts.filter(s => !s.skip);
  if (!run.some(s => s.code.trim())) throw new Error("No scripts found in map.html");
  const noop = () => [];
  const el = () => new Proxy({ style: {}, dataset: {}, classList: { toggle() {}, add() {}, remove() {} } },
    { get: (t, k) => (k in t ? t[k] : noop), set: (t, k, v) => ((t[k] = v), true) });
  const ctx = {
    document: { getElementById: el, querySelector: el, querySelectorAll: () => [], createElement: el,
                addEventListener() {}, body: el(), hidden: false },
    navigator: { onLine: true },
    localStorage: opts.storage
      ? { getItem: k => (opts.storage.has(k) ? opts.storage.get(k) : null), setItem: (k, v) => opts.storage.set(k, String(v)), removeItem: k => opts.storage.delete(k) }
      : { getItem: () => null, setItem() {}, removeItem() {} },
    fetch: () => Promise.reject(new Error("no network in the hourly scripts")),
    // the page's own timers (like its 45 s "still loading" watchdog) must not keep a script running
    setTimeout: (fn, ms) => { const t = setTimeout(fn, ms); if (t && t.unref) t.unref(); return t; }, clearTimeout,
    setInterval: () => 0, console, location: { hash: "", href: "", hostname: "", pathname: "/" },
    history: { replaceState() {} }, addEventListener() {}, innerWidth: 1000, matchMedia: () => ({ matches: false }),
    ...(opts.globals || {}),
  };
  const now = opts.now != null ? opts.now : process.env.OC_FROZEN_NOW ? Number(process.env.OC_FROZEN_NOW) : null;
  if (now != null) { if (!isFinite(now)) throw new Error("bad frozen time"); ctx.Date = frozenDate(now); }
  ctx.window = ctx;
  vm.createContext(ctx);
  for (const s of run) vm.runInContext(s.code, ctx, { filename: s.name });
  // The page's top-level consts aren't visible from outside, so hand the requested pieces back.
  const pick = names.map(n => (SETTERS[n] ? `${n}:${SETTERS[n]}` : n)).join(",");
  vm.runInContext(`globalThis.__api={${pick}};`, ctx, { filename: "loadScoring" });
  return ctx.__api;
};
module.exports.pageScripts = pageScripts;
module.exports.SKIP = SKIP;
module.exports.frozenDate = frozenDate;
