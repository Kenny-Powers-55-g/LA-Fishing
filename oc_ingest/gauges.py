"""NOAA CO-OPS and USGS gauge readings.

Part of the ingestion worker; see ingest.py for usage."""
import threading, zlib
from datetime import date, datetime, timedelta

from .config import APP, log, USGS_KEY, UTC
from .net import f_from_c, fnum, get_json, get_text, miles, parse_gmt


# ---------------------------------------------------------------- CO-OPS
COOPS = "https://api.tidesandcurrents.noaa.gov/api/prod/datagetter"
MDAPI = "https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations/%s/products.json"

# Tide predictions kept between runs in the station cache: cache["tidepred"]["kind|station"] = {"day", ...}
_TIDE_LOCK = threading.Lock()

def tide_kept(cache, kind, station):
    with _TIDE_LOCK:
        return (cache.get("tidepred") or {}).get(f"{kind}|{station}")

def tide_keep(cache, kind, station, entry):
    with _TIDE_LOCK:
        cache.setdefault("tidepred", {})[f"{kind}|{station}"] = entry

def coops_latest(station, product):
    j = get_json(COOPS, dict(station=station, product=product, date="latest",
                             units="english", time_zone="gmt", format="json", application=APP))
    if not j or not j.get("data"):
        return None
    return j["data"][-1]

def nearest(points, target, tol):
    """Value of the (time, value) point closest to target, if within tol."""
    best = None
    for t, v in points:
        d = abs(t - target)
        if best is None or d < best[0]:
            best = (d, v)
    return best[1] if best and best[0] <= tol else None

def coops_source(station):
    out = {}
    j = get_json(COOPS, dict(station=station, product="water_temperature", date="recent",
                             units="english", time_zone="gmt", format="json", application=APP))
    pts = [(parse_gmt(d["t"]), fnum(d.get("v"))) for d in (j or {}).get("data", [])]
    pts = [(t, v) for t, v in pts if v is not None]
    if pts:
        t, v = pts[-1]
        out["temp_f"] = (v, t, None)
        ref = nearest(pts, t - timedelta(hours=24), timedelta(hours=1))
        if ref is not None:
            out["temp_d24"] = (v - ref, t, None)           # deg F change over 24 h
    d = coops_latest(station, "conductivity")            # mS/cm
    if d and fnum(d.get("v")) is not None:
        out["cond_ms"] = (fnum(d["v"]), parse_gmt(d["t"]), None)   # temp-correct later
    d = coops_latest(station, "wind")                    # knots with units=english
    if d and fnum(d.get("s")) is not None:
        out["wind_mph"] = (fnum(d["s"]) * 1.15078, parse_gmt(d["t"]), None)
    return out

# ---------------------------------------------------------------- USGS
USGS = "https://waterservices.usgs.gov/nwis/iv/"                     # legacy, retired Feb 22 2027
WD = "https://api.waterdata.usgs.gov/ogcapi/v1/collections/%s/items"  # replacement
USGS_CODES = "00010,00095,63680,00065,62614,62615,00300"   # water temp C, conductance uS/cm@25C, turbidity FNU,
                                                           # gage ft, lake elevation ft (NGVD, NAVD), dissolved oxygen mg/L

def wd_items(collection, params):
    """Features from the USGS Water Data API, or None if the request failed."""
    h = {"Accept": "application/json"}
    if USGS_KEY:
        h["X-Api-Key"] = USGS_KEY
    j = get_json(WD % collection, params, tries=2, timeout=25, headers=h)
    if not isinstance(j, dict):
        return None
    return j.get("features") or []

def parse_iso(s):
    t = datetime.fromisoformat(str(s).replace("Z", "+00:00"))
    return t if t.tzinfo else t.replace(tzinfo=UTC)

NO_SITES_RECHECK_D = 7     # an area with no gauge for a reading is asked again after this many days
SITES_RECHECK_D = 7        # a spot's list of nearby gauges is found again after this many days

def near_sites(spot, cache, pcode, radius_mi=50, limit=5):
    """Nearest active USGS sites reporting a parameter (00095 conductance, 00010 water temp)."""
    key, today = ("sites", spot["id"], pcode), datetime.now(UTC).date()
    # A list is found again every week, so a gauge that stops reporting drops out (the new service lists only
    # gauges that reported in the last 3 days). Until Dec 2026 lists were kept forever: two gauges that had stopped
    # (Mississippi Sound at St. Joseph Island Light in 2024, CRMS0061 in July 2026) were still asked every run.
    # Lists saved before then have no date: each gets one spread over the next week, so they aren't all redone
    # in the same run.
    dkey, old = ("sitesd", spot["id"], pcode), cache.get(key)
    if key in cache:
        if dkey not in cache:
            cache[dkey] = (today - timedelta(days=zlib.crc32(f"{spot['id']}{pcode}".encode()) % SITES_RECHECK_D)).isoformat()
        try:
            if (today - date.fromisoformat(str(cache[dkey]))).days < SITES_RECHECK_D:
                return old
        except ValueError:
            pass
    else:
        # "No gauge here" from the new service is remembered for a week (not forever, so a new gauge is found).
        # Without this, every run asked the old service as well, which is being slowed down before it retires:
        # it answered "none" too, but often only after a 20-second wait.
        nokey = ("nosites", spot["id"], pcode)
        try:
            if (today - date.fromisoformat(str(cache.get(nokey)))).days < NO_SITES_RECHECK_D:
                return []
        except ValueError:
            pass
    d = 0.8  # ~50 mi box
    # New API: newest value of every series in the box. Recent = active.
    feats = wd_items("latest-continuous", dict(
        bbox=f"{spot['lon']-d:.4f},{spot['lat']-d:.4f},{spot['lon']+d:.4f},{spot['lat']+d:.4f}",
        parameter_code=pcode, limit=500))
    if feats is None and old is not None:          # new service down: keep the old list, try again next run
        return old
    cache[dkey] = today.isoformat()
    if feats is not None and not feats:            # the new service answered: nothing reports this here
        cache[("nosites", spot["id"], pcode)] = today.isoformat()
        cache.pop(key, None); cache.pop(dkey, None)
        if old:
            log.info("%s: USGS %s gauges no longer reporting, dropped: %s", spot["id"], pcode, ", ".join(s for s, _ in old))
        return []
    if feats:
        have, found = {sid for k, sid in spot["water"] if k == "usgs"}, {}
        cutoff = datetime.now(UTC) - timedelta(days=3)
        for f in feats:
            p, g = f.get("properties") or {}, f.get("geometry") or {}
            mid = str(p.get("monitoring_location_id") or "")
            sid = mid.split("-", 1)[1] if "-" in mid else None
            xy = g.get("coordinates") or []
            try:
                fresh = parse_iso(p.get("time")) >= cutoff
            except (TypeError, ValueError):
                fresh = False
            if not sid or sid in have or len(xy) < 2 or not fresh:
                continue
            dist = miles(spot["lat"], spot["lon"], fnum(xy[1]), fnum(xy[0]))
            if dist <= radius_mi:
                found[sid] = min(round(dist), found.get(sid, 1e9))
        cache[key] = sorted(found.items(), key=lambda x: x[1])[:limit]
        if old is not None:
            gone = sorted({s for s, _ in old} - {s for s, _ in cache[key]})
            if gone:
                log.info("%s: USGS %s gauges no longer reporting, dropped: %s", spot["id"], pcode, ", ".join(gone))
        elif cache[key]:
            log.info("%s near USGS %s: %s", spot["id"], pcode, ", ".join(f"{s}({d}mi)" for s, d in cache[key]))
        return cache[key]
    txt = get_text("https://waterservices.usgs.gov/nwis/site/", dict(
        format="rdb", parameterCd=pcode, hasDataTypeCd="iv", siteStatus="active",
        bBox=f"{spot['lon']-d:.4f},{spot['lat']-d:.4f},{spot['lon']+d:.4f},{spot['lat']+d:.4f}"))
    if txt is None:
        return []                                 # both USGS services failed: try again next run, don't remember this
    out, have = [], {sid for k, sid in spot["water"] if k == "usgs"}
    rows = [l.split("\t") for l in (txt or "").splitlines() if l and not l.startswith("#")]
    if len(rows) > 2:
        h = rows[0]
        try:
            i_no, i_lat, i_lon = h.index("site_no"), h.index("dec_lat_va"), h.index("dec_long_va")
            for r in rows[2:]:                      # rows[1] is the column-width row
                if len(r) <= max(i_no, i_lat, i_lon):
                    continue
                la, lo = fnum(r[i_lat]), fnum(r[i_lon])
                if la is not None and lo is not None and r[i_no] not in have:
                    dist = miles(spot["lat"], spot["lon"], la, lo)
                    if dist <= radius_mi:
                        out.append((r[i_no], round(dist)))
        except (ValueError, IndexError) as e:
            log.warning("site list parse problem for %s: %s", spot["id"], e)
    cache[key] = sorted(out, key=lambda x: x[1])[:limit]
    if cache[key]:
        log.info("%s near USGS %s: %s", spot["id"], pcode, ", ".join(f"{s}({d}mi)" for s, d in cache[key]))
    return cache[key]

LEVEL_STEP = 0.2   # ft change over ~6 h that counts as Rising/Falling (adjust to taste)

def usgs_points(code, pts, out):
    """Turn one parameter's (time, value) points into readings."""
    if not pts:
        return
    pts.sort()
    t, x = pts[-1]
    if code == "00010":
        out["temp_f"] = (f_from_c(x), t, None)
        ref = nearest(pts, t - timedelta(hours=24), timedelta(hours=2))
        if ref is not None:
            out["temp_d24"] = ((x - ref) * 9 / 5, t, None)
    elif code == "00095":                        # uS/cm at 25 C
        out["cond_ms"] = (x / 1000.0, t, 25.0)
    elif code == "63680":
        out["turb_fnu"] = (x, t, None)
    elif code in ("00065", "62614", "62615"):    # gage height or lake elevation, ft: only the 6 h change is used
        ref = nearest(pts, t - timedelta(hours=6), timedelta(hours=1))
        if ref is not None:
            out["level_d6"] = (x - ref, t, None)
    elif code == "00300":                        # dissolved oxygen, mg/L
        out["do_mgl"] = (x, t, None)

def usgs_source(site):
    """Last 24 h from one USGS gauge: new API first, the legacy service as a fallback."""
    out = usgs_source_new(site)
    if out is None:
        out = usgs_source_legacy(site)
        if out:
            log.warning("USGS %s: new API gave nothing, used legacy waterservices (retired Feb 22 2027)", site)
    return out or {}

def usgs_source_new(site):
    feats = wd_items("continuous", dict(monitoring_location_id=f"USGS-{site}", parameter_code=USGS_CODES,
                                        time="P1D", skipGeometry="true", limit=10000))
    if not feats:
        return None
    by_code = {}                                  # code -> series id -> points
    for f in feats:
        p = f.get("properties") or {}
        if p.get("statistic_id") not in (None, "", "00011"):     # 00011 = instantaneous
            continue
        x = fnum(p.get("value"))
        try:
            t = parse_iso(p.get("time"))
        except (TypeError, ValueError):
            continue
        if x is None:
            continue
        by_code.setdefault(p.get("parameter_code"), {}).setdefault(p.get("time_series_id"), []).append((t, x))
    out = {}
    for code, series in by_code.items():
        # a gauge can have several sensors for one parameter: use the one reporting most recently
        usgs_points(code, max(series.values(), key=lambda s: max(t for t, _ in s)), out)
    return out or None

def usgs_source_legacy(site):
    j = get_json(USGS, dict(format="json", sites=site, siteStatus="all", period="P1D",
                            parameterCd=USGS_CODES), tries=1)
    out = {}
    try:
        for ts in j["value"]["timeSeries"]:
            code = ts["variable"]["variableCode"][0]["value"]
            nodata = ts["variable"]["noDataValue"]
            pts = []
            for v in ts["values"][0]["value"]:
                x = fnum(v["value"])
                if x is not None and x != nodata:
                    pts.append((datetime.fromisoformat(v["dateTime"]).astimezone(UTC), x))
            usgs_points(code, pts, out)
    except (TypeError, KeyError, ValueError, IndexError) as e:
        log.warning("USGS legacy parse problem for %s: %s", site, e)
    return out
