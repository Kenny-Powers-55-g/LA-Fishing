// OceanCast's scoring model, shared by the app (map.html loads it just before app.js) and the hourly scripts
// (scripts/scoring.js runs it the same way): every fish's factors, closed seasons, sun, moon and tide maths,
// the score itself (score, scoreC), best fishing windows, size and bag limits, the launch areas, and personal
// and community tuning. Moved here unchanged from app.js; the page's screen code stays in app.js.
const OC_BUILD_SCORING="__OC_BUILD__";   // the deploy stamps this with the build id app.js checks
// toLocaleTimeString / toLocaleDateString build a new formatter on every call (about 0.2 ms on a phone), and a
// render makes thousands of them. Calls in the device's own language with explicit fields reuse one formatter per
// set of options instead; the text is identical (with any time or date field given, neither adds defaults).
(()=>{const P=Date.prototype,T=P.toLocaleTimeString,D=P.toLocaleDateString,C=new Map();
 const TF=["hour","minute","second","dayPeriod","fractionalSecondDigits","timeStyle"],DF=["weekday","year","month","day","dateStyle"];
 const fast=(orig,fields)=>function(loc,o){
  if((loc!==undefined&&!(Array.isArray(loc)&&!loc.length))||!o||typeof o!=="object"||!fields.some(k=>k in o))return orig.call(this,loc,o);
  const key=(fields===TF?"t":"d")+JSON.stringify(o);let f=C.get(key);
  if(!f){try{f=new Intl.DateTimeFormat([],o)}catch(e){return orig.call(this,loc,o)}C.set(key,f)}
  return f.format(this)};
 try{P.toLocaleTimeString=fast(T,TF);P.toLocaleDateString=fast(D,DF)}catch(e){}})();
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
const MONTH_FMT=new Intl.DateTimeFormat("en-US",{timeZone:"America/Chicago",month:"numeric"}),MONTH_C=new Map(),
 monthOf=ts=>{const h=Math.floor(ts/36e5);let v=MONTH_C.get(h);if(v===undefined){if(MONTH_C.size>2000)MONTH_C.clear();v=+MONTH_FMT.format(ts);MONTH_C.set(h,v)}return v};
// Preferred depth band [too_shallow, good_low, good_high, too_deep] in feet
// How deep the water is at an offshore spot (from the chart or depth model), for fish that need a depth of water
const bdepth=(w,band)=>({k:"bdepth",l:"Water depth here",w,f:v=>trap(v,band),t:v=>v.toLocaleString()+" ft of water"});
// Closed seasons. `closed` is the same dates every year: one window [[m,d],[m,d]] or a list of windows.
// `dated` (from SEASON_RULES, after the fish list) holds closures that are set one season at a time.
const CT_DAY=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Chicago"});
// Louisiana time. Forecast days, hours and clock times are Louisiana's whatever time zone the phone is set to, so a
// traveller (or a phone left on another zone) sees the same "Today", "best 6-9 AM" and hour chart as everyone else.
const CT_TZ="America/Chicago",CT_WD={Sun:0,Mon:1,Tue:2,Wed:3,Thu:4,Fri:5,Sat:6},
 CT_PARTS=new Intl.DateTimeFormat("en-US",{timeZone:CT_TZ,hourCycle:"h23",year:"numeric",month:"numeric",day:"numeric",hour:"numeric",minute:"numeric",weekday:"short"});
// Louisiana is a whole number of hours from UTC, so everything but the minute is the same all through an hour. Asking
// the browser is slow and the forecast asks tens of thousands of times, so each hour's answer is remembered.
const CTP_C=new Map(),CTD_C=new Map();
function perHour(C,ts,work){const h=Math.floor(ts/36e5);let v=C.get(h);if(v===undefined){if(C.size>5000)C.clear();v=work(h*36e5);C.set(h,v)}return v}
function ctParts(ts=Date.now()){const b=perHour(CTP_C,+ts,t=>{const o={};for(const p of CT_PARTS.formatToParts(t))o[p.type]=p.value;
 return{y:+o.year,mo:+o.month,d:+o.day,h:+o.hour%24,wd:CT_WD[o.weekday]}});
 return{y:b.y,mo:b.mo,d:b.d,h:b.h,mi:Math.floor(ts/6e4)-Math.floor(ts/36e5)*60,wd:b.wd}}
const ctHour=ts=>ctParts(ts).h,ctDay=(ts=Date.now())=>perHour(CTD_C,+ts,t=>CT_DAY.format(t));   // ctDay: "2026-12-24", Louisiana's date
// When Louisiana's day starts: the day of ts, or `add` days later (06:00 UTC is midnight CST or 1 AM CDT)
// When the Louisiana day named by a ctDay key ("2026-12-24") starts
const ctKeyStart=k=>ctMidnight(Date.UTC(+k.slice(0,4),+k.slice(5,7)-1,+k.slice(8,10),12));
function ctMidnight(ts=Date.now(),add=0){const p=ctParts(ts),g=Date.UTC(p.y,p.mo-1,p.d+add,6),q=ctParts(g);return g-(q.h*60+q.mi)*6e4}
// True when the phone's clock isn't on Louisiana time right now (the page then says times are Louisiana's)
const ctOther=(ts=Date.now())=>{const p=ctParts(ts),d=new Date(ts);return p.h!==d.getHours()||p.mi!==d.getMinutes()};
function closedNow(p,ts=Date.now()){
 if(p.dated){const day=ctDay(ts);for(const r of p.dated)if(day>=r.from&&day<=r.to)return`Closed season (${r.txt}). Release only. Verify with ${r.src}`}
 if(!p.closed)return null;const[,mo,da]=ctDay(ts).split("-").map(Number),n=mo*100+da;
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
// Usual salinity (ppt) at spots with no salinity gauge, so a missing reading doesn't let freshwater fish
// score at the jetties: freshwater gates use the reading, else this, else nothing (never gated)
const SAL_TYP={swpass:20,chandeleur:25,rockefeller:8,lakecharles:5,sabine:8,pont:4,atch:0};
const salG=c=>c.sal!=null?c.sal:c.salTyp!=null?c.salTyp:-1;
const SEV=/Gale|Storm|Hurricane|Tropical|Tornado|Hazardous Seas|Special Marine/i;
const offGate=c=>c.alerts&&SEV.test(c.alerts)?"Severe marine warning in effect: "+c.alerts.split("|").filter(x=>SEV.test(x)).join(", "):c.wave!=null&&c.wave>=8?`Seas too rough (${c.wave} ft waves)`:c.wind!=null&&c.wind>=30?`Wind too strong (${c.wind} mph)`:null;
const LIM="Season, size and bag limits change every year and differ in state and federal waters. Confirm with LDWF and NOAA Fisheries before you go.";
// Spots where an offshore fish is also caught from inshore waters (barrier islands, passes, beaches),
// and offshore spots shallow enough for inshore fish (Ship Shoal and the nearshore rigs)
const COAST=["chandeleur","barat","fourchon","timbalier","pelto","cameron","swpass","calc","cocodrie","blackbay","marshisland","gibeach","elmers","fourchonbeach","holly","rutherford"];
// Inshore spots at the passes, jetties, barrier islands and beaches, where big spawning reds school
const BULL=new Set(["barat","venice","swpass","empire","fourchon","gibeach","elmers","fourchonbeach","timbalier","pelto","chandeleur","blackbay","rigolets","chef","marshisland","cameron","holly","rutherford"]);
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
  dtemp(1),front(1),rain(1,3.5),light(1),moon(0.7)]},
 trout:{name:"Speckled Trout",gate:c=>c.sal!=null&&c.sal<2?"Too fresh for speckled trout":null,factors:[
  {k:"temp",l:"Water temp",w:3,f:v=>trap(v,[40,58,84,93]),t:v=>v+"°F"},
  {k:"sal",l:"Salinity",w:2.5,f:v=>trap(v,[2,8,32,42]),t:v=>v+" ppt"},
  {k:"tide",l:"Tide movement",w:2.5,f:E({Incoming:1,Outgoing:.9,Slack:.12}),t:v=>v},
  {k:"wind",l:"Wind",w:2,f:v=>trap(v,[-1,2,8,18]),t:v=>v+" mph"},
  {k:"clar",l:"Water clarity",w:2,f:E({Clear:1,Stained:.55,Muddy:.1}),t:v=>v},
  {k:"pres",l:"Pressure trend",w:1,f:E({Falling:.9,Steady:1,Rising:.5}),t:v=>v},
  {k:"trange",l:"Tide swing",w:1.5,f:v=>trap(v,[0.3,1.0,2.8,4]),t:v=>v+" ft"},
  dtemp(1),front(1.5),rain(2,2.5),light(1),moon(0.8)]},
 bass:{name:"Largemouth Bass",gate:c=>salG(c)>11?"Too salty for largemouth bass":null,factors:[
  {k:"temp",l:"Water temp",w:4,f:v=>trap(v,[40,58,86,97]),t:v=>v+"°F"},
  {k:"pres",l:"Pressure trend",w:2,f:E({Falling:1,Steady:.7,Rising:.3}),t:v=>v},
  {k:"sal",l:"Salinity",w:1.5,f:v=>trap(v,[-1,0,8,11.5]),t:v=>v+" ppt"},
  {k:"cloud",l:"Cloud cover",w:1,f:v=>.6+.4*trap(v,[-1,40,101,102]),t:v=>v+"%"},
  {k:"clar",l:"Water clarity",w:1,f:E({Clear:.85,Stained:1,Muddy:.45}),t:v=>v},
  {k:"wind",l:"Wind",w:1,f:v=>trap(v,[-1,2,9,20]),t:v=>v+" mph"},
  {k:"level",l:"Water level trend",w:2,f:E({Steady:1,Falling:.75,Rising:.45}),t:v=>v},
  dtemp(2),front(2),rain(1.5,4),light(1),moon(0.6)]},
 crab:{name:"Blue Crab",gate:c=>c.sal!=null&&c.sal<1&&c.trange==null?"Too fresh for blue crab":null,factors:[
  {k:"temp",l:"Water temp",w:2.5,f:v=>trap(v,[48,64,88,95]),t:v=>v+"°F"},
  {k:"sal",l:"Salinity",w:1.5,f:v=>trap(v,[-1,1,20,34]),t:v=>v+" ppt"},
  {k:"tide",l:"Tide movement",w:1.5,f:E({Incoming:1,Outgoing:1,Slack:.5}),t:v=>v},
  {k:"wind",l:"Wind",w:1,f:v=>trap(v,[-1,0,9,20]),t:v=>v+" mph"},
  {k:"trange",l:"Tide swing",w:1,f:v=>trap(v,[0.3,0.8,2.5,4]),t:v=>v+" ft"},
  dtemp(1),rain(1,3.5),moon(0.5)]},
 flounder:{name:"Flounder",closed:[[10,15],[11,30]],closedTxt:"Oct 15 – Nov 30",gate:c=>c.sal!=null&&c.sal<0.5?"Too fresh for flounder":null,factors:[
  {k:"temp",l:"Water temp",w:3,f:v=>trap(v,[48,60,88,96]),t:v=>v+"°F"},
  {k:"tide",l:"Tide movement",w:3,f:E({Incoming:.85,Outgoing:1,Slack:.15}),t:v=>v},
  {k:"sal",l:"Salinity",w:1.5,f:v=>trap(v,[0,4,26,38]),t:v=>v+" ppt"},
  {k:"clar",l:"Water clarity",w:2,f:E({Clear:1,Stained:.6,Muddy:.15}),t:v=>v},
  {k:"wind",l:"Wind",w:1,f:v=>trap(v,[-1,0,8,18]),t:v=>v+" mph"},
  {k:"trange",l:"Tide swing",w:1.5,f:v=>trap(v,[0.3,1.0,2.8,4]),t:v=>v+" ft"},
  light(1),moon(0.7)]},
 sheepshead:{name:"Sheepshead",gate:c=>c.sal!=null&&c.sal<1?"Too fresh for sheepshead":null,near:NEAR,factors:[
  {k:"temp",l:"Water temp",w:3,f:v=>trap(v,[42,52,82,95]),t:v=>v+"°F"},
  {k:"tide",l:"Tide movement",w:2,f:E({Incoming:1,Outgoing:1,Slack:.3}),t:v=>v},
  {k:"sal",l:"Salinity",w:1.5,f:v=>trap(v,[1,5,32,42]),t:v=>v+" ppt"},
  {k:"clar",l:"Water clarity",w:1,f:E({Clear:1,Stained:.7,Muddy:.35}),t:v=>v},
  {k:"wind",l:"Wind",w:2,f:v=>trap(v,[-1,0,10,22]),t:v=>v+" mph"},dtemp(1),front(1)]},
 drum:{name:"Black Drum",gate:c=>c.sal!=null&&c.sal<1?"Too fresh for black drum":null,near:NEAR,factors:[
  {k:"temp",l:"Water temp",w:3,f:v=>trap(v,[40,50,80,94]),t:v=>v+"°F"},
  {k:"tide",l:"Tide movement",w:2,f:E({Incoming:1,Outgoing:1,Slack:.3}),t:v=>v},
  {k:"sal",l:"Salinity",w:1,f:v=>trap(v,[0.5,5,30,45]),t:v=>v+" ppt"},
  {k:"wind",l:"Wind",w:1,f:v=>trap(v,[-1,0,10,24]),t:v=>v+" mph"},
  {k:"clar",l:"Water clarity",w:1,f:E({Clear:.8,Stained:1,Muddy:.55}),t:v=>v},trange,rain(1,5)]},
 crappie:{name:"Crappie",gate:c=>salG(c)>3?"Too salty for crappie":null,factors:[
  {k:"temp",l:"Water temp",w:4,f:v=>trap(v,[40,54,76,94]),t:v=>v+"°F"},
  {k:"pres",l:"Pressure trend",w:2,f:E({Falling:.85,Steady:.85,Rising:.55}),t:v=>v},
  {k:"wind",l:"Wind",w:2,f:v=>trap(v,[-1,0,7,18]),t:v=>v+" mph"},
  {k:"clar",l:"Water clarity",w:1,f:E({Clear:.8,Stained:1,Muddy:.35}),t:v=>v},
  {k:"level",l:"Water level trend",w:1,f:E({Steady:.85,Falling:.65,Rising:.55}),t:v=>v},front(2),dtemp(1)]},
 catfish:{night:true,name:"Catfish",gate:c=>salG(c)>15?"Too salty for catfish":null,factors:[{k:"sal",l:"Salinity",w:1,f:v=>trap(v,[-1,0,6,14]),t:v=>v+" ppt"},
  {k:"temp",l:"Water temp",w:3,f:v=>trap(v,[36,50,86,97]),t:v=>v+"°F"},
  {k:"level",l:"Water level trend",w:2,f:E({Rising:1,Steady:.75,Falling:.5}),t:v=>v},
  {k:"clar",l:"Water clarity",w:1,f:E({Clear:.6,Stained:1,Muddy:1}),t:v=>v},
  {k:"wind",l:"Wind",w:1,f:v=>trap(v,[-1,0,10,24]),t:v=>v+" mph"},dtemp(1),light(1,NIGHT)]},
 bream:{name:"Bream (Bluegill)",tip:"Bream bed in shallow, firm-bottom pockets from April to August, in waves every couple of weeks; many anglers look for beds around the full moon. Crickets, worms or small jigs under a light cork.",gate:c=>salG(c)>5.6?"Too salty for bream":null,factors:[
  {k:"temp",l:"Water temp",w:4,f:v=>trap(v,[50,68,86,96]),t:v=>v+"°F"},
  {k:"wind",l:"Wind",w:1.5,f:v=>trap(v,[-1,0,7,16]),t:v=>v+" mph"},
  {k:"clar",l:"Water clarity",w:1,f:E({Clear:1,Stained:.9,Muddy:.4}),t:v=>v},
  {k:"level",l:"Water level trend",w:1,f:E({Steady:1,Falling:.7,Rising:.6}),t:v=>v},
  {k:"pres",l:"Pressure trend",w:1,f:E({Falling:.9,Steady:1,Rising:.6}),t:v=>v},
  moon(1.5),light(1),front(1.5),dtemp(1),seas(1.5,[.2,.3,.6,.9,1,1,1,.9,.7,.5,.3,.2])]},
 bullred:{near:NEAR,name:"Bull Redfish",tip:"Big spawning reds school at the passes, beachfronts and rigs near shore from late summer into fall. Heavy tackle, cracked crab or cut mullet on the bottom on a strong outgoing tide. Release the big ones carefully; check LDWF for the size limit.",gate:c=>c.zone!=="offshore"&&c.spot&&!BULL.has(c.spot)?"Bull reds school at the passes, jetties and beaches, not in the inside lakes and bays":c.sal!=null&&c.sal<4?"Bull reds school in salty water at the passes and beaches":null,factors:[
  {k:"temp",l:"Water temp",w:2,f:v=>trap(v,[46,60,84,93]),t:v=>v+"°F"},
  {k:"tide",l:"Tide movement",w:3,f:E({Outgoing:1,Incoming:.85,Slack:.12}),t:v=>v},
  {k:"trange",l:"Tide swing",w:2,f:v=>trap(v,[0.3,1.1,3,4.5]),t:v=>v+" ft"},
  {k:"wind",l:"Wind",w:2,f:v=>trap(v,[-1,0,14,24]),t:v=>v+" mph"},
  {k:"sal",l:"Salinity",w:1,f:v=>.35+.65*trap(v,[4,15,36,45]),t:v=>v+" ppt"},
  {k:"pres",l:"Pressure trend",w:1,f:E({Falling:1,Steady:.85,Rising:.6}),t:v=>v},
  moon(0.7),light(0.5),seas(2,[.4,.35,.4,.45,.5,.55,.65,.85,1,1,.9,.6])]},
 spanish:{name:"Spanish Mackerel",tip:"Spanish run the beaches, passes and nearshore rigs in clean, salty water when it's above about 70°F. Small shiny spoons or Got-Cha plugs, fast retrieve, a light wire or heavy fluoro leader.",gate:c=>c.sal!=null&&c.sal<15?"Spanish mackerel need clean, salty water":null,near:NEAR,factors:[
  {k:"temp",l:"Water temp",w:3,f:v=>trap(v,[65,71,88,94]),t:v=>v+"°F"},
  {k:"clar",l:"Water clarity",w:2.5,f:E({Clear:1,Stained:.45,Muddy:.05}),t:v=>v},
  {k:"sal",l:"Salinity",w:2,f:v=>trap(v,[14,20,38,42]),t:v=>v+" ppt"},
  {k:"tide",l:"Tide movement",w:1.5,f:E({Incoming:1,Outgoing:.9,Slack:.4}),t:v=>v},
  {k:"wind",l:"Wind",w:2,f:v=>trap(v,[-1,0,12,20]),t:v=>v+" mph"},
  light(1),seas(1.5,[.05,.05,.1,.6,1,1,1,1,1,.7,.2,.05])]},
 pompano:{name:"Pompano",tip:"Pompano work the surf troughs and sandy beachfronts in clear, salty water, best in spring and fall runs. Small jigs (pompano jigs) bounced on the bottom or sand fleas and shrimp on a surf rig.",gate:c=>c.sal!=null&&c.sal<15?"Pompano need clear, salty water":null,near:NEAR,factors:[
  {k:"temp",l:"Water temp",w:3,f:v=>trap(v,[60,68,87,95]),t:v=>v+"°F"},
  {k:"clar",l:"Water clarity",w:2.5,f:E({Clear:1,Stained:.6,Muddy:.15}),t:v=>v},
  {k:"wind",l:"Wind",w:2,f:v=>trap(v,[-1,0,10,18]),t:v=>v+" mph"},
  {k:"tide",l:"Tide movement",w:1.5,f:E({Incoming:1,Outgoing:.8,Slack:.4}),t:v=>v},
  {k:"sal",l:"Salinity",w:1.5,f:v=>trap(v,[15,24,38,45]),t:v=>v+" ppt"},
  light(0.7),seas(1.5,[.1,.2,.7,1,1,.7,.6,.6,.8,1,.8,.3])]},
 yft:{name:"Yellowfin Tuna",zone:"offshore",gate:offGate,factors:[sbreak(2),visO(1.5,30),
  {k:"temp",l:"Sea temp",w:3,f:v=>trap(v,[66,72,86,92]),t:v=>v+"°F"},wave(2),windO(1),cur(1),presO(1),dtemp(1),light(1)]},
 mahi:{name:"Mahi-Mahi",zone:"offshore",gate:offGate,factors:[sbreak(2),visO(1.5,25),
  {k:"temp",l:"Sea temp",w:3,f:v=>trap(v,[66,74,85,90]),t:v=>v+"°F"},wave(2),windO(1),presO(1),dtemp(1),light(1)]},
 wahoo:{name:"Wahoo",zone:"offshore",gate:offGate,factors:[sbreak(2),visO(1.5,30),
  {k:"temp",l:"Sea temp",w:3,f:v=>trap(v,[65,70,84,90]),t:v=>v+"°F"},wave(2),windO(1),cur(1),light(1)]},
 snapper:{name:"Red Snapper",zone:"offshore",note:LIM,gate:offGate,factors:[
  {k:"temp",l:"Sea temp",w:0.7,f:v=>trap(v,[54,64,90,95]),t:v=>v+"°F"},wave(3),windO(2),cur(2,2.5),presO(1)]},
 amberjack:{name:"Amberjack",zone:"offshore",closed:[[[1,1],[8,31]],[[11,1],[12,31]]],closedTxt:"Jan 1 – Aug 31 and Nov 1 – Dec 31; open Sept 1 – Oct 31 until the catch target is reached (LDWF 2026 regulations)",closedSrc:"NOAA Fisheries and LDWF",note:LIM,gate:offGate,factors:[
  {k:"temp",l:"Sea temp",w:1,f:v=>trap(v,[58,64,86,92]),t:v=>v+"°F"},wave(3),windO(2),cur(2,2.5),light(1)]},
 kingmack:{name:"King Mackerel",zone:"offshore",gate:offGate,factors:[sbreak(1),visO(1,15),
  {k:"temp",l:"Sea temp",w:3,f:v=>trap(v,[64,70,87,93]),t:v=>v+"°F"},wave(2),windO(1),light(1),front(1)]},
 cobia:{name:"Cobia",zone:"offshore",gate:offGate,coast:COAST,factors:[visO(1.5,6),{k:"cloud",l:"Cloud cover",w:1,f:v=>.4+.6*trap(v,[-1,0,40,100]),t:v=>v+"%"},
  {k:"temp",l:"Sea temp",w:3,f:v=>trap(v,[64,70,87,93]),t:v=>v+"°F"},
  wave(2),windO(1.5),cur(1,2.5),presO(1),light(1),front(1)]},
 tripletail:{name:"Tripletail",zone:"offshore",gate:offGate,coast:COAST,factors:[visO(1.5,4),{k:"cloud",l:"Cloud cover",w:1,f:v=>.4+.6*trap(v,[-1,0,40,100]),t:v=>v+"%"},
  {k:"temp",l:"Sea temp",w:3,f:v=>trap(v,[66,72,90,95]),t:v=>v+"°F"},
  wave(2.5),windO(1.5),cur(1),light(1)]},
 mangrove:{name:"Mangrove Snapper",zone:"offshore",note:LIM,gate:offGate,factors:[
  {k:"temp",l:"Sea temp",w:1.2,f:v=>trap(v,[58,68,92,96]),t:v=>v+"°F"},
  wave(3),windO(2),cur(1.5,2.5),presO(1),light(1)]},
 cubera:{name:"Cubera Snapper",zone:"offshore",note:LIM,tip:"Big cubera gather on deep and Delta rigs in summer, most of all in the week or so after the full moon. Live bait (big mullet, blue runners, lobster) on heavy tackle near the legs, often at dusk.",gate:offGate,factors:[
  {k:"temp",l:"Sea temp",w:1.2,f:v=>trap(v,[62,72,92,96]),t:v=>v+"°F"},
  wave(3),windO(2),cur(2,2.5),presO(1)]},
 blackfin:{name:"Blackfin Tuna",zone:"offshore",tip:"Blackfin hang around rigs in 150 to 600 ft, especially at first light and when shrimp boats are culling. Chum and freeline, or jig vertically around the legs.",gate:offGate,factors:[sbreak(1.5),visO(1.5,25),
  {k:"temp",l:"Sea temp",w:3,f:v=>trap(v,[63,70,85,91]),t:v=>v+"°F"},wave(2),windO(1),cur(1),presO(1),light(1.5),moon(0.5)]},
 grouper:{name:"Grouper",zone:"offshore",note:LIM+" Gag grouper is open only for a short window each year (September 1–30 in 2026), so outside it keep only red grouper and other open kinds. Gag, red and other groupers each have their own federal seasons and limits.",tip:"Grouper sit tight to hard bottom, reefs and rig bases. Heavy tackle and lock the drag so they can't reach the rocks; live bait or big cut bait on the bottom.",gate:offGate,factors:[
  {k:"temp",l:"Sea temp",w:0.5,f:v=>trap(v,[54,60,88,94]),t:v=>v+"°F"},wave(3),windO(2),cur(2,2),presO(1),light(0.5)]},
 // ---- Added fish. Like the ones above, the ranges are starting estimates, not researched values.
 tarpon:{name:"Tarpon",tip:"Tarpon show along the passes and beaches in the heat of summer, rolling on calm mornings. Big live baits or Coon Pop style lures drifted through the schools. Handle them in the water and release them quickly.",gate:c=>c.sal!=null&&c.sal<1?"Tarpon stay in saltier water near the passes":c.temp!=null&&c.temp<68?`Too cold for tarpon (${c.temp}°F): they show up when the water passes about 70°F`:null,factors:[
  {k:"temp",l:"Water temp",w:3,f:v=>trap(v,[72,78,89,94]),t:v=>v+"°F"},
  {k:"tide",l:"Tide movement",w:2,f:E({Incoming:1,Outgoing:1,Slack:.4}),t:v=>v},
  {k:"wind",l:"Wind",w:2.5,f:v=>trap(v,[-1,0,9,18]),t:v=>v+" mph"},
  {k:"clar",l:"Water clarity",w:1.5,f:E({Clear:1,Stained:.7,Muddy:.2}),t:v=>v},
  {k:"sal",l:"Salinity",w:0.5,f:v=>trap(v,[0,3,36,45]),t:v=>v+" ppt"},
  light(1),moon(0.8),seas(2,[0,0,0,.1,.4,.8,1,1,.9,.5,.1,0])]},
 jack:{name:"Jack Crevalle",tip:"Jacks crash bait at the passes, jetties and beachfronts in warm water. Watch for birds and showering mullet; a big topwater or spoon thrown into the commotion gets hit. Bring heavy tackle.",gate:c=>c.sal!=null&&c.sal<2?"Jack crevalle stay in saltier water":null,factors:[
  {k:"temp",l:"Water temp",w:3,f:v=>trap(v,[60,72,88,94]),t:v=>v+"°F"},
  {k:"tide",l:"Tide movement",w:2.5,f:E({Incoming:1,Outgoing:1,Slack:.3}),t:v=>v},
  {k:"wind",l:"Wind",w:1.5,f:v=>trap(v,[-1,0,14,24]),t:v=>v+" mph"},
  {k:"sal",l:"Salinity",w:1,f:v=>trap(v,[2,8,36,42]),t:v=>v+" ppt"},
  {k:"clar",l:"Water clarity",w:1,f:E({Clear:1,Stained:.8,Muddy:.4}),t:v=>v},
  trange,light(1),seas(1.5,[.1,.1,.3,.6,.9,1,1,1,1,.8,.4,.2])]},
 whitetrout:{night:true,name:"White Trout (Sand Trout)",tip:"White trout stack in deeper channels, passes and around lit docks, best in the cooler months. Small jigs or dead shrimp bounced on the bottom; they bite well at night under lights.",gate:c=>c.sal!=null&&c.sal<2?"Too fresh for white trout":null,factors:[
  {k:"temp",l:"Water temp",w:3,f:v=>trap(v,[48,60,88,96]),t:v=>v+"°F"},
  {k:"tide",l:"Tide movement",w:2.5,f:E({Incoming:1,Outgoing:1,Slack:.2}),t:v=>v},
  {k:"sal",l:"Salinity",w:1.5,f:v=>trap(v,[2,7,32,40]),t:v=>v+" ppt"},
  {k:"wind",l:"Wind",w:1.5,f:v=>trap(v,[-1,0,10,20]),t:v=>v+" mph"},
  {k:"clar",l:"Water clarity",w:1,f:E({Clear:1,Stained:.75,Muddy:.35}),t:v=>v},
  trange,light(1,NIGHT),seas(1.5,[1,1,.9,.7,.5,.5,.5,.5,.6,.8,1,1])]},
 whitebass:{name:"White Bass",tip:"White bass run up rivers and creeks in late winter and spring, then school over open-water points and sandbars. Small jigs, spoons and inline spinners; find one and you have found a school.",gate:c=>salG(c)>3?"Too salty for white bass":null,factors:[
  {k:"temp",l:"Water temp",w:3.5,f:v=>trap(v,[44,54,72,88]),t:v=>v+"°F"},
  {k:"level",l:"Water level trend",w:2,f:E({Rising:1,Steady:.75,Falling:.5}),t:v=>v},
  {k:"clar",l:"Water clarity",w:1.5,f:E({Clear:.9,Stained:1,Muddy:.4}),t:v=>v},
  {k:"wind",l:"Wind",w:1.5,f:v=>trap(v,[-1,2,10,20]),t:v=>v+" mph"},
  {k:"pres",l:"Pressure trend",w:1,f:E({Falling:1,Steady:.7,Rising:.4}),t:v=>v},
  front(1.5),dtemp(1),light(1),seas(1.5,[.6,.9,1,1,.7,.5,.5,.5,.6,.7,.6,.5])]},
 striper:{name:"Striped / Hybrid Bass",tip:"Stripers and hybrids chase shad in open water, most active at dawn, dusk and on overcast days when the water is cool. Watch for surfacing schools and gulls; live shad, spoons and swimbaits.",gate:c=>c.spot&&!STRIPER.includes(c.spot)?"Few or no striped or hybrid bass here":salG(c)>10?"Too salty here for stripers":null,factors:[
  {k:"temp",l:"Water temp",w:3.5,f:v=>trap(v,[42,54,75,86]),t:v=>v+"°F"},
  {k:"cloud",l:"Cloud cover",w:1,f:v=>.55+.45*trap(v,[-1,30,100,101]),t:v=>v+"%"},
  {k:"wind",l:"Wind",w:1.5,f:v=>trap(v,[-1,3,14,24]),t:v=>v+" mph"},
  {k:"pres",l:"Pressure trend",w:1.5,f:E({Falling:1,Steady:.8,Rising:.5}),t:v=>v},
  {k:"clar",l:"Water clarity",w:1,f:E({Clear:1,Stained:.9,Muddy:.4}),t:v=>v},
  front(1.5),dtemp(1),light(2),moon(0.6)]},
 spotbass:{name:"Spotted Bass",tip:"Spotted bass like clearer water, current and hard bottom: points, bluff banks and river bends. Smaller baits than for largemouth; finesse worms, small crankbaits and jigs.",gate:c=>c.spot&&!SPOT_BASS.includes(c.spot)?"Spotted bass are uncommon here; they live in clearer rivers, creeks and hill-country lakes":salG(c)>5?"Too salty for spotted bass":null,factors:[
  {k:"temp",l:"Water temp",w:4,f:v=>trap(v,[44,58,80,92]),t:v=>v+"°F"},
  {k:"clar",l:"Water clarity",w:2,f:E({Clear:1,Stained:.8,Muddy:.3}),t:v=>v},
  {k:"pres",l:"Pressure trend",w:2,f:E({Falling:1,Steady:.8,Rising:.45}),t:v=>v},
  {k:"level",l:"Water level trend",w:1.5,f:E({Steady:1,Falling:.8,Rising:.5}),t:v=>v},
  {k:"wind",l:"Wind",w:1,f:v=>trap(v,[-1,2,12,24]),t:v=>v+" mph"},
  {k:"cloud",l:"Cloud cover",w:0.8,f:v=>.6+.4*trap(v,[-1,40,101,102]),t:v=>v+"%"},
  dtemp(1.5),front(2),rain(1,3),light(1)]},
 chinquapin:{name:"Chinquapin (Redear)",tip:"Chinquapin bed a little deeper than bluegill, on shell and firm bottom, starting in March in south Louisiana and peaking in April; many anglers fish the full moons. Worms fished right on the bottom.",gate:c=>salG(c)>6?"Too salty for chinquapin":null,factors:[
  {k:"temp",l:"Water temp",w:4,f:v=>trap(v,[52,64,82,93]),t:v=>v+"°F"},
  {k:"wind",l:"Wind",w:1.5,f:v=>trap(v,[-1,0,10,20]),t:v=>v+" mph"},
  {k:"clar",l:"Water clarity",w:1,f:E({Clear:1,Stained:.9,Muddy:.4}),t:v=>v},
  {k:"level",l:"Water level trend",w:1,f:E({Steady:1,Falling:.7,Rising:.6}),t:v=>v},
  {k:"pres",l:"Pressure trend",w:1,f:E({Falling:.9,Steady:1,Rising:.6}),t:v=>v},
  moon(.75),light(1),front(1.5),dtemp(1),seas(1.5,[.1,.2,.6,1,1,.8,.6,.5,.5,.4,.2,.1])]},
 choupique:{name:"Choupique (Bowfin)",tip:"Choupique hold in weedy, shallow backwater and bite all year; spring is best, when the males guard nests and hit anything near them. Cut bait, live bait or a spinnerbait slow-rolled along the grass; use strong line.",gate:c=>salG(c)>6?"Too salty for choupique":null,factors:[
  {k:"temp",l:"Water temp",w:2.5,f:v=>trap(v,[42,56,82,94]),t:v=>v+"°F"},
  {k:"level",l:"Water level trend",w:1.5,f:E({Rising:1,Steady:.9,Falling:.6}),t:v=>v},
  {k:"wind",l:"Wind",w:1,f:v=>trap(v,[-1,0,12,24]),t:v=>v+" mph"},
  {k:"clar",l:"Water clarity",w:.5,f:E({Clear:.8,Stained:1,Muddy:.9}),t:v=>v},
  dtemp(1),front(1.5),light(1.5)]},
 gar:{name:"Garfish",tip:"Gar bask near the surface on hot, calm, sunny days in slow water. Cut mullet or shad under a float, or a rope lure; give them time to run before you set the hook.",gate:c=>salG(c)>18?"Too salty for garfish here":null,factors:[
  {k:"temp",l:"Water temp",w:3.5,f:v=>trap(v,[58,72,92,98]),t:v=>v+"°F"},
  {k:"wind",l:"Wind",w:2,f:v=>trap(v,[-1,0,8,18]),t:v=>v+" mph"},
  {k:"cloud",l:"Cloud cover",w:1,f:v=>.55+.45*trap(v,[-1,0,50,101]),t:v=>v+"%"},
  {k:"level",l:"Water level trend",w:1,f:E({Steady:1,Rising:.8,Falling:.7}),t:v=>v},
  dtemp(1),front(1.5),light(1,E({Daytime:1,Dawn:.7,Dusk:.8,Night:.5})),seas(1.5,[.1,.1,.3,.6,.9,1,1,1,.9,.6,.3,.1])]},
 gaspergou:{name:"Gaspergou (Freshwater Drum)",tip:"Gaspergou feed on the bottom in rivers and big lakes, often where there is current. Crawfish tails, worms or cut bait on a simple bottom rig.",gate:c=>salG(c)>8?"Too salty for gaspergou":null,factors:[
  {k:"temp",l:"Water temp",w:3,f:v=>trap(v,[48,62,84,94]),t:v=>v+"°F"},
  {k:"level",l:"Water level trend",w:2,f:E({Rising:1,Steady:.75,Falling:.55}),t:v=>v},
  {k:"clar",l:"Water clarity",w:1,f:E({Clear:.7,Stained:1,Muddy:.9}),t:v=>v},
  {k:"wind",l:"Wind",w:1,f:v=>trap(v,[-1,0,15,26]),t:v=>v+" mph"},
  dtemp(1),rain(1,5),light(.8)]},
 vermilion:{name:"Vermilion Snapper (Beeliner)",zone:"offshore",note:LIM,tip:"Beeliners school over hard bottom and around deeper rigs, usually higher in the water column than red snapper. Small hooks and small cut bait on a multi-hook rig.",gate:offGate,factors:[
  {k:"temp",l:"Sea temp",w:0.4,f:v=>trap(v,[52,60,92,96]),t:v=>v+"°F"},wave(3),windO(2),cur(2,2.5),presO(1)]},
 trigger:{name:"Gray Triggerfish",zone:"offshore",closed:[[[1,1],[2,29]],[[6,1],[7,31]]],closedTxt:"Jan 1 – end of Feb and Jun 1 – Jul 31",closedSrc:"LDWF and NOAA Fisheries",note:LIM,tip:"Triggerfish hang around rigs, reefs and wrecks and are expert bait thieves. Small, strong hooks with squid or cut bait, fished just above the structure.",gate:offGate,factors:[
  {k:"temp",l:"Sea temp",w:1.5,f:v=>trap(v,[56,64,86,92]),t:v=>v+"°F"},wave(3),windO(2),cur(2,2),presO(1),light(1,E({Daytime:1,Dawn:.8,Dusk:.7,Night:.15}))]},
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
// Wind, clarity, current, water level and season for each fish, from the 12 species reports (fisheries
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
 redfish:{wind:[1.5,TW([-1,0,12,26])],clar:[1,E({Clear:1,Stained:.95,Muddy:.6})],rain:[.5],riv:riv(1,.85),mon:seas(1,[.8,.75,.7,.75,.8,.8,.75,.8,.9,1,1,.9])},
 // Spawning aggregations off the passes Aug-Nov, peak Sep-Oct, calling at 79-86 F; adults most caught at 66-74 F otherwise
 // SEAMAP nearshore bottom longline, Louisiana waters 2008-2025 (1,601 sets, 1,890 red drum; Mar-Oct): catch is even
 // from 0 to 50 ft and about 6% of that at 50-80 ft; with month, depth, area and year held equal it falls with surface
 // temperature (74-80 F .4, 80-84 F .3, over 84 F about .2 of under 74 F), and April-May match Sept-Oct.
 // Winter months (not surveyed) keep the earlier values.
 bullred:{shrimp:[.5],mon:seas(1.5,[.55,.55,.75,.9,1,.8,.55,.5,.9,1,.85,.6]),temp:[0],
  "+":[{k:"temp",l:"Water temp",w:2,f:v=>trap(v,[48,58,74,90]),t:v=>v+"°F"},
   {k:"lon",l:"Bull reds in this stretch (SEAMAP survey)",w:1,f:v=>.55+.45*Math.sqrt(bullLonRR(v)/6.1),t:v=>{const r=bullLonRR(v);return r>=2?`about ${Math.round(r)}× central Louisiana`:"central Louisiana average"}}]},
 trout:{wind:[2,TW([-1,0,10,20])],clar:[2,E({Clear:1,Stained:.9,Muddy:.35})],rain:[1],sal:[0],temp:[1.5],mon:seas(1,[.6,.6,.7,.85,1,1,.9,.85,.8,.95,1,.85]),
  "+":[tsTrout(2)]},
 // SEAMAP shelf trawls off Louisiana (12,900 tows): sand seatrout most numerous under 30 ft, about .4 of that at 30-100 ft
 // and .2 beyond; highest off the Mississippi delta; no avoidance of low bottom oxygen.
 whitetrout:{clar:[1,E({Clear:.9,Stained:1,Muddy:.55})],mon:seas(1.5,[.8,.85,.95,.9,.7,.6,.6,.6,.7,.9,1,.9]),
  "+":[{k:"tcur",l:"Tidal current",w:1,f:TW([0,.4,2.2,3.5]),t:v=>v+" kt"},shrimp(.7)]},
 // In fall the run itself is the front signal for flounder, so the general front timing steps aside
 flounder:{fphase:{...fphase(.8),months:[1,2,3,4,5,6,7,8]},clar:[1.5,E({Clear:1,Stained:.75,Muddy:.35})],mon:seas(2,[.25,.2,.45,.6,.7,.7,.65,.7,.9,1,.5,.6]),"+":[frun(1.5)]},
 drum:{"+":[{...light(1,LM({Dusk:1,Dawn:1,Night:.9,Daytime:.6})),months:[5,6,7,8,9]},{...light(1,LM({Daytime:1,Dawn:.85,Dusk:.85,Night:.5})),months:[11,12,1,2,3]}],clar:[1,E({Clear:.8,Stained:1,Muddy:.9})],shrimp:[.3],mon:seas(1,[.95,1,1,.85,.65,.55,.5,.55,.65,.75,.85,.9])},
 sheepshead:{tcur:[1,TW([0,.2,1.2,2.5])],wind:[1.2],riv:[0],mon:seas(1,[.9,1,1,1,.7,.55,.5,.5,.6,.7,.8,.9])},
 crab:{wind:[1,TW([-1,0,12,22])],riv:riv(.7,.9),mon:seas(1,[.25,.25,.4,.6,.85,1,1,1,1,.85,.55,.3])},
 // Pompano run the beaches in spring and fall, and winter on the nearshore rigs
 pompano:{wind:[2,TW([-1,0,10,16])],mon:{...seas(1.5,[.1,.15,.7,1,.85,.65,.6,.7,.9,1,.7,.25]),when:c=>c.zone!=="offshore"},
  "+":[{...seas(1.5,[.8,.7,.5,.4,.3,.3,.3,.3,.4,.5,.7,.8]),when:c=>c.zone==="offshore"}]},
 spanish:{mon:seas(1.5,[.05,.05,.15,.55,1,1,1,1,1,.8,.3,.05])},
 tarpon:{clar:[1,E({Clear:1,Stained:.85,Muddy:.4})],mon:seas(2,[0,0,0,.05,.2,.6,1,1,1,.7,.2,0])},
 jack:{mon:seas(1.5,[.05,.05,.3,.6,.9,1,1,1,1,.9,.5,.1])},
 cobia:{cur:[.5],mon:seas(2.5,[.1,.12,.35,.85,1,1,.95,.85,.85,.75,.45,.18])},
 tripletail:{wave:[2.5,TW([-1,0,1.5,4])],wind:[2,TW([-1,0,8,16])],cur:[.5],mon:seas(2.5,[0,0,.05,.25,.55,.85,1,1,1,.7,.2,0])},
 bass:{level:[1.5,E({Steady:1,Falling:.95,Rising:.55})],rain:[1],wind:[1,TW([-3,1,12,24])],mon:seas(1,[.6,.85,1,1,.85,.7,.6,.6,.7,.9,.9,.65]),
  "+":[{k:"tide",l:"Tide movement",w:1.5,f:E({Incoming:.85,Outgoing:1,Slack:.45}),t:v=>v}]},
 spotbass:{clar:[1]},
 crappie:{wind:[1.5],level:[1.5,E({Steady:1,Falling:.85,Rising:.55})],clar:[1,E({Clear:.85,Stained:1,Muddy:.45})],mon:seas(1,[.85,1,1,.8,.6,.45,.45,.5,.6,.75,.9,.9])},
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
// for small samples), with a floor of .25 for fish present all year. Red snapper and triggerfish, whose seasons are set
// by regulations, and lake fish the coastal survey barely samples keep their researched curves.
// So do mahi and gray snapper: tested a year at a time on 2017-2025 with curves fitted on earlier years only
// (research/experiments-2026-12.md, offshore), their researched curves ranked the months better (mahi .66 vs .60,
// gray snapper .77 vs .69), while LA Creel curves won clearly for yellowfin, cobia, wahoo, tripletail and swordfish.
// The same test in December 2026 (round 3) moved grouper (rank match .38 vs -.23 for the old curve, better in 9 of 9
// years), amberjack (.45 vs .27, 9 of 9) and jack crevalle (.59 vs .54, 7 of 9) to LA Creel curves. Grouper and
// amberjack landings follow their seasons, so their curves carry the regulations of 2014-2025 as well as the fish.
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
 swordfish:[.45,.8,1,.8,.7,.55,.55,.6,.5,.4,.2,.15],     // Feb-Apr
 grouper:[.35,.35,.45,.7,.95,1,.95,1,.8,.8,.7,.55],         // all groupers together: May-Aug, low in winter
 amberjack:[.1,.2,.4,.9,.95,.6,.6,1,.9,.3,.05,.05],         // Apr-May and Aug-Sep, when it has been open
 jack:[.05,.1,.15,.2,.45,.6,.75,.9,1,.7,.25,.05]};          // Aug-Sep
for(const[k,m]of Object.entries(LA_CREEL_MON)){const F=SP[k].factors.find(F=>F.k==="mon");if(F)F.f=v=>m[v-1]??0;if(SEASON[k])SEASON[k]=m}
// Bass and catfish: the survey sees coastal marsh fish (68% of its bass from the Pontchartrain basin), which bite
// best in late fall and winter; inland lakes keep the researched spring-peak curve. Tidal water = coastal.
// White bass too (round 3, December 2026): at the coast the survey catches them in summer, Jun-Aug (rank match .44 vs
// -.18 for the spring-run curve, better in 8 of 9 years); the spring run up rivers stays the curve inland.
for(const[k,m]of[["bass",[.9,.7,.4,.25,.25,.3,.35,.25,.25,.4,.8,1]],["catfish",[.6,.8,.65,.55,.45,.25,.25,.25,.25,.45,1,.8]],
 ["whitebass",[.05,.05,.05,.05,.05,.75,1,.75,.1,.2,.25,.15]]]){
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
const LACB_C=new Map();
function lacBasin(spot){if(spot.zone==="offshore"||spot.lat==null)return null;const b=LAC_BASIN[spot.base||spot.id];if(b)return b;
 const key=spot.lat+","+spot.lon+","+(DATA&&DATA.generated);if(LACB_C.has(key))return LACB_C.get(key);
 const v=lacBasinFind(spot);if(LACB_C.size>5000)LACB_C.clear();LACB_C.set(key,v);return v}
function lacBasinFind(spot){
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
// Cold-snap mode (v128, December 2026; research-based, not yet tested on Louisiana catch). In a hard freeze speckled
// trout and redfish leave the shallows for deep holes, channels, canals and harbors: Calcasieu Lake tagging found trout
// in the deep channels during cold fronts (Callihan 2011), Texas sees fish crowd into deeper water that cools more
// slowly and die near 40 F water where they can't reach it (TPWD 2021), and LDWF's January 2025 freeze report says
// fish may have moved to deeper water. From a day whose low air temperature is 28 F or colder through the 5 days
// after it, a spot with water 15 ft or deeper within 2 km scores x1.10 for these two fish and one without x0.85,
// still capped at 100. The LA Creel dockside interviews have too few freeze-day trips to test it, so it is a judgment
// from the sources, like the shrimp calendar. SPOT_DEEP_FT: the deepest water (ft below mean lower low water) within 2 km of each coastal spot,
// from the depth layer's zoom-12 tiles (LA-Fishing-depth); spots with no depth data, and your own pins, are left out.
// The Mississippi River channel doesn't count (scripts/spot_depth.py): it is across the levee at Myrtle Grove and
// Pointe a la Hache, and fresh and cold in a freeze, so those two are shallow here.
const COLD_SNAP={air:28,days:5,deep:15,x:{deep:1.1,shallow:.85}};
const SPOT_DEEP_FT={calc:6,barat:140,venice:34,pont:18,atch:1,cocodrie:16,dulac:26,fourchon:37,gibeach:19,elmers:20,fourchonbeach:37,houma:23,swpass:67,borgne:12,rigolets:109,chef:117,maurepas:13,shellbeach:38,hopedale:40,delacroix:5,biloximarsh:11,chandeleur:14,blackbay:6,palh:2,empire:16,lafitte:18,salvador:10,cataouatche:7,myrtlegrove:2,leeville:28,goldenmeadow:13,timbalier:8,pelto:11,mechant:6,fourleague:22,atchbay:13,vermilion:10,marshisland:120,intracoastal:16,cameron:66,holly:13,rutherford:14,lakecharles:47,sabine:8};
SP.trout.coldsnap=SP.redfish.coldsnap=true;
function coldSnapInfo(c){if(c.freeze==null||c.deep==null)return null;const deep=c.deep>=COLD_SNAP.deep,d=c.freeze,
 when=d===0?"Hard freeze":d===1?"A day after a hard freeze":`${d} days after a hard freeze`;
 return{x:deep?COLD_SNAP.x.deep:COLD_SNAP.x.shallow,deep,d,ft:c.deep,
  txt:deep?`${when}: trout and reds crowd into deep water, and there's ${c.deep} ft within about a mile`:`${when}: trout and reds leave shallow water like this for deep holes, canals and harbors`}}
// Speckled trout's daily settings (v110, December 2026). Fitted on LDWF LA Creel dockside interviews, 2016-2023, and
// checked on 2024-2025, by fishing mode (private boats and charters), and with the December review's re-checks.
// The interview results stay private until LDWF's terms of use arrive; the settings are below. For trout the day's
// average wind counts in the fish score (best 4-8 mph, gone by 11), as do the day's wind against the week before
// (a calmer day than usual scores best) and the rise in pressure since yesterday. Clarity counts six times as much;
// the 24 h water temperature change gets weight 6 and a new curve; water temperature (full credit 61.7-72.9 F) and
// tide swing get curves refitted to the catch. The old water-temperature grade stays only as the limit for lethal
// water. Readings outside a curve's range keep .3, not 0. TROUT_ADJ, by spot and month, keeps each month's average
// score where it was, so mainly the ranking of days within a month changes; scores stay capped at 100. Spots
// without a row use the nearest row in their basin. A front-timing change (x6) was left out: the test without it did
// as well, so the simpler set ships.
const trapF=(v,[a,b,c,d])=>.3+.7*(v<a?0:v<b?(v-a)/(b-a):v<=c?1:v<d?(d-v)/(d-c):0);
const TROUT_ADJ={atchbay:[1.0692,null,null,null,null,null,null,0.9693,null,0.8487,0.9078,0.8729],barat:[0.9203,0.9737,0.9563,0.888,0.8603,0.8632,0.9183,0.9256,0.9638,0.8826,0.826,0.8269],borgne:[0.892,0.9301,0.8929,0.8935,0.9188,0.9725,0.9698,0.9597,0.9455,0.8818,0.8593,0.8659],calc:[1.0097,1.0358,1.0017,0.9392,0.8939,0.8835,0.9038,0.9004,0.9248,0.8786,0.8963,0.9379],cameron:[1.0048,1.0301,0.9983,0.9356,0.8871,0.8764,0.8979,0.8918,0.92,0.8711,0.8904,0.9285],cocodrie:[0.9536,0.9951,0.9566,0.9208,0.8967,0.8772,0.9149,0.9365,0.9402,0.9147,0.8778,0.8754],fourleague:[0.9332,0.9917,0.9531,0.9078,0.9016,0.8793,0.8981,0.9262,0.9383,0.9007,0.8521,0.8486],hopedale:[0.9347,0.9508,0.959,0.937,0.9466,0.963,1.0092,0.9819,0.9828,0.9171,0.8783,0.8894],lafitte:[0.9816,1.0076,0.9746,0.9693,0.9076,0.9243,0.9733,0.9937,1.0122,0.9634,0.8829,0.8902],marshisland:[1.0353,1.021,1.0216,1.0337,1.0528,1.035,1.0689,1.0462,0.9717,0.8855,0.896,0.8976],pont:[0.9099,0.9446,0.9826,0.9534,0.9744,0.9926,0.9922,0.9716,0.9475,0.8774,0.8542,0.8535],sabine:[1.0232,1.0498,1.0174,0.9619,0.9127,0.8965,0.9297,0.9157,0.9284,0.8896,0.9003,0.9441],salvador:[null,null,null,null,null,0.8866,0.9775,1.0152,null,0.9629,0.8832,0.8895],timbalier:[0.8871,0.9401,0.9324,0.8829,0.8516,0.8371,0.8737,0.9008,0.9079,0.8632,0.8199,0.8241],vermilion:[1.0501,1.0356,1.0316,1.0348,1.0695,1.0484,1.0561,1.0332,0.9631,0.8741,0.8957,0.9024]};
{const P=SP.trout,fac=k=>P.factors.find(F=>F.k===k);
 fac("clar").w*=6;
 fac("temp").w=0;                     // kept for the lethal-water limit only (scoreC leaves weight-0 rows out)
 Object.assign(fac("trange"),{w:1,f:v=>trapF(v,[.08,.25,.98,2.18])});
 Object.assign(fac("dtemp"),{w:6,f:v=>trapF(v,[0,.1,2.5,2.5])});
 const sgn=(v,u)=>`${v>0?"+":""}${Math.round(v*10)/10} ${u}`;
 P.factors.push({k:"temp",l:"Water temp",w:1.5,nolim:true,f:v=>trapF(v,[61.7,61.7,72.9,87.8]),t:v=>v+"°F"},
  {k:"wday",l:"Wind today (daily average)",w:6,f:v=>trapF(v,[4,4,8,11]),t:v=>v+" mph"},
  {k:"wanom7",l:"Wind against the past week",w:3,f:v=>trapF(v,[-7.571,-4.429,.857,1.429]),t:v=>sgn(v,"mph")},
  {k:"presd1",l:"Pressure change since yesterday",w:2,f:v=>trapF(v,[.3,.6,7.5,7.5]),t:v=>sgn(v,"hPa")});
 P.adjust=c=>{const h=adjSpot(c.spot),m=h&&TROUT_ADJ[h][(c.mon||0)-1];return m||1}}
// Redfish daily settings (round 2, tested Dec 10 2026 and re-checked Dec 20-21 on LA Creel dockside interviews,
// research/experiments-2026-12.md): the day's average wind (full credit at 4 mph, gone by 15), salinity against the
// week before (full credit when it has dropped 1.9-5.4 ppt), and the strongest hourly wind two days earlier (full
// credit 14.8-20.6 mph); water temperature gets a curve refitted to the catch (best 83.6-84.8 F), and clarity and
// the front timing drop out. The old water-temperature grade stays only as the limit for lethal water. REDFISH_ADJ,
// by spot and month (as TROUT_ADJ), keeps each month's average score where it was; scores stay capped at 100.
const REDFISH_ADJ={atchbay:[0.9067,0.861,0.8685,0.847,0.8774,0.8763,0.8811,0.872,0.8967,0.9013,0.8704,0.8634],barat:[0.8047,0.8056,0.8058,0.8161,0.8619,0.8885,0.9156,0.9092,0.8693,0.8287,0.8066,0.8147],borgne:[0.8516,0.8489,0.8506,0.8428,0.8742,0.8894,0.9092,0.9062,0.8949,0.8701,0.8486,0.8575],calc:[0.8418,0.8363,0.8629,0.8916,0.9088,0.9236,0.9437,0.9131,0.9074,0.8849,0.8636,0.8478],cameron:[0.8422,0.8393,0.8622,0.8913,0.9089,0.9241,0.9428,0.9106,0.9074,0.8861,0.8641,0.8477],cocodrie:[0.8919,0.8753,0.8805,0.8927,0.9257,0.91,0.9169,0.921,0.8882,0.8855,0.8714,0.8705],fourleague:[0.8939,0.8754,0.8587,0.8546,0.894,0.9164,0.9278,0.9135,0.8921,0.8763,0.8514,0.8574],hopedale:[0.8597,0.8628,0.8523,0.8528,0.8697,0.8826,0.9039,0.8953,0.9009,0.874,0.852,0.8585],lafitte:[0.8593,0.8402,0.8465,0.8633,0.897,0.9047,0.9126,0.9025,0.8888,0.8789,0.8476,0.8536],marshisland:[0.9081,0.8647,0.8831,0.8629,0.8865,0.8736,0.8849,0.8913,0.9076,0.9025,0.8695,0.8677],pont:[0.8772,0.8764,0.884,0.8863,0.9324,0.9455,0.9485,0.9522,0.9392,0.9076,0.8754,0.874],sabine:[0.8543,0.8495,0.8808,0.9172,0.9203,0.9438,0.9517,0.92,0.9138,0.9115,0.8774,0.8679],salvador:[0.8512,0.8398,0.8429,0.8571,0.8815,0.898,0.9152,0.902,0.877,0.8635,0.8387,0.8453],timbalier:[0.855,0.8522,0.8617,0.8752,0.9122,0.919,0.9389,0.9316,0.8952,0.8719,0.8474,0.842],vermilion:[0.8947,0.8497,0.8637,0.8427,0.8742,0.8688,0.8831,0.8893,0.9084,0.8918,0.8591,0.8559]};
{const P=SP.redfish,fac=k=>P.factors.find(F=>F.k===k);
 const sgn=(v,u)=>`${v>0?"+":""}${Math.round(v*10)/10} ${u}`;
 fac("clar").w=0;fac("fphase").w=0;
 fac("temp").w=0;                     // kept for the lethal-water limit only
 P.factors.push({k:"temp",l:"Water temp",w:2.5,nolim:true,f:v=>trapF(v,[63.9,83.6,84.809,85.8]),t:v=>v+"°F"},
  {k:"wday",l:"Wind today (daily average)",w:6,f:v=>trapF(v,[4,4,4,15]),t:v=>v+" mph"},
  {k:"salanom7",l:"Salinity against the past week",w:3,f:v=>trapF(v,[-5.443,-5.443,-1.914,-.129]),t:v=>sgn(v,"ppt")},
  {k:"wmax2",l:"Strongest wind two days ago",w:2,f:v=>trapF(v,[7.9,14.8,20.6,20.6]),t:v=>v+" mph"});
 P.adjust=c=>{const h=adjSpot(c.spot),m=h&&REDFISH_ADJ[h]&&REDFISH_ADJ[h][(c.mon||0)-1];return m||1}}
// The TROUT_ADJ row for a spot: its own, else the nearest one in the same LDWF basin, else none.
const ADJ_SPOT=new Map();
function adjSpot(id){if(!id)return null;if(TROUT_ADJ[id])return id;const key=id+","+(DATA&&DATA.generated);if(ADJ_SPOT.has(key))return ADJ_SPOT.get(key);
 const all=(DATA&&DATA.spots)||[],me=all.find(s=>s.id===id);let best=null,bd=1e9;
 if(me&&me.lat!=null){const b=lacBasin(me);for(const s of all){if(!TROUT_ADJ[s.id]||s.lat==null||lacBasin(s)!==b)continue;const d=milesJS(me.lat,me.lon,s.lat,s.lon);if(d<bd){bd=d;best=s.id}}}
 ADJ_SPOT.set(key,best);return best}
// Day-level weather from the spot's daily means (wxdays: [date, mean wind mph, mean sea-level pressure hPa, highest
// hourly wind mph, lowest hourly air temperature F], ten days back through the forecast): the day's wind in whole mph, that wind against the mean of
// the 7 days before (at least 4 of them), the pressure change since the day before, and the highest wind two days
// before (wmax2; summaries from before v112 have no highest wind), and the days since a hard freeze (freeze: 0 on a day
// whose low air temperature is COLD_SNAP.air or colder, up to COLD_SNAP.days after it; summaries from before v128
// have no low). Null where the days are missing.
const WXD=new WeakMap();
function wxDayInfo(spot,ts){const L=spot&&spot.wxdays;if(!L||!L.length)return null;let m=WXD.get(L);if(!m){m=new Map(L.map(r=>[r[0],r]));m.memo=new Map();WXD.set(L,m)}
 const[y,mo,d]=ctYMD(ts),mk=y*400+mo*32+d;if(m.memo.has(mk))return m.memo.get(mk);const v=wxDay(m,y,mo,d);m.memo.set(mk,v);return v}
function wxDay(m,y,mo,d){const day=k=>m.get(new Date(Date.UTC(y,mo-1,d-k)).toISOString().slice(0,10)),r0=day(0);if(!r0)return null;
 const w=r0[1]!=null?rndE(r0[1]):null,prev=[];for(let k=1;k<=7;k++){const r=day(k);if(r&&r[1]!=null)prev.push(rndE(r[1]))}
 const r1=day(1),r2=day(2);return{wday:w,wanom7:w!=null&&prev.length>=4?w-prev.reduce((a,b)=>a+b,0)/prev.length:null,presd1:r0[2]!=null&&r1&&r1[2]!=null?r0[2]-r1[2]:null,
  wmax2:r2&&r2[3]!=null?r2[3]:null,freeze:freezeDays(day)}}
function freezeDays(day){for(let k=0;k<=COLD_SNAP.days;k++){const r=day(k);if(r&&r[4]!=null&&r[4]<=COLD_SNAP.air)return k}return null}
// Salinity against the week before, from the spot's daily means (saldays: [date, mean ppt], the ingest's last ten
// days through today): the day's mean minus the mean of the 7 days before it (at least 4 of them), as the tested
// history did. There is no salinity forecast, so a later day carries the latest day's mean forward, as the outlook
// holds salinity at today's value. Null where the days are missing.
const SALD=new WeakMap();
function salDayInfo(spot,ts){const L=spot&&spot.saldays;if(!L||!L.length)return null;let m=SALD.get(L);
 if(!m){m=new Map(L.map(r=>[r[0],r[1]]));const last=L[L.length-1];m.last=last[0];m.lastV=last[1];m.memo=new Map();SALD.set(L,m)}
 const[y,mo,d]=ctYMD(ts),mk=y*400+mo*32+d;if(m.memo.has(mk))return m.memo.get(mk);
 const val=k=>{const key=new Date(Date.UTC(y,mo-1,d-k)).toISOString().slice(0,10);return m.has(key)?m.get(key):key>m.last?m.lastV:null};
 const v0=val(0),prev=[];for(let k=1;k<=7;k++){const v=val(k);if(v!=null)prev.push(v)}
 const r=v0!=null&&prev.length>=4?v0-prev.reduce((a,b)=>a+b,0)/prev.length:null;m.memo.set(mk,r);return r}
// Whole mph, a half to the even number (12.5 -> 12, 13.5 -> 14): how the tested history rounded the day's wind.
const rndE=x=>{const r=Math.round(x);return r-x===.5&&r%2?r-1:r};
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
// The Louisiana date, whatever the device's time zone. Remembered per hour: it's asked thousands of times a render.
const CTYMD_C=new Map();
const ctYMD=ts=>{const h=Math.floor(ts/36e5);let v=CTYMD_C.get(h);if(!v){if(CTYMD_C.size>2000)CTYMD_C.clear();v=CT_DAY.format(ts).split("-").map(Number);CTYMD_C.set(h,v)}return v.slice()};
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
function addCtx(c,spot,ts){c.ts=c.temp!=null&&c.sal!=null?{t:c.temp,s:c.sal}:null;c.fphase=frontInfo(spot,ts);c.divert=spot.zone==="offshore"?null:divertInfo(spot,ts);c.frun=spot.zone==="offshore"?null:frunInfo(c);c.shrimp=spot.zone==="offshore"?null:shrimpInfo(c,ts);const fb=DATA&&DATA.rivers&&DATA.rivers.miss&&DATA.rivers.miss.flow_br;c.mflow=spot.zone==="offshore"&&fb&&fb.ratio>0?fb.ratio:null;c.lacb=lacBasin(spot);c.monb=c.lacb&&c.mon?{m:c.mon,b:c.lacb}:null;{const W=spot.zone==="offshore"?null:wxDayInfo(spot,ts);c.wday=W&&W.wday;c.wanom7=W&&W.wanom7;c.presd1=W&&W.presd1;c.wmax2=W&&W.wmax2;c.freeze=W&&W.freeze;c.deep=spot.user?null:SPOT_DEEP_FT[spot.id]??null;c.salanom7=spot.zone==="offshore"?null:salDayInfo(spot,ts)}c.lon=spot.lon;c.bwater=c.riv&&ATCH_SWAMP.has(spot.base||spot.id)?{pct:c.riv.pct,trend:c.riv.trend,m:c.mon}:null;return c}

// Sunrise/sunset from lat/lon (NOAA approximation), good to a few minutes
// Remembered per place and day: lightNow asks for three days for every forecast hour of every spot.
const SUN_C=new Map();
function sunMins(lat,lon,dayUTC){
 const key=lat+","+lon+","+dayUTC;let v=SUN_C.get(key);
 if(!v){if(SUN_C.size>20000)SUN_C.clear();v=sunCalc(lat,lon,dayUTC);SUN_C.set(key,v)}return v}
function sunCalc(lat,lon,dayUTC){
 const r=Math.PI/180,n=Math.floor((dayUTC-Date.UTC(new Date(dayUTC).getUTCFullYear(),0,0))/864e5);
 const g=2*Math.PI/365*(n-1);
 const eq=229.18*(0.000075+0.001868*Math.cos(g)-0.032077*Math.sin(g)-0.014615*Math.cos(2*g)-0.040849*Math.sin(2*g));
 const dec=0.006918-0.399912*Math.cos(g)+0.070257*Math.sin(g)-0.006758*Math.cos(2*g)+0.000907*Math.sin(2*g)-0.002697*Math.cos(3*g)+0.00148*Math.sin(3*g);
 const ha=Math.acos(Math.cos(90.833*r)/(Math.cos(lat*r)*Math.cos(dec))-Math.tan(lat*r)*Math.tan(dec))/r;
 return{rise:720-4*(lon+ha)-eq,set:720-4*(lon-ha)-eq};
}
const LIGHT_C=new Map();
function lightNow(spot,ts=Date.now()){
 if(spot.lat==null||spot.lon==null)return null;
 const key=spot.lat+","+spot.lon+","+Math.floor(ts/6e4);let v=LIGHT_C.get(key);
 if(v===undefined){if(LIGHT_C.size>60000)LIGHT_C.clear();v=lightCalc(spot,ts);LIGHT_C.set(key,v)}return v}
function lightCalc(spot,ts){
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
// Moon transit, underfoot, rise and set from a few hours before Louisiana midnight to after the next one.
const MOONC={};
function moonEvents(spot,ts){
 const day0=ctMidnight(ts),key=spot.id+"|"+day0;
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
 const today=ctDay(ts);
 const fmt=t=>(ctDay(t)===today?"":new Date(t).toLocaleDateString([],{timeZone:CT_TZ,weekday:"short"})+" ")+new Date(t).toLocaleTimeString([],{timeZone:CT_TZ,hour:"numeric",minute:"2-digit"});
 return[...solunarWindows(spot,ts),...solunarWindows(spot,ts+864e5)]
  .filter((w,i,a)=>w.to>=ts&&w.from<ts+864e5&&a.findIndex(x=>Math.abs(x.at-w.at)<9e5)===i)
  .map(w=>({label:SOLN[w.k],fromTxt:fmt(w.from),toTxt:fmt(w.to),active:ts>=w.from&&ts<=w.to}));
}
// Strips the characters needed to write HTML from every string in a loaded data file.
// Text is also escaped where it's displayed; this is the second line of defence.
function deepClean(o){if(Array.isArray(o)){for(let i=0;i<o.length;i++){const v=o[i];if(typeof v==="string")o[i]=v.replace(/[<>`]/g,"").replace(/"/g,"'");else if(v&&typeof v==="object")deepClean(v)}}
 else if(o&&typeof o==="object"){for(const k in o){const v=o[k];if(typeof v==="string")o[k]=v.replace(/[<>`]/g,"").replace(/"/g,"'");else if(v&&typeof v==="object")deepClean(v)}}return o}
// The readings a score uses are the same for every fish at a spot, and working out the moon, light and
// front timing is the slow part. So they're worked out once per spot per minute and reused (the page
// scores every fish at every spot on each update). Treat the returned object as read-only.
let COND_CACHE=new WeakMap();
function condFor(spot,ts=Date.now()){
 const key=Math.floor(ts/6e4);let m=COND_CACHE.get(spot);
 if(m&&m.key===key&&m.src===spot.conditions)return m.c;
 const c={...spot.conditions,zone:spot.zone,spot:spot.base||spot.id,salTyp:SAL_TYP[spot.base||spot.id],area:areaOfC(spot),alerts:(spot.alerts||[]).map(a=>a.event).join("|"),light:lightNow(spot,ts),moon:moonInfo(spot,ts),mon:monthOf(ts)};
 if(spot.zone==="offshore"&&spot.depth_ft>0)c.bdepth=spot.depth_ft;
 addCtx(c,spot,ts);COND_CACHE.set(spot,{key,src:spot.conditions,c});return c;
}
function score(spId,spot,ts=Date.now()){return scoreC(spId,condFor(spot,ts),spot.quality||{},ts)}
// Conditions for forecast hour i (shared by the outlook and the best-window finder)
const FC_KEYS=["temp","wind","cloud","pres","tide","trange","front","dtemp","rain","clar","wave","cur","tcur"];
function fcConditions(spot,f,i,ts){
 const c={...spot.conditions,zone:spot.zone,spot:spot.base||spot.id,salTyp:SAL_TYP[spot.base||spot.id],area:areaOfC(spot),light:lightNow(spot,ts),moon:moonInfo(spot,ts),mon:monthOf(ts)};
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
  case"dtemp":{const a=Math.abs(x),dir=x<0?"cooled":"warmed";return a<1?(b&&x<0?`Water cooled ${a.toFixed(1)}°F since yesterday`:"Water temperature steady"):b?`Water ${dir} fast: ${a.toFixed(0)}°F since yesterday`:`Water ${dir} ${a.toFixed(a<2?1:0)}°F since yesterday`}
  case"front":return g?"Warming ahead of a front":b?(x<0?`Cold front just passed (${t} air)`:`Sharp warm-up (${t} air)`):"No front nearby";
  case"rain":return b?`Heavy rain lately (${t})`:"Little rain lately";
  case"light":return g?`Good light (${String(x).toLowerCase()})`:`${x}`;
  case"cloud":return`Cloud cover ${t}`;
  case"bdepth":return g?`Good depth of water (${t})`:`Wrong depth of water (${t})`;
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
  case"wday":return g?`Light wind today (${t})`:b?`${x<4?"Dead calm":"Windy"} today (${t})`:`Breezy today (${t})`;
  case"wanom7":{const m=t.split(" against")[0];return g?(x<-1?`Calmer than the past week (${m})`:"Wind about as usual for the week"):x<0?`Much calmer than the past week (${m})`:`Windier than the past week (${m})`}
  case"presd1":{const m=t.split(" since")[0];return g?`Pressure rising since yesterday (${m})`:x<0?`Pressure falling since yesterday (${m})`:x>=7.5?`Sharp pressure jump since yesterday (${m})`:x>=.3?`Pressure up slightly since yesterday (${m})`:"Pressure steady since yesterday"}
  case"salanom7":{const m=t.split(" against")[0];return g?`Salinity dropping this week (${m} on the past week)`:x>=0?`Salinity steady or rising this week (${m})`:x<-5.443?`Salinity down sharply this week (${m})`:`Salinity down only a little this week (${m})`}
  case"wmax2":return g?`A good blow two days ago (${t} at its strongest)`:x<14.8?`No real blow two days ago (${t} at its strongest)`:`Very windy two days ago (${t} at its strongest)`;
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
 const isLim=R=>!R.nolim&&(R.k==="temp"||R.k==="doxy"||R.k==="storm"||(p.limits||[]).includes(R.k));
 const snap=p.coldsnap?coldSnapInfo(c):null;
 const reason=(()=>{const R=rows.filter(isLim).sort((a,b)=>a.v-b.v)[0];
  return R&&R.v<.375?reasonText(R):snap?snap.txt:top?reasonText(top):""})();
 // A geometric mean alone lets lethal water still score in the 60s (one factor of many). Temperature and measured
 // oxygen are limits, not preferences: below half their subscore they cut the total, down to 15% of it at zero.
 // A fish can name more (p.limits): an open spillway for speckled trout.
 const lim=rows.filter(isLim),lv=lim.length?Math.min(...lim.map(R=>R.v)):1,mult=lv>=.5?1:.15+.85*lv/.5;
 // p.adjust (speckled trout): the spot's monthly level, so a month's average score stays where it was. A factor of
 // weight 0 counts only as a limit and is left out of the rows shown.
 const adj=p.adjust?p.adjust(c):1;
 return{total:Math.round(Math.min(100,100*Math.exp(lg/sw)*mult/adj*(snap?snap.x:1))),wind,snap,rows:rows.filter((R,i)=>wOf(have[i])>0),coverage:sw/tw,limit:mult<1?Math.round(mult*100)/100:null,used:have.length,all:usable.length,
  missing:usable.filter(F=>c[F.k]==null&&F.w>0).map(F=>F.l),reason,comm:ct&&have.some(F=>CT[F.k]&&!(PT&&PT[F.k]))?ct:null,tuned:!!(PT&&have.some(F=>PT[F.k]))};
}
// Every forecast hour for one spot and fish, from..to: the score, whether the hour is fishable light (an hour
// counts only if it ends by about 40 minutes after sunset, so no "best window" runs into the dark), and the
// go / caution / no-go verdict for the person's boat from the same wind, gust and wave forecast.
function fcHours(spot,spId,f,from,to){
 const t0=Date.parse(f.start),S=seaSeries(f),hasW=S.wave.some(v=>v!=null),B=BOATS[boat()],sud=suddenUntil(spot),out=[];
 for(let i=0;i<f.temp.length;i++){const ts=t0+i*36e5;if(ts<from)continue;if(ts>to)break;
  const dark=!SP[spId].night&&(lightNow(spot,ts)==="Night"||lightNow(spot,ts+80*6e4)==="Night"); // Night starts 60 min after sunset: +80 = the hour's end +20
  const r=dark?null:scoreC(spId,fcConditions(spot,f,i,ts),spot.quality||{},ts);
  out.push({ts,v:r&&!r.gate?r.total:null,dark,lv:B?ts<sud?0:fogLevel(seaLevel(B,S.wind[i],S.gust[i],S.wave[i],hasW),S.fog[i]):2})}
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
 const top=wins.reduce((a,b)=>b.v>a.v?b:a),day=ctDay(best.from),same=pool.filter(w=>ctDay(w.from)===day);
 // steady only when the boat-safe windows run on without a gap (a no-go stretch in the middle isn't "steady all day")
 const run=same.every((w,i)=>!i||w.from-same[i-1].from===36e5);
 const lo=Math.min(...same.map(w=>w.v)),steady=run&&same.length>=3&&best.v-lo<=3?{from:same[0].from,to:same[same.length-1].to,lo,hi:best.v}:null;
 return{...best,safe:safe.length>0,rough:top!==best&&top.v>best.v+2&&top.lv!=null&&top.lv<2?top:null,steady}}
function bestWindowFor(spot,spId,hours=36){
 const f=FC&&FC.spots&&FC.spots[spot.id];if(!f)return null;
 return remember(spot,"win|"+spId+"|"+hours,()=>{const now=Date.now();return pickWindow(fcHours(spot,spId,f,now-18e5,now+hours*36e5))});
}
// Best hours already worked out, so a tap doesn't score the whole forecast again. Everything is dropped as soon as
// anything they came from changes: new readings or forecast, the boat, catch-log or community tuning, and every
// quarter hour (windows start at :00 and :30, so none runs past its time). Treat what comes back as read-only.
let MEMO={k:[],spots:new WeakMap(),lists:new Map()};
function memo(){const k=[DATA,FC,FC_WAIT,COMM,COMM_ON,COMM_PLAIN,TUNE,TUNE_ON,boat(),Math.floor(Date.now()/9e5)];
 if(k.some((v,i)=>v!==MEMO.k[i]))MEMO={k,spots:new WeakMap(),lists:new Map()};return MEMO}
function remember(spot,key,work){const M=memo();let m=M.spots.get(spot);if(!m)M.spots.set(spot,m=new Map());
 let v=m.get(key);if(v===undefined){v=work();m.set(key,v)}return v}
// "Sat 6–9 AM", or "Sat 6 AM–5 PM (steady)", plus a warning when even the best window is rough for the boat
function winTxt(w,withDay=true){
 const d=t=>new Date(t).toLocaleDateString([],{timeZone:CT_TZ,weekday:"short"}),h=t=>new Date(t).toLocaleTimeString([],{timeZone:CT_TZ,hour:"numeric"});
 const r=w.steady?`${h(w.steady.from)}–${h(w.steady.to)}, steady`:`${h(w.from)}–${h(w.to)}`;
 return(withDay?d(w.from)+" ":"")+r+(w.safe?"":`, ${LV_TXT[w.lv??1].toLowerCase()} for your boat`)}
function milesJS(la1,lo1,la2,lo2){const r=Math.PI/180,a=Math.sin((la2-la1)*r/2)**2+Math.cos(la1*r)*Math.cos(la2*r)*Math.sin((lo2-lo1)*r/2)**2;return 3959*2*Math.asin(Math.sqrt(a))}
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
// When the scoring itself last changed (shown in "How scores work"). Update this when factors or weights change.
const MODEL_UPDATED="2026-12-24";
const facName=l=>String(l).replace(/\s*\(.*\)$/,"");
// ---- First-visit setup, launch areas, and "Today's best bets" ----
const AREAS=[
 {k:"sw",n:"Southwest",sub:"Cameron, Calcasieu, Sabine",lat:29.8,lon:-93.2},
 {k:"acadiana",n:"Vermilion & Acadiana",sub:"Vermilion Bay, Atchafalaya, Marsh Island",lat:29.7,lon:-91.6},
 {k:"terr",n:"Terrebonne & Lafourche",sub:"Houma, Cocodrie, Fourchon, Leeville",lat:29.3,lon:-90.6},
 {k:"nola",n:"New Orleans & Pontchartrain",sub:"Lake Pontchartrain, Lake Borgne, Rigolets",lat:30.0,lon:-89.9},
 {k:"delta",n:"Plaquemines & the Delta",sub:"Venice, Barataria, Empire, Chandeleur",lat:29.4,lon:-89.6},
 {k:"north",n:"North Louisiana lakes",sub:"Toledo Bend, Caddo, Black Lake, Bistineau",lat:31.8,lon:-92.5},
 {k:"offshore",n:"Offshore",sub:"Rigs, reefs and banks in the Gulf",zone:"offshore"}];
const ymd=ms=>ctDay(ms);   // Louisiana date, the same key scripts/snapshot.js writes
function areaOf(s){if(s.zone==="offshore")return"offshore";let best=null,bd=1e9;
 for(const a of AREAS){if(a.zone)continue;const d=milesJS(s.lat,s.lon,a.lat,a.lon);if(d<bd){bd=d;best=a.k}}return best}
const inArea=(s,k)=>!k||areaOf(s)===k;
// ---- The plan: where you launch, what you fish from, and which spots fit both ----
// Towns someone might launch near. Used for "from Houma" distances and the search box (approximate town centers).
const TOWNS=[["Houma",29.596,-90.719],["Thibodaux",29.796,-90.823],["Raceland",29.727,-90.599],["Larose",29.573,-90.382],["Cut Off",29.543,-90.338],
 ["Galliano",29.442,-90.299],["Golden Meadow",29.379,-90.26],["Leeville",29.249,-90.208],["Port Fourchon",29.114,-90.199],["Grand Isle",29.237,-89.987],
 ["Chauvin",29.439,-90.595],["Cocodrie",29.247,-90.662],["Dulac",29.389,-90.714],["Morgan City",29.699,-91.207],["Franklin",29.796,-91.502],
 ["New Iberia",30.004,-91.819],["Lafayette",30.224,-92.02],["Abbeville",29.975,-92.134],["Delcambre",29.948,-91.989],["Intracoastal City",29.785,-92.155],
 ["Cypremort Point",29.735,-91.84],["Breaux Bridge",30.274,-91.899],["Henderson",30.313,-91.79],["Crowley",30.214,-92.375],["Jennings",30.222,-92.657],
 ["Lake Arthur",30.081,-92.671],["Gueydan",30.026,-92.508],["Opelousas",30.534,-92.081],["Ville Platte",30.688,-92.271],["Lake Charles",30.227,-93.217],
 ["Sulphur",30.237,-93.377],["Hackberry",29.996,-93.342],["Cameron",29.798,-93.325],["Grand Chenier",29.767,-92.975],["Holly Beach",29.771,-93.461],
 ["DeRidder",30.846,-93.289],["Leesville",31.144,-93.261],["New Orleans",29.951,-90.072],["Metairie",29.984,-90.153],["Kenner",29.994,-90.242],
 ["Slidell",30.275,-89.781],["Mandeville",30.358,-90.066],["Covington",30.476,-90.101],["Madisonville",30.405,-90.157],["Hammond",30.504,-90.461],
 ["LaPlace",30.067,-90.482],["Des Allemands",29.824,-90.475],["Chalmette",29.943,-89.963],["Shell Beach",29.867,-89.677],["Hopedale",29.82,-89.66],
 ["Delacroix",29.765,-89.788],["Lafitte",29.697,-90.098],["Belle Chasse",29.855,-89.99],["Pointe a la Hache",29.576,-89.795],["Port Sulphur",29.48,-89.694],
 ["Empire",29.387,-89.597],["Buras",29.352,-89.527],["Venice",29.277,-89.355],["Baton Rouge",30.451,-91.187],["Gonzales",30.238,-90.92],
 ["Denham Springs",30.487,-90.957],["Plaquemine",30.289,-91.234],["Donaldsonville",30.101,-90.994],["Pierre Part",29.961,-91.204],["New Roads",30.701,-91.436],
 ["Bogalusa",30.791,-89.849],["Alexandria",31.311,-92.445],["Marksville",31.128,-92.066],["Natchitoches",31.761,-93.086],["Many",31.569,-93.484],
 ["Zwolle",31.632,-93.644],["Vidalia",31.565,-91.426],["Ferriday",31.63,-91.555],["St. Joseph",31.918,-91.238],["Jena",31.683,-92.134],
 ["Winnfield",31.925,-92.641],["Jonesboro",32.241,-92.716],["Ruston",32.523,-92.638],["Monroe",32.509,-92.119],["Farmerville",32.773,-92.406],
 ["Bastrop",32.783,-91.911],["Rayville",32.477,-91.755],["Delhi",32.457,-91.493],["Tallulah",32.408,-91.187],["Lake Providence",32.805,-91.171],
 ["Homer",32.792,-93.055],["Minden",32.615,-93.287],["Bossier City",32.516,-93.732],["Shreveport",32.525,-93.75],["Mansfield",32.038,-93.7],["Oil City",32.746,-93.974]]
 .map(([n,lat,lon])=>({k:n.toLowerCase().replace(/[^a-z]/g,""),n,lat,lon}));
// The town picked as home, if one was (otherwise home is one of the areas above, or all of Louisiana)
function homeTown(){let k="";try{k=localStorage.getItem("oc-home")||""}catch(e){}return TOWNS.find(t=>t.k===k)||null}
// Where distances are measured from for area k: the home town when it's the one behind that area, else the area's middle
const homeOf=k=>{const t=homeTown(),A=AREAS.find(a=>a.k===k);return t&&areaOf(t)===k?t:A&&A.lat!=null?A:null};
const homeName=k=>{const h=homeOf(k)||AREAS.find(a=>a.k===k);return h?h.n:""};
const HOME_MI=45,HOME_FAR_MI=70,RUN_MI=130;   // inshore spots near a town (the wider one where spots are few), and how far out offshore spots count
function homeReach(t){const n=DATA&&DATA.spots?DATA.spots.filter(s=>!s.user&&s.zone!=="offshore"&&s.lat!=null&&milesJS(t.lat,t.lon,s.lat,s.lon)<=HOME_MI).length:9;return n<5?HOME_FAR_MI:HOME_MI}
// Is this spot one to offer someone launching from area k (and the town they picked in it)?
// Offshore spots count by distance, so a home port and an offshore fish work together.
function nearHome(s,k){if(!k)return true;if(k==="offshore")return s.zone==="offshore";
 const h=homeOf(k);if(s.zone==="offshore")return!!h&&milesJS(h.lat,h.lon,s.lat,s.lon)<=RUN_MI;
 return h&&h===homeTown()?milesJS(h.lat,h.lon,s.lat,s.lon)<=homeReach(h):areaOf(s)===k}
// Places you can fish without a boat, and beaches. Only spots with a public source saying so are listed (sources and
// dates in research/SOURCES.md); a spot that isn't here may still have bank access nobody has confirmed.
//   surf: a beach, fished from the sand, so it isn't offered to boats
//   closed: true, or ["MM-DD","MM-DD"] for the part of the year it's shut
const ACCESS={
 gibeach:{surf:true,bank:"Grand Isle's public beach. The island also has public fishing piers."},
 elmers:{surf:true,bank:"Elmer's Island refuge beach. Walk in from the access road; open about sunrise to sunset."},
 holly:{surf:true,bank:"Holly Beach, along Highway 82."},
 rutherford:{surf:true,bank:"Rutherford Beach, off Highway 82."},
 fourchonbeach:{surf:true,closed:true,bank:"Closed to the public. The port says it stays closed until a new bridge and beach repairs are done."},
 barat:{bank:"Public fishing piers on Grand Isle."},
 pac:{bank:"Five free public piers along Island Road. You need a WMA permit or a license that covers it."},
 cocodrie:{bank:"The banks of Boudreaux and Robinson canals, along Highway 56."},
 dulac:{bank:"Roadside on Falgout Canal Road, and Highway 57 between Dulac and Cocodrie."},
 leeville:{bank:"The public pier at the Leeville boat launch, under the LA 1 expressway."},
 pont:{bank:"St. Tammany Parish pier in Slidell, Bonnabel pier in Metairie, or the New Orleans seawall."},
 tchefuncte:{bank:"Madisonville's public pier, or the bank at Fairview-Riverside State Park."},
 vermilion:{bank:"Cypremort Point State Park's shoreline fishing areas (park fee)."},
 rockefeller:{closed:["12-01","03-01"],bank:"Piers along Price Lake Road. The road is closed December 1 to March 1."},
 lakecharles:{bank:"The pier at Calcasieu Point Landing, or the wharf at White Oak Park."},
 falseriver:{bank:"The public pier by the boat launch in New Roads, at the end of Morrison Parkway."},
 chicot:{bank:"Chicot State Park's 400-foot pier at the North Landing (park fee)."},
 bruin:{bank:"The piers at Lake Bruin State Park (park fee)."},
 claiborne:{bank:"The piers at Lake Claiborne State Park (park fee)."},
 darbonne:{bank:"The pier at Lake D'Arbonne State Park (park fee)."},
 caney:{bank:"The pier at Jimmie Davis State Park (park fee)."},
 bistineau:{bank:"The pier at Lake Bistineau State Park (park fee)."},
 povertypoint:{bank:"The North Marina pier at Poverty Point Reservoir State Park (park fee)."},
 toledo:{bank:"The pier at Cypress Bend Park, or North Toledo Bend State Park (park fee)."},
 caddo:{bank:"The 450-foot pier at Earl G. Williamson Park in Oil City."},
 crosslake:{bank:"The pier at Ford Park in Shreveport."},
 cypressbayou:{bank:"The pier at the public park on the lake near Benton."},
 bussey:{bank:"Three public piers at Bussey Brake."}};
const ACCESS_CHECKED="2027-01-01";
// Shut to the public on that day
function shutOn(s,ts=Date.now()){const c=(ACCESS[s.id]||{}).closed;if(!c)return false;if(c===true)return true;
 const md=ctDay(ts).slice(5);return c[0]<=c[1]?md>=c[0]&&md<c[1]:md>=c[0]||md<c[1]}
// Could you fish this spot the way you fish? Beaches are left out for boats, and without a boat only places with known
// bank, pier or beach access count. This never changes a score, only which spots are put forward.
function fitsYou(s,ts=Date.now()){if(s.user)return true;const a=ACCESS[s.id];if(shutOn(s,ts)&&(a.surf||boat()==="none"))return false;
 return boat()==="none"?s.zone!=="offshore"&&!!a:!(a&&a.surf)}
// Local names for each fish, for the search boxes
const NICK={redfish:"reds red drum rat reds channel bass",trout:"specks speckled spotted seatrout yellowmouth specs",bass:"green trout largemouth lmb black bass",crappie:"sac a lait sacalait white perch sacolait",
 drum:"puppy drum big uglies",sheepshead:"convict sheephead",catfish:"blue cat channel cat flathead goujon opelousas barbue",bream:"brim bluegill perch patassa",chinquapin:"redear shellcracker lake runner",
 choupique:"bowfin shoepick mudfish grinnel",gar:"alligator gar garfish",gaspergou:"gou freshwater drum goo",crab:"blue crabs crabbing",flounder:"flatfish doormat",mahi:"dorado dolphin mahi mahi",cobia:"ling lemonfish",
 tripletail:"blackfish",kingmack:"kingfish king",yft:"yellowfin tuna ahi",blackfin:"tuna",amberjack:"aj donkey",mangrove:"gray snapper black snapper",snapper:"red snapper sow",jack:"crevalle jackfish",
 whitetrout:"sand trout white specks",whitebass:"barfish sandies",striper:"stripers hybrids wiper",vermilion:"beeliner",trigger:"triggerfish",tarpon:"silver king",spotbass:"kentucky bass",pompano:"pomps",grouper:"gag scamp warsaw",wahoo:"hoo"};
const plainTxt=t=>String(t||"").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f'’.]/g,"").replace(/[^a-z0-9]+/g," ").trim();
// Every word typed has to start a word of the name or nickname; "redfish" and "red fish" both find redfish
const findIn=(text,q)=>{const t=" "+plainTxt(text),w=plainTxt(q);return!!w&&(w.split(" ").every(x=>t.includes(" "+x))||t.replace(/ /g,"").includes(w.replace(/ /g,""))&&w.length>=4)};
const fishFinds=(k,q)=>findIn(SP[k].name+" "+k+" "+(NICK[k]||""),q);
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
const spGroup=k=>FRESH_SP.has(k)?"fresh":(SP[k].zone==="offshore"?"off":"salt");
