"""Offshore tests O1-O3 (research/experiments-2026-12.md, 'Offshore')."""
import csv, math, os
from collections import defaultdict
import numpy as np
from scipy import stats

CREEL = os.environ.get("FS_CREEL", "/home/claude/creel"); HIST = os.environ.get("FS_HIST", "/home/claude/history")
FISH = {"yft": ["Yellowfin Tuna"], "mahi": ["Dolphin"], "blackfin": ["Blackfin Tuna"], "wahoo": ["Wahoo"], "cobia": ["Cobia"],
        "kingmack": ["King Mackerel"], "tripletail": ["Tripletail"], "swordfish": ["Swordfish"], "mangrove": ["Grey Snapper"]}
# researched SEASON curves (main-branch map.html) and the LA Creel curves the page uses now
SEASON = {"yft": [.6, .6, .7, .8, .9, 1, 1, .9, .8, .8, .8, .7], "mahi": [.08, .08, .25, .6, .95, 1, 1, .9, .75, .5, .2, .08],
          "wahoo": [.8, .7, .6, .6, .6, .5, .5, .5, .6, .8, 1, .9], "kingmack": [.1, .1, .2, .5, .8, 1, 1, 1, .9, .6, .3, .1],
          "cobia": [.05, .05, .4, 1, 1, .8, .7, .6, .5, .4, .1, .05], "tripletail": [0, 0, .1, .4, .8, 1, 1, 1, .9, .5, .1, 0],
          "mangrove": [.3, .3, .4, .6, .8, 1, 1, 1, .9, .7, .5, .3], "blackfin": [.8, .8, .8, .8, .7, .6, .6, .6, .7, .8, .9, .9],
          "swordfish": [.9, .9, .9, .95, 1, 1, 1, 1, 1, 1, .95, .9]}
num = lambda s: float(s.replace(",", "")) if s.strip() else 0.0
trips = defaultdict(float); fish = defaultdict(float)
for r in csv.DictReader(open(f"{CREEL}/EFFORT.csv")):
    if r["Basin Name"] == "Offshore": trips[(int(r["Year"]), int(r["Month"]))] += num(r["Effort (Angler trips)"])
for r in csv.DictReader(open(f"{CREEL}/LANDINGS.csv")):
    if r["Basin Name"] != "Offshore": continue
    for k, n in FISH.items():
        if r["Species Common Name"].strip() in n: fish[(k, int(r["Year"]), int(r["Month"]))] += num(r["Landings (# of fish)"])
YM = [(y, m) for y in range(2014, 2026) for m in range(1, 13)]
def lcpt(f, k): return math.log(fish.get((f,) + k, 0) / trips[k] + 1e-5)

def twoway(d, keys):
    x = {k: d[k] for k in keys}
    for _ in range(20):
        for g in (0, 1):
            acc = defaultdict(list)
            for k in keys: acc[k[g]].append(x[k])
            mu = {a: np.mean(v) for a, v in acc.items()}
            for k in keys: x[k] -= mu[k[g]]
    return x

def bh(ps):
    ps = np.asarray(ps); o = np.argsort(ps); q = np.empty(len(ps)); prev = 1.0
    for i, j in enumerate(o[::-1]):
        prev = min(prev, ps[j] * len(ps) / (len(ps) - i)); q[j] = prev
    return q

# ---------------------------------------------------------------- O1 river
stage = defaultdict(list)
for r in csv.DictReader(open(f"{HIST}/usgs.csv")):
    if r["site"] == "USGS-07374000" and r["param"] == "00065" and r["value"] not in ("", "None"):
        stage[(int(r["date"][:4]), int(r["date"][5:7]))].append(float(r["value"]))
S = {k: np.mean(v) for k, v in stage.items() if len(v) >= 20}
mn = {m: np.mean([S[(y, m)] for y in range(2014, 2026) if (y, m) in S]) for m in range(1, 13)}
SA = {k: v - mn[k[1]] for k, v in S.items()}
print("O1 river: Baton Rouge stage anomaly vs log harvest per trip (month and year means removed)")
print("   months with stage:", len(SA))
rows = []
for f in FISH:
    for label, yrs in (("2014-2018 (holdout)", range(2014, 2019)), ("2019-2025 (fit years)", range(2019, 2026))):
        keys = [k for k in YM if k[0] in yrs and k in SA and trips.get(k, 0) > 0]
        y = twoway({k: lcpt(f, k) for k in keys}, keys)
        r, p = stats.spearmanr([SA[k] for k in keys], [y[k] for k in keys]); rows.append((f, label, r, p, len(keys)))
for f, label, r, p, n in rows:
    want = {"yft": -1, "mahi": 1}.get(f)
    tag = ""
    if want and "holdout" in label:
        p1 = p / 2 if np.sign(r) == want else 1 - p / 2
        tag = f"   predicted {'-' if want < 0 else '+'}: one-sided p {p1:.3f} -> {'HOLDS' if p1 < .05 else 'not confirmed'}"
    print(f"   {f:10} {label:22} rho {r:+.3f} (two-sided p {p:.3f}, n {n}){tag}")

# ---------------------------------------------------------------- O2 month curves
def fit_curve(f, years):
    v = []
    for m in range(1, 13):
        E = sum(trips.get((y, m), 0) for y in years); L = sum(fish.get((f, y, m), 0) for y in years); v.append(L / E if E else 0)
    mx = max(v) or 1; v = [x / mx for x in v]; n = sum(fish.get((f, y, m), 0) for y in years for m in range(1, 13)) / len(years)
    w = (.15, .7, .15) if n > 50000 else (.25, .5, .25) if n > 5000 else (.3, .4, .3)
    sm = [w[0] * v[(i - 1) % 12] + w[1] * v[i] + w[2] * v[(i + 1) % 12] for i in range(12)]; mx = max(sm) or 1
    return [max(x / mx, .03) for x in sm]
print("\nO2 month curves, held out one year at a time (2017-2025), pooled rho of curve vs log harvest per trip")
for f in FISH:
    a, b, c = [], [], []
    for y in range(2017, 2026):
        cur = fit_curve(f, range(2014, y))
        for m in range(1, 13):
            if trips.get((y, m), 0) <= 0: continue
            a.append(cur[m - 1]); b.append(SEASON[f][m - 1]); c.append(lcpt(f, (y, m)))
    ra, rb = stats.spearmanr(a, c)[0], stats.spearmanr(b, c)[0]
    tot = sum(fish.get((f, y, m), 0) for y in range(2014, 2026) for m in range(1, 13)) / 12
    print(f"   {f:10} LA Creel curve {ra:+.3f}   researched curve {rb:+.3f}   difference {ra - rb:+.3f}   (about {tot:,.0f} fish a year)")

# ---------------------------------------------------------------- O3 sea state
calm = defaultdict(list)
for r in csv.DictReader(open(f"{HIST}/weather.csv")):
    if r["spot"] in ("cameron", "timbalier", "barat", "borgne") and r["wind"] not in ("", "None"):
        calm[(int(r["date"][:4]), int(r["date"][5:7]))].append(float(r["wind"]) <= 15)
C = {k: np.mean(v) for k, v in calm.items()}
print("\nO3 sea state (exploratory): share of calm days (coastal daily mean wind <= 15 mph) vs two-way residual harvest")
res = []
for f in FISH:
    keys = [k for k in YM if k in C and trips.get(k, 0) > 0]
    x = twoway(C, keys); y = twoway({k: lcpt(f, k) for k in keys}, keys)
    r, p = stats.spearmanr([x[k] for k in keys], [y[k] for k in keys]); res.append((f, r, p, len(keys)))
for (f, r, p, n), q in zip(res, bh([t[2] for t in res])):
    print(f"   {f:10} rho {r:+.3f}  p {p:.3f}  q {q:.3f}  n {n}")
