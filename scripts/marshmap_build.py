#!/usr/bin/env python3
"""Builds marsh/: the quiet base map (water, marsh, swamp, land, towns, roads) that map.html draws in its own colours.

Source: USGS National Land Cover Database 2021 (30 m, public domain) from the MRLC map server, and the Census
Bureau's TIGER primary and secondary roads (public domain). Land changes slowly, so run it by hand once a year or so:

    python3 scripts/marshmap_build.py <cache dir>

Each tile is a 512 px, 8-colour PNG whose palette index is the kind of ground (KINDS below); app.js gives each kind a
colour for the light, dark and sun themes. Tile z/x/y are ordinary web-map numbers for 512 px tiles, so tile zoom 11
is the detail of map zoom 12. All-water tiles are left out (the page draws water where a tile is missing).
"""
import io, json, math, os, sys, time, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image, ImageDraw

KINDS = ["water", "marsh", "swamp", "land", "town", "road"]
WMS = "https://www.mrlc.gov/geoserver/mrlc_display/wms"
LAYER = "NLCD_2021_Land_Cover_L48"
ROADS = "https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/Transportation/MapServer"
CORE = (-94.55, 28.75, -88.25, 33.25)     # full detail: Louisiana and its edges
WIDE = (-99.0, 26.5, -83.0, 36.5)         # enough to fill the screen when zoomed out
ZMAX, ZWIDE, ZMIN, T = 11, 8, 4, 512
E = 20037508.342789244
# NLCD's published map colours -> kind
NLCD = {(70, 107, 159): 0, (209, 222, 248): 0, (222, 197, 197): 4, (217, 146, 130): 4, (235, 0, 0): 4, (171, 0, 0): 4,
        (179, 172, 159): 3, (104, 171, 95): 3, (28, 95, 44): 3, (181, 197, 143): 3, (204, 184, 121): 3, (223, 223, 194): 3,
        (220, 217, 57): 3, (171, 108, 40): 3, (184, 217, 235): 2, (108, 159, 184): 1}


def tile_xy(lon, lat, z):
    n, r = 2 ** z, math.radians(lat)
    return (lon + 180) / 360 * n, (1 - math.asinh(math.tan(r)) / math.pi) / 2 * n


def tiles(box, z):
    x0, y1 = tile_xy(box[0], box[1], z)
    x1, y0 = tile_xy(box[2], box[3], z)
    return int(x0), int(y0), int(x1), int(y1)


def get(url, path):
    if os.path.exists(path):
        return open(path, "rb").read()
    for i in range(6):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "map-build"})
            b = urllib.request.urlopen(req, timeout=120).read()
            if b[:4] == b"\x89PNG" or b[:1] == b"{":
                open(path, "wb").write(b)
                return b
            err = b[:200]
        except Exception as e:
            err = e
        time.sleep(3 * (i + 1))
    raise SystemExit(f"failed: {url} {err}")


def block(z, bx, by, n, cache):
    """n x n tiles of land-cover kinds in one request"""
    s = 2 * E / 2 ** z
    q = dict(service="WMS", version="1.1.1", request="GetMap", layers=LAYER, styles="", srs="EPSG:3857", format="image/png",
             bbox=f"{-E + bx * s},{E - (by + n) * s},{-E + (bx + n) * s},{E - by * s}", width=T * n, height=T * n)
    a = np.asarray(Image.open(io.BytesIO(get(WMS + "?" + urllib.parse.urlencode(q), f"{cache}/b{z}_{bx}_{by}.png"))).convert("RGB")).astype(np.int32)
    flat = a[..., 0] << 16 | a[..., 1] << 8 | a[..., 2]
    out = np.zeros(flat.shape, np.uint8)
    # the server's colours sit a few steps off the published ones, so each takes the nearest; white (no data) is the sea
    for v in np.unique(flat):
        r, g, b = v >> 16, v >> 8 & 255, v & 255
        if (r, g, b) != (255, 255, 255):
            out[flat == v] = min(NLCD.items(), key=lambda c: (c[0][0] - r) ** 2 + (c[0][1] - g) ** 2 + (c[0][2] - b) ** 2)[1]
    return out


def smooth(k):
    """Each pixel takes the commonest kind in its 3x3, water kept where it is at least 3 of 9 (so bayous stay joined)."""
    c = np.zeros((5,) + k.shape, np.uint8)
    for i in range(5):
        m = np.pad((k == i).astype(np.uint8), 1, mode="edge")
        c[i] = sum(m[1 + dy:m.shape[0] - 1 + dy, 1 + dx:m.shape[1] - 1 + dx] for dy in (-1, 0, 1) for dx in (-1, 0, 1))
    out = c.argmax(0).astype(np.uint8)
    out[(k == 0) & (c[0] >= 3)] = 0
    return out


def roads(cache):
    out = []
    layers = json.loads(get(ROADS + "?f=json", cache + "/layers.json"))["layers"]
    ids = [(l["id"], "Primary" in l["name"]) for l in layers if l["name"] in ("Primary Roads", "Secondary Roads")]
    for lid, main in ids:
        for bx in range(-95, -88):
            for by in range(28, 34):
                off = 0
                while True:
                    q = dict(where="1=1", geometry=f"{bx},{by},{bx + 1},{by + 1}", geometryType="esriGeometryEnvelope", inSR=4326, outSR=4326,
                             outFields="OBJECTID", f="json", maxAllowableOffset=.0003, geometryPrecision=5, resultOffset=off, resultRecordCount=1000)
                    j = json.loads(get(f"{ROADS}/{lid}/query?" + urllib.parse.urlencode(q), f"{cache}/r{lid}_{bx}_{by}_{off}.json"))
                    fs = j.get("features", [])
                    for f in fs:
                        out += [(main, p) for p in f["geometry"]["paths"]]
                    off += len(fs)
                    if not fs or not j.get("exceededTransferLimit"):
                        break
    return out


def main(cache):
    os.makedirs(cache, exist_ok=True)
    rd = roads(cache)
    print("road pieces", len(rd), flush=True)
    pal = []
    for i in range(8):
        pal += [i * 30] * 3
    total = count = 0
    for z in range(ZMAX, ZMIN - 1, -1):
        x0, y0, x1, y1 = tiles(WIDE if z <= ZWIDE else CORE, z)
        n = 4
        jobs = [(bx, by) for bx in range(x0 // n * n, x1 + 1, n) for by in range(y0 // n * n, y1 + 1, n)]
        with ThreadPoolExecutor(4) as ex:
            got = list(ex.map(lambda b: block(z, b[0], b[1], n, cache), jobs))
        zr = [[(tile_xy(lo, la, z)[0] * T, tile_xy(lo, la, z)[1] * T) for lo, la in p] for m, p in rd if m or z >= 10] if z >= 7 else []
        boxes = [(min(a for a, _ in p), min(b for _, b in p), max(a for a, _ in p), max(b for _, b in p)) for p in zr]
        for (bx, by), k in zip(jobs, got):
            k = smooth(k)
            if zr:
                im = Image.new("1", (T * n, T * n))
                d = ImageDraw.Draw(im)
                ox, oy = bx * T, by * T
                for p, b in zip(zr, boxes):
                    if b[2] >= ox and b[0] <= ox + T * n and b[3] >= oy and b[1] <= oy + T * n:
                        d.line([(a - ox, c - oy) for a, c in p], fill=1, width=2 if z >= 10 else 1)
                k[np.asarray(im)] = 5
            for dx in range(n):
                for dy in range(n):
                    x, y = bx + dx, by + dy
                    t = k[dy * T:(dy + 1) * T, dx * T:(dx + 1) * T]
                    if not (x0 <= x <= x1 and y0 <= y <= y1) or not t.any():
                        continue
                    im = Image.fromarray(t, "P")
                    im.putpalette(pal)
                    os.makedirs(f"marsh/{z}/{x}", exist_ok=True)
                    f = f"marsh/{z}/{x}/{y}.png"
                    im.save(f, optimize=True, bits=4)
                    total += os.path.getsize(f)
                    count += 1
        print(z, "tiles so far", count, round(total / 1e6, 1), "MB", flush=True)
    have = {str(z): [f"{x}/{y[:-4]}" for x in sorted(os.listdir(f"marsh/{z}")) for y in sorted(os.listdir(f"marsh/{z}/{x}"))] for z in range(ZMIN, ZMAX + 1)}
    json.dump({"zmin": ZMIN, "zmax": ZMAX, "kinds": KINDS, "core": CORE, "wide": WIDE, "have": {z: " ".join(v) for z, v in have.items()}}, open("marsh/index.json", "w"))


if __name__ == "__main__":
    main(sys.argv[1])
