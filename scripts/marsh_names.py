#!/usr/bin/env python3
"""Builds marsh/names.json: the names of lakes, bays, bayous, passes, canals, islands and points on the marsh map.

Run by hand when the map is rebuilt, or about once a year:

    python3 scripts/marsh_names.py <cache dir> <NOAA C-CAP 1 m water .tif> <NOAA C-CAP 10 m land cover .tif>

Names: the official US list, USGS GNIS (Louisiana, and the border waters of Mississippi and Texas).
Shapes: USGS National Hydrography Dataset, matched by GNIS number. Water today: NOAA C-CAP 2021 (1 m and 10 m), and
our own marsh/ tiles where C-CAP has a hole (it leaves out the biggest open waters). All public domain.
Needs numpy, pillow, rasterio, shapely, scipy, scikit-image and pyogrio. About 25 minutes the first time (1.4 GB
download, then a 10 m water grid of the state), 5 after that.

How a name gets its place:
- A lake or bay goes to the middle of its water: the widest part of its NHD outline that is water today, or, without an
  outline, the widest water close to its GNIS point.
- A bayou, canal, river or pass keeps its line (NHD; without one, a path through the water from its mouth to its source,
  or the way the water runs at its point). The page turns the name to follow it.
- A river's line stops where it runs into a named lake, so a reservoir keeps its own name.
- A bayou whose banks have gone and that NHD has no line for stays at its GNIS point, as on the USGS topo maps.
- The Intracoastal Waterway and other dredged channels NHD doesn't name, or names wrongly, follow the US Army Corps of
  Engineers' own centre lines (National Channel Framework), kept in marsh_names_known.json ("line").
- A name with no water left at its place is dropped. "(historical)" names and the words in BAD are never used.
Size sets the zoom a name starts at; marsh_names_known.json beside this file sets it for the waters anglers use most, and
holds the few names added or changed by hand.

names.json has one list for each thing, all in the same order, the most important name first: n the names; s the start
zoom x 10; k the kind (0 water, 1 channel, 2 land); w a size in m (a channel's width if 50 m or more; for a lake or bay,
how far the shore is from the place if 150 m or more, so the page knows how far it may move the name off a pin; else 0);
p the place, latitudes and longitudes x q in Google's polyline letters (one point, or a line, with a space between
separate lines, or between the places a very long lake is named).
"""
import collections, csv, heapq, io, json, math, os, pickle, re, sys, time, urllib.request, zipfile
import numpy as np, rasterio, shapely, shapely.ops
from PIL import Image
from rasterio import features
from rasterio.transform import from_origin
from rasterio.warp import Resampling, reproject, transform
from rasterio.windows import Window
from scipy import ndimage
from shapely import LineString, Point

HERE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
S3 = "https://prd-tnm.s3.amazonaws.com/StagedProducts/"
E = 20037508.342789244
X0, Y1, NX, NY = 130000, 1130000, 63000, 50000       # the 10 m water grid, EPSG:5070
TILE_Z = 11
Q = 5000                                             # names.json counts in 1/5000 of a degree, about 70 ft
BOX = (-94.5, 28.7, -88.2, 33.2)                     # the map's own full-detail area; rivers are cut off at its edge

LAND_CLASSES = {"Island": 1, "Cape": 1, "Beach": 1}
WATER = {"Lake", "Bay", "Stream", "Gut", "Canal", "Channel", "Reservoir", "Gap", "Bar", "Swamp", "Sea"}
CHANNEL = set("bayou bayous river creek canal pass passe cut cutoff cut-off coulee coulée ditch slough branch channel rigolets "
              "rigolet chenal chenière outlet run prong fork gully lateral waterway bogue crevasse drain trenasse".split())
BODY = set("lake lakes lac bay baie pond ponds lagoon sound bight hole reservoir cove harbor basin gulf brake bays".split())
# Slurs and names made from them are left off whatever the official list says. The owner went through the 38 names an
# earlier, wider list stopped (January 2027): the 20 "Coon" names (raccoons: Bay Coon Road) and Jews-harp Lake (the
# instrument) are shown, the other 17 stay off.
BAD = re.compile(r"negro|negress|nigg|mulatto|mammy|chinam[ae]n|squaw|\bjews?\b(?!-harp)|redskin|half.?breed|darkey|darky|\bjap\b|gypsy", re.I)


# ---- downloads and the water grid ----
def fetch(url, path):
    if not os.path.exists(path):
        print("downloading", url, flush=True)
        with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "map-build"}), timeout=600) as r, open(path + ".part", "wb") as f:
            while b := r.read(1 << 20):
                f.write(b)
        os.rename(path + ".part", path)
    return path


def gnis(cache):
    out = []
    for st in ("LA", "MS", "TX"):
        z = zipfile.ZipFile(fetch(f"{S3}GeographicNames/DomesticNames/DomesticNames_{st}_Text.zip", f"{cache}/gnis_{st}.zip"))
        t = io.TextIOWrapper(z.open(f"Text/DomesticNames_{st}.txt"), "utf-8-sig")
        for r in csv.DictReader(t, delimiter="|", quoting=csv.QUOTE_NONE):
            if float(r["prim_lat_dec"] or 0):
                out.append(dict(id=int(r["feature_id"]), n=r["feature_name"].strip(), c=r["feature_class"], st=st, la=float(r["prim_lat_dec"]), lo=float(r["prim_long_dec"]),
                                sla=float(r["source_lat_dec"] or 0), slo=float(r["source_long_dec"] or 0), co=r["county_name"]))
    return out


def nhd(cache):
    """{GNIS number: {"name", "poly": [...], "line": [...]}} in EPSG:5070"""
    p = cache + "/nhd_named.pkl"
    if os.path.exists(p):
        return pickle.load(open(p, "rb"))
    import pyogrio
    z = "/vsizip/" + os.path.abspath(fetch(S3 + "Hydrography/NHD/State/Shape/NHD_H_Louisiana_State_Shape.zip", cache + "/nhd_la.zip")) + "/Shape/"
    out = {}
    for lay in ("NHDArea", "NHDWaterbody", "NHDFlowline_0", "NHDFlowline_1"):
        _, _, g, (ids, names, ft) = pyogrio.raw.read(z + lay + ".shp", columns=["gnis_id", "gnis_name", "ftype"], where="gnis_id IS NOT NULL", force_2d=True)
        g = shapely.transform(shapely.from_wkb(g), lambda a: np.column_stack(transform("EPSG:4269", "EPSG:5070", a[:, 0], a[:, 1])))
        for i, n, t, s in zip(ids, names, ft, g):
            if str(i).strip().isdigit() and t != 343:      # 343: dams
                out.setdefault(int(i), dict(name=n, poly=[], line=[]))["line" if "Flow" in lay else "poly"].append(s)
    pickle.dump(out, open(p, "wb"))
    return out


def water_grid(cache, w1, la10):
    """10 m grids: water.tif (2 water, 1 some water, 0 dry) and kind.tif (our tiles' kind + 1)"""
    out = cache + "/water.tif"
    if os.path.exists(out):
        return out
    B, n = 2000, 2 ** TILE_Z
    have = set(json.load(open(HERE + "/marsh/index.json"))["have"][str(TILE_Z)].split())
    prof = dict(driver="GTiff", dtype="uint8", width=NX, height=NY, count=1, crs="EPSG:5070", transform=from_origin(X0, Y1, 10, 10), tiled=True, blockxsize=512, blockysize=512, compress="deflate", BIGTIFF="YES")
    w, l = rasterio.open(w1), rasterio.open(la10)
    with rasterio.open(out + ".part", "w", **prof) as o, rasterio.open(cache + "/kind.tif", "w", **prof) as ok:
        for j in range(0, NY, B):
            for i in range(0, NX, B):
                h, ww, x0, y1 = min(B, NY - j), min(B, NX - i), X0 + i * 10, Y1 - j * 10
                to = dict(dst_transform=from_origin(x0, y1, 10, 10), dst_crs="EPSG:5070", resampling=Resampling.nearest)
                # our own tiles
                X, Y = np.meshgrid(np.linspace(x0, x0 + B * 10, 5), np.linspace(y1 - B * 10, y1, 5))
                mx, my = transform("EPSG:5070", "EPSG:3857", X.ravel(), Y.ravel())
                s = 2 * E / n
                a0, a1, b0, b1 = int((min(mx) + E) // s), int((max(mx) + E) // s), int((E - max(my)) // s), int((E - min(my)) // s)
                m = np.ones(((b1 - b0 + 1) * 512, (a1 - a0 + 1) * 512), np.uint8)
                for a in range(a0, a1 + 1):
                    for b in range(b0, b1 + 1):
                        if f"{a}/{b}" in have:
                            m[(b - b0) * 512:(b - b0 + 1) * 512, (a - a0) * 512:(a - a0 + 1) * 512] = np.asarray(Image.open(f"{HERE}/marsh/{TILE_Z}/{a}/{b}.webp").convert("L")) / 30 + 1.5
                kind = np.zeros((B, B), np.uint8)
                reproject(m, kind, src_transform=from_origin(-E + a0 * s, E - b0 * s, s / 512, s / 512), src_crs="EPSG:3857", **to)
                # the 1 m water, as a share of each 10 m square
                fr, c, r = np.zeros((B, B), np.uint16), round(x0 - w.bounds.left), round(w.bounds.top - y1)
                if c + B * 10 > 0 and r + B * 10 > 0 and c < w.width and r < w.height:
                    for q in range(0, B * 10, 5000):
                        a = w.read(1, window=Window(c, r + q, B * 10, 5000), boundless=True, fill_value=0)
                        if a.any():
                            fr[q // 10:q // 10 + 500] = a.reshape(500, 10, B, 10).sum((1, 3))
                lc = np.zeros((B, B), np.uint8)
                reproject(rasterio.band(l, 1), lc, **to)
                wet = (fr >= 50) | np.isin(lc, (21, 22, 23)) | ((lc == 0) & (kind == 1))
                o.write(np.where(wet, 2, fr >= 5).astype(np.uint8)[:h, :ww], 1, window=Window(i, j, ww, h))
                ok.write(kind[:h, :ww], 1, window=Window(i, j, ww, h))
    os.rename(out + ".part", out)
    return out


class Grid:
    """Windows of the water grid at any whole number of 10 m squares"""
    def __init__(self, path):
        self.w, self.k = rasterio.open(path), rasterio.open(os.path.dirname(path) + "/kind.tif")

    def read(self, x0, y0, x1, y1, step=1, src=None):
        """-> (values at every step-th square, x of the left edge, y of the top edge, metres per cell)"""
        c0, r0 = int((x0 - X0) // 10), int((Y1 - y1) // 10)
        nc, nr = max(1, math.ceil((x1 - X0) / 10) - c0), max(1, math.ceil((Y1 - y0) / 10) - r0)
        nc += -nc % step
        nr += -nr % step
        a = (src or self.w).read(1, window=Window(c0, r0, nc, nr), boundless=True, fill_value=0)
        return a, X0 + c0 * 10, Y1 - r0 * 10, step * 10

    def water(self, x0, y0, x1, y1, step=1):
        a, l, t, m = self.read(x0, y0, x1, y1, step)
        w = a == 2
        if step > 1:
            w = w.reshape(w.shape[0] // step, step, -1, step).mean((1, 3)) >= .6
        return w, l, t, m

    def at(self, xy, src=None):
        xy = np.asarray(xy, float).reshape(-1, 2)
        a, l, t, _ = self.read(xy[:, 0].min() - 20, xy[:, 1].min() - 20, xy[:, 0].max() + 20, xy[:, 1].max() + 20, 1, src)
        return a[((t - xy[:, 1]) // 10).astype(int), ((xy[:, 0] - l) // 10).astype(int)]


def dist(mask, m):
    return ndimage.distance_transform_edt(np.pad(mask, 1))[1:-1, 1:-1] * m      # the window's edge counts as shore


def edt_open(mask, m):
    return ndimage.distance_transform_edt(mask) * m if not mask.all() else np.full(mask.shape, 1e5)


# ---- placing ----
def body_in(G, poly):
    """Widest water inside an outline -> (x, y, radius m, water area m2)"""
    x0, y0, x1, y1 = poly.bounds
    step = max(1, math.ceil(max(x1 - x0, y1 - y0) / 10 / 1200))
    w, l, t, m = G.water(x0 - 20, y0 - 20, x1 + 20, y1 + 20, step)
    inside = features.rasterize([poly], w.shape, transform=from_origin(l, t, m, m), all_touched=step == 1).astype(bool)
    w &= inside
    if w.sum() < 2:
        return None
    d = dist(w, m)
    # of the wide places, the one closest to the middle of the water
    rr, cc = np.nonzero(d >= d.max() * .75)
    yy, xx = np.nonzero(w)
    i = np.argmin((rr - yy.mean()) ** 2 + (cc - xx.mean()) ** 2)
    return l + (cc[i] + .5) * m, t - (rr[i] + .5) * m, float(d.max()), float(w.sum()) * m * m


def body_near(G, x, y, snap=400, stay=False):
    """No outline: the widest water close to the point. Stays close, so a small bay isn't moved out to the sound it opens on;
    with stay, never further than snap."""
    for step, R in ((1, 2500), (5, 9000), (20, 40000)):
        w, l, t, m = G.water(x - R, y - R, x + R, y + R, step)
        d = edt_open(w, m)
        r, c = int((t - y) // m), int((x - l) // m)
        yy, xx = np.ogrid[:w.shape[0], :w.shape[1]]
        away = np.hypot(yy - r, xx - c) * m
        reach = snap if stay else max(snap, .6 * d[r, c])
        here = np.where(away <= reach, d, 0)
        if here.max() <= 0:
            return None
        i = np.unravel_index(np.argmax(here - away * .15 * (here > 0)), d.shape)
        rad = d[i]
        if rad < R * .8:
            return l + (i[1] + .5) * m, t - (i[0] + .5) * m, float(rad), float(math.pi * rad * rad * 1.5)
    return l + (i[1] + .5) * m, t - (i[0] + .5) * m, float(R), float(4 * R * R)


def paths(lines):
    """NHD pieces -> a few long lines: the longest way through each connected group, then the long side pieces"""
    g = shapely.line_merge(shapely.union_all(lines, grid_size=.5))
    parts = [p for p in shapely.get_parts(g) if p.geom_type == "LineString" and p.length > 1]
    adj = collections.defaultdict(list)
    for i, p in enumerate(parts):
        a, b = p.coords[0], p.coords[-1]
        adj[a].append((b, i)); adj[b].append((a, i))

    def far(s, ok):
        D, prev, q = {s: 0}, {}, [(0, s)]
        while q:
            d, u = heapq.heappop(q)
            if d > D[u]:
                continue
            for v, i in adj[u]:
                if i in ok and d + parts[i].length < D.get(v, 1e18):
                    D[v] = d + parts[i].length; prev[v] = (u, i); heapq.heappush(q, (D[v], v))
        e = max(D, key=D.get)
        return e, D[e], prev
    out, left = [], set(range(len(parts)))
    while left and len(out) < 12:
        i = max(left, key=lambda k: parts[k].length)
        a, _, _ = far(parts[i].coords[0], left)
        b, L, prev = far(a, left)
        pts, u = [], b
        if L <= 0:                       # a closed ring
            out.append(parts[i]); left.discard(i); continue
        while u != a:
            v, k = prev[u]
            c = list(parts[k].coords)
            if c[0] != u:
                c.reverse()
            if c[0] != u:
                break
            pts += c[:-1]; left.discard(k); u = v
        pts.append(a)
        out.append(LineString(pts) if len(pts) > 1 else parts[i])
        left.discard(i)
    out.sort(key=lambda p: -p.length)
    return [p for p in out if p.length >= max(300, out[0].length * .12) or p is out[0]][:8]


def width_along(G, ln):
    """Median water width (m) along a line, and the share of it in or beside water"""
    n = int(min(25, max(3, ln.length // 60)))
    P = [ln.interpolate((i + .5) / n, normalized=True) for i in range(n)]
    xs, ys = np.array([p.x for p in P]), np.array([p.y for p in P])
    ws, wet = [], 0
    for x, y in zip(xs, ys):
        a, l, t, _ = G.read(x - 250, y - 250, x + 250, y + 250)
        r, c = int((t - y) // 10), int((x - l) // 10)
        near = a[max(0, r - 3):r + 4, max(0, c - 3):c + 4]
        wet += bool(near.any())
        d = edt_open(a == 2, 10)[max(0, r - 3):r + 4, max(0, c - 3):c + 4]
        ws.append(min(2 * d.max(), 500))
    return float(np.median(ws)), wet / n


def trace(G, a, b, bend=1.65):
    """A path through the water from a channel's mouth to its source"""
    from skimage.graph import route_through_array
    L = math.dist(a, b)
    if L < 150 or L > 60000:
        return None
    pad = max(600, L * .35)
    step = max(1, math.ceil((L + 2 * pad) / 10 / 1100))
    v, l, t, m = G.read(min(a[0], b[0]) - pad, min(a[1], b[1]) - pad, max(a[0], b[0]) + pad, max(a[1], b[1]) + pad, step)
    if step > 1:
        v = v.reshape(v.shape[0] // step, step, -1, step).max((1, 3))
    d = edt_open(v == 2, m)
    cost = np.where(v == 2, 1 + 20 / (1 + d / 10), np.where(v == 1, 15, 150))
    rc = lambda p: (min(v.shape[0] - 1, max(0, int((t - p[1]) // m))), min(v.shape[1] - 1, max(0, int((p[0] - l) // m))))
    p, _ = route_through_array(cost, rc(a), rc(b), fully_connected=True, geometric=True)
    p = np.array(p)
    dry = (v[p[:, 0], p[:, 1]] == 0).mean()
    ln = LineString(np.column_stack((l + (p[:, 1] + .5) * m, t - (p[:, 0] + .5) * m)))
    return ln if dry <= .12 and ln.length <= bend * L else None      # longer: it went round by some other canal or bay


def axis(G, x, y):
    """The way the water runs at a point: the longest straight run through it -> (line, width) or None"""
    b = body_near(G, x, y, 150, True) or body_near(G, x, y, 350, True)   # a pass stays between its islands, not out at sea
    if not b:
        return None
    x, y, rad, _ = b
    R = 1800
    a, l, t, m = G.read(x - R, y - R, x + R, y + R)
    w = a == 2
    s = np.arange(0, R - 20, 8)
    run = lambda th: [s[k.argmin()] if not (k := w[((t - (y + s * math.sin(q))) // m).astype(int), ((x + s * math.cos(q) - l) // m).astype(int)]).all() else s[-1] for q in (th, th + math.pi)]
    A = [(th, run(th)) for th in np.arange(0, math.pi, math.pi / 36)]
    th, (f, b_) = max(A, key=lambda q: min(q[1][0], 1200) + min(q[1][1], 1200))
    across = sum(run(th + math.pi / 2))
    ln = LineString([(x - b_ * math.cos(th), y - b_ * math.sin(th)), (x + f * math.cos(th), y + f * math.sin(th))])
    # the name belongs close to the point, not at the far end of a long straight canal
    c = ln.project(Point(x, y))
    ln = shapely.ops.substring(ln, max(0, c - 700), min(ln.length, c + 700))
    return (ln, float(across)) if ln.length > 60 else None


def land_near(G, x, y, cls):
    """An island's middle, or a point of land: -> (x, y, radius) or None when it has washed away"""
    R = 6000 if cls == "Island" else 400
    step = 4 if R > 1000 else 1
    w, l, t, m = G.water(x - R, y - R, x + R, y + R, step)
    land = ~w
    r, c = int((t - y) // m), int((x - l) // m)
    yy, xx = np.ogrid[:w.shape[0], :w.shape[1]]
    away = np.hypot(yy - r, xx - c) * m
    if not (land & (away <= 300)).any():
        return None
    if cls != "Island":
        i = np.unravel_index(np.argmin(np.where(land, away, 1e9)), land.shape)
        return l + (i[1] + .5) * m, t - (i[0] + .5) * m, 0
    lab, _ = ndimage.label(land)
    i = np.unravel_index(np.argmin(np.where(land, away, 1e9)), land.shape)
    me = lab == lab[i]
    if me[0].any() or me[-1].any() or me[:, 0].any() or me[:, -1].any():     # joined to the mainland marsh, or very large
        return l + (i[1] + .5) * m, t - (i[0] + .5) * m, None
    rr, cc = np.nonzero(me)
    k = np.argmin((rr - rr.mean()) ** 2 + (cc - cc.mean()) ** 2)
    return l + (cc[k] + .5) * m, t - (rr[k] + .5) * m, math.sqrt(me.sum() * m * m)


def straight(ln, every, want):
    """Of a long inland creek the file keeps just enough to write its name: in each `every` metres, the straightest `want`
    metres, as three points"""
    T, out = ln.length, []
    want, n = min(want, T), max(1, round(T / every))
    for i in range(n):
        a, b, best = i * T / n, (i + 1) * T / n - want, None
        for t in np.linspace(a, max(a, b), 16 if b > a else 1):
            q = [ln.interpolate(t + want * f) for f in (0, .25, .5, .75, 1)]
            c = LineString([q[0], q[4]])
            d = max(c.distance(q[k]) for k in (1, 2, 3)) + (want - c.length) * .3
            if best is None or d < best[0]:
                best = d, [(q[k].x, q[k].y) for k in (0, 2, 4)]
        out.append(best[1])
    return out


def lakes(G, N, H, K):
    """Outlines of the named lakes and bays over 1 km2 that are mostly water: rivers and bayous aren't named across them"""
    cls, out = {f["id"]: f["c"] for f in N}, []
    for i, h in H.items():
        if not h["poly"] or cls.get(i, "Lake") not in ("Lake", "Reservoir", "Bay") or generic(h["name"]) and h["name"] != "False River":   # wide bayous have outlines too
            continue
        u = shapely.union_all([shapely.make_valid(p) for p in h["poly"]])
        if u.area < 1e6:
            continue
        b = body_in(G, u)
        if b and b[3] > .5 * u.area:
            out.append(u)
    for la, lo, r in K["cut"]:
        (x,), (y,) = transform("EPSG:4326", "EPSG:5070", [lo], [la])
        out.append(Point(x, y).buffer(r))
    return out


def reach(G, pts):
    """A river NHD stops short of: a path through the water between places given by hand"""
    xs, ys = transform("EPSG:4326", "EPSG:5070", [p[1] for p in pts], [p[0] for p in pts])
    q = [trace(G, a, b, 3) for a, b in zip(zip(xs, ys), list(zip(xs, ys))[1:])]
    assert all(q), "no water path"
    return LineString([c for l in q for c in l.coords])


CHARTED = re.compile(r"\b(canal|channel|waterway|pass|passe|cut|cutoff|cut-off|coupe|rigolets?|outlet|inlet|ditch|chute)\b", re.I)


def ashore(out, big, stay):
    """No river or bayou is named out in a lake, bay or sound; only charted ways through (canals, channels, passes) are.
    Bays NHD has no outline for count as a circle out to their nearest shore; sand bars in a river don't count."""
    big = big + [Point(o["xy"][0][0]).buffer(.9 * o["r"]) for o in out if o["k"] == 0 and o["c"] not in ("Bar", "Sea") and o["r"] >= 600 and not CHARTED.search(o["n"])]
    tree, keep, off = shapely.STRtree(big), [], []
    for o in out:
        if o["k"] != 1 or CHARTED.search(o["n"]) or o["id"] in stay:
            keep.append(o); continue
        if len(o["xy"][0]) == 1:
            g = Point(o["xy"][0][0])
            if len(tree.query(g, "intersects")):
                off.append(o)
            else:
                keep.append(o)
            continue
        ls = []
        for l in o["xy"]:
            g = LineString(l)
            for j in tree.query(g, "intersects"):
                g = shapely.difference(g, big[j])
            ls += [list(q.coords) for q in shapely.get_parts(g) if q.geom_type == "LineString" and q.length >= min(300, .5 * LineString(l).length)]
        if ls:
            o["xy"] = ls; keep.append(o)
        else:
            off.append(o)
    for o in off:
        print("  out in a lake or bay:", o["id"], o["n"], o["co"], o["how"])
    return keep, len(off)


# ---- start zooms ----
def coast(la, lo):
    return la < (30.42 if lo > -90.7 else 30.08 if lo > -92.2 else 30.15)


def body_zoom(area):
    return math.log2(135570 * 34 / math.sqrt(max(area, 400)))


def channel_zoom(L, w):
    s = 13.5 - math.log2(max(L, 200) / 3000) - .45 * math.log2(max(w, 15) / 40)
    return s if s > 10 else 10 - (10 - s) * .45       # rivers after the big lakes


def generic(n):
    t = [x.strip(".,'’") for x in n.lower().split()]
    if t[-1] in CHANNEL or t[-1] in BODY:
        return t[-1] in CHANNEL
    for x in t:
        if x in CHANNEL or x in BODY:
            return x in CHANNEL
    return None


def letters(pts):
    """Google's polyline letters for [[lat x Q, lon x Q], ...]"""
    out, a, b = [], 0, 0
    for la, lo in pts:
        for v in (la - a, lo - b):
            v = ~(v << 1) if v < 0 else v << 1
            while v >= 32:
                out.append(chr((32 | v & 31) + 63)); v >>= 5
            out.append(chr(v + 63))
        a, b = la, lo
    return "".join(out)


def code(xy):
    lo, la = transform("EPSG:5070", "EPSG:4326", [p[0] for p in xy], [p[1] for p in xy])
    o = []
    for a, b in zip(la, lo):
        p = (round(a * Q), round(b * Q))
        if not o or p != o[-1]:
            o.append(p)
    return letters(o)


def unletters(t):
    """letters() read back -> [(lat, lon), ...]"""
    o, i, v = [], 0, [0, 0]
    while i < len(t):
        for k in (0, 1):
            r = s = 0
            while True:
                c = ord(t[i]) - 63; i += 1; r |= (c & 31) << s; s += 5
                if c < 32:
                    break
            v[k] += ~(r >> 1) if r & 1 else r >> 1
        o.append((v[0] / Q, v[1] / Q))
    return o


def main():
    cache, w1, la10 = sys.argv[1:4]
    os.makedirs(cache, exist_ok=True)
    K = json.load(open(HERE + "/scripts/marsh_names_known.json"))
    known, show, add = {int(k): v for k, v in K["earlier"].items()}, {int(k): v for k, v in K["show_as"].items()}, K["add"]
    move = {int(k): v for k, v in K["move"].items()}
    drop = {int(k) for k in K["drop"]}
    N, H, G = gnis(cache), nhd(cache), Grid(water_grid(cache, w1, la10))
    la_pts = np.array([(f["la"], f["lo"]) for f in N if f["st"] == "LA" and 28.8 < f["la"] < 33.1 and -94.2 < f["lo"] < -88.7])
    from scipy.spatial import cKDTree
    near_la = cKDTree(la_pts)
    border = lambda f: near_la.query((f["la"], f["lo"]))[0] < .05 or f["c"] in ("Bay", "Channel", "Island") and (f["la"] < 30.42 and -89.9 < f["lo"] < -88.35 or f["la"] < 30.15 and -94.15 < f["lo"] < -93.6)
    ids = {f["id"] for f in N}
    edge = shapely.segmentize(shapely.box(*BOX), .1)
    edge = shapely.transform(edge, lambda a: np.column_stack(transform("EPSG:4326", "EPSG:5070", a[:, 0], a[:, 1])))
    shapely.prepare(edge)
    # NHD also names waters whose GNIS entry belongs to another state (Arkansas), or rivers listed elsewhere
    for i, h in H.items():
        if i not in ids and not re.search(r"\b(lock|locks|dam|ocean|gulf)\b", h["name"], re.I):
            p = (h["poly"] or h["line"])[0].representative_point()
            (lo,), (la,) = transform("EPSG:5070", "EPSG:4326", [p.x], [p.y])
            N.append(dict(id=i, n=h["name"], c="Lake" if h["poly"] and not h["line"] else "Stream", st="", la=la, lo=lo, sla=0, slo=0, co=""))
    N += [dict(id=-1 - i, n=a["n"], c=a["c"], st="LA", la=a["la"], lo=a["lo"], sla=0, slo=0, co="", z=a.get("z", 0)) for i, a in enumerate(add)]
    extend, also = {int(k): v for k, v in K["extend"].items()}, {int(k): v for k, v in K["also"].items()}
    lines = {}                                                 # channels drawn from the Corps of Engineers' centre lines
    for k, v in K["line"].items():
        ll = [unletters(t) for t in v.split(" ")]
        lines[int(k)] = [LineString(np.column_stack(transform("EPSG:4326", "EPSG:5070", [b for _, b in l], [a for a, _ in l]))) for l in ll]
    dug = shapely.union_all([l for v in lines.values() for l in v]).buffer(120)
    big = lakes(G, N, H, K)
    tree = shapely.STRtree(big)
    why, out, seen = collections.Counter(), [], set()
    for f in N:
        land = f["c"] in LAND_CLASSES
        if f["id"] in seen or f["id"] in drop or f["c"] not in WATER and not land:
            continue
        seen.add(f["id"])
        if f["c"] == "Sea":               # the Gulf: where the list by hand says
            out.append(dict(id=f["id"], n=f["n"], c="Sea", la=f["la"], lo=f["lo"], k=0, s=f["z"], w=0, r=30000, how="by hand", xy=[list(zip(*transform("EPSG:4326", "EPSG:5070", [f["lo"]], [f["la"]])))]))
            continue
        h = H.get(f["id"], dict(poly=[], line=[]))
        if f["id"] in move:
            f["la"], f["lo"] = move[f["id"]]; h = dict(poly=[], line=[])
        if f["st"] != "LA" and not border(f):
            why["outside Louisiana"] += 1; continue
        if "(hist" in f["n"].lower():
            why["historical"] += 1; continue
        if BAD.search(f["n"]):
            why["offensive"] += 1; print("  left off:", f["id"], f["n"], f["c"], f["co"]); continue
        if f["id"] in lines:
            o = dict(id=f["id"], n=show.get(f["id"], f["n"]), c="Canal", co=f["co"], la=f["la"], lo=f["lo"], k=1, how="Corps of Engineers line")
            w, L = width_along(G, max(lines[f["id"]], key=lambda l: l.length))[0], sum(l.length for l in lines[f["id"]])
            o.update(w=w, L=L, s=known.get(f["id"], max(8.6, channel_zoom(L, w))), xy=[list(l.coords) for l in lines[f["id"]]])
            out.append(o); continue
        if f["c"] == "Swamp" and not h["poly"]:
            why["a swamp with no water mapped"] += 1; continue
        c = coast(f["la"], f["lo"])
        (x,), (y,) = transform("EPSG:4269", "EPSG:5070", [f["lo"]], [f["la"]])
        o = dict(id=f["id"], n=show.get(f["id"], f["n"]), c=f["c"], co=f["co"], la=f["la"], lo=f["lo"], w=0, how="")
        if land:
            if not c and f["c"] != "Island":
                why["inland point"] += 1; continue
            p = land_near(G, x, y, f["c"])
            if not p:
                why["land washed away"] += 1; continue
            s = 14 if p[2] in (0, None) else min(14.2, max(9.5, body_zoom(p[2] ** 2) + .8))
            o.update(k=2, xy=[[(p[0], p[1])]], s=s + (0 if c else 1), how="land")
        else:
            ch = generic(f["n"])
            if ch is None:
                ch = f["c"] in ("Stream", "Gut", "Canal", "Channel", "Gap") or bool(h["line"]) and not h["poly"]
            if f["c"] in ("Lake", "Reservoir") and not h["line"]:
                ch = False
            if f["c"] == "Bar":
                ch = False
            got = None
            if ch:
                ls, w, wet = [], 0, 1
                cut = []
                if h["line"]:
                    cut = [q for p in h["line"] for q in shapely.get_parts(shapely.intersection(p, edge)) if q.geom_type == "LineString"]
                    if not cut:
                        why["outside Louisiana"] += 1; continue
                    if f["id"] in extend:
                        cut.append(reach(G, extend[f["id"]]))
                    elif not CHARTED.search(f["n"]):
                        g = shapely.union_all(cut)
                        for j in tree.query(g, "intersects"):
                            g = shapely.difference(g, big[j])
                        if g.length < .02 * sum(q.length for q in cut) or g.length < 200:
                            # all under a lake, or NHD has only a scrap of it at the mouth: go by its GNIS point, if that isn't in the lake
                            if len(tree.query(Point(x, y), "intersects")):
                                why["river now under a lake"] += 1; print("  under a lake:", f["id"], f["n"], f["co"]); continue
                            cut = []
                        else:
                            cut = [q for q in shapely.get_parts(g) if q.geom_type == "LineString"]
                if cut:
                    ls = paths(cut); o["how"] = "NHD line"
                    w, wet = width_along(G, ls[0])
                    if c and wet < .25:
                        kinds = G.at([ls[0].interpolate(q, normalized=True).coords[0] for q in (.1, .3, .5, .7, .9)], G.k)
                        if (kinds == 3).mean() < .5:          # not hidden under swamp trees
                            why["channel gone"] += 1; print("  gone:", f["id"], f["n"], f["co"], round(wet, 2)); continue
                else:
                    if f["sla"]:
                        (sx,), (sy,) = transform("EPSG:4269", "EPSG:5070", [f["slo"]], [f["sla"]])
                        q = trace(G, (x, y), (sx, sy), 1.65 if c else 3)
                        if q:
                            ls = [q]; o["how"] = "traced"
                            w, wet = width_along(G, q)
                    if not ls and (q := axis(G, x, y)):
                        ls, w = [q[0]], q[1]; o["how"] = "axis"
                        if not CHARTED.search(f["n"]) and dug.contains(Point(x, y)):
                            why["only its mouth, on a big canal"] += 1; print("  mouth on a canal:", f["id"], f["n"], f["co"]); continue
                if ls:
                    L = sum(p.length for p in ls)
                    s = channel_zoom(L, w)
                    if o["how"] == "axis":
                        s = max(s, 12.8 if w >= 150 else 13.5)
                        if w > 400 and not re.search(r"\b(pass|passe|cut|coupe|chute|channel|inlet)\b", f["n"], re.I):
                            # a bayou whose banks have gone: still a name people use, but only close in, and at its GNIS point
                            s = 14.8
                            wet = G.water(x - 150, y - 150, x + 150, y + 150)[0]
                            if not wet.any():
                                why["channel with no water found"] += 1; continue
                            o["how"] = "bayou now open water"
                    if re.search(r"\b(pass|passe|cut|rigolets?)\b", f["n"], re.I) and c and w >= 50:
                        s -= 1
                    s += -.3 if c else .3 if w >= 100 else 1 if w >= 60 else 1.6
                    if not c and L < 6000 and w < 30:
                        why["small inland creek"] += 1; continue
                    s = known.get(f["id"], max(8.6, s))
                    if c or s <= 10.5:
                        xy = [list(p.simplify((35 if s > 11.5 else 70) if c else 250).coords) for p in ls]
                    else:
                        xy = [q for p in ls[:3] for q in straight(p, 12000, 110 * 135570 / 2 ** min(15, math.ceil(s)))]
                    got = dict(k=1, xy=xy, s=s, w=w, L=L)
                    if o["how"] == "bayou now open water":
                        got.update(xy=[[(x, y)]], w=0)
            if not got and not (ch and h["line"]):
                if h["poly"]:
                    u = shapely.union_all([shapely.make_valid(p) for p in h["poly"]])
                    # a lake in two pieces far apart: the bigger one
                    b = body_in(G, max(shapely.get_parts(u), key=lambda p: p.area) if u.geom_type != "Polygon" else u)
                    o["how"] = "NHD outline"
                    if not b and G.at([(x, y)], G.k)[0] == 3:      # a lake under swamp trees: trust the outline
                        p = shapely.maximum_inscribed_circle(max(shapely.get_parts(u), key=lambda p: p.area)).coords[0]
                        b = (p[0], p[1], 10, u.area / 4)
                elif f["c"] == "Bar":            # a reef or shoal is where the list says, not in the deep water beside it
                    b = (x, y, 0, 0) if G.water(x - 300, y - 300, x + 300, y + 300)[0].any() else None; o["how"] = "reef"
                elif not c and f["c"] == "Lake" and f["id"] not in known and len(tree.query(Point(x, y), "intersects")):
                    why["lake now under a reservoir"] += 1; print("  drowned:", f["id"], f["n"], f["co"]); continue
                else:
                    b = body_near(G, x, y); o["how"] = "near the point"
                    if b and b[2] < 12:
                        b = None
                    # a "lake" nobody has outlined, where the water is a stretch of bayou or canal: the lake has filled in
                    if b and b[2] < 150 and re.search(r"\b(lakes?|lac|ponds?)\b", f["n"], re.I) and (q := axis(G, b[0], b[1])) and q[0].length > 7 * b[2]:
                        why["lake filled in"] += 1; print("  filled in:", f["id"], f["n"], f["co"], round(f["la"], 3), round(f["lo"], 3)); continue
                if not b:
                    why["no water there now"] += 1; print("  dry:", f["id"], f["n"], f["c"], f["co"], round(f["la"], 4), round(f["lo"], 4)); continue
                s = body_zoom(b[3])
                if o["how"] == "near the point":
                    s = max(s, 11.5 if c else 12.5)
                if f["c"] == "Bar":
                    s = 13                       # no size to go by
                got = dict(k=0, xy=[[(b[0], b[1])]], s=s + (0 if c else .6), r=b[2])
                if f["id"] in also:          # a very long lake: its name again further along
                    got["xy"] = [[q] for q in zip(*transform("EPSG:4326", "EPSG:5070", [q[1] for q in also[f["id"]]], [q[0] for q in also[f["id"]]]))]
            if not got:
                why["channel with no water found"] += 1; continue
            o.update(got)
        o["s"] = known.get(f["id"], o["s"])
        if f.get("z"):
            o["s"] = f["z"]
        out.append(o)
    out, why["bayou out in a lake or bay"] = ashore(out, big, set(K["stay"]))
    # names the owner asked for that the rules above leave out (small creeks, or no water on the map): shown close in
    got = {o["id"] for o in out}
    for f in {f["id"]: f for f in N if f["id"] in K["keep"] and f["id"] not in got}.values():
        (x,), (y,) = transform("EPSG:4269", "EPSG:5070", [f["lo"]], [f["la"]])
        h, k = H.get(f["id"], dict(poly=[], line=[])), int(bool(generic(f["n"])))
        if h["line"]:
            xy = [q for p in paths(h["line"])[:3] for q in straight(p, 12000, 110 * 135570 / 2 ** 15)]
        elif h["poly"]:
            xy = [[shapely.maximum_inscribed_circle(max(h["poly"], key=lambda p: p.area)).coords[0]]]
        else:
            xy = [[(x, y)]]
        out.append(dict(id=f["id"], n=f["n"], c=f["c"], co=f["co"], la=f["la"], lo=f["lo"], k=k, xy=xy, s=15, w=0, r=0, how="asked for"))
    # the same name listed twice for one water (once per county or state)
    out.sort(key=lambda o: o["s"])
    keep = []
    norm = lambda n: re.sub(r"\bsaint\b", "st", re.sub(r"[^a-z ]", "", n.lower()))
    by = collections.defaultdict(list)
    for o in out:
        ax = np.array([p for l in o["xy"] for p in l])
        twin = False
        for p in by[norm(o["n"])]:
            bx = np.array([q for l in p["xy"] for q in l])
            d = min(np.hypot(*(bx - a).T).min() for a in ax[:: max(1, len(ax) // 40)])
            if d < max(1200, 4 * p.get("r", 0) if p["k"] == 0 else 1200):
                twin = True
        if twin:
            why["listed twice"] += 1
        else:
            by[norm(o["n"])].append(o); keep.append(o)
    towns = re.findall(r'\["([^"]+)",([\d.]+),(-[\d.]+)\]', open(HERE + "/scoring.js").read().split("const TOWNS=")[1].split("];")[0])
    towns = {t[0]: (float(t[1]), float(t[2])) for t in towns}
    for o in keep:      # an island the town already names is left to the town; a lake (Lake Charles, Lake Arthur) shows further in
        if o["n"] in towns and math.dist(towns[o["n"]], (o["la"], o["lo"])) < .1:
            o["s"] = max(o["s"], 11) if o["k"] == 0 else 99
    keep = sorted((o for o in keep if o["s"] < 99), key=lambda o: o["s"])
    for o in keep:
        o["s"] = min(15.9, max(6, o["s"]))
    size = lambda o: round(o["w"] / 10) * 10 if o["k"] == 1 and o["w"] >= 50 else round(o["r"] / 50) * 50 if o["k"] == 0 and o.get("r", 0) >= 150 else 0
    pickle.dump(keep, open(cache + "/placed.pkl", "wb"))
    txt = json.dumps({"v": 1, "src": "Names: USGS GNIS. Shapes: USGS NHD. Water: NOAA C-CAP 2021. Public domain.", "q": Q, "n": [o["n"] for o in keep],
                      "s": [round(o["s"] * 10) for o in keep], "k": [o["k"] for o in keep], "w": [size(o) for o in keep],
                      "p": [" ".join(code(l) for l in o["xy"]) for o in keep]}, ensure_ascii=False, separators=(",", ":")) + "\n"
    open(HERE + "/marsh/names.json", "w", encoding="utf-8").write(txt)
    import gzip
    print(len(keep), "names;", len(txt.encode()), "bytes,", len(gzip.compress(txt.encode(), 9)), "gzipped")
    print("left out:", dict(why))
    print("how:", dict(collections.Counter(o["how"] for o in keep)))
    print("kinds:", dict(collections.Counter(o["k"] for o in keep)), "start zooms:", dict(sorted(collections.Counter(math.ceil(o["s"]) for o in keep).items())))


if __name__ == "__main__":
    main()
