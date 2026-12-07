"""Fast, exact re-scorer for the full-score test (see dump.js), plus LA Creel metrics.

score(fish, cfg) -> {(basin, year, month): mean daily score} for basin-months with >= 30 scored days.
cfg keys (all optional):
  w        {factor_k: multiplier}            weight multipliers (0 drops the factor)
  trap     {factor_k: [a, b, c, d]}          replace a numeric factor's curve with a trapezoid of its raw value
  mon      [12 values]                       month curve (subscore = mon[month-1])
  lacb     {basin: value}                    basin curve (subscore = .7 + .3 * lacb[basin])
  closed_from  year                          flounder closure applies only from this year (default: every year)
  extra    [(key, weight, array_of_subscores_or_nan)]   added factors, one value per spot-day
  mult     array                             per spot-day multiplier on the total (default 1)
"""
import csv, json, math
from collections import defaultdict
import numpy as np

import os
H = os.environ.get("FS_COND", "/home/claude/history/cond.json")      # scripts/fullscore_build.py output
CREEL = os.environ.get("FS_CREEL", "/home/claude/creel")             # LA Creel EFFORT.csv and LANDINGS.csv
WORK = os.environ.get("FS_WORK", "/home/claude/work")                # where dump.js wrote dump_<fish>.json
BASINS = "CVTBP"
PREFIX = "dump_"
FLOOR = None   # override of the month-curve floor (F6)
FISHES = ["trout", "redfish", "flounder", "drum", "sheepshead", "whitetrout"]

# ---------------------------------------------------------------- LA Creel (same reading as fullscore_tune.py)
NAMES = {"trout": ["Spotted Seatrout"], "redfish": ["Red Drum"], "flounder": ["Southern Flounder"], "drum": ["Black Drum"],
         "sheepshead": ["Sheepshead"], "whitetrout": ["Sand Seatrout", "Silver Seatrout"]}
BASIN = {"Calcasieu": "C", "Vermilion/Teche": "V", "Terrebonne/Timbalier": "T", "Barataria": "B", "Pontchartrain": "P"}
RES = {"trout", "redfish", "sheepshead", "drum", "flounder"}
_num = lambda s: float(s.replace(",", "")) if s.strip() else 0.0
trips = defaultdict(float); fish = defaultdict(float)
for r in csv.DictReader(open(f"{CREEL}/EFFORT.csv")):
    b = BASIN.get(r["Basin Name"])
    if b: trips[(b, int(r["Year"]), int(r["Month"]))] += _num(r["Effort (Angler trips)"])
for r in csv.DictReader(open(f"{CREEL}/LANDINGS.csv")):
    b = BASIN.get(r["Basin Name"])
    for k, n in NAMES.items():
        if b and r["Species Common Name"].strip() in n: fish[(k, b, int(r["Year"]), int(r["Month"]))] += _num(r["Landings (# of fish)"])

def cpt(f, k):
    return fish.get((f,) + k, 0) / trips[k]

def fit_month(f, years):
    tot = {b: sum(fish.get((f, b, y, m), 0) for y in years for m in range(1, 13)) for b in BASINS}; T = sum(tot.values())
    sh = {b: tot[b] / T for b in BASINS}
    v = []
    for m in range(1, 13):
        Em = sum(trips.get((b, y, m), 0) * sh[b] for y in years for b in BASINS); Lm = sum(fish.get((f, b, y, m), 0) for y in years for b in BASINS)
        v.append(Lm / Em if Em else 0)
    mx = max(v); v = [x / mx for x in v]; n = T / len(years)
    w = (.15, .7, .15) if n > 50000 else (.25, .5, .25) if n > 5000 else (.3, .4, .3)
    sm = [w[0] * v[(i - 1) % 12] + w[1] * v[i] + w[2] * v[(i + 1) % 12] for i in range(12)]
    fl = FLOOR if FLOOR is not None else .25 if f in RES else .03; mx = max(sm)
    return [round(max(x / mx, fl), 3) for x in sm]

def fit_month_basin(f, b, years):
    """fit_month's method for one basin alone"""
    v = []
    for m in range(1, 13):
        E = sum(trips.get((b, y, m), 0) for y in years); L = sum(fish.get((f, b, y, m), 0) for y in years)
        v.append(L / E if E else 0)
    mx = max(v) or 1; v = [x / mx for x in v]; n = sum(fish.get((f, b, y, m), 0) for y in years for m in range(1, 13)) / len(years)
    w = (.15, .7, .15) if n > 50000 else (.25, .5, .25) if n > 5000 else (.3, .4, .3)
    sm = [w[0] * v[(i - 1) % 12] + w[1] * v[i] + w[2] * v[(i + 1) % 12] for i in range(12)]
    fl = FLOOR if FLOOR is not None else .25 if f in RES else .03; mx = max(sm) or 1
    return [round(max(x / mx, fl), 3) for x in sm]

def month_curves(f, years, lam):
    """per-basin month curves shrunk toward the statewide one"""
    st_ = fit_month(f, years); fl = FLOOR if FLOOR is not None else .25 if f in RES else .03; out = {}
    for b in BASINS:
        own = fit_month_basin(f, b, years)
        bl = [(1 - lam) * a + lam * o for a, o in zip(st_, own)]; mx = max(bl)
        out[b] = [round(max(x / mx, fl), 3) for x in bl]
    return out

def fit_basin(f, years):
    c = {b: sum(fish.get((f, b, y, m), 0) for y in years for m in range(1, 13)) / max(1, sum(trips.get((b, y, m), 0) for y in years for m in range(1, 13))) for b in BASINS}
    mx = max(c.values()); return {b: round(v / mx, 3) for b, v in c.items()}

# ---------------------------------------------------------------- statistics
def rank(v):
    v = np.asarray(v, float); o = np.argsort(v, kind="mergesort"); r = np.empty(len(v)); i = 0
    while i < len(o):
        j = i
        while j + 1 < len(o) and v[o[j + 1]] == v[o[i]]: j += 1
        r[o[i:j + 1]] = (i + j) / 2; i = j + 1
    return r
def pearson(a, b):
    a = np.asarray(a, float); b = np.asarray(b, float)
    a = a - a.mean(); b = b - b.mean(); d = math.sqrt((a * a).sum() * (b * b).sum())
    return float((a * b).sum() / d) if d else 0.0
sp = lambda a, b: pearson(rank(a), rank(b))

def metrics(f, sc, years, min_trips=500):
    """pooled rho; mean within-basin seasonal rho; basins rho; anomaly rho within basin x calendar month (bm);
    and anomaly rho with basin x month and basin x year both removed (bmby, two-way, on log catch per trip)."""
    keys = [k for k in sc if k[1] in years and trips.get(k, 0) >= min_trips]
    cp = {k: cpt(f, k) for k in keys}
    pooled = sp([sc[k] for k in keys], [cp[k] for k in keys])
    ws = [sp([sc[k] for k in keys if k[0] == b], [cp[k] for k in keys if k[0] == b]) for b in BASINS if sum(k[0] == b for k in keys) >= 24]
    bs = [b for b in BASINS if any(k[0] == b for k in keys)]
    basins = sp([np.mean([sc[k] for k in keys if k[0] == b]) for b in bs], [np.mean([cp[k] for k in keys if k[0] == b]) for b in bs]) if len(bs) > 2 else float("nan")
    g = defaultdict(list)
    for k in keys: g[(k[0], k[2])].append(k)
    xa, ya = [], []
    for ks in g.values():
        if len(ks) < 4: continue
        mx, my = np.mean([sc[k] for k in ks]), np.mean([math.log(cp[k] + 1e-4) for k in ks])
        for k in ks: xa.append(sc[k] - mx); ya.append(math.log(cp[k] + 1e-4) - my)
    anom = sp(xa, ya) if len(xa) > 10 else float("nan")
    # two-way: iterate basin x month and basin x year means out (a few sweeps converge)
    kk = [k for ks in g.values() if len(ks) >= 4 for k in ks]
    if len(kk) > 20:
        x = {k: sc[k] for k in kk}; y = {k: math.log(cp[k] + 1e-4) for k in kk}
        for _ in range(8):
            for grp in ((0, 2), (0, 1)):
                for d in (x, y):
                    acc = defaultdict(list)
                    for k in kk: acc[(k[grp[0]], k[grp[1]])].append(d[k])
                    mu = {g2: np.mean(v) for g2, v in acc.items()}
                    for k in kk: d[k] -= mu[(k[grp[0]], k[grp[1]])]
        anom2 = sp([x[k] for k in kk], [y[k] for k in kk])
    else:
        anom2 = float("nan")
    return dict(pooled=round(pooled, 3), seasons=round(float(np.mean(ws)), 3) if ws else float("nan"), basins=round(basins, 3),
                anomaly=round(anom, 3), anom2=round(anom2, 3), n=len(keys))

# ---------------------------------------------------------------- the dump
COND = json.load(open(H))
RAWK = ["temp", "sal", "wind", "rain", "trange", "cold", "dtemp", "riv"]

class Dump:
    def __init__(self, f):
        d = json.load(open(f"{WORK}/{PREFIX}{f}.json"))
        self.f = f
        self.factors = d["factors"]
        rows = d["days"]
        self.n = len(rows)
        self.spot = np.array([r[0] for r in rows]); self.di = np.array([r[1] for r in rows])
        self.basin = np.array([r[2] for r in rows]); self.year = np.array([r[3] for r in rows]); self.month = np.array([r[4] for r in rows])
        self.gsal = np.array([r[5] for r in rows], bool); self.closed = np.array([r[6] for r in rows], bool)
        self.total = np.array([np.nan if r[7] is None else r[7] for r in rows], float)
        self.V = {X["key"]: np.array([r[8].get(X["key"], np.nan) for r in rows], float) for X in self.factors}
        self.raw = {k: np.array([np.nan if (v := COND[s]["c"][i].get(k)) is None or isinstance(v, (str, dict)) else v
                                 for s, i in zip(self.spot, self.di)], float) for k in RAWK}
        # basin-month index for fast grouping
        keys = list(zip(self.basin, self.year, self.month))
        self.ukeys = sorted(set(keys))
        pos = {k: i for i, k in enumerate(self.ukeys)}
        self.kidx = np.array([pos[k] for k in keys])
        self.bidx = np.array([BASINS.index(b) for b in self.basin])

DUMPS = {}
def dump(f):
    if f not in DUMPS: DUMPS[f] = Dump(f)
    return DUMPS[f]

def trap(v, b):
    a, bb, c, d = b
    out = np.where((v <= a) | (v >= d), 0.0, np.where(v < bb, (v - a) / (bb - a), np.where(v <= c, 1.0, (d - v) / (d - c))))
    return out

def daily(f, cfg=None):
    """Per spot-day totals (nan when gated), exactly as scoreC rounds them."""
    cfg = cfg or {}; D = dump(f)
    W = cfg.get("w", {}); TR = cfg.get("trap", {})
    sw = np.zeros(D.n); lg = np.zeros(D.n); lv = np.ones(D.n)
    for X in D.factors:
        k, key = X["k"], X["key"]
        v = D.V[key].copy()
        if k in TR and k in D.raw:
            have = ~np.isnan(v); v[have] = trap(D.raw[k][have], TR[k])
        if k == "mon" and cfg.get("monb") is not None:
            have = ~np.isnan(v); M = np.array([cfg["monb"][b] for b in BASINS]); v[have] = M[D.bidx[have], D.month[have] - 1]
        elif k == "mon" and cfg.get("mon") is not None:
            have = ~np.isnan(v); v[have] = np.array(cfg["mon"])[D.month[have] - 1]
        if k == "lacb" and cfg.get("lacb") is not None:
            have = ~np.isnan(v); lb = np.array([cfg["lacb"][b] for b in BASINS]); v[have] = .7 + .3 * lb[D.bidx[have]]
        w = X["w"] * W.get(k, 1.0)
        have = ~np.isnan(v)
        if w > 0:
            sw[have] += w; lg[have] += w * np.log(np.maximum(v[have], .02))
        if k in ("temp", "doxy", "storm") or k in cfg.get("limits", ()):
            lv[have] = np.minimum(lv[have], v[have])
    for key, w, v in cfg.get("extra", []):
        have = ~np.isnan(v)
        sw[have] += w; lg[have] += w * np.log(np.maximum(v[have], .02))
    mult = np.where(lv >= .5, 1.0, .15 + .85 * lv / .5)
    with np.errstate(invalid="ignore", divide="ignore"):
        tot = np.floor(100 * np.exp(lg / sw) * mult * cfg.get("mult", 1.0) + 0.5)
    gate = D.gsal | (sw == 0)
    cf = cfg.get("closed_from")
    gate |= D.closed & (D.year >= (cf if cf is not None else 0))
    tot[gate] = np.nan
    return tot

def score(f, cfg=None):
    D = dump(f); tot = daily(f, cfg)
    ok = ~np.isnan(tot)
    s = np.bincount(D.kidx[ok], weights=tot[ok], minlength=len(D.ukeys)); n = np.bincount(D.kidx[ok], minlength=len(D.ukeys))
    return {(k[0], int(k[1]), int(k[2])): s[i] / n[i] for i, k in enumerate(D.ukeys) if n[i] >= 30}
