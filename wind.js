// OceanCast wind and waves: boat sizes and the go / caution / no-go verdict (boatNow), the Wind and waves forecast
// in the spot details (seaState), wind and wave readings in words, and the wind forecast layer on the map. map.html
// loads it after account.js and before app.js; its start-up code stays in app.js. Moved here unchanged from app.js.
const OC_BUILD_WIND="__OC_BUILD__";   // the deploy stamps this with the build id app.js checks
// ---- Wind forecast on the map: while it's on, pins show wind (arrow, speed, gusts) for a chosen hour, coloured by the
// person's own boat limits (the same go / caution / no-go as the rest of the page) ----
let WIND_I=null,WIND_DAY=null;                       // forecast hour slid to (-1 = now); null = follow the day picked on the page
const windNowI=r=>Math.max(0,Math.round((Date.now()-r.t0)/36e5));
// null with no forecast, or one that has run out: the pins then keep their scores
function windRef(){const a=FC&&FC.spots&&Object.values(FC.spots).find(x=>x&&x.start&&x.wind);if(!a)return null;
 const r={t0:Date.parse(a.start),n:a.wind.length};return windNowI(r)<r.n?r:null}
function windIdx(){const r=windRef();if(!r)return 0;
 const day=typeof BBDAY==="string"?BBDAY:"now";if(day!==WIND_DAY){WIND_DAY=day;WIND_I=null}
 return Math.max(windNowI(r),Math.min(r.n-1,WIND_I==null?windDayI(r,day):WIND_I))}
// A day picked on the page: when the plan's top spot has its best 3 hours that day, or noon if it has none
function windDayI(r,day){if(day==="now")return-1;
 const id=typeof PLAN==="object"&&PLAN&&PLAN.ids&&PLAN.ids[0]||sel,s=DATA&&DATA.spots.find(x=>x.id===id),w=s&&dayScore(s,sp,day);
 return Math.round(((w?w.from:ctKeyStart(day)+12*36e5)-r.t0)/36e5)}
const WCLS=v=>v==null?"wn":v<10?"w0":v<15?"w1":v<20?"w2":"w3";      // mph, when fishing without a boat: calm, breezy, windy, strong
function windAt(s,i=windIdx()){const f=FC&&FC.spots&&FC.spots[s.id];if(!f||!f.wind)return null;const S=seaSeries(f);
 return{w:S.wind[i],g:S.gust[i],d:S.dir[i],h:S.wave[i],i}}
// The boat verdict for the hour shown, and why when it isn't the wind or waves. Now: the page's own (boatNow, with
// weather warnings); a later hour: the same rule as the hour-by-hour view.
function windLevel(s,i){const B=BOATS[boat()],r=windRef(),x=windAt(s,i);if(!B||!r||!x||x.w==null)return{lv:null,why:""};
 if(x.i===windNowI(r)){const b=boatNow(s,{...s.conditions,alerts:(s.alerts||[]).map(a=>a.event).join("|")});
  return b&&!b.wait?{lv:b.lv,why:b.lv<2?(b.why.match(/^(?!wind )[^;]*?(?=, wind |;|$)/)||b.why.match(/readings are [^,]*/)||[""])[0]:""}:{lv:null,why:""}}
 const S=seaSeries(FC.spots[s.id]),fog=S.fog[x.i],lv=seaLevel(B,x.w,x.g,x.h,S.wave.some(v=>v!=null));
 if(r.t0+x.i*36e5<suddenUntil(s))return{lv:0,why:"weather warning"};
 return{lv:fogLevel(lv,fog),why:lv!=null&&fogLevel(lv,fog)<lv?"dense fog":""}}
const windClass=(s,x)=>boat()==="none"?WCLS(x.w):["w3","w2","w0"][windLevel(s).lv]||"wn";
const windTime=()=>{const r=windRef(),i=windIdx();return!r||i===windNowI(r)?"Now":new Date(r.t0+i*36e5).toLocaleString([],{timeZone:CT_TZ,weekday:"short",hour:"numeric"})};
function windIcon(s){const x=windAt(s)||{};
 return L.divIcon({className:`pin wpin ${windClass(s,x)}${s.id===sel?" sel":""}${s.user?" user":""}`,iconSize:[0,0],
  html:`<span>${x.d!=null?windArrow(x.d):""}<b>${x.w==null?"–":wspd(x.w)}</b>${x.g!=null&&x.g>=x.w+5?`<i>g${wspd(x.g)}</i>`:""}${windWaves(s,x)?`<em>${windWaves(s,x)}</em>`:""}</span>`})}
// Offshore, the waves matter as much as the wind, so they're on the pin
const windWaves=(s,x)=>s.zone==="offshore"&&x&&x.h!=null?x.h<1?"<1ft":Math.round(x.h)+"ft":"";
const windWide=s=>{const x=windAt(s);return 56+(x&&x.g!=null&&x.g>=x.w+5?26:0)+(windWaves(s,x)?34:0)};
// When pins overlap, the roughest forecast keeps its numbers: a calm pin never covers a no-go one
const windPri=s=>{const x=windAt(s);return x?({w3:3e3,w2:2e3,wn:1e3})[windClass(s,x)]||0:0};
// ---- Arrows between the pins: the nearest forecasts, blended. Longer and heavier is stronger. They show how the wind
// lies, not whether it's safe: only the pins carry numbers and the boat colors, and nothing is drawn far from a forecast.
const WIND_FAR=35;                                   // miles
// pts: [[lat, lon, mph, degrees it comes from]]. null where there's no forecast near enough, or the nearest disagree
function windBlend(pts,la,lo){
 const k=Math.cos(la*Math.PI/180),n=[];for(const p of pts){const d=((p[0]-la)**2+((p[1]-lo)*k)**2)*4774;if(n.length<4||d<n[3][0]){n.push([d,p]);n.sort((a,b)=>a[0]-b[0]);n.length=Math.min(4,n.length)}}
 if(!n.length||n[0][0]>WIND_FAR**2)return null;
 let w=0,v=0,x=0,y=0;for(const[d,p] of n){const q=1/(d+4),a=p[3]*Math.PI/180;w+=q;v+=q*p[2];x+=q*Math.sin(a);y+=q*Math.cos(a)}
 return Math.hypot(x,y)/w<.6?null:{w:v/w,d:(Math.atan2(x,y)*180/Math.PI+360)%360}}
let WIND_CV=null;
function windField(kept,items){
 const on=MAP&&OVLAYER.wind&&windRef();if(!on){if(WIND_CV){WIND_CV.remove();WIND_CV=null}return}
 if(!MAP.getPane("wind")){const p=MAP.createPane("wind");p.style.zIndex=450;p.style.pointerEvents="none";
  MAP.on("zoomstart",()=>{if(WIND_CV)WIND_CV.hidden=true}).on("moveend",()=>{if(OVLAYER.wind){declutterPins();windStrip()}}).on("click",e=>{if(OVLAYER.wind&&!pinNear(e.containerPoint)){WIND_SPOT=e.latlng;WIND_SEL=sel;windStrip()}})}
 if(!WIND_CV){WIND_CV=L.DomUtil.create("canvas","",MAP.getPane("wind"));WIND_CV.setAttribute("aria-hidden","true")}
 const M=100,z=MAP.getSize(),W=z.x+2*M,H=z.y+2*M,r=Math.min(2,devicePixelRatio||1),cv=WIND_CV,i=windIdx();   // M: a margin, so a drag doesn't show an edge
 cv.hidden=false;cv.width=W*r;cv.height=H*r;cv.style.width=W+"px";cv.style.height=H+"px";L.DomUtil.setPosition(cv,MAP.containerPointToLayerPoint([-M,-M]));
 const pts=[];for(const s of DATA.spots){const x=!s.user&&windAt(s,i);if(x&&x.w!=null&&x.d!=null)pts.push([s.lat,s.lon,x.w,x.d])}
 const c=cv.getContext("2d"),G=56,o=MAP.project(MAP.containerPointToLatLng([-M,-M])),base=$("basesel").value,dark=base==="sat"||(shadeDark()&&base!=="chart"&&base!=="shade");
 c.scale(r,r);c.lineCap=c.lineJoin="round";
 for(let Y=Math.ceil(o.y/G)*G;Y<o.y+H;Y+=G)for(let X=Math.ceil(o.x/G)*G+(Y/G%2?G/2:0);X<o.x+W;X+=G){     // on a grid fixed to the map, so arrows stay put when it's dragged
  const x=X-o.x,y=Y-o.y;
  if(kept.some(k=>Math.abs(k.p.x+M-x)<k.w/2+16&&Math.abs(k.p.y+M-10-y)<30)||items.some(k=>Math.hypot(k.p.x+M-x,k.p.y+M-y)<18))continue;
  const ll=MAP.unproject([X,Y]),b=windBlend(pts,ll.lat,ll.lng);if(!b||b.w<1)continue;
  const l=Math.min(21,6+b.w*.6),h=Math.min(8,3.5+b.w*.18),t=Math.min(4,1.3+b.w*.085);
  c.save();c.translate(x,y);c.rotate(b.d*Math.PI/180);c.beginPath();c.moveTo(0,-l);c.lineTo(0,l);c.moveTo(-h,l-h*1.15);c.lineTo(0,l);c.lineTo(h,l-h*1.15);
  c.lineWidth=t+2.4;c.strokeStyle=dark?"rgba(4,18,34,.75)":"rgba(255,255,255,.8)";c.stroke();c.lineWidth=t;c.strokeStyle=dark?"#dbe9f7":"#123a63";c.stroke();c.restore()}}
// ---- The week under the slider, for one spot: the spot tapped or picked if it's on the map, or the one nearest the middle ----
let WIND_WEEK={},WIND_RO=null,WIND_SPOT=null,WIND_SEL=null;
function windSubject(){
 const B=MAP.getBounds(),c=MAP.getCenter(),has=s=>FC.spots[s.id]&&FC.spots[s.id].wind,near=(la,lo)=>DATA.spots.filter(has).map(s=>[milesJS(la,lo,s.lat,s.lon),s]).sort((a,b)=>a[0]-b[0])[0];
 if(WIND_SPOT&&WIND_SEL===sel&&B.contains(WIND_SPOT)){const n=near(WIND_SPOT.lat,WIND_SPOT.lng);if(n)return{s:n[1],mi:n[0]}}
 const s=DATA.spots.find(x=>x.id===sel);if(s&&has(s)&&B.contains([s.lat,s.lon]))return{s,mi:0};
 const n=near(c.lat,c.lng);return n?{s:n[1],mi:0}:null}
// What changes next after hour i: the wind swinging round for 3 hours or more, and the boat color. Worse counts at once;
// better only when it lasts 3 hours. lv: a level for each hour, or null
function windNext(d,w,lv,i){
 const o={turn:null,lv:null},n=d.length,far=(a,b)=>Math.abs((a-b+540)%360-180),max=Math.min(n,i+97);
 if(d[i]!=null)for(let j=i+1;j+2<max;j++)if([0,1,2].every(k=>d[j+k]!=null&&w[j+k]>=5&&far(d[j+k],d[i])>=67)){o.turn=j;break}
 if(lv[i]!=null)for(let j=i+1;j<n;j++){if(lv[j]==null||lv[j]===lv[i])continue;
  if(lv[j]<lv[i]||[1,2].every(k=>lv[j+k]>lv[i])){o.lv=j;break}}
 return o}
function windStrip(){
 const el=$("wbweek"),tx=$("wbspot"),r=windRef();if(!el||!r||!OVLAYER.wind||!MAP)return;
 const u=windSubject();if(!u)return;const s=u.s,i0=windNowI(r),i=windIdx(),N=r.n-i0,S=seaSeries(FC.spots[s.id]),bt=boat()!=="none";
 const at=j=>new Date(r.t0+j*36e5),when=j=>at(j).toLocaleString([],{timeZone:CT_TZ,weekday:"short",hour:"numeric"}),C=["w0","w1","w2","w3","wn"];
 const key=[s.id,i0,boat()].join(),old=WIND_WEEK.k===key&&WIND_WEEK.f===FC&&WIND_WEEK.d===DATA&&Date.now()-WIND_WEEK.t<6e4;   // the same while the slider moves
 const cl=old?WIND_WEEK.c:Array.from({length:N},(_,k)=>{const x=windAt(s,i0+k);return x&&x.w!=null?bt?["w3","w2","w0"][windLevel(s,i0+k).lv]||"wn":WCLS(x.w):"wn"});
 if(!old)WIND_WEEK={k:key,f:FC,d:DATA,t:Date.now(),c:cl};
 let g="",days="";for(let a=0,k=1;k<=N;k++)if(k===N||cl[k]!==cl[a]){g+=`<i class="wk${C.indexOf(cl[a])>3?"n":C.indexOf(cl[a])}" style="left:${a/(N-1)*100}%;width:${(k-a)/(N-1)*100}%"></i>`;a=k}
 for(let k=1;k<N;k++)if(ctHour(r.t0+(i0+k)*36e5)===0)days+=`<b style="left:${k/(N-1)*100}%">${N-k>14?at(i0+k).toLocaleDateString([],{timeZone:CT_TZ,weekday:"short"}):""}</b>`;
 el.innerHTML=g+days;
 const lv=Array.from({length:r.n},(_,j)=>j<i0?null:({w0:2,w2:1,w3:0})[cl[j-i0]]??null),nx=windNext(S.dir,S.wind,bt?lv:[],i),say=[];
 // a warning, an advisory or an old or missing reading has no known end: never say it eases
 if(nx.lv!=null&&lv[nx.lv]>lv[i]&&(windLevel(s,i).why.match(/warning|storm|advisory|check|readings/)||stormWarn(s)))nx.lv=null;
 if(nx.lv!=null)say.push(`<b>${lv[nx.lv]>lv[i]?"Eases to "+["","caution","OK"][lv[nx.lv]]:["No-go","Caution"][lv[nx.lv]]+" from"} ${when(nx.lv)}</b>`);
 if(nx.turn!=null)say.push(`${say.length?"t":"T"}urns ${windCompass(S.dir[nx.turn])} about ${when(nx.turn)}`);
 if(tx)tx.innerHTML=`<b>${u.mi>=1?`${Math.round(u.mi)} mi from your tap: `:""}${esc(s.name)}</b> ${windLine(s)}${say.length?". "+say.join("; "):""}.`;
 if(!WIND_RO&&window.ResizeObserver){WIND_RO=new ResizeObserver(()=>$("mapcard").style.setProperty("--wbh",$("windbar").offsetHeight+"px"));WIND_RO.observe($("windbar"))}}   // the map key sits just above the bar
// "E 12 mph, gusts 20 · waves 2 ft · caution for your small boat (dense fog)"
function windLine(s){const x=windAt(s);if(!x||x.w==null)return"no wind forecast for this hour";
 const v=windLevel(s),bt=BOAT_SHORT[boat()];
 return`${x.d!=null?windCompass(x.d)+" ":""}${wspd(x.w)} ${windUnit()}${x.g!=null&&x.g>=x.w+5?`, gusts ${wspd(x.g)}`:""}${x.h!=null?` · waves ${ftTxt(x.h)}`:""}${!bt?"":v.lv==null?" · no wave forecast, so not judged for your boat"
  :` · ${["no-go","caution","OK"][v.lv]} for your ${bt}${v.why?` (${esc(v.why)})`:""}`}`}
const windTip=s=>`${esc(s.name)}, ${windTime()==="Now"?"now":windTime()}: ${windLine(s)}`;
// Where the numbers come from and when they were fetched, or why there are none
function windNote(){if(!windRef())return FC_WAIT?"Loading the wind forecast. Pins show scores until it's here.":"The wind forecast isn't available right now, so pins still show scores.";
 const t=FC.generated?Date.parse(FC.generated):NaN,m=(Date.now()-t)/6e4;
 return`Pins show wind, not scores. Arrows are blended from the forecasts nearby (National Weather Service or Open-Meteo)${isNaN(t)?"":m>=GO_MAX_MIN?`. <b>This copy is ${ageTxt(m)}</b>, so check a newer forecast before you go`:`, updated ${new Date(t).toLocaleTimeString([],{timeZone:CT_TZ,hour:"numeric",minute:"2-digit"})}`}.`}
function windBarSync(){
 const r=windRef(),rg=$("wbrange"),tl=$("wbtime"),bar=$("windbar"),o=OVLAYER.wind;if(!rg||!tl)return;
 if(bar)bar.hidden=!o||!r;
 if(o){const nt=windNote();if(o.note!==nt){o.note=nt;renderOvNote()}}
 if(!r)return;
 const i=windIdx(),tx=windTime();rg.min=windNowI(r);rg.max=r.n-1;rg.value=i;rg.setAttribute("aria-valuetext",tx);
 tl.textContent=tx;const nb=$("wbnow");if(nb)nb.hidden=tx==="Now";
 const kt=windUnit()==="kt",bt=BOAT_SHORT[boat()],k=$("wbkey"),dot=(c,t)=>`<span><i class="wk${c}"></i>${t}</span>`;
 windStrip();
 if(k)k.innerHTML=(bt?`<span class="wb-u">Your ${bt}:</span>`+dot(0,"Wind OK")+dot(2,"Caution")+dot(3,"No-go")+(DATA&&DATA.spots.some(s=>MK[s.id]&&MAP.hasLayer(MK[s.id])&&windLevel(s).lv==null)?dot("n","Not known"):"")
  :(kt?["under 9","9–13","13–17","17+"]:["under 10","10–15","15–20","20+"]).map((c,j)=>dot(j,c)).join(""))+`<span>${kt?"knots":"mph"}, g = gusts</span>`}
function windPins(){if(!MAP||!DATA)return;
 if(windRef())for(const s of DATA.spots){const m=MK[s.id];if(m&&MAP.hasLayer(m)){const a=windIcon(s),b=m.options.icon.options;if(a.options.html!==b.html||a.options.className!==b.className)m.setIcon(a);
  const t=m.getTooltip();if(t)t.setContent(windTip(s))}}
 windBarSync();declutterPins()}
function windMapRefresh(){
 const on=!!OVLAYER.wind,bar=$("windbar");if(bar)bar.hidden=!on||!windRef();
 if(!on)WIND_I=WIND_SPOT=null;
 if(!on&&WIND_CV)windField();
 if(DATA)render();else if(on)windBarSync();
}
// ---- Boat sizes for the wind and waves go/no-go ----
const BOATS={small:{n:"Small boat (under 25 ft)",go:[3,15],cau:[5,20]},mid:{n:"Mid-size (25-35 ft)",go:[4,17],cau:[6,22]},large:{n:"Large offshore (35 ft+)",go:[6,22],cau:[8,28]}};
// Most Louisiana inshore boats are under 25 ft, so the go / no-go check assumes a small boat until told otherwise
const BOAT_OPTS={...Object.fromEntries(Object.entries(BOATS).map(([k,b])=>[k,b.n])),none:"No boat (bank, pier or wading)"};
function boat(){try{const v=localStorage.getItem("boat");return v&&BOAT_OPTS[v]?v:"small"}catch(e){return"small"}}
function setBoat(v){try{localStorage.setItem("boat",v)}catch(e){}seaState();if(OVLAYER.wind)windPins()}
// ---- Wind and waves: the forecast many people come for ----
// The NWS gridded forecast comes first (official, and it forecasts waves for bays, sounds and Lake
// Pontchartrain); the model forecast (Open-Meteo wind; marine-model waves offshore) fills any gaps.
const WU_KEY="oc-windunit";
function windUnit(){try{return localStorage.getItem(WU_KEY)==="kt"?"kt":"mph"}catch(e){return"mph"}}
function setWindUnit(u){try{localStorage.setItem(WU_KEY,u==="kt"?"kt":"mph")}catch(e){}seaState();if(typeof windMapRefresh==="function")windMapRefresh()}
const wspd=v=>v==null?null:Math.round(windUnit()==="kt"?v*0.868976:v);
// Remembered per forecast object (a new forecast.json makes new objects)
const SEAS_C=new WeakMap();
function seaSeries(f){if(f&&typeof f==="object"){let v=SEAS_C.get(f);if(!v){v=seaCalc(f);SEAS_C.set(f,v)}return v}return seaCalc(f)}
function seaCalc(f){
 const S=f&&f.sea,n=f&&f.wind?f.wind.length:0;
 const pick=(a,b)=>{const o=new Array(n);for(let i=0;i<n;i++)o[i]=a&&a[i]!=null?a[i]:b&&b[i]!=null?b[i]:null;return o};
 return{nws:!!S,office:S&&S.office,n,wind:pick(S&&S.wind,f&&f.wind),gust:pick(S&&S.gust,f&&f.gust),
  dir:pick(S&&S.dir,f&&f.wdir),wave:pick(S&&S.wave,f&&f.wave),per:pick(S&&S.per,null),fog:pick(f&&f.fog,null)}}
// Arrow points the way the wind blows (NWS directions are where it comes from)
const windArrow=d=>d==null?"":`<svg class="wa" viewBox="0 0 24 24" aria-hidden="true" style="transform:rotate(${Math.round(d)}deg)"><path d="M12 3v16M6 13l6 7 6-7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
// 2 = go, 1 = caution, 0 = no-go, null = unknown. Gusts over the caution wind limit turn "go" into "caution".
function seaLevel(B,w,g,h,hasW){
 if(w==null||(hasW&&h==null))return null;
 const hh=hasW?h:0;let lv=(hh<=B.go[0]&&w<=B.go[1])?2:(hh<=B.cau[0]&&w<=B.cau[1])?1:0;
 if(lv===2&&g!=null&&g>B.cau[1])lv=1;return lv}
// Dense fog (visibility a quarter mile or less, the NWS dense fog limit): at most "caution", whatever the wind.
// Running a marsh or a ship channel blind is how boats get lost or hit. Fog alone never makes it "no-go".
const DENSE_FOG_MI=0.25;
const fogLevel=(lv,v)=>lv!=null&&v!=null&&v<=DENSE_FOG_MI?Math.min(lv,1):lv;
const fogTxt=v=>v<0.1?"under 0.1 mi":`${v<0.95?v.toFixed(v<0.3?2:1):Math.round(v)} mi`;
const LV_TXT=["No-go","Caution","Go"];
// One line for the score header: go / caution / no-go for the person's boat right now, from the same
// forecast and limits as the Wind and waves section. Severe marine alerts and storms override it.
const BOAT_SHORT={small:"small boat",mid:"mid-size boat",large:"large boat"};
// "Can I get in?" for inshore spots: how far the water is running above or below the tide tables (wind and
// river push it around), from the spot's own gauge or the nearest gauged spot within 20 miles, plus a
// warning when a strong north-wind front is coming (north wind drains the marsh). Only shown when it matters.
// The water level against the tide table near a spot: {a: feet, from: the gauge's name when it isn't this spot's own}, or null
function waterNow(spot){
 let a=spot.conditions&&spot.conditions.wl_anom,from=null;
 if(a==null){let best=null;for(const x of DATA.spots){const v=x.conditions&&x.conditions.wl_anom;if(v==null||x.user||x.zone==="offshore")continue;
   const d=milesJS(spot.lat,spot.lon,x.lat,x.lon);if(d<=20&&(!best||d<best.d))best={d,v,x}}
  if(best){a=best.v;from=`${best.x.name} gauge, ${Math.round(best.d)} mi away`}}
 return a==null?null:{a,from}}
// Only water with a tide drains behind a front: not the inland lakes
const tidal=spot=>!((spot.quality||{}).not_applicable||[]).includes("tide");
const frontDrain=f=>`North wind to ${f.nwind} mph behind the front ${Date.parse(f.t)<=Date.now()?"that passed ":""}${whenTxt(Date.parse(f.t))} can drain the marsh fast.`;
function waterAccess(spot){
 if(!DATA||spot.zone==="offshore"||spot.lat==null)return null;
 const W=waterNow(spot),a=W&&W.a,from=W&&W.from;
 const fr=tidal(spot)&&(spot.fronts||[]).find(f=>{const h=(Date.parse(f.t)-Date.now())/36e5;return h>-6&&h<36&&(f.nwind||0)>=15});
 const past=fr&&Date.parse(fr.t)<=Date.now(),front=fr?frontDrain(fr):"";
 if(a==null||Math.abs(a)<0.5)return front?{lv:1,label:past?"Front passed":"Front coming",txt:front}:null;
 const ft=Math.abs(a).toFixed(1),src=from?` (${from})`:"";
 if(a<=-1)return{lv:0,label:"Low water",txt:`${ft} ft below the tide table${src}. Shallow marsh, ponds and some launches may be hard to reach. ${front}`.trim()};
 if(a<0)return{lv:1,label:"Water low",txt:`${ft} ft below the tide table${src}. Shallow flats may be dry. ${front}`.trim()};
 if(a>=1.5)return{lv:0,label:"High water",txt:`${ft} ft above the tide table${src}. Launches, roads and docks may be flooded.`};
 return{lv:1,label:"Water high",txt:`${ft} ft above the tide table${src}. Grass edges are flooded. ${front}`.trim()}}
// "Can I get in?" for the plan: today from the gauges, a later day from the fronts in the forecast (north wind behind
// a front drains the marsh for about a day). null where the tide doesn't matter or there's nothing to go on.
function waterFor(spot,day){
 if(!DATA||spot.zone==="offshore"||spot.lat==null||!tidal(spot))return null;
 if(day==="now"||day===ctDay(Date.now())){const w=waterAccess(spot);if(w)return w;
  const W=waterNow(spot);return W?{lv:2,label:"Normal",txt:"Close to the tide table."}:null}
 const t0=ctKeyStart(day),f=(spot.fronts||[]).find(f=>{const t=Date.parse(f.t);return(f.nwind||0)>=15&&t<t0+20*36e5&&t>t0-18*36e5});
 if(f)return{lv:1,label:"May run low",txt:frontDrain(f)};
 return Array.isArray(spot.fronts)?{lv:2,label:"No front due",txt:"Nothing in the forecast to drain the marsh."}:null}
// This hour's forecast wind at the spot (the NWS grid first), the same number the boat verdict uses
function fcWindNow(spot){const f=FC&&FC.spots&&FC.spots[spot.id];if(!f||!f.wind)return null;
 const S=seaSeries(f),t0=Date.parse(f.start);let i=0;while(i<S.n-1&&t0+i*36e5<Date.now()-18e5)i++;return S.wind[i]}
// The Wind cell: the reading, plus the forecast when they disagree by 8 mph or more. Readings often come from a
// gauge in a sheltered harbor (Lake Pontchartrain: 3 mph at the lakefront, 16 forecast for the open lake).
function windShown(spot,c,dir){if(c.wind==null)return null;const fw=fcWindNow(spot),d=dir&&c.wdir!=null?" "+windCompass(c.wdir):"";
 return `${c.wind} mph${d}`+(fw!=null&&Math.abs(fw-c.wind)>=8?` · forecast ${Math.round(fw)}`:"")}
// "Go" is never said on readings this old (minutes): a warning could have gone out since. (STALE_MIN, in app.js, is when
// the page calls the data itself old.)
const GO_MAX_MIN=180;
// What "now" may be called. "old": the readings are 3 hours old or more, so nothing says "now" or "live" and the day
// they're from is shown. "dark": it's night, so a calm wind isn't put as "Go" (except for fish caught at night).
const NOW_AT={lat:29.9,lon:-91};
function nowState(fish,spot){const old=dataAge()>=GO_MAX_MIN;
 return{old,dark:!old&&!(fish&&SP[fish]&&SP[fish].night)&&lightNow(spot&&spot.lat!=null?spot:NOW_AT)==="Night"}}
const readDay=()=>{const t=new Date(DATA.generated);return ctDay(t)===ctDay(Date.now())?t.toLocaleTimeString([],{timeZone:CT_TZ,hour:"numeric",minute:"2-digit"}):t.toLocaleDateString([],{timeZone:CT_TZ,weekday:"short",month:"short",day:"numeric"})};
const lvNow=(lv,S)=>S.old?LV_TXT[lv]:S.dark&&lv===2?"Wind OK now":LV_TXT[lv]+" now";
const dataAge=()=>DATA&&DATA.generated?(Date.now()-new Date(DATA.generated))/6e4:0;
// Short, sudden warnings: forecast wind and waves don't show them, so hours before one ends are no-go in the hourly
// view and the best windows too (one with no end time counts for 2 hours)
const SUDDEN=/(Tornado|Special Marine|Severe Thunderstorm) Warning/i;
// A spot under a hurricane or tropical storm warning, from NHC's own warned stretches of coast (latest.json tropical.warn),
// whether or not the spot's own Weather Service alert loaded: "hurricane warning", "tropical storm warning", "?" when a
// storm threatens and its warnings couldn't be read, or null. Inland lakes within 40 miles of the warned coast count too.
const WARN_MI=40;
function stormWarn(spot){const T=DATA&&DATA.tropical;if(!T||!(T.rank>=4||T.warn&&T.warn.length)||spot.lat==null)return null;
 if(!T.warn)return!tidal(spot)?null:T.level==="warning"?"storm warning":"?";
 const kx=Math.cos(spot.lat*Math.PI/180)*69.1,xy=p=>[(p[1]-spot.lon)*kx,(p[0]-spot.lat)*69.1];let hit=null;
 for(const[k,path]of T.warn)for(let i=0;i<path.length&&hit!=="H";i++){const a=xy(path[i]),b=xy(path[i+1]||path[i]),dx=b[0]-a[0],dy=b[1]-a[1],L=dx*dx+dy*dy,
   t=L?Math.max(0,Math.min(1,-(a[0]*dx+a[1]*dy)/L)):0;if(Math.hypot(a[0]+t*dx,a[1]+t*dy)<=WARN_MI)hit=k}
 return hit==="H"?"hurricane warning":hit?"tropical storm warning":T.warn_unsure&&T.rank>=4&&tidal(spot)?"?":null}   // one storm's warnings loaded, another's didn't
function suddenUntil(spot){let t=0;const sw=spot&&stormWarn(spot);if(sw&&sw!=="?")t=Date.parse(DATA.tropical.generated)+36*36e5||Date.now()+36*36e5;   // warnings go up about 36 hours ahead
 for(const a of spot&&spot.alerts||[])if(SUDDEN.test(a.event||""))t=Math.max(t,Date.parse(a.ends)||Date.now()+72e5);return t}
function boatNow(spot,c){
 if(boat()==="none")return null;               // fishing from the bank: no boat verdict
 const B=BOATS[boat()]||BOATS.small,f=FC&&FC.spots&&FC.spots[spot.id];let w=c.wind,g=null,h=c.wave,hasW=c.wave!=null,fog=null;
 if(!f&&FC_WAIT)return{wait:true};          // gusts come with the forecast: don't say "Go" before they're known
 if(f&&f.wind){const S=seaSeries(f),t0=Date.parse(f.start);let i=0;while(i<S.n-1&&t0+i*36e5<Date.now()-18e5)i++;
  hasW=S.wave.some(v=>v!=null);if(S.wind[i]!=null){w=S.wind[i];g=S.gust[i];h=S.wave[i]}fog=S.fog[i]}
 let lv=seaLevel(B,w,g,h,hasW),why=w==null?"":`wind ${wspd(w)} ${windUnit()}${g!=null&&g>=w+5?`, gusts ${wspd(g)}`:""}${hasW&&h!=null?`, waves ${ftTxt(h)}`:""}`;
 if(fog!=null&&fog<=1&&lv!=null){const lv2=fogLevel(lv,fog);why=(lv2<lv||fog<=DENSE_FOG_MI?`dense fog (visibility ${fogTxt(fog)})`:`patchy fog (visibility ${fogTxt(fog)})`)+(why?", "+why:"");lv=lv2}
 const al=c.alerts||"",tr=DATA&&DATA.tropical,sw=stormWarn(spot);
 if(SEV.test(al)||(spot.zone==="offshore"&&tr&&tr.rank>=4)){lv=0;why="weather warning or storm"}
 else if(sw&&sw!=="?"){lv=0;why=sw}
 else if(/Small Craft/i.test(al)&&lv!=null){lv=Math.min(lv,1);why="small craft advisory"+(why?", "+why:"")}
 if(/Dense Fog/i.test(al)&&lv!=null&&lv>0){lv=Math.min(lv,1);if(!/fog/.test(why))why="dense fog advisory"+(why?", "+why:"")}
 // Warnings that couldn't be looked up are not "no warnings"
 if(spot.alerts==null&&!al&&lv!=null){lv=Math.min(lv,1);why="couldn't check for weather warnings"+(why?", "+why:"")}
 if(sw==="?"&&lv!=null&&lv>0){lv=1;why="couldn't check for storm warnings"+(why?", "+why:"")}
 let old=false;
 // Readings 3 hours old or more (the hourly update stopped): never "Go" on them, and say how old they are
 const genAge=dataAge();
 if(genAge>=GO_MAX_MIN&&lv!=null){lv=Math.min(lv,1);old=true;why=(why?why+"; ":"")+`readings are ${ageTxt(genAge)}, check the marine forecast before you go`;
  return{lv,why,old,boat:BOAT_SHORT[boat()]||"boat"}}
 if(genAge>=90&&lv!=null)why=(why?why+"; ":"")+`checked ${ageTxt(genAge).replace(/ old$/," ago")}`;
 if(!f&&lv!=null){const ws=spot.quality&&spot.quality.sources&&spot.quality.sources.wind_mph,gen=DATA&&DATA.generated?Math.max(0,(Date.now()-new Date(DATA.generated))/6e4):0,
   age=ws&&ws.age_min!=null?ws.age_min+gen:gen;old=age>=90;
  if(why)why+=(old&&!/weather warning|small craft/.test(why)?` (${ageTxt(age).replace(/ old$/," ago")})`:"")+", gusts unknown"}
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
 const sud=suddenUntil(spot),L=S.wind.map((w,i)=>t0+i*36e5<sud?0:fogLevel(seaLevel(B,w,S.gust[i],S.wave[i],hasW),S.fog[i]));
 const tsOf=i=>t0+i*36e5,dayKey=ctDay;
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
 const tm=ts=>new Date(ts).toLocaleTimeString([],{timeZone:CT_TZ,hour:"numeric"}),dn=ts=>new Date(ts).toLocaleDateString([],{timeZone:CT_TZ,weekday:"short"});
 let stretch;
 if(best&&best[1]-best[0]>=known-1&&known>24)stretch="Calm enough for this boat for the whole forecast.";
 else if(best&&best[1]-best[0]>=3){const a=tsOf(best[0]),z=tsOf(best[1]);
  stretch=`Best stretch: <b>${dn(a)} ${tm(a)}${dayKey(a)===dayKey(z)?"–"+tm(z):" to "+dn(z)+" "+tm(z)}</b> (${best[1]-best[0]} hours).`}
 else stretch="No stretch of 3 or more hours is calm enough for this boat in the next 7 days.";
 if(!hasW)stretch+=" No wave forecast here, so this uses wind only.";
 // Dense fog in the next two days: when, so "caution" on a calm morning isn't a puzzle
 {let a=null,z=null,lo=9;for(let i=i0;i<Math.min(n,i0+48);i++){const v=S.fog[i];if(v!=null&&v<=DENSE_FOG_MI){if(a==null)a=i;z=i;lo=Math.min(lo,v)}else if(a!=null)break}
  if(a!=null){const fa=tsOf(a),fz=tsOf(z)+36e5;stretch+=` <span class="ww-fog">Dense fog forecast <b>${dayKey(fa)===dayKey(now)?"":dn(fa)+" "}${tm(fa)}–${tm(fz)}</b> (visibility down to ${fogTxt(lo)}): caution until it lifts.</span>`}}
 // Day rows with 3-hour detail
 const days=[];{let cur=null;for(let i=i0;i<n;i++){const k=dayKey(tsOf(i));if(!cur||cur.k!==k){cur={k,ts:tsOf(i),all:[]};days.push(cur)}cur.all.push(i)}}
 const chev=`<svg class="ww-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
 const rows=days.slice(0,7).map((d,di)=>{
  const dl=d.all.filter(i=>lightNow(spot,tsOf(i))!=="Night"),ix=dl.length?dl:d.all,lv=lvOf(ix);
  const ws=pickI(S.wind,ix),gs=pickI(S.gust,ix).filter(x=>x!=null),wv=pickI(S.wave,ix);
  const gmax=gs.length?Math.max(...gs):null,wmax=Math.max(...ws.filter(x=>x!=null),0);
  const name=di===0&&d.k===dayKey(now)?"Today":new Date(d.ts).toLocaleDateString([],{timeZone:CT_TZ,weekday:"short"});
  const hrs=d.all.filter(i=>ctHour(tsOf(i))%3===0).map(i=>{const ts=tsOf(i),w=S.wind[i],g=S.gust[i],h=S.wave[i],p=S.per[i];
   return`<div class="ww-h${L[i]!=null?" l"+L[i]:""}${lightNow(spot,ts)==="Night"?" night":""}"><span>${new Date(ts).toLocaleTimeString([],{timeZone:CT_TZ,hour:"numeric"})}</span>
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
 let grid="";for(let i=i0+1;i<n;i++){const d=new Date(tsOf(i));if(ctHour(tsOf(i))===0)grid+=`<line x1="${X(i).toFixed(1)}" x2="${X(i).toFixed(1)}" y1="${P.t}" y2="${P.t+ih}" class="ww-grid"/>${X(i)+30<W-P.r-14?`<text x="${(X(i)+4).toFixed(1)}" y="${P.t-5}" class="ww-t">${d.toLocaleDateString([],{timeZone:CT_TZ,weekday:"short"})}</text>`:""}`}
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
