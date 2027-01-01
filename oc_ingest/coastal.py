"""Tidal currents, freshwater diversions, the dead zone, radar and NWS marine forecasts.

Part of the ingestion worker; see ingest.py for usage."""
import json, math, os, re, threading
from datetime import datetime, timedelta

from .config import APP, log, UTC
from .net import _NOT_FOUND, fnum, get_json, get_text, miles
from .gauges import COOPS, MDAPI, parse_iso, wd_items
from .places import arcgis_geojson, STATIC_DAYS
from .tropical import _inside, _paths, _rings


# ---------------------------------------------------------------- tidal currents (CO-OPS)
# Predicted flood/ebb speed and slack times at NOAA current stations near tidal spots. Moving
# water at the passes matters more to many fish than how high the tide is.
CUR_RADIUS_MI = 12
_CST_LOCK = threading.Lock()

def current_stations(cache):
    """All CO-OPS current-prediction stations along the Louisiana coast (looked up once, kept)."""
    with _CST_LOCK:
        if cache.get("cstations") is None:
            j = get_json(MDAPI.replace("/%s/products.json", ".json"), dict(type="currentpredictions", units="english"), tries=2)
            out = []
            for st in (j or {}).get("stations") or []:
                la, lo = fnum(st.get("lat")), fnum(st.get("lng"))
                if la is None or lo is None or not (28.4 <= la <= 30.6 and -94.0 <= lo <= -88.7):
                    continue
                out.append([str(st.get("id")), str(st.get("name") or st.get("id")), la, lo, st.get("currbin")])
            if j is not None:
                cache["cstations"] = out
            else:
                return []
        return cache["cstations"]

def current_station(spot, cache):
    """Nearest current-prediction station within CUR_RADIUS_MI of a tidal inshore spot, or None."""
    key = ("cstn", spot["id"])
    if key in cache:
        v = cache[key]
        return v if v else None
    st = current_stations(cache)
    if not st:
        return None
    best = min(([miles(spot["lat"], spot["lon"], la, lo), sid, nm, b] for sid, nm, la, lo, b in st), default=None)
    cache[key] = [best[1], best[2], round(best[0], 1), best[3]] if best and best[0] <= CUR_RADIUS_MI else []
    return cache[key] or None

def _cp_rows(j):
    """Prediction rows from a currents_predictions answer (the layout differs by interval)."""
    cp = (j or {}).get("current_predictions")
    if isinstance(cp, dict):
        cp = cp.get("cp")
    return cp if isinstance(cp, list) else []

def current_events(station, now, cache):
    """Max flood (+), max ebb (-) and slack (0) events for the next week, as [(time, knots, type)]."""
    sid, _, _, b = station
    key = ("cur", sid)
    if key in cache:
        return cache[key]
    params = dict(station=sid, product="currents_predictions", interval="MAX_SLACK", units="english",
                  time_zone="gmt", format="json", application=APP,
                  begin_date=(now - timedelta(hours=8)).strftime("%Y%m%d %H:%M"), range=180)
    if b not in (None, ""):
        params["bin"] = b
    out = []
    for r in _cp_rows(get_json(COOPS, params, tries=2)):
        try:
            t = datetime.strptime(str(r.get("Time")), "%Y-%m-%d %H:%M").replace(tzinfo=UTC)
        except ValueError:
            continue
        typ = str(r.get("Type") or "").lower()
        v = fnum(r.get("Velocity_Major"))
        if v is None:
            v = 0.0
        if typ.startswith("slack"):
            v, typ = 0.0, "slack"
        elif typ.startswith("ebb"):
            v, typ = -abs(v), "ebb"
        elif typ.startswith("flood"):
            v, typ = abs(v), "flood"
        else:
            typ = "flood" if v > 0 else "ebb" if v < 0 else "slack"
        out.append((t, round(v, 2), typ))
    out.sort()
    cache[key] = out
    return out

def current_at(events, t):
    """Signed current speed (knots, + flood) at time t, eased between the predicted events."""
    for (t0, v0, _), (t1, v1, _) in zip(events, events[1:]):
        if t0 <= t <= t1:
            f = (t - t0).total_seconds() / max((t1 - t0).total_seconds(), 1)
            return v0 + (v1 - v0) * (1 - math.cos(math.pi * f)) / 2
    return None

def tidal_current(spot, now, cache):
    """Current now plus the next events for the page, or None."""
    if spot.get("marine") or not spot.get("tide"):
        return None
    st = current_station(spot, cache)
    if not st:
        return None
    ev = current_events(st, now, cache)
    v = current_at(ev, now) if ev else None
    if v is None:
        return None
    return {"station": st[0], "name": st[1], "mi": st[2], "now": round(v, 2),
            "dir": "Flood" if v > 0.15 else "Ebb" if v < -0.15 else "Slack",
            "events": [{"t": t.isoformat(), "v": x, "type": k} for t, x, k in ev
                       if now - timedelta(hours=2) <= t <= now + timedelta(hours=36)][:12],
            "_ev": ev}

# ---------------------------------------------------------------- freshwater diversions
# Mississippi River water let into the estuaries. Each one freshens and muddies its basin.
DIVERSIONS = (
    {"id": "bonnet", "name": "Bonnet Carré Spillway", "affects": "Lake Pontchartrain and western Mississippi Sound",
     "spots": ["pont"], "sites": [], "bbox": (-90.52, 29.98, -90.30, 30.12), "open_cfs": 5000,
     "url": "https://www.mvn.usace.army.mil/Missions/Mississippi-River-Flood-Control/Bonnet-Carre-Spillway-Overview/"},
    {"id": "davis", "name": "Davis Pond Freshwater Diversion", "affects": "Lake Cataouatche, Lake Salvador and upper Barataria",
     "spots": ["barat"], "sites": ["295501090190400"], "open_cfs": 1000, "url": "https://coastal.la.gov/diversion-operations/"},
    {"id": "caern", "name": "Caernarvon Freshwater Diversion", "affects": "Breton Sound, Lake Lery and Black Bay",
     "spots": ["venice"], "sites": ["295124089542100"], "open_cfs": 1000, "url": "https://coastal.la.gov/diversion-operations/"},
)

def _flow(feats):
    best = None
    for f in feats or []:
        p = f.get("properties") or {}
        v = fnum(p.get("value"))
        try:
            t = parse_iso(p.get("time"))
        except (TypeError, ValueError):
            continue
        if v is not None and (best is None or t > best[1]):
            best = (v, t, str(p.get("monitoring_location_id") or ""))
    return best

def diversions(now, cache=None):
    """Latest discharge through each diversion from USGS (parameter 00060, cubic feet per second)."""
    out = {}
    for d in DIVERSIONS:
        best = None
        for site in d["sites"]:
            best = _flow(wd_items("latest-continuous", dict(monitoring_location_id=f"USGS-{site}", parameter_code="00060")))
            if best:
                break
        if not best and d.get("bbox"):
            b = d["bbox"]
            best = _flow(wd_items("latest-continuous", dict(bbox=",".join(map(str, b)), parameter_code="00060", limit=50)))
        rec = {"name": d["name"], "affects": d["affects"], "spots": d["spots"], "url": d["url"]}
        if best and now - best[1] <= timedelta(days=3):
            q = best[0]
            rec.update(cfs=round(q), time=best[1].isoformat(),
                       status="Open" if d["id"] == "bonnet" and q >= d["open_cfs"] else
                              "Flowing" if q >= d["open_cfs"] else "Low flow" if q > 50 else "Closed")
        else:
            rec.update(cfs=None, status="Unknown")
        if cache is not None:                    # remembered between runs in the station cache
            seen = cache.setdefault("div_open", {})
            if rec["status"] in ("Open", "Flowing") and d["id"] == "bonnet":
                seen[d["id"]] = now.isoformat()
            if seen.get(d["id"]):
                rec["last_open"] = seen[d["id"]]
        out[d["id"]] = rec
    return out

# ---------------------------------------------------------------- dead zone (hypoxia)
DEADZONE = "deadzone.json"
HYPOXIA_SERVICES = ("https://gis.ngdc.noaa.gov/arcgis/rest/services/Hypoxia/MapServer",
                    "https://gis.ncdc.noaa.gov/arcgis/rest/services/ms/hypoxia/MapServer")

def _layer_year(name):
    ys = [int(y) for y in re.findall(r"(?:19|20)\d\d", name or "")]
    return max(ys) if ys else None

# NOAA's map service has been offline since 2026 (404). LSU-LUMCON run the same summer cruise and post the map as a
# picture only, so each year's map is traced by hand (scripts/lumcon_trace.py) into this file, kept in the repo.
# the repository folder, one up from oc_ingest/
LUMCON_FILE = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "deadzone_lumcon.json")
LUMCON_PAGE = "https://gulfhypoxia.net/shelfwide-cruise-{year}/"

def _lumcon():
    try:
        with open(LUMCON_FILE) as f:
            d = json.load(f)
        return d if d.get("areas") and d.get("year") else None
    except (OSError, ValueError):
        return None

def _newest(*dzs):
    """The survey with the latest year (NOAA first on a tie: it's the published GIS layer)."""
    dzs = [d for d in dzs if d and d.get("areas")]
    return max(dzs, key=lambda d: d.get("year") or 0) if dzs else None

def deadzone(now, path=DEADZONE):
    """Newest bottom-oxygen (hypoxia) contours or areas: NOAA's Gulf Hypoxia Watch, or the LSU-LUMCON
    cruise map traced into deadzone_lumcon.json when that is newer (or NOAA is down).
    Refreshed weekly. Returns the parsed file (new or kept) or None."""
    try:
        with open(path) as f:
            old = json.load(f)
        if (now - parse_iso(old["generated"])).days < STATIC_DAYS:
            return _newest(old, _lumcon()) or old
    except (OSError, KeyError, ValueError, TypeError):
        old = None
    lum = _lumcon()
    for svc in HYPOXIA_SERVICES:
        info = get_json(svc, dict(f="json"), tries=2)
        layers = (info or {}).get("layers") or []
        cand = []
        for L in layers:
            nm = str(L.get("name") or "")
            gt = str(L.get("geometryType") or "")
            if L.get("subLayerIds") or not re.search(r"oxygen|contour|hypox|DO\b", nm, re.I):
                continue
            if gt and not any(k in gt for k in ("Polygon", "Polyline")):
                continue
            cand.append((_layer_year(nm) or 0, "Polygon" in gt, L.get("id"), nm))
        for yr, _poly, lid, nm in sorted(cand, reverse=True):
            feats = arcgis_geojson(f"{svc}/{lid}", bbox=(-95.0, 27.5, -88.0, 30.5), max_pages=3)
            if not feats:
                continue
            areas, lines = [], []
            for f in feats:
                g = f.get("geometry") or {}
                areas += _rings(g)
                lines += _paths(g)
            if not areas and not lines:
                continue
            out = {"generated": now.isoformat(), "layer": nm, "year": yr or None, "areas": areas, "lines": lines,
                   "source": "NOAA Gulf of Mexico Hypoxia Watch (summer survey)"}
            if lum and (lum.get("year") or 0) > (out["year"] or 0):
                break                                  # LUMCON's traced map is a newer survey
            with open(path + ".tmp", "w") as fh:
                json.dump(out, fh, separators=(",", ":"))
            os.replace(path + ".tmp", path)
            log.info("deadzone.json: %s (%d areas, %d lines)", nm, len(areas), len(lines))
            return out
    best = _newest(old, lum)
    if best is lum and lum:
        out = dict(lum, generated=now.isoformat())
        with open(path + ".tmp", "w") as fh:
            json.dump(out, fh, separators=(",", ":"))
        os.replace(path + ".tmp", path)
        log.info("deadzone.json: no newer NOAA layer; using the traced LSU-LUMCON %s cruise map", lum["year"])
        return out
    log.warning("deadzone.json: no hypoxia layer answered")
    return old

def lumcon_posted(year):
    """True if LUMCON's page for that year's cruise shows a bottom-oxygen map, False if not, None if unknown."""
    url = LUMCON_PAGE.format(year=year)
    txt = get_text(url, quiet_404=True)
    if txt is None:
        return False if url in _NOT_FOUND else None
    return bool(re.search(r"Bottom Dissolved Oxygen", txt, re.I))

def hypoxia_flag(spot, dz, now):
    """'Low' if an offshore spot sits inside this summer's measured low-oxygen area, 'OK' if
    outside it, None when there is no current-season survey to go by."""
    if not spot.get("marine") or not dz or not dz.get("areas"):
        return None
    if dz.get("year") != now.year or not 5 <= now.month <= 10:
        return None
    return "Low" if any(_inside(spot["lat"], spot["lon"], r) for r in dz["areas"]) else "OK"

# ---------------------------------------------------------------- NWS radar
# The time-stamped pictures the map draws (RADAR in app.js); its capabilities list the last two hours' times
RADAR_WMS = "https://opengeo.ncep.noaa.gov/geoserver/conus/conus_bref_qcd/ows"

# ---------------------------------------------------------------- NWS marine forecasts
def marine_zone(spot, cache):
    """NWS coastal or offshore marine zone id covering a spot (looked up once, cached)."""
    key = ("mzone", spot["id"])
    if key in cache:
        return cache[key][0] if isinstance(cache[key], (list, tuple)) else cache[key]
    for typ in ("coastal", "offshore"):
        j = get_json("https://api.weather.gov/zones", dict(type=typ, point=f"{spot['lat']:.4f},{spot['lon']:.4f}"),
                     tries=2, headers={"Accept": "application/geo+json"})
        fs = (j or {}).get("features") or []
        if fs:
            zid = (fs[0].get("properties") or {}).get("id")
            if zid:
                cache[key] = [zid, typ]
                return zid
        if j is None:
            return None                                # API down: try again next run
    cache[key] = [None, None]
    return None

def marine_forecast(zone, cache):
    """First few periods of the NWS marine forecast text for a zone."""
    key = ("mfc", zone)
    if key in cache:
        return cache[key]
    z = zone.lower()
    txt = None
    # Coastal and offshore zones sit in different folders. The zone type isn't passed in, so both are tried; a
    # "not found" in one folder is normal and is logged only if neither has the zone.
    for d in ("coastal", "offshore"):
        txt = get_text(f"https://tgftp.nws.noaa.gov/data/forecasts/marine/{d}/gm/{z}.txt", quiet_404=True)
        if txt and zone.upper() in txt.upper():
            break
        txt = None
    if txt is None:
        log.warning("NWS marine forecast for %s: not found in the coastal or offshore folders", zone)
    out = None
    if txt:
        lines = [l.rstrip() for l in txt.splitlines()]
        zi = next((i for i, l in enumerate(lines) if l.upper().startswith(zone.upper())), None)
        name = next((l.strip().rstrip("-").strip() for l in lines[zi + 1:zi + 4] if l.strip()), zone) if zi is not None else zone
        # Offshore products come from the hurricane center in Miami, so their time is Eastern
        issued = next((l.strip() for l in lines if re.search(r"^\d{3,4} [AP]M [CE][SD]T ", l.strip())), "")
        periods, cur = [], None
        for l in lines:
            if l.startswith(".") and not l.startswith("..") and "..." in l:     # ".TODAY...text" (not a "...HEADLINE...")
                if cur:
                    periods.append(cur)
                head, _, rest = l[1:].partition("...")
                cur = {"name": head.strip().title(), "text": rest.strip()}
            elif cur is not None and l.strip() and not l.startswith(("$$", "...")):
                cur["text"] += " " + l.strip()
            elif l.startswith("$$"):
                break
        if cur:
            periods.append(cur)
        headline = next((l.strip(". ") for l in lines if l.startswith("...") and l.rstrip().endswith("...")), None)
        out = {"zone": zone, "name": name, "issued": issued, "headline": headline,
               "periods": periods[:4],
               "url": f"https://forecast.weather.gov/shmrn.php?mz={z}"}
    cache[key] = out
    return out

# Warnings in NWS offshore zone forecasts (GMZ0xx). weather.gov's alert feed doesn't carry the offshore zones'
# gale, storm or hurricane-force warnings, so they are taken from the forecast headline instead.
OFF_WARN = re.compile(r"(HURRICANE FORCE WIND|HURRICANE|TROPICAL STORM|STORM|GALE) (WARNING|WATCH)|HAZARDOUS SEAS (WARNING|WATCH)")

def offshore_warnings(results, marine):
    """Add an offshore zone's warning headline to its spots' alerts (only GMZ0xx zones; coastal zones' warnings
    come through the alert feed already)."""
    for r in results:
        z = r.get("mzone") or ""
        fc = marine.get(z)
        if not z.upper().startswith("GMZ0") or not fc or not fc.get("headline"):
            continue
        m = OFF_WARN.search(fc["headline"].upper())
        if not m:
            continue
        ev = m.group(0).title()
        al = r.get("alerts")
        if al is None:
            al = r["alerts"] = []
        if not any(a.get("event", "").lower() == ev.lower() for a in al):
            al.insert(0, {"event": ev, "severity": "Severe", "ends": None, "source": "NWS offshore forecast " + z})
