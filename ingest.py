#!/usr/bin/env python3
"""
Louisiana fishing conditions: ingestion worker (prototype)

Pulls public data for each spot, normalizes it, stores history in SQLite and
writes latest.json in the shape the scoring page expects.

Sources
  NOAA CO-OPS   water temp, conductivity (-> salinity), wind, tide predictions
  USGS Water Data APIs (api.waterdata.usgs.gov)
                water temp, specific conductance (-> salinity), turbidity, gage height and lake
                elevation (-> level trend), dissolved oxygen, diversion flows
  Open-Meteo    wind, cloud cover, surface pressure (-> 3 hr trend), 10 days of air temperature
                (-> lake water temperature where there's no gauge), marine model
  NOAA CoastWatch ERDDAP
                Geo-polar Blended satellite sea temperature and temperature breaks, blended altimetry
                (-> Loop Current and eddy edges), satellite chlorophyll and water clarity
  NDBC buoys, NWS alerts, NWS forecast grid (wind, gusts, waves; surf height at beach spots)
  NWS NWPS      Mississippi and Atchafalaya river stage, forecast crest, flood levels

Usage (Python 3.9+, standard library only)
  python ingest.py discover     # list what each configured station really offers
  python ingest.py check-usgs   # test the USGS API (and your key) on one gauge
  python ingest.py check-map    # test the chart, depth and satellite map sources
  python ingest.py health       # check every data source, write health.md
  python ingest.py validate     # sanity-check latest.json before deploying
  python ingest.py once         # one pull, writes fishing.db + latest.json
  python ingest.py loop 30      # repeat every 30 minutes

USGS: the old waterservices.usgs.gov service slows down from Nov 16 2026, has
outages in Jan 2027 and shuts down Feb 22 2027. This worker uses the new
api.waterdata.usgs.gov service and only falls back to the old one if the new
one returns nothing. The new service limits requests without a key, so get a
free key at https://api.waterdata.usgs.gov/signup and set the environment
variable USGS_API_KEY (in GitHub: a repository secret of the same name).

Set CONTACT below. Check each API's terms (Open-Meteo's free tier is for
non-commercial use).
"""
import importlib, sys, types

import oc_ingest

# The worker lives in oc_ingest/, one module per group of data sources; this file is the entry point and
# re-exports every name, so `import ingest` and `python ingest.py ...` work as before.
# Load the modules in order. On importlib.reload(ingest), reload them too so settings read from the
# environment (USGS_API_KEY and the rest) are read again.
_MODS = []
for _name in oc_ingest.MODULES:
    _full = "oc_ingest." + _name
    _MODS.append(importlib.reload(sys.modules[_full]) if _full in sys.modules else importlib.import_module(_full))
_MODS = tuple(_MODS)
main = _MODS[-1].main


class _Ingest(types.ModuleType):
    """ingest.X reads X from the module that has it. Setting ingest.X (the tests swap in fake fetchers this way)
    sets it in every module that has X, including those that imported it, so the change reaches every caller."""

    def __getattr__(self, name):
        for m in () if name.startswith("__") else _MODS:
            if name in vars(m):
                return getattr(m, name)
        raise AttributeError(f"module 'ingest' has no attribute {name!r}")

    def __setattr__(self, name, value):
        hit = False
        for m in () if name.startswith("__") else _MODS:   # not __spec__, __file__... (set on reload)
            if name in vars(m):
                setattr(m, name, value)
                hit = True
        if not hit:
            super().__setattr__(name, value)

    def __dir__(self):
        return sorted(set(super().__dir__()).union(*(vars(m) for m in _MODS)))


sys.modules[__name__].__class__ = _Ingest

if __name__ == "__main__":
    main()
