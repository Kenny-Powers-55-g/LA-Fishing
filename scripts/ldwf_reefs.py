"""Build ldwf_reefs.json (the artificial reefs on the map) from LDWF's Louisiana Artificial Reef Program
coordinate lists ("Material Summary" PDFs for inshore, nearshore and offshore reefs). Map only: nothing here
feeds the scores. LDWF's site blocks automated downloads, so download the PDFs in a browser, then:

    pdftotext -layout Inshore-Material-Summary-02.19.25.pdf inshore.txt      # and nearshore, offshore
    python3 scripts/ldwf_reefs.py 2025-02-19 inshore.txt nearshore.txt offshore.txt > ldwf_reefs.json

Each structure (a platform jacket, a rubble pile, a reef-ball site) is one row with its own NAD83 position in
degrees and decimal minutes; the site name, water body or port, and depth are printed on the site's first row
only, so they carry down. EXTRA adds reefs announced since (MC-148, from LDWF's vicinity map). ingest.py merges
these into reefs.json ahead of NOAA's older copy (oc_ingest/places.py, _reefs)."""
import json, re, sys

COORD = re.compile(r"(\d{2})\s*[˚°⁰º]\s*(\d{1,2}\.\d+)\s*['’′]?\s+(\d{2,3})\s*[˚°⁰º]\s*(\d{1,2}\.\d+)\s*['’′]?\s*$")
NAME_COL = 30          # site names start left of this column; continuation rows start far to the right

def parse(path, kind):
    rows, site = [], None
    for line in open(path, encoding="utf-8"):
        line = line.rstrip("\n").replace("‐", "-")
        m = COORD.search(line)
        if not m:
            continue
        lat = int(m[1]) + float(m[2]) / 60
        lon = -(int(m[3]) + float(m[4]) / 60)
        fields = [f.strip() for f in re.split(r"\s{2,}", line[:m.start()].strip()) if f.strip()]
        indent = len(line) - len(line.lstrip())
        if indent < NAME_COL and fields:
            site = {"name": fields[0], "kind": kind}
            if kind == "offshore":
                site["port"] = fields[1] if len(fields) > 1 else ""
                d = re.search(r"(\d+)\s*-?\s*ft", fields[2]) if len(fields) > 2 else None
                site["depth_ft"] = int(d[1]) if d else None
            else:
                site["water"] = fields[1] if len(fields) > 1 else ""
        if site is None:
            raise ValueError(f"{path}: coordinates before any site name: {line!r}")
        rows.append({**site, "structure": fields[-1] if fields else "", "lat": round(lat, 5), "lon": round(lon, 5)})
    return rows

# Reefs announced after the lists were printed (LDWF's map sheet for each, with the buoy position)
EXTRA = [{"name": "MC-148 Reef (Mississippi Canyon 148)", "kind": "offshore", "port": "Venice", "depth_ft": None,
          "structure": "buoy", "lat": round(28 + 47.646 / 60, 5), "lon": round(-(89 + 10.527 / 60), 5)}]

def main(when, *paths):
    reefs = []
    for p in paths:
        kind = next((k for k in ("inshore", "nearshore", "offshore") if k in p.lower()), "offshore")
        reefs += parse(p, kind)
    reefs += [r for r in EXTRA if not any(abs(r["lat"] - x["lat"]) < .005 and abs(r["lon"] - x["lon"]) < .005 for x in reefs)]
    json.dump({"generated": when, "source": "LDWF Louisiana Artificial Reef Program coordinate lists", "reefs": reefs},
              sys.stdout, ensure_ascii=False, separators=(",", ":"))

if __name__ == "__main__":
    main(*sys.argv[1:])
