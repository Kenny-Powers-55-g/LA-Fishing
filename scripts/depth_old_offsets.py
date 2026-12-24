# Measures scripts/depth_old_offsets.json. For each old BlueTopo survey (before 1970) in the tiles: the median of (modern survey depth - old depth) over
# pixels where the two meet (within 2 px, inside each z14 tile). Positive = the old survey reads too shallow.
import os, re, json, sys, collections, numpy as np
from PIL import Image
OUT = sys.argv[1]; diffs = collections.defaultdict(list); where = collections.defaultdict(set)
def key(n):
    m = re.search(r"\b([HFWD]\d{5})\b", n); return m.group(1) if m else None
for rid in sorted(os.listdir(OUT)):
    p = f"{OUT}/{rid}/sources.json"
    if not os.path.isfile(p): continue
    src = json.load(open(p))["sources"]
    old = np.zeros(256, bool); new = np.zeros(256, bool); okey = {}
    for i, s in enumerate(src):
        if not s: continue
        y = s.get("y") or 0
        if s.get("via") == "NOAA BlueTopo" and 1800 < y < 1970 and key(s["n"]): old[i] = True; okey[i] = key(s["n"])
        elif s.get("k") == "survey" and y >= 1990: new[i] = True
    if not old.any(): continue
    for x in os.listdir(f"{OUT}/{rid}/14"):
        for f in os.listdir(f"{OUT}/{rid}/14/{x}"):
            a = np.array(Image.open(f"{OUT}/{rid}/14/{x}/{f}")).astype(np.int32)
            m = a[..., 3] > 0; c = a[..., 2]; d = (a[..., 0] * 256 + a[..., 1]) / 10
            om = m & old[c]; nm = m & new[c]
            if not om.any() or not nm.any(): continue
            for dy in (-2, 0, 2):
                for dx in (-2, 0, 2):
                    if not (dx or dy): continue
                    A = om[max(0,dy):256+min(0,dy), max(0,dx):256+min(0,dx)]; B = nm[max(0,-dy):256+min(0,-dy), max(0,-dx):256+min(0,-dx)]
                    both = A & B
                    if not both.any(): continue
                    dO = d[max(0,dy):256+min(0,dy), max(0,dx):256+min(0,dx)][both]; dN = d[max(0,-dy):256+min(0,-dy), max(0,-dx):256+min(0,-dx)][both]
                    cO = c[max(0,dy):256+min(0,dy), max(0,dx):256+min(0,dx)][both]
                    for k in np.unique(cO):
                        sel = cO == k; diffs[okey[k]].extend((dN[sel] - dO[sel]).tolist()); where[okey[k]].add(rid)
res = {}
for k, v in sorted(diffs.items()):
    v = np.array(v); res[k] = {"n": int(len(v)), "median_ft": round(float(np.median(v)), 2), "iqr": [round(float(q), 2) for q in np.percentile(v, [25, 75])], "regions": sorted(where[k])}
json.dump(res, open(sys.argv[2], "w"), indent=1)
allv = np.concatenate([np.array(diffs[k]) for k in diffs]) if diffs else np.array([0])
print(f"{len(res)} old surveys meet modern ones; all pairs: n {len(allv)}, median {np.median(allv):.2f} ft, IQR {np.percentile(allv,25):.2f}..{np.percentile(allv,75):.2f}")
for k, r in sorted(res.items(), key=lambda t: -t[1]["n"])[:25]: print(k, r["n"], r["median_ft"], r["iqr"], ",".join(r["regions"]))
