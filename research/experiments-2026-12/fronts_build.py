"""Approximate cold fronts, 24-hour air change and pressure trend from the daily weather history
(research/experiments-2026-12.md, 'Fronts and pressure, inshore').

    python3 fronts_build.py history/cond.json history/weather.csv cond_fronts.json fronts.json
"""
import csv, json, sys
from collections import defaultdict
from datetime import date, timedelta

def main(cond_p, wx_p, out_cond, out_fronts):
    C = json.load(open(cond_p))
    W = defaultdict(dict)
    for r in csv.DictReader(open(wx_p)):
        f = lambda k: float(r[k]) if r.get(k) not in (None, "", "None") else None
        W[r["spot"]][r["date"]] = {"t": f("tmean"), "wmax": f("wmax"), "p": f("pres")}
    fronts, nfr = {}, 0
    for sid, s in C.items():
        w = W.get(sid, {})
        day = lambda d, k: (w.get(d) or {}).get(k)
        iso = lambda d0, k: (date.fromisoformat(d0) + timedelta(k)).isoformat()
        fl, skip = [], None
        for d in s["days"]:
            a, b = iso(d, -1), iso(d, 1)
            t0, t1, p0, p1 = day(a, "t"), day(b, "t"), day(a, "p"), day(b, "p")
            if skip and d <= skip or None in (t0, t1, p0, p1): continue
            if t0 - t1 >= 6 and p1 - p0 >= 2:
                fl.append({"t": d + "T15:00:00Z", "drop_f": round(t0 - t1), "nwind": None if day(b, "wmax") is None else round(day(b, "wmax"))})
                skip = iso(d, 1)
        fronts[sid] = fl; nfr += len(fl)
        for d, c in zip(s["days"], s["c"]):
            a = iso(d, -1)
            t, tp, p, pp = day(d, "t"), day(a, "t"), day(d, "p"), day(a, "p")
            if t is not None and tp is not None: c["front"] = round(t - tp, 1)
            if p is not None and pp is not None: c["pres"] = "Falling" if p - pp <= -3 else "Rising" if p - pp >= 3 else "Steady"
    json.dump(C, open(out_cond, "w")); json.dump(fronts, open(out_fronts, "w"))
    yrs = len({d[:4] for s in C.values() for d in s["days"]})
    print(f"{nfr} fronts at {len(fronts)} spots, about {nfr / len(fronts) / yrs:.0f} a year per spot")
    by_m = defaultdict(int)
    for fl in fronts.values():
        for f in fl: by_m[int(f["t"][5:7])] += 1
    print("fronts by month (all spots):", [by_m[m] for m in range(1, 13)])

if __name__ == "__main__":
    main(*sys.argv[1:5])
