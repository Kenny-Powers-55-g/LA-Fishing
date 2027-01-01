"""History, the run itself, and the discover / check / health / validate commands.

Part of the ingestion worker; see ingest.py for usage."""
import json, logging, os, re, sys, time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo
from urllib.error import URLError
from urllib.parse import urlparse
from urllib.request import Request, urlopen

from .config import (APP, CONTACT, hydrate_station_cache, load_station_cache, log, OUT, save_station_cache,
    SPOTS, STATUS_OUT, USGS_KEY, UTC, WORKERS)
from .net import get_json, get_text, miles
from .gauges import coops_latest, MDAPI, near_sites, parse_iso, usgs_source_legacy, usgs_source_new, wd_items
from .weather import prefetch_open_meteo, weather
from .photo import photo_passes
from .satellite import chl_cmems, chl_near, sat_chlorophyll, sat_kd490, sat_kd490_cmems, sat_ssh_edge, sat_sst
from .depth import depth_m
from .marine import buoy_obs, prefetch_alerts, river_gauge, rivers
from .places import (arcgis_geojson, boem_platforms, nearby_structure, nearest_launches, OYSTER_MS, OYSTER_REEFS, REEF_SOURCES,
    RIG_SOURCES, static_layers)
from .tropical import NHC_MS, NHC_SLOTS, previous_tropical, TROPICAL, tropical
from .coastal import (_layer_year, _lumcon, current_stations, deadzone, diversions, HYPOXIA_SERVICES,
    LUMCON_PAGE, lumcon_posted, marine_forecast, offshore_warnings, RADAR_WMS)
from .features import OCEAN, keep_last_lines, ocean_features, sargassum
from .collect import collect, save
from .outlook import tide_stations


# ---------------------------------------------------------------- history
HISTORY = "history.json"
HIST_DAYS = 14
HIST_KEYS = ("temp", "sal", "wind", "vis", "wl_anom")     # per spot, one value per run

# After a hurricane or tropical storm passes, coastal marsh water often loses its oxygen for days to weeks
# (churned organic sediment, rotting debris, surge), with fish kills (LDWF Barataria Basin plan 2023).
STORM_MI = {"hurricane": 75, "storm": 40}     # storm centre within this distance of an inshore spot counts
STORM_KEEP_D = 45
# Coastal river swamps where a hurricane's low-oxygen fish kills keep bass scarce for about a year (LDWF spring
# electrofishing in Blind River: a fraction of normal the spring after Katrina, Gustav, Isaac, Ida and Francine;
# Atchafalaya after Rita and Gustav; Tchefuncte after Katrina and Gustav). Hurricanes are remembered for a year there.
KILL_SPOTS = {"maurepas", "atch", "henderson", "verret", "palourde", "allemands", "pearl", "tchefuncte"}
KILL_DAYS = 365

def storm_passes(results, cache, now, path=TROPICAL):
    """Remember when a tropical storm or hurricane centre (NHC current position) passes near each inshore spot,
    in the station cache, and set conditions["storm"] = {days, hu, name} for 30 days after (a year, with kill=True,
    for hurricanes at KILL_SPOTS)."""
    try:
        with open(path) as f:
            storms = (json.load(f) or {}).get("storms") or []
    except (OSError, ValueError, json.JSONDecodeError):
        storms = []
    for st in storms:
        cur = [p for p in st.get("points") or [] if isinstance(p, list) and len(p) >= 4 and p[2] == 0]
        if not cur or not isinstance(cur[0][3], (int, float)) or cur[0][3] < 34:
            continue
        lat, lon, kt = cur[0][0], cur[0][1], cur[0][3]
        hu = kt >= 64
        for r in results:
            if r.get("zone") == "offshore" or r.get("lat") is None:
                continue
            if miles(lat, lon, r["lat"], r["lon"]) <= STORM_MI["hurricane" if hu else "storm"]:
                old = cache.get(("storm", r["id"])) or {}
                cache[("storm", r["id"])] = {"t": now.isoformat(), "hu": hu or bool(old.get("hu") and old.get("name") == st.get("name")),
                                 "name": str(st.get("name") or "")[:40]}
    for k in [k for k, v in cache.items() if isinstance(k, tuple) and k[0] == "storm"
              and (not isinstance(v, dict) or now - parse_iso(v.get("t")) >
                   timedelta(days=KILL_DAYS + 5 if v.get("hu") and k[1] in KILL_SPOTS else STORM_KEEP_D))]:
        cache.pop(k, None)
    for r in results:
        h = cache.get(("storm", r["id"]))
        if h:
            d = (now - parse_iso(h["t"])).total_seconds() / 86400
            kill = bool(h.get("hu")) and r["id"] in KILL_SPOTS
            if d <= 30 or (kill and d <= KILL_DAYS):
                r["conditions"]["storm"] = {"days": round(d, 1), "hu": bool(h.get("hu")), "name": h.get("name") or ""}
                if kill:
                    r["conditions"]["storm"]["kill"] = True

COLD_F = 44            # LDWF's Winter Severity Index counts days with water below 44 F (7 C): "cold issues begin"

def add_cold_days(results, now, path=HISTORY):
    """conditions["cold"]: days in the last 14 with water below 44 F at each inshore spot, from history.json plus
    this run (each history point covers the time to the next one). LDWF's Winter Severity Index, built on the same
    count, explains about half the year-to-year swing in Louisiana speckled trout catch. None without enough history."""
    try:
        with open(path) as f:
            h = json.load(f)
        times = [datetime.strptime(x, "%Y-%m-%dT%H:%MZ").replace(tzinfo=timezone.utc) for x in h.get("t", [])]
    except (OSError, ValueError, json.JSONDecodeError, TypeError):
        return
    start = now - timedelta(days=HIST_DAYS)
    for r in results:
        c = r["conditions"]
        if r.get("zone") == "offshore" or c.get("temp") is None:
            continue
        temps = ((h.get("spots") or {}).get(r["id"]) or {}).get("temp") or []
        pts = [(t, v) for t, v in zip(times, temps) if t >= start and isinstance(v, (int, float))] + [(now, c["temp"])]
        if len(pts) < 24 or (now - pts[0][0]) < timedelta(days=5):     # under 5 days of readings: unknown
            continue
        cold = sum(min((t2 - t1).total_seconds(), 6 * 3600) for (t1, v), (t2, _) in zip(pts, pts[1:]) if v < COLD_F)
        c["cold"] = round(cold / 86400, 1)

SAL_DAYS = 10          # days of daily salinity on each inshore spot (the week before a day, plus a few spare)
SAL_MIN_HOURS = 18     # a past day needs readings in this many of its hours for a mean

def add_sal_days(results, now, path=HISTORY):
    """r["saldays"]: daily mean salinity (ppt) by Louisiana date at each inshore spot, from history.json's per-run
    readings plus this run, for the last SAL_DAYS days through today: [[date, mean or None], ...]. A past day needs
    readings in SAL_MIN_HOURS of its hours; today uses the readings so far. Redfish's tested settings compare a day's
    salinity with the mean of the 7 days before it, from the USGS and CO-OPS daily means of the test history
    (research/experiments-2026-12.md). Not set where the spot has no salinity reading now."""
    try:
        with open(path) as f:
            h = json.load(f)
        times = [datetime.strptime(x, "%Y-%m-%dT%H:%MZ").replace(tzinfo=timezone.utc) for x in h.get("t", [])]
    except (OSError, ValueError, json.JSONDecodeError, TypeError):
        times, h = [], {}
    tz = ZoneInfo("America/Chicago")
    today = now.astimezone(tz).date()
    dates = [(today - timedelta(days=k)).isoformat() for k in range(SAL_DAYS - 1, -1, -1)]
    start = now - timedelta(days=SAL_DAYS + 1)
    for r in results:
        c = r["conditions"]
        if r.get("zone") == "offshore" or not isinstance(c.get("sal"), (int, float)):
            continue
        sals = ((h.get("spots") or {}).get(r["id"]) or {}).get("sal") or []
        pts = [(t, v) for t, v in zip(times, sals) if t >= start and t < now and isinstance(v, (int, float))] + [(now, c["sal"])]
        acc = {}
        for t, v in pts:
            lt = t.astimezone(tz)
            a = acc.setdefault(lt.date().isoformat(), [0.0, 0, set()])
            a[0] += v; a[1] += 1; a[2].add(lt.hour)
        out = []
        for d in dates:
            a = acc.get(d)
            ok = a and (d == today.isoformat() or len(a[2]) >= SAL_MIN_HOURS)
            out.append([d, round(a[0] / a[1], 1) if ok else None])
        r["saldays"] = out

def update_history(results, river_data, now, path=HISTORY):
    """Append this run's readings to history.json and keep the last HIST_DAYS days.
    The workflow downloads the previous file from the live site first, so history
    survives between runs without a database."""
    try:
        with open(path) as f:
            h = json.load(f)
        if not isinstance(h.get("t"), list):
            raise ValueError("bad history")
    except (OSError, ValueError, json.JSONDecodeError, AttributeError):
        h = {"t": [], "spots": {}, "rivers": {}}
    t = h["t"]
    n_old = len(t)
    def series(group, key, name):
        s = h.setdefault(group, {}).setdefault(key, {}).setdefault(name, [])
        s.extend([None] * (n_old - len(s)))          # pad a spot or river that's new
        return s
    t.append(now.strftime("%Y-%m-%dT%H:%MZ"))
    for r in results:
        c = r["conditions"]
        for k in HIST_KEYS:
            v = c.get(k)
            series("spots", r["id"], k).append(None if not isinstance(v, (int, float)) else round(v, 1))
    for key, g in (river_data or {}).items():
        series("rivers", key, "stage").append(g.get("stage"))
    # pad anything not written this run, then trim to the window
    for group in ("spots", "rivers"):
        for d in h.get(group, {}).values():
            for s in d.values():
                s.extend([None] * (len(t) - len(s)))
    cutoff = (now - timedelta(days=HIST_DAYS)).strftime("%Y-%m-%dT%H:%MZ")
    keep = next((i for i, x in enumerate(t) if x >= cutoff), len(t))
    h["t"] = t[keep:]
    for group in ("spots", "rivers"):
        for d in h.get(group, {}).values():
            for k in d:
                d[k] = d[k][keep:]
    h["generated"] = now.isoformat()
    tmp = path + ".tmp"
    with open(tmp, "w") as f:
        json.dump(h, f, separators=(",", ":"))
    os.replace(tmp, path)
    return h

FC_CARRY_H = 6                   # a spot whose weather fetch failed keeps its last forecast for up to this long

def carry_forecasts(fc, now, path="forecast.json"):
    """When a spot's weather fetch fails (Open-Meteo sometimes refuses a few spots in a run), keep that
    spot's forecast from the last run if it's under FC_CARRY_H hours old, so its hour-by-hour view and
    best time don't go blank. The hours are timestamped from "start", so the page skips the past ones."""
    try:
        with open(path) as f:
            old = json.load(f).get("spots") or {}
    except (OSError, ValueError, AttributeError):
        return []
    kept = []
    for sid, ent in old.items():
        if sid in fc["spots"] or not isinstance(ent, dict) or sid not in {s["id"] for s in SPOTS}:
            continue
        try:
            age = now - datetime.fromisoformat(ent.get("carried_from") or ent["start"])
        except (KeyError, TypeError, ValueError):
            continue
        if timedelta(0) <= age <= timedelta(hours=FC_CARRY_H):
            ent.setdefault("carried_from", ent["start"])
            fc["spots"][sid] = ent
            kept.append(sid)
    if kept:
        log.warning("forecast: kept the last run's forecast for %s (weather fetch failed this run)", ", ".join(sorted(kept)))
    return kept

SPOT_BUDGET_S = 20 * 60          # stop starting new spots after this long (the workflow step allows 35 minutes)

def latest_json(out):
    """latest.json's text: indented, but each hourly tide curve's values on one line (72 numbers a station would
    otherwise take a line each)."""
    curves, flat = out.get("tidecurves"), {}
    if isinstance(curves, dict):
        out = {**out, "tidecurves": {k: dict(c) for k, c in curves.items()}}
        for i, c in enumerate(out["tidecurves"].values()):
            if isinstance(c.get("v"), list):
                flat[f"@@tidecurve{i}@@"] = json.dumps(c["v"], separators=(",", ":"))
                c["v"] = f"@@tidecurve{i}@@"
    text = json.dumps(out, indent=2)
    for k, v in flat.items():
        text = text.replace(f'"{k}"', v, 1)
    return text

def run_once():
    now, cache, results = datetime.now(UTC), {}, []
    disk = load_station_cache()
    hydrate_station_cache(cache, disk)
    failed = []
    def one(spot):
        if time.time() - t0 > SPOT_BUDGET_S:    # far over time: publish what's in rather than miss the deploy
            log.warning("spot %s skipped: the run is over its %d-minute budget", spot["id"], SPOT_BUDGET_S // 60)
            return None
        try:
            return collect(spot, now, cache)
        except Exception:                       # one bad spot must not stop the rest
            log.exception("spot %s failed", spot["id"])
            return None
    # Spots are fetched a few at a time. The shared cache may let two threads fetch the
    # same station once each; that only costs a duplicate request.
    t0 = time.time()
    try:
        cache["rivers"] = rivers(now)
    except Exception:
        log.exception("river gauges failed")
        cache["rivers"] = {}
    for key, fn in (("deadzone", lambda: deadzone(now)), ("diversions", lambda: diversions(now, cache)),
                    ("sargassum", lambda: sargassum(now)), ("photo", lambda: photo_passes(now, cache))):
        try:
            cache[key] = fn()
        except Exception:                       # extras must never stop the run
            log.exception("%s failed", key)
            cache[key] = None
    try:
        prefetch_alerts(SPOTS, cache)
    except Exception:                           # each spot then asks for its own alerts, as before
        log.exception("NWS alerts batch fetch failed")
    try:
        prefetch_open_meteo(SPOTS)
    except Exception:                           # each spot then asks for its own weather, as before
        log.exception("open-meteo batch fetch failed")
    with ThreadPoolExecutor(max_workers=max(1, WORKERS)) as ex:
        for spot, r in zip(SPOTS, ex.map(one, SPOTS)):
            if r is None:
                failed.append(spot["id"])
            else:
                results.append(r)
    log.info("collected %d spots in %.0f s", len(results), time.time() - t0)
    marine = {}
    for z in sorted({r.get("mzone") for r in results if r.get("mzone")}):
        try:
            fc = marine_forecast(z, cache)
            if fc:
                marine[z] = fc
        except Exception:
            log.exception("marine forecast %s failed", z)
    cache["marine"] = marine
    offshore_warnings(results, marine)
    try:
        cache["tropical"] = tropical(now) or previous_tropical(now)
    except Exception:
        log.exception("tropical storms failed")
        cache["tropical"] = previous_tropical(now)
    for name, fn in (("ocean lines", lambda: keep_last_lines(ocean_features(now), now)), ("rigs and reefs", lambda: static_layers(now, cache=cache))):
        try:
            res = fn()
            if name == "ocean lines" and res is not None and cache.get("sargassum"):
                res["sargassum"] = cache["sargassum"]
            if name == "ocean lines" and res is not None and (cache.get("photo") or {}).get("passes"):
                ph = cache["photo"]                 # published without the per-tile scores
                res["photo"] = {"checked": ph["checked"], "stack": ph["stack"],
                                "passes": [{k: p[k] for k in ("id", "who", "date", "clear", "cloud")} for p in ph["passes"]]}
            if name == "ocean lines" and res:
                with open(OCEAN + ".tmp", "w") as fh:
                    json.dump(res, fh, separators=(",", ":"))
                os.replace(OCEAN + ".tmp", OCEAN)
                log.info("ocean.json: %s", ", ".join(k for k in res if k != "generated") or "no layers")
        except Exception:                          # map extras must never break the run
            log.exception("%s failed", name)
    try:
        storm_passes(results, cache, now)
    except Exception:                          # a nice-to-have reading; never fail the run
        log.exception("storm passes failed")
    try:
        cache["tidestations"], cache["tidecurves"] = tide_stations(now, cache)
    except Exception:                          # depth right now falls back to each spot's highs and lows
        log.exception("tide stations failed")
        cache["tidestations"], cache["tidecurves"] = None, None
    save_station_cache(cache)
    fc = {"generated": now.isoformat(), "spots": {r["id"]: r["forecast"] for r in results if r.get("forecast")}}
    carry_forecasts(fc, now)
    for r in results:
        r.pop("forecast", None)
    nearest_launches(results)
    try:
        nearby_structure(results)
    except Exception:                          # a nice-to-have for the spot card; never fail the run
        log.exception("structure near spots failed")
    try:
        add_cold_days(results, now)
    except Exception:                          # a nice-to-have reading; never fail the run
        log.exception("cold days failed")
    try:
        add_sal_days(results, now)
    except Exception:                          # a nice-to-have reading; never fail the run
        log.exception("salinity days failed")
    save(results, now)
    with open("forecast.json.tmp", "w") as f:
        json.dump(fc, f, separators=(",", ":"))
    os.replace("forecast.json.tmp", "forecast.json")
    tmp = OUT + ".tmp"
    with open(tmp, "w") as f:
        f.write(latest_json({"generated": now.isoformat(), "rivers": cache.get("rivers") or {}, "marine": cache.get("marine") or {},
                   "tropical": cache.get("tropical"), "diversions": cache.get("diversions") or {},
                   "tidestations": cache.get("tidestations"), "tidecurves": cache.get("tidecurves"),
                   "spots": results}))
    os.replace(tmp, OUT)
    # Lightweight health summary for the UI and operators
    status = {
        "generated": now.isoformat(),
        "spots_ok": len(results),
        "spots_failed": failed,
        "avg_completeness": round(sum(r["quality"]["completeness"] for r in results) / max(len(results), 1), 2),
        "spots": {
            r["id"]: {
                "name": r["name"],
                "completeness": r["quality"]["completeness"],
                "missing": r["quality"]["missing"],
                "sources": {k: (v.get("source") if isinstance(v, dict) else v)
                            for k, v in r["quality"].get("sources", {}).items()},
            }
            for r in results
        },
    }
    try:
        update_history(results, cache.get("rivers"), now)
    except Exception:                          # history is a nice-to-have; never fail the run
        log.exception("history update failed")
    with open(STATUS_OUT + ".tmp", "w") as f:
        json.dump(status, f, indent=2)
    os.replace(STATUS_OUT + ".tmp", STATUS_OUT)
    for r in results:
        q = r["quality"]
        log.info("%-8s completeness %.0f%% missing=%s", r["id"], q["completeness"] * 100, q["missing"] or "-")
    if failed:
        log.warning("failed spots: %s", ", ".join(failed))

def discover():
    for spot in SPOTS:
        print(f"\n== {spot['name']}")
        for kind, sid in spot["water"]:
            if kind == "coops":
                j = get_json(MDAPI % sid)
                names = [p["name"] for p in (j or {}).get("products", [])] or ["(lookup failed)"]
                print(f"  CO-OPS {sid}: {', '.join(names)}")
            else:
                feats = wd_items("time-series-metadata", dict(monitoring_location_id=f"USGS-{sid}",
                                                              skipGeometry="true", limit=200))
                names = sorted({f"{(f.get('properties') or {}).get('parameter_code')} "
                                f"{(f.get('properties') or {}).get('parameter_description') or (f.get('properties') or {}).get('parameter') or ''}".strip()
                                for f in feats or []}) or ["(lookup failed)"]
                print(f"  USGS {sid}: {'; '.join(names)}")

def check_usgs(site="07381515"):
    """Quick test of the new USGS API: prints what one gauge returned and whether the legacy
    fallback was needed. Run it after setting USGS_API_KEY."""
    print(f"API key: {'set' if USGS_KEY else 'NOT set (requests are rate limited)'}")
    new = usgs_source_new(site)
    print(f"New API, USGS-{site}: {sorted(new) if new else 'nothing returned'}")
    if new:
        for k, (v, t, _) in sorted(new.items()):
            print(f"  {k:10s} {v:8.2f}  at {t.isoformat()}")
    else:
        old = usgs_source_legacy(site)
        print(f"Legacy service: {sorted(old) if old else 'nothing returned'}")
    near = near_sites({"id": "check", "lat": 29.95, "lon": -91.15, "water": []}, {}, "00095")
    print(f"Conductance gauges near Lake Verret: {near or 'none found'}")

def tile_ok(url):
    """(ok, detail) for one map tile: ok means a real, non-blank image came back."""
    try:
        with urlopen(Request(url, headers={"User-Agent": f"{APP} ({CONTACT})"}), timeout=25) as r:
            body = r.read()
    except (URLError, TimeoutError, OSError) as e:
        return False, str(e)
    img = body[:4] == b"\x89PNG" or body[:3] == b"\xff\xd8\xff"
    return img and len(body) > 1500, f"{len(body)} bytes, {'image' if img else 'not an image'}"   # tiny PNGs are blank

GIBS = "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/%s/default/%s/GoogleMapsCompatible_Level7/6/26/15.png"

def gibs_newest(layer, days=12):
    """Newest day (within `days`) a NASA GIBS layer has imagery over Louisiana, or None."""
    for i in range(days):
        day = (datetime.now(UTC) - timedelta(days=i)).strftime("%Y-%m-%d")
        if tile_ok(GIBS % (layer, day))[0]:
            return day
    return None

def map_checks():
    R = 20037508.342789244; w = 2 * R / 2 ** 7; x0 = -R + 32 * w; y1 = R - 53 * w
    out = []
    ok, d = tile_ok("https://gis.charttools.noaa.gov/arcgis/rest/services/MarineChart_Services/NOAACharts/MapServer/tile/7/212/127")
    out.append(("Map: NOAA nautical chart", ok, d))
    ok, d = tile_ok("https://gis.ngdc.noaa.gov/arcgis/rest/services/DEM_mosaics/DEM_global_mosaic/ImageServer/exportImage"
                    f"?bbox={x0},{y1 - w},{x0 + w},{y1}&bboxSR=3857&imageSR=3857&size=256,256&format=jpgpng&f=image")
    out.append(("Map: NOAA NCEI depth shading", ok, d))
    day = gibs_newest("GHRSST_L4_MUR_Sea_Surface_Temperature")
    out.append(("Map: sea temperature (NASA MUR)", bool(day), f"newest {day}" if day else "no image in 12 days"))
    chl = [(l, gibs_newest(l)) for l in ("VIIRS_NOAA21_Chlorophyll_a", "VIIRS_NOAA20_Chlorophyll_a", "OCI_PACE_Chlorophyll_a")]
    best = max((d for _, d in chl if d), default=None)
    out.append(("Map: water color (NASA chlorophyll)", bool(best),
                ", ".join(f"{l.split('_')[1]} {d or 'none'}" for l, d in chl)))
    m, src = depth_m(28.6375, -89.5568)
    out.append(("Depth lookup", m is not None, f"{src}: {round(-m * 3.28084)} ft at Midnight Lump" if m is not None else "no source answered"))
    return out

def check_map():
    """Tests the chart, depth and satellite map sources from this computer."""
    for name, ok, d in map_checks():
        print(f"  {'OK  ' if ok else 'FAIL'} {name}: {d}")

def health(out_md="health.md"):
    """Checks every data source the site depends on. Writes a Markdown report and returns
    the number of failures (critical sources: CO-OPS, Open-Meteo, NWS alerts)."""
    now, res = datetime.now(UTC), []
    def add(name, ok, detail, critical=False):
        res.append((name, bool(ok), detail, critical))
    def check(name, fn, critical=False):
        """fn returns (ok, detail); a crash in one check is a failed check, not a failed report."""
        try:
            ok, detail = fn()
        except Exception as e:                       # noqa: BLE001 - report it and carry on
            ok, detail = False, f"error: {type(e).__name__}: {e}"[:160]
        add(name, ok, detail, critical)
    def coops():
        d = coops_latest("8761724", "water_temperature")
        return d, f"water temp {d.get('v')} F at {d.get('t')} UTC" if d else "no data"
    def wx():
        w = weather(29.27, -89.95)
        return w and w.get("series"), "forecast OK" if w else "no data"
    def nws():
        al = get_json("https://api.weather.gov/alerts/active", dict(point="29.27,-89.95"), tries=2)
        return al is not None, f"{len((al or {}).get('features', []))} active" if al is not None else "no answer"
    def usgs():
        u = usgs_source_new("07381515")
        return u, ", ".join(sorted(u)) if u else f"nothing returned{'' if USGS_KEY else ' (no USGS_API_KEY set)'}"
    def river():
        g = river_gauge("NORL1", now)
        return g, f"Mississippi at New Orleans {g['stage']} ft" if g else "no data"
    def kd490():
        kd = sat_kd490(29.27, -89.95, {}, now)
        return kd, f"{kd[2]}, {kd[1]:%Y-%m-%d}" if kd else "no dataset answered"
    def buoy():   # 42001, south of Southwest Pass. 42040 no longer reports weather (NDBC lists it met="n").
        b = buoy_obs("42001") or {}
        return b, ", ".join(sorted(b)) or "no data"
    def layer(urls, bbox):
        def fn():
            for u in urls:
                feats = arcgis_geojson(u, bbox=bbox, max_pages=1, page=50)
                if feats:
                    return True, f"{len(feats)} from {urlparse(u).netloc}"
            return False, "no source answered"
        return fn
    def nhc():
        pts = arcgis_geojson(f"{NHC_MS}/{NHC_SLOTS[0][0]}", max_pages=1, page=50)
        return pts is not None, (f"{len(pts)} forecast points for storm 1" if pts else "answered, no active storm in slot 1") if pts is not None else "no answer"
    def marine():
        mf = marine_forecast("GMZ550", {})
        return mf, (mf["periods"][0]["name"] + ": " + mf["periods"][0]["text"][:60]) if mf and mf["periods"] else "no answer"
    check("NOAA tides and currents (Grand Isle)", coops, True)
    check("Open-Meteo weather", wx, True)
    check("NWS alerts", nws, True)
    check("USGS Water Data API (new)", usgs)
    check("NWS river gauges", river)
    check("Satellite water clarity (Kd490)", kd490)
    def kd490_cmems():
        kd = sat_kd490_cmems(28.5, -90.6, {}, now)
        return kd, f"{kd[0]:.3f}/m, {kd[1]:%Y-%m-%d}" if kd else "store did not answer"
    check("Copernicus water clarity (offshore)", kd490_cmems)
    def mur():
        ss = sat_sst(28.5, -90.6, {})
        return ss, f"{ss['sst_f']:.1f} F, break {ss['break']:.2f} F/mi, {ss['time'][:10]} ({ss.get('src')})" if ss else "no server answered"
    def chl():
        c = sat_chlorophyll(29.27, -89.95, {})
        return c, f"{c[0]} mg/m3, {str(c[1])[:10]} ({c[2]})" if c else "no server answered"
    check("Satellite sea temperature and breaks", mur)
    def ssh():
        h = sat_ssh_edge(28.0, -89.0, {})
        return h, f"edge {h['edge']} cm/mi, {h['time'][:10]}" if h else "no server answered"
    check("Satellite sea height (Loop Current and eddy edges)", ssh)
    check("Satellite water color (chlorophyll)", chl)
    def chl_cm():
        c = chl_cmems(now)
        v = c and chl_near(c, 28.5, -90.6)
        return c, f"{v[0]} mg/m3, {c['newest']:%Y-%m-%d}" if v else "store did not answer"
    check("Copernicus water color (backup, offshore)", chl_cm)
    check("NDBC buoy 42001", buoy)
    def rigs():
        pts = boem_platforms((-94.5, 26.4, -87.5, 30.6))
        if pts:
            return True, f"{len(pts)} standing platforms from BOEM download files"
        return layer(RIG_SOURCES, (-90.5, 28.5, -90.0, 29.0))()
    check("Offshore platforms", rigs)
    check("Artificial reefs", layer([u for u, _, _ in REEF_SOURCES], (-90.5, 28.5, -89.5, 29.2)))
    check("Oyster reefs (LDWF via CPRA)", layer([f"{OYSTER_MS}/{OYSTER_REEFS}"], (-89.9, 29.5, -89.3, 30.0)))
    check("NHC tropical storms", nhc)
    check("NWS marine forecast text", marine)
    def cur():
        st = current_stations({})
        return bool(st), f"{len(st)} current stations on the Louisiana coast" if st else "no answer"
    def div():
        d = diversions(now)
        known = [f"{v['name'].split()[0]} {v['status'].lower()}" for v in d.values() if v["status"] != "Unknown"]
        return bool(known), ", ".join(known) or "no diversion flow readings"
    def radar():
        x = get_text(RADAR_WMS, dict(service="WMS", version="1.3.0", request="GetCapabilities")) or ""
        m = re.search(r'name="time"[^>]*>([^<]+)<', x)
        t = parse_iso(m.group(1).split(",")[-1].strip()) if m else None
        if t is None:
            return False, "no picture times" if x else "no answer"
        age = round((datetime.now(UTC) - t).total_seconds() / 60)
        return age <= 60, f"newest picture {max(0, age)} min old"
    check("NOAA tidal current predictions", cur)
    check("Freshwater diversions (USGS flow)", div)
    check("NWS radar map", radar)
    def deadzone_map():
        """The summer dead-zone survey (bottom oxygen). Only fails from August to October, when this year's
        LSU-LUMCON map has been posted but not traced yet (scripts/lumcon_trace.py), so rig fish lose the factor."""
        noaa = get_json(HYPOXIA_SERVICES[0], dict(f="json"), tries=1)
        ny = max([_layer_year(L.get("name")) or 0 for L in (noaa or {}).get("layers") or []] or [0])
        lum = _lumcon(); ly = (lum or {}).get("year") or 0
        have = max(ny, ly)
        where = f"NOAA layer {ny}" if ny >= ly and ny else f"traced LSU-LUMCON {ly} map" if ly else "no survey"
        if not 8 <= now.month <= 10 or have >= now.year:
            return True, f"{where}" + ("" if have >= now.year else " (next cruise late July)")
        posted = lumcon_posted(now.year)
        if posted:
            return False, (f"LSU-LUMCON posted the {now.year} map ({LUMCON_PAGE.format(year=now.year)}): "
                           f"trace it with scripts/lumcon_trace.py; using {where} until then")
        return True, f"waiting for the {now.year} cruise map; using {where}"
    check("Summer dead-zone map", deadzone_map)
    try:
        checks = map_checks()
    except Exception as e:                           # noqa: BLE001
        checks = [("Map layers", False, f"error: {e}"[:160])]
    for name, ok, detail in checks:
        add(name, ok, detail)
    fails = [r for r in res if not r[1]]
    lines = [f"Checked {now:%Y-%m-%d %H:%M} UTC. {len(res) - len(fails)} of {len(res)} sources OK.", "",
             "| Source | Status | Detail |", "|---|---|---|"]
    lines += [f"| {n} | {'OK' if ok else ('**FAIL** (critical)' if c else '**FAIL**')} | {str(dt).replace('|', '/')} |"
              for n, ok, dt, c in res]
    with open(out_md, "w") as f:
        f.write("\n".join(lines) + "\n")
    print("\n".join(lines))
    return len(fails)

DEAD_CHECK = {"chl": "satellite water color", "kd490": "satellite water clarity", "sbreak": "satellite temperature breaks",
              "ssat": "satellite sea temperature", "vis": "water visibility", "sal": "salinity",
              "temp": "water temperature", "wind": "wind", "tide": "tide"}

def dead_sources(spots, min_spots=3):
    """Readings that are missing at every spot that should have them (a source that is down or blocked)."""
    dead = []
    for k, name in DEAD_CHECK.items():
        # chl and kd490 are fetched for every spot but always listed as optional (not_applicable)
        want = spots if k in ("chl", "kd490") else [s for s in spots if k not in ((s.get("quality") or {}).get("not_applicable") or [])]
        if len(want) >= min_spots and all((s.get("conditions") or {}).get(k) is None for s in want):
            dead.append(f"{name} ({k}) is missing at all {len(want)} spots that use it")
    return dead

# Readings outside these are broken sensors or unit mix-ups, not weather
SANE = {"temp": (30, 105), "sal": (0, 45), "wind": (0, 120), "wave": (0, 60)}

def validate(path=OUT, min_spots=None, min_completeness=0.45, max_age_h=3, strict=False):
    """Sanity-check a freshly written latest.json before it is deployed. Returns problems.
    A reading missing at every spot is only a warning when deploying (the scores still work without
    it), but a problem with strict=True, which the daily health check uses so it opens an issue.
    Next to a fresh latest.json it also checks forecast.json, and that history.json didn't shrink
    (history.json.prev is the live copy the workflow downloaded first): a failed download must never
    replace two weeks of history with an empty one."""
    if min_spots is None:
        min_spots = max(15, int(0.8 * len(SPOTS)))
    problems = []
    try:
        with open(path) as f:
            d = json.load(f)
    except (OSError, json.JSONDecodeError) as e:
        return [f"can't read {path}: {e}"]
    spots = d.get("spots") or []
    if len(spots) < min_spots:
        problems.append(f"only {len(spots)} spots (expected at least {min_spots})")
    if spots:
        avg = sum((s.get("quality") or {}).get("completeness", 0) for s in spots) / len(spots)
        if avg < min_completeness:
            problems.append(f"average completeness {avg:.0%} is below {min_completeness:.0%}")
    for dead in dead_sources(spots):
        if strict:
            problems.append(dead)
        else:
            print("WARNING:", dead)
    odd = [f"{s.get('id')} {k}={(s.get('conditions') or {}).get(k)}" for s in spots for k, (lo, hi) in SANE.items()
           if isinstance((s.get("conditions") or {}).get(k), (int, float)) and not lo <= s["conditions"][k] <= hi]
    if len(odd) > 5:
        problems.append(f"{len(odd)} readings out of range, e.g. {', '.join(odd[:4])}")
    elif odd:
        print("WARNING: readings out of range:", ", ".join(odd))
    here = os.path.dirname(os.path.abspath(path))
    fc_path, hist_path = os.path.join(here, "forecast.json"), os.path.join(here, HISTORY)
    if not strict and os.path.exists(fc_path) and spots:
        try:
            with open(fc_path) as f:
                fcs = json.load(f).get("spots") or {}
            n_fc = len(fcs)
            if n_fc < 0.8 * len(spots):
                problems.append(f"forecast.json covers only {n_fc} of {len(spots)} spots")
            # Each spot's hourly series must line up: the page reads hour i of every series together
            ragged = []
            for sid, f in fcs.items():
                lens = {k: len(v) for k, v in (f.items() if isinstance(f, dict) else []) if isinstance(v, list) and v}
                if len(set(lens.values())) > 1:
                    n = max(set(lens.values()), key=list(lens.values()).count)       # the usual length
                    ragged.append(f"{sid} ({', '.join(k for k, m in lens.items() if m != n)})")
            if ragged:
                problems.append(f"forecast.json has series of different lengths at {len(ragged)} spot(s), e.g. {', '.join(ragged[:3])}")
        except (OSError, ValueError, AttributeError) as e:
            problems.append(f"can't read forecast.json: {e}")
    if not strict and os.path.exists(hist_path + ".prev"):
        try:
            with open(hist_path) as f:
                new_n = len(json.load(f).get("t") or [])
            with open(hist_path + ".prev") as f:
                old_n = len(json.load(f).get("t") or [])
            if old_n >= 24 and new_n < old_n / 2:
                problems.append(f"history.json shrank from {old_n} to {new_n} points")
        except (OSError, ValueError) as e:
            problems.append(f"can't compare history.json with the live copy: {e}")
    try:
        age = (datetime.now(UTC) - parse_iso(d["generated"])).total_seconds() / 3600
        if age > max_age_h:
            problems.append(f"generated {age:.1f} h ago")
    except (KeyError, TypeError, ValueError):
        problems.append("no valid 'generated' time")
    return problems


def main():
    """The command line: python ingest.py once|loop|discover|check-usgs|check-map|health|validate|validate-file."""
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    cmd = sys.argv[1] if len(sys.argv) > 1 else "once"
    if cmd == "discover":
        discover()
    elif cmd == "check-map":
        check_map()
    elif cmd == "health":
        sys.exit(1 if health() else 0)
    elif cmd in ("validate", "validate-file"):
        probs = validate(sys.argv[2], strict=True) if cmd == "validate-file" and len(sys.argv) > 2 else validate()
        for pr in probs:
            print("PROBLEM:", pr)
        print("latest.json looks good" if not probs else "latest.json failed validation")
        sys.exit(1 if probs else 0)
    elif cmd == "check-usgs":
        check_usgs(*sys.argv[2:3])
    elif cmd == "loop":
        mins = int(sys.argv[2]) if len(sys.argv) > 2 else 30
        while True:
            run_once()
            time.sleep(mins * 60)
    else:
        run_once()
