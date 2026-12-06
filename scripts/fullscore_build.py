"""Daily scoring inputs for the full-score test, from the backfill download.

usage: python3 scripts/fullscore_build.py HISTORY_DIR OUT.json

For each of the 15 test spots and each day 2014-2025, builds the condition object that map.html's scorer
reads, from:
  water temp, salinity  daily mean at the nearest USGS or NOAA gauge (within 25 mi) reporting that day; salinity from USGS conductance at 25 C (PSS-78)
  wind, rain, air       Open-Meteo archive (ERA5) at the spot
  clarity               ingest.clarity_label from wind, salinity and 48 h rain (no turbidity history), half weight
  tide swing            NOAA predicted daily range at the nearest prediction station
  cold days, 24 h change from the water temperature series
  river                 Baton Rouge (flood 35 ft) or Morgan City (flood 6 ft) stage, for spots that use a river
  Bonnet Carre          open 2016-01-10..31, 2018-03-08..30, 2019-02-27..04-11, 2019-05-10..07-27, 2020-04-03..05-01
Left out (no daily history, or it changes within the day): tide stage, current, light, moon, pressure trend,
fronts, water level vs tide, depth, Davis Pond and Caernarvon flows.
"""
import csv, json, math, sys, statistics as st
from collections import defaultdict
from datetime import date, timedelta
sys.path.insert(0, "."); import ingest

H, OUT = sys.argv[1], sys.argv[2]
SPOTS = {"calc": (29.88, -93.30, "C", None), "sabine": (29.85, -93.87, "C", None), "cameron": (29.765, -93.345, "C", None),
         "vermilion": (29.72, -91.87, "V", "atch"), "marshisland": (29.60, -92.00, "V", None), "atchbay": (29.50, -91.42, "V", "atch"),
         "cocodrie": (29.26, -90.66, "T", None), "timbalier": (29.15, -90.35, "T", None), "fourleague": (29.30, -91.20, "T", "atch"),
         "barat": (29.27, -89.95, "B", None), "lafitte": (29.67, -90.11, "B", None), "salvador": (29.75, -90.27, "B", None),
         "pont": (30.15, -90.10, "P", "miss"), "borgne": (30.03, -89.60, "P", None), "hopedale": (29.82, -89.61, "P", None)}
BONNET = [("2016-01-10", "2016-01-31"), ("2018-03-08", "2018-03-30"), ("2019-02-27", "2019-04-11"),
          ("2019-05-10", "2019-07-27"), ("2020-04-03", "2020-05-01")]
BONNET_SPOTS = {"pont", "borgne"}           # DIV_SPOTS.bonnet in map.html that are test spots
RADIUS = 25.0
num = lambda s: float(s) if s not in (None, "", "None") else None

# ---- gauges
temp = defaultdict(lambda: defaultdict(list))   # station -> day -> [F]
sal = defaultdict(lambda: defaultdict(list))    # station -> day -> [conductance mS/cm]; converted to ppt per day below
REF25 = set()                                   # stations whose conductance is already at 25 C (USGS 00095)
loc, stage = {}, defaultdict(dict)
for r in csv.DictReader(open(f"{H}/usgs.csv")):
    v, d = num(r["value"]), r["date"][:10]
    if v is None: continue
    if r["param"] == "00065": stage[r["site"]][d] = v; continue
    if r["lat"] and r["lon"]: loc[r["site"]] = (float(r["lat"]), float(r["lon"]))
    if r["param"] == "00010" and -2 < v < 40: temp[r["site"]][d].append(v * 9 / 5 + 32)
    if r["param"] == "00095" and 0 <= v < 80000: sal[r["site"]][d].append(v / 1000.0); REF25.add(r["site"])
for r in csv.DictReader(open(f"{H}/coops.csv")):
    v, d, s = num(r["value"]), r["date"][:10], "COOPS-" + r["station"]
    if v is None: continue
    loc[s] = (float(r["lat"]), float(r["lon"]))
    if r["product"] == "water_temperature" and 28 < v < 104: temp[s][d].append(v)
    if r["product"] == "conductivity" and 0 <= v < 80: sal[s][d].append(v)
tides = defaultdict(dict); tloc = {}
for r in csv.DictReader(open(f"{H}/tides.csv")):
    tides[r["station"]][r["date"]] = float(r["range_ft"]); tloc[r["station"]] = (float(r["lat"]), float(r["lon"]))
wx = defaultdict(dict)
for r in csv.DictReader(open(f"{H}/weather.csv")):
    wx[r["spot"]][r["date"]] = {k: num(r[k]) for k in ("tmean", "wind", "rain")}

def near(lat, lon, stations):
    """Gauges within RADIUS, nearest first (the live site also reads the nearest working gauge)."""
    c = [(ingest.miles(lat, lon, *loc[s]), s) for s in stations if s in loc]
    return [s for dist, s in sorted(c) if dist <= RADIUS]

def daily(series, stns, d):
    for s in stns:                      # nearest gauge with a reading that day
        if series[s].get(d): return st.mean(series[s][d])
    return None

def in_bonnet(d):
    for a, b in BONNET:
        if a <= d <= b: return ("open", None)
    last = max((b for a, b in BONNET if b < d), default=None)
    return (None, last)

days = []; x = date(2014, 1, 1)
while x <= date(2025, 12, 31): days.append(x.isoformat()); x += timedelta(days=1)

out, cover = {}, {}
for sid, (la, lo, basin, river) in SPOTS.items():
    ts_, cs_ = near(la, lo, temp), near(la, lo, sal)
    if sid == "pont":       # no open-lake salinity gauge: only the south-shore gauges (~9-12 mi), else leave it out
        cs_ = [s_ for s_ in cs_ if ingest.miles(la, lo, *loc[s_]) <= 12]
    tst = min(tloc, key=lambda s: ingest.miles(la, lo, *tloc[s])) if tloc else None
    rv = {"miss": ("USGS-07374000", 35.0), "atch": ("USGS-07381600", 6.0)}.get(river)
    rows, wt = [], {}
    for d in days:
        wt[d] = daily(temp, ts_, d)
    for i, d in enumerate(days):
        c = {"zone": "inshore", "spot": sid, "lacb": basin, "mon": int(d[5:7])}
        t = wt[d]
        if t is not None:
            c["temp"] = round(t, 1)
            p = wt.get(days[i - 1]) if i else None
            if p is not None: c["dtemp"] = round(t - p, 1)
            last14 = [wt[days[j]] for j in range(max(0, i - 13), i + 1) if wt[days[j]] is not None]
            if len(last14) >= 7: c["cold"] = sum(v < 44 for v in last14)
        for s_ in cs_:                  # nearest gauge with a conductance reading that day (USGS, at 25 C)
            if sal[s_].get(d):
                c["sal"] = round(ingest.psu(st.mean(sal[s_][d]), 25.0), 1); break
        w = wx[sid].get(d) or {}
        if w.get("wind") is not None: c["wind"] = round(w["wind"])
        r2 = [wx[sid].get(days[j], {}).get("rain") for j in (i - 1, i) if j >= 0]
        if all(v is not None for v in r2): c["rain"] = round(sum(r2), 2)
        if c.get("wind") is not None:
            c["clar"] = ingest.clarity_label(None, c["wind"], c.get("sal"), c.get("rain"))[0]
        if tst and d in tides[tst]: c["trange"] = tides[tst][d]
        if rv:
            g = stage[rv[0]].get(d); g0 = stage[rv[0]].get(days[i - 3]) if i >= 3 else None
            if g is not None:
                tr = "Steady" if g0 is None or abs(g - g0) < 0.5 else "Rising" if g > g0 else "Falling"
                c["riv"] = {"pct": round(100 * g / rv[1]), "trend": tr, "txt": ""}
        if sid in BONNET_SPOTS:
            o, last = in_bonnet(d)
            c["_bonnet"] = {"status": "Open" if o else "Closed", "last_open": last}
        rows.append(c)
    out[sid] = {"basin": basin, "days": days, "c": rows}
    cover[sid] = {k: round(sum(1 for r in rows if k in r) / len(rows), 2) for k in ("temp", "sal", "wind", "rain", "trange", "riv")}
    cover[sid]["gauges_temp"], cover[sid]["gauges_cond"], cover[sid]["tide_station"] = ts_, cs_, tst
json.dump(out, open(OUT, "w"))
print(json.dumps(cover, indent=1))
