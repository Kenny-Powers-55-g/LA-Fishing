import fsfast as F, features as X
ALL = range(2014, 2026)
rows = []
for f in F.FISHES:
    F.PREFIX = "dump_"; F.DUMPS.clear()
    v1 = F.metrics(f, F.score(f, {"closed_from": 2022} if f == "flounder" else {}), ALL)
    X.ADOPT["trout"] = X.f5
    want = X.ADOPT[f](f, ALL)
    w = F.metrics(f, F.score(f, want), ALL)
    F.PREFIX = "dumpnew_"; F.DUMPS.clear()
    nw = F.metrics(f, F.score(f, {"closed_from": 2022} if f == "flounder" else {}), ALL)
    print(f"{f:10} in-sample pooled rho: v1 page {v1['pooled']:+.3f} | intended (curves fit 2014-25) {w['pooled']:+.3f} | new page {nw['pooled']:+.3f}   W: {v1['anom2']:+.3f} / {w['anom2']:+.3f} / {nw['anom2']:+.3f}")
F.PREFIX = "dumpnew_"; F.DUMPS.clear()
D = F.dump("trout"); print("trout factors in new page:", [(x["key"], round(x["w"], 2)) for x in D.factors])
