"""Flounder closure rerun (research/experiments-2026-12.md, 'Flounder closure rerun').

The first full-score test (scripts/fullscore_test.py) and the held-out check of the v2 proposal
(scripts/fullscore_final.py) scored flounder with the October 15 - November 30 closure in every year, but it
began in 2022. This recomputes their flounder numbers from the v1 dump with the closure from 2022 only, after
checking that the same code with the closure in every year reproduces the published numbers.

    cd research/experiments-2026-12 && FS_WORK=<v1 dumps> PYTHONPATH=. python3 flounder_closure.py
"""
import fsfast as F

f, ALL, TRAIN, TEST = "flounder", range(2014, 2026), range(2014, 2020), range(2020, 2026)
TEMP = {"trap": {"temp": [48, 60, 88, 96]}}
PUBLISHED = {"A": .16, "B": .13, "C": -.01, "test_now": .117, "test_prop": .281, "all_now": .162, "all_prop": .388}

def run(cf):
    c = {"closed_from": cf} if cf else {}
    full, env = F.score(f, c), F.score(f, {**c, "w": {"mon": 0, "lacb": 0}})
    keys = {k for k in full if k in env}
    full = {k: v for k, v in full.items() if k in keys}; env = {k: v for k, v in env.items() if k in keys}
    mA, mB = F.metrics(f, full, ALL), F.metrics(f, env, ALL)
    base = {**c, "mon": F.fit_month(f, TRAIN), "lacb": F.fit_basin(f, TRAIN)}
    r = {"A": mA["pooled"], "B": mB["pooled"], "C": mB["anomaly"], "n": mA["n"],
         "test_now": F.metrics(f, F.score(f, base), TEST)["pooled"],
         "test_prop": F.metrics(f, F.score(f, {**base, **TEMP}), TEST)["pooled"],
         "test_n": F.metrics(f, F.score(f, base), TEST)["n"],
         "all_now": mA["pooled"], "all_prop": F.metrics(f, F.score(f, {**c, **TEMP}), ALL)["pooled"]}
    return r

if __name__ == "__main__":
    old, new = run(None), run(2022)
    print("closure every year (should match the published numbers):")
    print("  " + "  ".join(f"{k} {old[k]:+.3f} (published {v:+.3f})" for k, v in PUBLISHED.items()) + f"  n {old['n']}, test n {old['test_n']}")
    print("closure from 2022 only:")
    print("  " + "  ".join(f"{k} {new[k]:+.3f}" for k in PUBLISHED) + f"  n {new['n']}, test n {new['test_n']}")
