"""SPOT_DEEP_FT for scoring.js: the deepest water within 2 km of each coastal spot, from the depth layer's tiles.

Cold-snap mode (v128) raises trout and redfish scores after a hard freeze where a spot has water 15 ft or deeper
within 2 km, and lowers them where it doesn't. This prints the table scoring.js holds.

    python3 scripts/spot_depth.py /path/to/LA-Fishing-depth [zoom]

Reads {region}/{z}/{x}/{y}.png from a clone of Kenny-Powers-55-g/LA-Fishing-depth (zoom 12 by default: about 33 m
pixels). A pixel's depth is (R * 256 + G) / 10 ft below MLLW where A is 255 (README of that repository). Where two
regions hold the same tile, the deeper reading counts. Spots with no water pixel within 2 km are left out, and so are
freshwater spots and marine (offshore-zone) ones, which cold-snap mode doesn't touch.

The Mississippi River below New Orleans doesn't count: it runs 50-180 ft deep beside Myrtle Grove, Pointe a la Hache,
Empire and Venice, but it is across the levee from the marsh at the first two and runs fresh and cold in a freeze, so
it is not the deep winter water the rule means. The channel is found by flood fill over water RIVER_FT or deeper from
points in the river, inside RIVER_BOX, then widened by RIVER_BANK_M to take in its banks.
"""
from collections import deque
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
RIVER_SEEDS = [(29.6408, -89.9480), (29.3931, -89.5971), (29.2886, -89.3513)]   # in the river at Myrtle Grove, Empire, Venice
RIVER_BOX = (29.0, 29.95, -90.05, -89.25)   # lat min, lat max, lon min, lon max: Head of Passes to New Orleans
RIVER_FT, RIVER_BANK_M = 30, 300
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

    def pix(lat, lon):
        return ((lon + 180) / 360 * n * 256,
                (1 - math.log(math.tan(math.radians(lat)) + 1 / math.cos(math.radians(lat))) / math.pi) / 2 * n * 256)

    def at(X, Y):
        d = depth(X // 256, Y // 256)
        return np.nan if d is None else d[Y % 256, X % 256]

    # The river channel: every pixel RIVER_FT or deeper joined to a seed inside the box, then its banks
    bx0, by0 = map(int, pix(RIVER_BOX[1], RIVER_BOX[2]))
    bx1, by1 = map(int, pix(RIVER_BOX[0], RIVER_BOX[3]))
    core, q = set(), deque(tuple(map(int, pix(*p))) for p in RIVER_SEEDS)
    while q:
        X, Y = q.popleft()
        if (X, Y) in core or not (bx0 <= X <= bx1 and by0 <= Y <= by1) or not at(X, Y) >= RIVER_FT:
            continue
        core.add((X, Y))
        q.extend(((X + 1, Y), (X - 1, Y), (X, Y + 1), (X, Y - 1)))
    rb = int(round(RIVER_BANK_M / (156543.03392 * math.cos(math.radians(29.5)) / n)))
    river = {}   # (tile x, tile y) -> 256 x 256 boolean mask of river pixels
    for X, Y in core:
        for dx in range(-rb, rb + 1):
            for dy in range(-rb, rb + 1):
                if dx * dx + dy * dy <= rb * rb:
                    x, y = X + dx, Y + dy
                    river.setdefault((x // 256, y // 256), np.zeros((256, 256), bool))[y % 256, x % 256] = True
    print(f"// Mississippi River left out: {len(core)} channel pixels, "
          f"{sum(int(m.sum()) for m in river.values())} with banks", file=sys.stderr)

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
                m = (px - xf) ** 2 + (py - yf) ** 2 <= rp ** 2
                if (tx, ty) in river:
                    m &= ~river[(tx, ty)]
                v = d[m]
                v = v[np.isfinite(v)]
                if v.size:
                    best = max(best or 0, float(v.max()))
        if best is not None:
            out[s["id"]] = round(best)
    print("const SPOT_DEEP_FT=" + json.dumps(out, separators=(",", ":")).replace('"', "") + ";")


if __name__ == "__main__":
    main(sys.argv[1], int(sys.argv[2]) if len(sys.argv) > 2 else 12)
