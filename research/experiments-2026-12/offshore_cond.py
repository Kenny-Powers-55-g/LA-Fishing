"""Turn offshore_history.json.gz (scripts/offshore_backfill.py) into the page's condition objects, the way ingest.py
builds them for "marine" spots, in the same layout as history/cond.json:  {spot: {basin, days, c: [condition]}}.

    python3 offshore_cond.py offshore_history.json.gz offshore_cond.json
"""
import gzip, json, math, sys

MISS_FLOW_NORMAL_KCFS = (581, 703, 865, 917, 868, 699, 498, 368, 262, 237, 277, 316)   # ingest.py
DEPTH_FT = {"midlump": 206, "mc148": 451, "eflower": 64, "shipshoal": 11}               # ingest.py SPOTS depth_ft

def kd490_from_chl(chl): return 0.0166 + 0.0773 * chl ** 0.6715                       # ingest.py
def kdpar_from_kd490(kd): return 0.0864 + 0.884 * kd - 0.00137 / kd
def vis_from_kd490(kd): return min(100.0, 1.7 / max(kdpar_from_kd490(kd), 0.03) * 3.28084)
def clarity_from_vis(v): return "Clear" if v >= 4 else "Stained" if v >= 1.5 else "Muddy"

def main(src, dst):
    H = json.load(gzip.open(src, "rt"))
    days = H["days"]; gulf = H.get("gulf_sla", {}); flow = H.get("miss_kcfs", {})
    out = {}
    for sid, s in H["spots"].items():
        C = []
        for i, d in enumerate(days):
            g = lambda k: s.get(k, [None] * len(days))[i]
            prev = lambda k: s.get(k, [None] * len(days))[i - 1] if i else None
            c = {"zone": "offshore", "spot": sid, "mon": int(d[5:7])}
            sat, mod = g("sst_f"), g("msst")
            if sat is not None: c["temp"] = round(sat)                 # a recent satellite reading beats the model
            elif mod is not None: c["temp"] = round(mod)
            if mod is not None and prev("msst") is not None: c["dtemp"] = round(mod - prev("msst"), 1)
            elif sat is not None and prev("sst_f") is not None: c["dtemp"] = round(sat - prev("sst_f"), 1)
            if g("sbreak") is not None: c["sbreak"] = round(g("sbreak"), 2)
            if g("ssh_edge") is not None: c["ssh_edge"] = g("ssh_edge")
            if g("sla") is not None and gulf.get(d) is not None: c["ssh_anom"] = round(g("sla") - gulf[d], 1)
            chl = g("chl")
            if chl is not None:
                c["chl"] = chl; v = vis_from_kd490(kd490_from_chl(chl))
                c["vis"] = round(v, 1) if v < 10 else round(v); c["clar"] = clarity_from_vis(v)
            if g("wave") is not None: c["wave"] = round(g("wave"), 1)
            if g("cur") is not None: c["cur"] = round(g("cur"), 1)
            if g("wind") is not None: c["wind"] = round(g("wind"))
            if g("rain") is not None: c["rain"] = g("rain")
            if g("air") is not None and prev("air") is not None: c["front"] = round(g("air") - prev("air"), 1)
            if flow.get(d) is not None: c["mflow"] = round(flow[d] / MISS_FLOW_NORMAL_KCFS[int(d[5:7]) - 1], 2)
            if sid in DEPTH_FT: c["bdepth"] = DEPTH_FT[sid]
            C.append(c)
        out[sid] = {"basin": "O", "days": days, "c": C}
    json.dump(out, open(dst, "w"))
    n = sum(len(v["c"]) for v in out.values())
    have = {k: sum(k in c for v in out.values() for c in v["c"]) / n for k in ("temp", "sbreak", "ssh_edge", "ssh_anom", "chl", "wave", "cur", "wind", "mflow")}
    print(f"{len(out)} spots, {n} spot-days; share of spot-days with each reading:", {k: round(v, 2) for k, v in have.items()})
    print("sources:", H["meta"].get("sources"), "missing pieces:", H["meta"].get("missing_pieces"))

if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
