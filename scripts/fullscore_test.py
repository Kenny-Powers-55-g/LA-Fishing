"""Compare OceanCast scores with LA Creel catch per trip, by basin and month, 2014-2025.

usage: python3 scripts/fullscore_test.py SCORES.json LANDINGS.csv EFFORT.csv OUT.json

Each basin-month gets the mean of its spots' daily scores (noon) and LA Creel catch per angler trip in that basin.
Tests, per fish:
  A  full score vs catch per trip over all basin-months (the month and basin factors were fitted on this
     same survey, so this one is flattered)
  B  environment-only score vs catch per trip (no fitted factors): does the environment alone get the
     seasons and basins right?
  C  anomalies: environment-only score minus its basin x calendar-month average, against log catch per trip
     minus its basin x calendar-month average. Does a better-than-usual month for conditions bring
     better-than-usual catch? This is the test the fitted factors cannot pass on their own.
Spearman rank correlations; p-values from 2,000 permutations within basin x calendar month (C) or plain (A, B).
"""
import csv, json, math, random, statistics as st, sys
from collections import defaultdict

S, LF, EF, OUT = sys.argv[1:5]
SC = json.load(open(S))
NAMES = {"trout": ["Spotted Seatrout"], "redfish": ["Red Drum"], "flounder": ["Southern Flounder"], "drum": ["Black Drum"],
         "sheepshead": ["Sheepshead"], "whitetrout": ["Sand Seatrout", "Silver Seatrout"]}
BASIN = {"Calcasieu": "C", "Vermilion/Teche": "V", "Terrebonne/Timbalier": "T", "Barataria": "B", "Pontchartrain": "P"}
num = lambda s: float(s.replace(",", "")) if s.strip() else 0.0

trips = defaultdict(float); fish = defaultdict(float)
for r in csv.DictReader(open(EF)):
    b = BASIN.get(r["Basin Name"])
    if b: trips[(b, int(r["Year"]), int(r["Month"]))] += num(r["Effort (Angler trips)"])
for r in csv.DictReader(open(LF)):
    b = BASIN.get(r["Basin Name"])
    for k, n in NAMES.items():
        if b and r["Species Common Name"].strip() in n: fish[(k, b, int(r["Year"]), int(r["Month"]))] += num(r["Landings (# of fish)"])

def month_scores(kind, f):
    acc = defaultdict(list)
    for sid, s in SC.items():
        for d, v in zip(s["days"], s[kind][f]):
            if v is not None: acc[(s["basin"], int(d[:4]), int(d[5:7]))].append(v)
    return {k: st.mean(v) for k, v in acc.items() if len(v) >= 30}   # at least ~10 spot-days per spot

def rank(v):
    o = sorted(range(len(v)), key=lambda i: v[i]); r = [0.0] * len(v); i = 0
    while i < len(o):
        j = i
        while j + 1 < len(o) and v[o[j + 1]] == v[o[i]]: j += 1
        for t in range(i, j + 1): r[o[t]] = (i + j) / 2
        i = j + 1
    return r

def pearson(a, b):
    ma, mb = st.mean(a), st.mean(b)
    n = sum((x - ma) * (y - mb) for x, y in zip(a, b)); d = math.sqrt(sum((x - ma) ** 2 for x in a) * sum((y - mb) ** 2 for y in b))
    return n / d if d else 0.0

spear = lambda a, b: pearson(rank(a), rank(b))

def perm_p(a, b, groups=None, n=2000, seed=1):
    rnd = random.Random(seed); obs = spear(a, b); hits = 0
    idx = defaultdict(list)
    for i, g in enumerate(groups or [0] * len(a)): idx[g].append(i)
    for _ in range(n):
        bb = list(b)
        for g, ii in idx.items():
            vals = [b[i] for i in ii]; rnd.shuffle(vals)
            for i, v in zip(ii, vals): bb[i] = v
        if spear(a, bb) >= obs: hits += 1
    return (hits + 1) / (n + 1)

R = {}
for f in NAMES:
    full, env = month_scores("full", f), month_scores("env", f)
    keys = sorted(k for k in full if k in env and trips.get(k, 0) >= 500)
    cpue = {k: fish.get((f,) + k, 0.0) / trips[k] for k in keys}
    if len(keys) < 60: continue
    A = spear([full[k] for k in keys], [cpue[k] for k in keys])
    B = spear([env[k] for k in keys], [cpue[k] for k in keys])
    B_by = {b: round(spear([env[k] for k in keys if k[0] == b], [cpue[k] for k in keys if k[0] == b]), 2)
            for b in "CVTBP" if sum(k[0] == b for k in keys) >= 24}
    # anomalies within basin x calendar month
    g = defaultdict(list)
    for k in keys: g[(k[0], k[2])].append(k)
    ka, ea, ca, grp = [], [], [], []
    for gk, ks in g.items():
        if len(ks) < 4: continue
        le = [math.log(cpue[k] + 1e-4) for k in ks]; me, mc = st.mean(env[k] for k in ks), st.mean(le)
        for k, l in zip(ks, le):
            ka.append(k); ea.append(env[k] - me); ca.append(l - mc); grp.append(gk)
    C = spear(ea, ca)
    R[f] = dict(n=len(keys), A=round(A, 2), B=round(B, 2), B_by_basin=B_by, C=round(C, 2), C_n=len(ka),
                C_p=round(perm_p(ea, ca, grp), 3), A_p=round(perm_p([full[k] for k in keys], [cpue[k] for k in keys], n=500), 3),
                B_p=round(perm_p([env[k] for k in keys], [cpue[k] for k in keys], n=500), 3))
    print(f, R[f], flush=True)
json.dump(R, open(OUT, "w"), indent=1)
