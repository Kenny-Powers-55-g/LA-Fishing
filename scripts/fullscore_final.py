"""The review doc's proposed scoring changes, scored on held-out years (the doc's held-out table).

usage: python3 scripts/fullscore_final.py COND.json LANDINGS.csv EFFORT.csv OUT.json

fullscore_tune.py searched on 2014-2019 alone and favoured stronger changes (month and basin weights x8-x12,
and a few more factors dropped). The proposal below was chosen by judgment from that output, with its
2020-2025 scores in view, so this check is not blind: x4 month and basin weights for four fish, one temperature
curve for sand trout and flounder, no river factor for sheepshead, and no change for black drum (its search-set
changes did worse on 2020-2025).

For each fish: the current factors and the proposal on 2020-2025, both with the month and basin curves refit
on 2014-2019 so that no 2020-2025 catch enters them (test_now, test_prop); and both on all years with the
production curves (all_now, all_prop). Same metrics as fullscore_tune.py.
"""
import json, os, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fullscore_tune as T      # reads COND LANDINGS EFFORT OUT from the command line, as fullscore_tune.py does

W4 = {"mon": 4, "lacb": 4}
TEMP = [48, 60, 88, 96]          # sand trout and flounder: zero at 48 and 96 F, best 60-88 F
PROP = {"trout": {"w": W4}, "redfish": {"w": W4}, "sheepshead": {"w": {**W4, "riv": 0}},
        "whitetrout": {"w": W4, "trap": {"temp": TEMP}}, "flounder": {"trap": {"temp": TEMP}}, "drum": {}}
ALL = range(2014, 2026)


def main():
    out = {}
    for f, ch in PROP.items():
        base = {"mon": T.fit_month(f, T.TRAIN), "lacb": T.fit_basin(f, T.TRAIN)}
        a, b = T.metrics(f, T.run(f, base), T.TEST), T.metrics(f, T.run(f, {**base, **ch}), T.TEST)
        c, d = T.metrics(f, T.run(f, {}), ALL), T.metrics(f, T.run(f, ch), ALL)
        out[f] = dict(test_now=a, test_prop=b, all_now=c, all_prop=d, change=ch)
        print(f"{f:11} 2020-2025: now {a['pooled']:.2f}, proposed {b['pooled']:.2f}   "
              f"all years: now {c['pooled']:.2f}, proposed {d['pooled']:.2f}", flush=True)
    json.dump(out, open(T.OUT, "w"), indent=1)


if __name__ == "__main__":
    main()
