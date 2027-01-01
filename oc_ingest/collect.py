"""Building one spot's reading from every source, and saving the run.

Part of the ingestion worker; see ingest.py for usage."""
import math, sqlite3
from datetime import datetime, timedelta

from .config import DB, GAUGE_SOURCES, log, STALE_MIN, UTC, WTEMP_HOLD_H
from .net import psu
from .gauges import coops_source, LEVEL_STEP, near_sites, parse_iso, usgs_source
from .weather import nws_grid, weather
from .satellite import (clarity_label, find_fronts, gulf_mean_sla, sat_chlorophyll, sat_fresh, sat_kd490, sat_kd490_cmems, CMEMS_SKIP,
    SAT_MAX_AGE_D, sat_ssh_edge, sat_sst)
from .depth import (bottom_depth, clarity_from_vis, color_label, depth_extra, kd490_from_chl,
    vis_from_kd490, vis_from_turbidity)
from .marine import (_BUOY_LOCK, buoy_obs, get_alerts, marine, spot_alerts, near_buoys, river_index, SAL_RADIUS_MI,
    TEMP_RADIUS_MI, water_level_anomaly)
from .coastal import hypoxia_flag, marine_zone, tidal_current
from .outlook import build_forecast, stage_at, surf_waves, tide_pts, TIDES_BACK_H
from .features import weed_map_mi, weed_near


# ---------------------------------------------------------------- collection
def collect(spot, now, cache):
    got, src = {}, {}                      # metric -> (value, time, tref), metric -> source label
    def take(metric, rec, label, extra=None):
        if metric in got or metric not in rec:
            return
        age = (now - rec[metric][1]).total_seconds() / 60
        if age <= STALE_MIN:
            got[metric], src[metric] = rec[metric], {"source": label, "age_min": round(age), **(extra or {})}

    for kind, sid in spot["water"]:
        key = (kind, sid)
        if key not in cache:
            cache[key] = coops_source(sid) if kind == "coops" else usgs_source(sid)
        for m in ("temp_f", "temp_d24", "cond_ms", "turb_fnu", "wind_mph", "level_d6", "do_mgl"):
            take(m, cache[key], f"{kind}:{sid}")
    # Gauges on the water at freshwater spots: only level and oxygen (their temperature and conductivity
    # can come from a river channel rather than the lake, so the spot's other sources stay in charge)
    for sid in spot.get("gauges", []):
        if ("usgs", sid) not in cache:
            cache[("usgs", sid)] = usgs_source(sid)
        for m in ("level_d6", "do_mgl"):
            take(m, cache[("usgs", sid)], f"usgs:{sid}")

    # Freshwater lakes and rivers ("fresh") skip this: the nearest conductivity gauge can be a coastal
    # one many miles away, which would report a salty lake.
    if not spot.get("marine") and not spot.get("fresh") and "cond_ms" not in got:  # open Gulf has no gauges
        for sid, dist in near_sites(spot, cache, "00095"):
            if dist > SAL_RADIUS_MI:              # the station list is cached; it can hold farther ones
                continue
            if ("usgs", sid) not in cache:
                cache[("usgs", sid)] = usgs_source(sid)
            take("cond_ms", cache[("usgs", sid)], f"usgs:{sid}", {"distance_mi": dist})
            if "cond_ms" in got:
                break

    # "air_temp" spots skip this: the nearest temperature gauge is on other water (a creek that swings 15 F
    # a day, a salt bay), so the lake is better estimated from the air below.
    if not spot.get("marine") and not spot.get("air_temp") and "temp_f" not in got:
        for sid, dist in near_sites(spot, cache, "00010"):
            if dist > TEMP_RADIUS_MI:
                continue
            if ("usgs", sid) not in cache:
                cache[("usgs", sid)] = usgs_source(sid)
            for m in ("temp_f", "temp_d24"):
                take(m, cache[("usgs", sid)], f"usgs:{sid}", {"distance_mi": dist})
            if "temp_f" in got:
                break

    mar = None
    if spot.get("marine"):
        mar = cache.setdefault(("mar", spot["id"]), marine(spot["lat"], spot["lon"], now))
        if mar:
            nh = now.replace(minute=0, second=0, microsecond=0)
            msrc = {"source": "open-meteo-marine (model)", "age_min": round((now - nh).total_seconds() / 60)}
            for m, key in (("temp_f", "sst"), ("temp_d24", "sst_d24"), ("wave", "wave"), ("cur", "cur")):
                if mar["now"].get(key) is not None:
                    got[m], src[m] = (mar["now"][key], nh, None), msrc

    wx = cache.setdefault(("wx", spot["id"]), weather(spot["lat"], spot["lon"]))
    est = []
    # A gauge that misses one run must not hand the spot to the air-temperature estimate for that hour (the
    # history showed 5-10 F one-hour dips and jumps at gauged spots). Water temperature changes slowly, so the
    # gauge's last reading stands in for up to WTEMP_HOLD_H hours, labelled as such and with its real age.
    wkey, tsrc = ("wtemp", spot["id"]), str((src.get("temp_f") or {}).get("source", ""))
    if "temp_f" in got and tsrc.startswith(GAUGE_SOURCES):
        cache[wkey] = [got["temp_f"][0], got["temp_f"][1].isoformat(), tsrc]
    elif "temp_f" not in got and not spot.get("marine") and not spot.get("air_temp"):
        held = cache.get(wkey)
        try:
            hv, ht, hs = float(held[0]), datetime.fromisoformat(str(held[1])), str(held[2])
            ht = ht if ht.tzinfo else ht.replace(tzinfo=UTC)
        except (TypeError, ValueError, IndexError, KeyError):
            held = None
        if held and timedelta(0) <= now - ht <= timedelta(hours=WTEMP_HOLD_H):
            got["temp_f"] = (hv, ht, None)
            src["temp_f"] = {"source": f"{hs} (last reading)", "age_min": round((now - ht).total_seconds() / 60)}
    # No water-temperature gauge within reach (most north Louisiana lakes): estimate it from the air.
    # A lake's surface follows the air slowly, over days, so use an average of the last ten days that
    # counts recent days most (a 4-day time constant). The 24 h change is how much that average moved.
    if not spot.get("marine") and "temp_f" not in got and wx and (wx.get("air_hist") or wx.get("series")):
        air = wx.get("air_hist") or [(t, v) for t, v in zip(wx["series"]["t"], wx["series"]["air"]) if v is not None and t <= now]
        air = [(t, v) for t, v in air if t <= now]
        def lake(at):
            pts = [(max(0.0, (at - t).total_seconds() / 3600), v) for t, v in air if t <= at]
            if len(pts) < 36:
                return None
            wts = [math.exp(-age / 96) for age, _ in pts]
            return sum(w * v for w, (_, v) in zip(wts, pts)) / sum(wts)
        est_now = lake(now)
        if est_now is not None:
            got["temp_f"] = (est_now, now)
            src["temp_f"] = {"source": "estimated from air temperature (no gauge nearby)", "age_min": 0}
            est.append("temp")
            est_prev = lake(now - timedelta(hours=24))
            if est_prev is not None:
                got["temp_d24"] = (est_now - est_prev, now)
                src["temp_d24"] = dict(src["temp_f"])
    if wx:
        age = (now - wx["time"]).total_seconds() / 60
        wsrc = {"source": "open-meteo", "age_min": round(age)}
        if "wind_mph" not in got:
            got["wind_mph"], src["wind_mph"] = (wx["wind_mph"], wx["time"], None), wsrc
        if wx.get("wind_dir") is not None:
            got["wdir"], src["wdir"] = (wx["wind_dir"], wx["time"], None), wsrc
        got["cloud"], src["cloud"] = (wx["cloud"], wx["time"], None), wsrc
        if wx["pres"]:
            got["pres"], src["pres"] = (wx["pres"], wx["time"], None), wsrc
        if wx["rain48"] is not None:
            got["rain"], src["rain"] = (wx["rain48"], wx["time"], None), wsrc
        if wx["air_d24"] is not None:
            got["front"], src["front"] = (wx["air_d24"], wx["time"], None), wsrc

    # Satellite chlorophyll (water color / clarity proxy) — skip when inland freshwater-only spots prefer gauges
    chl_pack = sat_chlorophyll(spot["lat"], spot["lon"], cache, now,
                               cm_ok=bool(spot.get("marine")) and spot["id"] not in CMEMS_SKIP)
    if chl_pack:
        chl_val, chl_t, chl_src = chl_pack
        try:
            chl_dt = datetime.fromisoformat(str(chl_t).replace("Z", "+00:00"))
            if chl_dt.tzinfo is None:
                chl_dt = chl_dt.replace(tzinfo=UTC)
        except (TypeError, ValueError):
            chl_dt = now
        age = max(0, (now - chl_dt).total_seconds() / 60)
        if sat_fresh("chlorophyll", chl_dt, now):
            got["chl"], src["chl"] = (chl_val, chl_dt, None), {
                "source": chl_src, "age_min": round(age)
            }

    if spot.get("marine"):                    # satellite sea temperature and temperature breaks
        ss = sat_sst(spot["lat"], spot["lon"], cache, keep=True)
        if ss:
            try:
                sdt = datetime.fromisoformat(str(ss["time"]).replace("Z", "+00:00"))
                sdt = sdt if sdt.tzinfo else sdt.replace(tzinfo=UTC)
            except (TypeError, ValueError):
                sdt = now
            if not sat_fresh("sea temperature", sdt, now):
                ss = None
        if ss:
            ssrc = {"source": ss.get("src") or "satellite SST", "age_min": round(max(0, (now - sdt).total_seconds() / 60))}
            got["sbreak"], src["sbreak"] = (ss["break"], sdt, None), ssrc
            got["ssat"], src["ssat"] = (ss["sst_f"], sdt, None), ssrc
        sh = sat_ssh_edge(spot["lat"], spot["lon"], cache, keep=True)
        if sh:
            try:
                hdt = parse_iso(sh["time"])
            except (TypeError, ValueError):
                hdt = now
            if sat_fresh("current edges (altimetry)", hdt, now):
                got["ssh_edge"], src["ssh_edge"] = (sh["edge"], hdt, None), {
                    "source": "NOAA blended altimetry (CoastWatch)", "age_min": round(max(0, (now - hdt).total_seconds() / 60))}
                g = gulf_mean_sla(cache) if sh.get("sla") is not None else None
                if g is not None:
                    got["ssh_anom"], src["ssh_anom"] = (round(sh["sla"] - g, 1), hdt, None), dict(src["ssh_edge"])
        if ss:
            # A recent satellite reading beats the ocean model for the spot's own temperature (a buoy, which
            # measures the water, still wins). The daily analysis is dated noon UTC the day before it's posted.
            if (now - sdt) <= timedelta(hours=60) and str(src.get("temp_f", {}).get("source", "")).startswith("open-meteo-marine"):
                got["temp_f"], src["temp_f"] = (ss["sst_f"], sdt, None), dict(ssrc)

    if spot.get("marine"):                    # real buoy/platform readings beat the model
        done = set()
        for sid, dist in near_buoys(spot, cache):
            if ("ndbc", sid) not in cache:
                cache[("ndbc", sid)] = buoy_obs(sid)
                if cache[("ndbc", sid)] is None:          # no realtime file: skip it in future runs
                    with _BUOY_LOCK:
                        cache.setdefault("deadbuoys", [])
                        if sid not in cache["deadbuoys"]:
                            cache["deadbuoys"].append(sid)
                            cache.setdefault("deadbuoys_t", None)
                            if not cache["deadbuoys_t"]:
                                cache["deadbuoys_t"] = datetime.now(UTC).isoformat()
                    cache[("ndbc", sid)] = {}
            for m, rec in cache[("ndbc", sid)].items():
                age = (now - rec[1]).total_seconds() / 60
                if m not in done and age <= STALE_MIN:
                    got[m], src[m] = rec, {"source": f"ndbc:{sid}", "age_min": round(age), "distance_mi": dist}
                    done.add(m)
    sbias = None
    if mar and mar["now"].get("sst") is not None and src.get("temp_f", {}).get("source", "").startswith("ndbc"):
        sbias = got["temp_f"][0] - mar["now"]["sst"]      # shift the model forecast to match the buoy
    pts = []
    if spot["tide"]:                          # several spots share a station: fetch it once
        tkey = ("tidepts", spot["tide"])
        if tkey not in cache:
            cache[tkey] = tide_pts(spot["tide"], now, cache)
        pts = cache[tkey]
    tide, trange = stage_at(pts, now) if pts else (None, None)
    # highs and lows for the page: the whole 7-day forecast, so the hour-by-hour view can draw the tide any day, and
    # back to 18 h ago, so the page can always find the high or low before now (a daily tide's are 14-17 h apart)
    tides = [{"t": t.isoformat(), "v": round(v, 2), "type": k} for t, v, k in pts
             if now - timedelta(hours=TIDES_BACK_H) <= t <= now + timedelta(hours=180)] or None
    if tide:
        src["tide"] = {"source": f"coops-predictions:{spot['tide']}", "age_min": 0}

    sal = None
    if "cond_ms" in got:
        c, _, tref = got["cond_ms"]
        tc = tref if tref is not None else ((got["temp_f"][0] - 32) * 5 / 9 if "temp_f" in got else None)
        if tc is not None:
            sal = round(psu(c, tc), 1)
            src["sal"] = src.pop("cond_ms")
    if sal is None and spot.get("fresh"):
        sal = 0.1
        src["sal"] = {"source": "freshwater lake or river (assumed)", "age_min": 0}
        est.append("sal")
    turb = got["turb_fnu"][0] if "turb_fnu" in got else None
    wind = got["wind_mph"][0] if "wind_mph" in got else None
    rain = got["rain"][0] if "rain" in got else None
    chl = got["chl"][0] if "chl" in got else None
    clar, clar_kind = clarity_label(turb, wind, sal, rain, chl)

    # Visibility (how many feet down you can see), best source first
    vis, vsrc = None, None
    kd = sat_kd490(spot["lat"], spot["lon"], cache, now, keep=True)
    if spot.get("marine") and spot["id"] not in CMEMS_SKIP and not (kd and now - kd[1] <= timedelta(days=4)):
        cm = sat_kd490_cmems(spot["lat"], spot["lon"], cache, now, keep=True)   # offshore only: too clear inshore
        if cm and (not kd or cm[1] > kd[1]):
            kd = cm
    kd_age = None if not kd else (now - kd[1]).total_seconds() / 86400
    if turb is not None:
        vis = vis_from_turbidity(turb)
        vsrc = {**src.get("turb_fnu", {}), "method": "turbidity gauge"}
    elif kd and kd_age <= 4:
        vis = vis_from_kd490(kd[0])
        vsrc = {"source": f"satellite Kd490 ({kd[2]})", "age_min": round(kd_age * 1440), "method": "satellite"}
    elif spot.get("marine") and chl is not None:
        vis = vis_from_kd490(kd490_from_chl(chl))
        vsrc = {**src.get("chl", {}), "method": "satellite chlorophyll"}
    elif kd and kd_age <= SAT_MAX_AGE_D:
        vis = vis_from_kd490(kd[0])
        vsrc = {"source": f"satellite Kd490 ({kd[2]})", "age_min": round(kd_age * 1440), "method": "satellite (older)"}
    if vis is not None and turb is None and not spot.get("marine") and \
            ((wind or 0) >= 20 or (rain or 0) >= 1.5):
        vis = min(vis, 1.5)                       # wind or heavy rain since the pass muddies inshore water
        vsrc["method"] += ", lowered for recent wind or rain"
    if vis is not None and turb is None and vsrc["method"].startswith("satellite"):
        clar, clar_kind = clarity_from_vis(vis), "satellite"     # measured clarity beats the chlorophyll guess
    if vis is None and not spot.get("marine"):    # last resort inshore: from the clarity estimate
        vis = {"Clear": 4.0, "Stained": 2.0, "Muddy": 0.8}[clar]
        vsrc = {"source": "estimated", "age_min": 0, "method": "estimated from wind, rain and salinity"}
    if vsrc:                                      # offshore with no satellite data: left missing
        src["vis"] = vsrc
    level = None
    if "level_d6" in got:
        d = got["level_d6"][0]
        level = "Rising" if d >= LEVEL_STEP else "Falling" if d <= -LEVEL_STEP else "Steady"
    wdir = round(got["wdir"][0]) if "wdir" in got else None
    wcolor = color_label(chl)

    # "wl": a nearby station that measures water level, for tide stations that only have predictions
    wls = spot.get("wl") or spot["tide"]
    wl = water_level_anomaly(wls, now, cache) if wls else None
    if wl:
        src["wl_anom"] = {"source": f"coops:{wls}", "age_min": round((now - wl[1]).total_seconds() / 60)}
    rg = (cache.get("rivers") or {}).get(spot.get("river")) if spot.get("river") else None
    riv = river_index(rg)
    if riv:
        src["riv"] = {"source": f"nws:{rg['lid']}", "age_min": round(max(0, (now - parse_iso(rg["time"])).total_seconds()) / 60)}

    tcur = tidal_current(spot, now, cache)
    if tcur:
        src["tcur"] = {"source": f"coops-currents:{tcur['station']}", "age_min": 0, "distance_mi": tcur["mi"]}
    oxy = hypoxia_flag(spot, cache.get("deadzone"), now)
    weed = weed_near(spot, cache.get("sargassum"), now)
    if weed is not None:
        sg = cache["sargassum"]
        src["weed"] = {"source": sg["source"], "age_min": sg["age_days"] * 1440}
        if sg.get("map"):
            src["weed"]["map_mi"] = weed_map_mi(spot, sg)    # what the map shows, for the tip (not scored)
    if oxy:
        dzs = cache.get("deadzone") or {}
        src["oxy"] = {"source": f"LSU-LUMCON cruise {dzs.get('year')}" if "LUMCON" in str(dzs.get("source")) else "NOAA Hypoxia Watch",
                      "age_min": 0}

    try:                                          # wind and waves from the NWS grid; optional
        sea = nws_grid(spot, cache, now.replace(minute=0, second=0, microsecond=0) + timedelta(hours=1))
    except Exception:
        log.exception("NWS grid for %s failed", spot["id"])
        sea = None
    if spot.get("surf") and "wave" not in got and sea and sea.get("wave") and sea["wave"][0] is not None:
        got["wave"], src["wave"] = (sea["wave"][0], now, None), {"source": "NWS forecast grid (surf zone)", "age_min": 0}
    cond = {"temp": round(got["temp_f"][0]) if "temp_f" in got else None,
            "wind": round(wind) if wind is not None else None,
            "wdir": wdir,
            "pres": got["pres"][0] if "pres" in got else None,
            "tide": tide if tide else ("Slack" if not spot["tide"] else None),
            "sal": sal, "clar": clar,
            "chl": chl, "wcolor": wcolor,
            "vis": None if vis is None else round(vis, 1) if vis < 10 else round(vis),
            "kd490": round(kd[0], 3) if kd else None,
            "cloud": round(got["cloud"][0]) if "cloud" in got else None,
            "dtemp": round(got["temp_d24"][0], 1) if "temp_d24" in got else None,
            "rain": round(rain, 2) if rain is not None else None,
            "front": round(got["front"][0]) if "front" in got else None,
            "level": level,
            "doxy": round(got["do_mgl"][0], 1) if "do_mgl" in got else None,
            "trange": round(trange, 1) if trange is not None else None,
            "wave": round(got["wave"][0], 1) if "wave" in got else None,
            "cur": round(got["cur"][0], 1) if "cur" in got else None,
            "wl_anom": wl[0] if wl else None,
            "riv": riv,
            "sbreak": round(got["sbreak"][0], 2) if "sbreak" in got else None,
            "ssat": round(got["ssat"][0]) if "ssat" in got else None,
            "ssh_edge": got["ssh_edge"][0] if "ssh_edge" in got else None,
            "ssh_anom": got["ssh_anom"][0] if "ssh_anom" in got else None,
            "tcur": round(abs(tcur["now"]), 1) if tcur else None,
            "tdir": tcur["dir"] if tcur else None,
            "oxy": oxy,
            "weed": weed}
    na = []
    if not spot["tide"]:
        na += ["tide", "trange"]
    if not any(k == "usgs" for k, _ in spot["water"]) and not spot.get("gauges"):
        na.append("level")
    if "do_mgl" not in got:
        na.append("doxy")
    if spot.get("marine"):
        na += ["tide", "trange", "level", "sal"]  # clar can come from satellite now
    else:
        na += (["cur", "sbreak", "ssat", "ssh_edge", "ssh_anom"] if spot.get("surf") else ["wave", "cur", "sbreak", "ssat", "ssh_edge", "ssh_anom"])
    # Optional enrichment fields — don't tank completeness when missing
    na += ["chl", "wcolor", "wdir", "kd490"]
    if not spot["tide"] or spot.get("marine"):
        na.append("wl_anom")
    if not spot.get("river"):
        na.append("riv")
    if not tcur:
        na += ["tcur", "tdir"]
    if not oxy:
        na.append("oxy")
    if weed is None:
        na.append("weed")
    na = sorted(set(na))
    missing = [k for k, v in cond.items() if v is None and k not in na]
    applicable = len(cond) - len(na)
    depth_ft, depth_src = bottom_depth(spot, cache)
    depth_range, depth_note = depth_extra(spot)
    mzone = marine_zone(spot, cache)
    return {"id": spot["id"], "name": spot["name"], "lat": spot["lat"], "lon": spot["lon"],
            "depth_ft": depth_ft, "depth_src": depth_src, "depth_range": depth_range, "depth_note": depth_note, "note": spot.get("note"), "river": spot.get("river"), "mzone": mzone,
            "updated": now.isoformat(),
            "zone": "offshore" if spot.get("marine") else "inshore",
            "alerts": spot_alerts(spot, cache),
            "tides": tides, "tide_st": spot["tide"],
            "current": {k: v for k, v in tcur.items() if k != "_ev"} if tcur else None,
            "fronts": find_fronts(wx["series"], now) if wx and wx.get("series") else [],
            "wxdays": wx.get("days") if wx else None,     # daily mean wind and pressure, ten days back to the forecast's end
            "forecast": surf_waves(spot, build_forecast(cond, wx, pts, now, mar, sbias, tcur["_ev"] if tcur else None,
                                       sea=sea) if wx and wx.get("series") else None, sea),
            "conditions": cond,
            "quality": {"missing": missing, "sources": src,
                        "estimated": (["clar"] if clar_kind in ("estimated", "satellite") else []) + est,
                        "clarity_method": clar_kind,
                        "vis_method": vsrc["method"] if vsrc else None,
                        "not_applicable": na,
                        "pressure_delta_3h_hpa": None if not wx or wx["pres_delta_hpa"] is None else round(wx["pres_delta_hpa"], 1),
                        "completeness": round(1 - len(missing) / applicable, 2)}}

# ---------------------------------------------------------------- storage / run
def save(results, now):
    con = sqlite3.connect(DB)
    con.execute("""CREATE TABLE IF NOT EXISTS readings(
        id INTEGER PRIMARY KEY, spot TEXT, metric TEXT, value REAL, text TEXT,
        source TEXT, fetched_at TEXT)""")
    con.execute("CREATE INDEX IF NOT EXISTS ix ON readings(spot, metric, fetched_at)")
    for r in results:
        for m, v in r["conditions"].items():
            if v is None or isinstance(v, dict):
                continue
            s = (r["quality"]["sources"].get(m) or {}).get("source")
            con.execute("INSERT INTO readings(spot,metric,value,text,source,fetched_at) VALUES(?,?,?,?,?,?)",
                        (r["id"], m, v if isinstance(v, (int, float)) else None,
                         v if isinstance(v, str) else None, s, now.isoformat()))
    con.commit(); con.close()
