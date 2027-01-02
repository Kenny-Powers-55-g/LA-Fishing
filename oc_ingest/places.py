"""Rigs, reefs and boat launches (weekly static layers).

Part of the ingestion worker; see ingest.py for usage."""
import io, json, os, re, zipfile
from urllib.parse import urlencode, urlparse
from urllib.request import Request, urlopen

from .config import APP, CONTACT, log
from .net import fnum, get_bytes, get_json, miles
from .gauges import parse_iso


# ---------------------------------------------------------------- rigs and reefs (weekly)
RIGS, REEFS, LAUNCHES, HABITAT = "rigs.json", "reefs.json", "launches.json", "habitat.json"
STATIC_DAYS = 7
# Tried in order until one answers
# BOEM's own download files come first: its map service (gis.boem.gov) only returns a
# "Service Unavailable" page now, and the two mirrors below no longer answer at all.
BOEM_PLATFORM_FILES = ("https://www.data.boem.gov/Platform/Files/platlocfixed.zip",
                       "https://www.data.boem.gov/Platform/Files/platstrufixed.zip")
BOEM_MASTER_FILE = "https://www.data.boem.gov/Platform/Files/platmastfixed.zip"   # water depth (extra: the list works without it)
RIGS_V = 3                                                    # raise when a rigs.json row changes, so the file is rebuilt at once
# BOEM's structure type codes: C = a single well pipe or small well guard, F = floating, T = a tall tower in
# deep water, anything else = P, a platform on legs
RIG_KIND = {"CAIS": "C", "WP": "C", "SEMI": "F", "TLP": "F", "MTLP": "F", "SPAR": "F", "FPSO": "F", "CT": "T"}
LEASE_OVER = ("TERMIN", "RELINQ", "EXPIR", "RELQ", "EXP")      # the lease or right-of-way it stands on has ended
# The Nature Conservancy (Coastal Resilience) and HIFLD Open mirrors were dropped in December 2026: their terms
# for use on a paid site were never checked (see research/SOURCES.md, "Licences for a paid site").
RIG_SOURCES = (   # ArcGIS fallback, tried if the download files fail
    "https://gis.boem.gov/arcgis/rest/services/BOEM_BSEE/GOM_Layers/MapServer/0",
)

def _unzip_text(data):
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        name = next(n for n in z.namelist() if not n.endswith("/"))
        return z.read(name).decode("latin-1")

def _zip_date(data):
    """The newest file date inside a zip (when BOEM made the list), as YYYY-MM-DD."""
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        return "%04d-%02d-%02d" % max(i.date_time for i in z.infolist())[:3]

def boem_depths():
    """{complex id: water depth in feet} from BOEM's Platform Masters file; {} if it can't be read."""
    try:
        out = {}
        for l in _unzip_text(get_bytes(BOEM_MASTER_FILE)).splitlines():   # complex id 1-8, water depth 51-55
            ft = fnum(l[50:55].strip())
            if ft and ft > 0:
                out[l[:8].strip()] = int(ft)
        return out
    except Exception as e:
        log.warning("BOEM platform depths unreadable: %s", e)
        return {}

def drop_wrong_depths(pts):
    """A few of BOEM's depths are plainly wrong ("24 ft" in the middle of a field in 90 ft). One under 40% of the middle
    value of its neighbours within 4 miles is set to None, so the map says nothing rather than something wrong."""
    bad = []
    for p in pts:
        near = sorted(q[3] for q in pts if q[3] and q is not p and abs(q[0] - p[0]) < .06 and miles(p[0], p[1], q[0], q[1]) < 4)
        if p[3] and len(near) >= 3 and near[len(near) // 2] >= 60 and p[3] < .4 * near[len(near) // 2]:
            bad.append(p)
    for p in bad:
        p[3] = None

def boem_platforms(bbox, info=None):
    """Platforms still standing, from BOEM's fixed-width Platform Locations and Platform
    Structures files (column positions from BOEM's field definition pages). Returns
    [[lat, lon, name, depth ft or None, kind (see RIG_KIND), year put in or None, going], ...] inside bbox, or None
    if the files couldn't be read. going: 1 = the lease it stands on has ended, else 0.
    info, if given, gets "as_of", the date of BOEM's list."""
    try:
        raw = [get_bytes(u) for u in BOEM_PLATFORM_FILES]
        if not all(raw):
            return None
        loc_txt, stru_txt = (_unzip_text(b) for b in raw)
        as_of = min(_zip_date(b) for b in raw)
    except (zipfile.BadZipFile, StopIteration, OSError) as e:
        log.warning("BOEM platform files unreadable: %s", e)
        return None
    loc = {}
    for l in loc_txt.splitlines():   # complex id 4-11, structure no. 12-14, area 15-16, block 17-22, name 23-37, lon 86-99, lat 100-112
        lon, lat = fnum(l[85:99].strip()), fnum(l[99:112].strip())
        if lon is None or lat is None:
            continue
        loc[(l[3:11].strip(), l[11:14].strip())] = (lat, lon, f"{l[14:16].strip()} {l[16:22].strip()}".strip(), l[22:37].strip())
    pts, depths = [], boem_depths()
    for l in stru_txt.splitlines():  # complex id 9-16, install date 20-30, removal date 44-54, structure no. 82-84, type 85-89, lease status 129-148
        if len(l) < 84 or l[43:54].strip():
            continue                                               # removed structures
        hit = loc.pop((l[8:16].strip(), l[81:84].strip()), None)
        if not hit:
            continue
        lat, lon, block, name = hit
        if bbox[0] <= lon <= bbox[2] and bbox[1] <= lat <= bbox[3]:
            year = re.search(r"(?:19|20)\d\d$", l[19:30].strip())
            pts.append([round(lat, 4), round(lon, 4), f"{block} {name}".strip(), depths.get(l[8:16].strip()),
                        RIG_KIND.get(l[84:89].strip(), "P"), int(year.group()) if year else None,
                        1 if l[128:148].strip() in LEASE_OVER else 0])
    drop_wrong_depths(pts)
    if info is not None:
        info["as_of"] = as_of
    return pts or None
REEF_SOURCES = (   # (url, label, filter to the Louisiana box?)
    ("https://gis.ngdc.noaa.gov/arcgis/rest/services/NMSP/FGB/MapServer/23", "LDWF artificial reefs (via NOAA)", False),
    ("https://coast.noaa.gov/arcgis/rest/services/Hosted/ArtificialReefs/FeatureServer/0", "Artificial reefs (NOAA Office for Coastal Management)", True),
)

def _esri_to_geojson(f):
    """One Esri JSON feature as a GeoJSON feature (points, polygons, polylines)."""
    g, geom = f.get("geometry") or {}, None
    if "x" in g and "y" in g:
        geom = {"type": "Point", "coordinates": [g["x"], g["y"]]}
    elif g.get("rings"):
        geom = {"type": "MultiPolygon", "coordinates": [[r] for r in g["rings"]]}
    elif g.get("paths"):
        geom = {"type": "MultiLineString", "coordinates": g["paths"]}
    return {"type": "Feature", "properties": f.get("attributes") or {}, "geometry": geom}

def arcgis_geojson(url, where="1=1", bbox=None, max_pages=10, page=2000):
    """All features from an ArcGIS layer query as GeoJSON features. Tries GeoJSON with
    paging first, then Esri JSON (older servers), then a single unpaged request.
    Returns None when no form of the query answered, [] when it answered with nothing."""
    base = dict(where=where, outFields="*", returnGeometry="true", outSR="4326")
    if bbox:
        base.update(geometry=",".join(map(str, bbox)), geometryType="esriGeometryEnvelope",
                    inSR="4326", spatialRel="esriSpatialRelIntersects")
    for fmt, paged in (("geojson", True), ("json", True), ("json", False)):
        feats, answered = [], False
        for k in range(max_pages if paged else 1):
            params = dict(base, f=fmt)
            if paged:
                params.update(resultOffset=k * page, resultRecordCount=page)
            j = get_json(url + "/query", params, tries=2, timeout=60)
            fs = j.get("features") if isinstance(j, dict) else None
            if fs is None:
                break
            answered = True
            feats += fs if fmt == "geojson" else [_esri_to_geojson(x) for x in fs]
            if len(fs) < page and not j.get("exceededTransferLimit"):
                break
        if answered:
            return feats
    return None

def point_of(geom):
    """Representative (lat, lon) for a point or polygon geometry."""
    if not geom:
        return None
    t, c = geom.get("type"), geom.get("coordinates")
    try:
        if t == "Point":
            return c[1], c[0]
        ring = c[0] if t == "Polygon" else c[0][0]
        return sum(p[1] for p in ring) / len(ring), sum(p[0] for p in ring) / len(ring)
    except (TypeError, IndexError, ZeroDivisionError):
        return None

def static_layers(now, rigs_path=RIGS, reefs_path=REEFS, launches_path=LAUNCHES, cache=None, habitat_path=HABITAT):
    """Refresh rigs.json and reefs.json about once a week (the workflow downloads the
    current copies from the live site first)."""
    def stale(path):
        try:
            with open(path) as f:
                return (now - parse_iso(json.load(f)["generated"])).days >= STATIC_DAYS
        except (OSError, KeyError, ValueError, TypeError, json.JSONDecodeError):
            return True
    bbox = (-94.5, 26.4, -87.5, 30.6)
    try:
        _rigs(now, rigs_path, bbox, stale)
    except Exception:
        log.exception("rigs.json update failed")
    try:
        _reefs(now, reefs_path, stale)
    except Exception:
        log.exception("reefs.json update failed")
    try:
        _launches(now, launches_path, stale, cache if cache is not None else {})
    except Exception:
        log.exception("launches.json update failed")
    try:
        _habitat(now, habitat_path, stale)
    except Exception:
        log.exception("habitat.json update failed")

# ---------------------------------------------------------------- oyster reefs and seed grounds (weekly)
# CPRA's oyster map server republishes LDWF's layers (see research/SOURCES.md, "Depth and habitat layers").
# Map only: nothing here feeds the scores.
OYSTER_MS = "https://cimsgeo3.coastal.louisiana.gov/arcgis/rest/services/Oyster/Oyster_Layers/MapServer"
OYSTER_REEFS, TNC_REEFS, SEED_GROUNDS = 4, 5, 6      # layer numbers on that server
CULTCH = {"LIMESTONE": "LDWF cultch plant (limestone)", "CONCRETE": "LDWF cultch plant (concrete)",
          "SHELL (CLAM OR OYSTER)": "LDWF cultch plant (shell)",
          "MIXED (LIMESTONE, CONCRETE, AND/OR SHELL)": "LDWF cultch plant (limestone, concrete or shell)",
          "FORMER ARTIFICIAL REEF": "Former artificial reef (LDWF)"}

def simplify(pts, tol):
    """Douglas-Peucker on a list of (x, y) points: drops points closer than tol to the line between
    the ones kept. Closed rings are split at the point farthest from the start, so both halves survive."""
    if len(pts) < 4 or tol <= 0:
        return list(pts)
    def dist(p, a, b):
        dx, dy = b[0] - a[0], b[1] - a[1]
        if dx == dy == 0:
            return ((p[0] - a[0]) ** 2 + (p[1] - a[1]) ** 2) ** .5
        t = max(0.0, min(1.0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)))
        return ((p[0] - a[0] - t * dx) ** 2 + (p[1] - a[1] - t * dy) ** 2) ** .5
    def dp(lo, hi, keep):
        stack = [(lo, hi)]
        while stack:
            i, j = stack.pop()
            best, k = 0.0, None
            for m in range(i + 1, j):
                d = dist(pts[m], pts[i], pts[j])
                if d > best:
                    best, k = d, m
            if k is not None and best > tol:
                keep.add(k)
                stack += [(i, k), (k, j)]
    keep = {0, len(pts) - 1}
    if pts[0] == pts[-1]:
        far = max(range(len(pts)), key=lambda m: (pts[m][0] - pts[0][0]) ** 2 + (pts[m][1] - pts[0][1]) ** 2)
        keep.add(far)
        dp(0, far, keep); dp(far, len(pts) - 1, keep)
    else:
        dp(0, len(pts) - 1, keep)
    return [pts[m] for m in sorted(keep)]

def polygons_latlon(geom, tol, places=5):
    """A GeoJSON Polygon or MultiPolygon as [[[ [lat, lon], ...ring ], ...holes], ...polygons],
    simplified and rounded (5 decimals is about 1 m). A ring too small to survive simplifying keeps
    its original points, so a small reef still shows; rings with under 3 corners are dropped."""
    t, c = (geom or {}).get("type"), (geom or {}).get("coordinates")
    polys = [c] if t == "Polygon" else c if t == "MultiPolygon" else []
    out = []
    for poly in polys or []:
        rings = []
        for ring in poly or []:
            pts = [tuple(p[:2]) for p in ring or []]
            s = simplify(pts, tol)
            if len(s) < 4:
                s = pts
            r = [[round(y, places), round(x, places)] for x, y in s]
            if len(r) >= 4:
                rings.append(r)
        if rings:
            out.append(rings)
    return out

def _habitat(now, habitat_path, stale):
    if not stale(habitat_path):
        return
    reefs, seed = [], []
    for layer, fallback in ((OYSTER_REEFS, "LDWF oyster reef"), (TNC_REEFS, "Oyster reef (The Nature Conservancy)")):
        feats = arcgis_geojson(f"{OYSTER_MS}/{layer}")
        if feats is None:
            if layer == OYSTER_REEFS:
                log.warning("habitat.json: oyster reef layer didn't answer; keeping the last copy")
                return
            continue                                      # TNC's few reefs are optional
        for f in feats:
            p = f.get("properties") or {}
            kind = str(p.get("CULTCH_TYP") or "").strip().upper()
            if kind == "POSSIBLE DUPLICATE RECORD":
                continue
            polys = polygons_latlon(f.get("geometry"), 0.0001)
            if polys:
                acres = fnum(p.get("ACRES"))
                reefs.append([CULTCH.get(kind, fallback), round(acres) if acres else None, polys])
    feats = arcgis_geojson(f"{OYSTER_MS}/{SEED_GROUNDS}")
    if not feats:
        log.warning("habitat.json: seed ground layer didn't answer; keeping the last copy")
        return
    for f in feats:
        p = f.get("properties") or {}
        polys = polygons_latlon(f.get("geometry"), 0.0002, 4)
        if polys:
            acres = fnum(p.get("Acres"))
            seed.append([str(p.get("Name") or "Public oyster seed ground").replace("Public Public", "Public"),
                         round(acres) if acres else None, polys])
    if not reefs:
        log.warning("habitat.json: no oyster reefs returned; keeping the last copy")
        return
    with open(habitat_path, "w") as fh:
        json.dump({"generated": now.isoformat(),
                   "source": "CPRA oyster map server: LDWF oyster reefs, cultch plants and public seed grounds; TNC oyster reefs",
                   "reefs": reefs, "seed": seed}, fh, separators=(",", ":"))
    log.info("habitat.json: %d oyster reefs, %d seed grounds", len(reefs), len(seed))

# ---------------------------------------------------------------- boat launches (OpenStreetMap)
# Boat ramps mapped in OpenStreetMap as leisure=slipway (© OpenStreetMap contributors, ODbL). No state
# agency publishes a current launch list as open data. Refreshed weekly; private ramps are left out.
OVERPASS_URLS = ("https://overpass.private.coffee/api/interpreter",   # allows commercial use (asks for a donation)
                 "https://overpass-api.de/api/interpreter",           # FOSSGIS: asks commercial users to self-host or pay
                 "https://overpass.kumi.systems/api/interpreter")
LAUNCH_RETRY_H = 6          # after a failed download, wait this long before trying again (the servers are often busy)
LAUNCH_BOX = (28.8, -94.1, 33.1, -88.7)          # south, west, north, east: Louisiana and its coast

# Ramps that are mapped but aren't for the public, whatever their access tag says, and things mapped as ramps that
# aren't: seaplane taxiways, and Mardi Gras Pass (a channel, tagged from the USGS list of place names)
NOT_PUBLIC = re.compile(r"\b(coast guard|uscg|navy|naval|military|air force|army|national guard|police|sheriff|fire department|seaplane|taxiway|mardi gras pass)\b", re.I)
UNNAMED = "Boat launch"
NAMED_EXTRA_MI = 2          # a named ramp up to this much farther is shown instead of an unnamed one

def launch_more(t):
    """What else a ramp's map tags say, as short text for the map ("2 lanes, concrete"), or ""."""
    lanes, charge, about = str(t.get("lanes") or ""), str(t.get("charge") or ""), str(t.get("description") or "").strip()
    out = [f"{lanes} lanes" if re.fullmatch(r"[2-9]", lanes) else "",
           {"concrete": "concrete ramp", "asphalt": "paved ramp", "paved": "paved ramp", "gravel": "gravel ramp", "dirt": "dirt ramp",
            "ground": "dirt ramp", "unpaved": "unpaved ramp"}.get(t.get("surface"), ""),
           f"listed at ${charge}" if re.fullmatch(r"\d{1,3}(\.\d\d)?", charge) else "",
           "no motorboats" if t.get("motorboat") == "no" else "canoe and kayak launch" if t.get("canoe") == "designated" else ""]
    text = ", ".join(x for x in out if x)
    return "; ".join(x for x in (text, about if len(about) <= 140 else "") if x)

def parse_launches(j):
    """Overpass JSON -> [[lat, lon, name, note, more, year last edited], ...] for ramps the public can use."""
    out, seen = [], set()
    # named ones first, so a ramp mapped twice keeps its name
    for e in sorted((j or {}).get("elements") or [], key=lambda e: not (e.get("tags") or {}).get("name")):
        t = e.get("tags") or {}
        if t.get("access") in ("private", "no", "customers") or t.get("boat") == "no" or t.get("condition") == "not_working":
            continue
        lat, lon = (e.get("lat"), e.get("lon")) if "lat" in e else ((e.get("center") or {}).get("lat"), (e.get("center") or {}).get("lon"))
        if not isinstance(lat, (int, float)) or not isinstance(lon, (int, float)):
            continue
        key = (round(lat, 3), round(lon, 3))           # the same ramp mapped as a point and a line
        if key in seen:
            continue
        seen.add(key)
        name = str(t.get("name") or t.get("operator") or UNNAMED)[:60]
        if NOT_PUBLIC.search(name) or NOT_PUBLIC.search(str(t.get("operator") or "")):
            continue
        note = "fee" if t.get("fee") == "yes" else "free" if t.get("fee") == "no" else ""
        year = str(e.get("timestamp") or "")[:4]
        out.append([round(lat, 5), round(lon, 5), name, note, launch_more(t), int(year) if year.isdigit() else None])
    return out

# The named water each ramp without a name is on ("Bayou Lafourche"), from our own list of USGS names (public domain)
LAUNCH_WATER_M = 120        # this close to the water's edge, in metres
WATER_NAMES = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "marsh", "names.json")

def _names_line(text, q):
    """A line written in Google's polyline letters, as [(lat, lon), ...] (see scripts/marsh_names.py)."""
    out, i, a, b = [], 0, 0, 0
    def value(i):
        r = s = 0
        while True:
            c = ord(text[i]) - 63
            i, r, s = i + 1, r | (c & 31) << s, s + 5
            if c < 32:
                return (~(r >> 1) if r & 1 else r >> 1), i
    while i < len(text):
        d, i = value(i)
        e, i = value(i)
        a, b = a + d, b + e
        out.append((a / q, b / q))
    return out

def launch_waters(ramps, names_path=WATER_NAMES):
    """Adds the nearest named water as a 7th item to each ramp that has no name and is right beside one."""
    import math
    need = [r for r in ramps if len(r) < 7 and r[2] == UNNAMED]
    if not need:
        return
    try:
        with open(names_path, encoding="utf-8") as f:
            d = json.load(f)
        waters = [(n, k, w, [_names_line(t, d["q"]) for t in p.split(" ")])
                  for n, k, w, p in zip(d["n"], d["k"], d["w"], d["p"]) if k == 1 or (k == 0 and w)]
    except (OSError, KeyError, ValueError, IndexError) as e:
        log.warning("water names unreadable: %s", e)
        return
    boxes = [(min(p[0] for l in ls for p in l) - .03, max(p[0] for l in ls for p in l) + .03,
              min(p[1] for l in ls for p in l) - .03, max(p[1] for l in ls for p in l) + .03) for *_, ls in waters]
    for r in need:
        la, lo = r[:2]
        ky, best = 111320, (LAUNCH_WATER_M, None)
        kx = ky * math.cos(math.radians(la))
        for (n, k, w, ls), (s, t, u, v) in zip(waters, boxes):
            if not (s <= la <= t and u <= lo <= v):
                continue
            half = w / 2 if k == 1 else w                     # a channel's width, or how far a lake's shore is from its middle
            for l in ls:
                for p, q in zip(l, l[1:] or l):
                    a, b = (p[1] - lo) * kx, (p[0] - la) * ky
                    x, y = _seg_near(0, 0, a, b, (q[1] - lo) * kx, (q[0] - la) * ky)
                    best = min(best, (math.hypot(x, y) - half, n), key=lambda z: z[0])
        if best[1]:
            r += [""] * (4 - len(r)) + ([""] if len(r) < 5 else []) + ([None] if len(r) < 6 else []) + [best[1]]

def _name_waters(path):
    """Water names for a launches.json from before January 2027, without asking OpenStreetMap again."""
    try:
        with open(path) as f:
            d = json.load(f)
        if d.get("v", 1) >= 2:
            return
        launch_waters(d["launches"])
        d["v"] = 2
        with open(path, "w") as f:
            json.dump(d, f, separators=(",", ":"))
    except (OSError, KeyError, ValueError, TypeError):
        pass

def _launches(now, path, stale, cache):
    _name_waters(path)
    if not stale(path):
        return
    tried = cache.get("launches_tried")                # kept between runs in stations_cache.json
    try:
        if tried and (now - parse_iso(tried)).total_seconds() < LAUNCH_RETRY_H * 3600:
            return
    except (TypeError, ValueError):
        pass
    cache["launches_tried"] = now.isoformat()
    s, w, n, e = LAUNCH_BOX
    q = f'[out:json][timeout:50];(nwr["leisure"="slipway"]({s},{w},{n},{e}););out center meta;'
    for url in OVERPASS_URLS:
        try:
            req = Request(url, data=urlencode({"data": q}).encode(), headers={"User-Agent": f"{APP} ({CONTACT})"})
            with urlopen(req, timeout=60) as r:
                ramps = parse_launches(json.load(r))
        except Exception as ex:                       # noqa: BLE001 - try the next mirror
            log.warning("boat launches from %s failed: %s", urlparse(url).netloc, ex)
            continue
        if len(ramps) < 20:                            # an empty or broken answer must not replace a good file
            log.warning("boat launches: only %d from %s, keeping the previous file", len(ramps), urlparse(url).netloc)
            continue
        launch_waters(ramps)
        with open(path, "w") as fh:
            json.dump({"generated": now.isoformat(), "v": 2, "source": "OpenStreetMap contributors (ODbL)", "launches": ramps}, fh, separators=(",", ":"))
        log.info("launches.json: %d boat launches from %s", len(ramps), urlparse(url).netloc)
        cache.pop("launches_tried", None)
        return

# Public ramps OpenStreetMap doesn't have, each listed by a state or federal agency (sources in research/SOURCES.md)
EXTRA_RAMPS = [[29.11503, -90.19116, "Irvin P. Melancon public boat launch", "free"],
               [29.24730, -90.21011, "Leeville public boat launch", "free"],
               [29.68504, -90.10170, "Joe's Landing", ""]]
RIVER = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "river.json")

def river_ring(path=RIVER):
    """The Mississippi below Baton Rouge as one polygon of [lat, lon], or []."""
    try:
        with open(path) as f:
            return (json.load(f).get("rings") or [[]])[0]
    except (OSError, ValueError):
        return []

def across_river(ring, a, b):
    """True when the straight line between two (lat, lon) points crosses the whole river, bank to bank."""
    if len(ring) < 4:
        return False
    def side(p, q, r):
        return (q[1] - p[1]) * (r[0] - p[0]) - (q[0] - p[0]) * (r[1] - p[1])
    n = sum(1 for i in range(len(ring)) if side(a, b, ring[i - 1]) * side(a, b, ring[i]) < 0
            and side(ring[i - 1], ring[i], a) * side(ring[i - 1], ring[i], b) < 0)
    return n >= 2

def nearest_launches(results, path=LAUNCHES, max_mi=15, river=RIVER):
    """Give each inshore spot its nearest public launch (within max_mi) on its own side of the Mississippi."""
    try:
        with open(path) as f:
            ramps = json.load(f).get("launches") or []
    except (OSError, ValueError):
        return
    ramps = ramps + [x for x in EXTRA_RAMPS if not any(miles(x[0], x[1], r[0], r[1]) < 0.5 for r in ramps)]   # unless it has since been added
    ramps = [x for x in ramps if not NOT_PUBLIC.search(str(x[2]))]      # also cleans an older weekly file
    ring = river_ring(river)
    for r in results:
        if r.get("zone") == "offshore" or r.get("lat") is None:
            continue
        near = sorted((miles(r["lat"], r["lon"], la, lo), la, lo, nm, nt) for la, lo, nm, nt, *_ in ramps)
        near = [x for x in near if x[0] <= max_mi and not across_river(ring, (r["lat"], r["lon"]), (x[1], x[2]))]
        best = near[0] if near else None
        named = next((x for x in near if x[3] != UNNAMED), None)
        if best and named and best[3] == UNNAMED and named[0] <= best[0] + NAMED_EXTRA_MI:
            best = named                                              # "Bayou Rigaud launch" beats "Boat launch" a mile closer
        if best:
            r["launch"] = {"name": best[3], "lat": best[1], "lon": best[2], "mi": round(best[0], 1), "note": best[4]}

# ---------------------------------------------------------------- structure near each spot (spot card only)
STRUCT_OYSTER_MI, STRUCT_REEF_MI, STRUCT_RIG_MI = 5, 10, 10     # nearest one shown if within this far
STRUCT_COUNT_MI = {"oyster": 3, "reef": 5, "rigs": 5}           # "N within X mi"
COMPASS = ("N", "NE", "E", "SE", "S", "SW", "W", "NW")

def _xy(lat0, lon0, lat, lon):
    """Miles east and north of (lat0, lon0): flat-earth, fine for a few miles."""
    import math
    return (lon - lon0) * 69.17 * math.cos(math.radians(lat0)), (lat - lat0) * 69.05

def _compass(dx, dy):
    import math
    return COMPASS[round(math.degrees(math.atan2(dx, dy)) % 360 / 45) % 8]

def _seg_near(px, py, ax, ay, bx, by):
    """Nearest point to (px, py) on segment a-b."""
    dx, dy = bx - ax, by - ay
    t = 0.0 if dx == dy == 0 else max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
    return ax + t * dx, ay + t * dy

def _in_ring(x, y, ring):
    c = False
    for i in range(len(ring)):
        (x1, y1), (x2, y2) = ring[i], ring[i - 1]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            c = not c
    return c

def poly_distance(lat0, lon0, polys):
    """(miles, compass) from a point to the nearest edge of [[ring, ...holes], ...] polygons with [lat, lon]
    corners; (0, "") when the point is inside."""
    best = None
    for poly in polys:
        rings = [[_xy(lat0, lon0, a, b) for a, b in r] for r in poly]
        if rings and _in_ring(0, 0, rings[0]) and not any(_in_ring(0, 0, h) for h in rings[1:]):
            return 0.0, ""
        for r in rings:
            for i in range(1, len(r)):
                qx, qy = _seg_near(0, 0, *r[i - 1], *r[i])
                d = (qx * qx + qy * qy) ** .5
                if best is None or d < best[0]:
                    best = (d, qx, qy)
    return (best[0], _compass(best[1], best[2])) if best else (None, "")

def _bbox_far(lat0, lon0, polys, mi):
    """True when the polygons' box is more than mi from the point (a cheap skip before poly_distance)."""
    lats = [p[0] for poly in polys for r in poly for p in r]
    lons = [p[1] for poly in polys for r in poly for p in r]
    if not lats:
        return True
    dlat = max(min(lats) - lat0, lat0 - max(lats), 0) * 69.05
    dlon = max(min(lons) - lon0, lon0 - max(lons), 0) * 69.17 * .87
    return (dlat * dlat + dlon * dlon) ** .5 > mi

def _load(path, key):
    try:
        with open(path) as f:
            return json.load(f).get(key) or []
    except (OSError, ValueError, AttributeError):
        return []

def reef_site(label):
    """A reef's site name for the spot card: no structure, depth or source."""
    return re.sub(r"\s*\(\d+ ft\)$", "", label.split(" · ")[0].split(": ")[0]).strip() or "Artificial reef"

def nearby_structure(results, reefs_path=REEFS, habitat_path=HABITAT, rigs_path=RIGS):
    """Give each saltwater spot the oyster reefs, seed ground, artificial reefs and platforms near it, from the
    weekly map files: {"oyster": {mi, dir, name, n}, "seed": name, "reef": {mi, dir, name, n}, "rigs": {mi, dir, n}}.
    Map data only: nothing here feeds the scores."""
    oysters, seeds = _load(habitat_path, "reefs"), _load(habitat_path, "seed")
    reefs, rigs = _load(reefs_path, "reefs"), _load(rigs_path, "rigs")
    for r in results:
        if r.get("fresh") or r.get("lat") is None:
            continue
        la, lo, out = r["lat"], r["lon"], {}
        near = []
        for name, _acres, polys in oysters:
            if _bbox_far(la, lo, polys, STRUCT_OYSTER_MI):
                continue
            d, cdir = poly_distance(la, lo, polys)
            if d is not None and d <= STRUCT_OYSTER_MI:
                near.append((d, cdir, name))
        if near:
            d, cdir, name = min(near)
            out["oyster"] = {"mi": round(d, 1), "dir": cdir, "name": name,
                             "n": sum(1 for x in near if x[0] <= STRUCT_COUNT_MI["oyster"])}
        for name, _acres, polys in seeds:
            if not _bbox_far(la, lo, polys, 0.01) and poly_distance(la, lo, polys)[0] == 0:
                out["seed"] = name
                break
        for key, pts, cap in (("reef", reefs, STRUCT_REEF_MI), ("rigs", rigs, STRUCT_RIG_MI)):
            hits = []
            for p in pts:
                if abs(p[0] - la) > cap / 69 or abs(p[1] - lo) > cap / 60:
                    continue
                d = miles(la, lo, p[0], p[1])
                if d <= cap:
                    hits.append((d, p))
            if not hits:
                continue
            d, p = min(hits, key=lambda h: h[0])
            within = [h for h in hits if h[0] <= STRUCT_COUNT_MI[key]]
            o = {"mi": round(d, 1), "dir": _compass(*_xy(la, lo, p[0], p[1])) if d >= 0.05 else ""}
            if key == "reef":
                o["name"] = reef_site(p[2])
                o["n"] = len({reef_site(h[1][2]) for h in within})      # sites, not each platform in a site
            else:
                o["n"] = len(within)
            out[key] = o
        if out:
            r["structure"] = out

def _rigs(now, rigs_path, bbox, stale):
    try:
        with open(rigs_path) as fh:
            old_rows = json.load(fh).get("v") != RIGS_V
    except (OSError, ValueError, AttributeError):
        old_rows = True
    if not old_rows and not stale(rigs_path):
        return
    info = {}
    pts = boem_platforms(bbox, info)
    if pts:
        with open(rigs_path, "w") as fh:
            json.dump({"generated": now.isoformat(), "v": RIGS_V, "as_of": info.get("as_of"),
                       "source": "BOEM platform structures (data.boem.gov)", "rigs": pts}, fh,
                      separators=(",", ":"))
        log.info("rigs.json: %d platforms from BOEM download files", len(pts))
        return
    feats = None                                                   # fallback: ArcGIS map services
    for url in RIG_SOURCES:
        feats = arcgis_geojson(url, bbox=bbox)
        if feats:
            break
    if feats:
        pts = []
        for f in feats:
            p = f.get("properties") or {}
            if any(p.get(k) for k in ("REMOVAL_DATE", "removal_da", "REMOVAL_DT")):
                continue                                       # removed structures
            ll = point_of(f.get("geometry"))
            if not ll:
                continue
            name = next((str(p[k]) for k in ("STRUCTURE_NAME", "STR_NAME", "str_name", "AREA_BLOCK",
                                              "PLATFORM_", "COMPLEX_ID_NUM", "complex_id") if p.get(k)), "")
            pts.append([round(ll[0], 4), round(ll[1], 4), name])
        with open(rigs_path, "w") as fh:
            json.dump({"generated": now.isoformat(), "v": RIGS_V, "source": "BOEM/BSEE OCS platforms", "rigs": pts}, fh,
                      separators=(",", ":"))
        log.info("rigs.json: %d platforms", len(pts))
    else:
        log.warning("rigs.json: no platform source answered; will retry next run")

# LDWF's own reef coordinate lists (Feb 2025), built from their PDFs by scripts/ldwf_reefs.py and kept in the
# repository. They come first; a reef from the sources above is added only if no LDWF structure is within REEF_SAME_MI.
LDWF_REEFS = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "ldwf_reefs.json")
REEF_SAME_MI, REEF_SAME_NAME_MI = 0.3, 10     # same reef: this close, or the same name this close (an older position)

def reef_key(label):
    """A reef's name for matching across lists: no depth, structure, place or punctuation; "Saint" as "st"."""
    n = re.sub(r"\(.*?\)", "", label.split(",")[0].split(":")[0].split(" · ")[0]).lower()
    n = re.sub(r"\bsaint\b|\bst\.", "st", n)
    return re.sub(r"[^a-z0-9 ]", "", n).strip()

def ldwf_reefs(path=LDWF_REEFS):
    """LDWF reefs as ([[lat, lon, label], ...], list date), or ([], None) if the file is missing."""
    try:
        with open(path, encoding="utf-8") as f:
            d = json.load(f)
    except (OSError, ValueError):
        return [], None
    out = []
    for r in d.get("reefs") or []:
        where = r.get("water") or re.sub(r"^\d+\s*nm\s*-\s*", "", r.get("port") or "")
        label = f"{r['name']}" + (f", {where}" if where and where not in r["name"] else "")
        if r.get("structure") and r["structure"] not in ("buoy",) and r["structure"] != r["name"]:
            label += f": {r['structure']}"
        if r.get("depth_ft"):
            label += f" ({r['depth_ft']} ft)"
        label += f" · LDWF {r.get('kind') or 'artificial'} reef"
        out.append([round(r["lat"], 5), round(r["lon"], 5), label])
    return out, d.get("generated")

def reef_port_nm(path=LDWF_REEFS):
    """LDWF's distance from port for each offshore reef site: {site name: nautical miles} ("82 nm - Venice")."""
    out = {}
    try:
        with open(path, encoding="utf-8") as f:
            for r in json.load(f).get("reefs") or []:
                m = re.match(r"(\d+)\s*nm\b", r.get("port") or "")
                if m:
                    out[r["name"]] = int(m[1])
    except (OSError, ValueError, AttributeError):
        pass
    return out

def reef_depths(ldwf, feats):
    """LDWF's inshore and nearshore lists have no depths; take them from NOAA's older copy of the same site (the same
    spot, or the same name within a mile). NOAA's 0 ft means not known. Adds " (43 ft)" to the labels in place."""
    known = []
    for f in feats:
        p, ll = f.get("properties") or {}, point_of(f.get("geometry"))
        d = p.get("waterdepthfeet")
        if ll and isinstance(d, (int, float)) and d > 0:
            known.append((ll[0], ll[1], reef_key(str(p.get("reefname") or "")), round(d)))
    for r in ldwf:
        if re.search(r"\(\d+ ft\) · ", r[2]):
            continue
        near = [(miles(r[0], r[1], a, b), d) for a, b, k, d in known if abs(a - r[0]) < .02 and abs(b - r[1]) < .02
                and miles(r[0], r[1], a, b) <= (1 if k == reef_key(r[2]) else .05)]
        if near:
            r[2] = r[2].replace(" · LDWF", f" ({min(near)[1]} ft) · LDWF")

def _reefs(now, reefs_path, stale, bbox=(-94.5, 26.4, -87.5, 30.6), ldwf_path=LDWF_REEFS):
    ldwf, ldwf_date = ldwf_reefs(ldwf_path)
    try:
        with open(reefs_path) as f:
            same_list = json.load(f).get("ldwf") == ldwf_date
    except (OSError, ValueError, AttributeError):
        same_list = False
    if not stale(reefs_path) and same_list:
        return
    by_name = {}
    for r in ldwf:
        by_name.setdefault(reef_key(r[2]), []).append(r)
    for url, label, use_bbox in REEF_SOURCES:
        feats = arcgis_geojson(url, bbox=bbox if use_bbox else None)
        if not feats:
            continue
        reefs, materials = [], []
        reef_depths(ldwf, feats)
        for f in feats:
            p, ll = f.get("properties") or {}, point_of(f.get("geometry"))
            if not ll:
                continue
            name = next((str(p[k]) for k in ("multilabel", "reefname", "NAME", "Name", "REEF_NAME", "SITE_NAME") if p.get(k)), "Artificial reef")
            d = p.get("waterdepthfeet")
            if isinstance(d, (int, float)) and d > 0:
                name += f" ({round(d)} ft)"
            if any(miles(ll[0], ll[1], a, b) < REEF_SAME_MI for a, b, _ in ldwf
                   if abs(a - ll[0]) < .01 and abs(b - ll[1]) < .01):
                continue
            if any(miles(ll[0], ll[1], a, b) < REEF_SAME_NAME_MI for a, b, _ in by_name.get(reef_key(name), ())):
                continue
            row = [round(ll[0], 5), round(ll[1], 5), name]
            made = re.sub(r"\s+", " ", str(p.get("reefcomposition") or "")).strip()
            if made:                                          # what it's built of: an index into "materials"
                if made not in materials:
                    materials.append(made)
                row.append(materials.index(made))
            reefs.append(row)
        with open(reefs_path, "w") as fh:
            json.dump({"generated": now.isoformat(), "ldwf": ldwf_date,
                       "source": (f"LDWF reef lists ({ldwf_date}) and " if ldwf else "") + label,
                       "port_nm": reef_port_nm(ldwf_path) if ldwf else {}, "materials": materials,
                       "reefs": ldwf + reefs}, fh, separators=(",", ":"))
        log.info("reefs.json: %d LDWF structures, %d more from %s", len(ldwf), len(reefs), label)
        return
    if ldwf and not os.path.exists(reefs_path):
        with open(reefs_path, "w") as fh:
            json.dump({"generated": now.isoformat(), "ldwf": ldwf_date, "source": f"LDWF reef lists ({ldwf_date})",
                       "port_nm": reef_port_nm(ldwf_path),
                       "reefs": ldwf}, fh, separators=(",", ":"))
        log.warning("reefs.json: only LDWF's lists (no other reef source answered)")
        return
    log.warning("reefs.json: no reef source answered; will retry next run")
