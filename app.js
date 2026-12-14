// The page and this file must come from the same deploy (the deploy stamps both with one build id). If a slow
// network hands over a fresh page with an older saved copy of this file, or the other way round, reload once.
{const OC_BUILD="__OC_BUILD__",m=document.querySelector('meta[name="oc-build"]'),pb=m&&m.content;
 if(pb&&pb!==OC_BUILD){let again=false;try{again=sessionStorage.getItem("oc-build-retry")===pb+"|"+OC_BUILD;if(!again)sessionStorage.setItem("oc-build-retry",pb+"|"+OC_BUILD)}catch(e){again=true}
  if(!again){location.reload();throw new Error("page and app.js are from different deploys; reloading")}}}
const trap=(v,[a,b,c,d])=>v<=a||v>=d?0:v<b?(v-a)/(b-a):v<=c?1:(d-v)/(d-c);
const E=m=>v=>m[v]??0;
// k = which reading the factor uses, w = weight, f = 0..1 sub-score, t = display text
const LIGHT=E({Dawn:1,Dusk:1,Daytime:.65,Night:.55});
const T=(v,u)=>(v>0?"+":"")+v+u;
// shared factors (k = reading used, w = weight, f = 0..1 sub-score, t = display text)
const trange={k:"trange",l:"Tide swing",w:1,f:v=>trap(v,[0.3,1.0,2.8,4]),t:v=>v+" ft"};
// Steady water is ordinary (70%); a gentle warming is best; a sharp drop shuts most fish down
const dtemp=w=>({k:"dtemp",l:"Water temp change (24h)",w,f:v=>v<=-8?0:v<-2?.7*(v+8)/6:v<=1?.7:v<=4?.7+.3*(v-1)/3:v<10?1-(v-4)/6:0,t:v=>T(v,"°F")});
// Air temperature change: a front that just passed (big drop) is bad, an ordinary day is neutral (65%),
// and warming ahead of a front is when the bite turns on
const front=w=>({k:"front",l:"Cold front (air temp 24h)",w,f:v=>v<=-25?0:v<-8?.65*(v+25)/17:v<=2?.65:v<=12?.65+.35*(v-2)/10:v<30?1-.35*(v-12)/18:.65,t:v=>T(v,"°F")});
const rain=(w,hi)=>({k:"rain",l:"Recent rain (48h)",w,f:v=>.85*trap(v,[-1,0,0.3,hi]),t:v=>v+" in"});
const NIGHT=E({Night:1,Dusk:1,Dawn:.9,Daytime:.7});
const light=(w,m=LIGHT)=>({k:"light",l:"Light (now)",w,f:m,t:v=>v});
const moon=w=>({k:"moon",l:"Moon (phase and solunar)",w,f:v=>v.s,t:v=>v.txt});
// Where we are in the cold-front cycle, and what the shrimp are doing this time of year
const fphase=w=>({k:"fphase",l:"Cold front timing",w,f:v=>v.s,t:v=>v.txt});
const shrimp=w=>({k:"shrimp",l:"Shrimp migration",w,f:v=>v.s,t:v=>v.txt});
// Time of year: 12 monthly weights, January first (fish that come and go with the seasons)
const MON=["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const seas=(w,m)=>({k:"mon",l:"Time of year",w,f:v=>m[v-1]??0,t:v=>MON[v-1]});
// One formatter, made once: building it on every call (once per scored hour per spot) cost about half a second at start-up
const MONTH_FMT=new Intl.DateTimeFormat("en-US",{timeZone:"America/Chicago",month:"numeric"}),monthOf=ts=>+MONTH_FMT.format(ts);
// Preferred depth band [too_shallow, good_low, good_high, too_deep] in feet
const depth=(w,band)=>({k:"depth",l:"Your depth",w,f:v=>trap(v,band),t:v=>v+" ft (pref "+band[1]+"–"+band[2]+")"});
// How deep the water is at an offshore spot (from the chart or depth model), for fish that need a depth of water
const bdepth=(w,band)=>({k:"bdepth",l:"Water depth here",w,f:v=>trap(v,band),t:v=>v.toLocaleString()+" ft of water"});
// Closed seasons. `closed` is the same dates every year: one window [[m,d],[m,d]] or a list of windows.
// `dated` (from SEASON_RULES, after the fish list) holds closures that are set one season at a time.
const CT_DAY=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Chicago"});
function closedNow(p,ts=Date.now()){
 if(p.dated){const day=CT_DAY.format(ts);for(const r of p.dated)if(day>=r.from&&day<=r.to)return`Closed season (${r.txt}). Release only. Verify with ${r.src}`}
 if(!p.closed)return null;const[,mo,da]=CT_DAY.format(ts).split("-").map(Number),n=mo*100+da;
 const wins=Array.isArray(p.closed[0][0])?p.closed:[p.closed];
 const inside=wins.some(([[a,b],[c,e]])=>{const from=a*100+b,to=c*100+e;return from<=to?n>=from&&n<=to:n>=from||n<=to});   // also handles Dec-Feb style closures
 return inside?`Closed season (${p.closedTxt}). Release only. Verify with ${p.closedSrc||"LDWF"}`:null}
// Offshore building blocks (ranges are starting guesses, not researched values)
const wave=w=>({k:"wave",l:"Wave height",w,f:v=>trap(v,[-1,0,2,6]),t:v=>v<1?"under 1 ft":v+" ft"});
const sbreak=w=>({k:"sbreak",l:"Temp break (satellite)",w,f:v=>.45+.55*trap(v,[0,.6,3,6]),t:v=>v+" °F/mi"});
const cur=(w,hi=3)=>({k:"cur",l:"Current speed",w,f:v=>trap(v,[-.1,.2,1.5,hi]),t:v=>v+" kt"});
const windO=w=>({k:"wind",l:"Wind",w,f:v=>trap(v,[-1,0,9,20]),t:v=>v+" mph"});
const presO=w=>({k:"pres",l:"Pressure trend",w,f:E({Falling:1,Steady:.75,Rising:.45}),t:v=>v});
// Water visibility in feet; good from `good` ft up (pelagics like clean blue water)
const visO=(w,good)=>({k:"vis",l:"Water visibility",w,f:v=>trap(v,[good*0.3,good,9999,10000]),t:v=>v+" ft"});
const SEV=/Gale|Storm|Hurricane|Tropical|Tornado|Hazardous Seas|Special Marine/i;
const offGate=c=>c.alerts&&SEV.test(c.alerts)?"Severe marine warning in effect: "+c.alerts.split("|").filter(x=>SEV.test(x)).join(", "):c.wave!=null&&c.wave>=8?`Seas too rough (${c.wave} ft waves)`:c.wind!=null&&c.wind>=30?`Wind too strong (${c.wind} mph)`:null;
const LIM="Season, size and bag limits change every year and differ in state and federal waters. Confirm with LDWF and NOAA Fisheries before you go.";
// Spots where an offshore fish is also caught from inshore waters (barrier islands, passes, beaches),
// and offshore spots shallow enough for inshore fish (Ship Shoal and the nearshore rigs)
const COAST=["chandeleur","barat","fourchon","timbalier","pelto","cameron","swpass","calc","cocodrie","blackbay","marshisland","gibeach","elmers","fourchonbeach","holly","rutherford"];
const NEAR=["shipshoal","off_westdelta","off_mainpass","off_eugene","off_vermilion","off_cameron"];
// Freshwater spots where spotted bass and striped or hybrid bass are actually found
const SPOT_BASS=["pearl","tchefuncte","ouachita","toledo","vernon","kincaid","caney","springbayou"];
const STRIPER=["toledo","claiborne","bruin","falseriver","tchefuncte","pearl","maurepas"];
const SP={
 redfish:{name:"Redfish",gate:c=>c.sal!=null&&c.sal<1&&c.trange==null?"Freshwater: redfish are not expected here":null,factors:[
  {k:"temp",l:"Water temp",w:2.5,f:v=>trap(v,[40,55,82,94]),t:v=>v+"°F"},
  {k:"tide",l:"Tide movement",w:3,f:E({Incoming:1,Outgoing:1,Slack:.15}),t:v=>v},
  {k:"wind",l:"Wind",w:2,f:v=>trap(v,[-1,0,9,20]),t:v=>v+" mph"},
  {k:"clar",l:"Water clarity",w:1.5,f:E({Clear:1,Stained:.6,Muddy:.2}),t:v=>v},
  {k:"sal",l:"Salinity",w:0.5,f:v=>.4+.6*trap(v,[-1,2,35,50]),t:v=>v+" ppt"},
  {k:"pres",l:"Pressure trend",w:1,f:E({Falling:1,Steady:.7,Rising:.35}),t:v=>v},
  {k:"trange",l:"Tide swing",w:1.5,f:v=>trap(v,[0.3,1.0,2.8,4]),t:v=>v+" ft"},
  dtemp(1),front(1),rain(1,3.5),light(1),moon(0.7),depth(1.5,[0,2,12,25])]},
 trout:{name:"Speckled Trout",gate:c=>c.sal!=null&&c.sal<2?"Too fresh for speckled trout":null,factors:[
  {k:"temp",l:"Water temp",w:3,f:v=>trap(v,[40,58,84,93]),t:v=>v+"°F"},
  {k:"sal",l:"Salinity",w:2.5,f:v=>trap(v,[2,8,32,42]),t:v=>v+" ppt"},
  {k:"tide",l:"Tide movement",w:2.5,f:E({Incoming:1,Outgoing:.9,Slack:.12}),t:v=>v},
  {k:"wind",l:"Wind",w:2,f:v=>trap(v,[-1,2,8,18]),t:v=>v+" mph"},
  {k:"clar",l:"Water clarity",w:2,f:E({Clear:1,Stained:.55,Muddy:.1}),t:v=>v},
  {k:"pres",l:"Pressure trend",w:1,f:E({Falling:.9,Steady:1,Rising:.5}),t:v=>v},
  {k:"trange",l:"Tide swing",w:1.5,f:v=>trap(v,[0.3,1.0,2.8,4]),t:v=>v+" ft"},
  dtemp(1),front(1.5),rain(2,2.5),light(1),moon(0.8),depth(1.5,[1,4,15,30])]},
 bass:{name:"Largemouth Bass",gate:c=>c.sal!=null&&c.sal>11?"Too salty for largemouth bass":null,factors:[
  {k:"temp",l:"Water temp",w:4,f:v=>trap(v,[40,58,86,97]),t:v=>v+"°F"},
  {k:"pres",l:"Pressure trend",w:2,f:E({Falling:1,Steady:.7,Rising:.3}),t:v=>v},
  {k:"sal",l:"Salinity",w:1.5,f:v=>trap(v,[-1,0,8,11.5]),t:v=>v+" ppt"},
  {k:"cloud",l:"Cloud cover",w:1,f:v=>.6+.4*trap(v,[-1,40,101,102]),t:v=>v+"%"},
  {k:"clar",l:"Water clarity",w:1,f:E({Clear:.85,Stained:1,Muddy:.45}),t:v=>v},
  {k:"wind",l:"Wind",w:1,f:v=>trap(v,[-1,2,9,20]),t:v=>v+" mph"},
  {k:"level",l:"Water level trend",w:2,f:E({Steady:1,Falling:.75,Rising:.45}),t:v=>v},
  dtemp(2),front(2),rain(1.5,4),light(1),moon(0.6),depth(1.2,[1,3,12,25])]},
 crab:{name:"Blue Crab",gate:c=>c.sal!=null&&c.sal<1&&c.trange==null?"Too fresh for blue crab":null,factors:[
  {k:"temp",l:"Water temp",w:2.5,f:v=>trap(v,[48,64,88,95]),t:v=>v+"°F"},
  {k:"sal",l:"Salinity",w:1.5,f:v=>trap(v,[-1,1,20,34]),t:v=>v+" ppt"},
  {k:"tide",l:"Tide movement",w:1.5,f:E({Incoming:1,Outgoing:1,Slack:.5}),t:v=>v},
  {k:"wind",l:"Wind",w:1,f:v=>trap(v,[-1,0,9,20]),t:v=>v+" mph"},
  {k:"trange",l:"Tide swing",w:1,f:v=>trap(v,[0.3,0.8,2.5,4]),t:v=>v+" ft"},
  dtemp(1),rain(1,3.5),moon(0.5),depth(1,[0,2,15,40])]},
 flounder:{name:"Flounder",closed:[[10,15],[11,30]],closedTxt:"Oct 15 – Nov 30",gate:c=>c.sal!=null&&c.sal<0.5?"Too fresh for flounder":null,factors:[
  {k:"temp",l:"Water temp",w:3,f:v=>trap(v,[48,60,88,96]),t:v=>v+"°F"},
  {k:"tide",l:"Tide movement",w:3,f:E({Incoming:.85,Outgoing:1,Slack:.15}),t:v=>v},
  {k:"sal",l:"Salinity",w:1.5,f:v=>trap(v,[0,4,26,38]),t:v=>v+" ppt"},
  {k:"clar",l:"Water clarity",w:2,f:E({Clear:1,Stained:.6,Muddy:.15}),t:v=>v},
  {k:"wind",l:"Wind",w:1,f:v=>trap(v,[-1,0,8,18]),t:v=>v+" mph"},
  {k:"trange",l:"Tide swing",w:1.5,f:v=>trap(v,[0.3,1.0,2.8,4]),t:v=>v+" ft"},
  light(1),moon(0.7),depth(2,[0,2,12,30])]},
 sheepshead:{name:"Sheepshead",gate:c=>c.sal!=null&&c.sal<1?"Too fresh for sheepshead":null,near:NEAR,factors:[
  {k:"temp",l:"Water temp",w:3,f:v=>trap(v,[42,52,82,95]),t:v=>v+"°F"},
  {k:"tide",l:"Tide movement",w:2,f:E({Incoming:1,Outgoing:1,Slack:.3}),t:v=>v},
  {k:"sal",l:"Salinity",w:1.5,f:v=>trap(v,[1,5,32,42]),t:v=>v+" ppt"},
  {k:"clar",l:"Water clarity",w:1,f:E({Clear:1,Stained:.7,Muddy:.35}),t:v=>v},
  {k:"wind",l:"Wind",w:2,f:v=>trap(v,[-1,0,10,22]),t:v=>v+" mph"},dtemp(1),front(1),depth(1.2,[2, 5, 20, 40])]},
 drum:{name:"Black Drum",gate:c=>c.sal!=null&&c.sal<1?"Too fresh for black drum":null,near:NEAR,factors:[
  {k:"temp",l:"Water temp",w:3,f:v=>trap(v,[40,50,80,94]),t:v=>v+"°F"},
  {k:"tide",l:"Tide movement",w:2,f:E({Incoming:1,Outgoing:1,Slack:.3}),t:v=>v},
  {k:"sal",l:"Salinity",w:1,f:v=>trap(v,[0.5,5,30,45]),t:v=>v+" ppt"},
  {k:"wind",l:"Wind",w:1,f:v=>trap(v,[-1,0,10,24]),t:v=>v+" mph"},
  {k:"clar",l:"Water clarity",w:1,f:E({Clear:.8,Stained:1,Muddy:.55}),t:v=>v},trange,rain(1,5),depth(1.2,[2, 4, 18, 35])]},
 crappie:{name:"Crappie",gate:c=>c.sal!=null&&c.sal>3?"Too salty for crappie":null,factors:[
  {k:"temp",l:"Water temp",w:4,f:v=>trap(v,[40,54,76,94]),t:v=>v+"°F"},
  {k:"pres",l:"Pressure trend",w:2,f:E({Falling:.85,Steady:.85,Rising:.55}),t:v=>v},
  {k:"wind",l:"Wind",w:2,f:v=>trap(v,[-1,0,7,18]),t:v=>v+" mph"},
  {k:"clar",l:"Water clarity",w:1,f:E({Clear:.8,Stained:1,Muddy:.35}),t:v=>v},
  {k:"level",l:"Water level trend",w:1,f:E({Steady:.85,Falling:.65,Rising:.55}),t:v=>v},front(2),dtemp(1),depth(1.2,[3, 6, 15, 30])]},
 catfish:{night:true,name:"Catfish",gate:c=>c.sal!=null&&c.sal>15?"Too salty for catfish":null,factors:[{k:"sal",l:"Salinity",w:1,f:v=>trap(v,[-1,0,6,14]),t:v=>v+" ppt"},
  {k:"temp",l:"Water temp",w:3,f:v=>trap(v,[36,50,86,97]),t:v=>v+"°F"},
  {k:"level",l:"Water level trend",w:2,f:E({Rising:1,Steady:.75,Falling:.5}),t:v=>v},
  {k:"clar",l:"Water clarity",w:1,f:E({Clear:.6,Stained:1,Muddy:1}),t:v=>v},
  {k:"wind",l:"Wind",w:1,f:v=>trap(v,[-1,0,10,24]),t:v=>v+" mph"},dtemp(1),light(1,NIGHT),depth(1.2,[3, 8, 25, 50])]},
 bream:{name:"Bream (Bluegill)",tip:"Bream bed in shallow, firm-bottom pockets from April to August, in waves every couple of weeks; many anglers look for beds around the full moon. Crickets, worms or small jigs under a light cork.",gate:c=>c.sal!=null&&c.sal>5.6?"Too salty for bream":null,factors:[
  {k:"temp",l:"Water temp",w:4,f:v=>trap(v,[50,68,86,96]),t:v=>v+"°F"},
  {k:"wind",l:"Wind",w:1.5,f:v=>trap(v,[-1,0,7,16]),t:v=>v+" mph"},
  {k:"clar",l:"Water clarity",w:1,f:E({Clear:1,Stained:.9,Muddy:.4}),t:v=>v},
  {k:"level",l:"Water level trend",w:1,f:E({Steady:1,Falling:.7,Rising:.6}),t:v=>v},
  {k:"pres",l:"Pressure trend",w:1,f:E({Falling:.9,Steady:1,Rising:.6}),t:v=>v},
  moon(1.5),light(1),front(1.5),dtemp(1),depth(1,[0,1,8,20]),seas(1.5,[.2,.3,.6,.9,1,1,1,.9,.7,.5,.3,.2])]},
 bullred:{near:NEAR,name:"Bull Redfish",tip:"Big spawning reds school at the passes, beachfronts and rigs near shore from late summer into fall. Heavy tackle, cracked crab or cut mullet on the bottom on a strong outgoing tide. Release the big ones carefully; check LDWF for the size limit.",gate:c=>c.sal!=null&&c.sal<4?"Bull reds school in salty water at the passes and beaches":null,factors:[
  {k:"temp",l:"Water temp",w:2,f:v=>trap(v,[46,60,84,93]),t:v=>v+"°F"},
  {k:"tide",l:"Tide movement",w:3,f:E({Outgoing:1,Incoming:.85,Slack:.12}),t:v=>v},
  {k:"trange",l:"Tide swing",w:2,f:v=>trap(v,[0.3,1.1,3,4.5]),t:v=>v+" ft"},
  {k:"wind",l:"Wind",w:2,f:v=>trap(v,[-1,0,14,24]),t:v=>v+" mph"},
  {k:"sal",l:"Salinity",w:1,f:v=>.35+.65*trap(v,[4,15,36,45]),t:v=>v+" ppt"},
  {k:"pres",l:"Pressure trend",w:1,f:E({Falling:1,Steady:.85,Rising:.6}),t:v=>v},
  moon(0.7),light(0.5),depth(1.5,[4,10,40,70]),seas(2,[.4,.35,.4,.45,.5,.55,.65,.85,1,1,.9,.6])]},
 spanish:{name:"Spanish Mackerel",tip:"Spanish run the beaches, passes and nearshore rigs in clean, salty water when it's above about 70°F. Small shiny spoons or Got-Cha plugs, fast retrieve, a light wire or heavy fluoro leader.",gate:c=>c.sal!=null&&c.sal<15?"Spanish mackerel need clean, salty water":null,near:NEAR,factors:[
  {k:"temp",l:"Water temp",w:3,f:v=>trap(v,[65,71,88,94]),t:v=>v+"°F"},
  {k:"clar",l:"Water clarity",w:2.5,f:E({Clear:1,Stained:.45,Muddy:.05}),t:v=>v},
  {k:"sal",l:"Salinity",w:2,f:v=>trap(v,[14,20,38,42]),t:v=>v+" ppt"},
  {k:"tide",l:"Tide movement",w:1.5,f:E({Incoming:1,Outgoing:.9,Slack:.4}),t:v=>v},
  {k:"wind",l:"Wind",w:2,f:v=>trap(v,[-1,0,12,20]),t:v=>v+" mph"},
  light(1),depth(1,[3,6,30,60]),seas(1.5,[.05,.05,.1,.6,1,1,1,1,1,.7,.2,.05])]},
 pompano:{name:"Pompano",tip:"Pompano work the surf troughs and sandy beachfronts in clear, salty water, best in spring and fall runs. Small jigs (pompano jigs) bounced on the bottom or sand fleas and shrimp on a surf rig.",gate:c=>c.sal!=null&&c.sal<15?"Pompano need clear, salty water":null,near:NEAR,factors:[
  {k:"temp",l:"Water temp",w:3,f:v=>trap(v,[60,68,87,95]),t:v=>v+"°F"},
  {k:"clar",l:"Water clarity",w:2.5,f:E({Clear:1,Stained:.6,Muddy:.15}),t:v=>v},
  {k:"wind",l:"Wind",w:2,f:v=>trap(v,[-1,0,10,18]),t:v=>v+" mph"},
  {k:"tide",l:"Tide movement",w:1.5,f:E({Incoming:1,Outgoing:.8,Slack:.4}),t:v=>v},
  {k:"sal",l:"Salinity",w:1.5,f:v=>trap(v,[15,24,38,45]),t:v=>v+" ppt"},
  light(0.7),depth(1,[1,3,12,25]),seas(1.5,[.1,.2,.7,1,1,.7,.6,.6,.8,1,.8,.3])]},
 yft:{name:"Yellowfin Tuna",zone:"offshore",gate:offGate,factors:[sbreak(2),visO(1.5,30),
  {k:"temp",l:"Sea temp",w:3,f:v=>trap(v,[66,72,86,92]),t:v=>v+"°F"},wave(2),windO(1),cur(1),presO(1),dtemp(1),light(1)]},
 mahi:{name:"Mahi-Mahi",zone:"offshore",gate:offGate,factors:[sbreak(2),visO(1.5,25),
  {k:"temp",l:"Sea temp",w:3,f:v=>trap(v,[66,74,85,90]),t:v=>v+"°F"},wave(2),windO(1),presO(1),dtemp(1),light(1),depth(1.5,[20,40,150,300])]},
 wahoo:{name:"Wahoo",zone:"offshore",gate:offGate,factors:[sbreak(2),visO(1.5,30),
  {k:"temp",l:"Sea temp",w:3,f:v=>trap(v,[65,70,84,90]),t:v=>v+"°F"},wave(2),windO(1),cur(1),light(1),depth(1.5,[40,60,200,400])]},
 snapper:{name:"Red Snapper",zone:"offshore",note:LIM,gate:offGate,factors:[
  {k:"temp",l:"Sea temp",w:0.7,f:v=>trap(v,[54,64,90,95]),t:v=>v+"°F"},wave(3),windO(2),cur(2,2.5),presO(1),depth(2,[25,50,300,480])]},
 amberjack:{name:"Amberjack",zone:"offshore",closed:[[[1,1],[8,31]],[[11,1],[12,31]]],closedTxt:"Jan 1 – Aug 31 and Nov 1 – Dec 31; open Sept 1 – Oct 31 until the catch target is reached (LDWF 2026 regulations)",closedSrc:"NOAA Fisheries and LDWF",note:LIM,gate:offGate,factors:[
  {k:"temp",l:"Sea temp",w:1,f:v=>trap(v,[58,64,86,92]),t:v=>v+"°F"},wave(3),windO(2),cur(2,2.5),light(1),depth(2,[50,80,250,400])]},
 kingmack:{name:"King Mackerel",zone:"offshore",gate:offGate,factors:[sbreak(1),visO(1,15),
  {k:"temp",l:"Sea temp",w:3,f:v=>trap(v,[64,70,87,93]),t:v=>v+"°F"},wave(2),windO(1),light(1),front(1),depth(1.5,[15,30,100,200])]},
 cobia:{name:"Cobia",zone:"offshore",gate:offGate,coast:COAST,factors:[visO(1.5,6),{k:"cloud",l:"Cloud cover",w:1,f:v=>.4+.6*trap(v,[-1,0,40,100]),t:v=>v+"%"},
  {k:"temp",l:"Sea temp",w:3,f:v=>trap(v,[64,70,87,93]),t:v=>v+"°F"},
  wave(2),windO(1.5),cur(1,2.5),presO(1),light(1),front(1),depth(1.5,[15,30,120,250])]},
 tripletail:{name:"Tripletail",zone:"offshore",gate:offGate,coast:COAST,factors:[visO(1.5,4),{k:"cloud",l:"Cloud cover",w:1,f:v=>.4+.6*trap(v,[-1,0,40,100]),t:v=>v+"%"},
  {k:"temp",l:"Sea temp",w:3,f:v=>trap(v,[66,72,90,95]),t:v=>v+"°F"},
  wave(2.5),windO(1.5),cur(1),light(1),depth(1.5,[5,15,60,120])]},
 mangrove:{name:"Mangrove Snapper",zone:"offshore",note:LIM,gate:offGate,factors:[
  {k:"temp",l:"Sea temp",w:1.2,f:v=>trap(v,[58,68,92,96]),t:v=>v+"°F"},
  wave(3),windO(2),cur(1.5,2.5),presO(1),light(1),depth(2,[15,30,100,200])]},
 cubera:{name:"Cubera Snapper",zone:"offshore",note:LIM,tip:"Big cubera gather on deep and Delta rigs in summer, most of all in the week or so after the full moon. Live bait (big mullet, blue runners, lobster) on heavy tackle near the legs, often at dusk.",gate:offGate,factors:[
  {k:"temp",l:"Sea temp",w:1.2,f:v=>trap(v,[62,72,92,96]),t:v=>v+"°F"},
  wave(3),windO(2),cur(2,2.5),presO(1),depth(2,[40,60,180,300])]},
 blackfin:{name:"Blackfin Tuna",zone:"offshore",tip:"Blackfin hang around rigs in 150 to 600 ft, especially at first light and when shrimp boats are culling. Chum and freeline, or jig vertically around the legs.",gate:offGate,factors:[sbreak(1.5),visO(1.5,25),
  {k:"temp",l:"Sea temp",w:3,f:v=>trap(v,[63,70,85,91]),t:v=>v+"°F"},wave(2),windO(1),cur(1),presO(1),light(1.5),moon(0.5),depth(2,[80,150,600,1500])]},
 grouper:{name:"Grouper",zone:"offshore",note:LIM+" Gag grouper is open only for a short window each year (September 1–30 in 2026), so outside it keep only red grouper and other open kinds. Gag, red and other groupers each have their own federal seasons and limits.",tip:"Grouper sit tight to hard bottom, reefs and rig bases. Heavy tackle and lock the drag so they can't reach the rocks; live bait or big cut bait on the bottom.",gate:offGate,factors:[
  {k:"temp",l:"Sea temp",w:0.5,f:v=>trap(v,[54,60,88,94]),t:v=>v+"°F"},wave(3),windO(2),cur(2,2),presO(1),light(0.5),depth(2,[50,80,300,450])]},
 // ---- Added fish. Like the ones above, the ranges are starting estimates, not researched values.
 tarpon:{name:"Tarpon",tip:"Tarpon show along the passes and beaches in the heat of summer, rolling on calm mornings. Big live baits or Coon Pop style lures drifted through the schools. Handle them in the water and release them quickly.",gate:c=>c.sal!=null&&c.sal<1?"Tarpon stay in saltier water near the passes":c.temp!=null&&c.temp<68?`Too cold for tarpon (${c.temp}°F): they show up when the water passes about 70°F`:null,factors:[
  {k:"temp",l:"Water temp",w:3,f:v=>trap(v,[72,78,89,94]),t:v=>v+"°F"},
  {k:"tide",l:"Tide movement",w:2,f:E({Incoming:1,Outgoing:1,Slack:.4}),t:v=>v},
  {k:"wind",l:"Wind",w:2.5,f:v=>trap(v,[-1,0,9,18]),t:v=>v+" mph"},
  {k:"clar",l:"Water clarity",w:1.5,f:E({Clear:1,Stained:.7,Muddy:.2}),t:v=>v},
  {k:"sal",l:"Salinity",w:0.5,f:v=>trap(v,[0,3,36,45]),t:v=>v+" ppt"},
  light(1),moon(0.8),depth(1,[5,10,40,80]),seas(2,[0,0,0,.1,.4,.8,1,1,.9,.5,.1,0])]},
 jack:{name:"Jack Crevalle",tip:"Jacks crash bait at the passes, jetties and beachfronts in warm water. Watch for birds and showering mullet; a big topwater or spoon thrown into the commotion gets hit. Bring heavy tackle.",gate:c=>c.sal!=null&&c.sal<2?"Jack crevalle stay in saltier water":null,factors:[
  {k:"temp",l:"Water temp",w:3,f:v=>trap(v,[60,72,88,94]),t:v=>v+"°F"},
  {k:"tide",l:"Tide movement",w:2.5,f:E({Incoming:1,Outgoing:1,Slack:.3}),t:v=>v},
  {k:"wind",l:"Wind",w:1.5,f:v=>trap(v,[-1,0,14,24]),t:v=>v+" mph"},
  {k:"sal",l:"Salinity",w:1,f:v=>trap(v,[2,8,36,42]),t:v=>v+" ppt"},
  {k:"clar",l:"Water clarity",w:1,f:E({Clear:1,Stained:.8,Muddy:.4}),t:v=>v},
  trange,light(1),depth(1,[3,6,30,60]),seas(1.5,[.1,.1,.3,.6,.9,1,1,1,1,.8,.4,.2])]},
 whitetrout:{night:true,name:"White Trout (Sand Trout)",tip:"White trout stack in deeper channels, passes and around lit docks, best in the cooler months. Small jigs or dead shrimp bounced on the bottom; they bite well at night under lights.",gate:c=>c.sal!=null&&c.sal<2?"Too fresh for white trout":null,factors:[
  {k:"temp",l:"Water temp",w:3,f:v=>trap(v,[48,60,88,96]),t:v=>v+"°F"},
  {k:"tide",l:"Tide movement",w:2.5,f:E({Incoming:1,Outgoing:1,Slack:.2}),t:v=>v},
  {k:"sal",l:"Salinity",w:1.5,f:v=>trap(v,[2,7,32,40]),t:v=>v+" ppt"},
  {k:"wind",l:"Wind",w:1.5,f:v=>trap(v,[-1,0,10,20]),t:v=>v+" mph"},
  {k:"clar",l:"Water clarity",w:1,f:E({Clear:1,Stained:.75,Muddy:.35}),t:v=>v},
  trange,light(1,NIGHT),depth(1.2,[6,10,35,60]),seas(1.5,[1,1,.9,.7,.5,.5,.5,.5,.6,.8,1,1])]},
 whitebass:{name:"White Bass",tip:"White bass run up rivers and creeks in late winter and spring, then school over open-water points and sandbars. Small jigs, spoons and inline spinners; find one and you have found a school.",gate:c=>c.sal!=null&&c.sal>3?"Too salty for white bass":null,factors:[
  {k:"temp",l:"Water temp",w:3.5,f:v=>trap(v,[44,54,72,88]),t:v=>v+"°F"},
  {k:"level",l:"Water level trend",w:2,f:E({Rising:1,Steady:.75,Falling:.5}),t:v=>v},
  {k:"clar",l:"Water clarity",w:1.5,f:E({Clear:.9,Stained:1,Muddy:.4}),t:v=>v},
  {k:"wind",l:"Wind",w:1.5,f:v=>trap(v,[-1,2,10,20]),t:v=>v+" mph"},
  {k:"pres",l:"Pressure trend",w:1,f:E({Falling:1,Steady:.7,Rising:.4}),t:v=>v},
  front(1.5),dtemp(1),light(1),depth(1,[3,6,20,35]),seas(1.5,[.6,.9,1,1,.7,.5,.5,.5,.6,.7,.6,.5])]},
 striper:{name:"Striped / Hybrid Bass",tip:"Stripers and hybrids chase shad in open water, most active at dawn, dusk and on overcast days when the water is cool. Watch for surfacing schools and gulls; live shad, spoons and swimbaits.",gate:c=>c.spot&&!STRIPER.includes(c.spot)?"Few or no striped or hybrid bass here":c.sal!=null&&c.sal>10?"Too salty here for stripers":null,factors:[
  {k:"temp",l:"Water temp",w:3.5,f:v=>trap(v,[42,54,75,86]),t:v=>v+"°F"},
  {k:"cloud",l:"Cloud cover",w:1,f:v=>.55+.45*trap(v,[-1,30,100,101]),t:v=>v+"%"},
  {k:"wind",l:"Wind",w:1.5,f:v=>trap(v,[-1,3,14,24]),t:v=>v+" mph"},
  {k:"pres",l:"Pressure trend",w:1.5,f:E({Falling:1,Steady:.8,Rising:.5}),t:v=>v},
  {k:"clar",l:"Water clarity",w:1,f:E({Clear:1,Stained:.9,Muddy:.4}),t:v=>v},
  front(1.5),dtemp(1),light(2),moon(0.6),depth(1.2,[8,15,40,70])]},
 spotbass:{name:"Spotted Bass",tip:"Spotted bass like clearer water, current and hard bottom: points, bluff banks and river bends. Smaller baits than for largemouth; finesse worms, small crankbaits and jigs.",gate:c=>c.spot&&!SPOT_BASS.includes(c.spot)?"Spotted bass are uncommon here; they live in clearer rivers, creeks and hill-country lakes":c.sal!=null&&c.sal>5?"Too salty for spotted bass":null,factors:[
  {k:"temp",l:"Water temp",w:4,f:v=>trap(v,[44,58,80,92]),t:v=>v+"°F"},
  {k:"clar",l:"Water clarity",w:2,f:E({Clear:1,Stained:.8,Muddy:.3}),t:v=>v},
  {k:"pres",l:"Pressure trend",w:2,f:E({Falling:1,Steady:.8,Rising:.45}),t:v=>v},
  {k:"level",l:"Water level trend",w:1.5,f:E({Steady:1,Falling:.8,Rising:.5}),t:v=>v},
  {k:"wind",l:"Wind",w:1,f:v=>trap(v,[-1,2,12,24]),t:v=>v+" mph"},
  {k:"cloud",l:"Cloud cover",w:0.8,f:v=>.6+.4*trap(v,[-1,40,101,102]),t:v=>v+"%"},
  dtemp(1.5),front(2),rain(1,3),light(1),depth(1.2,[3,6,20,35])]},
 chinquapin:{name:"Chinquapin (Redear)",tip:"Chinquapin bed a little deeper than bluegill, on shell and firm bottom, starting in March in south Louisiana and peaking in April; many anglers fish the full moons. Worms fished right on the bottom.",gate:c=>c.sal!=null&&c.sal>6?"Too salty for chinquapin":null,factors:[
  {k:"temp",l:"Water temp",w:4,f:v=>trap(v,[52,64,82,93]),t:v=>v+"°F"},
  {k:"wind",l:"Wind",w:1.5,f:v=>trap(v,[-1,0,10,20]),t:v=>v+" mph"},
  {k:"clar",l:"Water clarity",w:1,f:E({Clear:1,Stained:.9,Muddy:.4}),t:v=>v},
  {k:"level",l:"Water level trend",w:1,f:E({Steady:1,Falling:.7,Rising:.6}),t:v=>v},
  {k:"pres",l:"Pressure trend",w:1,f:E({Falling:.9,Steady:1,Rising:.6}),t:v=>v},
  moon(.75),light(1),front(1.5),dtemp(1),depth(1,[1,2,10,20]),seas(1.5,[.1,.2,.6,1,1,.8,.6,.5,.5,.4,.2,.1])]},
 choupique:{name:"Choupique (Bowfin)",tip:"Choupique hold in weedy, shallow backwater and bite all year; spring is best, when the males guard nests and hit anything near them. Cut bait, live bait or a spinnerbait slow-rolled along the grass; use strong line.",gate:c=>c.sal!=null&&c.sal>6?"Too salty for choupique":null,factors:[
  {k:"temp",l:"Water temp",w:2.5,f:v=>trap(v,[42,56,82,94]),t:v=>v+"°F"},
  {k:"level",l:"Water level trend",w:1.5,f:E({Rising:1,Steady:.9,Falling:.6}),t:v=>v},
  {k:"wind",l:"Wind",w:1,f:v=>trap(v,[-1,0,12,24]),t:v=>v+" mph"},
  {k:"clar",l:"Water clarity",w:.5,f:E({Clear:.8,Stained:1,Muddy:.9}),t:v=>v},
  dtemp(1),front(1.5),light(1.5),depth(1,[1,2,8,15])]},
 gar:{name:"Garfish",tip:"Gar bask near the surface on hot, calm, sunny days in slow water. Cut mullet or shad under a float, or a rope lure; give them time to run before you set the hook.",gate:c=>c.sal!=null&&c.sal>18?"Too salty for garfish here":null,factors:[
  {k:"temp",l:"Water temp",w:3.5,f:v=>trap(v,[58,72,92,98]),t:v=>v+"°F"},
  {k:"wind",l:"Wind",w:2,f:v=>trap(v,[-1,0,8,18]),t:v=>v+" mph"},
  {k:"cloud",l:"Cloud cover",w:1,f:v=>.55+.45*trap(v,[-1,0,50,101]),t:v=>v+"%"},
  {k:"level",l:"Water level trend",w:1,f:E({Steady:1,Rising:.8,Falling:.7}),t:v=>v},
  dtemp(1),front(1.5),light(1,E({Daytime:1,Dawn:.7,Dusk:.8,Night:.5})),depth(1,[2,4,15,30]),seas(1.5,[.1,.1,.3,.6,.9,1,1,1,.9,.6,.3,.1])]},
 gaspergou:{name:"Gaspergou (Freshwater Drum)",tip:"Gaspergou feed on the bottom in rivers and big lakes, often where there is current. Crawfish tails, worms or cut bait on a simple bottom rig.",gate:c=>c.sal!=null&&c.sal>8?"Too salty for gaspergou":null,factors:[
  {k:"temp",l:"Water temp",w:3,f:v=>trap(v,[48,62,84,94]),t:v=>v+"°F"},
  {k:"level",l:"Water level trend",w:2,f:E({Rising:1,Steady:.75,Falling:.55}),t:v=>v},
  {k:"clar",l:"Water clarity",w:1,f:E({Clear:.7,Stained:1,Muddy:.9}),t:v=>v},
  {k:"wind",l:"Wind",w:1,f:v=>trap(v,[-1,0,15,26]),t:v=>v+" mph"},
  dtemp(1),rain(1,5),light(.8),depth(1.2,[4,8,25,45])]},
 vermilion:{name:"Vermilion Snapper (Beeliner)",zone:"offshore",note:LIM,tip:"Beeliners school over hard bottom and around deeper rigs, usually higher in the water column than red snapper. Small hooks and small cut bait on a multi-hook rig.",gate:offGate,factors:[
  {k:"temp",l:"Sea temp",w:0.4,f:v=>trap(v,[52,60,92,96]),t:v=>v+"°F"},wave(3),windO(2),cur(2,2.5),presO(1),depth(2,[80,120,300,450])]},
 trigger:{name:"Gray Triggerfish",zone:"offshore",closed:[[[1,1],[2,29]],[[6,1],[7,31]]],closedTxt:"Jan 1 – end of Feb and Jun 1 – Jul 31",closedSrc:"LDWF and NOAA Fisheries",note:LIM,tip:"Triggerfish hang around rigs, reefs and wrecks and are expert bait thieves. Small, strong hooks with squid or cut bait, fished just above the structure.",gate:offGate,factors:[
  {k:"temp",l:"Sea temp",w:1.5,f:v=>trap(v,[56,64,86,92]),t:v=>v+"°F"},wave(3),windO(2),cur(2,2),presO(1),light(1,E({Daytime:1,Dawn:.8,Dusk:.7,Night:.15})),depth(2,[25,45,150,250])]},
 marlin:{name:"Blue Marlin",zone:"offshore",note:LIM+" Billfish have federal permit and reporting rules.",tip:"Blue marlin work the deep blue-water edges, rips and the big floating platforms in summer. Trolled lures or live tuna along temperature and color breaks.",gate:c=>offGate(c)||(c.temp!=null&&c.temp<72?`Too cold for blue marlin (${c.temp}°F)`:null),factors:[sbreak(2),visO(2,40),
  {k:"temp",l:"Sea temp",w:3,f:v=>trap(v,[76,81,88,92]),t:v=>v+"°F"},wave(2),windO(1),cur(1.5),presO(1),moon(1),
  seas(2,[.05,.05,.1,.3,.7,1,1,1,.9,.5,.1,.05])]},
 swordfish:{night:true,name:"Swordfish",zone:"offshore",note:LIM+" Swordfish need a federal HMS permit.",tip:"Swordfish are caught deep-dropping in daylight over 1,200 to 1,800 feet, or drifting baits at night near the surface. Calm seas and a manageable current matter most.",gate:offGate,factors:[
  {k:"temp",l:"Sea temp",w:0.5,f:v=>trap(v,[55,62,90,95]),t:v=>v+"°F"},wave(3.5),windO(2.5),cur(2.5,2.5),presO(1),moon(1.2)]}
};
// Seasons that are set one year at a time. The app can't learn about these by itself, so check LDWF and NOAA
// Fisheries each season and update this list (dates are inclusive, Central time). When a fish's last rule has
// passed it is treated as open again, and the fish's note still tells people to confirm.
const SEASON_RULES={
 // NOAA: 2026-27 recreational season Sept 1 - Oct 13, 2026; closed from Oct 14 until the 2027-28 season opens Sept 1, 2027
 amberjack:[{from:"2026-10-14",to:"2027-08-31",txt:"federal waters closed Oct 14, 2026 to Sept 1, 2027",src:"NOAA Fisheries and LDWF"}],
 // LDWF: closed Aug 9, 2026 at the state quota; two short reopenings in late August and September, then closed until the 2027 season
 snapper:[{from:"2026-09-08",to:"2027-12-31",txt:"Louisiana's 2026 season is over; closed until LDWF announces the 2027 season",src:"LDWF"}],
};
const SEASONS_CHECKED="2026-11-23";
for(const[k,r]of Object.entries(SEASON_RULES))if(SP[k])SP[k].dated=r;
// River level (share of flood stage, and trend) for spots fed by the Mississippi or Atchafalaya.
// High or rising river means fresh, muddy water for most fish; catfish don't mind rising water.
const RIVTR={Falling:.9,Steady:.85,Rising:.7};
const riv=(w,rise=.8)=>({k:"riv",l:"River level",w,f:v=>trap(v.pct,[-1,0,60,110])*(v.trend==="Rising"?rise:RIVTR[v.trend]??.95),t:v=>v.txt});
for(const[k,p]of Object.entries(SP))if((p.zone||"inshore")==="inshore")p.factors.push(riv(1.5,k==="catfish"?1:.8));
// Predicted tidal current at the nearest NOAA current station (knots, either direction). Fish at the
// passes feed when water moves; a dead slack or a ripping current is harder to fish.
const TCUR={bullred:[2,[.1,.8,2.6,4]],redfish:[1,[0,.4,2,3.5]],trout:[1,[0,.4,1.8,3]],flounder:[1,[0,.3,1.8,3]],
 sheepshead:[1,[0,.3,1.5,3]],drum:[.7,[0,.3,1.8,3.2]],spanish:[1,[.1,.5,2.5,4]],pompano:[.5,[0,.3,1.8,3]]};
for(const[k,[w,band]]of Object.entries(TCUR))SP[k].factors.push({k:"tcur",l:"Tidal current",w,f:v=>trap(v,band),t:v=>v+" kt"});
// Bottom oxygen: inside this summer's measured dead zone, bottom fish move off or shut down
// Floating sargassum (satellite): weedlines hold bait, mahi and tripletail. No weed nearby isn't a
// bad day (rigs and color changes still hold fish), so the floor is 0.5.
for(const[k,w]of[["mahi",1.5],["tripletail",1.5],["wahoo",.7],["cobia",.5]])SP[k].factors.push({k:"weed",l:"Weedlines (satellite)",w,f:v=>.5+.5*trap(v,[-1,0,8,40]),t:v=>v>=100?"none within 100 mi":v<=1?"right here":`about ${v} mi away`});
// Cold-front timing for every inshore fish; shrimp runs for the fish that chase shrimp
for(const[k,p]of Object.entries(SP))if((p.zone||"inshore")==="inshore")p.factors.push(fphase(k==="crab"?.6:k==="catfish"?.8:1.2));
for(const[k,w]of[["trout",1.5],["redfish",1],["flounder",1],["bullred",.7],["drum",.5]])SP[k].factors.push(shrimp(w));
for(const[k,w,band]of[["yft",1.2,[150,1000,20000,30000]],["blackfin",1,[25,60,3000,12000]],["wahoo",1,[60,150,8000,12000]],["mahi",1,[60,150,30000,40000]],
 ["marlin",2,[300,800,30000,40000]],["swordfish",2.5,[600,1100,6000,12000]],["kingmack",1,[8,20,300,800]],["grouper",1.5,[40,70,400,1000]],["trigger",2,[40,60,180,300]],
 ["snapper",1.5,[20,45,260,400]],["mangrove",1.5,[10,30,180,350]],["cubera",1.2,[30,50,320,500]],["vermilion",1.5,[50,90,300,450]],["amberjack",1.5,[40,70,350,600]]])SP[k].factors.push(bdepth(w,band));
// Deep-water fish can't be found over shallow water (and reef fish not over the abyss)
for(const[k,lo,hi,txt]of[["marlin",200,null,"Too shallow for blue marlin"],["swordfish",400,null,"Too shallow for swordfish"],["grouper",null,1200,"Too deep for the groupers you can target"],["trigger",null,400,"Too deep for triggerfish"]]){
 const g=SP[k].gate;SP[k].gate=c=>g(c)||(c.bdepth!=null&&(lo!=null&&c.bdepth<lo||hi!=null&&c.bdepth>hi)?`${txt} (${c.bdepth.toLocaleString()} ft of water)`:null)}
for(const k of["snapper","grouper","mangrove","cubera","amberjack","trigger"])SP[k].factors.push({k:"oxy",l:"Bottom oxygen",w:k==="snapper"?2:k==="amberjack"?.7:1,f:E({OK:1,Low:.15}),t:v=>v==="Low"?"Low (dead zone)":"OK"});
// Season guide (12 monthly weights, January first). Species with a time-of-year factor use its
// weights; the rest are a rough guide from general Louisiana fishing patterns, not a survey.
const SEASON={redfish:[.6,.6,.7,.8,.8,.8,.8,.8,.9,1,1,.8],trout:[.6,.6,.7,.9,1,1,.9,.8,.8,.9,1,.8],
 bass:[.5,.6,.9,1,1,.8,.7,.7,.8,.9,.8,.6],crab:[.2,.2,.4,.6,.8,1,1,1,.9,.7,.4,.2],flounder:[.3,.3,.5,.6,.7,.7,.7,.7,.9,1,1,.5],
 sheepshead:[1,1,1,.8,.6,.5,.5,.5,.6,.7,.8,1],drum:[1,1,1,.8,.6,.5,.5,.5,.6,.7,.8,.9],crappie:[.8,.9,1,.8,.6,.5,.5,.5,.6,.8,.9,.9],
 catfish:[.5,.5,.7,.9,1,1,1,1,.9,.8,.6,.5],yft:[.6,.6,.7,.8,.9,1,1,.9,.8,.8,.8,.7],mahi:[.08,.08,.25,.6,.95,1,1,.9,.75,.5,.2,.08],
 wahoo:[.8,.7,.6,.6,.6,.5,.5,.5,.6,.8,1,.9],snapper:[.5,.5,.6,.7,.9,1,1,.9,.8,.7,.6,.5],amberjack:[.6,.6,.7,.8,.8,.8,.8,.8,.8,.8,.7,.6],
 kingmack:[.1,.1,.2,.5,.8,1,1,1,.9,.6,.3,.1],cobia:[.05,.05,.4,1,1,.8,.7,.6,.5,.4,.1,.05],tripletail:[0,0,.1,.4,.8,1,1,1,.9,.5,.1,0],
 mangrove:[.3,.3,.4,.6,.8,1,1,1,.9,.7,.5,.3],cubera:[.3,.3,.4,.5,.7,1,1,1,.8,.6,.4,.3],blackfin:[.8,.8,.8,.8,.7,.6,.6,.6,.7,.8,.9,.9],
 grouper:[.7,.7,.7,.7,.7,.7,.7,.7,.7,.8,.8,.7],
 striper:[.85,.9,.95,.85,.7,.55,.45,.45,.6,.8,.95,.9],spotbass:[.7,.85,1,1,.85,.65,.6,.6,.7,.85,.85,.75],
 choupique:[.6,.75,.95,1,.9,.75,.7,.7,.75,.8,.75,.6],gaspergou:[.35,.4,.6,.85,1,1,.9,.85,.85,.75,.55,.4],
 vermilion:[.8,.8,.85,.9,1,1,1,1,1,.95,.9,.8],trigger:[.4,.4,.7,.9,1,.9,.8,.8,.9,.9,.7,.5],swordfish:[.9,.9,.9,.95,1,1,1,1,1,1,.95,.9]};
// Fish without a time-of-year factor of their own score with the guide above too. Fish that leave Louisiana
// waters for part of the year (cobia, tripletail, king mackerel, mahi, wahoo) weigh it heavily, so a warm
// November day doesn't rate them Excellent after they've gone; fish that stay all year weigh it lightly.
// Mahi weigh it most: they leave in winter even when the blue water stays warm
const SEASON_W={cobia:2.5,tripletail:2.5,kingmack:2.5,mahi:6,wahoo:2,yft:1.5,choupique:.8,vermilion:.5,trigger:1.5,swordfish:.5};
for(const[k,m]of Object.entries(SEASON))if(SP[k]&&!SP[k].factors.some(F=>F.k==="mon"))SP[k].factors.push(seas(SEASON_W[k]||1,m));
// ---- One weather event, counted once (species research, Nov 2026) ----
// Pressure trend, the air-temperature front, the water-temperature change and the front-cycle timing all
// respond to the same cold front. Studies find no reliable catch effect from the barometer itself, and the
// water-temperature change is the physical cause, so it keeps its weight and the others are capped. The same
// review found no catch-rate support for solunar tables, so the moon is a light touch (and, where there is some
// evidence, only in the months it applies). Tide stage, tide swing and tidal current are three views of one
// thing, so each weighs less, and a weak tide isn't treated as dead water. Light (time of day) follows each fish.
const PRES_IN=E({Falling:1,Steady:.85,Rising:.65}),PRES_OFF=E({Falling:.9,Steady:.85,Rising:.75});
const TRANGE_F=v=>.35+.65*trap(v,[0,.6,2.5,4]);
const TIDE=(o)=>E({Incoming:o.In??1,Outgoing:o.Out??1,Slack:o.Slack});
const LM=(o)=>E(o);
// Moonlight for night swordfishing: Gulf longline night catch rates are highest when the moon is under 25% lit
// (Orbesen et al. 2017, Fish. Bull.); tagged fish also sit deeper under a bright moon. By day it doesn't matter.
const illum=w=>({k:"moon",l:"Moonlight",w,f:v=>v.night?1-.4*v.illum:.8,t:v=>`${Math.round(v.illum*100)}% lit`});   // swordfish: darker nights fish better
const brightMoon=w=>({k:"moon",l:"Moonlight",w,f:v=>.75+.25*v.illum,t:v=>`${Math.round(v.illum*100)}% lit`});
const FPH_W={redfish:1.2,trout:1.2,crab:.8,catfish:.8,drum:.6,choupique:.6,gar:.6,pompano:.4,spanish:.6,sheepshead:.8};
// [weight] or [weight, f] for a reading; weight 0 removes it. "+" adds factors; "months" limits one to certain months.
const WX_TUNE={
 redfish:{tide:[2,TIDE({Out:1,In:.9,Slack:.45})],pres:[.25,E({Falling:1,Steady:.8,Rising:.6})],front:[.6],moon:[.15],light:[.7,LM({Dawn:1,Dusk:1,Daytime:.8,Night:.6})],riv:[1]},
 trout:{tide:[2,TIDE({In:1,Out:1,Slack:.3})],pres:[.25,E({Falling:1,Steady:.9,Rising:.7})],front:[.75],moon:[.15],light:[0],
  "+":[{...light(1,LM({Dawn:1,Dusk:1,Night:.75,Daytime:.55})),months:[6,7,8,9]},{...light(1,LM({Dawn:.75,Dusk:.85,Daytime:.9,Night:.45})),months:[12,1,2]},{...light(1),months:[3,4,5,10,11]}]},
 bass:{pres:[.25],front:[.5],moon:[.2]},
 spotbass:{pres:[.25],front:[.75]},
 crappie:{pres:[.25,E({Falling:.9,Steady:1,Rising:.7})],front:[.75],"+":[light(.8,LM({Dawn:1,Dusk:1,Night:.8,Daytime:.7}))]},
 crab:{tide:[1.5,TIDE({In:1,Out:1,Slack:.4})],moon:[.25],riv:[.7]},
 flounder:{tide:[2,TIDE({In:.85,Out:1,Slack:.25})],light:[1,LM({Dawn:1,Dusk:1,Daytime:.65,Night:.75})],moon:[.15],riv:[1]},
 sheepshead:{tide:[1.5,TIDE({In:1,Out:1,Slack:.5})],front:[0]},
 drum:{tide:[1.5,TIDE({In:1,Out:1,Slack:.5})]},
 bream:{moon:[0],front:[.75],pres:[.25],light:[1,LM({Dawn:1,Dusk:1,Daytime:.8,Night:.35})],"+":[{...moon(.2),months:[4,5,6,7,8]}]},
 bullred:{tide:[1.5,TIDE({Out:1,In:.95,Slack:.3})],pres:[.25],moon:[0],light:[.5,LM({Dusk:1,Dawn:.9,Night:.8,Daytime:.7})],riv:[1],
  "+":[moon(.15)]},
 spanish:{light:[1,LM({Dawn:1,Daytime:.85,Dusk:.9,Night:.2})]},
 pompano:{light:[.5,LM({Dawn:1,Daytime:.85,Dusk:.8,Night:.3})]},
 tarpon:{moon:[.3],light:[1,LM({Dawn:1,Dusk:.9,Daytime:.85,Night:.5})]},
 whitetrout:{tide:[2,TIDE({Out:1,In:.9,Slack:.25})]},
 whitebass:{pres:[.5,E({Falling:.9,Steady:.85,Rising:.7})],front:[.75],light:[1,LM({Dawn:1,Dusk:1,Daytime:.8,Night:.45})]},
 striper:{riv:[.3],pres:[.25,E({Falling:.9,Steady:.85,Rising:.7})],front:[.75],moon:[0],light:[2,LM({Dawn:1,Dusk:1,Daytime:.6,Night:.7})]},
 chinquapin:{moon:[0],pres:[.5],front:[.75],light:[1,LM({Dawn:1,Dusk:.95,Daytime:.85,Night:.3})],"+":[{...moon(.25),months:[3,4,5]}]},
 choupique:{riv:[.3],front:[.5],light:[1.5,LM({Dawn:1,Dusk:1,Daytime:.7,Night:.8})]},
 gar:{front:[.75],light:[1,LM({Daytime:1,Dusk:.9,Dawn:.8,Night:.75})]},
 cobia:{front:[.75],light:[1,LM({Daytime:1,Dawn:.8,Dusk:.8,Night:.4})]},
 tripletail:{light:[1,LM({Daytime:1,Dawn:.7,Dusk:.6,Night:.2})]},
 kingmack:{front:[.75]},
 snapper:{wind:[1]},amberjack:{wind:[1]},grouper:{wind:[1]},trigger:{wind:[1]},vermilion:{wind:[1.2]},
 mangrove:{wind:[1],light:[1,NIGHT]},
 cubera:{wind:[1],"+":[light(1,NIGHT)]},
 blackfin:{moon:[0]},
 marlin:{pres:[0],moon:[0],"+":[light(2,LM({Dawn:.9,Daytime:1,Dusk:.9,Night:.25}))]},
 swordfish:{pres:[0],moon:[0],"+":[illum(.8)]}};
for(const[k,p]of Object.entries(SP)){
 const off=p.zone==="offshore",T=WX_TUNE[k]||{};
 for(const F of p.factors){
  if(F.k==="pres"){F.w=Math.min(F.w,off?.3:.5);F.f=off?PRES_OFF:PRES_IN}
  if(F.k==="front")F.w=Math.min(F.w,.75);
  if(F.k==="fphase")F.w=FPH_W[k]??.8;
  if(F.k==="trange"){F.w=Math.min(F.w,1);F.f=TRANGE_F}
  if(F.k==="tide")F.w=Math.min(F.w,2);
  const o=T[F.k];if(o){F.w=o[0];if(o[1])F.f=o[1]}}
 p.factors=p.factors.filter(F=>F.w>0).concat(T["+"]||[]);
}
// A low-oxygen bottom pushes reef fish up the rig legs rather than away; open-bottom fish do leave
const OXY_LOW={snapper:.35,mangrove:.35,cubera:.35,amberjack:.35};
for(const[k,p]of Object.entries(SP))for(const F of p.factors)if(F.k==="oxy"){const lo=OXY_LOW[k]??.2;F.f=E({OK:1,Low:lo});F.t=v=>v==="Low"?(lo>.2?"Low (dead zone): fish may hold higher at rigs":"Low (dead zone)"):"OK"}
// Water level against the tide table: a north-wind drain-out or a south-wind flood (feet). Redfish and
// flounder feed on the edges when water is a little low; a blowout or a flood scatters them.
const pw=pts=>v=>{if(v<=pts[0][0])return pts[0][1];for(let i=1;i<pts.length;i++)if(v<=pts[i][0]){const[a,fa]=pts[i-1],[b,fb]=pts[i];return fa+(fb-fa)*(v-a)/(b-a)}return pts[pts.length-1][1]};
const wlTxt=v=>{const r=Math.round(v*10)/10;return r===0?"even":(r>0?"+":"")+r.toFixed(1)+" ft"};
const wlAnom=(w,pts)=>({k:"wl_anom",l:"Water vs tide table",w,f:pw(pts),t:wlTxt});
SP.redfish.factors.push(wlAnom(1,[[-1.6,.45],[-1,.9],[-.6,1],[-.2,1],[.2,.85],[.6,.7],[1.2,.5],[2,.4]]));
SP.flounder.factors.push(wlAnom(1,[[-2,.5],[-1.5,1],[-.2,1],[.5,.8],[.6,.6]]));
// River diversions: an open spillway or a big diversion flow freshens and muddies the water downstream
const DIV_SPOTS={bonnet:["pont","chef","rigolets","borgne"],davis:["cataouatche","salvador","barat"],caern:["delacroix","blackbay","hopedale"]};
const DIV_V={Open:.05,Flowing:.6,"Low flow":.95,Closed:1};
const divert=w=>({k:"divert",l:"River diversion",w,f:v=>v.s,t:v=>v.txt});
for(const[k,w]of[["trout",4],["redfish",2],["flounder",2],["drum",2],["sheepshead",2],["whitetrout",2.5],["crab",1],["bullred",2],["spanish",2.5],["pompano",2.5],["jack",2],["tarpon",1]])SP[k].factors.push(divert(w));
// After Bonnet Carré closes the lake takes months to turn salty and clear again: from 0.3 the day it
// closes back to normal over 120 days (Pontchartrain trout catches stayed low for months after 2019).
function divertInfo(spot,ts=Date.now()){const id=spot.base||spot.id,D=DATA&&DATA.diversions||{};
 for(const[d,spots]of Object.entries(DIV_SPOTS)){const r=D[d];if(!spots.includes(id)||!r)continue;
  if(r.status==="Open"||r.status==="Flowing")return{s:DIV_V[r.status],txt:`${r.name}: ${r.status.toLowerCase()}`};
  const days=r.last_open?(ts-Date.parse(r.last_open))/864e5:null;
  if(d==="bonnet"&&days!=null&&days>=0&&days<120)return{s:.3+.7*days/120,txt:`${r.name} closed ${Math.round(days)} day${Math.round(days)===1?"":"s"} ago: the lake is still recovering`};
  if(DIV_V[r.status]!=null)return{s:DIV_V[r.status],txt:`${r.name}: ${r.status.toLowerCase()}`}}
 return null}
// ---- Per-fish tuning from the species research (Nov 2026) ----
// Wind, clarity, depth, current, water level and season for each fish, from the 12 species reports (fisheries
// studies, LDWF and NOAA data, and Louisiana guide reports). [weight] or [weight, grade] changes a reading;
// a factor object replaces it; weight 0 removes it; "+" adds factors. A factor's "months" or "when" limits it.
const TW=b=>v=>trap(v,b);
const SAT=v=>.45+.55*trap(v,[0,.3,99,100]);              // any temperature break helps; a sharper one isn't better
const LITE=o=>E(o);
// Flounder fall run: the big fish leave the marsh for the passes on cold fronts, Sept to Dec
const frun=w=>({k:"frun",l:"Fall flounder run",w,months:[9,10,11,12],f:v=>v.s,t:v=>v.txt});
const KING_WINTER=["midlump","mc148","off_delta40","off_delta70"];
// CPRA 2017 Coastal Master Plan, adult spotted seatrout (Attachment C3-16): LDWF gill-net catch 1986-2013 as a
// function of water temperature and salinity, standardised to its maximum at 25 C / 25 ppt (higher values truncated)
// Red drum per longline set by longitude, relative to central Louisiana (SEAMAP, adjusted for month, depth, year)
const bullLonRR=lon=>lon<-93?6.1:lon<-92?2.7:lon<-90?1:lon<-89.4?2.8:1;
function cpraTrout(tF,s){const T=Math.min((tF-32)*5/9,25),S=T>=25?Math.min(s,25):s,S2=Math.min(S,25);
 const V=-0.2433-0.00983*1.805-0.0109*1.805*1.805-0.02731*S2+0.0904*T+0.00357*S2*T+0.00144*S2*S2+0.000007*S2*S2*T*T-0.00027*T*S2*S2-0.00233*T*T;
 return Math.max(0,Math.min(1,(Math.exp(V)-1)/2.869))}
const tsTrout=w=>({k:"ts",l:"Temp and salinity together (LDWF gill nets)",w,f:v=>cpraTrout(v.t,v.s),t:v=>`${v.t}°F, ${v.s} ppt`});
// Mississippi flow vs normal for the month (Baton Rouge). LA Creel offshore catch per trip, 2019-2025 (80 months):
// yellowfin about 30% lower per +39% flow (survives a year trend), mahi about double (survives a year trend and leaving
// out any one year). Muddy water and weedlines at the plume edge are the likely reasons. Mahi weight 2:
// it held on 2014-2018, years the fit never saw (rho +.26, p .02). Yellowfin weight 1 (was 2 until Dec 7 2026): on
// 2014-2018 the sign held but weakly (rho -.08, p .28; research/experiments-2026-12.md, O1).
const mflowTxt=v=>`${Math.round(v*100)}% of normal for the month`;
const mflowYft=w=>({k:"mflow",l:"Mississippi River flow",w,f:v=>v<=.8?1:Math.max(.55,1-.45*Math.log2(v/.8)/1.3),t:mflowTxt});
const mflowMahi=w=>({k:"mflow",l:"Mississippi River flow",w,f:v=>Math.max(.55,Math.min(1,.8+.2*Math.log2(v)/.6)),t:mflowTxt});
const sshAnom=w=>({k:"ssh_anom",l:"Warm or cold eddy (sea height vs the Gulf)",w,f:v=>.55+.45*trap(v,[-16,16,99,100]),
 t:v=>`${v>0?"+":""}${v} cm (${v>=10?"warm eddy or Loop water":v<=-10?"cold eddy":"no strong eddy"})`});
const SP_TUNE={
 redfish:{wind:[1.5,TW([-1,0,12,26])],clar:[1,E({Clear:1,Stained:.95,Muddy:.6})],rain:[.5],riv:riv(1,.85),depth:depth(1.2,[0,1,14,30]),mon:seas(1,[.8,.75,.7,.75,.8,.8,.75,.8,.9,1,1,.9])},
 // Spawning aggregations off the passes Aug-Nov, peak Sep-Oct, calling at 79-86 F; adults most caught at 66-74 F otherwise
 // SEAMAP nearshore bottom longline, Louisiana waters 2008-2025 (1,601 sets, 1,890 red drum; Mar-Oct): catch is even
 // from 0 to 50 ft and about 6% of that at 50-80 ft; with month, depth, area and year held equal it falls with surface
 // temperature (74-80 F .4, 80-84 F .3, over 84 F about .2 of under 74 F), and April-May match Sept-Oct.
 // Winter months (not surveyed) keep the earlier values.
 bullred:{shrimp:[.5],depth:depth(1.5,[0,3,45,65]),mon:seas(1.5,[.55,.55,.75,.9,1,.8,.55,.5,.9,1,.85,.6]),temp:[0],
  "+":[{k:"temp",l:"Water temp",w:2,f:v=>trap(v,[48,58,74,90]),t:v=>v+"°F"},
   {k:"lon",l:"Bull reds in this stretch (SEAMAP survey)",w:1,f:v=>.55+.45*Math.sqrt(bullLonRR(v)/6.1),t:v=>{const r=bullLonRR(v);return r>=2?`about ${Math.round(r)}× central Louisiana`:"central Louisiana average"}}]},
 trout:{wind:[2,TW([-1,0,10,20])],clar:[2,E({Clear:1,Stained:.9,Muddy:.35})],rain:[1],depth:[0],sal:[0],temp:[1.5],mon:seas(1,[.6,.6,.7,.85,1,1,.9,.85,.8,.95,1,.85]),
  "+":[{...depth(1.5,[3,6,25,45]),months:[12,1,2]},{...depth(1.5,[1,3,12,25]),months:[3,4,5,6,7,8,9,10,11]},
   tsTrout(2)]},
 // SEAMAP shelf trawls off Louisiana (12,900 tows): sand seatrout most numerous under 30 ft, about .4 of that at 30-100 ft
 // and .2 beyond; highest off the Mississippi delta; no avoidance of low bottom oxygen.
 whitetrout:{clar:[1,E({Clear:.9,Stained:1,Muddy:.55})],depth:depth(1.2,[2,6,50,130]),mon:seas(1.5,[.8,.85,.95,.9,.7,.6,.6,.6,.7,.9,1,.9]),
  "+":[{k:"tcur",l:"Tidal current",w:1,f:TW([0,.4,2.2,3.5]),t:v=>v+" kt"},shrimp(.7)]},
 // In fall the run itself is the front signal for flounder, so the general front timing steps aside
 flounder:{fphase:{...fphase(.8),months:[1,2,3,4,5,6,7,8]},clar:[1.5,E({Clear:1,Stained:.75,Muddy:.35})],depth:depth(2,[0,2,15,40]),mon:seas(2,[.25,.2,.45,.6,.7,.7,.65,.7,.9,1,.5,.6]),"+":[frun(1.5)]},
 drum:{"+":[{...light(1,LM({Dusk:1,Dawn:1,Night:.9,Daytime:.6})),months:[5,6,7,8,9]},{...light(1,LM({Daytime:1,Dawn:.85,Dusk:.85,Night:.5})),months:[11,12,1,2,3]}],clar:[1,E({Clear:.8,Stained:1,Muddy:.9})],shrimp:[.3],depth:depth(1.2,[1,3,30,70]),mon:seas(1,[.95,1,1,.85,.65,.55,.5,.55,.65,.75,.85,.9])},
 sheepshead:{tcur:[1,TW([0,.2,1.2,2.5])],wind:[1.2],riv:[0],depth:depth(1.2,[2,5,30,50]),mon:seas(1,[.9,1,1,1,.7,.55,.5,.5,.6,.7,.8,.9])},
 crab:{wind:[1,TW([-1,0,12,22])],riv:riv(.7,.9),mon:seas(1,[.25,.25,.4,.6,.85,1,1,1,1,.85,.55,.3])},
 // Pompano run the beaches in spring and fall, and winter on the nearshore rigs
 pompano:{wind:[2,TW([-1,0,10,16])],depth:depth(1,[1,2,25,50]),mon:{...seas(1.5,[.1,.15,.7,1,.85,.65,.6,.7,.9,1,.7,.25]),when:c=>c.zone!=="offshore"},
  "+":[{...seas(1.5,[.8,.7,.5,.4,.3,.3,.3,.3,.4,.5,.7,.8]),when:c=>c.zone==="offshore"}]},
 spanish:{depth:depth(1,[3,8,60,120]),mon:seas(1.5,[.05,.05,.15,.55,1,1,1,1,1,.8,.3,.05])},
 tarpon:{clar:[1,E({Clear:1,Stained:.85,Muddy:.4})],depth:depth(.5,[5,10,60,100]),mon:seas(2,[0,0,0,.05,.2,.6,1,1,1,.7,.2,0])},
 jack:{mon:seas(1.5,[.05,.05,.3,.6,.9,1,1,1,1,.9,.5,.1])},
 cobia:{cur:[.5],depth:depth(1,[3,8,150,300]),mon:seas(2.5,[.1,.12,.35,.85,1,1,.95,.85,.85,.75,.45,.18])},
 tripletail:{wave:[2.5,TW([-1,0,1.5,4])],wind:[2,TW([-1,0,8,16])],cur:[.5],depth:depth(.5,[2,4,80,200]),mon:seas(2.5,[0,0,.05,.25,.55,.85,1,1,1,.7,.2,0])},
 bass:{level:[1.5,E({Steady:1,Falling:.95,Rising:.55})],rain:[1],wind:[1,TW([-3,1,12,24])],depth:depth(1,[0,2,15,35]),mon:seas(1,[.6,.85,1,1,.85,.7,.6,.6,.7,.9,.9,.65]),
  "+":[{k:"tide",l:"Tide movement",w:1.5,f:E({Incoming:.85,Outgoing:1,Slack:.45}),t:v=>v}]},
 spotbass:{clar:[1],depth:depth(1.2,[2,5,25,45])},
 crappie:{wind:[1.5],level:[1.5,E({Steady:1,Falling:.85,Rising:.55})],clar:[1,E({Clear:.85,Stained:1,Muddy:.45})],depth:[0],mon:seas(1,[.85,1,1,.8,.6,.45,.45,.5,.6,.75,.9,.9]),
  "+":[{...depth(1,[0,1,6,12]),months:[2,3,4]},{...depth(1,[4,8,22,35]),months:[5,6,7,8,9]},{...depth(1,[3,6,25,40]),months:[10,11,12,1]}]},
 catfish:{riv:[.3],level:[1.5,E({Rising:1,Steady:.8,Falling:.7})],clar:[1,E({Clear:.8,Stained:1,Muddy:.95})],mon:seas(1,[.8,.8,.85,.95,.9,.75,.75,.75,.85,.9,.9,.85])},
 bream:{level:[1,E({Falling:1,Steady:.9,Rising:.6})],mon:seas(1.5,[.35,.4,.6,.85,1,1,.9,.85,.8,.7,.5,.35])},
 chinquapin:{wind:[1],mon:seas(1.5,[.2,.4,.85,1,.85,.6,.5,.5,.5,.45,.3,.2])},
 gaspergou:{riv:[.3],level:[1.5,E({Rising:1,Steady:.85,Falling:.7})],light:[.8,LITE({Dawn:1,Dusk:1,Daytime:.8,Night:.75})]},
 whitebass:{riv:[.3],mon:seas(1.5,[.6,.95,1,.85,.6,.45,.45,.5,.55,.6,.55,.5])},
 gar:{riv:[.3],mon:seas(1.5,[.15,.15,.35,.65,.9,1,1,1,.9,.7,.4,.2])},
 snapper:{cur:[1,TW([-.6,.1,1.2,2.5])],oxy:[1.5],mon:seas(1,[.8,.8,.8,.85,.9,1,1,.95,.9,.9,.85,.8])},
 mangrove:{cur:[1,TW([-.4,.2,1.3,2.5])],oxy:[1.2],mon:seas(1,[.35,.35,.45,.6,.8,.95,1,1,.95,.85,.55,.4])},
 // Cubera gather to spawn on deep and Delta rigs around the full moon in summer, from about 2 days before to
 // 12 days after it (Heyman et al., Belize; Louisiana guide reports put the peak 3-8 days after)
 cubera:{cur:[1],mon:seas(2,[.1,.1,.15,.3,.55,.9,1,1,.75,.4,.2,.1]),"+":[{k:"moon",l:"Full-moon spawning window",w:2.5,months:[6,7,8,9],
  f:v=>v.dff>=-2&&v.dff<=8?1:v.dff>8&&v.dff<=12?.8:.4,
  t:v=>{const d=Math.round(v.dff);return d===0?"full moon tonight":d<0?`${-d} day${d===-1?"":"s"} before the full moon`:`${d} day${d===1?"":"s"} after the full moon`}}]},
 vermilion:{cur:[1.2,TW([-.6,.1,1.2,2.2])]},
 amberjack:{wave:[3,TW([-1,0,2.5,6])],wind:[1,TW([-1,0,10,22])],cur:[1.5,TW([-.5,.1,1.5,2.5])],light:[.5],mon:seas(1,[.6,.6,.8,.9,.9,.8,.7,.7,.8,.9,.8,.6])},
 trigger:{pres:[0],cur:[1,TW([-.5,0,1,2])]},
 grouper:{pres:[0],cur:[1,TW([-.5,0,1,2])],mon:seas(1.5,[.8,.6,.6,.7,.7,.6,.6,.6,.8,.9,1,.9])},
 yft:{sbreak:[.7,SAT],wave:[1.5,TW([-1,0,3,7])],pres:[0],dtemp:[.5],cur:[1,TW([-.1,.3,2,3.5])],light:[1,LITE({Dawn:1,Dusk:1,Daytime:.7,Night:.85})],mon:seas(1,[.95,.85,.8,.85,1,1,1,1,.8,.75,.85,.95]),temp:[1.2],moon:[0],
  "+":[sshAnom(1),mflowYft(1),{k:"moon",l:"Moonlight",w:.5,f:v=>v.night?.75+.25*v.illum:1,t:v=>`${Math.round(v.illum*100)}% lit`}]},
 blackfin:{sbreak:[1,SAT],vis:visO(1,15),pres:[0],light:[1.5,LITE({Dawn:1,Dusk:1,Daytime:.65,Night:.7})],mon:seas(1,[.85,.85,.9,.9,.8,.65,.6,.6,.7,.85,.95,.9])},
 wahoo:{sbreak:[1.5,SAT],wave:[1.5,TW([-1,0,3,6])],light:[1,LITE({Dawn:1,Dusk:.9,Daytime:.85,Night:.3})],mon:seas(2,[.5,.45,.55,.75,.95,1,.95,.9,.95,1,.8,.6]),moon:[0],"+":[brightMoon(.8)]},
 // King mackerel winter over the deep lumps and rigs off the river mouth (Midnight Lump)
 kingmack:{sbreak:[.7],light:[1,LITE({Dawn:1,Dusk:.9,Daytime:.85,Night:.3})],front:[.7],wave:[1.5,TW([-1,0,3,7])],
  mon:{...seas(2.5,[.15,.15,.25,.55,.85,1,1,1,.95,.75,.4,.2]),when:c=>!KING_WINTER.includes(c.spot)},
  "+":[{...seas(2.5,[.5,.5,.5,.55,.85,1,1,1,.95,.75,.4,.5]),when:c=>KING_WINTER.includes(c.spot)}]},
 mahi:{"+":[mflowMahi(2)],weed:[2.5,v=>.5+.5*trap(v,[-1,0,15,50])],chl:{k:"chl",l:"Water color (chlorophyll)",w:.75,f:v=>.35+.65*trap(v,[-1,0,.2,1.2]),t:v=>v+" mg/m³"+(v<=.2?" (blue water)":v>=1.2?" (green water)":"")},sbreak:[1.5],vis:visO(1,20),light:[2,LITE({Dawn:1,Daytime:.9,Dusk:.9,Night:.3})],dtemp:[.5]},
 marlin:{mon:seas(2.5,[.05,.05,.1,.35,.7,.95,1,1,.85,.5,.1,.05])},
 swordfish:{cur:[2.5,TW([-.1,.2,1.5,2.8])]}};
for(const[k,T]of Object.entries(SP_TUNE)){const p=SP[k];
 p.factors=p.factors.map(F=>{const o=T[F.k];if(!o)return F;if(!Array.isArray(o))return o;const G={...F,w:o[0]};if(o[1])G.f=o[1];return G}).filter(F=>F.w>0).concat(T["+"]||[]);
 for(const want of Object.keys(T))if(want!=="+"&&!Array.isArray(T[want])&&!p.factors.some(F=>F.k===want))p.factors.push(T[want])}
// Month weights from Louisiana's own catch: LDWF LA Creel, 2014-2025 (12 years). Landings by month, basin, species and mode,
// divided by angler trips (same export) to give catch per trip, so busy summer months don't look better than they
// are. Each fish's trips are weighted by the basins its catch comes from. Smoothed over neighbouring months (more
// for small samples), with a floor of .25 for fish present all year. Seasons set by regulations (red snapper,
// amberjack, triggerfish, grouper) and lake fish the coastal survey barely samples keep their researched curves.
// So do mahi and gray snapper: tested a year at a time on 2017-2025 with curves fitted on earlier years only
// (research/experiments-2026-12.md, offshore), their researched curves ranked the months better (mahi .66 vs .60,
// gray snapper .77 vs .69), while LA Creel curves won clearly for yellowfin, cobia, wahoo, tripletail and swordfish.
// scripts/lacreel_months.py rebuilds these from a new export.
const LA_CREEL_MON={
 trout:[.5,.3,.4,.55,.7,.75,.65,.55,.45,.7,1,.9],         // 2.96M/yr: Nov-Dec best per trip, Sep dip
 whitetrout:[.1,.05,.05,.05,.2,.3,.45,.55,.9,1,.6,.25],     // sand seatrout: Sep-Oct
 redfish:[.75,.75,.8,.85,.9,.8,.7,.8,1,1,.85,.75],               // steady all year, dip Jul-Aug
 sheepshead:[.8,.65,1,.5,.3,.25,.25,.25,.25,.35,.75,.8],   // Nov-Mar, March spawning run
 drum:[.55,.6,.7,.65,.55,.5,.45,.5,.75,1,.9,.75],              // Oct-Nov
 flounder:[.4,.75,.85,.8,.85,.6,.65,.8,1,.55,.3,.6],        // 2022-2025 only (since the Oct 15-Nov 30 closure): Sep peak, spring strong
 gar:[.05,.15,.55,1,1,.75,.5,.35,.25,.15,.05,.05],             // Apr-May
 yft:[.3,.5,.9,1,.75,.5,.45,.6,.95,.95,.65,.4],              // two runs: Mar-Apr and Sep-Oct
 blackfin:[.3,.6,.95,.7,.4,.3,.35,.5,.95,1,.55,.3],     // March and Sep-Oct runs
 cobia:[.15,.15,.15,.3,.6,.75,.8,.9,1,1,.75,.35],           // Aug-Oct
 tripletail:[.05,.05,.05,.05,.05,.3,.6,1,.95,.7,.35,.15],     // Aug-Sep
 wahoo:[1,.95,.6,.3,.15,.1,.05,.05,.05,.15,.35,.75],         // Dec-Feb, every year
 swordfish:[.45,.8,1,.8,.7,.55,.55,.6,.5,.4,.2,.15]};     // Feb-Apr
for(const[k,m]of Object.entries(LA_CREEL_MON)){const F=SP[k].factors.find(F=>F.k==="mon");if(F)F.f=v=>m[v-1]??0;if(SEASON[k])SEASON[k]=m}
// Bass and catfish: the survey sees coastal marsh fish (72% of its bass from the Pontchartrain basin), which bite
// best in late fall and winter; inland lakes keep the researched spring-peak curve. Tidal water = coastal.
for(const[k,m]of[["bass",[.9,.7,.4,.25,.25,.3,.35,.25,.25,.4,.8,1]],["catfish",[.6,.8,.65,.55,.45,.25,.25,.25,.25,.45,1,.8]]]){
 const F=SP[k].factors.find(F=>F.k==="mon");if(!F)continue;
 SP[k].factors.push({...F,f:v=>m[v-1]??0,when:c=>c.trange!=null});F.when=c=>c.trange==null}
// Where each fish is caught most: LA Creel catch per angler trip by LDWF coastal basin, 2014-2025, as a share of the
// best basin. Steady year to year (flounder best in Calcasieu all 12 years, redfish in Barataria 10 of 12). It mixes
// abundance with what anglers there target, so it moves a score at most 30% of the way, at weight 1. Bass and catfish
// only at tidal spots (the creel survey covers coastal marsh, not inland lakes or the Atchafalaya Basin interior).
const LAC_BASIN={sabine:"C",holly:"C",cameron:"C",calc:"C",lakecharles:"C",rutherford:"C",rockefeller:"C",grandlake:"C",whitelake:"C",
 intracoastal:"V",marshisland:"V",vermilion:"V",atchbay:"V",
 fourleague:"T",mechant:"T",decade:"T",pelto:"T",dulac:"T",houma:"T",cocodrie:"T",pac:"T",timbalier:"T",goldenmeadow:"T",fourchonbeach:"T",leeville:"T",fourchon:"T",
 allemands:"B",salvador:"B",cataouatche:"B",lafitte:"B",elmers:"B",gibeach:"B",barat:"B",myrtlegrove:"B",empire:"B",venice:"B",swpass:"B",
 maurepas:"P",tchefuncte:"P",pont:"P",chef:"P",palh:"P",delacroix:"P",rigolets:"P",pearl:"P",shellbeach:"P",hopedale:"P",borgne:"P",blackbay:"P",biloximarsh:"P",chandeleur:"P"};
const LAC_BNAME={C:"Calcasieu & Sabine",V:"Vermilion & Teche",T:"Terrebonne & Timbalier",B:"Barataria",P:"Pontchartrain & Breton"};
const LAC_AREA={trout:{B:.83,C:.45,P:.83,T:1,V:.28},whitetrout:{B:.73,C:.08,P:.64,T:1,V:.19},redfish:{B:1,C:.57,P:.72,T:.73,V:.58},
 sheepshead:{B:1,C:.32,P:.64,T:.57,V:.01},drum:{B:.62,C:.66,P:.65,T:1,V:.51},flounder:{B:.15,C:1,P:.11,T:.08,V:.12},
 mangrove:{B:1,C:0,P:.03,T:.23,V:0},spanish:{B:1,C:.38,P:.11,T:.48,V:.03},pompano:{B:1,C:.11,P:.01,T:.29,V:0},
 cobia:{B:1,C:.32,P:.04,T:.21,V:0},tripletail:{B:1,C:.23,P:.13,T:.03,V:.08},bass:{B:.26,C:.07,P:1,T:.15,V:.01},catfish:{B:.14,C:.08,P:.29,T:.04,V:1}};
function lacBasin(spot){if(spot.zone==="offshore"||spot.lat==null)return null;const b=LAC_BASIN[spot.base||spot.id];if(b)return b;
 let best=null,bd=15;for(const s of(DATA&&DATA.spots)||[]){const k=LAC_BASIN[s.id];if(!k)continue;const d=milesJS(spot.lat,spot.lon,s.lat,s.lon);if(d<bd){bd=d;best=k}}return best}
for(const[k,t]of Object.entries(LAC_AREA))if(SP[k])SP[k].factors.push({k:"lacb",l:"Area catch rate (LA Creel)",w:1,f:v=>.7+.3*(t[v]??.5),
 t:v=>`${LAC_BNAME[v]}: ${Math.round(100*(t[v]??0))}% of the best basin`,when:k==="bass"||k==="catfish"?c=>c.lacb!=null&&c.trange!=null:c=>c.lacb!=null});
// Speckled trout's season differs by basin (LA Creel catch per trip, 2014-2025, each basin fitted on its own the
// lacreel_months.py way): Calcasieu fishes best May-Oct, Vermilion-Teche only Sep-Dec (fresh water from the
// Atchafalaya the rest of the year), Pontchartrain in late fall and winter. Spots with a known LDWF basin use their
// basin's curve; others keep the statewide one. In the full-score test (research/experiments-2026-12.md), choosing on
// past years only, basin curves raised trout's held-out match from .47 to .55.
const LA_CREEL_MON_B={trout:{C:[.29,.26,.32,.53,.88,.94,.94,.91,.73,1,.86,.56],V:[.25,.25,.25,.25,.25,.25,.25,.29,.55,1,.85,.77],T:[.49,.32,.39,.54,.82,.99,.92,.63,.53,.63,1,.96],B:[.4,.25,.31,.55,.8,.8,.63,.5,.33,.55,.99,1],P:[.56,.44,.46,.58,.5,.42,.38,.41,.43,.73,1,.86]},
 // Redfish and sand trout (research/experiments-2026-12.md step 11; adopted Dec 7 2026): forward-chained catch match
 // rose .09 to .29 (redfish) and .64 to .69 (sand trout). They failed rule 2 only on W, which with fixed curves is
 // unchanged, so that failure reflects refitting single-basin curves between test years.
 redfish:{C:[1,.93,.64,.54,.68,.55,.46,.73,.87,.81,.71,.8],V:[.39,.61,.45,.71,.78,1,.96,.97,.76,.59,.57,.59],T:[.56,.57,.58,.6,.64,.71,.59,.63,1,.91,.73,.68],B:[.81,.85,.91,.9,.91,.75,.58,.69,.91,1,.92,.81],P:[.68,.58,.76,.98,1,.97,.87,.9,.94,.92,.78,.65]},
 whitetrout:{C:[.11,.08,.04,.04,.1,.2,.27,.35,.71,1,.76,.33],V:[.04,.03,.03,.04,.07,.17,.29,.49,.93,1,.51,.14],T:[.04,.03,.03,.04,.13,.32,.4,.44,.92,1,.42,.13],B:[.18,.07,.05,.11,.33,.32,.47,.6,.98,1,.69,.38],P:[.11,.06,.05,.08,.23,.39,.57,.71,.92,1,.63,.37]}};
for(const[k,t]of Object.entries(LA_CREEL_MON_B)){const F=SP[k].factors.find(F=>F.k==="mon");if(!F)continue;const w0=F.when;
 SP[k].factors.push({...F,k:"monb",l:"Time of year (this basin)",f:v=>t[v.b]?.[v.m-1]??F.f(v.m),t:v=>`${MON[v.m-1]}, ${LAC_BNAME[v.b]}`,when:c=>c.monb!=null&&(!w0||w0(c))});
 F.when=c=>c.monb==null&&(!w0||w0(c))}
// Full-score test against LA Creel (Dec 2026; scripts/fullscore_*, research/experiments-2026-12.md): scoring every day
// of 2014-2025 at 15 coastal spots, the month and basin catch-rate factors carried most of what ranks basin-months by
// catch. Each year 2017-2025 was scored with settings chosen on the years before it only: letting those years pick
// the weight gave x12 for trout, redfish and black drum (held-out match .31 to .47, -.06 to .09, .31 to .33). Sheepshead
// and sand trout keep x4, which did better for them. Within one month at one spot this barely changes a day's rank;
// it stops daily weather from outweighing the season, and halves how far daily scores swing within a month. The same
// test moved the flounder and sand trout temperature curves to a best range of 60-88 F (both are caught best in warm
// late-summer water) and took the river factor off sheepshead (high river went with better sheepshead catch, not worse).
const LAC_W={trout:12,redfish:12,drum:12,sheepshead:4,whitetrout:4};
for(const[k,m]of Object.entries(LAC_W))for(const F of SP[k].factors)if(F.k==="mon"||F.k==="monb"||F.k==="lacb")F.w*=m;
// With the season weighted that heavily, an open Bonnet Carré would barely move a May trout score. LDWF's 2019
// flood sampling found trout catch per effort 48-66% below average in the flooded basins, so for trout an open
// spillway is a limit like lethal water: it cuts the total. In the full-score test this changed trout's held-out
// match by -.005 (no measurable cost); redfish and black drum don't get it.
SP.trout.limits=["divert"];
// Offshore full-score test (Dec 7 2026, research/experiments-2026-12.md, offshore): every day of 2014-2025 at the 23
// offshore spots, rebuilt from satellite sea temperature, sea height and chlorophyll, model currents, ERA5 wind and
// Mississippi flow, against LA Creel offshore catch per trip by month. A season weight chosen on past years only is
// kept where it also held with the same readings in every year: wahoo and king mackerel x4 (held-out match .38 to
// .46, .05 to .08). Yellowfin would need x8, which shrinks a current edge below 4 points (tests/check_scoring.js).
const OFF_SEASON_X={wahoo:4,kingmack:4};
for(const[k,m]of Object.entries(OFF_SEASON_X))for(const F of SP[k].factors)if(F.k==="mon")F.w*=m;
SP.mangrove.night=true;
// Loop Current and eddy edges (satellite sea height): blue-water fish gather where the current runs along a
// sharp change in sea height. Calibrated on the Gulf in Nov 2026: background 0.2-0.5 cm/mi within ~50 mi of
// a spot, eddy edges 0.7-1, the Loop Current 1-1.8. No edge isn't a bad day (rigs and weedlines hold fish): floor 0.5.
const sshEdge=w=>({k:"ssh_edge",l:"Current edge (eddy or Loop Current)",w,f:v=>.5+.5*trap(v,[.4,1,99,100]),t:v=>v>=1?"strong edge within ~50 mi":v>=.7?"edge within ~50 mi":"no strong edge nearby"});
for(const[k,w]of[["yft",1],["marlin",1.5],["wahoo",1],["mahi",1],["blackfin",.7]])SP[k].factors.push(sshEdge(w));
// Surf height at the beaches (and seas at the nearshore rigs): pompano want a gentle surf with a little wave
// action, Spanish and bull reds tolerate more
SP.pompano.factors.push({k:"wave",l:"Surf height",w:2,f:v=>trap(v,[-1,0,2,4]),t:v=>v<1?"under 1 ft":v+" ft"});
for(const k of["spanish","bullred"])SP[k].factors.push({k:"wave",l:"Surf height",w:1.5,f:v=>trap(v,[-1,0,3,6]),t:v=>v<1?"under 1 ft":v+" ft"});
// Dissolved oxygen where a gauge measures it (Lake Palourde, from the Morgan City gauge): under about 2 mg/L most
// fish leave or stop feeding; 4 and up is fine. Choupique and gar breathe air, so they don't care.
const doxy=w=>({k:"doxy",l:"Dissolved oxygen",w,f:v=>trap(v,[1.5,4,99,100]),t:v=>v+" mg/L"});
// LDWF's Winter Severity Index (days with water below 44 F) explains about half the year-to-year swing in speckled
// trout catch (LDWF Jan 2025 freeze report); fish are slow for days after a long cold spell even once it warms.
const coldDays=w=>({k:"cold",l:"Cold days (below 44°F, last 14)",w,f:v=>v<=0?1:Math.max(.35,1-.65*v/6),t:v=>v===0?"none":v+(v===1?" day":" days")});
for(const[k,w]of[["trout",2],["whitetrout",1],["redfish",1],["drum",1],["sheepshead",1],["flounder",1]])SP[k].factors.push(coldDays(w));
// After a hurricane or tropical storm passes nearby, marsh and backwater water often loses its oxygen for days to
// weeks and fish die or scatter (LDWF Barataria Basin plan 2023). Hurricanes: 0.2 the day after, back to normal
// in about 3 weeks; tropical storms: 0.5, back in about 10 days. Saltwater fish mostly move out, so they're spared.
// After the first weeks, river swamps hit by a hurricane (v.kill, set by the data job) stay well below normal for six
// months and recover over the rest of the year: LDWF spring electrofishing after each storm's fish kills.
const stormV=v=>{const full=v.hu?21:10,lo=v.hu?.2:.5,top=v.kill?.35:1;if(v.days<full)return lo+(top-lo)*v.days/full;
 if(!v.kill)return 1;return v.days<180?.35:Math.min(1,.35+.65*(v.days-180)/185)};
const afterStorm=w=>({k:"storm",l:"Recent storm",w,f:stormV,when:c=>c.storm!=null&&stormV(c.storm)<1,
 t:v=>`${v.hu?"Hurricane":"Tropical storm"}${v.name?" "+v.name:""} passed ${v.days<1.5?"in the last day":Math.round(v.days)+" days ago"}${v.kill&&v.days>=21?": fish kills here take about a year to recover (LDWF)":""}`});
for(const k of["bass","spotbass","crappie","bream","chinquapin","catfish","choupique","gar","gaspergou"])SP[k].factors.push(afterStorm(2));
for(const k of["bream","crappie","bass","catfish","gaspergou","crab","chinquapin","spotbass","whitebass","striper"])SP[k].factors.push(doxy(2));
// Atchafalaya swamp: when summer floodwater drains, backwaters lose oxygen and fish kills follow (LDWF Atchafalaya
// Basin management plan 2026, kills in 2018-2020). No oxygen gauge there, so this uses the Morgan City river level.
// Gar and bowfin breathe air and are left out.
const ATCH_SWAMP=new Set(["atch","henderson","verret","palourde"]);
const bwRisk=v=>v.trend!=="Falling"?1:v.m>=6&&v.m<=9&&v.pct>=40?.55:(v.m===5||v.m===10)&&v.pct>=60?.75:1;
for(const k of["bass","crappie","bream","catfish","gaspergou","chinquapin"])SP[k].factors.push({k:"bwater",l:"Falling floodwater (low oxygen)",w:2,
 f:bwRisk,t:v=>`River ${v.pct}% of flood and falling: backwaters can run low on oxygen`,when:c=>c.bwater!=null&&bwRisk(c.bwater)<1});
// River fish key off the level: white bass run upriver on rising water Jan-Apr; gar spawn on spring floods
{const wb=SP.whitebass.factors.find(F=>F.k==="level");if(wb){SP.whitebass.factors=SP.whitebass.factors.filter(F=>F!==wb).concat([{...wb,w:2,months:[1,2,3,4]},{...wb,w:.5,months:[5,6,7,8,9,10,11,12]}])}
 const gl=SP.gar.factors.find(F=>F.k==="level");if(gl){SP.gar.factors=SP.gar.factors.filter(F=>F!==gl).concat([{...gl,f:E({Rising:1,Steady:.9,Falling:.7}),months:[4,5,6]},{...gl,months:[1,2,3,7,8,9,10,11,12]}])}}
const seasonOf=k=>{const f=SP[k].factors.find(F=>F.k==="mon");return f?MON.map((_,i)=>f.f(i+1)):SEASON[k]||null};
const SRC={ssh_anom:"ssh_anom",chl:"chl",cold:"temp_f",ts:"sal",weed:"weed",tcur:"tcur",oxy:"oxy",riv:"riv",wl_anom:"wl_anom",vis:"vis",sbreak:"sbreak",wave:"wave",cur:"cur",temp:"temp_f",wind:"wind_mph",pres:"pres",tide:"tide",trange:"tide",sal:"sal",cloud:"cloud",doxy:"do_mgl",ssh_edge:"ssh_edge",dtemp:"temp_d24",rain:"rain",front:"front",level:"level_d6"};

// ---- Cold fronts (found by the data update in the hourly forecast: wind swings north, pressure
// climbs, the daily-average temperature drops). Fish feed ahead of a front and shut down for a day
// or two after it, while north wind drains the marsh.
const WHEN_FMT=new Intl.DateTimeFormat([],{weekday:"short",hour:"numeric"}),whenTxt=ts=>WHEN_FMT.format(new Date(ts));
function frontInfo(spot,ts=Date.now()){
 const fr=spot&&spot.fronts;if(!Array.isArray(fr))return null;
 const H=f=>(ts-Date.parse(f.t))/36e5;
 const next=fr.filter(f=>H(f)<-3).sort((a,b)=>H(b)-H(a))[0],                  // soonest ahead
       last=fr.filter(f=>H(f)>=-3).sort((a,b)=>H(a)-H(b))[0];                   // most recent
 const strong=f=>(f.drop_f||0)>=12||(f.nwind||0)>=18;
 if(last&&H(last)<4)return{s:.35,ph:"passing",f:last,txt:"Front passing now: wind shift, possible storms"};
 if(next&&H(next)>=-24)return{s:1,ph:"pre",f:next,txt:`Ahead of the front due ${whenTxt(Date.parse(next.t))}: fish feed`};
 if(last&&H(last)<30)return{s:strong(last)?.25:.45,ph:"post1",f:last,txt:`Day after the front (about ${last.drop_f}°F cooler${last.nwind?`, north wind to ${last.nwind} mph`:""})`};
 if(last&&H(last)<54)return{s:.5,ph:"post2",f:last,txt:"Second day after the front: fish settling"};
 if(last&&H(last)<78)return{s:.7,ph:"post3",f:last,txt:"Third day after the front: warming back up"};
 if(next&&H(next)>=-48)return{s:.8,ph:"due",f:next,txt:`Front due ${whenTxt(Date.parse(next.t))}`};
 return{s:.75,ph:"none",txt:next?`Settled; next front ${whenTxt(Date.parse(next.t))}`:"Settled weather, no front in the forecast"};
}
// ---- Shrimp migration in Louisiana estuaries. Brown shrimp come into the marsh Feb–Apr and leave
// for the Gulf in May–June; white shrimp come in May–Sep and flush out Sep–Dec, pushed by cold
// fronts and falling water temperature. Shrimp ride falling tides out, and trout, reds and
// flounder stack where the marsh drains into bays and passes. Dates move with temperature and
// river water each year; this is a seasonal guide, not a survey.
const ctYMD=ts=>CT_DAY.format(ts).split("-").map(Number);   // the Louisiana date, whatever the device's time zone
const DOY=ts=>{const[y,m,d]=ctYMD(ts);return Math.round((Date.UTC(y,m-1,d)-Date.UTC(y,0,0))/864e5)};
const ramp=(d,pts)=>{if(d<=pts[0][0]||d>=pts[pts.length-1][0])return 0;for(let i=1;i<pts.length;i++)if(d<=pts[i][0]){const[a,va]=pts[i-1],[b,vb]=pts[i];return va+(vb-va)*(d-a)/(b-a)}return 0};
const SHRIMP={brownIn:[[41,0],[74,1],[105,1],[130,0]],brownOut:[[121,0],[145,1],[176,1],[206,0]],
 whiteIn:[[135,0],[171,1],[232,1],[273,0]],whiteOut:[[237,0],[283,1],[335,1],[366,0]]};
const SHRIMP_RES=[.2,.2,.4,.7,.9,.8,.7,.8,.9,1,.9,.5];    // how many shrimp are in the marsh, by month
function shrimpInfo(c,ts=Date.now()){
 const d=DOY(ts),m=ctYMD(ts)[1]-1,g=k=>ramp(d,SHRIMP[k]);
 let bo=g("brownOut"),wo=g("whiteOut");const bi=g("brownIn"),wi=g("whiteIn");
 const cold=(c.fphase&&/^post/.test(c.fphase.ph))||(c.dtemp!=null&&c.dtemp<=-2)||(c.temp!=null&&c.temp<=72);
 if(wo>0)wo*=cold?1:.75;                                   // fronts and cooling water push white shrimp out
 const out=Math.max(bo,wo),tide=c.tide,where=c.sal==null?1:c.sal>=10?1:c.sal>=4?.8:.6;
 const move=out*(tide==="Outgoing"?1:tide==="Slack"?.5:.7)*where+.3*Math.max(bi,wi);
 const s=Math.min(1,.2+.5*SHRIMP_RES[m]+.3*move);
 const ph=[[wo,"White shrimp moving out to the Gulf (fall run)"],[bo,"Brown shrimp moving out to the Gulf"],
  [wi,"Young white shrimp moving into the marsh"],[bi,"Young brown shrimp moving into the marsh"]].sort((a,b)=>b[0]-a[0])[0];
 const txt=ph[0]>=.2?ph[1]+(/out/.test(ph[1])&&tide==="Outgoing"?", falling tide":""):SHRIMP_RES[m]<=.3?"Few shrimp in the marsh (winter)":"Shrimp in the marsh, not running";
 return{s:Math.round(s*100)/100,txt,out,ph:ph[0]>=.2?ph[1]:null,wo,bo,bi,wi};
}
function frunInfo(c){const ph=c.fphase&&c.fphase.ph,post=["passing","post1","post2"].includes(ph),strong=post&&c.fphase.s<=.3,pass=c.sal!=null&&c.sal>=12;
 if(post&&pass)return{s:1,txt:"Front just passed: flounder pour out through the passes"};
 if(strong&&!pass)return{s:.5,txt:"Front just passed: back-marsh flounder are moving out"};
 return{s:.7,txt:pass?"Waiting on the next front to push flounder to the passes":"Between fronts"}}
function addCtx(c,spot,ts){c.ts=c.temp!=null&&c.sal!=null?{t:c.temp,s:c.sal}:null;c.fphase=frontInfo(spot,ts);c.divert=spot.zone==="offshore"?null:divertInfo(spot,ts);c.frun=spot.zone==="offshore"?null:frunInfo(c);c.shrimp=spot.zone==="offshore"?null:shrimpInfo(c,ts);const fb=DATA&&DATA.rivers&&DATA.rivers.miss&&DATA.rivers.miss.flow_br;c.mflow=spot.zone==="offshore"&&fb&&fb.ratio>0?fb.ratio:null;c.lacb=lacBasin(spot);c.monb=c.lacb&&c.mon?{m:c.mon,b:c.lacb}:null;c.lon=spot.lon;c.bwater=c.riv&&ATCH_SWAMP.has(spot.base||spot.id)?{pct:c.riv.pct,trend:c.riv.trend,m:c.mon}:null;return c}

// Sunrise/sunset from lat/lon (NOAA approximation), good to a few minutes
function sunMins(lat,lon,dayUTC){
 const r=Math.PI/180,n=Math.floor((dayUTC-Date.UTC(new Date(dayUTC).getUTCFullYear(),0,0))/864e5);
 const g=2*Math.PI/365*(n-1);
 const eq=229.18*(0.000075+0.001868*Math.cos(g)-0.032077*Math.sin(g)-0.014615*Math.cos(2*g)-0.040849*Math.sin(2*g));
 const dec=0.006918-0.399912*Math.cos(g)+0.070257*Math.sin(g)-0.006758*Math.cos(2*g)+0.000907*Math.sin(2*g)-0.002697*Math.cos(3*g)+0.00148*Math.sin(3*g);
 const ha=Math.acos(Math.cos(90.833*r)/(Math.cos(lat*r)*Math.cos(dec))-Math.tan(lat*r)*Math.tan(dec))/r;
 return{rise:720-4*(lon+ha)-eq,set:720-4*(lon-ha)-eq};
}
function lightNow(spot,ts=Date.now()){
 if(spot.lat==null||spot.lon==null)return null;
 const now=ts,MIN=60000,d=new Date(ts),day0=Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate());
 const rises=[],sets=[];
 for(const off of[-1,0,1]){const b=day0+off*864e5,m=sunMins(spot.lat,spot.lon,b);rises.push(b+m.rise*MIN);sets.push(b+m.set*MIN)}
 if(rises.some(r=>now>=r-60*MIN&&now<=r+90*MIN))return"Dawn";
 if(sets.some(x=>now>=x-90*MIN&&now<=x+60*MIN))return"Dusk";
 const up=rises.some(r=>sets.some(x=>x>r&&x-r<20*36e5&&now>=r&&now<x));
 return up?"Daytime":"Night";
}
// Approximate moon phase 0=new … 0.5=full … 1=new (simple synodic cycle)
function moonPhase(ts=Date.now()){
 const syn=29.530588853, ref=Date.UTC(2000,0,6,18,14); // known new moon
 let age=((ts-ref)/864e5)%syn; if(age<0)age+=syn;
 return age/syn;
}
function moonLabel(p){
 if(p<0.03||p>0.97)return"New";
 if(p<0.22)return"Waxing crescent";
 if(p<0.28)return"First quarter";
 if(p<0.47)return"Waxing gibbous";
 if(p<0.53)return"Full";
 if(p<0.72)return"Waning gibbous";
 if(p<0.78)return"Last quarter";
 return"Waning crescent";
}
// ---- Moon position (low-precision lunar theory, good to a few minutes for rise/set/transit) ----
const RAD=Math.PI/180;
function moonAlt(ts,lat,lon){
 const d=ts/864e5-10957.5;                                 // days since J2000.0
 const L=RAD*(218.316+13.176396*d),M=RAD*(134.963+13.064993*d),F=RAD*(93.272+13.22935*d);
 const l=L+RAD*6.289*Math.sin(M),b=RAD*5.128*Math.sin(F),e=RAD*23.4397;
 const ra=Math.atan2(Math.sin(l)*Math.cos(e)-Math.tan(b)*Math.sin(e),Math.cos(l));
 const dec=Math.asin(Math.sin(b)*Math.cos(e)+Math.cos(b)*Math.sin(e)*Math.sin(l));
 const H=RAD*(280.16+360.9856235*d)+RAD*lon-ra,phi=RAD*lat;
 return Math.asin(Math.sin(phi)*Math.sin(dec)+Math.cos(phi)*Math.cos(dec)*Math.cos(H))/RAD;
}
// Moon transit, underfoot, rise and set from a few hours before local midnight to after the next one.
const MOONC={};
function moonEvents(spot,ts){
 const d=new Date(ts);d.setHours(0,0,0,0);const day0=d.getTime(),key=spot.id+"|"+day0;
 if(MOONC[key])return MOONC[key];
 const ev=[],step=6e5,H0=-0.45;   // rise/set altitude incl. refraction and parallax
 let t=day0-3*36e5,a0=moonAlt(t-step,spot.lat,spot.lon),a1=moonAlt(t,spot.lat,spot.lon);
 for(;t<=day0+27*36e5;t+=step){
  const a2=moonAlt(t+step,spot.lat,spot.lon);
  if(a1>a0&&a1>=a2)ev.push({k:"over",t});
  if(a1<a0&&a1<=a2)ev.push({k:"under",t});
  if(a1<H0&&a2>=H0)ev.push({k:"rise",t:t+step*(H0-a1)/(a2-a1)});
  if(a1>=H0&&a2<H0)ev.push({k:"set",t:t+step*(a1-H0)/(a1-a2)});
  a0=a1;a1=a2;
 }
 return MOONC[key]=ev;
}
// Solunar windows: majors are 2 h centred on moon overhead/underfoot, minors 1 h on moonrise/moonset.
function solunarWindows(spot,ts){
 if(spot.lat==null)return[];
 const out=[];
 for(const off of[-1,0,1])for(const e of moonEvents(spot,ts+off*864e5)){
  const major=e.k==="over"||e.k==="under",half=major?36e5:18e5;
  if(!out.some(w=>Math.abs(w.at-e.t)<9e5))out.push({k:e.k,major,at:e.t,from:e.t-half,to:e.t+half});
 }
 return out.sort((a,b)=>a.at-b.at);
}
// Moon factor: phase (new/full best) plus a boost inside solunar windows. Never below ~0.45,
// so quarter moons nudge the score instead of zeroing the factor.
function moonInfo(spot,ts=Date.now()){
 const p=moonPhase(ts),ph=Math.min(Math.abs(p),Math.abs(p-0.5),Math.abs(p-1));
 const phaseS=1-Math.min(1,ph/0.12);
 const w=solunarWindows(spot,ts).find(x=>ts>=x.from&&ts<=x.to);
 const s=0.45+0.35*phaseS+(w?(w.major?0.2:0.1):0);
 return{s:Math.min(1,s),illum:(1-Math.cos(2*Math.PI*p))/2,dff:(p-.5)*29.530588853,night:lightNow(spot,ts)==="Night",txt:moonLabel(p)+(w?(w.major?", major solunar period":", minor solunar period"):"")};
}
function windCompass(deg){
 if(deg==null||isNaN(deg))return null;
 const dirs=["N","NNE","NE","ENE","E","ESE","SE","SSE","S","SSW","SW","WSW","W","WNW","NW","NNW"];
 return dirs[Math.round(((deg%360)+360)%360/22.5)%16];
}
// Solunar windows in the next 24 hours, for display
const SOLN={over:"Major · moon overhead",under:"Major · moon underfoot",rise:"Minor · moonrise",set:"Minor · moonset"};
function solunarTimes(spot,ts=Date.now()){
 if(spot.lat==null||spot.lon==null)return null;
 const today=new Date(ts).toDateString();
 const fmt=t=>(new Date(t).toDateString()===today?"":new Date(t).toLocaleDateString([],{weekday:"short"})+" ")+new Date(t).toLocaleTimeString([],{hour:"numeric",minute:"2-digit"});
 return[...solunarWindows(spot,ts),...solunarWindows(spot,ts+864e5)]
  .filter((w,i,a)=>w.to>=ts&&w.from<ts+864e5&&a.findIndex(x=>Math.abs(x.at-w.at)<9e5)===i)
  .map(w=>({label:SOLN[w.k],fromTxt:fmt(w.from),toTxt:fmt(w.to),active:ts>=w.from&&ts<=w.to}));
}
function esc(s){return String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
// Next highs and lows from latest.json "tides" (ingest.py v3)
function tideTimes(spot,ts=Date.now()){
 const list=(spot.tides||[]).map(x=>({t:Date.parse(x.t),v:x.v,type:x.type})).filter(x=>!isNaN(x.t));
 return list.filter(x=>x.t>=ts).slice(0,4);
}
// Tide curve for the next 30 hours, drawn between predicted highs and lows (cosine shape)
function tideChart(spot,now=Date.now()){
 const ex=(spot.tides||[]).map(x=>({t:Date.parse(x.t),v:+x.v,type:x.type})).filter(x=>!isNaN(x.t)&&!isNaN(x.v)).sort((a,b)=>a.t-b.t);
 const t0=now-3*36e5,t1=now+30*36e5;
 if(ex.length<3||ex[0].t>now||ex[ex.length-1].t<now+6*36e5)return"";
 const lvl=t=>{for(let i=0;i+1<ex.length;i++){const a=ex[i],b=ex[i+1];if(t>=a.t&&t<=b.t)return a.v+(b.v-a.v)*(1-Math.cos(Math.PI*(t-a.t)/(b.t-a.t)))/2}return null};
 const pts=[];for(let t=t0;t<=t1;t+=9e5){const v=lvl(t);if(v!=null)pts.push([t,v])}
 if(pts.length<10)return"";
 const W=600,H=120,P=18,vs=pts.map(p=>p[1]),lo=Math.min(...vs),hi=Math.max(...vs),rg=Math.max(hi-lo,.2);
 const X=t=>(t-t0)/(t1-t0)*W,Y=v=>P+(H-2*P)*(1-(v-lo)/rg);
 const d=pts.map((p,i)=>`${i?"L":"M"}${X(p[0]).toFixed(1)} ${Y(p[1]).toFixed(1)}`).join("");
 const lab=ex.filter(x=>x.t>t0+18e5&&x.t<t1-18e5).map(x=>{const y=Y(x.v),up=x.type==="H";
  return`<circle cx="${X(x.t).toFixed(1)}" cy="${y.toFixed(1)}" r="3" fill="var(--ac)"/><text x="${X(x.t).toFixed(1)}" y="${(up?y-6:y+14).toFixed(1)}" text-anchor="middle" font-size="11" fill="var(--mu)">${up?"H":"L"} ${new Date(x.t).toLocaleTimeString([],{hour:"numeric",minute:"2-digit"})}</text>`}).join("");
 const nv=lvl(now),nx=X(now);
 return`<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Predicted tide for the next 30 hours" style="width:100%;height:auto;display:block;margin:4px 0 8px">
  <path d="${d}L${W} ${H}L0 ${H}Z" fill="var(--ac)" opacity=".12"/><path d="${d}" fill="none" stroke="var(--ac)" stroke-width="2"/>
  <line x1="${nx}" x2="${nx}" y1="4" y2="${H}" stroke="var(--tx)" stroke-dasharray="3 3" opacity=".5"/>${nv!=null?`<circle cx="${nx}" cy="${Y(nv).toFixed(1)}" r="5" fill="var(--tx)"/><text x="${nx+7}" y="12" font-size="11" fill="var(--tx)">tide now ${(Math.abs(nv)<0.05?0:nv).toFixed(1)} ft</text>`:""}${lab}</svg>`;
}
// Visibility text with where it came from
function visText(c,q){
 if(c.vis==null)return null;
 const m=(q&&q.vis_method)||"",tag=m.startsWith("turbidity")?"gauge":m.startsWith("satellite")?(m.includes("older")?"sat, older":"sat"):"est.";
 return`about ${c.vis} ft <span class="note">(${tag})</span>`;
}
// Short, specific tips from the current conditions
// River gauge summary for spots fed by the Mississippi or Atchafalaya
function riverPanel(spot){
 const g=spot.river&&DATA.rivers&&DATA.rivers[spot.river];if(!g)return"";
 const fs=g.levels&&(g.levels.minor||g.levels.action),wd=t=>new Date(t).toLocaleDateString([],{weekday:"short",month:"short",day:"numeric"});
 const line=x=>`<b>${esc(x.name)}</b>: ${x.stage} ft${x.d24!=null?(Math.abs(x.d24)<0.05?", steady over 24 h":`, ${x.d24>0?"up":"down"} ${Math.abs(x.d24).toFixed(1)} ft in 24 h`):""}${x.flow_kcfs?` · ${x.flow_kcfs.toLocaleString()}k cfs`:""}`;
 let h=`<div class="spotnote river"><div>${line(g)}${fs?` · flood stage ${fs} ft`:""}</div>`;
 if(g.crest)h+=`<div class="note">Forecast high ${(+g.crest.stage).toFixed(1)} ft on ${wd(g.crest.time)}.</div>`;
 if(g.upstream)h+=`<div class="note">Upstream: ${line(g.upstream)}</div>`;
 if(g.spillway_watch&&(spot.id==="pont"||spot.river==="miss"))h+=`<div class="warn bad" style="margin:8px 0 0"><b>Bonnet Carré Spillway watch.</b> The river at New Orleans is at or forecast near the level where the Corps of Engineers opens the spillway, which pours fresh, muddy river water into Lake Pontchartrain. Check the <a href="https://www.mvn.usace.army.mil/Missions/Mississippi-River-Flood-Control/Bonnet-Carre-Spillway-Overview/" target="_blank" rel="noopener">Corps of Engineers</a> for its status.</div>`;
 return h+`<div class="note"><a href="${esc(g.url)}" target="_blank" rel="noopener">River forecast from the National Weather Service</a></div></div>`;
}
// ---- 14-day trends from history.json ----
let HIST=null;
const TRENDS=[["temp","Water temp","°F"],["sal","Salinity"," ppt"],["vis","Visibility"," ft"],["wl_anom","Water vs tide table"," ft"],["wind","Wind"," mph"]];
function spark(vals,times,unit){
 const pts=vals.map((v,i)=>[times[i],v]).filter(p=>p[1]!=null);
 if(pts.length<6)return null;
 const W=180,H=44,t0=pts[0][0],t1=pts[pts.length-1][0],vs=pts.map(p=>p[1]),lo=Math.min(...vs),hi=Math.max(...vs),rg=hi-lo||1;
 const X=t=>(t-t0)/((t1-t0)||1)*(W-6)+3,Y=v=>H-5-(v-lo)/rg*(H-12);
 const d=pts.map((p,i)=>`${i?"L":"M"}${X(p[0]).toFixed(1)} ${Y(p[1]).toFixed(1)}`).join("");
 const last=pts[pts.length-1],wk=pts.find(p=>p[0]>=last[0]-7*864e5),ch=wk?last[1]-wk[1]:null;
 return{svg:`<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" style="width:100%;height:${H}px;display:block" aria-hidden="true">
  <path d="${d}L${X(last[0]).toFixed(1)} ${H}L${X(t0).toFixed(1)} ${H}Z" fill="var(--ac)" opacity=".12"/><path d="${d}" fill="none" stroke="var(--ac)" stroke-width="1.8" vector-effect="non-scaling-stroke"/>
  <circle cx="${X(last[0]).toFixed(1)}" cy="${Y(last[1]).toFixed(1)}" r="3" fill="var(--ac)"/></svg>`,
  now:last[1],ch,lo,hi,unit};
}
function trendsPanel(spot){
 if(!HIST||!HIST.t||HIST.t.length<6)return"";
 const times=HIST.t.map(x=>Date.parse(x)),S=(HIST.spots||{})[spot.id]||{},cards=[];
 for(const[k,l,u]of TRENDS){const r=S[k]&&spark(S[k],times,u);if(r)cards.push([l,r])}
 const rg=spot.river&&HIST.rivers&&HIST.rivers[spot.river];
 if(rg&&rg.stage){const r=spark(rg.stage,times," ft");if(r)cards.push(["River stage",r])}
 if(!cards.length)return"";
 const days=Math.max(1,Math.round((times[times.length-1]-times[0])/864e5));
 const fmt=v=>Math.abs(v)>=10?Math.round(v):Math.round(v*10)/10;
 return`<h3 style="margin-top:12px">Last ${days} day${days>1?"s":""}</h3><div class="trends">`+cards.map(([l,r])=>`<div class="trend"><span class="note">${l}</span>
  <b>${fmt(r.now)}${r.unit}</b>${r.ch!=null&&Math.abs(r.ch)>=0.05?` <span class="note">${r.ch>0?"+":""}${fmt(r.ch)} in 7 days</span>`:""}${r.svg}
  <span class="note">${fmt(r.lo)} to ${fmt(r.hi)}${r.unit}</span></div>`).join("")+`</div>`;
}
function tipsFor(spot,c){
 const t=[],inshore=spot.zone!=="offshore",v=c.vis,na=(spot.quality&&spot.quality.not_applicable)||[];
 if(v!=null){
  if(inshore){
   if(v<1.5)t.push(`Muddy water (about ${v} ft visibility): dark lures (black, purple, june bug) or bright chartreuse, a rattle or scent, and a slower retrieve so fish can find it.`);
   else if(v<4)t.push(`Stained water (about ${v} ft visibility): chartreuse, gold and glow colors show up well. A popping cork helps fish find the bait.`);
   else t.push(`Clear water (about ${v} ft visibility): natural colors (clear, silver, shrimp, smoke), a lighter leader and longer casts.`);
  }else{
   if(v>=30)t.push(`Blue water (about ${v} ft visibility): natural colors and fluorocarbon leaders. Pelagics often hold where clean water meets green.`);
   else if(v>=12)t.push(`Green water (about ${v} ft visibility): brighter skirts and lures (pink, chartreuse). Look for a clean-water edge nearby.`);
   else t.push(`Off-colored water (about ${v} ft visibility): rigs and bottom structure are a better bet than trolling for blue-water fish.`);
  }
 }
 const wd=c.wdir,ws=c.wind??0;
 if(inshore&&c.wl_anom!=null&&Math.abs(c.wl_anom)>=0.4){
  t.push(c.wl_anom<0?`Water is running ${Math.abs(c.wl_anom).toFixed(1)} ft below the tide tables. Fish deeper drains, bayou mouths and channel edges; shallow flats may be dry.`
   :`Water is running ${c.wl_anom.toFixed(1)} ft above the tide tables. Fish flooded grass edges and the backs of ponds where bait pushes in.`);
 }else if(inshore&&wd!=null&&ws>=12&&!na.includes("tide")){
  if(wd>=300||wd<=60)t.push(`${windCompass(wd)} wind at ${ws} mph pushes water out of the marsh, so tides can run lower than predicted. Fish deeper drains, bayou mouths and channel edges.`);
  else if(wd>=110&&wd<=220)t.push(`${windCompass(wd)} wind at ${ws} mph pushes Gulf water in, so tides can run higher than predicted. Fish flooded grass edges and the backs of ponds.`);
 }
 if(inshore&&ws>=15)t.push(`Breezy: fish a protected shoreline where you can hold the boat and the water is usually cleaner.`);
 const fp=c.fphase;
 if(fp&&fp.ph==="pre")t.push(`Cold front due ${whenTxt(Date.parse(fp.f.t))}${fp.f.drop_f?` (about ${fp.f.drop_f}°F cooler behind it)`:""}. Fish usually feed hard in the day before a front: go early, and be off the water before the wind shift and storms.`);
 else if(fp&&fp.ph==="passing")t.push(`A cold front is passing: expect a sudden wind shift to the north, gusts and possible storms. Watch the radar.`);
 else if(fp&&/^post[12]/.test(fp.ph)){
  t.push(`The front came through ${whenTxt(Date.parse(fp.f.t))}${fp.f.drop_f?`, about ${fp.f.drop_f}°F cooler`:""}. Clear skies and a cold north wind slow fish down: fish slower and deeper, and the afternoon warm-up is often best.`);
  if(inshore&&(fp.f.nwind||0)>=15)t.push(`North wind${fp.f.nwind?` up to ${fp.f.nwind} mph`:""} behind the front pushes water out of the marsh, so tides run low and shallow ponds drain. Fish the deeper bayous, drains and channel edges where shrimp and bait get flushed out.`);
 }
 else if(c.front!=null&&c.front<=-10)t.push(`Air temperature dropped ${-c.front}°F in 24 hours. After a front, fish slower and deeper; the afternoon warm-up is often best.`);
 else if(c.pres==="Falling")t.push(`Pressure is falling: fish often feed ahead of a front. Go early and keep an eye on the weather.`);
 const sh=c.shrimp;
 if(inshore&&sh&&sh.ph){
  if(sh.wo>=.5)t.push(`Fall shrimp run: white shrimp are flushing out of the marsh, most on falling tides right after fronts. Look for birds diving over open bays, and fish the outflow at bayou mouths, cuts and passes.`);
  else if(sh.bo>=.5)t.push(`Brown shrimp are leaving the marsh for the Gulf. Trout and reds stack at passes, islands and beachfronts on falling tides, often at night under lights.`);
  else if(sh.bi>=.5)t.push(`Young brown shrimp are moving into the marsh. Reds and trout follow them back into the bays and marsh edges as the water warms.`);
  else if(sh.wi>=.5)t.push(`Young white shrimp are filling the marsh: fish the grass edges, marsh drains and shell reefs where they collect.`);
 }
 if(!inshore&&c.weed!=null&&c.weed<=25){
  const age=spot.quality&&spot.quality.sources&&spot.quality.sources.weed?Math.round(spot.quality.sources.weed.age_min/1440):null;
  t.push(`Satellite shows floating sargassum about ${c.weed} mi from here${age!=null?` (image from ${age} day${age===1?"":"s"} ago; weed drifts, so search around it)`:""}. Run the weedlines and patches: mahi, tripletail and bait hold underneath. Turn on Weedlines on the map.`);
 }
 if(inshore&&c.rain!=null&&c.rain>=1.5)t.push(`${c.rain} in of rain in 48 hours: fresh runoff can push trout and reds toward saltier water nearer the Gulf.`);
 if(c.riv&&c.riv.pct>=80)t.push(`The river is high (${c.riv.pct}% of flood stage): expect fresh, muddy water near the river. Look for cleaner, saltier water farther from the outflow.`);
 else if(c.riv&&c.riv.trend==="Falling"&&c.riv.pct>=40)t.push(`The river is falling: fish often stack at cuts and drains where water pulls out of the flooded marsh and swamp.`);
 if(c.dtemp!=null&&c.dtemp<=-4)t.push(`Water cooled ${-c.dtemp}°F in a day: fish slide to deeper, slower water until it settles.`);
 return t.slice(0,5);
}
function goNoGo(spot,c){
 if(spot.zone!=="offshore")return null;
 const tr=DATA&&DATA.tropical;
 if(tr&&tr.rank>=4)return{lvl:"nogo",txt:"No-go — tropical storm threat to the coast"};
 if(c.alerts&&/Gale|Storm|Hurricane|Tropical|Hazardous Seas/i.test(c.alerts))return{lvl:"nogo",txt:"No-go — severe marine alert"};
 if(c.wave!=null&&c.wave>=7)return{lvl:"nogo",txt:`No-go — seas ${c.wave} ft`};
 if(c.wind!=null&&c.wind>=28)return{lvl:"nogo",txt:`No-go — wind ${c.wind} mph`};
 if((c.wave!=null&&c.wave>=4)||(c.wind!=null&&c.wind>=20))return{lvl:"caution",txt:"Caution — rough for small craft"};
 return{lvl:"go",txt:"Favorable seas / wind for many boats"};
}
function chlColor(chl){
 if(chl==null)return"#8ba5ab";
 if(chl<1)return"#1e6bd6";
 if(chl<2.5)return"#2a9d8f";
 if(chl<5)return"#6ab04c";
 if(chl<10)return"#c4a035";
 return"#8B4513";
}
async function shareScore(spName,spotName,total,labTxt){
 const url=location.href,text=`${spName} at ${spotName}: ${total} (${labTxt}) on OceanCast`;
 const msg=t=>{const m=$("shareMsg");if(m)m.textContent=t};
 try{if(navigator.share){await navigator.share({title:"OceanCast",text,url});return}}
 catch(e){if(e&&e.name==="AbortError")return}
 try{await navigator.clipboard.writeText(text+" "+url);msg("Link copied.")}
 catch(e){msg("Copy this link: "+url)}
}
// Links like #trout/barat open a species and spot directly
// A fish id from a link or storage: SP's own keys only ("constructor" is on every object)
const isFish=k=>typeof k==="string"&&Object.prototype.hasOwnProperty.call(SP,k);
function readHash(){
 const m=/^#([a-z]+)\/([A-Za-z0-9_-]+)$/.exec(location.hash||"");
 if(m&&isFish(m[1])&&(!DATA||DATA.spots.some(s=>s.id===m[2]))){sp=m[1];sel=m[2];return true}
 return false;
}
function writeHash(){const h=`#${sp}/${sel}`;if(location.hash!==h)try{history.replaceState(null,"",h)}catch(e){}
 try{localStorage.setItem("oc-last",JSON.stringify({sp,sel}))}catch(e){}}
// One score scale everywhere (colour-blind-safe, slate to green): SCN = class 0-3; col = readable text colour
// for numbers, dials and bars; badges and pins use data-s="0..3" for their fill and ink.
const SCN=s=>s>=75?3:s>=55?2:s>=35?1:0;
const col=s=>`var(--st${SCN(s)})`;
const lab=s=>s>=75?"Excellent":s>=55?"Good":s>=35?"Fair":"Poor";
// ---- Running as the iPhone app (Capacitor) or as the website ----
// Capacitor's own check first; the app's page address (capacitor:// or ionic://) as a backup.
const IS_APP=(()=>{try{const C=window.Capacitor;
 if(C&&typeof C.isNativePlatform==="function")return C.isNativePlatform()===true;
 return /^(capacitor|ionic):$/.test((window.location||{}).protocol||"")}catch(e){return false}})();
// Data files: the website loads its own copy (same as always); the app loads the live site's,
// from config.js dataUrl, because the app's own address only holds the copy bundled at build time.
const DATA_URL=(()=>{if(!IS_APP)return"";const u=String(((window.OC_CONFIG||{}).dataUrl)||"").trim();
 return /^https:\/\/[^\s"'<>]+\/$/.test(u)?u:"https://kenny-powers-55-g.github.io/LA-Fishing/"})();
const dataPath=f=>DATA_URL+f;
// Strips the characters needed to write HTML from every string in a loaded data file.
// Text is also escaped where it's displayed; this is the second line of defence.
function deepClean(o){if(Array.isArray(o)){for(let i=0;i<o.length;i++){const v=o[i];if(typeof v==="string")o[i]=v.replace(/[<>`]/g,"").replace(/"/g,"'");else if(v&&typeof v==="object")deepClean(v)}}
 else if(o&&typeof o==="object"){for(const k in o){const v=o[k];if(typeof v==="string")o[k]=v.replace(/[<>`]/g,"").replace(/"/g,"'");else if(v&&typeof v==="object")deepClean(v)}}return o}
let DATA=null,FC=null,sp="redfish",sel=null;
// Anonymous visit counts (count.js): which parts of the app a visit looked at, once per visit each
const ocEvent=n=>{try{if(window.ocCount)window.ocCount.event(n)}catch(e){}};
const $=id=>document.getElementById(id);

// Blank or 0 means "not set": nobody fishes at 0 ft, and a saved 0 used to drag every depth-sensitive fish to Poor.
function userDepth(){
 const ok=v=>v!==null&&v!==""&&!isNaN(+v)&&+v>0;
 const el=$("depthIn");
 if(el&&el.value!=="")return ok(el.value)?+el.value:null;
 try{const v=localStorage.getItem("la-fish-depth");if(ok(v))return +v}catch(e){}
 return null;
}
// The readings a score uses are the same for every fish at a spot, and working out the moon, light and
// front timing is the slow part. So they're worked out once per spot per minute and reused (the page
// scores every fish at every spot on each update). Treat the returned object as read-only.
let COND_CACHE=new WeakMap();
function condFor(spot,ts=Date.now(),depth=userDepth()){
 const key=Math.floor(ts/6e4)+"|"+(depth??"");let m=COND_CACHE.get(spot);
 if(m&&m.key===key&&m.src===spot.conditions)return m.c;
 const c={...spot.conditions,zone:spot.zone,spot:spot.base||spot.id,area:areaOfC(spot),alerts:(spot.alerts||[]).map(a=>a.event).join("|"),light:lightNow(spot,ts),moon:moonInfo(spot,ts),mon:monthOf(ts)};
 if(depth!=null)c.depth=depth;
 if(spot.zone==="offshore"&&spot.depth_ft>0)c.bdepth=spot.depth_ft;
 addCtx(c,spot,ts);COND_CACHE.set(spot,{key,src:spot.conditions,c});return c;
}
function score(spId,spot,ts=Date.now(),depth=userDepth()){return scoreC(spId,condFor(spot,ts,depth),spot.quality||{},ts)}
// Conditions for forecast hour i (shared by the outlook and the best-window finder)
const FC_KEYS=["temp","wind","cloud","pres","tide","trange","front","dtemp","rain","clar","wave","cur","tcur"];
function fcConditions(spot,f,i,ts,depth){
 const c={...spot.conditions,zone:spot.zone,spot:spot.base||spot.id,area:areaOfC(spot),light:lightNow(spot,ts),moon:moonInfo(spot,ts),mon:monthOf(ts)};
 if(depth!=null)c.depth=depth;
 if(spot.zone==="offshore"&&spot.depth_ft>0)c.bdepth=spot.depth_ft;
 for(const k of FC_KEYS)c[k]=f[k]?f[k][i]:null;
 return addCtx(c,spot,ts);
}
// One plain sentence for the reading that moves a score most, with its value: "Calm seas (2 ft)",
// "Slack tide", "Water 58°F, too cold". `good` is the reading's grade (0..1) for this fish.
function reasonText(R){
 if(R.k==="storm")return`${R.txt}: low oxygen and fish kills are common in marsh water for a while after`;
 const g=R.v>=.7,b=R.v<=.4,x=R.raw,t=R.txt;
 // Would a higher value grade better? Look a little, then further, either way: below a range's bottom the
 // grade is flat at 0 nearby, so a single small step can't tell "too cold" from "too warm".
 const low=d=>{if(typeof x!=="number")return false;const v=R.f(x);for(const k of[1,2.5,5,10,20]){const up=R.f(x+d*k)>v,dn=R.f(x-d*k)>v;if(up!==dn)return up}return false};
 switch(R.k){
  case"temp":return g?`Water ${t}, in the best range`:b?`Water ${t}, too ${low(2)?"cold":"warm"}`:`Water ${t}`;
  case"tide":return x==="Slack"?"Slack tide":g?`Moving tide (${String(x).toLowerCase()})`:`${x} tide`;
  case"wind":return g?`Light wind (${t})`:b?`Too windy (${t})`:`Breezy (${t})`;
  case"wave":return R.l==="Surf height"?(g?`Gentle surf (${t})`:b?`Heavy surf (${t})`:`Some surf (${t})`):g?`Calm seas (${t})`:b?`Rough seas (${t})`:`Choppy seas (${t})`;
  case"clar":return g?`${x} water`:b?`${x} water, hard to fish`:`${x} water`;
  case"sal":return g?`Good salinity (${t})`:b?`Too ${low(1)?"fresh":"salty"} (${t})`:`Salinity ${t}`;
  case"pres":return x==="Rising"&&b?"Rising pressure (after a front)":`${x} pressure`;
  case"trange":return g?`Good tide swing (${t})`:b?`${low(.3)?"Small":"Very big"} tide swing (${t})`:`Tide swing ${t}`;
  case"dtemp":{const a=Math.abs(x),dir=x<0?"cooled":"warmed";return a<1?"Water temperature steady":b?`Water ${dir} fast: ${a.toFixed(0)}°F since yesterday`:`Water ${dir} ${a.toFixed(a<2?1:0)}°F since yesterday`}
  case"front":return g?"Warming ahead of a front":b?(x<0?`Cold front just passed (${t} air)`:`Sharp warm-up (${t} air)`):"No front nearby";
  case"rain":return b?`Heavy rain lately (${t})`:"Little rain lately";
  case"light":return g?`Good light (${String(x).toLowerCase()})`:`${x}`;
  case"cloud":return`Cloud cover ${t}`;
  case"bdepth":return g?`Good depth of water (${t})`:`Wrong depth of water (${t})`;
  case"depth":return g?`Depth fits (${t.split(" (")[0]})`:`Depth is off (${t.split(" (")[0]})`;
  case"tcur":return g?`Good tidal current (${t})`:b?`${low(.2)?"Weak":"Very strong"} tidal current (${t})`:`Tidal current ${t}`;
  case"cur":return g?`Good current (${t})`:b?`${low(.2)?"Little":"Strong"} current (${t})`:`Current ${t}`;
  case"vis":return g?`Clean water (${t} visibility)`:b?`Dirty water (${t} visibility)`:`Visibility ${t}`;
  case"sbreak":return g?`Temperature break nearby (${t})`:"No temperature break nearby";
  case"riv":return b?`River high or rising (${t})`:`River ${t}`;
  case"level":return`Water level ${String(x).toLowerCase()}`;
  case"mon":case"monb":return g?`In season (${t})`:b?`Out of season (${t})`:`Early or late in the season (${t})`;
  case"oxy":return x==="Low"?"Low bottom oxygen (dead zone)":"Bottom oxygen OK";
  case"weed":return g?`Weedline ${t}`:"No weedline nearby";
  case"fphase":case"shrimp":return t;
  case"divert":return b?`Fresh river water (${t})`:t;
  case"moon":return R.l==="Full-moon spawning window"?(g?`Full-moon spawning window (${t})`:`Outside the full-moon window (${t})`):t;
  case"ssh_edge":return g?"Current edge nearby (eddy or Loop Current)":t;
  case"doxy":return b?`Low oxygen (${t})`:g?`Good oxygen (${t})`:`Oxygen ${t}`;
  case"wl_anom":return g?`Good water level (${t} vs the tide table)`:x<0?`Water blown out (${t} vs the tide table)`:`High water (${t} vs the tide table)`;
  default:return`${R.l}: ${t}`;
 }
}
// Inshore fish at offshore spots (and the other way round) aren't scored, except at the spots listed for that fish
function zoneGate(p,c){const z=c.zone||"inshore",home=p.zone||"inshore";if(z===home)return null;
 const extra=home==="offshore"?p.coast:p.near;
 if(extra&&c.spot&&extra.includes(c.spot))return z==="offshore"?offGate(c):null;
 return home==="offshore"?"Offshore species: choose an offshore spot":"Inshore species: choose an inshore spot"}
function scoreC(spId,c,q,ts=Date.now()){
 const p=SP[spId];
 const gate=closedNow(p,ts)||zoneGate(p,c)||p.gate(c); if(gate)return{gate};
 const na=q.not_applicable||[];
 // moon is always available when we inject it
 let usable=p.factors.filter(F=>!na.includes(F.k)&&(!F.months||F.months.includes(c.mon))&&(!F.when||F.when(c)));
 // Wind and waves are their own score (Dec 7 2026): they say whether the water is fishable, not whether fish bite,
 // so they stay out of the fish score. Taking wind out cost nothing measurable against LA Creel for any fish tested
 // (research/experiments-2026-12.md, F1). Each fish keeps its own wind and wave curves and weights, combined the same
 // way as the fish score (weighted geometric mean).
 const WW=usable.filter(F=>(F.k==="wind"||F.k==="wave")&&c[F.k]!=null),wind=WW.length?(()=>{
  const parts=WW.map(F=>({k:F.k,l:F.l,w:F.w,v:F.f(c[F.k]),txt:F.t(c[F.k])})),sw=parts.reduce((a,x)=>a+x.w,0)||1;
  const v=Math.exp(parts.reduce((a,x)=>a+x.w*Math.log(Math.max(x.v,.02)),0)/sw);
  return{v,score:Math.round(100*v),parts,txt:parts.map(x=>facName(x.l).toLowerCase()+" "+x.txt).join(", ")}})():null;
 usable=usable.filter(F=>F.k!=="wind"&&F.k!=="wave");
 const have=usable.filter(F=>c[F.k]!=null);
 if(!have.length)return{gate:"Not enough data right now"};
 // Factors are combined as a weighted geometric mean: one really bad condition (water far too cold,
 // dead slack tide) pulls the whole score down instead of being averaged away by the others.
 let sw=0,s=0,lg=0;
 // Personal tuning from your own catch log comes first; community tuning (anonymous reports) fills in the rest
 const ct=commCell(spId,c.area),CT=ct&&ct.tune,pt=tuneFor(spId),PT=pt&&pt.t;
 // Water clarity and lake temperature estimated from wind and air count half: they echo readings already scored
 const est=q.estimated||[],wOf=F=>F.w*((F.k==="clar"||F.k==="temp")&&est.includes(F.k)?.5:1)*(PT&&PT[F.k]||CT&&CT[F.k]||1);
 const rows=have.map(F=>{const v=F.f(c[F.k]),w=wOf(F);sw+=w;s+=w*v;lg+=w*Math.log(Math.max(v,.02));return{...F,w:Math.round(w*10)/10,v,raw:c[F.k],txt:F.t(c[F.k])}});
 const tw=usable.reduce((a,F)=>a+wOf(F),0);
 // one-sentence reason from the strongest positive or negative factor
 // (fresh water reading "good salinity" for a freshwater fish says nothing, so it never leads)
 const sorted=rows.filter(R=>!(R.k==="sal"&&R.v>=.9&&R.raw<1)).sort((a,b)=>Math.abs(b.v-0.5)*b.w-Math.abs(a.v-0.5)*a.w);
 const top=sorted[0];
 const isLim=R=>R.k==="temp"||R.k==="doxy"||R.k==="storm"||(p.limits||[]).includes(R.k);
 const reason=(()=>{const R=rows.filter(isLim).sort((a,b)=>a.v-b.v)[0];
  return R&&R.v<.375?reasonText(R):top?reasonText(top):""})();
 // A geometric mean alone lets lethal water still score in the 60s (one factor of many). Temperature and measured
 // oxygen are limits, not preferences: below half their subscore they cut the total, down to 15% of it at zero.
 // A fish can name more (p.limits): an open spillway for speckled trout.
 const lim=rows.filter(isLim),lv=lim.length?Math.min(...lim.map(R=>R.v)):1,mult=lv>=.5?1:.15+.85*lv/.5;
 const limR=mult<.75?lim.reduce((a,b)=>b.v<a.v?b:a):null;
 return{total:Math.round(100*Math.exp(lg/sw)*mult),wind,rows,coverage:sw/tw,limit:mult<1?Math.round(mult*100)/100:null,used:have.length,all:usable.length,
  missing:usable.filter(F=>c[F.k]==null).map(F=>F.l),reason,comm:ct&&have.some(F=>CT[F.k]&&!(PT&&PT[F.k]))?ct:null,tuned:!!(PT&&have.some(F=>PT[F.k]))};
}
// Cold fronts in the forecast for this spot, for the outlook
function frontWatch(spot){
 const fr=(spot.fronts||[]).filter(f=>Date.parse(f.t)>Date.now()-36e5*30);
 if(!fr.length)return`<div class="note" style="margin-bottom:6px">No cold front in the 7-day forecast.</div>`;
 return fr.map(f=>{const t=Date.parse(f.t),past=t<Date.now();
  return`<div class="frontw"><b>${past?"Cold front passed":"Cold front"}</b> ${whenTxt(t)} · about ${f.drop_f}°F cooler${f.nwind?` · north wind to ${f.nwind} mph`:""}${past?"":`<span class="note"> · best bite is usually the day before</span>`}</div>`}).join("");
}
function outlook(){
 const el=$("outlook"),spot=DATA.spots.find(s=>s.id===sel),f=FC&&FC.spots&&FC.spots[sel];
 if(!f){el.innerHTML=`<h3>7-day outlook</h3><div class="note">${FC_WAIT?"Loading the 7-day forecast…":"Forecast not available yet. It appears after the next data update."}</div>`;return}
 const hr=fcHours(spot,sp,f,Date.now()-36e5,Infinity);
 if(!hr.length){el.innerHTML=`<h3>7-day outlook</h3><div class="note">Forecast is out of date. It refreshes with the next data update.</div>`;return}
 const g0=scoreC(sp,fcConditions(spot,f,0,Date.parse(f.start),userDepth()),spot.quality||{},Date.now());
 if(hr.every(x=>x.v==null&&!x.dark)&&g0.gate){el.innerHTML=`<h3>7-day outlook</h3><div class="note">${esc(g0.gate)}</div>`;return}
 const fmt=ts=>new Date(ts).toLocaleTimeString([],{hour:"numeric"}),byDay={};
 for(const h of hr)(byDay[new Date(h.ts).toDateString()]=byDay[new Date(h.ts).toDateString()]||[]).push(h);
 const list=Object.values(byDay).map(pickWindow).filter(Boolean);
 if(!list.length){el.innerHTML=`<h3>7-day outlook</h3><div class="note">Not enough forecast data.</div>`;return}
 // Best day: the best window the boat can go out in, if any day has one
 const pool=list.some(d=>d.safe)?list.filter(d=>d.safe):list,best=pool.reduce((a,b)=>b.v>a.v?b:a);
 const wd=ts=>new Date(ts).toLocaleDateString([],{weekday:"short",month:"numeric",day:"numeric"});
 el.innerHTML=`<h3>7-day outlook: ${SP[sp].name} at ${esc(spot.name)}</h3>
  <p class="o7-best">${best.safe?"Best day":"Best scores (rough for your boat)"}: <b>${new Date(best.from).toLocaleDateString([],{weekday:"long"})}, ${esc(winTxt(best,false))}</b> (${best.v})</p>${frontWatch(spot)}`+
  list.map((d,i)=>{const day=Object.values(byDay).find(a=>dayKey(a[0].ts)===dayKey(d.from)),lit=day.filter(h=>h.v!=null),S=seaSeries(f),t0=Date.parse(f.start);
   const spk=lit.length>1?`<svg class="o7-sp" viewBox="0 0 72 24" aria-hidden="true"><polyline points="${lit.map((h,j)=>`${(j/(lit.length-1)*72).toFixed(1)},${(24-Math.max(0,h.v-40)/60*22).toFixed(1)}`).join(" ")}" fill="none" stroke="${col(d.v)}" stroke-width="2"/></svg>`:"";
   const wv=day.filter(h=>!h.dark).map(h=>S.wind[Math.round((h.ts-t0)/36e5)]).filter(v=>v!=null);
   const start=new Date(new Date(d.from).getFullYear(),new Date(d.from).getMonth(),new Date(d.from).getDate()).getTime();
   return`<button type="button" class="o7${i>=4?" dim":""}" data-hsday="${start}"><span class="o7-d">${new Date(d.from).toLocaleDateString([],{weekday:"short"})} ${new Date(d.from).getDate()}</span>${spk}<span class="o7-w">${esc(winTxt(d,false))}${wv.length?`<span class="note"> · wind ${spdRange(wv.map(v=>v))} ${windUnit()}</span>`:""}</span><b class="score" data-s="${SCN(d.v)}">${d.v}</b>${boatChip(d.lv,true)}</button>`}).join("")+
  `<div class="note" style="margin-top:8px">Best 3-hour window each day that ends before dark and stays within the wind and wave limits for your boat (when none does, it says so). Wind, rain, pressure and tides are forecasts, and later days are less reliable (faded). ${spot.zone==="offshore"?"Sea temperature, waves and current are model forecasts.":"Water temperature is estimated from the air-temperature forecast; salinity and water level are held at today's values."}</div>`;
}
let MAP=null,MK={};
// Satellite imagery layers (NASA GIBS). Dates step back a day if the newest tiles are not ready yet.
// Satellite layers from NASA GIBS. Each satellite's newest day can be several days old, so the
// page checks recent days on a tile over the Louisiana coast and uses the newest one with data.
const SATL={
 sst:{n:"Sea temperature",tips:"Cool is blue and purple, warm is red. Sharp color changes are temperature breaks.",
  src:[{id:"GHRSST_L4_MUR_Sea_Surface_Temperature",tms:"GoogleMapsCompatible_Level7",who:"MUR blended satellite"}]},
 chl:{n:"Chlorophyll (water color)",tips:"Blue is clean water; green to red is more plankton or muddy river water. Clouds leave gaps.",
  src:[{id:"VIIRS_NOAA21_Chlorophyll_a",tms:"GoogleMapsCompatible_Level7",who:"NOAA-21 VIIRS"},
       {id:"VIIRS_NOAA20_Chlorophyll_a",tms:"GoogleMapsCompatible_Level7",who:"NOAA-20 VIIRS"},
       {id:"OCI_PACE_Chlorophyll_a",tms:"GoogleMapsCompatible_Level7",who:"PACE OCI"},
       {id:"MODIS_Aqua_L2_Chlorophyll_A",tms:"GoogleMapsCompatible_Level7",who:"MODIS Aqua"}]}
};
const GIBS="https://gibs.earthdata.nasa.gov/wmts/epsg3857/best";
const PROBE=[[6,26,15],[6,26,16]];          // z/y/x tiles over the Louisiana shelf
let SATLAYER=null,SATREQ=0;
const satDate=o=>new Date(Date.now()-o*864e5).toISOString().slice(0,10);
// Share of a tile that has imagery (0 = error or empty). Falls back to "loaded" if pixels can't be read.
function probeTile(url){return new Promise(res=>{
 const im=new Image(),t=setTimeout(()=>res(0),9000);im.crossOrigin="anonymous";
 im.onload=()=>{clearTimeout(t);try{const c=document.createElement("canvas");c.width=c.height=32;const g=c.getContext("2d");
  g.drawImage(im,0,0,32,32);const d=g.getImageData(0,0,32,32).data;let n=0;for(let i=3;i<d.length;i+=4)if(d[i]>8)n++;res(n/1024)}catch(e){res(.5)}};
 im.onerror=()=>{clearTimeout(t);res(0)};im.src=url})}
async function newestDate(src){
 const key="la-fish-gibs-"+src.id,today=satDate(0);
 try{const c=JSON.parse(localStorage.getItem(key)||"null");if(c&&c.checked===today)return c.date}catch(e){}
 const days=[...Array(12)].map((_,i)=>satDate(i));
 const cov=await Promise.all(days.map(d=>Promise.all(PROBE.map(([z,y,x])=>probeTile(`${GIBS}/${src.id}/default/${d}/${src.tms}/${z}/${y}/${x}.png`))).then(a=>Math.max(...a))));
 const i=cov.findIndex(v=>v>=0.06),date=i<0?null:days[i];
 if(date)try{localStorage.setItem(key,JSON.stringify({checked:today,date}))}catch(e){}   // a miss is retried next time
 return date;
}
async function setSat(k){
 if(!MAP)return;const req=++SATREQ;if(SATLAYER){MAP.removeLayer(SATLAYER);SATLAYER=null}
 const S=SATL[k],note=$("satnote");if(!S){note.textContent="";return}
 note.textContent=`Finding the newest ${S.n.toLowerCase()} image…`;
 for(const src of S.src){
  const date=await newestDate(src);if(req!==SATREQ)return;      // user picked something else meanwhile
  if(!date)continue;
  SATLAYER=L.tileLayer(`${GIBS}/${src.id}/default/${date}/${src.tms}/{z}/{y}/{x}.png`,{opacity:.75,maxNativeZoom:7,maxZoom:16,attribution:"Imagery: NASA GIBS"}).addTo(MAP);
  const age=Math.round((Date.parse(satDate(0))-Date.parse(date))/864e5);
  note.textContent=`${S.n} from ${src.who}, ${new Date(date+"T12:00:00Z").toLocaleDateString([],{month:"short",day:"numeric"})}${age>1?` (${age} days old)`:""}. ${S.tips}`;
  return;
 }
 note.textContent=`No recent ${S.n.toLowerCase()} image covers the Louisiana coast right now (clouds or a satellite delay). Try again later.`;
}
// Base maps: street map, NOAA nautical chart (soundings and depth contours), NOAA depth shading.
// The NOAA chart cache numbers its levels 2 below standard web zoom (its level 0 = web zoom 2),
// so tiles are requested as tile/{z-2}/{y}/{x}.
// (guarded: if the map library didn't load, the rest of the page must still work)
const HAS_L=typeof L!=="undefined";
const NoaaChart=HAS_L&&L.TileLayer.extend({getTileUrl(c){
 return c.z<2?"":`https://gis.charttools.noaa.gov/arcgis/rest/services/MarineChart_Services/NOAACharts/MapServer/tile/${c.z-2}/${c.y}/${c.x}`}});
// NOAA NCEI bathymetry (ETOPO 2022 plus high-resolution coastal surveys) as colored shaded relief
const MERC=20037508.342789244;
const NceiShade=HAS_L&&L.TileLayer.extend({getTileUrl(c){
 const n=2**c.z,w=2*MERC/n,x0=-MERC+c.x*w,y1=MERC-c.y*w;
 return`https://gis.ngdc.noaa.gov/arcgis/rest/services/DEM_mosaics/DEM_global_mosaic_hillshade/ImageServer/exportImage?bbox=${x0},${y1-w},${x0+w},${y1}&bboxSR=3857&imageSR=3857&size=256,256&format=jpgpng&f=image`}});
const BASES={
 street:{mk:()=>L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:12,className:"basetiles",attribution:"© OpenStreetMap contributors"}),max:12,note:""},
 chart:{mk:()=>new NoaaChart("",{minZoom:2,maxZoom:16,maxNativeZoom:16,className:"basetiles",attribution:"NOAA Office of Coast Survey"}),max:16,
   note:"NOAA nautical chart with soundings and depth contours. Zoom in to read the soundings. Not for navigation."},
 shade:{mk:()=>new NceiShade("",{maxZoom:14,className:"basetiles",attribution:"NOAA NCEI DEM Global Mosaic"}),max:14,
   note:"Seafloor depth shading from NOAA NCEI: deeper water is darker blue. Shows the shelf edge, canyons and lumps; tap the map for a depth reading."}
};
let BASELAYER=null,DEPTHPIN=null;
function setBase(k){
 if(!MAP)return;const B=BASES[k]||BASES.street;
 if(BASELAYER)MAP.removeLayer(BASELAYER);
 {const ct=MAP.getContainer();for(const x of Object.keys(BASES))ct.classList.toggle("base-"+x,x===k||(!BASES[k]&&x==="street"))}
 BASELAYER=B.mk();let errs=0;
 BASELAYER.on("tileerror",()=>{if(++errs===6)$("basenote").textContent="This map layer isn't loading right now. Try another one."});
 BASELAYER.addTo(MAP);BASELAYER.bringToBack();MAP.setMaxZoom(B.max);
 $("basenote").textContent=B.note;
 try{localStorage.setItem("la-fish-mapbase",k)}catch(e){}
}
const dm=(v,pos,neg)=>{const a=Math.abs(v),d=Math.floor(a);return`${d}° ${((a-d)*60).toFixed(3)}′ ${v>=0?pos:neg}`};
// Depth at a point in metres (negative = below sea level). NOAA NCEI first, then the ERDDAP ETOPO1 copy.
let DEPTH_SRC="";
async function depthMeters(lat,lon){
 const tries=[
  ["NOAA NCEI bathymetry",async()=>{const g=encodeURIComponent(JSON.stringify({x:lon,y:lat,spatialReference:{wkid:4326}}));
   const r=await fetch(`https://gis.ngdc.noaa.gov/arcgis/rest/services/DEM_mosaics/DEM_global_mosaic/ImageServer/identify?geometry=${g}&geometryType=esriGeometryPoint&returnGeometry=false&returnCatalogItems=false&f=json`);
   const j=await r.json(),v=parseFloat(j.value);if(isNaN(v))throw 0;return v}],
  ["ETOPO1 depth model, about 1 mile cells",async()=>{
   const r=await fetch(`https://coastwatch.pfeg.noaa.gov/erddap/griddap/etopo180.json?altitude[(${lat.toFixed(4)})][(${lon.toFixed(4)})]`);
   if(!r.ok)throw 0;const v=+(await r.json()).table.rows[0].slice(-1)[0];if(isNaN(v))throw 0;return v}]];
 for(const[name,fn]of tries){try{const v=await Promise.race([fn(),new Promise((_,rej)=>setTimeout(rej,8000))]);DEPTH_SRC=name;return v}catch(e){}}
 return null;
}
async function depthAt(ll){
 $("depthinfo").classList.remove("hint");
 const el=$("depthinfo"),pos=`${dm(ll.lat,"N","S")}, ${dm(ll.lng,"E","W")} (${ll.lat.toFixed(4)}, ${ll.lng.toFixed(4)})`;
 if(DEPTHPIN)DEPTHPIN.setLatLng(ll);else DEPTHPIN=L.marker(ll,{icon:L.divIcon({className:"depthpin",iconSize:[12,12]}),interactive:false}).addTo(MAP);
 el.textContent=`${pos} · looking up depth…`;
 const m=await depthMeters(ll.lat,ll.lng);
 // NOAA's model has the sea floor, not lake bottoms: inland lakes come back as their surface height above sea
 // level, and shallow coastal lakes and marsh as about 0. Under 2 ft is treated as "not known", never as 0 ft.
 const ok=m!=null&&m<=-0.6,ft=ok?Math.round(-m*3.28084):null;
 const near=DATA&&DATA.spots.filter(s=>!s.user&&s.lat!=null&&s.zone!=="offshore").map(s=>({s,d:milesJS(ll.lat,ll.lng,s.lat,s.lon)})).sort((a,b)=>a.d-b.d)[0];
 const lake=near&&near.d<=6?near.s.name:null;
 if(m==null)el.textContent=`${pos} · depth lookup isn't available right now; switch the map to Nautical chart to read depths.`;
 else if(ok)el.textContent=`${pos} · about ${ft.toLocaleString()} ft deep (${DEPTH_SRC}; check your depth finder)`;
 else if(lake||m<0)el.textContent=`${pos} · depth not known here: NOAA's depth model doesn't map the bottom of ${lake||"lakes and marsh"}. ${near.d<=6&&/^lake average/.test(near.s.depth_src||"")&&near.s.depth_ft?`${lake} averages about ${near.s.depth_ft} ft (published survey). `:""}Check a lake map or your depth finder.`;
 else el.textContent=`${pos} · land, marsh, or a lake the depth model doesn't cover`;
 saveMySpotForm(ll,ft);
}
// ---- Map overlays: temperature breaks, color lines, Loop Current/eddies, rigs, reefs ----
const OVF={weeds:"ocean.json",breaks:"ocean.json",color:"ocean.json",ssh:"ocean.json",rigs:"rigs.json",reefs:"reefs.json",launches:"launches.json",tropical:"tropical.json",deadzone:"deadzone.json"},OVDATA={},OVLAYER={};
const OVCOL={weed:"#c9a227",breaks:"#ff4d2e",color03:"#1aa5c8",color1:"#3c9a3c",warm:"#ff2d7a",cold:"#3d6bff",rig:"#ffb400",reef:"#2bd4c4",launch:"#e8edf2"};
async function ovData(f){if(!(f in OVDATA))OVDATA[f]=fetch(dataPath(f)+"?t="+Math.floor(Date.now()/36e5)).then(r=>r.ok?r.json():null).then(d=>d&&deepClean(d)).catch(()=>null);return OVDATA[f]}
const ovDate=t=>{const d=new Date(t);return isNaN(d)?"":d.toLocaleDateString([],{month:"short",day:"numeric"})};
async function buildOverlay(k){
 if(k==="wind")return{layer:L.layerGroup(),note:"Wind forecast: pins show wind, not scores. Turn it off to see scores again."};
 if(k==="radar")return radarOverlay();
 if(k==="friends")return friendOverlay();
 const d=await ovData(OVF[k]);if(!d)return{layer:null,note:k==="deadzone"
  ?"not available: no summer survey map yet (NOAA's Gulf Hypoxia Watch is offline; the LSU-LUMCON cruise map is added each August)."
  :"isn't available yet (it's added by the next data update)"};
 const R=L.canvas({padding:.5}),line=(lines,color,w,dash)=>L.polyline(lines,{renderer:R,color,weight:w,opacity:.95,dashArray:dash,interactive:false});
 if(k==="breaks"){const b=d.sst_breaks;if(!b||!b.lines.length)return{layer:null,note:"no strong temperature breaks found in the latest image"};
  return{layer:line(b.lines,OVCOL.breaks,2.5),note:`<span class="legendline" style="border-color:${OVCOL.breaks}"></span>temperature breaks, ${ovDate(b.time)}`}}
 if(k==="color"){const c=d.color_lines;if(!c)return{layer:null,note:"no satellite image from the last 10 days (clouds, or the satellite feed is down)"};
  return{layer:L.layerGroup([line(c.levels["0.3"]||[],OVCOL.color03,2.2,"6 4"),line(c.levels["1"]||[],OVCOL.color1,2.2)]),
   note:`<span class="legendline" style="border-color:${OVCOL.color03};border-top-style:dashed"></span>blue water edge <span class="legendline" style="border-color:${OVCOL.color1}"></span>green water edge, ${ovDate(c.time)}`}}
 if(k==="ssh"){const h=d.ssh;if(!h)return{layer:null,note:"no recent sea height data"};
  return{layer:L.layerGroup([line(h.warm||[],OVCOL.warm,3),line(h.cold||[],OVCOL.cold,2,"4 4")]),
   note:`<span class="legendline" style="border-color:${OVCOL.warm}"></span>Loop Current and warm eddies <span class="legendline" style="border-color:${OVCOL.cold};border-top-style:dashed"></span>cold eddies, ${ovDate(h.time)}`}}
 if(k==="weeds"){const g=d.sargassum;if(!g)return{layer:null,note:"no recent sargassum image"};
  if(!g.patches||!g.patches.length)return{layer:null,note:`no floating sargassum found in the ${ovDate(g.time)} image`};
  const R3=L.canvas();
  return{layer:L.layerGroup(g.patches.map(([la,lo,n])=>L.circleMarker([la,lo],{renderer:R3,radius:Math.min(9,3+Math.sqrt(n)),color:"#5a4a00",weight:1,fillColor:OVCOL.weed,fillOpacity:.85,bubblingMouseEvents:false})
    .bindTooltip(`Floating sargassum (${n} satellite pixel${n>1?"s":""}), 7 days to ${ovDate(g.time)}`))),
   note:`<span class="legendline" style="border-color:${OVCOL.weed}"></span>sargassum patches, 7 days to ${ovDate(g.time)}${g.age_days>=5?` (${g.age_days} days old: weed drifts, so look nearby)`:""}`}}
 if(k==="tropical")return tropOverlay(d);
 if(k==="deadzone")return deadzoneOverlay(d);
 if(k==="launches"){const list=(d.launches||[]).filter(x=>!/\b(coast guard|uscg|navy|naval|military|air force|army|national guard|police|sheriff|fire department)\b/i.test(x[2]||"")),R=L.canvas();   // same as NOT_PUBLIC in ingest.pyif(!list.length)return{layer:null,note:"no launches loaded"};
  return{layer:L.layerGroup(list.map(([la,lo,n,nt])=>L.circleMarker([la,lo],{renderer:R,radius:5,color:"#0b2233",weight:2,fillColor:OVCOL.launch,fillOpacity:1,bubblingMouseEvents:false})
    .bindTooltip(`Boat launch: ${esc(n)}${nt?` (${esc(nt)})`:""}`))),
   note:`<span class="legendline" style="border-color:${OVCOL.launch}"></span>${list.length.toLocaleString()} public boat launches · © OpenStreetMap contributors`}}
 const list=k==="rigs"?d.rigs:d.reefs,col=k==="rigs"?OVCOL.rig:OVCOL.reef,R2=L.canvas();
 if(!list||!list.length)return{layer:null,note:"no locations loaded"};
 return{layer:L.layerGroup(list.map(([la,lo,n])=>L.circleMarker([la,lo],{renderer:R2,radius:k==="rigs"?3:5,color:"#000",weight:k==="rigs"?.5:1,fillColor:col,fillOpacity:.95,bubblingMouseEvents:false})
   .bindTooltip(`${k==="rigs"?"Platform":"Reef"}${n?": "+esc(n):""}`))),
  note:`<span class="legendline" style="border-color:${col}"></span>${list.length.toLocaleString()} ${k==="rigs"?"active platforms (BOEM)":"artificial reefs"}`};
}
// ---- Radar: live NWS reflectivity on the map, and storms near the selected spot ----
const RADAR="https://mapservices.weather.noaa.gov/eventdriven/rest/services/radar/radar_base_reflectivity/MapServer";
const RadarTiles=HAS_L&&L.TileLayer.extend({getTileUrl(c){
 const n=2**c.z,w=2*MERC/n,x0=-MERC+c.x*w,y1=MERC-c.y*w,t=Math.floor(Date.now()/3e5);
 return`${RADAR}/export?bbox=${x0},${y1-w},${x0+w},${y1}&bboxSR=3857&imageSR=3857&size=256,256&format=png32&transparent=true&f=image&_=${t}`}});
let RADAR_TIMER=null;
function radarOverlay(){
 const lyr=new RadarTiles("",{opacity:.7,maxZoom:16,attribution:"Radar: NWS"});
 clearInterval(RADAR_TIMER);RADAR_TIMER=setInterval(()=>{if(OVLAYER.radar&&OVLAYER.radar.layer===lyr)lyr.redraw();else clearInterval(RADAR_TIMER)},3e5);
 return{layer:lyr,note:`<span class="legendline" style="border-color:#2ecc40"></span>rain <span class="legendline" style="border-color:#e0161b"></span>heavy storms · NWS radar, refreshed every 5 min (about 10 min behind)`};
}
const RADAR_NEAR={};
async function radarNear(spot){
 const el=$("radarnear");if(!el||!spot||spot.lat==null)return;
 const key=spot.id,hit=RADAR_NEAR[key];
 const show=r=>{if(sel!==key||!$("radarnear"))return;const e=$("radarnear");
  if(r==null){e.textContent="";return}
  e.innerHTML=r>=50?`<span class="gono nogo">Thunderstorms on radar within 10 miles (${r} dBZ). Lightning is likely: get off the water.</span>`
   :r>=40?`<span class="gono caution">Heavy rain or storm cells on radar within 10 miles (${r} dBZ). Watch for lightning.</span>`
   :r>=20?`Rain showers on radar within 10 miles.`:`No rain on radar within 10 miles right now.`};
 if(hit&&Date.now()-hit.t<3e5){show(hit.v);return}
 const pts=[[0,0]];for(let a=0;a<8;a++){const r=a*Math.PI/4;pts.push([.145*Math.cos(r),.145*Math.sin(r)/Math.cos(spot.lat*Math.PI/180)])}
 const one=async([dy,dx])=>{const la=spot.lat+dy,lo=spot.lon+dx;
  const u=`${RADAR}/identify?geometry=${lo},${la}&geometryType=esriGeometryPoint&sr=4326&layers=all&tolerance=1&mapExtent=${lo-1},${la-1},${lo+1},${la+1}&imageDisplay=400,400,96&returnGeometry=false&f=json`;
  const j=await(await fetch(u)).json();let best=null;
  for(const r of j.results||[])for(const [k,v] of Object.entries(r.attributes||{}))if(/pixel|value/i.test(k)){const n=parseFloat(v);if(!isNaN(n)&&n>-30&&n<90)best=Math.max(best??n,n)}
  return best};
 try{const vals=(await Promise.all(pts.map(p=>one(p).catch(()=>undefined))));
  if(vals.every(v=>v===undefined))throw 0;
  const v=Math.round(Math.max(0,...vals.filter(x=>x!=null)));RADAR_NEAR[key]={t:Date.now(),v};show(v)}
 catch(e){show(null)}
}
// ---- Tidal current at the nearest NOAA current station ----
function currentPanel(spot){
 const c=spot.current;if(!c)return"";
 const tf=t=>new Date(t).toLocaleString([],{weekday:"short",hour:"numeric",minute:"2-digit"}),now=Date.now();
 const nxt=(c.events||[]).filter(e=>Date.parse(e.t)>now).slice(0,4);
 const word=e=>e.type==="slack"?"Slack":e.type==="flood"?`Max flood ${Math.abs(e.v)} kt`:`Max ebb ${Math.abs(e.v)} kt`;
 return`<h3 style="margin-top:4px">Tidal current</h3><div class="solunar"><span style="outline:2px solid var(--ac)"><b>${c.dir}</b> ${Math.abs(c.now).toFixed(1)} kt now</span>${nxt.map(e=>`<span><b>${word(e)}</b> ${tf(e.t)}</span>`).join("")}</div>
  <div class="note">NOAA prediction for ${esc(c.name)} (${c.mi} mi away). Wind and river flow can make the real current stronger, weaker or later.</div>`;
}
// ---- Freshwater diversions and the spillway ----
function divPanel(spot){
 const D=DATA.diversions||{},base=spot.base||spot.id,rel=Object.values(D).filter(d=>(d.spots||[]).includes(base));
 if(!rel.length&&spot.river!=="miss")return"";
 const row=d=>{const cls=d.status==="Open"?"st-open":d.status==="Flowing"?"st-flow":"";
  return`<div class="${rel.includes(d)?"on":""}">${esc(d.name)}: <span class="${cls}">${esc(d.status)}</span>${d.cfs!=null?` · ${d.cfs.toLocaleString()} cfs`:""} <span class="note">→ ${esc(d.affects)}</span>${d.status==="Unknown"?` <a class="note" href="${esc(d.url)}" target="_blank" rel="noopener">check status</a>`:""}</div>`};
 const open=rel.filter(d=>d.status==="Open"||d.status==="Flowing");
 return`<div class="spotnote"><b>River water let into the marsh</b><div class="divs" style="margin-top:4px">${Object.values(D).map(row).join("")}</div>
  ${open.length?`<div class="note" style="margin-top:4px">${esc(open.map(d=>d.name).join(" and "))} ${open.length>1?"are":"is"} putting river water into this area: expect fresher, muddier water near the outfall. Trout and reds slide toward saltier water; bass and catfish can move in.</div>`:""}
  <div class="note">Flow from USGS gauges.</div></div>`;
}
// ---- Dead zone (low bottom oxygen) from the summer survey: NOAA's map, or the LSU-LUMCON cruise map traced by hand ----
function deadzoneOverlay(d){
 const R=L.svg(),ls=[...(d.areas||[]).map(r=>L.polygon(r,{renderer:R,color:"#8e44ad",weight:1.5,fillOpacity:.25,interactive:false})),
  ...(d.lines||[]).map(p=>L.polyline(p,{renderer:R,color:"#8e44ad",weight:2,interactive:false}))];
 if(!ls.length)return{layer:null,note:"no survey data"};
 const yr=d.year,cur=yr===new Date().getFullYear();
 return{layer:L.layerGroup(ls),note:`<span class="legendline" style="border-color:#8e44ad"></span>low bottom oxygen${yr?`, ${/LUMCON/.test(d.source||"")?"LSU-LUMCON cruise":"NOAA survey"} ${yr}`:""}${cur?"":" (not this year's: shows where it usually forms)"} · forms each summer, gone by fall`};
}
// ---- Compare spots side by side ----
let CMP=null,CMP_Z=null;
// Every forecast hour for one spot and fish, from..to: the score, whether the hour is fishable light (an hour
// counts only if it ends by about 40 minutes after sunset, so no "best window" runs into the dark), and the
// go / caution / no-go verdict for the person's boat from the same wind, gust and wave forecast.
function fcHours(spot,spId,f,from,to){
 const t0=Date.parse(f.start),ud=userDepth(),S=seaSeries(f),hasW=S.wave.some(v=>v!=null),B=BOATS[boat()],out=[];
 for(let i=0;i<f.temp.length;i++){const ts=t0+i*36e5;if(ts<from)continue;if(ts>to)break;
  const dark=!SP[spId].night&&(lightNow(spot,ts)==="Night"||lightNow(spot,ts+80*6e4)==="Night"); // Night starts 60 min after sunset: +80 = the hour's end +20
  const r=dark?null:scoreC(spId,fcConditions(spot,f,i,ts,ud),spot.quality||{},ts);
  out.push({ts,v:r&&!r.gate?r.total:null,dark,lv:B?seaLevel(B,S.wind[i],S.gust[i],S.wave[i],hasW):2})}
 return out}
// The best 3-hour window among the hours given: the highest-scoring one the person's boat can go out in (an
// unknown boat verdict counts as fine). If no window is safe, the best one anyway, marked unsafe. When every
// window that day scores within 3 points of the best, it's a steady day rather than one special window.
function pickWindow(hs){
 const wins=[];for(let i=0;i+2<hs.length;i++){const w=hs.slice(i,i+3);if(w.some(x=>x.v==null)||w[2].ts-w[0].ts!==72e5)continue;
  const lvs=w.map(x=>x.lv).filter(v=>v!=null);
  wins.push({v:Math.round((w[0].v+w[1].v+w[2].v)/3),from:w[0].ts,to:w[0].ts+3*36e5,lv:lvs.length?Math.min(...lvs):null})}
 if(!wins.length)return null;
 const safe=wins.filter(w=>w.lv==null||w.lv===2),pool=safe.length?safe:wins,best=pool.reduce((a,b)=>b.v>a.v?b:a);
 const top=wins.reduce((a,b)=>b.v>a.v?b:a),day=new Date(best.from).toDateString(),same=pool.filter(w=>new Date(w.from).toDateString()===day);
 // steady only when the boat-safe windows run on without a gap (a no-go stretch in the middle isn't "steady all day")
 const run=same.every((w,i)=>!i||w.from-same[i-1].from===36e5);
 const lo=Math.min(...same.map(w=>w.v)),steady=run&&same.length>=3&&best.v-lo<=3?{from:same[0].from,to:same[same.length-1].to,lo,hi:best.v}:null;
 return{...best,safe:safe.length>0,rough:top!==best&&top.v>best.v+2&&top.lv!=null&&top.lv<2?top:null,steady}}
function bestWindowFor(spot,spId,hours=36){
 const f=FC&&FC.spots&&FC.spots[spot.id];if(!f)return null;
 const now=Date.now();return pickWindow(fcHours(spot,spId,f,now-18e5,now+hours*36e5));
}
// "Sat 6–9 AM", or "Sat 6 AM–5 PM (steady)", plus a warning when even the best window is rough for the boat
function winTxt(w,withDay=true){
 const d=t=>new Date(t).toLocaleDateString([],{weekday:"short"}),h=t=>new Date(t).toLocaleTimeString([],{hour:"numeric"});
 const r=w.steady?`${h(w.steady.from)}–${h(w.steady.to)}, steady`:`${h(w.from)}–${h(w.to)}`;
 return(withDay?d(w.from)+" ":"")+r+(w.safe?"":`, ${LV_TXT[w.lv??1].toLowerCase()} for your boat`)}
function compareSpots(){
 const el=$("compare");if(!el||!DATA)return;
 const ids=DATA.spots.map(s=>s.id),zone=SP[sp].zone||"inshore";
 if(CMP_Z!==zone){CMP=null;CMP_Z=zone}
 if(!CMP){let favsL=[];try{favsL=JSON.parse(localStorage.getItem("la-fish-favs")||"[]")}catch(e){}
  const inZ=id=>{const x=DATA.spots.find(s=>s.id===id);return x&&(x.zone||"inshore")===zone};
  CMP=[sel,...favsL.filter(x=>x!==sel&&ids.includes(x))].filter(inZ).slice(0,3);
  for(const s of DATA.spots){if(CMP.length>=3)break;if(!CMP.includes(s.id)&&(s.zone||"inshore")===(SP[sp].zone||"inshore"))CMP.push(s.id)}}
 CMP=[...new Set(CMP.filter(x=>ids.includes(x)))];
 for(const s of DATA.spots){if(CMP.length>=3)break;if(!CMP.includes(s.id)&&(s.zone||"inshore")===(SP[sp].zone||"inshore"))CMP.push(s.id)}
 const spots=CMP.map(id=>DATA.spots.find(s=>s.id===id));
 const R=spots.map(s=>({s,r:score(sp,s),w:bestWindowFor(s,sp),c:s.conditions||{}}));
 const top=Math.max(...R.map(x=>x.r.gate?-1:x.r.total));
 const rows=[["Score now",x=>x.r.gate?`<span class="note">${esc(x.r.gate)}</span>`:`<b style="color:${col(x.r.total)}">${x.r.total}</b> ${lab(x.r.total)}`],
  ["Best 3 hours (next 36 h)",x=>x.w?`<b style="color:${col(x.w.v)}">${x.w.v}</b> ${esc(winTxt(x.w))}`:"—"],
  ["Wind &amp; waves score",x=>x.r.wind?`<b style="color:${col(x.r.wind.score)}">${x.r.wind.score}</b> ${lab(x.r.wind.score)}`:"—"],
  ["Wind",x=>x.c.wind!=null?`${x.c.wind} mph${x.c.wdir!=null?" "+windCompass(x.c.wdir):""}`:"—"],
  ["Water temp",x=>x.c.temp!=null?x.c.temp+"°F":"—"],
  ["Visibility",x=>x.c.vis!=null?x.c.vis+" ft":"—"],
  ["Salinity",x=>x.c.sal!=null?x.c.sal+" ppt":"—"],
  ["Tide",x=>x.c.tide||"—"],
  ["Tidal current",x=>x.c.tcur!=null?`${x.c.tcur} kt ${(x.c.tdir||"").toLowerCase()}`:"—"],
  ["Waves",x=>x.c.wave!=null?(x.c.wave<1?"under 1 ft":x.c.wave+" ft"):"—"],
  ["Alerts",x=>(x.s.alerts||[]).length?`<span style="color:var(--r)">${esc(x.s.alerts.map(a=>a.event).join(", "))}</span>`:"None"]];
 const opt=cur=>DATA.spots.map(s=>`<option value="${s.id}"${s.id===cur?" selected":""}>${esc(s.name)}</option>`).join("");
 el.innerHTML=`<h3>Compare spots: ${SP[sp].name}</h3><div style="overflow-x:auto"><table class="cmp"><tr><th></th>${R.map((x,i)=>`<th><select data-cmp="${i}" aria-label="Spot ${i+1}">${opt(x.s.id)}</select></th>`).join("")}</tr>
  ${rows.map(([l,fn],ri)=>`<tr><td class="note">${l}</td>${R.map(x=>`<td${ri===0&&!x.r.gate&&x.r.total===top?' class="win"':""}>${fn(x)}</td>`).join("")}</tr>`).join("")}</table></div>`;
 el.querySelectorAll("[data-cmp]").forEach(s=>s.onchange=()=>{CMP[+s.dataset.cmp]=s.value;compareSpots()});
}
// ---- Season calendar ----
function seasonCal(){
 const el=$("seasonbody");if(!el||el.dataset.done===sp)return;el.dataset.done=sp;
 const m=new Date().getMonth(),shade=v=>v==null?"transparent":`color-mix(in srgb, var(--g) ${Math.round(v*100)}%, var(--bg))`;
 const closedIn=(p,mi)=>{if(!p.closed&&!p.dated)return false;const now=new Date(),y=now.getFullYear()+(mi<now.getMonth()?1:0);   // the next 12 months
  return[1,15,28].some(d=>closedNow(p,new Date(y,mi,d).getTime()))};
 let lastZ="",h=`<table class="scal"><tr><th></th>${MON.map((x,i)=>`<th${i===m?' class="now"':""}>${x[0]}</th>`).join("")}</tr>`;
 for(const [k,p] of Object.entries(SP)){const z=p.zone||"inshore",w=seasonOf(k);if(!w)continue;
  if(z!==lastZ){h+=`<tr><td colspan="13" class="note" style="padding-top:8px">${z==="offshore"?"Offshore":"Inshore and freshwater"}</td></tr>`;lastZ=z}
  h+=`<tr data-k="${k}"${k===sp?' style="font-weight:700"':""}><td>${p.name}</td>${w.map((v,i)=>closedIn(p,i)?`<td><div class="m" title="Closed season part of ${MON[i]}" style="background:repeating-linear-gradient(45deg,var(--r) 0 3px,transparent 3px 6px)"></div></td>`:`<td><div class="m${i===m?" now":""}" title="${p.name}, ${MON[i]}: ${v>=.8?"prime":v>=.5?"fair":"slow"}" style="background:${shade(v)}"></div></td>`).join("")}</tr>`}
 el.innerHTML=h+`</table><div class="note" style="margin-top:6px">Darker = better time of year. Striped = closed season. A rough guide from general Louisiana patterns; weather in a given year shifts it by weeks. Seasons and limits change: check LDWF and NOAA Fisheries.</div>`;
 el.querySelector("table").onclick=e=>{const tr=e.target.closest("tr[data-k]");if(tr){sp=tr.dataset.k;el.dataset.done="";render()}};
}
// ---- Save map tiles for offline use (NOAA chart and depth shading only) ----
const TILE_CACHE="la-fishing-tiles";
async function saveMapOffline(){
 const msg=t=>{$("savemapmsg").textContent=t};
 if(!MAP||!BASELAYER||!("caches" in window))return msg("Offline maps aren't supported in this browser.");
 const base=$("basesel").value;
 if(base==="street")return msg("The street map's terms don't allow saving areas. Switch to Nautical chart or Depth shading, then try again.");
 const b=MAP.getBounds(),z0=Math.max(5,MAP.getZoom()),z1=Math.min(z0+3,BASES[base].max),urls=[];
 const t=(lat,lon,z)=>[Math.floor((lon+180)/360*2**z),Math.floor((1-Math.log(Math.tan(lat*Math.PI/180)+1/Math.cos(lat*Math.PI/180))/Math.PI)/2*2**z)];
 for(let z=z0;z<=z1;z++){const[x0,y0]=t(b.getNorth(),b.getWest(),z),[x1,y1]=t(b.getSouth(),b.getEast(),z);
  for(let x=x0;x<=x1;x++)for(let y=y0;y<=y1;y++)urls.push(BASELAYER.getTileUrl({x,y,z}))}
 if(urls.length>1500)return msg(`That's ${urls.length.toLocaleString()} map tiles. Zoom in closer to the area you fish, then try again.`);
 const c=await caches.open(TILE_CACHE);let done=0,ok=0;
 const work=urls.slice(),run=async()=>{while(work.length){const u=work.pop();try{const r=await fetch(u,{mode:"no-cors"});await c.put(u,r);ok++}catch(e){}msg(`Saving map… ${++done} of ${urls.length}`)}};
 await Promise.all([run(),run(),run(),run()]);
 msg(`Saved ${ok} of ${urls.length} map tiles for this area (zoom ${z0}–${z1}). They'll show with no signal.`);
}
// ---- Tropical storms (NHC): banner, map layer, and effect on offshore go / no-go ----
const WWCOL={HWR:"#e0161b",HWA:"#ff6ec7",TWR:"#2563eb",TWA:"#f2c200"},WWTXT={HWR:"Hurricane warning",HWA:"Hurricane watch",TWR:"Tropical storm warning",TWA:"Tropical storm watch"};
function tropOverlay(d){
 const ls=[],R=L.svg();
 for(const o of d.outlook||[])for(const ring of o.rings)ls.push(L.polygon(ring,{renderer:R,color:"#f08d45",weight:1.5,dashArray:"5 4",fillOpacity:.12,interactive:true}).bindTooltip(`NHC 7-day outlook: ${esc(o.prob7||"low")} chance of development`));
 for(const s of d.storms||[]){
  for(const ring of s.cone)ls.push(L.polygon(ring,{renderer:R,color:"#3a3a3a",weight:1.5,fillColor:"#ffffff",fillOpacity:.3,interactive:false}));
  for(const p of s.track)ls.push(L.polyline(p,{renderer:R,color:"#111",weight:2,dashArray:"2 5",interactive:false}));
  for(const w of s.ww)ls.push(L.polyline(w.path,{renderer:R,color:WWCOL[w.kind]||"#e0161b",weight:6,opacity:.9}).bindTooltip(WWTXT[w.kind]||"Watch or warning"));
  for(const [la,lo,tau,kt,lbl,when] of s.points)ls.push(L.circleMarker([la,lo],{renderer:R,radius:tau?5:8,color:"#000",weight:1,fillColor:kt>=96?"#7a0a8a":kt>=64?"#e0161b":kt>=34?"#f2c200":"#3d9be9",fillOpacity:.95,bubblingMouseEvents:false})
   .bindTooltip(`${esc(s.type)} ${esc(s.name)}${tau?` · +${Math.round(tau)} h${when?" ("+esc(String(when))+")":""}`:" · now"}${kt?` · ${Math.round(kt*1.151)} mph`:""}`));
 }
 if(!ls.length)return{layer:null,note:"no active storms or Gulf outlook areas right now"};
 return{layer:L.layerGroup(ls),note:`${(d.storms||[]).length?`<span class="legendline" style="border-color:#3a3a3a"></span>forecast cone (NHC)`:""}${(d.outlook||[]).length?` <span class="legendline" style="border-color:#f08d45;border-top-style:dashed"></span>7-day outlook`:""}, ${ovDate(d.generated)} ${new Date(d.generated).toLocaleTimeString([],{hour:"numeric",minute:"2-digit"})}`};
}
function tropBanner(){
 const el=$("tropbar"),t=DATA&&DATA.tropical;if(!el)return;
 if(!t||t.rank<2){el.hidden=true;return}
 el.className="tropbar l"+t.rank;el.hidden=false;
 el.innerHTML=`<span>🌀 ${esc(t.text)}${t.stale?" (latest NHC update not reached; this may be a few hours old)":""}</span>
  <button type="button" id="tropmap">Show on map</button><a href="https://www.nhc.noaa.gov/" target="_blank" rel="noopener">NHC</a>`;
 $("tropmap").onclick=showTropical;
}
function showTropical(){
 const cb=document.querySelector('#overlays [data-ov="tropical"]');if(cb&&!cb.checked){cb.checked=true;setOverlay("tropical",true)}
 const m=$("mapcard");if(m&&m.scrollIntoView)m.scrollIntoView({behavior:"smooth",block:"start"});
 if(MAP&&DATA&&DATA.tropical&&DATA.tropical.rank>=3)MAP.setView([27.5,-90],5);
}
async function setOverlay(k,on){
 if(!MAP)return;
 if(OVLAYER[k]){MAP.removeLayer(OVLAYER[k].layer);delete OVLAYER[k]}
 if(on){const o=await buildOverlay(k);if(o.layer){o.layer.addTo(MAP);OVLAYER[k]=o}else OVLAYER[k]={layer:L.layerGroup(),note:`${{breaks:"Temp breaks",color:"Color lines",ssh:"Loop Current",rigs:"Rigs",reefs:"Reefs",launches:"Boat launches",tropical:"Tropical storms",radar:"Radar",deadzone:"Dead zone",friends:"Friends' spots"}[k]}: ${o.note}`}}
 $("ovnote").innerHTML=Object.values(OVLAYER).map(o=>o.note).join(" · ")+(Object.keys(OVLAYER).some(x=>x==="breaks"||x==="color"||x==="ssh"||x==="weeds")?" · Satellite analysis; lines move daily.":"");
 try{localStorage.setItem("la-fish-overlays",JSON.stringify(Object.keys(OVLAYER)))}catch(e){}
 if(k==="wind")windMapRefresh();
}
// "More layers": satellite pair, depth shading toggle, info buttons, open/closed state and the "· 2 on" count
const SAT_KEY="oc-satlayer",MORE_KEY="oc-morelayers";
function moreCount(){
 let n=document.querySelectorAll("#overlays input:checked").length;
 const t=$("moretx");if(t)t.textContent=n?`More layers · ${n} on`:"More layers";return n}
function setMoreOpen(open,save){
 const o=$("overlays"),b=$("morebtn");if(!o||!b)return;o.hidden=!open;b.setAttribute("aria-expanded",open);
 if(save)try{localStorage.setItem(MORE_KEY,open?"1":"0")}catch(e){}}
function initLayerPanel(){
 const sats=[...document.querySelectorAll("#overlays [data-sat]")];
 let sat="";try{sat=localStorage.getItem(SAT_KEY)||""}catch(e){}
 if(!SATL[sat])sat="";
 sats.forEach(cb=>{cb.checked=cb.dataset.sat===sat;cb.onchange=()=>{
  const k=cb.checked?cb.dataset.sat:"";sats.forEach(o=>{if(o!==cb)o.checked=false});
  try{if(k)localStorage.setItem(SAT_KEY,k);else localStorage.removeItem(SAT_KEY)}catch(e){}
  setSat(k);moreCount()}});
 if(sat)setSat(sat);
 const box=$("overlays");
 if(box)box.addEventListener("click",e=>{const b=e.target.closest(".lyr-i");if(!b)return;const x=$(b.getAttribute("aria-controls"));if(!x)return;
  const open=x.hidden;x.hidden=!open;b.setAttribute("aria-expanded",open)});
 if(box)box.addEventListener("change",()=>setTimeout(moreCount,0));
 const mb=$("morebtn");if(mb)mb.onclick=()=>setMoreOpen($("overlays").hidden,true);
 let open=false;try{open=localStorage.getItem(MORE_KEY)==="1"}catch(e){}
 setMoreOpen(open||moreCount()>0,false);
}
function initOverlays(){
 let saved=[];try{saved=JSON.parse(localStorage.getItem("la-fish-overlays")||"[]")}catch(e){}if(!Array.isArray(saved))saved=[];
 document.querySelectorAll("#overlays [data-ov]").forEach(cb=>{cb.checked=saved.includes(cb.dataset.ov);cb.onchange=()=>setOverlay(cb.dataset.ov,cb.checked);if(cb.checked)setOverlay(cb.dataset.ov,true)});
 moreCount();if(saved.length)setMoreOpen(true,false);
}
// ---- NWS marine forecast for the spot's zone ----
function marinePanel(spot){
 const m=spot.mzone&&DATA.marine&&DATA.marine[spot.mzone];if(!m||!m.periods||!m.periods.length)return"";
 return`<div class="marinefc"><div class="head"><b>NWS marine forecast</b><span class="note">${esc(m.issued)}</span></div>
  <div class="note">${esc(m.name)}</div>${m.headline?`<div class="warn" style="margin:0"><b>${esc(m.headline)}</b></div>`:""}
  ${m.periods.slice(0,3).map(p=>`<div><b>${esc(p.name)}:</b> ${esc(p.text)}</div>`).join("")}
  <a class="note" href="${esc(m.url)}" target="_blank" rel="noopener" style="color:var(--ac)">Full forecast from the National Weather Service</a></div>`;
}
// ---- My spots: pins you save on this device ----
// Water readings (temperature, salinity, tide, clarity, river) are borrowed from the nearest
// official spot; wind, clouds and pressure are fetched live for the pin from Open-Meteo.
const MY_KEY="la-fish-myspots";
// Saved pins can arrive from another device, a backup file or a friend, so only keep well-formed ones
function cleanMy(m){if(!m||typeof m!=="object")return null;const lat=+m.lat,lon=+m.lon;
 if(!isFinite(lat)||!isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180)return null;
 const d=m.depth_ft==null||m.depth_ft===""?null:+m.depth_ft;   // 0 or less = no survey there, so unknown
 return{id:/^u[a-z0-9]{1,20}$/.test(m.id)?m.id:"u"+Math.abs(Math.round(lat*1e5)^Math.round(lon*1e5)).toString(36),
  name:String(m.name??"My spot").replace(/[\u0000-\u001f]/g,"").slice(0,40)||"My spot",lat,lon,depth_ft:isFinite(d)&&Math.round(d)>0?Math.round(d):null}}
function getMy(){try{const a=JSON.parse(localStorage.getItem(MY_KEY)||"[]");return Array.isArray(a)?a.map(cleanMy).filter(Boolean):[]}catch(e){return[]}}
function saveMy(a){try{localStorage.setItem(MY_KEY,JSON.stringify(a))}catch(e){}}
function milesJS(la1,lo1,la2,lo2){const r=Math.PI/180,a=Math.sin((la2-la1)*r/2)**2+Math.cos(la1*r)*Math.cos(la2*r)*Math.sin((lo2-lo1)*r/2)**2;return 3959*2*Math.asin(Math.sqrt(a))}
function buildMySpot(m){
 const near=DATA.spots.filter(s=>!s.user&&s.lat!=null).reduce((b,s)=>{const d=milesJS(m.lat,m.lon,s.lat,s.lon);return!b||d<b.d?{s,d}:b},null);
 if(!near)return null;
 const b=JSON.parse(JSON.stringify(near.s));
 b.quality=b.quality||{};b.quality.borrowed={from:near.s.name,mi:Math.round(near.d)};
 return{...b,id:m.id,name:m.name,lat:m.lat,lon:m.lon,user:true,base:near.s.id,note:null,tides:near.s.tides,launch:null,
  depth_ft:m.depth_ft??null,depth_src:m.depth_ft!=null?"lookup at your pin":null};
}
function addMySpots(){
 DATA.spots=DATA.spots.filter(s=>!s.user);
 for(const m of getMy()){const s=buildMySpot(m);if(!s)continue;DATA.spots.push(s);
  if(FC&&FC.spots&&FC.spots[s.base])FC.spots[s.id]=FC.spots[s.base];liveWeather(s)}
}
async function liveWeather(s){
 try{
  const r=await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${s.lat}&longitude=${s.lon}&current=wind_speed_10m,wind_direction_10m,cloud_cover,surface_pressure&hourly=surface_pressure&past_hours=4&forecast_hours=1&wind_speed_unit=mph&timezone=GMT`);
  if(!r.ok)return;const j=await r.json(),c=j.current,h=j.hourly;
  const i=h.time.findIndex(t=>Date.parse(t+"Z")>=Date.parse(c.time+"Z")-3*36e5),d=i>=0&&h.surface_pressure[i]!=null?c.surface_pressure-h.surface_pressure[i]:null;
  COND_CACHE.delete(s);Object.assign(s.conditions,{wind:Math.round(c.wind_speed_10m),wdir:Math.round(c.wind_direction_10m),cloud:Math.round(c.cloud_cover)});
  if(d!=null)s.conditions.pres=d<=-1?"Falling":d>=1?"Rising":"Steady";
  const src={source:"Open-Meteo at your pin",age_min:0};Object.assign(s.quality.sources=s.quality.sources||{},{wind_mph:src,cloud:src,pres:src});
  if(DATA&&sel)render();
 }catch(e){}
}
function saveMySpotForm(ll,depthFt){
 const el=$("depthinfo"),id="u"+Date.now().toString(36);
 el.insertAdjacentHTML("beforeend",`<form class="myspotform" id="myspotform"><input id="myspotname" maxlength="40" placeholder="Name this spot" aria-label="Spot name" required>
  <button class="t" type="submit">Save as my spot</button></form>`);
 $("myspotform").onsubmit=e=>{e.preventDefault();const name=$("myspotname").value.trim();if(!name)return;
  const a=getMy();a.push({id,name,lat:+ll.lat.toFixed(5),lon:+ll.lng.toFixed(5),depth_ft:depthFt});saveMy(a);
  addMySpots();const s=DATA.spots.find(x=>x.id===id);if(s)addMarker(s);sel=id;pick();
  $("depthinfo").textContent=`Saved “${name}” on this device. It's in the spot list and on the map.`};
}
function removeMySpot(id){
 saveMy(getMy().filter(m=>m.id!==id));if(MK[id]&&MAP){MAP.removeLayer(MK[id]);delete MK[id]}
 DATA.spots=DATA.spots.filter(s=>s.id!==id);if(sel===id)sel=bestSpotId(sp);render();
}
// ---- Size and bag limits: only what LDWF's own 2026 regulations say (the saltwater table on LDWF's site and
// the 2026 regulations PDF, updated Sept. 21, 2026). Checked on REGS_CHECKED; tests/check_scoring.js warns when
// that's getting old. Lengths are inches; "over" is how many of the daily limit may be over the maximum.
// "spots" holds lake-specific rules, keyed by spot id. Fish LDWF doesn't list say so instead of guessing.
const REGS_CHECKED="2026-11-24";
const REG_SRC={salt:"https://www.wlf.louisiana.gov/page/recreational-saltwater-finfish",fresh:"https://www.wlf.louisiana.gov/assets/Resources/Publications/Regulations/26LAFW.pdf"};
const ATCH_LOW={min:12,len:"total length",bag:"5 a day (largemouth and spotted bass together)",note:"Lower Atchafalaya Basin, Grassy Lake, Lake Palourde, Lake Verret and connected waters, from Aug. 1, 2026. Applies to anyone using a boat launch in the area, wherever the fish were caught."};
const ATCH_CRAP={min:8,len:"total length",bag:"25 a day",note:"Lower Atchafalaya Basin, Grassy Lake, Lake Palourde, Lake Verret and connected waters, from Aug. 1, 2026. Applies to anyone using a boat launch in the area, wherever the fish were caught."};
const REGS={
 redfish:{min:18,max:27,over:0,len:"total length",bag:"4 a day",note:"None over 27 in. Redfish can't be kept in federal waters, and captain and crew on a charter trip can't keep any."},
 bullred:{min:18,max:27,over:0,len:"total length",bag:"4 a day",note:"Redfish over 27 in (bull reds) must be released. None can be kept in federal waters."},
 trout:{min:13,max:20,over:2,len:"total length",bag:"15 a day",note:"No more than 2 over 20 in. Captain and crew on a charter trip can't keep any. This rule ends Jan. 1, 2028 unless the Wildlife and Fisheries Commission renews it."},
 flounder:{bag:"10 a day",note:"No size limit. None may be kept Oct. 15 – Nov. 30, including flounder caught by accident."},
 sheepshead:{bag:"No limit",note:"No size or bag limit."},
 drum:{min:16,max:27,over:1,len:"total length",bag:"5 a day",note:"No more than 1 over 27 in, and it counts toward the 5."},
 spanish:{min:12,len:"fork length",bag:"15 a day"},
 kingmack:{min:24,len:"fork length",bag:"3 a day"},
 cobia:{min:36,len:"fork length",bag:"1 a day",note:"No more than 2 per boat."},
 tripletail:{min:18,len:"total length",bag:"5 a day"},
 snapper:{min:16,len:"total length",bag:"4 a day while open",note:"Louisiana sets the season each year and closes it when the state's share is caught. LDWF posts the catch so far every week. Charter and head boats with a federal permit have their own federal season set by NOAA, so they can be open when the state season is closed (and the other way round). You need Louisiana's free Recreational Offshore Landing Permit, and in federal waters circle hooks with natural bait.",
  links:[["LA Creel: catch so far","https://www.wlf.louisiana.gov/page/lacreel"],["LDWF red snapper page","https://www.wlf.louisiana.gov/page/red-snapper"]]},
 amberjack:{min:34,len:"fork length",bag:"1 a day",note:"Greater amberjack. Open Sept. 1 – Oct. 13 in 2026, then closed until Sept. 1, 2027 (state and federal). The season opens Sept. 1 each year and closes when the catch target is reached."},
 trigger:{min:15,len:"fork length",bag:"1 a day",note:"Closed Jan. 1 – end of Feb. and June 1 – July 31. Counts toward the 20-fish reef fish limit."},
 vermilion:{min:10,len:"total length",bag:"10 a day",note:"Counts toward the 20-fish reef fish limit."},
 mangrove:{min:12,len:"total length",bag:"10 a day",note:"Counts toward the 10-snapper limit (gray, cubera, mutton, yellowtail and others)."},
 cubera:{min:12,len:"total length",bag:"10 a day",note:"Counts toward the 10-snapper limit (gray, cubera, mutton, yellowtail and others)."},
 grouper:{bag:"4 a day, all groupers together",note:"Minimum total length: red and yellowfin 20 in, gag and black 24 in, scamp 16 in; yellowedge, snowy and warsaw none. No more than 2 red and 2 gag; warsaw and speckled hind 1 per boat. Gag has a short season set each year (Sept. 1–30 in 2026). Red, black, scamp, yellowfin and yellowmouth grouper close Feb. 1 – Mar. 31 beyond 20 fathoms (120 ft)."},
 yft:{min:27,len:"curved fork length",bag:"3 a day",note:"No more than 3 per person on board, however long the trip. In federal waters you need a federal HMS Angling (or Charter/Headboat) permit."},
 wahoo:{bag:"5 a day",note:"No size limit."},
 marlin:{min:99,len:"lower jaw fork length",bag:"No bag limit",note:"You need a federal HMS Angling (or Charter/Headboat) permit. Report every marlin you keep to NOAA Fisheries within 24 hours."},
 swordfish:{min:47,len:"lower jaw fork length",bag:"1 per person, up to 4 per boat",note:"You need a federal HMS Angling (or Charter/Headboat) permit. Report every swordfish you keep to NOAA Fisheries within 24 hours."},
 bass:{bag:"10 a day",note:"No size limit statewide.",spots:{atch:ATCH_LOW,verret:ATCH_LOW,palourde:ATCH_LOW,henderson:ATCH_LOW,
  falseriver:{min:14,len:"total length",bag:"5 a day"},toledo:{min:14,len:"total length",bag:"8 a day with spotted bass",note:"The 14 in minimum is for largemouth; spotted bass have no size limit here."},
  caddo:{bag:"8 a day, no more than 4 over 18 in",slot:[14,18],over:4,len:"total length",note:"Largemouth 14–18 in must be released."},
  povertypoint:{bag:"8 a day, no more than 1 over 19 in",slot:[15,19],over:1,len:"total length",note:"Largemouth 15–19 in must be released."}}},
 spotbass:{bag:"10 a day with largemouth",note:"No size limit statewide.",spots:{atch:ATCH_LOW,verret:ATCH_LOW,palourde:ATCH_LOW,henderson:ATCH_LOW,
  falseriver:{min:14,len:"total length",bag:"5 a day (largemouth and spotted bass together)"},
  povertypoint:{bag:"8 a day with largemouth, no more than 1 over 19 in",slot:[15,19],over:1,len:"total length",note:"The 15–19 in protected slot is written for largemouth; release spotted bass in it too unless LDWF tells you otherwise."},
  toledo:{bag:"8 a day with largemouth",note:"No size limit for spotted bass."},caddo:{bag:"8 a day with largemouth",note:"No size limit for spotted bass."}}},
 crappie:{bag:"50 a day (100 in possession)",note:"No size limit statewide.",spots:{atch:ATCH_CRAP,verret:ATCH_CRAP,palourde:ATCH_CRAP,henderson:ATCH_CRAP,
  caddo:{bag:"25 a day"},povertypoint:{bag:"25 a day"},toledo:{bag:"25 a day"},darbonne:{bag:"50 a day, no more than 7 over 12 in"}}},
 catfish:{bag:"100 a day, blue, channel and flathead together",note:"Statewide minimum length: blue 12 in, channel 11 in, flathead 14 in; up to 25 undersized may be kept in total.",
  spots:{caddo:{bag:"Blue and channel 50 a day together, no more than 5 over 30 in; flathead 10 a day",note:"Blue and channel: no minimum length. Flathead minimum 18 in."},toledo:{bag:"Blue and channel 50 a day together, no more than 5 over 30 in; flathead 10 a day",note:"Blue and channel: no minimum length. Flathead minimum 18 in."}}},
 bream:{bag:"No limit",note:"No size or bag limit statewide."},
 blackfin:{bag:"No limit",note:"No Louisiana or federal size or bag limit: blackfin isn't one of the tunas NOAA's HMS program manages. Florida's limit applies only in Florida waters."},
 mahi:{bag:"No limit",note:"No size or bag limit in Louisiana or Gulf federal waters. Atlantic and Florida rules differ."},
 tarpon:{bag:"No limit",note:"No Louisiana size or bag limit. LDWF lists tarpon as a species of concern: release them and keep big fish in the water."},
 jack:{bag:"No limit",note:"No Louisiana size or bag limit."},
 pompano:{bag:"No limit",note:"No Louisiana recreational size or bag limit."},
 whitetrout:{bag:"No limit",note:"No size or bag limit for white (sand or silver) trout. Don't mix up small speckled trout (13 in minimum) with white trout: specks have spots on the back and tail."},
 gar:{bag:"No limit",note:"No size or bag limit in Louisiana, and bowfishing is legal for gar."},
 chinquapin:{bag:"No limit",note:"No size or bag limit statewide."},
 whitebass:{bag:"50 a day",spots:{caddo:{bag:"25 a day"},toledo:{bag:"25 a day"}}},
 striper:{bag:"5 a day",note:"No more than 2 over 30 in."},
 choupique:{min:16,len:"total length",bag:"No limit"},
 gaspergou:{min:12,len:"total length",bag:"25 a day"}};
// One fish at one spot: the statewide rule with any lake-specific rule laid over it
function regFor(k,spot){const R=REGS[k];if(!R)return null;const x=spot&&R.spots&&R.spots[spot.base||spot.id];return x?{...R,...x,note:[x.note,R.note&&!/statewide/i.test(R.note)?R.note:""].filter(Boolean).join(" "),local:true}:R}
const regSize=R=>R.slot?`${R.slot[0]}–${R.slot[1]} in protected slot (release)`:R.min&&R.max?`${R.min}–${R.max} in`:R.min?`${R.min} in minimum`:"No size limit";
// Keep or release, for a fish of a given length (inches)
function keepCheck(k,inches,spot){const R=regFor(k,spot);if(!R||!(inches>0))return null;
 if(R.min&&inches<R.min)return{ok:false,txt:`Under the ${R.min} in minimum: release it.`};
 if(R.slot&&inches>=R.slot[0]&&inches<=R.slot[1])return{ok:false,txt:`Inside the ${R.slot[0]}–${R.slot[1]} in protected slot: release it.`};
 if(R.slot&&inches>R.slot[1])return{ok:true,txt:`Over the slot: a keeper, but only ${R.over} of your daily limit may be over ${R.slot[1]} in.`};
 if(R.max&&inches>R.max)return{ok:R.over>0,txt:R.over>0?`Over ${R.max} in: only ${R.over} of your daily limit may be over.`:`Over the ${R.max} in maximum: release it.`};
 return{ok:true,txt:R.min||R.max||R.slot?`Keeper size (${regSize(R)}, ${R.len||"length"}).`:"No size limit."}}
// ---- Where the rules are ----
const RULES={salt:["Louisiana saltwater seasons and limits","https://wlf.louisiana.gov/fishing/saltwater-seasons-limits"],
 fresh:["Louisiana freshwater creel and size limits","https://wlf.louisiana.gov/fishing/freshwater-creel-size-limits"]};
const FRESH_SP=new Set(["bass","crappie","catfish","bream","whitebass","striper","spotbass","chinquapin","choupique","gar","gaspergou"]);
// Yearly notices that aren't a full closure (the fish stays legal somewhere), by Louisiana calendar day
const NOTICES={grouper:[{from:"02-01",to:"03-31",txt:"Feb. 1 – Mar. 31: red, black, scamp, yellowfin and yellowmouth grouper are closed beyond 20 fathoms (120 ft). Yellowedge, snowy, warsaw and speckled hind stay open."}]};
const noticeFor=(k,ts=Date.now())=>{const md=CT_DAY.format(ts).slice(5);return(NOTICES[k]||[]).filter(r=>md>=r.from&&md<=r.to).map(r=>r.txt)};
function regsHTML(spId,spot){
 const p=SP[spId],R=regFor(spId,spot),fresh=FRESH_SP.has(spId),cl=closedNow(p),chk=new Date(REGS_CHECKED+"T12:00:00").toLocaleDateString([],{month:"short",day:"numeric",year:"numeric"});
 const src=`<a href="${fresh?REG_SRC.fresh:REG_SRC.salt}" target="_blank" rel="noopener">LDWF ${fresh?"2026 regulations":"saltwater limits"}</a>`;
 if(spId==="crab")return`<div class="regs"><b>Rules</b><p class="note">12 dozen (144) per person a day and in possession. No recreational size limit. Egg-bearing (sponge) females must go back right away. Up to 10 traps per licensed person, each tagged with your license number and floated. No baiting, checking or pulling traps from ½ hour after sunset to ½ hour before sunrise. A fishing license is required, even for nets and lines.</p><p class="note">Most Februaries LDWF closes a few areas to crab traps for about two weeks to clear out lost traps; nets and lines stay legal. Check before you set traps then.</p><p class="note">Check ${src}, checked ${chk}.</p></div>`;
 if(!R)return`<div class="regs"><b>Size and bag limits</b><p class="note">${esc(p.name)} isn't in LDWF's 2026 table, so Louisiana sets no size or bag limit for it.${p.zone==="offshore"||spId==="crab"?" Federal rules can apply past state waters; check NOAA Fisheries.":""} Checked ${chk}: ${src}.</p></div>`;
 return`<div class="regs"><b>Size and bag limits</b>${R.local?` <span class="note">at ${esc(spot.name)}</span>`:""}<ul class="reglist">
  <li><span>Size</span><b>${esc(regSize(R))}${R.len&&(R.min||R.slot)?` <span class="note">${esc(R.len)}</span>`:""}</b></li>
  <li><span>Keep</span><b>${esc(R.bag)}</b></li>
  <li><span>Season</span><b class="${cl?"closed":""}">${cl?"Closed now":"Open now in state waters"}</b></li></ul>
  ${R.note?`<p class="note">${esc(R.note)}</p>`:""}${cl?`<p class="note">${esc(cl)}.</p>`:""}${noticeFor(spId).map(t=>`<p class="note"><b>${esc(t)}</b></p>`).join("")}
  ${(R.links||[]).length?`<p class="note">${R.links.map(([t,u])=>`<a href="${u}" target="_blank" rel="noopener">${esc(t)}</a>`).join(" · ")}</p>`:""}
  <p class="note">From ${src}, checked ${chk}. Rules change: confirm before you keep fish.</p></div>`}
function rulesPanel(spId,spot){
 const p=SP[spId],r=RULES[FRESH_SP.has(spId)?"fresh":"salt"];
 let h=regsHTML(spId,spot)+`<div class="note rules">More: <a href="${r[1]}" target="_blank" rel="noopener">${r[0]} (LDWF)</a>.`;
 if(spot.zone!=="offshore"&&!FRESH_SP.has(spId))h+=` Oyster harvest areas open and close through the year: <a href="https://ldh.la.gov/bureau-of-sanitarian-services/molluscan-shellfish-program" target="_blank" rel="noopener">LDH shellfish maps</a>.`;
 if(p.zone==="offshore")h+=` Many offshore species also need Louisiana's free Recreational Offshore Landing Permit, and federal rules apply past state waters.`;
 if((spId==="bass"||spId==="spotbass"||spId==="crappie")&&["atch","verret","palourde","henderson"].includes(spot.base||spot.id))
  h+=` <a href="https://www.wlf.louisiana.gov/news/new-fishing-regs-in-atchafalaya-basin-on-aug-1" target="_blank" rel="noopener">Map of the Atchafalaya Basin area with the Aug. 1, 2026 rules</a>.`;
 return h+`</div>`;
}
// ---- Phone alerts: help writing a rule for alerts.json ----
function repoInfo(){const m=/^([^.]+)\.github\.io$/.exec(location.hostname),seg=location.pathname.split("/").filter(Boolean)[0];
 return m&&seg?{owner:m[1],repo:seg}:null}
// The site owner sees the phone-alert rule helper on a local copy (or with #owner in the address); visitors don't
const OWNER=/^(localhost|127\.0\.0\.1)$/.test(location.hostname)||/(^|[#&])owner\b/.test(location.hash);
function alertHelp(spId,spot,total){
 if(spot.user)return`<div class="note">Phone alerts work for the site's spots, not for spots you add yourself.</div>`;
 const rule={species:spId,spots:[spot.id],min_score:Math.min(95,Math.max(70,Math.round(((total||70)+5)/5)*5)),days:["Fri","Sat","Sun"]};
 const ri=repoInfo(),edit=ri?`https://github.com/${ri.owner}/${ri.repo}/edit/main/alerts.json`:null;
 return`<details class="alerthelp"><summary class="t" style="display:inline-flex">Site owner: phone alerts with ntfy</summary>
  <p class="note">The hourly update can send a notification to your phone (free ntfy app) when a good window is coming. Add this rule to <code>alerts.json</code> in your GitHub repository${edit?` (<a href="${edit}" target="_blank" rel="noopener">edit it here</a>)`:""}, inside the <code>"rules"</code> list:</p>
  <pre id="ruletxt">${esc(JSON.stringify(rule))}</pre><button type="button" class="t" id="copyrule">Copy rule</button> <span class="note" id="copymsg"></span>
  <p class="note">Change <code>min_score</code> or <code>days</code> to taste. Setup steps are at the top of <code>alerts.json</code>.</p></details>`;
}
function addMarker(s){
 if(!MAP||s.lat==null||MK[s.id])return;
 MK[s.id]=L.marker([s.lat,s.lon],{icon:pinIcon(s,null),keyboard:false,riseOnHover:true,title:s.name}).addTo(MAP).on("click",()=>{sel=s.id;
  if(document.body.classList.contains("mapfull")){countView();render();pinPreview()}else pick()});
}
// Where the map starts for someone without a saved view: their launch area from setup, or else the area
// around today's best spot for their fish (with other top spots within 80 miles), instead of every spot from the deep Gulf to north Louisiana. On phones the
// panel overlaps the bottom of the map, so leave room there.
function startPoints(){
 const pool=DATA.spots.filter(s=>s.lat!=null&&!s.user),area=getArea(),ud=userDepth();
 let pts=area?pool.filter(s=>areaOfC(s)===area):[];
 if(pts.length<2){const top=pool.map(s=>({s,r:score(sp,s,Date.now(),ud)})).filter(x=>!x.r.gate).sort((a,b)=>b.r.total-a.r.total).slice(0,8).map(x=>x.s);
  pts=top.length?top.filter(s=>milesJS(s.lat,s.lon,top[0].lat,top[0].lon)<=80):[];         // the best spot and the good ones near it
  if(pts.length===1){const n=pool.filter(s=>s!==pts[0]&&milesJS(s.lat,s.lon,pts[0].lat,pts[0].lon)<=25);if(n.length)pts=pts.concat(n)}}
 if(pts.length<2)pts=pool;
 return pts.map(s=>[s.lat,s.lon])}
function fitStart(){if(!MAP||!DATA)return;try{MAP.fitBounds(startPoints(),{paddingTopLeft:[30,40],paddingBottomRight:[30,isPhoneLayout()?70:30],maxZoom:10})}catch(e){}}
function mapInit(){
 if(typeof L==="undefined"||MAP){if(typeof L==="undefined")$("mapcard").hidden=true;return}
 try{MAP=L.map("map",{scrollWheelZoom:false,tapTolerance:15,touchZoom:true,dragging:true});
  let base="chart";try{base=localStorage.getItem("la-fish-mapbase")||"chart"}catch(e){}
  if(base==="gebco")base="shade";if(!BASES[base])base="street";$("basesel").value=base;setBase(base);
  $("basesel").onchange=e=>setBase(e.target.value);
  initLayerPanel();
  if(innerWidth>=900)MAP.scrollWheelZoom.enable();
  $("mapsize").onclick=()=>{if(isPhoneLayout()){setMapFull(!document.body.classList.contains("mapfull"));return}
   const big=document.body.classList.toggle("bigmap");
   $("mapsize").setAttribute("aria-pressed",big);$("mapsize").title=big?"Show the panel":"Full map";
   MAP.scrollWheelZoom.enable();setTimeout(()=>MAP.invalidateSize(),320)};
  // Phones and tablets: dragging, pinching or tapping the map opens it full screen
  {let down=0;const cont=MAP.getContainer(),skip=".leaflet-control,.leaflet-marker-icon,.fabs,.mapbar,.legend,#depthinfo,#mfchip,#pinprev,.leaflet-popup";
   cont.addEventListener("pointerdown",e=>{down=e.target.closest(skip)?0:Date.now()},{passive:true});
   const go=()=>{if(down&&Date.now()-down<4000&&isPhoneLayout()&&!document.body.classList.contains("mapfull"))setMapFull(true)};
   MAP.on("dragstart",go);MAP.on("zoomstart",go);MAP.on("click",go)}
  const lp=(open,fromBack)=>{const was=$("mapcard").classList.contains("layers-open");if(was===open)return;
   $("mapcard").classList.toggle("layers-open",open);$("layersbtn").setAttribute("aria-expanded",open);
   if(open)ovlPush("layers",()=>lp(false,true));else if(!fromBack)ovlPop("layers")};
  $("layersbtn").onclick=()=>lp(!$("mapcard").classList.contains("layers-open"));
  $("mapcard").addEventListener("click",e=>{if(e.target===$("mapcard")&&$("mapcard").classList.contains("layers-open"))lp(false)});   // the dimmed area around the sheet on phones
  $("layersclose").onclick=()=>lp(false);
  document.addEventListener("keydown",e=>{if(e.key==="Escape"&&$("mapcard").classList.contains("layers-open")&&!document.querySelector("dialog[open]")){lp(false);const b=$("layersbtn");if(b)b.focus()}});
  let ME=null;
  $("locate").onclick=()=>{if(!navigator.geolocation){$("depthinfo").textContent="Location isn't available in this browser.";return}
   $("depthinfo").textContent="Finding you…";
   navigator.geolocation.getCurrentPosition(p=>{const ll=[p.coords.latitude,p.coords.longitude];
    if(ME)MAP.removeLayer(ME);ME=L.circleMarker(ll,{radius:8,color:"#fff",weight:3,fillColor:"#2f8cff",fillOpacity:1}).addTo(MAP);
    MAP.setView(ll,Math.max(MAP.getZoom(),11));depthAt({lat:ll[0],lng:ll[1]})},
    ()=>{$("depthinfo").textContent="Couldn't get your location (permission off or no signal)."},{enableHighAccuracy:true,timeout:15000})};
  MAP.on("click",e=>depthAt(e.latlng));
  initOverlays();
  $("savemap").onclick=saveMapOffline;
  DATA.spots.forEach(addMarker);
  let mv=null;try{mv=JSON.parse(localStorage.getItem("oc-mapview")||"null")}catch(e){}
  if(mv&&isFinite(mv.lat)&&isFinite(mv.lng)&&isFinite(mv.z))MAP.setView([mv.lat,mv.lng],Math.max(4,Math.min(16,mv.z)));
  else{if(document.body.classList.contains("nomap"))MAP_FIT_PENDING=true;
   fitStart()}
  MAP.on("zoomend",declutterPins);
  MAP.on("moveend",()=>{if(document.body.classList.contains("nomap"))return;const c=MAP.getCenter();
   try{localStorage.setItem("oc-mapview",JSON.stringify({lat:+c.lat.toFixed(4),lng:+c.lng.toFixed(4),z:MAP.getZoom()}))}catch(e){}});
 }catch(e){$("mapcard").hidden=true}
}
// Map pins are score badges: the number is the score for the chosen species, colored by rating
function pinIcon(s,r){
 if(OVLAYER.wind)return windIcon(s);
 const na=!r||r.gate,v=na?"–":r.total;
 return L.divIcon({className:`pin${na?" na":""}${!na&&r.total>=90?" top":""}${s.id===sel?" sel":""}${s.user?" user":""}${s.zone==="offshore"?" off":""}`,iconSize:[0,0],
  html:`<span${na?"":` data-s="${SCN(r.total)}"`}>${v}</span>`});
}
// ---- Map filters: score threshold, water type, only my spots. Remembered, and synced when signed in. ----
const MF_KEY="oc-mapfilter";
function mapFilter(){let f={};try{f=JSON.parse(localStorage.getItem(MF_KEY)||"{}")||{}}catch(e){}
 return{min:[0,55,75,90].includes(+f.min)?+f.min:0,water:["all","inshore","offshore"].includes(f.water)?f.water:"all",mine:!!f.mine}}
function setMapFilter(ch){const f={...mapFilter(),...ch};try{localStorage.setItem(MF_KEY,JSON.stringify(f))}catch(e){}if(DATA)render()}
function passesFilter(s,r,f,favs){
 if(r.gate&&!s.user&&!favs.includes(s.id)&&!closedNow(SP[sp]))return false;   // wrong water for this fish: no grey pin
 if(f.mine&&!s.user&&!favs.includes(s.id))return false;
 if(f.water!=="all"&&(s.zone||"inshore")!==f.water)return false;
 if(f.min>0&&(r.gate||r.total<f.min))return false;
 return true}
function mapFilterUI(shown,total){
 const f=mapFilter();
 document.querySelectorAll("#mfilt [data-mf]").forEach(g=>g.querySelectorAll("button").forEach(b=>{const on=String(f[g.dataset.mf])===b.dataset.v;b.classList.toggle("on",on);b.setAttribute("aria-pressed",on)}));
 const mm=$("mfmine");if(mm)mm.checked=f.mine;
 const active=f.min>0||f.water!=="all"||f.mine,chip=$("mfchip");
 if(chip){chip.hidden=!active;$("mfchiptx").textContent=`${f.min?({55:"Good or better",75:"Excellent only",90:"Top scores"})[f.min]+" · ":""}${shown} of ${total} spots`}}
(()=>{const box=$("mfilt");if(!box)return;
 box.onclick=e=>{const b=e.target.closest("[data-mf] button");if(!b)return;const k=b.closest("[data-mf]").dataset.mf;setMapFilter({[k]:k==="min"?+b.dataset.v:b.dataset.v})};
 $("mfmine").onchange=e=>setMapFilter({mine:e.target.checked});
 $("mfclear").onclick=()=>setMapFilter({min:0,water:"all",mine:false})})();
function mapUpdate(list){
 if(!MAP)return;
 const f=mapFilter(),favs=getFavs(),day=typeof BBDAY==="string"&&BBDAY!=="now"&&FC?BBDAY:null;let shown=0;
 // A day picked in the day strip: pins show each spot's best 3 hours that day instead of now
 if(day)list=list.map(({s,r})=>{if(r.gate)return{s,r};const w=dayScore(s,sp,day);return{s,r:w?{...r,total:w.v,win:w}:{...r,gate:"no forecast for that day"}}});
 list.forEach(({s,r})=>{const m=MK[s.id];if(!m)return;
  const ok=s.id===sel||passesFilter(s,r,f,favs);if(ok)shown++;
  if(ok&&!MAP.hasLayer(m))m.addTo(MAP);else if(!ok&&MAP.hasLayer(m)){MAP.removeLayer(m);return}else if(!ok)return;
  m.setIcon(pinIcon(s,r));m.setZIndexOffset(s.id===sel?1000:0);
  m.unbindTooltip().bindTooltip(OVLAYER.wind?windTip(s):`${esc(s.name)}${day?` (${esc(dayLong(day))})`:""}: ${r.gate?"n/a":r.total+" "+lab(r.total)}${r.win?`, best ${esc(winTxt(r.win,false))}`:""}`,{direction:"top",offset:[0,-16]})});
 if(OVLAYER.wind)windBarSync();
 mapFilterUI(shown,list.length);
 list.forEach(({s,r})=>PINPRI[s.id]=r.gate?-1:r.total);
 declutterPins();
}
// When pins overlap (zoomed out), the best-scoring one keeps its full pin and the others become small
// dots; zooming in brings their labels back. The selected spot, starred spots and your own pins always
// keep a full pin. Tap a dot to open that spot.
const PINPRI={};
function declutterPins(){
 if(!MAP||!DATA)return;const favs=getFavs(),items=[];
 for(const s of DATA.spots){const m=MK[s.id];if(!m||!MAP.hasLayer(m))continue;const el=m.getElement();if(!el)continue;
  const always=s.id===sel||s.user||favs.includes(s.id);
  items.push({el,always,pri:(always?1e4:0)+(PINPRI[s.id]??-1),p:MAP.latLngToContainerPoint(m.getLatLng())})}
 items.sort((a,b)=>b.pri-a.pri);
 const kept=[];
 for(const it of items){
  const clash=kept.some(k=>Math.abs(k.x-it.p.x)<42&&Math.abs(k.y-it.p.y)<30);
  const mini=!it.always&&clash;
  it.el.classList.toggle("mini",mini);
  if(!mini)kept.push(it.p);
 }
}

// ---- Wind forecast on the map: while it's on, pins show wind (arrow and speed) for a chosen hour ----
let WIND_I=null;                                     // forecast hour shown (from the forecast start); null = now
function windRef(){const a=FC&&FC.spots&&Object.values(FC.spots).find(x=>x&&x.start&&x.wind);return a?{t0:Date.parse(a.start),n:a.wind.length}:null}
function windIdx(){const r=windRef();if(!r)return 0;const i=WIND_I==null?Math.round((Date.now()-r.t0)/36e5):WIND_I;return Math.max(0,Math.min(r.n-1,i))}
const WCLS=v=>v==null?"wn":v<10?"w0":v<15?"w1":v<20?"w2":"w3";      // mph: calm, breezy, windy, strong
function windAt(s){const f=FC&&FC.spots&&FC.spots[s.id];if(!f||!f.wind)return null;const S=seaSeries(f),i=windIdx();
 return{w:S.wind[i],g:S.gust[i],d:S.dir[i],h:S.wave[i]}}
function windIcon(s){const x=windAt(s)||{};
 return L.divIcon({className:`pin wpin ${WCLS(x.w)}${s.id===sel?" sel":""}${s.user?" user":""}`,iconSize:[0,0],
  html:`<span>${x.d!=null?windArrow(x.d):""}<b>${x.w==null?"–":wspd(x.w)}</b></span>`})}
function windTip(s){const x=windAt(s);if(!x||x.w==null)return`${esc(s.name)}: no wind forecast`;const u=windUnit();
 return`${esc(s.name)}: ${x.d!=null?windCompass(x.d)+" ":""}${wspd(x.w)} ${u}${x.g!=null&&x.g>=x.w+5?`, gusts ${wspd(x.g)}`:""}${x.h!=null?` · waves ${ftTxt(x.h)}`:""}`}
function windBarSync(){
 const r=windRef(),rg=$("wbrange"),tl=$("wbtime");if(!rg||!tl)return;
 if(r){const i=windIdx(),nowI=Math.round((Date.now()-r.t0)/36e5);rg.max=r.n-1;rg.value=i;
  const atNow=i===Math.max(0,Math.min(r.n-1,nowI));tl.textContent=atNow?"Now":new Date(r.t0+i*36e5).toLocaleString([],{weekday:"short",hour:"numeric"});
  const nb=$("wbnow");if(nb)nb.hidden=atNow}
 const kt=windUnit()==="kt",cuts=kt?["under 9","9–13","13–17","17+"]:["under 10","10–15","15–20","20+"];
 const k=$("wbkey");if(k)k.innerHTML=cuts.map((c,j)=>`<span><i class="wk${j}"></i>${c}</span>`).join("")+`<span class="wb-u">${kt?"knots":"mph"}</span>`}
function windPins(){if(!MAP||!DATA)return;
 for(const s of DATA.spots){const m=MK[s.id];if(m&&MAP.hasLayer(m)){m.setIcon(windIcon(s));m.unbindTooltip().bindTooltip(windTip(s),{direction:"top",offset:[0,-16]})}}
 windBarSync();declutterPins()}
function windMapRefresh(){
 const on=!!OVLAYER.wind,bar=$("windbar");if(bar)bar.hidden=!on;
 if(!on)WIND_I=null;
 if(DATA)render();else if(on)windBarSync();
}
document.addEventListener("DOMContentLoaded",()=>{
 const rg=$("wbrange");if(!rg)return;
 rg.addEventListener("input",()=>{WIND_I=+rg.value;windPins()});
 document.querySelectorAll("#windbar [data-wstep]").forEach(b=>b.onclick=()=>{const r=windRef();if(!r)return;WIND_I=Math.max(0,Math.min(r.n-1,windIdx()+ +b.dataset.wstep));windPins()});
 $("wbnow").onclick=()=>{WIND_I=null;windPins()};
});
// ---- Boat sizes for the wind and waves go/no-go ----
const BOATS={small:{n:"Small boat (under 25 ft)",go:[3,15],cau:[5,20]},mid:{n:"Mid-size (25-35 ft)",go:[4,17],cau:[6,22]},large:{n:"Large offshore (35 ft+)",go:[6,22],cau:[8,28]}};
// Most Louisiana inshore boats are under 25 ft, so the go / no-go check assumes a small boat until told otherwise
const BOAT_OPTS={...Object.fromEntries(Object.entries(BOATS).map(([k,b])=>[k,b.n])),none:"No boat (bank, pier or wading)"};
function boat(){try{const v=localStorage.getItem("boat");return v&&BOAT_OPTS[v]?v:"small"}catch(e){return"small"}}
function setBoat(v){try{localStorage.setItem("boat",v)}catch(e){}seaState()}
// ---- Wind and waves: the forecast many people come for ----
// The NWS gridded forecast comes first (official, and it forecasts waves for bays, sounds and Lake
// Pontchartrain); the model forecast (Open-Meteo wind; marine-model waves offshore) fills any gaps.
const WU_KEY="oc-windunit";
function windUnit(){try{return localStorage.getItem(WU_KEY)==="kt"?"kt":"mph"}catch(e){return"mph"}}
function setWindUnit(u){try{localStorage.setItem(WU_KEY,u==="kt"?"kt":"mph")}catch(e){}seaState();if(typeof windMapRefresh==="function")windMapRefresh()}
const wspd=v=>v==null?null:Math.round(windUnit()==="kt"?v*0.868976:v);
function seaSeries(f){
 const S=f&&f.sea,n=f&&f.wind?f.wind.length:0;
 const pick=(a,b)=>{const o=new Array(n);for(let i=0;i<n;i++)o[i]=a&&a[i]!=null?a[i]:b&&b[i]!=null?b[i]:null;return o};
 return{nws:!!S,office:S&&S.office,n,wind:pick(S&&S.wind,f&&f.wind),gust:pick(S&&S.gust,f&&f.gust),
  dir:pick(S&&S.dir,f&&f.wdir),wave:pick(S&&S.wave,f&&f.wave),per:pick(S&&S.per,null)}}
// Arrow points the way the wind blows (NWS directions are where it comes from)
const windArrow=d=>d==null?"":`<svg class="wa" viewBox="0 0 24 24" aria-hidden="true" style="transform:rotate(${Math.round(d)}deg)"><path d="M12 3v16M6 13l6 7 6-7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
// 2 = go, 1 = caution, 0 = no-go, null = unknown. Gusts over the caution wind limit turn "go" into "caution".
function seaLevel(B,w,g,h,hasW){
 if(w==null||(hasW&&h==null))return null;
 const hh=hasW?h:0;let lv=(hh<=B.go[0]&&w<=B.go[1])?2:(hh<=B.cau[0]&&w<=B.cau[1])?1:0;
 if(lv===2&&g!=null&&g>B.cau[1])lv=1;return lv}
const LV_TXT=["No-go","Caution","Go"];
// One line for the score header: go / caution / no-go for the person's boat right now, from the same
// forecast and limits as the Wind and waves section. Severe marine alerts and storms override it.
const BOAT_SHORT={small:"small boat",mid:"mid-size boat",large:"large boat"};
// "Can I get in?" for inshore spots: how far the water is running above or below the tide tables (wind and
// river push it around), from the spot's own gauge or the nearest gauged spot within 20 miles, plus a
// warning when a strong north-wind front is coming (north wind drains the marsh). Only shown when it matters.
function waterAccess(spot){
 if(!DATA||spot.zone==="offshore"||spot.lat==null)return null;
 let a=spot.conditions&&spot.conditions.wl_anom,from=null;
 if(a==null){let best=null;for(const x of DATA.spots){const v=x.conditions&&x.conditions.wl_anom;if(v==null||x.user||x.zone==="offshore")continue;
   const d=milesJS(spot.lat,spot.lon,x.lat,x.lon);if(d<=20&&(!best||d<best.d))best={d,v,x}}
  if(best){a=best.v;from=`${best.x.name} gauge, ${Math.round(best.d)} mi away`}}
 const fr=(spot.fronts||[]).find(f=>{const h=(Date.parse(f.t)-Date.now())/36e5;return h>-6&&h<36&&(f.nwind||0)>=15});
 const front=fr?`North wind to ${fr.nwind} mph behind the front ${whenTxt(Date.parse(fr.t))} can drain the marsh fast.`:"";
 if(a==null||Math.abs(a)<0.5)return front?{lv:1,label:"Front coming",txt:front}:null;
 const ft=Math.abs(a).toFixed(1),src=from?` (${from})`:"";
 if(a<=-1)return{lv:0,label:"Low water",txt:`${ft} ft below the tide table${src}. Shallow marsh, ponds and some launches may be hard to reach. ${front}`.trim()};
 if(a<0)return{lv:1,label:"Water low",txt:`${ft} ft below the tide table${src}. Shallow flats may be dry. ${front}`.trim()};
 if(a>=1.5)return{lv:0,label:"High water",txt:`${ft} ft above the tide table${src}. Launches, roads and docks may be flooded.`};
 return{lv:1,label:"Water high",txt:`${ft} ft above the tide table${src}. Grass edges are flooded. ${front}`.trim()}}
// This hour's forecast wind at the spot (the NWS grid first), the same number the boat verdict uses
function fcWindNow(spot){const f=FC&&FC.spots&&FC.spots[spot.id];if(!f||!f.wind)return null;
 const S=seaSeries(f),t0=Date.parse(f.start);let i=0;while(i<S.n-1&&t0+i*36e5<Date.now()-18e5)i++;return S.wind[i]}
// The Wind cell: the reading, plus the forecast when they disagree by 8 mph or more. Readings often come from a
// gauge in a sheltered harbor (Lake Pontchartrain: 3 mph at the lakefront, 16 forecast for the open lake).
function windShown(spot,c,dir){if(c.wind==null)return null;const fw=fcWindNow(spot),d=dir&&c.wdir!=null?" "+windCompass(c.wdir):"";
 return `${c.wind} mph${d}`+(fw!=null&&Math.abs(fw-c.wind)>=8?` · forecast ${Math.round(fw)}`:"")}
function boatNow(spot,c){
 if(boat()==="none")return null;               // fishing from the bank: no boat verdict
 const B=BOATS[boat()]||BOATS.small,f=FC&&FC.spots&&FC.spots[spot.id];let w=c.wind,g=null,h=c.wave,hasW=c.wave!=null;
 if(!f&&FC_WAIT)return{wait:true};          // gusts come with the forecast: don't say "Go" before they're known
 if(f&&f.wind){const S=seaSeries(f),t0=Date.parse(f.start);let i=0;while(i<S.n-1&&t0+i*36e5<Date.now()-18e5)i++;
  hasW=S.wave.some(v=>v!=null);if(S.wind[i]!=null){w=S.wind[i];g=S.gust[i];h=S.wave[i]}}
 let lv=seaLevel(B,w,g,h,hasW),why=w==null?"":`wind ${wspd(w)} ${windUnit()}${g!=null&&g>=w+5?`, gusts ${wspd(g)}`:""}${hasW&&h!=null?`, waves ${ftTxt(h)}`:""}`;
 const al=c.alerts||"",tr=DATA&&DATA.tropical;
 if(/Gale|Storm|Hurricane|Tropical|Hazardous Seas/i.test(al)||(spot.zone==="offshore"&&tr&&tr.rank>=4)){lv=0;why="marine warning or storm"}
 else if(/Small Craft/i.test(al)&&lv!=null){lv=Math.min(lv,1);why="small craft advisory"+(why?", "+why:"")}
 let old=false;
 if(!f&&lv!=null){const ws=spot.quality&&spot.quality.sources&&spot.quality.sources.wind_mph,gen=DATA&&DATA.generated?Math.max(0,(Date.now()-new Date(DATA.generated))/6e4):0,
   age=ws&&ws.age_min!=null?ws.age_min+gen:gen;old=age>=90;
  if(why)why+=(old&&!/marine warning|small craft/.test(why)?` (${ageTxt(age).replace(/ old$/," ago")})`:"")+", gusts unknown"}
 return lv==null?null:{lv,why,old,boat:BOAT_SHORT[boat()]||"boat"}}
const ftTxt=v=>v==null?"":v<1?"under 1 ft":Math.round(v)+" ft";
function ftRange(a){const v=a.filter(x=>x!=null);if(!v.length)return"";const lo=Math.round(Math.min(...v)),hi=Math.round(Math.max(...v));
 return hi<1?"under 1 ft":lo===hi?hi+" ft":`${lo<1?0:lo}–${hi} ft`}
function spdRange(a){const v=a.filter(x=>x!=null).map(wspd);if(!v.length)return"";const lo=Math.min(...v),hi=Math.max(...v);return lo===hi?`${hi}`:`${lo}–${hi}`}
function mainDir(a){const c={};let best=null;for(const d of a){if(d==null)continue;const k=windCompass(d);c[k]=(c[k]||0)+1;if(!best||c[k]>c[best])best=k}return best||""}
function seaState(){
 const el=$("windwaves");if(!el)return;
 const spot=DATA.spots.find(s=>s.id===sel),f=FC&&FC.spots&&FC.spots[sel];
 if(!spot||!f||!f.wind){el.hidden=true;el.innerHTML="";return}
 el.hidden=false;
 const B=BOATS[boat()]||BOATS.small,S=seaSeries(f),n=S.n,t0=Date.parse(f.start),u=windUnit(),now=Date.now();
 const hasW=S.wave.some(v=>v!=null);
 const L=S.wind.map((w,i)=>seaLevel(B,w,S.gust[i],S.wave[i],hasW));
 const tsOf=i=>t0+i*36e5,dayKey=ts=>new Date(ts).toDateString();
 let i0=0;while(i0<n-1&&tsOf(i0)<now-18e5)i0++;
 // Now, and the rest of today's daylight (or tomorrow's, after dark)
 const g0=S.gust[i0],w0=S.wind[i0];
 const nowTxt=w0==null?"":`<b>Now</b> ${windArrow(S.dir[i0])} ${S.dir[i0]!=null?windCompass(S.dir[i0])+" ":""}${wspd(w0)} ${u}${g0!=null&&g0>=w0+5?`, gusts ${wspd(g0)}`:""}${S.wave[i0]!=null?` · waves ${ftTxt(S.wave[i0])}`:""}`;
 const daylight=(from,key)=>{const o=[];for(let i=from;i<n;i++){const ts=tsOf(i);if(dayKey(ts)!==key)break;if(lightNow(spot,ts)!=="Night")o.push(i)}return o};
 let label="Today",idx=daylight(i0,dayKey(now));
 if(!idx.length){const k=dayKey(now+864e5);let j=i0;while(j<n&&dayKey(tsOf(j))!==k)j++;idx=daylight(j,k);label="Tomorrow"}
 const pickI=(a,ix)=>ix.map(i=>a[i]);
 const lvOf=ix=>{const v=ix.map(i=>L[i]).filter(x=>x!=null);return v.length?Math.min(...v):null};
 const dayLine=(ix)=>{const gs=pickI(S.gust,ix).filter(x=>x!=null),ws=pickI(S.wind,ix);const gmax=gs.length?Math.max(...gs):null,wmax=Math.max(...ws.filter(x=>x!=null));
  return`${mainDir(pickI(S.dir,ix))} ${spdRange(ws)} ${u}${gmax!=null&&gmax>=wmax+5?`, gusts to ${wspd(gmax)}`:""}${hasW&&pickI(S.wave,ix).some(x=>x!=null)?` · waves ${ftRange(pickI(S.wave,ix))}`:""}`};
 const lt=lvOf(idx);
 const todayTxt=idx.length?`<b>${label}</b> ${dayLine(idx)}${lt!=null?` · <span class="ww-b l${lt}">${LV_TXT[lt]}</span> for a ${({small:"small boat",mid:"mid-size boat",large:"large offshore boat",none:"small boat"})[boat()]||"boat"}`:""}`:"";
 // Best stretch of "go" hours
 const runs=[];{let a=null;for(let i=i0;i<=n;i++){if(i<n&&L[i]===2){if(a==null)a=i}else if(a!=null){runs.push([a,i]);a=null}}}
 const known=L.slice(i0).filter(x=>x!=null).length,best=runs.reduce((b,r)=>!b||r[1]-r[0]>b[1]-b[0]?r:b,null);
 const tm=ts=>new Date(ts).toLocaleTimeString([],{hour:"numeric"}),dn=ts=>new Date(ts).toLocaleDateString([],{weekday:"short"});
 let stretch;
 if(best&&best[1]-best[0]>=known-1&&known>24)stretch="Calm enough for this boat for the whole forecast.";
 else if(best&&best[1]-best[0]>=3){const a=tsOf(best[0]),z=tsOf(best[1]);
  stretch=`Best stretch: <b>${dn(a)} ${tm(a)}${dayKey(a)===dayKey(z)?"–"+tm(z):" to "+dn(z)+" "+tm(z)}</b> (${best[1]-best[0]} hours).`}
 else stretch="No stretch of 3 or more hours is calm enough for this boat in the next 7 days.";
 if(!hasW)stretch+=" No wave forecast here, so this uses wind only.";
 // Day rows with 3-hour detail
 const days=[];{let cur=null;for(let i=i0;i<n;i++){const k=dayKey(tsOf(i));if(!cur||cur.k!==k){cur={k,ts:tsOf(i),all:[]};days.push(cur)}cur.all.push(i)}}
 const chev=`<svg class="ww-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
 const rows=days.slice(0,7).map((d,di)=>{
  const dl=d.all.filter(i=>lightNow(spot,tsOf(i))!=="Night"),ix=dl.length?dl:d.all,lv=lvOf(ix);
  const ws=pickI(S.wind,ix),gs=pickI(S.gust,ix).filter(x=>x!=null),wv=pickI(S.wave,ix);
  const gmax=gs.length?Math.max(...gs):null,wmax=Math.max(...ws.filter(x=>x!=null),0);
  const name=di===0&&d.k===dayKey(now)?"Today":new Date(d.ts).toLocaleDateString([],{weekday:"short"});
  const hrs=d.all.filter(i=>new Date(tsOf(i)).getHours()%3===0).map(i=>{const ts=tsOf(i),w=S.wind[i],g=S.gust[i],h=S.wave[i],p=S.per[i];
   return`<div class="ww-h${L[i]!=null?" l"+L[i]:""}${lightNow(spot,ts)==="Night"?" night":""}"><span>${new Date(ts).toLocaleTimeString([],{hour:"numeric"})}</span>
    <span>${windArrow(S.dir[i])} ${S.dir[i]!=null?windCompass(S.dir[i]):""}</span><span>${w==null?"–":wspd(w)}${g!=null&&w!=null&&g>=w+5?` <small>g ${wspd(g)}</small>`:""}</span>
    <span>${h!=null?ftTxt(h):""}${p?` <small>${p}s</small>`:""}</span></div>`}).join("");
  const open=di===0;
  return`<li class="ww-day"><button type="button" class="ww-dh" aria-expanded="${open}" aria-controls="wwd${di}">
   <span class="ww-dn">${name}${lv!=null?`<span class="ww-b l${lv}">${LV_TXT[lv]}</span>`:""}</span>
   <span class="ww-dw">${windArrow(S.dir[ix[Math.floor(ix.length/2)]])} ${mainDir(pickI(S.dir,ix))} ${spdRange(ws)} ${u}${gmax!=null&&gmax>=wmax+5?` <small>gusts ${wspd(gmax)}</small>`:""}</span>
   <span class="ww-dv">${hasW?ftRange(wv):""}</span>${chev}</button>
   <div class="ww-hours" id="wwd${di}"${open?"":" hidden"}><div class="ww-h ww-hh"><span>Time</span><span>From</span><span>Wind (${u})</span><span>${hasW?"Waves":""}</span></div>${hrs}</div></li>`}).join("");
 // Chart: wind with a gust band, waves, go/no-go background, scales, day lines and "now"
 const W=Math.max(300,Math.min(900,Math.round(el.clientWidth||700))),H=W<520?170:190,P={l:34,r:28,t:18,b:14},iw=W-P.l-P.r,ih=H-P.t-P.b,X=i=>P.l+(i-i0)*iw/Math.max(1,n-1-i0);
 const nice=(v,st)=>Math.max(st,Math.ceil(v/st)*st);
 const mxW=nice(Math.max(...S.gust.slice(i0).concat(S.wind.slice(i0)).filter(x=>x!=null).map(wspd),wspd(20)),10),mxH=nice(Math.max(...S.wave.slice(i0).filter(x=>x!=null),3),2);
 const yW=v=>P.t+ih-ih*Math.min(v,mxW)/mxW,yH=v=>P.t+ih-ih*Math.min(v,mxH)/mxH;
 const path=(a,y,cv)=>{let d="",pen=false;for(let i=i0;i<n;i++){const v=a[i];if(v==null){pen=false;continue}d+=`${pen?"L":"M"}${X(i).toFixed(1)} ${y(cv?cv(v):v).toFixed(1)}`;pen=true}return d};
 let band="";{let seg=[];const flush=()=>{if(seg.length>1)band+=`<path d="M${seg.map(i=>`${X(i).toFixed(1)} ${yW(wspd(S.gust[i])).toFixed(1)}`).join("L")}L${seg.slice().reverse().map(i=>`${X(i).toFixed(1)} ${yW(wspd(S.wind[i])).toFixed(1)}`).join("L")}Z" class="ww-gust"/>`;seg=[]};
  for(let i=i0;i<n;i++){if(S.wind[i]!=null&&S.gust[i]!=null)seg.push(i);else flush()}flush()}
 const bg=runs.map(([a,z])=>`<rect x="${X(a).toFixed(1)}" y="${P.t}" width="${Math.max(1,X(z-1)-X(a)).toFixed(1)}" height="${ih}" class="ww-go"/>`).join("")
  +(()=>{let o="",a=null;for(let i=i0;i<=n;i++){if(i<n&&L[i]===0){if(a==null)a=i}else if(a!=null){o+=`<rect x="${X(a).toFixed(1)}" y="${P.t}" width="${Math.max(1,X(i-1)-X(a)).toFixed(1)}" height="${ih}" class="ww-nogo"/>`;a=null}}return o})();
 let grid="";for(let i=i0+1;i<n;i++){const d=new Date(tsOf(i));if(d.getHours()===0)grid+=`<line x1="${X(i).toFixed(1)}" x2="${X(i).toFixed(1)}" y1="${P.t}" y2="${P.t+ih}" class="ww-grid"/>${X(i)+30<W-P.r-14?`<text x="${(X(i)+4).toFixed(1)}" y="${P.t-5}" class="ww-t">${d.toLocaleDateString([],{weekday:"short"})}</text>`:""}`}
 const yl=[0,.5,1].map(k=>`<text x="${P.l-6}" y="${(yW(mxW*k)+4).toFixed(1)}" class="ww-t" text-anchor="end">${Math.round(mxW*k)}</text>`+(hasW?`<text x="${W-P.r+6}" y="${(yH(mxH*k)+4).toFixed(1)}" class="ww-t">${Math.round(mxH*k)}</text>`:"")).join("");
 const svg=`<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Wind and wave forecast for the next 7 days">${bg}${grid}
  <line x1="${P.l}" x2="${W-P.r}" y1="${P.t+ih}" y2="${P.t+ih}" class="ww-grid"/>${band}
  <path d="${path(S.wind,yW,wspd)}" class="ww-wind"/>${hasW?`<path d="${path(S.wave,yH)}" class="ww-wave"/>`:""}
  <line x1="${X(i0)}" x2="${X(i0)}" y1="${P.t}" y2="${P.t+ih}" class="ww-nowl"/><text x="${X(i0)+4}" y="${P.t+ih-6}" class="ww-t">Now</text>
  ${yl}<text x="4" y="${P.t-5}" class="ww-t">${u}</text>${hasW?`<text x="${W-30}" y="${P.t-5}" class="ww-t">ft</text>`:""}</svg>`;
 const cv=v=>wspd(v);
 el.innerHTML=`<div class="ww-top"><h3 id="wwt">Wind and waves</h3><div class="ww-ctl">
   <div class="ww-unit" role="group" aria-label="Wind speed unit"><button type="button" data-wu="mph" aria-pressed="${u==="mph"}">mph</button><button type="button" data-wu="kt" aria-pressed="${u==="kt"}">kt</button></div>
   <select aria-label="Boat size" id="boatsel">${Object.entries(BOAT_OPTS).map(([k,n])=>`<option value="${k}" ${k===boat()?"selected":""}>${n}</option>`).join("")}</select></div></div>
  ${nowTxt?`<p class="ww-line">${nowTxt}</p>`:""}${todayTxt?`<p class="ww-line">${todayTxt}</p>`:""}
  <p class="note ww-stretch">${stretch}</p>
  <ul class="ww-days">${rows}</ul>
  <div class="ww-chart">${svg}<p class="note ww-legend"><span><i class="lg-w"></i>Wind</span><span><i class="lg-g"></i>Gusts</span>${hasW?`<span><i class="lg-h"></i>Waves</span>`:""}<span><i class="lg-go"></i>Go</span><span><i class="lg-ng"></i>No-go</span></p></div>
  <p class="note ww-src">${S.nws?`National Weather Service forecast (${esc(S.office||"")} office)`:"Model forecast (Open-Meteo)"}${!hasW?". No wave forecast for this spot":""}. <a href="https://forecast.weather.gov/MapClick.php?lat=${spot.lat}&amp;lon=${spot.lon}" target="_blank" rel="noopener">Official NWS forecast</a></p>
  <p class="note ww-src">"Go" for this boat means waves up to ${B.go[0]} ft and wind up to ${cv(B.go[1])} ${u}; "caution" up to ${B.cau[0]} ft and ${cv(B.cau[1])} ${u}, or gusts over ${cv(B.cau[1])} ${u}. Rough guides, not safety standards. Forecasts get less reliable after about day 3.</p>`;
 {const sm=$("wwsum");if(sm)sm.textContent=todayTxt?"· "+todayTxt.replace(/<[^>]+>/g,"").replace(/\s+/g," ").replace(/^(Today|Tomorrow) /,"$1: ").trim():""}
 const bsel=$("boatsel");if(bsel)bsel.onchange=e=>setBoat(e.target.value);
 el.querySelectorAll("[data-wu]").forEach(b=>b.onclick=()=>setWindUnit(b.dataset.wu));
 el.querySelectorAll(".ww-dh").forEach(b=>b.onclick=()=>{const p=$(b.getAttribute("aria-controls"));if(!p)return;const o=p.hidden;p.hidden=!o;b.setAttribute("aria-expanded",o)});
}
// Fold-away sections of the detail card. Open/closed is remembered per section.
function secState(){try{return JSON.parse(localStorage.getItem("oc-secs")||"{}")||{}}catch(e){return{}}}
(()=>{const st=secState();document.querySelectorAll("details[data-fold]").forEach(d=>{if(st["f-"+d.dataset.fold]!=null)d.open=!!st["f-"+d.dataset.fold];
 d.addEventListener("toggle",()=>{const s2=secState();s2["f-"+d.dataset.fold]=d.open;try{localStorage.setItem("oc-secs",JSON.stringify(s2))}catch(e){}})})});
function sec(k,title,body,open){if(!body)return"";const st=secState()[k];
 return`<details class="dsec" data-sec="${k}"${(st==null?open:st)?" open":""}><summary>${title}</summary><div class="dsec-b">${body}</div></details>`}
let RANK_ALL=false,NA_OPEN=false;
// ---- Full-screen map (phones and tablets) ----
const isPhoneLayout=()=>innerWidth<900;
// ---- Back gesture: one history entry per open layer (full map, spot page, layers sheet, settings menu), so
// "back" closes the top one instead of leaving the app. Closing with a button steps back past its entry.
// The fish and spot shown are put back in the address afterwards: the older entry still has the ones from
// when the layer opened, and its hashchange would otherwise switch back to them.
const OVL=[];let OVL_SKIP=0;
const ovlTop=()=>OVL.length?OVL[OVL.length-1].k:null;
function ovlPush(k,close){if(OVL.some(o=>o.k===k))return;OVL.push({k,close});try{history.pushState({ovl:k},"")}catch(e){}}
function ovlPop(k){const i=OVL.findIndex(o=>o.k===k);if(i<0)return;OVL.splice(i,1);OVL_SKIP++;try{history.back()}catch(e){OVL_SKIP--}}
addEventListener("popstate",()=>{
 if(OVL_SKIP>0)OVL_SKIP--;
 else{const top=OVL.pop();if(top)top.close()}
 writeHash()});
function setMapFull(on,fromBack){if(on)ocEvent("tab:map");
 const b=document.body;if(on===b.classList.contains("mapfull"))return;
 if(on&&b.classList.contains("nomap"))setMapHidden(false);
 b.classList.toggle("mapfull",on);
 const ms=$("mapsize");if(ms){ms.setAttribute("aria-pressed",on);const lb=on?"Close the full-screen map":"Full map";ms.title=lb;ms.setAttribute("aria-label",lb);
  ms.innerHTML=on?'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>'
   :'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>'}
 document.querySelectorAll('#bnav [data-nav="map"]').forEach(x=>x.classList.toggle("on",on));
 if(on){scrollTo(0,0);ovlPush("map",()=>setMapFull(false,true))}
 else{const pp=$("pinprev");if(pp)pp.hidden=true;if(!fromBack)ovlPop("map")}
 if(MAP)setTimeout(()=>MAP.invalidateSize(),330);
}
addEventListener("resize",()=>{if(!isPhoneLayout()&&document.body.classList.contains("mapfull"))setMapFull(false)});
// Small card over the full-screen map for the tapped pin
function pinPreview(){
 const el=$("pinprev"),spot=DATA&&DATA.spots.find(x=>x.id===sel);if(!el||!spot)return;
 const r=score(sp,spot),c=r.gate?"var(--mu)":col(r.total);
 el.innerHTML=`<button type="button" class="pp-x" aria-label="Close preview">✕</button>
  <div class="pp-top"><span class="pp-score" style="color:${c}">${r.gate?"–":r.total}</span><div class="pp-name"><b>${esc(spot.name)}</b>
  <span class="note">${esc(SP[sp].name)} · ${r.gate?"not scored here":lab(r.total)}</span></div></div>
  <p class="pp-why">${r.gate?esc(r.gate):verdictTxt(r)}</p>
  <div class="pp-btns"><button type="button" class="t on pp-go">See details</button><button type="button" class="t pp-log">Log a catch</button></div>`;
 el.hidden=false;
 el.querySelector(".pp-x").onclick=()=>{el.hidden=true};
 el.querySelector(".pp-log").onclick=()=>quickLog(sp,spot.id);
 el.querySelector(".pp-go").onclick=()=>{if(isPhoneLayout()){document.querySelectorAll(".panel-tabs [data-panel],#bnav [data-panel]").forEach(b=>b.classList.toggle("on",b.dataset.panel==="fish"));for(const p of ["fish","log","friends"])$("panel-"+p).hidden=p!=="fish";openSheet();return}
  setMapFull(false);showPanel("fish");setTimeout(()=>$("detail").scrollIntoView({behavior:"smooth",block:"start"}),360)};
}
function pick(noSheet){countView();if(sel)ocEvent("spot:"+sel);render();
 const s=DATA&&DATA.spots.find(x=>x.id===sel);
 if(MAP&&s&&s.lat!=null&&!MAP.getBounds().pad(-.1).contains([s.lat,s.lon]))MAP.panTo([s.lat,s.lon]);
 if(innerWidth<900&&!noSheet)openSheet()}
// ---- Spot page on phones: details open on top of the list; "All spots" or the phone's back gesture closes it ----

const sheetIsOpen=()=>document.body.classList.contains("spotopen");
function sheetHead(){const b=$("sheetfish");if(b&&SP[sp]){b.textContent=SP[sp].name+" ▾";b.setAttribute("aria-label",SP[sp].name+": change fish")}}
let SHEET_FROM=null;
function openSheet(){
 if(innerWidth>=900)return;
 if(document.body.classList.contains("mapfull")){setMapFull(false,true);const o=OVL.find(x=>x.k==="map");if(o){o.k="sheet";o.close=()=>closeSheet(true)}}
 SHEET_FROM=document.activeElement&&document.activeElement!==document.body?document.activeElement:null;
 document.body.classList.add("spotopen");sheetHead();sheetInert(true);
 const sh=$("spotsheet");if(sh)sh.scrollTop=0;
 ovlPush("sheet",()=>closeSheet(true));
 const b=$("sheetback");if(b)setTimeout(()=>b.focus({preventScroll:true}),50)}
function closeSheet(fromBack){
 if(!sheetIsOpen())return;document.body.classList.remove("spotopen");sheetInert(false);
 if(!fromBack)ovlPop("sheet");
 const back=SHEET_FROM&&SHEET_FROM.isConnected?SHEET_FROM:null,r=document.querySelector(`#ranks .rank[data-id="${CSS.escape(sel||"")}"]`);
 const to=back||(r&&(r.querySelector("button")||r));if(to)to.focus({preventScroll:true});SHEET_FROM=null}
document.addEventListener("keydown",e=>{if(e.key==="Escape"&&ovlTop()==="sheet"&&!document.querySelector("dialog[open]"))closeSheet()});
// While the spot page is open, everything behind it is out of reach of the keyboard and screen readers
let INERT=[];
function sheetInert(on){INERT.forEach(el=>el.inert=false);INERT=[];if(!on)return;
 for(let el=$("spotsheet");el&&el!==document.body;el=el.parentElement)
  for(const sib of el.parentElement.children)if(sib!==el&&!sib.inert&&!["SCRIPT","STYLE","DIALOG","HEADER","NAV"].includes(sib.tagName)&&sib.id!=="bnav"&&sib.id!=="appear"){sib.inert=true;INERT.push(sib)}}
// The answer card opens its spot like a list row
document.addEventListener("click",e=>{const b=e.target.closest(".bb-ans,.bb-alt");if(!b)return;sp=b.dataset.k;sel=b.dataset.id;pick()});
// Skip link: move focus to the best spots without touching the address (the hash is a spot link)
document.addEventListener("click",e=>{if(e.target.closest("#skiplink")){e.preventDefault();const b=$("bestbets");if(b){b.focus();b.scrollIntoView({block:"start"})}}});
document.addEventListener("click",e=>{if(e.target.closest("#sheetback"))closeSheet();else if(e.target.closest("#sheetfish"))openPicker()});
function ago(iso){const m=Math.round((Date.now()-new Date(iso))/60000);
 return m<1?"just now":m<90?m+" min ago":Math.round(m/60)+" hr ago"}
const FAV_KEY="la-fish-favs";
function getFavs(){try{const a=JSON.parse(localStorage.getItem(FAV_KEY)||"[]");return Array.isArray(a)?a.filter(x=>typeof x==="string"):[]}catch(e){return[]}}
function toggleFav(id){let f=getFavs();if(f.includes(id))f=f.filter(x=>x!==id);else f.push(id);localStorage.setItem(FAV_KEY,JSON.stringify(f));render()}
function confClass(cov){return cov>=0.75?"":cov>=0.5?"low":"bad"}
// How old the readings behind a score are: the middle age of the sources it used, in minutes
// When the scoring itself last changed (shown in "How scores work"). Update this when factors or weights change.
const MODEL_UPDATED="2026-11-24";
function openHow(){const d=$("howdlg");$("modeldate").textContent=new Date(MODEL_UPDATED+"T12:00:00").toLocaleDateString([],{month:"long",day:"numeric",year:"numeric"});
 $("howclose").onclick=()=>d.close();d.onclick=e=>{if(e.target===d)d.close()};if(d.showModal)d.showModal();else d.setAttribute("open","")}
document.addEventListener("click",e=>{if(e.target.closest("[data-howto]")){e.preventDefault();openHow()}});
document.addEventListener("click",e=>{if(!e.target.closest("[data-gowind]"))return;const d=document.querySelector('details[data-sec="wind"]');if(d)d.open=true;
 const w=$("windwaves");if(w)w.scrollIntoView({behavior:"smooth",block:"start"})});
function scoreAge(r,q){const gen=DATA&&DATA.generated?Math.max(0,(Date.now()-new Date(DATA.generated))/6e4):null;
 const a=(r.rows||[]).map(x=>(q.sources||{})[SRC[x.k]]).filter(s=>s&&s.age_min!=null).map(s=>s.age_min+(gen||0)).sort((x,y)=>x-y);
 return a.length?a[Math.floor(a.length/2)]:gen}
const ageTxt=m=>m==null?"":m<2?"just now":m<90?`${Math.round(m)} min old`:m<2880?`${Math.round(m/60)} hr old`:`${Math.round(m/1440)} days old`;
const facName=l=>String(l).replace(/\s*\(.*\)$/,"");
// One plain sentence: the two factors helping most, and the one holding the score back most
function verdictTxt(r){
 const good=r.rows.filter(x=>x.v>=0.7).sort((a,b)=>b.w*b.v-a.w*a.v).slice(0,2);
 const bad=r.rows.filter(x=>x.v<=0.4).sort((a,b)=>b.w*(1-b.v)-a.w*(1-a.v))[0];
 const ph=x=>`${esc(facName(x.l).toLowerCase())} (${esc(x.txt)})`;
 const t=(good.length?`Helped by ${good.map(ph).join(" and ")}.`:"")+(bad?`${good.length?" ":""}Held back by ${ph(bad)}.`:"");
 return t||"No single factor stands out: conditions are middling across the board."}
// The four factors that count most, as compact bars (the full list is under "Why this score")
// ---- Hour by hour: score, tide, wind against the boat's limit and the go / no-go on one time axis ----
// Built at the screen's real width so the text stays readable on small phones; a table view carries the
// same numbers for screen readers and anyone who prefers rows.
let HSDAY=null;
function tideAt(ex,t){for(let i=0;i+1<ex.length;i++){const a=ex[i],b=ex[i+1];if(t>=a.t&&t<=b.t){const f=(t-a.t)/(b.t-a.t);return a.v+(b.v-a.v)*(1-Math.cos(Math.PI*f))/2}}return null}
// "Today" in the best-spots day list: while a 3-hour window can still end by ~40 min after today's sunset (the rule
// the outlook's best windows follow), rather than a fixed hour that's too early in summer. Louisiana's middle by default.
function todayOpen(lat=30.6,lon=-91.6,now=Date.now()){
 const d=new Date(now),day0=Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate()),today=CT_DAY.format(now);   // Louisiana's date
 const sets=[-1,0,1].map(o=>day0+o*864e5+sunMins(lat,lon,day0+o*864e5).set*6e4).filter(t=>CT_DAY.format(t)===today);
 return !sets.length||now+3*36e5<=sets[0]+40*6e4}
function hsDays(f){const out=[],now=new Date(),end=Date.parse(f.start)+(f.temp.length-1)*36e5;
 for(let d=0;d<8;d++){const t0=new Date(now.getFullYear(),now.getMonth(),now.getDate()+d).getTime();if(t0>end)break;
  if(d===0&&now.getHours()>=19&&HSDAY!==t0)continue;   // kept when today was picked (the outlook's today button)
  out.push({k:t0,n:d===0?"Today":d===1?"Tomorrow":`${new Date(t0).toLocaleDateString([],{weekday:"short"})} ${new Date(t0).getDate()}`})}
 return out}
function hourStrip(){
 const el=$("hourly");if(!el)return;
 const spot=DATA&&DATA.spots.find(s=>s.id===sel),f=FC&&FC.spots&&FC.spots[sel];
 if(!spot||!f||!f.temp){el.innerHTML="";el.hidden=true;return}
 const days=hsDays(f);if(!days.length){el.hidden=true;return}
 if(!days.some(d=>d.k===HSDAY))HSDAY=days[0].k;
 const d0=HSDAY,night=!!SP[sp].night,h0=night?0:4,h1=night?23:21,n=h1-h0+1;
 const hs=fcHours(spot,sp,f,d0,d0+864e5-1).filter(h=>{const hr=new Date(h.ts).getHours();return hr>=h0&&hr<=h1});
 if(!hs.length){el.hidden=true;return}
 el.hidden=false;
 const S=seaSeries(f),t0=Date.parse(f.start),ix=ts=>Math.round((ts-t0)/36e5),B=BOATS[boat()];
 const W=Math.max(300,Math.min(720,(el.clientWidth||($("detail")||{}).clientWidth||360)-4)),cw=W/n,X=hr=>(hr-h0)*cw;
 const hrOf=ts=>new Date(ts).getHours(),w=pickWindow(hs),dayName=days.find(d=>d.k===d0).n;
 const ex=(spot.tides||[]).map(x=>({t:Date.parse(x.t),v:+x.v,type:x.type})).filter(x=>!isNaN(x.t)&&!isNaN(x.v)).sort((a,b)=>a.t-b.t);
 // lanes
 const Ys={score:22,sh:60,tide:116,th:40,wind:206,wh:40,rib:270,rh:22,axis:312},H=342;
 let g="";
 // dark hours shaded behind everything
 for(const h of hs)if(h.dark)g+=`<rect x="${X(hrOf(h.ts))}" y="8" width="${cw}" height="${Ys.rib+Ys.rh-8}" fill="var(--surface-3)" opacity=".7"/>`;
 if(w){const x=X(hrOf(w.from)),wd=3*cw;g+=`<rect x="${x}" y="2" width="${wd}" height="${Ys.rib+Ys.rh+4}" rx="6" fill="var(--accent)" opacity=".16"/>`}
 // score bars: differences show (40 = empty bar, 100 = full)
 g+=`<text x="2" y="${Ys.score-8}" class="hs-l">Fishing score</text>`;
 for(const h of hs){const x=X(hrOf(h.ts))+cw*.15,bw=cw*.7;
  if(h.v==null){g+=`<rect x="${x}" y="${Ys.score+Ys.sh-14}" width="${bw}" height="14" rx="2" fill="none" stroke="var(--line-strong)" stroke-dasharray="2 2"/>`;continue}
  const bh=Math.max(4,(h.v-40)/60*Ys.sh),inW=w&&h.ts>=w.from&&h.ts<w.to;
  g+=`<rect x="${x}" y="${Ys.score+Ys.sh-bh}" width="${bw}" height="${bh}" rx="2" fill="${inW?col(h.v):"var(--line-strong)"}"${inW?"":` opacity=".55"`}/>`}
 // tide curve with highs and lows
 const tex=ex.filter(e=>e.t>=d0-6*36e5&&e.t<=d0+30*36e5);
 if(tex.length>=2){const lo=Math.min(...tex.map(e=>e.v)),hi=Math.max(...tex.map(e=>e.v)),Y=v=>Ys.tide+Ys.th-((v-lo)/((hi-lo)||1))*Ys.th;
  let pts=[];for(let m=0;m<=n*60;m+=20){const t=d0+(h0*60+m)*6e4,v=tideAt(tex,t);if(v!=null)pts.push(`${(m/60*cw).toFixed(1)},${Y(v).toFixed(1)}`)}
  g+=`<text x="2" y="${Ys.tide-8}" class="hs-l">Tide</text>`;
  if(pts.length>1)g+=`<polyline points="${pts.join(" ")}" fill="none" stroke="var(--accent)" stroke-width="2.5"/>`;
  for(const e of tex){const hr=(e.t-d0)/36e5;if(hr<h0||hr>h1+1)continue;const x=(hr-h0)*cw,y=Y(e.v);
   g+=`<circle cx="${x}" cy="${y}" r="3.5" fill="var(--accent)"/><text x="${Math.min(W-4,Math.max(4,x))}" y="${e.type==="H"&&x>=70?y-6:y+15}" class="hs-t" text-anchor="${x<40?"start":x>W-40?"end":"middle"}">${e.type==="H"?"High":"Low"} ${new Date(e.t).toLocaleTimeString([],{hour:"numeric",minute:"2-digit"})}</text>`}}
 // wind bars with gust ticks, and the boat's limit
 const wv=hs.map(h=>S.wind[ix(h.ts)]),gv=hs.map(h=>S.gust[ix(h.ts)]),wmax=Math.max(25,...gv.filter(v=>v!=null),...wv.filter(v=>v!=null)),WY=v=>Ys.wind+Ys.wh-(v/wmax)*Ys.wh;
 g+=`<text x="2" y="${Ys.wind-8}" class="hs-l">Wind ${windUnit()} · gusts</text>`;
 hs.forEach((h,i)=>{const x=X(hrOf(h.ts))+cw*.2,bw=cw*.6;if(wv[i]!=null)g+=`<rect x="${x}" y="${WY(wv[i])}" width="${bw}" height="${Ys.wind+Ys.wh-WY(wv[i])}" rx="2" fill="var(--ink-3)"/>`;
  if(gv[i]!=null)g+=`<rect x="${x}" y="${WY(gv[i])-1}" width="${bw}" height="2.5" fill="var(--ink)"/>`});
 if(B){const ly=WY(B.go[1]);g+=`<line x1="0" x2="${W}" y1="${ly}" y2="${ly}" stroke="var(--caution)" stroke-width="2" stroke-dasharray="5 4"/><text x="${W-2}" y="${Ys.wind-8}" class="hs-t" text-anchor="end">${esc(BOAT_SHORT[boat()]||"boat")} limit ${wspd(B.go[1])}</text>`}
 // go / caution / no-go ribbon, with the word on each stretch
 if(B){g+=`<text x="2" y="${Ys.rib-6}" class="hs-l">Boat</text>`;
  const LVC=["var(--nogo)","var(--caution)","var(--go)"];let run=null;const runs=[];
  for(const h of hs){const lv=h.lv;if(!run||run.lv!==lv){run={lv,a:hrOf(h.ts),b:hrOf(h.ts)};runs.push(run)}else run.b=hrOf(h.ts)}
  for(const r of runs){const x=X(r.a),wd=(r.b-r.a+1)*cw;g+=`<rect x="${x}" y="${Ys.rib}" width="${wd}" height="${Ys.rh}" fill="${r.lv==null?"var(--unknown-bg)":LVC[r.lv]}"/>`;
   if(wd>=56)g+=`<text x="${x+wd/2}" y="${Ys.rib+14}" class="hs-r" text-anchor="middle" fill="${r.lv==null?"var(--ink-2)":r.lv===1?"#1c1200":"#fff"}">${r.lv==null?"unknown":LV_TXT[r.lv]}</text>`}}
 // time axis and sunrise / sunset
 for(let hr=h0;hr<=h1;hr+=3)g+=`<text x="${X(hr)+cw/2}" y="${Ys.axis-6}" class="hs-t" text-anchor="middle">${new Date(d0+hr*36e5).toLocaleTimeString([],{hour:"numeric"}).replace(":00","").replace(" ","").toLowerCase()}</text>`;
 if(spot.lat!=null){const dd=new Date(d0),m=sunMins(spot.lat,spot.lon,Date.UTC(dd.getFullYear(),dd.getMonth(),dd.getDate()));
  for(const[lbl,mins]of[["Sunrise",m.rise],["Sunset",m.set]]){const t=Date.UTC(dd.getFullYear(),dd.getMonth(),dd.getDate())+mins*6e4,hr=(t-d0)/36e5;if(hr<h0||hr>h1+1)continue;
   g+=`<text x="${Math.min(W-4,Math.max(4,(hr-h0)*cw))}" y="${Ys.axis+12}" class="hs-t" text-anchor="${hr-h0<2?"start":h1-hr<2?"end":"middle"}">${lbl} ${new Date(t).toLocaleTimeString([],{hour:"numeric",minute:"2-digit"})}</text>`}}
 // headline in words
 const lit=hs.filter(h=>!h.dark),lvs=lit.map(h=>h.lv).filter(v=>v!=null);
 const boatTxt=!B||!lvs.length?"":lvs.every(v=>v===2)?` Go all day for your ${BOAT_SHORT[boat()]}.`:lvs.some(v=>v===0)?` No-go at times for your ${BOAT_SHORT[boat()]}.`:` Caution at times for your ${BOAT_SHORT[boat()]}.`;
 const head=w?(w.steady?`${dayName}: good all day (${w.steady.lo}–${w.steady.hi}).`:`${dayName}: best ${winTxt(w,false)} (${w.v}).`)+boatTxt:`${dayName}: not enough forecast to score.`;
 const tabs=days.map(d=>`<button type="button" class="hs-day${d.k===d0?" on":""}" data-hsday="${d.k}" aria-pressed="${d.k===d0}">${esc(d.n)}</button>`).join("");
 const rows=hs.filter(h=>!h.dark||night).map((h,i)=>{const k=ix(h.ts),tv=tex.length>=2?tideAt(tex,h.ts):null,tn=tex.length>=2&&tideAt(tex,h.ts+36e5);
  return`<tr><td>${new Date(h.ts).toLocaleTimeString([],{hour:"numeric"})}</td><td>${h.v??"–"}</td><td>${tv==null?"–":(tn!=null&&tn>tv?"Rising":"Falling")}</td><td>${S.wind[k]==null?"–":wspd(S.wind[k])+(S.gust[k]!=null?` (${wspd(S.gust[k])})`:"")}</td><td>${h.lv==null||!B?"–":LV_TXT[h.lv]}</td></tr>`}).join("");
 el.innerHTML=`<h3 class="dh">Hour by hour</h3><div class="hs-days" role="group" aria-label="Day">${tabs}</div>
  <p class="hs-head">${esc(head)}</p>
  <svg class="hs" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(head)} The table below has the same numbers.">${g}</svg>
  <p class="note hs-key">Highlighted: the best 3 hours. Shaded: dark. Dashed bars: not scored after dark.${B?" Dashed line: the wind limit for your boat.":""}</p>
  <details class="hs-table"><summary>Show as a table</summary><table><thead><tr><th>Time</th><th>Score</th><th>Tide</th><th>Wind (gust)</th><th>Boat</th></tr></thead><tbody>${rows}</tbody></table></details>`;
}
document.addEventListener("click",e=>{if(!e.target.closest("[data-daynow]"))return;BBDAY="now";BBALL=false;renderBestBets();render()});
document.addEventListener("click",e=>{const b=e.target.closest("[data-hsday]");if(!b)return;HSDAY=+b.dataset.hsday;hourStrip();
 if(b.closest("#outlook")||b.dataset.dayjump){const h=$("hourly");if(h)h.scrollIntoView({behavior:"smooth",block:"start"})}});
// ---- Plain words for where a reading comes from and how sure it is ----
// ● measured (gauge, buoy, station, satellite) · ◷ tide tables · ◆ forecast or model · ◌ estimated
function srcPlain(s){if(!s)return"";const x=String(s.source||"");let k="●",n=x;
 if(/predict/.test(x)){n="NOAA tide tables";k="◷"}else if(/^usgs:/.test(x))n="USGS gauge";else if(/^coops:/.test(x))n="NOAA tide station";else if(/^ndbc:/.test(x))n="NOAA buoy";
 else if(/marine/.test(x)&&/model/.test(x)){n="ocean model";k="◆"}else if(/open-meteo/.test(x)){n="weather model";k="◆"}
 else if(/NWS|nws/.test(x)){n="National Weather Service";k="◆"}else if(/assumed/.test(x)){n="assumed fresh water";k="◌"}
 else if(/estimat/.test(x)){n="estimated"+(s.method?` (${s.method.replace(/^estimated /,"")})`:"");k="◌"}
 else if(/satellite|VIIRS|viirs|Blended|altimetry|MUR/i.test(x)){n="satellite";k="●"}
 else if(/tide/.test(x)){n="tide tables";k="◷"}
 const m=s.age_min,age=m==null?"":m<2?"just now":m<120?`${m} min ago`:m<2880?`${Math.round(m/60)} hr ago`:`${Math.round(m/1440)} days ago`;
 return`<span class="src-k" aria-hidden="true">${k}</span> ${esc(n)}${s.distance_mi!=null?` ${s.distance_mi} mi away`:""}${age?` · ${age}`:""}`}
const weightWord=w=>w>=2.5?"Big factor":w>=1.2?"Medium factor":"Small factor";
function driversHTML(r){
 const top=[...r.rows].sort((a,b)=>b.w-a.w||b.v-a.v).slice(0,4);
 return`<div class="drivers"><div class="drv-h"><h3 class="dh">What's driving the score</h3><button type="button" class="linkbtn" data-howto>How scores work</button></div>`+
  top.map(x=>{const pc=Math.round(x.v*100),cc=col(pc);return`<div class="drv"><span class="drv-l">${esc(facName(x.l))}</span><span class="drv-v">${esc(x.txt)}</span>
   <span class="drv-bar" role="img" aria-label="${pc>=75?"Good":pc>=45?"Fair":"Poor"}"><i style="width:${Math.max(4,pc)}%;background:${cc}"></i></span><span class="drv-r" style="color:${cc}">${pc>=75?"Good":pc>=45?"Fair":"Poor"}</span></div>`}).join("")+`</div>`}
function confLabel(cov){return cov>=0.75?"Solid data":cov>=0.5?"Partial data":"Low data"}

// Data health: how fresh the data is and which readings are missing at which spots
const MISSL={temp:"water temp",wind:"wind",pres:"pressure",tide:"tide",sal:"salinity",clar:"clarity",cloud:"clouds",dtemp:"temp change",
 rain:"rain",front:"air temp change",level:"water level trend",trange:"tide swing",wave:"waves",cur:"current",sbreak:"temp break",ssat:"satellite sea temp",
 vis:"visibility",wl_anom:"water vs tide table",riv:"river",weed:"weedlines"};
function renderHealth(){
 const el=$("healthbody");if(!el||!DATA)return;
 const ageH=(Date.now()-new Date(DATA.generated))/36e5,sp=DATA.spots,avg=sp.reduce((a,s)=>a+((s.quality||{}).completeness||0),0)/sp.length;
 const weak=sp.filter(s=>((s.quality||{}).missing||[]).length).sort((a,b)=>(a.quality.completeness||0)-(b.quality.completeness||0));
 const rivers=Object.values(DATA.rivers||{});
 const dot=c=>`<span class="conf ${c}"><span class="dot"></span></span>`;
 const ok=ageH<=2&&avg>=.75;
 $("healthsum").innerHTML=`${dot(ok?"":ageH>3||avg<.5?"bad":"low")} Updated ${ago(DATA.generated)} · ${Math.round(avg*100)}% of readings available`;
 // A source that's down everywhere (satellite servers, mostly) is worth one plain line of its own
 const DEADK={chl:"satellite water color",kd490:"satellite water clarity",sbreak:"satellite temperature breaks",ssat:"satellite sea temperature"};
 const dead=Object.entries(DEADK).filter(([k])=>{const w=sp.filter(s=>k==="chl"||k==="kd490"||!((s.quality||{}).not_applicable||[]).includes(k));
  return w.length>=3&&w.every(s=>(s.conditions||{})[k]==null)}).map(([,n])=>n);
 el.innerHTML=(dead.length?`<p class="note"><b>Not available anywhere right now:</b> ${esc(dead.join(", "))}. The data server isn't answering, so scores use the other readings and clarity is estimated from salinity, wind and rain.</p>`:"")+`<p class="note">${sp.length} spots${rivers.length?`, river gauges at ${rivers.map(r=>esc(r.name.split(" at ")[1]||r.name)).join(" and ")}`:""}. ${weak.length?`${weak.length} spots have some readings missing right now:`:"Every spot has all of its readings."}</p>`+
  (weak.length?`<table><tr><th>Spot</th><th>Data</th><th>Missing now</th></tr>${weak.map(s=>`<tr><td>${esc(s.name)}</td><td>${Math.round((s.quality.completeness||0)*100)}%</td><td>${s.quality.missing.map(m=>esc(MISSL[m]||m)).join(", ")}</td></tr>`).join("")}</table>`:"")+
  `<p class="note">Missing readings are left out of the score, which lowers its confidence. Data updates every hour; a daily check reports broken sources on GitHub.</p>`;
}
// ---- First-visit setup, launch areas, and "Today's best bets" ----
const AREAS=[
 {k:"sw",n:"Southwest",sub:"Cameron, Calcasieu, Sabine",lat:29.8,lon:-93.2},
 {k:"acadiana",n:"Vermilion & Acadiana",sub:"Vermilion Bay, Atchafalaya, Marsh Island",lat:29.7,lon:-91.6},
 {k:"terr",n:"Terrebonne & Lafourche",sub:"Houma, Cocodrie, Fourchon, Leeville",lat:29.3,lon:-90.6},
 {k:"nola",n:"New Orleans & Pontchartrain",sub:"Lake Pontchartrain, Lake Borgne, Rigolets",lat:30.0,lon:-89.9},
 {k:"delta",n:"Plaquemines & the Delta",sub:"Venice, Barataria, Empire, Chandeleur",lat:29.4,lon:-89.6},
 {k:"north",n:"North Louisiana lakes",sub:"Toledo Bend, Caddo, Black Lake, Bistineau",lat:31.8,lon:-92.5},
 {k:"offshore",n:"Offshore",sub:"Rigs, reefs and banks in the Gulf",zone:"offshore"}];
const SU_FISH=["redfish","trout","flounder","drum","sheepshead","bass","crappie","mahi"];
const SETUP_KEY="oc-setup",AREA_KEY="oc-area";
let DAILY=null,SU={step:1,fish:"redfish",area:null,more:false};
const ymd=ms=>CT_DAY.format(ms);   // Louisiana date, the same key scripts/snapshot.js writes
function isSetupDone(){try{return localStorage.getItem(SETUP_KEY)==="1"}catch(e){return true}}
function getArea(){let a="";try{a=localStorage.getItem(AREA_KEY)||""}catch(e){}return AREAS.some(x=>x.k===a)?a:null}
function areaOf(s){if(s.zone==="offshore")return"offshore";let best=null,bd=1e9;
 for(const a of AREAS){if(a.zone)continue;const d=milesJS(s.lat,s.lon,a.lat,a.lon);if(d<bd){bd=d;best=a.k}}return best}
const inArea=(s,k)=>!k||areaOf(s)===k;
function setupFish(){const f=getMyFish()[0];return f&&SP[f]?f:(SP[sp]?sp:"redfish")}
function bestCandidates(fish,area,n){
 const ud=userDepth(),tropNo=DATA&&DATA.tropical&&DATA.tropical.rank>=4,out=[];
 for(const x of DATA.spots){
  if(x.user||!inArea(x,area)||(tropNo&&x.zone==="offshore"))continue;
  const q=score(fish,x,Date.now(),ud);
  if(q.gate||q.total==null||(q.coverage!=null&&q.coverage<.65))continue;
  out.push({x,v:q.total,reason:q.reason||""})}
 // Within about 2 points, the nearer spot first (measured from the chosen launch area): a 92 a mile away
 // beats a 93 fifty miles away. The score shown doesn't change.
 const A=AREAS.find(a=>a.k===area),near=x=>A&&x.lat!=null?2*(1-Math.min(milesJS(A.lat,A.lon,x.lat,x.lon),60)/60):0;
 for(const o of out)o.rank=o.v+near(o.x);
 out.sort((a,b)=>b.rank-a.rank);return out.slice(0,n)}
function windowTxt(x,fish){const w=bestWindowFor(x,fish);return w?winTxt(w):""}
function trendOf(x,fish,v){if(!DAILY)return null;const y=DAILY[ymd(Date.now()-864e5)],p=y&&y[x.id+"|"+fish];return p==null||v==null?null:v-p}
// ---- Today: the answer first, a day picker, one ranked list with the boat verdict on every row ----
let BBDAY="now",BBALL=false,BB_CACHE={k:"",v:null};
const dayKey=ts=>new Date(ts).toDateString();
// Days the forecast covers: "now", then today (while daylight is left) and each following day
function bbDays(){
 const f=FC&&FC.spots&&Object.values(FC.spots)[0];const out=[{k:"now",n:"Now"}];if(!f)return out;
 const end=Date.parse(f.start)+(f.temp.length-1)*36e5,now=new Date();
 for(let d=0;d<7;d++){const t=new Date(now.getFullYear(),now.getMonth(),now.getDate()+d,12).getTime();if(t>end)break;
  if(d===0&&!todayOpen())continue;
  const dt=new Date(t);out.push({k:dayKey(t),t,n:d===0?"Today":`${dt.toLocaleDateString([],{weekday:"short"})} ${dt.getDate()}`})}
 return out}
// Every spot in the area, scored for the chosen day: now (current score and boat verdict now), or that day's
// best 3-hour window that ends before dark and is safe for the boat
function bbRank(fish,area,day){
 const key=[DATA.generated,FC?(FC.generated||1):0,fish,area,day,boat(),userDepth(),Math.floor(Date.now()/9e5)].join("|");
 if(BB_CACHE.k===key)return BB_CACHE.v;
 const ud=userDepth(),A=AREAS.find(a=>a.k===area),tropNo=DATA.tropical&&DATA.tropical.rank>=4,out=[];
 for(const x of DATA.spots){
  if(x.user||!inArea(x,area)||(tropNo&&x.zone==="offshore"))continue;
  const mi=A&&x.lat!=null?milesJS(A.lat,A.lon,x.lat,x.lon):null;let o=null;
  if(day==="now"){const q=score(fish,x,Date.now(),ud);if(q.gate||q.total==null||(q.coverage!=null&&q.coverage<.65))continue;
   const B=boatNow(x,condFor(x)),w=FC?bestWindowFor(x,fish):null;o={x,v:q.total,reason:q.reason||"",lv:B&&!B.wait?B.lv:null,why:B&&B.why||"",win:w?winTxt(w):"",wlv:w&&!w.safe?w.lv:null}}
  else{const f=FC&&FC.spots&&FC.spots[x.id];if(!f)continue;
   const d0=new Date(day).getTime(),hs=fcHours(x,fish,f,d0,d0+864e5-1),w=pickWindow(hs);if(!w)continue;
   o={x,v:w.v,reason:"",lv:w.lv,why:w.safe?"":"wind or waves over your boat's limit all day",win:winTxt(w,false)}}
  o.mi=mi;o.rank=o.v+(mi==null?0:2*(1-Math.min(mi,60)/60));out.push(o)}
 out.sort((a,b)=>b.rank-a.rank);BB_CACHE={k:key,v:out};return out}
// One spot's forecast for a day picked in the day strip: its best 3-hour window (as in bbRank), or null.
// Used by the map pins and the spot page, so they show the same score as the list for that day.
let DAYSC={k:"",v:{}};
function dayScore(s,fish,day){
 const key=[FC?(FC.generated||1):0,fish,day,boat(),userDepth()].join("|");if(DAYSC.k!==key)DAYSC={k:key,v:{}};
 if(!(s.id in DAYSC.v)){const f=FC&&FC.spots&&FC.spots[s.id],d0=new Date(day).getTime();DAYSC.v[s.id]=f?pickWindow(fcHours(s,fish,f,d0,d0+864e5-1)):null}
 return DAYSC.v[s.id]}
const dayLong=day=>new Date(day).toDateString()===new Date().toDateString()?"Today":new Date(day).toLocaleDateString([],{weekday:"long"});
// The boat verdict chip. "now" chips are about this hour only; a window that's rough for the boat gets its own
// "then" chip next to its time, so a green "Go now" can't be read as covering the best fishing time.
const boatChip=(lv,small,now)=>lv==null||boat()==="none"?"":`<span class="ww-b l${lv}${small?" sm":""}">${LV_TXT[lv]}${now?" now":""}</span>`;
const winPlain=t=>String(t||"").replace(/, (no-go|caution) for your boat$/i,"");
const thenChip=(lv,txt)=>lv==null||boat()==="none"?"":` <span class="ww-b l${lv} sm" title="At that time, for your boat">${LV_TXT[lv]} ${txt||"then"}</span>`;
// After setup: one tap to be told when this fish turns on in this area (shown in the app; no permission asked).
// Later, once the person has something worth keeping, an iPhone tip to put the site on the Home Screen
// (iPhones only allow notifications and keep a site's data reliably for Home Screen apps).
// Ready for the setup card: a few spots opened this visit, two minutes in, or a second day of visits
let SETUP_TIMER=false;const SETUP_AFTER_MS=120e3;
function setupReady(){if(isSetupDone())return false;let views=0,days=0,later=0;
 try{views=+(sessionStorage.getItem("oc-views")||0);days=(JSON.parse(localStorage.getItem("oc-days")||"[]")||[]).length;later=+localStorage.getItem("oc-setup-later")||0}catch(e){}
 return Date.now()>later&&(SETUP_TIMER||views>=3||days>=2)}
function offerHTML(fish,area){let st=null,a2=null;try{st=localStorage.getItem("oc-alertoffer");a2=+localStorage.getItem("oc-a2hs-until")||0}catch(e){}
 if(setupReady())return`<p><b>Make OceanCast yours.</b> Pick the fish you're after and where you launch, and Today will put the best spots near you first. It takes about 30 seconds.</p>
  <div class="bb-offer-b"><button type="button" class="t on" data-setup="go">Pick my fish and area</button><button type="button" class="t" data-setup="later">Not now</button></div>`;
 const A=AREAS.find(x=>x.k===area);
 if(st==="show"&&A&&!getAlerts().length)return`<p><b>Want a heads-up when ${esc(SP[fish].name.toLowerCase())} turn on near ${esc(A.n)}?</b> ${pushAvail()==="off"?"OceanCast sends a notification":"It shows at the top of Today"} when a spot there reaches 75 or better.</p>
  <div class="bb-offer-b"><button type="button" class="t on" data-offer="yes">Turn on alert</button><button type="button" class="t" data-offer="no">No thanks</button></div>`;
 const ios=/iP(hone|ad|od)/.test(navigator.userAgent),standalone=navigator.standalone||matchMedia("(display-mode: standalone)").matches;
 let days=0;try{days=(JSON.parse(localStorage.getItem("oc-days")||"[]")||[]).length}catch(e){}
 if(ios&&!standalone&&Date.now()>a2&&(days>=3||getLogs().length>0))
  return`<p><b>Put OceanCast on your Home Screen.</b> It opens like an app, keeps your catch log safe, and can show alerts.</p>
  <details class="a2hs"><summary>Show me how</summary><ol><li>Tap the Share button <span aria-hidden="true">(the square with an arrow)</span>. Don't see it? Tap ••• first, then Share.</li><li>Scroll down and tap <b>Add to Home Screen</b>.</li><li>Tap <b>Add</b>.</li></ol></details>
  <div class="bb-offer-b"><button type="button" class="t" data-a2hs="later">Not now</button></div>`;
 return""}
document.addEventListener("click",e=>{const su=e.target.closest("[data-setup]");if(!su)return;ocEvent("setup:card-"+su.dataset.setup);
 if(su.dataset.setup==="go")openSetup();else{try{localStorage.setItem("oc-setup-later",String(Date.now()+3*864e5))}catch(x){}SETUP_TIMER=false;renderBestBets()}});
document.addEventListener("click",e=>{const o=e.target.closest("[data-offer]"),l=e.target.closest("[data-a2hs]");if(!o&&!l)return;
 if(l){try{localStorage.setItem("oc-a2hs-until",String(Date.now()+30*864e5))}catch(x){}renderBestBets();return}
 try{localStorage.setItem("oc-alertoffer","done")}catch(x){}
 if(o.dataset.offer==="yes"){const area=getArea(),fish=setupFish();if(area){const a=getAlerts();a.push({id:Math.random().toString(36).slice(2,10),type:"score",sp:fish,where:"area:"+area,min:75,days:"any",quiet:true});saveAlerts(a.map(cleanAlert).filter(Boolean));if(typeof renderAlerts==="function")renderAlerts()}
  const done=extra=>{const el=$("bboffer");if(el){el.innerHTML=`<p><b>Alert on:</b> ${esc(SP[fish].name)} near ${esc((AREAS.find(x=>x.k===area)||{}).n||"")}, 75+.${extra} Change it under My alerts.</p>`;setTimeout(()=>renderBestBets(),6000)}};
  if(pushAvail()==="off")pushEnable().then(()=>{done(" You'll get a notification when it matches.");renderAlerts()},e=>done(" "+pushErr(e)));
  else done("");return}
 renderBestBets()});
// Count the days someone visits (for the Home Screen tip)
try{const d=new Date().toDateString(),a=JSON.parse(localStorage.getItem("oc-days")||"[]")||[];if(!a.includes(d)){a.push(d);localStorage.setItem("oc-days",JSON.stringify(a.slice(-5)))}}catch(e){}
function renderBestBets(){
 const c=$("bestbets");if(!c||!DATA||!DATA.spots)return;
 {const of=$("bboffer");if(of){const h=offerHTML(setupFish(),getArea());of.hidden=!h;if(h&&of.dataset.h!==h){of.innerHTML=h;of.dataset.h=h}}}
 const fish=setupFish(),area=getArea(),a=AREAS.find(x=>x.k===area),days=bbDays();
 if(!days.some(d=>d.k===BBDAY))BBDAY="now";
 const day=days.find(d=>d.k===BBDAY),all=bbRank(fish,area,BBDAY);
 // Day chips, each with that day's best score near you
 const dayTop={};
 const dd=$("bbdays");dd.innerHTML=days.length>1?days.map(d=>{const r=bbRank(fish,area,d.k),top=r.find(o=>o.lv==null||o.lv>=1);dayTop[d.k]=top||null;
  const lbl=top?`${d.n}: best ${top.v}`:r.length?`${d.n}: too rough for your ${BOAT_SHORT[boat()]||"boat"}`:`${d.n}: no scores`;
  return`<button type="button" class="bb-day${d.k===BBDAY?" on":""}" data-day="${esc(d.k)}" aria-pressed="${d.k===BBDAY}" aria-label="${esc(lbl)}"><span>${esc(d.n)}</span>${top?`<b class="score" data-s="${SCN(top.v)}">${top.v}</b>`:r.length?`<b class="ww-b l0 sm">No-go</b>`:`<b class="note">–</b>`}</button>`}).join(""):"";
 bbDaysEdges(dd,true);
 const ok=all.filter(o=>o.lv==null||o.lv>=1),rough=all.filter(o=>o.lv===0);
 const goNow=o=>o.lv==null||o.lv===2,pick=ok.find(o=>goNow(o)&&o.wlv==null)||ok.find(goNow)||ok[0];
 // The answer, in one line
 const ans=$("bbanswer");
 if(pick){const dn=BBDAY==="now"?"Right now":day.n==="Today"?"Today":new Date(day.t).toLocaleDateString([],{weekday:"long"});
  ans.hidden=false;ans.dataset.s=SCN(pick.v);
  ans.innerHTML=`<p class="bb-kick">${esc(dn)} · ${esc(SP[fish].name)}${a?` near ${esc(a.n)}`:""}</p>
   <button type="button" class="bb-ans" data-id="${esc(pick.x.id)}" data-k="${esc(fish)}"><b class="bb-hl">${lab(pick.v)}. Try ${esc(pick.x.name)}${pick.win&&BBDAY!=="now"?`, ${esc(pick.win)}`:""}.</b>
   <span class="bb-meta"><span class="score" data-s="${SCN(pick.v)}">${pick.v} ${lab(pick.v)}</span>${boatChip(pick.lv,false,BBDAY==="now")}${pick.lv!=null&&boat()!=="none"?`<span class="note">for a ${esc(BOAT_SHORT[boat()]||"boat")}</span>`:""}${pick.mi!=null?`<span class="note">· ${Math.round(pick.mi)} mi</span>`:""}</span>
   ${BBDAY==="now"&&pick.win?`<span class="note">Best window: ${esc(winPlain(pick.win))}${thenChip(pick.wlv)}</span>`:""}</button>`}
 else ans.hidden=true;
 // The top score was passed over for being rough for your boat: say so, so the higher number above isn't a puzzle
 const top=ok[0],bs=esc(BOAT_SHORT[boat()]||"boat");
 if(pick&&top&&top!==pick&&top.v>pick.v){
  const why=top.lv===1?`caution for a ${bs}${BBDAY==="now"?" now":""}`:top.wlv!=null?`${LV_TXT[top.wlv].toLowerCase()} for a ${bs} in its best hours`:"";
  if(why)ans.insertAdjacentHTML("beforeend",`<button type="button" class="bb-alt" data-id="${esc(top.x.id)}" data-k="${esc(fish)}">Top score: <b>${top.v}</b> at ${esc(top.x.name)}, but ${why} <span aria-hidden="true">›</span></button>`)}
 $("bbtitle").textContent=BBDAY==="now"?"Best spots now":`Best spots ${day.n==="Today"?"today":new Date(day.t).toLocaleDateString([],{weekday:"long"})}`;
 $("bbsub").textContent=`${SP[fish].name} · ${a?a.n:"all launch areas"}${BBDAY==="now"?"":" · each spot's best 3 hours that day"}`;
 const row=o=>{const d=BBDAY==="now"?trendOf(o.x,fish,o.v):null;
  return`<li><button type="button" class="bb-row" data-id="${esc(o.x.id)}" data-k="${esc(fish)}">
   <span class="score bb-sc" data-s="${SCN(o.v)}">${o.v}</span>
   <span class="bb-t"><b>${esc(o.x.name)}</b><span class="note">${esc(BBDAY==="now"?(o.reason||lab(o.v)):lab(o.v))}${o.win?` · best ${esc(BBDAY==="now"?winPlain(o.win):o.win)}${BBDAY==="now"?thenChip(o.wlv):""}`:""}${o.mi!=null?` · ${Math.round(o.mi)} mi`:""}</span>${o.lv===0&&o.why?`<span class="note bb-why">${esc(o.why)}</span>`:""}${d!=null&&d!==0?`<span class="bb-tr ${d>0?"up":"dn"}">${d>0?"▲":"▼"} ${Math.abs(d)} vs yesterday</span>`:""}</span>
   ${boatChip(o.lv,true,BBDAY==="now")}</button></li>`};
 const shown=BBALL?ok.slice(0,40):ok.slice(0,5);
 // Saved spots further down the list or too rough for the boat, kept hidden for the Saved tab (mapui.js)
 const fv=getFavs(),ids=new Set(shown.map(o=>o.x.id)),xfav=BBALL?[...ok,...rough].filter(o=>fv.includes(o.x.id)&&!ids.has(o.x.id)):[];
 $("bblist").innerHTML=shown.map(row).join("")+xfav.map(o=>row(o).replace("<li>",'<li data-xfav="1" hidden>')).join("");
 const more=$("bbmore");more.hidden=ok.length<=5;more.textContent=BBALL?"Show fewer":`Show all ${ok.length}`;
 const ng=$("bbnogo");ng.hidden=!rough.length||boat()==="none"
 if(rough.length){ng.querySelector("summary").textContent=`Too rough for your ${BOAT_SHORT[boat()]||"boat"} (${rough.length})`;ng.querySelector("ol").innerHTML=rough.slice(0,20).map(row).join("")}
 const none=$("bbnone");none.hidden=ok.length>0;none.innerHTML=ok.length?"":bbEmptyHTML(fish,area,a,all,days,dayTop);
}
// Nothing to try for this fish, area and day: the reason in words and the next best thing to tap
function bbEmptyHTML(fish,area,a,all,days,dayTop){
 const when=BBDAY==="now"?"right now":"that day",bn=BOAT_SHORT[boat()]||"boat";
 const ahead=days.filter(d=>d.k!=="now"&&d.k!==BBDAY&&dayTop[d.k]).sort((x,y)=>dayTop[y.k].v-dayTop[x.k].v)[0];
 const dayBtn=ahead?` <button type="button" class="linkbtn" data-bbday="${esc(ahead.k)}">See ${esc(ahead.n==="Today"?"today":ahead.n)} (best ${dayTop[ahead.k].v})</button>`:"";
 const off=a&&a.zone==="offshore";
 if(all.length)return`Every ${off?"offshore spot":`spot${a?` near ${esc(a.n)}`:""}`} is too rough for your ${esc(bn)} ${when}; they're in the list below.${dayBtn}`;
 // No scores at all: the fish doesn't live in these waters, is closed, or the readings are missing
 const zone=SP[fish].zone||"inshore",wrong=a&&DATA.spots.some(x=>!x.user&&inArea(x,area))&&DATA.spots.filter(x=>!x.user&&inArea(x,area)).every(x=>(x.zone||"inshore")!==zone);
 // Other fish that score here now, the area's own kind first (offshore fish for Offshore)
 const fits=k=>off?SP[k].zone==="offshore":SP[k].zone!=="offshore";
 const alt=Object.keys(SP).filter(k=>k!==fish).map(k=>{const t=bestCandidates(k,area,1)[0];return t?{k,v:t.v,f:fits(k)}:null}).filter(Boolean).sort((x,y)=>(y.f-x.f)||(y.v-x.v)).slice(0,3);
 const why=wrong?`${esc(SP[fish].name)} ${zone==="offshore"?"are caught offshore":"live inshore"}, but ${off?"the Offshore area":esc(a.n)} only has ${zone==="offshore"?"inshore":"offshore"} spots.`
  :`No spots have enough data for ${esc(SP[fish].name.toLowerCase())}${a?` near ${esc(a.n)}`:""} ${when}.`;
 const fishBtns=alt.length?` Try: ${alt.map(o=>`<button type="button" class="t bb-alt" data-bbfish="${esc(o.k)}">${esc(SP[o.k].name)} <b class="score" data-s="${SCN(o.v)}">${o.v}</b></button>`).join(" ")}`:"";
 return why+(fishBtns||" Try another fish or area.")+(wrong?"":dayBtn)}
// The day chips scroll sideways on phones: fade whichever edge has more days past it
function bbDaysEdges(dd,toSel){if(!dd)return;
 if(toSel){const on=dd.querySelector(".bb-day.on");if(on&&(on.offsetLeft<dd.scrollLeft||on.offsetLeft+on.offsetWidth>dd.scrollLeft+dd.clientWidth))dd.scrollLeft=on.offsetLeft-8}
 const more=dd.scrollWidth>dd.clientWidth+2;dd.classList.toggle("more-l",more&&dd.scrollLeft>2);dd.classList.toggle("more-r",more&&dd.scrollLeft+dd.clientWidth<dd.scrollWidth-2)}
function drawSetup(){
 const d=$("setupdlg");if(!d)return;
 document.querySelectorAll("#setupdlg .su-step").forEach(x=>x.hidden=+x.dataset.step!==SU.step);
 $("suprog").innerHTML=["Fish","Where and boat"].map((t,i)=>`<li class="${i+1<SU.step?"done":i+1===SU.step?"cur":""}"${i+1===SU.step?' aria-current="step"':""}><span class="su-n">${i+1}</span>${t}</li>`).join("");
 const keys=SU.more?Object.keys(SP):SU_FISH.filter(k=>SP[k]);
 $("sufish").innerHTML=keys.map(k=>{const g=(SP_GROUPS.find(x=>x[0]===spGroup(k))||[])[1]||"";
  return`<button type="button" class="su-opt" role="radio" aria-checked="${k===SU.fish}" data-fish="${k}"><span class="su-mark" aria-hidden="true"></span><span class="su-name">${esc(SP[k].name)}</span><span class="su-grp">${esc(g)}</span></button>`}).join("");
 $("sumore").textContent=SU.more?"Show fewer fish":"Show all fish";
 $("suareas").innerHTML=AREAS.map(a=>`<button type="button" class="su-opt su-opt-area" role="radio" aria-checked="${a.k===SU.area}" data-area="${a.k}"><span class="su-mark" aria-hidden="true"></span><span class="su-name">${esc(a.n)}</span><span class="su-grp">${esc(a.sub)}</span></button>`).join("");
 $("suboats").innerHTML=Object.entries({small:"Under 25 ft",mid:"25–35 ft",large:"35 ft +",none:"No boat"}).map(([k,n])=>`<button type="button" class="su-chip" role="radio" aria-checked="${k===boat()}" data-boat="${k}">${n}</button>`).join("");
 $("suback").hidden=SU.step===1;$("sunext").hidden=SU.step===2;$("sugo").hidden=SU.step!==2;
 if(SU.step===3){
  const list=bestCandidates(SU.fish,SU.area,3),a=AREAS.find(x=>x.k===SU.area);
  $("suresub").textContent=`${SP[SU.fish].name} · ${a?a.n:"all launch areas"}`;
  $("sures").innerHTML=list.map(({x,v,reason})=>{const w=windowTxt(x,SU.fish);
   return`<li><button type="button" class="su-row" data-id="${esc(x.id)}"><span class="su-sc" style="color:${col(v)}">${v}</span><span class="su-txt"><b>${esc(x.name)}</b><span class="note">${esc(reason||lab(v))}${w?` · best ${esc(w)}`:""}</span></span></button></li>`}).join("");
  $("sunores").hidden=list.length>0;
 }
}
function openSetup(){
 const d=$("setupdlg");if(!d)return;
 SU={step:1,fish:setupFish(),area:getArea(),more:false};
 const w=$("welcome");if(w)w.hidden=true;
 $("sulocmsg").textContent="";drawSetup();if(!d.open)d.showModal()}
// go: save the choices. chosen: a spot tapped in the "Top spots today" list, which opens that spot's page
// (on phones); without one, the map opens on the new area.
function finishSetup(go,chosen){
 ocEvent("setup:"+(go?"done":"skipped"));if(go&&SU.area)ocEvent("area:"+SU.area);
 try{localStorage.setItem(SETUP_KEY,"1");localStorage.setItem("oc-myfish-asked","1");localStorage.setItem("oc-welcomed","1")}catch(e){}
 const d=$("setupdlg");if(d&&d.open)d.close();
 if(!go)return;
 try{localStorage.setItem(AREA_KEY,SU.area||"")}catch(e){}
 setMyFish([SU.fish]);sp=SU.fish;
 setMapFilter({min:0,water:"all",mine:false});
 document.querySelectorAll('#overlays input[data-ov]:checked').forEach(c=>{c.checked=false;setOverlay(c.dataset.ov,false)});
 document.querySelectorAll('#overlays [data-sat]').forEach(c=>c.checked=false);
 try{localStorage.removeItem(SAT_KEY)}catch(e){}setSat("");
 moreCount();setMoreOpen(false,true);
 const top=bestCandidates(SU.fish,SU.area,1)[0];
 if(chosen&&DATA.spots.some(x=>x.id===chosen))sel=chosen;else if(top)sel=top.x.id;
 fitStart();
 if(chosen){pick();if(!isPhoneLayout()){const dt=$("detail");if(dt&&dt.scrollIntoView)dt.scrollIntoView({behavior:"smooth",block:"start"})}return}
 render();if(top)pick(true);
 // End on the answer (Today), not the map; offer one alert for this fish and area
 try{if(SU.area&&!getAlerts().length&&!localStorage.getItem("oc-alertoffer"))localStorage.setItem("oc-alertoffer","show")}catch(e){}
 renderBestBets();const bb=$("bestbets");if(bb&&bb.scrollIntoView)bb.scrollIntoView({behavior:"smooth",block:"start"});
}
function wireSetup(){
  $("bblist").onclick=$("bbnogo").onclick=e=>{const b=e.target.closest("[data-id]");if(!b)return;sp=b.dataset.k;sel=b.dataset.id;pick()};
  $("bbedit").onclick=()=>openSetup();
  $("bbdays").onclick=e=>{const b=e.target.closest("[data-day]");if(!b)return;BBDAY=b.dataset.day;BBALL=false;renderBestBets();
   if(MAP&&DATA)mapUpdate(DATA.spots.map(s=>({s,r:score(sp,s)})))};
  $("bbdays").addEventListener("scroll",()=>bbDaysEdges($("bbdays")),{passive:true});
  addEventListener("resize",()=>bbDaysEdges($("bbdays")));
  $("bbnone").onclick=e=>{const d=e.target.closest("[data-bbday]"),f=e.target.closest("[data-bbfish]");
   if(d){BBDAY=d.dataset.bbday;BBALL=false;renderBestBets();return}
   if(f&&SP[f.dataset.bbfish]){const k=f.dataset.bbfish;setMyFish([k,...getMyFish().filter(x=>x!==k)]);BBDAY="now";BBALL=false;setSpecies(k);renderBestBets()}};
  $("bbmore").onclick=()=>{BBALL=!BBALL;renderBestBets()};
  $("sufish").onclick=e=>{const b=e.target.closest("[data-fish]");if(!b)return;SU.fish=b.dataset.fish;drawSetup()};
  $("sumore").onclick=()=>{SU.more=!SU.more;drawSetup()};
  $("suareas").onclick=e=>{const b=e.target.closest("[data-area]");if(!b)return;SU.area=b.dataset.area;drawSetup()};
  $("suboats").onclick=e=>{const b=e.target.closest("[data-boat]");if(!b)return;try{localStorage.setItem("boat",b.dataset.boat)}catch(x){}drawSetup()};
  $("suskip").onclick=()=>finishSetup(false);
  $("suskip2").onclick=()=>finishSetup(false);
  $("suback").onclick=()=>{SU.step=Math.max(1,SU.step-1);drawSetup()};
  $("sunext").onclick=()=>{SU.step=Math.min(3,SU.step+1);if(SU.step===2&&!SU.area)SU.area=null;drawSetup()};
  $("sugo").onclick=()=>finishSetup(true);
  $("sures").onclick=e=>{const b=e.target.closest("[data-id]");if(!b)return;finishSetup(true,b.dataset.id)};
  $("suloc").onclick=()=>{const msg=$("sulocmsg");
   if(!navigator.geolocation){msg.textContent="Location isn't available here. Pick an area instead.";return}
   msg.textContent="Finding your location…";
   navigator.geolocation.getCurrentPosition(p=>{let best=null,bd=1e9;
     for(const a of AREAS){if(a.zone)continue;const d=milesJS(p.coords.latitude,p.coords.longitude,a.lat,a.lon);if(d<bd){bd=d;best=a}}
     SU.area=best.k;msg.textContent=`Nearest launch area: ${best.n}.`;drawSetup()},
    ()=>{msg.textContent="Location was not allowed. Pick an area instead."},{timeout:8000,maximumAge:600000});
  };
  $("rerunsetup").onclick=()=>{$("appear").hidden=true;openSetup()};
}
document.addEventListener("DOMContentLoaded",wireSetup);
function render(){
 if(sheetIsOpen())sheetHead();
 renderSpeciesBar();
 const favs=getFavs();
 const list=DATA.spots.map(s=>({s,r:score(sp,s)})).sort((a,b)=>{
  // favorited spots float to top, then by score
  const fa=favs.includes(a.s.id)?1:0,fb=favs.includes(b.s.id)?1:0;
  if(fa!==fb)return fb-fa;
  return (b.r.total??-1)-(a.r.total??-1);
 });
 const rankRow=({s,r})=>`<div class="rank ${s.id===sel?"on":""}" data-id="${s.id}" style="--w:${r.gate?0:r.total}%;--c:${r.gate?"var(--mu)":col(r.total)}">
  <button type="button" class="rk-open" aria-current="${s.id===sel}">
  ${r.gate?`<span class="rk-sc na">n/a</span>`:`<span class="rk-sc rk-c${r.total>=75?3:r.total>=55?2:r.total>=35?1:0}">${r.total}</span>`}
  <span class="rk-t"><b>${esc(s.name)}</b><span class="note">${r.gate?"Not scored for this fish":lab(r.total)}${s.user?" · yours":""}</span></span></button>
  <button class="fav ${favs.includes(s.id)?"on":""}" data-fav="${s.id}" title="Pin spot" aria-label="Pin ${esc(s.name)}" aria-pressed="${favs.includes(s.id)}">★</button></div>`;
 // Spots this species can't be scored at fold away; long lists show the best 8 first
 const okL=list.filter(x=>!x.r.gate),naL=list.filter(x=>x.r.gate),CAP=8;
 const shown=RANK_ALL||okL.length<=CAP+2?okL:okL.filter((x,i)=>i<CAP||x.s.id===sel||favs.includes(x.s.id));
 $("ranks").innerHTML=(okL.length?shown.map(rankRow).join(""):`<div class="note" style="margin:6px 0 10px">No spot can be scored for ${esc(SP[sp].name)} right now.</div>`)
  +(shown.length<okL.length?`<button type="button" class="t more" data-rankall>Show all ${okL.length} spots</button>`:RANK_ALL&&okL.length>CAP+2?`<button type="button" class="t more" data-rankall>Show fewer</button>`:"")
  +(naL.length?`<details class="narow"${NA_OPEN||naL.some(x=>x.s.id===sel)?" open":""}><summary>${naL.length} other spot${naL.length>1?"s":""} <span class="note">wrong water for ${esc(SP[sp].name)}</span></summary>${naL.map(rankRow).join("")}</details>`:"");
 const nar=$("ranks").querySelector(".narow");if(nar)nar.ontoggle=()=>{NA_OPEN=nar.open};
 const spot=DATA.spots.find(s=>s.id===sel),r=score(sp,spot),mi=moonInfo(spot),c={...spot.conditions,zone:spot.zone,alerts:(spot.alerts||[]).map(a=>a.event).join("|"),light:lightNow(spot),moon:mi,mon:monthOf(Date.now())},q=spot.quality||{},p=SP[sp];
 addCtx(c,spot,Date.now());
 writeHash();
 const BW=!r.gate&&FC&&FC.spots&&FC.spots[sel]?bestWindowFor(spot,sp,36):null;
 // A day picked in the day strip: that day's forecast first, and the hourly chart opens on that day
 const DW=typeof BBDAY==="string"&&BBDAY!=="now"&&!r.gate?dayScore(spot,sp,BBDAY):null;
 if(DW)HSDAY=new Date(BBDAY).getTime();
 const dayBox=DW?`<div class="dayfc" style="--c:${col(DW.v)}"><span class="dayfc-sc" data-s="${SCN(DW.v)}">${DW.v}</span><div class="dayfc-t">
  <span class="note">${esc(dayLong(BBDAY))}'s forecast</span><b>${lab(DW.v)}, best ${esc(winTxt(DW,false))}</b>
  <span class="dayfc-b"><button type="button" class="t" data-hsday="${new Date(BBDAY).getTime()}" data-dayjump="1">Hour by hour</button><button type="button" class="t" data-daynow="1">Show now instead</button></span></div></div>`:"";
 let h=dayBox+`<div class="big"><div class="dial" style="--p:${r.gate?0:r.total};--c:${r.gate?"var(--mu)":col(r.total)}"><span style="color:var(--c)">${r.gate?"—":r.total}</span></div><div>
  <div style="font-size:17px;font-weight:600">${p.name} at ${esc(spot.name)} <button class="fav ${favs.includes(spot.id)?"on":""}" data-fav="${spot.id}" title="Pin spot" aria-label="Pin ${esc(spot.name)}" aria-pressed="${favs.includes(spot.id)}">★</button></div>
  ${(W=>W?`<div class="gorow"><span class="ww-b l${W.lv}">${W.label}</span> <span class="note">${esc(W.txt)}</span></div>`:"")(waterAccess(spot))}
  ${spot.launch&&spot.launch.name?`<div class="gorow note">Nearest launch: ${esc(spot.launch.name)}, ${spot.launch.mi} mi${spot.launch.note?" ("+esc(spot.launch.note)+")":""} <span class="nowrap">· <a href="https://www.google.com/maps/dir/?api=1&destination=${(+spot.launch.lat).toFixed(5)},${(+spot.launch.lon).toFixed(5)}" target="_blank" rel="noopener">Directions</a></span></div>`:""}
  ${(B=>B&&B.wait?`<div class="gorow"><span class="ww-b lw">Checking wind…</span></div>`:B?`<div class="gorow"><button type="button" class="ww-b l${B.lv} gochip" data-gowind aria-label="${LV_TXT[B.lv]}${B.old?"":" now"} for a ${B.boat}: ${esc(B.why)}. Open wind and waves">${LV_TXT[B.lv]}${B.old?"":" now"} · ${B.boat}</button> <span class="note">${B.why?esc(B.why):""}</span></div>`:"")(boatNow(spot,c))}
  ${BW&&!BW.safe&&BW.lv!=null&&boat()!=="none"?`<div class="gorow"><span class="ww-b l${BW.lv}">${LV_TXT[BW.lv]} at best time</span> <span class="note">${esc(winPlain(winTxt(BW)))}, when fishing scores highest</span></div>`:""}
  ${r.gate?`<span class="pill" style="background:var(--surface-2);color:var(--ink-2);border:var(--bw) solid var(--line-strong)">Not applicable</span> <span class="note">${esc(r.gate)}</span>`
  :`<span class="pill" data-s="${SCN(r.total)}">${lab(r.total)}</span>${r.wind?` <span class="pill windsc" data-s="${SCN(r.wind.score)}" title="Wind and waves score for ${esc(p.name)}: ${esc(r.wind.txt)}. Scored on its own; not part of the fishing score.">Wind &amp; waves ${r.wind.score}</span>`:""}
     <span class="conf ${confClass(r.coverage)}${(scoreAge(r,q)||0)>180?" stale":""}" title="How many of the readings this score uses are available, and how old they are"><span class="dot"></span>${confLabel(r.coverage)}${scoreAge(r,q)!=null?` · ${ageTxt(scoreAge(r,q))}`:""}</span>
     <span class="moon" title="Moon">${mi.txt}</span>${r.tuned?` <span class="tuned" title="Weights adjusted from your catch log. Turn off under My catches.">Tuned to your catches</span>`:""}${r.comm?` <span class="tuned" title="Weights adjusted a little from ${r.comm.caught+r.comm.slow} anonymous trips${r.comm.area!=="all"?" in "+esc(areaName(r.comm.area)):""}. See Community reports under My catches.">Community-tuned</span>`:""}
     <p class="verdict">${verdictTxt(r)}</p>`}</div></div>`;
 // Best 3-hour daylight window in the next 36 hours, from the forecast
 let bestToday="";
 if(!r.gate&&FC&&FC.spots&&FC.spots[sel]){
  const best=BW,now=Date.now();
  if(best){
   const dk=ts=>new Date(ts).toDateString(),today=dk(now),tmw=dk(now+864e5);
   const when=dk(best.from)===today?"today":dk(best.from)===tmw?"tomorrow":new Date(best.from).toLocaleDateString([],{weekday:"long"});
   const rough=best.rough?` <span class="note">Higher scores ${winTxt(best.rough,false).replace(/, .*$/,"")} (${best.rough.v}), but ${LV_TXT[best.rough.lv].toLowerCase()} for your boat.</span>`:"";
   bestToday=`<div class="bestwin">${best.steady?`Good all ${when==="today"||when==="tomorrow"?when:"day"}`:`Best window ${when}`}: <b>${winTxt(best,false)}</b> (score about ${best.v})${rough}</div>`;
  }
 }
  const cell=(l,v,u="")=>`<div><span class="note">${l}</span><b>${v==null?"—":v+u}</b></div>`;
 const wdirTxt=c.wdir!=null?`${windCompass(c.wdir)} (${c.wdir}°)`:null;
 const clarTxt=c.clar==null?null:(c.clar+(q.clarity_method==="satellite"?" (sat)":(q.estimated||[]).includes("clar")?" (est.)":""));
 const wcolorHtml=c.wcolor?`<span class="wswatch" style="background:${chlColor(c.chl)}"></span>${c.wcolor}${c.chl!=null?` · ${c.chl} mg/m³`:""}`:null;
 // ---- 1. Safety first: alerts, storms, go / no-go and nearby storms, right under the score
 if(spot.alerts&&spot.alerts.length)h+=`<div class="warn bad"><b>Active weather alerts:</b> ${spot.alerts.map(a=>esc(a.event)+(a.ends?` (until ${new Date(a.ends).toLocaleString([],{weekday:"short",hour:"numeric"})})`:"")).join("; ")}. Check the NWS marine forecast before you go.</div>`;
 if(DATA.tropical&&DATA.tropical.rank>=3)h+=`<div class="warn bad"><b>Tropical:</b> ${esc(DATA.tropical.text)} Long-period swells, higher tides and rough seas can arrive days ahead of a storm.</div>`;
 const gng=boatNow(spot,c)?null:goNoGo(spot,c);           // the header's boat label already says this when the forecast is there
 if(gng)h+=`<div style="margin:10px 0"><span class="gono ${gng.lvl}">${gng.txt}</span></div>`;
 h+=`<div id="radarnear" role="status"></div>`;
 if(!r.gate&&r.coverage<0.7)h+=`<div class="warn bad"><b>Low confidence.</b> Score uses only ${r.used} of ${r.all} factors. Missing: ${r.missing.join(", ")}.</div>`;
 // ---- 2. When to go, and what's driving the score
 h+=bestToday;
 h+=`<section class="hourly" id="hourly" hidden></section>`;
 const offshore=spot.zone==="offshore";
 if(offshore)h+=`<section class="ww" id="windwaves" aria-labelledby="wwt"></section>`;
 if(!r.gate)h+=driversHTML(r);
 // ---- 3. The readings that matter most for this kind of water; everything else one tap away
 const lakeAvg=/^lake average/.test(spot.depth_src||""),chan=spot.depth_src==="channel",areaD=/^area /.test(spot.depth_src||"");
 const dOnly=/ only$/.test(spot.depth_range||""),dRange=spot.depth_range?String(spot.depth_range).replace(/ only$/,"").replace("-","–"):null,dNote=spot.depth_note?esc(spot.depth_note):"";
 const depthTxt=spot.depth_ft>0?(areaD?`${dOnly?`${dRange} ft`:`about ${spot.depth_ft} ft typical${dRange?` (${dRange} ft)`:""}`} <span class="note">(${/NOAA/.test(spot.depth_src)?"NOAA depth model, sampled around the spot":/local/.test(spot.depth_src)?"local anglers":"published sources"}${dNote?"; "+dNote:""})</span>`:chan?`about ${spot.depth_ft} ft in the channel <span class="note">(maintained depth; much shallower outside it)</span>`:lakeAvg?`about ${spot.depth_ft} ft average <span class="note">(${/LDWF/.test(spot.depth_src)?"LDWF survey":"published"}; deeper in channels and holes)</span>`
  :`${spot.depth_ft.toLocaleString()} ft <span class="note">(${spot.depth_src==="published"?"published":"model"})</span>`):null;
 const ln=spot.launch,launchTxt=ln?`${esc(ln.name)} <span class="note">${ln.mi} mi${ln.note?" · "+esc(ln.note):""} · <a href="https://www.google.com/maps/dir/?api=1&destination=${(+ln.lat).toFixed(5)},${(+ln.lon).toFixed(5)}" target="_blank" rel="noopener">Directions</a></span>`:null;
 const fullGrid=`<div class="grid">${launchTxt?cell("Nearest launch",launchTxt):""}${depthTxt?cell(chan?"Channel depth":lakeAvg||areaD?"Typical depth":"Depth here",depthTxt):""}${cell("Water temp",c.temp==null?null:c.temp+"°F"+((q.estimated||[]).includes("temp")?" (est.)":""))}${cell("Wind",windShown(spot,c))}${cell("Wind dir",wdirTxt)}${cell("Pressure",c.pres)}
  ${(q.not_applicable||[]).includes("tide")?"":cell("Tide",c.tide)}${(q.not_applicable||[]).includes("sal")?"":cell("Salinity",c.sal," ppt")}
  ${(q.not_applicable||[]).includes("clar")?"":cell("Clarity",clarTxt)}
  ${c.vis!==undefined?cell("Visibility",visText(c,q)):cell("Water color",wcolorHtml)}${c.sbreak!=null?cell("Temp break",c.sbreak+" °F/mi")+cell("Satellite SST",c.ssat,"°F"):""}${cell("Clouds",c.cloud,"%")}
  ${cell("Water temp 24h",c.dtemp==null?null:T(c.dtemp,"°F"))}${cell("Rain 48h",c.rain," in")}${cell("Air temp 24h",c.front==null?null:T(c.front,"°F"))}
  ${(q.not_applicable||[]).includes("level")?"":cell("Water level",c.level)}${(q.not_applicable||[]).includes("trange")?"":cell("Tide swing",c.trange," ft")}${c.wl_anom!=null?cell("Water vs tide table",wlTxt(c.wl_anom)==="even"?"right on it":wlTxt(c.wl_anom)):""}${c.riv?cell("River",c.riv.pct+"% of flood"):""}${c.wave!=null?cell("Waves",c.wave," ft")+cell("Current",c.cur," kt"):""}${c.tcur!=null?cell("Tidal current",`${c.tcur} kt ${(c.tdir||"").toLowerCase()}`):""}${c.oxy?cell("Bottom oxygen",c.oxy==="Low"?"Low (dead zone)":"OK"):""}${cell("Light",c.light)}${cell("Moon",moonLabel(moonPhase()))}${c.depth!=null?cell("Your depth",c.depth," ft"):""}</div>`;
 const nap=k=>(q.not_applicable||[]).includes(k);
 const depthKey=spot.depth_ft==null?null:["Depth",areaD?`${dRange||spot.depth_ft} ft <span class="note">typical</span>`:chan?`${spot.depth_ft} ft <span class="note">channel</span>`:lakeAvg?`${spot.depth_ft} ft <span class="note">avg</span>`
  :`${spot.depth_ft.toLocaleString()} ft${spot.user?` <span class="note">at your pin</span>`:""}`,""];
 const key=spot.zone==="offshore"
  ?[["Water temp",c.temp,"°F"],depthKey,["Wind",windShown(spot,c,true),""],["Waves",c.wave==null?null:c.wave<1?"under 1 ft":c.wave+" ft",""],["Current",c.cur," kt"],
    ["Temp break",c.sbreak!=null?c.sbreak+" °F/mi":null,""],[c.vis!==undefined?"Visibility":"Water color",c.vis!==undefined?visText(c,q):wcolorHtml,""]]
  :[["Water temp",c.temp==null?null:c.temp+"°F"+((q.estimated||[]).includes("temp")?` <span class="note">est.</span>`:""),""],["Wind",windShown(spot,c,true),""],depthKey,nap("tide")?null:["Tide",c.tide!=null?c.tide+(c.trange!=null&&!nap("trange")?` <span class="note">${c.trange} ft swing</span>`:""):null,""],
    nap("clar")?null:["Clarity",c.vis!==undefined&&c.vis!=null?visText(c,q):clarTxt,""],nap("sal")?null:["Salinity",c.sal," ppt"],["Pressure",c.pres,""]];
 h+=`<h3 class="dh">Right now</h3><div class="grid key">${key.filter(Boolean).filter(x=>x[1]!=null).slice(0,6).map(x=>cell(x[0],x[1],x[2])).join("")}</div>`;
 h+=sec("cond","All conditions",fullGrid,false);
 // ---- 4. One tip up front, the rest folded
 const tips=tipsFor(spot,c);
 if(p.tip&&!r.gate)tips.push(`${p.name}: ${p.tip}`);
 if(tips.length){h+=`<div class="tip1"><span class="tip-ic" aria-hidden="true">💡</span><span>${esc(tips[0])}</span></div>`;
  if(tips.length>1)h+=sec("tips",`More tips (${tips.length-1})`,`<ul class="tips">${tips.slice(1).map(x=>`<li>${esc(x)}</li>`).join("")}</ul>`,false)}
 // ---- 5. Tides: the next change up front, chart, table and currents folded
 const tt=tideTimes(spot);
 if(tt.length){const tf=t=>new Date(t).toLocaleString([],{weekday:"short",hour:"numeric",minute:"2-digit"});
  const nx=tt.find(x=>Date.parse(x.t)>Date.now())||tt[0];
  h+=`<div class="tidenext"><span class="note">Next tide</span> <b>${nx.type==="H"?"High":"Low"} ${tf(nx.t)}</b> <span class="note">${nx.v} ft</span></div>`;
  h+=sec("tides","Tides and current",tideChart(spot)+`<div class="solunar">`+tt.map(x=>`<span><b>${x.type==="H"?"High":"Low"}</b> ${tf(x.t)} · ${x.v} ft</span>`).join("")+`</div>`+currentPanel(spot),false)}
 else h+=sec("current","Tidal current",currentPanel(spot).replace(/^<h3[^>]*>[\s\S]*?<\/h3>/,""),false);
 // ---- 6. Deeper detail, folded; what was left open is remembered
 if(!offshore)h+=sec("wind",`Wind and waves <span class="note" id="wwsum"></span>`,`<section class="ww ww-fold" id="windwaves" aria-labelledby="wwt"></section>`,false);
 h+=sec("marine","NWS marine forecast",marinePanel(spot),false);
 h+=sec("trends","Recent trends",trendsPanel(spot).replace(/^<h3[^>]*>[\s\S]*?<\/h3>/,""),false);
 const sol=solunarTimes(spot);
 if(sol&&sol.length){
  h+=sec("solunar","Solunar periods, next 24 hours",`<div class="solunar">`+sol.map(w=>`<span${w.active?` style="outline:2px solid var(--ac)"`:""}><b>${w.label}</b> ${w.fromTxt}–${w.toTxt}${w.active?" · now":""}</span>`).join("")+`</div>
  <div class="note">Worked out from the moon's position over this spot. Use them with the tide and the score, not on their own.</div>`,false);
 }
 h+=sec("river","River and diversions",(riverPanel(spot)+divPanel(spot)).replace(/<h3[^>]*>[\s\S]*?<\/h3>/g,""),false);
 {let ab="";const _h=h;h="";
 if(spot.user){const bq=(spot.quality||{}).borrowed||{};
  h+=`<div class="spotnote">Your spot, saved on this device. Water readings (temperature, salinity, tide, clarity) come from ${esc(bq.from)}, ${bq.mi} mi away; wind, clouds and pressure are for your pin. <button type="button" class="t" data-rmspot="${esc(spot.id)}" style="font-size:12px;padding:3px 10px;min-height:0">Remove</button></div>`}
 if(spot.zone==="offshore"&&!r.gate){const bs=(q.sources||{}).temp_f,isB=bs&&bs.source.startsWith("ndbc");
  h+=`<div class="warn">${isB?`Current readings are from NOAA buoy <b>${bs.source.slice(5)}</b>, ${bs.distance_mi} miles from this spot, so conditions may differ here. Current speed and the 7-day outlook are from a forecast model, with sea temperature adjusted to match the buoy.`:`No buoy is close enough to this spot, so sea temperature, waves and current come from a forecast model.`} Use the NWS marine forecast to decide whether to go.</div>`}
  if(spot.note)h+=`<div class="spotnote">${esc(spot.note)}</div>`;
  if(p.note)h+=`<div class="warn">${p.note}</div>`;
  ab=h;h=_h;h+=sec("about","About this spot",ab,false)}
 {const R=regFor(sp,spot);h+=sec("rules",`Limits and rules${R?` <span class="note">${esc(closedNow(p)?"closed now":regSize(R)+" · "+R.bag)}</span>`:""}`,rulesPanel(sp,spot)+(r.gate||!OWNER?"":alertHelp(sp,spot,r.total)),false)}
 if(!r.gate){
  const grade=v=>v>=.7?"Good":v>.4?"So-so":"Poor";
  const frow=x=>{const pc=Math.round(x.v*100),s1=(q.sources||{})[SRC[x.k]];
   const src=x.k==="clar"&&c.vis!=null&&q.vis_method?`<span class="src-k" aria-hidden="true">◌</span> estimated from ${esc(q.vis_method.replace(/^estimated from /,""))}`:s1?srcPlain(s1):"";
   return`<div class="f"><div class="row"><span><b>${esc(facName(x.l))}</b>: ${esc(x.txt)}</span><span style="color:${col(pc)};font-weight:700">${grade(x.v)}</span></div>
   <div class="bar"><i style="width:${Math.max(4,pc)}%;background:${col(pc)}"></i></div><div class="note">${x.sep?"Part of the wind and waves score, not the fishing score":weightWord(x.w)}${src?" · "+src:""}</div></div>`};
  const by=[...r.rows].sort((a,b)=>b.w-a.w),grp=(t,a)=>a.length?`<h4 class="why-g">${t}</h4>`+a.map(frow).join(""):"";
  h+=sec("why","Why this score",`<p class="note" style="margin:0 0 6px">Every reading this score uses, the biggest factors first. ● measured · ◷ tide tables · ◆ forecast or model · ◌ estimated. <button type="button" class="linkbtn" data-howto>How scores work</button></p>`+
   grp("Working for you",by.filter(x=>x.v>=.7))+grp("So-so",by.filter(x=>x.v>.4&&x.v<.7))+grp("Working against you",by.filter(x=>x.v<=.4))+
   (r.wind?`<h4 class="why-g">Scored separately: wind &amp; waves ${r.wind.score}</h4>`+r.wind.parts.map(x=>frow({...x,sep:1})).join(""):"")+
   (r.missing.length&&r.coverage>=0.7?`<div class="note" style="margin-top:8px">Not included (no data): ${esc(r.missing.join(", "))}.</div>`:""),false);
 }
 if(!r.gate)h+=`<div class="share-row"><button type="button" class="t on" id="quickLogBtn">Log a catch here</button><button type="button" class="t" data-alerts="${esc(spot.id)}" data-al-sp0="${esc(sp)}">Alert me</button>${ACCT.user&&ACCT.profile&&!ACCT.noTrips?`<button type="button" class="t" data-plantrip="${esc(spot.id)}">Plan a trip</button>`:""}<button type="button" class="t" id="shareBtn">Share this score</button><span class="note" id="shareMsg" role="status" style="align-self:center"></span></div>`;
 $("detail").innerHTML=h;
 $("detail").querySelectorAll("details.dsec").forEach(d=>d.ontoggle=()=>{const st=secState();st[d.dataset.sec]=d.open;try{localStorage.setItem("oc-secs",JSON.stringify(st))}catch(e){}});
 {const wd=$("detail").querySelector('details.dsec[data-sec="wind"]');if(wd)wd.addEventListener("toggle",()=>{if(wd.open)seaState()})}
 const ql=$("quickLogBtn");if(ql)ql.onclick=()=>quickLog(sp,spot.id);
 const sh=$("shareBtn");if(sh)sh.onclick=()=>shareScore(p.name,spot.name,r.total,lab(r.total));
 const rm=document.querySelector("[data-rmspot]");if(rm)rm.onclick=()=>removeMySpot(rm.dataset.rmspot);
 const cr=$("copyrule");if(cr)cr.onclick=async()=>{try{await navigator.clipboard.writeText($("ruletxt").textContent);$("copymsg").textContent="Copied."}catch(e){$("copymsg").textContent="Select the rule above and copy it."}};
 renderBestBets();
 const wsp=$("wspots");if(wsp)wsp.textContent=DATA.spots.filter(s=>!s.user).length;
 renderSaved(favs);renderAlerts();
 mapUpdate(list);outlook();hourStrip();seaState();renderHealth();compareSpots();seasonCal();radarNear(spot);
}

// ---- Personal tuning: learn from the catch log which factors matched good days ----
// Each log saved on the day you fish keeps the 0-1 sub-score of every factor. A factor that
// scored higher on days you caught fish than on slow days gets more weight (up to 1.5x);
// one that scored higher on slow days gets less (down to 0.5x). Stays on this device.
// Each fish is tuned from its own trips, so bass trips never change how redfish are scored. A fish
// without enough trips of its own borrows from trips for similar fish (saltwater inshore, freshwater or
// offshore), never from the other groups.
let TUNE={fish:{},group:{},n:{}},TUNE_ON=false;
const TUNE_MIN_GOOD=5,TUNE_MIN_SLOW=3;
function tuneFrom(logs){
 const good=logs.filter(L=>L.result==="caught"),slow=logs.filter(L=>L.result!=="caught");
 if(good.length<TUNE_MIN_GOOD||slow.length<TUNE_MIN_SLOW)return null;
 const out={},keys=new Set(logs.flatMap(L=>Object.keys(L.factors)));
 const mean=(arr,k)=>{const v=arr.map(L=>L.factors[k]).filter(x=>typeof x==="number");return v.length?{m:v.reduce((a,b)=>a+b,0)/v.length,n:v.length}:null};
 for(const k of keys){const g=mean(good,k),b=mean(slow,k);
  if(!g||!b||g.n<3||b.n<2)continue;
  const mult=Math.max(.5,Math.min(1.5,1+2*(g.m-b.m)));
  if(Math.abs(mult-1)>=.05)out[k]=Math.round(mult*100)/100}
 return out}                                       // {} = enough trips, but good and slow days look alike
function computeTune(){
 const logs=getLogs().filter(L=>L.factors&&SP[L.sp]),by=f=>{const m={};for(const L of logs)(m[f(L)]=m[f(L)]||[]).push(L);return m};
 TUNE={fish:{},group:{},n:{}};
 for(const[k,a]of Object.entries(by(L=>L.sp))){TUNE.n[k]=[a.filter(L=>L.result==="caught").length,a.filter(L=>L.result!=="caught").length];const t=tuneFrom(a);if(t)TUNE.fish[k]=t}
 for(const[g,a]of Object.entries(by(L=>spGroup(L.sp)))){TUNE.n["@"+g]=[a.filter(L=>L.result==="caught").length,a.filter(L=>L.result!=="caught").length];const t=tuneFrom(a);if(t)TUNE.group[g]=t}
 let on=true;try{on=localStorage.getItem("la-fish-tune")!=="off"}catch(e){}
 TUNE_ON=on&&[...Object.values(TUNE.fish),...Object.values(TUNE.group)].some(t=>Object.keys(t).length);
}
// The multipliers that apply to one fish: its own, or its group's while it has too few trips
function tuneFor(k,any=false){if((!TUNE_ON&&!any)||!SP[k])return null;
 const f=TUNE.fish[k];if(f)return Object.keys(f).length?{t:f,scope:"fish"}:null;
 const g=TUNE.group[spGroup(k)];return g&&Object.keys(g).length?{t:g,scope:"group"}:null}
const FLAB=k=>{for(const p of Object.values(SP))for(const F of p.factors)if(F.k===k)return F.l;return k};
function renderTune(){
 const el=$("tuneBox");if(!el)return;
 const k=SP[($("logSp")||{}).value]?$("logSp").value:sp,P=SP[k],g=spGroup(k),gl=((SP_GROUPS.find(x=>x[0]===g)||[])[1]||"").toLowerCase();
 const [fg,fs]=TUNE.n[k]||[0,0],[gg,gs]=TUNE.n["@"+g]||[0,0],T=tuneFor(k,true);
 let pref=true;try{pref=localStorage.getItem("la-fish-tune")!=="off"}catch(e){}
 if(!T){
  const own=TUNE.fish[k];
  el.innerHTML=`<b>Personal tuning: ${esc(P.name)}</b><div class="note">${own||TUNE.group[g]?`So far your good and slow ${own?esc(P.name):gl} trips look alike to every reading, so the scores are unchanged.`
   :`Log trips on the day you fish and ${esc(P.name)} scores will adjust to what matched your good days. It needs ${Math.max(0,TUNE_MIN_GOOD-fg)} more “caught” and ${Math.max(0,TUNE_MIN_SLOW-fs)} more slow or empty ${esc(P.name)} trips (or that many ${gl} trips between them).`}</div>`;return}
 const ch=Object.entries(T.t).sort((a,b)=>Math.abs(b[1]-1)-Math.abs(a[1]-1)).slice(0,6);
 el.innerHTML=`<label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="tuneOn" ${pref?"checked":""}> <b>Use my tuning in scores</b></label>
  <div class="note">${T.scope==="fish"?`${esc(P.name)} scores, from your ${fg} good and ${fs} slow ${esc(P.name)} trips:`:`${esc(P.name)} scores, from your ${gg} good and ${gs} slow ${gl} trips (until ${esc(P.name)} has ${TUNE_MIN_GOOD} good and ${TUNE_MIN_SLOW} slow trips of its own):`}</div>
  <ul class="tips">${ch.map(([f,m])=>`<li>${esc(FLAB(f))} counts ${m>1?"more":"less"} (${m>1?"+":""}${Math.round((m-1)*100)}%)</li>`).join("")}</ul>`;
 $("tuneOn").onchange=e=>{try{localStorage.setItem("la-fish-tune",e.target.checked?"on":"off")}catch(_){}computeTune();render();renderTune()};
}
// ---- Community tuning: the same idea, learned from everyone's anonymous catch reports ----
// community.json is rebuilt every hour by scripts/community.js. A fish gets multipliers (never past
// 0.7-1.3) only once it has enough good and slow trips; one of the seven big areas gets its own once it
// has enough of them too, and otherwise the fish's all-areas tuning is used.
let COMM=null,COMM_PLAIN=false,COMM_ON=true;      // COMM_PLAIN: working out the plain model (saved with a catch)
try{COMM_ON=localStorage.getItem("oc-commtune")!=="off"}catch(e){}
function setCommunity(j){COMM=j&&typeof j==="object"&&j.species&&typeof j.species==="object"?j:null}
const AREA_OF=new WeakMap();
function areaOfC(s){let a=AREA_OF.get(s);if(a===undefined){a=s.lat==null&&s.zone!=="offshore"?null:areaOf(s);AREA_OF.set(s,a)}return a}
const hasTune=x=>!!(x&&x.tune&&typeof x.tune==="object"&&Object.keys(x.tune).length);
function commCell(spId,area){if(!COMM||COMM_PLAIN||!COMM_ON)return null;const s=COMM.species[spId];if(!s)return null;
 if(area&&hasTune(s[area]))return{...s[area],area};return hasTune(s.all)?{...s.all,area:"all"}:null}
const areaName=k=>(AREAS.find(a=>a.k===k)||{}).n||"";
// ---- My alerts: "tell me when..." rules. Saved on the device and synced with the account. For now they
// are checked whenever OceanCast is open and shown in the My alerts card; the iPhone app will deliver the
// same rules as push notifications (quiet hours are stored already for that). ----
const AL_KEY="oc-alerts",AL_MAX=20,WEEKEND=[5,6,0];
function cleanAlert(a){if(!a||typeof a!=="object")return null;
 const where=a.where==="mine"||/^[A-Za-z0-9_-]{1,40}$/.test(a.where)||/^area:[a-z]{1,20}$/.test(a.where)&&AREAS.some(x=>"area:"+x.k===a.where)?a.where:null;if(!where)return null;
 const id=/^[a-z0-9]{1,20}$/.test(String(a.id))?String(a.id):null;if(!id)return null;
 if(a.type==="warn")return{id,type:"warn",where};
 if(a.type==="score"&&SP[a.sp])return{id,type:"score",sp:a.sp,where,min:[55,75,90].includes(+a.min)?+a.min:75,days:a.days==="weekend"?"weekend":"any",quiet:a.quiet!==false};
 return null}
function getAlerts(){try{const a=JSON.parse(localStorage.getItem(AL_KEY)||"[]");return Array.isArray(a)?a.map(cleanAlert).filter(Boolean).slice(0,AL_MAX):[]}catch(e){return[]}}
function saveAlerts(a){try{localStorage.setItem(AL_KEY,JSON.stringify(a.slice(0,AL_MAX)))}catch(e){}}
function alertSpots(rule){if(!DATA)return[];const favs=getFavs();
 if(rule.where.startsWith("area:")){const k=rule.where.slice(5);return DATA.spots.filter(s=>!s.user&&inArea(s,k))}
 return rule.where==="mine"?DATA.spots.filter(s=>s.user||favs.includes(s.id)):DATA.spots.filter(s=>s.id===rule.where)}
const whereTxt=rule=>rule.where.startsWith("area:")?"near "+((AREAS.find(a=>"area:"+a.k===rule.where)||{}).n||"your area"):rule.where==="mine"?"my spots":((DATA&&DATA.spots.find(s=>s.id===rule.where))||{}).name||"a spot that's no longer saved";
const alertTxt=rule=>rule.type==="warn"?`Weather warnings for ${whereTxt(rule)}`:`${SP[rule.sp].name} ${rule.where.startsWith("area:")?"":"at "}${whereTxt(rule)} reaches ${rule.min}+${rule.days==="weekend"?" (Fri to Sun)":""}`;
// What each rule matches right now, or in the next 48 hours of forecast
let AL_CACHE={k:"",hits:[]};
function alertHits(){
 const rules=getAlerts();if(!DATA||!rules.length)return[];
 const k=[DATA.generated,FC?(FC.generated||1):0,JSON.stringify(rules),getFavs().join(),getMy().length,boat(),userDepth(),TUNE_ON,COMM_ON,Math.floor(Date.now()/9e5)].join("|");
 if(AL_CACHE.k===k)return AL_CACHE.hits;
 const hits=[],now=Date.now(),dayOk=(rule,ts)=>rule.days!=="weekend"||WEEKEND.includes(new Date(ts).getDay());
 const fmt=ts=>new Date(ts).toLocaleTimeString([],{hour:"numeric"}),wd=ts=>new Date(ts).toDateString()===new Date(now).toDateString()?"today":new Date(ts).toLocaleDateString([],{weekday:"short"});
 for(const rule of rules)for(const spot of alertSpots(rule)){
  if(rule.type==="warn"){if(spot.alerts&&spot.alerts.length)hits.push({rule,spot,kind:"warn",sp:sp,ts:now,txt:`${spot.alerts.map(a=>a.event).join(", ")} at ${spot.name}`});continue}
  const r=score(rule.sp,spot);
  if(!r.gate&&r.total>=rule.min&&dayOk(rule,now)){hits.push({rule,spot,kind:"now",sp:rule.sp,v:r.total,ts:now,txt:`${SP[rule.sp].name} at ${spot.name} is ${r.total} right now`});continue}
  const f=FC&&FC.spots&&FC.spots[spot.id];if(!f||!f.temp)continue;
  // Weekend alerts look ahead through the coming Sunday; others two days. Only daylight windows that are
  // safe for the person's boat count.
  const sun=new Date(now);sun.setHours(23,59,0,0);sun.setDate(sun.getDate()+((7-sun.getDay())%7));
  const hs=fcHours(spot,rule.sp,f,now,rule.days==="weekend"?Math.max(sun.getTime(),now+48*36e5):now+48*36e5);
  for(let i=0;i+2<hs.length;i++){const w=hs.slice(i,i+3);if(w.some(x=>x.v==null||x.lv!=null&&x.lv<2)||w[2].ts-w[0].ts!==72e5||!dayOk(rule,w[0].ts))continue;
   const avg=Math.round((w[0].v+w[1].v+w[2].v)/3);
   if(avg>=rule.min){hits.push({rule,spot,kind:"soon",sp:rule.sp,v:avg,ts:w[0].ts,txt:`${SP[rule.sp].name} at ${spot.name}: about ${avg}, ${wd(w[0].ts)} ${fmt(w[0].ts)}–${fmt(w[0].ts+108e5)}`});break}}
 }
 hits.sort((a,b)=>({warn:0,now:1,soon:2}[a.kind]-{warn:0,now:1,soon:2}[b.kind])||(b.v||0)-(a.v||0));
 // An area alert shows its single best match, not one line per spot in the area
 const seen=new Set(),out=hits.filter(h=>{if(!h.rule.where.startsWith("area:"))return true;if(seen.has(h.rule.id))return false;seen.add(h.rule.id);return true});
 AL_CACHE={k,hits:out};return out}
function renderAlerts(){
 const el=$("alertcard");if(!el)return;const rules=getAlerts();
 if(!rules.length){el.hidden=false;el.classList.remove("has");el.onclick=null;
  el.classList.add("slim");
  el.innerHTML=`<div class="slim-row"><span><b>Alerts:</b> none yet</span><button type="button" class="linkbtn" data-alerts title="Get told when a spot you care about turns on">Create your first alert</button></div>`;return}
 el.classList.remove("slim");
 const hits=alertHits();el.hidden=false;el.classList.toggle("has",hits.length>0);
 const pa=pushAvail();
 el.innerHTML=`<div class="al-h"><h3>My alerts${hits.length?` <span class="al-n">${hits.length}</span>`:""}${pa==="on"?` <span class="al-bell" role="img" aria-label="Phone notifications on" title="Phone notifications on">🔔</span>`:""}</h3><button type="button" class="t" data-alerts>Manage</button></div>`+
  (hits.length?hits.slice(0,6).map(h=>`<button type="button" class="al-row al-${h.kind}" data-al-sp="${esc(h.sp)}" data-al-spot="${esc(h.spot.id)}"><span class="al-ic" aria-hidden="true">${h.kind==="warn"?"⚠️":h.kind==="now"?"🎣":"🕒"}</span><span>${esc(h.txt)}</span></button>`).join("")+(hits.length>6?`<div class="note">and ${hits.length-6} more</div>`:"")
   :`<p class="note" style="margin:0">Watching ${rules.length} alert${rules.length>1?"s":""}. Nothing matches right now or in the days each alert looks at.</p>`)+
  (pa==="off"?`<button type="button" class="linkbtn al-pushoffer" data-alerts>🔔 Get these as phone notifications</button>`:"");
 el.onclick=e=>{const r=e.target.closest("[data-al-spot]");if(r){if(SP[r.dataset.alSp])sp=r.dataset.alSp;sel=r.dataset.alSpot;showPanel("fish");pick()}};
}
function openAlerts(pre){ocEvent("open:alerts");
 const d=$("alertdlg"),draw=()=>{const rules=getAlerts(),P=pre||{},mine=alertSpots({where:"mine"}).length;
  $("alertbody").innerHTML=`${pushHTML()}${rules.length?rules.map(r=>`<div class="al-rule"><span>${esc(alertTxt(r))}</span><button type="button" class="t" data-al-del="${esc(r.id)}">Remove</button></div>`).join(""):`<p class="note">No alerts yet. Create your first one below.</p>`}
   <h4>New alert</h4>
   <div class="seg" id="altype"><button type="button" data-v="score" class="on" aria-pressed="true">Fishing score</button><button type="button" data-v="warn" aria-pressed="false">Weather warnings</button></div>
   <form id="alform">
    <label class="al-score">Fish<select id="alsp">${SP_GROUPS.map(([g,l])=>`<optgroup label="${l}">${Object.keys(SP).filter(k=>spGroup(k)===g).map(k=>`<option value="${k}"${k===(P.sp||sp)?" selected":""}>${esc(SP[k].name)}</option>`).join("")}</optgroup>`).join("")}</select></label>
    <label>Where<select id="alwhere"><option value="mine"${P.where?"":" selected"}>My spots (starred and my own pins)${mine?"":" · none saved yet"}</option>${DATA.spots.map(x=>`<option value="${esc(x.id)}"${x.id===P.where?" selected":""}>${esc(x.name)}</option>`).join("")}</select></label>
    <div class="al-score"><span class="mf-l">When the score reaches</span><div class="seg" id="almin"><button type="button" data-v="55">55+ Good</button><button type="button" data-v="75" class="on">75+ Excellent</button><button type="button" data-v="90">90+</button></div></div>
    <div class="al-score"><span class="mf-l">Days</span><div class="seg" id="aldays"><button type="button" data-v="any" class="on">Any day</button><button type="button" data-v="weekend">Fri to Sun</button></div></div>
    <button class="t primary" type="submit">Add alert</button><div class="msg" id="almsg"></div>
   </form>
   <p class="note">Alerts also appear in "My alerts" at the top of Today whenever OceanCast is open, covering now and the next two days (daylight hours, when your boat can go out).${ACCT.user?"":" Sign in to keep your alerts on every device."}</p>`;
  const seg=id=>{const g=$(id);g.onclick=e=>{const b=e.target.closest("button");if(!b)return;g.querySelectorAll("button").forEach(x=>{x.classList.toggle("on",x===b);x.setAttribute("aria-pressed",x===b)});
   if(id==="altype")$("alertbody").querySelectorAll(".al-score").forEach(x=>x.hidden=b.dataset.v==="warn")};return()=>g.querySelector(".on").dataset.v};
  const type=seg("altype"),min=seg("almin"),days=seg("aldays");
  $("alertbody").querySelectorAll("[data-al-del]").forEach(b=>b.onclick=()=>{saveAlerts(getAlerts().filter(r=>r.id!==b.dataset.alDel));draw();renderAlerts()});
  $("alertbody").querySelectorAll("[data-push]").forEach(b=>b.onclick=async()=>{const on=b.dataset.push==="on",m=$("pushmsg");b.disabled=true;if(m){m.className="msg";m.textContent=on?"Turning on…":"Turning off…"}
   try{if(on)await pushEnable();else await pushDisable();draw();renderAlerts()}
   catch(e){b.disabled=false;const m2=$("pushmsg");if(m2){m2.className="msg err";m2.textContent=pushErr(e)}}});
  $("alform").onsubmit=e=>{e.preventDefault();const a=getAlerts(),m=$("almsg");
   if(a.length>=AL_MAX){m.className="msg err";m.textContent=`You can have up to ${AL_MAX} alerts. Remove one first.`;return}
   const rule=cleanAlert({id:Date.now().toString(36),type:type(),sp:$("alsp").value,where:$("alwhere").value,min:+min(),days:days()});
   if(!rule)return;
   if(a.some(x=>alertTxt(x)===alertTxt(rule))){m.className="msg err";m.textContent="You already have that alert.";return}
   a.push(rule);saveAlerts(a);pre=null;draw();renderAlerts();
   const m2=$("almsg");if(m2)m2.textContent=rule.where==="mine"&&!alertSpots(rule).length?"Added. Star a spot or save a pin so this alert has spots to watch.":"Added."}};
 draw();$("alertclose").onclick=()=>d.close();d.onclick=e=>{if(e.target===d)d.close()};if(d.showModal)d.showModal();else d.setAttribute("open","")}
document.addEventListener("click",e=>{
 if(e.target.closest("[data-findmap]")){if(document.body.classList.contains("nomap"))setMapHidden(false);
  if(isPhoneLayout())setMapFull(true);else{const m=$("mapcard");if(m&&m.scrollIntoView)m.scrollIntoView({behavior:"smooth",block:"start"})}return}
 if(e.target.closest("[data-firstcatch]")){logFormOpen(true);const fm=$("logForm");if(fm){if(fm.closest("details"))fm.closest("details").open=true;fm.scrollIntoView({behavior:"smooth",block:"start"});const x=$("logSp");if(x)setTimeout(()=>x.focus({preventScroll:true}),350)}return}
 if(e.target.closest("[data-addfriend]")){const x=$("frin");if(x){x.scrollIntoView({behavior:"smooth",block:"center"});setTimeout(()=>x.focus({preventScroll:true}),300)}return}
});
document.addEventListener("click",e=>{const b=e.target.closest("[data-alerts]");if(b){e.preventDefault();openAlerts(b.dataset.alerts?{sp:b.dataset.alSp0,where:b.dataset.alerts}:null)}});
// ---- Phone notifications (web push): the same alerts, delivered while OceanCast is closed ----
// Turning them on asks the browser for a push address, then saves it with a copy of this device's alert rules
// and the settings that change their answers (starred spots, boat, depth, tuning) through oc_push_save(), with
// the site's public key and never the person's sign-in. Every hour scripts/push.js checks each copy with this
// page's own alertHits() and sends what's new. A random key that stays on this device is the only way to change
// or delete the copy. Off unless config.js has pushKey and a Supabase project.
const PUSH_KEY="oc-push";
function pushWatches(k){return["oc-alerts","la-fish-favs","boat","la-fish-depth","la-fish-tune","oc-commtune","la-fish-catches-v1","oc-myfish"].includes(k)}
function pushCfg(){const c=acctCfg(),k=String(((window.OC_CONFIG||{}).pushKey)||"").trim();return c&&/^[A-Za-z0-9_-]{87}$/.test(k)?{...c,pushKey:k}:null}
function pushState(){try{const s=JSON.parse(localStorage.getItem(PUSH_KEY)||"null");return s&&/^[0-9a-f-]{36}$/.test(s.id)&&/^[A-Za-z0-9_-]{43}$/.test(s.key)?s:null}catch(e){return null}}
function setPushState(s){try{if(s)localStorage.setItem(PUSH_KEY,JSON.stringify(s));else localStorage.removeItem(PUSH_KEY)}catch(e){}}
const isIOS=()=>/iP(hone|ad|od)/.test(navigator.userAgent)||(navigator.platform==="MacIntel"&&navigator.maxTouchPoints>1);
const isStandalone=()=>!!(navigator.standalone||matchMedia("(display-mode: standalone)").matches);
// "on", "off", "ios" (add to the Home Screen first), "app" (the iPhone app: not yet), "blocked", "none" (this browser can't), "" (not set up)
function pushAvail(){
 if(!pushCfg())return"";if(IS_APP)return"app";if(isIOS()&&!isStandalone())return"ios";
 if(!window.isSecureContext||!("serviceWorker"in navigator)||!("PushManager"in window)||!("Notification"in window))return"none";
 if(Notification.permission==="denied")return"blocked";
 return pushState()&&Notification.permission==="granted"?"on":"off"}
const b64uBytes=s=>Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/")+"=".repeat((4-s.length%4)%4)),c=>c.charCodeAt(0));
const bytesB64u=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
const rndB64u=n=>bytesB64u(crypto.getRandomValues(new Uint8Array(n)));
function rndUUID(){const b=crypto.getRandomValues(new Uint8Array(16));b[6]=b[6]&15|64;b[8]=b[8]&63|128;const h=[...b].map(x=>x.toString(16).padStart(2,"0")).join("");
 return`${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`}
async function pushRpc(fn,body){const c=pushCfg();if(!c)throw new Error("notifications aren't set up");
 const r=await fetch(new URL(c.supabaseUrl).origin+"/rest/v1/rpc/"+fn,{method:"POST",headers:{apikey:c.supabaseKey,"Content-Type":"application/json"},body:JSON.stringify(body),credentials:"omit",cache:"no-store",referrerPolicy:"no-referrer"});
 if(!r.ok){let m="";try{m=String((await r.json()).message||"")}catch(e){}throw new Error(m&&m.length<160?m:"the server answered "+r.status)}}
// What the hourly job needs to answer this device's alerts the way this page does. Tuning is only sent for fish
// that have an alert (it changes nothing else).
function pushWatch(){
 const ids=new Set((DATA?DATA.spots:[]).filter(s=>!s.user).map(s=>s.id)),rules=getAlerts(),d=userDepth();   // the site's spots only, never your own pins
 const w={v:1,rules,favs:getFavs().filter(x=>typeof x==="string"&&ids.has(x)).slice(0,200),boat:boat(),fish:setupFish()};
 if(d!=null)w.depth=d;if(!COMM_ON)w.comm=false;
 if(TUNE_ON){const f={},g={};for(const k of new Set(rules.filter(r=>r.type==="score").map(r=>r.sp))){if(TUNE.fish[k])f[k]=TUNE.fish[k];const G=spGroup(k);if(TUNE.group[G])g[G]=TUNE.group[G]}
  if(Object.keys(f).length||Object.keys(g).length)w.tune={fish:f,group:g}}
 return w}
// The service worker receives the notifications; it's missing in a few cases (private windows in some browsers)
const swReady=()=>Promise.race([navigator.serviceWorker.ready,new Promise((_,no)=>setTimeout(()=>no(new Error("this browser isn't running OceanCast's offline helper; reload the page, or use a normal window")),10000))]);
// The browser's push subscription for this site, made again if it's missing or was made with an old key
async function pushSubscription(){
 const pm=(await swReady()).pushManager,want=b64uBytes(pushCfg().pushKey);let sub=await pm.getSubscription();
 const k=sub&&sub.options&&sub.options.applicationServerKey;
 if(sub&&k&&bytesB64u(k)!==bytesB64u(want)){try{await sub.unsubscribe()}catch(e){}sub=null}
 return sub||pm.subscribe({userVisibleOnly:true,applicationServerKey:want})}
async function pushSave(sub,st){const watch=pushWatch();
 await pushRpc("oc_push_save",{p_device:st.id,p_key:st.key,p_endpoint:sub.endpoint,p_p256dh:bytesB64u(sub.getKey("p256dh")),p_auth:bytesB64u(sub.getKey("auth")),p_watch:watch});
 setPushState({...st,sig:JSON.stringify([sub.endpoint,watch]),at:Date.now()})}
let PUSH_T=null,PUSH_JUST=false;
async function pushEnable(){
 // Asking first, before anything else is awaited, keeps the browser's "allow notifications?" tied to the tap
 const perm=Notification.permission==="granted"?"granted":await Notification.requestPermission();
 if(perm!=="granted")throw new Error(perm==="denied"?"blocked":"declined");
 const st=pushState()||{id:crypto.randomUUID?crypto.randomUUID():rndUUID(),key:rndB64u(32)};
 await pushSave(await pushSubscription(),st);PUSH_JUST=true;ocEvent("notifications:on")}
async function pushDisable(){const st=pushState();setPushState(null);PUSH_JUST=false;
 try{const sub=await(await swReady()).pushManager.getSubscription();if(sub)await sub.unsubscribe()}catch(e){}
 // if this can't reach the server, the push service now refuses the address and the hourly job removes it
 if(st)try{await pushRpc("oc_push_delete",{p_device:st.id,p_key:st.key})}catch(e){}}
// Keeps the saved copy up to date: after alerts, starred spots or settings change, and when the app opens
async function pushSync(){
 const st=pushState();if(!st||!DATA||!pushCfg()||IS_APP||!("serviceWorker"in navigator)||!("PushManager"in window)||!("Notification"in window))return;
 if(Notification.permission!=="granted"){await pushDisable();if(typeof renderAlerts==="function")renderAlerts();return}   // turned off in the browser's settings
 const sub=await pushSubscription(),sig=JSON.stringify([sub.endpoint,pushWatch()]);
 if(sig===st.sig&&Date.now()-(st.at||0)<7*864e5)return;
 await pushSave(sub,st)}
function pushDirty(){if(!pushState())return;clearTimeout(PUSH_T);PUSH_T=setTimeout(()=>{pushSync().catch(()=>{})},2500)}
// Bell icons (ringing when on); the invitation and the "on" box use the vivid ocean blues in the CSS
const BELL=ring=>`<span class="al-push-ic" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>${ring?'<path d="M2.5 8.5c0-2.2.8-4.2 2.2-5.7"/><path d="M21.5 8.5c0-2.2-.8-4.2-2.2-5.7"/>':""}</svg></span>`;
function pushHTML(){const a=pushAvail();if(!a)return"";
 const box=(cls,title,txt,btn)=>`<div class="al-push ${cls}">${BELL(cls==="on")}<div><b>${title}</b><span class="note">${txt}</span></div>${btn||""}</div><div class="msg" id="pushmsg" role="status"></div>`;
 // Said before anyone relies on it: an hourly check is no substitute for a weather radio
 const safe=`<p class="note al-push-safe">Notifications can arrive an hour or more late. On the water, keep a VHF or NOAA weather radio on for warnings.</p>`;
 if(a==="on")return box("on","Notifications are on for this device",(PUSH_JUST?"You'll get a short “Notifications are on” message within the hour, so you know it works. ":"")+"Alerts are checked every hour, even with OceanCast closed. Quiet from 9 PM to 6 AM, except hurricane and storm surge warnings."+(getMy().length?" Notifications cover the site's spots; matches at your own pins show in the app.":"")+(ACCT.user?" Changes made on another device reach this one the next time you open OceanCast here.":""),`<button type="button" class="t" data-push="off">Turn off</button>`)+safe;
 if(a==="off")return box("go","Get these on your phone","A notification when an alert matches, even with OceanCast closed. Checked every hour.",`<button type="button" class="t on" data-push="on">Turn on</button>`)+safe;
 if(a==="ios")return box("go","Notifications on iPhone","Put OceanCast on your Home Screen first: tap Share, then “Add to Home Screen”, and open it from there. Needs iOS 16.4 or later.");
 if(a==="app")return box("info","Notifications","Notifications in the iPhone app are coming. For now, alerts show here whenever the app is open.");
 if(a==="blocked")return box("info","Notifications are blocked","Notifications for this site are switched off in your browser or phone settings. Allow them there, then come back here.");
 return box("info","Notifications",isIOS()?"Update your iPhone to iOS 16.4 or later to get notifications.":"This browser can't show notifications. Chrome, Edge, Firefox and Safari can.")}
// ---- Site stats (owner only): the anonymous visit counts from count.js, read through oc_site_stats() ----
const ST_REF={direct:"Typed the address or a bookmark",google:"Google",bing:"Bing",duckduckgo:"DuckDuckGo",yahoo:"Yahoo",facebook:"Facebook",
 instagram:"Instagram",x:"X (Twitter)",reddit:"Reddit",youtube:"YouTube",tiktok:"TikTok"};
const ST_EV={"tab:map":"Opened the map","tab:log":"Opened My catches","tab:friends":"Opened Friends","open:alerts":"Opened My alerts",
 "notifications:on":"Turned on phone notifications","catch:logged":"Logged a catch","setup:done":"Finished setup","setup:skipped":"Skipped setup"};
function statsName(n){
 const spotN=id=>((DATA&&DATA.spots.find(x=>x.id===id))||{}).name||id,fishN=k=>SP[k]?SP[k].name:k;
 if(n.startsWith("page:")){const p=n.slice(5),m=/^(spots|fish)\/(.+)$/.exec(p);
  if(p==="index")return"Home page";if(p==="map")return"The app";
  if(m)return m[2]==="index"?"Spot and fish directory":`Search page: ${m[1]==="spots"?spotN(m[2]):fishN(m[2])}`;
  return p[0].toUpperCase()+p.slice(1)+" page"}
 if(n.startsWith("spot:"))return spotN(n.slice(5));
 if(n.startsWith("fish:"))return fishN(n.slice(5));
 if(n.startsWith("area:"))return"Chose area: "+(((AREAS.find(a=>a.k===n.slice(5))||{}).n)||n.slice(5));
 if(n.startsWith("other:"))return n.slice(6);
 return ST_REF[n]||ST_EV[n]||n}
async function openStats(){
 const d=$("statsdlg"),b=$("statsbody");if(!d)return;
 $("statsclose").onclick=()=>d.close();d.onclick=e=>{if(e.target===d)d.close()};if(!d.open){if(d.showModal)d.showModal();else d.setAttribute("open","")}
 if(!ACCT.sb||!ACCT.user){b.innerHTML=`<p>Sign in with the site owner's account to see visit counts.</p>`;return}
 b.innerHTML=`<p class="note">Loading…</p>`;
 const {data,error}=await ACCT.sb.rpc("oc_site_stats",{days:30});
 if(error){const m=error.message||"";b.innerHTML=`<p class="msg err">${esc(/owner/i.test(m)?"This account isn't listed as the site owner. See README, “Visit counts”.":/could not find|PGRST202/i.test(m+(error.code||""))?"Visit counts aren't set up yet: run the newest supabase/setup.sql.":"Couldn't load the counts: "+m)}</p>`;return}
 b.innerHTML=statsHTML(data||{});
 const t=$("stnocount");if(t)t.onchange=()=>{if(window.ocCount)ocCount.setOff(t.checked)};
}
function statsHTML(D){
 const rows=(D.rows||[]).map(r=>({day:String(r[0]),kind:r[1],name:String(r[2]),n:+r[3]||0})),today=String(D.today||"");
 const shift=(d,k)=>{const t=new Date(d+"T12:00:00Z");t.setUTCDate(t.getUTCDate()+k);return t.toISOString().slice(0,10)};
 const mon=(()=>{const t=new Date(today+"T12:00:00Z");t.setUTCDate(t.getUTCDate()-((t.getUTCDay()+6)%7));return t.toISOString().slice(0,10)})();
 const m0=today.slice(0,7)+"-01",lm0=(()=>{const t=new Date(m0+"T12:00:00Z");t.setUTCMonth(t.getUTCMonth()-1);return t.toISOString().slice(0,10)})();
 const sum=f=>rows.reduce((a,r)=>a+(f(r)?r.n:0),0),vis=(k,a,z)=>sum(r=>r.kind==="visitor"&&r.name===k&&r.day>=a&&r.day<=z);
 const days=[...Array(30)].map((_,i)=>shift(today,i-29));
 const ser=days.map(d=>({d,v:vis("day",d,d),visits:vis("visit",d,d),views:sum(r=>r.kind==="view"&&r.day===d)}));
 const nice=d=>new Date(d+"T12:00:00Z").toLocaleDateString([],{month:"short",day:"numeric",timeZone:"UTC"});
 const tile=(l,v,sub)=>`<div class="st-tile"><span class="note">${l}</span><b>${v}</b><span class="note">${sub}</span></div>`;
 // Daily visitors, last 30 days: one series, accent bars rounded at the top only, 2px gaps, hover for the numbers
 const W=300,H=96,gap=2,bw=(W-gap*29)/30,max=Math.max(1,...ser.map(x=>x.v));
 const bar=(x,i)=>{const h=x.v?Math.max(2,x.v/max*(H-14)):0,X=i*(bw+gap),Y=H-h,r=Math.min(3,bw/2,h);
  return`<g class="st-bar"><title>${nice(x.d)}: ${x.v} visitor${x.v===1?"":"s"}, ${x.visits} visit${x.visits===1?"":"s"}, ${x.views} page view${x.views===1?"":"s"}</title>
   <rect x="${X.toFixed(1)}" y="0" width="${(bw+gap).toFixed(1)}" height="${H}" fill="transparent"/>${h?`<path d="M${X.toFixed(1)},${H}V${(Y+r).toFixed(1)}a${r},${r} 0 0 1 ${r},-${r}h${(bw-2*r).toFixed(1)}a${r},${r} 0 0 1 ${r},${r}V${H}Z"/>`:""}</g>`};
 const chart=`<svg class="st-chart" viewBox="0 0 ${W} ${H+14}" role="img" aria-label="Visitors per day over the last 30 days, ${ser.reduce((a,x)=>a+x.v,0)} in all, at most ${max} in a day">
  <line x1="0" x2="${W}" y1="${H+.5}" y2="${H+.5}" class="st-base"/>${ser.map(bar).join("")}
  <text x="0" y="${H+12}" class="st-ax">${nice(days[0])}</text><text x="${W}" y="${H+12}" class="st-ax" text-anchor="end">Today</text>
  <text x="0" y="8" class="st-ax">Most: ${max} a day</text></svg>`;
 const table=`<details class="st-tab"><summary>Show as a table</summary><table><tr><th>Day</th><th>Visitors</th><th>Visits</th><th>Page views</th></tr>
  ${ser.slice().reverse().map(x=>`<tr><td>${nice(x.d)}</td><td>${x.v}</td><td>${x.visits}</td><td>${x.views}</td></tr>`).join("")}</table></details>`;
 const top=(f,k=8)=>{const t={};for(const r of rows)if(r.day>=days[0]&&f(r))t[r.name]=(t[r.name]||0)+r.n;return Object.entries(t).sort((a,b)=>b[1]-a[1]).slice(0,k)};
 const list=(title,items,unit)=>`<div class="st-list"><h4>${title}</h4>${items.length?`<ol>${items.map(([n,v])=>`<li><span>${esc(statsName(n))}</span><b>${v}</b></li>`).join("")}</ol>`:`<p class="note">Nothing yet.</p>`}${unit?`<p class="note">${unit}</p>`:""}</div>`;
 const off=!!(window.ocCount&&ocCount.isOff()),first=rows.reduce((a,r)=>r.day<a?r.day:a,today);
 return`<div class="st-tiles">${tile("Visitors today",vis("day",today,today),`${vis("visit",today,today)} visits · ${sum(r=>r.kind==="view"&&r.day===today)} page views`)}
   ${tile("This week",vis("week",mon,today),`Last week ${vis("week",shift(mon,-7),shift(mon,-1))}`)}${tile("This month",vis("month",m0,today),`Last month ${vis("month",lm0,shift(m0,-1))}`)}</div>
  ${first>lm0?`<p class="note">Counting began ${nice(first)}, so earlier days, weeks and months show fewer than were really there.</p>`:""}
  <h4>Visitors per day, last 30 days</h4>${chart}${table}
  <div class="st-lists">${list("Most viewed pages",top(r=>r.kind==="view"),"Page views, last 30 days")}
   ${list("Spots opened in the app",top(r=>r.kind==="event"&&r.name.startsWith("spot:")),"Visits that opened each spot")}
   ${list("Fish picked",top(r=>r.kind==="event"&&r.name.startsWith("fish:")),"Visits that picked each fish")}
   ${list("In the app",top(r=>r.kind==="event"&&!/^(spot|fish):/.test(r.name),10),"Visits that did each")}
   ${list("Where visitors came from",top(r=>r.kind==="ref"),"New visits, last 30 days")}</div>
  <p class="note">Anonymous daily totals: no cookies, no addresses, no ids. A visitor is a device, counted once a day, week and month; a visit is one browser session. Browsers set to “do not track” aren't counted.</p>
  <label class="st-off"><input type="checkbox" id="stnocount"${off?" checked":""}> Don't count my own visits on this device</label>`}
const pushErr=e=>e&&e.message==="blocked"?"Notifications are blocked for this site. Allow them in your browser or phone settings, then try again.":e&&e.message==="declined"?"Notifications weren't allowed, so alerts will show in the app only.":"Couldn't turn on notifications ("+((e&&e.message)||"unknown problem")+"). Try again in a moment.";
// ---- Catch photos: kept on this device only (IndexedDB), shrunk to 1280 px. Re-drawing the picture
// onto a canvas and saving a new JPEG drops the camera's hidden metadata, including GPS location.
const PHOTO_DB="oc-photos";
function photoDB(){return new Promise((res,rej)=>{if(!window.indexedDB)return rej(new Error("no storage"));
 const r=indexedDB.open(PHOTO_DB,1);r.onupgradeneeded=()=>r.result.createObjectStore("p");r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)})}
async function shrinkPhoto(file){
 const url=URL.createObjectURL(file);
 try{const img=await new Promise((res,rej)=>{const i=new Image();i.onload=()=>res(i);i.onerror=()=>rej(new Error("not an image"));i.src=url});
  const k=Math.min(1,1280/Math.max(img.naturalWidth,img.naturalHeight)),cv=document.createElement("canvas");
  cv.width=Math.round(img.naturalWidth*k);cv.height=Math.round(img.naturalHeight*k);cv.getContext("2d").drawImage(img,0,0,cv.width,cv.height);
  return await new Promise((res,rej)=>cv.toBlob(b=>b?res(b):rej(new Error("encode failed")),"image/jpeg",.82))}
 finally{URL.revokeObjectURL(url)}}
async function savePhoto(id,file){const blob=await shrinkPhoto(file),db=await photoDB();
 await new Promise((res,rej)=>{const t=db.transaction("p","readwrite");t.objectStore("p").put(blob,String(id));t.oncomplete=res;t.onerror=()=>rej(t.error)})}
async function getPhoto(id){const db=await photoDB();return new Promise((res,rej)=>{const r=db.transaction("p").objectStore("p").get(String(id));r.onsuccess=()=>res(r.result||null);r.onerror=()=>rej(r.error)})}
async function delPhoto(id){try{const db=await photoDB();db.transaction("p","readwrite").objectStore("p").delete(String(id))}catch(e){}}
const PHOTO_URLS={};
async function showLogPhotos(root){for(const el of root.querySelectorAll("[data-photo]")){const id=el.dataset.photo;
 try{if(!PHOTO_URLS[id]){const b=await getPhoto(id);if(!b){el.remove();continue}PHOTO_URLS[id]=URL.createObjectURL(b)}
  el.innerHTML=`<img alt="Catch photo" src="${PHOTO_URLS[id]}">`}catch(e){el.remove()}}}
// What today's model says about a logged trip (only for catches saved with their full conditions)
function rescore(L){if(!L.cond||!isFish(L.sp))return null;const was=TUNE_ON;TUNE_ON=false;COMM_PLAIN=true;
 try{const r=scoreC(L.sp,L.cond,{not_applicable:L.na||[],estimated:L.est||[]},Date.parse(L.savedAt)||Date.now());return r.gate?null:r.total}catch(e){return null}finally{TUNE_ON=was;COMM_PLAIN=false}}
// Open the catch form already filled in for this fish and spot
function quickLog(spId,spotId){setMapFull(false);showPanel("log");logFormOpen(true);
 setTimeout(()=>{const a=$("logSp"),b=$("logSpot");if(SP[spId])a.value=spId;if(DATA.spots.some(x=>x.id===spotId))b.value=spotId;$("logDate").value=localDate();sharePreview();renderCommunity();
  $("logForm").scrollIntoView({behavior:"smooth",block:"start"});const c=$("logForm").querySelector(".resbtns .on");if(c)c.focus({preventScroll:true})},60)}
const LOG_KEY="la-fish-catches-v1";
// The log can arrive from another device or a backup file, so each entry is cleaned when read
function cleanLog(L,i){if(!L||typeof L!=="object")return null;
 const num=v=>v==null||v===""||!isFinite(+v)?null:+v,pos=v=>{const n=num(v);return n==null||n<0?null:n},txt=(v,n)=>v==null?v:String(v).slice(0,n),S=L.snap&&typeof L.snap==="object"?L.snap:null;
 return{...L,id:/^[\w.-]{1,40}$/.test(String(L.id))?L.id:"x"+i,sp:txt(L.sp,40),spot:txt(L.spot,40),date:/^\d{4}-\d\d-\d\d$/.test(L.date)?L.date:"",
  depth:num(L.depth),scoreAtLog:num(L.scoreAtLog),result:["caught","slow","none"].includes(L.result)?L.result:"none",
  snap:S?{...S,temp:num(S.temp),wind:num(S.wind),tide:txt(S.tide,30),pres:txt(S.pres,30),clar:txt(S.clar,30)}:L.snap,
  lenIn:pos(L.lenIn),lbs:pos(L.lbs),kept:pos(L.kept),released:pos(L.released),bait:txt(L.bait,60),amount:txt(L.amount,80),notes:txt(L.notes,240),
  photo:!!L.photo,cond:L.cond&&typeof L.cond==="object"?deepClean(JSON.parse(JSON.stringify(L.cond))):null,shared:AREAS.some(a=>a.k===L.shared)?L.shared:null,
  na:Array.isArray(L.na)?L.na.filter(x=>typeof x==="string").slice(0,30):null,est:Array.isArray(L.est)?L.est.filter(x=>typeof x==="string").slice(0,30):null}}
function getLogs(){try{const a=JSON.parse(localStorage.getItem(LOG_KEY)||"[]");return Array.isArray(a)?a.map(cleanLog).filter(Boolean):[]}catch(e){return[]}}
function keepStorage(){try{if(navigator.storage&&navigator.storage.persist)navigator.storage.persist().then(p=>{KEEP_OK=p}).catch(()=>{})}catch(e){}}
let KEEP_OK=false;
const storageAtRisk=()=>!KEEP_OK&&/iP(hone|ad|od)/.test(navigator.userAgent)&&!(navigator.standalone||matchMedia("(display-mode: standalone)").matches);
function backupNote(){const el=$("privbackup");if(!el)return;let t=null;try{t=localStorage.getItem("oc-lastbackup")}catch(e){}
 el.textContent=`Last backup: ${t?new Date(+t).toLocaleDateString([],{month:"short",day:"numeric",year:"numeric"}):"never"}. Clearing browser data for this site will erase the log, so download a backup now and then. Nothing is uploaded, except anonymous reports you choose to share.`}
function saveLogs(arr){try{localStorage.setItem(LOG_KEY,JSON.stringify(arr))}catch(e){}}
// ---- Anonymous community reports (opt-in, one tick box in the catch form) ----
// A report is only: the fish, one of the seven big areas, the result, the plain model's score rounded
// down to 5, and how each reading graded (0-1, rounded to 0.1 here before it leaves the phone). It goes
// straight to the oc_report_catch() database function with the site's public key and never with the
// person's sign-in. Depth and light grades are left out (they hint at depth and time of day).
// Reports wait in a queue on this device until there's signal; the queue is never synced to the account.
const RQ_KEY="oc-report-queue",RQ_DAYS=3,SHARE_KEY="oc-share-anon",PRIVATE_F=["depth","light"];
const shareOn=()=>!!acctCfg();
function shareArea(spot,isToday,factors){if(!spot||!isToday||!factors)return null;const a=areaOfC(spot);return AREAS.some(x=>x.k===a)?a:null}
function reportOf(R){const f={};for(const[k,v]of Object.entries(R.factors||{}))if(/^[a-z]{2,10}$/.test(k)&&!PRIVATE_F.includes(k)&&typeof v==="number"&&isFinite(v))f[k]=Math.round(Math.max(0,Math.min(1,v))*10)/10;
 return{sp:R.sp,region:R.region,result:R.result,score:R.score==null?null:Math.floor(R.score/5)*5,factors:f}}
function getQueue(){try{const a=JSON.parse(localStorage.getItem(RQ_KEY)||"[]");return Array.isArray(a)?a.filter(x=>x&&x.t>Date.now()-RQ_DAYS*864e5&&x.r&&x.r.sp):[]}catch(e){return[]}}
function setQueue(a){try{if(a.length)localStorage.setItem(RQ_KEY,JSON.stringify(a.slice(-30)));else localStorage.removeItem(RQ_KEY)}catch(e){}}
function queueReport(R){const r=reportOf(R);if(!Object.keys(r.factors).length)return;const q=getQueue();q.push({q:Date.now().toString(36)+Math.random().toString(36).slice(2,6),t:Date.now(),r});setQueue(q)}
async function sendReport(r){const c=acctCfg();let origin="";try{origin=new URL(c.supabaseUrl).origin}catch(e){return"drop"}
 try{const res=await fetch(origin+"/rest/v1/rpc/oc_report_catch",{method:"POST",headers:{apikey:c.supabaseKey,"Content-Type":"application/json"},
   body:JSON.stringify(r),credentials:"omit",cache:"no-store",referrerPolicy:"no-referrer"});
  return res.ok?"sent":res.status===400?"drop":"keep"}catch(e){return"keep"}}       // 400: refused (bad or over the daily limit), don't retry
let FLUSHING=null;
function flushReports(){
 if(FLUSHING)return FLUSHING.then(()=>flushReports());
 FLUSHING=(async()=>{let sent=0;
  if(!shareOn()||navigator.onLine===false)return{sent,left:getQueue().length};
  for(let q=getQueue();q.length;q=getQueue()){const it=q[0],res=await sendReport(it.r);if(res==="keep")break;
   setQueue(getQueue().filter(x=>x.q!==it.q));if(res==="sent")sent++}
  return{sent,left:getQueue().length}})().finally(()=>{FLUSHING=null});
 return FLUSHING}
// What the tick box would send for the form as it is now, or why it can't
function shareState(){
 const spot=DATA&&DATA.spots.find(s=>s.id===$("logSpot").value),spv=$("logSp").value;
 if(!spot||!SP[spv])return{why:"Choose a fish and a spot."};
 if($("logDate").value!==localDate())return{why:"Only trips logged on the day you fish can be shared, because that's when the readings are known."};
 const was=TUNE_ON;TUNE_ON=false;COMM_PLAIN=true;let r;try{r=score(spv,spot)}finally{TUNE_ON=was;COMM_PLAIN=false}
 if(r.gate)return{why:`This one can't be shared: ${r.gate}.`};
 const area=areaOfC(spot),A=AREAS.find(a=>a.k===area);if(!A)return{why:"This spot isn't in one of the seven areas, so it can't be shared."};
 return{ok:true,A,sp:SP[spv]}}
function sharePreview(){
 const box=$("anonShare");if(!box)return;box.hidden=!shareOn()||!DATA;if(box.hidden)return;
 const cb=$("logShare"),st=shareState(),el=$("logShareWhat");
 let pref=false;try{pref=localStorage.getItem(SHARE_KEY)==="1"}catch(e){}
 if(!cb.dataset.init){cb.checked=pref;cb.dataset.init="1"}
 cb.disabled=!st.ok;box.classList.toggle("off",!st.ok);
 const res={caught:"Caught",slow:"Slow / few",none:"Nothing"}[$("logResult").value]||"";
 el.innerHTML=st.ok?`Sends only: <b>${esc(st.sp.name)}</b> · <b>${esc(res)}</b> · somewhere in <b>${esc(st.A.n)}</b>${st.A.sub?` (${esc(st.A.sub)})`:""} · how today's readings graded.
  Never your spot, pins, depth, time, sizes, counts, bait, notes, photos or name. <button type="button" class="aboutlink" data-commpriv>How your spots stay private</button>`:esc(st.why)}
const ANON_PRIV=()=>`<ul>
 <li><b>Big areas only.</b> A report names one of seven areas, like Terrebonne &amp; Lafourche (Houma, Cocodrie, Fourchon and Leeville all count as one). Never a spot, a pin, coordinates or depth.</li>
 <li><b>Not tied to you.</b> It's sent without your username or account, even when you're signed in.</li>
 <li><b>Nothing to point at.</b> No time of day, sizes, counts, bait, notes or photos. Readings are rounded on your phone before they're sent, so a report can't be matched to one spot's exact numbers.</li>
 <li><b>No feed and no map.</b> Everyone else only ever sees totals of 5 or more trips, here and in the scores. Only the site's operator can see single reports, and they hold nothing more than the above.</li>
 <li><b>For good.</b> Because nothing links a report to you, it can't be taken back later. Your own log entry stays yours, and you can delete it any time.</li>
</ul>`;
// The Community reports card in My catches: how many trips, what they changed for this fish, how the scores did
function renderCommunity(){
 const el=$("commBox");if(!el)return;el.hidden=!shareOn();if(el.hidden)return;
 const C=COMM,k=SP[$("logSp").value]?$("logSp").value:sp,P=SP[k],cur=DATA&&DATA.spots.find(s=>s.id===$("logSpot").value),area=cur?areaOfC(cur):null;
 const priv=`<details class="commpriv"><summary>How your spots stay private</summary>${ANON_PRIV()}</details>`;
 if(!C||!C.total){el.innerHTML=`<b>Community reports</b><div class="note">Tick “Also share anonymously” when you log a trip and it helps tune the scores for everyone. It only says which big area you fished, so it can't lead anyone to your spot or to you.</div>${priv}`;return}
 const s=(C.species||{})[k]||{},all=s.all||{caught:0,slow:0},m=C.min||{caught:20,slow:10};
 const was=COMM_ON;COMM_ON=true;const cell=commCell(k,area);COMM_ON=was;
 const inArea=area&&(C.regions||{})[area];
 let fish;
 if(cell){const ch=Object.entries(cell.tune).sort((a,b)=>Math.abs(b[1]-1)-Math.abs(a[1]-1)).slice(0,5);
  fish=`<div style="margin-top:8px">${esc(P.name)} scores${cell.area!=="all"?` in ${esc(areaName(cell.area))}`:""} are tuned from ${cell.caught} good and ${cell.slow} slow trips:</div>
   <ul class="tips">${ch.map(([f,v])=>`<li>${esc(FLAB(f))} counts ${v>1?"more":"less"} (${v>1?"+":""}${Math.round((v-1)*100)}%)</li>`).join("")}</ul>`}
 else{const nc=Math.max(0,m.caught-(all.caught||0)),ns=Math.max(0,m.slow-(all.slow||0));
  fish=!nc&&!ns?`<div class="note" style="margin-top:8px">So far good and slow ${esc(P.name)} trips look alike to every reading, so its scores are unchanged.</div>`
  :`<div class="note" style="margin-top:8px">${esc(P.name)} needs ${nc?`${nc} more “caught”`:""}${nc&&ns?" and ":""}${ns?`${ns} more slow or empty`:""} ${nc+ns===1?"trip":"trips"} before the community can tune its score${all.caught||all.slow?"":" (counts under 5 aren't shown)"}.</div>`}
 const B=C.bands||{},rows=[["ex","75+ (Excellent)"],["gd","55–74 (Good)"],["fr","35–54 (Fair)"],["po","Under 35 (Poor)"]].filter(([b])=>B[b])
  .map(([b,l])=>`<tr><td>${l}</td><td>${B[b][0]}</td><td><b>${Math.round(100*B[b][1]/B[b][0])}%</b></td></tr>`).join("");
 el.innerHTML=`<b>Community reports</b>
  <div class="note">${C.total} anonymous ${C.total===1?"trip":"trips"} shared so far${inArea?`, ${inArea} in ${esc(areaName(area))}`:""}. Each one helps tune the scores for everyone.</div>${fish}
  ${rows&&C.total>=20?`<table class="cmp"><tr><th>Score that day</th><th>Trips</th><th>Caught fish</th></tr>${rows}</table>`:""}
  ${cell||Object.values(C.species||{}).some(x=>Object.values(x).some(hasTune))?`<label style="display:flex;gap:8px;align-items:center;margin-top:10px"><input type="checkbox" id="commOn" ${COMM_ON?"checked":""}> Use community tuning in scores</label>`:""}${priv}`;
 const t=$("commOn");if(t)t.onchange=()=>{COMM_ON=t.checked;try{localStorage.setItem("oc-commtune",t.checked?"on":"off")}catch(e){}render();renderCommunity()};
}
document.addEventListener("click",e=>{if(e.target.closest("[data-commpriv]")){const d=document.querySelector("#commBox .commpriv");if(d){d.open=true;d.scrollIntoView({behavior:"smooth",block:"center"})}}});
let LOGF={sp:"",spot:""};
const niceDate=d=>{const m=/^(\d{4})-(\d\d)-(\d\d)$/.exec(d||"");if(!m)return d||"";const t=new Date(+m[1],+m[2]-1,+m[3]);
 return t.toLocaleDateString([],{weekday:"short",month:"short",day:"numeric",...(t.getFullYear()!==new Date().getFullYear()?{year:"numeric"}:{})})};
// The bait box suggests what you used last time for this fish
function baitHint(){const b=$("logBait"),k=$("logSp")&&$("logSp").value;if(!b)return;
 const last=getLogs().slice().reverse().find(L=>L.sp===k&&L.bait);b.placeholder=last?`Last time: ${last.bait}`:"e.g. live shrimp under a popping cork"}
// The catch form opens on demand ("+ Log a catch"), so your history comes first
function logFormOpen(open){const w=$("logwrap"),b=$("lognew");if(!w)return;w.hidden=!open;if(b){b.hidden=open;b.setAttribute("aria-expanded",open)}
 if(open){const m=$("logMsg");if(m)m.textContent=""}}
function renderLog(){
 if(!DATA)return;
 computeTune();renderTune();
 const spSel=$("logSp"),spotSel=$("logSpot");
 if(spSel&&!spSel.options.length){
  for(const [k,v] of Object.entries(SP)){const o=document.createElement("option");o.value=k;o.textContent=v.name+(v.zone==="offshore"?" (offshore)":"");spSel.appendChild(o)}
 }
 if(spotSel){
  const cur=spotSel.value;
  spotSel.innerHTML="";
  for(const s of DATA.spots){const o=document.createElement("option");o.value=s.id;o.textContent=s.name;spotSel.appendChild(o)}
  if(cur)spotSel.value=cur;
 }
 const dateEl=$("logDate");if(dateEl&&!dateEl.value)dateEl.value=localDate();
 sharePreview();renderCommunity();
 const allLogs=getLogs(),logs=allLogs.map((L,i)=>[L,i]).sort((a,b)=>String(b[0].date).localeCompare(String(a[0].date))||b[1]-a[1]).map(x=>x[0]);   // newest trip first
 const list=$("logList"),spotNm=id=>DATA.spots.find(s=>s.id===id)?.name||id,spNm=k=>SP[k]?.name||k;
 // At a glance: trips, how many with fish, the biggest, and this month
 const sum=$("logSum");
 if(sum){const n=allLogs.length,c=allLogs.filter(L=>L.result==="caught").length,mon=localDate().slice(0,7),m=allLogs.filter(L=>String(L.date).startsWith(mon)).length;
  const big=allLogs.filter(L=>L.lenIn!=null).sort((x,y)=>y.lenIn-x.lenIn)[0];
  sum.hidden=!n;sum.innerHTML=n?`<div class="lg-stats"><div><b>${n}</b><span>trip${n===1?"":"s"}</span></div><div><b>${c}</b><span>with fish</span></div><div><b>${m}</b><span>this month</span></div></div>
   ${big?`<p class="note lg-best">Biggest: <b>${esc(spNm(big.sp))} ${esc(big.lenIn)} in</b> at ${esc(spotNm(big.spot))} · ${esc(niceDate(big.date))}</p>`:""}`:""}
 // Past baits to pick from (the most recent first)
 {const bl=$("baitlist");if(bl){const seen=[];for(const L of logs){const v=(L.bait||"").trim();if(v&&!seen.some(x=>x.toLowerCase()===v.toLowerCase()))seen.push(v)}
  bl.innerHTML=seen.slice(0,12).map(v=>`<option value="${esc(v)}">`).join("");baitHint()}}
 // Filter by fish or spot once there's enough to sift
 const filt=$("logFilter"),fishes=[...new Set(allLogs.map(L=>L.sp))],spots=[...new Set(allLogs.map(L=>L.spot))];
 if(!fishes.includes(LOGF.sp))LOGF.sp="";if(!spots.includes(LOGF.spot))LOGF.spot="";
 if(filt){filt.hidden=allLogs.length<4;
  filt.innerHTML=`<label>Fish<select id="lgfsp"><option value="">All fish</option>${fishes.map(k=>`<option value="${esc(k)}"${k===LOGF.sp?" selected":""}>${esc(spNm(k))}</option>`).join("")}</select></label>
   <label>Spot<select id="lgfspot"><option value="">All spots</option>${spots.map(k=>`<option value="${esc(k)}"${k===LOGF.spot?" selected":""}>${esc(spotNm(k))}</option>`).join("")}</select></label>`;
  filt.onchange=e=>{if(e.target.id==="lgfsp")LOGF.sp=e.target.value;if(e.target.id==="lgfspot")LOGF.spot=e.target.value;renderLog()}}
 const shown=logs.filter(L=>(!LOGF.sp||L.sp===LOGF.sp)&&(!LOGF.spot||L.spot===LOGF.spot));
 if(!logs.length){list.innerHTML=`<div class="empty-cta"><span class="note">No catches yet. Log each trip, even the slow ones, and this page learns which conditions work for you.</span><button type="button" class="t on" data-firstcatch>Log your first catch</button></div>`}
 else if(!shown.length){list.innerHTML=`<p class="note">No catches match. <button type="button" class="linkbtn" data-lgclear>Show all</button></p>`}
 else{
  list.innerHTML=shown.map(L=>{
   const res=L.result==="caught"?"Caught":L.result==="slow"?"Slow":"Nothing";
   const S=L.snap||{},cond=[S.temp!=null?`${S.temp}°F water`:"",S.tide?`${S.tide.toLowerCase()} tide`:"",S.wind!=null?`wind ${S.wind} mph`:"",S.pres?"pressure "+S.pres.toLowerCase():"",S.clar?S.clar.toLowerCase()+" water":""].filter(Boolean).join(" · ");
   const fish=[L.lenIn!=null?`biggest ${L.lenIn} in`:"",L.lbs!=null?`${L.lbs} lb`:"",L.kept!=null?`${L.kept} kept`:"",L.released!=null?`${L.released} released`:"",L.amount||""].filter(Boolean).join(" · ");
   const now=rescore(L),rs=now!=null&&L.scoreAtLog!=null&&now!==L.scoreAtLog?` <span class="note" title="What today's scoring says about this trip">(today's model: ${now})</span>`:"";
   return`<div class="log-item">${L.photo?`<span class="log-photo" data-photo="${esc(L.id)}"></span>`:""}<div class="log-txt">
    <div class="lg-top"><b>${esc(spNm(L.sp))}</b><span class="note">${esc(niceDate(L.date))}</span>
     <details class="lg-menu"><summary aria-label="More for this catch">•••</summary><div class="lg-pop"><button type="button" class="t" data-logagain="${esc(L.id)}">Log again here</button><button type="button" class="t" data-del="${esc(L.id)}">Delete</button></div></details></div>
    <div class="note">${esc(spotNm(L.spot))}${L.depth!=null?` · ${esc(L.depth)} ft`:""}</div>
    <div class="lg-res"><span class="res ${L.result}">${res}</span>${L.scoreAtLog!=null?`<span class="score" data-s="${SCN(L.scoreAtLog)}" title="The model's score that day">${L.scoreAtLog}</span>`:""}${rs}${L.shared?`<span class="shared" title="Sent without your name, spot or location">Shared anonymously</span>`:""}</div>
    ${cond?`<div class="note lg-cond">${esc(cond)}</div>`:""}
    ${fish?`<div class="note">${esc(fish)}</div>`:""}${L.bait?`<div class="note">Bait: ${esc(L.bait)}</div>`:""}${L.notes?`<div class="note lg-notes">${esc(L.notes.slice(0,240))}</div>`:""}</div></div>`;
  }).join("");
  showLogPhotos(list);
 }
 list.onclick=e=>{
  if(e.target.closest("[data-lgclear]")){LOGF.sp="";LOGF.spot="";renderLog();return}
  const ag=e.target.closest("[data-logagain]");if(ag){const L=getLogs().find(x=>String(x.id)===ag.dataset.logagain);if(L)quickLog(L.sp,L.spot);return}
  const b=e.target.closest("[data-del]");if(!b)return;
  if(!b.classList.contains("confirm")){b.classList.add("confirm");b.textContent="Delete this catch?";setTimeout(()=>{if(b.isConnected){b.classList.remove("confirm");b.textContent="Delete"}},4000);return}
  delPhoto(b.dataset.del);if(PHOTO_URLS[b.dataset.del]){URL.revokeObjectURL(PHOTO_URLS[b.dataset.del]);delete PHOTO_URLS[b.dataset.del]}
  saveLogs(getLogs().filter(L=>String(L.id)!==b.dataset.del));renderLog()};
 // Backup: automatic when signed in; otherwise a nudge once there's something worth keeping
 {let t=null;try{t=+localStorage.getItem("oc-lastbackup")||null}catch(e){}
  const bs=$("logBackupSum");if(bs)bs.textContent=ACCT.user?"(your log is saved to your account)":t?`(last ${new Date(t).toLocaleDateString([],{month:"short",day:"numeric"})})`:"(never)";
  const rm=$("logRemind"),old=!t||Date.now()-t>30*864e5,snooze=(()=>{try{return +localStorage.getItem("oc-backupnag")||0}catch(e){return 0}})();
  if(rm){const show=!ACCT.user&&allLogs.length>=5&&old&&Date.now()>snooze;rm.hidden=!show;
   if(show)rm.innerHTML=`<p><b>Your ${allLogs.length} catches are only on this ${/iP(hone|ad|od)|Android/.test(navigator.userAgent)?"phone":"device"}.</b> Sign in to keep them safe, or download a backup file.</p>
    <div class="log-actions">${acctCfg()?`<button type="button" class="t on" data-lgsignin>Sign in</button>`:""}<button type="button" class="t" data-lgbackup>Download backup</button><button type="button" class="t" data-lgsnooze>Not now</button></div>`;
   rm.onclick=e=>{if(e.target.closest("[data-lgsignin]"))openAcct();else if(e.target.closest("[data-lgbackup]")){$("logExport").click();renderLog()}
    else if(e.target.closest("[data-lgsnooze]")){try{localStorage.setItem("oc-backupnag",String(Date.now()+14*864e5))}catch(x){}renderLog()}}}}
 // Assessment: does the model score separate good days from bad ones?
 const all=getLogs().filter(L=>L.scoreAtLog!=null),avgOf=a=>a.length?Math.round(a.reduce((s,L)=>s+L.scoreAtLog,0)/a.length):null;
 const caught=all.filter(L=>L.result==="caught"),none=all.filter(L=>L.result!=="caught");
 renderPatterns();
 const assess=$("logAssess");
 if(!caught.length){
  assess.innerHTML=`<div class="note">After you log a few trips on the day you fish, this section compares the model's score on days you caught fish with days you didn't. Scores are saved only for entries dated today, because past conditions aren't available here.</div>`;
 }else{
  const avg=avgOf(caught),avgN=avgOf(none);
  const high=caught.filter(L=>L.scoreAtLog>=55).length,low=caught.filter(L=>L.scoreAtLog<35).length;
  let verdict="";
  if(avgN!=null&&caught.length>=3&&none.length>=3)verdict=avg-avgN>=8?" The model scored your good days clearly higher, so it's tracking well for you."
   :avg-avgN<=-3?" The model scored your slow days higher than your good ones, so treat its scores with caution for your spots.":" There isn't much difference yet between good and slow days.";
  assess.innerHTML=`<div>Model check on <b>${caught.length}</b> “caught” ${caught.length===1?"log":"logs"}${none.length?` and <b>${none.length}</b> slow or empty ${none.length===1?"trip":"trips"}`:""}</div>
   <div class="bigish" style="color:${col(avg)}">${avg}${avgN!=null?` <span class="note" style="font-size:14px;font-weight:400">vs ${avgN} on slow days</span>`:""}</div>
   <div class="note">Average model score on days you logged a catch. ${high} were Good or Excellent (55+), ${low} were Poor (under 35).${verdict} Amounts and notes stay private to you.</div>`+accuracyReport(all);
 }
 {const hs=$("logHowSum");if(hs){const avg=avgOf(caught),avgN=avgOf(none);hs.textContent=avg!=null?`(score on your good days: ${avg}${avgN!=null?`, slow days: ${avgN}`:""})`:"(after a few trips logged on the day)"}}
}
// How well the scores matched your trips: catch rate by score band, by species, and which factors
// the model liked on days you came home empty (the ones that may be over-weighted for you).
// ---- Patterns: what your good days had in common, per fish (needs 3+ "caught" logs with readings) ----
function patternsFor(logs){
 const q=(a,p)=>{const v=[...a].sort((x,y)=>x-y),i=(v.length-1)*p,lo=Math.floor(i);return v[lo]+(v[Math.ceil(i)]-v[lo])*(i-lo)};
 const mode=a=>{const m={};for(const x of a)m[x]=(m[x]||0)+1;const e=Object.entries(m).sort((x,y)=>y[1]-x[1])[0];return e&&e[1]>=2&&e[1]/a.length>=0.6?e[0]:null};
 const by={};for(const L of logs){if(!SP[L.sp])continue;const g=by[L.sp]=by[L.sp]||{good:[],slow:[],gl:[],all:[]};g.all.push(L);
  if(L.result==="caught")g.gl.push(L);if(L.snap)g[L.result==="caught"?"good":"slow"].push(L.snap)}
 const out=[];
 for(const [k,g0] of Object.entries(by)){const g=g0;
  // Bait and spot: what most of your good trips had in common (at least 2 of them)
  const top=(a,f)=>{const m={};for(const L of a){const v=f(L);if(v)m[v]=(m[v]||0)+1}const e=Object.entries(m).sort((x,y)=>y[1]-x[1])[0];return e&&e[1]>=2?{v:e[0],n:e[1]}:null};
  const bait=top(g.gl,L=>(L.bait||"").trim().toLowerCase()),spotT=top(g.gl,L=>L.spot);
  const rateAt=id=>{const a=g.all.filter(L=>L.spot===id);return a.length?Math.round(100*a.filter(L=>L.result==="caught").length/a.length):null};
  const extra=[bait?`Best bait: ${bait.v} (${bait.n} good trips).`:"",spotT?`Best spot: ${DATA.spots.find(x=>x.id===spotT.v)?.name||spotT.v} (fish on ${rateAt(spotT.v)}% of trips there).`:""].filter(Boolean).join(" ");
  if(g.good.length<3){if(extra&&g.gl.length>=3)out.push({k,n:g.gl.length,txt:"",vs:"",extra});continue}
  const bits=[];
  const t=g.good.map(x=>x.temp).filter(v=>v!=null);
  if(t.length>=3){const lo=Math.round(q(t,.25)),hi=Math.round(q(t,.75));bits.push(lo===hi?`water about ${lo}°F`:`water ${lo}–${hi}°F`)}
  const tide=mode(g.good.map(x=>x.tide).filter(Boolean));if(tide)bits.push(`${tide.toLowerCase()} tide`);
  const w=g.good.map(x=>x.wind).filter(v=>v!=null);if(w.length>=3){const hi=Math.round(q(w,.75));bits.push(`wind under ${Math.max(hi,1)} mph`)}
  const pr=mode(g.good.map(x=>x.pres).filter(Boolean));if(pr)bits.push(`pressure ${pr.toLowerCase()}`);
  const cl=mode(g.good.map(x=>x.clar).filter(Boolean));if(cl)bits.push(`${cl.toLowerCase()} water`);
  if(!bits.length&&!extra)continue;
  let vs="";const st=g.slow.map(x=>x.temp).filter(v=>v!=null),gt=t;
  if(st.length>=2&&gt.length>=3){const d=Math.round(st.reduce((a,b)=>a+b,0)/st.length-gt.reduce((a,b)=>a+b,0)/gt.length);
   if(Math.abs(d)>=3)vs=`Your slow days averaged ${Math.abs(d)}°F ${d>0?"warmer":"cooler"}.`}
  out.push({k,n:g.gl.length,txt:bits.join(", "),vs,extra})}
 return out.sort((a,b)=>b.n-a.n)}
function renderPatterns(){
 const el=$("logPatterns");if(!el)return;const P=patternsFor(getLogs());
 if(!P.length){el.hidden=true;return}
 el.hidden=false;
 el.innerHTML=`<h3 style="margin:0 0 6px">What worked for you</h3>`+P.map(x=>`<div class="pat"><b>${esc(SP[x.k].name)}</b> <span class="note">${x.n} good day${x.n>1?"s":""}</span>
  ${x.txt?`<div>Your best days had ${esc(x.txt)}.${x.vs?` ${esc(x.vs)}`:""}</div>`:""}${x.extra?`<div>${esc(x.extra)}</div>`:""}</div>`).join("")+
  `<p class="note" style="margin:8px 0 0">Worked out from the readings saved with each catch logged on the day. The more you log, the more reliable this gets.</p>`}
function accuracyReport(all){
 if(all.length<4)return`<div class="note" style="margin-top:8px">The full accuracy report appears after 4 trips logged on the day you fished.</div>`;
 const rate=a=>a.length?Math.round(100*a.filter(L=>L.result==="caught").length/a.length):null;
 const bands=[["75+ (Excellent)",L=>L.scoreAtLog>=75],["55–74 (Good)",L=>L.scoreAtLog>=55&&L.scoreAtLog<75],["35–54 (Fair)",L=>L.scoreAtLog>=35&&L.scoreAtLog<55],["Under 35 (Poor)",L=>L.scoreAtLog<35]];
 const bandRows=bands.map(([l,fn])=>{const a=all.filter(fn);return a.length?`<tr><td>${l}</td><td>${a.length}</td><td><b>${rate(a)}%</b></td></tr>`:""}).join("");
 const hi=all.filter(L=>L.scoreAtLog>=55),lo=all.filter(L=>L.scoreAtLog<55),rh=rate(hi),rl=rate(lo);
 const verdict=hi.length>=2&&lo.length>=2?(rh-rl>=20?"Higher scores really did mean more fish for you.":rh-rl<=0?"So far higher scores haven't meant more fish for you; use the score as one input, not the answer.":"Higher scores have meant a bit more fish for you."):"";
 const bySp={};for(const L of all)(bySp[L.sp]=bySp[L.sp]||[]).push(L);
 const spRows=Object.entries(bySp).filter(([,a])=>a.length>=3).map(([k,a])=>{const c=a.filter(L=>L.result==="caught"),n=a.filter(L=>L.result!=="caught"),
  av=x=>x.length?Math.round(x.reduce((s,L)=>s+L.scoreAtLog,0)/x.length):"—";
  return`<tr><td>${esc(SP[k]?.name||k)}</td><td>${a.length}</td><td>${av(c)} / ${av(n)}</td></tr>`}).join("");
 // factors that scored high on empty days but not on good ones
 const withF=all.filter(L=>L.factors),fc=withF.filter(L=>L.result==="caught"),fn=withF.filter(L=>L.result!=="caught"),gaps=[];
 if(fc.length>=2&&fn.length>=2){const keys=new Set(withF.flatMap(L=>Object.keys(L.factors)));
  for(const k of keys){const m=a=>{const v=a.map(L=>L.factors[k]).filter(x=>x!=null);return v.length>=2?v.reduce((s,x)=>s+x,0)/v.length:null};
   const a=m(fc),b=m(fn);if(a!=null&&b!=null&&b-a>=.15){const F=Object.values(SP).flatMap(p=>p.factors).find(F=>F.k===k);gaps.push(`${F?F.l:k} (rated ${Math.round(b*100)}% on empty days vs ${Math.round(a*100)}% on good ones)`)}}}
 return`<h3 style="margin-top:14px">Accuracy report</h3>
  <table class="cmp"><tr><th>Model score that day</th><th>Trips</th><th>Caught fish</th></tr>${bandRows}</table>
  ${verdict?`<div class="note" style="margin-top:6px">${verdict}</div>`:""}
  ${spRows?`<table class="cmp" style="margin-top:8px"><tr><th>Species</th><th>Trips</th><th>Avg score: caught / not</th></tr>${spRows}</table>`:""}
  ${gaps.length?`<div class="note" style="margin-top:6px">The model liked these on your empty days more than on your good ones, so they may matter less where you fish: ${esc(gaps.slice(0,3).join("; "))}. "Tune to my catches" adjusts for this.</div>`:""}`;
}
function localDate(d=new Date()){return`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`}
function exportLogs(){
 const blob=new Blob([JSON.stringify({app:"la-fishing",version:1,exported:new Date().toISOString(),catches:getLogs()},null,1)],{type:"application/json"});
 const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=`fishing-log-${localDate()}.json`;
 document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
 $("logBackupMsg").textContent=`Saved ${getLogs().length} entries to your downloads. Photos aren't included; they stay on this device.`;
}
async function importLogs(file){
 const m=$("logBackupMsg");
 try{
  const j=JSON.parse(await file.text()),incoming=Array.isArray(j)?j:j.catches;
  if(!Array.isArray(incoming))throw new Error("no catches list");
  const cur=getLogs(),ids=new Set(cur.map(L=>String(L.id)));let added=0;
  for(const L of incoming){if(L&&L.sp&&L.spot&&L.date&&!ids.has(String(L.id))){cur.push(L);ids.add(String(L.id));added++}}
  cur.sort((a,b)=>(a.id||0)-(b.id||0));saveLogs(cur);renderLog();
  m.textContent=`Restored ${added} new ${added===1?"entry":"entries"}${incoming.length-added?`, skipped ${incoming.length-added} already here`:""}.`;
 }catch(e){m.textContent="That file isn't a fishing log backup. Choose a file saved with Download backup."}
}


// ---- Species picker: one big button, quick picks, and a searchable grouped list ----
const FISH_SVG='<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M3 16c5-7 14-9 21-4l5-4v16l-5-4c-7 5-16 3-21-4z" fill="currentColor"/><circle cx="21" cy="15" r="1.5" fill="var(--card)"/></svg>';
const SP_GROUPS=[["salt","Saltwater inshore"],["fresh","Freshwater"],["off","Offshore"]];
const spGroup=k=>FRESH_SP.has(k)?"fresh":(SP[k].zone==="offshore"?"off":"salt");
const QUICK_DEFAULT=["redfish","trout","flounder","bass","crappie","yft","snapper"];
// ---- Personal: the fish you target most (synced), and where you left off (this device only) ----
function getMyFish(){try{const a=JSON.parse(localStorage.getItem("oc-myfish")||"[]");return Array.isArray(a)?a.filter(isFish).slice(0,12):[]}catch(e){return[]}}
function setMyFish(a){try{localStorage.setItem("oc-myfish",JSON.stringify(a.filter(k=>SP[k])))}catch(e){}}
function getLast(){try{const o=JSON.parse(localStorage.getItem("oc-last")||"null");return o&&isFish(o.sp)?o:null}catch(e){return null}}
function myFishCard(show){const c=$("myfishcard");if(!c)return;
 if(!show){c.hidden=true;return}
 const pickd=new Set(getMyFish().length?getMyFish():[sp]);
 $("myfishchips").innerHTML=SP_GROUPS.map(([g,l])=>`<div class="mfg"><span class="note">${l}</span><div class="mfc">`+
  Object.keys(SP).filter(k=>spGroup(k)===g).map(k=>`<button type="button" class="t${pickd.has(k)?" on":""}" data-mf="${k}" aria-pressed="${pickd.has(k)}">${esc(SP[k].name)}</button>`).join("")+`</div></div>`).join("");
 $("myfishchips").onclick=e=>{const b=e.target.closest("[data-mf]");if(!b)return;const on=!b.classList.contains("on");b.classList.toggle("on",on);b.setAttribute("aria-pressed",on)};
 const done=()=>{try{localStorage.setItem("oc-myfish-asked","1")}catch(e){}c.hidden=true};
 $("myfishsave").onclick=()=>{const a=[...$("myfishchips").querySelectorAll("[data-mf].on")].map(b=>b.dataset.mf);setMyFish(a);done();if(a.length&&!a.includes(sp))setSpecies(a[0]);else render()};
 $("myfishlater").onclick=done;
 c.hidden=false;c.scrollIntoView({behavior:"smooth",block:"nearest"})}
// Ask once, after someone has looked at a few different scores
function countView(){let n=0,asked=false;try{asked=localStorage.getItem("oc-myfish-asked")==="1"||getMyFish().length>0;n=+(sessionStorage.getItem("oc-views")||0)+1;sessionStorage.setItem("oc-views",n)}catch(e){return}
 if(!isSetupDone()){if(n===3)renderBestBets();return}
 if(!asked&&n===3)myFishCard(true)}
function getRecent(){try{const a=JSON.parse(localStorage.getItem("oc-recent-sp")||"[]");return Array.isArray(a)?a.filter(isFish):[]}catch(e){return[]}}
function setSpecies(k){if(!SP[k])return;sp=k;ocEvent("fish:"+k);
 {const cur=DATA&&DATA.spots.find(x=>x.id===sel);if(cur&&(SP[k].zone||"inshore")!==(cur.zone||"inshore"))sel=bestSpotId(k)}   // offshore fish at an inshore spot (or the reverse)
 try{localStorage.setItem("oc-recent-sp",JSON.stringify([k,...getRecent().filter(x=>x!==k)].slice(0,6)))}catch(e){}render()}
// The spot to open on when nothing says which: the best score for this fish, in the launch area picked at
// setup if it has one that isn't closed or the wrong water, with at least half the readings available
function bestSpotId(k){const ud=userDepth(),area=getArea(),cand=[];
 for(const x of DATA.spots){const r=score(k,x,Date.now(),ud);if(!r.gate)cand.push({id:x.id,v:r.total-(r.coverage<.5?30:0),mine:!!area&&areaOfC(x)===area})}
 cand.sort((a,b)=>(b.mine-a.mine)||(b.v-a.v));return cand.length?cand[0].id:DATA.spots[0].id}
function bestFor(k){let b=null;const ud=userDepth();
 for(const x of DATA.spots){const r=score(k,x,Date.now(),ud);if(!r.gate&&(!b||r.total>b.v))b={v:r.total,s:x}}return b}
function renderSpeciesBar(){
 const b=bestFor(sp),p=SP[sp],grp=SP_GROUPS.find(g=>g[0]===spGroup(sp))[1];
 $("spbar").innerHTML=`<button type="button" class="sppick" id="sppick" aria-haspopup="dialog"><span class="ic">${FISH_SVG}</span>
  <span class="tx"><span class="lbl">${grp}</span><span class="nm">${esc(p.name)}</span><span class="bst">${b?`Best now: <b style="color:${col(b.v)}">${b.v}</b> at ${esc(b.s.name)}`:closedNow(p)?`Closed season now (${esc(p.closedTxt)})`:"No spot has data for this fish right now"}</span></span>
  <span class="chev">Change ▾</span></button>`;
 const quick=[...new Set([sp,...getMyFish(),...getRecent(),...QUICK_DEFAULT])].slice(0,8);
 $("tabs").innerHTML=`<span class="qlbl">Quick</span>`+quick.map(k=>`<button class="t${k===sp?" on":""}" type="button" data-k="${k}" aria-pressed="${k===sp}">${esc(SP[k].name)}</button>`).join("")+
  `<button class="t" type="button" data-all="1">All fish…</button>`;
}
function openPicker(){
 const d=$("spdlg"),q=$("spsearch");q.value="";
 const scores={};for(const k of Object.keys(SP))scores[k]=bestFor(k);
 const draw=()=>{const t=q.value.trim().toLowerCase();
  $("splist").innerHTML=SP_GROUPS.map(([g,lab])=>{
   const ks=Object.keys(SP).filter(k=>spGroup(k)===g&&(!t||SP[k].name.toLowerCase().includes(t)||k.includes(t)));
   if(!ks.length)return"";
   return`<div class="spgrp">${lab}</div><div class="spgrid">${ks.map(k=>{const b=scores[k];
    return`<button type="button" class="spitem${k===sp?" on":""}" data-k="${k}"><span class="b score${b?"":" na"}"${b?` data-s="${SCN(b.v)}"`:""}>${b?b.v:"–"}</span>
     <span class="t2"><b>${esc(SP[k].name)}</b><span>${b?`best at ${esc(b.s.name)}`:closedNow(SP[k])?"closed season now":"no data right now"}</span></span></button>`}).join("")}</div>`}).join("")||`<p class="note">No fish match “${esc(q.value)}”.</p>`};
 draw();q.oninput=draw;
 $("splist").onclick=e=>{const b=e.target.closest("[data-k]");if(b){d.close();setSpecies(b.dataset.k)}};
 $("editmyfish").onclick=()=>{d.close();if(innerWidth<900)showPanel("fish");myFishCard(true)};
 q.onkeydown=e=>{if(e.key==="Enter"){const f=$("splist").querySelector("[data-k]");if(f){e.preventDefault();d.close();setSpecies(f.dataset.k)}}};
 $("spclose").onclick=()=>d.close();
 d.onclick=e=>{if(e.target===d)d.close()};
 if(d.showModal)d.showModal();else d.setAttribute("open","");
 if(innerWidth>=600)q.focus();
}
// ---- Saved spots: starred spots and your own pins, each with a delete button ----
function renderSaved(favs){
 const el=$("favs");if(!el)return;
 const ids=[...favs.filter(id=>DATA.spots.some(s=>s.id===id)),...DATA.spots.filter(s=>s.user&&!favs.includes(s.id)).map(s=>s.id)];
 {const sc=$("savedcard");if(sc)sc.classList.toggle("slim",!ids.length)}
 if(!ids.length){el.innerHTML=`<div class="slim-row"><span><b>Saved spots:</b> none yet</span><button type="button" class="linkbtn" data-findmap title="Tap ★ on a spot to keep it here">Find a spot on the map</button></div>`;return}
 el.innerHTML=ids.map(id=>{const s=DATA.spots.find(x=>x.id===id),r=score(sp,s),pin=!!s.user,star=favs.includes(id);
  return`<div class="row"><button type="button" class="open" data-id="${s.id}"><span class="nm">${esc(s.name)}</span><span class="kind">${pin?"My pin":"★ Starred"}</span>
   <span class="sc" style="color:${r.gate?"var(--mu)":col(r.total)}">${r.gate?"n/a":r.total}</span></button>
   <button type="button" class="del" data-del="${s.id}" data-pin="${pin?1:""}" aria-label="${pin?"Delete":"Remove"} ${esc(s.name)} from saved spots" title="${pin?"Delete this spot":"Remove from saved"}">✕</button></div>`}).join("");
}
function savedClick(e){
 const del=e.target.closest("[data-del]");
 if(del){const id=del.dataset.del;
  if(del.dataset.pin){ // your own pin: ask once, then delete for good
   if(!del.classList.contains("confirm")){del.classList.add("confirm");del.textContent="Delete";setTimeout(()=>{if(del.isConnected){del.classList.remove("confirm");del.textContent="✕"}},4000);return}
   try{localStorage.setItem(FAV_KEY,JSON.stringify(getFavs().filter(x=>x!==id)))}catch(err){}
   removeMySpot(id);return}
  toggleFav(id);return}
 const o=e.target.closest("[data-id]");if(o){sel=o.dataset.id;pick()}
}
// ---- Hide or show the map ----
const MAP_ICON={hide:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
 list:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" opacity=".55"/><path d="M3 3l18 18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>'};   // "Hide map": a crossed-out map
let MAP_FIT_PENDING=false;
function setMapHidden(h,save=true){
 document.body.classList.toggle("nomap",h);
 if(save)try{localStorage.setItem("oc-nomap",h?"1":"0")}catch(e){}
 const b=$("maptoggle");if(b){b.innerHTML=(h?MAP_ICON.hide:MAP_ICON.list)+`<span>${h?"Show map":"Hide map"}</span>`;
  b.title=h?"Show the map":"Hide the map to see only the data";b.removeAttribute("aria-label");b.setAttribute("aria-pressed",!h)}
 if(!h&&MAP)setTimeout(()=>{MAP.invalidateSize();if(MAP_FIT_PENDING&&DATA){MAP_FIT_PENDING=false;
  fitStart()}},60);
}
(()=>{let h=false;try{h=localStorage.getItem("oc-nomap")==="1"}catch(e){}setMapHidden(h,false);
 const b=$("maptoggle");if(b)b.onclick=()=>setMapHidden(!document.body.classList.contains("nomap"))})();

// ---- Accounts (optional): sign in with an emailed link; saved spots, your own pins, the catch log
// and settings then follow you to any device. Off unless config.js has a Supabase project. ----
const SYNC_KEYS=["oc-windunit","oc-setup","oc-area","oc-alerts","oc-boatmode","oc-myfish","oc-myfish-asked","oc-mapfilter","la-fish-favs","la-fish-myspots","la-fish-catches-v1","oc-recent-sp","oc-theme","boat","la-fish-depth","la-fish-overlays","la-fish-mapbase","oc-nomap","la-fish-tune"];
const PERSONAL_KEYS=["oc-alerts","la-fish-favs","la-fish-myspots","la-fish-catches-v1","oc-recent-sp","la-fish-tune"];
const ACCT={sb:null,user:null,state:"idle",msg:"",applying:false,timer:null,last:null};
const acctCfg=()=>{const c=window.OC_CONFIG||{};return c.supabaseUrl&&c.supabaseKey?c:null};
function localBlob(){const o={};for(const k of SYNC_KEYS){try{const v=localStorage.getItem(k);if(v!=null)o[k]=v}catch(e){}}return o}
// Any change to a synced setting is saved to the account a moment later
(()=>{try{const S=window.Storage&&Storage.prototype;if(!S||S.__oc)return;S.__oc=1;const set=S.setItem,rem=S.removeItem;
 S.setItem=function(k,v){set.call(this,k,v);if(this===window.localStorage){if(SYNC_KEYS.includes(k))acctDirty();try{if(pushWatches(k))pushDirty()}catch(e){}}};
 S.removeItem=function(k){rem.call(this,k);if(this===window.localStorage){if(SYNC_KEYS.includes(k))acctDirty();try{if(pushWatches(k))pushDirty()}catch(e){}}}}catch(e){}})();
// A change not yet saved to the account is remembered across reloads ("oc-dirty-<user>"), so the next load merges it
// in instead of replacing it with the older copy in the account.
const dirtyKey=()=>ACCT.user?"oc-dirty-"+ACCT.user.id:null,isDirty=()=>{try{return!!localStorage.getItem(dirtyKey())}catch(e){return false}};
function acctDirty(){if(!ACCT.user||ACCT.applying)return;try{localStorage.setItem(dirtyKey(),"1")}catch(e){}clearTimeout(ACCT.timer);ACCT.state="busy";acctUI();ACCT.timer=setTimeout(acctPush,1200)}
async function acctPush(){
 if(!ACCT.user)return;
 const uid=ACCT.user.id;
 // Another device may have saved since this one last read the account: merge its copy in first, so a device left
 // open for days doesn't overwrite what was saved elsewhere (lists are merged by id; this device's settings win).
 const cur=await ACCT.sb.from("oc_user_data").select("data,updated_at").eq("user_id",uid).maybeSingle();
 if(!cur.error&&cur.data&&cur.data.data&&cur.data.updated_at!==ACCT.seen){applyBlob(mergeBlobs(cur.data.data,localBlob(),true))}
 const at=new Date().toISOString();
 const {error}=cur.error?cur:await ACCT.sb.from("oc_user_data").upsert({user_id:uid,data:localBlob(),updated_at:at});
 if(error){ACCT.state="err";ACCT.msg=/oc_user_data_size/.test(error.message||"")?"Your account is full (about 1 MB, roughly 650 logged trips). Download a backup under My catches, then delete old trips so your changes can be saved again."
  :navigator.onLine?"Couldn't save to your account. It will try again with your next change.":"Offline: changes are kept on this device and saved when you're back online."}
 else{ACCT.state="ok";ACCT.msg="";ACCT.last=Date.now();ACCT.seen=at;try{localStorage.removeItem("oc-dirty-"+uid)}catch(e){}}
 acctUI();
}
const pj=(v,d)=>{try{const x=v==null?d:JSON.parse(v);return Array.isArray(d)&&!Array.isArray(x)?d:x}catch(e){return d}};   // a list stays a list
function mergeBlobs(remote,local,localWins){ // keep everything from both (first sign-in on a device, or unsaved changes)
 const out=localWins?{...remote,...local}:{...local,...remote},byId=(a,b)=>{const m=new Map();for(const x of[...a,...b])if(x&&x.id!=null&&!m.has(String(x.id)))m.set(String(x.id),x);return[...m.values()]};
 out["la-fish-favs"]=JSON.stringify([...new Set([...pj(remote["la-fish-favs"],[]),...pj(local["la-fish-favs"],[])])]);
 out["la-fish-myspots"]=JSON.stringify(byId(pj(remote["la-fish-myspots"],[]),pj(local["la-fish-myspots"],[])));
 if(remote["oc-alerts"]||local["oc-alerts"])out["oc-alerts"]=JSON.stringify(byId(pj(remote["oc-alerts"],[]),pj(local["oc-alerts"],[])).slice(0,20));
 out["la-fish-catches-v1"]=JSON.stringify(byId(pj(remote["la-fish-catches-v1"],[]),pj(local["la-fish-catches-v1"],[])));
 if(remote["oc-myfish"]||local["oc-myfish"])out["oc-myfish"]=JSON.stringify([...new Set([...pj(remote["oc-myfish"],[]),...pj(local["oc-myfish"],[])])]);
 out["oc-recent-sp"]=JSON.stringify([...new Set([...pj(remote["oc-recent-sp"],[]),...pj(local["oc-recent-sp"],[])])].slice(0,6));
 return out;
}
function applyBlob(blob,keys=SYNC_KEYS){
 ACCT.applying=true;
 try{for(const k of keys){if(blob&&blob[k]!=null)localStorage.setItem(k,blob[k]);else localStorage.removeItem(k)}}catch(e){}
 ACCT.applying=false;
 refreshAfterSync();
}
function refreshAfterSync(){
 try{applyTheme(themePref());document.documentElement.classList.toggle("boat",boatMode())}catch(e){}
 try{setMapHidden(localStorage.getItem("oc-nomap")==="1",false)}catch(e){}
 if(!DATA)return;
 addMySpots();
 if(MAP){for(const id of Object.keys(MK))if(!DATA.spots.some(s=>s.id===id)){MAP.removeLayer(MK[id]);delete MK[id]}DATA.spots.forEach(addMarker)}
 if(!DATA.spots.some(s=>s.id===sel))sel=bestSpotId(sp);
 render();renderLog();
}
async function acctPull(){
 const u=ACCT.user;if(!u)return;ACCT.state="busy";acctUI();
 const {data,error}=await ACCT.sb.from("oc_user_data").select("data,updated_at").eq("user_id",u.id).maybeSingle();
 if(error){ACCT.state="err";ACCT.msg="Couldn't load your account data. Is supabase/setup.sql set up?";acctUI();return}
 const remote=data&&data.data,flag="oc-merged-"+u.id,first=!localStorage.getItem(flag),dirty=isDirty();
 // Personal data left on this device by a different account (its session ended without Sign out) is not merged
 // into this one: this account's own copy replaces it.
 let owner=null;try{owner=localStorage.getItem("oc-owner")}catch(e){}
 const foreign=owner&&owner!==u.id,local=localBlob();
 if(foreign)for(const k of PERSONAL_KEYS)delete local[k];
 const blob=!remote?local:dirty&&!foreign?mergeBlobs(remote,local,true):first&&!foreign?mergeBlobs(remote,local):remote;
 ACCT.seen=data&&data.updated_at;
 applyBlob(blob);try{localStorage.setItem(flag,"1");localStorage.setItem("oc-owner",u.id)}catch(e){}
 if(!remote||(first&&!foreign)||(dirty&&!foreign))await acctPush();else{try{localStorage.removeItem("oc-dirty-"+u.id)}catch(e){}ACCT.state="ok";ACCT.last=Date.now();acctUI()}
}
// integrity: the browser refuses the file if the CDN ever serves anything but this exact version
function loadScript(src,integrity){return new Promise(res=>{const el=document.createElement("script");el.src=src;
 if(integrity){el.integrity=integrity;el.crossOrigin="anonymous"}el.onload=()=>res(true);el.onerror=()=>res(false);document.head.appendChild(el)})}
// The accounts library (about 47 KB) is only downloaded for people who use accounts: someone already
// signed in on this device, someone opening an emailed sign-in or reset link, or anyone who taps the
// account button. Everyone else gets the scores without waiting for it.
let ACCT_LOADING=null;
function acctNeeded(){
 try{for(let i=0;i<localStorage.length;i++)if(/^sb-.+-auth-token$/.test(localStorage.key(i)||""))return true}catch(e){}
 return /[#&](access_token|refresh_token|error_description|type)=/.test(location.hash||"")||/[?&](code|error)=/.test(location.search||"")}
function acctStart(){return ACCT_LOADING||(ACCT_LOADING=acctLoad().finally(()=>{if(!ACCT.sb)ACCT_LOADING=null}))}   // a failed load can be retried
async function initAccounts(){
 const c=acctCfg(),b=$("acctbtn");if(!c||!b)return;
 b.hidden=false;b.onclick=openAcct;acctUI();
 if(acctNeeded())acctStart();
}
async function acctLoad(){
 const c=acctCfg();
 // A common setup slip: pasting the website's own address instead of the Supabase Project URL
 let host="";try{const u=new URL(c.supabaseUrl);host=u.host;c.supabaseUrl=u.origin}catch(e){}   // keep only https://xxxx.supabase.co (drop a pasted /rest/v1/ etc.)
 if(!host||host===location.host||/github\.io$/.test(host)||/(^|\.)supabase\.com$/.test(host)){
  ACCT.state="err";ACCT.msg=`Accounts aren't set up correctly: in config.js, supabaseUrl must be your Supabase Project URL (it looks like https://abcdefghijkl.supabase.co), not ${host||"this value"}. Find it in Supabase under Project Settings → Data API.`;acctUI();return}
 if(!window.supabase)await loadScript("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.118.0/dist/umd/supabase.js",
  "sha384-TcHRA3zBbn+Lexh5n+Oil4guNPOS3rjNDpGRAN46u/s/mB2IZ50ceC6TYDU2yvgK");
 if(!window.supabase||!window.supabase.createClient){ACCT.state="err";ACCT.msg="Accounts can't load right now (offline?). Your data is still on this device.";acctUI();return}
 setTimeout(renderFriends,0);
 ACCT.sb=window.supabase.createClient(c.supabaseUrl,c.supabaseKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,flowType:"pkce"}});
 // pkce: a sign-in link only works in the browser that asked for it, so a link carrying someone else's tokens
 // (#access_token=...) can't sign this browser into their account and pull this device's data into it.
 ACCT.sb.auth.onAuthStateChange((ev,session)=>{
  const u=session&&session.user||null,changed=(u&&u.id)!==(ACCT.user&&ACCT.user.id);ACCT.user=u;
  if(ev==="PASSWORD_RECOVERY"){ACCT.recovery=true;setTimeout(openAcct,0)}
  if(!u&&changed){clearSocial();ACCT.mode="signin"}
  acctUI();
  if(u&&changed)setTimeout(async()=>{await acctPull();await loadSocial();if($("acctdlg").open)renderAcct()},0);   // don't call Supabase inside this callback
  if(ev==="SIGNED_IN"&&$("acctdlg").open)renderAcct();
 });
 addEventListener("online",()=>{if(ACCT.user&&(ACCT.state==="err"||isDirty()))acctPush()});
 // Closing the app within a moment of a change: save it now rather than wait for the timer
 addEventListener("pagehide",()=>{if(ACCT.user&&ACCT.timer&&isDirty()){clearTimeout(ACCT.timer);ACCT.timer=null;acctPush()}});
}
function acctUI(){
 const b=$("acctbtn");if(!b||b.hidden)return;
 const u=ACCT.user;
 if(u){const ch=((ACCT.profile&&ACCT.profile.username)||u.email||"?")[0].toUpperCase();
  b.innerHTML=`<span class="av">${esc(ch)}</span><span class="dot ${ACCT.state==="busy"?"busy":ACCT.state==="err"?"err":""}"></span>`;
  const t=ACCT.state==="busy"?"Saving to your account…":ACCT.state==="err"?"Account sync problem":"Signed in: saved to your account";b.title=t;b.setAttribute("aria-label",t)}
 else{b.innerHTML=`<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg><span class="lbl">Sign in</span>`;
  b.title="Sign in to save your spots and catches to an account";b.setAttribute("aria-label","Sign in")}
 {const n=u?ACCT.links.filter(r=>r.status==="pending"&&r.addressee===u.id).length:0;for(const id of ["frbadge","frbadge2"]){const fb=$(id);if(fb){fb.hidden=!n;fb.textContent=n}}}
 const pt=$("privtop"),pb=$("privbackup");
 if(pt)pt.textContent=u&&ACCT.profile&&ACCT.profile.share_catches?"Saved to your account and this device. You share this log with your friends (species, spot, date and result only; never notes, sizes, counts, bait or photos). Turn that off under your account. Use this to see how the score matched days you actually caught fish."
  :u?"Saved to your account and this device. Only you can see your catches, counts and locations. Use this to see how the score matched days you actually caught fish."
  :"Stored only on this device. Other visitors never see your catches, counts, or locations. Sign in to keep them across devices. Use this to see how the score matched days you actually caught fish.";
 if(pb)pb.textContent=u?"Your log is backed up in your account. You can still download a copy.":"Clearing browser data for this site will erase the log, so download a backup now and then (or sign in). Nothing is uploaded unless you sign in, except anonymous reports you choose to share.";
 if($("acctdlg")&&$("acctdlg").open)renderAcct();
}
function openAcct(){const d=$("acctdlg");if(!ACCT.sb)acctStart().then(()=>{if(d.open)renderAcct()});renderAcct();if(ACCT.user&&ACCT.social!=="busy")loadSocial().then(()=>{if(d.open)renderAcct()});$("acctclose").onclick=()=>d.close();d.onclick=e=>{if(e.target===d)d.close()};if(d.showModal)d.showModal();else d.setAttribute("open","")}
// ---- Usernames, passwords and friends ----
// A username + password account is a Supabase email/password account behind the scenes, using a
// made-up address <username>@<usernameEmailDomain> that never receives mail. Adding a real email
// later replaces it (needed for "forgot password").
const UNAME_RE=/^[a-z0-9_]{3,20}$/;
const uDomain=()=>((window.OC_CONFIG||{}).usernameEmailDomain||"users.oceancast.invalid").toLowerCase();
const isSynthEmail=e=>!!e&&e.toLowerCase().endsWith("@"+uDomain());
const loginEmail=id=>id.includes("@")?id.trim():`${id.trim().toLowerCase()}@${uDomain()}`;
Object.assign(ACCT,{mode:"signin",recovery:false,profile:null,links:[],names:{},fdata:[],shares:{},social:"idle",smsg:""});
const meId=()=>ACCT.user&&ACCT.user.id;
async function loadSocial(){
 if(!ACCT.user)return;ACCT.social="busy";renderFriends();
 const me=meId();
 const [p,f,d,sh]=await Promise.all([
  ACCT.sb.from("oc_profiles").select("username,share_spots,share_catches").eq("user_id",me).maybeSingle(),
  ACCT.sb.from("oc_friends").select("requester,addressee,status,created_at"),
  ACCT.sb.rpc("oc_friend_data"),
  ACCT.sb.from("oc_shares").select("viewer,spots,catches").eq("owner",me)]);
 if(!ACCT.user||ACCT.user.id!==me)return;                       // signed out meanwhile
 if(p.error||f.error||d.error){ACCT.social="err";
  ACCT.smsg="Friends aren't available yet. The site owner needs to run the newest supabase/setup.sql (see README).";
  renderFriends();if($("acctdlg").open)renderAcct();return}
 ACCT.profile=p.data||null;ACCT.links=f.data||[];ACCT.fdata=d.data||[];
 ACCT.shares={};for(const r of sh.data||[])ACCT.shares[r.viewer]=r;
 ACCT.noShares=!!sh.error;          // per-friend sharing needs the newest setup.sql; defaults still work without it
 const ids=[...new Set(ACCT.links.map(r=>r.requester===me?r.addressee:r.requester))].filter(id=>!ACCT.names[id]);
 if(ids.length){const r=await ACCT.sb.from("oc_profiles").select("user_id,username").in("user_id",ids);
  for(const x of r.data||[])ACCT.names[x.user_id]=x.username}
 for(const x of ACCT.fdata)ACCT.names[x.user_id]=x.username;
 await loadTrips();
 ACCT.social="ok";ACCT.smsg="";
 refreshFriendLayer();acctUI();renderFriends();
}
function clearSocial(){ACCT.profile=null;ACCT.links=[];ACCT.fdata=[];ACCT.trips=[];ACCT.going=[];ACCT.shares={};ACCT.names={};ACCT.social="idle";refreshFriendLayer();renderFriends()}
// Friends' shared spots on the map (read-only; tap one to copy it to your own spots)
function friendSpots(){const out=[];for(const f of ACCT.fdata)for(const m of Array.isArray(f.spots)?f.spots:[])
 if(m&&isFinite(m.lat)&&isFinite(m.lon))out.push({...m,who:f.username});return out}
function friendOverlay(){
 const list=friendSpots();if(!list.length)return{layer:null,note:"no friends are sharing spots yet"};
 return{layer:L.layerGroup(list.map(m=>L.marker([m.lat,m.lon],{icon:L.divIcon({className:"fpin",iconSize:[14,14]}),keyboard:false,title:`${m.name} (${m.who})`})
   .bindPopup(()=>{const d=document.createElement("div");d.className="fpop";
    d.innerHTML=`<b>${esc(m.name||"Spot")}</b><div class="note">Shared by ${esc(m.who)}${+m.depth_ft>0?` · about ${esc(m.depth_ft)} ft`:""}</div><button type="button" class="t">Save to my spots</button>`;
    d.querySelector("button").onclick=e=>{const a=getMy();if(a.some(x=>Math.abs(x.lat-m.lat)<1e-5&&Math.abs(x.lon-m.lon)<1e-5)){e.target.textContent="Already in your spots";return}
     const id="u"+Date.now().toString(36);a.push({id,name:String(m.name||"Friend's spot").slice(0,40),lat:+m.lat,lon:+m.lon,depth_ft:+m.depth_ft>0?+m.depth_ft:null});saveMy(a);
     addMySpots();const s=DATA&&DATA.spots.find(x=>x.id===id);if(s)addMarker(s);e.target.textContent="Saved to your spots";e.target.disabled=true};
    return d}))),
  note:`<span class="legendline" style="border-color:#b36bff"></span>${list.length} spot${list.length>1?"s":""} shared by friends`};
}
function refreshFriendLayer(){
 const cb=document.querySelector('#overlays [data-ov="friends"]');if(!cb)return;
 const has=friendSpots().length>0;cb.closest("label").hidden=!has;
 cb.onchange=()=>{try{localStorage.setItem("oc-friendlayer",cb.checked?"1":"0")}catch(e){}setOverlay("friends",cb.checked)};
 let off=false;try{off=localStorage.getItem("oc-friendlayer")==="0"}catch(e){}
 if(has&&!off){cb.checked=true;setOverlay("friends",true)}
 else{cb.checked=false;if(OVLAYER.friends)setOverlay("friends",false)}
}
// Zoom the map to one friend's shared spots
function showFriendOnMap(id){
 const pts=(id?[ACCT.fdata.find(x=>x.user_id===id)]:ACCT.fdata).flatMap(f=>Array.isArray(f&&f.spots)?f.spots:[]).filter(m=>m&&isFinite(m.lat)&&isFinite(m.lon));
 if(!MAP||!pts.length)return;
 if(document.body.classList.contains("nomap"))setMapHidden(false);
 if(isPhoneLayout()){const cb=document.querySelector('#overlays [data-ov="friends"]');if(cb&&!cb.checked){cb.checked=true;setOverlay("friends",true)}setMapFull(true);
  setTimeout(()=>{MAP.invalidateSize();if(pts.length===1)MAP.setView([pts[0].lat,pts[0].lon],11);else MAP.fitBounds(pts.map(m=>[m.lat,m.lon]),{padding:[40,40],maxZoom:12})},350);return}
 const cb=document.querySelector('#overlays [data-ov="friends"]');if(cb&&!cb.checked){cb.checked=true;try{localStorage.setItem("oc-friendlayer","1")}catch(e){}setOverlay("friends",true)}
 $("mapcard").scrollIntoView({behavior:"smooth",block:"start"});
 setTimeout(()=>{MAP.invalidateSize();if(pts.length===1)MAP.setView([pts[0].lat,pts[0].lon],11);else MAP.fitBounds(pts.map(m=>[m.lat,m.lon]),{padding:[40,40],maxZoom:12})},350);
}
const frMsg=(t,err)=>{const m=$("frmsg");if(m){m.className="msg"+(err?" err":"");m.textContent=t}};
async function friendRequest(name){
 const n=name.trim().replace(/^@/,"").toLowerCase();
 if(!UNAME_RE.test(n)){frMsg("Usernames are 3 to 20 letters, numbers or _.",true);return}
 if(ACCT.profile&&n===ACCT.profile.username){frMsg("That's you.",true);return}
 frMsg("Sending…");
 // One exact username at a time through oc_find_user() (limited per day, so nobody can list every username).
 // Until the site owner re-runs supabase/setup.sql that function doesn't exist yet: then look it up the old way.
 let p=null;const f=await ACCT.sb.rpc("oc_find_user",{name:n});
 if(f.error&&/PGRST202|could not find the function|does not exist/i.test(`${f.error.code||""} ${f.error.message||""}`)){
  const r=await ACCT.sb.from("oc_profiles").select("user_id,username").eq("username",n).maybeSingle();p=r.data||null}
 else if(f.error){frMsg(/too many/i.test(f.error.message||"")?f.error.message:"Couldn't look that up: "+(f.error.message||"try again"),true);return}
 else p=(f.data||[])[0]||null;
 if(!p){frMsg(`No one is called ${n}.`,true);return}
 const old=ACCT.links.find(r=>r.requester===p.user_id||r.addressee===p.user_id);
 if(old){frMsg(old.status==="accepted"?`You're already friends with ${n}.`:old.requester===meId()?`You already asked ${n}.`:`${n} already asked you: accept it below.`,true);return}
 const {error}=await ACCT.sb.from("oc_friends").insert({requester:meId(),addressee:p.user_id});
 if(error){frMsg(/row-level security/i.test(error.message)?"You have 20 requests waiting for an answer. Cancel some, or wait for people to accept, then try again.":"Couldn't send the request: "+error.message,true);return}
 ACCT.names[p.user_id]=p.username;await loadSocial();
 frMsg(`Request sent. You'll be friends once ${n} accepts.`);
}
// What I share with one friend: their own setting if I made one, otherwise my defaults
const myShare=id=>{const o=ACCT.shares[id],P=ACCT.profile||{};return o?{spots:o.spots,catches:o.catches,custom:true}:{spots:!!P.share_spots,catches:!!P.share_catches,custom:false}};
function friendsHTML(){
 if(!acctCfg())return`<p class="note">Friends need accounts, which aren't set up on this site.</p>`;
 if(!ACCT.user){const inv=pendingInvite();return`${inv?`<div class="finv"><b>${esc(inv)}</b> invited you to be friends on OceanCast. Sign in or create a free account, then tap <b>Send friend request</b>.</div>`:""}
  <p>See where your friends are fishing and what they're catching, and plan trips together. You choose exactly what each friend sees.</p>
  <div class="fprev" aria-label="Example of a friend's card"><div class="fhead"><b>jake_fishes</b><span class="fex">Example</span></div>
   <div class="fact"><span class="res caught">Caught</span> Redfish at Cocodrie · yesterday · score 81</div>
   <div class="fact"><span class="ftrip">Trip</span> Sat 6–9 AM at Grand Isle · 2 going</div>
   <div class="note">Shares 3 spots with you · <u>Show on map</u></div></div>
  <button class="t primary" type="button" id="frsignin">Sign in or create an account</button>`}
 if(ACCT.social==="err")return`<p class="msg err">${esc(ACCT.smsg)}</p>`;
 if(ACCT.social!=="ok")return`<p class="msg">Loading your friends…</p>`;
 if(!ACCT.profile)return`<h4>Choose a username</h4><p class="note">Friends find you by your username. It's the only thing other people see.</p>
  <form id="unameform" class="inline"><input id="unamein" autocomplete="username" autocapitalize="none" maxlength="20" placeholder="username" aria-label="Username" required><button class="t" type="submit">Save</button></form>
  <div class="msg" id="unamemsg">3 to 20 letters, numbers or _.</div>`;
 const me=meId(),P=ACCT.profile,nm=id=>esc(ACCT.names[id]||"someone");
 const inc=ACCT.links.filter(r=>r.status==="pending"&&r.addressee===me),out=ACCT.links.filter(r=>r.status==="pending"&&r.requester===me);
 const fr=ACCT.links.filter(r=>r.status==="accepted").map(r=>r.requester===me?r.addressee:r.requester)
  .sort((a,b)=>String(ACCT.names[a]||"").localeCompare(String(ACCT.names[b]||"")));
 const fd=id=>ACCT.fdata.find(x=>x.user_id===id)||{};
 const spotName=(L,f)=>{const s=DATA&&DATA.spots.find(x=>x.id===L.spot&&!x.user);if(s)return s.name;
  const m=(Array.isArray(f.spots)?f.spots:[]).find(x=>x.id===L.spot);return m?m.name:"one of their own spots"};
 const catches=f=>{const c=(Array.isArray(f.catches)?f.catches:[]).filter(x=>x&&x.date).sort((a,b)=>String(b.date).localeCompare(String(a.date))).slice(0,15);
  if(!c.length)return`<div class="note">No catches logged yet.</div>`;
  return c.map(L=>`<div class="fcatch"><b>${esc(SP[L.sp]?.name||L.sp||"")}</b> @ ${esc(spotName(L,f))} · ${esc(L.date)}${L.depth!=null?` · ${esc(L.depth)} ft`:""}
   <span class="note">${L.result==="caught"?"Caught":L.result==="slow"?"Slow":"Nothing"}${L.scoreAtLog!=null?` · score ${esc(L.scoreAtLog)}`:""}</span></div>`).join("")};
 const card=id=>{const f=fd(id),ns=Array.isArray(f.spots)?f.spots.length:null,nc=Array.isArray(f.catches)?f.catches.length:null,S=myShare(id),n=nm(id);
  return`<div class="fcard"><div class="fhead"><b>${n}</b><button class="t danger" type="button" data-del="${id}">Remove</button></div>
   <div class="fcols"><div><h5>${n} shares with you</h5>
     <div>${ns==null?`<span class="note">Spots: not shared</span>`:`${ns} spot${ns===1?"":"s"}${ns?` <button class="t" type="button" data-map="${id}">Show on map</button>`:""}`}</div>
     ${nc==null?`<div class="note">Catches: not shared</div>`:`<details class="fcl" data-k="c-${id}"><summary>${nc} catch${nc===1?"":"es"}</summary>${catches(f)}</details>`}</div>
    <div><h5>You share with ${n}</h5>
     <label class="sw"><input type="checkbox" data-share="${id}" data-what="spots" ${S.spots?"checked":""}> My spots</label>
     <label class="sw"><input type="checkbox" data-share="${id}" data-what="catches" ${S.catches?"checked":""}> My catch log</label>
     <div class="note">${S.custom?`Set just for ${n}. <button class="linkbtn" type="button" data-reset="${id}">Use my defaults</button>`:"Following your defaults."}</div></div></div></div>`};
 const inv=pendingInvite(),invLinked=inv&&(inv===P.username||ACCT.links.some(r=>ACCT.names[r.requester===me?r.addressee:r.requester]===inv));
 if(invLinked)clearInvite();
 const fsp=friendSpots().length;
 return`${inv&&!invLinked?`<div class="finv"><p><b>${esc(inv)}</b> invited you to be friends.</p><div class="row3"><button class="t on" type="button" data-invsend="${esc(inv)}">Send friend request</button><button class="t" type="button" data-invskip>Not now</button></div></div>`:""}
  ${inc.length||out.length?`<h4>Requests</h4>`:""}
  ${inc.map(r=>`<div class="frow"><span><b>${nm(r.requester)}</b> wants to be friends</span><span><button class="t" type="button" data-acc="${r.requester}">Accept</button> <button class="t" type="button" data-del="${r.requester}">Decline</button></span></div>`).join("")}
  ${out.map(r=>`<div class="frow"><span>Waiting for <b>${nm(r.addressee)}</b> to accept</span><button class="t" type="button" data-del="${r.addressee}">Cancel</button></div>`).join("")}
  ${tripsHTML(fr)}
  ${feedHTML()}
  <h4>Your friends${fr.length?` (${fr.length})`:""}</h4>
  ${fsp?`<button class="t fmapall" type="button" data-mapall>Show friends' spots on the map (${fsp})</button>`:""}
  ${fr.length?fr.map(card).join(""):`<div class="empty-cta"><span class="note">No friends yet. Send them an invite link, or ask for their username.</span><button type="button" class="t on" data-invite>Invite a friend</button></div>`}
  <h4>Add a friend</h4>
  <div class="row3 finvite"><button class="t on" type="button" data-invite>Send an invite link</button></div>
  <form id="frform" class="inline"><input id="frin" autocomplete="off" autocapitalize="none" maxlength="21" placeholder="or type their username" aria-label="Friend's username" required><button class="t" type="submit">Add</button></form>
  <div class="msg" id="frmsg">You're <b>${esc(P.username)}</b>. Friends can add you by that name.</div>
  <details class="fdefaults" data-k="defaults"><summary><b>Default sharing</b> <span class="note">for new friends and anyone you haven't set individually</span></summary>
   <label class="sw"><input type="checkbox" id="shspots" ${P.share_spots?"checked":""}> My pinned spots (names and positions)</label>
   <label class="sw"><input type="checkbox" id="shcatch" ${P.share_catches?"checked":""}> My catch log (species, spot, date and result only; never notes, sizes, counts, bait or photos)</label>
   <div class="msg" id="shmsg">Only friends you've accepted can ever see what you share.</div></details>`;
}
// ---- Trips with friends (supabase/setup.sql, "Trips with friends") ----
// A plan is a spot, a fish, a day and a few hours. Your accepted friends see it and can say they're going.
async function loadTrips(){
 ACCT.trips=[];ACCT.going=[];
 const since=ymd(Date.now()-864e5);
 const [t,g]=await Promise.all([ACCT.sb.from("oc_trips").select("id,owner,spot_id,spot_name,sp,day,from_h,to_h,score,note,created_at").gte("day",since).order("day").limit(60),
  ACCT.sb.from("oc_trip_going").select("trip_id,user_id")]);
 ACCT.noTrips=!!(t.error||g.error);if(ACCT.noTrips)return;
 ACCT.trips=t.data||[];const ids=new Set(ACCT.trips.map(x=>x.id));ACCT.going=(g.data||[]).filter(x=>ids.has(x.trip_id))}
const hourTxt=h=>h==null?"":new Date(2000,0,1,h%24).toLocaleTimeString([],{hour:"numeric"});
const tripHours=t=>t.from_h==null?"any time":t.from_h===0&&t.to_h===24?"all day":`${hourTxt(t.from_h)}–${hourTxt(t.to_h)}`;
function tripsHTML(fr){
 if(ACCT.noTrips)return"";
 const me=meId(),today=localDate(),list=(ACCT.trips||[]).filter(t=>t.day>=today);
 const who=id=>id===me?"You":esc(ACCT.names[id]||"a friend");
 const card=t=>{const go=(ACCT.going||[]).filter(g=>g.trip_id===t.id).map(g=>g.user_id),mine=t.owner===me,in_=go.includes(me);
  const names=[mine?null:t.owner,...go].filter(Boolean).filter((v,i,a)=>a.indexOf(v)===i);
  const known=names.filter(id=>id===me||ACCT.names[id]),others=names.length-known.length;
  const goingTxt=(mine?["You"]:[]).concat(known.map(who)).join(", ")+(others?` +${others}`:"");
  const sp=SP[t.sp]?SP[t.sp].name:"",has=DATA&&DATA.spots.some(x=>x.id===t.spot_id);
  return`<div class="ftrip-card"><div class="fhead"><b>${esc(niceDate(t.day))} · ${esc(tripHours(t))}</b><span class="note">${mine?"Your plan":`${who(t.owner)}'s plan`}</span></div>
   <div>${has?`<button type="button" class="linkbtn" data-tripspot="${esc(t.spot_id)}" data-tripsp="${esc(t.sp||"")}">${esc(t.spot_name)}</button>`:esc(t.spot_name)}${sp?` · ${esc(sp)}`:""}${t.score!=null?` · score ${esc(t.score)} when planned`:""}</div>
   ${t.note?`<div class="note">“${esc(t.note)}”</div>`:""}
   <div class="note">Going: ${goingTxt||"no one yet"}</div>
   <div class="row3">${mine?`<button type="button" class="t danger" data-tripcancel="${esc(t.id)}">Cancel trip</button>`:in_?`<button type="button" class="t" data-tripleave="${esc(t.id)}">Can't make it</button>`:`<button type="button" class="t on" data-tripjoin="${esc(t.id)}">I'm in</button>`}</div></div>`};
 return`<h4>Upcoming trips</h4>${list.length?list.map(card).join(""):`<p class="note">${fr.length?"No trips planned. Open a spot and tap <b>Plan a trip</b> to invite your friends.":"Add friends, then plan trips together from any spot's page."}</p>`}`}
function wireTrips(el){
 const act=async(fn,b)=>{b.disabled=true;const {error}=await fn();if(error){b.disabled=false;frMsg("Couldn't change that: "+error.message,true);return}await loadTrips();renderFriends()};
 el.querySelectorAll("[data-tripjoin]").forEach(b=>b.onclick=()=>act(()=>ACCT.sb.from("oc_trip_going").insert({trip_id:b.dataset.tripjoin,user_id:meId()}),b));
 el.querySelectorAll("[data-tripleave]").forEach(b=>b.onclick=()=>act(()=>ACCT.sb.from("oc_trip_going").delete().eq("trip_id",b.dataset.tripleave).eq("user_id",meId()),b));
 el.querySelectorAll("[data-tripcancel]").forEach(b=>b.onclick=()=>{if(!b.classList.contains("confirm")){b.classList.add("confirm");b.textContent="Cancel this trip?";
   setTimeout(()=>{if(b.isConnected){b.classList.remove("confirm");b.textContent="Cancel trip"}},5000);return}
  act(()=>ACCT.sb.from("oc_trips").delete().eq("id",b.dataset.tripcancel),b)});
 el.querySelectorAll("[data-tripspot]").forEach(b=>b.onclick=()=>{const k=b.dataset.tripsp;if(SP[k])sp=k;sel=b.dataset.tripspot;showPanel("fish");pick()});
}
// The plan form: the day (with that day's best 3 hours from the forecast), the hours and a short note
function openTripPlan(spotId){
 const spot=DATA&&DATA.spots.find(x=>x.id===spotId),d=$("tripdlg");if(!spot||!d)return;
 const f=FC&&FC.spots&&FC.spots[spot.id],fish=sp,days=[];
 for(let i=0;i<8;i++){const d0=new Date();d0.setHours(0,0,0,0);d0.setDate(d0.getDate()+i);const t0=d0.getTime();
  const w=f?pickWindow(fcHours(spot,fish,f,t0,t0+864e5-1)):null;
  days.push({k:ymd(t0-d0.getTimezoneOffset()*6e4),n:i===0?"Today":i===1?"Tomorrow":d0.toLocaleDateString([],{weekday:"long",month:"short",day:"numeric"}),w})}
 const winOpt=w=>w?{f:new Date(w.from).getHours(),t:Math.min(24,new Date(w.to).getHours()||24),v:w.v}:null;
 const draw=()=>{const di=+($("tpday")?$("tpday").value:0)||0,D=days[di],W=winOpt(D.w);
  $("tphours").innerHTML=(W?`<option value="${W.f}-${W.t}">Best fishing: ${hourTxt(W.f)}–${hourTxt(W.t)} (${W.v})</option>`:"")+
   [["5-10","Morning (5–10 AM)"],["10-14","Midday (10 AM–2 PM)"],["14-19","Afternoon (2–7 PM)"],["18-24","Evening and night (6 PM on)"],["0-24","All day"]].map(([v,l])=>`<option value="${v}">${l}</option>`).join("")};
 d.querySelector("#tpbody").innerHTML=`<p><b>${esc(SP[fish]?.name||"")}</b> at <b>${esc(spot.name)}</b></p>
  <label>Day<select id="tpday">${days.map((D,i)=>`<option value="${i}">${esc(D.n)}${D.w?` · best ${D.w.v}`:""}</option>`).join("")}</select></label>
  <label>Hours<select id="tphours"></select></label>
  <label>Note for friends <span class="note">(optional)</span><input id="tpnote" maxlength="140" placeholder="e.g. Leaving the Cocodrie launch at 5:30, room for one more"></label>
  <p class="note">All your friends will see this plan and who's going. They never see your saved spots unless you share them.</p>
  <div class="row3"><button type="button" class="t on" id="tpsave">Share with friends</button><button type="button" class="t" id="tpclose">Cancel</button></div><div class="msg" id="tpmsg"></div>`;
 draw();$("tpday").onchange=draw;$("tpclose").onclick=()=>d.close();d.onclick=e=>{if(e.target===d)d.close()};
 $("tpsave").onclick=async()=>{const D=days[+$("tpday").value||0],[a,b]=$("tphours").value.split("-").map(Number),m=$("tpmsg"),btn=$("tpsave");
  btn.disabled=true;m.className="msg";m.textContent="Sharing…";
  const row={owner:meId(),spot_id:spot.id,spot_name:String(spot.name).slice(0,60),sp:/^[a-z]{2,20}$/.test(fish)?fish:null,day:D.k,from_h:a,to_h:b,
   score:D.w?Math.max(0,Math.min(100,Math.round(D.w.v))):null,note:($("tpnote").value||"").trim().slice(0,140)||null};
  const {error}=await ACCT.sb.from("oc_trips").insert(row);
  if(error){btn.disabled=false;m.className="msg err";m.textContent=/row-level security/i.test(error.message)?"You already have 10 upcoming trips. Cancel one first.":"Couldn't share it: "+error.message;return}
  ocEvent("trip:planned");await loadTrips();d.close();showPanel("friends");renderFriends();frMsg("Trip shared with your friends.")};
 if(d.showModal)d.showModal();else d.setAttribute("open","")}
document.addEventListener("click",e=>{const b=e.target.closest("[data-plantrip]");if(b)openTripPlan(b.dataset.plantrip)});
// An invite link is map.html#add/<username>: it opens Friends, ready to send that person a request
const INV_KEY="oc-invite";
function pendingInvite(){try{const n=sessionStorage.getItem(INV_KEY);return n&&UNAME_RE.test(n)?n:null}catch(e){return null}}
function takeInvite(){const inv=/^#add\/([A-Za-z0-9_]{3,20})$/.exec(location.hash||"");if(!inv)return false;
 try{sessionStorage.setItem(INV_KEY,inv[1].toLowerCase())}catch(e){}try{history.replaceState(null,"",location.pathname+location.search)}catch(e){}
 ocEvent("friends:invite-open");setTimeout(()=>{showPanel("friends");if(acctCfg()&&!ACCT.sb)acctStart().then(()=>renderFriends())},300);return true}
function clearInvite(){try{sessionStorage.removeItem(INV_KEY)}catch(e){}}
async function shareInvite(btn){const u=ACCT.profile&&ACCT.profile.username;if(!u)return;
 const url=location.origin+location.pathname+"#add/"+u,text=`Add me on OceanCast, the Louisiana fishing forecast. My username is ${u}.`;
 try{if(navigator.share){await navigator.share({title:"OceanCast",text,url});ocEvent("friends:invite");return}}catch(e){if(e&&e.name==="AbortError")return}
 try{await navigator.clipboard.writeText(text+" "+url);frMsg("Invite link copied. Paste it in a text to your friend.")}catch(e){frMsg("Send your friend this link: "+url)}
 ocEvent("friends:invite")}
// Recent trips your friends shared (only what each chose to share: fish, spot, date, result, score)
function feedHTML(){
 const cut=ymd(Date.now()-30*864e5),rows=[];
 for(const f of ACCT.fdata)for(const L of Array.isArray(f.catches)?f.catches:[])if(L&&/^\d{4}-\d\d-\d\d$/.test(L.date)&&L.date>=cut)rows.push({...L,who:f.username,f});
 if(!ACCT.fdata.some(f=>Array.isArray(f.catches)))return"";
 rows.sort((a,b)=>b.date.localeCompare(a.date));
 const spotOf=L=>{const s=DATA&&DATA.spots.find(x=>x.id===L.spot&&!x.user);if(s)return s.name;const m=(Array.isArray(L.f.spots)?L.f.spots:[]).find(x=>x.id===L.spot);return m?m.name:"one of their spots"};
 const verb=r=>r==="caught"?`<span class="res caught">Caught</span>`:r==="slow"?`<span class="res slow">Slow</span>`:`<span class="res">Nothing</span>`;
 return`<h4>Recent from friends</h4>${rows.length?`<div class="ffeed">${rows.slice(0,12).map(L=>`<div class="fact"><b>${esc(L.who)}</b> ${verb(L.result)} ${esc(SP[L.sp]?.name||L.sp||"")} at ${esc(spotOf(L))}
  <span class="note">${esc(niceDate(L.date))}${L.scoreAtLog!=null?` · score that day ${esc(L.scoreAtLog)}`:""}</span></div>`).join("")}</div>`
  :`<p class="note">No trips logged by friends in the last 30 days.</p>`}`}
function renderFriends(){
 const el=$("friendsbody");if(!el)return;
 const open=[...el.querySelectorAll("details[open][data-k]")].map(d=>d.dataset.k);
 el.innerHTML=friendsHTML();
 for(const k of open){const d=el.querySelector(`details[data-k="${k}"]`);if(d)d.open=true}   // keep what was expanded
 wireFriends(el);
}
function wireFriends(el){
 const si=$("frsignin");if(si)si.onclick=openAcct;
 const f=$("unameform");if(f)f.onsubmit=async e=>{e.preventDefault();const n=$("unamein").value.trim().toLowerCase(),m=$("unamemsg");
  if(!UNAME_RE.test(n)){m.className="msg err";m.textContent="Use 3 to 20 letters, numbers or _.";return}
  const {error}=await ACCT.sb.from("oc_profiles").insert({user_id:meId(),username:n});
  if(error){m.className="msg err";m.textContent=/duplicate|unique/i.test(error.message)?`${n} is taken. Try another.`:"Couldn't save: "+error.message;return}
  await loadSocial();if($("acctdlg").open)renderAcct()};
 const sh=async()=>{const m=$("shmsg"),v={share_spots:$("shspots").checked,share_catches:$("shcatch").checked};m.className="msg";m.textContent="Saving…";
  const {error}=await ACCT.sb.from("oc_profiles").update(v).eq("user_id",meId());
  if(error){m.className="msg err";m.textContent="Couldn't save: "+error.message;return}
  Object.assign(ACCT.profile,v);acctUI();renderFriends();
  const m2=$("shmsg");if(m2)m2.textContent="Saved. Friends you haven't set individually now get this."};
 if($("shspots")){$("shspots").onchange=sh;$("shcatch").onchange=sh}
 const ff=$("frform");if(ff)ff.onsubmit=e=>{e.preventDefault();friendRequest($("frin").value)};
 el.querySelectorAll("[data-invite]").forEach(b=>b.onclick=()=>shareInvite(b));
 const ma=el.querySelector("[data-mapall]");if(ma)ma.onclick=()=>showFriendOnMap(null);
 const is=el.querySelector("[data-invsend]");if(is)is.onclick=async()=>{is.disabled=true;await friendRequest(is.dataset.invsend);clearInvite();renderFriends();frMsg(`Request sent to ${is.dataset.invsend}. You'll be friends once they accept.`)};
 const ik=el.querySelector("[data-invskip]");if(ik)ik.onclick=()=>{clearInvite();renderFriends()};
 wireTrips(el);
 el.querySelectorAll("[data-map]").forEach(b=>b.onclick=()=>showFriendOnMap(b.dataset.map));
 el.querySelectorAll("[data-share]").forEach(cb=>cb.onchange=async()=>{
  const id=cb.dataset.share,box=cb.closest(".fcols"),v={owner:meId(),viewer:id,
   spots:box.querySelector('[data-what="spots"]').checked,catches:box.querySelector('[data-what="catches"]').checked};
  box.querySelectorAll("[data-share]").forEach(x=>x.disabled=true);
  const {error}=await ACCT.sb.from("oc_shares").upsert(v);
  if(error){frMsg(ACCT.noShares?"Per-friend sharing isn't switched on yet: the site owner needs to run the newest supabase/setup.sql. Use Default sharing below for now.":"Couldn't save that: "+error.message,true);cb.checked=!cb.checked;box.querySelectorAll("[data-share]").forEach(x=>x.disabled=false);return}
  ACCT.shares[id]=v;renderFriends()});
 el.querySelectorAll("[data-reset]").forEach(b=>b.onclick=async()=>{
  const {error}=await ACCT.sb.from("oc_shares").delete().eq("owner",meId()).eq("viewer",b.dataset.reset);
  if(error){frMsg("Couldn't change that: "+error.message,true);return}
  delete ACCT.shares[b.dataset.reset];renderFriends()});
 el.querySelectorAll("[data-acc]").forEach(b=>b.onclick=async()=>{b.disabled=true;
  const {error}=await ACCT.sb.from("oc_friends").update({status:"accepted"}).eq("requester",b.dataset.acc).eq("addressee",meId());
  if(error){b.disabled=false;frMsg("Couldn't accept: "+error.message,true);return}
  await loadSocial()});
 el.querySelectorAll("[data-del]").forEach(b=>b.onclick=async()=>{
  if(b.classList.contains("danger")&&!b.classList.contains("confirm")){b.classList.add("confirm");b.textContent="Remove friend?";
   setTimeout(()=>{if(b.isConnected){b.classList.remove("confirm");b.textContent="Remove"}},5000);return}
  b.disabled=true;const o=b.dataset.del,me=meId();
  const {error}=await ACCT.sb.from("oc_friends").delete().or(`and(requester.eq.${me},addressee.eq.${o}),and(requester.eq.${o},addressee.eq.${me})`);
  if(error){b.disabled=false;frMsg("Couldn't change that: "+error.message,true);return}
  await ACCT.sb.from("oc_shares").delete().eq("owner",me).eq("viewer",o);    // a fresh start if you re-friend later
  delete ACCT.shares[o];await loadSocial()});
}
function showPanel(k){
 closeSheet();if(k!=="fish")ocEvent("tab:"+k);
 document.querySelectorAll(".panel-tabs [data-panel],#bnav [data-panel]").forEach(b=>b.classList.toggle("on",b.dataset.panel===k));
 for(const p of ["fish","log","friends"])$("panel-"+p).hidden=p!==k;
 {const m=$("main");if(m)m.dataset.panel=k}      // Today's cards (best bets, saved spots, alerts) only on Today
 if(k==="log"){renderLog();const a=$("logSp"),b=$("logSpot");if(a&&!a.dataset.touched&&SP[sp])a.value=sp;if(b&&!b.dataset.touched&&sel)b.value=sel}
 else if(k==="friends"){renderFriends();if(ACCT.user&&ACCT.social!=="busy")loadSocial()}
 else render();      // scores may have changed with personal tuning
}
function socialHTML(){
 if(ACCT.social!=="ok"||!ACCT.profile)return`<div class="sec"><h4>Friends</h4><p class="note">${ACCT.social==="err"?esc(ACCT.smsg):"Pick a username in the Friends tab to start adding friends."}</p>
  <button class="t" type="button" id="gofriends">Open Friends</button></div>`;
 const n=ACCT.links.filter(r=>r.status==="accepted").length,req=ACCT.links.filter(r=>r.status==="pending"&&r.addressee===meId()).length;
 return`<div class="sec"><h4>Friends</h4><p class="note">${n} friend${n===1?"":"s"}${req?` · <b>${req} request${req>1?"s":""} waiting</b>`:""}. Add friends and choose what each one sees in the Friends tab.</p>
  <button class="t" type="button" id="gofriends">Open Friends</button></div>`;
}
function signinOptsHTML(u){
 const synth=isSynthEmail(u.email);
 return`<details class="sec"><summary><h4 style="display:inline">Password and email</h4></summary>
  ${synth?`<p class="note">Add an email so you can reset a forgotten password. After that you sign in with the email (and your password).</p>
   <form id="emform" class="inline"><input type="email" id="emin" autocomplete="email" placeholder="you@example.com" aria-label="Email" required><button class="t" type="submit">Add email</button></form>`
   :`<p class="note">Email on this account: <b>${esc(u.email||"")}</b></p>`}
  <form id="pwform" class="inline"><input type="password" id="pwin" autocomplete="new-password" minlength="8" placeholder="New password (8+ characters)" aria-label="New password" required><button class="t" type="submit">${synth?"Change":"Set"} password</button></form>
  <div class="msg" id="pwmsg"></div></details>`;
}
function wireSignedIn(){
 const g=$("gofriends");if(g)g.onclick=()=>{$("acctdlg").close();showPanel("friends");$("panel-friends").scrollIntoView({behavior:"smooth",block:"start"})};
 const ef=$("emform");if(ef)ef.onsubmit=async e=>{e.preventDefault();const m=$("pwmsg"),em=$("emin").value.trim();m.className="msg";m.textContent="Sending…";
  const {error}=await ACCT.sb.auth.updateUser({email:em},{emailRedirectTo:location.origin+location.pathname});
  if(error){m.className="msg err";m.textContent="Couldn't add the email: "+error.message;return}
  m.textContent=`Check ${em} for a confirmation link. Until you open it, keep signing in with your username.`};
 $("pwform").onsubmit=async e=>{e.preventDefault();const m=$("pwmsg"),pw=$("pwin").value;m.className="msg";m.textContent="Saving…";
  const {error}=await ACCT.sb.auth.updateUser({password:pw});
  if(error){m.className="msg err";m.textContent="Couldn't change the password: "+error.message;return}
  $("pwin").value="";m.textContent="Password saved."};
}
// ---- Bot check (Cloudflare Turnstile) on sign-in, sign-up, email links and password resets ----
// Off until config.js has turnstileSiteKey AND Supabase has CAPTCHA protection switched on (README, "Accounts").
// Turnstile's script can't be pinned to a fingerprint (Cloudflare updates it in place), so it is only
// loaded when a signed-out form is open, and the security policy only allows Cloudflare's Turnstile folder.
const CAP={key:"",tok:null,id:null};
const capKey=()=>{const k=String(((window.OC_CONFIG||{}).turnstileSiteKey)||"").trim();return /^[\w-]{10,80}$/.test(k)?k:""};
const capBox=()=>capKey()?`<div class="capbox" id="capbox" aria-label="Bot check"></div>`:"";
async function capInit(){
 const el=$("capbox");CAP.tok=null;CAP.id=null;if(!el)return;
 if(!window.turnstile)await loadScript("https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit");
 if(!window.turnstile||!el.isConnected){el.textContent="The bot check couldn't load (offline?). Try again in a moment.";return}
 CAP.id=window.turnstile.render(el,{sitekey:capKey(),theme:document.documentElement.dataset.theme==="dark"?"dark":"light",
  callback:t=>{CAP.tok=t},"expired-callback":()=>{CAP.tok=null},"error-callback":()=>{CAP.tok=null}})}
// The token for one sign-in attempt, or false (with a message) if the check isn't done yet. Tokens work once.
function capToken(msg){if(!capKey())return undefined;if(CAP.tok)return CAP.tok;msg("One moment: finish the bot check above the button.",true);return false}
function capUsed(){CAP.tok=null;try{if(window.turnstile&&CAP.id!=null)window.turnstile.reset(CAP.id)}catch(e){}}
function signedOutHTML(){
 const tab=(k,l)=>`<button type="button" class="t${ACCT.mode===k?" on":""}" data-mode="${k}" aria-pressed="${ACCT.mode===k}">${l}</button>`;
 const tabs=`<div class="atabs" role="group" aria-label="How to sign in">${tab("signin","Sign in")}${tab("signup","Create account")}${tab("link","Email link")}</div>`;
 const why=`<ul class="why"><li>Your saved spots, pins and catch log on every device</li><li>Friends: share spots and catches with people you choose</li><li>Your settings: theme, map, boat size</li></ul>`;
 if(ACCT.mode==="signup")return tabs+why+`<form id="upform" autocomplete="on">
  <input id="upname" autocomplete="username" autocapitalize="none" maxlength="20" placeholder="Username" aria-label="Username" required>
  <input type="password" id="uppw" autocomplete="new-password" minlength="8" placeholder="Password (8+ characters)" aria-label="Password" required>
  ${capBox()}<button class="t primary" type="submit">Create account</button></form>
  <div class="msg" id="acctmsg">No email needed. You can add one later for password resets. Anything already saved on this device is added to your account.</div>`;
 if(ACCT.mode==="link")return tabs+`<p>We email you a sign-in link. No password.</p><form id="acctform"><input type="email" id="acctemail" required autocomplete="email" placeholder="you@example.com" aria-label="Email address">
  ${capBox()}<button class="t primary" type="submit">Email me a sign-in link</button></form>
  <div class="msg" id="acctmsg">Anything already saved on this device is added to your account when you sign in.</div>`;
 return tabs+why+`<form id="inform" autocomplete="on">
  <input id="inid" autocomplete="username" autocapitalize="none" placeholder="Username or email" aria-label="Username or email" required>
  <input type="password" id="inpw" autocomplete="current-password" placeholder="Password" aria-label="Password" required>
  ${capBox()}<button class="t primary" type="submit">Sign in</button></form>
  <div class="row3"><button type="button" class="t" id="forgot">Forgot password?</button></div>
  <div class="msg" id="acctmsg"></div>`;
}
function wireSignedOut(){
 const body=$("acctbody"),msg=(t,err)=>{const m=$("acctmsg");if(m){m.className="msg"+(err?" err":"");m.textContent=t}};
 capInit();
 body.querySelectorAll("[data-mode]").forEach(b=>b.onclick=()=>{ACCT.mode=b.dataset.mode;renderAcct()});
 const inf=$("inform");if(inf)inf.onsubmit=async e=>{e.preventDefault();const id=$("inid").value.trim(),pw=$("inpw").value;msg("Signing in…");
  const ct=capToken(msg);if(ct===false)return;
  const {error}=await ACCT.sb.auth.signInWithPassword({email:loginEmail(id),password:pw,options:{captchaToken:ct}});capUsed();
  if(error)msg(/confirm/i.test(error.message)?"This account isn't confirmed yet. Open the link in the confirmation email first."
   :`Wrong ${id.includes("@")?"email":"username"} or password.${id.includes("@")?"":" If you've added an email to your account, sign in with that email."}`,true)};
 const fg=$("forgot");if(fg)fg.onclick=async()=>{const id=($("inid").value||"").trim();
  if(!id.includes("@")){msg("Type the email you added to your account above, then press Forgot password again. Accounts without an email can't reset a password; make a new account instead.",true);return}
  const ct=capToken(msg);if(ct===false)return;
  msg("Sending…");const {error}=await ACCT.sb.auth.resetPasswordForEmail(id,{redirectTo:location.origin+location.pathname,captchaToken:ct});capUsed();
  msg(error?"Couldn't send the reset email: "+error.message:`If ${id} has an account, a reset link is on its way. Open it on this device.`,!!error)};
 const upf=$("upform");if(upf)upf.onsubmit=async e=>{e.preventDefault();const n=$("upname").value.trim().toLowerCase(),pw=$("uppw").value;
  if(!UNAME_RE.test(n)){msg("Usernames are 3 to 20 letters, numbers or _ (no spaces).",true);return}
  const ct=capToken(msg);if(ct===false)return;
  msg("Creating your account…");
  const free=await ACCT.sb.rpc("oc_username_free",{name:n});
  // Past today's limit of name checks the sign-up goes ahead anyway: it refuses a taken name by itself
  if(free.error&&!/too many/i.test(free.error.message||"")){msg("Accounts with usernames aren't set up yet: the site owner needs to run the newest supabase/setup.sql.",true);return}
  if(free.data===false){msg(`${n} is taken. Try another.`,true);return}
  const {data,error}=await ACCT.sb.auth.signUp({email:loginEmail(n),password:pw,options:{data:{username:n},captchaToken:ct}});capUsed();
  if(error){msg(/registered|exists/i.test(error.message)?`${n} is taken. Try another.`:/password/i.test(error.message)?error.message:"Couldn't create the account: "+error.message,true);return}
  if(!data.session)msg("The account was made but can't sign in yet: in Supabase, turn off Authentication → Sign In / Providers → Email → Confirm email (see README).",true)};
 const lf=$("acctform");if(lf)lf.onsubmit=async e=>{e.preventDefault();const em=$("acctemail").value.trim();const ct=capToken(msg);if(ct===false)return;msg("Sending…");
  const {error}=await ACCT.sb.auth.signInWithOtp({email:em,options:{emailRedirectTo:location.origin+location.pathname,captchaToken:ct}});capUsed();
  if(error)msg(/rate|limit|seconds/i.test(error.message)?"Too many sign-in emails right now. Wait a minute and try again.":"Couldn't send the link: "+error.message,true);
  else msg(`Check ${em} for a link from OceanCast (look in spam too) and open it on this device.`)};
}
function renderAcct(){
 const el=$("acctbody"),u=ACCT.user;if(!el)return;
 if(!ACCT.sb){el.innerHTML=`<p>${esc(ACCT.msg||"Loading…")}</p>`;return}
 if(u&&ACCT.recovery){
  el.innerHTML=`<p>Choose a new password.</p><form id="rcform"><input type="password" id="rcpw" autocomplete="new-password" minlength="8" placeholder="New password (8+ characters)" aria-label="New password" required>
   <button class="t primary" type="submit">Save new password</button></form><div class="msg" id="acctmsg"></div>`;
  $("rcform").onsubmit=async e=>{e.preventDefault();const {error}=await ACCT.sb.auth.updateUser({password:$("rcpw").value}),m=$("acctmsg");
   if(error){m.className="msg err";m.textContent="Couldn't save: "+error.message;return}
   ACCT.recovery=false;renderAcct()};
  return;
 }
 if(!u){el.innerHTML=signedOutHTML();wireSignedOut();return}
 const when=ACCT.last?new Date(ACCT.last).toLocaleTimeString([],{hour:"numeric",minute:"2-digit"}):null;
 const who=ACCT.profile?ACCT.profile.username:isSynthEmail(u.email)?u.email.split("@")[0]:(u.email||"");
 el.innerHTML=`<div class="who">Signed in as <b>${esc(who)}</b>${ACCT.profile&&u.email&&!isSynthEmail(u.email)?` <span class="note">(${esc(u.email)})</span>`:""}</div>
  <p>${ACCT.state==="err"?`<span style="color:var(--r)">${esc(ACCT.msg)}</span>`:ACCT.state==="busy"?"Saving…":when?`Everything is saved to your account (last saved ${when}).`:"Everything is saved to your account."}</p>
  ${socialHTML()}${signinOptsHTML(u)}
  <p class="note">Saved spots, your own pins, the catch log and settings sync automatically. If two devices change the same thing at once, the last one saved wins.</p>
  <button class="t" type="button" id="acctstats" hidden>Site stats</button>
  <div class="row3"><button class="t" type="button" id="acctsync">Sync now</button><button class="t" type="button" id="acctout">Sign out</button><button class="t danger" type="button" id="acctdel">Delete account</button></div>
  <div class="msg">Signing out removes your spots and catches from this device. They stay in your account.</div>`;
 wireSignedIn();
 // The site owner (listed in oc_admins) gets a Site stats button
 const sb=$("acctstats");if(sb){sb.onclick=openStats;
  if(ACCT.admin===true)sb.hidden=false;
  else if(ACCT.admin===undefined){ACCT.admin=null;ACCT.sb.rpc("oc_am_admin").then(r=>{ACCT.admin=r.data===true;const b=$("acctstats");if(b&&ACCT.admin)b.hidden=false},()=>{ACCT.admin=false})}}
 $("acctsync").onclick=async()=>{clearTimeout(ACCT.timer);await acctPull();await loadSocial();renderAcct()};
 $("acctout").onclick=async()=>{clearTimeout(ACCT.timer);ACCT.admin=undefined;
  // Unsaved changes are saved first; if that fails, signing out would delete them from this device, so ask
  if(isDirty()||ACCT.state==="busy"||ACCT.state==="err"){await acctPush();
   if(isDirty()&&!confirm("Your latest changes couldn't be saved to your account (offline?). Signing out removes them from this device. Sign out anyway?")){renderAcct();return}}
  const uid=ACCT.user&&ACCT.user.id;await ACCT.sb.auth.signOut();ACCT.user=null;clearSocial();applyBlob({},PERSONAL_KEYS);
  try{localStorage.removeItem("oc-owner");if(uid)localStorage.removeItem("oc-dirty-"+uid)}catch(e){}acctUI();renderAcct()};
 $("acctdel").onclick=async e=>{const b=e.currentTarget;
  if(!b.classList.contains("confirm")){b.classList.add("confirm");b.textContent="Delete everything?";setTimeout(()=>{if(b.isConnected){b.classList.remove("confirm");b.textContent="Delete account"}},5000);return}
  b.disabled=true;const {error}=await ACCT.sb.rpc("oc_delete_me");
  if(error){b.disabled=false;b.textContent="Delete account";ACCT.msg="Couldn't delete the account: "+error.message;ACCT.state="err";renderAcct();return}
  try{localStorage.removeItem("oc-merged-"+ACCT.user.id)}catch(x){}
  await ACCT.sb.auth.signOut();ACCT.user=null;clearSocial();applyBlob({},PERSONAL_KEYS);acctUI();
  $("acctbody").innerHTML=`<p>Your account and everything saved in it have been deleted.</p>`};
}
(()=>{const w=$("welcome");if(!w)return;let seen=false;try{seen=localStorage.getItem("oc-welcomed")==="1"||localStorage.getItem("oc-setup")==="1"}catch(e){}
 const ws=$("wspecies");if(ws)ws.textContent=Object.keys(SP).length;
 const ab=$("aboutlink");if(ab)ab.onclick=()=>{w.hidden=false;if(innerWidth<900)showPanel("fish");w.scrollIntoView({behavior:"smooth",block:"center"})};
 w.hidden=true;$("welcomeok").onclick=()=>{w.hidden=true;try{localStorage.setItem("oc-welcomed","1")}catch(e){}}})();
initAccounts();
// ---- Theme: automatic (follows the device), light or dark ----
// Feather "settings" icon (MIT licence)
const GEAR_ICON='<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>';
function boatMode(){try{return localStorage.getItem("oc-boatmode")==="1"}catch(e){return false}}
function setBoatMode(on){try{if(on)localStorage.setItem("oc-boatmode","1");else localStorage.removeItem("oc-boatmode")}catch(e){}
 document.documentElement.classList.toggle("boat",on);if(MAP)setTimeout(()=>MAP.invalidateSize(),50)}
function drawAppear(){const t=themePref();document.querySelectorAll("#appear [data-theme-v]").forEach(x=>{const on=x.dataset.themeV===t;x.classList.toggle("on",on);x.setAttribute("aria-checked",on)});
 const c=$("boatchk");if(c)c.checked=boatMode()}
function toggleAppear(show,fromBack){const m=$("appear"),b=$("themebtn");if(!m)return;const open=show??m.hidden;if(open===!m.hidden)return;
 if(open){drawAppear();const r=b.getBoundingClientRect();m.style.top=(r.bottom+8)+"px";const w=Math.min(320,innerWidth-16);m.style.right=Math.max(8,Math.min(innerWidth-r.right,innerWidth-w-8))+"px"}   // the panel is hidden here, so use its CSS width
 m.hidden=!open;b.setAttribute("aria-expanded",open);if(open)(m.querySelector("[data-theme-v].on")||m.querySelector("button")).focus();
 if(open)ovlPush("settings",()=>toggleAppear(false,true));else if(!fromBack)ovlPop("settings")}
function themePref(){try{const t=localStorage.getItem("oc-theme");return t==="light"||t==="dark"||t==="auto"?t:"light"}catch(e){return"light"}}
function applyTheme(t){
 const r=document.documentElement;if(!r||!r.dataset)return;if(t==="auto")delete r.dataset.theme;else r.dataset.theme=t;
 const dark=t==="dark"||(t==="auto"&&!(window.matchMedia&&matchMedia("(prefers-color-scheme: light)").matches));
 const m=document.querySelector('meta[name="theme-color"]');if(m)m.content=dark?"#081017":"#ffffff";
 const b=$("themebtn");if(b){const lbl={auto:"Theme: automatic (follows your device)",light:"Theme: light",dark:"Theme: dark"}[t];b.innerHTML=GEAR_ICON;b.title="Settings ("+lbl.toLowerCase()+", setup, boat mode)";b.setAttribute("aria-label","Settings")}
}
function initTheme(){
 applyTheme(themePref());
 // The theme button opens a small Appearance menu: theme, plus boat mode (bigger, higher contrast)
 const b=$("themebtn");if(b){b.setAttribute("aria-haspopup","true");b.setAttribute("aria-expanded","false");b.onclick=e=>{e.stopPropagation();toggleAppear()}}
 const m=$("appear");if(m){m.onclick=e=>{const t=e.target.closest("[data-theme-v]");if(t){const n=t.dataset.themeV;try{localStorage.setItem("oc-theme",n)}catch(x){}applyTheme(n);drawAppear()}};
  $("boatchk").onchange=e=>{setBoatMode(e.target.checked)}}
 document.addEventListener("click",e=>{const m=$("appear");if(m&&!m.hidden&&!e.target.closest("#appear"))toggleAppear(false)});
 document.addEventListener("keydown",e=>{if(e.key==="Escape"&&$("appear")&&!$("appear").hidden){toggleAppear(false);$("themebtn").focus()}});
 if(window.matchMedia)try{matchMedia("(prefers-color-scheme: light)").addEventListener("change",()=>{if(themePref()==="auto")applyTheme("auto")})}catch(e){}
}
initTheme();
let OFF_STATE=false,OFF_T=0;
function setOffline(on){const el=$("offline");if(!el)return;
 if(!on){clearTimeout(OFF_T);el.hidden=true;OFF_STATE=false;showAge();return}
 if(OFF_STATE)return;      // already said so (a later reload while offline doesn't bring it back)
 OFF_STATE=true;el.hidden=false;showAge();
 el.onclick=()=>{el.hidden=true};
 if(innerWidth<900)OFF_T=setTimeout(()=>{el.hidden=true},6000)}
// ---- Instant start: the last good latest.json is kept on the device. On the next visit the page shows it
// straight away (labelled as saved), then swaps in fresh data. Also how the iPhone app works offline.
const LATEST_KEY="oc-latest-saved";
function readSaved(){try{const d=JSON.parse(localStorage.getItem(LATEST_KEY)||"null");return d&&Array.isArray(d.spots)&&d.spots.length?d:null}catch(e){return null}}
function writeSaved(d){try{localStorage.setItem(LATEST_KEY,JSON.stringify(d))}catch(e){}}
let FRESH=null,FROM_SAVED=false;
const LOAD_TIMEOUT=20000;let REFRESH_FAILED=false;
// "Updated 12 min ago" in the header pill and on the map; refreshed every minute so it never goes stale.
function showAge(){
 if(!DATA)return;const age=(Date.now()-new Date(DATA.generated))/3600000,old=age>3;
 const off=navigator.onLine===false;
 $("status").innerHTML=(off?`<b>Offline</b> · `:"")+(FROM_SAVED?`Saved ${ago(DATA.generated)}${off?"":" · updating…"}`:`<span class="st-long">Updated </span>${ago(DATA.generated)}`)+(old?` · <span style="color:var(--r)">over 3 hours old</span>`:"")
  +(REFRESH_FAILED&&!off?` · <span style="color:var(--o)">couldn't refresh</span>`:"");
 const c=$("agechip");if(c){c.hidden=false;c.classList.toggle("old",old);c.textContent=old?`Scores are ${Math.round(age)} h old`:`Updated ${ago(DATA.generated)}`}
}
setInterval(showAge,60000);
function showLoadErr(why){
 $("status").innerHTML=`<span style="color:var(--r)">Couldn't load the latest scores</span>`;
 const el=$("loaderr");if(!el)return;$("main").hidden=false;
 el.innerHTML=`<h3>Couldn't load the latest scores</h3><p class="note">${esc(why)} Check your connection and try again.</p><button type="button" class="t on" id="retryload">Try again</button>`;
 el.hidden=false;$("retryload").onclick=()=>{el.hidden=true;$("status").textContent="Loading…";load(false)};
}
async function load(isRefresh){
 const sk=$("skeleton");
 if(!isRefresh&&!DATA){document.body.classList.add("loading");$("main").hidden=false;if(sk)sk.hidden=false}
 if(isRefresh)$("status").textContent="Refreshing…";
 {const le=$("loaderr");if(le)le.hidden=true}
 try{
  let d=null;
  if(isRefresh&&FRESH){d=FRESH;FRESH=null}
  else{
   const ctl=typeof AbortController==="function"?new AbortController():null,tmo=setTimeout(()=>{if(ctl)ctl.abort()},LOAD_TIMEOUT);
   const net=fetch(dataPath("latest.json")+"?t="+Date.now(),ctl?{signal:ctl.signal}:{}).finally(()=>clearTimeout(tmo)).then(r=>{if(!r.ok)throw new Error(r.status);return r.json()})
    .then(x=>{if(!x||!Array.isArray(x.spots)||!x.spots.length)throw new Error("empty");return x});
   const saved=!isRefresh&&!DATA?readSaved():null;
   if(saved){
    // Give the network a moment; if it's slower, show the saved scores now and swap when it arrives
    d=await Promise.race([net,new Promise(r=>setTimeout(()=>r(null),1200))]).catch(()=>null);
    if(!d){d=saved;FROM_SAVED=true;
     net.then(x=>{FRESH=x;load(true)}).catch(()=>{FROM_SAVED=false;REFRESH_FAILED=true;showAge()})}
   }else d=await net;
  }
  if(!d||!Array.isArray(d.spots)||!d.spots.length)throw new Error("empty");
  if(!DATA&&!sel&&!location.hash){const f=getMyFish()[0];if(f&&SP[f])sp=f}
  deepClean(d);          // feed text is shown in many places; make sure none of it can carry markup
  if(isRefresh)FROM_SAVED=false;
  if(!FROM_SAVED)writeSaved(d);           // only fresh downloads replace the saved copy
  DATA=d;
  setOffline(!navigator.onLine);
 }catch(e){
  if(DATA)setOffline(true);   // with nothing saved there are no "last saved readings" to show
  if(!DATA){
   showLoadErr(navigator.onLine?(e&&e.name==="AbortError"?"The connection is too slow right now.":"The data server didn't answer."):"You appear to be offline, and no saved scores are on this device yet.");
   if(sk)sk.hidden=true;document.body.classList.remove("loading");
   return;
  }
  // keep showing previous DATA when refresh fails
 }
 if(!isRefresh||!FROM_SAVED)REFRESH_FAILED=false;
 showAge();
 tropBanner();
 // No setup pop-up on arrival: people look around first. Once they've opened a few spots, spent a couple of
 // minutes, or come back another day, a small card on Today offers it (offerHTML).
 if(!isRefresh&&!isSetupDone())setTimeout(()=>{SETUP_TIMER=true;renderBestBets()},SETUP_AFTER_MS);
 if(!isRefresh){
  $("tabs").onclick=e=>{const b=e.target.closest("button");if(!b)return;if(b.dataset.all)openPicker();else if(b.dataset.k)setSpecies(b.dataset.k)};
  $("spbar").onclick=e=>{if(e.target.closest("#sppick"))openPicker()};
   $("favs").onclick=savedClick;
  $("ranks").onclick=e=>{
   const favBtn=e.target.closest("[data-fav]");
   if(favBtn){e.stopPropagation();toggleFav(favBtn.dataset.fav);return}
   if(e.target.closest("[data-rankall]")){RANK_ALL=!RANK_ALL;render();return}
   const d=e.target.closest(".rank");if(d){sel=d.dataset.id;pick()}
  };
  $("ranks").onkeydown=e=>{
   if((e.key==="Enter"||e.key===" ")&&e.target.classList.contains("rank")){e.preventDefault();sel=e.target.dataset.id;pick()}
  };
  $("logExport").onclick=()=>{exportLogs();try{localStorage.setItem("oc-lastbackup",String(Date.now()))}catch(e){}backupNote()};backupNote();
  $("logImportBtn").onclick=()=>$("logImport").click();
  $("logImport").onchange=e=>{const f=e.target.files[0];if(f)importLogs(f);e.target.value=""};
  addEventListener("hashchange",()=>{if(takeInvite())return;if(location.hash==="#tropical")showTropical();else if(location.hash==="#stats")openStats();else if(readHash())render()});
  $("detail").onclick=e=>{const favBtn=e.target.closest("[data-fav]");if(favBtn){e.stopPropagation();toggleFav(favBtn.dataset.fav)}};
  $("refresh").onclick=()=>load(true);
  // Panel switch: Today, My catches, Friends
  document.querySelectorAll(".panel-tabs [data-panel]").forEach(btn=>{btn.onclick=()=>showPanel(btn.dataset.panel)});
  // Bottom bar on phones: switch section and bring it into view under the map
  document.querySelectorAll("#bnav [data-panel]").forEach(btn=>{btn.onclick=()=>{setMapFull(false);showPanel(btn.dataset.panel);
   const el=$("panel-"+btn.dataset.panel),y=el.getBoundingClientRect().top+scrollY-($("mapcard").hidden||document.body.classList.contains("nomap")?70:innerHeight*.30);
   scrollTo({top:Math.max(0,y),behavior:"smooth"})}});
  document.querySelector('#bnav [data-nav="map"]').onclick=()=>{closeSheet();if(document.body.classList.contains("nomap"))setMapHidden(false);setMapFull(!document.body.classList.contains("mapfull"))};
  // Depth preference
  const dIn=$("depthIn");
  try{const saved=localStorage.getItem("la-fish-depth");if(saved!=null&&+saved>0)dIn.value=saved;else if(saved!=null)localStorage.removeItem("la-fish-depth")}catch(e){}
  dIn.onchange=dIn.oninput=()=>{
   const set=dIn.value!==""&&+dIn.value>0;
   try{if(!set)localStorage.removeItem("la-fish-depth");else localStorage.setItem("la-fish-depth",dIn.value)}catch(e){}
   $("depthHint").textContent=!set?"Optional — used for species depth fit":`Scoring with ${dIn.value} ft`;
   render();
  };
  if(dIn.value&&+dIn.value>0)$("depthHint").textContent=`Scoring with ${dIn.value} ft`;
  // Private catch log
  $("lognew").onclick=()=>{logFormOpen(true);const a=$("logSp"),b=$("logSpot");if(a&&!a.dataset.touched&&SP[sp])a.value=sp;if(b&&!b.dataset.touched&&sel)b.value=sel;
   $("logDate").value=localDate();sharePreview();baitHint();$("logwrap").scrollIntoView({behavior:"smooth",block:"start"});const c=$("logForm").querySelector(".resbtns .on");if(c)setTimeout(()=>c.focus({preventScroll:true}),300)};
  $("logCancel").onclick=()=>{logFormOpen(false);$("lognew").focus()};
  $("logSp").addEventListener("change",baitHint);
  $("logForm").querySelector(".resbtns").onclick=e=>{const b=e.target.closest("[data-res]");if(!b)return;
   $("logResult").value=b.dataset.res;b.parentNode.querySelectorAll("[data-res]").forEach(x=>{const on=x===b;x.classList.toggle("on",on);x.setAttribute("aria-checked",on)});sharePreview()};
  $("logPhoto").onchange=()=>{const f=$("logPhoto").files[0],pv=$("logPhotoPrev");pv.innerHTML="";if(!f)return;const u=URL.createObjectURL(f);pv.innerHTML=`<img alt="Selected photo" src="${u}">`};
  for(const id of ["logSp","logSpot"])$(id).addEventListener("change",e=>{e.target.dataset.touched="1"});
  // Anonymous share: keep the "Sends only" line in step with the form, and remember the tick box
  for(const id of ["logSp","logSpot","logDate"])$(id).addEventListener("change",()=>{sharePreview();renderCommunity();renderTune()});
  $("logDate").addEventListener("input",sharePreview);
  $("logShare").onchange=e=>{try{localStorage.setItem(SHARE_KEY,e.target.checked?"1":"0")}catch(x){}};
  // Keeper or not, as soon as a length is typed (from LDWF's limits for that fish and spot)
  const keepNote=()=>{const el=$("logKeep"),spot=DATA.spots.find(x=>x.id===$("logSpot").value),k=$("logSp").value,v=+$("logLen").value,res=keepCheck(k,v,spot);
   el.textContent=res?res.txt:"";el.className="note keepchk"+(res?res.ok?" ok":" no":"")};
  $("logLen").addEventListener("input",keepNote);for(const id of ["logSp","logSpot"])$(id).addEventListener("change",keepNote);
  addEventListener("online",()=>flushReports());
  setTimeout(()=>flushReports(),4000);       // anything saved while there was no signal
  $("logForm").onsubmit=e=>{
   e.preventDefault();ocEvent("catch:logged");
   const spv=$("logSp").value, spotId=$("logSpot").value;
   const spot=DATA.spots.find(s=>s.id===spotId);
   const depthV=$("logDepth").value===""?null:+$("logDepth").value;
   // Only today's conditions are known, so a score and snapshot are stored only for today's date
   const isToday=$("logDate").value===localDate();
   let scoreAtLog=null,snap=null,factors=null,cond=null,na=null,est=null;
   if(spot&&isToday){
    const was=TUNE_ON;TUNE_ON=false;COMM_PLAIN=true;    // store the plain model, not a tuned one
    let r;try{r=score(spv,spot,Date.now(),depthV??userDepth())}finally{TUNE_ON=was;COMM_PLAIN=false}
    if(!r.gate){scoreAtLog=r.total;factors=Object.fromEntries(r.rows.map(x=>[x.k,Math.round(x.v*100)/100]))}
    const C=spot.conditions||{};snap={temp:C.temp,sal:C.sal,wind:C.wind,tide:C.tide,pres:C.pres,clar:C.clar,wave:C.wave,moon:moonLabel(moonPhase())};
    // everything the score used, so this trip can be re-scored when the model improves
    cond=condFor(spot,Date.now(),depthV??userDepth());na=(spot.quality||{}).not_applicable||[];est=(spot.quality||{}).estimated||[];
   }
   const nv=id=>{const v=$(id).value;return v===""||!isFinite(+v)||+v<0?null:+v};
   const photoFile=$("logPhoto").files&&$("logPhoto").files[0];
   const entry={id:Date.now(),sp:spv,spot:spotId,date:$("logDate").value,depth:depthV,result:$("logResult").value,
    lenIn:nv("logLen"),lbs:nv("logLbs"),kept:nv("logKept"),released:nv("logRel"),bait:($("logBait").value||"").trim().slice(0,60),
    notes:($("logNotes").value||"").slice(0,240),scoreAtLog,snap,factors,cond,na,est,photo:!!photoFile,savedAt:new Date().toISOString()};
   // Anonymous community report: only the fish, the big area, the result and how the readings graded
   const shareTo=$("logShare").checked&&!$("anonShare").hidden?shareArea(spot,isToday,factors):null;
   if(shareTo){entry.shared=shareTo;queueReport({sp:spv,region:shareTo,result:entry.result,score:scoreAtLog,factors})}
   const arr=getLogs();arr.push(entry);saveLogs(arr);
   if(!ACCT.user)keepStorage();
   const done=ok=>{const w=ACCT.user?"Saved to your account.":"Saved on this device only."+(storageAtRisk()?" On iPhone, add OceanCast to your Home Screen or download a backup now and then, or Safari may clear it after a week away.":"");
    $("logMsg").textContent=(isToday?w:w+" No model score is stored for past dates.")+(photoFile?(ok?" Photo saved on this device.":" The photo couldn't be saved."):"")
     +(shareTo?` Sharing it anonymously with the ${areaName(shareTo)} area…`:"");
    if(shareTo)flushReports().then(n=>{const m=$("logMsg");if(!m.textContent.includes("anonymously"))return;
     m.textContent=m.textContent.replace(/ Sharing it anonymously.*$/,n.sent?` Shared anonymously with the ${areaName(shareTo)} area. Thank you!`:n.left?" It will be shared anonymously when you're back online.":" It couldn't be shared this time.")});
    for(const id of ["logLen","logLbs","logKept","logRel","logBait","logNotes","logPhoto"])$(id).value="";$("logPhotoPrev").innerHTML="";$("logLen").dispatchEvent(new Event("input"));
    logFormOpen(false);renderLog();const m=$("logMsg");if(m)m.scrollIntoView({behavior:"smooth",block:"center"})};
   if(photoFile)savePhoto(entry.id,photoFile).then(()=>done(true),()=>{const a2=getLogs();const L2=a2.find(x=>x.id===entry.id);if(L2){L2.photo=false;saveLogs(a2)}done(false)});
   else done(true);
  };
 }
 // Community tuning (anonymous catch reports), fetched next to the forecast so the first scores already
 // use it. If it's slow, the scores are drawn without it and redrawn when it arrives.
 const commP=fetch(dataPath("community.json")+"?t="+Math.floor(Date.now()/36e5)).then(r=>r.ok?r.json():null).then(j=>{if(j){setCommunity(deepClean(j));return true}}).catch(()=>{});
 // The 7-day forecast is ten times bigger than the current readings, so scores are drawn first and the
 // outlook, best times and wind and waves fill in when it arrives (on a weak signal that's many seconds).
 FC_WAIT=!FC;
 const fcP=fetch(dataPath("forecast.json")+"?t="+Date.now()).then(r=>r.ok?r.json():null).then(j=>{if(j)FC=deepClean(j)}).catch(()=>{}).finally(()=>{FC_WAIT=false});
 const commLate=await Promise.race([commP.then(()=>false),new Promise(r=>setTimeout(()=>r(true),800))]);
 if(commLate)commP.then(ok=>{if(ok&&DATA&&sel){render();renderLog()}});
 fetch(dataPath("scores-daily.json")+"?t="+Date.now()).then(r=>r.ok?r.json():null).then(j=>{if(j&&typeof j==="object"){DAILY=j;if(DATA&&sel)renderBestBets()}}).catch(()=>{});
 fetch(dataPath("history.json")+"?t="+Date.now()).then(r=>r.ok?r.json():null).then(h=>{if(h&&h.t){HIST=h;if(DATA&&sel)render()}}).catch(()=>{});
 computeTune();
 addMySpots();
 if(!isRefresh)pushDirty();
 LAST_LOAD=Date.now();
 // A link to one spot (home page card, search pages, shared scores) opens its page straight away on phones
 if(!isRefresh)takeInvite();
 const viaLink=!isRefresh&&/^#[a-z]+\/[A-Za-z0-9_-]+$/.test(location.hash||""),linkOK=viaLink&&readHash();
 if(viaLink&&!linkOK){const n=$("linknote");if(n){n.hidden=false;setTimeout(()=>{n.hidden=true},8000)}}   // old or mistyped link
 if(!isRefresh&&location.hash==="#stats")setTimeout(openStats,2000);    // after the sign-in has been restored
 if(!isRefresh&&location.hash==="#tropical")setTimeout(showTropical,300);
 else if(!isRefresh&&!linkOK){          // no link to follow: pick up where you left off, or start with your fish
  const last=getLast(),mine=getMyFish();
  if(last){sp=last.sp;if(DATA.spots.some(s=>s.id===last.sel))sel=last.sel}else if(mine.length)sp=mine[0]}
 if(!sel||!DATA.spots.some(s=>s.id===sel))sel=bestSpotId(sp);
 if(sk)sk.hidden=true;
 document.body.classList.remove("loading");
 $("main").hidden=false;
 if(!MAP)mapInit();
 render();
 if(linkOK){window.OC_LINK=true;if(innerWidth<900)openSheet()}   // mapui.js opens the spot panel on wider screens
 if(MAP)setTimeout(()=>MAP.invalidateSize(),200);
 fcP.then(()=>{if(!FC){if(DATA&&sel)render();return}      // no forecast (offline): stop "Checking wind…", judge on the last readingfor(const x of DATA.spots)if(x.user&&FC.spots&&FC.spots[x.base])FC.spots[x.id]=FC.spots[x.base];   // your own pins use the nearest spot's forecast
  if(DATA&&sel)render()});
}
let LAST_LOAD=0,FC_WAIT=false;
load();
// Data updates hourly: refresh when the app comes back to the screen, and every 20 minutes while open
const STALE_MS=20*60e3;
document.addEventListener("visibilitychange",()=>{if(!document.hidden&&DATA&&Date.now()-LAST_LOAD>STALE_MS)load(true)});
setInterval(()=>{if(!document.hidden&&DATA&&Date.now()-LAST_LOAD>STALE_MS)load(true)},60e3);
addEventListener("online",()=>{setOffline(false);load(true)});
addEventListener("offline",()=>setOffline(true));
// Offline support. If a new version of the app takes over in the first few seconds after opening
// (the usual case right after an update), reload once so the new version shows straight away.
// Later than that, the new version simply applies next time, so nothing typed is lost.
if("serviceWorker"in navigator){const had=!!navigator.serviceWorker.controller,t0=Date.now();let swReloaded=false;
 navigator.serviceWorker.addEventListener("controllerchange",()=>{if(had&&!swReloaded&&Date.now()-t0<15000){swReloaded=true;location.reload()}});
 addEventListener("load",()=>navigator.serviceWorker.register("sw.js").then(r=>{try{r.update()}catch(e){}}).catch(()=>{}))}
let ip=null;addEventListener("beforeinstallprompt",e=>{e.preventDefault();ip=e;$("install").hidden=false});
$("install").onclick=()=>{if(ip){ip.prompt();ip=null;$("install").hidden=true}};
