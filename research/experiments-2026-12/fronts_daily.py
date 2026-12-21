"""How much the front readings move the daily score, and the monthly mean
(research/experiments-2026-12.md, 'Fronts and pressure, inshore').

    python3 fronts_daily.py DUMP_DIR PREFIX_WITHOUT PREFIX_WITH
Reads <PREFIX_WITHOUT><fish>.json and <PREFIX_WITH><fish>.json made by dump.js from the same page, without and
with the FRONTS argument, and compares the page's own daily totals.
"""
import json, sys
from collections import defaultdict
import numpy as np

PH = {1.0: "day before", .35: "front day", .25: "day after, strong", .45: "day after", .5: "2nd day after",
      .7: "3rd day after", .8: "due in 2 days", .75: "settled"}

def main(d, p0, p1):
    for f in ["trout", "redfish", "flounder", "drum", "sheepshead", "whitetrout"]:
        a = json.load(open(f"{d}/{p0}{f}.json"))["days"]; b = json.load(open(f"{d}/{p1}{f}.json"))["days"]
        by, mon = defaultdict(list), defaultdict(list)
        for r0, r1 in zip(a, b):
            assert r0[:5] == r1[:5]
            if r0[7] is None or r1[7] is None: continue
            s = r1[8].get("fphase")
            if s is None: continue
            by[PH.get(round(s, 2), "other")].append(r1[7] - r0[7]); mon[(r0[0], r0[3], r0[4])].append(r1[7] - r0[7])
        md = np.array([np.mean(v) for v in mon.values() if len(v) >= 20])
        cells = "  ".join(f"{k} {np.mean(by[k]):+.1f}" for k in PH.values() if by[k])
        print(f"{f:10} daily score, fronts in minus out:  {cells}")
        print(f"{'':10} monthly mean: median change {np.median(np.abs(md)):.2f} points, 95% of months within {np.percentile(np.abs(md), 95):.2f}", flush=True)

if __name__ == "__main__":
    main(*sys.argv[1:4])
