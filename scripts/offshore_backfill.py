#!/usr/bin/env python3
"""Daily offshore condition history for OceanCast's 23 offshore spots, 2014-2025, built the way ingest.py builds
the live readings, for the offshore full-score test (research/experiments-2026-12.md, Offshore).

Run on a computer with ordinary internet access (Python 3.8+, standard library only):

    python3 scripts/offshore_backfill.py --probe       # 1-2 minutes: which data servers answer, and their date ranges
    python3 scripts/offshore_backfill.py               # the download; resumable, safe to stop and start again
    python3 scripts/offshore_backfill.py --pack        # writes offshore_history.json.gz (also done at the end of a run)

Downloads go to offshore_cache/ next to where you run it (one small file per source, spot and year), so a stopped
run picks up where it left off. Expect a few hundred MB of downloads and roughly 30-90 minutes, most of it sea
temperature. Send back offshore_history.json.gz (a few MB).

Readings, per spot and day (ingest.py's function in brackets):
  sst_f, sbreak, sst_range  satellite sea temperature around the spot, +/-0.25 deg at ~0.05 deg cells: temperature at the
                            nearest cell (F), steepest change between neighbouring cells (F per mile), warm-cool range (F)
                            [sat_sst]
  ssh_edge, sla             satellite sea height, +/-0.75 deg at 0.25 deg: steepest change (cm per mile) and the anomaly at the
                            spot (cm, mean of cells within 0.3 deg) [sat_ssh_edge]; gulf_sla is the Gulf-wide mean
                            anomaly (24-29.5N, 95-84W, 1 deg sample) [gulf_mean_sla]
  chl                       satellite chlorophyll-a (mg/m3) at the spot's 0.25 deg point [sat_chlorophyll]
  wave, cur, msst           Open-Meteo Marine model at 18:00 UTC: wave height (ft), current (knots), sea temperature (F) [marine]
  wind, air, pres, rain     Open-Meteo archive (ERA5) at 18:00 UTC: wind (mph), air temperature (F), sea-level pressure (hPa),
                            rain in the 48 h before (in)
  miss_kcfs                 Mississippi daily flow at Baton Rouge, USGS 07374000 (thousand cfs) [miss_flow]
Sargassum weedlines are not rebuilt (no daily history in a simple form).
"""
import argparse, csv, gzip, io, json, math, os, sys, time, urllib.error, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta

SPOTS = {  # id: (lat, lon), from ingest.py SPOTS with "marine": True
    "off40": (28.5, -90.6), "off65": (28.15, -90.6), "off90": (27.8, -90.6), "off_west40": (29.2, -93.6),
    "off_west70": (28.8, -93.8), "off_barat40": (28.7, -89.95), "off_barat70": (28.25, -89.9), "off_delta40": (28.7, -89.2),
    "off_delta70": (28.2, -89.1), "off_deep": (27.4, -90.4), "midlump": (28.6375, -89.5568), "mc148": (28.7941, -89.1755),
    "bullwinkle": (27.8845, -90.9026), "eflower": (27.9095, -93.5974), "shipshoal": (28.915, -91.0712),
    "off_mainpass": (29.25, -88.75), "off_westdelta": (28.95, -89.75), "off_eugene": (28.6, -91.6),
    "off_vermilion": (28.8, -92.3), "off_cameron": (29.3, -93.3), "ewing": (28.1, -91.03), "sonnier": (28.33, -92.45),
    "off_mc_east": (28.5, -88.3)}
YEARS = range(2014, 2026)
CACHE = "offshore_cache"
UA = "OceanCast offshore backfill (github.com/Kenny-Powers-55-g/LA-Fishing)"

# Candidate ERDDAP datasets, tried in order; the first that answers and covers the year is used.
# (server, dataset id, variable, wanted cell size in degrees)
# Sea temperature: MUR first, because it covers every year back to 2002, so the temperature breaks come from one
# product throughout (a switch of product part-way would put a step into the history). The live site prefers the
# Geo-polar Blended set; it is the fallback here. Both are read at ~0.05 deg cells, as the live site reads Blended.
SST_SETS = [("https://coastwatch.pfeg.noaa.gov/erddap", "jplMURSST41", "analysed_sst", .05),
            ("https://upwell.pfeg.noaa.gov/erddap", "jplMURSST41", "analysed_sst", .05),
            ("https://coastwatch.noaa.gov/erddap", "noaacwBLENDEDsstDNDaily", "analysed_sst", .05),
            ("https://coastwatch.noaa.gov/erddap", "noaacwBLENDEDsstDLDaily", "analysed_sst", .05)]
SSH_SETS = [("https://coastwatch.noaa.gov/erddap", "noaacwBLENDEDsshDaily", "sla", .25)]
CHL_SETS = [("https://coastwatch.pfeg.noaa.gov/erddap", "nesdisVHNSQchlaDaily", "chlor_a", None),
            ("https://coastwatch.noaa.gov/erddap", "noaacwNPPVIIRSSQchlaDaily", "chlor_a", None),
            ("https://coastwatch.noaa.gov/erddap", "noaacwN20VIIRSchlaDaily", "chlor_a", None),
            ("https://polarwatch.noaa.gov/erddap", "noaacwN20VIIRSchlaDaily", "chlor_a", None),
            ("https://coastwatch.pfeg.noaa.gov/erddap", "nesdisVHNnoaa20chlaDaily", "chlor_a", None)]

def log(*a):
    print(datetime.now().strftime("%H:%M:%S"), *a, flush=True)

def get(url, tries=4, timeout=180):
    """GET text; retries on timeouts and server errors; raises RuntimeError with the server's message."""
    err = None
    for k in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.read().decode("utf8", "replace")
        except urllib.error.HTTPError as e:
            body = e.read(600).decode("utf8", "replace")
            err = f"HTTP {e.code}: {body.strip()[:300]}"
            if e.code in (400, 404):          # ERDDAP's answer for a bad query or no data: no point retrying
                break
        except Exception as e:                 # timeouts, resets
            err = f"{type(e).__name__}: {e}"
        time.sleep(3 * (k + 1))
    raise RuntimeError(err)

def miles(la1, lo1, la2, lo2):
    r = 3958.8; p1, p2 = math.radians(la1), math.radians(la2)
    a = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lo2 - lo1) / 2) ** 2
    return 2 * r * math.asin(min(1, math.sqrt(a)))

# ---------------------------------------------------------------- ERDDAP helpers
_INFO = {}
def info(server, ds):
    """Axis names, time coverage, latitude spacing and order for a griddap dataset."""
    if (server, ds) in _INFO: return _INFO[(server, ds)]
    out = None
    try:
        j = json.loads(get(f"{server}/info/{ds}/index.json", tries=2, timeout=60))
        cols = j["table"]["columnNames"]; rows = [dict(zip(cols, r)) for r in j["table"]["rows"]]
        dims = [r["Variable Name"] for r in rows if r["Row Type"] == "dimension"]
        att = lambda v, a: next((r["Value"] for r in rows if r["Variable Name"] == v and r["Attribute Name"] == a), None)
        tc0, tc1 = att("NC_GLOBAL", "time_coverage_start"), att("NC_GLOBAL", "time_coverage_end")
        if not tc0:                            # fall back to the time axis' actual_range (seconds since 1970)
            try:
                a, b = [float(x) for x in str(att("time", "actual_range")).split(",")]
                tc0, tc1 = (datetime.utcfromtimestamp(a).date().isoformat(), datetime.utcfromtimestamp(b).date().isoformat())
            except (TypeError, ValueError):
                pass
        lat = next((d for d in dims if d.lower().startswith("lat")), None)
        # ERDDAP lists each axis as a "dimension" row whose Value reads "nValues=..., evenlySpaced=..., averageSpacing=..."
        dval = next((str(r["Value"]) for r in rows if r["Row Type"] == "dimension" and r["Variable Name"] == lat), "")
        spacing = None
        for part in dval.split(","):
            if "averageSpacing" in part:
                try: spacing = float(part.split("=")[1].split()[0])
                except (IndexError, ValueError): pass
        lat_desc = spacing is not None and spacing < 0
        if spacing is None:
            try:
                a, b = [float(x) for x in str(att(lat, "actual_range")).split(",")]; lat_desc = a > b
            except (TypeError, ValueError):
                pass
        out = {"dims": dims, "t0": (tc0 or "")[:10], "t1": (tc1 or "")[:10], "lat_desc": lat_desc,
               "spacing": abs(spacing) if spacing else None}
    except Exception as e:
        out = {"error": str(e)[:200]}
    _INFO[(server, ds)] = out
    return out

def covers(inf, y):
    return inf and "error" not in inf and inf["t0"] and inf["t0"] <= f"{y}-12-31" and (not inf["t1"] or inf["t1"] >= f"{y}-01-01")

def griddap(server, ds, var, d0, d1, lat0, lat1, lon0, lon1, cell=None):
    """Rows (date, lat, lon, value) for a box and date range; handles altitude axes and descending latitude."""
    inf = info(server, ds)
    # ERDDAP refuses (404) a time range that starts before or ends after the dataset's coverage: clip to it
    if inf.get("t0") and d0 < inf["t0"]: d0 = inf["t0"]
    if inf.get("t1") and d1 > inf["t1"]: d1 = inf["t1"]
    stride = max(1, round(cell / inf["spacing"])) if cell and inf.get("spacing") else 1
    parts = []
    for d in inf["dims"]:
        dl = d.lower()
        if dl == "time": parts.append(f"[({d0}):1:({d1})]")
        elif dl.startswith("lat"): parts.append(f"[({lat1}):{stride}:({lat0})]" if inf["lat_desc"] else f"[({lat0}):{stride}:({lat1})]")
        elif dl.startswith("lon"): parts.append(f"[({lon0}):{stride}:({lon1})]")
        else: parts.append("[0]")              # altitude / depth / zlev: the single surface level
    q = f"{server}/griddap/{ds}.csv?{var}" + "".join(parts)
    txt = get(urllib.parse.quote(q, safe=":/?=&[]().,-_"))
    rd = csv.reader(io.StringIO(txt)); head = next(rd); next(rd, None)
    it = {n.lower(): i for i, n in enumerate(head)}
    ti = it["time"]; la = next(i for n, i in it.items() if n.startswith("lat")); lo = next(i for n, i in it.items() if n.startswith("lon"))
    vi = it[var.lower()]
    out = []
    for r in rd:
        try: v = float(r[vi])
        except (ValueError, IndexError): continue
        if math.isnan(v): continue
        out.append((r[ti][:10], round(float(r[la]), 3), round(float(r[lo]), 3), v))
    return out

def first_set(sets, y):
    for s in sets:
        if covers(info(s[0], s[1]), y): return s
    return None

def cached(name, fn):
    p = os.path.join(CACHE, name + ".json")
    if os.path.exists(p):
        with open(p) as f: return json.load(f)
    v = fn()
    tmp = p + ".tmp"
    with open(tmp, "w") as f: json.dump(v, f)
    os.replace(tmp, p)
    return v

# ---------------------------------------------------------------- per-source jobs (spot, year)
def by_day(rows):
    g = {}
    for d, la, lo, v in rows: g.setdefault(d, {})[(la, lo)] = v
    return g

def steepest(grid, scale):
    lats, lons = sorted({k[0] for k in grid}), sorted({k[1] for k in grid}); best = None
    for (la, lo), v in grid.items():
        i, k = lats.index(la), lons.index(lo)
        for la2, lo2 in ((lats[i + 1], lo) if i + 1 < len(lats) else (None, None), (la, lons[k + 1]) if k + 1 < len(lons) else (None, None)):
            v2 = grid.get((la2, lo2)) if la2 is not None else None
            if v2 is None: continue
            dist = miles(la, lo, la2, lo2)
            if dist > 0:
                g = abs(v2 - v) * scale / dist
                best = g if best is None or g > best else best
    return best

def job_sst(sid, y):
    lat, lon = SPOTS[sid]; s = first_set(SST_SETS, y)
    if not s: return {"src": None}
    d = .25
    rows = griddap(s[0], s[1], s[2], f"{y}-01-01", f"{y}-12-31", round(lat - d, 2), round(lat + d, 2), round(lon - d, 2), round(lon + d, 2), s[3])
    out = {"src": f"{s[1]}", "days": {}}
    for day, grid in by_day(rows).items():
        if len(grid) < 9: continue
        near = min(grid, key=lambda k: (k[0] - lat) ** 2 + (k[1] - lon) ** 2); vals = list(grid.values())
        c = grid[near]; c = c - 273.15 if c > 200 else c                      # a few sets store kelvin
        brk = steepest(grid, 1.8)
        out["days"][day] = [round(c * 1.8 + 32, 1), round(brk, 3) if brk is not None else None, round((max(vals) - min(vals)) * 1.8, 2)]
    return out

def job_ssh(sid, y):
    lat, lon = SPOTS[sid]; s = first_set(SSH_SETS, y)
    if not s: return {"src": None}
    d = .75
    rows = griddap(s[0], s[1], s[2], f"{y}-01-01", f"{y}-12-31", round(lat - d, 2), round(lat + d, 2), round(lon - d, 2), round(lon + d, 2))
    out = {"src": s[1], "days": {}}
    for day, grid in by_day(rows).items():
        e = steepest(grid, 100)
        if e is None or len(grid) < 9: continue
        near = [v for (la, lo), v in grid.items() if abs(la - lat) <= .3 and abs(lo - lon) <= .3]
        out["days"][day] = [round(e, 2), round(sum(near) / len(near) * 100, 1) if near else None]
    return out

def job_gulf(y):
    s = first_set(SSH_SETS, y)
    if not s: return {"src": None}
    inf = info(s[0], s[1]); sp = inf.get("spacing") or .25
    rows = griddap(s[0], s[1], s[2], f"{y}-01-01", f"{y}-12-31", 24.0, 29.5, -95.0, -84.0, 4 * sp)
    out = {"src": s[1], "days": {}}
    for day, grid in by_day(rows).items():
        v = list(grid.values())
        if len(v) >= 20: out["days"][day] = round(sum(v) / len(v) * 100, 1)
    return out

def job_chl(sid, y):
    lat, lon = SPOTS[sid]; la, lo = round(lat * 4) / 4, round(lon * 4) / 4
    out = {"src": None, "days": {}}
    for s in CHL_SETS:                       # sets cover different years: fill each day from the first that has it
        if not covers(info(s[0], s[1]), y): continue
        try:
            rows = griddap(s[0], s[1], s[2], f"{y}-01-01", f"{y}-12-31", la, la, lo, lo)
        except RuntimeError as e:
            log(f"  chlorophyll {s[1]} {sid} {y}: {e}"); continue
        n = 0
        for day, _, _, v in rows:
            if 0 < v < 80 and day not in out["days"]: out["days"][day] = round(v, 2); n += 1
        if n: out["src"] = (out["src"] + "+" if out["src"] else "") + s[1]
    return out

def om(url):
    return json.loads(get(url))

def job_marine(sid, y):
    lat, lon = SPOTS[sid]
    u = ("https://marine-api.open-meteo.com/v1/marine?" + urllib.parse.urlencode(dict(
        latitude=lat, longitude=lon, start_date=f"{y}-01-01", end_date=f"{y}-12-31", timezone="UTC",
        hourly="wave_height,sea_surface_temperature,ocean_current_velocity")))
    try: H = om(u)["hourly"]
    except RuntimeError as e: return {"error": str(e)[:200], "days": {}}
    out = {"days": {}}
    for i, t in enumerate(H["time"]):
        if not t.endswith("T18:00"): continue
        w, s, c = (H.get(k, [None] * len(H["time"]))[i] for k in ("wave_height", "sea_surface_temperature", "ocean_current_velocity"))
        out["days"][t[:10]] = [None if w is None else round(w * 3.28084, 1), None if s is None else round(s * 1.8 + 32, 1),
                               None if c is None else round(c * 0.539957, 2)]
    return out

def job_wx(sid, y):
    lat, lon = SPOTS[sid]
    u = ("https://archive-api.open-meteo.com/v1/archive?" + urllib.parse.urlencode(dict(
        latitude=lat, longitude=lon, start_date=f"{y - 1}-12-29", end_date=f"{y}-12-31", timezone="UTC",
        hourly="wind_speed_10m,temperature_2m,pressure_msl,precipitation", wind_speed_unit="mph",
        temperature_unit="fahrenheit", precipitation_unit="inch")))
    H = om(u)["hourly"]; T = H["time"]
    out = {"days": {}}
    for i, t in enumerate(T):
        if not t.endswith("T18:00") or not t.startswith(str(y)) or i < 48: continue
        rain = sum(x for x in H["precipitation"][i - 47:i + 1] if x is not None)
        out["days"][t[:10]] = [H["wind_speed_10m"][i], H["temperature_2m"][i], H["pressure_msl"][i], round(rain, 2)]
    return out

def job_river():
    urls = [("https://api.waterdata.usgs.gov/ogcapi/v1/collections/daily/items?" + urllib.parse.urlencode(dict(
                monitoring_location_id="USGS-07374000", parameter_code="00060", time="2013-12-01/2025-12-31", limit=10000, f="json")), "ogc"),
            ("https://waterservices.usgs.gov/nwis/dv/?format=json&sites=07374000&parameterCd=00060&startDT=2013-12-01&endDT=2025-12-31", "nwis")]
    for u, kind in urls:
        try:
            j = json.loads(get(u))
            out = {}
            if kind == "ogc":
                for f in j.get("features", []):
                    p = f["properties"]
                    if p.get("value") not in (None, ""): out[p["time"][:10]] = round(float(p["value"]) / 1000, 1)
            else:
                for v in j["value"]["timeSeries"][0]["values"][0]["value"]:
                    if float(v["value"]) >= 0: out[v["dateTime"][:10]] = round(float(v["value"]) / 1000, 1)
            if len(out) > 3000: return {"src": kind, "days": out}
            log(f"  river from {kind}: only {len(out)} days")
        except Exception as e:
            log(f"  river from {kind}: {str(e)[:200]}")
    return {"src": None, "days": {}}

# ---------------------------------------------------------------- run
def probe():
    log("Probing data servers (one small request each)...")
    for kind, sets in (("sea temperature", SST_SETS), ("sea height", SSH_SETS), ("chlorophyll", CHL_SETS)):
        for s in sets:
            inf = info(s[0], s[1])
            log(f"  {kind:15} {s[1]:28} {s[0]}: " + (f"ERROR {inf['error']}" if "error" in inf else f"{inf['t0']} to {inf['t1'] or 'now'}, cell {inf['spacing']}"))
    for name, fn in (("marine 2014", lambda: job_marine("off40", 2014)), ("weather 2014", lambda: job_wx("off40", 2014))):
        try:
            r = fn(); log(f"  {name}: {len(r['days'])} days" + (f" ({r['error']})" if r.get("error") else ""))
        except Exception as e:
            log(f"  {name}: ERROR {str(e)[:200]}")
    r = job_river(); log(f"  river: {len(r['days'])} days from {r['src']}")

def run(workers):
    os.makedirs(CACHE, exist_ok=True)
    cached("river", job_river)
    jobs = [(f"gulf_{y}", (lambda y=y: job_gulf(y))) for y in YEARS]
    for kind, fn in (("ssh", job_ssh), ("chl", job_chl), ("marine", job_marine), ("wx", job_wx), ("sst", job_sst)):
        jobs += [(f"{kind}_{sid}_{y}", (lambda fn=fn, sid=sid, y=y: fn(sid, y))) for sid in SPOTS for y in YEARS]
    todo = [(n, f) for n, f in jobs if not os.path.exists(os.path.join(CACHE, n + ".json"))]
    log(f"{len(jobs)} pieces, {len(jobs) - len(todo)} already done, {len(todo)} to fetch")
    done, failed = 0, []
    def one(nf):
        n, f = nf
        try: cached(n, f); return n, None
        except Exception as e: return n, str(e)[:300]
    with ThreadPoolExecutor(max_workers=workers) as ex:
        for n, err in ex.map(one, todo):
            done += 1
            if err: failed.append(n); log(f"  FAILED {n}: {err}")
            if done % 25 == 0 or done == len(todo): log(f"  {done}/{len(todo)} done")
    if failed:
        log(f"{len(failed)} pieces failed; run the same command again to retry them (finished pieces are kept).")
    pack()

def pack():
    def load(n):
        p = os.path.join(CACHE, n + ".json")
        return json.load(open(p)) if os.path.exists(p) else None
    days = [(date(2014, 1, 1) + timedelta(i)).isoformat() for i in range((date(2025, 12, 31) - date(2014, 1, 1)).days + 1)]
    out = {"meta": {"made": datetime.now().isoformat(timespec="seconds"), "script": "scripts/offshore_backfill.py", "sources": {}},
           "days": days, "spots": {}, "gulf_sla": {}, "miss_kcfs": (load("river") or {}).get("days", {})}
    for y in YEARS:
        g = load(f"gulf_{y}")
        if g: out["gulf_sla"].update(g.get("days", {})); out["meta"]["sources"][f"gulf_{y}"] = g.get("src")
    keys = {"sst": ["sst_f", "sbreak", "sst_range"], "ssh": ["ssh_edge", "sla"], "marine": ["wave", "msst", "cur"], "wx": ["wind", "air", "pres", "rain"]}
    missing = 0
    for sid, (lat, lon) in SPOTS.items():
        rec = {"lat": lat, "lon": lon}
        cols = {k: {} for ks in keys.values() for k in ks}; cols["chl"] = {}
        for y in YEARS:
            for kind, names in keys.items():
                d = load(f"{kind}_{sid}_{y}")
                if d is None: missing += 1; continue
                if d.get("src") is not None or kind in ("sst", "ssh"): out["meta"]["sources"].setdefault(f"{kind}_{y}", d.get("src"))
                for day, vals in (d.get("days") or {}).items():
                    for nm, v in zip(names, vals): cols[nm][day] = v
            d = load(f"chl_{sid}_{y}")
            if d is None: missing += 1
            else:
                cols["chl"].update(d.get("days") or {}); out["meta"]["sources"].setdefault(f"chl_{y}", d.get("src"))
        for nm, m in cols.items(): rec[nm] = [m.get(d) for d in days]
        out["spots"][sid] = rec
    out["meta"]["missing_pieces"] = missing
    with gzip.open("offshore_history.json.gz", "wt") as f: json.dump(out, f, separators=(",", ":"))
    log(f"wrote offshore_history.json.gz ({os.path.getsize('offshore_history.json.gz') / 1e6:.1f} MB; {missing} pieces missing)")

if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--probe", action="store_true", help="check the data servers and stop")
    ap.add_argument("--pack", action="store_true", help="only write offshore_history.json.gz from what is downloaded")
    ap.add_argument("--workers", type=int, default=3, help="parallel downloads (default 3; be gentle with NOAA servers)")
    a = ap.parse_args()
    if a.probe: probe()
    elif a.pack: pack()
    else: run(a.workers)
