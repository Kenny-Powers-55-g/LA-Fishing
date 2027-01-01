"""Canned responses for every data source ingest.py calls, so the whole pipeline can be
tested offline. install() swaps them into the ingest module; calls are counted in CALLS."""
import math
import os
import tempfile
import threading
from datetime import datetime, timedelta, timezone
from urllib.parse import urlparse, parse_qs

UTC = timezone.utc
now = datetime.now(UTC).replace(second=0, microsecond=0)
f = lambda t: t.strftime("%Y-%m-%d %H:%M")
CALLS = {}
TMP = tempfile.mkdtemp()
STATE = {"kd": "fresh", "usgs_key_sent": None}

_LOCK = threading.Lock()

def bump(k):                                   # thread-safe: the photo job fetches tiles on 4 threads
    with _LOCK:
        CALLS[k] = CALLS.get(k, 0) + 1

def _om_marine():
    base=now.replace(minute=0); times=[base+timedelta(hours=h) for h in range(-48,192)]
    n=len(times); return {"hourly":{"time":[t.strftime("%Y-%m-%dT%H:%M") for t in times],"wave_height":[1.0]*n,"wave_period":[5]*n,"sea_surface_temperature":[25.0]*n,"ocean_current_velocity":[1.5]*n}}

def _om_weather():
    base=now.replace(minute=0); times=[base+timedelta(hours=h) for h in range(-48,169)]
    n=len(times)
    return {"current":{"time":base.strftime("%Y-%m-%dT%H:%M"),"wind_speed_10m":11,"wind_direction_10m":200,"cloud_cover":40,"surface_pressure":1012.0,"temperature_2m":64},
      "hourly":{"time":[t.strftime("%Y-%m-%dT%H:%M") for t in times],"wind_speed_10m":[8+4*math.sin(i/5) for i in range(n)],
       "wind_direction_10m":[180]*n,"wind_gusts_10m":[14+4*math.sin(i/5) for i in range(n)],"cloud_cover":[50]*n,"surface_pressure":[1016-i*0.02 for i in range(n)],
       "pressure_msl":[1017-i*0.02 for i in range(n)],
       "precipitation":[0.0]*n,"temperature_2m":[65+5*math.sin(i/24*6.28) for i in range(n)],
       # a morning of dense fog 6-9 hours from now (200 m), thinning to 1 km, clear (24 km) otherwise
       "visibility":[200.0 if 54<=i<=57 else 1000.0 if i==58 else 24000.0 for i in range(n)]}}

# Copernicus Marine clarity and chlorophyll stores (cloudferro). Down unless STATE["cmems"] is set; then 10 days, the
# newest (index 9) dated yesterday, and every cell 0.05 (/m, or mg/m3) except a land strip (-999).
CM_NEWEST = now.replace(hour=0, minute=0) - timedelta(days=1)
def blosc_frame(raw):
    """A Blosc frame that stores its bytes as is (the 'memcpyed' flag)."""
    import struct
    return struct.pack("<BBBBIII", 2, 1, 0x23, 4, len(raw), len(raw), len(raw) + 16) + raw
_CM_CHUNK = []
def cm_chunk():
    if not _CM_CHUNK:
        import array
        a = array.array("f", [0.05]) * (5 * 256 * 256)
        for t in range(5):
            for x in range(256):
                a[t * 65536 + 0 * 256 + x] = -999.0           # first row of every day: land
        _CM_CHUNK.append(a.tobytes())
    return _CM_CHUNK[0]
def fake_cmems_json(url):
    bump("cmems-meta")
    if not STATE.get("cmems"):
        return None
    return {"shape": [10, 4320, 8640], "chunks": [5, 256, 256]} if ("KD490/" in url or "CHL/" in url) else {"shape": [10], "chunks": [8]}
def fake_cmems_bytes(url):
    import array
    bump("cmems-chunk")
    if not STATE.get("cmems"):
        return None
    if "/time/" in url:
        d = (CM_NEWEST - datetime(1900, 1, 1, tzinfo=UTC)).days
        return blosc_frame(array.array("f", [d - 1, d] + [float("nan")] * 6).tobytes())
    return blosc_frame(cm_chunk())

def fake_json(url, params=None, tries=3, timeout=15, headers=None):
    if "cloudferro" in url:
        return fake_cmems_json(url)
    p=dict(params or {})
    if "?" in url: p.update({k:v[0] for k,v in parse_qs(urlparse(url).query).items()})
    if "mdapi" in url and "stations.json" in url:
        bump("cstations")
        return {"stations": [{"id": "ACT0001", "name": "Barataria Pass", "lat": 29.27, "lng": -89.94, "currbin": 1},
                             {"id": "ACT9999", "name": "Far away", "lat": 27.0, "lng": -80.0, "currbin": 1}]}
    if "datagetter" in url and p.get("product") == "currents_predictions":
        bump("currents"); assert p["interval"] == "MAX_SLACK"
        t0 = datetime.strptime(p["begin_date"], "%Y%m%d %H:%M").replace(tzinfo=UTC); rows = []
        for k in range(60):                    # slack, max flood, slack, max ebb ... every ~3.1 h
            typ = ["slack", "flood", "slack", "ebb"][k % 4]
            rows.append({"Time": f(t0 + timedelta(minutes=186 * k)), "Type": typ,
                         "Velocity_Major": {"slack": 0, "flood": 1.8, "ebb": -2.2}[typ]})
        return {"current_predictions": {"cp": rows}}
    if "Hypoxia/MapServer" in url:
        bump("hypoxia")
        if "/query" not in url:
            return {"layers": [{"id": 1, "name": "Stations 2026", "geometryType": "esriGeometryPoint"},
                               {"id": 3, "name": f"Bottom Dissolved Oxygen Contours {now.year}", "geometryType": "esriGeometryPolygon"},
                               {"id": 4, "name": "Bottom Dissolved Oxygen Contours 2019", "geometryType": "esriGeometryPolygon"}]}
        return {"features": [{"geometry": {"type": "Polygon", "coordinates": [[[-91.0, 28.3], [-90.2, 28.3], [-90.2, 28.8], [-91.0, 28.8], [-91.0, 28.3]]]}, "properties": {}}]}
    if "datagetter" in url:
        bump("coops"); pr=p["product"]
        if pr=="water_temperature":
            return {"data":[{"t":f(now-timedelta(minutes=6*k)),"v":"%.1f"%(66+k*0.008)} for k in range(300,-1,-1)]}
        if pr=="conductivity": return {"data":[{"t":f(now-timedelta(minutes=12)),"v":"24.0"}]}
        if pr=="water_level": return {"data":[{"t":f(now-timedelta(minutes=6)),"v":"1.45"}]}
        if pr=="wind": return {"data":[{"t":f(now-timedelta(minutes=12)),"s":"9.7"}]}
        if pr=="predictions" and p.get("interval")=="h":
            bump("tidesh")
            bad = STATE.get("tidesh_bad")                 # a passing failure: no answer, an error or a short list
            if bad == "none": return None
            if bad == "error": return {"error":{"message":"Internal error"}}
            if bad == "short": return {"predictions":[{"t":f(now),"v":"0.500"}]}
            if p["station"] in ("8760172","8761108","8761487","8761993","8762481","8763206","8765551"):   # subordinate
                return {"error":{"message":"No Predictions data was found. Please make sure the Datum input is valid."}}
            t0=datetime.strptime(p["begin_date"],"%Y%m%d %H:%M").replace(tzinfo=UTC)
            t1=datetime.strptime(p["end_date"],"%Y%m%d %H:%M").replace(tzinfo=UTC)
            return {"predictions":[{"t":f(t0+timedelta(hours=k)),"v":"%.3f"%(0.6+0.5*math.cos(2*math.pi*k/24.8))} for k in range(int((t1-t0)/timedelta(hours=1))+1)]}
        if pr=="predictions" and p.get("interval")=="6":
            bump("tides6")
            t0=datetime.strptime(p["begin_date"],"%Y%m%d %H:%M").replace(tzinfo=UTC)
            t1=datetime.strptime(p["end_date"],"%Y%m%d %H:%M").replace(tzinfo=UTC)
            return {"predictions":[{"t":f(t0+timedelta(minutes=6*k)),"v":"0.80"} for k in range(int((t1-t0)/timedelta(minutes=6))+1)]}
        if pr=="predictions":
            bump("tides"); start=now-timedelta(days=1); out=[]
            for k in range(22):
                t=start+timedelta(hours=6.21+12.42*k); out.append({"t":f(t),"v":"1.1" if k%2==0 else "0.1","type":"H" if k%2==0 else "L"})
            return {"predictions":out}
    # Open-Meteo answers several comma-separated locations with a list, in the order asked
    if "open-meteo" in url:
        k = "mar" if "marine-api" in url else "wx"
        lats = str(p.get("latitude", "")).split(",")
        if STATE.get("om_batch_fails") and len(lats) > 1:
            bump(f"om-{k}-batch-failed"); return None
        bump(f"om-{k}-batch" if len(lats) > 1 else f"om-{k}-single")
        one = _om_marine if k == "mar" else _om_weather
        return [one() for _ in lats] if len(lats) > 1 else one()
    if "api.weather.gov/points/" in url:
        bump("nws-points"); lat = float(url.split("/points/")[1].split(",")[0])
        if lat < 28.0:                                  # beyond the coastal waters: no grid cell
            return {"properties": {"gridId": None, "gridX": None, "gridY": None}}
        return {"properties": {"gridId": "LIX", "gridX": 70, "gridY": 60}}
    if "api.weather.gov/gridpoints/" in url:
        bump("nws-grid"); t0 = now.replace(minute=0)
        iso = lambda h: (t0 + timedelta(hours=h)).strftime("%Y-%m-%dT%H:%M:%S+00:00")
        return {"properties": {
            "windSpeed": {"uom": "wmoUnit:km_h-1", "values": [{"validTime": f"{iso(-2)}/PT6H", "value": 20.0},
                                                               {"validTime": f"{iso(4)}/P1DT6H", "value": 30.0},
                                                               {"validTime": f"{iso(34)}/P6DT12H", "value": 10.0}]},
            "windGust": {"uom": "wmoUnit:km_h-1", "values": [{"validTime": f"{iso(0)}/P7DT12H", "value": 40.0}]},
            "windDirection": {"uom": "wmoUnit:degree_(angle)", "values": [{"validTime": f"{iso(0)}/P7DT12H", "value": 45}]},
            "waveHeight": {"uom": "wmoUnit:m", "values": [{"validTime": f"{iso(0)}/PT12H", "value": 0.6096},
                                                         {"validTime": f"{iso(24)}/P3D", "value": 1.2192}]},   # gap from h12 to h24
            "wavePeriod": {"uom": "wmoUnit:s", "values": [{"validTime": f"{iso(0)}/P4D", "value": 4}]}}}
    if "api.weather.gov/zones" in url and "type" not in p:          # every zone at a point, for the alerts
        bump("azones"); lat = float(p["point"].split(",")[0])
        return {"features": [{"properties": {"id": "LAZ069"}}, {"properties": {"id": "GMZ550"}}] if lat > 28.6 else
                            [{"properties": {"id": "GMZ570"}}]}
    if "api.weather.gov/alerts/active" in url and "zone" in p:     # the one request for all spots
        bump("alerts-batch")
        if STATE.get("alerts_batch_down"):
            return None
        box = lambda w, s_, e, n: {"type": "Polygon", "coordinates": [[[w, s_], [e, s_], [e, n], [w, n], [w, s_]]]}
        return {"features": [
            {"id": "a1", "geometry": None, "properties": {"event": "Small Craft Advisory", "severity": "Minor", "ends": None,
                                                         "affectedZones": ["https://api.weather.gov/zones/coastal/GMZ550"]}},
            {"id": "a2", "geometry": box(-90.7, 28.4, -90.5, 28.6),        # around off40 only
             "properties": {"event": "Special Marine Warning", "severity": "Severe", "ends": None,
                            "affectedZones": ["https://api.weather.gov/zones/coastal/GMZ570"]}},
            {"id": "a3", "geometry": box(-89.0, 28.0, -88.8, 28.2),        # GMZ570 too, but no spot inside it
             "properties": {"event": "Tornado Warning", "severity": "Extreme", "ends": None,
                            "affectedZones": ["https://api.weather.gov/zones/coastal/GMZ570"]}}]}
    if "api.weather.gov/zones" in url:
        bump("zones"); lat = float(p["point"].split(",")[0])
        if p["type"] == "coastal" and lat > 28.6:
            return {"features": [{"properties": {"id": "GMZ550"}}]}
        if p["type"] == "offshore":
            return {"features": [{"properties": {"id": "GMZ089"}}]}
        return {"features": []}
    if "/griddap/" in url and "AFAI" in url:
        bump("afai")
        return fake_grid(url) if STATE.get("afai", "ok") == "ok" else None
    if "/griddap/" in url and "SectorUSDaily" in url:
        return fake_chl(url)
    if "/griddap/" in url and "OLCIchlaDaily" in url:     # Sentinel-3: off unless a test turns it on
        if not STATE.get("olci"):
            bump("olci-off"); return None
        return fake_chl(url, "olci")
    if "/griddap/" in url and ("(26.4)" in url or "(30.5)" in url or "SSH_GoA" in url):   # ocean_features boxes only
        bump("griddap"); return fake_grid(url)
    if "mapservices.weather.noaa.gov/tropical" in url:
        bump("nhc"); return fake_nhc(url, p)
    if "/query" in url and ("arcgis" in url or "mapping" in url):
        bump("arcgis")
        if "Oyster_Layers" in url:     # CPRA: 4 = LDWF reefs and cultch, 5 = TNC reefs, 6 = seed grounds
            bump("oyster")
            if STATE.get("oyster_down"):
                return None
            sq = lambda x, y, d: [[[x, y], [x + d, y], [x + d, y + d], [x + .3 * d, y + 1.2 * d], [x, y + d], [x, y]]]
            if "/4/" in url:
                return {"features": [{"type": "Feature", "geometry": {"type": "Polygon", "coordinates": sq(-89.60, 29.80, .01)},
                                      "properties": {"CULTCH_TYP": "LIMESTONE", "ACRES": 12.4}},
                                     {"type": "Feature", "geometry": {"type": "Polygon", "coordinates": sq(-89.70, 29.70, .002)},
                                      "properties": {"CULTCH_TYP": "UNKNOWN", "ACRES": 0.6}},
                                     {"type": "Feature", "geometry": {"type": "Polygon", "coordinates": sq(-89.75, 29.70, .002)},
                                      "properties": {"CULTCH_TYP": "POSSIBLE DUPLICATE RECORD", "ACRES": 0.6}}]}
            if "/5/" in url:
                return None                                # TNC's layer down: optional
            return {"features": [{"type": "Feature", "geometry": {"type": "MultiPolygon", "coordinates": [sq(-89.9, 29.5, .5)]},
                                  "properties": {"Name": "Primary Public Public Oyster Seed Ground (East of MS River)", "Acres": 880594.2}}]}
        if "NMSP/FGB" in url:          # an older server: no GeoJSON, no paging (Esri JSON only)
            if p.get("f") != "json" or "resultOffset" in p:
                return {"error": {"code": 400, "message": "Invalid or missing input parameters."}}
            return {"features": [{"geometry": {"rings": [[[-90.1, 28.5], [-90.0, 28.5], [-90.0, 28.6], [-90.1, 28.5]]]},
                                  "attributes": {"multilabel": "South Timbalier 128"}}]}
        return {"features": [{"geometry": {"type": "Point", "coordinates": [-90.2 + k * 0.01, 28.4]},
                              "properties": {"STRUCTURE_NAME": f"A-{k}", "REMOVAL_DATE": None if k % 5 else 1600000000000}}
                             for k in range(20)]}
    if "weather.gov" in url: bump("nws-point" if "alerts/active" in url else "nws"); return {"features":[{"properties":{"event":"Small Craft Advisory","severity":"Minor","ends":None}}]}
    if "api.waterdata.usgs.gov" in url and STATE.get("usgs_down"):
        bump("wd-down"); return None                       # the service didn't answer this run
    if "api.waterdata.usgs.gov" in url:
        bump("wd:"+url.split("/collections/")[1].split("/")[0]); STATE["usgs_key_sent"] = "X-Api-Key" in (headers or {})
        if "latest-continuous" in url and STATE.get("wd_empty") and "bbox" in p:
            return {"type":"FeatureCollection","features":[]}      # no gauge in this area
        if "latest-continuous" in url:
            return {"type":"FeatureCollection","features":[
              {"geometry":{"type":"Point","coordinates":[-91.0,29.9]},"properties":{"monitoring_location_id":"USGS-07381600","parameter_code":p["parameter_code"],"time":(now-timedelta(hours=1)).isoformat(),"value":"5000"}},
              {"geometry":{"type":"Point","coordinates":[-91.2,29.7]},"properties":{"monitoring_location_id":"USGS-99999999","parameter_code":p["parameter_code"],"time":(now-timedelta(days=30)).isoformat(),"value":"1"}}]}
        if "/continuous/" in url:
            assert p["time"]=="P1D" and p["monitoring_location_id"].startswith("USGS-")
            feats=[]
            for k in range(97):
                t=(now-timedelta(minutes=15*k)).isoformat().replace("+00:00","Z")
                feats.append({"properties":{"parameter_code":"00010","statistic_id":"00011","time_series_id":"a","time":t,"value":str(17.0+k*0.01)}})
                feats.append({"properties":{"parameter_code":"00095","statistic_id":"00011","time_series_id":"b","time":t,"value":"3000"}})
                feats.append({"properties":{"parameter_code":"63680","statistic_id":"00011","time_series_id":"d","time":t,"value":"25"}}) if p["monitoring_location_id"]=="USGS-07381515" else None
                feats.append({"properties":{"parameter_code":"00065","statistic_id":"00011","time_series_id":"c","time":t,"value":str(4.0-k*0.01)}})
            return {"features":feats}
        return {"features":[]}
    if "nwis" in url: bump("legacy-usgs"); return None
    if "api.water.noaa.gov/nwps" in url:
        bump("nwps"); lid=url.split("/gauges/")[1].split("/")[0]
        base={"NORL1":16.2,"MCGL1":2.6,"SMML1":18.0}[lid]
        if url.endswith("/stageflow"):
            obs=[{"validTime":(now-timedelta(hours=h)).strftime("%Y-%m-%dT%H:%M:%SZ"),"primary":base-0.02*h,"secondary":900} for h in range(48,-1,-1)]
            fc=[{"validTime":(now+timedelta(hours=6*k)).strftime("%Y-%m-%dT%H:%M:%SZ"),"primary":base+0.1*k-0.004*k*k} for k in range(1,29)]
            return {"observed":{"data":obs},"forecast":{"data":fc}}
        return {"status":{"observed":{"primary":base,"primaryUnit":"ft","secondary":950,"secondaryUnit":"kcfs","floodCategory":"action" if lid=="NORL1" else "no_flooding","validTime":now.strftime("%Y-%m-%dT%H:%M:%SZ")}},
                "flood":{"categories":{"action":{"stage":{"NORL1":11,"MCGL1":3.5,"SMML1":35}[lid]},"minor":{"stage":{"NORL1":17,"MCGL1":4,"SMML1":40}[lid]},"moderate":{"stage":-9999}}}}
    if "DEM_global_mosaic" in url:
        bump("ncei"); return {"value":"-128.4","name":"Pixel"}
    if "etopo180" in url:
        bump("etopo"); return {"table":{"rows":[[28.0,-90.0,-412]]}}
    if "erddap" in url and url.endswith("?time[(last)]"):          # a dataset's newest image time
        bump("newest")
        if STATE.get("sat_down"):
            return None
        return {"table": {"rows": [[STATE.get("newest") or (now - timedelta(days=1)).strftime("%Y-%m-%dT12:00:00Z")]]}}
    if "erddap" in url and STATE.get("sat_down") and ("kd_490" in url or "analysed_sst" in url or "sla[" in url):
        bump("sat-down"); return None
    if STATE.get("sstssh") and ("analysed_sst" in url or "sla[" in url):
        # Sea temperature or sea height: a 5x5 grid dated yesterday, warmer / higher to the south-east
        sst = "analysed_sst" in url
        bump("sst" if sst else ("gulf-sla" if ":4:" in url else "sla"))
        t = (now - timedelta(days=1)).strftime("%Y-%m-%dT12:00:00Z")
        return {"table": {"rows": [[t, 28.0 + 0.25 * i, -90.5 + 0.25 * k, (22.0 + 0.3 * i + 0.2 * k) if sst else (0.05 + 0.02 * i + 0.01 * k)]
                                   for i in range(5) for k in range(5)]}}
    if "kd_490" in url:
        bump("kd:"+url.split("griddap/")[1].split(".json")[0])
        mode=STATE["kd"]
        if mode=="fresh" and "nesdisVHNkd490Daily" in url:
            t=(now-timedelta(days=1)).strftime("%Y-%m-%dT12:00:00Z")
            return {"table":{"rows":[[t,0.0,29.3,-90.0,None],[t,0.0,29.3,-90.0,1.6],[t,0.0,29.3,-90.0,0.9],[t,0.0,29.3,-90.0,2.2]]}}
        if mode!="fresh" and "SCIDINEOF2km" in url:
            t=(now-timedelta(days=15 if mode=="old" else 9)).strftime("%Y-%m-%dT12:00:00Z")
            return {"table":{"rows":[[t,0.0,29.3,-90.0,0.12],[t,0.0,29.3,-90.0,0.1]]}}
        return None
    if "erddap" in url: bump("erddap"); return None
    return None
def fake_chl(url, kind="chl"):
    """VIIRS single passes (or Sentinel-3 OLCI days, kind "olci"): a list of the last few pass times, or one pass
    over the box (some cells cloudy)."""
    import re
    ds = url.split("/griddap/")[1].split(".json")[0]
    sat = 20 if ("N20" in ds or "S3A" in ds) else 21
    if STATE.get(kind + "_down"):
        bump(kind + "-down"); return None
    if "time[" in url:
        bump(kind + "-times")
        times = [now - timedelta(days=d, hours=sat - 18) for d in STATE.get("chl_days", (6, 5, 4, 3, 2, 1, 0))]
        return {"table": {"columnNames": ["time"], "rows": [[t.strftime("%Y-%m-%dT%H:%M:%SZ")] for t in times]}}
    bump(kind + "-pass")
    t = url.split("chlor_a[(")[1].split(")")[0]
    la1, la0, lo0, lo1 = [float(x) for x in re.findall(r"\((-?\d+\.?\d*)\)", url.split("[(0.0)]")[1])]
    day = int(t[8:10])
    rows, n = [], 12
    for i in range(n):
        la = la1 - (la1 - la0) * i / (n - 1)
        for j in range(n):
            lo = lo0 + (lo1 - lo0) * j / (n - 1)
            cloudy = (i + j + day + sat) % 3 == 0
            rows.append([t, 0.0, round(la, 4), round(lo, 4), None if cloudy else round(0.2 + 0.1 * (la - la0) + 0.01 * day, 3)])
    return {"table": {"columnNames": ["time", "altitude", "latitude", "longitude", "chlor_a"], "rows": rows}}

def fake_grid(url):
    """A small grid with a warm eddy and a temperature front for any griddap box request."""
    import re
    var = url.split(".json?")[1].split("[")[0]
    nums = [float(x) for x in re.findall(r"\((-?\d+\.?\d*)\)", url.split("[(", 1)[1].split("]", 1)[1])]
    la0, la1, lo0, lo1 = (nums[-4], nums[-3], nums[-2], nums[-1])
    la0, la1 = min(la0, la1), max(la0, la1)
    rows, t = [], (now - timedelta(days=1)).strftime("%Y-%m-%dT00:00:00Z")
    n = 90 if var == "AFAI" else 30
    for i in range(n):
        la = la0 + (la1 - la0) * i / (n - 1)
        for j in range(n):
            lo = lo0 + (lo1 - lo0) * j / (n - 1)
            if var == "AFAI":                     # a weedline running east-west near 27.6 N
                v = 0.0012 if abs(la - 27.6) < 0.07 and -91.5 < lo < -89.5 else 0.00005
            elif var == "adt":
                v = 0.3 + 0.5 * math.exp(-(((la - 26) / 1.5) ** 2 + ((lo + 88) / 1.5) ** 2))
            elif var == "chlor_a":
                v = 0.1 * math.exp((la - la0) * 1.5)
            else:                                  # analysed_sst, deg C
                v = 22 + 3 / (1 + math.exp(-(la - (la0 + la1) / 2) / 0.1))
            rows.append([t, la, lo, v] if var != "chlor_a" else [t, 0.0, la, lo, v])
    names = ["time", "latitude", "longitude", var] if var != "chlor_a" else ["time", "altitude", "latitude", "longitude", var]
    return {"table": {"columnNames": names, "rows": rows}}

MARINE_TXT = """FZUS54 KLIX 120900
CWFLIX

Coastal Waters Forecast
National Weather Service New Orleans LA
300 AM CST Thu Nov 12 2026

GMZ550-122200-
Coastal waters from Port Fourchon LA to Lower Atchafalaya River LA out 20 NM-
300 AM CST Thu Nov 12 2026

...SMALL CRAFT EXERCISE CAUTION...
.TODAY...Northeast winds 15 to 20 knots. Seas 3 to 5 feet.
.TONIGHT...Northeast winds 10 to 15 knots. Seas 2 to 4 feet.
.FRIDAY...East winds 10 knots. Seas 2 feet.
$$
"""

def fake_text(url, params=None, quiet_404=False):
    if "waterservices.usgs.gov/nwis/site/" in url:
        bump("legacy-site"); return None              # the old service's "no sites" is a 404
    if "tgftp" in url:
        bump("tgftp")
        return MARINE_TXT if "/coastal/" in url and "gmz550" in url else None
    if "conus_bref_qcd" in url:
        bump("radar")
        t = ",".join(f"{now - timedelta(minutes=m):%Y-%m-%dT%H:%M:%S.000Z}" for m in (6, 4, 2))
        return f'<Dimension name="time" default="x" units="ISO8601" nearestValue="1">{t}</Dimension>'
    if "activestations" in url:
        bump("ndbc-list"); return '<stations><station id="42040" lat="29.2" lon="-88.2" met="y"/><station id="42001" lat="25.9" lon="-89.7" met="y"/><station id="kvaf" lat="29.0" lon="-89.6" met="y"/></stations>'
    if "realtime2" in url:
        bump("ndbc-obs")
        if "/kvaf." in url:                     # a coastal station with no realtime file (404)
            bump("ndbc-404"); ING["ingest"]._NOT_FOUND.add(url); return None
        hdr="#YY  MM DD hh mm WDIR WSPD GST  WVHT   DPD   APD MWD   PRES  ATMP  WTMP  DEWP  VIS PTDY  TIDE\n#yr  mo dy hr mn degT m/s  m/s     m   sec   sec degT   hPa  degC  degC  degC  nmi  hPa    ft\n"
        rows="".join(f"{t:%Y %m %d %H %M} 180 5.0 7.0 0.9 6 5 180 1015.0 24.0 25.5 20 MM MM MM\n" for t in [now-timedelta(minutes=30*k) for k in range(60)])
        return hdr+rows
    return None

# One hurricane in the Gulf heading for Terrebonne Bay, with a tropical storm watch on the coast
STATE["storm"] = True
def fake_nhc(url, p):
    lid = int(url.split("/MapServer/")[1].split("/")[0])
    pt = lambda lo, la, tau, kt: {"type": "Feature", "geometry": {"type": "Point", "coordinates": [lo, la]},
                                  "properties": {"stormname": "TESTER", "stormtype": "HU", "maxwind": kt, "tau": tau,
                                                 "dvlbl": "H", "datelbl": f"+{tau}h"}}
    if not STATE["storm"] or lid not in (6, 7, 8, 9, 3):
        return {"type": "FeatureCollection", "features": []}
    if lid == 6:
        return {"features": [pt(-88.0, 25.0, 0, 85), pt(-89.0, 26.5, 24, 95), pt(-90.3, 28.3, 48, 100), pt(-90.8, 29.6, 72, 70)]}
    if lid == 7:
        return {"features": [{"geometry": {"type": "LineString", "coordinates": [[-88.0, 25.0], [-89.0, 26.5], [-90.3, 28.3], [-90.8, 29.6]]}, "properties": {}}]}
    if lid == 8:
        return {"features": [{"geometry": {"type": "Polygon", "coordinates": [[[-87.5, 24.8], [-88.5, 24.8], [-92.5, 30.2], [-89.0, 30.2], [-87.5, 24.8]]]}, "properties": {}}]}
    if lid == 9:
        return {"features": [{"geometry": {"type": "LineString", "coordinates": [[-91.3, 29.3], [-90.2, 29.1]]}, "properties": {"tcww": "TWA"}}]}
    return {"features": [{"geometry": {"type": "Polygon", "coordinates": [[[-94, 26], [-92, 26], [-92, 27.5], [-94, 27.5], [-94, 26]]]},
                          "properties": {"prob2day": "10%", "prob7day": "30%", "risk7day": "Low"}}]}

def _fixed(width, **cols):
    """One fixed-width line: cols maps 1-based start position -> text."""
    line = [" "] * width
    for start, txt in cols.values():
        line[start - 1:start - 1 + len(txt)] = txt
    return "".join(line)

def boem_zip(kind):
    """Small copies of BOEM's platloc / platstru fixed-width files, zipped like the real ones."""
    import io, zipfile
    if kind == "loc":
        rows = [("  10001", "1", "ST", "   128", "A", "  -90.2500", " 28.7500"),
                ("  10002", "1", "EI", "   330", "B", "  -91.6000", " 28.2000"),
                ("  10003", "1", "MC", "   777", "C", "  -88.0000", " 25.0000"),   # outside the Louisiana box
                ("  10004", "1", "WD", "    73", "D", "  -89.8000", " 28.9000")]   # removed (see below)
        txt = "\r\n".join(_fixed(112, a=(4, c), b=(12, n), c=(15, ar), d=(17, bl), e=(23, nm), f=(86, lo), g=(100, la))
                          for c, n, ar, bl, nm, lo, la in rows)
    elif kind == "mast":
        txt = "\r\n".join(_fixed(90, a=(1, c), b=(51, ft)) for c, ft in [("   10001", "   98"), ("   10002", "     ")])
    else:
        rows = [("   10001", "  1", ""), ("   10002", "  1", ""), ("   10003", "  1", ""), ("   10004", "  1", "01-JAN-2020")]
        more = {"   10001": ("FIXED", "01-JAN-1981", "TERMIN"), "   10002": ("CAIS", "", "PROD")}
        txt = "\r\n".join(_fixed(148, a=(9, c), b=(82, n), c=(44, rm), d=(85, more.get(c, ("",) * 3)[0]),
                                 e=(20, more.get(c, ("",) * 3)[1]), f=(129, more.get(c, ("",) * 3)[2])) for c, n, rm in rows)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr(zipfile.ZipInfo(f"plat{kind}.DAT", (2026, 12, 1, 15, 38, 0)), txt)
    return buf.getvalue()

def png(w, h, pixel, filters=(0,)):
    """An 8-bit RGBA PNG; pixel(x, y) -> (r, g, b, a). Rows cycle through the given filter types (0-4)."""
    import struct, zlib
    prev, raw = bytearray(w * 4), bytearray()
    for y in range(h):
        line = bytearray(b for x in range(w) for b in pixel(x, y))
        f = filters[y % len(filters)]
        out = bytearray(line)
        for k in range(len(line)):
            a = line[k - 4] if k >= 4 else 0; b = prev[k]; c = prev[k - 4] if k >= 4 else 0
            if f == 1: out[k] = (line[k] - a) & 255
            elif f == 2: out[k] = (line[k] - b) & 255
            elif f == 3: out[k] = (line[k] - (a + b) // 2) & 255
            elif f == 4:
                p_ = a + b - c; pa, pb, pc = abs(p_ - a), abs(p_ - b), abs(p_ - c)
                out[k] = (line[k] - (a if pa <= pb and pa <= pc else b if pb <= pc else c)) & 255
        raw += bytes([f]) + out; prev = line
    chunk = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(bytes(raw))) + chunk(b"IEND", b""))

# NASA GIBS satellite photo tiles: answered only when STATE["gibs"] is set. Sentinel-2 two days ago is clear
# over the whole coast; Landsat yesterday has a strip, half of it cloud; other days have no pass (empty tiles).
_GIBS = {}
def fake_gibs(url):
    bump("gibs")
    if not STATE.get("gibs"):
        return None
    d = url.split("/default/")[1].split("/")[0]
    s30 = "HLS_S30" in url
    if s30 and d == (now - timedelta(days=2)).date().isoformat():
        kind = "clear"
    elif not s30 and d == (now - timedelta(days=1)).date().isoformat():
        kind = "strip"
    else:
        kind = "empty"
    if kind not in _GIBS:
        px = {"clear": lambda x, y: (30, 60, 80, 255),
              "strip": lambda x, y: ((240, 240, 240, 255) if x < 32 else (90, 80, 50, 255)) if x < 64 else (0, 0, 0, 0),
              "empty": lambda x, y: (0, 0, 0, 0)}[kind]
        _GIBS[kind] = png(256, 256, px)
    return _GIBS[kind]

def fake_bytes(url, timeout=60, quiet_404=False):
    if "cloudferro" in url:
        return fake_cmems_bytes(url)
    if "gibs.earthdata" in url:
        return fake_gibs(url)
    bump("bytes")
    if not STATE.get("boem_files"):
        return None                                  # default: BOEM files "down", ArcGIS fallback is used
    return boem_zip("loc" if "platloc" in url else "mast" if "platmast" in url else "stru")

def no_network(*a, **k):
    """Anything that still tries the real internet in a test fails at once instead of waiting on it."""
    raise OSError("tests must not use the network")

ING = {}
def install(ingest):
    ING["ingest"] = ingest
    ingest.get_json = fake_json
    ingest.get_text = fake_text
    ingest.get_bytes = fake_bytes
    ingest.urlopen = no_network
    ingest.USGS_KEY = "test-key"
    ingest._CHL_COMP.clear()
    ingest._CM.clear()
    ingest.CHL_FILE = os.path.join(TMP, "chl_passes.json")
    ingest.OLCI_FILE = os.path.join(TMP, "chl_olci.json")
    for f in (ingest.CHL_FILE, ingest.OLCI_FILE):
        if os.path.exists(f):
            os.remove(f)
    CALLS.clear()
