import fsfast as F, cv, features as X
F.PREFIX = "dump_"; F.DUMPS.clear()
X.ADOPT["trout"] = X.f5
ALL = range(2014, 2026)
for f in ["trout", "redfish", "drum"]:
    b, _ = cv.fc(f, X.ADOPT[f])
    lim = lambda f, yrs: {**X.ADOPT[f](f, yrs), "limits": ["divert"]}
    m, _ = cv.fc(f, lim)
    wb = F.metrics(f, F.score(f, X.ADOPT[f](f, ALL)), ALL)["anom2"]; wl = F.metrics(f, F.score(f, lim(f, ALL)), ALL)["anom2"]
    print(f"{f:8} base FC {b['pooled']:+.3f} W {b['anom2']:+.3f} | spillway as a limit: FC {m['pooled']:+.3f} ({m['pooled']-b['pooled']:+.3f}) W {m['anom2']:+.3f} ({m['anom2']-b['anom2']:+.3f}); all-year W {wb:+.3f} -> {wl:+.3f}")
D = F.dump("trout"); import numpy as np
v = D.V["divert"]; print("trout spot-days with the spillway factor:", int((~np.isnan(v)).sum()), " below .5 (limit bites):", int((v < .5).sum()))
