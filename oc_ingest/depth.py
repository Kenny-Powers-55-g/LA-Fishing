"""Bottom depth, and turning clarity and turbidity into visibility.

Part of the ingestion worker; see ingest.py for usage."""
import json

from .config import log
from .net import fnum, get_json


# ---------------------------------------------------------------- bottom depth
NCEI_DEM = "https://gis.ngdc.noaa.gov/arcgis/rest/services/DEM_mosaics/DEM_global_mosaic/ImageServer/identify"

def depth_m(lat, lon):
    """Elevation in metres at a point (negative = under water) and its source, or (None, None).
    NOAA NCEI's DEM Global Mosaic (ETOPO 2022 plus high-resolution coastal surveys) first,
    then the ETOPO1 copy on CoastWatch ERDDAP."""
    geom = json.dumps({"x": lon, "y": lat, "spatialReference": {"wkid": 4326}})
    j = get_json(NCEI_DEM, dict(geometry=geom, geometryType="esriGeometryPoint", returnGeometry="false",
                                returnCatalogItems="false", f="json"), tries=2, timeout=20)
    v = fnum((j or {}).get("value"))
    if v is not None:
        return v, "NOAA NCEI bathymetry"
    j = get_json("https://coastwatch.pfeg.noaa.gov/erddap/griddap/etopo180.json"
                 f"?altitude[({lat:.4f})][({lon:.4f})]", tries=2)
    try:
        return float(j["table"]["rows"][0][-1]), "ETOPO1 model"
    except (TypeError, KeyError, IndexError, ValueError):
        return None, None

# Average depth of lakes, from published surveys (NOAA's depth model only maps the sea floor: inland lakes come
# back as their surface height, shallow coastal lakes as about 0). Shown as "typical depth"; never used in
# scoring. Only lakes where the sources agree are listed; "LDWF" = a Louisiana Wildlife and Fisheries plan.
LAKE_AVG_DEPTH_FT = {
    "toledo": (24, "LDWF"), "caney": (16, "LDWF"), "vernon": (23, "LDWF"),
    "bistineau": (7, "published"), "claiborne": (17, "published"), "darbonne": (6, "published"),
    "crosslake": (10, "published"), "blacklake": (8, "published"), "falseriver": (21, "published"),
    "verret": (6, "published"), "palourde": (6, "published"), "salvador": (6, "published"),
    "cataouatche": (6, "published"), "allemands": (5, "published"), "maurepas": (10, "published"),
    "pont": (13, "published"), "calc": (3, "published"), "sabine": (10, "published"),
    "atchbay": (5, "published"), "borgne": (10, "published"), "kincaid": (13, "published"),
    "caddo": (5.5, "LDWF"), "cocodrie": (6, "published"), "timbalier": (6, "published"),
}
# Maintained navigation channels at spots that sit on one (USACE / port figures). Shown as the channel's depth,
# with a note that the water around it is much shallower; never used in scoring.
CHANNEL_DEPTH_FT = {
    "swpass": 45, "cameron": 43, "lakecharles": 40, "fourchon": 27, "dulac": 15, "ouachita": 9,
}

# Typical depth and range for bays, marsh and beaches with no single published figure. "NOAA depth model" ones
# are sampled from NOAA NCEI's coastal elevation mosaic (CUDEM): ~33-49 points within 2 miles of the spot
# (half a mile for beaches), keeping water deeper than 1 ft; ft = median, lo-hi = middle half of the points.
# Spots beside the Mississippi keep the river channel apart in "note". Published ones list their sources in
# the comment. Shown as a typical depth with a range; never used in scoring.
AREA_DEPTHS = {
    # NOAA National Estuarine Inventory (1989): Barataria estuary average 4.8 ft; the sampled model is deeper near Grand Isle
    "barat": dict(ft=5, lo=3, hi=13, src="published", note="whole-bay average; deeper near the Grand Isle passes"),
    "biloximarsh": dict(ft=6, lo=5, hi=8, src="NOAA depth model"),
    "chandeleur": dict(ft=8, lo=4, hi=12, src="NOAA depth model"),
    "pelto": dict(ft=5, lo=5, hi=7, src="NOAA depth model"),
    "vermilion": dict(ft=6, lo=4, hi=8, src="NOAA depth model"),        # NOAA survey H11669: parts 5-10 ft
    "rigolets": dict(ft=13, lo=6, hi=28, src="NOAA depth model"),
    "marshisland": dict(ft=10, lo=3, hi=17, src="NOAA depth model"),
    "shellbeach": dict(ft=8, lo=8, hi=9, src="NOAA depth model"),
    "goldenmeadow": dict(ft=3, lo=2, hi=4, src="NOAA depth model"),
    "fourleague": dict(ft=5, lo=4, hi=6, src="NOAA depth model"),
    "tchefuncte": dict(ft=8, lo=5, hi=10, src="NOAA depth model"),      # Waterway Guide: 6-10 ft at Madisonville
    "chef": dict(ft=None, lo=7, hi=33, src="NOAA depth model"),         # the pass has deep scour holes
    "venice": dict(ft=6, lo=5, hi=10, src="NOAA depth model", note="river channel about 57 ft"),
    "palh": dict(ft=3, lo=2, hi=4, src="NOAA depth model", note="river channel about 75 ft"),
    "empire": dict(ft=1, lo=1, hi=3, src="NOAA depth model", note="river channel about 50 ft"),
    "myrtlegrove": dict(ft=3, lo=2, hi=4, src="NOAA depth model", note="river channel about 85 ft"),
    "gibeach": dict(ft=2, lo=1, hi=4, src="NOAA depth model", note="near shore"),
    "holly": dict(ft=5, lo=4, hi=8, src="NOAA depth model", note="near shore"),
    "rutherford": dict(ft=2, lo=2, hi=3, src="NOAA depth model", note="near shore"),
    # Published: USGS WRI 98-4243 (2,824 acres, 63,400 acre-ft, over half the lake 22.9 ft+); Louisiana Sportsman 20-30
    "bruin": dict(ft=22, lo=20, hi=30, src="published"),
    "concordia": dict(ft=None, lo=10, hi=15, src="published"),          # Louisiana Sportsman 10-15; Game & Fish ~10
    "povertypoint": dict(ft=7, lo=None, hi=None, src="published"),      # Game & Fish: 7.4 ft average
    "henderson": dict(ft=None, lo=6, hi=8, src="published", note="bayous and inlets"),   # Game & Fish
    "atch": dict(ft=5, lo=None, hi=None, src="published", note="Lake Fausse Pointe; canals 10-12 ft"),  # LDWF plan / La. Sportsman
    "pearl": dict(ft=5, lo=None, hi=None, src="published", note="swamp; deeper when the river is up"),  # OutdoorHub
    "whitelake": dict(ft=None, lo=4.5, hi=7, src="published"),         # USGS FS 2014-3080: 4.5 ft; older study ~7 ft
    "grandlake": dict(ft=7, lo=None, hi=None, src="published"),        # USGS FS 2013-3076
    # Coastal marsh: mostly channel depths or whole-estuary averages, labelled as such in "note"
    "houma": dict(ft=None, lo=11, hi=15, src="published", note="Houma Navigation Canal; the bayous are shallower"),  # USACE HNC report
    "mechant": dict(ft=None, lo=3, hi=10, src="published", note="Caillou (Sister) Lake"),          # 1-3 m, Caillou Lake study
    "lafitte": dict(ft=6, lo=None, hi=None, src="published", note="Lake Salvador; Barataria Waterway 4-11 ft"),
    # USGS (Snedden 2007): Breton Sound interior about 2.3 ft; NOAA NEI 1989: Breton/Chandeleur Sounds 8.1 ft
    "blackbay": dict(ft=None, lo=2, hi=8, src="published", note="shallow inside, deeper toward Breton Sound"),
    "delacroix": dict(ft=2, lo=None, hi=None, src="published", note="average for the whole Breton Sound estuary"),
    "hopedale": dict(ft=2, lo=None, hi=None, src="published", note="average for the whole Breton Sound estuary"),
    "leeville": dict(ft=None, lo=23, hi=27, src="published", note="Bayou Lafourche channel near Fourchon; the marsh is much shallower"),
    "intracoastal": dict(ft=12, lo=None, hi=None, src="published", note="Intracoastal Waterway channel; the marsh is much shallower"),
    "decade": dict(ft=None, lo=2, hi=5, src="local knowledge"),
    # LDWF Spring Bayou plan 2021: water-quality profiles reach 1-3 m at its three stations
    "springbayou": dict(ft=None, lo=3, hi=10, src="published", note="LDWF water-quality profiles"),        # from the site owner, who fishes it
    "rockefeller": dict(ft=12, lo=None, hi=None, src="published", note="Freshwater Bayou Canal; the marsh ponds are much shallower"),
}

def depth_extra(spot):
    """depth_range ("3-13") and depth_note for spots in AREA_DEPTHS, else (None, None)."""
    a = AREA_DEPTHS.get(spot["id"])
    if not a:
        return None, None
    rng = f"{a['lo']}-{a['hi']}" if a.get("lo") is not None and a.get("hi") is not None and a["hi"] > a["lo"] else None
    if rng and a.get("ft") is None:
        rng += " only"            # no published typical value: the page shows the range alone (depth_ft is its midpoint)
    return rng, a.get("note")

def bottom_depth(spot, cache):
    """Water depth at a spot in feet and where it came from. A published depth in SPOTS wins;
    otherwise offshore spots are looked up once and kept in the station cache."""
    if spot.get("depth_ft") is not None:
        return spot["depth_ft"], "published"
    if spot["id"] in LAKE_AVG_DEPTH_FT:
        ft, src = LAKE_AVG_DEPTH_FT[spot["id"]]
        return ft, "lake average (LDWF)" if src == "LDWF" else "lake average"
    if spot["id"] in CHANNEL_DEPTH_FT:
        return CHANNEL_DEPTH_FT[spot["id"]], "channel"
    if spot["id"] in AREA_DEPTHS:
        a = AREA_DEPTHS[spot["id"]]
        ft = a["ft"] if a["ft"] is not None else round((a["lo"] + a["hi"]) / 2)
        return ft, "area " + a["src"]
    if not spot.get("marine"):                 # marsh, bays and bayous: a point value misleads
        return None, None
    key = ("depth", spot["id"])
    if key not in cache:
        m, src = depth_m(spot["lat"], spot["lon"])
        if m is None:
            log.warning("depth lookup failed for %s; will retry next run", spot["id"])
            return None, None
        cache[key] = [round(-m * 3.28084) if m < 0 else 0, src]
    v = cache[key]
    if not isinstance(v, (list, tuple)):        # older cache entries stored only the number
        v = [v, "ETOPO1 model"]
    return (v[0], v[1]) if v[0] else (None, None)

def kdpar_from_kd490(kd):
    """Kd(PAR) from Kd(490) (Morel et al. 2007)."""
    return 0.0864 + 0.884 * kd - 0.00137 / kd

def vis_from_kd490(kd):
    """Secchi depth in feet: about 1.7 / Kd(PAR) (Poole-Atkins)."""
    return min(100.0, 1.7 / max(kdpar_from_kd490(kd), 0.03) * 3.28084)

def vis_from_turbidity(fnu):
    """Secchi depth in feet from turbidity (FNU). Rough estuary relation: Kd(PAR) ~ 0.4 + 0.08 * FNU."""
    return min(15.0, 1.7 / (0.4 + 0.08 * max(fnu, 0)) * 3.28084)

def kd490_from_chl(chl):
    """Open-ocean Kd490 from chlorophyll (Morel et al. 2007). Not valid in muddy coastal water."""
    return 0.0166 + 0.0773 * chl ** 0.6715

def clarity_from_vis(vis_ft):
    return "Clear" if vis_ft >= 4 else "Stained" if vis_ft >= 1.5 else "Muddy"

def color_label(chl):
    """Human-friendly water-color tag from chlorophyll-a."""
    if chl is None:
        return None
    if chl < 1.0:
        return "Blue / clear"
    if chl < 2.5:
        return "Blue-green"
    if chl < 5.0:
        return "Green"
    if chl < 10.0:
        return "Green-brown"
    return "Brown / turbid"
