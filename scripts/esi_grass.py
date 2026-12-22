"""Build grass.json (the map's "Grass beds" layer) from NOAA's Environmental Sensitivity Index atlas for
Louisiana, 2014 (BENTHIC_LAYER). Map only: nothing here feeds the scores. Run by hand; the atlas doesn't change.

    curl -O https://response.restoration.noaa.gov/sites/default/files/esimaps/gisdata/Louisiana_2014_GDB.zip
    unzip Louisiana_2014_GDB.zip            # Louisiana_ESI_2013.gdb (about 360 MB zipped)
    pip install pyogrio shapely
    python3 scripts/esi_grass.py Louisiana_ESI_2013.gdb grass.json

BENTHIC_LAYER's RARNUM links each polygon to the BIOFILE table: 233000161 is submerged aquatic vegetation and
233000162 seagrass. Both outlines come from the USFWS National Wetlands Inventory (source 233000121, about 2008)
and cover only east of 90.07 W (Biloxi Marsh, Chandeleur Sound and the islands). The atlas's oyster reefs are left
out (habitat.json has LDWF's own layer, which contains them), and so is its deep-sea coral layer, which is a
predicted-habitat model (Kinlan et al. 2013), not observed coral."""
import json, sys
import pyogrio, shapely

KINDS = {"233000161": "Submerged grass beds", "233000162": "Seagrass"}
TOL = 0.0001          # degrees, about 10 m

def main(gdb, out):
    meta, _, geom, fields = pyogrio.raw.read(gdb, layer="BENTHIC_LAYER")[:4]
    rar = fields[list(meta["fields"]).index("RARNUM")]
    shapes = shapely.from_wkb(geom)
    beds = []
    for code, label in KINDS.items():
        merged = shapely.union_all([shapes[i] for i, r in enumerate(rar) if str(r) == code])
        merged = shapely.simplify(merged, TOL, preserve_topology=True)
        parts = getattr(merged, "geoms", [merged])
        polys = []
        for p in parts:
            if p.is_empty or p.geom_type != "Polygon":
                continue
            rings = [p.exterior] + list(p.interiors)
            polys.append([[[round(y, 5), round(x, 5)] for x, y in r.coords] for r in rings])
        beds.append([label, polys])
    with open(out, "w") as fh:
        json.dump({"generated": "2014", "source": "NOAA ESI Louisiana 2014 (outlines: USFWS National Wetlands Inventory, about 2008)",
                   "beds": beds}, fh, separators=(",", ":"))
    print(out, sum(len(b[1]) for b in beds), "polygons")

if __name__ == "__main__":
    main(*sys.argv[1:3])
