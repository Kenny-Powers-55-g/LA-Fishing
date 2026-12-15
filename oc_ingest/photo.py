"""Recent true-color satellite photos (NASA HLS: Landsat and Sentinel-2, 30 m) for the map's "Satellite photo" layer.

Each pass covers only a strip of the coast and clouds are not removed, so once every few hours the job fetches the
coast's z7 tiles of each pass from the last PHOTO_DAYS days, scores how much of each tile is clear (imagery that
isn't cloud) and publishes the passes and a stack that together cover the coast with as little cloud as possible
(ocean.json "photo"). The page only reads that list, so phones don't download the tiles to find out.

Part of the ingestion worker; see ingest.py for usage."""
import struct, threading, zlib
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

from .config import log
from .net import get_bytes
from .gauges import parse_iso

GIBS = "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best"
PHOTO_SRC = [("HLS_S30_Nadir_BRDF_Adjusted_Reflectance", "Sentinel-2"),
             ("HLS_L30_Nadir_BRDF_Adjusted_Reflectance", "Landsat")]
PHOTO_TMS = "GoogleMapsCompatible_Level12"
PHOTO_TILES = [(7, y, x) for y in (52, 53) for x in (30, 31, 32)]   # z7 tiles from Sabine Pass to the Chandeleurs
PHOTO_DAYS = 16          # passes this old or newer are listed
PHOTO_RECHECK_D = 4      # passes this recent are scored again (GIBS adds strips to a day for a few days)
PHOTO_REFRESH_H = 6      # how often the list is rebuilt
PHOTO_STACK = 6          # at most this many passes are drawn at once
_PHOTO_LOCK = threading.Lock()


def png_rgba(data):
    """Width, height and the raw RGBA rows of an 8-bit RGBA, non-interlaced PNG (what GIBS serves)."""
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError("not a PNG")
    i, idat, w = 8, [], None
    while i < len(data):
        n, typ = struct.unpack(">I4s", data[i:i + 8])
        body = data[i + 8:i + 8 + n]
        if typ == b"IHDR":
            w, h, depth, ctype, _, _, interlace = struct.unpack(">IIBBBBB", body)
            if (depth, ctype, interlace) != (8, 6, 0):
                raise ValueError("PNG is not 8-bit RGBA")
        elif typ == b"IDAT":
            idat.append(body)
        elif typ == b"IEND":
            break
        i += 12 + n
    if w is None:
        raise ValueError("PNG has no header")
    raw, stride, rows, prev = zlib.decompress(b"".join(idat)), w * 4, [], bytearray(w * 4)
    for r in range(h):
        f, line = raw[r * (stride + 1)], bytearray(raw[r * (stride + 1) + 1:(r + 1) * (stride + 1)])
        if f == 1:
            for k in range(4, stride):
                line[k] = (line[k] + line[k - 4]) & 255
        elif f == 2:
            for k in range(stride):
                line[k] = (line[k] + prev[k]) & 255
        elif f == 3:
            for k in range(stride):
                line[k] = (line[k] + ((line[k - 4] if k >= 4 else 0) + prev[k]) // 2) & 255
        elif f == 4:
            for k in range(stride):
                a, b, c = (line[k - 4] if k >= 4 else 0), prev[k], (prev[k - 4] if k >= 4 else 0)
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                line[k] = (line[k] + (a if pa <= pb and pa <= pc else b if pb <= pc else c)) & 255
        elif f != 0:
            raise ValueError("bad PNG filter")
        rows.append(line)
        prev = line
    return w, h, rows


def tile_scores(data, step=4):
    """(clear, cloud): shares of a tile with imagery that isn't cloud, and with cloud (bright white or grey)."""
    w, h, rows = png_rgba(data)
    n = clear = cloud = 0
    for y in range(0, h, step):
        row = rows[y]
        for x in range(0, w, step):
            n += 1
            r, g, b, a = row[x * 4:x * 4 + 4]
            if a <= 8:
                continue
            if min(r, g, b) >= 165:
                cloud += 1
            else:
                clear += 1
    return clear / n, cloud / n


def _score(layer, date):
    """Clear and cloud share per coast tile for one pass, or None if a tile could not be fetched."""
    out = []
    for z, y, x in PHOTO_TILES:
        # "not found" is normal for the newest days (GIBS publishes a pass a few days late)
        b = get_bytes(f"{GIBS}/{layer}/default/{date}/{PHOTO_TMS}/{z}/{y}/{x}.png", timeout=30, quiet_404=True)
        if b is None:
            return None
        try:
            c, k = tile_scores(b)
        except (ValueError, zlib.error, struct.error) as e:
            log.warning("satellite photo %s %s: unreadable tile (%s)", layer, date, e)
            return None
        out.append([round(c, 3), round(k, 3)])
    return out


PHOTO_DECAY = 0.85       # a pass a day older counts this much less when picking the stack
PHOTO_MIN_GAIN = 0.05    # a pass must add at least this much clear coast (in tile shares, age-weighted)

def pick_stack(passes, today):
    """Indexes of the passes to draw, bottom first (cloudiest at the bottom, so its clouds don't hide the others,
    then clearest on top). Repeatedly takes the pass that adds the most clear
    imagery where the coast isn't covered yet, counting older passes for less, up to PHOTO_STACK. Taking simply the
    newest passes picked small cloudy strips over a clear pass two days older."""
    need, chosen = [1.0] * len(PHOTO_TILES), []
    age = lambda p: max(0, (today - parse_iso(p["date"] + "T00:00:00Z").date()).days)
    while len(chosen) < PHOTO_STACK:
        best, gain = None, PHOTO_MIN_GAIN
        for i, p in enumerate(passes):
            if i in chosen:
                continue
            g = sum(min(c, max(0.0, need[t])) for t, (c, _) in enumerate(p["tiles"])) * PHOTO_DECAY ** age(p)
            if g > gain:
                best, gain = i, g
        if best is None:
            break
        chosen.append(best)
        for t, (c, _) in enumerate(passes[best]["tiles"]):
            need[t] -= c
    return sorted(chosen, key=lambda i: (-passes[i]["cloud"], passes[i]["clear"]))   # cloudiest at the bottom


def photo_passes(now, cache):
    """The "photo" entry of ocean.json: {"checked", "passes": [{id, who, date, clear, cloud, tiles}], "stack"}."""
    old = cache.get("photo") or {}
    try:
        if now - parse_iso(old.get("checked")) < timedelta(hours=PHOTO_REFRESH_H):
            return old
    except (TypeError, ValueError):
        pass
    known = {(p["id"], p["date"]): p for p in old.get("all", [])}
    days = [(now - timedelta(days=i)).date().isoformat() for i in range(PHOTO_DAYS)]
    todo = [(layer, who, d) for layer, who in PHOTO_SRC for i, d in enumerate(days)
            if i < PHOTO_RECHECK_D or (layer, d) not in known]
    with ThreadPoolExecutor(max_workers=4) as ex:
        scored = list(ex.map(lambda j: (j, _score(j[0], j[2])), todo))
    if todo and all(s is None for _, s in scored):
        log.warning("satellite photo: NASA GIBS did not answer; keeping the last list")
        return old or None
    for (layer, who, d), tiles in scored:
        if tiles is not None:
            known[(layer, d)] = {"id": layer, "who": who, "date": d, "tiles": tiles,
                                 "clear": round(sum(c for c, _ in tiles) / len(tiles), 3),
                                 "cloud": round(sum(k for _, k in tiles) / len(tiles), 3)}
    allp = sorted((p for p in known.values() if p["date"] in days),
                  key=lambda p: (p["date"], p["clear"]), reverse=True)
    passes = [p for p in allp if p["clear"] + p["cloud"] >= 0.02]          # passes that touch the coast at all
    out = {"checked": now.isoformat(), "all": allp, "passes": passes, "stack": pick_stack(passes, now.date())}
    with _PHOTO_LOCK:
        cache["photo"] = out
    log.info("satellite photo: %d passes in %d days, %d stacked", len(passes), PHOTO_DAYS, len(out["stack"]))
    return out
