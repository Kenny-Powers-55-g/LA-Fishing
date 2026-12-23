"""Offshore buoys, NWS alerts, rivers and water level.

Part of the ingestion worker; see ingest.py for usage."""
import threading
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta

from .config import APP, log, STALE_MIN, UTC
from .net import _NOT_FOUND, f_from_c, fnum, get_json, get_text, miles, parse_gmt
from .gauges import COOPS, nearest, parse_iso, tide_keep, tide_kept, wd_items
from .weather import _om_prefetched, MAR_PARAMS, OM_MARINE


# ---------------------------------------------------------------- offshore + alerts
def marine(lat, lon, now):
    """Modeled sea surface temp, waves and current (Open-Meteo Marine). A model, not a buoy."""
    j = _om_prefetched("mar", lat, lon) or get_json(OM_MARINE, dict(latitude=lat, longitude=lon, **MAR_PARAMS))
    try:
        H = j["hourly"]
        times = [datetime.fromisoformat(a).replace(tzinfo=UTC) for a in H["time"]]
        def col(key, f):
            return [None if x is None else f(x) for x in (H.get(key) or [None] * len(times))]
        out = {"sst": col("sea_surface_temperature", f_from_c), "wave": col("wave_height", lambda m: m * 3.28084),
               "cur": col("ocean_current_velocity", lambda k: k * 0.539957)}   # km/h -> knots
    except (TypeError, KeyError, ValueError):
        return None
    idx = {t: i for i, t in enumerate(times)}
    out["idx"] = idx
    nh = now.replace(minute=0, second=0, microsecond=0)
    at = lambda key, t: (out[key][idx[t]] if t in idx else None)
    s0, s1 = at("sst", nh), at("sst", nh - timedelta(hours=24))
    out["now"] = {"sst": s0, "sst_d24": None if s0 is None or s1 is None else s0 - s1,
                  "wave": at("wave", nh), "cur": at("cur", nh)}
    return out

# How far away a gauge or buoy can be and still count as "at" a spot. Salinity changes fast across
# the marsh, so a gauge 30 miles off says little about a spot; offshore, a buoy past 30 miles is often
# in different weather (the Galveston buoy is no guide to Cameron), and the marine forecast at the spot
# itself is the better fallback. A missing reading lowers the score's data rating instead of misleading it.
SAL_RADIUS_MI = 20
TEMP_RADIUS_MI = 30
BUOY_RADIUS_MI = 30

def near_buoys(spot, cache, radius_mi=BUOY_RADIUS_MI, limit=6):
    """Nearest active NDBC stations with weather sensors (buoys and platforms)."""
    with _BUOY_LOCK:                          # one download of the station list per run
        if not cache.get("buoys"):            # never keep an empty list: that was a failed download
            cache["buoys"] = buoy_list()
        if cache.get("deadbuoys") and not cache.get("deadbuoys_t"):
            cache["deadbuoys_t"] = datetime.now(UTC).isoformat()     # older saved lists had no date
        try:                                  # stations marked dead get another chance after a week
            if (datetime.now(UTC) - parse_iso(cache.get("deadbuoys_t"))).days >= 7:
                cache["deadbuoys"], cache["deadbuoys_t"] = [], None
        except (TypeError, ValueError):
            pass
    dead = set(cache.get("deadbuoys") or [])          # stations with no realtime data file
    near = [(i, round(miles(spot["lat"], spot["lon"], la, lo))) for i, la, lo in cache["buoys"] if i not in dead]
    return sorted([x for x in near if x[1] <= radius_mi], key=lambda x: x[1])[:limit]

_BUOY_LOCK = threading.Lock()

def buoy_list():
    st = []
    try:
        for e in ET.fromstring(get_text("https://www.ndbc.noaa.gov/activestations.xml")).iter("station"):
            if e.get("met") == "y" and fnum(e.get("lat")) is not None and fnum(e.get("lon")) is not None:
                st.append((e.get("id"), fnum(e.get("lat")), fnum(e.get("lon"))))
    except (ET.ParseError, TypeError) as e:
        log.warning("NDBC station list problem: %s", e)
    return st

def buoy_obs(sid):
    """Latest sea temp, waves, wind and pressure trend from an NDBC realtime2 file."""
    url = f"https://www.ndbc.noaa.gov/data/realtime2/{sid}.txt"
    txt = get_text(url, quiet_404=True)
    if txt is None:
        # None = the station has no realtime file (404) and can be skipped for a while;
        # {} = it didn't answer this time, which says nothing about tomorrow
        return None if url in _NOT_FOUND else {}
    lines = [l.split() for l in txt.splitlines() if l.strip()]
    if len(lines) < 3 or not lines[0][0].startswith("#"):
        return {}
    cols, rows, out = [c.lstrip("#") for c in lines[0]], lines[2:], {}     # newest row first
    def val(r, name):
        i = cols.index(name) if name in cols else None
        return fnum(r[i]) if i is not None and i < len(r) and r[i] != "MM" else None
    def when(r):
        return datetime(int(r[0]), int(r[1]), int(r[2]), int(r[3]), int(r[4]), tzinfo=UTC)
    def latest(name):
        for r in rows[:48]:
            v = val(r, name)
            if v is not None:
                return when(r), v
        return None
    def series(name):
        return [(when(r), val(r, name)) for r in rows if val(r, name) is not None]
    try:
        w = latest("WTMP")
        if w:
            out["temp_f"] = (f_from_c(w[1]), w[0], None)
            ref = nearest(series("WTMP"), w[0] - timedelta(hours=24), timedelta(minutes=90))
            if ref is not None:
                out["temp_d24"] = ((w[1] - ref) * 9 / 5, w[0], None)
        w = latest("WVHT")
        if w:
            out["wave"] = (w[1] * 3.28084, w[0], None)
        w = latest("WSPD")
        if w:
            out["wind_mph"] = (w[1] * 2.23694, w[0], None)
        w = latest("PRES")
        if w:
            ref = nearest(series("PRES"), w[0] - timedelta(hours=3), timedelta(minutes=45))
            if ref is not None:
                d = w[1] - ref
                out["pres"] = ("Falling" if d <= -1.0 else "Rising" if d >= 1.0 else "Steady", w[0], None)
    except (ValueError, IndexError) as e:
        log.warning("buoy %s parse problem: %s", sid, e)
    return out

# ---------------------------------------------------------------- rivers and water level
# NWS river gauges (National Water Prediction Service). Mississippi stage drives clarity and
# salinity around the delta and, through the Bonnet Carre Spillway, Lake Pontchartrain;
# the Atchafalaya does the same for the basin, Morgan City and Terrebonne.
NWPS = "https://api.water.noaa.gov/nwps/v1/gauges/%s"
RIVERS = {
    "miss": {"lid": "NORL1", "name": "Mississippi River at New Orleans (Carrollton)"},
    "atch": {"lid": "MCGL1", "name": "Atchafalaya River at Morgan City",
             "also": {"lid": "SMML1", "name": "Atchafalaya River at Simmesport"}},
}
SPILLWAY_WATCH_FT = 16.0      # Carrollton stage where the Corps starts preparing the Bonnet Carre Spillway

def river_gauge(lid, now):
    """Latest stage, 24 h change, forecast crest and flood thresholds for one NWS gauge."""
    meta = get_json(NWPS % lid, tries=2)
    sf = get_json(NWPS % lid + "/stageflow", tries=2)
    try:
        obs = (meta or {}).get("status", {}).get("observed", {})
        stage = fnum(obs.get("primary"))
        if stage is None or stage <= -900:
            return None
        cats = (meta.get("flood") or {}).get("categories") or {}
        lvl = {k: fnum((cats.get(k) or {}).get("stage")) for k in ("action", "minor", "moderate", "major")}
        lvl = {k: v for k, v in lvl.items() if v is not None and v > -900}
        def series(kind):
            out = []
            for d in ((sf or {}).get(kind) or {}).get("data") or []:
                v = fnum(d.get("primary"))
                try:
                    t = parse_iso(d.get("validTime"))
                except (TypeError, ValueError):
                    continue
                if v is not None and v > -900:
                    out.append((t, v))
            return sorted(out)
        o, f = series("observed"), series("forecast")
        t_obs = parse_iso(obs.get("validTime")) if obs.get("validTime") else (o[-1][0] if o else now)
        ref = nearest(o, t_obs - timedelta(hours=24), timedelta(hours=3)) if o else None
        d24 = None if ref is None else round(stage - ref, 2)
        future = [(t, v) for t, v in f if t > now]
        crest = max(future, key=lambda x: x[1]) if future else None
        trend = None if d24 is None else "Rising" if d24 >= 0.15 else "Falling" if d24 <= -0.15 else "Steady"
        flow = fnum(obs.get("secondary"))
        return {"lid": lid, "stage": round(stage, 2), "time": t_obs.isoformat(),
                "flow_kcfs": None if flow is None or flow <= -900 else round(flow),
                "category": obs.get("floodCategory"), "d24": d24, "trend": trend, "levels": lvl,
                "crest": None if not crest else {"stage": round(crest[1], 2), "time": crest[0].isoformat()},
                "url": f"https://water.noaa.gov/gauges/{lid.lower()}"}
    except (AttributeError, TypeError, ValueError, KeyError) as e:
        log.warning("river gauge %s problem: %s", lid, e)
        return None

def rivers(now):
    """All river gauges once per run. Adds a Bonnet Carre spillway watch for the Mississippi."""
    out = {}
    for key, r in RIVERS.items():
        g = river_gauge(r["lid"], now)
        if not g:
            continue
        g["name"] = r["name"]
        if "also" in r:
            g2 = river_gauge(r["also"]["lid"], now)
            if g2:
                g2["name"] = r["also"]["name"]
                g["upstream"] = g2
        if key == "miss":
            try:
                g["flow_br"] = miss_flow(now)
            except Exception as e:               # never lose the river gauge over the flow reading
                log.warning("Mississippi flow problem: %s", e)
            crest = (g.get("crest") or {}).get("stage") or 0
            g["spillway_watch"] = max(g["stage"], crest) >= SPILLWAY_WATCH_FT
        out[key] = g
    return out

# Mississippi flow at Baton Rouge (USGS 07374000), compared with the normal for the month: offshore catch per trip
# in LA Creel (2019-2025) is lower for yellowfin and about double for mahi in high-river months. Normals are the
# geometric mean of daily flow by month, 2019-2025, in thousands of cubic feet per second.
MISS_FLOW_SITE = "07374000"
MISS_FLOW_NORMAL_KCFS = (581, 703, 865, 917, 868, 699, 498, 368, 262, 237, 277, 316)

def miss_flow(now):
    """Latest Mississippi discharge at Baton Rouge and its ratio to the month's normal, or None."""
    feats = wd_items("continuous", dict(monitoring_location_id=f"USGS-{MISS_FLOW_SITE}", parameter_code="00060",
                                        time="P1D", skipGeometry="true", limit=1000))
    pts = []
    for f in feats or []:
        p = f.get("properties") or {}
        x = fnum(p.get("value"))
        try:
            t = parse_iso(p.get("time"))
        except (TypeError, ValueError):
            continue
        if x is not None and x > 0:
            pts.append((t, x))
    if not pts:
        return None
    t, x = max(pts)
    if now - t > timedelta(days=3):
        return None
    normal = MISS_FLOW_NORMAL_KCFS[now.month - 1]
    return {"kcfs": round(x / 1000), "normal_kcfs": normal, "ratio": round(x / 1000 / normal, 2), "time": t.isoformat()}

def river_index(g):
    """River level as a share of flood stage (action stage if no flood stage), plus trend."""
    if not g:
        return None
    top = g["levels"].get("minor") or g["levels"].get("action")
    if not top:
        return None
    pct = round(100 * g["stage"] / top)
    return {"pct": pct, "trend": g.get("trend") or "Steady",
            "txt": f'{g["stage"]} ft ({pct}% of flood stage), {(g.get("trend") or "steady").lower()}'}

SIX = timedelta(minutes=6)

def six_minute_tide(station, t, cache):
    """Predicted tide (ft) at a station at time t, from the day's 6-minute predictions. They're fetched once a UTC
    day per station (00:00 to 01:00 the next day) and kept in the station cache ("tidepred"), instead of a
    two-hour window every hour."""
    day = t.date().isoformat()
    e = tide_kept(cache, "six", station)
    if not (e and e.get("day") == day):
        d0 = datetime(t.year, t.month, t.day)
        pr = get_json(COOPS, dict(station=station, product="predictions", datum="MLLW", interval="6",
                                  begin_date=d0.strftime("%Y%m%d %H:%M"), end_date=(d0 + timedelta(hours=25)).strftime("%Y%m%d %H:%M"),
                                  units="english", time_zone="gmt", format="json", application=APP))
        try:
            pts = [(parse_gmt(p["t"]), fnum(p["v"])) for p in (pr or {}).get("predictions", [])]
        except (TypeError, KeyError, ValueError):
            pts = []
        if len(pts) < 2 or any(b[0] - a[0] != SIX for a, b in zip(pts, pts[1:])):
            return None                                  # nothing, or not an even 6-minute series: no reading
        e = {"day": day, "t0": pts[0][0].strftime("%Y-%m-%d %H:%M"), "v": [p[1] for p in pts]}
        tide_keep(cache, "six", station, e)
    try:
        i = round((t - parse_gmt(e["t0"])) / SIX)
        if 0 <= i < len(e["v"]) and abs(t - parse_gmt(e["t0"]) - i * SIX) <= timedelta(minutes=10):
            return e["v"][i]
    except (TypeError, KeyError, ValueError):
        pass
    return None

def water_level_anomaly(station, now, cache):
    """Observed water level minus the predicted tide (ft) at a CO-OPS station: what wind and
    river are doing to the water right now. Positive = higher than the tide tables."""
    key = ("wl", station)
    if key in cache:
        return cache[key]
    out = None
    obs = get_json(COOPS, dict(station=station, product="water_level", datum="MLLW", date="latest",
                               units="english", time_zone="gmt", format="json", application=APP))
    try:
        d = obs["data"][-1]
        t, v = parse_gmt(d["t"]), fnum(d["v"])
        if v is not None and now - t <= timedelta(minutes=STALE_MIN):
            p = six_minute_tide(station, t, cache)
            if p is not None:
                out = (round(v - p, 2), t)
    except (TypeError, KeyError, IndexError, ValueError):
        pass
    cache[key] = out
    return out

# All spots' alerts in one request. Asking weather.gov once per spot cost 114 requests an hour. Instead each spot's
# NWS zones (land, county, fire weather, coastal or offshore marine) are looked up once and kept in the station
# cache ("azones"), and one request (ALERT_CHUNK zones at a time) asks for every active alert in those zones. An
# alert with its own shape (a warning polygon) counts at a spot only if the spot is inside it, as weather.gov's
# point search does; one without counts in every zone it lists.
ALERT_CHUNK = 80
ALERTS_URL = "https://api.weather.gov/alerts/active"

def alert_zones(spot, cache):
    """NWS zone ids at a spot (looked up once, cached), [] if none, None if weather.gov didn't answer."""
    key = ("azones", spot["id"])
    if key in cache:
        return cache[key]
    j = get_json("https://api.weather.gov/zones", dict(point=f"{spot['lat']:.4f},{spot['lon']:.4f}"), tries=2,
                 headers={"Accept": "application/geo+json"})
    if j is None:
        return None
    ids = sorted({(f.get("properties") or {}).get("id") for f in j.get("features") or []} - {None})
    cache[key] = ids
    return ids

def _in_ring(x, y, ring):
    c = False
    for i in range(len(ring)):
        (x1, y1), (x2, y2) = ring[i][:2], ring[i - 1][:2]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            c = not c
    return c

def in_geometry(lat, lon, g):
    """True when (lat, lon) is inside a GeoJSON Polygon or MultiPolygon."""
    try:
        polys = [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"] if g["type"] == "MultiPolygon" else []
        return any(_in_ring(lon, lat, p[0]) and not any(_in_ring(lon, lat, h) for h in p[1:]) for p in polys if p)
    except (KeyError, TypeError, IndexError, ZeroDivisionError):
        return False

SEVERITY = {"Extreme": 0, "Severe": 1, "Moderate": 2, "Minor": 3}

def _alert_list(features):
    """Each event once, most severe first (NWS severity; weather.gov's order within a level), at most 5."""
    features = sorted(features, key=lambda f: SEVERITY.get((f.get("properties") or {}).get("severity"), 4))
    out, seen = [], set()
    for f in features:
        pr = f.get("properties", {})
        if pr.get("event") and pr["event"] not in seen:
            seen.add(pr["event"])
            out.append({"event": pr["event"], "severity": pr.get("severity"), "ends": pr.get("ends") or pr.get("expires")})
    return out[:5]

def prefetch_alerts(spots, cache):
    """Fill cache[("alerts", spot id)] for every spot from one request (per ALERT_CHUNK zones). Spots whose zones
    couldn't be looked up are left out; collect then asks weather.gov for that spot alone, as before."""
    from concurrent.futures import ThreadPoolExecutor
    todo = [s for s in spots if s.get("lat") is not None]
    with ThreadPoolExecutor(max_workers=4) as ex:             # only slow the first time: zones are kept
        zones = dict(zip([s["id"] for s in todo], ex.map(lambda s: alert_zones(s, cache), todo)))
    allz = sorted({z for v in zones.values() if v for z in v})
    feats = []
    for i in range(0, len(allz), ALERT_CHUNK):
        j = get_json(ALERTS_URL, dict(zone=",".join(allz[i:i + ALERT_CHUNK])), tries=2)
        if j is None:
            return                               # unknown this run: collect asks per spot (or reports None)
        feats += j.get("features") or []
    uniq, ids = [], set()
    for f in feats:                              # an alert can come back in two chunks
        k = f.get("id") or (f.get("properties") or {}).get("id")
        if k not in ids:
            ids.add(k)
            uniq.append(f)
    for s in spots:
        zs = zones.get(s["id"])
        if zs is None:
            continue
        mine = []
        for f in uniq:
            g = f.get("geometry")
            if g:
                if in_geometry(s["lat"], s["lon"], g):
                    mine.append(f)
            elif set(zs) & {str(z).rsplit("/", 1)[-1] for z in (f.get("properties") or {}).get("affectedZones") or []}:
                mine.append(f)
        cache[("alerts", s["id"])] = _alert_list(mine)

def spot_alerts(spot, cache):
    """The spot's alerts from prefetch_alerts, or weather.gov's point search when the prefetch couldn't cover it."""
    key = ("alerts", spot["id"])
    return cache[key] if key in cache else get_alerts(spot["lat"], spot["lon"])

def get_alerts(lat, lon):
    """Active National Weather Service alerts at a point (land or marine zone). None = unknown."""
    j = get_json("https://api.weather.gov/alerts/active", dict(point=f"{lat:.4f},{lon:.4f}"), tries=2)
    if j is None:
        return None
    return _alert_list(j.get("features", []))
