"""Build chartrigs.json (the Rigs layer's platforms in state water) from NOAA's electronic charts.

BOEM's list, which the hourly job downloads, only covers federal water, so the rigs, wellheads and old platforms in the
bays and within about 3 miles of the beach come from the charts instead. Run by hand, about once a year:

    pip install pyogrio shapely
    python3 scripts/chart_platforms.py <folder for downloads> [rigs.json]     writes chartrigs.json in the repo

Sources (both US government, public domain):
  NOAA ENC Direct to GIS, "Offshore Platform" points of the harbor, approach and coastal charts
  BOEM block polygons clipped to federal water (BlockPolygonsClipped.gdb.zip): a point in any block is in federal water,
  where BOEM's own list is the one to trust (the charts still show hundreds of platforms it says are gone)

Rows: [lat, lon, kind, year, name]. kind: N = a platform, X = ruins (the chart says so); year: of the newest survey or
notice the chart used for it, or null; name: as charted, left off when there is none."""
import collections, datetime, json, math, os, re, sys, time, urllib.parse, urllib.request, zipfile

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ENC = "https://encdirect.noaa.gov/arcgis/rest/services/encdirect/"
LAYERS = (("enc_harbour", "Harbor.Offshore_Platform_point"), ("enc_approach", "Approach.Offshore_Platform_point"),
          ("enc_coastal", "Coastal.Offshore_Platform_point"))      # most detailed first
BLOCKS = "https://www.data.boem.gov/Mapping/Files/BlockPolygonsClipped.gdb.zip"
BOX = (-93.95, 28.85, -88.75, 30.45)                               # west, south, east, north: Louisiana's coast
SAME_MI, BOEM_MI = .05, .1                                         # one platform on two charts; one BOEM lists too


def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": "OceanCast-data-build"})
    with urllib.request.urlopen(req, timeout=90) as r:
        return r.read()


def miles(a, b):
    return math.hypot((a[0] - b[0]) * 69.05, (a[1] - b[1]) * 69.17 * math.cos(math.radians(a[0])))


def tidy(name):
    """The charted name without brackets and labels ("Platform: (Stone Energy-102-3)" -> "Stone Energy-102-3")."""
    n = re.sub(r"^\W*platform\s*:\s*", "", str(name or "").strip(), flags=re.I)
    n = re.sub(r"[()]+", " ", n)
    return re.sub(r"\s+", " ", n).strip(" -.")[:40]


def chart_points():
    out = []
    for svc, name in LAYERS:
        ids = {l["name"]: l["id"] for l in json.loads(get(f"{ENC}{svc}/MapServer?f=json"))["layers"]}   # the numbers move
        off = 0
        while True:
            q = urllib.parse.urlencode(dict(where="1=1", outFields="CATOFP,CONDTN,OBJNAM,SORDAT", outSR=4326, inSR=4326, f="json",
                                            geometry=",".join(map(str, BOX)), geometryType="esriGeometryEnvelope",
                                            spatialRel="esriSpatialRelIntersects", resultOffset=off, resultRecordCount=1000))
            j = json.loads(get(f"{ENC}{svc}/MapServer/{ids[name]}/query?{q}"))
            if "features" not in j:
                raise SystemExit(f"{svc}: {j}")
            out += [(f["geometry"]["y"], f["geometry"]["x"], f["attributes"]) for f in j["features"]]
            off += len(j["features"])
            time.sleep(1)
            if not j.get("exceededTransferLimit") and len(j["features"]) < 1000:
                break
        print(svc, off)
    return out


def main(tmp, rigs=None):
    import pyogrio.raw, shapely
    os.makedirs(tmp, exist_ok=True)
    gdb = os.path.join(tmp, "BlockPolygonsClipped.gdb")
    if not os.path.isdir(gdb):
        z = os.path.join(tmp, "blocks.zip")
        open(z, "wb").write(get(BLOCKS))
        zipfile.ZipFile(z).extractall(tmp)
    blocks = shapely.from_wkb(pyogrio.raw.read(gdb)[2])            # NAD27: up to about 100 ft off, fine for this
    tree = shapely.STRtree(blocks)
    boem = json.load(open(rigs))["rigs"] if rigs else []
    keep, cells = [], collections.defaultdict(list)
    for la, lo, a in chart_points():
        if a.get("CATOFP") == "mooring tower" or len(tree.query(shapely.Point(lo, la), predicate="intersects")):
            continue
        if any(miles((la, lo), r) < BOEM_MI for r in boem):
            continue
        y, name = str(a.get("SORDAT") or "")[:4], tidy(a.get("OBJNAM"))
        year = int(y) if y.isdigit() and int(y) > 1900 else None
        c = (round(la * 200), round(lo * 200))
        hit = next((p for i in (-1, 0, 1) for j in (-1, 0, 1) for p in cells[c[0] + i, c[1] + j] if miles(p, (la, lo)) < SAME_MI), None)
        if hit:
            if (year or 0) > (hit[3] or 0):                        # the newest word on it
                hit[2:4] = ["X" if str(a.get("CONDTN")) == "2" else "N", year]
            hit[4] = hit[4] or name
            continue
        p = [round(la, 4), round(lo, 4), "X" if str(a.get("CONDTN")) == "2" else "N", year, name]
        keep.append(p)
        cells[c].append(p)
    rows = [p if p[4] else p[:4] for p in keep]
    print(len(rows), collections.Counter(p[2] for p in rows), "named", sum(len(p) > 4 for p in rows))
    with open(os.path.join(HERE, "chartrigs.json"), "w") as f:
        json.dump({"as_of": datetime.date.today().isoformat(), "source": "NOAA electronic charts (ENC Direct to GIS)", "rigs": rows},
                  f, separators=(",", ":"))


if __name__ == "__main__":
    main(*sys.argv[1:])
