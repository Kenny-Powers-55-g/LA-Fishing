"""Tropical storms from NHC.

Part of the ingestion worker; see ingest.py for usage."""
import json, os

from .config import log
from .net import miles
from .gauges import parse_iso
from .places import arcgis_geojson, point_of


# ---------------------------------------------------------------- tropical storms (NHC)
TROPICAL = "tropical.json"
NHC_MS = "https://mapservices.weather.noaa.gov/tropical/rest/services/tropical/NHC_tropical_weather/MapServer"
# Atlantic storm slots AT1..AT5 in that service: (forecast points, track, cone, watches/warnings)
NHC_SLOTS = ((6, 7, 8, 9), (32, 33, 34, 35), (58, 59, 60, 61), (84, 85, 86, 87), (110, 111, 112, 113))
NHC_OUTLOOK7 = 3          # seven-day potential development areas
# Louisiana coast, Sabine Pass to the Pearl River, for "is the coast in the cone" checks
LA_COAST = ((29.73, -93.85), (29.60, -92.80), (29.55, -92.30), (29.35, -91.40), (29.10, -90.70),
            (29.15, -90.10), (29.25, -89.60), (29.00, -89.30), (29.70, -89.40), (30.18, -89.60))
LA_BOX = (28.6, -94.1, 30.6, -88.7)     # lat_lo, lon_lo, lat_hi, lon_hi, for watches/warnings
GULF_BOX = (18.0, -98.0, 31.0, -80.5)
TROP_LEVELS = ("none", "far", "gulf", "near", "cone", "watch", "warning")
TROP_TYPES = {"HU": "Hurricane", "TS": "Tropical Storm", "TD": "Tropical Depression", "STS": "Subtropical Storm",
              "SD": "Subtropical Depression", "PTC": "Potential Tropical Cyclone", "PT": "Post-Tropical Cyclone",
              "MH": "Major Hurricane", "M": "Major Hurricane", "H": "Hurricane", "S": "Tropical Storm", "D": "Tropical Depression"}

def _prop(p, *names):
    """First non-empty attribute among names, ignoring case."""
    low = {str(k).lower(): v for k, v in (p or {}).items()}
    for n in names:
        v = low.get(n.lower())
        if v not in (None, "", " "):
            return v
    return None

def _num(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None

def _rings(geom, step_max=160):
    """Outer rings of a (multi)polygon as [[lat, lon], ...], thinned for the page."""
    if not geom:
        return []
    t, c = geom.get("type"), geom.get("coordinates") or []
    polys = [c] if t == "Polygon" else c if t == "MultiPolygon" else []
    out = []
    for poly in polys:
        ring = poly[0] if poly else []
        if len(ring) >= 3:
            step = max(1, len(ring) // step_max)
            out.append([[round(y, 3), round(x, 3)] for x, y in ring[::step]])
    return out

def _paths(geom):
    if not geom:
        return []
    t, c = geom.get("type"), geom.get("coordinates") or []
    paths = [c] if t == "LineString" else c if t == "MultiLineString" else []
    return [[[round(y, 3), round(x, 3)] for x, y in p] for p in paths if len(p) >= 2]

def _inside(lat, lon, ring):
    """Point in polygon (ray casting) for a ring of [lat, lon]."""
    hit, j = False, len(ring) - 1
    for i in range(len(ring)):
        (yi, xi), (yj, xj) = ring[i], ring[j]
        if (yi > lat) != (yj > lat) and lon < (xj - xi) * (lat - yi) / ((yj - yi) or 1e-12) + xi:
            hit = not hit
        j = i
    return hit

def _in_box(lat, lon, box):
    return box[0] <= lat <= box[2] and box[1] <= lon <= box[3]

def _storm(slot, now):
    """One active Atlantic storm from the NHC map service, or None if the slot is empty.
    Raises LookupError if the service didn't answer."""
    pts_id, trk_id, cone_id, ww_id = NHC_SLOTS[slot]
    pts = arcgis_geojson(f"{NHC_MS}/{pts_id}", max_pages=1, page=200)
    if pts is None:
        raise LookupError("NHC map service didn't answer")
    if not pts:
        return None
    rows = []
    for f in pts:
        p, ll = f.get("properties") or {}, point_of(f.get("geometry"))
        if ll:
            rows.append(dict(lat=round(ll[0], 2), lon=round(ll[1], 2), tau=_num(_prop(p, "tau", "fcstprd")) or 0,
                             kt=_num(_prop(p, "maxwind", "intensity")), label=_prop(p, "dvlbl", "tcdvlp", "stormtype"),
                             when=_prop(p, "datelbl", "fldatelbl", "validtime"), p=p))
    if not rows:
        return None
    rows.sort(key=lambda r: r["tau"])
    first = rows[0]["p"]
    name = str(_prop(first, "stormname", "storm_name", "name") or f"Storm AT{slot + 1}").title()
    typ = _prop(first, "stormtype", "tcdvlp", "dvlbl")
    typ = TROP_TYPES.get(str(typ).upper(), str(typ).title()) if typ else "Tropical cyclone"
    cone, track, ww = [], [], []
    for f in arcgis_geojson(f"{NHC_MS}/{cone_id}", max_pages=1) or []:
        cone += _rings(f.get("geometry"))
    for f in arcgis_geojson(f"{NHC_MS}/{trk_id}", max_pages=1) or []:
        track += _paths(f.get("geometry"))
    for f in arcgis_geojson(f"{NHC_MS}/{ww_id}", max_pages=1) or []:
        kind = str(_prop(f.get("properties"), "tcww", "type", "wwtype") or "").upper()
        for pth in _paths(f.get("geometry")):
            ww.append({"kind": kind, "path": pth})
    # How close does it come to Louisiana?
    best = None
    for r in rows:
        d = min(miles(r["lat"], r["lon"], a, b) for a, b in LA_COAST)
        if best is None or d < best[0]:
            best = (d, r)
    in_cone = any(_inside(a, b, ring) for ring in cone for a, b in LA_COAST)
    la_ww = [w["kind"] for w in ww if any(_in_box(a, b, LA_BOX) for a, b in w["path"])]
    if any(k in ("HWR", "TWR") or "WARN" in k for k in la_ww):
        level = "warning"
    elif la_ww:
        level = "watch"
    elif in_cone:
        level = "cone"
    elif best[0] <= 350:
        level = "near"
    elif any(_in_box(r["lat"], r["lon"], GULF_BOX) for r in rows):
        level = "gulf"
    else:
        level = "far"
    d, r = best
    kt = rows[0]["kt"]
    head = f"{typ} {name}" + (f" ({round(kt * 1.151)} mph)" if kt else "")
    closest = (f"closest forecast position about {round(d / 10) * 10:,} miles from the coast"
               + (f" in {round(r['tau'])} hours" if r["tau"] else " now"))
    text = {"warning": f"{head}: hurricane or tropical storm warnings cover part of the Louisiana coast. Stay off the water.",
            "watch": f"{head}: watches cover part of the Louisiana coast. Plan to be off the water and secure your boat.",
            "cone": f"{head}: the Louisiana coast is inside the forecast cone; {closest}.",
            "near": f"{head}: {closest}. Swells and rough seas likely offshore.",
            "gulf": f"{head} is in the Gulf; {closest}.",
            "far": f"{head}: {closest}."}[level]
    return {"name": name, "type": typ, "wind_kt": kt, "level": level, "text": text,
            "closest_mi": round(d), "closest_h": r["tau"],
            "points": [[r["lat"], r["lon"], r["tau"], r["kt"], r["label"], r["when"]] for r in rows],
            "cone": cone, "track": track, "ww": ww}

def tropical(now, path=TROPICAL):
    """Active Atlantic storms and the 7-day outlook from NHC, with how much each threatens
    the Louisiana coast. Writes tropical.json and returns a short summary for latest.json,
    or None when the NHC service didn't answer (the previous file is kept)."""
    storms = []
    try:
        for slot in range(len(NHC_SLOTS)):
            s = _storm(slot, now)
            if s:
                storms.append(s)
    except LookupError as e:
        log.warning("tropical: %s", e)
        return None
    outlook = []
    for f in arcgis_geojson(f"{NHC_MS}/{NHC_OUTLOOK7}", max_pages=1) or []:
        p, rings = f.get("properties") or {}, _rings(f.get("geometry"))
        if not rings or not any(_in_box(a, b, GULF_BOX) for ring in rings for a, b in ring):
            continue
        cen = point_of(f.get("geometry")) or (rings[0][0][0], rings[0][0][1])
        outlook.append({"rings": rings, "prob2": _prop(p, "prob2day"), "prob7": _prop(p, "prob7day"),
                        "risk": _prop(p, "risk7day", "risk2day"),
                        "near": min(miles(cen[0], cen[1], a, b) for a, b in LA_COAST) <= 500})
    rank = max([TROP_LEVELS.index(s["level"]) for s in storms] + [0])
    level = TROP_LEVELS[rank]
    if storms:
        text = " ".join(s["text"] for s in sorted(storms, key=lambda s: -TROP_LEVELS.index(s["level"]))[:2])
    else:
        near = [o for o in outlook if o["near"]]
        text = (f"No active storms. NHC is watching an area in the Gulf ({near[0]['prob7'] or 'low'} chance of "
                "development in 7 days)." if near else "No active tropical storms in the Atlantic or Gulf.")
        if near and rank < 2:
            level, rank = "gulf", 2
    out = {"generated": now.isoformat(), "level": level, "rank": rank, "text": text, "storms": storms, "outlook": outlook,
           "source": "NOAA National Hurricane Center"}
    with open(path + ".tmp", "w") as fh:
        json.dump(out, fh, separators=(",", ":"))
    os.replace(path + ".tmp", path)
    log.info("tropical.json: %d storms, level %s", len(storms), level)
    return {"generated": out["generated"], "level": level, "rank": rank, "text": text,
            "storms": [{"name": s["name"], "type": s["type"], "level": s["level"], "closest_mi": s["closest_mi"],
                        "closest_h": s["closest_h"]} for s in storms]}

def previous_tropical(now, path=TROPICAL, max_h=12):
    """Summary from the last tropical.json if it is recent (used when NHC doesn't answer)."""
    try:
        with open(path) as f:
            d = json.load(f)
        if (now - parse_iso(d["generated"])).total_seconds() / 3600 > max_h:
            return None
        return {"generated": d["generated"], "level": d["level"], "rank": d["rank"], "text": d["text"], "stale": True,
                "storms": [{k: s.get(k) for k in ("name", "type", "level", "closest_mi", "closest_h")} for s in d.get("storms", [])]}
    except (OSError, KeyError, ValueError, TypeError):
        return None
