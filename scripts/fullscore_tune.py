"""Honest test of scoring changes: choose on 2014-2019, judge on 2020-2025.

usage: python3 scripts/fullscore_tune.py COND.json LANDINGS.csv EFFORT.csv OUT.json [fish ...]

For each fish: the month and basin curves are refit on 2014-2019 LA Creel data (same method as
lacreel_months.py), so no 2020-2025 catch is used anywhere. Candidate changes, each chosen on 2014-2019 by
pooled Spearman rho of basin-month score against catch per trip:
  1. weight multiplier on the month and basin factors (alpha)
  2. the temperature curve (trapezoid grid)
  3. weight multipliers (0, .5, 1) on each other factor, greedy coordinate search
Then every stage is scored on 2020-2025 (pooled rho, seasons within basins, basins, and anomaly rho within
basin x calendar month). The search itself uses only 2014-2019, but the 2020-2025 scores are printed beside
it, so a choice made from this output is not blind. The review doc's proposal was such a choice (more cautious
than the search's own picks); fullscore_final.py scores it.
"""
import csv, json, math, os, statistics as st, subprocess, sys, tempfile, itertools
from collections import defaultdict

CF, LF, EF, OUT = sys.argv[1:5]; FISHES = sys.argv[5:] or ["trout", "redfish", "flounder", "drum", "sheepshead", "whitetrout"]
TRAIN, TEST = range(2014, 2020), range(2020, 2026)
NAMES = {"trout": ["Spotted Seatrout"], "redfish": ["Red Drum"], "flounder": ["Southern Flounder"], "drum": ["Black Drum"],
         "sheepshead": ["Sheepshead"], "whitetrout": ["Sand Seatrout", "Silver Seatrout"]}
BASIN = {"Calcasieu": "C", "Vermilion/Teche": "V", "Terrebonne/Timbalier": "T", "Barataria": "B", "Pontchartrain": "P"}
RES = {"trout", "redfish", "sheepshead", "drum", "flounder"}
num = lambda s: float(s.replace(",", "")) if s.strip() else 0.0
trips = defaultdict(float); fish = defaultdict(float)
for r in csv.DictReader(open(EF)):
    b = BASIN.get(r["Basin Name"])
    if b: trips[(b, int(r["Year"]), int(r["Month"]))] += num(r["Effort (Angler trips)"])
for r in csv.DictReader(open(LF)):
    b = BASIN.get(r["Basin Name"])
    for k, n in NAMES.items():
        if b and r["Species Common Name"].strip() in n: fish[(k, b, int(r["Year"]), int(r["Month"]))] += num(r["Landings (# of fish)"])

def fit_month(f, years):
    """lacreel_months.py's method on the 5 coastal basins (offshore excluded)"""
    tot = {b: sum(fish.get((f, b, y, m), 0) for y in years for m in range(1, 13)) for b in "CVTBP"}; T = sum(tot.values())
    sh = {b: tot[b] / T for b in "CVTBP"}
    v = []
    for m in range(1, 13):
        Em = sum(trips.get((b, y, m), 0) * sh[b] for y in years for b in "CVTBP"); Lm = sum(fish.get((f, b, y, m), 0) for y in years for b in "CVTBP")
        v.append(Lm / Em if Em else 0)
    mx = max(v); v = [x / mx for x in v]; n = T / len(years)
    w = (.15, .7, .15) if n > 50000 else (.25, .5, .25) if n > 5000 else (.3, .4, .3)
    sm = [w[0] * v[(i - 1) % 12] + w[1] * v[i] + w[2] * v[(i + 1) % 12] for i in range(12)]
    fl = .25 if f in RES else .03; mx = max(sm)
    return [round(max(x / mx, fl), 3) for x in sm]

def fit_basin(f, years):
    c = {b: sum(fish.get((f, b, y, m), 0) for y in years for m in range(1, 13)) / max(1, sum(trips.get((b, y, m), 0) for y in years for m in range(1, 13))) for b in "CVTBP"}
    mx = max(c.values()); return {b: round(v / mx, 3) for b, v in c.items()}

def rank(v):
    o = sorted(range(len(v)), key=lambda i: v[i]); r = [0.0] * len(v); i = 0
    while i < len(o):
        j = i
        while j + 1 < len(o) and v[o[j + 1]] == v[o[i]]: j += 1
        for t in range(i, j + 1): r[o[t]] = (i + j) / 2
        i = j + 1
    return r
def pearson(a, b):
    ma, mb = st.mean(a), st.mean(b); n = sum((x - ma) * (y - mb) for x, y in zip(a, b))
    d = math.sqrt(sum((x - ma) ** 2 for x in a) * sum((y - mb) ** 2 for y in b)); return n / d if d else 0.0
sp = lambda a, b: pearson(rank(a), rank(b))

CACHE = {}
def run(f, cfg):
    key = json.dumps([f, cfg], sort_keys=True)
    if key in CACHE: return CACHE[key]
    with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as t: json.dump(cfg, t); cp = t.name
    out = cp + ".out"
    subprocess.run(["node", os.path.join(os.path.dirname(os.path.abspath(__file__)), "fullscore_exp.js"), CF, f, cp, out], check=True)
    d = {tuple([k.split("|")[0], int(k.split("|")[1]), int(k.split("|")[2])]): v for k, v in json.load(open(out)).items()}
    os.unlink(cp); os.unlink(out); CACHE[key] = d; return d

def metrics(f, sc, years):
    keys = [k for k in sc if k[1] in years and trips.get(k, 0) >= 500]
    cp = {k: fish.get((f,) + k, 0) / trips[k] for k in keys}
    pooled = sp([sc[k] for k in keys], [cp[k] for k in keys])
    ws = [sp([sc[k] for k in keys if k[0] == b], [cp[k] for k in keys if k[0] == b]) for b in "CVTBP" if sum(k[0] == b for k in keys) >= 24]
    bs = [b for b in "CVTBP" if any(k[0] == b for k in keys)]
    basins = sp([st.mean(sc[k] for k in keys if k[0] == b) for b in bs], [st.mean(cp[k] for k in keys if k[0] == b) for b in bs])
    g = defaultdict(list)
    for k in keys: g[(k[0], k[2])].append(k)
    xa, ya = [], []
    for ks in g.values():
        if len(ks) < 4: continue
        mx, my = st.mean(sc[k] for k in ks), st.mean(math.log(cp[k] + 1e-4) for k in ks)
        for k in ks: xa.append(sc[k] - mx); ya.append(math.log(cp[k] + 1e-4) - my)
    return dict(pooled=round(pooled, 3), seasons=round(st.mean(ws), 3), basins=round(basins, 3), anomaly=round(sp(xa, ya), 3), n=len(keys))

def main():
    R = {}
    for f in FISHES:
        base = {"mon": fit_month(f, TRAIN), "lacb": fit_basin(f, TRAIN)}
        obj = lambda cfg: metrics(f, run(f, cfg), TRAIN)["pooled"]
        stages = [("current factors, month/basin curves refit on 2014-2019", dict(base))]
        # 1. temperature curve first (fixes a curve that disagrees with the season), at the current weights
        best_v, cfg, best_t = obj(base), dict(base), None
        for b, c in itertools.product((40, 45, 50, 55, 60, 65), (75, 78, 81, 84, 88, 92)):
            if c - b < 10: continue
            t = [b - 12, b, c, c + 8]
            v = obj({**base, "trap": {"temp": t}})
            if v > best_v + .01: best_t, best_v = t, v
        if best_t: cfg = {**base, "trap": {"temp": best_t}}
        stages.append((f"temperature curve {best_t or 'unchanged'}", json.loads(json.dumps(cfg))))
        # 2. month + basin weight multiplier: every value reported, the best on 2014-2019 kept
        scan = {}
        for a in (1, 1.5, 2, 3, 4, 6, 8, 12):
            c_ = {**cfg, "w": {"mon": a, "lacb": a}}
            scan[a] = (metrics(f, run(f, c_), TRAIN)["pooled"], metrics(f, run(f, c_), TEST)["pooled"])
        best_a = max(scan, key=lambda a: (round(scan[a][0], 2), -a))       # ties go to the smaller multiplier
        cfg = {**cfg, "w": {"mon": best_a, "lacb": best_a}}; best_v = scan[best_a][0]
        stages.append((f"month and basin weights x{best_a}", json.loads(json.dumps(cfg))))
        # 3. greedy weight multipliers on the other factors
        others = ["wind", "trange", "clar", "rain", "riv", "divert", "sal", "dtemp", "cold", "shrimp", "ts", "wl_anom", "tcur", "temp"]
        changed = True; w = dict(cfg["w"])
        while changed:
            changed = False
            for k in others:
                for m in (0, .5, 1):
                    if w.get(k, 1) == m: continue
                    v = obj({**cfg, "w": {**w, k: m}})
                    if v > best_v + .01: best_v, w, changed = v, {**w, k: m}, True
            cfg = {**cfg, "w": w}
        stages.append((f"weights {dict((k, v) for k, v in w.items() if k not in ('mon', 'lacb'))}", json.loads(json.dumps(cfg))))
        R[f] = []
        print(f"\n=== {f}   month curve (2014-19 fit): {base['mon']}")
        print("  month/basin weight scan (train, TEST pooled rho): " + "  ".join(f"x{a}: {v[0]:.2f}/{v[1]:.2f}" for a, v in scan.items()))
        for name, c in stages:
            tr, te = metrics(f, run(f, c), TRAIN), metrics(f, run(f, c), TEST)
            R[f].append(dict(stage=name, cfg=c, train=tr, test=te))
            print(f"  {name}\n      train {tr}\n      TEST  {te}", flush=True)
        R[f + "_scan"] = {str(a): v for a, v in scan.items()}
    json.dump(R, open(OUT, "w"), indent=1)


if __name__ == "__main__":
    main()
