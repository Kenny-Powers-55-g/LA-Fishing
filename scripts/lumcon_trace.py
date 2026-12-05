"""Trace the LSU-LUMCON summer shelfwide cruise map into the dead-zone file the hourly update can use.

LUMCON publishes each year's bottom-oxygen map only as a picture (gulfhypoxia.net, "Shelfwide Cruise <year>",
"Bottom Dissolved Oxygen Map"), and the layout changes from year to year, so this is run by hand once a year:

  1. Download that year's bottom-oxygen map image.
  2. Copy scripts/lumcon/2026.json to <year>.json; set the image size, the cruise dates, the stated area
     (press release), and the pixel centres of at least four basemap city dots (open the image in any viewer).
     Put boxes over the legend and logos in skip_px. If the map is in Web Mercator set "projection": "mercator".
  3. python3 scripts/lumcon_trace.py scripts/lumcon/<year>.json path/to/image.jpg
     It prints how well the city dots fit (keep it under ~5 px) and the traced area against the stated one,
     and writes deadzone_lumcon.json (rings of [lat, lon], same shape as deadzone.json from NOAA).
  4. Check the overlay it saves next to the image (*_traced.png), then commit deadzone_lumcon.json.

The hypoxic area is the red and dark red shading (bottom oxygen below 2 mg/L). Needs numpy and Pillow.
"""
import json, math, sys
from datetime import datetime, timezone
import numpy as np
from PIL import Image, ImageDraw

CELL = 4                                   # trace on a 4-px grid (about 1 km): plenty for flagging spots

def fit(cfg):
    """Pixel <-> lon/lat transform from the city dots. Returns (to_lonlat, rms_px, residuals)."""
    pts = list(cfg["points"].values())
    merc = cfg.get("projection") == "mercator"
    fy = (lambda la: math.degrees(math.log(math.tan(math.pi / 4 + math.radians(la) / 2)))) if merc else (lambda la: la)
    s, b = np.polyfit([p[1] for p in pts], [p[2] for p in pts], 1)            # x px per degree of longitude
    c = float(np.mean([p[3] + s * fy(p[0]) for p in pts]))                    # same scale north-south (y grows down)
    res = [(s * p[1] + b - p[2], c - s * fy(p[0]) - p[3]) for p in pts]
    rms = math.sqrt(sum(dx * dx + dy * dy for dx, dy in res) / len(res))
    def to_lonlat(x, y):
        v = (c - y) / s
        lat = math.degrees(2 * math.atan(math.exp(math.radians(v))) - math.pi / 2) if merc else v
        return (x - b) / s, lat
    return to_lonlat, rms, res

def hypoxic_mask(img, skip):
    a = np.asarray(img.convert("RGB")).astype(int)
    r, g, bl = a[..., 0], a[..., 1], a[..., 2]
    m = (r > 110) & (g < 80) & (bl < 80) & (r - g > 90)                       # red (1-2 mg/L) and dark red (<1 mg/L)
    for x0, y0, x1, y1 in skip:
        m[y0:y1, x0:x1] = False
    h, w = m.shape
    grid = m[: h // CELL * CELL, : w // CELL * CELL].reshape(h // CELL, CELL, w // CELL, CELL).mean(axis=(1, 3)) > .3
    # close small gaps (the black outline, text) with one step of dilation then erosion
    d = grid.copy()
    for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
        d |= np.roll(np.roll(grid, dy, 0), dx, 1)
    e = d.copy()
    for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
        e &= np.roll(np.roll(d, dy, 0), dx, 1)
    return e

def components(grid, min_cells):
    seen = np.zeros_like(grid, bool); out = []
    H, W = grid.shape
    for y0, x0 in zip(*np.nonzero(grid)):
        if seen[y0, x0]:
            continue
        stack, cells = [(y0, x0)], []
        seen[y0, x0] = True
        while stack:
            y, x = stack.pop(); cells.append((y, x))
            for ny, nx in ((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)):
                if 0 <= ny < H and 0 <= nx < W and grid[ny, nx] and not seen[ny, nx]:
                    seen[ny, nx] = True; stack.append((ny, nx))
        if len(cells) >= min_cells:
            out.append(cells)
    return out

def outline(cells):
    """Outer boundary of a set of grid cells as a closed list of corner points (x, y), in grid units."""
    S = set(cells)
    edges = {}
    for y, x in S:                          # directed edges with the cell on the left; outer ring runs one way
        if (y - 1, x) not in S: edges[(x, y)] = (x + 1, y)
        if (y, x + 1) not in S: edges[(x + 1, y)] = (x + 1, y + 1)
        if (y + 1, x) not in S: edges[(x + 1, y + 1)] = (x, y + 1)
        if (y, x - 1) not in S: edges[(x, y + 1)] = (x, y)
    # several rings (outer + holes); keep the longest, which is the outer one
    rings, left = [], dict(edges)
    while left:
        start, _ = next(iter(left.items())); ring = [start]; p = left.pop(start)
        while p != start and p in left:
            ring.append(p); p = left.pop(p)
        rings.append(ring)
    return max(rings, key=len)

def simplify(pts, tol):
    if len(pts) < 4:
        return pts
    (x0, y0), (x1, y1) = pts[0], pts[-1]
    L = math.hypot(x1 - x0, y1 - y0) or 1e-9
    i, dmax = 0, -1
    for k in range(1, len(pts) - 1):
        d = abs((x1 - x0) * (y0 - pts[k][1]) - (x0 - pts[k][0]) * (y1 - y0)) / L
        if d > dmax: i, dmax = k, d
    if dmax <= tol:
        return [pts[0], pts[-1]]
    return simplify(pts[: i + 1], tol)[:-1] + simplify(pts[i:], tol)

def area_km2(ring):
    """Area of a [lat, lon] ring (local equal-area approximation; fine at this size)."""
    lat0 = math.radians(sum(p[0] for p in ring) / len(ring))
    xy = [(math.radians(lo) * 6371 * math.cos(lat0), math.radians(la) * 6371) for la, lo in ring]
    return abs(sum(x1 * y2 - x2 * y1 for (x1, y1), (x2, y2) in zip(xy, xy[1:] + xy[:1]))) / 2

def main(cfg_path, img_path, out="deadzone_lumcon.json"):
    cfg = json.load(open(cfg_path))
    img = Image.open(img_path)
    if list(img.size) != cfg["image_size"]:
        sys.exit(f"image is {img.size}, the control points are for {cfg['image_size']}")
    to_ll, rms, res = fit(cfg)
    print(f"control points: {rms:.1f} px RMS; " + ", ".join(f"{n} {dx:+.1f},{dy:+.1f}" for n, (dx, dy) in zip(cfg["points"], res)))
    if rms > 6:
        sys.exit("control points don't fit (over 6 px RMS): check the pixel centres and the projection")
    grid = hypoxic_mask(img, cfg.get("skip_px", []))
    comps = components(grid, min_cells=6)
    areas, total = [], 0.0
    for cells in comps:
        ring = outline(cells)
        k = max(range(len(ring)), key=lambda i: math.hypot(ring[i][0] - ring[0][0], ring[i][1] - ring[0][1]))
        ring = simplify(ring[: k + 1], 0.8)[:-1] + simplify(ring[k:] + ring[:1], 0.8)[:-1]   # a closed ring: halve it first
        ll = [[round(lat, 4), round(lon, 4)] for lon, lat in (to_ll(x * CELL, y * CELL) for x, y in ring)]
        a = area_km2(ll)
        if not (27.0 < ll[0][0] < 31.0 and -98.0 < ll[0][1] < -86.0):
            sys.exit(f"traced area at {ll[0]} is outside the northern Gulf: wrong control points?")
        areas.append(ll); total += a
    stated = cfg.get("stated_km2")
    print(f"{len(areas)} hypoxic areas, {total:.0f} km2 traced" + (f" vs {stated} km2 stated ({total / stated:.0%})" if stated else ""))
    if stated and not 0.6 < total / stated < 1.4:
        sys.exit("traced area is far from the stated area: check the colours, skip boxes and control points")
    # overlay for a visual check
    ov = img.convert("RGB").copy(); dr = ImageDraw.Draw(ov)
    for cells in comps:
        ring = outline(cells)
        dr.line([(x * CELL, y * CELL) for x, y in ring + ring[:1]], fill=(0, 200, 255), width=5)
    ov.thumbnail((1600, 1600)); ov.save(img_path.rsplit(".", 1)[0] + "_traced.png")
    doc = {"generated": datetime.now(timezone.utc).isoformat(timespec="seconds"),
           "layer": f"LSU-LUMCON shelfwide cruise {cfg['year']} bottom dissolved oxygen < 2 mg/L (traced from the published map)",
           "year": cfg["year"], "cruise": cfg.get("cruise"), "areas": areas, "lines": [],
           "area_km2": round(total), "stated_km2": stated,
           "source": "LSU-LUMCON shelfwide hypoxia cruise", "url": cfg.get("page")}
    with open(out, "w") as f:
        json.dump(doc, f, separators=(",", ":"))
    print("wrote", out)

if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
