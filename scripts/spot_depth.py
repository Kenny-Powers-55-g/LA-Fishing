"""SPOT_DEEP_FT for scoring.js: the deepest water within 2 km of each coastal spot, from the depth layer's tiles.

Cold-snap mode (v128) raises trout and redfish scores after a hard freeze where a spot has water 15 ft or deeper
within 2 km, and lowers them where it doesn't. This prints the table scoring.js holds.

    python3 scripts/spot_depth.py /path/to/LA-Fishing-depth [zoom]

Reads {region}/{z}/{x}/{y}.png from a clone of Kenny-Powers-55-g/LA-Fishing-depth (zoom 12 by default: about 33 m
pixels). A pixel's depth is (R * 256 + G) / 10 ft below MLLW where A is 255 (README of that repository). Where two
regions hold the same tile, the deeper reading counts. Spots with no water pixel within 2 km are left out, and so are
freshwater spots and marine (offshore-zone) ones, which cold-snap mode doesn't touch.
"""
import glob
import json
import math
import os
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from oc_ingest import config  # noqa: E402

RADIUS_M = 2000
OFFSHORE = {"off40", "off65", "off90", "midlump", "bullwinkle", "eflower", "ewing", "sonnier"}


def main(root, z=12):
    n = 2 ** z
    tiles = {}
    for p in glob.glob(os.path.join(root, "w*", str(z), "*", "*.png")):
        x, y = int(os.path.basename(os.path.dirname(p))), int(os.path.basename(p)[:-4])
        tiles.setdefault((x, y), []).append(p)
    cache = {}

    def depth(x, y):
        if (x, y) not in cache:
            arr = None
            for p in tiles.get((x, y), []):
                a = np.asarray(Image.open(p).convert("RGBA")).astype(np.int32)
                d = np.where(a[..., 3] == 255, (a[..., 0] * 256 + a[..., 1]) / 10.0, np.nan)
                arr = d if arr is None else np.fmax(arr, d)
            cache[(x, y)] = arr
        return cache[(x, y)]

    out = {}
    for s in config.SPOTS:
        if s["id"].startswith("off_") or s["id"] in OFFSHORE or s.get("marine") or s.get("fresh"):
            continue
        lat, lon = s["lat"], s["lon"]
        xf = (lon + 180) / 360 * n * 256
        yf = (1 - math.log(math.tan(math.radians(lat)) + 1 / math.cos(math.radians(lat))) / math.pi) / 2 * n * 256
        rp = RADIUS_M / (156543.03392 * math.cos(math.radians(lat)) / n)
        best = None
        for tx in range(int((xf - rp) // 256), int((xf + rp) // 256) + 1):
            for ty in range(int((yf - rp) // 256), int((yf + rp) // 256) + 1):
                d = depth(tx, ty)
                if d is None:
                    continue
                px, py = np.meshgrid(np.arange(256) + tx * 256 + .5, np.arange(256) + ty * 256 + .5)
                v = d[(px - xf) ** 2 + (py - yf) ** 2 <= rp ** 2]
                v = v[np.isfinite(v)]
                if v.size:
                    best = max(best or 0, float(v.max()))
        if best is not None:
            out[s["id"]] = round(best)
    print("const SPOT_DEEP_FT=" + json.dumps(out, separators=(",", ":")).replace('"', "") + ";")


if __name__ == "__main__":
    main(sys.argv[1], int(sys.argv[2]) if len(sys.argv) > 2 else 12)
