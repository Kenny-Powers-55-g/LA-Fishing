"""Forward-chaining evaluation of scoring procedures (protocol: la-fishing/research/experiments-2026-12.md)."""
import itertools, json, math, os, sys
import numpy as np
import fsfast as F

W4 = {"mon": 4, "lacb": 4}; TEMP = [48, 60, 88, 96]
PROP = {"trout": {"w": W4}, "redfish": {"w": W4}, "sheepshead": {"w": {**W4, "riv": 0}},
        "whitetrout": {"w": W4, "trap": {"temp": TEMP}}, "flounder": {"trap": {"temp": TEMP}}, "drum": {}}
TESTS = range(2017, 2026)
OTHERS = ["wind", "trange", "clar", "rain", "riv", "divert", "sal", "dtemp", "cold", "shrimp", "ts", "temp"]

def base(f, years):
    c = {"mon": F.fit_month(f, years), "lacb": F.fit_basin(f, years)}
    if f == "flounder": c["closed_from"] = 2022
    return c

_keys = {}
def inner(f, sc, years):
    """pooled rho on training years (the inner objective)"""
    kk = [k for k in sc if k[1] in years and F.trips.get(k, 0) >= 500]
    return F.sp([sc[k] for k in kk], [F.cpt(f, k) for k in kk])

def merge(cfg, **kw):
    out = json.loads(json.dumps(cfg))
    for k, v in kw.items():
        if isinstance(v, dict) and isinstance(out.get(k), dict): out[k] = {**out[k], **v}
        else: out[k] = v
    return out

# ---------------------------------------------------------------- procedures: (f, train years) -> cfg
def p0(f, yrs): return base(f, yrs)
def p1(f, yrs): return merge(base(f, yrs), **PROP[f])

def choose_alpha(f, cfg, yrs):
    scan = {a: inner(f, F.score(f, merge(cfg, w={"mon": a, "lacb": a})), yrs) for a in (1, 1.5, 2, 3, 4, 6, 8, 12)}
    a = max(scan, key=lambda a: (round(scan[a], 2), -a))
    return merge(cfg, w={"mon": a, "lacb": a}), scan[a]

def p2(f, yrs): return choose_alpha(f, base(f, yrs), yrs)[0]

def choose_temp(f, cfg, yrs):
    best_v, best_t = inner(f, F.score(f, cfg), yrs), None
    for b, c in itertools.product((40, 45, 50, 55, 60, 65), (75, 78, 81, 84, 88, 92)):
        if c - b < 10: continue
        t = [b - 12, b, c, c + 8]
        v = inner(f, F.score(f, merge(cfg, trap={"temp": t})), yrs)
        if v > best_v + .01: best_t, best_v = t, v
    return merge(cfg, trap={"temp": best_t}) if best_t else cfg

def p3(f, yrs): return choose_alpha(f, choose_temp(f, base(f, yrs), yrs), yrs)[0]

def greedy(f, cfg, yrs, others=OTHERS, vals=(0, .5, 1)):
    best_v = inner(f, F.score(f, cfg), yrs); w = dict(cfg.get("w", {})); changed = True
    while changed:
        changed = False
        for k in others:
            for m in vals:
                if w.get(k, 1) == m: continue
                v = inner(f, F.score(f, merge(cfg, w={**w, k: m})), yrs)
                if v > best_v + .01: best_v, w, changed = v, {**w, k: m}, True
    return merge(cfg, w=w)

def p4(f, yrs): return greedy(f, p3(f, yrs), yrs)

PROCS = {"P0 v1": p0, "P1 v2 proposal": p1, "P2 alpha": p2, "P3 temp+alpha": p3, "P4 +greedy": p4}

def fc(f, proc, tests=TESTS):
    sc, chosen = {}, {}
    for y in tests:
        yrs = range(2014, y); cfg = proc(f, yrs); s = F.score(f, cfg)
        for k, v in s.items():
            if k[1] == y: sc[k] = v
        chosen[y] = {k: v for k, v in cfg.items() if k not in ("mon", "lacb")}
    m = F.metrics(f, sc, tests)
    return m, chosen

if __name__ == "__main__":
    fishes = sys.argv[1:] or F.FISHES
    out = {}
    for f in fishes:
        out[f] = {}
        for name, proc in PROCS.items():
            m, chosen = fc(f, proc)
            final = {k: v for k, v in proc(f, range(2014, 2026)).items() if k not in ("mon", "lacb")}
            out[f][name] = dict(fc=m, chosen=chosen, final=final)
            print(f"{f:10} {name:15} FC {m['pooled']:+.3f}  W {m['anom2']:+.3f}  (bm-anom {m['anomaly']:+.3f}, seasons {m['seasons']:+.3f}, basins {m['basins']:+.3f}, n {m['n']})  final {final}", flush=True)
    json.dump(out, open(os.path.join(F.WORK, "cv_results.json"), "w"), indent=1)
