// Account sync must never lose a change: checks acctPull / acctPush against a fake Supabase (no network).
// Run with: node tests/check_sync.js
const load = require("../scripts/scoring");
let bad = 0;
const fail = m => { bad++; console.error("FAIL: " + m); };
const wait = () => new Promise(r => setTimeout(r, 5));

function fakeServer() {
  const db = { row: null, failUpsert: false };
  db.sb = { from: () => ({
    select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: db.row ? { ...db.row } : null, error: null }) }) }),
    upsert: async r => { if (db.failUpsert) return { error: { message: "offline" } }; db.row = { data: r.data, updated_at: r.updated_at }; return { error: null }; },
  }) };
  return db;
}
function device(db, uid = "u1") {
  const store = new Map(), a = load(["ACCT", "acctPull", "acctPush", "acctDirty"], { storage: store });
  a.ACCT.sb = db.sb; a.ACCT.user = { id: uid };
  return { store, a };
}
const favs = st => JSON.parse(st.get("la-fish-favs") || "[]");

(async () => {
  const db = fakeServer();
  // Device A signs in first with a favourite; device B signs in with another: both end up with both
  const A = device(db), B = device(db);
  A.store.set("la-fish-favs", JSON.stringify(["a1"])); await A.a.acctPull();
  B.store.set("la-fish-favs", JSON.stringify(["b1"])); await B.a.acctPull();
  await A.a.acctPull();
  if (favs(A.store).length !== 2) fail("first sign-ins should merge both devices' favourites: " + A.store.get("la-fish-favs"));

  // A change on A that never reached the account (offline, then the page closed) survives the next load
  db.failUpsert = true;
  A.store.set("la-fish-favs", JSON.stringify([...favs(A.store), "a2"])); A.a.acctDirty(); await A.a.acctPush();
  db.failUpsert = false;
  const A2 = device(db); for (const [k, v] of A.store) A2.store.set(k, v);   // reload
  await A2.a.acctPull();
  if (!favs(A2.store).includes("a2")) fail("an unsaved change was wiped by the account copy on the next load");
  if (!JSON.parse(db.row.data["la-fish-favs"]).includes("a2")) fail("the unsaved change should be saved on the next load");

  // B, open since before A2's save, saves a change of its own: A2's favourite must not be overwritten
  B.store.set("la-fish-favs", JSON.stringify([...favs(B.store), "b2"])); B.a.acctDirty(); await B.a.acctPush();
  const saved = JSON.parse(db.row.data["la-fish-favs"]);
  if (!saved.includes("a2") || !saved.includes("b2")) fail("a stale device overwrote another device's change: " + saved);

  // A device signed into a different account doesn't pull the old account's personal data into the new one
  const C = device(db, "u2"); C.store.set("oc-owner", "u1"); C.store.set("oc-merged-u2", "1"); C.store.set("la-fish-favs", JSON.stringify(["old"]));
  const db2 = fakeServer(); C.a.ACCT.sb = db2.sb; await C.a.acctPull();
  if (db2.row && /old/.test(db2.row.data["la-fish-favs"] || "")) fail("another account's favourites were uploaded to this one");

  await wait();
  console.log(bad ? `${bad} problem(s)` : "account sync OK");
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
