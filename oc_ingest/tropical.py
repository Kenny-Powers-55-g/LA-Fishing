"""Tropical storms from NHC.

Part of the ingestion worker; see ingest.py for usage."""
import json, os, re
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from .config import log
from .net import miles
from .gauges import parse_iso
from .places import arcgis_geojson, point_of


# ---------------------------------------------------------------- tropical storms (NHC)
TROPICAL = "tropical.json"
NHC_MS = "https://mapservices.weather.noaa.gov/tropical/rest/services/tropical/NHC_tropical_weather/MapServer"
# Atlantic storm slots AT1..AT5 in that service: (forecast points, track, cone, watches/warnings)
NHC_SLOTS = ((6, 7, 8, 9), (32, 33, 34, 35), (58, 59, 60, 61), (84, 85, 86, 87), (110, 111, 112, 113))
NHC_WINDS, NHC_ARRIVE = 10, 13     # a slot's forecast wind reach and earliest arrival lines: this far after its points
NHC_OUTLOOK7 = 3          # seven-day potential development areas
# Louisiana coast, Sabine Pass to the Pearl River, for "is the coast in the cone" checks
LA_COAST = ((29.73, -93.85), (29.60, -92.80), (29.55, -92.30), (29.35, -91.40), (29.10, -90.70),
            (29.15, -90.10), (29.25, -89.60), (29.00, -89.30), (29.70, -89.40), (30.18, -89.60))
WARN_BOX = (28.0, -95.0, 31.0, -88.0)   # warnings near enough to cover a Louisiana spot
LA_BOX = (28.6, -94.1, 30.6, -88.7)     # lat_lo, lon_lo, lat_hi, lon_hi, for watches/warnings
GULF_BOX = (18.0, -98.0, 31.0, -80.5)
TROP_LEVELS = ("none", "far", "gulf", "near", "cone", "watch", "warning")
TROP_TYPES = {"HU": "Hurricane", "TS": "Tropical Storm", "TD": "Tropical Depression", "STS": "Subtropical Storm",
              "SD": "Subtropical Depression", "STD": "Subtropical Depression", "SS": "Subtropical Storm", "PTC": "Potential Tropical Cyclone", "PT": "Post-Tropical Cyclone",
              "MH": "Major Hurricane", "M": "Major Hurricane", "H": "Hurricane", "S": "Tropical Storm", "D": "Tropical Depression"}

CT = ZoneInfo("America/Chicago")
ADV_TZ = {"EDT": -4, "EST": -5, "CDT": -5, "CST": -6, "AST": -4, "ADT": -3, "MDT": -6, "MST": -7, "PDT": -7, "PST": -8,
          "HST": -10, "CVT": -1, "GMT": 0, "UTC": 0, "Z": 0}

def _advisory_time(s):
    """NHC's advisory time, like "1000 AM CDT Sat Aug 28 2021", in UTC; None when it can't be read."""
    m = re.match(r"(\d{1,2})(\d\d) ([AP]M) (\w+) \w+ (\w+ \d+ \d{4})$", " ".join(str(s or "").split()))
    if not m or m[4].upper() not in ADV_TZ:
        return None
    try:
        t = datetime.strptime(f"{m[5]} {m[1]}:{m[2]} {m[3]}", "%b %d %Y %I:%M %p")
    except ValueError:
        return None
    return t.replace(tzinfo=timezone(timedelta(hours=ADV_TZ[m[4].upper()]))).astimezone(timezone.utc)

def _valid_time(s, adv):
    """A forecast point's time, "30/0000" (day of month and UTC hour), as the date nearest the advisory; None if unreadable."""
    m = re.match(r"(\d\d)/(\d\d)(\d\d)$", str(s or "").strip())
    if not m or not adv:
        return None
    for k in range(-2, 12):
        d = adv + timedelta(days=k)
        if d.day == int(m[1]) and int(m[2]) < 24 and int(m[3]) < 60:
            return d.replace(hour=int(m[2]), minute=int(m[3]))
    return None

def _arrival_time(p, adv, tz):
    """An arrival line's time, "Sat 8 pm" in the advisory's time zone, in UTC; None if unreadable."""
    for k in ("arrival_time", "popupinfo", "snippet", "description", "name"):
        m = re.search(r"\b(Sun|Mon|Tue|Wed|Thu|Fri|Sat)\w*\W+(\d{1,2})(?::?00)?\s*([ap])\.?m\b", str(_prop(p, k) or ""), re.I)
        if m and adv and tz in ADV_TZ and 1 <= int(m[2]) <= 12:
            at = adv.astimezone(timezone(timedelta(hours=ADV_TZ[tz]))).replace(minute=0)
            at = at.replace(hour=int(m[2]) % 12 + 12 * (m[3].lower() == "p"))
            for d in range(-1, 6):
                if (at + timedelta(days=d)).strftime("%a").lower() == m[1].lower():
                    return (at + timedelta(days=d)).astimezone(timezone.utc)
    return None

def _coast_wind(lines):
    """The earliest that winds of 39 mph could reach the Louisiana coast, from NHC's "earliest reasonable arrival"
    lines [(time, paths)]: a coast point between two lines takes the earlier one's time, so it is never too late.
    None when no line comes near."""
    best = None
    for a, b in LA_COAST:
        near = sorted((min(miles(y, x, a, b) for p in paths for y, x in p), t) for t, paths in lines)[:2]
        if near and near[0][0] <= 100:
            t = min(t for d, t in near)
            best = t if best is None or t < best else best
    return best

def _reach(feats):
    """How far NHC expects the strong winds to reach: [hours ahead, [NE, SE, SW, NW] in nautical miles for 39 mph
    (34 kt), the same for 74 mph (64 kt) or None], for each forecast time that has them."""
    got = {}
    for f in feats:
        p = f.get("properties") or {}
        kt, tau, q = _num(_prop(p, "radii")), _num(_prop(p, "tau")), [_ok(_prop(p, k), 999) or 0 for k in ("ne", "se", "sw", "nw")]
        if kt in (34, 64) and tau is not None and any(q):
            got.setdefault(tau, {})[kt] = [round(v) for v in q]
    return [[t, got[t][34], got[t].get(64)] for t in sorted(got) if 34 in got[t]]

def _ct(t):
    """Like "Sun 7 PM", Louisiana time."""
    t = t.astimezone(CT)
    return f"{t:%a} {t.hour % 12 or 12}{f':{t:%M}' if t.minute else ''} {t:%p}"

def _called(name):
    """The storm's own name: NHC's forecast points say "Hurricane Ida"; the track and cone say "Ida"."""
    return re.sub(r"^((major |post-tropical |potential |sub-?tropical |tropical )*(hurricane|cyclone|storm|depression) )+", "",
                  str(name), flags=re.I) or str(name)

def _mph(kt):
    return round(kt * 1.15078 / 5) * 5            # NHC gives winds to the nearest 5 mph

def _ok(v, top):
    """A number, or None for a missing one (NHC fills those with 9999)."""
    v = _num(v)
    return v if v is not None and 0 <= v <= top else None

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

def _storm(slot, now, before=()):
    """One active Atlantic storm from the NHC map service, or None if the slot is empty. A cone, track or set of
    watch lines that doesn't load is taken from the same storm in `before` (the last file), and named in "missing".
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
    called = _called(name)
    adv = _advisory_time(_prop(first, "advdate"))
    for r in rows:
        r["at"] = adv if not r["tau"] else _valid_time(_prop(r["p"], "validtime"), adv)
    cone, track, ww, missing = [], [], [], []
    got = {k: arcgis_geojson(f"{NHC_MS}/{i}", max_pages=1) for k, i in (
        ("cone", cone_id), ("track", trk_id), ("ww", ww_id), ("winds", pts_id + NHC_WINDS), ("arrive", pts_id + NHC_ARRIVE))}
    old = next((s for s in before if _called(s.get("name")) == called), {})
    for k, into in (("cone", cone), ("track", track), ("ww", ww)):
        if got[k] is None:                         # never read a failed download as "no watches or warnings"
            missing.append(k)
            into += old.get(k) or []
    if got["winds"] is None:                       # an old reach belongs to old positions, so it isn't reused
        missing.append("winds")
    for f in got["cone"] or []:
        cone += _rings(f.get("geometry"))
    for f in got["track"] or []:
        track += _paths(f.get("geometry"))
    for f in got["ww"] or []:
        kind = str(_prop(f.get("properties"), "tcww", "type", "wwtype") or "").upper()
        for pth in _paths(f.get("geometry")):
            ww.append({"kind": kind, "path": pth})
    tz = (str(_prop(first, "advdate") or "").upper().split() + [""] * 3)[2]
    lines = [(t, pth) for t, pth in ((_arrival_time(f.get("properties"), adv, tz), _paths(f.get("geometry")))
                                     for f in got["arrive"] or []) if t and pth]
    reach, coast = _reach(got["winds"] or []), _coast_wind(lines)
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
    head = f"{typ} {called}" + (f" ({_mph(kt)} mph)" if kt else "")
    when = "now" if not r["tau"] else f"around {_ct(r['at'])}" if r["at"] else f"in {round(r['tau'])} hours"
    closest = ("closest forecast position " + (f"about {round(d / 10) * 10:,} miles from" if d >= 15 else "at")
               + f" the coast {when}")
    text = {"warning": f"{head}: hurricane or tropical storm warnings cover part of the Louisiana coast. Stay off the water.",
            "watch": f"{head}: watches cover part of the Louisiana coast. Plan to be off the water and secure your boat.",
            "cone": f"{head}: the Louisiana coast is inside the forecast cone; {closest}.",
            "near": f"{head}: {closest}. Swells and rough seas likely offshore.",
            "gulf": f"{head} is in the Gulf; {closest}.",
            "far": f"{head}: {closest}."}[level]
    if "ww" in missing:
        text += " Storm watches and warnings didn't load; check the National Hurricane Center."
    now_mi = min(miles(rows[0]["lat"], rows[0]["lon"], a, b) for a, b in LA_COAST)
    gust, mdir, mspd = (_ok(_prop(first, k), top) for k, top in (("gust", 250), ("tcdir", 360), ("tcspd", 80)))
    return {"advisory": adv.isoformat() if adv else None, "now_mi": round(now_mi), "gust_kt": gust, "move_deg": mdir,
            "move_kt": mspd, "missing": missing, "name": name, "type": typ, "wind_kt": kt, "level": level, "text": text,
            "closest_mi": round(d), "closest_h": r["tau"],
            "points": [[r["lat"], r["lon"], r["tau"], r["kt"], r["label"], r["when"],
                        r["at"].isoformat() if r["at"] else None] for r in rows],
            "cone": cone, "track": track, "ww": ww, "winds": reach, "coast_wind": coast.isoformat() if coast else None}

def _warned(storms):
    """The Louisiana coast under a hurricane or tropical storm warning, as [[kind, [[lat, lon], ...]], ...]. The page makes
    every spot near one no-go, even when that spot's own Weather Service alert didn't load. None when a storm's
    warnings couldn't be read, which is not the same as no warnings."""
    out, unknown = [], False
    for s in storms:
        for w in s.get("ww") or []:
            if ("WARN" in w["kind"] or w["kind"] in ("HWR", "TWR")) and any(_in_box(a, b, WARN_BOX) for a, b in w["path"]):
                out.append(["H" if w["kind"].startswith("H") else "T", [[round(a, 2), round(b, 2)] for a, b in w["path"]]])
        unknown = unknown or ("ww" in (s.get("missing") or []) and not s.get("ww"))
    return out or (None if unknown else [])

def _unsure(storms):
    """True when any storm's warnings didn't load this time, so a stretch of coast missing from _warned may still be under one."""
    return any("ww" in (s.get("missing") or []) for s in storms)

def tropical(now, path=TROPICAL):
    """Active Atlantic storms and the 7-day outlook from NHC, with how much each threatens
    the Louisiana coast. Writes tropical.json and returns a short summary for latest.json,
    or None when the NHC service didn't answer (the previous file is kept)."""
    storms, before = [], []
    try:
        with open(path) as fh:
            d = json.load(fh)
        if (now - parse_iso(d["generated"])).total_seconds() / 3600 <= 12:
            before = d["storms"]
    except (OSError, KeyError, ValueError, TypeError):
        pass
    try:
        for slot in range(len(NHC_SLOTS)):
            s = _storm(slot, now, before)
            if s:
                storms.append(s)
    except LookupError as e:
        log.warning("tropical: %s", e)
        return None
    outlook, areas = [], arcgis_geojson(f"{NHC_MS}/{NHC_OUTLOOK7}", max_pages=1)
    for f in areas or []:
        p, rings = f.get("properties") or {}, _rings(f.get("geometry"))
        prob = _prop(p, "prob7day")
        # The layer covers the Pacific too, and keeps areas NHC has dropped to a 0% chance
        if not rings or "pacific" in str(_prop(p, "basin") or "").lower() or re.match(r"0+ ?%?$", str(prob or "").strip()):
            continue
        gulf = any(_in_box(a, b, GULF_BOX) for ring in rings for a, b in ring)
        cen = point_of(f.get("geometry")) or (rings[0][0][0], rings[0][0][1])
        outlook.append({"rings": rings, "prob2": _prop(p, "prob2day"), "prob7": prob,
                        "risk": _prop(p, "risk7day", "risk2day"), "gulf": gulf,
                        "near": gulf and min(miles(cen[0], cen[1], a, b) for a, b in LA_COAST) <= 500})
    outlook.sort(key=lambda o: -(_num(re.sub(r"\D", "", str(o["prob7"] or ""))) or 0))      # likeliest first
    rank = max([TROP_LEVELS.index(s["level"]) for s in storms] + [0])
    level = TROP_LEVELS[rank]
    if storms:
        text = " ".join(s["text"] for s in sorted(storms, key=lambda s: -TROP_LEVELS.index(s["level"]))[:2])
    else:
        near, gulf = [o for o in outlook if o["near"]], [o for o in outlook if o["gulf"]]
        if outlook:
            o = (near or gulf or outlook)[0]
            text = (f"No active storms. NHC is watching an area in the {'Gulf' if o['gulf'] else 'Atlantic or Caribbean'} "
                    f"({o['prob7'] or 'low'} chance of development in 7 days).")
        elif areas is None:
            text = "No active storms in the Atlantic or Gulf. The hurricane center's list of areas to watch didn't load."
        else:
            text = "No active tropical storms in the Atlantic or Gulf."
        if near and rank < 2:
            level, rank = "gulf", 2
    out = {"generated": now.isoformat(), "level": level, "rank": rank, "text": text, "storms": storms, "outlook": outlook,
           "outlook_ok": areas is not None,
           "source": "NOAA National Hurricane Center"}
    with open(path + ".tmp", "w") as fh:
        json.dump(out, fh, separators=(",", ":"))
    os.replace(path + ".tmp", path)
    log.info("tropical.json: %d storms, level %s", len(storms), level)
    return {"generated": out["generated"], "level": level, "rank": rank, "text": text, "warn": _warned(storms), "warn_unsure": _unsure(storms),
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
                "warn": _warned(d.get("storms", [])), "warn_unsure": True,
                "storms": [{k: s.get(k) for k in ("name", "type", "level", "closest_mi", "closest_h")} for s in d.get("storms", [])]}
    except (OSError, KeyError, ValueError, TypeError):
        return None
