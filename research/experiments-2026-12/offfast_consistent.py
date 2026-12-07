"""Check of the offshore test: waves and currents (only from mid-2021) left out of every score, so each year is
scored from the same readings. Same procedures and measures as offfast.py."""
import sys, os, math
import offfast as O
BASE = {"wave": 0, "cur": 0}
def q0(f, yrs): return {**O.q0(f, yrs), "w": dict(BASE)}
def q2(f, yrs):
    c0 = q0(f, yrs); scan = {a: O.inner(f, {**c0, "w": {**BASE, "mon": a}}, yrs) for a in (.25, .5, 1, 2, 4, 8)}
    a = max(scan, key=lambda a: (round(scan[a], 2), -abs(math.log(a))))
    return {**c0, "w": {**BASE, "mon": a}}
def q4(f, yrs):
    import numpy as np
    cfg = q2(f, yrs); best = O.inner(f, cfg, yrs); w = dict(cfg["w"])
    present = sorted({X["k"] for X in O.D[f].factors if X["k"] not in ("mon", "wave", "cur") and (~np.isnan(O.D[f].V[X["key"]])).any()})
    changed = True
    while changed:
        changed = False
        for k in present:
            for m in (0, .5, 1):
                if w.get(k, 1) == m: continue
                v = O.inner(f, {**cfg, "w": {**w, k: m}}, yrs)
                if v > best + .01: best, w, changed = v, {**w, k: m}, True
    return {**cfg, "w": w}
OFF = sys.argv[1]
for f in sys.argv[2:] or list(O.FISH):
    O.D[f] = O.Dump(os.path.join(OFF, f"odump_{f}.json"))
    r = {n: O.fc(f, p) for n, p in (("Q0", q0), ("Q2", q2), ("Q4", q4))}
    a2, a4 = q2(f, range(2014, 2026)), q4(f, range(2014, 2026))
    print(f"{f:10} " + "  ".join(f"{k}: FC {v['pooled']:+.3f} W {v['W']:+.3f}" for k, v in r.items())
          + f"   all-year picks: Q2 x{a2['w']['mon']}, Q4 { {k: v for k, v in a4['w'].items() if k not in BASE} }", flush=True)
