"""Month weights for map.html (LA_CREEL_MON) from two LDWF LA Creel data-query exports
(https://www.wlf.louisiana.gov/page/la-creel-data-query):
  LANDINGS.csv: Year, Month, Basin Name, Species Common Name, Activity, Landings (# of fish), RSE
  EFFORT.csv:   Year, Month, Basin Name, Activity, Effort (Angler trips), RSE
Catch per trip by month for each fish, with each basin's trips weighted by the share of that fish's catch it
holds, smoothed over neighbouring months (more for small samples), floored for fish present all year.
Several years of exports can be joined into one file each (keep one header row).
Flounder: map.html uses a curve fitted on 2022-2025 only (since the Oct 15-Nov 30 closure moved the season);
rebuild it from exports filtered to those years.
Prints per-trip profiles, then the weights to paste into LA_CREEL_MON."""
import csv,collections,sys
if len(sys.argv) != 3:
    sys.exit("usage: python3 scripts/lacreel_months.py LANDINGS.csv EFFORT.csv")
L, E = sys.argv[1], sys.argv[2]
num=lambda s:float(s.replace(",","")) if s.strip() else 0
MAP={"trout":["Spotted Seatrout"],"whitetrout":["Sand Seatrout","Silver Seatrout"],"redfish":["Red Drum"],"sheepshead":["Sheepshead"],
 "drum":["Black Drum"],"flounder":["Southern Flounder"],"mangrove":["Grey Snapper"],"vermilion":["Vermilion Snapper"],"catfish":["Blue Catfish","Channel Catfish","Flathead Catfish"],
 "bass":["Largemouth Bass"],"gar":["Alligator Gar","Spotted Gar"],"mahi":["Dolphin"],"yft":["Yellowfin Tuna"],"blackfin":["Blackfin Tuna"],"spanish":["Spanish Mackerel"],
 "cobia":["Cobia"],"pompano":["Florida Pompano"],"tripletail":["Tripletail"],"kingmack":["King Mackerel"],"wahoo":["Wahoo"],"jack":["Crevalle Jack"],"swordfish":["Swordfish"],
 "amberjack":["Greater Amberjack"],"whitebass":["White Bass"],
 "grouper":["Gag","Scamp","Red Grouper","Yellowedge Grouper","Snowy Grouper","Warsaw Grouper","Yellowfin Grouper","Yellowmouth Grouper",
            "Black Grouper","Misty Grouper","Marbled Grouper","Rock Hind","Red Hind","Speckled Hind"]}
NY=len({r["Year"] for r in csv.DictReader(open(E))})   # years in the export
eff=collections.defaultdict(float)            # (basin, month) -> trips per year
for r in csv.DictReader(open(E)): eff[(r["Basin Name"],int(r["Month"]))]+=num(r["Effort (Angler trips)"])/NY
lan=collections.defaultdict(float)            # (sp, basin, month) -> fish per year
for r in csv.DictReader(open(L)):
    for k,names in MAP.items():
        if r["Species Common Name"].strip() in names: lan[(k,r["Basin Name"],int(r["Month"]))]+=num(r["Landings (# of fish)"])/NY
basins=sorted({b for b,_ in eff})
print("trips/month (all basins):",[round(sum(eff[(b,m)] for b in basins)/1000) for m in range(1,13)],"k")
print("offshore trips/month:   ",[round(eff[("Offshore",m)]/1000,1) for m in range(1,13)],"k")
res={}
for k in MAP:
    tot={b:sum(lan[(k,b,m)] for m in range(1,13)) for b in basins};T=sum(tot.values())
    if T<=0: continue
    share={b:tot[b]/T for b in basins}
    cpue=[]
    for m in range(1,13):
        E_=sum(eff[(b,m)]*share[b] for b in basins);Lm=sum(lan[(k,b,m)] for b in basins);cpue.append(Lm/E_ if E_>0 else 0)
    mx=max(cpue);res[k]=[round(x/mx,2) for x in cpue]
    top=max(share,key=share.get)
    print(f"{k:11} {T:9,.0f}/yr  mostly {top[:12]:12} ({share[top]:.0%})  per-trip: {res[k]}")

# ---- month weights: smoothed per-trip catch, with a floor where the fish is present year-round
size={k:sum(lan[(k,b,m)] for b in basins for m in range(1,13)) for k in MAP}
RES={"trout","redfish","sheepshead","drum","flounder","bass","catfish","yft","blackfin"}
# mahi and gray snapper (mangrove) keep their researched curves in map.html: tested a year at a time on 2017-2025, the
# researched curves ranked the months better (research/experiments-2026-12.md, offshore O2)
# grouper, amberjack and jack crevalle joined in December 2026 (round 3: LA Creel curves ranked the months better in
# 7-9 of 9 held-out years). White bass is printed too, for the coastal-only curve beside bass and catfish in scoring.js.
KEEP=["trout","whitetrout","redfish","sheepshead","drum","flounder","bass","catfish","gar","yft","blackfin","cobia","tripletail","wahoo","swordfish",
      "grouper","amberjack","jack","whitebass"]
out={}
for k in KEEP:
    v=res[k];n=size[k];w=(.15,.7,.15) if n>50000 else (.25,.5,.25) if n>5000 else (.3,.4,.3)
    sm=[w[0]*v[(i-1)%12]+w[1]*v[i]+w[2]*v[(i+1)%12] for i in range(12)]
    fl=.25 if k in RES else .03
    mx=max(sm);sm=[max(x/mx,fl) for x in sm]
    out[k]=[round(round(x*20)/20,2) for x in sm]
    print(f" {k}:{out[k]},".replace(" 0.",".").replace("[0.","[.").replace(",0.",",."))
