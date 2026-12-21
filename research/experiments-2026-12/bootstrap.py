"""How sure are the gains? Year-resampling bootstrap of the forward-chained held-out results
(research/experiments-2026-12.md, 'Confidence intervals on the gains').

Each test year 2017-2025 is scored by settings chosen on the years before it, as in the live-model table. The nine
test years are then drawn with replacement (a year drawn twice counts twice, as its own block) and the pooled rho
(FC) and the two-way weather rho (W) are recomputed for the live settings and for v1 on the same draw. A whole year
is the unit because months within a year share weather, river and fishing pressure.

    cd research/experiments-2026-12 && FS_WORK=<dumps> OFFDIR=<offshore dumps> PYTHONPATH=. python3 bootstrap.py
    (BOOT_B sets the number of resamples, default 4000)
"""
import os, sys, math
from collections import defaultdict
import numpy as np
from scipy.stats import rankdata
import fsfast as F, cv, features as X

B = int(os.environ.get("BOOT_B", 4000))
TESTS = list(cv.TESTS)
rng = np.random.default_rng(20261207)
DRAWS = rng.integers(0, len(TESTS), size=(B, len(TESTS)))   # the same year draws for every fish and both runs

def live(f, yrs):
    c = X.f5(f, yrs) if f in ("trout", "redfish", "whitetrout") else X.ADOPT[f](f, yrs)
    c = cv.merge(c, w={"wind": 0, "wave": 0})
    if f == "trout": c = {**c, "limits": ["divert"]}
    return c

def heldout(f, proc):
    sc = {}
    for y in TESTS:
        s = F.score(f, proc(f, range(2014, y)))
        sc.update({k: v for k, v in s.items() if k[1] == y})
    return sc

def spearman(a, b):
    return float(np.corrcoef(rankdata(a), rankdata(b))[0, 1])

def two_way(x, g1, g2, sweeps=8):
    x = x.astype(float).copy()
    for _ in range(sweeps):
        for g in (g1, g2):
            n = np.bincount(g); x -= (np.bincount(g, weights=x) / np.maximum(n, 1))[g]
    return x

def stats_for(rows, draw):
    """rows: per test-year arrays (basin index, month, score A, score B, log catch per trip). Returns
    (FC_A, FC_B, W_A, W_B) on the years in draw, each draw slot its own block."""
    bi, mo, a, b, y, blk = [], [], [], [], [], []
    for j, t in enumerate(draw):
        r = rows[t]; bi.append(r[0]); mo.append(r[1]); a.append(r[2]); b.append(r[3]); y.append(r[4]); blk.append(np.full(len(r[0]), j))
    bi, mo, a, b, y, blk = (np.concatenate(v) for v in (bi, mo, a, b, y, blk))
    fa, fb = spearman(a, np.exp(y)), spearman(b, np.exp(y))
    # W, as fsfast.metrics: basin x month groups with at least 4 months, then basin x month and basin x year out
    bm = bi * 12 + (mo - 1); keep = np.bincount(bm, minlength=60)[bm] >= 4
    g1 = np.unique(bm[keep], return_inverse=True)[1]; g2 = np.unique((bi * 100 + blk)[keep], return_inverse=True)[1]
    ya = two_way(y[keep], g1, g2)
    wa, wb = spearman(two_way(a[keep], g1, g2), ya), spearman(two_way(b[keep], g1, g2), ya)
    return fa, fb, wa, wb

def summarize(name, rows, check=None):
    base = stats_for(rows, list(range(len(TESTS))))
    boot = np.array([stats_for(rows, d) for d in DRAWS])
    dF, dW = boot[:, 1] - boot[:, 0], boot[:, 3] - boot[:, 2]
    q = lambda v: np.percentile(v, [2.5, 97.5])
    out = dict(name=name, fc_a=base[0], fc_b=base[1], w_a=base[2], w_b=base[3], dF=base[1] - base[0], dW=base[3] - base[2],
               dF_ci=q(dF), dW_ci=q(dW), dF_pos=float((dF > 0).mean()), dW_pos=float((dW > 0).mean()), dFs=dF, dWs=dW)
    print(f"{name:22} FC {base[0]:+.3f} -> {base[1]:+.3f}  gain {out['dF']:+.3f} [{out['dF_ci'][0]:+.3f}, {out['dF_ci'][1]:+.3f}] "
          f"above 0 in {100 * out['dF_pos']:.0f}%   W {base[2]:+.3f} -> {base[3]:+.3f}  gain {out['dW']:+.3f} "
          f"[{out['dW_ci'][0]:+.3f}, {out['dW_ci'][1]:+.3f}] above 0 in {100 * out['dW_pos']:.0f}%" + (f"   ({check})" if check else ""), flush=True)
    return out

def inshore():
    res = []
    for f in F.FISHES:
        A, Bv = heldout(f, cv.p0), heldout(f, live)
        keys = [k for k in A if k in Bv and F.trips.get(k, 0) >= 500]
        rows = []
        for y in TESTS:
            ks = [k for k in keys if k[1] == y]
            rows.append((np.array([F.BASINS.index(k[0]) for k in ks]), np.array([k[2] for k in ks]),
                         np.array([A[k] for k in ks]), np.array([Bv[k] for k in ks]),
                         np.array([math.log(F.cpt(f, k) + 1e-4) for k in ks])))
        m0, m1 = F.metrics(f, A, TESTS), F.metrics(f, Bv, TESTS)
        res.append(summarize(f, rows, check=f"metrics(): v1 {m0['pooled']:+.3f}/{m0['anom2']:+.3f}, live {m1['pooled']:+.3f}/{m1['anom2']:+.3f}"))
    mF = np.mean([r["dFs"] for r in res], axis=0); mW = np.mean([r["dWs"] for r in res], axis=0)
    pF = np.mean([r["dF"] for r in res]); pW = np.mean([r["dW"] for r in res])
    print(f"{'mean of 6 inshore':22} gain FC {pF:+.3f} [{np.percentile(mF, 2.5):+.3f}, {np.percentile(mF, 97.5):+.3f}] above 0 in {100 * (mF > 0).mean():.0f}%"
          f"   W {pW:+.3f} [{np.percentile(mW, 2.5):+.3f}, {np.percentile(mW, 97.5):+.3f}] above 0 in {100 * (mW > 0).mean():.0f}%")

def offshore(offdir):
    import offfast as O
    for run, base in (("registered", {}), ("same readings", {"wave": 0, "cur": 0})):
        q0 = lambda f, yrs: {**O.q0(f, yrs), "w": dict(base)}
        def q2(f, yrs):
            c0 = q0(f, yrs); scan = {a: O.inner(f, {**c0, "w": {**base, "mon": a}}, yrs) for a in (.25, .5, 1, 2, 4, 8)}
            a = max(scan, key=lambda a: (round(scan[a], 2), -abs(math.log(a))))
            return {**c0, "w": {**base, "mon": a}}
        for f in ("wahoo", "kingmack"):
            O.D[f] = O.Dump(f"{offdir}/odump_{f}.json")
            A, Bv = {}, {}
            for y in TESTS:
                A.update({k: v for k, v in O.score(f, q0(f, range(2014, y))).items() if k[0] == y})
                Bv.update({k: v for k, v in O.score(f, q2(f, range(2014, y))).items() if k[0] == y})
            keys = [k for k in A if k in Bv and O.trips.get(k, 0) > 0]
            rows = []
            for y in TESTS:
                ks = [k for k in keys if k[0] == y]
                # offshore W removes month-of-year and year means: one 'basin', so basin x month = month
                rows.append((np.zeros(len(ks), int), np.array([k[1] for k in ks]), np.array([A[k] for k in ks]),
                             np.array([Bv[k] for k in ks]), np.array([O.lcpt(f, k) for k in ks])))
            m0, m1 = O.metrics(f, A, TESTS), O.metrics(f, Bv, TESTS)
            summarize(f"{f} ({run})", rows, check=f"metrics(): page {m0['pooled']:+.3f}/{m0['W']:+.3f}, season weight {m1['pooled']:+.3f}/{m1['W']:+.3f}")

if __name__ == "__main__":
    print(f"{B} year resamples of the nine test years 2017-2025\n-- inshore: live settings against v1 --")
    inshore()
    off = os.environ.get("OFFDIR")
    if off:
        print("-- offshore: season weight chosen year by year (x4 for both fish on all years) against the page --")
        offshore(off)
