"""Tide stations for "depth right now": oc_ingest/tide_stations.json, built once (run again when stations or depth
regions change; it isn't part of the hourly run).

For each NOAA CO-OPS tide station the spots use (oc_ingest/config.py "tide" and "wl"), plus the marsh-basin stations
whose tide lags and shrinks far behind the Gulf's (Hackberry Bay, East Calcasieu Lake), it keeps the name anglers
know it by, its position, whether NOAA predicts it from its own harmonics (hourly predictions exist) or as offsets
from another station (subordinate: highs and lows only), and the datum correction c, in ft:

    depth now = tile depth (below the tiles' MLLW) + predicted tide (above the station's MLLW) + anomaly - c
    c = (NAVD88 - MLLW at the station, CO-OPS datums) - (NAVD88 - MLLW the depth tiles used at the station)

The tiles moved NAVD88 depths to MLLW with each region's datum points (scripts/depth_build.py --vdatum: NOAA VDatum
east of about 91.5 W, CO-OPS station datums west of it), so the tiles' value here is the same inverse-distance
weighting of that region's points. A station with no NAVD88 datum, or one that would add over 0.3 ft of water (the unsafe direction: Rat Bayou's
puts MLLW above NAVD88), gets c = null (the page widens its range).

  python scripts/tide_datums.py --dwork DIR [--pilot FILE] [--stations FILE] [--datums DIR ...]

--dwork: the depth build's work folder, one folder per region with the vdatum.json it was built with; --pilot: the
vdatum.json of a region built elsewhere (the Grand Isle pilot, w9025n2915); --stations: CO-OPS's station list
(mdapi stations.json?type=tidepredictions) if already downloaded; --datums: folders of already downloaded CO-OPS
datums (datums_ID.json or d_ID.json). Anything missing is asked of CO-OPS, one request at a time.
"""
import argparse, json, math, os, re, sys, time, urllib.request
from datetime import date

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
MDAPI = "https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi"
FT = 3.28084
EXTRA = ["8761819", "8767911"]          # Hackberry Bay (upper Barataria), East Calcasieu Lake
# Back marsh and lake stations: the tide there lags hours behind the Gulf and is a fraction of its size
BASIN = {"8761899", "8762184", "8762525", "8761819", "8761927", "8761993", "8767816", "8767911"}
NAMES = {"8760172": "Chandeleur Light", "8760668": "Grand Pass", "8760922": "Southwest Pass", "8761108": "Bay Gardene",
         "8761115": "Bay Pomme d'Or", "8761305": "Shell Beach", "8761402": "the Rigolets", "8761431": "Rat Bayou",
         "8761487": "Chef Menteur Pass", "8761724": "Grand Isle", "8761819": "Hackberry Bay", "8761899": "Lafitte",
         "8761927": "New Canal (Lake Pontchartrain)", "8761993": "the Tchefuncte River", "8762075": "Port Fourchon",
         "8762084": "Leeville", "8762184": "Golden Meadow", "8762481": "Pelican Islands (Timbalier Bay)",
         "8762525": "Pointe au Chien", "8762928": "Cocodrie", "8763206": "Caillou Boca", "8763535": "Caillou Bay",
         "8763843": "Fourleague Bay", "8764227": "Amerada Pass", "8765251": "Cypremort Point",
         "8765551": "Southwest Pass (Vermilion Bay)", "8765785": "Intracoastal City", "8766072": "Freshwater Canal Locks",
         "8766941": "Joseph Harbor", "8767816": "Lake Charles", "8767911": "East Calcasieu Lake", "8768094": "Calcasieu Pass",
         "8769858": "East Sabine Lake"}

def get(url):
    time.sleep(0.5)                                  # gentle: one request at a time
    req = urllib.request.Request(url, headers={"User-Agent": "oceancast-tide-datums"})
    return json.load(urllib.request.urlopen(req, timeout=60))

def spot_stations():
    from oc_ingest.config import SPOTS
    ids = []
    for s in SPOTS:
        for k in ("tide", "wl"):
            if s.get(k) and s[k] not in ids:
                ids.append(s[k])
    return ids + [i for i in EXTRA if i not in ids]

def datums(sid, dirs):
    for d in dirs:
        for f in (f"datums_{sid}.json", f"d_{sid}.json"):
            p = os.path.join(d, f)
            if os.path.exists(p):
                return json.load(open(p))
    return get(f"{MDAPI}/stations/{sid}/datums.json?units=english")

def navd_minus_mllw(j):
    """NAVD88 minus MLLW at the station, ft (both on the station datum), or None"""
    if (j.get("units") or "feet").lower().startswith("met"):
        raise SystemExit("datums came back in metres: ask with units=english")
    m = {x.get("name"): x.get("value") for x in j.get("datums") or []}
    if m.get("NAVD88") is None or m.get("MLLW") is None:
        return None
    return round(m["NAVD88"] - m["MLLW"], 3)

def region_of(lat, lon, folders):
    """The depth region (0.45 x 0.40 degree box, id = its south-west corner) holding a point"""
    for rid in folders:
        m = re.match(r"^w(\d{4})n(\d{4})$", rid)
        w, s = -int(m[1]) / 100, int(m[2]) / 100
        if w <= lon < w + 0.45 and s < lat <= s + 0.40:
            return rid
    return None

def idw(points, lat, lon, k=12):
    """As depth_build.offset_grid: inverse squared distance over the nearest k points, longitudes scaled by
    cos(latitude). Metres."""
    d = sorted(((lat - la) ** 2 + ((lon - lo) * math.cos(math.radians(la))) ** 2 + 1e-6, v) for la, lo, v in points)[:k]
    return sum(v / d2 for d2, v in d) / sum(1 / d2 for d2, v in d)

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dwork", required=True)
    ap.add_argument("--pilot", help="vdatum.json the w9025n2915 pilot was built with")
    ap.add_argument("--stations")
    ap.add_argument("--datums", nargs="*", default=[])
    ap.add_argument("--out", default=os.path.join(ROOT, "oc_ingest", "tide_stations.json"))
    a = ap.parse_args()
    meta = json.load(open(a.stations)) if a.stations else get(f"{MDAPI}/stations.json?type=tidepredictions")
    meta = {s["id"]: s for s in (meta.get("stations") if isinstance(meta, dict) else meta)}
    pts = {}
    for rid in os.listdir(a.dwork):
        f = os.path.join(a.dwork, rid, "vdatum.json")
        if re.match(r"^w\d{4}n\d{4}$", rid) and os.path.exists(f):
            pts[rid] = json.load(open(f))["points"]
    if a.pilot:
        pts["w9025n2915"] = json.load(open(a.pilot))["points"]
    out = []
    for sid in spot_stations():
        s = meta.get(sid)
        if not s:
            print(f"{sid}: not a CO-OPS tide prediction station, left out"); continue
        lat, lon = round(s["lat"], 5), round(s["lng"], 5)
        st = navd_minus_mllw(datums(sid, a.datums))
        rid = region_of(lat, lon, pts)
        tiles = round(idw(pts[rid], lat, lon) * FT, 3) if rid else None
        c = round(st - tiles, 2) + 0.0 if st is not None and tiles is not None else None
        if c is not None and c < -0.3:
            # A station datum that puts MLLW well above where VDatum has it (Rat Bayou: NAVD88 0.9 ft below MLLW) would
            # add water to every depth: the unsafe direction. Treated as unknown instead (the page widens its range).
            print(f"{sid}: c {c} looks wrong (station datum), left unknown"); c = None
        out.append({"id": sid, "name": NAMES.get(sid, s["name"]), "lat": lat, "lon": lon,
                    "kind": "subordinate" if s.get("type") == "S" else "harmonic", "basin": sid in BASIN,
                    "navd_mllw": st, "tiles_navd_mllw": tiles, "region": rid, "c": c})
        print(f"{sid} {out[-1]['name']:32} {out[-1]['kind']:11} station {st} tiles {tiles} ({rid}) c {c}")
    json.dump({"generated": date.today().isoformat(),
               "about": "Tide stations for depth right now (scripts/tide_datums.py). navd_mllw: NAVD88 minus MLLW at the "
                        "station (CO-OPS datums, ft); tiles_navd_mllw: the same as the depth tiles used there; "
                        "c = navd_mllw - tiles_navd_mllw (null: the station has no NAVD88 datum, or one that would add over 0.3 ft of water).",
               "stations": out}, open(a.out, "w"), indent=1)
    print(f"{len(out)} stations in {a.out}")

if __name__ == "__main__":
    main()
