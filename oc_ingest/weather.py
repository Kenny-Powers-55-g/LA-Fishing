"""Open-Meteo weather and marine models, and the NWS gridded wind and wave forecast.

Part of the ingestion worker; see ingest.py for usage."""
import re, threading
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from .config import log, UTC
from .net import get_json
from .gauges import nearest


# ---------------------------------------------------------------- weather
# ---------------------------------------------------------------- Open-Meteo, a few requests for all spots
# Open-Meteo answers many locations in one request (a list, in the order asked). Asking for every spot's weather
# and marine model in a handful of requests instead of one each means a few connections instead of over a hundred:
# far fewer chances for the TLS handshake timeouts GitHub's runners keep hitting there (on 28 Nov one run lost every
# spot's forecast that way and the update was held back), and a shorter run. weather() and marine() use the
# prefetched answer for their spot when there is one, and otherwise ask for their own spot as before.
OM_FORECAST = "https://api.open-meteo.com/v1/forecast"
OM_MARINE = "https://marine-api.open-meteo.com/v1/marine"
WX_PARAMS = dict(current="wind_speed_10m,wind_direction_10m,cloud_cover,surface_pressure,temperature_2m",
                 hourly="surface_pressure,pressure_msl,temperature_2m,precipitation,wind_speed_10m,wind_direction_10m,wind_gusts_10m,cloud_cover,visibility",
                 past_hours=240, forecast_hours=169,
                 wind_speed_unit="mph", temperature_unit="fahrenheit", precipitation_unit="inch", timezone="GMT")
MAR_PARAMS = dict(past_days=2, forecast_days=8, timezone="GMT",
                  hourly="wave_height,wave_period,sea_surface_temperature,ocean_current_velocity")
OM_BATCH = 20                        # locations per request (about 0.5 MB of weather each)
_OM_PRE, _OM_LOCK = {}, threading.Lock()

def _om_key(kind, lat, lon):
    return (kind, round(float(lat), 4), round(float(lon), 4))

def _om_prefetched(kind, lat, lon):
    with _OM_LOCK:
        return _OM_PRE.get(_om_key(kind, lat, lon))

def prefetch_open_meteo(spots):
    """Weather for every spot, and the marine model for spots that use it, in batches of OM_BATCH."""
    jobs = (("wx", OM_FORECAST, WX_PARAMS, [(s["lat"], s["lon"]) for s in spots]),
            ("mar", OM_MARINE, MAR_PARAMS, [(s["lat"], s["lon"]) for s in spots if s.get("marine")]))
    for kind, url, params, pts in jobs:
        pts = list(dict.fromkeys(pts))
        got, asks = 0, 0
        # Spread evenly (101 spots: six requests of 17, not five of 20 and one of 1)
        size = -(-len(pts) // max(1, -(-len(pts) // OM_BATCH))) if pts else OM_BATCH
        for i in range(0, len(pts), size):
            chunk = pts[i:i + size]
            asks += 1
            j = get_json(url, dict(latitude=",".join(str(p[0]) for p in chunk),
                                   longitude=",".join(str(p[1]) for p in chunk), **params), timeout=60)
            rows = j if isinstance(j, list) else [j] if isinstance(j, dict) and len(chunk) == 1 else None
            if not rows or len(rows) != len(chunk):
                continue                          # those spots ask on their own later
            with _OM_LOCK:
                for p, row in zip(chunk, rows):
                    if isinstance(row, dict) and isinstance(row.get("hourly"), dict):
                        _OM_PRE[_om_key(kind, *p)] = row
                        got += 1
        log.info("open-meteo %s: %d of %d spots in %d request(s)", kind, got, len(pts), asks)

LA_TZ = ZoneInfo("America/Chicago")

def day_summary(times, H, min_hours=20):
    """Daily mean wind (mph), mean sea-level pressure (hPa), highest hourly wind (mph) and lowest hourly air
    temperature (F) by Louisiana date, from the hourly series (ten days back through the forecast):
    [[date, wind, pressure, max wind, min air], ...], None where a day has fewer than min_hours readings. Speckled
    trout's score compares a day's wind with the week before it and its pressure with the day before; redfish's tested
    settings use the highest wind two days before; cold-snap mode (trout and redfish) starts on a day whose low is
    28 F or colder. These are the same daily values as the Open-Meteo archive (ERA5) history the settings were tested
    on (research/SOURCES.md)."""
    W, P, T, acc = H.get("wind_speed_10m") or [], H.get("pressure_msl") or [], H.get("temperature_2m") or [], {}
    for i, ts in enumerate(times):
        a = acc.setdefault(ts.astimezone(LA_TZ).date().isoformat(), [0, 0.0, 0, 0.0, None, 0, None])
        w, p, t = (W[i] if i < len(W) else None), (P[i] if i < len(P) else None), (T[i] if i < len(T) else None)
        if w is not None: a[0] += 1; a[1] += w; a[4] = w if a[4] is None else max(a[4], w)
        if p is not None: a[2] += 1; a[3] += p
        if t is not None: a[5] += 1; a[6] = t if a[6] is None else min(a[6], t)
    return [[d, round(a[1] / a[0], 1) if a[0] >= min_hours else None, round(a[3] / a[2], 1) if a[2] >= min_hours else None,
             round(a[4], 1) if a[0] >= min_hours else None, round(a[6], 1) if a[5] >= min_hours else None]
            for d, a in sorted(acc.items())]

def weather(lat, lon):
    j = _om_prefetched("wx", lat, lon) or get_json(OM_FORECAST, dict(latitude=lat, longitude=lon, **WX_PARAMS))
    try:
        cur = j["current"]
        t = datetime.fromisoformat(cur["time"]).replace(tzinfo=UTC)
        H = j["hourly"]
        times = [datetime.fromisoformat(a).replace(tzinfo=UTC) for a in H["time"]]
        # Ten days back is only for the lake-temperature estimate; everything else uses the last 48 h
        air_hist = [(ts, v) for ts, v in zip(times, H["temperature_2m"]) if v is not None and ts <= t]
        days = day_summary(times, H)      # before the series below is cut to the last 48 h
        i0 = next((i for i, ts in enumerate(times) if ts >= t - timedelta(hours=48)), 0)
        times = times[i0:]
        H = {k: (v[i0:] if isinstance(v, list) else v) for k, v in H.items()}
        def series(key):
            return [(ts, v) for ts, v in zip(times, H[key]) if v is not None]
        ref = nearest(series("surface_pressure"), t - timedelta(hours=3), timedelta(minutes=90))
        delta = None if ref is None else cur["surface_pressure"] - ref
        trend = None if delta is None else ("Falling" if delta <= -1.0 else "Rising" if delta >= 1.0 else "Steady")
        ref_air = nearest(series("temperature_2m"), t - timedelta(hours=24), timedelta(minutes=90))
        air_d24 = None if ref_air is None else cur["temperature_2m"] - ref_air
        rain = [v for ts, v in series("precipitation") if t - timedelta(hours=48) < ts <= t]
        rain48 = sum(rain) if len(rain) >= 40 else None      # need most of the window
        wdir = cur.get("wind_direction_10m")
        return {"time": t, "wind_mph": cur["wind_speed_10m"], "wind_dir": wdir, "cloud": cur["cloud_cover"],
                "pres": trend, "pres_delta_hpa": delta, "air_d24": air_d24, "rain48": rain48, "air_hist": air_hist, "days": days,
                "series": {"t": times, "pres": H["surface_pressure"], "air": H["temperature_2m"], "rain": H["precipitation"],
                           "wind": H["wind_speed_10m"], "cloud": H["cloud_cover"],
                           "wdir": H.get("wind_direction_10m") or [None] * len(times),
                           "gust": H.get("wind_gusts_10m") or [None] * len(times),
                           # visibility in miles (Open-Meteo gives metres): fog for the boat verdict
                           "vis": [None if v is None else v / 1609.34 for v in (H.get("visibility") or [None] * len(times))]}}
    except (TypeError, KeyError, ValueError):
        return None

# ---------------------------------------------------------------- NWS gridded wind and wave forecast
# The National Weather Service's gridded forecast (the numbers behind its point and marine forecasts).
# Unlike the Open-Meteo marine model, which snaps a bay to the nearest Gulf grid cell, it forecasts
# waves for protected waters: bays, sounds and Lake Pontchartrain. Inland lakes get wind only, and
# points beyond the coastal waters (about 60 nautical miles out) have no grid cell at all.
NWS_API = "https://api.weather.gov"
_ISO_DUR = re.compile(r"P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?$")
_SPEED_TO_MPH = {"km_h-1": 0.621371, "m_s-1": 2.23694, "kt": 1.15078, "mi_h-1": 1.0}
_LEN_TO_FT = {"m": 3.28084, "ft": 1.0, "cm": 0.0328084}

def iso_span(s):
    """'2026-11-19T09:00:00+00:00/PT3H' -> (start as UTC datetime, whole hours). None if unreadable."""
    try:
        a, _, d = (s or "").partition("/")
        t = datetime.fromisoformat(a.replace("Z", "+00:00")).astimezone(UTC)
        m = _ISO_DUR.match(d)
        if not m or not any(m.groups()):
            return None
        hrs = int(m.group(1) or 0) * 24 + int(m.group(2) or 0) + (1 if int(m.group(3) or 0) >= 30 else 0)
        return t, max(1, hrs)
    except (AttributeError, TypeError, ValueError):
        return None

def grid_hourly(prop, start, factors=None, hours=168, nd=0):
    """Spread one NWS grid property (a list of time spans with values) over hourly slots from `start`.
    `factors` maps the property's unit to a multiplier; an unknown unit gives no values."""
    out = [None] * hours
    if not isinstance(prop, dict):
        return out
    k = 1.0
    if factors is not None:
        k = factors.get(str(prop.get("uom") or "").split(":")[-1])
        if k is None:
            return out
    for v in prop.get("values") or []:
        sp, x = iso_span(v.get("validTime")), v.get("value")
        if sp is None or not isinstance(x, (int, float)):
            continue
        t, n = sp
        i0 = int(round((t - start).total_seconds() / 3600))
        val = round(x * k, nd) if nd else round(x * k)
        for i in range(max(0, i0), min(hours, i0 + n)):
            out[i] = val
    return out

def nws_grid_cell(spot, cache):
    """NWS forecast office and grid cell for a spot, looked up once and cached. None if there is none."""
    key = ("ngrid", spot["id"])
    if key in cache:
        v = cache[key]
        return tuple(v) if v else None
    j = get_json(f"{NWS_API}/points/{spot['lat']:.4f},{spot['lon']:.4f}", tries=2,
                 headers={"Accept": "application/geo+json"})
    if j is None:
        return None                                   # service down: try again next run
    p = j.get("properties") or {}
    cell = (p.get("gridId"), p.get("gridX"), p.get("gridY"))
    if not cell[0] or cell[1] is None or cell[2] is None:
        cache[key] = []                               # beyond the NWS grid (far offshore): don't ask again
        return None
    cache[key] = list(cell)
    return cell

def nws_grid(spot, cache, start, hours=168):
    """Hourly NWS wind (mph), gusts (mph), direction (degrees from), waves (ft) and wave period (s)
    for a spot from `start`. Spots in the same grid cell share one request. None if unavailable."""
    cell = nws_grid_cell(spot, cache)
    if not cell:
        return None
    gkey = ("ngridfc",) + tuple(cell)
    if gkey not in cache:
        cache[gkey] = get_json(f"{NWS_API}/gridpoints/{cell[0]}/{cell[1]},{cell[2]}", tries=2, timeout=25,
                               headers={"Accept": "application/geo+json"})
    g = cache[gkey]
    P = g.get("properties") if isinstance(g, dict) else None
    if not P:
        return None
    out = {"src": "nws", "office": cell[0],
           "wind": grid_hourly(P.get("windSpeed"), start, _SPEED_TO_MPH, hours),
           "gust": grid_hourly(P.get("windGust"), start, _SPEED_TO_MPH, hours),
           "dir": grid_hourly(P.get("windDirection"), start, None, hours),
           "wave": grid_hourly(P.get("waveHeight"), start, _LEN_TO_FT, hours, nd=1),
           "per": grid_hourly(P.get("wavePeriod"), start, None, hours)}
    if all(v is None for v in out["wind"]):
        return None
    for k in ("wave", "per", "gust"):                 # inland lakes have no waves: leave the arrays out
        if all(v is None for v in out[k]):
            del out[k]
    return out
