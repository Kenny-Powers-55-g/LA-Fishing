"""One-off download of 2014-2025 daily conditions for the full-score test against LA Creel catch.

usage: python3 scripts/backfill_history.py OUTDIR

Writes CSVs to OUTDIR (run in GitHub Actions, which can reach these services):
  weather.csv   spot, date, air temp mean/min/max F, wind mean/max mph, rain in, cloud %, pressure hPa (Open-Meteo archive)
  usgs.csv      site, lat, lon, date, parameter (00010 water temp C, 00095 conductance uS/cm, 00065 gage ft), daily mean
  coops.csv     station, lat, lon, date, product (water_temperature F, conductivity mS/cm), daily mean
  tides.csv     station, lat, lon, date, range ft (highest high minus lowest low, from predictions)
  log.txt       what was fetched and what failed
Nothing here is used by the site. This workspace-blocked download ran in GitHub Actions on the history-backfill
branch (workflow .github/workflows/backfill.yml there); its 2014-2025 results are saved on that branch as
history/*.csv.gz, which is what the full-score test in the review doc used.
"""
import csv, json, os, sys, time, urllib.parse, urllib.request
from collections import defaultdict
from datetime import date, timedelta

OUT = sys.argv[1]; os.makedirs(OUT, exist_ok=True)
Y0, Y1 = 2014, 2025
LOG = open(os.path.join(OUT, "log.txt"), "w")
def log(*a):
    s = " ".join(str(x) for x in a); print(s, flush=True); LOG.write(s + "\n"); LOG.flush()

# Three open-water spots per LA Creel basin (ids and coordinates as in ingest.py SPOTS)
SPOTS = {"calc": (29.88, -93.30, "C"), "sabine": (29.85, -93.87, "C"), "cameron": (29.765, -93.345, "C"),
         "vermilion": (29.72, -91.87, "V"), "marshisland": (29.60, -92.00, "V"), "atchbay": (29.50, -91.42, "V"),
         "cocodrie": (29.26, -90.66, "T"), "timbalier": (29.15, -90.35, "T"), "fourleague": (29.30, -91.20, "T"),
         "barat": (29.27, -89.95, "B"), "lafitte": (29.67, -90.11, "B"), "salvador": (29.75, -90.27, "B"),
         "pont": (30.15, -90.10, "P"), "borgne": (30.03, -89.60, "P"), "hopedale": (29.82, -89.61, "P")}
BOX = (-94.0, 28.8, -88.8, 30.6)          # lon0, lat0, lon1, lat1: the coast from Sabine to the Chandeleurs

def get(url, params=None, tries=4, timeout=90, headers=None, raw=False):
    if params: url += "?" + urllib.parse.urlencode(params)
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "oceancast-backfill", **(headers or {})})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                b = r.read()
            return b.decode() if raw else json.loads(b)
        except Exception as e:
            wait = 20 * (i + 1) if "429" in str(e) else 5 * (i + 1)
            log("  retry", i + 1, url[:140], e); time.sleep(wait)
    log("FAILED", url[:200]); return None

# ---------------------------------------------------------------- weather: Open-Meteo archive (ERA5)
def weather():
    daily = "temperature_2m_mean,temperature_2m_min,temperature_2m_max,wind_speed_10m_mean,wind_speed_10m_max,precipitation_sum,cloud_cover_mean,pressure_msl_mean"
    ids = list(SPOTS)
    with open(os.path.join(OUT, "weather.csv"), "w", newline="") as f:
        w = csv.writer(f); w.writerow(["spot", "date", "tmean", "tmin", "tmax", "wind", "wmax", "rain", "cloud", "pres"])
        for y in range(Y0, Y1 + 1):               # every spot in one request per year (Open-Meteo takes lists)
            j = get("https://archive-api.open-meteo.com/v1/archive", dict(
                latitude=",".join(str(SPOTS[i][0]) for i in ids), longitude=",".join(str(SPOTS[i][1]) for i in ids),
                start_date=f"{y}-01-01", end_date=f"{y}-12-31", daily=daily, timezone="America/Chicago",
                temperature_unit="fahrenheit", wind_speed_unit="mph", precipitation_unit="inch"), tries=6, timeout=180)
            if j is None: continue
            for sid, loc in zip(ids, j if isinstance(j, list) else [j]):
                d = loc.get("daily") or {}
                for i, t in enumerate(d.get("time", [])):
                    w.writerow([sid, t] + [d[k][i] for k in daily.split(",")])
            log("weather", y, "done"); time.sleep(5)

# ---------------------------------------------------------------- USGS daily values in the coastal box
WD = "https://api.waterdata.usgs.gov/ogcapi/v1/collections/%s/items"
KEY = (os.environ.get("USGS_API_KEY") or "").strip()
UH = {"Accept": "application/json", **({"X-Api-Key": KEY} if KEY else {})}

def usgs():
    sites = {}
    j = get(WD % "monitoring-locations", dict(bbox="%s,%s,%s,%s" % BOX, limit=10000, f="json",
                                               properties="monitoring_location_number,site_type_code"), headers=UH)
    for ft in (j or {}).get("features", []):
        p, g = ft.get("properties") or {}, (ft.get("geometry") or {}).get("coordinates") or []
        if len(g) >= 2: sites["USGS-" + str(p.get("monitoring_location_number") or ft.get("id", "").split("-", 1)[-1])] = (g[1], g[0])
    log("usgs sites in box:", len(sites))
    n = 0
    with open(os.path.join(OUT, "usgs.csv"), "w", newline="") as f:
        w = csv.writer(f); w.writerow(["site", "lat", "lon", "date", "param", "value"])
        for pc in ("00010", "00095"):
            for y in range(Y0, Y1 + 1):
                url, params = WD % "daily", dict(bbox="%s,%s,%s,%s" % BOX, parameter_code=pc, statistic_id="00003",
                                                 time=f"{y}-01-01/{y}-12-31", limit=10000, f="json")
                while url:
                    j = get(url, params, headers=UH)
                    if not j: break
                    for ft in j.get("features", []):
                        p = ft.get("properties") or {}; g = (ft.get("geometry") or {}).get("coordinates") or [None, None]
                        mid = p.get("monitoring_location_id")
                        la, lo = (g[1], g[0]) if g[0] is not None else sites.get(mid, (None, None))
                        if p.get("value") not in (None, ""):
                            w.writerow([mid, la, lo, p.get("time"), pc, p.get("value")]); n += 1
                    nxt = [l["href"] for l in j.get("links", []) if l.get("rel") == "next"]
                    url, params = (nxt[0], None) if nxt else (None, None)
                    time.sleep(0.5)
                log("usgs", pc, y, "rows so far", n)
        for site in ("07374000", "07381600"):     # Mississippi at Baton Rouge, Atchafalaya at Morgan City: gage height
            url, params = WD % "daily", dict(monitoring_location_id="USGS-" + site, parameter_code="00065", statistic_id="00003",
                                             time=f"{Y0}-01-01/{Y1}-12-31", limit=10000, f="json")
            while url:
                j = get(url, params, headers=UH)
                if not j: break
                for ft in j.get("features", []):
                    p = ft.get("properties") or {}
                    w.writerow(["USGS-" + site, "", "", p.get("time"), "00065", p.get("value")])
                nxt = [l["href"] for l in j.get("links", []) if l.get("rel") == "next"]
                url, params = (nxt[0], None) if nxt else (None, None)
            log("usgs stage", site, "done")

# ---------------------------------------------------------------- NOAA CO-OPS
COOPS = "https://api.tidesandcurrents.noaa.gov/api/prod/datagetter"
MD = "https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations.json"

def in_box(s):
    return BOX[0] <= s["lng"] <= BOX[2] and BOX[1] <= s["lat"] <= BOX[3]

def coops():
    with open(os.path.join(OUT, "coops.csv"), "w", newline="") as f:
        w = csv.writer(f); w.writerow(["station", "lat", "lon", "date", "product", "value"])
        for typ, prod in (("watertemp", "water_temperature"),):
            st = [s for s in (get(MD, dict(type=typ)) or {}).get("stations", []) if in_box(s)]
            log("coops", typ, "stations:", len(st), [s["id"] for s in st])
            for s in st:
                rows = 0
                for y in range(Y0, Y1 + 1):
                    txt = get(COOPS, dict(product=prod, station=s["id"], begin_date=f"{y}0101", end_date=f"{y}1231",
                                          interval="h", units="english", time_zone="lst", format="csv",
                                          application="oceancast_backfill"), raw=True)
                    if not txt or "Error" in txt[:200]: continue
                    acc = defaultdict(list)
                    for line in txt.splitlines()[1:]:
                        parts = line.split(",")
                        try: acc[parts[0][:10]].append(float(parts[1]))
                        except (ValueError, IndexError): pass
                    for d, v in acc.items():
                        if len(v) >= 12: w.writerow([s["id"], s["lat"], s["lng"], d, prod, round(sum(v) / len(v), 3)]); rows += 1
                    time.sleep(0.3)
                log("coops", prod, s["id"], "days", rows)

def tides():
    allst = [s for s in (get(MD, dict(type="tidepredictions")) or {}).get("stations", []) if in_box(s)]
    d2 = lambda s, la, lo: (s["lat"] - la) ** 2 + ((s["lng"] - lo) * 0.87) ** 2
    pick = {min(allst, key=lambda s: d2(s, la, lo))["id"] for la, lo, _ in SPOTS.values()} if allst else set()
    st = [s for s in allst if s["id"] in pick]
    log("tide prediction stations:", len(allst), "using", sorted(pick))
    with open(os.path.join(OUT, "tides.csv"), "w", newline="") as f:
        w = csv.writer(f); w.writerow(["station", "lat", "lon", "date", "range_ft"])
        for s in st:
            for y in range(Y0, Y1 + 1):
                j = get(COOPS, dict(product="predictions", station=s["id"], begin_date=f"{y}0101", end_date=f"{y}1231",
                                    interval="hilo", datum="MLLW", units="english", time_zone="lst", format="json",
                                    application="oceancast_backfill"))
                acc = defaultdict(list)
                for p in (j or {}).get("predictions", []):
                    try: acc[p["t"][:10]].append(float(p["v"]))
                    except (KeyError, ValueError): pass
                for d, v in acc.items():
                    if len(v) >= 2: w.writerow([s["id"], s["lat"], s["lng"], d, round(max(v) - min(v), 2)])
                time.sleep(0.3)
            log("tides", s["id"], "done")

if __name__ == "__main__":
    for step in sys.argv[2:] or ["coops", "tides", "usgs", "weather"]:
        try:
            globals()[step]()
        except Exception as e:                    # keep going: one failed source shouldn't lose the others
            log("STEP FAILED", step, repr(e))
    LOG.close()
