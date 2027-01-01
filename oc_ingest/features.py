"""Ocean features for the map (temperature breaks, color lines, eddies) and sargassum weedlines.

Part of the ingestion worker; see ingest.py for usage."""
import json
import math

from .config import log
from .net import erddap_json, ERDDAP_MIRRORS, get_json, miles
from .gauges import parse_iso
from .satellite import _layer_fresh, BOX, chl_best


# ---------------------------------------------------------------- ocean features (map lines)
# Lines drawn on the map: temperature breaks, color (chlorophyll) edges, and the Loop Current /
# eddy outline from satellite sea surface height. Written to ocean.json.
OCEAN = "ocean.json"

def griddap_box(base, ds, var, lat0, lat1, lon0, lon1, stride=1, lat_desc=False, extra="[(0.0)]"):
    """(time, lats, lons, grid) from an ERDDAP griddap dataset for the newest time step.
    grid[i][j] is None where there's no data (land, clouds)."""
    la = f"[({lat1}):{stride}:({lat0})]" if lat_desc else f"[({lat0}):{stride}:({lat1})]"
    path = f"griddap/{ds}.json?{var}[(last)]{extra}{la}[({lon0}):{stride}:({lon1})]"
    if base == ERDDAP_MIRRORS[0]:
        j = erddap_json(path, timeout=60)
    else:
        j = get_json(f"{base}/{path}", tries=1, timeout=60)
    try:
        rows = j["table"]["rows"]
        names = j["table"]["columnNames"]
    except (TypeError, KeyError):
        return None
    ilat, ilon, ival = names.index("latitude"), names.index("longitude"), len(names) - 1
    lats = sorted({r[ilat] for r in rows})
    lons = sorted({r[ilon] for r in rows})
    li, lj = {v: i for i, v in enumerate(lats)}, {v: j for j, v in enumerate(lons)}
    grid = [[None] * len(lons) for _ in lats]
    for r in rows:
        v = r[ival]
        if isinstance(v, (int, float)) and v == v:          # skip NaN
            grid[li[r[ilat]]][lj[r[ilon]]] = float(v)
    return rows[0][0] if rows else None, lats, lons, grid

def contour(grid, lats, lons, level):
    """Marching squares: line segments where the grid crosses `level`. Cells with a gap
    (None) are skipped. Returns [[(lat, lon), (lat, lon)], ...]."""
    segs = []
    for i in range(len(lats) - 1):
        for j in range(len(lons) - 1):
            c = (grid[i][j], grid[i][j + 1], grid[i + 1][j + 1], grid[i + 1][j])   # SW, SE, NE, NW
            if any(v is None for v in c):
                continue
            corners = ((lats[i], lons[j]), (lats[i], lons[j + 1]), (lats[i + 1], lons[j + 1]), (lats[i + 1], lons[j]))
            pts = []
            for a in range(4):
                b = (a + 1) % 4
                va, vb = c[a], c[b]
                if (va < level) != (vb < level):
                    t = (level - va) / (vb - va)
                    pts.append((corners[a][0] + t * (corners[b][0] - corners[a][0]),
                                corners[a][1] + t * (corners[b][1] - corners[a][1])))
            if len(pts) == 2:
                segs.append(pts)
            elif len(pts) == 4:                                   # saddle: pair them in order
                segs += [pts[:2], pts[2:]]
    return segs

def join_segments(segs, nd=3):
    """Join touching segments into longer lines to keep ocean.json small."""
    key = lambda p: (round(p[0], nd), round(p[1], nd))
    ends, lines = {}, []
    for a, b in segs:
        a, b = key(a), key(b)
        la, lb = ends.pop(a, None), ends.pop(b, None)
        if la is not None and lb is not None and la is not lb:
            if la[-1] != a: la.reverse()
            if lb[0] != b: lb.reverse()
            la.extend(lb)
            lines.remove(lb)
            ends.pop(la[0], None); ends.pop(la[-1], None)
            ends[la[0]] = la; ends[la[-1]] = la
        elif la is not None:
            (la.append(b) if la[-1] == a else la.insert(0, b))
            ends[b] = la
        elif lb is not None:
            (lb.insert(0, a) if lb[0] == b else lb.append(a))
            ends[a] = lb
        else:
            ln = [a, b]
            lines.append(ln)
            ends[a] = ln; ends[b] = ln
    return [ln for ln in lines if len(ln) >= 3]

def gradient(grid, lats, lons, i, j):
    """Magnitude of change per mile at grid cell (i, j), or None."""
    def g(ii, jj):
        return grid[ii][jj] if 0 <= ii < len(lats) and 0 <= jj < len(lons) else None
    c, n, s_, e, w = g(i, j), g(i + 1, j), g(i - 1, j), g(i, j + 1), g(i, j - 1)
    if c is None:
        return None
    dy = ((n if n is not None else c) - (s_ if s_ is not None else c))
    dx = ((e if e is not None else c) - (w if w is not None else c))
    mi_lat = 69.0 * (lats[min(i + 1, len(lats) - 1)] - lats[max(i - 1, 0)]) or 1
    mi_lon = 69.0 * math.cos(math.radians(lats[i])) * (lons[min(j + 1, len(lons) - 1)] - lons[max(j - 1, 0)]) or 1
    return math.hypot(dy / mi_lat, dx / mi_lon)

def breaks(grid, lats, lons, step, min_grad, keep_share=0.25):
    """Contours every `step` units, keeping only pieces that sit on a sharp change."""
    vals = [v for row in grid for v in row if v is not None]
    if len(vals) < 50:
        return []
    lo, hi = min(vals), max(vals)
    level = math.ceil(lo / step) * step
    scored = []
    while level < hi:
        for seg in contour(grid, lats, lons, level):
            mid = ((seg[0][0] + seg[1][0]) / 2, (seg[0][1] + seg[1][1]) / 2)
            i = min(range(len(lats)), key=lambda k: abs(lats[k] - mid[0]))
            j = min(range(len(lons)), key=lambda k: abs(lons[k] - mid[1]))
            gr = gradient(grid, lats, lons, i, j)
            if gr is not None:
                scored.append((gr, seg))
        level += step
    if not scored:
        return []
    scored.sort(key=lambda x: -x[0])
    cut = max(min_grad, scored[int(len(scored) * keep_share) - 1][0] if len(scored) > 4 else min_grad)
    return join_segments([seg for gr, seg in scored if gr >= cut])

def ocean_features(now):
    lat0, lat1, lon0, lon1 = BOX
    out = {"generated": now.isoformat()}
    # temperature breaks from NOAA's Geo-polar Blended satellite SST (deg C -> F), about 3.5 mi cells, on the
    # CoastWatch server GitHub can reach (the MUR dataset this used is gone, and its server refuses GitHub)
    g = griddap_box("https://coastwatch.noaa.gov/erddap", "noaacwBLENDEDsstDNDaily", "analysed_sst",
                    lat0, lat1, lon0, lon1, stride=1, extra="")
    if g:
        t, la, lo, gr = g
        gr = [[None if v is None else v * 1.8 + 32 for v in row] for row in gr]
        if _layer_fresh("sea temperature (map lines)", t, now):
            out["sst_breaks"] = {"time": t, "lines": breaks(gr, la, lo, 1.0, 0.08)}
    # color lines: where chlorophyll crosses 0.3 and 1 mg/m3 (blue to green-blue to green water)
    comp = chl_best(now)                                # OLCI, else VIIRS passes, else Copernicus (chl_best)
    if comp:
        t, la, lo, gr = comp["newest"].isoformat(), comp["lats"], comp["lons"], comp["val"]
        if _layer_fresh("chlorophyll (map color lines)", t, now):
            lg = [[None if v is None or v <= 0 else math.log10(v) for v in row] for row in gr]
            out["color_lines"] = {"time": t, "levels": {
                "0.3": join_segments(contour(lg, la, lo, math.log10(0.3))),
                "1": join_segments(contour(lg, la, lo, 0.0))}}
    # Loop Current and eddies: sea surface height 17 cm above the Gulf average (Leben's method)
    for ds in (f"SSH_GoA_{now.year}", f"SSH_GoA_{now.year - 1}"):
        g = griddap_box("https://gcoos5.geos.tamu.edu/erddap", ds, "adt", 18.0, 31.0, -98.0, -80.0, extra="")
        if not g:
            continue
        t, la, lo, gr = g
        try:
            age = (now - parse_iso(t)).days
        except (TypeError, ValueError):
            age = 99
        if age > 10:
            continue
        gulf = [v for i, row in enumerate(gr) if la[i] >= 22 for v in row if v is not None]
        if not gulf:
            continue
        mean = sum(gulf) / len(gulf)
        rel = [[None if v is None else v - mean for v in row] for row in gr]
        out["ssh"] = {"time": t, "warm": join_segments(contour(rel, la, lo, 0.17)),
                      "cold": join_segments(contour(rel, la, lo, -0.10))}
        break
    def rnd(lines):
        return [[[round(a, 3), round(b, 3)] for a, b in ln] for ln in lines]
    for k in ("sst_breaks", "ssh"):
        if k in out:
            for kk in ("lines", "warm", "cold"):
                if kk in out[k]:
                    out[k][kk] = rnd(out[k][kk])
    if "color_lines" in out:
        out["color_lines"]["levels"] = {k: rnd(v) for k, v in out["color_lines"]["levels"].items()}
    return out

# ---------------------------------------------------------------- sargassum (weedlines)
# USF Alternative Floating Algae Index, 7-day composite from MODIS, served by NOAA AOML CoastWatch.
# A pixel counts as floating weed when it stands out from the water around it (pixel minus the
# local median above 1.79e-4, the threshold used in the USF/AOML Sargassum work). Pixels near
# land or cloud edges are skipped: muddy river water and cloud edges fool the index there.
AFAI_SOURCES = (("https://cwcgom.aoml.noaa.gov/erddap", "noaa_aoml_atlantic_oceanwatch_AFAI_7D"),
                ("https://upwell.pfeg.noaa.gov/erddap", "noaa_aoml_ae10_d11a_85ab"))
AFAI_MIN = 1.79e-4
SARG_MAX_AGE_D = 10          # older than this, the weed has drifted too far to score with (the satellite limit)

def _median(v):
    v = sorted(v)
    n = len(v)
    return None if not n else v[n // 2] if n % 2 else (v[n // 2 - 1] + v[n // 2]) / 2

def sargassum_patches(lats, lons, grid, block=12, edge=10, cell=0.1):
    """[[lat, lon, pixels]] for 0.1-degree cells with floating weed in an AFAI grid."""
    ni, nj = len(lats), len(lons)
    if not ni or not nj:
        return []
    # distance (in cells) to the nearest gap: land, cloud or no data
    INF = 10 ** 6
    dist = [[INF] * nj for _ in range(ni)]
    q = []
    for i in range(ni):
        for j in range(nj):
            if grid[i][j] is None:
                dist[i][j] = 0; q.append((i, j))
    k = 0
    while k < len(q):
        i, j = q[k]; k += 1
        for a, b in ((i + 1, j), (i - 1, j), (i, j + 1), (i, j - 1)):
            if 0 <= a < ni and 0 <= b < nj and dist[a][b] > dist[i][j] + 1:
                dist[a][b] = dist[i][j] + 1; q.append((a, b))
    med = {}
    for bi in range(0, ni, block):
        for bj in range(0, nj, block):
            med[(bi // block, bj // block)] = _median([grid[i][j] for i in range(bi, min(ni, bi + block))
                                                      for j in range(bj, min(nj, bj + block)) if grid[i][j] is not None])
    cells = {}
    for i in range(ni):
        for j in range(nj):
            v = grid[i][j]
            if v is None or dist[i][j] <= edge:
                continue
            m = med.get((i // block, j // block))
            if m is not None and v - m > AFAI_MIN:
                key = (round(math.floor(lats[i] / cell) * cell + cell / 2, 3), round(math.floor(lons[j] / cell) * cell + cell / 2, 3))
                cells[key] = cells.get(key, 0) + 1
    out = [[la, lo, n] for (la, lo), n in cells.items() if n >= 2]
    out.sort(key=lambda r: -r[2])
    return out[:400]

def sargassum(now):
    """{'time', 'patches': [[lat, lon, pixels]], 'source'} from the newest 7-day AFAI image, or None."""
    lat0, lat1, lon0, lon1 = BOX
    for base, ds in AFAI_SOURCES:
        g = None
        for desc in (False, True):
            try:
                g = griddap_box(base, ds, "AFAI", lat0, lat1, lon0, lon1, stride=2, lat_desc=desc, extra="")
            except Exception:
                log.warning("AFAI request failed at %s", base)
                g = None
            if g and g[1]:
                break
        if not g or not g[1]:
            continue
        t, la, lo, gr = g
        try:
            age = (now - parse_iso(t)).days
        except (TypeError, ValueError):
            continue
        if age > 30:
            log.info("AFAI at %s is %d days old; skipping", base, age)
            continue
        out = {"time": t, "age_days": age, "patches": sargassum_patches(la, lo, gr),
               "source": "USF floating algae index (NOAA AOML CoastWatch)"}
        m = previous_weed_map(t)
        if m is None:                       # the map needs every pixel: one bigger request per new image
            try:
                g = griddap_box(base, ds, "AFAI", lat0, lat1, lon0, lon1, stride=1, lat_desc=desc, extra="")
                m = weed_map(*g) if g and g[1] else None
            except Exception:               # the map must never cost the spots their weed reading
                log.exception("weed map failed")
        if m is None:
            m = previous_weed_map(None, now)
        if m:
            out["map"] = m
        return out
    return None

# What the Weedlines layer draws. It is separate from sargassum_patches, which the scores use: that one reads every other
# pixel in big blocks, so it breaks real lines up and marks the edge of muddy coastal water (where the index bottoms out
# at -0.002) as weed. Here each pixel is compared with the clear water within about 9 miles, muddy and cloudy pixels are
# left out, and only pixels that touch in groups of 4 or more count. Checked against the images of 12 dates, 2025-2026:
# long swirling lines in May to August, 10 to 16 small marks at the end of December.
WEED_MUD = -0.00199          # at or below this the index has bottomed out: mud, glint or haze, can't tell
WEED_OVER = 4e-4             # above the local water by this much (image noise is 1e-4 to 4e-4)
WEED_MIN_PX, WEED_CLEAR_PX = 4, 8    # smallest group drawn; from 8 touching pixels up it is a clear mark, not a faint one
WEED_R, WEED_STEP = 9, 3     # half the window for the local water, and how often it is worked out (pixels)

def weed_map(t, lats, lons, grid):
    """The Weedlines layer: {"time", "lat0", "lon0", "step", "marks": [[row, col, length, ...]], "seen": [outlines],
    "mask": rows of 0/1, "mask_n", "west", "clear"}. Rows and columns count pixels from (lat0, lon0)."""
    ni, nj = len(lats), len(lons)
    if ni < 2 or nj < 2:
        return None
    ok = [[v is not None and v > WEED_MUD for v in row] for row in grid]
    need = .85 * (2 * WEED_R + 1) ** 2
    bi, bj = range(WEED_STEP // 2, ni, WEED_STEP), range(WEED_STEP // 2, nj, WEED_STEP)
    base = []
    for i in bi:
        near = range(max(0, i - WEED_R), min(ni, i + WEED_R + 1))
        line = []
        for j in bj:
            a, b = max(0, j - WEED_R), j + WEED_R + 1
            w = [v for r in near for v, k in zip(grid[r][a:b], ok[r][a:b]) if k]
            line.append(_median(w) if len(w) >= need else None)
        base.append(line)
    at = lambda i, j: base[min(len(bi) - 1, i // WEED_STEP)][min(len(bj) - 1, j // WEED_STEP)]
    hit = set()
    for i in range(ni):
        for j in range(nj):
            if ok[i][j]:
                m = at(i, j)
                if m is not None and grid[i][j] - m > WEED_OVER:
                    hit.add((i, j))
    marks = []
    while hit:
        st = [hit.pop()]
        px = []
        while st:
            a, b = st.pop()
            px.append((a, b))
            for x in (a - 1, a, a + 1):
                for y in (b - 1, b, b + 1):
                    if (x, y) in hit:
                        hit.remove((x, y)); st.append((x, y))
        if len(px) < WEED_MIN_PX:
            continue
        runs = []
        for a, b in sorted(px):
            if runs and runs[-3] == a and runs[-2] + runs[-1] == b:
                runs[-1] += 1
            else:
                runs += [a, b, 1]
        marks.append((len(px), runs))
    marks.sort(key=lambda m: (-m[0], m[1]))
    west = next((lons[j] for j in range(nj) if any(grid[i][j] is not None for i in range(ni))), None)
    if west is None:
        return None
    seen = [[1.0 if v is not None else 0.0 for v in r] for r in base]
    la2, lo2 = [lats[i] for i in bi], [lons[j] for j in bj]
    off = [v for la, r in zip(la2, seen) for lo, v in zip(lo2, r) if la < 28.5 and lo > west + .2]
    return {"time": t, "lat0": round(lats[0], 4), "lon0": round(lons[0], 4),
            "step": [round((lats[-1] - lats[0]) / (ni - 1), 6), round((lons[-1] - lons[0]) / (nj - 1), 6)],
            "marks": [r for _, r in marks],
            "seen": [[[round(a, 2), round(b, 2)] for a, b in ln[::2] + ([ln[-1]] if len(ln) % 2 == 0 else [])]
                     for ln in join_segments(contour(seen, la2, lo2, .5)) if len(ln) >= 24],
            "mask": ["".join("1" if v else "0" for v in r) for r in seen], "mask_n": WEED_STEP,
            "west": round(west, 2), "clear": round(sum(off) / len(off), 2) if off else 0}

def previous_weed_map(t, now=None):
    """The map in the last ocean.json (the hourly job keeps it as ocean.prev.json) if it is from image time t; with
    now, any one young enough to use."""
    for path in (OCEAN, "ocean.prev.json"):
        try:
            with open(path) as f:
                m = json.load(f)["sargassum"]["map"]
            if m["marks"] is not None and (m["time"] == t or (now and (now - parse_iso(m["time"])).days <= SARG_MAX_AGE_D)):
                return m
        except (OSError, KeyError, ValueError, TypeError):
            continue
    return None

def weed_map_mi(spot, sg):
    """Miles from a spot to the nearest clear mark on the weed map, None with no map or no clear mark. For the tip's
    words only; the scores use weed_near."""
    m = (sg or {}).get("map")
    if not m:
        return None
    dla, dlo = m["step"]
    d = [miles(spot["lat"], spot["lon"], m["lat0"] + r[k] * dla,
               min(max(spot["lon"], m["lon0"] + r[k + 1] * dlo), m["lon0"] + (r[k + 1] + r[k + 2] - 1) * dlo))
         for r in m["marks"] if sum(r[2::3]) >= WEED_CLEAR_PX for k in range(0, len(r), 3)]
    return round(min(d)) if d else None

def weed_near(spot, sg, now, radius_mi=100):
    """Miles from an offshore spot to the nearest weed patch in a recent image (capped at radius_mi),
    None when there is no usable image."""
    if not spot.get("marine") or not sg or sg.get("age_days") is None or sg["age_days"] > SARG_MAX_AGE_D:
        return None
    d = [miles(spot["lat"], spot["lon"], la, lo) for la, lo, _ in sg.get("patches") or []]
    return round(min([radius_mi] + d))
