import fsfast as F, cv, features as X
for f in F.FISHES:
    b, _ = cv.fc(f, X.ADOPT[f]); m, ch = cv.fc(f, X.f5)
    used = sum("monb" in c for c in ch.values())
    fin = X.f5(f, range(2014, 2026))
    print(f"{f:10} base FC {b['pooled']:+.3f} W {b['anom2']:+.3f} | F5 FC {m['pooled']:+.3f} ({m['pooled'] - b['pooled']:+.3f}) "
          f"W {m['anom2']:+.3f} ({m['anom2'] - b['anom2']:+.3f}) seasons {b['seasons']:+.3f}->{m['seasons']:+.3f} "
          f"| basin curves chosen in {used}/9 folds | final w {fin.get('w')} basin curves {'monb' in fin}", flush=True)
