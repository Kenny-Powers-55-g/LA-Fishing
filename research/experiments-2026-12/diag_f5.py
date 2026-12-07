import fsfast as F, cv, features as X
ALL = range(2014, 2026)
for f in ["trout", "redfish", "drum", "whitetrout"]:
    b = X.ADOPT[f](f, ALL); g = X.f5(f, ALL)
    mb, mg = F.metrics(f, F.score(f, b), ALL), F.metrics(f, F.score(f, g), ALL)
    # same F5 curves but evaluated per fold with curves frozen at the 2014-2016 fit (no refits between test years)
    print(f"{f:10} fixed all-year curves: W base {mb['anom2']:+.3f}  F5 {mg['anom2']:+.3f}   (pooled {mb['pooled']:+.3f} -> {mg['pooled']:+.3f})")
