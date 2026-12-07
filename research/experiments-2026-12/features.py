"""Feature tests F1-F3 on top of each fish's adopted procedure, forward-chained (protocol step 2)."""
import json, sys
import numpy as np
import fsfast as F
import cv

ADOPT = {"trout": cv.p2, "redfish": cv.p2, "drum": cv.p2, "flounder": cv.p1, "sheepshead": cv.p1, "whitetrout": cv.p1}
F5_BASE = dict(ADOPT)   # what F5 builds on (step 1 settings)

# ---- temperature normals: spot x day-of-year, training years only, 31-day circular window
_doy = {}
def doy_arrays(f):
    if f not in _doy:
        D = F.dump(f)
        days = np.array([F.COND[s]["days"][i] for s, i in zip(D.spot, D.di)])
        doy = np.array([(np.datetime64(d) - np.datetime64(d[:4] + "-01-01")).astype(int) for d in days])
        _doy[f] = np.minimum(doy, 364)
    return _doy[f]

_norm = {}
def temp_anom(f, years):
    key = (f, min(years), max(years))
    if key in _norm: return _norm[key]
    D = F.dump(f); doy = doy_arrays(f); T = D.raw["temp"]
    an = np.full(D.n, np.nan)
    yrs = np.isin(D.year, list(years))
    for s in np.unique(D.spot):
        ms = D.spot == s
        tr = ms & yrs & ~np.isnan(T)
        if tr.sum() < 200: continue
        sums = np.bincount(doy[tr], weights=T[tr], minlength=365); cnt = np.bincount(doy[tr], minlength=365)
        k = np.ones(31)
        S = np.convolve(np.concatenate([sums[-15:], sums, sums[:15]]), k, "valid")
        N = np.convolve(np.concatenate([cnt[-15:], cnt, cnt[:15]]), k, "valid")
        normal = np.where(N > 0, S / np.maximum(N, 1), np.nan)
        an[ms] = T[ms] - normal[doy[ms]]
    _norm[key] = an
    return an

def with_feature(name):
    def proc(f, yrs):
        cfg = ADOPT[f](f, yrs)
        D = F.dump(f)
        if name == "F1":
            return cv.merge(cfg, w={"wind": 0})
        if name == "F2":
            if f != "trout": return cfg
            s = D.raw["sal"]; v = np.where(np.isnan(s), np.nan, np.minimum(1, np.maximum(.02, (s - 2) / 3)))
            return {**cfg, "extra": [("fresh", 2.0, v)]}
        if name == "F3":
            tw = next((X["w"] for X in D.factors if X["k"] == "temp"), 1.0)
            an = temp_anom(f, yrs)
            have = ~np.isnan(D.V.get("temp", np.full(D.n, np.nan)))
            v = np.where(have & ~np.isnan(an), F.trap(np.nan_to_num(an), [-15, -5, 99, 100]), np.nan)
            c = cv.merge(cfg, w={"temp": 0, "cold": 0, "dtemp": 0})
            return {**c, "extra": [("tanom", tw, v)]}
        raise ValueError(name)
    return proc

if __name__ == "__main__":
    names = sys.argv[1:] or ["F1", "F2", "F3"]
    res = {}
    for f in F.FISHES:
        b, _ = cv.fc(f, ADOPT[f])
        line = f"{f:10} base FC {b['pooled']:+.3f} W {b['anom2']:+.3f}"
        res[f] = {"base": b}
        for n in names:
            if n == "F2" and f != "trout": continue
            m, _ = cv.fc(f, with_feature(n))
            res[f][n] = m
            line += f" | {n} FC {m['pooled']:+.3f} ({m['pooled'] - b['pooled']:+.3f}) W {m['anom2']:+.3f} ({m['anom2'] - b['anom2']:+.3f})"
        print(line, flush=True)
    json.dump(res, open(F.WORK + "/features_results.json", "w"), indent=1, default=float)

def f5(f, yrs):
    """basin-specific month curves, lambda chosen on training years"""
    base_cfg = F5_BASE[f](f, yrs)
    best = (cv.inner(f, F.score(f, base_cfg), yrs), 0.0, base_cfg)
    for lam in (.25, .5, .75, 1.0):
        c = {**base_cfg, "monb": F.month_curves(f, yrs, lam)}
        if F5_BASE[f] is cv.p2:
            c0 = {k: v for k, v in c.items() if k != "w"}
            c, v = cv.choose_alpha(f, c0, yrs)
        else:
            v = cv.inner(f, F.score(f, c), yrs)
        if v > best[0] + .01 and v > best[0]:
            best = (v, lam, c)
    return best[2]
