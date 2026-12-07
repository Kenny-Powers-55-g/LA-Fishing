"""Exploratory: which raw conditions track harvest per trip once basin x month and basin x year means are removed
(two-way residuals of basin-month means, 2014-2025, basin-months with >= 500 trips). Benjamini-Hochberg q over all tests."""
import math
from collections import defaultdict
import numpy as np
from scipy import stats
import fsfast as F

KEYS = ["temp", "sal", "wind", "rain", "trange", "cold", "dtemp"]
D = F.dump("trout")                     # raw conditions are the same for every fish
bm = {}
for k in KEYS:
    v = D.raw[k]; ok = ~np.isnan(v)
    s = np.bincount(D.kidx[ok], weights=v[ok], minlength=len(D.ukeys)); n = np.bincount(D.kidx[ok], minlength=len(D.ukeys))
    bm[k] = {(a, int(y), int(m)): s[i] / n[i] for i, (a, y, m) in enumerate(D.ukeys) if n[i] >= 30}

def twoway(d, kk):
    x = {k: d[k] for k in kk}
    for _ in range(8):
        for grp in ((0, 2), (0, 1)):
            acc = defaultdict(list)
            for k in kk: acc[(k[grp[0]], k[grp[1]])].append(x[k])
            mu = {g: np.mean(v) for g, v in acc.items()}
            for k in kk: x[k] -= mu[(k[grp[0]], k[grp[1]])]
    return x

rows = []
for f in F.FISHES:
    for c in KEYS:
        kk = [k for k in bm[c] if F.trips.get(k, 0) >= 500]
        g = defaultdict(list)
        for k in kk: g[(k[0], k[2])].append(k)
        kk = [k for ks in g.values() if len(ks) >= 4 for k in ks]
        x = twoway(bm[c], kk); y = twoway({k: math.log(F.cpt(f, k) + 1e-4) for k in kk}, kk)
        r, p = stats.spearmanr([x[k] for k in kk], [y[k] for k in kk]); rows.append([f, c, r, p, len(kk)])
ps = np.array([r[3] for r in rows]); o = np.argsort(ps); q = np.empty(len(ps)); m = len(ps)
prev = 1.0
for rank_, i in enumerate(o[::-1]):
    j = m - rank_; prev = min(prev, ps[i] * m / j); q[i] = prev
for r, qq in zip(rows, q):
    print(f"{r[0]:10} {r[1]:7} rho {r[2]:+.3f}  p {r[3]:.4f}  q {qq:.3f}  n {r[4]}" + ("   <--" if qq < .1 else ""))
