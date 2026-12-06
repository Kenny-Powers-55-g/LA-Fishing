"""Do conditions that are unusual for the basin and time of year go with unusual catch?

usage: FE=bm|bmy|bmby [NPERM=4000] python3 scripts/fullscore_anom.py DIAG.json LANDINGS.csv EFFORT.csv
       (FE sets which means are removed: basin x calendar month only; also statewide year; also basin x year.
        Writes anomalies_<FE>.json next to DIAG.json.)

For each fish and condition: within each basin x calendar month (12 years), the month's departure from the
12-year average, against the departure of log catch per trip. Spearman rho, p from 4,000 permutations within
basin x calendar month, and the Benjamini-Hochberg false-discovery cut over all fish x conditions.
"""
import json, math, os, random, statistics as st, sys
from collections import defaultdict
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fullscore_analyze import NAMES, load_catch, sp      # same catch data and Spearman as the other full-score scripts

DG, LF, EF = sys.argv[1:4]
G = json.load(open(DG))["agg"]
trips, fish = load_catch(LF, EF)
RAWS = ["temp", "sal", "wind", "rain", "trange", "cold", "dtemp", "muddy", "riv"]

MODE = os.environ.get("FE", "bm")     # bm: basin x calendar month; bmy: + statewide year; bmby: + basin x year

def fe(rows, kind, c):
    """Two-way demeaning: remove basin x calendar-month means and (MODE) year or basin x year means, by iteration."""
    obs = []
    for key, (raw, sub, lc) in rows.items():
        x = (raw if kind == "raw" else sub).get(c)
        if x is not None: obs.append([key, x, lc])
    g1 = lambda k: (k[0], k[2])
    g2 = (lambda k: k[1]) if MODE == "bmy" else (lambda k: (k[0], k[1])) if MODE == "bmby" else None
    cnt = defaultdict(int)
    for k, _, _ in obs: cnt[g1(k)] += 1
    obs = [o for o in obs if cnt[g1(o[0])] >= 5]
    for _ in range(30 if g2 else 1):
        for gf in ([g1, g2] if g2 else [g1]):
            for j in (1, 2):
                acc = defaultdict(list)
                for o in obs: acc[gf(o[0])].append(o[j])
                mu = {k: st.mean(v) for k, v in acc.items()}
                for o in obs: o[j] -= mu[gf(o[0])]
    return [o[1] for o in obs], [o[2] for o in obs], [g1(o[0]) for o in obs]

def perm(a, b, grp, n=int(os.environ.get("NPERM", "4000")), seed=7):
    rnd = random.Random(seed); obs = sp(a, b); idx = defaultdict(list)
    for i, g in enumerate(grp): idx[g].append(i)
    hi = 0
    for _ in range(n):
        bb = list(b)
        for g, ii in idx.items():
            v = [b[i] for i in ii]; rnd.shuffle(v)
            for i, x in zip(ii, v): bb[i] = x
        if abs(sp(a, bb)) >= abs(obs): hi += 1
    return obs, (hi + 1) / (n + 1)

tests = []
for f in NAMES:
    rows = {}
    for k, A in G[f].items():
        b, y, m = k.split("|"); key = (b, int(y), int(m))
        if trips.get(key, 0) < 500: continue
        R = G["trout"].get(k, {})
        rows[key] = ({c: R["raw:" + c][0] for c in RAWS if "raw:" + c in R},
                     {n[2:]: v[0] for n, v in A.items() if n.startswith("f:")},
                     math.log(fish.get((f,) + key, 0.0) / trips[key] + 1e-4))
    for kind in ("raw", "sub"):
        names = RAWS if kind == "raw" else sorted({n for v in rows.values() for n in v[1]} - {"mon", "lacb"})
        for c in names:
            g = defaultdict(list)
            for key, (raw, sub, lc) in rows.items():
                x = (raw if kind == "raw" else sub).get(c)
                if x is not None: g[(key[0], key[2])].append((x, lc))
            xa, ya, grp = fe(rows, kind, c)
            if len(xa) < 100 or len(set(xa)) < 10: continue
            r, p = perm(xa, ya, grp)
            tests.append((f, kind, c, r, p, len(xa)))

# Benjamini-Hochberg over all tests
m = len(tests); order = sorted(range(m), key=lambda i: tests[i][4]); q = [0] * m; prev = 1
for rank_, i in reversed(list(enumerate(order, 1))):
    prev = min(prev, tests[i][4] * m / rank_); q[i] = prev
for f in NAMES:
    print(f"\n=== {f}")
    for i, (ff, kind, c, r, p, n) in enumerate(tests):
        if ff == f: print(f"  {kind:3} {c:8} rho {r:+.3f}  p {p:.4f}  q {q[i]:.3f}  n {n}" + ("  <-- " if q[i] < .1 else ""))
json.dump([dict(fish=t[0], kind=t[1], cond=t[2], rho=round(t[3], 3), p=round(t[4], 4), q=round(q[i], 3), n=t[5]) for i, t in enumerate(tests)],
          open(os.path.join(os.path.dirname(os.path.abspath(DG)), f"anomalies_{MODE}.json"), "w"), indent=1)
