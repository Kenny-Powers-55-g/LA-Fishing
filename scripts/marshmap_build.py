#!/usr/bin/env python3
"""Builds marsh/: the quiet base map (water, marsh, swamp, land, towns, roads) that map.html draws in its own colours.

Sources, all public domain except the launch list and the fixes (modified Copernicus Sentinel data 2026, free with that credit):
  water   NOAA C-CAP version 2 high-resolution water, Louisiana, from 2021 aerial photos, 1 m
  ground  NOAA C-CAP BETA 10 m land cover, coastal Louisiana, 2015-17 photos
  rest    USGS National Land Cover Database 2021, 30 m: north Louisiana's ground, the neighbouring states, open Gulf
  roads   Census TIGERweb primary and secondary roads, and TIGER/Line 2023 local roads for the way in to each launch
  levees  US Army Corps of Engineers National Levee Database, to tell a levee from a canal's spoil bank
  fixes   marsh_fixes.json beside this file: ground the water map calls water, from Sentinel-2 pictures of late 2026
  bayous  USGS National Hydrography Dataset centre lines, only for named streams the photos lose under trees
Land changes slowly, so run it by hand once a year or so. It needs numpy, scipy, pillow, rasterio, shapely, pyshp,
opencv-python-headless and scikit-image, about 15 GB of disk in the cache folder, and a couple of hours:

    python3 scripts/marshmap_build.py <cache dir> <water.tif> <la10.tif> <nhd.gpkg> <launches.json> [w,s,e,n]

The two C-CAP files are la_2021_ccap_v2_hires_water_20240312.zip and la_2015_ccap_beta_10meter_landcover.tif from
https://coastalimagery.blob.core.windows.net/ccap-landcover/ and the NHD file is NHD_H_Louisiana_State_GPKG.zip from
https://prd-tnm.s3.amazonaws.com/. Give a box to rebuild only the tiles that touch it, for a quick try.

Each tile is a 512 px picture whose grey value is the kind of ground x 30 (KINDS below); app.js gives each kind a colour
for the light, dark and sun themes. Tile z/x/y are ordinary web-map numbers for 512 px tiles, so tile zoom 11 is the
detail of map zoom 12. Up to zoom 11, a tile that is missing inside the core is all water. Zooms 12 and 13 exist only
where they show something the coarser tile doesn't: index.json's "have" lists them and "sparse" lists the all-water ones
whose wider tile isn't, both as runs of rows: 1018/1695-1698 is column 1018, rows 1695 to 1698.
"""
import io, json, math, os, shutil, sqlite3, sys, time, urllib.parse, urllib.request, zipfile
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
import numpy as np
import cv2
import rasterio
from PIL import Image, ImageDraw
from rasterio.transform import from_origin
from rasterio.warp import Resampling, reproject, transform_bounds
from rasterio.windows import Window, from_bounds
from scipy import ndimage as ni
from skimage.morphology import skeletonize

KINDS = ["water", "marsh", "swamp", "land", "town", "road", "beach"]
WMS = "https://www.mrlc.gov/geoserver/mrlc_display/wms"
LAYER = "NLCD_2021_Land_Cover_L48"
LEVEES = "https://geospatial.sec.usace.army.mil/dls/rest/services/NLD/Public/FeatureServer"
FIXES = os.path.join(os.path.dirname(os.path.abspath(__file__)), "marsh_fixes.json")
TIGER = "https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb"
CORE = (-94.55, 28.75, -88.25, 33.25)     # full detail: Louisiana and its edges
WIDE = (-99.0, 26.5, -83.0, 36.5)         # enough to fill the screen when zoomed out
ZMAX, ZWIDE, ZMIN, T = 13, 8, 4, 512
ZN, ZNW = 12, 10                          # zooms the 30 m land cover is fetched at: core, wide
E = 20037508.342789244
B, PAD = 4096, 64                         # the work is done in blocks of B px (8 x 8 tiles) with PAD px of their neighbours
# NLCD's published map colours -> its class numbers
NLCD = {(70, 107, 159): 11, (209, 222, 248): 11, (222, 197, 197): 21, (217, 146, 130): 22, (235, 0, 0): 23, (171, 0, 0): 24,
        (179, 172, 159): 31, (104, 171, 95): 41, (28, 95, 44): 42, (181, 197, 143): 43, (204, 184, 121): 52, (223, 223, 194): 71,
        (220, 217, 57): 81, (171, 108, 40): 82, (184, 217, 235): 90, (108, 159, 184): 95}
# class -> kind, for the ground that isn't water. C-CAP's "unconsolidated shore" (19) is mostly weedy flats in the delta.
N_KIND = {21: 3, 22: 4, 23: 4, 24: 4, 31: 3, 41: 3, 42: 3, 43: 3, 52: 3, 71: 3, 81: 3, 82: 3, 90: 2, 95: 1}
C_KIND = {2: 4, 8: 3, 11: 3, 12: 3, 20: 3, 13: 2, 14: 2, 16: 2, 15: 1, 17: 1, 18: 1, 19: 1}
GROUND = (1, 2, 3, 4, 6)                  # every kind but water and road
DELTAS = ((-89.62, 28.85, -88.9, 29.36), (-91.65, 29.2, -91.15, 29.65))   # river deltas: "shore" there is weeds and mud, not beach
N_TREE, C_TREE = (41, 42, 43, 90), (11, 13, 16)


def tile_xy(lon, lat, z):
    n, r = 2 ** z, math.radians(lat)
    return (lon + 180) / 360 * n, (1 - math.asinh(math.tan(r)) / math.pi) / 2 * n


def tiles(box, z):
    x0, y1 = tile_xy(box[0], box[1], z)
    x1, y0 = tile_xy(box[2], box[3], z)
    return int(x0), int(y0), int(x1), int(y1)


def res(z):
    return 2 * E / 2 ** z / T


def lut(d):
    a = np.zeros(256, np.uint8)
    for k, v in d.items():
        a[k] = v
    return a


def get(url, path):
    if os.path.exists(path):
        return open(path, "rb").read()
    for i in range(6):
        try:
            b = urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "map-build"}), timeout=180).read()
            if b[:4] in (b"\x89PNG", b"PK\x03\x04") or b[:1] == b"{":
                open(path + ".part", "wb").write(b)
                os.replace(path + ".part", path)
                return b
            err = b[:200]
        except Exception as e:
            err = e
        time.sleep(3 * (i + 1))
    raise SystemExit(f"failed: {url} {err}")


class Grid:
    """One raster at web-map zoom z that covers whole blocks around a box, kept on disk (memmap)."""
    def __init__(self, cache, name, box, z, dtype=np.uint8):
        x0, y0, x1, y1 = tiles(box, z)
        k = 2 ** max(0, z - 8)          # edges on zoom 8 tiles, so every zoom halves cleanly
        self.z, self.x0, self.y0 = z, x0 // k * k * T, y0 // k * k * T
        self.w, self.h = (x1 // k + 1) * k * T - self.x0, (y1 // k + 1) * k * T - self.y0
        self.path = f"{cache}/{name}_{z}.u8"
        if not os.path.exists(self.path) or os.path.getsize(self.path) != self.w * self.h:
            with open(self.path, "wb") as f:
                f.truncate(self.w * self.h)
        self.a = np.memmap(self.path, dtype, "r+", shape=(self.h, self.w))

    def read(self, x, y, w, h, fill=0, step=1):
        """A window by its world pixel; what falls outside the raster reads as fill. step: every step-th pixel only."""
        if step > 1:
            o = np.full((h // step, w // step), fill, np.uint8)
            yy, xx = np.arange(h // step) * step + y - self.y0, np.arange(w // step) * step + x - self.x0
            r, c = (yy >= 0) & (yy < self.h), (xx >= 0) & (xx < self.w)
            if r.any() and c.any():
                o[np.ix_(r, c)] = self.a[yy[r][0]:yy[r][-1] + 1:step, xx[c][0]:xx[c][-1] + 1:step]
            return o
        o = np.full((h, w), fill, np.uint8)
        ax, ay = x - self.x0, y - self.y0
        x0, y0, x1, y1 = max(0, ax), max(0, ay), min(self.w, ax + w), min(self.h, ay + h)
        if x1 > x0 and y1 > y0:
            o[y0 - ay:y1 - ay, x0 - ax:x1 - ax] = self.a[y0:y1, x0:x1]
        return o


# ---- downloads ----
def nlcd(cache, name, box, z):
    """The 30 m land cover as class numbers, from the map server's picture of it."""
    done, g = f"{cache}/{name}.done", Grid(cache, name, box, z)
    if os.path.exists(done):
        return
    keys = np.array(list(NLCD))
    vals = np.array(list(NLCD.values()), np.uint8)

    def one(j):
        bx, by = j
        r = res(z)
        x, y = g.x0 + bx, g.y0 + by
        q = dict(service="WMS", version="1.1.1", request="GetMap", layers=LAYER, styles="", srs="EPSG:3857", format="image/png",
                 bbox=f"{-E + x * r},{E - (y + 4096) * r},{-E + (x + 4096) * r},{E - y * r}", width=4096, height=4096)
        im = Image.open(io.BytesIO(get(WMS + "?" + urllib.parse.urlencode(q), f"{cache}/n{z}_{x}_{y}.png")))
        a = np.asarray(im.convert("RGB")).astype(np.int32)
        flat = a[..., 0] << 16 | a[..., 1] << 8 | a[..., 2]
        out = np.zeros(flat.shape, np.uint8)
        # the server's colours sit a few steps off the published ones, so each takes the nearest; white (no data) is the sea
        for v in np.unique(flat):
            c = np.array([v >> 16, v >> 8 & 255, v & 255])
            out[flat == v] = 11 if (c == 255).all() else vals[((keys - c) ** 2).sum(1).argmin()]
        out = out[:g.h - by, :g.w - bx]
        g.a[by:by + out.shape[0], bx:bx + out.shape[1]] = out
    jobs = [(x, y) for y in range(0, g.h, 4096) for x in range(0, g.w, 4096)]
    with ThreadPoolExecutor(2) as ex:
        for i, _ in enumerate(ex.map(one, jobs)):
            print(f"{name} {i + 1}/{len(jobs)}", flush=True)
    g.a.flush()
    open(done, "w").close()


def gulf(cache):
    """Ground near the open Gulf and the sounds: 1 within about 500 m, 2 within 300 m. Not in the river deltas."""
    g, n = Grid(cache, "gulf", WIDE, ZNW), Grid(cache, "nlcdw", WIDE, ZNW)
    x0, y0, x1, y1 = [v * T for v in tiles((CORE[0], CORE[1], CORE[2], 31), ZNW)]
    x1 += T; y1 += T
    sea = n.read(x0, y0, x1 - x0, y1 - y0, 11) == 11
    lab, k = ni.label(~sea)                                                    # breakwaters and rigs don't count as shore
    sea |= (np.bincount(lab.ravel()) < 12)[lab]
    off = cv2.distanceTransform(sea.astype(np.uint8), cv2.DIST_L2, 5) > 15     # a kilometre or more from any ground
    lab, _ = ni.label(off)
    off = np.isin(lab, np.setdiff1d(np.unique(lab[-1]), 0))
    d = cv2.distanceTransform((~off).astype(np.uint8), cv2.DIST_L2, 5)
    o = (d < 24).astype(np.uint8) + (d < 20)
    for b in DELTAS:
        (ax, ay), (bx, by) = [[int(v * T) for v in tile_xy(lo, la, ZNW)] for lo, la in ((b[0], b[3]), (b[2], b[1]))]
        o[max(0, ay - y0):by - y0, ax - x0:bx - x0] = 0
    g.a[y0 - g.y0:y1 - g.y0, x0 - g.x0:x1 - g.x0] = o
    g.a.flush()


def query(service, lid, name, cache, base=None, **more):
    out, off = [], 0
    while True:
        q = dict(where="1=1", outSR=4326, outFields="OBJECTID", f="json", geometryPrecision=5, resultOffset=off, resultRecordCount=1000)
        q.update(more)
        j = json.loads(get(f"{base or f'{TIGER}/{service}/MapServer'}/{lid}/query?" + urllib.parse.urlencode(q), f"{cache}/{name}_{off}.json"))
        fs = j.get("features", [])
        out += fs
        off += len(fs)
        if not fs or not j.get("exceededTransferLimit"):
            return out


def main_roads(cache):
    """[1 = interstate, 2 = US highway, 4 = state highway, [(lon, lat)...]]"""
    layers = json.loads(get(f"{TIGER}/Transportation/MapServer?f=json", cache + "/layers.json"))["layers"]
    out = []
    for l in layers:
        kind = {"Primary Roads": 1, "Secondary Roads Interstates and US Highways": 2, "Secondary Roads 72_1k scale": 4}.get(l["name"])
        if kind:
            for bx in range(-95, -88):
                for by in range(28, 34):
                    for f in query("Transportation", l["id"], f"t{l['id']}_{bx}_{by}", cache, geometry=f"{bx},{by},{bx + 1},{by + 1}",
                                   geometryType="esriGeometryEnvelope", inSR=4326, maxAllowableOffset=.00003):
                        out += [(kind, p) for p in f["geometry"]["paths"]]
    return out


def launch_roads(cache, launches, mains):
    """The shortest way by local road from each boat launch to a main road, so every launch is joined up and nothing else is.
    Also every public road near the coast: not drawn, but ground along one is somewhere people live and drive."""
    import shapefile
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import dijkstra
    from scipy.spatial import cKDTree
    ids, pts, ea, eb, ed, hub, public = {}, [], [], [], [], set(), []

    def node(p):
        k = (round(p[0], 6), round(p[1], 6))
        if k not in ids:
            ids[k] = len(pts)
            pts.append(k)
        return ids[k]
    for c in range(1, 128, 2):
        b = get(f"https://www2.census.gov/geo/tiger/TIGER2023/ROADS/tl_2023_22{c:03d}_roads.zip", f"{cache}/roads_{c:03d}.zip")
        z = zipfile.ZipFile(io.BytesIO(b))
        f = {e: io.BytesIO(z.read(next(n for n in z.namelist() if n.endswith("." + e)))) for e in ("shp", "shx", "dbf")}
        for r in shapefile.Reader(**f).iterShapeRecords():
            kind = r.record["MTFCC"]
            if kind not in ("S1100", "S1200", "S1400", "S1500", "S1630", "S1640", "S1740", "S1780"):
                continue
            n = [node(p) for p in r.shape.points]
            if kind in ("S1100", "S1200", "S1400") and r.shape.bbox[1] < 31.4:
                public.append((0, r.shape.points))
            if kind in ("S1100", "S1200"):
                hub.update(n)
            for a, b2 in zip(n, n[1:]):
                p, q = pts[a], pts[b2]
                ea.append(a); eb.append(b2)
                ed.append(math.hypot((p[0] - q[0]) * 96000, (p[1] - q[1]) * 111000) * (1.5 if kind in ("S1500", "S1740", "S1780") else 1) + .01)
    n, P = len(pts), np.array(pts)
    src = n                              # one extra point joined to every main road at no cost
    ea += [src] * len(hub); eb += list(hub); ed += [1e-6] * len(hub)
    g = coo_matrix((ed, (ea, eb)), shape=(n + 1, n + 1)).tocsr()
    dist, prev = dijkstra(g, directed=False, indices=src, return_predecessors=True)
    k = np.array([96000, 111000])
    tree, used, out, missed = cKDTree(P * k), set(), [], 0
    for la, lo, *_ in launches:
        d, i = tree.query([lo * 96000, la * 111000])
        if d > 400 or not np.isfinite(dist[i]) or dist[i] > 40000:
            missed += 1
            continue
        path = [pts[i]]
        while prev[i] != src and prev[i] >= 0 and i not in used:
            used.add(i)
            i = prev[i]
            path.append(pts[i])
        if len(path) > 1:
            out.append((3, path))
    print("launch roads", len(out), "launches with no road near", missed, flush=True)
    return out, public


def levees(cache):
    """The Corps of Engineers' levee lines"""
    return [(1, p) for lid in (11, 15) for f in query("", lid, f"levee{lid}", cache, base=LEVEES, geometry="-94.05,28.9,-88.8,31.4", outFields="*",
                                                     geometryType="esriGeometryEnvelope", inSR=4326) for p in (f.get("geometry") or {}).get("paths", [])]


def bayous(gpkg):
    """Centre lines of the named streams and canals, as lists of (lon, lat)."""
    import shapely
    db, out = sqlite3.connect(f"file:{gpkg}?mode=ro", uri=True), []
    cols = [r[1] for r in db.execute("pragma table_info(NHDFlowline)")]
    geom = next(c for c in cols if c.lower() in ("shape", "geom", "geometry"))
    name, ft = next(c for c in cols if c.lower() == "gnis_name"), next(c for c in cols if c.lower() == "ftype")
    for (b,) in db.execute(f"select {geom} from NHDFlowline where {name} is not null and {name}<>'' and {ft} in (460,336,558)"):
        env = b[3] >> 1 & 7
        g = shapely.force_2d(shapely.from_wkb(b[8 + (0, 32, 48, 48, 64)[env]:]))
        out += [list(p.coords) for p in getattr(g, "geoms", [g])]
    return out


class Lines:
    """Lines in world pixels at zoom 13, found by box."""
    def __init__(self, rows):
        self.kind = np.array([k for k, _ in rows])
        self.p = []
        for _, p in rows:
            a = np.asarray(p, float)
            r = np.radians(a[:, 1])
            self.p.append(np.stack([(a[:, 0] + 180) / 360, (1 - np.arcsinh(np.tan(r)) / math.pi) / 2], 1) * 2 ** ZMAX * T)
        self.box = np.array([[*p.min(0), *p.max(0)] for p in self.p]) if rows else np.zeros((0, 4))

    def near(self, x, y, w, h, z):
        k, b = 2 ** (ZMAX - z), self.box
        return np.nonzero((b[:, 2] >= (x - 4) * k) & (b[:, 0] <= (x + w + 4) * k) & (b[:, 3] >= (y - 4) * k) & (b[:, 1] <= (y + h + 4) * k))[0]

    def draw(self, x, y, w, h, z, width):
        """Mask of the lines in a window of zoom z; width maps a line's kind to its width in pixels."""
        k = 2 ** (ZMAX - z)
        im = Image.new("L", (w, h))
        d = ImageDraw.Draw(im)
        for i in self.near(x, y, w, h, z):
            if width.get(int(self.kind[i])):
                d.line([(a / k - x, c / k - y) for a, c in self.p[i]], fill=1, width=width[int(self.kind[i])])
        return np.asarray(im).astype(bool)


# ---- the full-detail picture: how much of each 8 m pixel is water, and the kind of ground that isn't ----
def blur(a, s):
    return cv2.GaussianBlur(np.asarray(a, np.float32), (0, 0), s, borderType=cv2.BORDER_REPLICATE)


DISK = lambda r: cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1))
W = {}


def fixes():
    """The outlines in marsh_fixes.json with their kinds (0 = leave the ground as it is), and the holes in each"""
    f = json.load(open(FIXES))["places"]
    return Lines([(KINDS.index(p["kind"]) if p["kind"] else 0, p["rings"][0]) for p in f]), [Lines([(0, h) for h in p["rings"][1:]]).p for p in f]


def start(cache, water, la10, roads, streams, state, keep):
    cv2.setNumThreads(1)
    W.update(cache=cache, water=water, la10=la10, roads=roads, streams=streams, state=state, keep=keep, fixes=fixes(),
             nl=Grid(cache, "nlcd", CORE, ZN), wide=Grid(cache, "nlcdw", WIDE, ZNW), gulf=Grid(cache, "gulf", WIDE, ZNW))


def warp(path, x, y, n, resampling, level=None):
    """A raster on our zoom 13 grid"""
    r = res(ZMAX)
    l, t = -E + x * r, E - y * r
    with rasterio.open(path, **({} if level is None else {"overview_level": level})) as d:
        b = transform_bounds("EPSG:3857", d.crs, l, t - n * r, l + n * r, t, densify_pts=21)
        w = from_bounds(*b, d.transform)
        c0, r0 = max(0, int(w.col_off) - 8), max(0, int(w.row_off) - 8)
        c1, r1 = min(d.width, int(w.col_off + w.width) + 8), min(d.height, int(w.row_off + w.height) + 8)
        if c1 <= c0 or r1 <= r0:
            return np.zeros((n, n), np.float32 if resampling == Resampling.average else np.uint8)
        a = d.read(1, window=Window(c0, r0, c1 - c0, r1 - r0))
        avg = resampling == Resampling.average
        o = np.zeros((n, n), np.float32 if avg else np.uint8)
        if a.any():
            reproject(a.astype(np.float32) if avg else a, o, src_transform=d.transform * rasterio.Affine.translation(c0, r0), src_crs=d.crs,
                      dst_transform=from_origin(l, t, r, r), dst_crs="EPSG:3857", resampling=resampling)
    return o


def master(job):
    x, y = job
    n, X, Y = B + 2 * PAD, x - PAD, y - PAD
    k = 2 ** (ZMAX - ZN)
    nl = W["nl"].read(X // k, Y // k, n // k, n // k, 11).repeat(k, 0).repeat(k, 1)
    fg, kg = Grid(W["cache"], "frac", CORE, ZMAX), Grid(W["cache"], "kind", CORE, ZMAX)
    put = lambda g, a: g.a.__setitem__((slice(y - g.y0, y - g.y0 + B), slice(x - g.x0, x - g.x0 + B)), a[PAD:-PAD, PAD:-PAD])
    w = warp(W["water"], X, Y, n, Resampling.average, 0)
    if not w.any() and (nl == 11).all():
        put(fg, np.full((n, n), 255, np.uint8)); put(kg, np.ones((n, n), np.uint8))
        return
    la = warp(W["la10"], X, Y, n, Resampling.nearest)
    inside = W["state"].draw(X, Y, n, n)
    nw = nl == 11
    # The 1 m water stops 50-100 m off the bank of big bays, lakes and the Gulf (everything past that reads "not water").
    # There, water is what both land covers call water, and the strip of 10 m water between that and the bank.
    dry = w < .5
    open_ = dry & nw & ((la == 21) | (la == 0) & inside)
    # north of the 10 m land cover there is only the 30 m one: take its water only where it is wide
    broad = cv2.morphologyEx(open_.astype(np.uint8), cv2.MORPH_OPEN, DISK(5)).astype(bool)
    sea = np.where(la == 0, broad, open_)
    grow = cv2.dilate(cv2.morphologyEx(sea.astype(np.uint8), cv2.MORPH_OPEN, DISK(4)), DISK(6)).astype(bool)
    sea |= grow & dry & ((la == 21) | (la == 0) & nw)
    sea |= ~inside & nw & (la == 0)            # outside Louisiana
    w = np.maximum(w, sea)
    # named bayous that trees hide from the camera: the mapped centre line, where no water was seen beside it
    tree = np.where(la == 0, np.isin(nl, N_TREE), np.isin(la, C_TREE))
    line = W["streams"].draw(X, Y, n, n, ZMAX, {0: 1})
    lost = line & ~cv2.dilate((w > .4).astype(np.uint8), DISK(5)).astype(bool) & cv2.erode(tree.astype(np.uint8), DISK(1)).astype(bool)
    lost = cv2.dilate(lost.astype(np.uint8), DISK(6)).astype(bool) & line & (w < .5)
    w[lost] = np.maximum(w[lost], .75)
    # the ground: each kind's share of the pixels around, so the edges come out smooth and single odd pixels go
    ground = np.where(la == 0, 0, lut(C_KIND)[la])
    sN = np.where(la == 0, lut(N_KIND)[nl], 0)
    if (la == 19).any():
        gk = 2 ** (ZMAX - ZNW)
        gx, gy = np.arange(X, X + n) // gk, np.arange(Y, Y + n) // gk
        near = W["gulf"].read(gx[0], gy[0], gx[-1] - gx[0] + 1, gy[-1] - gy[0] + 1)[np.ix_(gy - gy[0], gx - gx[0])]
        ground[(near > 0) & (la == 19) | (near > 1) & (la == 20)] = 6
    score = np.stack([blur(ground == i, 1.6) + blur(sN == i, 2.6) for i in GROUND])
    score[2] += score[3]
    score[3] = 0
    kind = np.uint8(GROUND)[score.argmax(0)]
    # a town is where roofs and paving are thick on the ground, not one road or camp: the yards between them count too
    kind[(kind == 3) & np.where(la == 0, blur(sN == 4, 4) > .5, blur(la == 2, 6) > .2)] = 4
    none = score.max(0) < .04                                 # new ground well inside old water
    if none.any():
        far = np.stack([blur(lut(N_KIND)[nl] == i, 8) for i in range(1, 4)]) + np.array([1e-4, 0, 0])[:, None, None]
        kind[none] = far.argmax(0).astype(np.uint8)[none] + 1
    if (la > 0).any():
        kind = banks(X, Y, n, w, kind, la)
    # places the water map gets wrong, or that were built since 2021: see marsh_fixes.json
    for i in W["fixes"][0].near(X, Y, n, n, ZMAX):
        im = Image.new("1", (n, n))
        for j, ring in enumerate([W["fixes"][0].p[i]] + W["fixes"][1][i]):
            ImageDraw.Draw(im).polygon([(a - X, c - Y) for a, c in ring], fill=int(j == 0))
        m = np.asarray(im)
        w[m] = 0
        if W["fixes"][0].kind[i]:
            kind[m] = W["fixes"][0].kind[i]
    put(fg, np.round(w * 255).astype(np.uint8))
    put(kg, kind)


def banks(X, Y, n, w, kind, la):
    """Spoil banks: the thin strips of dirt piled beside canals. Dry ground to the land cover, but on a map of marsh they
    look like roads or piers, so they take the colour of what grows on them: trees and brush, or grass. What stays land:
    anything over about 50 m wide, and strips by a public road, a levee, a town, farmland or the Gulf beach."""
    wet = w >= .5
    solid = np.isin(kind, (3, 4)) & ~wet
    wide = cv2.morphologyEx(solid.astype(np.uint8), cv2.MORPH_OPEN, DISK(3))
    lab, c = ni.label(wide)                                   # a fat spot where two banks meet is still a bank
    wide[(np.bincount(lab.ravel(), minlength=c + 1) < 250)[lab]] = 0
    thin = (kind == 3) & (cv2.dilate(wide, DISK(3)) == 0)
    if not thin.any():
        return kind
    keep = W["keep"].draw(X, Y, n, n, ZMAX, {0: 11, 1: 17}) | (cv2.dilate((wide & (kind == 4)).astype(np.uint8), DISK(12)) > 0)
    gk = 2 ** (ZMAX - ZNW)
    gx, gy = np.arange(X, X + n) // gk, np.arange(Y, Y + n) // gk
    keep |= W["gulf"].read(gx[0], gy[0], gx[-1] - gx[0] + 1, gy[-1] - gy[0] + 1)[np.ix_(gy - gy[0], gx - gx[0])] > 0
    farm = cv2.blur(wide.astype(np.float32), (41, 41)) > .15
    canal = cv2.dilate(wet.astype(np.uint8), DISK(8)) > 0
    thin &= ~keep & ~farm & canal & (la > 0)
    wood = blur(np.isin(la, (11, 12, 13, 14, 16, 17)), 3) >= blur(np.isin(la, (2, 8, 20)), 3)
    return np.where(thin, np.where(wood, 2, 1), kind).astype(np.uint8)


def half(cache, z, box=None):
    """Zoom z from zoom z + 1: water shares averaged, and the kind most of the dry ground has"""
    f1, k1, f0, k0 = (Grid(cache, n, CORE, q) for n, q in (("frac", z + 1), ("kind", z + 1), ("frac", z), ("kind", z)))
    x0, x1, y0, y1 = 0, f0.w, 0, f0.h
    if box:
        b = tiles(box, z)
        m = B >> ZMAX - z
        x0, y0 = max(0, b[0] * T - f0.x0 - m), max(0, b[1] * T - f0.y0 - m)
        x1, y1 = min(f0.w, (b[2] + 1) * T - f0.x0 + m), min(f0.h, (b[3] + 1) * T - f0.y0 + m)
    for y in range(y0, y1, 1024):
        at = (2 * (f0.x0 + x0), 2 * (f0.y0 + y), 2 * (x1 - x0), 2 * min(1024, y1 - y))
        f, k = f1.read(*at, 255).astype(np.float32), k1.read(*at, 1)
        sq = lambda a: a[::2, ::2] + a[1::2, ::2] + a[::2, 1::2] + a[1::2, 1::2]
        f0.a[y:min(y + 1024, y1), x0:x1] = np.round(sq(f) / 4)
        d = 256 - f
        s = np.stack([sq(d * (k == i)) for i in GROUND])
        k0.a[y:min(y + 1024, y1), x0:x1] = np.uint8(GROUND)[s.argmax(0)]


def wet(f, z):
    """Water or not. Half a pixel or more is water; a channel narrower than that stays as a thin line if it is long enough."""
    f = blur(f, .6)
    m = f >= .5
    thin = f >= {13: .26, 12: .28, 11: .32, 10: .38}.get(z, .42)
    # (the middles of big water are taken out first: they can't matter here, and thinning them is slow)
    line = skeletonize(thin & ~cv2.erode(m.astype(np.uint8), DISK(5)).astype(bool))
    lab, n = ni.label(line & ~cv2.erode(m.astype(np.uint8), DISK(1)).astype(bool) | m, np.ones((3, 3)))
    size = np.bincount(lab.ravel(), minlength=n + 1)
    small = {13: 9, 12: 8, 11: 7, 10: 6}.get(z, 5)
    edge = np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))
    ok = size >= small
    ok[edge] = True
    ok[0] = False
    m = ok[lab]
    # and the islands too small to draw
    lab, n = ni.label(~m)
    size = np.bincount(lab.ravel(), minlength=n + 1)
    edge = np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))
    ok = size < {13: 7, 12: 5, 11: 4}.get(z, 3)
    ok[edge] = False
    ok[0] = False
    return m | ok[lab]


# road widths in pixels by zoom: 1 interstate, 2 US highway, 4 state highway, 3 the way in to a launch
ROAD_W = {13: {1: 3, 2: 3, 4: 2, 3: 2}, 12: {1: 2, 2: 2, 4: 2, 3: 1}, 11: {1: 2, 2: 2, 4: 1}, 10: {1: 2, 2: 1}, 9: {1: 1}, 8: {1: 1}, 7: {1: 1}}


def draw(z, X, Y, w, h):
    """The finished map in a window of zoom z (world pixels)"""
    f, k = Grid(W["cache"], "frac", CORE, z), Grid(W["cache"], "kind", CORE, z)
    a, g = f.read(X, Y, w, h, 255).astype(np.float32) / 255, k.read(X, Y, w, h, 1)
    if z <= ZWIDE:                       # past the core, the 30 m land cover alone
        p = 2 ** (ZNW - z)
        q = min(p, 8)
        n = W["wide"].read(X * p, Y * p, w * p, h * p, 11, p // q)
        sq = lambda m: m.reshape(h, q, w, q).mean((1, 3), dtype=np.float32)
        kd = np.stack([sq(lut(N_KIND)[n] == i) for i in GROUND]).argmax(0)
        kd = np.uint8(GROUND)[kd]
        x0, y0, x1, y1 = [v * 2 ** z * T for v in (*tile_xy(CORE[0], CORE[3], 0), *tile_xy(CORE[2], CORE[1], 0))]
        yy, xx = np.ogrid[Y:Y + h, X:X + w]
        out = (xx < x0) | (xx >= x1) | (yy < y0) | (yy >= y1)
        a, g = np.where(out, sq(n == 11), a), np.where(out, kd, g)
    else:
        # the ground again by what is around it, so the kinds don't fray
        d = 1 - a + .02
        g = np.uint8(GROUND)[np.stack([blur(d * (g == i), .8) for i in GROUND]).argmax(0)]
    water = wet(a, z)
    # a scrap of one kind inside another takes the kind around it
    odd = np.zeros(g.shape, bool)
    for i in GROUND:
        lab, n = ni.label((g == i) & ~water, np.ones((3, 3)))
        size = np.bincount(lab.ravel(), minlength=n + 1)
        size[0] = 1 << 30
        odd |= (size < {13: 30, 12: 14, 11: 7, 10: 4, 9: 4}.get(z, 7))[lab]
    odd &= cv2.dilate(water.astype(np.uint8), DISK(1)) == 0
    at = ni.distance_transform_edt(odd, return_distances=False, return_indices=True)
    g = g[tuple(at)]
    o = np.where(water, 0, g).astype(np.uint8)
    if z in ROAD_W:
        o[W["roads"].draw(X, Y, w, h, z, ROAD_W[z])] = 5
    return o


def up(a, x, y, n, k):
    """What the page would draw for a part of tile a at k times the size"""
    return np.stack([cv2.resize((a[y:y + n, x:x + n] == i).astype(np.float32), None, fx=k, fy=k, interpolation=cv2.INTER_LINEAR) for i in range(7)]).argmax(0)


PAL = sum([[i * 30] * 3 for i in range(8)], [])


def save(t, z, x, y):
    im = Image.fromarray(t, "P")
    im.putpalette(PAL)
    os.makedirs(f"{W['out']}/{z}/{x}", exist_ok=True)
    f = f"{W['out']}/{z}/{x}/{y}.{EXT}"
    if EXT == "webp":
        im.convert("RGB").save(f, lossless=True, quality=100, method=4)
    else:
        im.save(f, optimize=True, bits=4)
    return os.path.getsize(f)


EXT = "webp"
# a closer tile is kept when more than this share of its pixels turn from water to ground (or back) against the coarser one
GAIN = {12: .004, 13: .006}


def cut(job):
    """One block of tiles -> [(z, x, y, bytes or 0 for all water, share that the coarser tile gets wrong)]"""
    z, bx, by, n, box, out = job
    W["out"] = out
    a = draw(z, bx * T - PAD, by * T - PAD, n * T + 2 * PAD, n * T + 2 * PAD)[PAD:-PAD, PAD:-PAD]
    if z > 11:
        c = draw(z - 1, bx * T // 2 - PAD, by * T // 2 - PAD, n * T // 2 + 2 * PAD, n * T // 2 + 2 * PAD)[PAD:-PAD, PAD:-PAD]
    got = []
    for dy in range(n):
        for dx in range(n):
            x, y = bx + dx, by + dy
            if not (box[0] <= x <= box[2] and box[1] <= y <= box[3]):
                continue
            t = a[dy * T:(dy + 1) * T, dx * T:(dx + 1) * T]
            gain = 1
            if z > 11:
                u = up(c, dx * T // 2, dy * T // 2, T // 2, 2)
                gain = float(((u == 0) != (t == 0)).mean())
            size = 0
            if t.any() and (z <= 11 or gain >= GAIN[z]):
                size = save(np.ascontiguousarray(t), z, x, y)
            elif t.any():
                size = -1
            got.append((z, x, y, size, round(gain, 4)))
    return got


def ranges(names):
    """["5/7", "5/8", "5/9", "6/2"] -> "5/7-9 6/2": tiles of one column that follow each other, as first-last"""
    out = []
    for x, y in sorted(names):
        if out and out[-1][0] == x and out[-1][2] == y - 1:
            out[-1][2] = y
        else:
            out.append([x, y, y])
    return " ".join(f"{x}/{a}" + (f"-{b}" if b > a else "") for x, a, b in out)


def main(cache, water, la10, gpkg, launches, box=None):
    os.makedirs(cache, exist_ok=True)
    box = tuple(map(float, box.split(","))) if box else None
    out = "marsh" if not box else cache + "/sample/marsh"
    nlcd(cache, "nlcd", CORE, ZN)
    nlcd(cache, "nlcdw", WIDE, ZNW)
    gulf(cache)
    mains = main_roads(cache)
    ways, public = launch_roads(cache, json.load(open(launches))["launches"], mains)
    roads, keep = Lines(mains + ways), Lines(public + levees(cache))
    streams = Lines([(0, p) for p in bayous(gpkg)])
    print("road pieces", len(roads.p), "named stream pieces", len(streams.p), flush=True)
    st = query("State_County", 0, "state", cache, where="STUSAB='LA'", maxAllowableOffset=.0001)
    state = State([p for f in st for p in f["geometry"]["rings"]])
    g = [Grid(cache, n, CORE, z) for n in ("frac", "kind") for z in range(ZMAX, ZMIN - 1, -1)][0]
    with ProcessPoolExecutor(2, initializer=start, initargs=(cache, water, la10, roads, streams, state, keep)) as ex:
        ready = cache + "/detail.done"           # delete this file to work the detail out again
        jobs = [] if os.path.exists(ready) and not box else [(x, y) for y in range(g.y0, g.y0 + g.h, B) for x in range(g.x0, g.x0 + g.w, B)]
        if box:
            a, b, c, d = [v * T for v in tiles(box, ZMAX)]
            jobs = [(x, y) for x, y in jobs if x < c + T and x + B > a and y < d + T and y + B > b]
        t0 = time.time()
        for i, _ in enumerate(ex.map(master, jobs)):
            if i % 20 == 19 or i + 1 == len(jobs):
                print(f"detail {i + 1}/{len(jobs)} {time.time() - t0:.0f} s", flush=True)
        for z in range(ZMAX - 1, ZMIN - 1, -1) if jobs else ():
            half(cache, z, box)
        print("halved", flush=True)
        if not box:
            open(ready, "w").close()
        shutil.rmtree(out, ignore_errors=True) if box else [shutil.rmtree(f"{out}/{z}", ignore_errors=True) for z in range(ZMIN, ZMAX + 1)]
        rows = []
        for z in range(ZMIN, ZMAX + 1):
            b = tiles(box or (WIDE if z <= ZWIDE else CORE), z)
            n = 4
            rows_z = sum(ex.map(cut, [(z, x, y, n, b, out) for x in range(b[0] // n * n, b[2] + 1, n) for y in range(b[1] // n * n, b[3] + 1, n)]), [])
            s = [r[3] for r in rows_z if r[3] > 0]
            print(f"zoom {z}: {len(s)} tiles, {sum(s) / 1e6:.1f} MB, biggest {max(s, default=0) / 1e3:.0f} KB, all water {sum(r[3] == 0 for r in rows_z)}, "
                  f"nothing to add {sum(r[3] < 0 for r in rows_z)}", flush=True)
            rows += rows_z
    json.dump(rows, open(cache + "/rows.json", "w"))
    have = {z: {(r[1], r[2]) for r in rows if r[0] == z and r[3] > 0} for z in range(ZMIN, ZMAX + 1)}
    blue = {z: {(r[1], r[2]) for r in rows if r[0] == z and r[3] == 0} for z in range(12, ZMAX + 1)}
    # an all-water tile needs no entry where the wider tile is all water too: the page gets there by itself
    wide_blue = {11: {(r[1], r[2]) for r in rows if r[0] == 11 and r[3] == 0}, **blue}
    blue = {z: {(x, y) for x, y in v if (x // 2, y // 2) not in wide_blue[z - 1]} for z, v in blue.items()}
    ix = {"zmin": ZMIN, "zmax": ZMAX, "kinds": KINDS, "ext": EXT, "core": CORE, "wide": WIDE}
    ix["have"] = {str(z): " ".join(f"{x}/{y}" for x, y in sorted(v)) if z < 12 else ranges(v) for z, v in have.items()}
    ix["sparse"] = {str(z): ranges(v) for z, v in blue.items()}
    json.dump(ix, open(out + "/index.json", "w"), separators=(",", ":"))
    print("index.json", os.path.getsize(out + "/index.json"), "bytes", flush=True)


class State(Lines):
    """Louisiana's outline, to tell where the 1 m water was mapped"""
    def __init__(self, rings):
        super().__init__([(0, p) for p in rings])

    def draw(self, x, y, w, h):
        im = Image.new("L", (w, h))
        d = ImageDraw.Draw(im)
        for p in self.p:
            d.polygon([(a - x, c - y) for a, c in p], fill=1)
        return np.asarray(im).astype(bool)


if __name__ == "__main__":
    main(*sys.argv[1:])
