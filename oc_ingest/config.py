"""Settings, the spot list and the USGS gauges assigned to each spot.

Part of the ingestion worker; see ingest.py for usage."""
import json, logging, os
from datetime import timezone


CONTACT = "https://github.com/Kenny-Powers-55-g/LA-Fishing"   # a project URL works; no personal email needed
APP = "la-fishing-prototype"
DB, OUT = "fishing.db", "latest.json"
STATUS_OUT = "status.json"
STATION_CACHE = "stations_cache.json"  # persists nearest USGS / buoy discoveries
STALE_MIN = 180          # readings older than this are treated as missing
WTEMP_HOLD_H = 6         # ...except a gauge's water temperature, kept this long when a run misses it (see collect)
GAUGE_SOURCES = ("usgs:", "coops:", "ndbc:")
WORKERS = int(os.environ.get("INGEST_WORKERS", "4"))   # spots fetched in parallel
# Trimmed: a key pasted into the GitHub secret with a line break after it was sent as an invalid header,
# so every request to the new USGS service failed and the job fell back to the retiring one.
USGS_KEY = (os.environ.get("USGS_API_KEY") or "").strip() or None
UTC = timezone.utc
log = logging.getLogger(APP)

def load_station_cache():
    try:
        with open(STATION_CACHE) as f:
            return json.load(f)
    except (OSError, json.JSONDecodeError):
        return {}

def save_station_cache(cache):
    # only persist the discovery keys (sites / buoys), not live readings
    out = {}
    for k, v in cache.items():
        if isinstance(k, tuple) and k and k[0] in ("sites", "sitesd", "nosites", "buoys", "depth", "mzone", "cstn", "ngrid", "wtemp", "storm", "azones"):
            # JSON keys must be strings
            out["|".join(str(x) for x in k)] = v
        elif k in ("buoys", "deadbuoys", "deadbuoys_t", "cstations", "launches_tried", "div_open", "satkept", "photo", "kdold", "tidepred", "chlold") and v:
            out[k] = v
    try:
        with open(STATION_CACHE + ".tmp", "w") as f:
            json.dump(out, f)
        os.replace(STATION_CACHE + ".tmp", STATION_CACHE)
    except OSError as e:
        log.warning("could not write station cache: %s", e)

def hydrate_station_cache(cache, disk):
    for k, v in (disk or {}).items():
        if k in ("buoys", "deadbuoys", "deadbuoys_t", "cstations", "launches_tried", "div_open", "satkept", "photo", "kdold", "tidepred", "chlold"):
            cache.setdefault(k, v)
            continue
        if "|" in k:
            parts = k.split("|")
            # ("sites", spot_id, pcode) or similar
            key = tuple(parts)
            cache.setdefault(key, [tuple(x) if isinstance(x, list) else x for x in v] if isinstance(v, list) else v)


# Water sources are tried in order, per metric. Station IDs were checked
# against NOAA/USGS listings; which products each one offers is NOT assumed:
# run `discover`, then trim this list.
SPOTS = [
    {"id": "calc", "name": "Calcasieu Lake", "lat": 29.88, "lon": -93.30,
     "water": [("coops", "8768094")], "tide": "8768094"},
    {"id": "barat", "name": "Barataria Bay (Grand Isle)", "lat": 29.27, "lon": -89.95,
     "water": [("coops", "8761724")], "tide": "8761724"},
    {"id": "venice", "river": "miss", "name": "Venice / Delta Marsh", "lat": 29.28, "lon": -89.35,
     "water": [("coops", "8760721"), ("coops", "8760922")], "tide": "8760922"},
    {"id": "pont", "river": "miss", "name": "Lake Pontchartrain", "lat": 30.15, "lon": -90.10,
     "water": [("coops", "8761927"), ("coops", "8761305")], "tide": "8761927"},
    {"id": "atch", "river": "atch", "name": "Atchafalaya Basin", "lat": 30.10, "lon": -91.60,
     "water": [("usgs", "07381515")], "tide": None},
    {"id": "verret", "river": "atch", "name": "Lake Verret", "lat": 29.95, "lon": -91.15,
     "water": [("usgs", "295610091110000"), ("usgs", "07381515")], "tide": None},
    # Houma area. Coordinates are approximate; inland spots have no listed gauge, so the
    # worker searches for the nearest USGS temperature and salinity stations by itself.
    {"id": "cocodrie", "name": "Cocodrie / Terrebonne Bay", "lat": 29.26, "lon": -90.66,
     "water": [("coops", "8762928")], "tide": "8762928"},
    {"id": "dulac", "name": "Dulac / Houma Navigation Canal", "lat": 29.39, "lon": -90.72,
     "water": [("coops", "8762928")], "tide": "8762928"},
    {"id": "fourchon", "name": "Port Fourchon / Belle Pass", "lat": 29.11, "lon": -90.20,
     "water": [("coops", "8762075"), ("coops", "8761724")], "tide": "8762075"},
    # Gulf beaches, fished from the surf: wave height from the NWS forecast grid counts here
    {"id": "gibeach", "name": "Grand Isle beach (surf)", "lat": 29.235, "lon": -90.00, "surf": True,
     "note": "Gulf-side beach and the state park; wade the troughs.",
     "water": [("coops", "8761724")], "tide": "8761724"},
    {"id": "elmers", "name": "Elmer's Island (surf)", "lat": 29.18, "lon": -90.08, "surf": True,
     "note": "Wildlife refuge beach west of Grand Isle; walk-in access.",
     "water": [("coops", "8761724")], "tide": "8761724"},
    {"id": "fourchonbeach", "name": "Fourchon Beach (surf)", "lat": 29.10, "lon": -90.21, "surf": True,
     "note": "Beach west of Belle Pass. Closed to the public: the port says it stays closed until a new bridge and beach repairs are done.",
     "water": [("coops", "8762075")], "tide": "8762075"},
    {"id": "houma", "river": "atch", "name": "Houma Bayous (Bayou Terrebonne)", "lat": 29.58, "lon": -90.72,
     "water": [], "tide": None},
    {"id": "palourde", "river": "atch", "name": "Lake Palourde", "lat": 29.70, "lon": -91.08,
     "water": [], "tide": None},
    # Offshore zones — approximate open-Gulf points (buoy/model data, not exact wrecks/rigs).
    # South of Houma / Terrebonne
    {"id": "off40", "name": "Offshore 40 mi (south of Houma)", "lat": 28.50, "lon": -90.60,
     "water": [], "tide": None, "marine": True},
    {"id": "off65", "name": "Offshore 65 mi (south of Houma)", "lat": 28.15, "lon": -90.60,
     "water": [], "tide": None, "marine": True},
    {"id": "off90", "name": "Offshore 90 mi (south of Houma)", "lat": 27.80, "lon": -90.60,
     "water": [], "tide": None, "marine": True},
    # West — Calcasieu / Sabine approach
    {"id": "off_west40", "name": "Offshore 40 mi (SW of Calcasieu)", "lat": 29.20, "lon": -93.60,
     "water": [], "tide": None, "marine": True},
    {"id": "off_west70", "name": "Offshore 70 mi (SW of Calcasieu)", "lat": 28.80, "lon": -93.80,
     "water": [], "tide": None, "marine": True},
    # Central — south of Barataria / Grand Isle
    {"id": "off_barat40", "name": "Offshore 40 mi (south of Grand Isle)", "lat": 28.70, "lon": -89.95,
     "water": [], "tide": None, "marine": True},
    {"id": "off_barat70", "name": "Offshore 70 mi (south of Grand Isle)", "lat": 28.25, "lon": -89.90,
     "water": [], "tide": None, "marine": True},
    # East — south of the Delta / Venice
    {"id": "off_delta40", "name": "Offshore 40 mi (south of Venice)", "lat": 28.70, "lon": -89.20,
     "water": [], "tide": None, "marine": True},
    {"id": "off_delta70", "name": "Offshore 70 mi (south of Venice)", "lat": 28.20, "lon": -89.10,
     "water": [], "tide": None, "marine": True},
    # Deep blue — ~100+ mi class for tuna/wahoo runs
    {"id": "off_deep", "name": "Deep blue (~110 mi south)", "lat": 27.40, "lon": -90.40,
     "water": [], "tide": None, "marine": True},
    # Named offshore spots. Positions are published approximate centers (WGS 84); check your
    # chart and depth finder on site. depth_ft, where given, is the published depth and
    # overrides the coarse depth model.
    {"id": "midlump", "name": "Midnight Lump (Sackett Bank)", "lat": 28.6375, "lon": -89.5568,
     "water": [], "tide": None, "marine": True, "depth_ft": 206,
     "note": "Salt-dome lump about 23 mi south-southwest of Southwest Pass. Crest near 206 ft, base near 360 ft. "
             "Known for tuna, wahoo, amberjack and snapper. Heavy ship traffic nearby."},
    {"id": "mc148", "name": "MC-148 Reef (Mississippi Canyon)", "lat": 28.7941, "lon": -89.1755,
     "water": [], "tide": None, "marine": True, "depth_ft": 451,
     "note": "LDWF artificial reef with a fish-attracting buoy, about 30 nautical miles south-southeast of Venice in 451 ft of water."},
    {"id": "bullwinkle", "name": "Bullwinkle (Green Canyon 65)", "lat": 27.8845, "lon": -90.9026,
     "water": [], "tide": None, "marine": True,
     "note": "Deepwater platform about 114 mi from Southwest Pass. Long run; tuna, wahoo and mahi around the structure."},
    {"id": "eflower", "name": "East Flower Garden Bank", "lat": 27.9095, "lon": -93.5974, "water": [],
     "tide": None, "marine": True, "depth_ft": 64,
     "note": "Coral reef bank in Flower Garden Banks National Marine Sanctuary, about 110 mi south of the Louisiana-Texas line. "
             "Crest near 64 ft. Sanctuary fishing rules apply: check them before you go."},
    {"id": "shipshoal", "name": "Ship Shoal (old lighthouse)", "lat": 28.9150, "lon": -91.0712,
     "water": [], "tide": None, "marine": True, "depth_ft": 11,
     "note": "Sand shoal with rigs south of Isles Dernieres. Water around the old lighthouse is 10 to 12 ft. "
             "Cobia, tripletail, king mackerel and specks on the rigs."},
    # Nearshore, scored with inshore species
    {"id": "swpass", "river": "miss", "name": "Southwest Pass jetties", "lat": 28.9056, "lon": -89.4289,
     "water": [("coops", "8760922")], "tide": "8760922",
     "note": "End of the Mississippi River's Southwest Pass. Bull reds and specks along the jetties; strong current and ship traffic."},
    # ---- Added spots. Coordinates are approximate centers. Coastal spots use the nearest NOAA tide
    # prediction station; where no NOAA water station is close, the worker finds the nearest USGS gauges.
    # Pontchartrain basin and the east side
    {"id": "borgne", "name": "Lake Borgne", "lat": 30.03, "lon": -89.6,
     "water": [("coops", "8761305")], "tide": "8761305"},
    {"id": "rigolets", "name": "Rigolets / Lake St. Catherine", "lat": 30.17, "lon": -89.74,
     "water": [], "tide": "8761402"},
    {"id": "chef", "name": "Chef Menteur Pass", "lat": 30.07, "lon": -89.8,
     "water": [], "tide": "8761487"},
    {"id": "maurepas", "name": "Lake Maurepas", "lat": 30.25, "lon": -90.5,
     "water": [], "tide": None},
    {"id": "shellbeach", "name": "Shell Beach / MRGO", "lat": 29.86, "lon": -89.68,
     "water": [("coops", "8761305")], "tide": "8761305"},
    {"id": "hopedale", "name": "Hopedale / Lake Robin", "lat": 29.82, "lon": -89.61,
     "water": [("coops", "8761305")], "tide": "8761305"},
    {"id": "delacroix", "river": "miss", "name": "Delacroix", "lat": 29.76, "lon": -89.79,
     "water": [("coops", "8761305")], "tide": "8761305"},
    {"id": "biloximarsh", "name": "Biloxi Marsh", "lat": 30.05, "lon": -89.35,
     "water": [], "tide": "8760668"},
    {"id": "chandeleur", "name": "Chandeleur Islands", "lat": 29.85, "lon": -88.85,
     "water": [], "tide": "8760172", "wl": "8761305",
     "note": "Remote barrier islands about 30 miles offshore. Open-water run: check the marine forecast."},
    {"id": "blackbay", "river": "miss", "name": "Black Bay / Breton Sound", "lat": 29.6, "lon": -89.55,
     "water": [], "tide": "8761108"},
    {"id": "palh", "river": "miss", "name": "Pointe a la Hache", "lat": 29.57, "lon": -89.8,
     "water": [], "tide": "8761431"},
    {"id": "empire", "river": "miss", "name": "Empire / Buras", "lat": 29.38, "lon": -89.6,
     "water": [], "tide": "8761115"},
    # Barataria basin
    {"id": "lafitte", "name": "Lafitte / Barataria", "lat": 29.67, "lon": -90.11,
     "water": [], "tide": "8761899"},
    {"id": "salvador", "name": "Lake Salvador", "lat": 29.75, "lon": -90.27,
     "water": [("coops", "8762482")], "tide": "8761899"},
    {"id": "cataouatche", "name": "Lake Cataouatche", "lat": 29.83, "lon": -90.23,
     "water": [], "tide": "8761899"},
    {"id": "allemands", "name": "Lac des Allemands", "lat": 29.92, "lon": -90.57,
     "water": [], "tide": None, "fresh": True},
    {"id": "myrtlegrove", "river": "miss", "name": "Myrtle Grove", "lat": 29.63, "lon": -89.94,
     "water": [], "tide": "8761899"},
    {"id": "leeville", "name": "Leeville / Bayou Lafourche", "lat": 29.25, "lon": -90.21,
     "water": [], "tide": "8762084"},
    {"id": "goldenmeadow", "name": "Golden Meadow / Catfish Lake", "lat": 29.38, "lon": -90.27,
     "water": [], "tide": "8762184"},
    # Terrebonne and the central coast
    {"id": "timbalier", "name": "Timbalier Bay", "lat": 29.15, "lon": -90.35,
     "water": [], "tide": "8762481", "wl": "8762075"},
    {"id": "pelto", "name": "Lake Pelto / Isles Dernieres", "lat": 29.07, "lon": -90.75,
     "water": [], "tide": "8763206", "wl": "8762075"},
    {"id": "pac", "name": "Pointe-aux-Chenes", "lat": 29.5, "lon": -90.56,
     "water": [], "tide": "8762525"},
    {"id": "decade", "name": "Lake Decade", "lat": 29.42, "lon": -90.92,
     "water": [], "tide": "8763843"},
    {"id": "mechant", "name": "Lake Mechant / Caillou Lake", "lat": 29.3, "lon": -90.95,
     "water": [], "tide": "8763535"},
    {"id": "fourleague", "river": "atch", "name": "Four League Bay", "lat": 29.3, "lon": -91.2,
     "water": [("coops", "8764314")], "tide": "8763843"},
    {"id": "atchbay", "river": "atch", "name": "Atchafalaya Bay / Wax Lake Delta", "lat": 29.5, "lon": -91.42,
     "water": [("coops", "8764227")], "tide": "8764227"},
    {"id": "vermilion", "river": "atch", "name": "Vermilion Bay (Cypremort Point)", "lat": 29.72, "lon": -91.87,
     "water": [], "tide": "8765251"},
    {"id": "marshisland", "name": "Marsh Island / Southwest Pass", "lat": 29.6, "lon": -92.0,
     "water": [], "tide": "8765551", "wl": "8766072"},
    {"id": "intracoastal", "name": "Intracoastal City / Vermilion River", "lat": 29.78, "lon": -92.16,
     "water": [], "tide": "8765785"},
    # Southwest
    {"id": "whitelake", "name": "White Lake", "lat": 29.73, "lon": -92.5,
     "water": [], "tide": None, "fresh": True},
    {"id": "rockefeller", "name": "Rockefeller Refuge / Grand Chenier", "lat": 29.72, "lon": -92.8,
     "water": [], "tide": "8766941"},
    {"id": "grandlake", "name": "Grand Lake / Mermentau River", "lat": 29.9, "lon": -92.8,
     "water": [], "tide": None, "fresh": True},
    {"id": "cameron", "name": "Cameron Jetties", "lat": 29.765, "lon": -93.345,
     "water": [("coops", "8768094")], "tide": "8768094"},
    {"id": "holly", "name": "Holly Beach (surf)", "lat": 29.77, "lon": -93.46, "surf": True,
     "note": "Long, open beach west of Cameron, easy road access.",
     "water": [("coops", "8768094")], "tide": "8768094"},
    {"id": "rutherford", "name": "Rutherford Beach (surf)", "lat": 29.76, "lon": -93.12, "surf": True,
     "note": "Quiet beach east of Cameron at the end of Rutherford Beach Rd.",
     "water": [("coops", "8768094")], "tide": "8768094"},
    {"id": "lakecharles", "name": "Lake Charles / Prien Lake", "lat": 30.2, "lon": -93.26,
     "water": [("coops", "8767816")], "tide": "8767816"},   # not 8767961 (Bulk Terminal): reads ~6 F warmer than every gauge nearby
    {"id": "sabine", "name": "Sabine Lake", "lat": 29.85, "lon": -93.87,
     "water": [("coops", "8770475")], "tide": "8769858"},
    # Freshwater: south and central
    {"id": "henderson", "river": "atch", "name": "Henderson Lake", "lat": 30.33, "lon": -91.75,
     "water": [], "tide": None, "fresh": True},
    {"id": "falseriver", "name": "False River", "lat": 30.68, "lon": -91.45,
     "water": [], "tide": None, "fresh": True, "air_temp": True},   # nearest temperature gauge: the Mississippi at
                                                                    # Baton Rouge, 22 mi, 10-17 F colder than a lake Dec-Jun (2025)
    {"id": "tchefuncte", "name": "Tchefuncte River (Madisonville)", "lat": 30.4, "lon": -90.16,
     "water": [], "tide": "8761993", "fresh": True},
    {"id": "pearl", "name": "Pearl River / Honey Island Swamp", "lat": 30.35, "lon": -89.7,
     "water": [], "tide": None, "fresh": True},
    {"id": "springbayou", "name": "Spring Bayou", "lat": 31.13, "lon": -92.03,
     "water": [], "tide": None, "fresh": True},
    {"id": "kincaid", "name": "Kincaid Lake", "lat": 31.27, "lon": -92.62,
     "water": [], "tide": None, "fresh": True},
    {"id": "vernon", "name": "Vernon Lake", "lat": 31.18, "lon": -93.33,
     "water": [], "tide": None, "fresh": True},
    {"id": "concordia", "name": "Lake Concordia", "lat": 31.6, "lon": -91.55,
     "water": [], "tide": None, "fresh": True},
    {"id": "bruin", "name": "Lake Bruin", "lat": 31.95, "lon": -91.2,
     "water": [], "tide": None, "fresh": True},
    # Added Dec 2026: lakes with a USGS level gauge on the lake itself (positions checked on USGS aerial imagery)
    {"id": "anacoco", "name": "Anacoco Lake", "lat": 31.11, "lon": -93.37,
     "water": [], "tide": None, "fresh": True},
    {"id": "bundick", "name": "Bundick Lake", "lat": 30.7402, "lon": -93.0995,
     "water": [], "tide": None, "fresh": True, "air_temp": True},   # nearest temperature gauge: Ouiska Chitto Creek, 13 mi
    {"id": "nantachie", "name": "Nantachie Lake", "lat": 31.6222, "lon": -92.7819,
     "water": [], "tide": None, "fresh": True},
    {"id": "salinelake", "name": "Saline Lake (Natchitoches Parish)", "lat": 31.875, "lon": -92.905,
     "water": [], "tide": None, "fresh": True},
    {"id": "lakearthur", "name": "Lake Arthur / Mermentau River", "lat": 30.0653, "lon": -92.6818,
     "water": [], "tide": None, "fresh": True, "air_temp": True},   # nearest temperature gauge: coastal marsh stations, 25 mi
    # Added Dec 2026 without a gauge on the lake (no lake level; water temperature from the air, as at Kincaid).
    # Positions checked on the USGS topo map and aerial imagery.
    {"id": "chicot", "name": "Chicot Lake", "lat": 30.8138, "lon": -92.2735,
     "water": [], "tide": None, "fresh": True},
    {"id": "fausse", "name": "Lake Fausse Pointe", "lat": 30.014, "lon": -91.626,
     "water": [], "tide": None, "fresh": True, "air_temp": True},   # nearest temperature gauge: Vermilion Bay, 26 mi
    {"id": "larto", "name": "Larto Lake (Saline–Larto)", "lat": 31.359, "lon": -91.9395,
     "water": [], "tide": None, "fresh": True},
    {"id": "indiancreek", "name": "Indian Creek Reservoir", "lat": 31.11, "lon": -92.464,
     "water": [], "tide": None, "fresh": True},
    {"id": "cotile", "name": "Cotile Lake", "lat": 31.318, "lon": -92.736,
     "water": [], "tide": None, "fresh": True},
    {"id": "iatt", "name": "Iatt Lake", "lat": 31.575, "lon": -92.654,
     "water": [], "tide": None, "fresh": True},
    {"id": "sibley", "name": "Sibley Lake (Natchitoches)", "lat": 31.7565, "lon": -93.122,
     "water": [], "tide": None, "fresh": True},
    {"id": "turkeycreek", "name": "Turkey Creek Lake", "lat": 31.944, "lon": -91.771,
     "water": [], "tide": None, "fresh": True},
    {"id": "stjoseph", "name": "Lake St. Joseph", "lat": 32.037, "lon": -91.2095,
     "water": [], "tide": None, "fresh": True},
    # Freshwater: north
    {"id": "toledo", "name": "Toledo Bend", "lat": 31.4, "lon": -93.7,
     "water": [], "tide": None, "fresh": True},
    {"id": "blacklake", "name": "Black Lake / Clear Lake", "lat": 31.95, "lon": -93.0,
     "water": [], "tide": None, "fresh": True},
    {"id": "caney", "name": "Caney Creek Reservoir", "lat": 32.22, "lon": -92.5,
     "water": [], "tide": None, "fresh": True},
    {"id": "bistineau", "name": "Lake Bistineau", "lat": 32.4, "lon": -93.4,
     "water": [], "tide": None, "fresh": True},
    {"id": "crosslake", "name": "Cross Lake", "lat": 32.5, "lon": -93.83,
     "water": [], "tide": None, "fresh": True},
    {"id": "caddo", "name": "Caddo Lake", "lat": 32.7, "lon": -93.95,
     "water": [], "tide": None, "fresh": True},
    {"id": "claiborne", "name": "Lake Claiborne", "lat": 32.73, "lon": -92.92,
     "water": [], "tide": None, "fresh": True},
    {"id": "darbonne", "name": "Lake D'Arbonne", "lat": 32.72, "lon": -92.35,
     "water": [], "tide": None, "fresh": True},
    {"id": "ouachita", "name": "Ouachita River (Monroe)", "lat": 32.5, "lon": -92.12,
     "water": [], "tide": None, "fresh": True},
    {"id": "povertypoint", "name": "Poverty Point Reservoir", "lat": 32.53, "lon": -91.49,
     "water": [], "tide": None, "fresh": True},
    {"id": "grandbayou", "name": "Grand Bayou Reservoir", "lat": 32.004, "lon": -93.254,
     "water": [], "tide": None, "fresh": True},
    {"id": "cypressbayou", "name": "Cypress–Black Bayou Lakes (Benton)", "lat": 32.6626, "lon": -93.671,
     "water": [], "tide": None, "fresh": True},
    {"id": "providence", "name": "Lake Providence", "lat": 32.8208, "lon": -91.202,
     "water": [], "tide": None, "fresh": True},
    {"id": "bussey", "name": "Bussey Brake", "lat": 32.864, "lon": -91.938,
     "water": [], "tide": None, "fresh": True, "air_temp": True},   # nearest temperature gauge: Bayou Bartholomew, 4 mi
    {"id": "wallace", "name": "Wallace Lake", "lat": 32.322, "lon": -93.7,
     "water": [], "tide": None, "fresh": True},
    {"id": "bodcau", "name": "Bayou Bodcau Reservoir", "lat": 32.723, "lon": -93.4705,
     "water": [], "tide": None, "fresh": True},
    # Offshore grounds (approximate centers; check your chart)
    {"id": "off_mainpass", "name": "Main Pass rigs (east of the Delta)", "lat": 29.25, "lon": -88.75,
     "water": [], "tide": None, "marine": True},
    {"id": "off_westdelta", "name": "West Delta rigs", "lat": 28.95, "lon": -89.75,
     "water": [], "tide": None, "marine": True},
    {"id": "off_eugene", "name": "Eugene Island rigs", "lat": 28.6, "lon": -91.6,
     "water": [], "tide": None, "marine": True},
    {"id": "off_vermilion", "name": "Vermilion rigs", "lat": 28.8, "lon": -92.3,
     "water": [], "tide": None, "marine": True},
    {"id": "off_cameron", "name": "Cameron rigs (30 mi south)", "lat": 29.3, "lon": -93.3,
     "water": [], "tide": None, "marine": True},
    {"id": "ewing", "name": "Ewing Bank", "lat": 28.1, "lon": -91.03,
     "water": [], "tide": None, "marine": True,
     "note": "Offshore bank roughly 100 miles south of Morgan City. Position is approximate: check your chart."},
    {"id": "sonnier", "name": "Sonnier Bank", "lat": 28.33, "lon": -92.45,
     "water": [], "tide": None, "marine": True,
     "note": "Offshore bank roughly 100 miles south of Intracoastal City. Position is approximate: check your chart."},
    {"id": "off_mc_east", "name": "Mississippi Canyon deepwater (east)", "lat": 28.5, "lon": -88.3,
     "water": [], "tide": None, "marine": True},
]

# USGS gauges on the water itself at freshwater and swamp spots, for water level (rising, steady,
# falling) and, where one reports it, dissolved oxygen. Only gauges on the same lake or river are listed:
# a gauge on a different creek or lake miles away says little about the spot.
SPOT_GAUGES = {
    "verret": ["07381454"],                   # Belle River at Hwy 70 near Pierre Part (Lake Verret outlet)
    "palourde": ["07381600"],                 # Lower Atchafalaya River at Morgan City (level and oxygen)
    "maurepas": ["073802302"],                # Pass Manchac (the swamp oxygen sensor near Hope Canal reads swamp
                                              # water, routinely under 2 mg/L, not the open lake, so it isn't used)
    "henderson": ["302020091435700"],         # Lake Pelba at I-10 near Henderson
    "tchefuncte": ["07375230"],               # Tchefuncte River at Madisonville
    "pearl": ["02492600"],                    # Pearl River at Pearl River
    "springbayou": ["07383360"],              # Little River at Boggy Bayou Rd, east of Marksville
    "toledo": ["312914093422701"],            # Toledo Bend Reservoir near Negreet (lake elevation)
    "bistineau": ["07349250"],                # Lake Bistineau near Ringgold
    "crosslake": ["07344480"],                # Cross Lake at Shreveport
    "claiborne": ["07364840"],                # Lake Claiborne near Aycock
    "darbonne": ["07366364"],                 # Bayou D'Arbonne Lake at the dam
    "ouachita": ["07367005"],                 # Ouachita River at West Monroe
    "anacoco": ["08027700"],                  # Anacoco Lake near Leesville
    "bundick": ["08014881"],                  # Bundick Lake at the spillway near DeRidder
    "nantachie": ["07353520"],                # Nantachie Lake near Aloha
    "salinelake": ["07352150"],               # Saline Lake at the dam near Clarence
    "lakearthur": ["08012400"],               # Mermentau River at Lake Arthur
    "grandbayou": ["07352820"],               # Grand Bayou Reservoir at the spillway near Coushatta
    "cypressbayou": ["07349815"],             # Cypress Bayou Lake near Benton
}
for _s in SPOTS:
    _s.setdefault("gauges", SPOT_GAUGES.get(_s["id"], []))
