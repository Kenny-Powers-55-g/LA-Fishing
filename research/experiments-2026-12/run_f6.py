import fsfast as F, cv, features as X
X.ADOPT["trout"] = X.f5          # adopted in step 6
X.ADOPT_BASE = dict(X.ADOPT)
ALL = range(2014, 2026)
def adopted_with_floor(f, yrs, fl):
    F.FLOOR = fl
    try: return X.ADOPT_BASE[f](f, yrs)
    finally: F.FLOOR = None
def f6(f, yrs):
    dflt = .25 if f in F.RES else .03
    best_c = adopted_with_floor(f, yrs, None); best_v = cv.inner(f, F.score(f, best_c), yrs); best_fl = dflt
    for fl in sorted({.05, .15, .25} - {dflt}):
        c = adopted_with_floor(f, yrs, fl); v = cv.inner(f, F.score(f, c), yrs)
        if v > best_v + .01: best_c, best_v, best_fl = c, v, fl
    best_c = dict(best_c); best_c["_floor"] = best_fl
    return best_c
for f in F.FISHES:
    b, _ = cv.fc(f, X.ADOPT_BASE[f]); m, ch = cv.fc(f, f6)
    fl = {y: c["_floor"] for y, c in ch.items()}
    gb, gf = X.ADOPT_BASE[f](f, ALL), f6(f, ALL)
    wb, wf = F.metrics(f, F.score(f, gb), ALL)["anom2"], F.metrics(f, F.score(f, gf), ALL)["anom2"]
    print(f"{f:10} base FC {b['pooled']:+.3f} | F6 FC {m['pooled']:+.3f} ({m['pooled'] - b['pooled']:+.3f})  W(A1, all-year curves) {wb:+.3f} -> {wf:+.3f} ({wf - wb:+.3f})  "
          f"fold floors {sorted(set(fl.values()))}  final floor {gf['_floor']}", flush=True)
