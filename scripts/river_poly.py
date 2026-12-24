"""river.json: the Mississippi River below Baton Rouge, for "depth right now" (on the river the depth follows the
river stage, not the tide, so the page shows the low-water depth only there).

Made from the depth tiles themselves: zoom 11 pixels over 25 ft deep, the connected deep water through New Orleans
(grown across gaps of a few pixels, where a survey is shallow or a bridge crosses), widened about 250 m for the banks
and simplified to about 100 m. Run again if the river's tiles change. Needs numpy, Pillow, rasterio and shapely.

  python scripts/river_poly.py [DEPTH_DIR] [OUT]      (defaults: ../la-fishing-depth, river.json)
"""
import glob, json, math, os, sys
import numpy as np
from PIL import Image
import rasterio.features, shapely.geometry as sg, shapely.ops as so

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
D = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, "..", "la-fishing-depth")
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(ROOT, "river.json")
Z, DEEP_FT = 11, 25
W, S, E, N = -91.3, 29.15, -89.2, 30.5           # Baton Rouge to below Venice
SEED = (29.955, -90.06)                          # the river at New Orleans
K = 2 ** Z * 256

def gxy(la, lo):
    r = math.radians(la)
    return (lo + 180) / 360 * K, (1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * K

x0, y0 = int(gxy(N, W)[0] // 256), int(gxy(N, W)[1] // 256)
x1, y1 = int(gxy(S, E)[0] // 256), int(gxy(S, E)[1] // 256)
A = np.zeros(((y1 - y0 + 1) * 256, (x1 - x0 + 1) * 256), "float32")
for f in glob.glob(os.path.join(D, "w*", "sources.json")):
    rd, m = os.path.dirname(f), json.load(open(f))
    for x, y in m["tiles"].get(str(Z), []):
        if x0 <= x <= x1 and y0 <= y <= y1:
            p = np.asarray(Image.open(f"{rd}/{Z}/{x}/{y}.png").convert("RGBA")).astype("int32")
            d = (p[..., 0] * 256 + p[..., 1]) / 10
            d[p[..., 3] == 0] = 0
            sl = A[(y - y0) * 256:(y - y0 + 1) * 256, (x - x0) * 256:(x - x0 + 1) * 256]
            np.maximum(sl, d, out=sl)

def latlon(px, py):
    gx, gy = px + x0 * 256, py + y0 * 256
    return math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * gy / K)))), gx / K * 360 - 180

m = (A > DEEP_FT).astype("uint8")
polys = [sg.shape(g) for g, v in rasterio.features.shapes(m, mask=m.astype(bool), connectivity=8) if v]
sx, sy = gxy(*SEED)
river = so.unary_union([p for p in polys if p.intersects(sg.Point(sx - x0 * 256, sy - y0 * 256).buffer(8))])
for _ in range(60):                               # grow along the river across small gaps
    grown = river.buffer(6)
    add = [p for p in polys if p.area > 4 and p.intersects(grown) and not p.within(river)]
    nu = so.unary_union([river] + add)
    if nu.area <= river.area + 1:
        break
    river = nu
u = river.buffer(6).buffer(-2).simplify(1.5)      # close gaps, then about 250 m onto the banks
rings = [[[round(a, 4), round(b, 4)] for a, b in (latlon(x, y) for x, y in g.exterior.coords)]
         for g in (u.geoms if hasattr(u, "geoms") else [u]) if g.area > 50]
json.dump({"about": "The Mississippi River below Baton Rouge for depth right now: the river's connected deep water (over 25 ft) "
                    "in the depth tiles at zoom 11, widened about 250 m for the banks and simplified. [lat, lon] rings. "
                    "Made with scripts/river_poly.py.", "rings": rings}, open(OUT, "w"), separators=(",", ":"))
open(OUT, "a").write("\n")
print(f"{len(rings)} ring(s), {sum(len(r) for r in rings)} points in {OUT}")
