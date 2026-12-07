import fsfast as F, cv, features as X
F.PREFIX = "dump_"; F.DUMPS.clear()
X.ADOPT["trout"] = X.f5
lim = {"trout": lambda f, y: {**X.f5(f, y), "limits": ["divert"]}}
for f in ["trout", "redfish", "drum", "flounder", "sheepshead", "whitetrout"]:
    new = lim.get(f, X.ADOPT[f]); out = []; wins = 0
    for y in cv.TESTS:
        a = F.metrics(f, F.score(f, cv.p1(f, range(2014, y))), [y])["pooled"]
        b = F.metrics(f, F.score(f, new(f, range(2014, y))), [y])["pooled"]
        o = F.metrics(f, F.score(f, cv.p0(f, range(2014, y))), [y])["pooled"]
        wins += b > o; out.append(f"{y}: {o:+.2f}/{b:+.2f}")
    print(f"{f:10} v1/adopted by test year  " + "  ".join(out) + f"   adopted beats v1 in {wins}/9")
