"""Fronts and pressure, inshore (research/experiments-2026-12.md, 'Fronts and pressure, inshore').

    PYTHONPATH=. FS_WORK=<dumps> python3 fronts_test.py run fr0_ heldout_fr0.json    # dumps without fronts
    PYTHONPATH=. FS_WORK=<dumps> python3 fronts_test.py run fr1_ heldout_fr1.json    # dumps with fronts (+ variants)
    PYTHONPATH=. python3 fronts_test.py report heldout_fr0.json heldout_fr1.json COND.json FRONTS.json
Each run is its own process so that no per-fish cache carries over between the two sets of dumps.
"""
import json, math, sys
from collections import defaultdict
import numpy as np

FRONT_KEYS = ("fphase", "front", "pres", "frun")
VARIANTS = {"full": {}, **{f"no_{k}": {k: 0} for k in FRONT_KEYS}, "frun_only": {"fphase": 0, "front": 0, "pres": 0}}

def run(prefix, out):
    import fsfast as F, cv
    from bootstrap import live, heldout
    F.PREFIX = prefix; F.DUMPS.clear()
    res = {}
    for f in F.FISHES:
        have = {X["k"] for X in F.dump(f).factors if not np.isnan(F.dump(f).V[X["key"]]).all()}
        res[f] = {"factors": sorted(have & set(FRONT_KEYS))}
        for name, w in (VARIANTS.items() if prefix == "fr1_" else [("full", {})]):
            if any(k not in have for k in w): continue
            proc = (lambda f, yrs, w=w: cv.merge(live(f, yrs), w=w)) if w else live
            sc = heldout(f, proc)
            m = F.metrics(f, sc, cv.TESTS)
            res[f][name] = {"sc": [[k[0], k[1], k[2], v] for k, v in sc.items()], "FC": m["pooled"], "W": m["anom2"]}
            print(f"{prefix} {f:10} {name:10} FC {m['pooled']:+.3f}  W {m['anom2']:+.3f}  n {m['n']}", flush=True)
    json.dump(res, open(out, "w"))

def report(p0, p1, cond_p, fronts_p):
    import fsfast as F, cv
    from bootstrap import summarize
    from scipy import stats
    A, Bv = json.load(open(p0)), json.load(open(p1))
    print("-- live settings, fronts and pressure present against absent (rule 2: FC +.02 or W +.03; down .02 either way fails) --")
    for f in F.FISHES:
        a = {(b, y, m): v for b, y, m, v in A[f]["full"]["sc"]}; b_ = {(b, y, m): v for b, y, m, v in Bv[f]["full"]["sc"]}
        keys = [k for k in a if k in b_ and F.trips.get(k, 0) >= 500]
        rows = []
        for y in cv.TESTS:
            ks = [k for k in keys if k[1] == y]
            rows.append((np.array([F.BASINS.index(k[0]) for k in ks]), np.array([k[2] for k in ks]), np.array([a[k] for k in ks]),
                         np.array([b_[k] for k in ks]), np.array([math.log(F.cpt(f, k) + 1e-4) for k in ks])))
        r = summarize(f"{f} (+{','.join(Bv[f]['factors'])})", rows)
        dF, dW = r["dF"], r["dW"]
        verdict = "earns its place" if (dF >= .02 or dW >= .03) and dF > -.02 and dW > -.02 else "fails (lower the weights?)" if dF <= -.02 or dW <= -.03 else "no clear change"
        print(f"   verdict: {verdict}")
        parts = "   ".join(f"{n}: FC {v['FC'] - Bv[f]['full']['FC']:+.3f} W {v['W'] - Bv[f]['full']['W']:+.3f}"
                           for n, v in Bv[f].items() if n not in ("factors", "full"))
        print(f"   change from the full set when one part is taken out: {parts}")
    # exploratory: how many fronts a basin-month had, against harvest per trip, basin x month and basin x year out
    C, FR = json.load(open(cond_p)), json.load(open(fronts_p))
    nspot = defaultdict(set); cnt = defaultdict(float)
    for sid, s in C.items():
        b = s["basin"]
        for d in s["days"]: nspot[(b, int(d[:4]), int(d[5:7]))].add(sid)
        for fr in FR.get(sid, []): cnt[(b, int(fr["t"][:4]), int(fr["t"][5:7]))] += 1
    fc = {k: cnt[k] / len(v) for k, v in nspot.items()}
    print("-- exploratory: fronts per month (basin mean over spots) against harvest per trip, two-way, all years 2014-2025 --")
    for f in F.FISHES:
        sc = {k: v for k, v in fc.items() if k[0] in F.BASINS}
        g = defaultdict(list)
        keys = [k for k in sc if F.trips.get(k, 0) >= 500]
        for k in keys: g[(k[0], k[2])].append(k)
        kk = [k for ks in g.values() if len(ks) >= 4 for k in ks]
        x = {k: sc[k] for k in kk}; y = {k: math.log(F.cpt(f, k) + 1e-4) for k in kk}
        for _ in range(8):
            for grp in ((0, 2), (0, 1)):
                for d in (x, y):
                    acc = defaultdict(list)
                    for k in kk: acc[(k[grp[0]], k[grp[1]])].append(d[k])
                    mu = {g2: np.mean(v) for g2, v in acc.items()}
                    for k in kk: d[k] -= mu[(k[grp[0]], k[grp[1]])]
        cool = [k for k in kk if k[2] in (10, 11, 12, 1, 2, 3)]
        r, p = stats.spearmanr([x[k] for k in kk], [y[k] for k in kk]); rc, pc = stats.spearmanr([x[k] for k in cool], [y[k] for k in cool])
        print(f"{f:10} all months rho {r:+.3f} (p {p:.3f}, n {len(kk)})   Oct-Mar rho {rc:+.3f} (p {pc:.3f}, n {len(cool)})")

if __name__ == "__main__":
    {"run": run, "report": report}[sys.argv[1]](*sys.argv[2:])
