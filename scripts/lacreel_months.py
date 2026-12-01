# Builds monthly landings profiles from an LA Creel data-query export (CSV: Year, Month, Basin Name,
# Species Common Name, Activity, Landings). Used to set LA_CREEL_MON in map.html. Usage: edit F below, run with python3.
import csv,collections,json,math,sys
import sys
F=sys.argv[1] if len(sys.argv)>1 else "gridResults.csv"
rows=list(csv.DictReader(open(F)))
num=lambda s:float(s.replace(",","")) if s.strip() else 0
MAP={"trout":["Spotted Seatrout"],"whitetrout":["Sand Seatrout","Silver Seatrout"],"redfish":["Red Drum"],"sheepshead":["Sheepshead"],
 "drum":["Black Drum"],"flounder":["Southern Flounder"],"mangrove":["Grey Snapper"],"vermilion":["Vermilion Snapper"],"catfish":["Blue Catfish","Channel Catfish","Flathead Catfish"],
 "bass":["Largemouth Bass"],"gar":["Alligator Gar","Spotted Gar"],"mahi":["Dolphin"],"yft":["Yellowfin Tuna"],"blackfin":["Blackfin Tuna"],"spanish":["Spanish Mackerel"],
 "cobia":["Cobia"],"pompano":["Florida Pompano"],"tripletail":["Tripletail"],"kingmack":["King Mackerel"],"wahoo":["Wahoo"],"jack":["Crevalle Jack"],
 "swordfish":["Swordfish"],"whitebass":["White Bass"],"bream":["Bluegill"],"chinquapin":["Redear Sunfish"],"crappie":["Crappie"],"snapper":["Red Snapper"],
 "amberjack":["Greater Amberjack"],"trigger":["Gray Triggerfish"],"grouper":["Gag","Scamp","Red Grouper","Yellowedge Grouper"],"striper":["Striped Bass","Hybrid Striped Bass"]}
yrs=sorted({r["Year"] for r in rows})
allm=[0]*12;sp=collections.defaultdict(lambda:[0]*12)
for r in rows:
    m=int(r["Month"])-1;v=num(r["Landings (# of fish)"]);allm[m]+=v
    for k,names in MAP.items():
        if r["Species Common Name"].strip() in names: sp[k][m]+=v
out={}
for k in MAP:
    raw=[x/len(yrs) for x in sp[k]];tot=sum(raw)*1
    if tot<=0: continue
    mx=max(raw);rn=[x/mx for x in raw]
    share=[raw[i]/allm[i]*len(yrs) for i in range(12)];ms=max(share);sn=[x/ms for x in share]
    out[k]={"per_year":round(sum(raw)),"raw":[round(x,2) for x in rn],"effort_adj":[round(x,2) for x in sn]}
json.dump(out,open("lacreel_profiles.json","w"),indent=1)  # written next to where you run it
print("all-species landings by month (effort proxy):",[round(x/max(allm),2) for x in allm])
for k,o in sorted(out.items(),key=lambda x:-x[1]["per_year"]):
    print(f"{k:11}{o['per_year']:>10,}/yr raw {o['raw']}\n{'':21}adj {o['effort_adj']}")
