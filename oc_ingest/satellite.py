"""Cold fronts, satellite sea temperature, chlorophyll, water clarity (KD490) and SSH edges.

Part of the ingestion worker; see ingest.py for usage."""
import json, math, os, struct, threading
from datetime import datetime, timedelta
from urllib.parse import urlparse

from .config import log, UTC
from .net import erddap_json, f_from_c, get_bytes, get_json, miles
from .blosc import blosc_decode, floats_le
from .gauges import parse_iso

BOX = (26.4, 30.5, -94.6, -87.4)          # lat0, lat1, lon0, lon1: Louisiana shelf and slope


# ---------------------------------------------------------------- cold fronts
NORTHERLY = lambda d: d is not None and (d >= 290 or d <= 60)      # NW through NE
SOUTHERLY = lambda d: d is not None and 100 <= d <= 260            # ESE through WSW

def _mean_dir(ds):
    """Average wind direction (degrees) of a list, None if too few readings."""
    got = [d for d in ds if d is not None]
    if len(got) < max(2, len(ds) // 2):
        return None
    ds = got
    x = sum(math.cos(math.radians(d)) for d in ds); y = sum(math.sin(math.radians(d)) for d in ds)
    return None if abs(x) + abs(y) < 1e-9 else math.degrees(math.atan2(y, x)) % 360

def find_fronts(series, now, min_drop=6.0, min_rise=2.0):
    """Cold front passages in an hourly weather series (the last 48 h and the next 7 days).
    A front is where a southerly wind swings to the north, pressure climbs and the 24-hour
    average air temperature drops. Daily averages are compared so the normal day-night swing
    doesn't count. Returns [{t, drop_f, rise_hpa, nwind}] with t the hour the wind shifts."""
    t, pres, air, wdir, wind = (series.get(k) for k in ("t", "pres", "air", "wdir", "wind"))
    if not t or not pres or not air or not wdir:
        return []
    n = len(t)
    def avg(vals, a, b):
        v = [x for x in vals[max(0, a):min(n, b)] if x is not None]
        return sum(v) / len(v) if len(v) >= (b - a) * 0.75 else None
    out, i = [], 6
    while i < n - 6:
        before, after = _mean_dir(wdir[i - 6:i]), _mean_dir(wdir[i + 1:i + 7])
        if not (NORTHERLY(wdir[i]) and SOUTHERLY(before) and NORTHERLY(after)):
            i += 1
            continue
        warm, cold = avg(air, i - 30, i - 6), avg(air, i + 6, i + 30)
        p0 = [x for x in pres[max(0, i - 3):i + 1] if x is not None]
        p1 = [x for x in pres[i + 3:min(n, i + 13)] if x is not None]
        drop = None if warm is None or cold is None else warm - cold
        rise = max(p1) - min(p0) if p0 and p1 else None
        if drop is not None and rise is not None and drop >= min_drop and rise >= min_rise:
            nw = [w for w, d in zip(wind[i:i + 30], wdir[i:i + 30]) if w is not None and NORTHERLY(d)]
            out.append({"t": t[i].isoformat(), "drop_f": round(drop), "rise_hpa": round(rise, 1),
                        "nwind": round(max(nw)) if nw else None})
            i += 36                                   # one front at a time
        else:
            i += 1
    lo, hi = now - timedelta(hours=72), now + timedelta(days=8)
    return [f for f in out if lo <= parse_iso(f["t"]) <= hi]

CLAR_ORDER = ("Clear", "Stained", "Muddy")

def clarity_hold(now_cl, fc_cl, hour):
    """Forecast clarity with today's reading carried over: the worse of the two for the first 24 hours,
    the worse of (one step clearer than today) and the forecast for the next 24, then the forecast alone."""
    if now_cl not in CLAR_ORDER or fc_cl not in CLAR_ORDER or hour >= 48:
        return fc_cl
    held = CLAR_ORDER.index(now_cl) - (1 if hour >= 24 else 0)
    return CLAR_ORDER[max(held, CLAR_ORDER.index(fc_cl))]

def clarity_label(turb, wind, sal, rain=None, chl=None):
    if turb is not None:
        return ("Clear" if turb < 10 else "Stained" if turb < 40 else "Muddy"), "measured"
    # VIIRS chlorophyll-a (mg/m3) as a water-color / productivity proxy when no turbidity gauge
    if chl is not None:
        # Gulf coastal heuristic: low chl often clearer water; very high often green/stained
        if chl < 1.5 and (wind or 0) < 15:
            return "Clear", "satellite"
        if chl >= 8 or (wind or 0) >= 20:
            return "Muddy", "satellite"
        if chl >= 3.5:
            return "Stained", "satellite"
        return "Stained", "satellite"
    if (wind is not None and wind >= 20) or (rain is not None and rain >= 1.5):
        return "Muddy", "estimated"
    if sal is not None and sal >= 20 and (wind or 0) < 12 and (rain or 0) < 0.5:
        return "Clear", "estimated"
    return "Stained", "estimated"

# Satellite water color (chlorophyll). These VIIRS daily composites stopped updating on 19 Nov 2026; spots on the
# shelf now use chl_best() (OLCI, then VIIRS passes, then Copernicus) and these are only tried after it, in order,
# in case NOAA restarts them. In late 2026 NOAA moved these datasets from
# coastwatch.pfeg.noaa.gov to coastwatch.noaa.gov under new names; the old addresses redirect there.
# PolarWatch serves the same datasets. coastwatch.pfeg.noaa.gov also answers GitHub's servers with
# "403 Forbidden", so it is the last resort.
CHL_SETS = (("https://coastwatch.noaa.gov/erddap", "noaacwN20VIIRSchlaDaily"),
            ("https://polarwatch.noaa.gov/erddap", "noaacwN20VIIRSchlaDaily"),
            ("https://coastwatch.pfeg.noaa.gov/erddap", "nesdisVHNnoaa20chlaDaily"))

# Satellite readings older than this are left out: too old to describe today's water. (One NOAA chlorophyll
# dataset stopped updating on 17 Nov 2026 and its last image kept being used for 12 days.) The spot then falls
# back to its other sources, e.g. clarity estimated from wind, rain and salinity.
SAT_MAX_AGE_D = 10
_SAT_OLD_SEEN, _SAT_OLD_LOCK = set(), threading.Lock()

def _layer_fresh(kind, t, now):
    """sat_fresh for a map layer's ISO time string (an unreadable time counts as too old)."""
    try:
        return sat_fresh(kind, parse_iso(t), now)
    except (TypeError, ValueError):
        return False

def sat_fresh(kind, when, now):
    """True if a satellite reading from `when` is recent enough to use. Logs once per run per kind when not."""
    if when is None or now - when <= timedelta(days=SAT_MAX_AGE_D):
        return True
    with _SAT_OLD_LOCK:
        if kind not in _SAT_OLD_SEEN:
            _SAT_OLD_SEEN.add(kind)
            log.warning("satellite %s: newest image is %d days old (limit %d); not used", kind,
                        (now - when).days, SAT_MAX_AGE_D)
    return False

# Shared across spots in one run: one bad ERDDAP stretch should not burn the whole job
_SAT_FAILS = 0
_SAT_DISABLED = False

# Since 19 Nov 2026 the daily chlorophyll composites above have stopped updating. NOAA-20's and NOAA-21's own
# daily passes over the US (CoastWatch "SectorUS") are still current, but one pass is mostly cloud on many days, so
# the shelf is built from each satellite's last week of passes: the newest cloud-free value in each cell, within
# SAT_MAX_AGE_D. A week of passes is ~9 MB, so passes already fetched are kept in CHL_FILE (saved between runs with
# the station cache) and each run asks only for the list of pass times, fetching a pass it hasn't seen (about two a day).
CHL_PASSES = (("noaacwN20VIIRSchlaSectorUSDaily", "NOAA-20"), ("noaacwN21VIIRSchlaSectorUSDaily", "NOAA-21"))
CHL_SERVERS = ("https://coastwatch.noaa.gov/erddap", "https://polarwatch.noaa.gov/erddap")
CHL_N, CHL_STRIDE = 7, 8          # last 7 passes of each; every 8th cell of the 750 m grid (about 6 km)
CHL_FILE = "chl_passes.json"
_CHL_COMP, _CHL_LOCK = {}, threading.Lock()
# On 5 Dec 2026 those passes stopped updating too. NOAA's Sentinel-3A and 3B OLCI daily chlorophyll (Copernicus
# satellites, NOAA CoastWatch processing, global 4 km grid) are current, so they come first: the last 7 days of each,
# newest clear value per cell, kept in OLCI_FILE like the passes. The VIIRS passes above are the fallback.
OLCI_SETS = (("noaacwS3AOLCIchlaDaily", "Sentinel-3A"), ("noaacwS3BOLCIchlaDaily", "Sentinel-3B"))
OLCI_STRIDE = 1                    # every cell of the 4 km grid
OLCI_FILE = "chl_olci.json"
OLCI_LABEL = "Sentinel-3 OLCI (NOAA CoastWatch)"
VIIRS_LABEL = "VIIRS NOAA-20/21 passes (NOAA CoastWatch)"

def _chl_get(path):
    for base in CHL_SERVERS:
        j = get_json(f"{base}/griddap/{path}", tries=1, timeout=90)
        if j:
            return j
    return None

def _chl_pass(ds, t, box, stride=None):
    """One pass over the box as {"lat,lon": value} (clear cells only), or None if it couldn't be fetched."""
    lat0, lat1, lon0, lon1 = box
    k = stride or CHL_STRIDE
    j = _chl_get(f"{ds}.json?chlor_a[({t})][(0.0)][({lat1}):{k}:({lat0})][({lon0}):{k}:({lon1})]")
    try:
        names, rows = j["table"]["columnNames"], j["table"]["rows"]
        ilat, ilon = names.index("latitude"), names.index("longitude")
    except (TypeError, KeyError, ValueError):
        return None
    return {f"{r[ilat]:.4f},{r[ilon]:.4f}": round(float(r[-1]), 3) for r in rows
            if isinstance(r[-1], (int, float)) and r[-1] == r[-1] and 0 < r[-1] < 80}

def chl_best(now):
    """The chlorophyll composite to use: Sentinel-3 OLCI when it has a recent clear value, else the VIIRS passes,
    else Copernicus (see chl_cmems: callers use it only offshore). A composite's "src" says which."""
    fresh = lambda c: c and now - c["newest"] <= timedelta(days=SAT_MAX_AGE_D)
    for name, fn in (("OLCI", chl_olci), ("VIIRS passes", chl_composite)):
        try:
            c = fn(now)
        except Exception:                               # noqa: BLE001 - fall back to the next source
            log.exception("satellite chlorophyll (%s) failed", name)
            c = None
        if fresh(c):
            return c
        log.info("satellite chlorophyll: no recent %s data", name)
    try:
        return chl_cmems(now)
    except Exception:                                   # noqa: BLE001
        log.exception("satellite chlorophyll (Copernicus) failed")
        return None

def chl_olci(now, box=None, path=None):
    """Like chl_composite, from the Sentinel-3 OLCI daily sets (OLCI_SETS)."""
    return chl_composite(now, box, path or OLCI_FILE, sets=OLCI_SETS, stride=OLCI_STRIDE, name="olci")

def chl_composite(now, box=None, path=None, sets=None, stride=None, name="c"):
    """{"lats","lons","val","t","sats","newest"} over BOX (lats ascending; val/t None where no recent clear
    pass), or None. Computed once per run. By default from the VIIRS passes (CHL_PASSES)."""
    sets, stride = sets or CHL_PASSES, stride or CHL_STRIDE
    with _CHL_LOCK:
        if name in _CHL_COMP:
            return _CHL_COMP[name]
        box, path = box or BOX, path or CHL_FILE
        try:
            with open(path) as f:
                store = json.load(f)
            if store.get("box") != list(box) or store.get("stride") != stride:
                store = {}
        except (OSError, ValueError):
            store = {}
        passes = store.get("passes") or {}                       # "<dataset>|<time>": {"sat", "t", "v"}
        keep = set()
        for ds, sat in sets:
            j = _chl_get(f"{ds}.json?time[last-{CHL_N - 1}:1:last]")
            try:
                times = [r[0] for r in j["table"]["rows"]]
            except (TypeError, KeyError, IndexError):
                times = None                                     # server down: use the passes already kept
                log.warning("satellite chlorophyll: no %s pass list; using kept passes", sat)
            if times is None:
                keep |= {k for k in passes if k.startswith(ds + "|")}
                continue
            for t in times:
                k = f"{ds}|{t}"
                try:
                    if now - parse_iso(t) > timedelta(days=SAT_MAX_AGE_D):
                        continue
                except (TypeError, ValueError):
                    continue
                if k not in passes:
                    v = _chl_pass(ds, t, box, stride)
                    if v is None:
                        continue                                 # try again next run
                    passes[k] = {"sat": sat, "t": t, "v": v}
                keep.add(k)
        passes = {k: v for k, v in passes.items() if k in keep and now - parse_iso(v["t"]) <= timedelta(days=SAT_MAX_AGE_D)}
        try:
            with open(path + ".tmp", "w") as f:
                json.dump({"box": list(box), "stride": stride, "passes": passes}, f, separators=(",", ":"))
            os.replace(path + ".tmp", path)
        except OSError:
            log.warning("satellite chlorophyll: couldn't save %s", path)
        cells = {}
        for ps in passes.values():
            t = parse_iso(ps["t"])
            for key, v in ps["v"].items():
                if key not in cells or t > cells[key][0]:
                    cells[key] = (t, v)
        comp = None
        if cells:
            ks = {k: tuple(float(x) for x in k.split(",")) for k in cells}
            lats, lons = sorted({a for a, _ in ks.values()}), sorted({b for _, b in ks.values()})
            li, lj = {v: i for i, v in enumerate(lats)}, {v: i for i, v in enumerate(lons)}
            val = [[None] * len(lons) for _ in lats]
            tt = [[None] * len(lons) for _ in lats]
            for k, (t, v) in cells.items():
                a, b = ks[k]
                val[li[a]][lj[b]], tt[li[a]][lj[b]] = v, t
            sats = sorted({ps["sat"] for ps in passes.values()})
            comp = {"lats": lats, "lons": lons, "val": val, "t": tt, "sats": sats,
                    "newest": max(t for t, _ in cells.values()), "src": name,
                    "label": OLCI_LABEL if name == "olci" else VIIRS_LABEL}
            log.info("satellite chlorophyll: %d clear cells from %d passes (%s), newest %s", len(cells), len(passes),
                     " + ".join(sats), comp["newest"].date())
        _CHL_COMP[name] = comp
        return comp

def chl_near(comp, lat, lon, reach=(0.07, 0.14)):
    """Median chlorophyll of the composite's clear cells near a point, widening once: (value, time_iso) or None."""
    if not comp:
        return None
    for r in reach:
        got = [(comp["val"][i][j], comp["t"][i][j])
               for i, la in enumerate(comp["lats"]) if abs(la - lat) <= r
               for j, lo in enumerate(comp["lons"]) if abs(lo - lon) <= r and comp["val"][i][j] is not None]
        if got:
            vs = sorted(v for v, _ in got)
            return round(vs[len(vs) // 2], 2), max(t for _, t in got).isoformat()
    return None

def sat_chlorophyll(lat, lon, cache, now=None, cm_ok=False):
    """Recent satellite chlorophyll-a (mg/m3) near a spot: (value, time_iso, source label) or None. The composite
    over the shelf first (chl_best); then the older VIIRS daily composites (left in case NOAA restarts them).
    Copernicus is used only with cm_ok (offshore spots that match OLCI), also when a cloudy week leaves the
    OLCI composite with nothing near the spot."""
    global _SAT_FAILS, _SAT_DISABLED
    lat0, lat1, lon0, lon1 = BOX
    if lat0 <= lat <= lat1 and lon0 <= lon <= lon1:
        try:
            n = now or datetime.now(UTC)
            comp = chl_best(n)
            c = chl_near(comp, lat, lon) if comp and (comp["src"] != "cm" or cm_ok) else None
            if c:
                c = (*c, comp["label"])
            if not c and comp and comp["src"] == "olci":              # a cloudy week over this spot: try VIIRS
                v = chl_composite(n)
                c = chl_near(v, lat, lon)
                c = c and (*c, v["label"])
            if not c and cm_ok:                                       # then Copernicus (no cloud gaps)
                cm = chl_cmems(n)
                c = chl_near(cm, lat, lon)
                c = c and (*c, cm["label"])
        except Exception:                               # noqa: BLE001 - fall back to the older datasets
            log.exception("satellite chlorophyll composite failed")
            c = None
        if c:
            return c
    if _SAT_DISABLED:
        return None
    # Snap to ~4km grid so nearby spots share one request
    key = ("chl", round(lat * 4) / 4, round(lon * 4) / 4)
    if key in cache:
        return cache[key]
    sets = [(b, d) for b, d in CHL_SETS if _chl_set_live(cache, b, d, now or datetime.now(UTC))]
    out, j, ds = None, None, None
    # [last] = newest composite available — avoids 404s for missing calendar days
    for base, ds in sets:
        j = get_json(f"{base}/griddap/{ds}.json?chlor_a[(last)][(0.0)][({key[1]})][({key[2]})]", tries=1)
        if j is not None:
            break
    try:
        rows = (j or {}).get("table", {}).get("rows") or []
        for row in rows:
            val = row[-1] if row else None
            if isinstance(val, (int, float)) and 0 < float(val) < 80:
                out = (round(float(val), 2), row[0], f"VIIRS daily composite (NOAA CoastWatch, {ds})")
                break
        if out is None and j is None:
            _SAT_FAILS += 1
        else:
            _SAT_FAILS = 0
    except (TypeError, KeyError, ValueError, IndexError):
        _SAT_FAILS += 1
    if _SAT_FAILS >= 4:
        _SAT_DISABLED = True
        log.warning("satellite chlorophyll disabled for this run after repeated failures")
    cache[key] = out
    return out

# The VIIRS daily composites in CHL_SETS stopped on 19 Nov 2026 and from Dec 2026 their requests hang until the
# 12 s timeout. Asked at every spot outside the shelf box, they cost about a minute of each run, and the timeouts
# counted against coastwatch.noaa.gov and PolarWatch, so after six in a row the run stopped asking those servers
# for sea temperature and sea height too. Now each set's newest image date is asked once a day (kept across runs in
# cache["chlold"]: "server|dataset" -> {"t", "at", "ok"}), and a set whose newest image is older than
# SAT_MAX_AGE_D, or that doesn't answer, is skipped until CHL_RECHECK_H have passed.
CHL_RECHECK_H = 24
_CHL_CHECK_LOCK = threading.Lock()

def _chl_set_live(cache, base, ds, now):
    k = f"{base}|{ds}"
    with _CHL_CHECK_LOCK:                   # one check per set, even with several spots asking at once
        e = (cache.get("chlold") or {}).get(k)
        try:
            if e and timedelta(0) <= now - parse_iso(e["at"]) < timedelta(hours=CHL_RECHECK_H):
                return bool(e["ok"])
        except (TypeError, KeyError, ValueError):
            pass
        t = newest_image(base, ds, cache)
        try:
            ok = bool(t) and now - parse_iso(t) <= timedelta(days=SAT_MAX_AGE_D)
        except (TypeError, ValueError):
            ok = False
        cache.setdefault("chlold", {})[k] = {"t": t, "at": now.isoformat(), "ok": ok}
        if not ok:
            log.info("satellite chlorophyll %s on %s: %s; skipped for %d h", ds, urlparse(base).netloc,
                     f"newest image {t[:10]}" if t else "no answer", CHL_RECHECK_H)
        return ok

# Satellite sea temperature, tried in order: NOAA's Geo-polar Blended analysis (daily, ~3 mi cells) on the
# CoastWatch server GitHub can reach, then MUR on the West Coast node (which refuses GitHub's runners and has
# dropped the jplMURSST41 dataset) as a last resort. (server, dataset, stride, label)
SST_SETS = [("https://coastwatch.noaa.gov/erddap", "noaacwBLENDEDsstDNDaily", 1, "NOAA Geo-polar Blended satellite SST (CoastWatch)"),
            (None, "jplMURSST41", 3, "MUR satellite SST (NASA/JPL via CoastWatch)")]

# Readings kept between runs. From 12 Dec 2026 NOAA's satellite servers often went down for an hour or more
# (coastwatch.noaa.gov and PolarWatch restarting together), and every spot lost sea height and water clarity in
# those runs. The images only change about once a day, so each reading is kept in the station cache ("satkept")
# with the time it was fetched: one fetched in the last SAT_REFRESH_H hours is used without asking the server
# again, and an older one stands in when no server answers. The image's own date still has to pass the usual
# age rules (sat_fresh, and the Kd490 limits in collect). The health check doesn't pass keep, so it tests the
# servers themselves.
SAT_REFRESH_H = 3
_KEEP_LOCK = threading.Lock()
_KEPT_SEEN = set()

def _keep_get(cache, key):
    """(True, value, fetched time) kept from an earlier fetch for this key, or (False, None, None)."""
    with _KEEP_LOCK:
        e = (cache.get("satkept") or {}).get("|".join(str(x) for x in key))
    try:
        return True, e["v"], parse_iso(e["at"])
    except (KeyError, TypeError, ValueError):
        return False, None, None

def _keep_put(cache, key, value, now):
    with _KEEP_LOCK:
        cache.setdefault("satkept", {})["|".join(str(x) for x in key)] = {"v": value, "at": now.isoformat()}

def _keep_recent(cache, key, now):
    """A reading fetched in the last SAT_REFRESH_H hours: (True, value), else (False, None)."""
    ok, v, at = _keep_get(cache, key)
    if ok and timedelta(0) <= now - at < timedelta(hours=SAT_REFRESH_H):
        return True, v
    return False, None

# One cheap question per dataset and run ("time of your newest image?", 160 bytes) saves asking at every spot: a
# kept reading made from that same image is still current, so it's used for up to SAT_SAME_IMAGE_H. Only when the
# server has a newer image (or doesn't answer the question) are the spots asked again, on SAT_REFRESH_H as before.
SAT_SAME_IMAGE_H = 24

def newest_image(base, ds, cache):
    """ISO time of a griddap dataset's newest image, asked once per run (kept in the run's cache), or None."""
    k = ("newest", base, ds)
    if k not in cache:
        j = get_json(f"{base}/griddap/{ds}.json?time[(last)]", tries=1, timeout=12)
        try:
            cache[k] = str(j["table"]["rows"][0][0])
        except (TypeError, KeyError, IndexError):
            cache[k] = None
    return cache[k]

def _keep_same_image(cache, key, now, base, ds, image_time):
    """(True, value) when the kept reading was made from the dataset's newest image and is under
    SAT_SAME_IMAGE_H old, else the SAT_REFRESH_H rule (_keep_recent)."""
    ok, v, at = _keep_get(cache, key)
    if ok and timedelta(0) <= now - at < timedelta(hours=SAT_REFRESH_H):
        return True, v                             # fetched in the last few hours: no need to ask anything
    if ok and v is not None and timedelta(0) <= now - at < timedelta(hours=SAT_SAME_IMAGE_H):
        t = image_time(v)
        newest = newest_image(base, ds, cache) if t else None
        try:
            if newest and parse_iso(newest) <= parse_iso(t):
                return True, v
        except (TypeError, ValueError):
            pass
    return _keep_recent(cache, key, now)

def _keep_fallback(cache, key, kind):
    """The kept reading for a key when no server answered (None if there is none)."""
    ok, v, _ = _keep_get(cache, key)
    if ok and v is not None:
        with _KEEP_LOCK:
            if kind not in _KEPT_SEEN:
                _KEPT_SEEN.add(kind)
                log.warning("satellite %s: no server answered; using readings kept from earlier runs", kind)
        return v
    return None

def sat_sst(lat, lon, cache, keep=False):
    """Satellite sea temperature around a spot: temp at the spot, strongest temperature break (deg F per
    mile between neighboring cells) and the warm-to-cool range in the box."""
    key = ("sst", round(lat * 4) / 4, round(lon * 4) / 4)
    if key in cache:
        return cache[key]
    now = datetime.now(UTC)
    if keep:
        base, ds, _, label = SST_SETS[0]
        ok, v = _keep_same_image(cache, key, now, base, ds, lambda v: v.get("time") if v.get("src") == label else None)
        if ok:
            cache[key] = v
            return v
    d, out, j, label = 0.25, None, None, None
    for base, ds, k, name in SST_SETS:
        q = f"griddap/{ds}.json?analysed_sst[(last)][({lat-d:.2f}):{k}:({lat+d:.2f})][({lon-d:.2f}):{k}:({lon+d:.2f})]"
        j = get_json(f"{base}/{q}", tries=1, timeout=20) if base else erddap_json(q)
        if j is not None:
            label = name
            break
    if j is None:                              # no server answered; get_json already logged it
        cache[key] = _keep_fallback(cache, key, "sea temperature") if keep else None
        return cache[key]
    try:
        rows = j["table"]["rows"]
        grid = {(round(r[1], 3), round(r[2], 3)): r[3] for r in rows if r[3] is not None}
        lats, lons = sorted({k[0] for k in grid}), sorted({k[1] for k in grid})
        if len(grid) >= 9:
            best = 0.0
            for (la, lo), v in grid.items():
                for dla, dlo in ((1, 0), (0, 1)):
                    la2 = lats[lats.index(la) + dla] if dla and lats.index(la) + 1 < len(lats) else (la if not dla else None)
                    lo2 = lons[lons.index(lo) + dlo] if dlo and lons.index(lo) + 1 < len(lons) else (lo if not dlo else None)
                    v2 = grid.get((la2, lo2)) if la2 is not None and lo2 is not None else None
                    if v2 is None:
                        continue
                    dist = miles(la, lo, la2, lo2)
                    if dist > 0:
                        best = max(best, abs(v2 - v) * 1.8 / dist)
            near = min(grid, key=lambda k: (k[0] - lat) ** 2 + (k[1] - lon) ** 2)
            vals = list(grid.values())
            out = {"sst_f": f_from_c(grid[near]), "break": best, "range": (max(vals) - min(vals)) * 1.8,
                   "time": rows[0][0], "src": label}
    except (TypeError, KeyError, IndexError, ValueError) as e:
        log.warning("satellite SST problem: %s", e)
    if keep:
        _keep_put(cache, key, out, now)
    cache[key] = out
    return out

_GULF_SLA = {}
_GULF_SLA_LOCK = threading.Lock()

def gulf_mean_sla(cache=None):
    """Gulf-wide mean sea-level anomaly today (cm), from a 1-degree sample of the same blended altimetry
    (24-29.5N, 95-84W). The whole Gulf rises and falls by season (about +3 to +24 cm), so a spot's warm or
    cold eddy signal is its own anomaly minus this (Ramirez-Mendoza et al. 2024 used the same spatial anomaly).
    With the run's cache, the value is kept between runs like the spot readings."""
    key, now = ("gulfsla",), datetime.now(UTC)
    with _GULF_SLA_LOCK:
        if "v" not in _GULF_SLA and cache is not None:
            ok, v = _keep_recent(cache, key, now)
            if ok:
                _GULF_SLA["v"] = v
        if "v" not in _GULF_SLA:
            j = get_json("https://coastwatch.noaa.gov/erddap/griddap/noaacwBLENDEDsshDaily.json"
                         "?sla[(last)][(24.0):4:(29.5)][(-95.0):4:(-84.0)]", tries=1, timeout=30)
            try:
                v = [r[3] for r in (j or {}).get("table", {}).get("rows") or [] if r[3] is not None]
                _GULF_SLA["v"] = round(sum(v) / len(v) * 100, 1) if len(v) >= 20 else None
            except (TypeError, KeyError, IndexError, ValueError):
                _GULF_SLA["v"] = None
            if cache is not None:
                if j is None:
                    _GULF_SLA["v"] = _keep_fallback(cache, key, "Gulf mean sea height")
                else:
                    _keep_put(cache, key, _GULF_SLA["v"], now)
        return _GULF_SLA["v"]

def sat_ssh_edge(lat, lon, cache, keep=False):
    """Loop Current and eddy edges from satellite altimetry (NOAA CoastWatch blended sea level anomaly,
    daily, 0.25 deg): the steepest change in sea height between neighboring cells within ~50 mi, in cm per
    mile. Yellowfin, marlin, wahoo and mahi concentrate along these current edges."""
    key = ("ssh", round(lat * 2) / 2, round(lon * 2) / 2)
    if key in cache:
        return cache[key]
    now = datetime.now(UTC)
    if keep:
        ok, v = _keep_same_image(cache, key, now, "https://coastwatch.noaa.gov/erddap", "noaacwBLENDEDsshDaily",
                                 lambda v: v.get("time"))
        if ok:
            cache[key] = v
            return v
    d, out = 0.75, None
    j = get_json("https://coastwatch.noaa.gov/erddap/griddap/noaacwBLENDEDsshDaily.json"
                 f"?sla[(last)][({lat-d:.2f}):1:({lat+d:.2f})][({lon-d:.2f}):1:({lon+d:.2f})]", tries=1, timeout=20)
    try:
        rows = (j or {}).get("table", {}).get("rows") or []
        grid = {(round(r[1], 3), round(r[2], 3)): r[3] for r in rows if r[3] is not None}
        lats, lons = sorted({k[0] for k in grid}), sorted({k[1] for k in grid})
        best = None
        for (la, lo), v in grid.items():
            i, k = lats.index(la), lons.index(lo)
            for la2, lo2 in ((lats[i + 1], lo) if i + 1 < len(lats) else (None, None),
                             (la, lons[k + 1]) if k + 1 < len(lons) else (None, None)):
                v2 = grid.get((la2, lo2)) if la2 is not None else None
                if v2 is None:
                    continue
                dist = miles(la, lo, la2, lo2)
                if dist > 0:
                    g = abs(v2 - v) * 100 / dist        # cm per mile
                    best = g if best is None or g > best else best
        if best is not None and len(grid) >= 9:
            # Sea level anomaly at the spot itself (mean of the cells within ~0.3 deg): positive = raised sea
            # surface (warm, clockwise eddies and the Loop Current), negative = cold, counterclockwise eddies
            near = [v for (la, lo), v in grid.items() if abs(la - lat) <= 0.3 and abs(lo - lon) <= 0.3]
            out = {"edge": round(best, 2), "time": rows[0][0],
                   "sla": round(sum(near) / len(near) * 100, 1) if near else None}
    except (TypeError, KeyError, IndexError, ValueError) as e:
        log.warning("sea height problem: %s", e)
    if keep:
        if j is None:                              # no answer: the kept reading stands in
            out = _keep_fallback(cache, key, "sea height")
        else:
            _keep_put(cache, key, out, now)
    cache[key] = out
    return out

# ---------------------------------------------------------------- water visibility
# Satellite water clarity: Kd490 = how fast blue-green light fades with depth (per metre).
# Tried in order. The gap-filled products fill cloudy days but run about a week or more behind.
# (server, dataset). The new NOAA CoastWatch server and PolarWatch first (see CHL_SETS for why).
KD_SETS = [("https://coastwatch.noaa.gov/erddap", "noaacwNPPVIIRSkd490Daily"),           # VIIRS near real-time
           ("https://polarwatch.noaa.gov/erddap", "noaacwNPPN20VIIRSkd490Daily"),        # VIIRS near real-time
           ("https://polarwatch.noaa.gov/erddap", "noaacwNPPN20S3AkdSCIDINEOF2kmDaily"), # VIIRS + OLCI gap-filled, 2 km
           ("https://coastwatch.pfeg.noaa.gov/erddap", "nesdisVHNkd490Daily"),           # old addresses, last resort
           ("https://coastwatch.pfeg.noaa.gov/erddap", "noaacwNPPN20S3AkdSCIDINEOF2kmDaily")]
_KD_FAILS = {}            # dataset -> failed requests this run; a dataset that keeps failing is skipped
_KD_LOCK = threading.Lock()
# A set whose newest image is older than SAT_MAX_AGE_D can't give a reading collect would use, and asking it at every
# spot cost minutes of 12 s timeouts a run once NOAA's VIIRS sets stopped. Its newest image date is the same at every
# spot, so after one answer like that it's skipped, and checked again once KD_OLD_RECHECK_H have passed
# (kept across runs in cache["kdold"]: "server|dataset" -> {"t": newest image, "at": when checked}).
KD_OLD_RECHECK_H = 24

def _kd_old(cache, base, ds, now):
    e = (cache.get("kdold") or {}).get(f"{base}|{ds}")
    try:
        return bool(e) and timedelta(0) <= now - parse_iso(e["at"]) < timedelta(hours=KD_OLD_RECHECK_H)
    except (TypeError, KeyError, ValueError):
        return False

def _kd_mark(cache, base, ds, t, now):
    """Note a set's newest image time: too old, it's skipped for a day; fresh again, it's tried every time."""
    k = f"{base}|{ds}"
    with _KD_LOCK:
        old = cache.setdefault("kdold", {})
        if t is not None and now - t > timedelta(days=SAT_MAX_AGE_D):
            if k not in old or not _kd_old(cache, base, ds, now):
                log.info("satellite clarity %s on %s: newest image %s, skipped for %d h", ds, urlparse(base).netloc,
                         t.date().isoformat(), KD_OLD_RECHECK_H)
            old[k] = {"t": t.isoformat(), "at": now.isoformat()}
        elif t is not None:
            old.pop(k, None)

def sat_kd490(lat, lon, cache, now, keep=False):
    """Newest satellite Kd490 near a spot: (kd, time, dataset) or None.
    Takes the median of the water cells within ~6 mi so a land-masked cell at the shoreline
    doesn't leave a marsh spot without a value."""
    key = ("kd", round(lat * 10) / 10, round(lon * 10) / 10)
    if key in cache:
        return cache[key]
    if keep:                                   # kept as [kd, image time, dataset]
        ok, v, _ = _keep_get(cache, key)
        base = next((b for b, d in KD_SETS if ok and v and d == v[2]), None)
        ok, v = (_keep_same_image(cache, key, now, base, v[2], lambda v: v[1]) if base
                 else _keep_recent(cache, key, now))
        if ok:
            cache[key] = _kd_back(v)
            return cache[key]
    best, d, answered = None, 0.1, False
    for base, ds in KD_SETS:
        if _KD_FAILS.get((base, ds), 0) >= 3:
            continue
        if _kd_old(cache, base, ds, now):       # no image in the last SAT_MAX_AGE_D days: nothing usable here
            answered = True
            continue
        url = (f"{base}/griddap/{ds}.json"
               f"?kd_490[(last)][(0.0)][({lat+d:.3f}):({lat-d:.3f})][({lon-d:.3f}):({lon+d:.3f})]")
        j = get_json(url, tries=1)
        try:
            rows = j["table"]["rows"]
            vals = sorted(float(r[-1]) for r in rows if isinstance(r[-1], (int, float)) and 0.01 < r[-1] < 20)
            t = parse_iso(rows[0][0]) if rows else None
        except (TypeError, KeyError, IndexError, ValueError):
            with _KD_LOCK:
                _KD_FAILS[(base, ds)] = _KD_FAILS.get((base, ds), 0) + 1
                if _KD_FAILS[(base, ds)] == 3:
                    log.warning("satellite clarity %s on %s skipped for this run after repeated failures", ds, urlparse(base).netloc)
            continue
        answered = True
        _kd_mark(cache, base, ds, t, now)
        if not vals or t is None or now - t > timedelta(days=SAT_MAX_AGE_D):   # too old to use anywhere
            continue
        cand = (vals[len(vals) // 2], t, ds)
        if best is None or cand[1] > best[1]:
            best = cand
        if now - t <= timedelta(days=4):          # fresh enough: stop looking
            break
    if keep:
        if answered:
            _keep_put(cache, key, [best[0], best[1].isoformat(), best[2]] if best else None, now)
        else:
            best = _kd_back(_keep_fallback(cache, key, "water clarity"))
    cache[key] = best
    return best

def _kd_back(v):
    """A kept [kd, image time, dataset] back to (kd, datetime, dataset)."""
    try:
        return (v[0], parse_iso(v[1]), v[2]) if v else None
    except (TypeError, ValueError, IndexError):
        return None

# Copernicus Marine gap-free water clarity, for offshore spots only. NOAA's VIIRS Kd490 sets above stopped
# updating in Nov-Dec 2026. Copernicus Marine's global gap-free product (OCEANCOLOUR_GLO_BGC_L4_NRT_009_102,
# daily, 4 km, about two days behind; no account needed) is read straight from its public Zarr store. Checked
# against VIIRS for 15 Nov - 5 Dec 2026, it tracks VIIRS offshore but reads 5-8 times too clear in the marshes
# and bays, so collect only asks for it at marine spots, and not at the three marine spots near the coast where it
# was just as far off (CMEMS_SKIP: Ship Shoal 0.24 of VIIRS, Cameron rigs 0.22, 40 mi SW of Calcasieu 0.28). At the
# other 19 spots with VIIRS matches it read 0.49-0.80 of VIIRS (median 0.64), so readings are divided by
# CMEMS_TO_VIIRS to stay on the scale vis_from_kd490 and the scores were set up with. Chunks are 5 days x 256 x 256 cells (about 10 x 10
# degrees), so a whole run needs two or three downloads of about 250 kB. Tried after the NOAA sets.
CMEMS_ZARR = ("https://s3.waw3-1.cloudferro.com/mdl-arco-geo-044/arco/OCEANCOLOUR_GLO_BGC_L4_NRT_009_102/"
              "cmems_obs-oc_glo_bgc-transp_nrt_l4-gapfree-multi-4km_P1D_202311/geoChunked.zarr")
CMEMS_LABEL = "Copernicus Marine gap-free 4 km"
CMEMS_TO_VIIRS = 0.64
CMEMS_SKIP = {"shipshoal", "off_cameron", "off_west40"}
CMEMS_LAT0, CMEMS_LON0, CMEMS_STEP = -90 + 1 / 48, -180 + 1 / 48, 1 / 24      # cell centres, ascending
_CM = {}                  # this run: "newest" -> (time index, datetime) or None, chunk key -> values or None
_CM_LOCK = threading.Lock()

# The same product's gap-free chlorophyll, in its own store with the same layout: the last backup for water colour
# (see chl_best). (store, variable, what it is called in the log, valid range)
CM_KD = (CMEMS_ZARR, "KD490", "Copernicus clarity", (0.01, 20))
CM_CHL = (CMEMS_ZARR.replace("bgc-transp", "bgc-plankton"), "CHL", "Copernicus chlorophyll", (0, 80))

def _cm_frame(path, store=CMEMS_ZARR, name="Copernicus clarity"):
    """The decoded bytes of one Zarr chunk, or None."""
    raw = get_bytes(f"{store}/{path}", timeout=30)
    try:
        return blosc_decode(raw) if raw else None
    except (ValueError, struct.error) as e:
        log.warning("%s: could not read %s (%s)", name, path, e)
        return None

def _cm_newest(ds=CM_KD):
    """(time index, image time) of the newest day in the store, or None. Called with _CM_LOCK held."""
    store, var, name, _ = ds
    nk = "newest" if ds is CM_KD else ("newest", var)
    if nk not in _CM:
        _CM[nk] = None
        meta = get_json(f"{store}/{var}/.zarray", tries=1, timeout=20)
        try:
            nt = int(meta["shape"][0])
            tchunk = int((get_json(f"{store}/time/.zarray", tries=1, timeout=20) or {}).get("chunks", [8])[0])
            frame = _cm_frame(f"time/{(nt - 1) // tchunk}", store, name)
            days = floats_le(frame) if frame else ()
            for i in range(nt - 1, (nt - 1) // tchunk * tchunk - 1, -1):
                d = days[i % tchunk] if i % tchunk < len(days) else float("nan")
                if d == d:                                      # not NaN
                    _CM[nk] = (i, datetime(1900, 1, 1, 12, tzinfo=UTC) + timedelta(days=d))
                    break
        except (TypeError, KeyError, ValueError, IndexError):
            pass
        if _CM[nk] is None:
            log.warning("%s: store did not answer; skipped for this run", name)
    return _CM[nk]

def _cm_cell(t, iy, ix, ds=CM_KD):
    """The variable in one 4 km cell on day index t, or None for land, no data or a failed download."""
    store, var, name, (lo, hi) = ds
    key = (t // 5, iy // 256, ix // 256) if ds is CM_KD else (var, t // 5, iy // 256, ix // 256)
    with _CM_LOCK:
        if key not in _CM:
            frame = _cm_frame(f"{var}/{key[-3]}.{key[-2]}.{key[-1]}", store, name)
            _CM[key] = floats_le(frame) if frame and len(frame) == 5 * 256 * 256 * 4 else None
        vals = _CM[key]
    if vals is None:
        return None
    v = vals[(t % 5) * 65536 + (iy % 256) * 256 + ix % 256]
    return v if lo < v < hi else None

# Water colour backup. NOAA's VIIRS chlorophyll passes stopped on 5 Dec 2026, so when the Sentinel-3 OLCI sets
# fail too, the map's colour lines and the offshore spots use Copernicus Marine's gap-free daily chlorophyll (same
# product and store layout as the clarity above). Checked against OLCI on the same days (18 Nov - 16 Dec 2026,
# about 66,000 cells): over blue and blue-green water (OLCI under 1 mg/m3) it reads 0.92-1.00 of OLCI, and 95% of
# cells fall on the same side of the 0.3 and 1 colour lines. In muddy water it reads far lower (0.3 of OLCI above
# 10 mg/m3; about 6-8 in every bay where OLCI reads 10-70) and no fixed conversion held up between the east and
# west coast, so inshore spots don't use it (their clarity comes from wind, rain and salinity), nor do the three
# offshore spots near the coast where it also reads low (CMEMS_SKIP: 0.37-0.60 of OLCI). The other 20 offshore
# spots read 0.75-1.34 of OLCI (median per spot over Nov 18 - Dec 8).
CMEMS_CHL_LABEL = "Copernicus Marine gap-free 4 km chlorophyll"

def chl_cmems(now, box=None):
    """A composite like chl_composite's from the newest Copernicus gap-free day over BOX (no cloud gaps), or None."""
    with _CHL_LOCK:
        if "cm" in _CHL_COMP:
            return _CHL_COMP["cm"]
        lat0, lat1, lon0, lon1 = box or BOX
        with _CM_LOCK:
            newest = _cm_newest(CM_CHL)
        comp = None
        if newest:
            iys = range(math.ceil((lat0 - CMEMS_LAT0) / CMEMS_STEP), math.floor((lat1 - CMEMS_LAT0) / CMEMS_STEP) + 1)
            ixs = range(math.ceil((lon0 - CMEMS_LON0) / CMEMS_STEP), math.floor((lon1 - CMEMS_LON0) / CMEMS_STEP) + 1)
            for back in range(3):              # the newest day can be listed before its cells are written
                val = [[_cm_cell(newest[0] - back, iy, ix, CM_CHL) for ix in ixs] for iy in iys]
                n = sum(v is not None for row in val for v in row)
                if n >= len(iys) * len(ixs) // 4:
                    t = newest[1] - timedelta(days=back)
                    comp = {"lats": [round(CMEMS_LAT0 + iy * CMEMS_STEP, 4) for iy in iys],
                            "lons": [round(CMEMS_LON0 + ix * CMEMS_STEP, 4) for ix in ixs],
                            "val": [[None if v is None else round(v, 3) for v in row] for row in val],
                            "t": [[None if v is None else t for v in row] for row in val],
                            "sats": ["Copernicus"], "newest": t, "src": "cm", "label": CMEMS_CHL_LABEL}
                    log.info("satellite chlorophyll: %d cells from Copernicus, %s", n, t.date())
                    break
        _CHL_COMP["cm"] = comp
        return comp

def sat_kd490_cmems(lat, lon, cache, now, keep=False):
    """Copernicus gap-free Kd490 near a spot, scaled to VIIRS: (kd, time, label) or None. Median of the 5 x 5
    cells around the spot (about 12 mi across), like the NOAA reading."""
    key = ("kdcm", round(lat * 10) / 10, round(lon * 10) / 10)
    if key in cache:
        return cache[key]
    if keep:                                   # kept as [kd, image time, label]
        ok, v = _keep_recent(cache, key, now)
        if ok:
            cache[key] = _kd_back(v)
            return cache[key]
    with _CM_LOCK:
        newest = _cm_newest()
    best = None
    if newest:
        iy = round((lat - CMEMS_LAT0) / CMEMS_STEP); ix = round((lon - CMEMS_LON0) / CMEMS_STEP)
        for back in range(3):                  # the newest day can be listed before its cells are written
            vals = sorted(v for dy in range(-2, 3) for dx in range(-2, 3)
                          for v in [_cm_cell(newest[0] - back, iy + dy, ix + dx)] if v is not None)
            if vals:
                best = (vals[len(vals) // 2] / CMEMS_TO_VIIRS, newest[1] - timedelta(days=back), CMEMS_LABEL)
                break
    if keep:
        if newest:
            _keep_put(cache, key, [best[0], best[1].isoformat(), best[2]] if best else None, now)
        else:
            best = _kd_back(_keep_fallback(cache, key, "Copernicus water clarity"))
    cache[key] = best
    return best
