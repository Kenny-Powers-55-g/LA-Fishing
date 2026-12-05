"""usage: python3 scripts/lacreel_validate.py   (run in a folder holding LANDINGS.csv and EFFORT.csv, joined
LA Creel exports for 2014-2025, as for lacreel_months.py; writes validation_results.json there)

Hold-out tests of OceanCast's LA Creel month and basin factors.

Uses the same method as scripts/lacreel_months.py (catch per trip, basin-share-weighted effort,
neighbour smoothing, floor) but fits on some years and scores years it never saw.

Tests
  1. Month weights, leave-one-year-out (LOYO): fit on 11 years, compare with the held-out year's
     monthly catch per trip (Spearman rank correlation over 12 months).
     Baseline: the previous year's profile alone (what you'd get with one year of data).
  2. Month weights, split: fit 2014-2019, test on each year 2020-2025.
  3. Basin weights, LOYO: fit basin catch per trip on 11 years, compare with the held-out year
     (Spearman over 5 basins, and whether the predicted best basin was the best).
  4. Flounder fall months before and after the Oct 15-Nov 30 closure (from 2022).
"""
import csv, collections, statistics as st, json, sys

num = lambda s: float(s.replace(",", "")) if s.strip() else 0.0
MAP = {"trout": ["Spotted Seatrout"], "whitetrout": ["Sand Seatrout", "Silver Seatrout"], "redfish": ["Red Drum"],
       "sheepshead": ["Sheepshead"], "drum": ["Black Drum"], "flounder": ["Southern Flounder"], "mangrove": ["Grey Snapper"],
       "bass": ["Largemouth Bass"], "catfish": ["Blue Catfish", "Channel Catfish", "Flathead Catfish"],
       "gar": ["Alligator Gar", "Spotted Gar"], "mahi": ["Dolphin"], "yft": ["Yellowfin Tuna"], "blackfin": ["Blackfin Tuna"],
       "cobia": ["Cobia"], "tripletail": ["Tripletail"], "wahoo": ["Wahoo"], "swordfish": ["Swordfish"],
       "spanish": ["Spanish Mackerel"], "pompano": ["Florida Pompano"]}
NAME = {"trout": "Speckled trout", "whitetrout": "Sand (white) trout", "redfish": "Redfish", "sheepshead": "Sheepshead",
        "drum": "Black drum", "flounder": "Flounder", "mangrove": "Mangrove snapper", "bass": "Bass (tidal)",
        "catfish": "Catfish (tidal)", "gar": "Gar", "mahi": "Mahi", "yft": "Yellowfin", "blackfin": "Blackfin",
        "cobia": "Cobia", "tripletail": "Tripletail", "wahoo": "Wahoo", "swordfish": "Swordfish",
        "spanish": "Spanish mackerel", "pompano": "Pompano"}
MONTH_SP = ["trout", "whitetrout", "redfish", "sheepshead", "drum", "flounder", "mangrove", "bass", "catfish", "gar",
            "mahi", "yft", "blackfin", "cobia", "tripletail", "wahoo", "swordfish"]
AREA_SP = ["trout", "whitetrout", "redfish", "sheepshead", "drum", "flounder", "mangrove", "spanish", "pompano", "cobia",
           "tripletail", "bass", "catfish"]
RES = {"trout", "redfish", "sheepshead", "drum", "flounder", "bass", "catfish", "yft", "blackfin"}
COAST = ["Calcasieu", "Vermilion/Teche", "Terrebonne/Timbalier", "Barataria", "Pontchartrain"]

E = collections.defaultdict(float)   # (year, basin, month) -> trips
L = collections.defaultdict(float)   # (year, sp, basin, month) -> fish
for r in csv.DictReader(open("EFFORT.csv")):
    E[(int(r["Year"]), r["Basin Name"], int(r["Month"]))] += num(r["Effort (Angler trips)"])
for r in csv.DictReader(open("LANDINGS.csv")):
    n = r["Species Common Name"].strip()
    for k, names in MAP.items():
        if n in names:
            L[(int(r["Year"]), k, r["Basin Name"], int(r["Month"]))] += num(r["Landings (# of fish)"])
YEARS = sorted({y for y, _, _ in E})
BASINS = sorted({b for _, b, _ in E})


def rank(v):
    o = sorted(range(len(v)), key=lambda i: v[i]); r = [0.0] * len(v); i = 0
    while i < len(o):
        j = i
        while j + 1 < len(o) and v[o[j + 1]] == v[o[i]]: j += 1
        for t in range(i, j + 1): r[o[t]] = (i + j) / 2
        i = j + 1
    return r


def spearman(a, b):
    if len(set(a)) < 2 or len(set(b)) < 2: return None
    ra, rb = rank(a), rank(b); ma, mb = st.mean(ra), st.mean(rb)
    num_ = sum((x - ma) * (y - mb) for x, y in zip(ra, rb))
    den = (sum((x - ma) ** 2 for x in ra) * sum((y - mb) ** 2 for y in rb)) ** .5
    return num_ / den if den else None


def shares(k, years):
    tot = {b: sum(L[(y, k, b, m)] for y in years for m in range(1, 13)) for b in BASINS}
    T = sum(tot.values())
    return {b: tot[b] / T for b in BASINS} if T else None, T / len(years)


def raw_profile(k, years, sh):
    """Monthly catch per trip, effort weighted by basin share sh (as in lacreel_months.py)."""
    out = []
    for m in range(1, 13):
        Em = sum(E[(y, b, m)] * sh[b] for y in years for b in BASINS)
        Lm = sum(L[(y, k, b, m)] for y in years for b in BASINS)
        out.append(Lm / Em if Em > 0 else 0.0)
    return out


def fit_month(k, years):
    sh, n = shares(k, years)
    if not sh: return None
    v = raw_profile(k, years, sh); mx = max(v)
    if mx <= 0: return None
    v = [x / mx for x in v]
    w = (.15, .7, .15) if n > 50000 else (.25, .5, .25) if n > 5000 else (.3, .4, .3)
    sm = [w[0] * v[(i - 1) % 12] + w[1] * v[i] + w[2] * v[(i + 1) % 12] for i in range(12)]
    fl = .25 if k in RES else .03; mx = max(sm)
    return [max(x / mx, fl) for x in sm]


def basin_cpue(k, years):
    out = {}
    for b in COAST:
        e = sum(E[(y, b, m)] for y in years for m in range(1, 13))
        l = sum(L[(y, k, b, m)] for y in years for m in range(1, 13))
        out[b] = l / e if e else 0.0
    return out


R = {"month_loyo": {}, "month_split": {}, "area_loyo": {}, "flounder": {}}

# ---- 1 & 2: month weights
for k in MONTH_SP:
    loyo, base, top3 = [], [], []
    for y in YEARS:
        train = [t for t in YEARS if t != y]
        pred = fit_month(k, train)
        sh, _ = shares(k, train)
        obs = raw_profile(k, [y], sh)
        if pred is None or max(obs) <= 0: continue
        rho = spearman(pred, obs)
        if rho is not None: loyo.append(rho)
        # persistence baseline: last year's own profile
        if y - 1 in YEARS:
            prev = raw_profile(k, [y - 1], sh)
            rb = spearman(prev, obs)
            if rb is not None: base.append(rb)
        pt = set(sorted(range(12), key=lambda i: -pred[i])[:3]); ot = set(sorted(range(12), key=lambda i: -obs[i])[:3])
        top3.append(len(pt & ot) / 3)
    train = [y for y in YEARS if y <= 2019]; test = [y for y in YEARS if y >= 2020]
    pred = fit_month(k, train); sh, _ = shares(k, train); split = []
    for y in test:
        obs = raw_profile(k, [y], sh)
        if pred and max(obs) > 0:
            r_ = spearman(pred, obs)
            if r_ is not None: split.append(r_)
    pooled = spearman(pred, raw_profile(k, test, sh)) if pred else None
    _, n = shares(k, YEARS)
    R["month_loyo"][k] = dict(n_per_yr=round(n), median=st.median(loyo), q25=st.quantiles(loyo, n=4)[0],
                              share_gt05=sum(r > .5 for r in loyo) / len(loyo), years=len(loyo),
                              baseline_median=st.median(base) if base else None, top3=st.mean(top3))
    R["month_split"][k] = dict(median=st.median(split) if split else None, pooled=pooled)

# ---- 3: basin weights
for k in AREA_SP:
    rhos, hits, yrs = [], 0, 0
    for y in YEARS:
        train = [t for t in YEARS if t != y]
        p = basin_cpue(k, train); o = basin_cpue(k, [y])
        if max(o.values()) <= 0: continue
        rho = spearman([p[b] for b in COAST], [o[b] for b in COAST])
        if rho is not None: rhos.append(rho)
        hits += max(p, key=p.get) == max(o, key=o.get); yrs += 1
    full = basin_cpue(k, YEARS); best = max(full, key=full.get)
    R["area_loyo"][k] = dict(median=st.median(rhos), best=best, best_hit=hits / yrs, years=yrs)

# ---- 4: flounder fall months before/after closure
sh, _ = shares("flounder", YEARS)
for lab, ys in [("2014-2021 (before closure)", [y for y in YEARS if y <= 2021]), ("2022-2025 (closure in force)", [y for y in YEARS if y >= 2022])]:
    v = raw_profile("flounder", ys, sh); mx = max(v)
    R["flounder"][lab] = [round(x / mx, 2) for x in v]

json.dump(R, open("validation_results.json", "w"), indent=1)

# ---- print
print("MONTH WEIGHTS, leave-one-year-out (Spearman, 12 months)")
print(f"{'fish':20}{'fish/yr':>9}{'median':>8}{'q25':>7}{'yrs>0.5':>9}{'top3':>7}{'1-yr base':>10}{'split20-25':>11}")
for k, v in sorted(R["month_loyo"].items(), key=lambda kv: -kv[1]["median"]):
    s = R["month_split"][k]
    print(f"{NAME[k]:20}{v['n_per_yr']:>9,}{v['median']:>8.2f}{v['q25']:>7.2f}{v['share_gt05']:>9.0%}{v['top3']:>7.0%}"
          f"{(v['baseline_median'] or 0):>10.2f}{(s['median'] or 0):>11.2f}")
print("\nBASIN WEIGHTS, leave-one-year-out (Spearman over 5 basins; best basin hit rate)")
for k, v in sorted(R["area_loyo"].items(), key=lambda kv: -kv[1]["median"]):
    print(f"{NAME[k]:20} median {v['median']:5.2f}   best={v['best']:22} hit {v['best_hit']:.0%} of {v['years']} yrs")
print("\nFLOUNDER catch per trip by month (share of max)")
for lab, v in R["flounder"].items(): print(f"{lab:30}", v)
