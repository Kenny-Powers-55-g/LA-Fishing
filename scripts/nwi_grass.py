"""Build grass.json (the map's "Grass beds" layer) from the US Fish and Wildlife Service's National Wetlands
Inventory (public domain). Map only: nothing here feeds the scores. Run by hand (about 2 minutes):

    pip install shapely
    python3 scripts/nwi_grass.py grass.json

Kept: "aquatic bed" polygons (code AB) that are rooted plants (AB3) or not broken down further (plain AB), in tidal
water, rivers and lakes, 4 acres and up, drawn from photos taken in 2007 or later. Each keeps the year of its photos.
Left out:
- floating plants like water hyacinth (AB4, they drift), algae (AB1), moss (AB2), and ponds (P...);
- areas last mapped from 1970s to 1990s photos (most of the marsh north of Lafitte, upper Terrebonne, inland
  Cameron): too old to fish by;
- one 64,416-acre polygon that fills the whole Mississippi River mouth, ship channel included: not a grass bed;
- projects that only cover Texas or Mississippi.
It replaced the same survey's 2008 copy inside NOAA's ESI atlas, which stopped at 90.07 W."""
import json, re, sys, time, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor

from shapely.geometry import Polygon
from shapely.ops import unary_union
from shapely.strtree import STRtree

BASE = "https://fwspublicservices.wim.usgs.gov/wetlandsmapservice/rest/services/"
BEDS, YEARS = BASE + "Wetlands/MapServer/0/query", BASE + "Data_Source/MapServer/3/query"
WHERE = " OR ".join(f"Wetlands.ATTRIBUTE LIKE '{p}%AB%'" for p in "EMLR")
WEST, SOUTH, EAST, NORTH = -94.05, 28.8, -88.55, 30.8
MIN_YEAR, MIN_ACRES, MAX_ACRES = 2007, 4, 20000
TOL, GAP = 0.0002, 0.00015     # degrees: outlines kept to about 20 m; cracks and slivers under about 30 m wide go
ACRE_DEG2 = 111320 * 111320 * 0.868 / 4046.86   # square degrees to acres near 29.8 N
OTHER_STATE = re.compile(r"texas|_tx_|ms_coast|harrison|cat island|ship island", re.I)

def ask(url, **p):
    body = urllib.parse.urlencode({"where": "1=1", "inSR": 4326, "outSR": 4326, "f": "json", **p}).encode()
    for n in range(4):
        try:
            d = json.load(urllib.request.urlopen(url, data=body, timeout=90))
            if "error" not in d:
                return d
            err = d["error"]
        except OSError as e:
            err = e
        time.sleep(2 + n)
    raise SystemExit(f"NWI didn't answer: {err}")   # a missing piece must not turn into missing beds

def features(url, box, where, fields):
    ids = ask(url, where=where, geometry=",".join(map(str, box)), geometryType="esriGeometryEnvelope",
              returnIdsOnly="true").get("objectIds") or []
    out = []
    for i in range(0, len(ids), 150):
        out += ask(url, objectIds=",".join(map(str, ids[i:i + 150])), outFields=fields, returnGeometry="true",
                   geometryPrecision=6).get("features", [])
    if len(out) != len(ids):
        raise SystemExit(f"NWI sent {len(out)} of {len(ids)} shapes")
    return out

def shape(f):
    """Esri rings to one geometry: a ring inside another is a hole."""
    g = None
    for p in sorted((Polygon(r).buffer(0) for r in f["geometry"]["rings"] if len(r) > 3), key=lambda p: -p.area):
        g = p if g is None else g.symmetric_difference(p)
    return g

def kind(code, lon):
    """Our label for an NWI code, or None to leave the polygon out."""
    m = re.match(r"([EMLR])\d?AB(\d?)", code)
    if not m or m[2] not in ("", "3"):
        return None
    if m[1] in "EM":
        return "Seagrass" if lon > -89.0 else "Brackish grass"     # the only true seagrass is at the Chandeleurs
    return "Freshwater grass"

def main(out):
    box = (WEST, SOUTH, EAST, NORTH)
    yrs = [(f["attributes"], shape(f)) for f in features(YEARS, box, "1=1", "PROJECT_NAME,IMAGE_YR")]
    tree = STRtree([g for _, g in yrs])
    cells = [(WEST + x / 2, SOUTH + y / 2, WEST + x / 2 + .5, SOUTH + y / 2 + .5) for x in range(11) for y in range(4)]
    with ThreadPoolExecutor(4) as pool:
        got = pool.map(lambda c: features(BEDS, c, WHERE, "*"), cells)
        beds = {next(v for k, v in f["attributes"].items() if k.endswith("OBJECTID")): f for fs in got for f in fs}
    groups = {}
    for f in beds.values():
        a = {k.split(".")[-1]: v for k, v in f["attributes"].items()}
        g = shape(f)
        if g is None or g.is_empty or a["ACRES"] > MAX_ACRES:
            continue
        p = g.representative_point()
        k = kind(a["ATTRIBUTE"], p.x)
        src = next((yrs[i][0] for i in tree.query(p) if yrs[i][1].contains(p)), None)
        if not k or not src or (src["IMAGE_YR"] or 0) < MIN_YEAR or OTHER_STATE.search(src["PROJECT_NAME"] or ""):
            continue
        groups.setdefault((k, src["IMAGE_YR"]), []).append(g)
    res = []
    for (k, year), gs in sorted(groups.items()):
        merged, polys = unary_union([g.buffer(GAP, join_style=2) for g in gs]).buffer(-2 * GAP, join_style=2).buffer(GAP, join_style=2), []   # touching pieces become one bed
        for p in getattr(merged, "geoms", [merged]):
            p = p.simplify(TOL)
            if p.area * ACRE_DEG2 < MIN_ACRES:
                continue
            rings = [p.exterior] + [r for r in p.interiors if Polygon(r).area * ACRE_DEG2 >= MIN_ACRES]
            polys.append([[[round(y, 4), round(x, 4)] for x, y in r.coords[:-1]] for r in rings])
        res.append([k, polys, year])
        print(k, year, len(polys), "beds,", round(sum(g.area for g in gs) * ACRE_DEG2), "acres")
    with open(out, "w") as fh:
        json.dump({"generated": time.strftime("%Y-%m-%d"), "source": "USFWS National Wetlands Inventory",
                   "beds": res}, fh, separators=(",", ":"))

if __name__ == "__main__":
    main(sys.argv[1])
