"""Build the map's depth tiles (the Louisiana coast, 65 boxes from `regions`) from NOAA BlueTopo and USGS CoNED.

Old NOAA surveys (before 1970) are deepened by scripts/depth_old_offsets.json (each one's measured gap to the newer
surveys it borders) and their pixels smoothed among themselves (their fill-ins step in whole fathoms).

Datum points for every region: scripts/depth_datum_points.json (NOAA VDatum one per 0.1 degree where it answers, about
east of 91.2 W; NOAA CO-OPS open-coast station datums west of that). One set for the whole coast, so neighbours match.

Not part of the hourly update: run by hand (or a one-off workflow) when the sources change. Needs numpy, rasterio,
pyogrio, shapely and pillow (pip install numpy rasterio pyogrio shapely pillow), unlike ingest.py.

Sources, per pixel, in this order:
  1. a measured survey: BlueTopo's (NOAA Office of Coast Survey; public domain) or CoNED's (USGS Coastal National
     Elevation Database, Northern Gulf of Mexico topobathy 2022), whichever survey is newer (BlueTopo on a tie);
  2. otherwise an estimate: CoNED's gap-filled model there (Void Fill, CUDEM, the 2010 coastal DEM, its channel
     filter), else BlueTopo's own interpolation ("NBS Generalization");
  3. CoNED areas from land lidar only (water surface, not bottom) get no depth.
  4. with --lakes (scripts/depth_lakes.py): USGS sonar of the lower Atchafalaya Basin lakes (Six Mile Lake, Grand
     Lake...), which CoNED only has as a water surface. Those depths are below the river's usual low level at Morgan
     City, not MLLW: their sources say "ref": "atch" (and "refgage", that level on USGS gauge 07381600).
Heights are NAVD88; they're moved to MLLW (low tide, the datum charts use) with NOAA VDatum offsets sampled over
the box (--vdatum, from scripts/depth_build.py vdatum), then written as feet below MLLW.

Tiles: {z}/{x}/{y}.png under --out, 256 px Web Mercator, zooms ZMIN..ZMAX. Each pixel is RGBA: R*256+G = depth in tenths
of a foot below MLLW, B = index into sources.json (the survey or model it came from), A = 255 where there's a
depth (0 for land, dry at low tide, or no data). The page colours them itself and reads the depth on tap.

Regions: the coast is cut into a fixed grid of 0.45 x 0.40 degree boxes (`regions` lists them; the pilot is
w9025n2915, Barataria Bay and Grand Isle). Each region is built on its own into <out>/<id>/ (tiles + sources.json, up
to 255 sources), holding only the pixels inside its box, so neighbours share edge tiles without drawing twice.
`index` then writes <out>/index.json, the list of built regions the page reads first.

Usage:
  python scripts/depth_build.py regions                               # the grid: id W S E N, one per line
  python scripts/depth_build.py fetch  W S E N --scheme GPKG --bt DIR  # download BlueTopo tiles touching the box
  python scripts/depth_build.py vdatum W S E N --path grid.json      # sample VDatum every 0.1 deg (water points only)
  python scripts/depth_build.py build  W S E N --region ID --bt DIR --coned VRT --meta GDB --vdatum grid.json --out DIR
  python scripts/depth_build.py index --out DIR

The BlueTopo tile scheme (GPKG) is listed at https://noaa-ocs-nationalbathymetry-pds.s3.amazonaws.com/?prefix=BlueTopo/_BlueTopo_Tile_Scheme/
(take the newest: NOAA republishes it as tiles are updated, and the older tile links then answer 404). CoNED: a VRT of the COGs under
https://noaa-nos-coastal-lidar-pds.s3.amazonaws.com/dem/CoNED_NGOM2_DEM_2022_9562/ with every source made an
absolute /vsicurl/ path; its footprints are NGOM2_CoNED_TBDEM_Spatial_Metadata.gdb (ScienceBase
61df2301d34ed79294021f13). VDatum answers only in the east (to about 91.5 W): elsewhere add points to the --vdatum
json from NOAA CO-OPS station datums, [lat, lon, v] with v = the MLLW height of NAVD88 zero in metres (NAVD88 minus
MLLW on the station datum; positive where low tide is below NAVD88 zero, e.g. +0.43 at Calcasieu Pass).

The tiles are published from their own repository, Kenny-Powers-55-g/LA-Fishing-depth (its Pages site is
/LA-Fishing-depth/ on the site's address). Build with --out set to a clone of it (it replaces the zoom folders and
sources.json there), check with `DEPTH=<clone> node tests/check_depth.js`, then commit and push that repository.
"""
import argparse, json, math, os, re, sys
_OLD = os.path.join(os.path.dirname(os.path.abspath(__file__)), "depth_old_offsets.json")
OLD_FIX = json.load(open(_OLD))["ft"] if os.path.exists(_OLD) else {}
from concurrent.futures import ThreadPoolExecutor

ZMIN, ZMAX = 10, 14
GRID_W, GRID_S, GRID_DX, GRID_DY, GRID_NX, GRID_NY = -94.30, 28.75, 0.45, 0.40, 13, 5   # 94.30-88.45 W, 28.75-30.75 N

def regions():
    """The fixed region grid: [(id, w, s, e, n)], id from the south-west corner (w9025n2915 = 90.25 W, 29.15 N)."""
    out = []
    for j in range(GRID_NY):
        for i in range(GRID_NX):
            w, s = round(GRID_W + GRID_DX * i, 2), round(GRID_S + GRID_DY * j, 2)
            out.append((f"w{round(-w * 100):04d}n{round(s * 100):04d}", w, s, round(w + GRID_DX, 2), round(s + GRID_DY, 2)))
    return out

def fetch(w, s, e, n, scheme, folder):
    """Download the delivered BlueTopo tiles touching the box (GeoTIFF + attribute table), checking their SHA-256."""
    import hashlib, urllib.request
    from pyogrio import raw
    meta, _, _, f = raw.read(scheme, bbox=(w, s, e, n), read_geometry=False)
    names = list(meta["fields"]); col = lambda k: f[names.index(k)]
    os.makedirs(folder, exist_ok=True)
    got = 0
    for t, tif, rat, delivered, sha_t, sha_r in zip(col("tile"), col("GeoTIFF_Link"), col("RAT_Link"), col("Delivered_Date"),
                                                    col("GeoTIFF_SHA256_Checksum"), col("RAT_SHA256_Checksum")):
        if not tif or not delivered:
            continue
        for url, path, sha in ((tif, os.path.join(folder, f"{t}.tif"), sha_t), (rat, os.path.join(folder, f"{t}.tif.aux.xml"), sha_r)):
            if os.path.exists(path) and (not sha or hashlib.sha256(open(path, "rb").read()).hexdigest() == sha):
                continue
            for attempt in range(4):
                try:
                    data = urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "oceancast-depth-build"}), timeout=300).read()
                    if sha and hashlib.sha256(data).hexdigest() != sha:
                        raise ValueError("checksum")
                    open(path, "wb").write(data); break
                except Exception as ex:          # noqa: BLE001 - retried, then reported
                    if attempt == 3:
                        raise SystemExit(f"fetch {url}: {ex}")
        got += 1
    print(f"fetch: {got} BlueTopo tiles in {folder}")

def index(out, date=""):
    """<out>/index.json: every built region (a folder with sources.json), for the page to read first."""
    regs = []
    for d in sorted(os.listdir(out)):
        p = os.path.join(out, d, "sources.json")
        if os.path.isfile(p):
            m = json.load(open(p))
            regs.append({"id": d, "box": m["box"], "zmin": m["zmin"], "zmax": m["zmax"], "generated": m.get("generated", ""),
                         "tiles": sum(len(v) for v in m["tiles"].values())})
    json.dump({"generated": date, "datum": "MLLW", "units": "0.1 ft", "regions": regs}, open(os.path.join(out, "index.json"), "w"),
              separators=(",", ":"))
    print(f"index: {len(regs)} regions, {sum(r['tiles'] for r in regs)} tiles")
R = 6378137.0
FT = 3.28084
TILE = 256

def mercator(lon, lat):
    return R * math.radians(lon), R * math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))

def tile_range(w, s, e, n, z):
    k = 2 ** z
    x0 = int((w + 180) / 360 * k)
    x1 = int((e + 180) / 360 * k)
    ty = lambda lat: int((1 - math.log(math.tan(math.radians(lat)) + 1 / math.cos(math.radians(lat))) / math.pi) / 2 * k)
    return x0, x1, ty(n), ty(s)

def tile_bounds_m(x, y, z):
    size = 2 * math.pi * R / 2 ** z
    left, top = -math.pi * R + x * size, math.pi * R - y * size
    return left, top - size, left + size, top

# ---------------------------------------------------------------- VDatum
def vdatum(w, s, e, n, path, step=0.05):
    import urllib.request
    def q(p):
        la, lo = p
        u = (f"https://vdatum.noaa.gov/vdatumweb/api/convert?s_x={lo}&s_y={la}&s_h_frame=NAD83_2011&s_v_frame=NAVD88"
             f"&s_v_unit=m&t_h_frame=NAD83_2011&t_v_frame=MLLW&t_v_unit=m&s_z=0&region=contiguous")
        try:
            j = json.load(urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": "oceancast-depth-build"}), timeout=30))
            v = float(j["t_z"])
            return [la, lo, v if v > -999 else None]
        except Exception:                       # noqa: BLE001 - a point VDatum can't convert is just left out
            return [la, lo, None]
    pts = [(round(s + step * i, 3), round(w + step * k, 3))
           for i in range(int(round((n - s) / step)) + 1) for k in range(int(round((e - w) / step)) + 1)]
    with ThreadPoolExecutor(4) as ex:
        out = [p for p in ex.map(q, pts) if p[2] is not None]
    json.dump({"source": "NOAA VDatum (NAVD88 to MLLW, metres; MLLW height of NAVD88 0)", "points": out}, open(path, "w"))
    print(f"vdatum: {len(out)} of {len(pts)} points converted")

def smooth_among(z, mask, b=8, r=5):
    """Mean of z over the masked pixels within about (2r+1)*b pixels, from b-pixel block means (cheap on big grids)."""
    import numpy as np
    H, W = z.shape; h, w = -(-H // b), -(-W // b)
    zz = np.zeros((h * b, w * b)); mm = np.zeros((h * b, w * b))
    zz[:H, :W] = np.where(mask, z, 0); mm[:H, :W] = mask
    s = zz.reshape(h, b, w, b).sum(axis=(1, 3)); n = mm.reshape(h, b, w, b).sum(axis=(1, 3))
    def box(a):
        a = np.pad(a, r).cumsum(0).cumsum(1); a = np.pad(a, ((1, 0), (1, 0)))
        k = 2 * r + 1
        return a[k:, k:] - a[:-k, k:] - a[k:, :-k] + a[:-k, :-k]
    S, N = box(s), box(n)
    avg = np.where(N > 0, S / np.maximum(N, 1), np.nan)
    return np.kron(avg, np.ones((b, b)))[:H, :W].astype("float32")

def flat_surface(z, r=2, tol=0.005):
    """True where z is level to within tol over the (2r+1)-square around each pixel (a hydro-flattened lake)."""
    import numpy as np
    hi = z.copy(); lo = z.copy(); H, W = z.shape
    for dy in range(-r, r + 1):
        for dx in range(-r, r + 1):
            if dx or dy:
                sh = np.full_like(z, np.nan)
                sh[max(0, dy):H + min(0, dy), max(0, dx):W + min(0, dx)] = z[max(0, -dy):H + min(0, -dy), max(0, -dx):W + min(0, -dx)]
                np.fmax(hi, sh, out=hi); np.fmin(lo, sh, out=lo)
                del sh
    return (hi - lo) < tol            # NaN anywhere in z compares False

def offset_grid(points, xs, ys, k=12):
    """MLLW offset (m) over the target grid by inverse-distance weighting of the nearest k datum points (lat/lon
    degrees). Nearest-k, so one coast-wide point set gives neighbouring regions the same offset at their shared
    edge, and dense VDatum points far away don't swamp a lone station."""
    import numpy as np
    lat = np.degrees(2 * np.arctan(np.exp(ys / R)) - math.pi / 2)
    lon = np.degrees(xs / R)
    LO, LA = np.meshgrid(lon, lat)
    P = np.array(points, "float64")
    d2 = (LA[..., None] - P[:, 0]) ** 2 + ((LO[..., None] - P[:, 1]) * np.cos(np.radians(P[:, 0]))) ** 2 + 1e-6
    if len(P) > k:
        far = np.partition(d2, k - 1, axis=-1)[..., k - 1:k]
        d2 = np.where(d2 <= far, d2, np.inf)
    wgt = 1 / d2
    return (wgt * P[:, 2]).sum(-1) / wgt.sum(-1)

# ---------------------------------------------------------------- sources
PLAIN = [   # raw ids and titles -> words (the tap shows them)
    (r"^US US graph ([HFWD])-?(\d{5})\b.*", r"NOAA hydrographic survey \1\2"),
    (r"^US US graph FE-?(\d+)\b.*", r"NOAA field examination FE\1"),
    (r"^US US (graph|reprt)\b.*", "NOAA chart update report"),
    (r"^E\d{5}\b.*", "US Army Corps of Engineers channel survey"),
    (r"^B\d{5}\b.*", "NOAA-registered outside survey"),
    (r"^([HFWD]\d{5})[A-Z]?$", r"NOAA hydrographic survey \1"),
    (r"^NGOM\d? - Selected areas of land.*", "USGS land elevation"),
    (r"^([A-Z][a-z]+(?: [A-Z][a-z]+)?), [A-Z][a-z]+.*(?:Coastal )?Digital Elevation Model.*", r"NOAA coastal elevation model (\1)"),
    (r"^Chandeleur Islands Topobathy$", "USGS Chandeleur Islands lidar"),
    (r"^\d{4} USACE NCMP Topobathy Lidar.*", "US Army Corps of Engineers coastal lidar"),
    (r"^Coastal Bathymetry Data Collected in (\d{4}) nearshore from West Ship Isl.*", r"USGS nearshore survey, Ship Island"),
    (r"^Mardi_Gras_Pass$", "Mardi Gras Pass survey"),
    (r"^Pearl River Single-Beam Sonar Data$", "Pearl River sonar survey"),
]
def plain(n):
    """A source's name as the tap shows it ("filled in from ..." kept in front)."""
    pre = "filled in from " if n.startswith("filled in from ") else ""
    n = n[len(pre):].replace(".interpolated", "")
    for pat, rep in PLAIN:
        if re.match(pat, n):
            n = re.sub(pat, rep, n); break
    return pre + n.replace("_", " ")

class Sources:
    """The list written to sources.json; index 0 is unused (B = 0 never means a source)."""
    def __init__(self):
        self.items, self.ix = [None], {}
    def add(self, key, item):
        item["n"] = plain(item["n"])
        if key not in self.ix:
            if len(self.items) >= 256:
                raise SystemExit("more than 255 sources: split the area")
            self.ix[key] = len(self.items)
            self.items.append(item)
        return self.ix[key]

def year_of(s):
    """The one year in a text, or None. Whole numbers only (survey H02072 is no year 2072), none after this year."""
    import datetime
    m = [int(y) for y in re.findall(r"(?<!\d)(1[89]\d\d|20\d\d)(?!\d)", str(s or "")) if int(y) <= datetime.date.today().year]
    return m[0] if len(m) == 1 else None               # a range ("1851 - 2019") is no single survey year

def bt_rat(aux):
    """BlueTopo contributor value -> (survey id, institution, year, interpolated)."""
    import xml.etree.ElementTree as ET
    out = {}
    for b in ET.parse(aux).getroot().iter("PAMRasterBand"):
        rat = b.find("GDALRasterAttributeTable")
        if rat is None:
            continue
        names = [f.find("Name").text for f in rat.findall("FieldDefn")]
        for row in rat.findall("Row"):
            v = dict(zip(names, [f.text for f in row.findall("F")]))
            sid = v.get("source_survey_id") or ""
            out[int(float(v["value"]))] = (sid, v.get("source_institution") or "", year_of(v.get("survey_date_end")),
                                           sid.startswith("NBS Generalization"))
    return out

def survey_name(sid, org):
    """A plain name for a BlueTopo contributor (its survey ids are codes, often with _ and , for spaces)."""
    sid = re.sub(r"[_,]+", " ", sid).strip()
    m = re.match(r"^([HFWD]\d{5})", sid)
    if m:
        return f"NOAA hydrographic survey {m.group(1)}"
    m = re.search(r"Chart (\d+) (\d{4})", sid)
    if m:
        return f"NOAA nautical chart {m.group(1)}"
    if re.search(r"\bDD-\d+", sid):
        return "NOAA chart update report"
    if "ida dem" in sid.lower():
        return "NOAA post-Hurricane Ida lidar"
    if "USACE" in org or "Army" in org:
        return "US Army Corps of Engineers survey"
    return sid[:60]

def coned_name(t):
    """A plain name for a CoNED source area."""
    t = re.sub(r"\s+", " ", t).strip()
    m = re.match(r"^((?:BA|LA|TE|PO|MR)-\d+)", t)
    if m:
        return f"CPRA {'monitoring' if 'Monitoring' in t else 'project'} survey {m.group(1)}"
    if t.startswith("eHydro"):
        return "US Army Corps of Engineers channel survey"
    if "BICM" in t:
        return "CPRA barrier island monitoring survey"
    if re.match(r"^[HFWD]\d{5}$", t):
        return f"NOAA hydrographic survey {t}"
    if t.startswith("USACE"):
        return "US Army Corps of Engineers survey"
    if "CUDEM" in t:                                    # the models, in plain words
        return "NOAA coastal elevation model (CUDEM)"
    if "Southern Louisiana" in t and "Elevation" in t:
        return "NOAA coastal elevation model, 2010"
    if t == "Void Fill":
        return "USGS fill between surveys"
    if "channel filter" in t:
        return "NOAA channel model"
    return t[:70]

# ---------------------------------------------------------------- build
def build(a):
    import numpy as np
    import rasterio
    from rasterio.enums import Resampling
    from rasterio.features import rasterize
    from rasterio.warp import reproject, transform_bounds
    from rasterio.windows import Window, from_bounds
    import pyogrio, shapely
    from PIL import Image

    os.environ.setdefault("OGR_ORGANIZE_POLYGONS", "SKIP")      # CoNED's footprints have thousands of parts
    w, s, e, n = a.box
    x0, x1, y0, y1 = tile_range(w, s, e, n, ZMAX)
    left, _, _, top = tile_bounds_m(x0, y0, ZMAX)
    _, bottom, right, _ = tile_bounds_m(x1, y1, ZMAX)
    W, H = (x1 - x0 + 1) * TILE, (y1 - y0 + 1) * TILE
    res = (right - left) / W
    dst_t = rasterio.transform.from_origin(left, top, res, res)
    print(f"grid {W} x {H} px at {res:.2f} m, z{ZMAX} tiles x {x0}-{x1}, y {y0}-{y1}")
    src = Sources()

    # BlueTopo: coarser tiles first, so a finer one (4 m inside 8 m) overwrites them
    bt_z = np.full((H, W), np.nan, "float32"); bt_c = np.zeros((H, W), "int32"); bt_year = np.zeros((H, W), "int16")
    bt_old = np.zeros((H, W), bool)
    tifs = sorted((f for f in os.listdir(a.bt) if f.endswith(".tif")), key=lambda f: -rasterio.open(os.path.join(a.bt, f)).res[0])
    for f in tifs:
        p = os.path.join(a.bt, f)
        rat = bt_rat(p + ".aux.xml")
        with rasterio.open(p) as d:
            # contributor 0 is "NBS Generalization" (the between-surveys estimate), so nodata here is -1: with 0,
            # GDAL nudges real zeros to 1.4e-45 and they matched nothing (Black Bay lost its estimates)
            z = np.full((H, W), np.nan, "float32"); c = np.full((H, W), -1, "float32")
            reproject(rasterio.band(d, 1), z, dst_transform=dst_t, dst_crs="EPSG:3857", dst_nodata=np.nan, resampling=Resampling.bilinear)
            reproject(rasterio.band(d, 3), c, dst_transform=dst_t, dst_crs="EPSG:3857", dst_nodata=-1, resampling=Resampling.nearest)
        c = np.rint(c).astype("int32")
        ok = ~np.isnan(z) & (c >= 0)
        cid = np.zeros((H, W), "int32"); yr = np.zeros((H, W), "int16")
        for v in np.unique(c[ok]):
            sid, org, year, interp = rat.get(v, ("", "", None, True))
            name = survey_name(sid, org)
            m = ok & (c == v)
            if year and year < 1970 and not interp:
                bt_old |= m                                     # smoothed below: their fill-ins step in whole fathoms
                hid = re.search(r"\b([HFWD]\d{5})\b", sid)
                fix = OLD_FIX.get(hid.group(1)) if hid else None
                if fix:
                    z[m] -= fix / FT                            # deeper: the bottom has sunk since (scripts/depth_old_offsets.json)
                    name = f"{name}, deepened {fix:g} ft to match newer surveys"
            if interp:
                ix = src.add("bt-gen", {"n": "NOAA BlueTopo estimate between surveys", "k": "estimated", "via": "NOAA BlueTopo"})
            elif ".interpolated" in sid or re.search(r"(?<![a-z])interp(?![a-z])", sid, re.I):   # filled in between soundings (ids use _)
                ix = src.add(f"bti:{name}:{year}", {"n": f"filled in from {name}", "y": year, "k": "estimated", "via": "NOAA BlueTopo"})
                interp = True
            else:
                ix = src.add(f"bt:{name}:{year}", {"n": name, "y": year, "k": "survey", "via": "NOAA BlueTopo"})
            cid[m] = ix; yr[m] = (year or 0) if not interp else -1
        bt_z[ok] = z[ok]; bt_c[ok] = cid[ok]; bt_year[ok] = yr[ok]
        print(f"BlueTopo {f}: {int(ok.sum())} px")

    # CoNED: read at about 8 m from the cloud-optimised copy, with its source footprints on the same grid
    cn_z = np.full((H, W), np.nan, "float32"); cn_c = np.zeros((H, W), "int32")
    with rasterio.open(a.coned) as d:
        b = transform_bounds("EPSG:3857", d.crs, left, bottom, right, top)
        if b[0] >= d.bounds.right or b[2] <= d.bounds.left or b[1] >= d.bounds.top or b[3] <= d.bounds.bottom:
            b = None                                                # box outside CoNED (south of about 29.05 N)
        if b is not None:
            win = from_bounds(*b, d.transform).round_offsets().round_lengths()
            # clip to the model: rasterio clips the read itself but the transform below would still be the unclipped
            # window's, stretching and shifting the data (the w9430 column and the n2875 row overrun its edges)
            win = win.intersection(Window(0, 0, d.width, d.height))
            f = max(1, int(round(8 / d.res[0])))
            shape = (int(win.height // f), int(win.width // f))
            z = d.read(1, window=win, out_shape=shape, masked=True, resampling=Resampling.average).filled(np.nan).astype("float32")
            wt = d.window_transform(win) * rasterio.Affine.scale(win.width / shape[1], win.height / shape[0])
            crs = d.crs
    if b is not None:
        meta, _, geom, vals = pyogrio.raw.read(a.meta, bbox=b, columns=["Title", "Date_Acquired", "Data_Type"])
        names = list(meta["fields"])
        rows = []
        for i in range(len(geom)):
            t, dt, ty = (vals[names.index(k)][i] for k in ("Title", "Date_Acquired", "Data_Type"))
            # Topobathy lidar is measured too (USACE NCMP 2016/2018, USGS Chandeleur Islands 2015); the other
            # "Topobathy" areas are models (CUDEM, the coastal DEMs, Void Fill) and stay estimates
            lidar = "Topobathymetric Lidar" in str(ty) or str(t).endswith("Islands Topobathy")
            kind = "survey" if "Bathymetry" in str(ty) or lidar else "land" if "Topographic" in str(ty) else "model"
            # a year in the title wins: some rows carry an older project date ("BICM: 2015 Bathymetric Survey", dated 2002)
            rows.append((kind, year_of(t) or year_of(dt), str(t), shapely.from_wkb(geom[i])))
        order = {"model": 0, "land": 1, "survey": 2}
        rows.sort(key=lambda r: (order[r[0]], r[1] or 0))                  # newer surveys drawn last: they win overlaps
        shapes = []
        for kind, yr, t, g in rows:
            if kind == "survey":
                ix = src.add(f"cn:{coned_name(t)}:{yr}", {"n": coned_name(t), "y": yr, "k": "survey", "via": "USGS CoNED"})
            elif kind == "model":
                ix = src.add("cn-model:" + t, {"n": coned_name(t), "k": "estimated", "via": "USGS CoNED"})
            else:
                ix = src.add("cn-land", {"n": "land lidar (water surface, not the bottom)", "k": "none", "via": "USGS CoNED"})
            shapes.append((g, ix))
        cidx = rasterize(shapes, out_shape=shape, transform=wt, fill=0, dtype="int32") if shapes else np.zeros(shape, "int32")
        reproject(z, cn_z, src_transform=wt, src_crs=crs, src_nodata=np.nan, dst_transform=dst_t, dst_crs="EPSG:3857",
                  dst_nodata=np.nan, resampling=Resampling.bilinear)
        reproject(cidx, cn_c, src_transform=wt, src_crs=crs, src_nodata=0, dst_transform=dst_t, dst_crs="EPSG:3857",
                  dst_nodata=0, resampling=Resampling.nearest)
        print(f"CoNED: {int((~np.isnan(cn_z)).sum())} px from {len(rows)} source areas")
    else:
        print("CoNED: box outside the model")

    # merge
    kind = np.array([""] + [it["k"] for it in src.items[1:]])
    yr_of = np.array([0] + [it.get("y") or 0 for it in src.items[1:]], "int16")
    bt_meas = (bt_c > 0) & (kind[bt_c] == "survey")
    cn_meas = (cn_c > 0) & (kind[cn_c] == "survey") & ~np.isnan(cn_z)
    use_bt = bt_meas & (~cn_meas | (bt_year >= yr_of[cn_c]))
    use_cn = cn_meas & ~use_bt
    est_cn = ~use_bt & ~use_cn & (cn_c > 0) & (kind[cn_c] == "estimated") & ~np.isnan(cn_z)
    # CoNED's models (CUDEM above all) hold a flat water surface, about -0.1 m NAVD88, over open water they have no
    # bottom for (Black Bay, Lake Eloi, Bay Gardene read 0.2 ft everywhere). That's no depth: use BlueTopo's estimate
    # there if it has one, else leave it unknown (the tap then falls back to the other depth lookups).
    surface = est_cn & (cn_z > -0.2)
    est_cn &= ~surface
    print(f"  CoNED model water surface (not a bottom): {int(surface.sum())} px")
    # BlueTopo's estimates don't go where CoNED's land lidar says land or marsh (rule 3): its 1930s fill-ins
    # painted depth over marsh there (w9070n2915). Its measured soundings still count everywhere.
    # But land lidar hydro-flattens lakes to one exact level (Lake Charles -0.12 m, Prien Lake -0.15 m, spread 0.00):
    # that's water with no bottom, so BlueTopo's estimate counts there. Marsh varies (spread 0.05-0.13 m).
    # The same goes for a model's surface pixels: flat ones are water (Black Bay), uneven ones marsh (w9070n2915).
    cn_land = ((cn_c > 0) & (kind[cn_c] == "none") | surface) & ~flat_surface(cn_z)
    est_bt = ~use_bt & ~use_cn & ~est_cn & ~cn_land & (bt_c > 0) & ~np.isnan(bt_z)
    z = np.full((H, W), np.nan, "float32"); c = np.zeros((H, W), "int32")
    for m, zz, cc in ((use_bt, bt_z, bt_c), (use_cn, cn_z, cn_c), (est_cn, cn_z, cn_c), (est_bt, bt_z, bt_c)):
        z[m] = zz[m]; c[m] = cc[m]
    # Old surveys' fill-ins sit in flat terraces a fathom (6 ft) apart: smooth those pixels among themselves, ~0.8 km
    old = (use_bt | est_bt) & bt_old
    if old.any():
        z[old] = smooth_among(z, old)[old]
        print(f"  old survey pixels smoothed: {int(old.sum())} px")
    pts = json.load(open(a.vdatum))["points"]
    if not pts:
        raise SystemExit("build: no datum points (VDatum has none here: add CO-OPS station points to the --vdatum json)")
    xs = left + res * (np.arange(0, W, 32) + 16); ys = top - res * (np.arange(0, H, 32) + 16)
    off = np.kron(offset_grid(pts, xs, ys), np.ones((32, 32)))[:H, :W].astype("float32")
    depth = -(z + off) * FT                                             # feet below MLLW
    if a.lakes:
        # USGS sonar of the lower Atchafalaya Basin lakes (scripts/depth_lakes.py): not tidal, so measured below the
        # river's usual low level at Morgan City, not MLLW (sources carry "ref": "atch"; the page says so). Its tracks
        # win over estimates and over surveys before 2018; its fill between tracks only goes where there's no survey.
        lz = np.full((H, W), np.nan, "float32"); lk = np.zeros((H, W), "float32")
        with rasterio.open(a.lakes) as d:
            reproject(rasterio.band(d, 1), lz, dst_transform=dst_t, dst_crs="EPSG:3857", dst_nodata=np.nan, resampling=Resampling.nearest)
            reproject(rasterio.band(d, 2), lk, dst_transform=dst_t, dst_crs="EPSG:3857", dst_nodata=0, resampling=Resampling.nearest)
            tg = d.tags()
        lft = float(tg["ref_navd88_ft"]) - lz * FT
        ref = {"ref": "atch", "refgage": float(tg["ref_gage_ft"]), "via": "USGS (Kroes 2022)"}
        cur = np.where(np.isnan(depth) | (depth < 0.1), 0, c)
        surv_new = (cur > 0) & (kind[cur] == "survey") & (yr_of[cur] >= 2018)
        meas = (lk == 1) & ~np.isnan(lft) & ~surv_new
        filled = (lk == 2) & ~np.isnan(lft) & ~((cur > 0) & (kind[cur] == "survey"))
        if meas.any() or filled.any():
            name = "USGS sonar survey of the Atchafalaya Basin lakes, 2014-17"
            ix1 = src.add("atch-sonar", {"n": name, "k": "survey", **ref})
            ix2 = src.add("atch-fill", {"n": "filled in from " + name, "k": "estimated", **ref})
            depth[meas] = lft[meas]; c[meas] = ix1
            depth[filled] = lft[filled]; c[filled] = ix2
        print(f"  Atchafalaya lakes sonar: {int(meas.sum())} px tracks, {int(filled.sum())} px filled in")
    has = ~np.isnan(depth) & (depth >= 0.1)
    # Only pixels inside the region's own box are written, judged by pixel centre at every zoom (so neighbours
    # share edge tiles and each pixel is drawn by exactly one region). The halving below works on the whole grid
    # and the box is cut afterwards, so a block across the edge goes to the region holding its centre.
    bx0, by0 = mercator(w, s); bx1, by1 = mercator(e, n)
    def inbox(k, h, wd):
        cx = left + res * k * (np.arange(wd) + 0.5); cy = top - res * k * (np.arange(h) + 0.5)
        return ((cy > by0) & (cy <= by1))[:, None] & ((cx >= bx0) & (cx < bx1))[None, :]
    d10 = np.where(has, np.clip(np.round(depth * 10), 1, 65535), 0).astype("uint16")
    c = np.where(has, c, 0)
    has = has & inbox(1, H, W)                                         # for the counts below
    for label, m in (("survey (BlueTopo)", use_bt), ("survey (CoNED)", use_cn), ("estimate (CoNED)", est_cn), ("estimate (BlueTopo)", est_bt)):
        print(f"  {label}: {int((m & has).sum())} px")

    # tiles
    if not a.region:
        raise SystemExit("build: --region ID (from `regions`) is needed")
    a.out = os.path.join(a.out, a.region)
    os.makedirs(a.out, exist_ok=True)
    import shutil                                   # old tiles go: a smaller box must not leave stale ones behind
    for d in os.listdir(a.out):
        if d.isdigit() and os.path.isdir(os.path.join(a.out, d)):
            shutil.rmtree(os.path.join(a.out, d))
    total, count, have = 0, 0, {}
    D, C = d10, c.astype("uint8")
    surv = np.array([False] + [it["k"] == "survey" for it in src.items[1:]] + [False] * (256 - len(src.items)))
    for zoom in range(ZMAX, ZMIN - 1, -1):
        if zoom < ZMAX:                                     # halve: mean depth; a survey's source over an estimate's
            h2, w2 = D.shape[0] // 2, D.shape[1] // 2
            blk = D[:h2 * 2, :w2 * 2].reshape(h2, 2, w2, 2).astype("float32")
            cb = C[:h2 * 2, :w2 * 2].reshape(h2, 2, w2, 2)
            valid = blk > 0
            nvalid = valid.sum(axis=(1, 3))
            mean = np.where(nvalid >= 2, (blk * valid).sum(axis=(1, 3)) / np.maximum(nvalid, 1), 0)
            D = np.round(mean).astype("uint16")
            # the source: a survey's only if more than half the valid children are survey (else low zooms showed
            # nearly every estimate as a survey), then the highest index of that kind
            ns = (valid & surv[cb]).sum(axis=(1, 3))
            want = (2 * ns > nvalid)[:, None, :, None]          # a tie goes to the estimate, so hatching survives
            key = np.where(valid & (surv[cb] == want), cb.astype("int32") + 256, 0)
            C = np.where(nvalid >= 2, key.max(axis=(1, 3)) % 256, 0).astype("uint8")
        k = 2 ** (ZMAX - zoom)
        cut = inbox(k, D.shape[0], D.shape[1])
        Dz, Cz = np.where(cut, D, 0).astype("uint16"), np.where(cut, C, 0).astype("uint8")
        tx0, ty0 = x0 // k, y0 // k
        offx, offy = (x0 - tx0 * k) * TILE // k, (y0 - ty0 * k) * TILE // k     # the grid starts on a z-max tile edge
        pad = np.zeros((D.shape[0] + offy + TILE, D.shape[1] + offx + TILE), "uint16"); pad[offy:offy + D.shape[0], offx:offx + D.shape[1]] = Dz
        padc = np.zeros(pad.shape, "uint8"); padc[offy:offy + D.shape[0], offx:offx + D.shape[1]] = Cz
        for ty in range(0, pad.shape[0] - TILE + 1, TILE):
            for tx in range(0, pad.shape[1] - TILE + 1, TILE):
                dd = pad[ty:ty + TILE, tx:tx + TILE]
                if not dd.any():
                    continue
                cc = padc[ty:ty + TILE, tx:tx + TILE]
                rgba = np.dstack([(dd >> 8).astype("uint8"), (dd & 255).astype("uint8"), cc, np.where(dd > 0, 255, 0).astype("uint8")])
                p = os.path.join(a.out, str(zoom), str(tx0 + tx // TILE), f"{ty0 + ty // TILE}.png")
                os.makedirs(os.path.dirname(p), exist_ok=True)
                Image.fromarray(rgba, "RGBA").save(p, optimize=True)
                total += os.path.getsize(p); count += 1
                have.setdefault(str(zoom), []).append([tx0 + tx // TILE, ty0 + ty // TILE])
        print(f"z{zoom}: tiles so far {count}, {total / 1e6:.1f} MB")
    json.dump({"generated": a.date, "box": [w, s, e, n], "zmin": ZMIN, "zmax": ZMAX, "datum": "MLLW", "units": "0.1 ft",
               "sources": src.items, "tiles": have}, open(os.path.join(a.out, "sources.json"), "w"), separators=(",", ":"))
    print(f"{count} tiles, {total / 1e6:.1f} MB, {len(src.items) - 1} sources")

if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["regions", "fetch", "vdatum", "build", "index"])
    ap.add_argument("box", nargs="*", type=float, metavar="W S E N")
    ap.add_argument("--path"); ap.add_argument("--scheme"); ap.add_argument("--region")
    ap.add_argument("--bt"); ap.add_argument("--coned"); ap.add_argument("--meta"); ap.add_argument("--vdatum"); ap.add_argument("--lakes", help="build: the Atchafalaya lakes grid from depth_lakes.py")
    ap.add_argument("--out", default="../la-fishing-depth"); ap.add_argument("--date", default="")
    ap.add_argument("--step", type=float, default=0.1, help="vdatum: point spacing, degrees (offsets vary slowly)")
    a, extra = ap.parse_known_args()
    if a.cmd in ("fetch", "vdatum", "build") and len(a.box) != 4:
        raise SystemExit(f"{a.cmd}: needs the box W S E N")
    if a.cmd == "regions":
        for r in regions():
            print(*r)
    elif a.cmd == "fetch":
        fetch(*a.box, a.scheme, a.bt)
    elif a.cmd == "vdatum":
        vdatum(*a.box, a.path or (extra[0] if extra else "vdatum.json"), a.step)
    elif a.cmd == "index":
        index(a.out, a.date)
    else:
        if a.region and a.region not in {r[0] for r in regions()}:
            raise SystemExit(f"build: {a.region} isn't in the region grid")
        build(a)
