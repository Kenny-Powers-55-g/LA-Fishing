"""Bull red drum in the SEAMAP bottom longline survey, Louisiana waters (88.8-94 W).

usage: python3 seamap_bullred_glm.py SEAMAPBLCSV_folder [out.json]

Negative binomial GLM of red drum per set (one set = ~100 hooks, ~1 h soak) on surface-temperature bins,
depth bins, longitude bands (as bullLonRR in map.html), month and year. Prints sample sizes and rate
ratios with 95% confidence intervals: the numbers behind the bull red temperature, depth, month and
longitude factors.
"""
import sys, json, numpy as np, pandas as pd, statsmodels.formula.api as smf, statsmodels.api as sm

D = sys.argv[1]
s = pd.read_csv(f"{D}/Station_Data.csv", low_memory=False)
c = pd.read_csv(f"{D}/Catch_Data.csv", low_memory=False)
s["DATE"] = pd.to_datetime(s["DATE"]); s["yr"] = s.DATE.dt.year; s["mo"] = s.DATE.dt.month
s["lon"] = s.ENV_LON.fillna(s.HF1LON)
rd = c[c.GENUS.str.upper().eq("SCIAENOPS")].groupby("SID").size()
s["rd"] = s.SID.map(rd).fillna(0).astype(int)

d = s[(s.lon < -88.8) & (s.lon >= -94.0)].copy()
n_box, fish_box = len(d), int(d.rd.sum())
d["tempF"] = d.TEMPSUR * 9 / 5 + 32
d["depth_ft"] = d.DEPTH / 0.3048
d = d.dropna(subset=["tempF", "depth_ft"])
d = d[d.mo.between(3, 10)]
d["tbin"] = pd.cut(d.tempF, [0, 74, 80, 84, 200], right=False, labels=["<74", "74-80", "80-84", ">=84"])
d["dbin"] = pd.cut(d.depth_ft, [0, 50, 1e6], right=False, labels=["<50", ">=50"])
d["lband"] = pd.cut(d.lon, [-94.01, -93, -92, -90, -89.4, -88.79], right=False,
                    labels=["W of 93", "92-93", "central 90-92", "89.4-90", "E of 89.4"])
d["season"] = d.mo.map(lambda m: "Apr-May" if m in (4, 5) else "Sep-Oct" if m in (9, 10) else "Mar" if m == 3 else "Jun-Aug")

f = "rd ~ C(tbin, Treatment('<74')) + C(dbin, Treatment('<50')) + C(lband, Treatment('central 90-92')) + C(season, Treatment('Sep-Oct')) + C(yr)"
# estimate NB dispersion first, then fit the GLM with it
nb = smf.negativebinomial(f, d).fit(disp=0, maxiter=200)
alpha = float(nb.params["alpha"])
m = smf.glm(f, d, family=sm.families.NegativeBinomial(alpha=alpha)).fit()

def rr(prefix):
    out = {}
    for k in m.params.index:
        if k.startswith(prefix):
            lvl = k.split("[T.")[1].rstrip("]")
            lo, hi = np.exp(m.conf_int().loc[k])
            out[lvl] = dict(rr=round(float(np.exp(m.params[k])), 2), lo=round(float(lo), 2), hi=round(float(hi), 2),
                            p=round(float(m.pvalues[k]), 4))
    return out

cnt = lambda col: {str(k): dict(sets=int(v.size), fish=int(v.sum())) for k, v in d.groupby(col, observed=True).rd}
R = dict(box_sets=n_box, box_fish=fish_box, model_sets=len(d), model_fish=int(d.rd.sum()),
         years=[int(d.yr.min()), int(d.yr.max())], sources={k: int(v) for k, v in d.SOURCE.value_counts().items()},
         sets_with_reddrum=int((d.rd > 0).sum()), nb_alpha=round(alpha, 2),
         temp=dict(n=cnt("tbin"), rr=rr("C(tbin")), depth=dict(n=cnt("dbin"), rr=rr("C(dbin")),
         lon=dict(n=cnt("lband"), rr=rr("C(lband")), season=dict(n=cnt("season"), rr=rr("C(season")))
print(json.dumps(R, indent=1))
if len(sys.argv) > 2: json.dump(R, open(sys.argv[2], "w"), indent=1)
