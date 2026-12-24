"""The 7-day outlook: tides, river stage, surf and the forecast rows.

Part of the ingestion worker; see ingest.py for usage."""
import json, os
from datetime import timedelta

from .config import APP
from .net import fnum, get_json, parse_gmt
from .gauges import COOPS, tide_keep, tide_kept
from .satellite import clarity_hold, clarity_label
from .coastal import current_at


# ---------------------------------------------------------------- 7-day outlook
TIDES_BACK_H = 18          # latest.json keeps highs and lows from this long ago: a daily tide's are 14-17 h apart

def tide_pts(station, now, cache=None):
    """Predicted highs and lows from yesterday to 9 days ahead: [(time, ft, "H" or "L")]. Predictions don't change,
    so with the run's cache they're fetched once a UTC day per station and kept in the station cache
    ("tidepred"), not every hour."""
    day = now.date().isoformat()
    kept = tide_kept(cache, "hilo", station) if cache is not None else None
    if kept and kept.get("day") == day:
        try:
            return [(parse_gmt(t), v, k) for t, v, k in kept["pts"]]
        except (TypeError, ValueError, KeyError):
            pass
    j = get_json(COOPS, dict(station=station, product="predictions", datum="MLLW", interval="hilo",
                             begin_date=(now - timedelta(days=1)).strftime("%Y%m%d"),
                             end_date=(now + timedelta(days=9)).strftime("%Y%m%d"),
                             units="english", time_zone="gmt", format="json", application=APP))
    raw = [(p.get("t"), fnum(p.get("v")), p.get("type")) for p in (j or {}).get("predictions", [])]
    raw = [p for p in raw if p[1] is not None and p[0] and p[2]]
    pts = [(parse_gmt(t), v, k) for t, v, k in raw]
    if pts and cache is not None:
        tide_keep(cache, "hilo", station, {"day": day, "pts": [list(p) for p in raw]})
    elif not pts and kept:                         # CO-OPS didn't answer: yesterday's list still covers today
        try:
            pts = [(parse_gmt(t), v, k) for t, v, k in kept["pts"]]
        except (TypeError, ValueError, KeyError):
            pts = []
    return pts

# Hourly predictions for "depth right now": between a high and a low the tide isn't a cosine everywhere (Atchafalaya
# Bay and Calcasieu stand for hours the highs and lows don't show: up to 1 ft off), so the page draws it from these.
HOUR = timedelta(hours=1)
CURVE_BACK, CURVE_AHEAD = 18, 54                # latest.json: the 72 hours from 18 h before now (to 53 h after)
FETCH_BACK, FETCH_AHEAD = 18, 72                # asked once a UTC day: 18 h before the day starts to 72 h after
CURVE_MIN_AHEAD = 24                            # a kept curve that no longer reaches 24 h ahead isn't used
HOURLY_TRIES = 3                                # a bad or missing answer is asked again on later runs, 3 times a day

def tide_hourly(station, now, cache=None):
    """Predicted tide each hour (ft above MLLW) for the 72 hours from 18 h before now: {"t0": ISO hour, "v":
    [hundredths of a ft]}, or None. Fewer late in the UTC day, or from yesterday's curve, but always to 24 h ahead. Asked once a UTC day per station (from 18 h
    before the day starts to 72 h after it starts, so yesterday's curve still reaches 24 h past any hour of today)
    and kept in the station cache ("hourly"). A bad, short or missing answer isn't kept for the day: the last good
    curve stays and the station is asked again on later runs, up to 3 tries a day ("tries"). Subordinate stations
    have no hourly predictions (CO-OPS answers with an error) and aren't asked (tide_stations)."""
    day = now.date().isoformat()
    kept = tide_kept(cache, "hourly", station) if cache is not None else None
    kept = kept if isinstance(kept, dict) else None
    tries = kept.get("tries", 0) if kept and kept.get("day") == day else 0
    if not (kept and kept.get("day") == day and ("tries" not in kept or tries >= HOURLY_TRIES)):
        d0 = now.replace(hour=0, minute=0, second=0, microsecond=0)
        b0 = d0 - FETCH_BACK * HOUR
        j = get_json(COOPS, dict(station=station, product="predictions", datum="MLLW", interval="h",
                                 begin_date=b0.strftime("%Y%m%d %H:%M"),
                                 end_date=(d0 + FETCH_AHEAD * HOUR).strftime("%Y%m%d %H:%M"),
                                 units="english", time_zone="gmt", format="json", application=APP))
        try:
            pts = [(parse_gmt(p["t"]), fnum(p["v"])) for p in (j or {}).get("predictions") or []]
        except (TypeError, KeyError, ValueError, AttributeError):
            pts = []
        if (len(pts) >= FETCH_BACK + FETCH_AHEAD and pts[0][0] <= b0 and all(v is not None for _, v in pts)
                and all(b[0] - a[0] == HOUR for a, b in zip(pts, pts[1:]))):
            kept = {"day": day, "t0": pts[0][0].strftime("%Y-%m-%d %H:%M"), "v": [round(v * 100) for _, v in pts]}
        else:                                           # no answer or a bad one: keep the last good curve, try later
            last = {k: kept[k] for k in ("t0", "v") if k in kept} if kept else {}
            kept = {"day": day, "tries": tries + 1, **last}
        if cache is not None:
            tide_keep(cache, "hourly", station, kept)
    if not kept or "t0" not in kept or not isinstance(kept.get("v"), list):
        return None
    try:
        t0 = parse_gmt(kept["t0"])
    except (TypeError, ValueError):
        return None
    start = now.replace(minute=0, second=0, microsecond=0) - CURVE_BACK * HOUR
    i = round((start - t0) / HOUR)
    v = kept["v"][max(0, i):max(0, i) + CURVE_BACK + CURVE_AHEAD]
    if i < 0 or len(v) < CURVE_BACK + CURVE_MIN_AHEAD + 1:
        return None
    return {"t0": (t0 + i * HOUR).isoformat(), "v": v}

STATIONS_FILE = os.path.join(os.path.dirname(__file__), "tide_stations.json")

def tide_stations(now, cache):
    """latest.json "tidestations" (the stations "depth right now" picks from: id, name, lat, lon, kind, basin and the
    datum correction c, from tide_stations.json, built by scripts/tide_datums.py) and "tidecurves" (hourly
    predictions for the harmonic ones, {station: {"t0", "v"}}). Stations are asked one after another, once a UTC day."""
    with open(STATIONS_FILE) as f:
        st = json.load(f)["stations"]
    out = [{k: s[k] for k in ("id", "name", "lat", "lon", "kind", "basin", "c")} for s in st]
    curves = {}
    for s in st:
        if s["kind"] == "harmonic":
            c = tide_hourly(s["id"], now, cache)
            if c:
                curves[s["id"]] = c
    return out, curves

def stage_at(pts, t):
    prev = [p for p in pts if p[0] <= t]
    nxt = [p for p in pts if p[0] > t]
    if not prev or not nxt:
        return None, None
    pv, nx = prev[-1], nxt[0]
    rng = abs(nx[1] - pv[1])
    # Slack only within half an hour of a turn. A weak (neap) tide still moves water, and its
    # small range already shows up in the tide swing, so it isn't called slack for hours.
    if min(t - pv[0], nx[0] - t) < timedelta(minutes=30):
        return "Slack", rng
    return ("Incoming" if nx[2] == "H" else "Outgoing"), rng

def build_forecast(cond, wx, pts, now, mar=None, bias=None, cev=None, sea=None):
    """Hourly conditions for the next 168 h. Wind, cloud, rain, pressure and tide are forecasts;
    water temp is a damped guess from forecast air temp; salinity and level are held at today's value."""
    S = wx["series"]
    idx = {t: i for i, t in enumerate(S["t"])}
    H = lambda n: timedelta(hours=n)
    def at(key, t):
        i = idx.get(t)
        return None if i is None else S[key][i]
    def a24(t):
        v = [x for x in (at("air", t - H(k)) for k in range(24)) if x is not None]
        return sum(v) / len(v) if len(v) >= 18 else None
    now_h = now.replace(minute=0, second=0, microsecond=0)
    base = a24(now_h)
    def wt(t):
        # Shallow water follows the air, but only so fast: at most about 2.5 F a day from today's reading
        # (and 12 F in all), so a strong front can't swing the forecast water temp further than water does.
        a = a24(t)
        if cond["temp"] is None or a is None or base is None:
            return None
        cap = min(12.0, 1.5 + 2.5 * max(0.0, (t - now_h).total_seconds() / 86400))
        return cond["temp"] + max(-cap, min(cap, 0.3 * (a - base)))
    start = now_h + H(1)
    o = {k: [] for k in ("temp", "wind", "gust", "wdir", "cloud", "pres", "tide", "trange", "front", "dtemp", "rain", "clar")}
    for n in range(168):
        t = start + H(n)
        p, p3 = at("pres", t), at("pres", t - H(3))
        d = None if p is None or p3 is None else p - p3
        o["pres"].append(None if d is None else "Falling" if d <= -1 else "Rising" if d >= 1 else "Steady")
        a, a1 = at("air", t), at("air", t - H(24))
        o["front"].append(None if a is None or a1 is None else round(a - a1))
        r = [x for x in (at("rain", t - H(k)) for k in range(48)) if x is not None]
        rain = round(sum(r), 2) if len(r) >= 40 else None
        o["rain"].append(rain)
        w, w1 = wt(t), wt(t - H(24))
        o["temp"].append(None if w is None else round(w))
        o["dtemp"].append(None if w is None or w1 is None else round(w - w1, 1))
        if mar:                                   # offshore: modeled sea temp, waves and current
            mt = lambda key, tt: (mar[key][mar["idx"][tt]] if tt in mar["idx"] else None)
            s_, s1_ = mt("sst", t), mt("sst", t - H(24))
            o["temp"][-1] = None if s_ is None else round(s_ + (bias or 0))
            o["dtemp"][-1] = None if s_ is None or s1_ is None else round(s_ - s1_, 1)
            for key, nm in (("wave", "wave"), ("cur", "cur")):
                v_ = mt(key, t)
                o.setdefault(nm, []).append(None if v_ is None else round(v_, 1))
        wind, cloud = at("wind", t), at("cloud", t)
        o["wind"].append(None if wind is None else round(wind))
        gu, wd = at("gust", t), at("wdir", t)
        o["gust"].append(None if gu is None else round(gu))
        o["wdir"].append(None if wd is None else round(wd))
        o["cloud"].append(None if cloud is None else round(cloud))
        # Fog: forecast visibility in miles, kept only under 3 miles (clear hours stay null to keep the file small)
        vis = at("vis", t) if "vis" in S else None
        o.setdefault("fog", []).append(None if vis is None or vis >= 3 else round(vis, 2))
        st, rg = stage_at(pts, t) if pts else (None, None)
        o["tide"].append(st)
        o["trange"].append(None if rg is None else round(rg, 1))
        # Muddy water doesn't clear the moment the wind drops: for a day the forecast keeps today's measured
        # clarity if it's worse, and for the second day one step better than today's, if that's still worse
        f_cl = clarity_label(None, wind, cond["sal"], rain)[0]
        o["clar"].append(clarity_hold(cond.get("clar"), f_cl, n))
        if cev:                                   # predicted tidal current (knots, either direction)
            cv = current_at(cev, t)
            o.setdefault("tcur", []).append(None if cv is None else round(abs(cv), 1))
    if not any(v is not None for v in o["fog"]):
        del o["fog"]                              # no fog in the week (or no visibility forecast)
    o["start"] = start.isoformat()
    if sea:                                       # NWS gridded wind and waves, same hourly slots
        o["sea"] = sea
    return o

def surf_waves(spot, fc, sea):
    """Surf spots: the NWS wave forecast in the same hourly slots as the rest of the forecast."""
    if fc and spot.get("surf") and sea and sea.get("wave") and "wave" not in fc:
        fc["wave"] = list(sea["wave"][:len(fc["temp"])])
    return fc
