"""Step 3: trout year-class test. Basin June-October salinity anomaly in year y-lag vs trout harvest per trip in year y
(log; basin and statewide-year means removed). 'registered': basin mean of gauge means, then anomaly;
'per gauge': each gauge's own anomaly, averaged per basin (corrects for gauges joining and leaving)."""
import math
from collections import defaultdict
import numpy as np
from scipy import stats
import fsfast as F

def gauge_years():
    out = defaultdict(dict)
    for s, d in F.COND.items():
        per = defaultdict(list)
        for day, c in zip(d["days"], d["c"]):
            y, m = int(day[:4]), int(day[5:7])
            if 6 <= m <= 10 and c.get("sal") is not None: per[y].append(c["sal"])
        for y, v in per.items():
            if len(v) >= 60: out[s][y] = np.mean(v)
    return out

def twoway(D, keys):
    x = {k: D[k] for k in keys}
    for _ in range(20):
        for g in (0, 1):
            acc = defaultdict(list)
            for k in keys: acc[k[g]].append(x[k])
            mu = {a: np.mean(v) for a, v in acc.items()}
            for k in keys: x[k] -= mu[k[g]]
    return x

G = gauge_years()
reg = defaultdict(list); pg = defaultdict(list)
for s, yv in G.items():
    b = F.COND[s]["basin"]; mu = np.mean(list(yv.values()))
    for y, v in yv.items(): reg[(b, y)].append(v); pg[(b, y)].append(v - mu)
reg = {k: np.mean(v) for k, v in reg.items()}
bm = {b: np.mean([reg[(b, y)] for y in range(2014, 2026) if (b, y) in reg]) for b in F.BASINS}
SA = {"registered": {k: v - bm[k[0]] for k, v in reg.items()}, "per gauge": {k: np.mean(v) for k, v in pg.items()}}
H = {(b, y): math.log(sum(F.fish.get(("trout", b, y, m), 0) for m in range(1, 13)) / sum(F.trips.get((b, y, m), 0) for m in range(1, 13)))
     for b in F.BASINS for y in range(2014, 2026)}
for name, sa in SA.items():
    for lag in (1, 0, 2):
        keys = [(b, y) for b in F.BASINS for y in range(2014 + lag, 2026) if (b, y - lag) in sa]
        hy = twoway(H, keys); r, p = stats.spearmanr([sa[(k[0], k[1] - lag)] for k in keys], [hy[k] for k in keys])
        print(f"{name:10} lag {lag}: n {len(keys)} rho {r:+.3f} one-sided p {p / 2 if r > 0 else 1 - p / 2:.3f}")
