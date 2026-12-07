"""Offshore full-score test (research/experiments-2026-12.md, 'Offshore full-score test: protocol').

    node dump.js ../.. offshore_cond.json FISH OFFDIR/odump_FISH.json      (for each fish)
    FS_CREEL=... python3 offfast.py OFFDIR [fish ...]
"""
import csv, json, math, os, sys
from collections import defaultdict
import numpy as np
from scipy import stats

CREEL = os.environ.get("FS_CREEL", "/home/claude/creel")
FISH = {"yft": ["Yellowfin Tuna"], "mahi": ["Dolphin"], "blackfin": ["Blackfin Tuna"], "wahoo": ["Wahoo"], "cobia": ["Cobia"],
        "kingmack": ["King Mackerel"], "tripletail": ["Tripletail"], "mangrove": ["Grey Snapper"], "vermilion": ["Vermilion Snapper"]}
LACREEL_CURVE = {"yft", "blackfin", "cobia", "tripletail", "wahoo"}     # fish on LA Creel month curves in the page
RES = {"yft", "blackfin"}                                               # lacreel_months.py floor .25 (else .03)
TESTS = range(2017, 2026)
num = lambda s: float(s.replace(",", "")) if s.strip() else 0.0
trips = defaultdict(float); fish = defaultdict(float)
for r in csv.DictReader(open(f"{CREEL}/EFFORT.csv")):
    if r["Basin Name"] == "Offshore": trips[(int(r["Year"]), int(r["Month"]))] += num(r["Effort (Angler trips)"])
for r in csv.DictReader(open(f"{CREEL}/LANDINGS.csv")):
    if r["Basin Name"] != "Offshore": continue
    for k, n in FISH.items():
        if r["Species Common Name"].strip() in n: fish[(k, int(r["Year"]), int(r["Month"]))] += num(r["Landings (# of fish)"])
lcpt = lambda f, k: math.log(fish.get((f,) + k, 0) / trips[k] + 1e-5)

def fit_curve(f, years):
    """lacreel_months.py's month curve for the offshore area"""
    v = []
    for m in range(1, 13):
        E = sum(trips.get((y, m), 0) for y in years); L = sum(fish.get((f, y, m), 0) for y in years); v.append(L / E if E else 0)
    mx = max(v) or 1; v = [x / mx for x in v]; n = sum(fish.get((f, y, m), 0) for y in years for m in range(1, 13)) / len(years)
    w = (.15, .7, .15) if n > 50000 else (.25, .5, .25) if n > 5000 else (.3, .4, .3)
    sm = [w[0] * v[(i - 1) % 12] + w[1] * v[i] + w[2] * v[(i + 1) % 12] for i in range(12)]; mx = max(sm) or 1
    fl = .25 if f in RES else .03
    return [round(max(x / mx, fl), 3) for x in sm]

class Dump:
    def __init__(self, path):
        d = json.load(open(path)); rows = d["days"]
        self.factors = d["factors"]; self.n = len(rows)
        self.year = np.array([r[3] for r in rows]); self.month = np.array([r[4] for r in rows])
        self.gate = np.array([r[5] for r in rows], bool) | np.array([r[7] is None for r in rows])   # scoreC's own gate
        self.total = np.array([np.nan if r[7] is None else r[7] for r in rows], float)
        self.V = {X["key"]: np.array([r[8].get(X["key"], np.nan) for r in rows], float) for X in self.factors}
        keys = list(zip(self.year, self.month)); self.uk = sorted(set(keys)); pos = {k: i for i, k in enumerate(self.uk)}
        self.kidx = np.array([pos[k] for k in keys])

D = {}
def daily(f, cfg):
    X_ = D[f]; W = cfg.get("w", {}); sw = np.zeros(X_.n); lg = np.zeros(X_.n); lv = np.ones(X_.n)
    for X in X_.factors:
        k, v = X["k"], X_.V[X["key"]].copy()
        if k == "mon" and cfg.get("mon") is not None:
            h = ~np.isnan(v); v[h] = np.array(cfg["mon"])[X_.month[h] - 1]
        w = X["w"] * W.get(k, 1.0); h = ~np.isnan(v)
        if w > 0: sw[h] += w; lg[h] += w * np.log(np.maximum(v[h], .02))
        if k in ("temp", "doxy", "storm"): lv[h] = np.minimum(lv[h], v[h])
    mult = np.where(lv >= .5, 1.0, .15 + .85 * lv / .5)
    with np.errstate(invalid="ignore", divide="ignore"):
        t = np.floor(100 * np.exp(lg / sw) * mult + .5)
    t[X_.gate | (sw == 0)] = np.nan
    return t

def score(f, cfg):
    t = daily(f, cfg); ok = ~np.isnan(t)
    s = np.bincount(D[f].kidx[ok], weights=t[ok], minlength=len(D[f].uk)); n = np.bincount(D[f].kidx[ok], minlength=len(D[f].uk))
    return {(int(k[0]), int(k[1])): s[i] / n[i] for i, k in enumerate(D[f].uk) if n[i] >= 60}

def twoway(d, keys):
    x = {k: d[k] for k in keys}
    for _ in range(20):
        for g in (0, 1):
            acc = defaultdict(list)
            for k in keys: acc[k[g]].append(x[k])
            mu = {a: np.mean(v) for a, v in acc.items()}
            for k in keys: x[k] -= mu[k[g]]
    return x

def metrics(f, sc, years):
    keys = [k for k in sc if k[0] in years and trips.get(k, 0) > 0]
    pooled = stats.spearmanr([sc[k] for k in keys], [lcpt(f, k) for k in keys])[0]
    x = twoway({k: sc[k] for k in keys}, keys); y = twoway({k: lcpt(f, k) for k in keys}, keys)
    return {"pooled": round(float(pooled), 3), "W": round(float(stats.spearmanr([x[k] for k in keys], [y[k] for k in keys])[0]), 3), "n": len(keys)}

def inner(f, cfg, yrs):
    s = score(f, cfg); keys = [k for k in s if k[0] in yrs and trips.get(k, 0) > 0]
    return stats.spearmanr([s[k] for k in keys], [lcpt(f, k) for k in keys])[0]

def q0(f, yrs): return {"mon": fit_curve(f, yrs)} if f in LACREEL_CURVE else {}

def q2(f, yrs):
    c0 = q0(f, yrs); scan = {a: inner(f, {**c0, "w": {"mon": a}}, yrs) for a in (.25, .5, 1, 2, 4, 8)}
    a = max(scan, key=lambda a: (round(scan[a], 2), -abs(math.log(a))))   # ties go to the multiplier nearest 1
    return {**c0, "w": {"mon": a}}

def q4(f, yrs):
    cfg = q2(f, yrs); best = inner(f, cfg, yrs); w = dict(cfg["w"])
    present = sorted({X["k"] for X in D[f].factors if X["k"] != "mon" and (~np.isnan(D[f].V[X["key"]])).any()})
    changed = True
    while changed:
        changed = False
        for k in present:
            for m in (0, .5, 1):
                if w.get(k, 1) == m: continue
                v = inner(f, {**cfg, "w": {**w, k: m}}, yrs)
                if v > best + .01: best, w, changed = v, {**w, k: m}, True
    return {**cfg, "w": w}

def fc(f, proc):
    sc = {}
    for y in TESTS:
        s = score(f, proc(f, range(2014, y))); sc.update({k: v for k, v in s.items() if k[0] == y})
    return metrics(f, sc, TESTS)

def factor_w(f):
    """Exploratory: each factor's subscore, monthly mean over scored spot-days, against harvest (two-way)."""
    out = []; X_ = D[f]; t = daily(f, q0(f, range(2014, 2026))); ok = ~np.isnan(t)
    for X in X_.factors:
        v = X_.V[X["key"]]; h = ok & ~np.isnan(v)
        if h.sum() < 1000 or X["k"] == "mon": continue
        s = np.bincount(X_.kidx[h], weights=v[h], minlength=len(X_.uk)); n = np.bincount(X_.kidx[h], minlength=len(X_.uk))
        m = {(int(k[0]), int(k[1])): s[i] / n[i] for i, k in enumerate(X_.uk) if n[i] >= 60}
        keys = [k for k in m if trips.get(k, 0) > 0]
        if len(keys) < 40 or np.std([m[k] for k in keys]) == 0: continue
        x = twoway(m, keys); y = twoway({k: lcpt(f, k) for k in keys}, keys)
        r, p = stats.spearmanr([x[k] for k in keys], [y[k] for k in keys]); out.append((f, X["key"], float(r), float(p), len(keys)))
    return out

if __name__ == "__main__":
    OFF = sys.argv[1]; fishes = sys.argv[2:] or list(FISH)
    allw = []
    for f in fishes:
        p = os.path.join(OFF, f"odump_{f}.json")
        if not os.path.exists(p): print(f, "no dump"); continue
        D[f] = Dump(p)
        r = {name: fc(f, pr) for name, pr in (("Q0 page", q0), ("Q2 season weight", q2), ("Q4 + greedy", q4))}
        fin2, fin4 = q2(f, range(2014, 2026)), q4(f, range(2014, 2026))
        print(f"{f:10} " + "  ".join(f"{k}: FC {v['pooled']:+.3f} W {v['W']:+.3f}" for k, v in r.items())
              + f"   n {r['Q0 page']['n']}   all-year picks: Q2 x{fin2['w']['mon']}, Q4 {fin4['w']}", flush=True)
        allw += factor_w(f)
    if allw:
        ps = np.array([a[3] for a in allw]); o = np.argsort(ps); q = np.empty(len(ps)); prev = 1.0
        for i, j in enumerate(o[::-1]): prev = min(prev, ps[j] * len(ps) / (len(ps) - i)); q[j] = prev
        print("\nExploratory: each factor's own W (two-way), Benjamini-Hochberg q over", len(ps), "tests; q < .1 marked")
        for a, qq in sorted(zip(allw, q), key=lambda z: z[1]):
            print(f"  {a[0]:10} {a[1]:10} rho {a[2]:+.3f}  p {a[3]:.4f}  q {qq:.3f}  n {a[4]}" + ("  <--" if qq < .1 else ""))
