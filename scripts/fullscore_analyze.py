"""Leave-one-factor-out diagnostics for the full-score test (reads fullscore_diag.js output).

usage: python3 scripts/fullscore_analyze.py DIAG.json LANDINGS.csv EFFORT.csv

For each fish: how the full score, and the month + basin factors alone, rank basin-months against LA Creel
catch per trip (Spearman rho, overall, within basins = seasons, and across basin means = places); then, for
each factor, the change in rho when that factor is left out, and the factor's own rho with catch.
The catch helpers here (load_catch, sp) are also used by fullscore_anom.py.
"""
import csv, json, math, statistics as st, sys
from collections import defaultdict

NAMES = {"trout": ["Spotted Seatrout"], "redfish": ["Red Drum"], "flounder": ["Southern Flounder"], "drum": ["Black Drum"],
         "sheepshead": ["Sheepshead"], "whitetrout": ["Sand Seatrout", "Silver Seatrout"]}
BASIN = {"Calcasieu": "C", "Vermilion/Teche": "V", "Terrebonne/Timbalier": "T", "Barataria": "B", "Pontchartrain": "P"}
num = lambda s: float(s.replace(",", "")) if s.strip() else 0.0


def load_catch(LF, EF):
    """LA Creel exports -> angler trips by (basin, year, month) and fish landed by (fish, basin, year, month)."""
    trips = defaultdict(float); fish = defaultdict(float)
    for r in csv.DictReader(open(EF)):
        b = BASIN.get(r["Basin Name"])
        if b: trips[(b, int(r["Year"]), int(r["Month"]))] += num(r["Effort (Angler trips)"])
    for r in csv.DictReader(open(LF)):
        b = BASIN.get(r["Basin Name"])
        for k, n in NAMES.items():
            if b and r["Species Common Name"].strip() in n: fish[(k, b, int(r["Year"]), int(r["Month"]))] += num(r["Landings (# of fish)"])
    return trips, fish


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


def sp(a, b):
    """Spearman rank correlation (ties get mean ranks)."""
    return pearson(rank(a), rank(b))


def table(G, trips, fish, f):
    rows = {}
    for k, A in G[f].items():
        b, y, m = k.split("|"); key = (b, int(y), int(m))
        if trips.get(key, 0) < 500 or "full" not in A or A["full"][1] < 30: continue
        rows[key] = (A, fish.get((f,) + key, 0.0) / trips[key])
    return rows


def within(keys, x, y):
    """mean within-basin Spearman (seasons) and Spearman of basin means (places)"""
    r = []
    for b in "CVTBP":
        kk = [k for k in keys if k[0] == b]
        if len(kk) >= 24: r.append(sp([x[k] for k in kk], [y[k] for k in kk]))
    bs = [b for b in "CVTBP" if any(k[0] == b for k in keys)]
    bm = [st.mean(x[k] for k in keys if k[0] == b) for b in bs]; cm = [st.mean(y[k] for k in keys if k[0] == b) for b in bs]
    return (st.mean(r) if r else float("nan")), (sp(bm, cm) if len(bs) >= 3 else float("nan"))


def main(DG, LF, EF):
    G = json.load(open(DG))["agg"]
    trips, fish = load_catch(LF, EF)
    for f in NAMES:
        T = table(G, trips, fish, f); keys = sorted(T); cp = {k: T[k][1] for k in keys}
        full = {k: T[k][0]["full"][0] for k in keys}; mb = {k: T[k][0]["mb"][0] for k in keys if "mb" in T[k][0]}
        base = sp([full[k] for k in keys], [cp[k] for k in keys]); ws, bs = within(keys, full, cp)
        km = [k for k in keys if k in mb]
        mbs = sp([mb[k] for k in km], [cp[k] for k in km]); mws, mbb = within(km, mb, cp)
        print(f"\n=== {f}: basin-months {len(keys)}   full rho {base:.2f} (seasons {ws:.2f}, basins {bs:.2f})   month+basin only {mbs:.2f} (seasons {mws:.2f}, basins {mbb:.2f})")
        facs = sorted({n[5:] for k in keys for n in T[k][0] if n.startswith("drop:")})
        res = []
        for fk in facs:
            kk = [k for k in keys if "drop:" + fk in T[k][0]]
            d = sp([T[k][0]["drop:" + fk][0] for k in kk], [cp[k] for k in kk]) - sp([full[k] for k in kk], [cp[k] for k in kk])
            sub = [k for k in keys if "f:" + fk in T[k][0]]
            agree = sp([T[k][0]["f:" + fk][0] for k in sub], [cp[k] for k in sub]) if len(sub) > 30 else float("nan")
            sw, _ = within(sub, {k: T[k][0]["f:" + fk][0] for k in sub}, cp) if len(sub) > 60 else (float("nan"), 0)
            res.append((d, fk, agree, sw, len(sub)))
        print("  factor        drop it -> change in rho   factor's own rho with catch (all / within-basin seasons)   basin-months")
        for d, fk, a, sw, n in sorted(res, reverse=True):
            print(f"  {fk:12} {d:+.3f}            {a:+.2f} / {sw:+.2f}            {n}")


if __name__ == "__main__":
    main(*sys.argv[1:4])
