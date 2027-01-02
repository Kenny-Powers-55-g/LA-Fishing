// The page and the script files before this one (scoring.js, account.js, wind.js, myalerts.js, catches.js) must all
// have run, and come from the same deploy (the deploy stamps each with one build id). map.html already asks once more
// for a file that didn't run. If one is still missing, or a slow network handed over a fresh page with an older saved
// copy of a file (or the other way round), reload once. If a file is still missing after that, say so plainly rather
// than leave the page stuck on "Loading".
{const OC_BUILD="__OC_BUILD__",m=document.querySelector('meta[name="oc-build"]'),pb=m&&m.content,
  parts={"scoring.js":typeof OC_BUILD_SCORING==="string"?OC_BUILD_SCORING:null,"account.js":typeof OC_BUILD_ACCOUNT==="string"?OC_BUILD_ACCOUNT:null,
   "wind.js":typeof OC_BUILD_WIND==="string"?OC_BUILD_WIND:null,"myalerts.js":typeof OC_BUILD_ALERTS==="string"?OC_BUILD_ALERTS:null,
   "catches.js":typeof OC_BUILD_CATCHES==="string"?OC_BUILD_CATCHES:null},
  missing=Object.keys(parts).filter(k=>parts[k]==null),
  stale=!!pb&&(pb!==OC_BUILD||Object.values(parts).some(v=>v!=null&&v!==OC_BUILD));
 if(missing.length||stale){let again=false;try{const key=[pb,OC_BUILD,...Object.values(parts)].join("|");again=sessionStorage.getItem("oc-build-retry")===key;if(!again)sessionStorage.setItem("oc-build-retry",key)}catch(e){again=true}
  if(!again){location.reload();throw new Error("the page and its script files are from different deploys or didn't all load; reloading")}
  if(missing.length){
   const d=document.createElement("div");d.id="ocfail";d.setAttribute("role","alert");
   d.style.cssText="position:fixed;left:12px;right:12px;bottom:calc(12px + env(safe-area-inset-bottom,0px));z-index:99999;max-width:520px;margin:0 auto;padding:14px 16px;border-radius:12px;background:#0b2a3c;color:#fff;font:15px/1.45 system-ui,-apple-system,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.35)";
   d.innerHTML='<b>Part of OceanCast didn\'t load.</b> Check your connection, or a content blocker if you use one, then reload. <button type="button" style="margin-left:6px;padding:6px 14px;border:0;border-radius:8px;background:#fff;color:#0b2a3c;font:inherit;font-weight:600;cursor:pointer">Reload</button>';
   d.querySelector("button").onclick=()=>{try{sessionStorage.removeItem("oc-build-retry")}catch(e){}location.reload()};
   (document.body||document.documentElement).appendChild(d);
   const st=document.getElementById("status");if(st)st.textContent="Couldn't load";
   throw new Error("couldn't load "+missing.join(", "))}}}
function esc(s){return String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
// Next highs and lows from latest.json "tides" (ingest.py v3)
function tideTimes(spot,ts=Date.now()){
 const list=(spot.tides||[]).map(x=>({t:Date.parse(x.t),v:x.v,type:x.type})).filter(x=>!isNaN(x.t));
 return list.filter(x=>x.t>=ts).slice(0,4);
}
// A spot's highs and lows, parsed and in time order
const tideExt=spot=>(spot.tides||[]).map(x=>({t:Date.parse(x.t),v:+x.v,type:x.type})).filter(x=>!isNaN(x.t)&&!isNaN(x.v)).sort((a,b)=>a.t-b.t);
// Predicted tide (ft above MLLW) at time t, on a cosine curve between the high and low either side of it; null
// outside the list, or when a high or low is missing between them (two highs in a row)
function tideLevel(ex,t){
 for(let i=0;i+1<ex.length;i++){const a=ex[i],b=ex[i+1];
  if(t>=a.t&&t<=b.t)return a.type&&a.type===b.type?null:a.v+(b.v-a.v)*(1-Math.cos(Math.PI*(t-a.t)/((b.t-a.t)||1)))/2}
 return null}
// Tide curve for the next 30 hours, drawn between predicted highs and lows (cosine shape)
function tideChart(spot,now=Date.now()){
 const ex=tideExt(spot);
 const t0=now-3*36e5,t1=now+30*36e5;
 if(ex.length<3||ex[0].t>now||ex[ex.length-1].t<now+6*36e5)return"";
 const lvl=t=>tideLevel(ex,t);
 const pts=[];for(let t=t0;t<=t1;t+=9e5){const v=lvl(t);if(v!=null)pts.push([t,v])}
 if(pts.length<10)return"";
 const W=600,H=120,P=18,vs=pts.map(p=>p[1]),lo=Math.min(...vs),hi=Math.max(...vs),rg=Math.max(hi-lo,.2);
 const X=t=>(t-t0)/(t1-t0)*W,Y=v=>P+(H-2*P)*(1-(v-lo)/rg);
 const d=pts.map((p,i)=>`${i?"L":"M"}${X(p[0]).toFixed(1)} ${Y(p[1]).toFixed(1)}`).join("");
 const lab=ex.filter(x=>x.t>t0+18e5&&x.t<t1-18e5).map(x=>{const y=Y(x.v),up=x.type==="H";
  return`<circle cx="${X(x.t).toFixed(1)}" cy="${y.toFixed(1)}" r="3" fill="var(--ac)"/><text x="${X(x.t).toFixed(1)}" y="${(up?y-6:y+14).toFixed(1)}" text-anchor="middle" font-size="11" fill="var(--mu)">${up?"H":"L"} ${new Date(x.t).toLocaleTimeString([],{timeZone:CT_TZ,hour:"numeric",minute:"2-digit"})}</text>`}).join("");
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
 const fs=g.levels&&(g.levels.minor||g.levels.action),wd=t=>new Date(t).toLocaleDateString([],{timeZone:CT_TZ,weekday:"short",month:"short",day:"numeric"});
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
 if(inshore&&ws>=15)t.push(`${ws>=20?"Windy":"Breezy"}: fish a protected shoreline where you can hold the boat and the water is usually cleaner.`);
 const fp=c.fphase;
 if(fp&&fp.ph==="pre")t.push(`Cold front due ${whenTxt(Date.parse(fp.f.t))}${fp.f.drop_f?` (about ${fp.f.drop_f}°F cooler behind it)`:""}. Fish usually feed hard in the day before a front: go early, and be off the water before the wind shift and storms.`);
 else if(fp&&fp.ph==="passing")t.push(`A cold front is passing: expect a sudden wind shift to the north, gusts and possible storms. Watch the radar.`);
 else if(fp&&/^post[12]/.test(fp.ph)){
  t.push(`The front came through ${whenTxt(Date.parse(fp.f.t))}${fp.f.drop_f?`, about ${fp.f.drop_f}°F cooler`:""}. Clear skies and a cold north wind slow fish down: fish slower and deeper, and the afternoon warm-up is often best.`);
  if(inshore&&(fp.f.nwind||0)>=15)t.push(c.wl_anom!=null&&c.wl_anom>=0.4
   ?`North wind up to ${fp.f.nwind} mph behind the front will push this high water back out of the marsh. It can drop fast: watch your way back out of shallow ponds, and fish the drains as it falls.`
   :`North wind up to ${fp.f.nwind} mph behind the front pushes water out of the marsh, so tides run low and shallow ponds drain. Fish the deeper bayous, drains and channel edges where shrimp and bait get flushed out.`);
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
 const wsrc=((spot.quality||{}).sources||{}).weed||{},weedMi=wsrc.map_mi!==undefined?wsrc.map_mi:c.weed;   // what the map shows, when it has one
 if(!inshore&&weedMi!=null&&weedMi<=25){
  const age=spot.quality&&spot.quality.sources&&spot.quality.sources.weed?Math.round(spot.quality.sources.weed.age_min/1440):null;
  t.push(`Satellite shows floating sargassum about ${weedMi} mi from here${age!=null?` (image from ${age} day${age===1?"":"s"} ago; weed drifts, so search around it)`:""}. Run the weedlines and patches: mahi, tripletail and bait hold underneath. Turn on Weedlines on the map.`);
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
 if(c.alerts&&SEV.test(c.alerts))return{lvl:"nogo",txt:"No-go — severe weather warning"};
 if(c.wave!=null&&c.wave>=7)return{lvl:"nogo",txt:`No-go — seas ${c.wave} ft`};
 if(c.wind!=null&&c.wind>=28)return{lvl:"nogo",txt:`No-go — wind ${c.wind} mph`};
 if((c.wave!=null&&c.wave>=4)||(c.wind!=null&&c.wind>=20))return{lvl:"caution",txt:"Caution — rough for small craft"};
 if(spot.alerts==null)return{lvl:"caution",txt:"Caution — couldn't check for weather warnings"};
 if(dataAge()>=GO_MAX_MIN)return{lvl:"caution",txt:`Caution — readings are ${ageTxt(dataAge())}`};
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
function writeHash(){const h=`#${sp}/${sel}`;if(location.hash!==h)try{history.replaceState(history.state||{oc:1},"",h)}catch(e){}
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
let DATA=null,FC=null,sp="redfish",sel=null;
// Anonymous visit counts (count.js): which parts of the app a visit looked at, once per visit each
const ocEvent=n=>{try{if(window.ocCount)window.ocCount.event(n)}catch(e){}};
const $=id=>document.getElementById(id);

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
 const g0=scoreC(sp,fcConditions(spot,f,0,Date.parse(f.start)),spot.quality||{},Date.now());
 if(hr.every(x=>x.v==null&&!x.dark)&&g0.gate){el.innerHTML=`<h3>7-day outlook</h3><div class="note">${esc(g0.gate)}</div>`;return}
 const fmt=ts=>new Date(ts).toLocaleTimeString([],{timeZone:CT_TZ,hour:"numeric"}),byDay={};
 for(const h of hr)(byDay[ctDay(h.ts)]=byDay[ctDay(h.ts)]||[]).push(h);
 const list=Object.values(byDay).map(pickWindow).filter(Boolean);
 if(!list.length){el.innerHTML=`<h3>7-day outlook</h3><div class="note">Not enough forecast data.</div>`;return}
 // Best day: the best window the boat can go out in, if any day has one
 const pool=list.some(d=>d.safe)?list.filter(d=>d.safe):list,best=pool.reduce((a,b)=>b.v>a.v?b:a);
 const wd=ts=>new Date(ts).toLocaleDateString([],{timeZone:CT_TZ,weekday:"short",month:"numeric",day:"numeric"});
 el.innerHTML=`<h3>7-day outlook: ${SP[sp].name} at ${esc(spot.name)}</h3>${tzNote()}
  <p class="o7-best">${best.safe?"Best day":"Best scores (rough for your boat)"}: <b>${new Date(best.from).toLocaleDateString([],{timeZone:CT_TZ,weekday:"long"})}, ${esc(winTxt(best,false))}</b> (${best.v})</p>${frontWatch(spot)}`+
  list.map((d,i)=>{const day=Object.values(byDay).find(a=>dayKey(a[0].ts)===dayKey(d.from)),lit=day.filter(h=>h.v!=null),S=seaSeries(f),t0=Date.parse(f.start);
   const spk=lit.length>1?`<svg class="o7-sp" viewBox="0 0 72 24" aria-hidden="true"><polyline points="${lit.map((h,j)=>`${(j/(lit.length-1)*72).toFixed(1)},${(24-Math.max(0,h.v-40)/60*22).toFixed(1)}`).join(" ")}" fill="none" stroke="${col(d.v)}" stroke-width="2"/></svg>`:"";
   const wv=day.filter(h=>!h.dark).map(h=>S.wind[Math.round((h.ts-t0)/36e5)]).filter(v=>v!=null);
   const start=ctMidnight(d.from);
   return`<button type="button" class="o7${i>=4?" dim":""}" data-hsday="${start}"><span class="o7-d">${new Date(d.from).toLocaleDateString([],{timeZone:CT_TZ,weekday:"short"})} ${ctParts(d.from).d}</span>${spk}<span class="o7-w">${esc(winTxt(d,false))}${wv.length?`<span class="note"> · wind ${spdRange(wv.map(v=>v))} ${windUnit()}</span>`:""}</span><b class="score" data-s="${SCN(d.v)}">${d.v}</b>${boatChip(d.lv,true)}</button>`}).join("")+
  `<div class="note" style="margin-top:8px">Best 3-hour window each day that ends before dark and stays within the wind and wave limits for your boat (when none does, it says so). Wind, rain, pressure and tides are forecasts, and later days are less reliable (faded). ${spot.zone==="offshore"?"Sea temperature, waves and current are model forecasts.":"Water temperature is estimated from the air-temperature forecast; salinity and water level are held at today's values."}</div>`;
}
let MAP=null,MK={};
// Satellite imagery layers (NASA GIBS). Dates step back a day if the newest tiles are not ready yet.
// Satellite layers from NASA GIBS. Each satellite's newest day can be several days old, so the
// page checks recent days on a tile over the Louisiana coast and uses the newest one with data.
const SATL={
 sst:{n:"Sea temperature"},                     // drawn by setSst below
 // Water color: drawn from NASA's chlorophyll pictures in our own colors, newest clear look first (see setChl).
 // In order of preference: PACE sees the shallow coast, which NOAA's satellites leave blank; they fill in offshore.
 chl:{n:"Water color",chl:true,
  src:[{id:"OCI_PACE_Chlorophyll_a",who:"NASA PACE"},{id:"VIIRS_NOAA21_Chlorophyll_a",who:"NOAA-21"},
       {id:"VIIRS_NOAA20_Chlorophyll_a",who:"NOAA-20"},{id:"MODIS_Aqua_L2_Chlorophyll_A",who:"NASA Aqua"}]},
 // True-color photos at 30 m from NASA's Harmonized Landsat Sentinel-2 (HLS). Each pass covers only a strip of the
 // coast and has its clouds, so the page lays several together (photoOrder, photoBlend); one can be picked alone.
 photo:{n:"Satellite photo",photo:true,
  tips:"Brown and green water is muddy or river water; dark blue is clean. White is cloud. Each place shows its newest clear look, so a dotted line marks where two days meet; tap the map for the date there, or pick one pass to see a single day.",
  src:[{id:"HLS_S30_Nadir_BRDF_Adjusted_Reflectance",tms:"GoogleMapsCompatible_Level12",who:"Sentinel-2"},
       {id:"HLS_L30_Nadir_BRDF_Adjusted_Reflectance",tms:"GoogleMapsCompatible_Level12",who:"Landsat"}]}
};
const GIBS="https://gibs.earthdata.nasa.gov/wmts/epsg3857/best";
const PROBE=[[6,26,15],[6,26,16]];          // z/y/x tiles over the Louisiana shelf
let SATLAYER=null,SATREQ=0,SATKEY="";      // SATKEY: the satellite layer's part of the map legend
const satDate=o=>new Date(Date.now()-o*864e5).toISOString().slice(0,10);
// Recent photo passes over the Louisiana coast and the stack to draw: chosen by the hourly job (ocean.json "photo"),
// which scores each pass's clear and cloudy share along the coast, so the page doesn't download tiles to find out.
async function photoList(){
 const d=await ovData("ocean.json"),ph=d&&d.photo;
 if(!ph||!Array.isArray(ph.passes)||!ph.passes.length)return null;
 const src=Object.fromEntries(SATL.photo.src.map(x=>[x.id,x]));
 const passes=ph.passes.filter(p=>src[p.id]).map(p=>({...p,src:src[p.id]}));
 return{passes,checked:ph.checked||"",stack:(ph.stack||[]).map(i=>passes[i]).filter(Boolean)};
}
const passLabel=p=>{const seen=p.clear+p.cloud,cl=seen>0?p.cloud/seen:0;
 return`${new Date(p.date+"T12:00:00Z").toLocaleDateString([],{timeZone:CT_TZ,month:"short",day:"numeric"})} · ${p.src.who}${cl>=.5?" · cloudy":cl>=.15?" · some cloud":""}`};
// Which passes to lay together, first choice first: the job's stack (it covers the coast) plus any other mostly clear
// pass, newest first. Cloudy passes come last, so they only fill what the clear ones miss. At most PHOTO_MAX.
const PHOTO_MAX=8,PHOTO_TILES=new Map();
function photoOrder(passes,stack){
 const clean=p=>p.cloud<.15*(p.clear+p.cloud),newest=(a,b)=>clean(b)-clean(a)||(a.date<b.date?1:a.date>b.date?-1:b.clear-a.clear);
 const more=passes.filter(p=>!stack.includes(p)&&clean(p)&&p.clear>=.02).sort(newest).slice(0,Math.max(0,PHOTO_MAX-stack.length));
 return[...stack,...more].sort(newest)}
// Darker than a print as delivered: lift it and strengthen the colour, so mud, green and clean water separate
const PHOTO_TONE=Uint8ClampedArray.from({length:256},(_,v)=>282*(1-Math.exp(-2*v/255)));
// Lay one pass (RGBA pixels d, changed in place) into tile t {px, have, ix}. have: 0 nothing, 1 cloud, 2 a clear look; ix: which
// pass each pixel came from + 1. Only gaps and cloud are written over. Returns the share with a clear look.
function photoBlend(t,d,n,W=256){
 const N=W*W,cl=new Uint8Array(N),B=8;
 // Zoomed out, GIBS averages see-through pixels in as black: take the black back out
 for(let q=0;q<N*4;q+=4){const a=d[q+3];if(a<64)d[q+3]=0;else if(a<255){const k=255/a;d[q]*=k;d[q+1]*=k;d[q+2]*=k;d[q+3]=255}}
 // Pinholes: glint and very dark water come through as scattered see-through pixels. Fill from the pixels around them.
 for(let r=0;r<3;r++){const fill=[];
  for(let y=0;y<W;y++)for(let x=0;x<W;x++){const p=y*W+x;if(d[p*4+3]>127)continue;let c=0,R=0,G=0,Bl=0;
   for(let j=-1;j<2;j++)for(let i=-1;i<2;i++){const X=x+i,Y=y+j;if(X<0||Y<0||X>=W||Y>=W)continue;const q=(Y*W+X)*4;if(d[q+3]>127){c++;R+=d[q];G+=d[q+1];Bl+=d[q+2]}}
   if(c>2)fill.push(p*4,R/c,G/c,Bl/c)}
  for(let i=0;i<fill.length;i+=4){const q=fill[i];d[q]=fill[i+1];d[q+1]=fill[i+2];d[q+2]=fill[i+3];d[q+3]=255}
  if(!fill.length)break}
 // Cloud by 8-pixel blocks, so a cloud's ragged edge goes with it
 for(let y=0;y<W;y+=B)for(let x=0;x<W;x+=B){let c=0;
  for(let j=0;j<B;j++)for(let i=0;i<B;i++){const q=((y+j)*W+x+i)*4;if(d[q+3]>127&&Math.min(d[q],d[q+1],d[q+2])>=165)c++}
  if(c>6)for(let j=0;j<B;j++)cl.fill(1,(y+j)*W+x,(y+j)*W+x+B)}
 let ok=0;
 for(let p=0,q=0;p<N;p++,q+=4){
  if(d[q+3]>127&&t.have[p]<(cl[p]?1:2)){
   const r=PHOTO_TONE[d[q]],g=PHOTO_TONE[d[q+1]],b=PHOTO_TONE[d[q+2]],m=(r+g+b)/3;
   t.px[q]=m+(r-m)*1.3;t.px[q+1]=m+(g-m)*1.3;t.px[q+2]=m+(b-m)*1.3;t.px[q+3]=255;t.have[p]=cl[p]?1:2;t.ix[p]=n+1}
  if(t.have[p]===2)ok++}
 return ok/N}
const photoImg=u=>new Promise(res=>{const im=new Image();im.crossOrigin="anonymous";im.onload=()=>res(im);im.onerror=()=>res(null);im.src=u});
// A dotted line where two days' photos meet, so the join isn't taken for a mud line
function photoSeams(g,t){
 const day=p=>t.have[p]===2?t.list[t.ix[p]-1].date:"";g.fillStyle="rgba(255,255,255,.85)";
 for(let y=0;y<255;y++)for(let x=0;x<255;x++){const p=y*256+x,a=t.ix[p];if(a===t.ix[p+1]&&a===t.ix[p+256]||(x+y)%6>1)continue;
  const d=day(p),r=day(p+1),b=day(p+256);if(d&&(r&&r!==d||b&&b!==d))g.fillRect(x,y,1.5,1.5)}}
// Draws one map tile: fetches passes in order and stops as soon as there's a clear look everywhere, so most tiles need
// only one or two. GIBS tells browsers not to keep its tiles, so finished ones are kept here (about 30 MB at most).
async function photoTile(el,c,list,id,done){            // done(false): nothing could be fetched
 const g=el.getContext("2d",{willReadFrequently:true}),key=`${id}/${c.z}/${c.x}/${c.y}`,old=PHOTO_TILES.get(key);
 const put=t=>{g.putImageData(new ImageData(t.px,256,256),0,0);photoSeams(g,t)};
 el._photo=old;if(old){PHOTO_TILES.delete(key);PHOTO_TILES.set(key,old);put(old);return done(true)}
 const t={px:new Uint8ClampedArray(262144),have:new Uint8Array(65536),ix:new Uint8Array(65536)},s=document.createElement("canvas");s.width=s.height=256;
 const sg=s.getContext("2d",{willReadFrequently:true}),url=p=>`${GIBS}/${p.src.id}/default/${p.date}/${p.src.tms}/${c.z}/${c.y}/${c.x}.png`;
 let bad=0,drawn=false;el._photo=t;t.list=list;
 for(let n=0;n<list.length;n++){
  const im=await photoImg(url(list[n]));if(el._gone)return;if(!im){bad++;continue}
  sg.clearRect(0,0,256,256);sg.drawImage(im,0,0);const d=sg.getImageData(0,0,256,256).data;
  let any=false;for(let i=3;i<d.length&&!any;i+=4)any=d[i]>127;if(!any)continue;
  const share=photoBlend(t,d,n);put(t);if(!drawn){drawn=true;done(true)}
  if(share>.995)break}
 if(!bad){PHOTO_TILES.set(key,t);if(PHOTO_TILES.size>80)PHOTO_TILES.delete(PHOTO_TILES.keys().next().value)}
 if(!drawn)done(bad<list.length)}
let PhotoGrid=null,PHOTO_NOTE="";
function photoLayer(list,id){                       // list: first choice first
 if(!PhotoGrid)PhotoGrid=L.GridLayer.extend({createTile(c,done){const el=document.createElement("canvas");el.width=el.height=256;
  const o=this.options;o.busy++;photoTile(el,c,o.list,o.id,ok=>{o[ok?"good":"bad"]++;photoSoon();setTimeout(()=>done(null,el),0)}).catch(()=>{}).then(()=>{o.busy--;photoSoon()});return el}});
 const l=new PhotoGrid({list,id,good:0,bad:0,busy:0,maxNativeZoom:12,maxZoom:17,className:"phototiles",attribution:"Imagery: NASA HLS (Landsat, Sentinel-2) via GIBS"});
 return l.on("tileunload",e=>{e.tile._gone=true})}
const photoDay=d=>new Date(d+"T12:00:00Z").toLocaleDateString([],{timeZone:CT_TZ,month:"short",day:"numeric"});
const photoAge=d=>{const n=Math.round((Date.parse(satDate(0))-Date.parse(d))/864e5);return n<1?"today":n===1?"1 day ago":n+" days ago"};
// The photo's date at a point, or null: read from the tile on the map
function photoDateAt(ll){
 if(!SATLAYER||!SATLAYER.options.list)return null;
 for(const{el,coords:c}of Object.values(SATLAYER._tiles||{})){const t=el._photo;if(!t||c.z!==SATLAYER._tileZoom)continue;
  const w=MAP.project(ll,c.z),x=Math.floor(w.x-c.x*256),y=Math.floor(w.y-c.y*256);if(x<0||y<0||x>255||y>255)continue;
  const p=y*256+x;return t.ix[p]?{date:t.list[t.ix[p]-1].date,who:t.list[t.ix[p]-1].src.who,cloud:t.have[p]===1}:null}
 return null}
// Added to a map tap's depth line
function photoTap(ll){
 const el=$("depthinfo"),f=photoDateAt(ll);if(!f||!DEPTHPIN||!DEPTHPIN.getLatLng().equals(ll))return;
 const s=document.createElement("div");s.className="note";
 s.textContent=f.cloud?`Satellite photo here: cloud on ${photoDay(f.date)}, so the water is hidden.`:`Satellite photo here: ${photoDay(f.date)}, ${photoAge(f.date)}. Wind and tide move mud lines, so check the water before you commit.`;
 el.appendChild(s)}
// The legend: the dates of the photos on screen, most of the view first
function photoLegend(){
 if(!SATLAYER||!SATLAYER.options.list){if(PHOTO_NOTE){PHOTO_NOTE="";renderOvNote()}return}
 const o=SATLAYER.options,b=MAP.getBounds(),n={};let px=0,cloud=0;
 for(let i=0;i<24;i++)for(let j=0;j<24;j++){const f=photoDateAt(L.latLng(b.getSouth()+(i+.5)/24*(b.getNorth()-b.getSouth()),b.getWest()+(j+.5)/24*(b.getEast()-b.getWest())));
  if(f){px++;if(f.cloud)cloud++;else n[f.date]=(n[f.date]||0)+1}}
 const days=Object.keys(n).filter(d=>n[d]>=Math.max(2,px*.02)).sort(),last=days[days.length-1];
 const when=!days.length?o.busy?"loading…":px?"only cloud here":o.bad&&!o.good?"the photos aren't loading right now":o.list.length===1?`the ${photoDay(o.list[0].date)} pass doesn't cover this view`:"no recent photo here"
  :days.length===1?`${photoDay(last)}, ${photoAge(last)}`:`${photoDay(days[0])} to ${photoDay(last)}, newest ${photoAge(last)}`;
 const key=px?[["#9a8a5e","muddy"],["#5f8f6a","stained"],["#0f5a63","clean"]].map(([c,t])=>`<span class="phkey"><i style="background:${c}"></i>${t}</span>`).join(""):"";
 const note=`Satellite photo: ${when}${key?" "+key:""}${cloud>px*.02?" · white = cloud":""}${days.length>1?" · dotted = two days meet":""}`;
 if(note!==PHOTO_NOTE){PHOTO_NOTE=note;renderOvNote()}}
let photoTimer=0;const photoSoon=()=>{if(!photoTimer)photoTimer=setTimeout(()=>{photoTimer=0;if(MAP)photoLegend()},300)};
function showPhoto(list,id){
 if(SATLAYER)MAP.removeLayer(SATLAYER);
 SATLAYER=photoLayer(list,id).addTo(MAP);MAP.off("moveend",photoSoon).on("moveend",photoSoon)}
async function setPhoto(S,req){
 const note=$("satnote"),pl=await photoList();if(req!==SATREQ)return;
 if(!pl||!pl.stack.length){note.textContent="No recent satellite photo covers the Louisiana coast right now. Try again later.";return}
 const{passes,stack}=pl,list=photoOrder(passes,stack),days=list.map(p=>p.date).sort();
 note.innerHTML=`${S.n}s, 30 m: <select id="satpass" aria-label="Which satellite pass"><option value="">Newest clear look, ${photoDay(days[0])}–${photoDay(days[days.length-1])}</option>${passes.map((p,i)=>`<option value="${i}">${esc(passLabel(p))}</option>`).join("")}</select> ${S.tips}`;
 showPhoto(list,"best"+pl.checked);
 $("satpass").onchange=e=>{if(req!==SATREQ)return;const p=passes[+e.target.value];
  if(e.target.value==="")showPhoto(list,"best"+pl.checked);else showPhoto([p],p.id+p.date)};
}
// ---- Sea temperature: NASA JPL's daily MUR map (cells a little over half a mile wide), from the same GIBS tiles. NASA's picture uses one
// set of colours for the whole world from 32 to 90 °F, so the Gulf comes out as one wash. Each colour stands for a 0.27 °F step,
// so the page turns it back into degrees, then colours the range that's off Louisiana today. ----
const SST_ID="GHRSST_L4_MUR_Sea_Surface_Temperature",SST_TMS="GoogleMapsCompatible_Level7",SST_Z=7;
// NASA's colours in order (GIBS colour map GHRSST_Sea_Surface_Temperature v1.3): under 0 °C, then every 0.15 °C up to 32 °C and over
const SST_NASA="2b001a2d001c30001f3300223500243800273b002b3f012e4201324501354801394b023d4e024151024555024958024d5b03515f035562035965035d6904616c046670056a73056e7606717806737906757a06777906777807777507757207746f07726b087067086e62086c5e08695a09675609655109634d0961490a5e450a5c410a5a3d0a58390a56350b54300b512c0b4f280b4d250c4c220d4b200e4b1e104d1e124e1e14511e16541e18571e1a5a1f1c5d1e1e601e21631f23661f25691f276c1f2a701f2c731f2e761f30791f327c1f357f1f3782203985203b88203d8b20408e20429120449420469721499b214b9e214ea12151a42254a72257aa235aad235db02460b32464b62567b9256abb266ebe2671c22775c52878c8287bcb297fce2982d12a85d42a88d72a8bda2b8edd2b92e02c95e32c98e62d9ce92e9fec2ea3ef2fa6f230aaf530acf42fadf02eaee82daede2badd029abbf27a8ab25a69823a48520a3711ea35d1ba54819a7351aaa251caf1720b30d26b7062dbb0137be0042c2004cc50057c90062cc006dcf0078d30083d7008eda0099de00a5e100b0e500bbe800c5ec00d0ef00dbf300e5f600edf700f3f700f8f500fcf300feef00ffea00ffe400ffdf00ffd900ffd400ffce00ffc900ffc400ffbf00ffb900ffb400ffaf00ffaa00ffa400ff9f00ff9900ff9400ff8e00ff8900ff8300fe7e00fd7a00fc7500fb7100fa6d00f86a00f66600f46200f25f00f05b00ee5700ec5300ea5000e84c00e64900e44500e24200e03e00de3b00dc3700da3300d83000d52d00d22a00ce2700ca2500c52200c02000bb1f00b51d00b01b00ab1900a61700a115009c14009712009110008c0e00870c00820a007c08007807007305006e03006b0200";
const SST_KEY=(()=>{const m=new Map();for(let i=0;i<SST_NASA.length/6;i++)m.set(parseInt(SST_NASA.substr(i*6,6),16),i?((i-1)*.15+.075)*1.8+32:32);return m})();
// A pixel's temperature in °F. Some browsers nudge the colours they hand back, so a near miss takes the closest one; anything else is NaN.
function sstF(r,g,b,memo){const k=r<<16|g<<8|b;let v=SST_KEY.get(k);if(v!==undefined)return v;v=memo&&memo.get(k);if(v!==undefined)return v;
 let bd=13;v=NaN;for(const[c,f]of SST_KEY){const d=(r-(c>>16))**2+(g-(c>>8&255))**2+(b-(c&255))**2;if(d<bd){bd=d;v=f}}if(memo)memo.set(k,v);return v}
const SST_TILES=new Map(),SST_MEMO=new Map();let SST=null,SST_TOP=null;      // SST: {date, at, scale, all: the whole coast's scale, fit: "More contrast" is on}, SST_TOP: the newest day
// NASA's picture steps 0.27 °F at a time, which would draw as rings in calm water: average each cell with the cells around it
// that are within one step. A real edge jumps further than that, so it stays sharp.
function sstSmooth(a){const o=new Float32Array(a.length);for(let y=0;y<256;y++)for(let x=0;x<256;x++){const v=a[y*256+x];let t=0,n=0;
  for(let j=Math.max(0,y-2);j<=Math.min(255,y+2);j++)for(let i=Math.max(0,x-2);i<=Math.min(255,x+2);i++){const u=a[j*256+i];if(Math.abs(u-v)<.4){t+=u;n++}}
  o[y*256+x]=n?t/n:v}
 return o}
// One tile as 256 x 256 temperatures (NaN = no reading), or null when NASA has no such tile. No connection is an error.
function sstTile(date,z,x,y){const k=`${date}/${SST_TMS}/${z}/${y}/${x}`;let p=SST_TILES.get(k);if(p){SST_TILES.delete(k);SST_TILES.set(k,p);return p}
 p=(async()=>{const c=new AbortController(),t=setTimeout(()=>c.abort(),15000);let b;
   try{const r=await fetch(`${GIBS}/${SST_ID}/default/${k}.png`,{signal:c.signal});if(r.status===404||r.status===400)return null;if(!r.ok)throw new Error("tile "+r.status);b=await r.blob()}finally{clearTimeout(t)}
   const u=URL.createObjectURL(b);try{const im=await new Promise((ok,no)=>{const i=new Image();i.onload=()=>ok(i);i.onerror=()=>no(new Error("tile"));i.src=u});
    const cv=document.createElement("canvas");cv.width=cv.height=256;const g=cv.getContext("2d",{willReadFrequently:true});g.drawImage(im,0,0);
    const d=g.getImageData(0,0,256,256).data,o=new Float32Array(65536);for(let i=0,j=0;i<65536;i++,j+=4)o[i]=d[j+3]<128?NaN:sstF(d[j],d[j+1],d[j+2],SST_MEMO);return sstSmooth(o)}finally{URL.revokeObjectURL(u)}})();
 SST_TILES.set(k,p);p.catch(()=>SST_TILES.delete(k));if(SST_TILES.size>40)SST_TILES.delete(SST_TILES.keys().next().value);return p}
// Cool to warm with no green in it: green is the scores' colour
const SST_RAMP=["#4f3fa6","#2f66d0","#57aeea","#f6e9ac","#f7b73c","#e66a26","#a81c2c"].map(h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)));
const sstRgb=p=>{const q=Math.max(0,Math.min(1,p))*(SST_RAMP.length-1),i=Math.min(SST_RAMP.length-2,Math.floor(q)),f=q-i;return SST_RAMP[i].map((v,j)=>Math.round(v+(SST_RAMP[i+1][j]-v)*f))};
// Which colour each temperature gets, from the readings off Louisiana today: half by degrees, half by how much water is that
// warm, so the small differences offshore still show on a day when the bays are 20 degrees colder. Never stretched over less than min °F.
function sstScale(vals,min=6){const a=vals.filter(isFinite).sort((x,y)=>x-y);if(a.length<50)return null;
 let lo=a[Math.floor(a.length*.01)],hi=a[Math.floor(a.length*.99)];if(hi-lo<min){const m=(lo+hi)/2;lo=m-min/2;hi=m+min/2}
 const K=64,w=.5*Math.min(1,(hi-lo)/12),q=[];for(let i=0,j=0;i<=K;i++){const t=lo+(hi-lo)*i/K;while(j<a.length&&a[j]<=t)j++;q.push(j/a.length)}
 const q0=q[0],q1=q[K],rank=q.map(v=>(v-q0)/((q1-q0)||1));
 const pos=f=>{const x=Math.max(0,Math.min(1,(f-lo)/(hi-lo)))*K,i=Math.min(K-1,Math.floor(x));return(1-w)*x/K+w*(rank[i]+(rank[i+1]-rank[i])*(x-i))};
 const lut=new Uint8Array(1000*3);for(let i=0;i<1000;i++)lut.set(sstRgb(pos(i/10)),i*3);      // tenths of a °F -> colour
 const ticks=[];for(let f=Math.ceil(lo);f<=Math.floor(hi);f++)ticks.push([f,pos(f)]);
 const keep=[],end=ticks[ticks.length-1];for(const t of ticks)if(t===end||((!keep.length||t[1]-keep[keep.length-1][1]>=.11)&&end[1]-t[1]>=.11))keep.push(t);
 return{lo,hi,pos,lut,ticks:keep}}
// The newest day with a picture: today's comes out around 2 AM Central for the day before. null = none in 12 days.
async function sstNewest(){
 for(let o=0;o<12;o++){const date=satDate(o),t=await Promise.all([15,16].map(x=>sstTile(date,6,x,26)));if(!t[0]&&!t[1])continue;
  const vals=[],n=2**6*256;t.forEach((d,i)=>{if(!d)return;for(let y=0;y<256;y+=2){const la=Math.atan(Math.sinh(Math.PI*(1-2*(26*256+y)/n)))*180/Math.PI;if(la>30.4)continue;
   for(let x=0;x<256;x+=2){const lo=((15+i)*256+x)/n*360-180;if(lo>=-94.5&&lo<=-88)vals.push(d[y*256+x])}}});
  const scale=sstScale(vals);if(scale)return{date,at:Date.now(),scale}}
 return null}
// Draws a square of a satellite field (128 px is plenty once a cell is 4 px or wider). at(a,b): the cell's value, NaN for none, undefined where it isn't known (the next
// tile). Past NASA's closest zoom it blends between cells. Where cells are missing (cloud, shore) the colour fades out within
// about a cell, so the gap has no stairs. rgb: colours by value x mul. solid: no fading, for painting over the same shape.
function satField(at,X0,Y0,k,rgb,mul,solid){
 const N=k>=4?128:256,cv=document.createElement("canvas");k*=N/256;cv.width=cv.height=N;const g=cv.getContext("2d"),im=g.createImageData(N,N),o=im.data,top=rgb.length/3-1;
 for(let j=0,z=0;j<N;j++){const sy=Y0+(j+.5)/k-.5,b=Math.floor(sy),ty=sy-b;
  for(let i=0;i<N;i++,z+=4){const sx=X0+(i+.5)/k-.5,a=Math.floor(sx),tx=sx-a;let w=0,t=0,al=255;
   for(let q=0;q<4;q++){const r=((q&1)?tx:1-tx)*((q>>1)?ty:1-ty);if(r){const v=at(a+(q&1),b+(q>>1));if(v>0){w+=r;t+=r*v}}}
   if(w<.999){let n=0,m=0,u=0;
    for(let q=-1;q<3;q++)for(let p=-1;p<3;p++){const d=1-((p-tx)**2+(q-ty)**2)/4;if(d<=0)continue;const v=at(a+p,b+q);if(v===undefined)continue;m+=d*d;if(v>0){n+=d*d;u+=d*d*v}}
    if(n<=.12*m)continue;t+=(1-w)*u/n;al=solid?255:Math.min(255,(n/m-.12)*850)}
   const c=Math.max(0,Math.min(top,Math.round(t*mul)))*3;o[z]=rgb[c];o[z+1]=rgb[c+1];o[z+2]=rgb[c+2];o[z+3]=al}}
 g.putImageData(im,0,0);return cv}
// Puts it on a map tile, cut to the water by our own map's shore (land: marshMask's answer, or null), as sharp as the map's own
const satN=()=>(window.devicePixelRatio||1)>1.4?512:256;let SATCUT=null;
function satPut(el,f,land,c){const g=el.getContext("2d"),W=el.width,N=256;g.clearRect(0,0,W,W);g.drawImage(f,0,0,W,W);if(!land)return;
 const m=SATCUT||(SATCUT=document.createElement("canvas")),wet=new Uint8Array(N*N);m.width=m.height=N;MarshLayer.prototype.paint(m,land.s,land.d,c,N,{wet});
 const h=m.getContext("2d"),im=h.createImageData(N,N),o=new Uint32Array(im.data.buffer);for(let i=0;i<o.length;i++)o[i]=wet[i]<<24;h.putImageData(im,0,0);
 g.globalCompositeOperation="destination-in";g.drawImage(m,0,0,W,W);g.globalCompositeOperation="source-over"}
// The layer. On the marsh map it colours only the water, so marsh and land stay as they are.
let SstLayer=null;
const sstOn=()=>SST&&SATLAYER&&SstLayer&&SATLAYER instanceof SstLayer?SST:null;
const sstLayerClass=()=>SstLayer||(SstLayer=L.GridLayer.extend({createTile(c,done){const t=document.createElement("canvas");t.width=t.height=satN();
 drawSst(t,c,SST).then(()=>done(null,t),e=>done(e,t));return t}}));
// again: the colours changed, so recolour what's drawn and keep its shape
async function drawSst(cv,c,S,again){if(!S)return;
 const{x,y,z}=c,zz=Math.min(z,SST_Z),k=2**(z-zz),n=2**zz,X0=x*256/k,Y0=y*256/k,m=k>1?2:0,get={},jobs=[];
 for(let b=Math.floor((Y0-m)/256);b<=Math.floor((Y0+256/k+m-1e-6)/256);b++)for(let a=Math.floor((X0-m)/256);a<=Math.floor((X0+256/k+m-1e-6)/256);a++)if(b>=0&&b<n)jobs.push(sstTile(S.date,zz,((a%n)+n)%n,b).then(d=>{get[a+"/"+b]=d}));
 const land=!again&&MAP.getContainer().classList.contains("base-marsh")?marshMask(c,false):null;
 await Promise.all(jobs);const M=await land,f=satField((a,b)=>{const d=get[(a>>8)+"/"+(b>>8)];return d?d[(b&255)*256+(a&255)]:d===null?NaN:undefined},X0,Y0,k,S.scale.lut,10,again);
 if(!again)return satPut(cv,f,M,c);
 const g=cv.getContext("2d");g.globalCompositeOperation="source-atop";g.drawImage(f,0,0,cv.width,cv.width);g.globalCompositeOperation="source-over"}
// The temperature at a place, off the same tiles the layer draws
async function sstCell(ll,S){const z=Math.min(SST_Z,Math.round(MAP.getZoom())),p=MAP.project(ll,z),x=Math.floor(p.x),y=Math.floor(p.y),d=await sstTile(S.date,z,x>>8,y>>8).catch(()=>null);return d?d[(y&255)*256+(x&255)]:NaN}
// Numbers on the water, one about every 105 px, on spots that stay put as the map moves
async function sstNumbers(){const S=sstOn();if(!S)return[];const b=MAP.getPixelBounds(),G=105,ps=[];
 for(let r=Math.ceil(b.min.y/G);r*G<b.max.y;r++)for(let q=Math.ceil(b.min.x/G-(r&1)/2);(q+(r&1)/2)*G<b.max.x;q++)ps.push(L.point((q+(r&1)/2)*G,r*G));
 const v=await Promise.all(ps.map(p=>sstCell(MAP.unproject(p),S)));
 return ps.map((p,i)=>({f:v[i],p})).filter(o=>o.f>0).map(o=>({at:[{x:o.p.x-b.min.x,y:o.p.y-b.min.y}],t:Math.round(o.f)+"°",c:"wl-t",w:30}))}
// "More contrast": all the colours go to the temperatures on screen, never fewer than 3 °F apart, and follow the map
async function sstFit(){const S=sstOn();if(!S)return;
 let n=S.all;if(S.fit){const b=MAP.getBounds(),v=[];for(let i=0;i<24;i++)for(let j=0;j<24;j++)v.push(sstCell(L.latLng(b.getSouth()+(i+.5)/24*(b.getNorth()-b.getSouth()),b.getWest()+(j+.5)/24*(b.getEast()-b.getWest())),S));
  n=sstScale(await Promise.all(v),3)||S.scale;if(S!==sstOn()||!S.fit)return;
  if(Math.abs(n.lo-S.scale.lo)+Math.abs(n.hi-S.scale.hi)<.4)return}
 if(n===S.scale)return;S.scale=n;satKey(sstKeyHTML(S));for(const t of Object.values(SATLAYER._tiles))drawSst(t.el,t.coords,S,true).catch(()=>{})}
const sstDay=S=>{const d=Math.floor((Date.now()-Date.parse(S.date+"T09:00:00Z"))/864e5);return ovDate(S.date+"T12:00:00Z")+(d>1?` (${d} days old)`:"")};
const sstKeyHTML=S=>`<div class="sst-key"><b>Water temp, °F</b> <span>satellite, ${sstDay(S)}</span><i class="sst-bar" style="background:linear-gradient(90deg,${SST_RAMP.map(c=>`rgb(${c})`).join()})"></i><span class="sst-tk">${S.scale.ticks.map(([f,p])=>`<i style="left:${(p*100).toFixed(1)}%">${f}</i>`).join("")}</span>${satStep(ovDate(S.date+"T12:00:00Z"),`<button type="button" class="t satfit" aria-pressed="${!!S.fit}">${S.fit?"Whole coast":"More contrast"}</button>`)}</div>`;
// ‹ day › in the map key: steps through the day picker (#satpass, newest first) in the Layers panel
const satStep=(t,more="")=>{const s=typeof $==="function"&&$("satpass"),b=(d,n,w)=>`<button type="button" class="t" data-sday="${d}" aria-label="${w}"${!s||s.selectedIndex+d<0||s.selectedIndex+d>=s.length?" disabled":""}>${n}</button>`;return`<div class="satstep">${b(1,"‹","Earlier picture")}<span>${t}</span>${b(-1,"›","Later picture")}${more}</div>`};
function satKeyTap(e){const b=e.target.closest(".satstep button");if(!b)return;b.focus();const s=$("satpass");
 if(b.dataset.sday){s.selectedIndex+=+b.dataset.sday;s.onchange()}else if(SST){SST.fit=!SST.fit;satKey(sstKeyHTML(SST));sstFit()}}
const satKey=h=>{const b=document.activeElement,q=b&&b.closest&&b.closest(".satstep")?b.dataset.sday?`[data-sday="${b.dataset.sday}"]`:".satfit":"",box=$("ovnote");   // the button just used keeps the focus
 SATKEY=h;renderOvNote();box.onclick=satKeyTap;const n=q&&box.querySelector(q);if(n)n.focus()};
async function setSst(req){const note=$("satnote");satKey("Sea temperature: loading…");let S=null,err=false;
 try{S=SST_TOP&&Date.now()-SST_TOP.at<108e5?SST_TOP:await sstNewest()}catch(e){err=true}
 if(req!==SATREQ)return;
 if(!S){note.textContent=err?"Sea temperature couldn't load. Check your signal, then turn it off and on again.":"NASA has no sea temperature map for the last 12 days. Try again later.";
  satKey(err?"Sea temperature: couldn't load. Check your signal.":"Sea temperature: no recent map.");return}
 SST_TOP=S;const days=[...Array(7)].map((_,i)=>new Date(Date.parse(S.date)-i*864e5).toISOString().slice(0,10)),day=d=>ovDate(d+"T12:00:00Z");
 note.innerHTML=`Sea temperature from NASA's daily MUR satellite map. Day: <select id="satpass" aria-label="Which day's sea temperature">${days.map(d=>`<option value="${d}">${day(d)}</option>`).join("")}</select> Colors are spread over the temperatures off Louisiana on ${day(S.date)} and stay the same when you change the day, so you can see water move. Under clouds it's filled in from recent days and coarser satellites. It's rough in bays and lakes, so trust a gauge there. Tap the water for its temperature.`;
 const show=()=>{SST={...S,date:$("satpass").value,all:S.scale,fit:SST&&SATLAYER?SST.fit:false,scale:SST&&SATLAYER?SST.scale:S.scale};if(SATLAYER)MAP.removeLayer(SATLAYER);
  SATLAYER=new(sstLayerClass())({opacity:.85,maxZoom:17,className:"chltiles",attribution:"Sea temperature: NASA/JPL MUR via GIBS"}).addTo(MAP);satKey(sstKeyHTML(SST));MAP.off("moveend",sstFit).on("moveend",sstFit);mapWords("sst",sstNumbers)};
 $("satpass").onchange=show;show()}
// What the map reads at a point, and the coolest and warmest water within 10 miles (only if they differ by 2 °F or more)
async function sstAt(ll,S){const n=2**SST_Z*256,r=ll.lat*Math.PI/180,px=(ll.lng+180)/360*n,py=(1-Math.asinh(Math.tan(r))/Math.PI)/2*n,mi=24901.5*Math.cos(r)/n,R=Math.ceil(10/mi),
  X=Math.floor(px),Y=Math.floor(py),T={},jobs=[];
 for(let b=(Y-R)>>8;b<=(Y+R)>>8;b++)for(let a=(X-R)>>8;a<=(X+R)>>8;a++)jobs.push(sstTile(S.date,SST_Z,a,b).then(d=>{T[a+"/"+b]=d}));
 await Promise.all(jobs);const at=(a,b)=>{const d=T[(a>>8)+"/"+(b>>8)];return d?d[(b&255)*256+(a&255)]:NaN};
 let f=NaN,nd=1.6,lo=null,hi=null;
 for(let b=Y-R;b<=Y+R;b++)for(let a=X-R;a<=X+R;a++){const v=at(a,b);if(v!==v)continue;const dx=a+.5-px,dy=b+.5-py,d=Math.hypot(dx,dy);if(d<nd){nd=d;f=v}
  if(d*mi>10)continue;const o={f:v,mi:d*mi,dir:["N","NE","E","SE","S","SW","W","NW"][Math.round(Math.atan2(dx,-dy)/Math.PI*4+8)%8]};if(!lo||v<lo.f||(v===lo.f&&o.mi<lo.mi))lo=o;if(!hi||v>hi.f||(v===hi.f&&o.mi<hi.mi))hi=o}
 return f!==f?null:{f,lo,hi}}
// The line a tap adds to the depth box. In a bay with a gauge close by it gives the gauge's reading too: the satellite is rough there.
function sstTapHTML(v,S,ll,data){if(!v)return"";const r=Math.round,part=(o,w)=>`${w} ${r(o.f)} °F ${Math.max(1,r(o.mi))} mi ${o.dir}`;
 const up=v.hi.f-v.f>=2,dn=v.f-v.lo.f>=2,near=up||dn?` Within 10 miles: ${[dn&&part(v.lo,"coolest"),up&&part(v.hi,"warmest")].filter(Boolean).join(", ")}.`:" About the same for 10 miles around.";
 const g=((data&&data.spots)||[]).filter(s=>!s.user&&s.zone!=="offshore"&&s.lat!=null&&s.conditions&&s.conditions.temp!=null).map(s=>({s,d:milesJS(ll.lat,ll.lng,s.lat,s.lon),q:(((s.quality||{}).sources||{}).temp_f)||{}}))
  .filter(o=>o.d<=8&&/^(usgs|ndbc|coops)/.test(o.q.source||"")&&(o.q.distance_mi||0)<=10&&!(o.q.age_min>360)).sort((a,b)=>a.d-b.d)[0];
 return`<b>${r(v.f)} °F</b> at the surface (satellite, ${sstDay(S)}).${near}${g?` The gauge for ${esc(g.s.name)} read ${r(g.s.conditions.temp)} °F; trust it over the satellite this close in.`:""}`}
let SSTTAP=0;
async function sstTap(ll,depth){const me=++SSTTAP,S=SST;if(!S||!SATLAYER||!SstLayer||!(SATLAYER instanceof SstLayer))return;
 let h;try{h=sstTapHTML(await sstAt(ll,S),S,ll,DATA)||"No satellite temperature here."}catch(e){h="Water temperature couldn't load here."}
 const put=()=>{const el=$("depthinfo");if(me!==SSTTAP||!SATLAYER||!el||el.querySelector(".sst-tap"))return;el.insertAdjacentHTML("afterbegin",`<span class="sst-tap">${h}</span>`)};
 put();await Promise.resolve(depth).catch(()=>{});put()}            // the depth lookup rewrites the box when it's done
// ---- Water color ----
// NASA paints each chlorophyll value (mg/m3, 0.01 to 20 on a log scale) in one of 255 rainbow colors. The page turns a
// pixel back into its step on that scale, fills clouds from earlier days, and draws it blue to green to brown.
const CHL_DAYS=7,CHL_SPAN=5,CHL_MAX=8;       // days looked back; days and pictures combined
function chlStep(r,g,b){                        // NASA's color -> step 1-255, 0 = not a color on the scale
 let i=0;
 if(g<4&&b>=100&&r<=150&&b<252)i=1+(147-r)/3;else if(r<4&&b>251)i=50+g*48/255;else if(r<4&&g>251)i=98+(255-b)*31/255;
 else if(b<4&&g>251)i=129+r*32/255;else if(b<4&&r>251)i=161+(255-g)*64/255;else if(g<4&&b<4&&r>=100)i=225+(255-r)/5;
 return Math.max(0,Math.min(255,Math.round(i)))}
const chlVal=i=>.01*2000**((i-1.5)/253),chlIx=v=>1.5+253*Math.log(v/.01)/Math.log(2000);
const CHL_LOW=Math.ceil(chlIx(.03));            // lower than the clearest Gulf water: a bad reading at a cloud's edge
// Upper limit in mg/m3, the words (the same as in a spot's details) and why it matters
const CHL_WORDS=[[.3,"blue, very clear","Offshore fish like mahi, tuna and wahoo favor this water."],[1,"blue","Clean water. Look for the edge where it turns green."],
 [2.5,"blue-green","Mixed water. Bait often stacks where it meets bluer water."],[5,"green","Rich in plankton, which feeds bait."],
 [10,"green-brown","Plankton, river water or mud: the satellite can't tell them apart near shore."],[1e9,"brown","Muddy or river water, or a very shallow bottom."]];
const chlWord=v=>CHL_WORDS.find(w=>v<w[0]);
const CHL_STOPS=[[.05,"#3a3fb4"],[.3,"#2f7be0"],[1,"#18aebf"],[2.5,"#2fa653"],[5,"#93a021"],[10,"#a8661f"],[20,"#77401a"]];
const CHL_RGB=(()=>{const P=CHL_STOPS.map(([v,h])=>[chlIx(v),...[1,3,5].map(k=>parseInt(h.slice(k,k+2),16))]),o=new Uint8Array(768);
 for(let i=0;i<256;i++){let k=0;while(k<P.length-2&&i>P[k+1][0])k++;const a=P[k],b=P[k+1],t=Math.max(0,Math.min(1,(i-a[0])/(b[0]-a[0])));for(let m=0;m<3;m++)o[i*3+m]=a[m+1]+(b[m+1]-a[m+1])*t}return o})();
// One picture's tile as steps, without the lone pixels clouds leave behind; null = no picture
function chlClean(px,n){
 const a=new Uint8Array(n*n),o=new Uint8Array(n*n);let seen=0;
 for(let i=0;i<a.length;i++)if(px[i*4+3]>128){const s=chlStep(px[i*4],px[i*4+1],px[i*4+2]);if(s>=CHL_LOW)a[i]=s}
 for(let y=0,i=0;y<n;y++)for(let x=0;x<n;x++,i++){if(!a[i])continue;let c=0;
  for(let v=-1;v<2;v++)for(let u=-1;u<2;u++)if(a[Math.max(0,Math.min(n-1,y+v))*n+Math.max(0,Math.min(n-1,x+u))])c++;
  if(c>=4){o[i]=a[i];seen++}}
 return{a:o,seen:seen/a.length}}
// Pictures newest first -> the newest clear step at each pixel, and which picture it came from (1 = the first).
// Each pixel is then the middle value of its neighbors, which takes out the satellite's speckle.
function chlMerge(list,n){
 const m=new Uint8Array(n*n),from=new Uint8Array(n*n),o=new Uint8Array(n*n),w=[];
 list.forEach((t,k)=>{if(t)for(let i=0;i<m.length;i++)if(!m[i]&&t.a[i]){m[i]=t.a[i];from[i]=k+1}});
 for(let y=0,i=0;y<n;y++)for(let x=0;x<n;x++,i++){if(!m[i])continue;w.length=0;
  for(let v=-1;v<2;v++)for(let u=-1;u<2;u++){const X=x+u,Y=y+v,s=X<0||Y<0||X>=n||Y>=n?0:m[Y*n+X];if(!s)continue;let k=w.length;while(k&&w[k-1]>s){w[k]=w[k-1];k--}w[k]=s}
  o[i]=w[w.length>>1]}
 return{a:o,from}}
// The last few tiles are kept: NASA tells browsers not to
const CHL_C=new Map();
function chlKeep(key,mk){let p=CHL_C.get(key);if(!p)p=mk();CHL_C.delete(key);CHL_C.set(key,p);if(CHL_C.size>90)CHL_C.delete(CHL_C.keys().next().value);return p}
function chlTile(id,date,z,x,y){const url=`${GIBS}/${id}/default/${date}/GoogleMapsCompatible_Level7/${z}/${y}/${x}.png`;
 return chlKeep(url,()=>new Promise(res=>{const im=new Image(),end=(v,bad)=>{clearTimeout(t);if(bad)CHL_C.delete(url);res(v)},t=setTimeout(()=>end(null,1),12000);im.crossOrigin="anonymous";
  im.onload=()=>{try{const c=document.createElement("canvas");c.width=c.height=256;const g=c.getContext("2d",{willReadFrequently:true});g.drawImage(im,0,0);end(chlClean(g.getImageData(0,0,256,256).data,256))}catch(e){end(null,1)}};
  im.onerror=()=>end(null,1);im.src=url}))}
const chlMix=(ps,z,x,y)=>{const key=[...ps.map(p=>p.id+p.date),z,x,y].join("/");return chlKeep(key,()=>Promise.all(ps.map(p=>chlTile(p.id,p.date,z,x,y))).then(l=>{if(l.every(t=>!t))CHL_C.delete(key);return chlMerge(l,256)}))};
// The pictures to combine: two satellites that have seen the Louisiana shelf lately, newest day first
async function chlPasses(){
 const key="oc-chl-passes";try{const c=JSON.parse(localStorage.getItem(key)||"null");if(c&&Date.now()-c.at<2*36e5&&Date.now()>=c.at&&Array.isArray(c.ps)&&c.ps.length)return c.ps}catch(e){}
 const look=async src=>{const r=await Promise.all([...Array(CHL_DAYS)].map((_,d)=>Promise.all(PROBE.map(([z,y,x])=>chlTile(src.id,satDate(d),z,x,y))).then(l=>({id:src.id,who:src.who,date:satDate(d),seen:Math.max(...l.map(t=>t?t.seen:0)),l}))));
  return r.filter(p=>p.seen>=.01)};
 const S=SATL.chl.src,got=(await Promise.all(S.slice(0,2).map(look)));
 for(const s of S.slice(2))if(got.filter(g=>g.length).length<2)got.push(await look(s));
 const ps=chlUseful(chlPick(got.flat()));
 if(ps.length)try{localStorage.setItem(key,JSON.stringify({at:Date.now(),ps}))}catch(e){}
 return ps}
// Leave out a picture that shows almost nothing the newer ones don't: less to download
function chlUseful(list){const had=new Set();
 return list.filter(p=>{const add=[];let n=0;p.l.forEach((t,k)=>{if(t)for(let i=0;i<t.a.length;i++)if(t.a[i]){n++;const q=k*1e5+i;if(!had.has(q))add.push(q)}});
  if(add.length<.05*n||add.length<400)return false;add.forEach(q=>had.add(q));return true}).map(({id,who,date})=>({id,who,date}))}
function chlPick(all){                          // same day: the satellite listed first in SATL goes on top
 const ord=p=>SATL.chl.src.findIndex(s=>s.id===p.id),l=all.slice().sort((a,b)=>a.date<b.date?1:a.date>b.date?-1:ord(a)-ord(b));
 return l.filter(p=>Date.parse(l[0].date)-Date.parse(p.date)<CHL_SPAN*864e5).slice(0,CHL_MAX)}
// The cells behind one map tile. Zoomed in past NASA's last level, two more on each side, so tiles meet without a seam
async function chlPatch(ps,c){
 const z=Math.min(7,c.z),k=2**(c.z-z);if(k===1)return{a:(await chlMix(ps,z,c.x,c.y)).a,n:256,f:1,ox:0,oy:0};
 const w=256/k,x0=Math.floor(c.x*w)-2,y0=Math.floor(c.y*w)-2,n=Math.ceil(w)+5,a=new Uint8Array(n*n),T={};
 for(const X of new Set([x0>>8,(x0+n-1)>>8]))for(const Y of new Set([y0>>8,(y0+n-1)>>8]))T[X+"/"+Y]=chlMix(ps,z,X,Y);
 for(const q in T)T[q]=(await T[q]).a;
 for(let y=0;y<n;y++)for(let x=0;x<n;x++){const X=x0+x,Y=y0+y;a[y*n+x]=T[(X>>8)+"/"+(Y>>8)][(Y&255)*256+(X&255)]}
 return{a,n,f:w/256,ox:c.x*w-x0,oy:c.y*w-y0}}
// Smooth between the satellite's mile-wide cells, and only on water: our own map says what's marsh and land
const ChlLayer=typeof L!=="undefined"&&L.GridLayer.extend({
 createTile(c,done){const el=document.createElement("canvas");el.width=el.height=satN();
  Promise.all([chlPatch(this.options.passes,c),marshMask(c,false)])
   .then(([{a,n,f,ox,oy},land])=>{satPut(el,satField((x,y)=>x<0||y<0||x>=n||y>=n?undefined:a[y*n+x]||NaN,ox,oy,1/f,CHL_RGB,1),land,c);done(null,el)},e=>done(e,el));return el}});
const chlDay=d=>new Date(d+"T12:00:00Z").toLocaleDateString([],{timeZone:CT_TZ,month:"short",day:"numeric"});
async function setChl(S,req){
 const note=$("satnote"),say=(h,t)=>{SATKEY=h;renderOvNote();note.textContent=t};
 say("Water color: finding the newest clear pictures…","Finding the newest clear water color pictures…");
 const ps=await chlPasses().catch(()=>[]);if(req!==SATREQ)return;
 if(!ps.length){const m=`no clear satellite picture of the coast in the last ${CHL_DAYS} days, or NASA's pictures aren't loading. Try again later.`;say("Water color: "+m,"Water color: "+m);return}
 const days=[...new Set(ps.map(p=>p.date))],a=chlDay(days[days.length-1]),b=chlDay(days[0]),all=a===b?b:`${a} to ${b}`,age=Math.round((Date.parse(satDate(0))-Date.parse(days[0]))/864e5),old=age>2?` (newest is ${age} days old)`:"";
 note.innerHTML=`Water color by satellite (${[...new Set(ps.map(p=>p.who))].join(" and ")}). <select id="satpass" aria-label="Which day's water color"><option value="">Newest clear look, ${all}</option>${days.length>1?days.map(d=>`<option value="${d}">${chlDay(d)} only</option>`).join(""):""}</select>${old} The newest clear look fills clouds from earlier days, so a straight edge can be two days meeting, not a real color change; one day alone shows its cloud gaps. Near shore, mud and plankton look the same to it. Detail is about a mile. Tap the water for its color and date.`;
 const show=()=>{const d=$("satpass").value;if(SATLAYER)MAP.removeLayer(SATLAYER);SATLAYER=new ChlLayer({passes:d?ps.filter(p=>p.date===d):ps,opacity:.8,maxZoom:17,className:"chltiles",attribution:"Imagery: NASA GIBS"}).addTo(MAP);
  satKey(`<div class="chlkey"><div class="chlbar" style="background:linear-gradient(90deg,${CHL_STOPS.map(x=>x[1]).join()})"></div><div class="chlw"><span>Blue, clear</span><span>Green</span><span>Muddy</span></div>Water color${d?"":`, newest clear look${old}`}<span class="chlmore">. Blank = ${d?"cloud that day":"cloud"}, land or no clear look</span>${satStep(d?chlDay(d)+" only":all)}</div>`)};
 $("satpass").onchange=show;show()}
// A tap's water color line, added under the depth
async function chlTap(ll){
 const lay=SATLAYER;if(!ChlLayer||!(lay instanceof ChlLayer))return;
 const el=$("depthinfo"),f=$("myspotform"),p=MAP.project(ll,7),x=Math.floor(p.x),y=Math.floor(p.y),ps=lay.options.passes;
 const t=await chlMix(ps,7,x>>8,y>>8).catch(()=>null);if(!t||SATLAYER!==lay||$("myspotform")!==f)return;
 const i=(y&255)*256+(x&255),s=t.a[i],s2=document.createElement("span");s2.className="chltap";
 if(s){const w=chlWord(chlVal(s));s2.innerHTML=`<i style="background:rgb(${CHL_RGB.slice(s*3,s*3+3).join()})"></i><b>Water color: ${w[1]}</b> (${chlDay(ps[t.from[i]-1].date)}). ${w[2]}`}
 else s2.textContent="Water color: no clear satellite look here lately (cloud, land or shallow marsh).";
 el.insertBefore(s2,f)}
async function setSat(k){
 if(!MAP)return;const req=++SATREQ;if(SATLAYER){MAP.removeLayer(SATLAYER);SATLAYER=null}photoLegend();
 if(SATKEY){SATKEY="";renderOvNote()}
 const S=SATL[k],note=$("satnote");mapWords("sst");if(!S){note.textContent="";return}
 if(k==="sst")return setSst(req);
 note.textContent=`Finding the newest ${S.n.toLowerCase()} image…`;
 if(S.photo)return setPhoto(S,req);
 return setChl(S,req)}
// (guarded: if the map library didn't load, the rest of the page must still work)
const HAS_L=typeof L!=="undefined";
// One picture from a map server. Mostly they answer within a second, but some requests stall for 20. So if no answer has
// begun after 3 and 8 seconds it is asked for again (not when it's only a slow download), and the first to come wins.
// done(image), or done() if none came. Returns a way to call it off.
function pullImg(url,done){const asks=[];let t=0,on=true,begun=null;
 const end=im=>{if(!on)return;on=false;clearInterval(tm);for(const a of asks)a.abort();if(im!==false)done(im)},
  ask=async()=>{const a=new AbortController(),n=asks.push(a);let u="";
   try{const r=await fetch(url+(n>1?"&r="+n:""),{credentials:"omit",signal:a.signal});if(!r.ok)throw 0;if(begun){a.no=1;a.abort();return}begun=a;
    u=URL.createObjectURL(await r.blob());const im=new Image();im.alt="";await new Promise((ok,no)=>{im.onload=ok;im.onerror=no;im.src=u});end(im)}
   catch(e){if(begun===a)begun=null;a.no=1;if(asks.every(a=>a.no))end()}
   if(u)setTimeout(()=>URL.revokeObjectURL(u),0)},
  tm=setInterval(()=>{t++;if(!begun&&(t===3||t===8))ask();else if(t>(begun?90:30))end()},1000);
 ask();return()=>end(false)}
const viewBox=(a,b)=>[a.x,a.y,b.x,b.y].map(v=>v.toFixed(1)).join();
// One picture of just the area on screen and a little round it, from zoom o.min, laid just above the base map o.over.
// url(SW corner, NE corner, width, height, screen sharpness, zoom). o.say() is told when it changes; .pic is the one showing, ._off: on its way
const ViewPic=HAS_L&&L.Layer.extend({
 initialize(url,o){this._url=url;L.setOptions(this,o)},
 onAdd(m){this._on=()=>this._move();m.on("moveend",this._on);addEventListener("online",this._on);this._move()},
 onRemove(m){m.off("moveend",this._on);removeEventListener("online",this._on);this._drop()},
 _drop(){clearTimeout(this._t);if(this._off)this._off();this._off=null;if(this.pic){this.pic.remove();this.pic=null}},
 _move(){const m=this._map,o=this.options,z=m.getZoom();clearTimeout(this._t);
  if(z<o.min||this.pic&&z<this._z)this._drop();
  if(z>=o.min&&!(this.pic&&z===this._z&&this.pic.getBounds().contains(m.getBounds())))this._t=setTimeout(()=>this._load(),400);
  o.say()},
 _load(){const m=this._map,o=this.options,z=m.getZoom(),b=m.getBounds().pad(o.pad),S=m.getSize().multiplyBy(1+2*o.pad),P=L.CRS.EPSG3857;if(this._off)this._off();
  this._off=pullImg(this._url(P.project(b.getSouthWest()),P.project(b.getNorthEast()),S.x,S.y,window.devicePixelRatio,z),im=>{this._off=null;
   if(im){const old=this.pic,base=o.over.getContainer();this.pic=L.imageOverlay(im,b,{pane:"tilePane",className:o.className}).addTo(m);this._z=z;if(old)old.remove();
    im.style.zIndex=base.style.zIndex;base.after(im)}   // under every other layer
   else this._t=setTimeout(this._on,20000);
   o.say()});o.say()}
});
// The NOAA chart comes from two NOAA services. The ready-made tiles (getTileUrl, also the ones saved for offline) are
// quick but blurry, their print is tiny, and at some zooms they lack depths, buoys, even the Calcasieu ship channel. They
// show first; then the current charts, drawn to order at the screen's own sharpness, cover them.
// The ready-made tiles number their levels 2 below standard web zoom (level 0 = web zoom 2): tile/{z-2}/{y}/{x}.
const CHART_LIVE="https://gis.charttools.noaa.gov/arcgis/rest/services/MCS/NOAAChartDisplay/MapServer/exts/MaritimeChartService/MapServer/export";
// dpi is the chart scale NOAA draws from: low enough to get the detailed harbor charts. Print is then made bigger to suit.
// HonorScamin 1: keep every depth at every scale. Text group 11, the lights and markers' words, would pile up until zoom 13.
function chartLiveUrl(a,b,w,h,dpr,z){const near=z>9,k=Math.min(dpr||1,2,Math.sqrt(4e6/(w*h))),g=(name,v)=>({name,Parameter:Object.entries(v).map(([name,value])=>({name,value}))}),size=s=>({scaleFactor:String(s),minZoom:"0.05",maxZoom:"1.2"});
 const P={ECDISParameters:{version:"10.9.1",DynamicParameters:{Parameter:[{name:"HonorScamin",value:near?1:2}],ParameterGroup:[g("TextSize",size(z<9?.9:z<10?1.9:z<11?2.2:z<15?2.5:2.8)),g("PointSymbolSize",size(z>11?1.2:1)),g("TextGroups",{11:z<13?1:2})]}}};
 return`${CHART_LIVE}?bbox=${viewBox(a,b)}&bboxSR=102100&imageSR=102100&size=${Math.round(w*k)},${Math.round(h*k)}&dpi=${Math.round((z<9?96:70)*k)}&format=png8&transparent=true&display_params=${encodeURIComponent(JSON.stringify(P))}&f=image`}
const NoaaChart=HAS_L&&L.TileLayer.extend({
 getTileUrl(c){return c.z<2?"":`https://gis.charttools.noaa.gov/arcgis/rest/services/MarineChart_Services/NOAACharts/MapServer/tile/${c.z-2}/${c.y}/${c.x}`},
 onAdd(m){this._again=()=>this.retry();
  this.on("tileunload",e=>this.drop(e.tile)).on("load moveend",()=>this.gaps());addEventListener("online",this._again);this._timer=setInterval(this._again,20000);
  L.TileLayer.prototype.onAdd.call(this,m);
  if(!satLite())this._live=new ViewPic(chartLiveUrl,{min:7,pad:.25,over:this,className:"basetiles charttiles",say:()=>this.gaps()}).addTo(m)},
 onRemove(m){removeEventListener("online",this._again);clearInterval(this._timer);if(this._live)this._live.remove();this._live=null;this.off("tileunload load moveend");this.cover(false);return L.TileLayer.prototype.onRemove.call(this,m)},
 createTile(c,done){const el=document.createElement("div");el.complete=false;el.c=c;this.first(el,done);return el},
 // One picture into a tile; gives up after ms. then(true) if it loaded
 pic(el,url,ms,then){const im=new Image();im.alt="";let t=0;const end=ok=>{clearTimeout(t);im.onload=im.onerror=null;el.ims.delete(im);if(!ok)im.src="";then(ok,im)};
  im.onload=()=>end(true);im.onerror=()=>end(false);(el.ims=el.ims||new Map()).set(im,end);t=setTimeout(()=>end(false),ms);im.src=url},
 put(el,im){el.replaceChildren(im);el.bad=false;el.complete=true},
 // The quick tile, or the same again a little later
 first(el,done){const ask=no=>this.pic(el,this.getTileUrl(el.c),12000,(a,im)=>{if(el.gone)return;if(a){this.put(el,im);done(null,el)}else no()});
  ask(()=>{const no=()=>{el.bad=true;el.complete=true;done(new Error("chart tile"),el);this.gaps()};if(navigator.onLine===false)return no();setTimeout(()=>{if(!el.gone)ask(no)},2000)})},
 drop(el){el.gone=true;for(const end of[...(el.ims||new Map()).values()])end(false)},
 retry(){if(!this._map)return;for(const t of Object.values(this._tiles))if(t.el.bad&&!t.el.trying){const el=t.el;el.trying=true;this.first(el,()=>{el.trying=false;this.gaps()})}},
 // Tiles that couldn't be had either way: our marsh map shows through the holes, and the map says so
 gaps(){const m=this._map,l=this._live;if(!m)return;if(l&&l.pic&&l.pic.getBounds().contains(m.getBounds()))return this.cover(false);const b=m.getPixelBounds(),S=L.point(256,256);   // only the ones on screen count
  this.cover(Object.values(this._tiles).some(t=>t.current&&t.el.bad&&b.overlaps(L.bounds(t.coords.scaleBy(S),t.coords.scaleBy(S).add(S)))))},
 cover(on){const m=this._map;if(on===!!this._under||!m)return;
  if(!on){m.removeLayer(this._under);m.removeControl(this._say);this._under=this._say=null;$("basenote").innerHTML=BASES.chart.note+BASES.chart.key;return}
  const tx=navigator.onLine===false?"No signal, and this part of the chart isn't saved. Showing the marsh map here.":"NOAA's chart isn't loading here. Showing the marsh map until it does.";
  this._under=BASES.marsh.mk().addTo(m);this._under.bringToBack();$("basenote").textContent=tx;
  this._say=L.control({position:"topleft"});this._say.onAdd=()=>{const d=L.DomUtil.create("div","chart-say");d.setAttribute("role","status");d.textContent=tx;setTimeout(()=>d.remove(),9000);return d};this._say.addTo(m)}   // then it gets out of the way of the pins; the Layers panel keeps the note
});
// NOAA NCEI bathymetry (ETOPO 2022 plus high-resolution coastal surveys) as colored shaded relief
// ---- OceanCast's own map: water, marsh, swamp, high ground, towns and main roads, from public-domain land cover and
// Census roads, built once by scripts/marshmap_build.py. A tile says what each pixel is, not what colour it is, so the
// page draws it in its own light, dark or sun colours, with a smooth shore at any zoom. ----
const MARSH_DIR="marsh/",MARSH_KINDS=["water","marsh","swamp","land","town","road"],MARSH_KEEP=72;   // tiles kept in memory, 256 KB each
let MARSH_IX=null,MARSH_NOW=null;const MARSH_C=new Map();
// The closer zooms are listed in runs: "1018/1695-1698" is column 1018, rows 1695 to 1698.
const marshRead=d=>{d.set={};d.calm={};for(const[k,o]of[["have",d.set],["sparse",d.calm]])for(const z in d[k]||{})o[z]=new Set(d[k][z].split(" ").flatMap(t=>{const[x,a,b]=t.split(/[/-]/);return b?Array.from({length:b-a+1},(_,i)=>x+"/"+(+a+i)):[t]}));d.ext=d.ext||"png";return d};
const marshIndex=()=>MARSH_IX||(MARSH_IX=fetch(MARSH_DIR+"index.json").then(r=>{if(!r.ok)throw 0;return r.json()}).then(d=>{MARSH_PAL=null;return MARSH_NOW=marshRead(d)}).catch(e=>{MARSH_IX=null;throw e}));
// The stored tile for z/x/y: its name, "" for open water, or null where that zoom isn't covered. From zoom 12 only places
// with more to show have a tile, and the all-water ones are listed too: in neither list means the wider tile says it all.
function marshHas(ix,z,x,y){if(z<ix.zmin||z>ix.zmax)return null;const k=x+"/"+y;if(ix.set[z]&&ix.set[z].has(k))return z+"/"+k;
 if(z<9)return"";if(z>11||ix.calm[z])return ix.calm[z]&&ix.calm[z].has(k)?"":null;
 const n=2**z,lon=v=>v/n*360-180,lat=v=>Math.atan(Math.sinh(Math.PI*(1-2*v/n)))*180/Math.PI,[w,s,e,t]=ix.core;
 return lon(x)>=w&&lon(x+1)<=e&&lat(y+1)>=s&&lat(y)<=t?"":null}
// The tile to draw map square c from: the sharpest there is, or the next wider one. top: no sharper than this zoom
const marshSrc=(ix,c,sharp,top=99)=>{for(let z=Math.min(ix.zmax,top,Math.max(ix.zmin,c.z-(sharp?0:1)));z>=ix.zmin;z--){const k=2**(c.z-z),x=Math.floor(c.x/k),y=Math.floor(c.y/k),name=marshHas(ix,z,x,y);if(name!=null)return{name,z,x,y,k}}return null};
const marshUrl=(ix,name)=>MARSH_DIR+name+"."+ix.ext;
// One tile's pixels as kinds. Asked for twice before giving up (a phone's signal drops in and out); a failed one isn't kept.
let MARSH_CV=null;const MARSH_OF=new Uint8Array(256).map((_,i)=>Math.min(7,Math.round(i/30)));
function marshDecode(im){if(!MARSH_CV){MARSH_CV=document.createElement("canvas");MARSH_CV.width=MARSH_CV.height=512}
 const g=MARSH_CV.getContext("2d",{willReadFrequently:true});g.drawImage(im,0,0);
 const d=new Uint32Array(g.getImageData(0,0,512,512).data.buffer),o=new Uint8Array(512*512);for(let i=0;i<o.length;i++)o[i]=MARSH_OF[d[i]&255];return o}
function marshTile(name){let p=MARSH_C.get(name);if(p){MARSH_C.delete(name);MARSH_C.set(name,p);return p}
 p=new Promise((ok,no)=>{const ask=left=>{const im=new Image();im.onload=()=>{try{ok(p.d=marshDecode(im))}catch(e){no(e)}};
   im.onerror=()=>{if(left&&navigator.onLine!==false)setTimeout(ask,700,left-1);else no(new Error("tile"))};im.src=marshUrl(MARSH_NOW,name)};ask(1)});
 p.then(()=>marshMend(name),()=>{MARSH_C.delete(name)});
 MARSH_C.set(name,p);if(MARSH_C.size>MARSH_KEEP)MARSH_C.delete(MARSH_C.keys().next().value);return p}
// What to draw square c from, falling back to wider tiles when one can't be had (late: a sharper one is wanted). d null: open water
async function marshGet(c,sharp){const ix=await marshIndex();let s=marshSrc(ix,c,sharp),late=false;
 while(s&&s.name){try{return{s,d:await marshTile(s.name),late}}catch(e){late=true;s=s.z>ix.zmin?marshSrc(ix,c,sharp,s.z-1):null}}
 if(!s&&late)throw new Error("tile");return{s,d:null,late}}
// The same for layers that only need to know what's water: null if it can't be had, or it's all water
const marshMask=(c,sharp)=>marshGet(c,sharp).then(r=>r.d?r:null).catch(()=>null);
let MARSH_PAL=null;
const marshPal=()=>{if(MARSH_PAL)return MARSH_PAL;const s=getComputedStyle(document.documentElement);
 const rgb=(k,alt)=>{let h=s.getPropertyValue("--m-"+k).trim().slice(1);if(!h)return rgb(alt||"land");if(h.length===3)h=[...h].map(x=>x+x).join("");return[0,2,4].map(i=>parseInt(h.slice(i,i+2),16))};
 const P=((MARSH_NOW&&MARSH_NOW.kinds)||MARSH_KINDS).map(k=>rgb(/beach|sand/.test(k)?"beach":/flat|mud/.test(k)?"flat":k));while(P.length<8)P.push(rgb("land"));
 P.shore=rgb("shore");P.edge=rgb("edge","water");P.rim=rgb("rim");P.u32=Uint32Array.from(P,([r,g,b])=>(255<<24|b<<16|g<<8|r)>>>0);return MARSH_PAL=P};
// Drawing goes in turns of about 10 ms, so the map keeps moving under a finger while a screenful of tiles is drawn
const MARSH_Q=[];let MARSH_RUN=false;
const marshTurn=f=>{MARSH_Q.push(f);if(MARSH_RUN)return;MARSH_RUN=true;
 const run=()=>{const t=performance.now();while(MARSH_Q.length&&performance.now()-t<10)try{MARSH_Q.shift()()}catch(e){console.error(e)}
  if(MARSH_Q.length)setTimeout(run);else MARSH_RUN=false};setTimeout(run)};
// A shore that crosses into the next tile needs a few of that tile's pixels to line up. Nothing is downloaded for it: if
// the next tile isn't here yet, the edge is drawn without it, and the strip along it is drawn again when it comes.
const MARSH_GAP=new Map();
function marshMend(name){const S=MARSH_GAP.get(name);if(!S)return;MARSH_GAP.delete(name);
 for(const[el,a]of S)marshTurn(()=>{if(!el._gone&&el._src===a.s){MarshLayer.prototype.paint(el,a.s,a.d,a.c,a.N,{box:a.box})}})}
const MARSH_M=8,MARSH_BUF={};   // source pixels taken from round about, and working memory used again for every tile
const marshBuf=n=>{if(!(MARSH_BUF.n>=n)){const m=MARSH_BUF;m.n=n;for(const k of["K","S","B"])m[k]=new Uint8Array(n);for(const k of["K","S","B"])m[k+4]=new Uint32Array(m[k].buffer);m.F=new Float32Array(n);m.R=new Float32Array(n);m.T=new Float32Array(n);m.L=new Int32Array(n);m.Q=new Int32Array(n)}return MARSH_BUF};
// Kinds for a w x h block of tile s starting at x0,y0 (which may be outside it), the rest from its neighbours.
// Returns the neighbours that aren't here yet, as [name, dx, dy].
function marshBlock(K,s,d,x0,y0,w,h){const gap=[];
 for(let dy=-1;dy<2;dy++)for(let dx=-1;dx<2;dx++){
  const X0=Math.max(x0,dx*512),X1=Math.min(x0+w,dx*512+512),Y0=Math.max(y0,dy*512),Y1=Math.min(y0+h,dy*512+512);if(X0>=X1||Y0>=Y1)continue;
  let t=d,k=1,ax=dx*512,ay=dy*512;
  if(dx||dy){const n=MARSH_NOW?marshHas(MARSH_NOW,s.z,s.x+dx,s.y+dy):"";t=null;
   if(n){const p=MARSH_C.get(n);if(p&&p.d)t=p.d;else gap.push([n,dx,dy])}
   else if(n===""){for(let y=Y0;y<Y1;y++)K.fill(0,(y-y0)*w+X0-x0,(y-y0)*w+X1-x0);continue}
   else{const q=marshSrc(MARSH_NOW,{z:s.z,x:s.x+dx,y:s.y+dy},true),p=q&&q.name&&MARSH_C.get(q.name);   // only a wider tile there
    if(p&&p.d){t=p.d;k=q.k;ax=(q.x*k-s.x)*512;ay=(q.y*k-s.y)*512}}}
  for(let y=Y0;y<Y1;y++){const o=(y-y0)*w-x0;
   if(t&&k===1){const r=(y-ay)*512-ax;K.set(t.subarray(r+X0,r+X1),o+X0)}
   else if(t){const r=(y-ay)/k|0;for(let x=X0;x<X1;x++)K[o+x]=t[r*512+((x-ax)/k|0)]}
   else{const r=(y<0?0:y>511?511:y)*512;for(let x=X0;x<X1;x++)K[o+x]=d[r+(x<0?0:x>511?511:x)]}}}
 return gap}
// A smooth field from a yes/no picture: each listed pixel becomes the average of those round it, a few times over, but
// never crosses over, so edges lose their steps while a cut or pond one pixel wide is never closed. up, dn: how far
// from the edge a yes and a no pixel stay; yes gets more, so narrow cuts that touch at a corner join up. Roads have no such
// limits (up under 0): they come out as even ribbons.
function marshSmooth(F,T,L,n,w,it,up,dn){
 for(;it;it--){for(let j=0;j<n;j++){const i=L[j],u=i-w,v=i+w;T[j]=(4*F[i]+2*(F[i-1]+F[i+1]+F[u]+F[v])+F[u-1]+F[u+1]+F[v-1]+F[v+1])*.0625}
  for(let j=0;j<n;j++){const i=L[j],t=T[j];F[i]=F[i]>0?(t>up?t:up):(t<-dn?t:-dn)}}
 if(up>0)for(let j=0;j<n;j++){const i=L[j],v=i+w;if(F[i]<=0)continue;      // two yes pixels touching only at a corner: open the way between them
  if(F[v+1]>0&&F[i+1]<0&&F[v]<0){if(F[i+1]<-dn)F[i+1]=-dn;if(F[v]<-dn)F[v]=-dn}
  if(F[v-1]>0&&F[i-1]<0&&F[v]<0){if(F[i-1]<-dn)F[i-1]=-dn;if(F[v]<-dn)F[v]=-dn}}}
const MARSH_SH=new Float64Array(8);
// Finished colours for a shore pixel: ground kind (or 8 + the ground beside a water pixel) and how much of what's round it is water
let MARSH_SHADES=null;
function marshShades(P,lw,la){const key=lw+"/"+la;if(MARSH_SHADES&&MARSH_SHADES.P===P&&MARSH_SHADES.key===key)return MARSH_SHADES;
 const a=new Uint32Array(16*17),w=new Uint8Array(34),c1=v=>v<0?0:v>1?1:v;
 for(let k=1;k<16;k++)for(let q=0;q<17;q++){const wat=k>7,g=P[wat?k-8:k]||P[3],F=q/8-1,D=wat?Math.max(.2,F):Math.min(-.1,F),cv=c1(D+.5),l=c1(D+lw+.5)*la*(q<9?1:1.72-q*.08);   // less line on a scrap of marsh, so it keeps its own colour
  const[r,gg,b]=[0,1,2].map(m=>{const v=g[m]+(P.shore[m]-g[m])*l;return v+(P[0][m]-v)*cv});a[k*17+q]=(255<<24|b<<16|gg<<8|r)>>>0;w[(wat?17:0)+q]=cv*255}
 return MARSH_SHADES={P,key,a,w}}
const MarshLayer=HAS_L&&L.GridLayer.extend({
 initialize(o){L.GridLayer.prototype.initialize.call(this,o);this.on("tileunload",e=>{const t=e.tile;t._gone=true;for(const n of t._gaps||[]){const S=MARSH_GAP.get(n);if(S){S.delete(t);if(!S.size)MARSH_GAP.delete(n)}}})},
 createTile(c,done){const sharp=(window.devicePixelRatio||1)>1.4,N=sharp?512:256,el=document.createElement("canvas");el.width=el.height=N;this.fill(el,c,sharp).then(()=>done(null,el),e=>done(e,el));return el},
 fill(el,c,sharp){const N=el.width;return marshGet(c,sharp).then(({s,d,late})=>new Promise(ok=>marshTurn(()=>{if(!el._gone){el._src=s;const gap=this.paint(el,s,d,c,N);
   if(gap)for(const[n,dx,dy]of gap){const m=Math.ceil((MARSH_M+1)*N*s.k/512),box=[dx>0?N-m:0,dy>0?N-m:0,dx<0?m:N,dy<0?m:N].map(v=>v<0?0:v>N?N:v);   // the strip on that side
    if(!MARSH_GAP.has(n))MARSH_GAP.set(n,new Map());MARSH_GAP.get(n).set(el,{s,d,c,N,box});(el._gaps=el._gaps||[]).push(n)}
   if(late)this.again(el,c,sharp)}ok()}))).catch(e=>{if(!el._gone)this.again(el,c,sharp);throw e})},
 // A wider tile is standing in, or the square is empty (Leaflet hides one that failed): try for the sharp one when the signal's back
 again(el,c,sharp){if((el._tries=(el._tries||0)+1)>6)return;this._late=this._late||new Map();this._late.set(el,[c,sharp]);if(this._tm)return;
  const go=()=>{clearTimeout(this._tm);removeEventListener("online",go);this._tm=null;const L=this._late;this._late=new Map();if(this._map)for(const[e,a]of L)if(!e._gone)this.fill(e,...a).then(()=>e.classList.add("leaflet-tile-loaded"),()=>{})};
  this._tm=setTimeout(go,30000);addEventListener("online",go)},
 // Draw tile c (N px) from stored tile s. o.box: only that part. o.wet: filled with how much of each pixel is open water, 0 to 255
 paint(el,s,d,c,N,{box,wet}={}){const P=marshPal(),g=el.getContext("2d");
  if(!d){g.fillStyle=`rgb(${P[0]})`;g.fillRect(0,0,N,N);if(wet)wet.fill(255);return null}
  const f=512/s.k/N,[bx,by,ex,ey]=box||[0,0,N,N],bw=ex-bx,bh=ey-by,ox=(c.x-s.x*s.k)*512/s.k+bx*f,oy=(c.y-s.y*s.k)*512/s.k+by*f;
  const x0=Math.floor((ox-.5-MARSH_M)/4)*4,y0=Math.floor(oy-.5)-MARSH_M,w=Math.ceil((bw*f+2*MARSH_M+6)/4)*4,h=Math.ceil(bh*f)+2*MARSH_M+2,n=w*h;
  const{K,S,B,F,R,T,L,Q,K4,S4,B4}=marshBuf(n),gap=marshBlock(K,s,d,x0,y0,w,h),RD=((MARSH_NOW&&MARSH_NOW.kinds)||MARSH_KINDS).indexOf("road"),it=3;
  // x0 and w are in fours, so a pixel always falls in the same group of four (used below) whichever drawing it's in
  // 1. Take the roads out: what's under a road is whatever is beside it, so a bridge crosses open water
  S4.set(K4.subarray(0,n/4));B4.fill(0,0,n/4);let nq=0,nr=0;
  for(let i=K.indexOf(RD);i>=0&&i<n;i=K.indexOf(RD,i+1))Q[nq++]=i;
  if(nq){for(let pass=0,left=nq;left&&pass<5;pass++){let m=0;
    for(let j=0;j<left;j++){const i=Q[j],x=i%w;let a=0,b=0,ka=0;if(x&&x<w-1&&i>=w&&i<n-w)for(const q of[i-1,i+1,i-w,i+w,i-w-1,i-w+1,i+w-1,i+w+1]){const k=S[q];if(k===RD)continue;if(k===0)a++;else{b++;ka=Math.max(ka,k)}}
     T[j]=a+b?a>b?0:ka:RD}
    for(let j=0;j<left;j++){const i=Q[j];if(T[j]===RD)Q[m++]=i;else S[i]=T[j]}left=m}
   nq=0;R.fill(-1,0,n);const rr=f<1?3:1;for(let i=K.indexOf(RD);i>=0&&i<n;i=K.indexOf(RD,i+1)){R[i]=1;if(S[i]===RD)S[i]=3;const x=i%w;if(x&&x<w-1&&i>=w&&i<n-w)for(let v=-rr;v<=rr;v++)for(let u=-rr;u<=rr;u++){const q=i+v*w+u,X=q%w;if(q<0||q>=n||B[q]&2)continue;B[q]|=2;if(X&&X<w-1&&q>=w&&q<n-w)Q[nr++]=q}}}
  // 2. Colours and widths
  const im=g.createImageData(bw,bh),o=new Uint32Array(im.data.buffer),U=P.u32,u=N/256,near=Math.max(0,Math.min(1,(c.z-8)/5));
  const lw=(.2+.45*near)*u,la=.22+.68*near,rw=(c.z>=13?.35*u:c.z<9?-.2:0)-(f<.2?.85/f:f<1?Math.min(.6/f,1/f-1):0),cw=c.z>=11?.7*u:0,[p0,p1,p2]=P[0],[s0,s1,s2]=P.shore,[r0,r1,r2]=P[RD],[c0,c1,c2]=P.rim,[e0,e1,e2]=P.edge,W=MARSH_SH;
  // 3. Stored pixel for drawn pixel (most of the map): no fields needed. How much water is round a shore pixel (0 to 16,
  // nearer ones counting more) softens its steps and draws the shore line, from a small table of finished colours.
  if(f===1){const A=marshShades(P,lw,la),r0=ox-x0,c0=oy-y0,w4=w>>2,mixed=(i,k)=>{   // a corner between two kinds of ground takes some of the other
     let m=0,q=0;for(const e of[S[i-1],S[i+1],S[i-w],S[i+w]])if(e&&e!==k){m++;q=e}if(m<2)return U[k];const a=P[k],b=P[q],t=m>2?.6:.35;return(255<<24|(a[2]+(b[2]-a[2])*t)<<16|(a[1]+(b[1]-a[1])*t)<<8|(a[0]+(b[0]-a[0])*t))>>>0};
   for(let y=0,z=0;y<bh;y++){let i=(y+c0)*w+r0,at=-1,l=0,m=0;const e=i+bw;
    while(i<e){
     if(!(i&3)){let a=i>>2,v=S4[a];if(v===(v&255)*0x1010101&&v===S4[a-w4]&&v===S4[a+w4]&&v===S4[a-1]&&v===S4[a+1]){const q=U[v&255],m=v?0:255;
       do{o[z]=q;o[z+1]=q;o[z+2]=q;o[z+3]=q;if(wet)wet.fill(m,z,z+4);z+=4;i+=4;a++}while(i+4<=e&&v===S4[a-w4]&&v===S4[a+w4]&&v===S4[a+1]);
       if(i>e){z-=i-e;i=e}continue}}
     const k=S[i];if(at!==i){l=(S[i-w-1]?0:1)+(S[i-1]?0:2)+(S[i+w-1]?0:1);m=(S[i-w]?0:1)+(k?0:2)+(S[i+w]?0:1)}   // the columns of three pixels slide along
     const r=(S[i-w+1]?0:1)+(S[i+1]?0:2)+(S[i+w+1]?0:1),q=l+2*m+r;l=m;m=r;at=i+1;
     if(k)o[z]=q?A.a[k*17+q]:k===S[i-1]&&k===S[i+1]&&k===S[i-w]&&k===S[i+w]?U[k]:mixed(i,k);
     else o[z]=q>15?U[0]:A.a[(8+(S[i-1]||S[i+1]||S[i-w]||S[i+w]||S[i-w-1]||S[i-w+1]||S[i+w-1]||S[i+w+1]))*17+q];
     if(wet)wet[z]=A.w[(k?0:17)+q];
     z++;i++}}
   for(let j=0;j<nr;j++){const i=Q[j],x=i%w-r0,y=(i/w|0)-c0;if(x<0||y<0||x>=bw||y>=bh)continue;
    const k=K[i]===RD,D=(k?1.2:0)+(2*(R[i-1]+R[i+1]+R[i-w]+R[i+w])+R[i-w-1]+R[i-w+1]+R[i+w-1]+R[i+w+1]+12)/24-1.2,z=y*bw+x;   // D: how far inside the road, roughly
    const a=Math.max(0,Math.min(1,D+.5+rw)),b=cw?Math.max(a,Math.min(1,D+.5+rw+cw)):a,t=o[z];if(b<=0)continue;
    const m=(s,cs,r)=>{let v=t>>>s&255;v+=(cs-v)*b;return v+(r-v)*a};
    o[z]=(255<<24|m(16,P.rim[2],P[RD][2])<<16|m(8,P.rim[1],P[RD][1])<<8|m(0,P.rim[0],P[RD][0]))>>>0;if(wet)wet[z]*=1-b}
   g.putImageData(im,bx,by);return gap}
  // 4. Otherwise: find the pixels beside a shore (1) or where two kinds of ground meet (4). Four at a time where nothing changes
  let nl=0;const w4=w/4;
  for(let i=0;i<n;i++)F[i]=S[i]?-1:1;
  for(let y=1;y<h-1;y++){const r=y*w4;for(let j=0;j<w4;j++){const a=r+j,v=S4[a];if(v===S4[a-w4]&&v===S4[a+w4]&&v===S4[a-1]&&v===S4[a+1]&&v===(v&255)*0x1010101)continue;
    for(let i=Math.max(a*4,y*w+1),e=Math.min(a*4+4,y*w+w-1);i<e;i++){const k=S[i],u=i-w,q=i+w,k1=S[i-1],k2=S[i+1],k3=S[u],k4=S[q],k5=S[u-1],k6=S[u+1],k7=S[q-1],k8=S[q+1];
     if(k===k1&&k===k2&&k===k3&&k===k4&&k===k5&&k===k6&&k===k7&&k===k8)continue;
     const wa=k&&k1&&k2&&k3&&k4&&k5&&k6&&k7&&k8;if(!wa){B[i]|=1;L[nl++]=i}
     const o=k||k1||k2||k3||k4;if((k1&&k1!==o)||(k2&&k2!==o)||(k3&&k3!==o)||(k4&&k4!==o)||(k5&&k5!==o)||(k6&&k6!==o)||(k7&&k7!==o)||(k8&&k8!==o))B[i]|=4}}}
  marshSmooth(F,T,L,nl,w,it,.3,.16);if(nr)marshSmooth(R,T,Q,nr,w,it,-9,-9);
  // 5. Colour every pixel. D: how far inside the water, in pixels drawn, so each edge is one pixel soft and no more
  const far=1.3*f*(lw+.6),E64=new Uint32Array(64);for(let i=0;i<64;i++){const q=(1-i/63)*.6;E64[i]=(255<<24|(p2+(e2-p2)*q)<<16|(p1+(e1-p1)*q)<<8|(p0+(e0-p0)*q))>>>0}   // the lighter water along a shore
  for(let y=0,z=0;y<bh;y++){const sy=oy+(y+.5)*f-.5-y0,iy=Math.floor(sy),ty=sy-iy,ro=iy*w,yo=(iy+(ty>=.5?1:0))*w;
   for(let x=0;x<bw;x++,z++){const sx=ox+(x+.5)*f-.5-x0,ix=Math.floor(sx),tx=sx-ix,i=ro+ix,b=B[i]|B[i+1]|B[i+w]|B[i+w+1];
    if(!b){o[z]=U[S[i]];if(wet)wet[z]=S[i]?0:255;continue}
    let D=S[i]?-99:99,DR=-99,v=1,cr,cg,cb;
    if(b&1){let gx,gy;{const A=F[i],C=F[i+1],E=F[i+w],G=F[i+w+1],t=A+(C-A)*tx,m=E+(G-E)*tx;v=t+(m-t)*ty;gx=(C-A)*(1-ty)+(G-E)*ty;gy=m-t}
     if(v>far||v<-far){   // clear of the edge line: done, unless there's a road or a second kind of ground here
      if(!(b&2)){if(v>0){o[z]=E64[v*63|0];if(wet)wet[z]=255;continue}const k=S[yo+ix+(tx>=.5?1:0)];if(k&&!(b&4)){o[z]=U[k];if(wet)wet[z]=0;continue}}
      D=v>0?99:-99}
     else{const q=Math.sqrt(gx*gx+gy*gy);D=v/(q>.3?q:.3)/f}}
    if(b&2){let v,gx,gy;{const A=R[i],C=R[i+1],E=R[i+w],G=R[i+w+1],t=A+(C-A)*tx,m=E+(G-E)*tx;v=t+(m-t)*ty+.64;gx=(C-A)*(1-ty)+(G-E)*ty;gy=m-t}
     const q=Math.sqrt(gx*gx+gy*gy);DR=v/(q>.3?q:.3)/f}
    const cv=D>.5?1:D<-.5?0:D+.5;
    if(cv<1){
     // the ground: each kind's share of the nine pixels round this one, and a clean edge between the top two
     const j=yo+ix+(tx>=.5?1:0),dx=tx>=.5?tx-1:tx,dy=ty>=.5?ty-1:ty;let k=S[j],k9=0,t=1;
     if(b&4||!k){const x1=.5*(.5-dx)**2,x2=.75-dx*dx,x3=.5*(.5+dx)**2,y1=.5*(.5-dy)**2,y2=.75-dy*dy,y3=.5*(.5+dy)**2;W.fill(0);
      W[S[j-w-1]]+=x1*y1;W[S[j-w]]+=x2*y1;W[S[j-w+1]]+=x3*y1;W[S[j-1]]+=x1*y2;W[k]+=x2*y2;W[S[j+1]]+=x3*y2;W[S[j+w-1]]+=x1*y3;W[S[j+w]]+=x2*y3;W[S[j+w+1]]+=x3*y3;
      let a=0,e=0;k=1;for(let m=1;m<8;m++){const q=W[m];if(q>a){e=a;k9=k;a=q;k=m}else if(q>e){e=q;k9=m}}
      if(e){t=.5+(a-e)/(a+e)/(3*f);if(t>1)t=1}}
     const A=P[k];cr=A[0];cg=A[1];cb=A[2];if(t<1){const E=P[k9];cr=E[0]+(cr-E[0])*t;cg=E[1]+(cg-E[1])*t;cb=E[2]+(cb-E[2])*t}
     let q=D+lw+.5;if(q>0){if(q>1)q=1;q*=la;cr+=(s0-cr)*q;cg+=(s1-cg)*q;cb+=(s2-cb)*q}}
    if(cv>0){let a0=p0,a1=p1,a2=p2;if(v<1){const q=v>0?(1-v)*.6:.6;a0+=(e0-a0)*q;a1+=(e1-a1)*q;a2+=(e2-a2)*q}
     if(cv===1){cr=a0;cg=a1;cb=a2}else{cr+=(a0-cr)*cv;cg+=(a1-cg)*cv;cb+=(a2-cb)*cv}}
    let rc=0;if(DR>-9){let q=cw?DR+rw+cw+.5:0;if(q>0){if(q>1)q=1;rc=q;cr+=(c0-cr)*q;cg+=(c1-cg)*q;cb+=(c2-cb)*q}
     q=DR+rw+.5;if(q>0){if(q>1)q=1;rc=Math.max(q,rc);cr+=(r0-cr)*q;cg+=(r1-cg)*q;cb+=(r2-cb)*q}}
    o[z]=(255<<24|(cb+.5)<<16|(cg+.5)<<8|(cr+.5))>>>0;if(wet)wet[z]=cv*(1-rc)*255}}
  g.putImageData(im,bx,by);return gap}});
// Names on our map: water in the water's own ink, bayous and canals along their line, a few islands and points, and the
// launch towns. The list, marsh/names.json, is built by scripts/marsh_names.py from the official USGS names, most
// important first, each with the zoom it starts at. These few show until it arrives, or when it can't.
const MARSH_NAMES=[["Lake Pontchartrain",30.18,-90.1,7],["Barataria Bay",29.37,-89.95,8],["Terrebonne Bay",29.11,-90.58,8],["Atchafalaya Bay",29.4,-91.38,8],["Vermilion Bay",29.72,-91.98,8],["Calcasieu Lake",29.92,-93.28,8],["Breton Sound",29.58,-89.3,7],["Chandeleur Sound",29.95,-89.05,8],["Lake Borgne",30.03,-89.63,9],["Lake Maurepas",30.25,-90.5,9],["Sabine Lake",29.88,-93.85,8],["Grand Lake",29.92,-92.77,9],["White Lake",29.74,-92.52,9],["Lake Salvador",29.73,-90.25,10],["Timbalier Bay",29.1,-90.32,9],["Caillou Bay",29.06,-90.95,10],["Toledo Bend",31.45,-93.7,8],["Gulf",28.3,-91.2,6]];
const MARSH_TOWN_Z=t=>["New Orleans","Lake Charles","Houma","Baton Rouge","Lafayette","Shreveport","Monroe","Alexandria"].includes(t.n)?7:9;
// One name: n, s (start zoom), k (0 water, 1 channel, 2 land, 3 town), w (how wide a channel is, or how far a lake's shore is from its middle, m) and its lines or point, as
// x and y from 0 to 1 across the whole world, with the length so far along each line
const mercX=lo=>(lo+180)/360,mercY=la=>(1-Math.asinh(Math.tan(la*Math.PI/180))/Math.PI)/2;
function marshName(n,s,k,w,lines){let x0=1,y0=1,x1=0,y1=0;const p=lines.map(l=>{const N=l.length,x=new Float64Array(N),y=new Float64Array(N),c=new Float64Array(N);
  for(let i=0;i<N;i++){x[i]=mercX(l[i][1]);y[i]=mercY(l[i][0]);if(i)c[i]=c[i-1]+Math.hypot(x[i]-x[i-1],y[i]-y[i-1]);if(x[i]<x0)x0=x[i];if(x[i]>x1)x1=x[i];if(y[i]<y0)y0=y[i];if(y[i]>y1)y1=y[i]}return{x,y,c}});
 return{n,s,k,w,p,x0,y0,x1,y1}}
// A line written in Google's polyline letters, as [[lat, lon], ...]
function marshLine(t,q){const o=[];let i=0,a=0,b=0;const v=()=>{let r=0,s=0,c;do{c=t.charCodeAt(i++)-63;r|=(c&31)<<s;s+=5}while(c>=32);return r&1?~(r>>1):r>>1};while(i<t.length){a+=v();b+=v();o.push([a/q,b/q])}return o}
const marshNamesRead=(d,a=0,b=d.n.length)=>d.n.slice(a,b).map((n,i)=>marshName(n,d.s[a+i]/10,d.k[a+i],d.w[a+i],d.p[a+i].split(" ").map(t=>marshLine(t,d.q))));
const marshRank=e=>e.s+(e.k===3&&e.s>8?.45:0);   // small towns after the best-known waters
const marshWith=(list,towns)=>[...towns.map(t=>marshName(t.n,MARSH_TOWN_Z(t)-.1,3,0,[[[t.lat,t.lon]]])),...list].sort((a,b)=>marshRank(a)-marshRank(b));
// Good places for a name w px wide along a line, in map px: one stretch every few hundred px, the straightest part of each
// first. Returns [[x, y, angle], ...] per stretch; a stretch too crooked to read along gets none.
function marshAlong(l,W,w,ox,oy,vx,vy){const n=l.x.length,T=l.c[n-1]*W,out=[];if(n<2||T<w*.7)return out;
 const at=t=>{t=Math.max(0,Math.min(T,t))/W;let a=0,b=n-1;while(b-a>1){const m=a+b>>1;if(l.c[m]<=t)a=m;else b=m}const f=(t-l.c[a])/(l.c[b]-l.c[a]||1);return[(l.x[a]+f*(l.x[b]-l.x[a]))*W-ox,(l.y[a]+f*(l.y[b]-l.y[a]))*W-oy,a]};
 const N=Math.max(1,Math.round(T/Math.max(380,w*3))),step=T/N;
 for(let k=0;k<N;k++){const mid=(k+.5)*step,m=at(mid);if(m[0]<-step||m[1]<-step||m[0]>vx+step||m[1]>vy+step)continue;
  const c=[],hw=w/2,lo=k*step+Math.min(hw,step/2),hi=(k+1)*step-Math.min(hw,step/2);
  for(let t=lo;t<=hi+.1;t+=Math.max(w/4,(hi-lo)/12,8)){const p=at(t-hw),q=at(t+hw),o=at(t),dx=q[0]-p[0],dy=q[1]-p[1],len=Math.hypot(dx,dy)||1;let dev=Math.abs((o[0]-p[0])*dy-(o[1]-p[1])*dx)/len;
   for(let i=p[2]+1;i<=q[2];i++)dev=Math.max(dev,Math.abs((l.x[i]*W-ox-p[0])*dy-(l.y[i]*W-oy-p[1])*dx)/len);
   if(len<w*.6)dev+=w;let a=Math.atan2(dy,dx);if(a>Math.PI/2)a-=Math.PI;else if(a<=-Math.PI/2)a+=Math.PI;c.push([dev+Math.abs(t-mid)/step*6,(p[0]+q[0]+2*o[0])/4,(p[1]+q[1]+2*o[1])/4,a,dev])}
  c.sort((a,b)=>a[0]-b[0]);const g=c.filter(x=>x[4]<=Math.max(10,w*.2)).map(x=>[x[1],x[2],x[3]]);if(g.length)out.push(g)}
 return out}
let MARSH_LAB=null,MARSH_LIST=null,MARSH_GOT=0;   // MARSH_GOT: 0 not asked for yet, 1 on its way, 2 here
const MARSH_TW=new Map();let MARSH_CTX=null;
// The size a name is written at, and its width in px
function marshText(e,z,boat){const d=z-e.s,big=e.k===0?(e.s<9?3:e.s<10.6?2:d>=1.5?1:0):e.k===1?(e.s<9.6?2:e.w>=150||d>=2?1:0):e.k===3?(e.s<8?2:1):0,px=[12.5,13.5,15,17][big]+(boat?2:0),sp=e.k===0?[.01,.02,.05,.12][big]:0;
 const key=e.n+"|"+px;let w=MARSH_TW.get(key);if(w==null){if(!MARSH_CTX){MARSH_CTX=document.createElement("canvas").getContext("2d");MARSH_CTX.ff=getComputedStyle(document.documentElement).getPropertyValue("--font-ui")||"sans-serif"}MARSH_CTX.font=`${e.k<2?"italic ":""}600 ${px}px ${MARSH_CTX.ff}`;w=MARSH_CTX.measureText(e.n).width+sp*px*e.n.length;MARSH_TW.set(key,w)}return{big,px,w}}
const MARSH_STEP=[[0,0],[0,18],[0,-18],[0,28],[0,-28],[0,40],[0,-40],[-26,0],[26,0],[0,52],[0,-52],[-60,0],[60,0],[-60,30],[60,30],[-60,-30],[60,-30],[0,70],[0,-70],[-110,0],[110,0],[0,110],[0,-110]];
const MarshNames=HAS_L&&L.Layer.extend({
 // All the names are in one element that is scaled while the map zooms and laid out again when it stops. Names are
 // reused, not added and removed: a page watcher (mapui.js) runs each time an element is added.
 onAdd(m){let p=m.getPane("marshnames");if(!p){p=m.createPane("marshnames");p.style.zIndex=550;p.style.pointerEvents="none"}
  this._c=L.DomUtil.create("div","mlabs leaflet-zoom-"+(m._zoomAnimated?"animated":"hide"),p);this._c.setAttribute("aria-hidden","true");this._pool=[];this._key="";this._used=0;this.fit()},
 onRemove(){this._c.remove();this._c=null},
 getEvents(){return{zoomanim:e=>this._move(e.center,e.zoom),zoom:()=>this._move(this._map.getCenter(),this._map.getZoom()),zoomend:marshFit,moveend:marshFit,resize:marshFit}},
 _move(c,z){if(!this._at)return;const m=this._map;L.DomUtil.setTransform(this._c,m._latLngToNewLayerPoint(this._at,z,c),m.getZoomScale(z,this._z))},
 fit(){const m=this._map,z=m.getZoom(),S=m.getSize();if(!S.x||z%1)return;const boat=document.documentElement.classList.contains("boat"),W=256*2**z;
  // a margin all round, so names are there already when the map is dragged
  const ox=Math.round(m.getPixelBounds().min.x-S.x*.2),oy=Math.round(m.getPixelBounds().min.y-S.y*.2),vx=Math.round(S.x*1.4),vy=Math.round(S.y*1.4),mx=S.x*.2,my=S.y*.2;
  const pins=[],said=new Set();
  for(const k in MK){const q=MK[k],el=q._icon;if(!el||!m.hasLayer(q))continue;const p=m.latLngToContainerPoint(q.getLatLng()),c=el.classList,best=c.contains("p-best");if(p.x<-mx-80||p.y<-my-50||p.x>S.x+mx+80||p.y>S.y+my+50)continue;
   const x=Math.round(p.x+mx),y=Math.round(p.y+my);if(c.contains("mini")||c.contains("nv-dot")||c.contains("p-far")){pins.push(x-7,y-7,14,14);continue}
   const t=best&&el.querySelector(".nv-lab");if(t)said.add(t.textContent);pins.push(x-(best?62:18),y-36,best?124:36,best?62:38)}
  // the map's own buttons and the age note, so no name is half hidden behind them
  const cr=m.getContainer().getBoundingClientRect();for(const el of document.querySelectorAll(".fabs,#agechip,#map .leaflet-control-zoom")){const q=el.getBoundingClientRect();if(q.width&&q.width<S.x*.6)pins.push(Math.round(q.left-cr.left+mx),Math.round(q.top-cr.top+my),q.width,q.height)}
  const key=[z,ox,oy,vx,vy,boat,MARSH_GOT,pins,...said].join();if(key===this._key)return;this._key=key;
  // taken places, in squares of 6 px
  const G=6,gw=Math.ceil(vx/G)+1,gh=Math.ceil(vy/G)+1,full=new Uint8Array(gw*gh),box=(x,y,w,h,put)=>{const a=Math.max(0,x/G|0),b=Math.min(gw-1,(x+w)/G|0),c=Math.max(0,y/G|0),d=Math.min(gh-1,(y+h)/G|0);for(let j=c;j<=d;j++)for(let i=a;i<=b;i++){if(put)full[j*gw+i]=1;else if(full[j*gw+i])return false}return true};
  for(let i=0;i<pins.length;i+=4)box(pins[i],pins[i+1],pins[i+2],pins[i+3],true);
  // does a name w by h at x, y turned by a fit? If so, take its place
  const room=(x,y,w,h,a)=>{if(x<-20||y<-10||x>vx+20||y>vy+10)return false;const n=Math.abs(a)<.06?1:Math.ceil(w/22),c=Math.cos(a),s=Math.sin(a),g=w/n,bw=Math.abs(c)*g+Math.abs(s)*h,bh=Math.abs(s)*g+Math.abs(c)*h;
   for(const put of[false,true])for(let i=0;i<n;i++){const t=(i+.5)*g-w/2;if(!box(x+t*c-bw/2,y+t*s-bh/2,bw,bh,put))return false}return true};
  let u=0;const put=(e,t,x,y,a,up)=>{let d=this._pool[u];if(!d){d=document.createElement("div");d._s=document.createElement("span");d._t=document.createTextNode("");d._s.appendChild(d._t);d.appendChild(d._s);this._c.appendChild(d);this._pool.push(d)}u++;
   const cl="mlab "+["ml-w","ml-w ml-c","ml-t ml-l","ml-t"][e.k]+" ms"+t.big,tr=`translate(${Math.round(x)}px,${Math.round(y)}px)`+(a?` rotate(${Math.round(a*573)/10}deg)`:"")+(up?` translateY(${-Math.round(up)}px)`:"");
   if(d._t.data!==e.n)d._t.data=e.n;if(d.className!==cl)d.className=cl;if(d._tr!==tr)d.style.transform=d._tr=tr;if(d._off){d._off=false;d.style.display=""}};
  const X0=ox/W,X1=(ox+vx)/W,Y0=oy/W,Y1=(oy+vy)/W,mpp=40075017*Math.cos(m.getCenter().lat*Math.PI/180)/W;
  for(const e of MARSH_LIST){if(e.s>z){if(e.s>z+1)break;continue}if(e.x1<X0||e.x0>X1||e.y1<Y0||e.y0>Y1||said.has(e.n))continue;const t=marshText(e,z,boat),h=t.px+7;
   if(e.k===1&&e.p[0].x.length>1){const wide=e.w/mpp,up=wide<t.px+4?Math.min(wide/2,8)+t.px*.62:0;
    for(const l of e.p)for(const g of marshAlong(l,W,t.w,ox,oy,vx,vy)){const cut=([x,y,a])=>{const c=Math.abs(Math.cos(a))*t.w/2,v=Math.abs(Math.sin(a))*t.w/2+6;return x-c<mx||x+c>mx+S.x||y-v<my||y+v>my+S.y};if(g.length>1)g.sort((a,b)=>cut(a)-cut(b));for(const[x,y,a]of g)if(room(x+Math.sin(a)*up,y-Math.cos(a)*up,t.w+10,h,a)){put(e,t,x,y,a,up);break}}}
   else for(const q of e.p){if(q!==e.p[0]&&z<e.s+2)break;let x=q.x[0]*W-ox,y=q.y[0]*W-oy;const R=e.k?0:Math.max(e.w/mpp*.85,e.s<7.5?95:e.s<8.6?55:e.s<=9&&z<10?40:e.s<10.6&&z<12?30:0);   // on a lake or bay it may step aside for a pin and still be on the water
    if(R){const hw=t.w/2+5,c=Math.min(Math.max(x,mx+hw),mx+S.x-hw),d=Math.min(Math.max(y,my+h),my+S.y-h);if(Math.hypot(c-x,d-y)<R*.66){x=c;y=d}}   // or to be whole on the screen
    for(const[i,j]of MARSH_STEP){if(Math.hypot(i*1.5,j)>R&&(i||j))continue;if(room(x+i,y+j,t.w+12,h,0)){put(e,t,x+i,y+j,0,0);break}}}}
  for(let i=u;i<this._used;i++){const d=this._pool[i];d._off=true;d.style.display="none"}this._used=u;
  this._at=m.unproject([ox,oy],z);this._z=z;L.DomUtil.setTransform(this._c,m.latLngToLayerPoint(this._at),1)}
});
function marshLabels(on){if(!MAP)return;if(!on){if(MARSH_LAB){MAP.removeLayer(MARSH_LAB);MARSH_LAB=null}return}
 if(!MARSH_LIST)MARSH_LIST=marshWith(MARSH_NAMES.map(a=>marshName(a[0],a[3],0,0,[[[a[1],a[2]]]])),TOWNS);
 if(!MARSH_LAB)MARSH_LAB=new MarshNames().addTo(MAP);
 marshFit();marshMore()}
// The full list comes once the map has had time to draw. No signal: it is asked for again with the next move of the map.
function marshMore(){if(MARSH_GOT)return;MARSH_GOT=1;
 setTimeout(()=>fetch(MARSH_DIR+"names.json").then(r=>{if(!r.ok)throw 0;return r.json()}).then(async d=>{const l=[];
  for(let i=0;i<d.n.length;i+=250){l.push(...marshNamesRead(d,i,i+250));await new Promise(r=>setTimeout(r,0))}   // in small bites, so an older phone doesn't stall
  MARSH_LIST=marshWith(l,TOWNS);MARSH_GOT=2;marshFit()}).catch(()=>{setTimeout(()=>{MARSH_GOT=0},15000)}),700)}
// Names give way: to a numbered pin first, then to a more important name
function marshFit(){if(!MARSH_LAB||!MARSH_LAB._map)return;MARSH_LAB.fit();if(!MARSH_GOT)marshMore();depthNums()}
// The tiles behind the area on screen, for "Save this area for offline": the zooms asked for, and the few wider ones
// above them, so zooming out with no signal still shows a map
async function marshUrls(b,t,z0,z1){const ix=await marshIndex(),at=u=>new URL(u,location.href).href,out=new Set([at(MARSH_DIR+"index.json"),at(MARSH_DIR+"names.json")]),sharp=(window.devicePixelRatio||1)>1.4;
 for(let z=ix.zmin;z<=z1;z++){const[x0,y0]=t(b.getNorth(),b.getWest(),z),[x1,y1]=t(b.getSouth(),b.getEast(),z);
  for(let x=x0;x<=x1;x++)for(let y=y0;y<=y1;y++){const s=marshSrc(ix,{x,y,z},sharp||z<z0);if(s&&s.name)out.add(at(marshUrl(ix,s.name)))}}
 return[...out]}
// ---- Satellite base map: USGS National Map orthoimagery (USDA NAIP aerial photos), public domain, no key.
// Two sources. The saved tiles are quick but stop at about 8 ft a pixel and are some years old (USGS says 2017-2021).
// From zoom 13 one picture of just the area on screen is added from USGS's newer full-detail photos (2023 on much of the
// coast, about 1 ft a pixel). That server can take 20 seconds and sometimes fails, so the tiles stay up underneath.
const SAT_URL="https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/",SAT_NAIP="https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer/",SAT_ZMAX=16,SAT_CLOSE=13;
const satLite=()=>{const c=navigator.connection;return!!c&&(!!c.saveData||/2g/.test(c.effectiveType||""))};
// The photo blocks are 1/16 degree squares, each flown on one day
const satQuad=(lat,lon)=>Math.floor(lat*16)+","+Math.floor(lon*16);
const satWhen=j=>{const t=((j&&j.features)||[]).map(f=>f.attributes&&f.attributes.acquisition_date).filter(t=>t>0);
 return t.length?new Date(Math.max(...t)).toLocaleDateString("en-US",{timeZone:"UTC",month:"short",year:"numeric"}):""};
const SAT_DATES=new Map();
function satDate1(lat,lon){const k=satQuad(lat,lon);
 if(!SAT_DATES.has(k)){const g=encodeURIComponent(JSON.stringify({x:+lon.toFixed(4),y:+lat.toFixed(4),spatialReference:{wkid:4326}}));
  SAT_DATES.set(k,fetch(`${SAT_NAIP}query?f=json&geometry=${g}&geometryType=esriGeometryPoint&spatialRel=esriSpatialRelIntersects&where=Category%3D1&outFields=acquisition_date&returnGeometry=false`)
   .then(r=>{if(!r.ok)throw 0;return r.json()}).then(j=>{if(!j.features)throw 0;return satWhen(j)}).catch(()=>{SAT_DATES.delete(k);return""}))}
 return SAT_DATES.get(k)}
// One picture a little bigger than the screen, at the screen's own sharpness, at most about 2.5 million pixels
function satCloseUrl(sw,ne,w,h,dpr){const k=Math.min(Math.min(dpr||1,2),Math.sqrt(2.5e6/(w*h)));
 return`${SAT_NAIP}exportImage?bbox=${viewBox(sw,ne)}&bboxSR=3857&imageSR=3857&size=${Math.round(w*k)},${Math.round(h*k)}&format=jpgpng&compressionQuality=75&f=image`}
const SatLayer=HAS_L&&L.GridLayer.extend({
 getTileUrl:c=>`${SAT_URL}${c.z}/${c.y}/${c.x}`,
 // On a sharp phone screen each tile is the four from one zoom closer; a missing one shows the plain tile behind it
 createTile(c,done){const el=document.createElement("div"),sharp=(window.devicePixelRatio||1)>1.4&&c.z>=9&&c.z<SAT_ZMAX&&!satLite();let left=sharp?4:1,ok=0,back=false;
  const end=()=>{if(--left)return;el._miss=!ok;done(ok?null:new Error("tile"),el)};
  const add=(u,css,first)=>{const im=document.createElement("img");im.alt="";im.style.cssText="position:absolute;"+css;im.onload=()=>{ok++;end()};
   im.onerror=()=>{im.remove();if(sharp&&!back){back=true;left++;add(this.getTileUrl(c),"left:0;top:0;width:256px;height:256px",true)}end()};
   im.src=u;first?el.prepend(im):el.append(im)};
  if(!sharp)add(this.getTileUrl(c),"left:0;top:0;width:256px;height:256px");
  else for(const i of[0,1])for(const j of[0,1])add(this.getTileUrl({z:c.z+1,x:c.x*2+i,y:c.y*2+j}),`left:${i*128}px;top:${j*128}px;width:128px;height:128px`);
  return el},
 onAdd(m){this._when="";this._key="";L.GridLayer.prototype.onAdd.call(this,m);this.on("load",this._say,this);
  if(!satLite())this._live=new ViewPic(satCloseUrl,{min:SAT_CLOSE,pad:.1,over:this,className:"basetiles sattiles satnew",say:()=>{this._date();this._say()}}).addTo(m)},
 onRemove(m){const l=this._live;this._live=null;if(l)l.remove();this.off("load",this._say,this);if(this._lost){m.removeControl(this._lost);this._lost=null}L.GridLayer.prototype.onRemove.call(this,m)},
 _date(){const l=this._live;if(!l||!l.pic)return void(this._when=this._key="");const c=this._map.getCenter(),k=satQuad(c.lat,c.lng);if(k===this._key)return;this._key=k;this._when="";
  satDate1(c.lat,c.lng).then(d=>{if(this._map&&this._key===k){this._when=d;if(!d)this._key="";this._say()}})},
 getAttribution(){return this._att||this.options.attribution},
 // The corner of the map says how old the photo on screen is
 _say(){const m=this._map;if(!m)return;const t=Object.values(this._tiles).filter(t=>t.current),l=this._live||{},none=!l.pic&&t.length>0&&t.every(t=>t.loaded&&t.el._miss),
   lost=none&&navigator.onLine===false,a=lost?"No signal":none?"No aerial photo here":l.pic?"Aerial photo: USGS/USDA"+(this._when?", "+esc(this._when):""):l._off?"Aerial photo: about 2017–2021, sharper one loading…":this.options.attribution;
  if(lost!==!!this._lost){if(lost){const c=this._lost=L.control({position:"topleft"});c.onAdd=()=>{const d=L.DomUtil.create("div","chart-say");d.setAttribute("role","status");d.textContent="No signal, and no photo is saved here. The marsh map may be: pick it under Layers.";return d};c.addTo(m)}else{m.removeControl(this._lost);this._lost=null}}
  if(a===this.getAttribution())return;const A=m.attributionControl;if(A)A.removeAttribution(this.getAttribution());this._att=a;if(A)A.addAttribution(a)}});
// Depth shading: NOAA NCEI's sea floor model (public domain; ETOPO 2022 offshore, surveys a few feet apart near shore), asked
// for as heights and coloured here: real depths, depth lines in feet, light and dark colours, our own land and marsh on top.
// A tile is 260 x 260 (2 extra each side, so shading and lines meet at the edges), in NOAA's LERC format, about 50 KB.
const MERC=20037508.342789244,SHADE_N=260,SHADE_C=new Map(),SHADE_EDGE=600;
const shadeSrc=c=>{const z=Math.min(13,c.z<=8?c.z:c.z-1),k=2**(c.z-z);return{z,x:Math.floor(c.x/k),y:Math.floor(c.y/k),k}};   // half the detail up close: the model has no more offshore
const shadeUrl=({z,x,y})=>{const w=2*MERC/2**z,p=w/128,x0=-MERC+x*w,y1=MERC-y*w;
 return`https://gis.ngdc.noaa.gov/arcgis/rest/services/DEM_mosaics/DEM_global_mosaic/ImageServer/exportImage?bbox=${x0-p},${y1-w-p},${x0+w+p},${y1+p}&bboxSR=3857&imageSR=3857&size=${SHADE_N},${SHADE_N}&format=lerc&pixelType=F32&compressionTolerance=${z<=6?1:z<=7?.5:.1}&f=image`};
// LERC (first version, "CntZImage"): a mask of cells with a value, then small blocks of packed whole numbers
function lercRead(buf){
 const v=new DataView(buf),u8=new Uint8Array(buf);let p=10;if(String.fromCharCode(...u8.subarray(0,9))!=="CntZImage")throw new Error("not heights");
 const i32=()=>{p+=4;return v.getInt32(p-4,true)},f32=()=>{p+=4;return v.getFloat32(p-4,true)};
 p+=8;const h=i32(),w=i32(),step=2*v.getFloat64(p,true);p+=8;if(!(w>0&&h>0&&w<=2048&&h<=2048))throw new Error("size");
 const ok=new Uint8Array(w*h),out=new Float32Array(w*h).fill(NaN);
 {i32();i32();const n=i32(),mx=f32(),end=p+n;if(!n)ok.fill(mx>0?1:0);else{let o=0;const put=b=>{for(let k=7;k>=0&&o<ok.length;k--)ok[o++]=b>>k&1};
   while(p<end){let c=v.getInt16(p,true);p+=2;if(c===-32768)break;if(c>0)while(c--)put(u8[p++]);else{const b=u8[p++];while(c++<0)put(b)}}p=end}}
 const ny=i32(),nx=i32();i32();const top=f32(),bh=Math.floor(h/ny),bw=Math.floor(w/nx);
 for(let y0=0;y0<h;y0+=bh)for(let x0=0;x0<w;x0+=bw){
  const y1=Math.min(h,y0+bh),x1=Math.min(w,x0+bw),hb=u8[p++],enc=hb&63,t=hb>>6;let n=0,bits=0,base=0,word=0,left=0,end=p;
  if(enc>3)throw new Error("block");
  if(enc===1||enc===3){base=t===2?v.getInt8(p):t===1?v.getInt16(p,true):v.getFloat32(p,true);p+=t===2?1:t===1?2:4}
  if(enc===1){const b=u8[p++],q=b>>6;bits=b&63;n=q===2?u8[p]:q===1?v.getUint16(p,true):v.getUint32(p,true);p+=q===2?1:q===1?2:4;end=p+Math.ceil(bits*n/8)}
  const next=()=>{const m=Math.min(4,end-p);let r=0;for(let k=0;k<m;k++)r|=u8[p+k]<<8*k;p+=m;word=(m<4?r<<8*(4-m):r)>>>0;left=32};   // the last word is cut short
  for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){const i=y*w+x;if(!ok[i])continue;
   if(enc===2)out[i]=0;else if(enc===3)out[i]=base;else if(enc===0)out[i]=f32();
   else{let r=0,need=bits;while(need){if(!left)next();const g=Math.min(need,left);r=r*2**g+(word>>>left-g&2**g-1);left-=g;need-=g}out[i]=Math.min(top,base+r*step)}}
  if(enc===1)p=end}
 return{w,h,d:out}}
// The heights behind one map tile, with the slope light worked out once. A failed one isn't kept.
function shadeTile(s){const key=s.z+"/"+s.x+"/"+s.y;let p=SHADE_C.get(key);if(p){SHADE_C.delete(key);SHADE_C.set(key,p);return p}
 const ctl=new AbortController(),tm=setTimeout(()=>ctl.abort(),20000);
 p=fetch(shadeUrl(s),{credentials:"omit",signal:ctl.signal}).then(r=>{if(!r.ok)throw 0;return r.arrayBuffer()}).then(b=>{const r=lercRead(b);if(r.w!==SHADE_N||r.h!==SHADE_N)throw 0;return shadeLight(r.d,s)}).finally(()=>clearTimeout(tm));
 p.catch(()=>SHADE_C.delete(key));SHADE_C.set(key,p);if(SHADE_C.size>60)SHADE_C.delete(SHADE_C.keys().next().value);return p}
// Light from the north-west on the sea floor, heights stretched so a 10 ft lump on a flat shelf still shows: -1 dark to 1 bright
function shadeLight(d,s){const N=SHADE_N;
 if(s.z>=8){const r=d.slice();for(let y=1;y<N-1;y++)for(let x=1;x<N-1;x++){const i=y*N+x,v=(4*r[i]+2*(r[i-1]+r[i+1]+r[i-N]+r[i+N])+r[i-N-1]+r[i-N+1]+r[i+N-1]+r[i+N+1])/16;if(v===v)d[i]=v}}   // smooths the survey's speckle, so the lines are clean
 const l=new Float32Array(N*N),lat=Math.atan(Math.sinh(Math.PI*(1-2*(s.y+.5)/2**s.z))),m=2*MERC/2**s.z/256*Math.cos(lat),ex=Math.min(30,12+2.5*Math.max(0,9-s.z))/(2*m);
 for(let y=1;y<N-1;y++)for(let x=1;x<N-1;x++){const i=y*N+x,g=(Math.min(0,d[i+1])-Math.min(0,d[i-1])+Math.min(0,d[i+N])-Math.min(0,d[i-N]))*ex;l[i]=g/Math.sqrt(1+g*g)||0}
 return{d,l}}
// Colours by depth in feet, pale to navy; the steps are closer together over the shelf, where the fishing is
const SHADE_FT=[2,30,60,100,200,300,600,1000,2000,4000,8000,12000];
const SHADE_RGB={light:["#c2dfe2","#b0d8e2","#98cbde","#7cbdd7","#5fabcf","#4494c2","#2c76ac","#205f97","#194a80","#143867","#0f284e","#0b1c3a"],
 dark:["#467f8f","#40778c","#387089","#306583","#285a78","#214c69","#193d58","#14304a","#10263d","#0d1d31","#0a1626","#07101c"]};
const hexRGB=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16));
const shadeDark=()=>{const t=document.documentElement.dataset.theme;return t==="dark"||(t!=="light"&&matchMedia("(prefers-color-scheme: dark)").matches)};
const SHADE_LUTS={};
function shadeLut(k){if(SHADE_LUTS[k])return SHADE_LUTS[k];const C=SHADE_RGB[k].map(hexRGB),a=new Uint8Array(3*1201);   // one entry per step of sqrt(feet)/0.1
 for(let i=0;i<=1200;i++){const ft=(i/10)**2;let j=0;while(j<SHADE_FT.length-2&&ft>SHADE_FT[j+1])j++;const t=Math.max(0,Math.min(1,(Math.sqrt(ft)-Math.sqrt(SHADE_FT[j]))/(Math.sqrt(SHADE_FT[j+1])-Math.sqrt(SHADE_FT[j]))));for(let m=0;m<3;m++)a[i*3+m]=C[j][m]+(C[j+1][m]-C[j][m])*t}
 return SHADE_LUTS[k]=a}
// The depth lines at each zoom, in feet; the 600 ft line is always there, in amber
const shadeLines=z=>z<=6?[300,600,3000,6000]:z<=8?[60,120,300,600,1500,3000,6000,9000]
 :z<=10?[20,40,60,90,120,180,240,300,450,600,900,1200,1500,2000,3000,4000,5000,6000,7000,8000,9000]
 :[6,10,15,20,30,40,50,60,70,80,90,100,120,140,160,180,200,220,240,260,280,300,350,400,450,500,600,700,800,900,1000,1200,1400,1600,1800,2000,2500,3000,3500,4000,5000,6000,7000,8000,9000];
// Past the edge of our own map (26.5 to 36.5 N, 83 to 99 W), where it says nothing about land
const shadeFar=(c,N)=>{const n=2**c.z,w=(-99+180)/360*n,e=(-83+180)/360*n,y=la=>(1-Math.asinh(Math.tan(la*Math.PI/180))/Math.PI)/2*n,t=y(36.5),b=y(26.5);return(px,py)=>{const X=c.x+px/N,Y=c.y+py/N;return X<w||X>e||Y<t||Y>b}};
const ShadeLayer=HAS_L&&L.GridLayer.extend({
 getTileUrl(c){return shadeUrl(shadeSrc(c))},
 createTile(c,done){const sharp=(window.devicePixelRatio||1)>1.4,N=sharp?512:256,el=document.createElement("canvas");el.width=el.height=N;this.fill(el,c,N,sharp).then(()=>done(null,el));return el},
 // Land comes from our own map. If NOAA takes over a second, the land is shown while the depths load.
 async fill(el,c,N,sharp){
  const land=marshMask(c,sharp),s=shadeSrc(c);
  this._wait=(this._wait||0)+1;this._bad=this._bad||new Map();shadeSay(this);
  const got=shadeTile(s).then(h=>{this._bad.delete(el);return h},()=>{this._bad.set(el,[c,N,sharp]);return null})
   .then(async h=>{this.draw(el,c,N,s,h,await land);this._wait--;shadeSay(this)});
  await Promise.race([got,new Promise(r=>setTimeout(r,1200)).then(async()=>{const l=await land;if(!el._drawn)this.draw(el,c,N,s,null,l)})])},
 // Ask again for the tiles that failed
 again(){const b=this._bad;if(!b||!b.size||this._wait)return;this._bad=new Map();for(const[el,a]of b)if(el.isConnected)this.fill(el,...a);shadeSay(this)},
 draw(el,c,N,s,h,land){
  const P=marshPal(),dark=shadeDark(),lut=shadeLut(dark?"dark":"light"),g=el.getContext("2d",{willReadFrequently:true});
  if(h)el._drawn=1;
  const sea=land?new Uint8Array(N*N):null;   // how much of each pixel is water, by our map's own shore
  if(land)MarshLayer.prototype.paint(el,land.s,land.d,c,N,{wet:sea});else{g.fillStyle=`rgb(${P[0]})`;g.fillRect(0,0,N,N)}
  if(!h)return;
  const im=g.getImageData(0,0,N,N),o=im.data,S=SHADE_N,D=h.d,H=h.l,f=256/s.k/N,ox=2+(c.x-s.x*s.k)*256/s.k,oy=2+(c.y-s.y*s.k)*256/s.k,V=new Float32Array(N*N),W=new Uint8Array(N*N);
  const L1=land?land.d:null,far=c.z<9?shadeFar(c,N):null,sm=dark?.5:.42;
  for(let y=0,i=0;y<N;y++){const sy=oy+(y+.5)*f-.5,y0=Math.floor(sy),ty=sy-y0;
   for(let x=0;x<N;x++,i++){const sx=ox+(x+.5)*f-.5,x0=Math.floor(sx),tx=sx-x0,a=y0*S+x0,wa=(1-tx)*(1-ty),wb=tx*(1-ty),wc=(1-tx)*ty,wd=tx*ty;
    const e=D[a]*wa+D[a+1]*wb+D[a+S]*wc+D[a+S+1]*wd;V[i]=e===e?-e*3.28084:-9999;
    const wet=sea?sea[i]/255:1;
    W[i]=wet*255;if(!wet)continue;
    const k=i*4,ft=V[i];
    // no depth: above the water line. Our map says water there (a lake or marsh pond) unless it stops short of here, then it's land
    if(ft<2){if((!L1||far&&far(x,y))&&ft<-3){o[k]=P[3][0];o[k+1]=P[3][1];o[k+2]=P[3][2];W[i]=0}continue}
    const j=Math.min(1200,Math.sqrt(ft)*10|0)*3,li=(H[a]*wa+H[a+1]*wb+H[a+S]*wc+H[a+S+1]*wd)*sm,u=li>0?li*.55:0,v=li<0?1+li:1;
    for(let m=0;m<3;m++){let b=lut[j+m]*v;b+=(255-b)*u;o[k+m]=o[k+m]*(1-wet)+b*wet}}}
  const lines=shadeLines(c.z),lab=new Map(),pr=N/256,named=shadeNamed(c),ink=dark?[214,233,240]:[6,28,48],am=dark?[255,182,72]:[255,170,40];
  for(let y=0,i=0;y<N;y++)for(let x=0;x<N;x++,i++){const ft=V[i];if(ft<5||W[i]<250)continue;
   const ir=x<N-1?i+1:i-1,id=y<N-1?i+N:i-N,gx=(V[ir]-ft)*(ir>i?1:-1),gy=(V[id]-ft)*(id>i?1:-1),gr=Math.hypot(gx,gy);if(gr<.004||gr>1e3)continue;
   let n=0;while(n<lines.length-1&&ft>(lines[n]+lines[n+1])/2)n++;
   // crowded on a steep wall: only the lines with room are drawn
   let lv=lines[n];const room=(Math.min(lines[n+1]?lines[n+1]-lv:1e9,n?lv-lines[n-1]:1e9))/gr/pr;if(room<5&&lv!==SHADE_EDGE){if(lv%1000&&lv%300)continue;if(room<2.5)continue}
   const edge=lv===SHADE_EDGE,half=(edge?1:.5)*pr,dist=Math.abs(ft-lv)/gr,al=Math.min(1,half+.5-dist)*Math.min(1,gr/.02)*(edge?1:.5);if(al<=0)continue;
   const k=i*4,C=edge?am:ft>400&&!dark?[225,240,246]:ink;for(let m=0;m<3;m++)o[k+m]+=(C[m]-o[k+m])*al;
   if(dist<.6&&x>26*pr&&x<N-26*pr&&y>14*pr&&y<N-14*pr&&room>13&&(x+y)%3===0){const r=Math.abs(x-N/2)+Math.abs(y-N/2),b=lab.get(lv);if(!b||r<b.r)lab.set(lv,{r,x,y,a:Math.atan2(gx,-gy)})}}
  g.putImageData(im,0,0);
  // One number per line per tile, along the line, the 600 first; none on top of another
  const put=[];g.font=`600 ${(document.documentElement.classList.contains("boat")?15:12.5)*pr}px "Inter Tight",system-ui,sans-serif`;g.textAlign="center";g.textBaseline="middle";g.lineJoin="round";
  for(const[lv,b]of[...lab].sort((a,b)=>(b[0]===SHADE_EDGE)-(a[0]===SHADE_EDGE)||a[1].r-b[1].r)){if(put.length>3||put.some(p=>Math.hypot(p.x-b.x,p.y-b.y)<48*pr)||named.some(p=>Math.abs(p.x*pr-b.x)<p.w*pr&&b.y>(p.y-16)*pr&&b.y<(p.y+30)*pr))continue;put.push(b);
   let a=b.a;if(a>Math.PI/2)a-=Math.PI;if(a<-Math.PI/2)a+=Math.PI;const t=lv.toLocaleString("en-US")+(lv===SHADE_EDGE?" ft":""),lt=dark||lv>=300;
   g.save();g.translate(b.x,b.y);g.rotate(a);g.lineWidth=3.5*pr;g.strokeStyle=lt?"rgba(5,20,38,.85)":"rgba(240,250,252,.9)";g.strokeText(t,0,0);g.fillStyle=lv===SHADE_EDGE?"#ffc35c":lt?"#eaf5f9":"#06243c";g.fillText(t,0,0);g.restore()}
 }});
// The key on the map: the colours with their depths, the amber line, and a plain word when NOAA is slow or down
let SHADE_STATE="";
function shadeNote(){if(!BASELAYER||!ShadeLayer||!(BASELAYER instanceof ShadeLayer))return"";
 if(SHADE_STATE==="bad")return'<span class="shkey" role="status">Depths didn\'t load: NOAA\'s server isn\'t answering. <button type="button" id="shagain">Try again</button></span>';
 const C=SHADE_RGB[shadeDark()?"dark":"light"],at=[1,3,4,6,7,8,9,10];   // the colour for each labelled depth
 return`<span class="shkey">Depth, ft${SHADE_STATE==="wait"?" (loading…)":SHADE_STATE==="some"?" (part of the map didn't load)":""}<span class="shsw" aria-label="Scale from 30 feet, pale, to 8,000 feet, navy">${at.map(i=>`<span><b style="background:${C[i]}"></b><i>${SHADE_FT[i]>=1000?SHADE_FT[i]/1000+"k":SHADE_FT[i]}</i></span>`).join("")}</span><span class="legendline shline"></span>600 ft, the shelf's edge · not for navigation</span>`}
function shadeSay(l){if(l!==BASELAYER)return;clearTimeout(l._say);l._say=setTimeout(()=>{if(l!==BASELAYER)return;
  const bad=[...(l._bad||new Map()).keys()].filter(e=>e.isConnected).length,all=Object.keys(l._tiles||{}).length,st=l._wait?"wait":!bad?"":bad>=all?"bad":"some";if(st!==SHADE_STATE){SHADE_STATE=st;renderOvNote()}
  if(!l._wait&&bad&&!l._retry)l._retry=setTimeout(()=>{l._retry=null;if(l===BASELAYER)l.again()},20000)},250)}
// Named banks, shoals and canyons. Depths are the shallowest and the surrounding depth in NOAA's model within about 7 miles
// (checked Jan 2027); the model smooths peaks, so the real top can be shallower. s: in Flower Garden Banks sanctuary.
const SHADE_NAMES=[["Mississippi Canyon",28.44,-89.72,7],["DeSoto Canyon",29.05,-87.35,7],["Sackett Bank (Midnight Lump)",28.636,-89.558,8,208,390],["Ewing Bank",28.099,-91.034,8,178,340],["Sonnier Bank",28.341,-92.449,8,170,195,1],
 ["East Flower Garden",27.908,-93.599,8,64,360,1],["West Flower Garden",27.874,-93.816,8,89,375,1],["Bright Bank",27.892,-93.301,9,159,410,1],["Geyer Bank",27.821,-93.051,9,143,630,1],["McGrail Bank",27.964,-92.602,9,178,435,1],
 ["Bouma Bank",28.059,-92.464,9,214,305,1],["Rezak Bank",27.976,-92.376,10,214,410,1],["Parker Bank",27.944,-92.006,9,204,395,1],["Alderdice Bank",28.079,-91.994,9,238,295,1],["Jakkula Bank",27.981,-91.656,9,221,500],
 ["Diaphus Bank",28.089,-90.704,9,277,440],["Stetson Bank",28.165,-94.297,9,152,185,1],["Ship Shoal",28.926,-91.09,8,13,25],["Trinity Shoal",29.204,-92.229,8,13,24],["Tiger Shoal",29.321,-92.171,10,10,20]];
function shadeNameHTML([n,la,lo,,top,round,s]){
 const shoal=/Shoal/.test(n),h=top==null?`A deep valley cut into the shelf. Its edges push deep, cool water up, and bait and big fish gather along them: look where the depth lines bunch up.`
  :`Rises to about ${top<100?top:Math.round(top/10)*10} ft or shallower, with about ${round<100?round:Math.round(round/10)*10} ft around it. ${shoal?"A long sand ridge: waves steepen over it, and bait and fish hold along its edges.":"Current hits it and lifts bait, which draws snapper and grouper down low and tuna, wahoo and king mackerel up top."}`;
 return`<b>${esc(n)}</b><br>${h}${s?"<br>In the Flower Garden Banks sanctuary: hook and line only, no anchoring. Check NOAA's rules and limits first.":""}<br><small>${dm(la,"N","S")}, ${dm(lo,"E","W")}</small>`}
let SHADE_LAB=null;
// Where the names sit in a tile (and half their width), so the line numbers keep off them
const shadeNamed=c=>SHADE_NAMES.filter(a=>c.z>=a[3]).map(a=>{const n=2**c.z*256,r=a[1]*Math.PI/180;return{x:(a[2]+180)/360*n-c.x*256,y:(1-Math.asinh(Math.tan(r))/Math.PI)/2*n-c.y*256,w:a[0].length*3.6+18}}).filter(p=>p.x>-120&&p.x<376&&p.y>-30&&p.y<286);
function shadeLabels(on){if(!MAP)return;if(!on){if(SHADE_LAB){MAP.removeLayer(SHADE_LAB);SHADE_LAB=null}return}
 if(!SHADE_LAB){SHADE_LAB=L.layerGroup(SHADE_NAMES.map(a=>{const m=L.marker([a[1],a[2]],{keyboard:false,zIndexOffset:-1900,icon:L.divIcon({className:"mlab shnm"+(a[4]==null?" shcan":""),iconSize:[0,0],html:`<span>${esc(a[0])}</span>`})});m._mz=a[3];
   m.on("click",e=>{const id=pinNear(e.containerPoint);if(id)MK[id].fire("click");else L.popup({maxWidth:270,...(matchMedia("(max-width:899px)").matches?{autoPanPaddingTopLeft:[12,200],autoPanPaddingBottomRight:[12,20]}:{autoPanPaddingTopLeft:[440,80],autoPanPaddingBottomRight:[130,20]})}).setLatLng(m.getLatLng()).setContent(shadeNameHTML(a)).openOn(MAP)});return m})).addTo(MAP);
  if(!MAP._shlab){MAP._shlab=1;MAP.on("zoomend moveend",shadeFit)}}
 shadeFit()}
// A name gives way to a numbered pin, then to a name already placed; its dot stays
function shadeFit(){if(!SHADE_LAB)return;const z=MAP.getZoom(),kept=[];
 for(const k in MK){const m=MK[k],el=m._icon;if(!el||!MAP.hasLayer(m)||el.classList.contains("mini")||el.classList.contains("nv-dot")||el.classList.contains("p-far"))continue;const p=MAP.latLngToContainerPoint(m.getLatLng()),b=el.classList.contains("p-best")?62:20;kept.push([p.x-b,p.y-38,p.x+b,p.y+(b>20?26:4)])}
 SHADE_LAB.eachLayer(m=>{const el=m._icon;if(!el)return;const p=MAP.latLngToContainerPoint(m.getLatLng()),w=el.textContent.length*3.6+6,b=[p.x-w,p.y-2,p.x+w,p.y+24],show=z>=m._mz;
  const ok=show&&!kept.some(k=>b[0]<k[2]&&b[2]>k[0]&&b[1]<k[3]&&b[3]>k[1]);if(ok)kept.push(b);el.style.visibility=show?"":"hidden";el.classList.toggle("shdot",show&&!ok)})}
// The street map: our own map with the Census Bureau's roads, highway numbers and street names drawn over it at the
// screen's own sharpness (TIGERweb, public domain, no key). It takes a second or so, now and then much longer; our own
// main roads, towns and water names are there meanwhile, and with no signal.
// The server's own look for bigger roads' names is orange with a black edge; ours are dark with a white one.
const STREET_LOOK=encodeURIComponent(JSON.stringify([0,1,2,3,4,5,6,7,8,9].map(id=>({id,source:{type:"mapLayer",mapLayerId:id},...(id===6?{drawingInfo:{
 renderer:{type:"simple",symbol:{type:"esriSLS",style:"esriSLSSolid",color:[242,172,100,255],width:1.9}},
 labelingInfo:[{labelPlacement:"esriServerLinePlacementCenterAlong",labelExpression:"[NAME]",symbol:{type:"esriTS",color:[40,48,52,255],haloColor:[255,255,255,235],haloSize:1.5,font:{family:"Arial",size:8.5,weight:"bold"}}}]}}:{})}))));
const streetAsk=(box,w,h,k,lean)=>`https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/Transportation/MapServer/export?bbox=${box}&bboxSR=102100&imageSR=102100&size=${Math.round(w*k)},${Math.round(h*k)}&dpi=${Math.round(110*k)}&format=${lean?"png8":"png32"}&transparent=true&dynamicLayers=${STREET_LOOK}&f=image`;
// The same in squares of 512 px of map, 48 px bigger all round so a word that crosses an edge isn't cut: what's saved for offline
const streetUrl=(c,sharp)=>{const w=2*MERC/2**(c.z-1),m=w*48/512,x=-MERC+c.x*w,y=MERC-c.y*w;return streetAsk([x-m,y-w-m,x+w+m,y+m].join(),608,608,sharp?2:1,true)};
const StreetSquares=HAS_L&&L.GridLayer.extend({createTile(c,done){const el=document.createElement("div");el.style.overflow="hidden";
 el.off=pullImg(streetUrl(c,(window.devicePixelRatio||1)>1.4),im=>{if(im){im.className="sharp";el.append(im)}done(im?null:new Error("tile"),el)});return el}});
const StreetLayer=HAS_L&&MarshLayer.extend({
 getTileUrl:c=>streetUrl({x:c.x>>1,y:c.y>>1,z:c.z},(window.devicePixelRatio||1)>1.4),   // the square behind 256 px tile c
 onAdd(m){MarshLayer.prototype.onAdd.call(this,m);const sq=new StreetSquares({tileSize:512,minZoom:9,maxZoom:17,zIndex:0,className:"streettiles"}).on("tileunload",e=>e.tile.off());
  this._live=new ViewPic((a,b,w,h,d)=>streetAsk(viewBox(a,b),w,h,Math.min(d||1,2,Math.sqrt(5e6/(w*h))),/[23]g/.test((navigator.connection||{}).effectiveType||"")),   // rougher edges, a third the size
  
   {min:9,pad:.25,over:this,className:"streettiles",say:()=>{const l=this._live;if(!l)return;clearTimeout(this._sq);   // no answer: the squares saved for offline, if there are any
     if(l.pic)sq.remove();else if(!sq._map)this._sq=setTimeout(()=>{if(this._map&&!l.pic)sq.addTo(this._map)},navigator.onLine===false?300:10000)}});
  this._squares=sq;this._live.addTo(m)},
 onRemove(m){clearTimeout(this._sq);const l=this._live;this._live=null;l.remove();this._squares.remove();MarshLayer.prototype.onRemove.call(this,m)}});
const BASES={
 marsh:{mk:()=>new MarshLayer({minZoom:4,maxZoom:16,className:"marshtiles",attribution:"Land: NOAA, USGS, Copernicus. Roads: US Census"}),max:16,
   note:"OceanCast's own map of the marsh. The shorelines, ponds and cuts come from NOAA's water map, made from 2021 aerial photos, with the bigger pieces of land built since then added from fall 2026 satellite pictures. Marsh washes out and ponds open up, so it can differ from what you find. Not for navigation. Contains modified Copernicus Sentinel data 2026."},
 street:{mk:()=>new StreetLayer({minZoom:4,maxZoom:17,className:"marshtiles",attribution:"Roads: US Census. Land: NOAA, USGS, Copernicus"}),max:17,save:16,
   note:"Roads, highway numbers and street names from the US Census, over OceanCast's own map. Zoom in for street names (they need a signal and can take a few seconds). To see ramps, turn on Boat launches under More layers. Not for navigation."},
 chart:{mk:()=>new NoaaChart("",{minZoom:2,maxZoom:16,maxNativeZoom:16,className:"basetiles charttiles",attribution:"NOAA Office of Coast Survey"}),max:16,
   note:"NOAA's nautical chart. Numbers in the water are depths in feet at low tide. Zoom in close for the lights' and markers' details. Many marsh and bay depths are decades old, so go slow. Not for navigation.",
   key:`<span class="chart-key"><span><i style="background:#aecde1"></i><i style="background:#d2dbee"></i><i style="background:#dceaf8"></i><i style="background:#fdfdfd"></i>Shallow to deep</span><span><i style="background:#d5dac9"></i>Marsh or flats, can be dry at low tide</span><span><i style="background:#f4e8c1"></i>Land</span></span>`},
 shade:{mk:()=>new ShadeLayer({minZoom:4,maxZoom:14,className:"shadetiles",attribution:"Depths: NOAA NCEI. Land: NOAA, USGS, Copernicus"}),max:14,
   note:"Sea floor depths from NOAA NCEI, colored by OceanCast: pale is shallow, navy is deep, and lines mark the depth in feet. Lines close together mean a steep drop. Tap a named bank to read about it, or anywhere else for its depth. Offshore the model has one depth about every quarter mile, so small rocks and wrecks don't show. Gray-blue inshore water has no depth here: turn on Water depth for the bays. Not for navigation."},
 sat:{mk:()=>new SatLayer({maxZoom:18,maxNativeZoom:SAT_ZMAX,className:"basetiles sattiles",attribution:"Aerial photo: USGS/USDA, about 2017–2021"}),max:18,save:SAT_ZMAX,
   fail:()=>MAP.getZoom()>=13?"No aerial photo loaded here. They stop a few miles offshore; closer in, the photo server may be down.":"",
   note:"Aerial photos from USGS and USDA, not live. Zoom in close and a newer, sharper photo loads (up to 20 seconds, needs a signal); the corner of the map says when it was taken. Storms and erosion move marsh edges. No photos far offshore. Not for navigation."}
};
let BASELAYER=null,DEPTHPIN=null;
function setBase(k){
 if(!MAP)return;const B=BASES[k]||BASES.street;
 if(BASELAYER)MAP.removeLayer(BASELAYER);
 {const ct=MAP.getContainer();for(const x of Object.keys(BASES))ct.classList.toggle("base-"+x,x===k||(!BASES[k]&&x==="street"))}
 BASELAYER=B.mk();let errs=0,loads=0;
 // Warn only if nothing loads: some layers (satellite photos far offshore) have no tile for parts of the map
 BASELAYER.on("tileload",()=>{loads++});
 BASELAYER.on("tileerror",()=>{if(++errs===6&&!loads&&!B.key)$("basenote").textContent=(B.fail&&B.fail())||"This map layer isn't loading right now. Try another one."});
 BASELAYER.addTo(MAP);BASELAYER.bringToBack();marshLabels(k!=="chart");shadeLabels(k==="shade");SHADE_STATE="";renderOvNote();MAP.setMaxZoom(B.max);
 if(SATLAYER&&SstLayer&&SATLAYER instanceof SstLayer)SATLAYER.redraw();   // sea temperature colours only the water on the marsh map
 $("basenote").textContent=B.note;if(B.key)$("basenote").insertAdjacentHTML("beforeend",B.key);
 if(OVLAYER.depth&&OVLAYER.depth.regs){OVLAYER.depth.layer.eachLayer(l=>l.redraw&&l.redraw());depthNoteUp()}   // how solid the depth is, and its numbers, depend on the map under it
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
// ---- Water depth from survey tiles in the LA-Fishing-depth repository (README, "Depth at low tide"). Each pixel: R*256+G is
// tenths of a foot below MLLW (low tide), B the region's source, A 255 where there's a depth.
const DEPTH_DIR="/LA-Fishing-depth/",DEPTH_TILES=new Map(),DEPTH_REG={},DEPTH_ERR=new Set();let DEPTH_IDX=null;   // DEPTH_ERR: what failed to load since the last try
const depthPath=id=>DEPTH_DIR+(id?id+"/":"");
// no signal: the copy "Save this area for offline" put in the tile cache
const depthJSON=u=>fetch(u).then(r=>{if(!r.ok)throw 0;return r.json()}).catch(()=>caches.open(TILE_CACHE).then(c=>c.match(u)).then(r=>r?r.json():null)).catch(()=>null);
// a failed fetch isn't kept, so the next draw or tap tries again
function depthRegion(id){if(!(id in DEPTH_REG))DEPTH_REG[id]=depthJSON(depthPath(id)+"sources.json").then(m=>{
  if(m){DEPTH_ERR.delete(id);m.have={};for(const[z,l]of Object.entries(m.tiles||{}))m.have[z]=new Set(l.map(([x,y])=>x+"/"+y))}else{DEPTH_ERR.add(id);delete DEPTH_REG[id]}return m})
  .catch(()=>{delete DEPTH_REG[id];return null});return DEPTH_REG[id]}
function depthIndex(){if(!DEPTH_IDX)DEPTH_IDX=depthJSON(DEPTH_DIR+"index.json")
  .then(i=>{const r=i&&i.regions&&i.regions.length?i.regions:null;if(!r)DEPTH_IDX=null;return r},()=>{DEPTH_IDX=null;return null});return DEPTH_IDX}
function depthTile(id,z,x,y,quiet){const k=depthPath(id)+z+"/"+x+"/"+y;let p=DEPTH_TILES.get(k);
 if(!p){p=new Promise(res=>{const im=new Image();im.onload=()=>{const c=document.createElement("canvas");c.width=c.height=256;
   const g=c.getContext("2d",{willReadFrequently:true});g.drawImage(im,0,0);DEPTH_ERR.delete(k);res(g.getImageData(0,0,256,256).data)};
   im.onerror=()=>{if(!quiet)DEPTH_ERR.add(k);DEPTH_TILES.delete(k);res(null)};im.src=k+".png"});
  DEPTH_TILES.set(k,p);if(DEPTH_TILES.size>120)DEPTH_TILES.delete(DEPTH_TILES.keys().next().value)}   // about 30 MB at most
 return p}
// One zoom further out than the tiles go (a whole bay on a phone): the four tiles under a map tile, every other pixel
async function depthTile4(m,id,z,x,y){const out=new Uint8ClampedArray(262144),o4=new Uint32Array(out.buffer);let any=false;
 await Promise.all([0,1,2,3].map(async i=>{const a=i&1,b=i>>1,X=2*x+a,Y=2*y+b;if(!m.have[z+1]||!m.have[z+1].has(X+"/"+Y))return;
  const d=await depthTile(id,z+1,X,Y);if(!d)return;any=true;const d4=new Uint32Array(d.buffer);
  for(let j=0;j<128;j++)for(let k=0;k<128;k++)o4[(j+b*128)*256+k+a*128]=d4[j*512+k*2]}));
 return any?out:null}
// Depth colours, pale to navy and on towards indigo, so the deep steps stay apart: [upper limit in ft, colour]
const DEPTH_STOPS=[[1,"#dcf3fc"],[2,"#bfe6f8"],[3,"#9fd6f2"],[4,"#7cc4ea"],[6,"#58afe0"],[8,"#3a98d4"],[10,"#2581c6"],[15,"#1b6bb5"],[20,"#1957a0"],
 [30,"#1a4891"],[40,"#1b3a80"],[60,"#1d2e70"],[100,"#1e2463"],[1e9,"#141a4a"]];
const DEPTH_RGB=DEPTH_STOPS.flatMap(([,h])=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)));
const depthIx=ft=>{let i=0;while(ft>DEPTH_STOPS[i][0])i++;return i};
const DEPTH_LUT=(()=>{const a=new Uint8Array(20001);for(let i=0;i<a.length;i++)a[i]=depthIx(i/10);return a})();   // tenths of a ft -> colour
// The legend labels every stop but 15, 30, 60 and 100: no room
const DEPTH_LABEL=new Set([1,2,3,4,6,8,10,20,40]);
// One tile's depths from every region in it. t: tenths of a ft with the tide, raw: at low tide, f: 1 survey, 2 estimated
const DEPTH_FLD=new Map();
function depthField(regs,z,x,y,tide,quiet){const k=z+"/"+x+"/"+y;let p=DEPTH_FLD.get(k);
 if(!p){p=depthMerge(regs,z,x,y,tide,quiet).catch(()=>null);DEPTH_FLD.set(k,p);if(DEPTH_FLD.size>48)DEPTH_FLD.delete(DEPTH_FLD.keys().next().value)}return p}
// tide: null at average low tide, else depthTideNow
async function depthMerge(regs,z,x,y,tide,quiet){const K=2**z,lon=v=>v/K*360-180,lat=v=>Math.atan(Math.sinh(Math.PI*(1-2*v/K)))*180/Math.PI,
  w=lon(x),e=lon(x+1),n=lat(y),s=lat(y+1);let F=null,gr=null,rv=null;
 await Promise.all(regs.filter(({box:b})=>b[0]<e&&b[2]>w&&b[1]<n&&b[3]>s).map(async r=>{const m=await depthRegion(r.id);if(!m||z>m.zmax||z<m.zmin-1)return;
  if(z>=m.zmin&&(!m.have[z]||!m.have[z].has(x+"/"+y)))return;
  const px=await(z<m.zmin?depthTile4(m,r.id,z,x,y):depthTile(r.id,z,x,y,quiet));if(!px){if(z>=m.zmin)DEPTH_FLD.delete(z+"/"+x+"/"+y);return}
  if(!F){F={t:new Float32Array(65536),raw:new Uint16Array(65536),f:new Uint8Array(65536)};if(tide){gr=depthTideGrid(x,y,z,tide);rv=riverMask(x,y,z)}}   // right now: the river stays at its low-water depth
  const est=m.sources.map(s=>(s||{}).k==="survey"?1:2),lk=m.sources.map(s=>!!(s&&s.ref==="atch")),ra=tide?atchRise(m.sources.find(s=>s&&s.ref==="atch")):null,rise=ra?ra.add*10:0;
  for(let q=0,o=0;q<65536;q++,o+=4){if(!px[o+3])continue;const raw=px[o]*256+px[o+1];let t=raw;
   if(lk[px[o+2]])t+=rise;                                     // Atchafalaya lakes: the river's rise, never the tide
   else if(gr&&!(rv&&rv[o+3]>127)){const gx=((q&255)+.5)/32,gy=((q>>8)+.5)/32,c=gx|0,r=gy|0,fx=gx-c,fy=gy-r,a=(r*9+c)*2+(raw>TIDE_DEEP_FT*10?1:0);
    t+=10*((gr[a]*(1-fx)+gr[a+2]*fx)*(1-fy)+(gr[a+18]*(1-fx)+gr[a+20]*fx)*fy)}
   F.t[q]=t;F.raw[q]=raw;F.f[q]=est[px[o+2]]||2}}));
 return F}
// Coarse surveys are squares about 300 ft across: which pixels are in one, and how many of those (n) are at a step
function depthFlat(F,z){if(F.p)return F;const r=F.raw,f=F.f,p=new Uint8Array(65536),d=z>12?2:1;let n=0;
 for(let j=0,q=0;j<256;j++)for(let i=0;i<256;i++,q++){if(f[q]!==1)continue;const v=r[q];
  if(!((i>=d&&r[q-1]===v&&r[q-d]===v)||(i<256-d&&r[q+1]===v&&r[q+d]===v))||!((j>=d&&r[q-256]===v&&r[q-256*d]===v)||(j<256-d&&r[q+256]===v&&r[q+256*d]===v)))continue;
  p[q]=1;if((i>1&&p[q-2]&&Math.abs(v-r[q-2])>1)||(j>1&&p[q-512]&&Math.abs(v-r[q-512])>1))n++}
 F.p=p;if((F.n=n)>=40){const a=p.slice();for(let q=257;q<65279;q++)if(f[q]===1&&(a[q-1]||a[q+1]||a[q-256]||a[q+256]||a[q-257]||a[q+257]||a[q-255]||a[q+255]))p[q]=1}
 return F}
// The squares joined by an even slope (a mean over one square's width) in F.s; other pixels stay as surveyed
async function depthSoft(regs,z,x,y,tide,quiet){const F=await depthField(regs,z,x,y,tide,quiet);if(!F||F.s||z<12)return F;if(depthFlat(F,z).n<40){F.s=F.t;return F}
 const r=[1,3,6][z-12]||6,W=256+2*r,near=await Promise.all([0,1,2,3,4,5,6,7,8].map(i=>i===4?F:depthField(regs,z,x+i%3-1,y+(i/3|0)-1,tide,true))),V=W+1,sum=new Float64Array(V*V),cnt=new Uint32Array(V*V);
 for(let j=0;j<W;j++){let a=0,c=0;for(let i=0;i<W;i++){const u=i-r,v=j-r,G=near[((v>>8)+1)*3+(u>>8)+1];if(G){const q=(v&255)*256+(u&255);if(depthFlat(G,z).p[q]){a+=G.t[q];c++}}
   const o=(j+1)*V+i+1;sum[o]=sum[o-V]+a;cnt[o]=cnt[o-V]+c}}
 const out=F.t.slice(),w=2*r+1;for(let j=0,q=0;j<256;j++)for(let i=0;i<256;i++,q++)if(F.p[q]){const a=j*V+i,b=a+w,c=a+w*V,d=c+w;out[q]=(sum[d]-sum[b]-sum[c]+sum[a])/(cnt[d]-cnt[b]-cnt[c]+cnt[a])}
 F.s=out;return F}
// "Shallow" in the key: water under this many feet is orange (0 = off)
const DEPTH_MIN_KEY="la-fish-shallow",DEPTH_MINS=[1,2,3,4,6],DEPTH_MARK=[244,108,62];
function depthMin(){try{const v=+localStorage.getItem(DEPTH_MIN_KEY);return DEPTH_MINS.includes(v)?v:0}catch(e){return 0}}
// One tile at a time, so the map keeps moving under a finger
let DEPTH_Q=Promise.resolve(),DEPTH_FQ=Promise.resolve();const depthTurn=()=>DEPTH_Q=DEPTH_Q.then(()=>new Promise(r=>setTimeout(r)));
// Each tile is drawn quickly, then again when none is waiting: sharper, matched to its neighbours, coarse squares joined (soft)
async function depthIdle(){for(let q;q!==DEPTH_Q;)await(q=DEPTH_Q);await new Promise(r=>setTimeout(r,30))}
// Draws a map tile. Depths are blended between pixels, not colours, so edges stay crisp at any zoom. From zoom 12 surveyed
// water gets a line at each colour step and light from the north-west; estimates are striped. See README.
const depthMpp=(y,z)=>156543/2**z/Math.cosh(Math.PI*(1-2*y/2**z));   // metres a pixel
async function drawDepth(cv,{x,y,z},regs,tide=null,min=0,S=1,soft=false){
 const top=Math.max(...regs.map(r=>r.zmax||14)),zz=Math.min(z,top),k=2**(z-zz),n=256/k,tx=Math.floor(x/k),ty=Math.floor(y/k),x0=(x-tx*k)*n,y0=(y-ty*k)*n;
 const nb={},ask=[];for(let b=-1;b<2;b++)for(let a=-1;a<2;a++)if((!a&&!b)||(soft&&k>1&&!(a&&b)&&(!a||(a<0?!x0:x0+n===256))&&(!b||(b<0?!y0:y0+n===256))))ask.push((soft?depthSoft:depthField)(regs,zz,tx+a,ty+b,tide,!!(a||b)).then(F=>{nb[a+","+b]=F}));
 await Promise.all(ask);if(!soft)cv._nums=[];if(!nb["0,0"])return;if(!soft)await depthTurn();if(cv._gone)return;
 cv._more=k>1||(z>=12&&depthFlat(nb["0,0"],zz).n>=40);
 const on=b=>typeof MAP!=="undefined"&&MAP&&MAP.getContainer().classList.contains("base-"+b),al=on("sat")||on("marsh")?255:on("chart")?170:215,
  N=256*S,s=k*S,W=n+2,D=new Float32Array(W*W),A=new Uint8Array(W*W),num=z>=DEPTH_NUM_Z&&!on("chart")?new Float32Array(65536).fill(NaN):null;
 for(let j=0;j<W;j++)for(let i=0;i<W;i++){let u=x0+i-1,v=y0+j-1;const a=u<0?-1:u>255?1:0,b=v<0?-1:v>255?1:0,F=(k>1&&nb[a+","+b])||nb["0,0"];
  if(F===nb["0,0"]){u=Math.max(0,Math.min(255,u));v=Math.max(0,Math.min(255,v))}else{u-=a*256;v-=b*256}
  const q=v*256+u;const g=(F.s||F.t)[q];D[j*W+i]=min&&F.t[q]<min*10?Math.min(g,F.t[q]):g;A[j*W+i]=F.f[q]}
 if(num){const F=nb["0,0"];for(let j=0;j<256;j++)for(let i=0;i<256;i++){const q=(y0+(j/k|0))*256+x0+(i/k|0);if(F.f[q]===1)num[j*256+i]=(F.raw[q]>=300?F.raw[q]:(F.s||F.t)[q])/10}   // 30 ft and up: no tide, as a tap says
  cv._nums=depthNumbers(num)}
 const all=!A.includes(0);
 const T=new Float32Array(N*N),C=new Uint8Array(N*N),ci=new Uint16Array(N),cf=new Float32Array(N),ni=new Uint16Array(N);
 for(let i=0;i<N;i++){const u=(i+.5)/s+.5;ci[i]=u|0;cf[i]=u-ci[i];ni[i]=1+(i/s|0)}
 for(let j=0;j<N;j++){const r=ci[j]*W,fy=cf[j];for(let i=0;i<N;i++){const a=r+ci[i],fx=cf[i],b=a+W;
  if(all){const h=D[a]+(D[a+1]-D[a])*fx;T[j*N+i]=h+(D[b]+(D[b+1]-D[b])*fx-h)*fy;C[j*N+i]=255;continue}
  const p=A[a]?(1-fx)*(1-fy):0,q=A[a+1]?fx*(1-fy):0,c=A[b]?(1-fx)*fy:0,d=A[b+1]?fx*fy:0,w=p+q+c+d;if(!w)continue;
  T[j*N+i]=(D[a]*p+D[a+1]*q+D[b]*c+D[b+1]*d)/w;C[j*N+i]=w>.999?255:Math.max(0,Math.min(1,(w-.5)*s+.5))*255}}
 const c2=cv.getContext("2d"),out=c2.createImageData(N,N),o=out.data,fine=z>=12,LIM=DEPTH_STOPS.map(a=>a[0]*10+.5),hp=(z<12?12:9)*S,hw=(z<12?1:1.5)*S,
  rl=depthMpp(y+.5,z);
 for(let j=0;j<N;j++){const rw=ni[j]*W;for(let i=0,p=j*N;i<N;i++,p++){const cov=C[p];if(!cov)continue;const t=T[p],ix=DEPTH_LUT[t<0?0:t>20000?20000:t+.5|0],c=ix*3;
  let r=DEPTH_RGB[c],g=DEPTH_RGB[c+1],b=DEPTH_RGB[c+2],f=1;if(min&&t<min*10){r=r*.2+DEPTH_MARK[0]*.8;g=g*.2+DEPTH_MARK[1]*.8;b=b*.2+DEPTH_MARK[2]*.8}
  if(A[rw+ni[i]]===2){if((x*N+i+y*N+j)%hp<hw)f=.68}           // estimated: diagonal stripes, lined up across tiles
  else if(fine){const a=i&&C[p-1]?1:0,d=i<N-1&&C[p+1]?1:0,u=j&&C[p-N]?N:0,v=j<N-1&&C[p+N]?N:0,gx=a+d?(T[p+d]-T[p-a])/(a+d):0,gy=u+v?(T[p+v]-T[p-u])*N/(u+v):0;
   if(gx||gy){const l=(gx+gy)*S/rl,lo=ix?LIM[ix-1]:-1e9,hi=LIM[ix],m=t-lo<hi-t?t-lo:hi-t,h=S*.5+.5,G=gx*gx+gy*gy;f=1-.17*l/(1.2+(l<0?-l:l));
    if(m*m<h*h*G){let e=h-m/Math.sqrt(G);if(e>1)e=1;if(ix>7){e*=.3;r+=(255-r)*e;g+=(255-g)*e;b+=(255-b)*e}else f*=1-e*.38}}}
  const q=p*4;o[q]=r*f;o[q+1]=g*f;o[q+2]=b*f;o[q+3]=al*cov/255}}
 cv.width=cv.height=N;c2.putImageData(out,0,0)}
// A tile's numbers, never on an estimate or over the shore: one about every 64 px, and boxed, the deepest spot of each
// quarter with clearly shallower water on both sides (a hole or channel, not a slope). [x, y, text, colour step, boxed]
const DEPTH_NUM_Z=13,depthTxt=f=>f<1?"<1":String(Math.round(f));
function depthNumbers(v){const out=[],ok=(i,j,d)=>v[j*256+i+d]>=0&&v[j*256+i-d]>=0&&v[(j+d)*256+i]>=0&&v[(j-d)*256+i]>=0;
 const wet=(i,j)=>i<0||j<0||i>255||j>255?1e9:v[j*256+i]>=0?v[j*256+i]:-1;   // off the tile: can't tell, so no claim
 for(let r=0;r<2;r++)for(let c=0;c<2;c++){let m=4.9,at=-1;
  for(let j=r*128+14;j<r*128+114;j+=2)for(let i=c*128+14;i<c*128+114;i+=2){const f=v[j*256+i];if(!(f>m)||Math.min(wet(i+3,j),wet(i-3,j),wet(i,j+3),wet(i,j-3))<f*.7)continue;   // not one odd reading
   let deep=true,side=false;for(let a=0;a<8&&deep;a++){const x=Math.cos(a*Math.PI/8),y=Math.sin(a*Math.PI/8),p=q=>wet(Math.round(i+q*x),Math.round(j+q*y)),l=Math.max(f-3,f*.75);
    if(Math.max(p(10),p(-10))>f*1.03||Math.max(...[26,-26].map(p).filter(n=>n<1e9))>f*1.1)deep=false;if((p(26)<l||p(13)<l)&&(p(-26)<l||p(-13)<l))side=true}
   if(deep&&side){m=f;at=j*256+i}}
  if(at>=0)out.push([at&255,at>>8,depthTxt(m),depthIx(m),1])}
 for(let r=0;r<4;r++)for(let c=0;c<4;c++){const i=c*64+(r&1?42:22),j=r*64+32,f=v[j*256+i];
  if(f>=0&&ok(i,j,6)&&v[j*256+i-12]>=0&&v[j*256+i+12]>=0)out.push([i,j,depthTxt(f),depthIx(f),0])}
 return out}
// The tide added across a map tile: [near, deep] at each of 9 x 9 points (every 32 px, the tile's edges included, so
// neighbouring tiles meet exactly), for drawDepth to blend between
function depthTideGrid(x,y,z,tide){const K=2**z*256,a=new Float32Array(162);
 for(let r=0;r<9;r++){const py=y*256+r*32,lat=Math.atan(Math.sinh(Math.PI*(1-2*py/K)))*180/Math.PI;
  for(let c=0;c<9;c++){const b=depthTideBlend(lat,(x*256+c*32)/K*360-180,tide),q=(r*9+c)*2;a[q]=b[0];a[q+1]=b[1]}}
 return a}
// Which pixels of a map tile are on the Mississippi (alpha > 127), drawn from river.json; null when none are
function riverMask(x,y,z){const rings=RIVER_RINGS;if(!rings)return null;const K=2**z*256,X=lo=>(lo+180)/360*K-x*256,
  Y=la=>{const r=la*Math.PI/180;return(1-Math.log(Math.tan(r)+1/Math.cos(r))/Math.PI)/2*K-y*256};
 if(X(RIVER_BOX[2])<0||X(RIVER_BOX[0])>256||Y(RIVER_BOX[1])<0||Y(RIVER_BOX[3])>256)return null;
 const c=document.createElement("canvas");c.width=c.height=256;const g=c.getContext("2d",{willReadFrequently:true});g.beginPath();
 for(const r of rings)r.forEach(([la,lo],i)=>i?g.lineTo(X(lo),Y(la)):g.moveTo(X(lo),Y(la)));
 g.fill("evenodd");const d=g.getImageData(0,0,256,256).data;for(let i=3;i<d.length;i+=4)if(d[i]>127)return d;return null}
let DepthLayer=null;                 // made on first use: Leaflet may not be loaded yet (or at all, in the tests)
const depthLayerClass=()=>DepthLayer||(DepthLayer=L.GridLayer.extend({
 // done() on the next frame: one at a time they'd hold up Leaflet's fade-in
 createTile(c,done){const t=document.createElement("canvas");t.width=t.height=0;this._put(t,c).then(()=>requestAnimationFrame(()=>done(null,t)));return t},
 _put(t,c){const a=[t,c,this.options.regs,DEPTH_TIDE,depthMin()],n=t._n=(t._n||0)+1;
  return drawDepth(...a).catch(()=>{}).then(()=>{if(DEPTH_ERR.size>0!==DEPTH_BAD)depthNoteUp();this.nums();
   const S=(window.devicePixelRatio||1)>1.4?2:1;if((S>1||t._more)&&t.width)DEPTH_FQ=DEPTH_FQ.then(depthIdle).then(()=>!t._gone&&t._n===n&&this._map?drawDepth(...a,S,true).then(()=>this.nums()):0).catch(()=>{})})},
 again(){DEPTH_FLD.clear();for(const k in this._tiles){const t=this._tiles[k];if(t.current)this._put(t.el,t.coords);else this._removeTile(k)}},
 onAdd(m){const p=m.getPane("depthnums")||m.createPane("depthnums");p.style.zIndex=540;p.style.pointerEvents="none";this._nc=L.DomUtil.create("canvas","leaflet-zoom-hide",p);
  this.on("tileunload",e=>{e.tile._gone=true});L.GridLayer.prototype.onAdd.call(this,m);m.on("moveend zoomend resize",this.nums,this)},
 onRemove(m){clearTimeout(this._nt);this._nt=0;this._nc.remove();this._nc=null;m.off("moveend zoomend resize",this.nums,this);L.GridLayer.prototype.onRemove.call(this,m)},
 nums(){if(!this._nt)this._nt=setTimeout(()=>{this._nt=0;if(this._nc)this._nums()},80)},
 // The numbers, on one canvas: names and pins have right of way, then boxed ones
 _nums(){const m=this._map,z=m.getZoom(),c=this._nc,S=m.getSize(),G=c.getContext("2d"),d=Math.min(3,window.devicePixelRatio||1),px=Math.round(S.x*.15),py=Math.round(S.y*.15),W=S.x+2*px,H=S.y+2*py;
  c.style.display=z<DEPTH_NUM_Z?"none":"";if(z<DEPTH_NUM_Z||z%1)return;
  c.width=W*d;c.height=H*d;c.style.width=W+"px";c.style.height=H+"px";L.DomUtil.setPosition(c,m.containerPointToLayerPoint([-px,-py]));
  const B=[],R=m.getContainer().getBoundingClientRect(),o=m.getPixelBounds().min,hit=(x,y,w,h)=>B.some(b=>Math.abs(b[0]-x)<b[2]+w&&Math.abs(b[1]-y)<b[3]+h),boat=document.documentElement.classList.contains("boat")?2:0;
  for(const e of m.getContainer().querySelectorAll(".mlab span,.slabs span,.leaflet-marker-icon:not(.depthpin)")){const r=(e.offsetWidth?e:e.firstElementChild||e).getBoundingClientRect();if(!r.width)continue;
   const x=r.x+r.width/2-R.x+px,y=r.y+r.height/2-R.y+py,a=/rotate\(([-\d.]+)/.exec((e.parentNode.style||{}).transform||"");if(!a){B.push([x,y,r.width/2+1,r.height/2+1]);continue}
   const w=e.offsetWidth,n=Math.ceil(w/14),t=a[1]*Math.PI/180;for(let i=0;i<n;i++){const u=(i+.5)/n*w-w/2;B.push([x+u*Math.cos(t),y+u*Math.sin(t),9,9])}}   // a name written along the water
  for(const g of[...(RIGS_ON?RIGS_ON.marks.map(m=>[m.r[0],m.r[1]]):[]),...(REEFS?REEFS.marks.map(q=>[q.la,q.lo]):[])]){const p=m.latLngToContainerPoint(g);B.push([p.x+px,p.y+py,8,8])}
  const L2=[];for(const k in this._tiles){const t=this._tiles[k];if(t.current&&t.coords.z===z)for(const q of t.el._nums||[])L2.push([t.coords.x*256+q[0]-o.x+px,t.coords.y*256+q[1]-o.y+py,q])}
  L2.sort((a,b)=>b[2][4]-a[2][4]||(a[2][4]?b[2][2]-a[2][2]:0));
  G.scale(d,d);G.textAlign="center";G.textBaseline="middle";G.lineJoin="round";G.lineWidth=3;const ff=getComputedStyle(document.body).fontFamily;
  for(const[x,y,[,,t,ix,deep]]of L2){const w=t.length*4+(deep?6:3),h=deep?10:8;if(hit(x,y,w,h))continue;B.push([x,y,w+(deep?16:2),h+(deep?8:2)]);
   G.font=`${deep?700:600} ${12+boat}px ${ff}`;
   if(deep){G.fillStyle="#0a1f3d";G.strokeStyle="rgba(255,255,255,.85)";G.lineWidth=1.25;G.beginPath();G.roundRect?G.roundRect(x-w,y-9-boat/2,w*2,18+boat,5):G.rect(x-w,y-9,w*2,18);G.fill();G.stroke();G.lineWidth=3;G.fillStyle="#fff"}
   else{G.strokeStyle=DEPTH_STOPS[ix][1];G.fillStyle=ix>5?"#fff":"#04203c";G.strokeText(t,x,y)}
   G.fillText(t,x,y+.5)}}}));
// "Right now" (the default) or "At low tide", kept on the device
const DEPTH_MODE_KEY="la-fish-depthmode";
let DEPTH_TIDE=null,DEPTH_HOOK=null,DEPTH_BAD=false;
function depthMode(){try{const v=localStorage.getItem(DEPTH_MODE_KEY);if(v==="now"||v==="low")return v}catch(e){}return null}
// The tide to add at each station right now, worked out once per redraw: {at, live: [{lat, lon, v}], sig}
function depthTideNow(data,now=Date.now()){
 if(!data||!Array.isArray(data.tidestations))return null;
 const live=[];
 for(const s of data.tidestations){if(!s||!isFinite(s.lat)||!isFinite(s.lon))continue;
  const n=stationNow(s,data,now);if(n)live.push({id:s.id,lat:+s.lat,lon:+s.lon,v:Math.round(n.total*10)/10})}
 return{at:now,live,sig:live.map(x=>x.id+":"+x.v).join(",")}}
// The tide the shading adds at a point, [within 12 miles, within 40 (for water deeper than 15 ft)]: stations in reach
// blended by distance, fading out over the last 3 miles (5 for 40). A tap uses the nearest station alone.
const TIDE_FADE_MI=[3,5];
function depthTideBlend(lat,lon,tide){const out=[0,0],lims=[TIDE_NEAR_MI,TIDE_DEEP_MI];
 const ds=tide.live.map(s=>milesJS(lat,lon,s.lat,s.lon));
 for(let k=0;k<2;k++){let num=0,den=0,F=0;
  for(let i=0;i<ds.length;i++){const mi=ds[i];if(mi>=lims[k])continue;
   const f=Math.min(1,(lims[k]-mi)/TIDE_FADE_MI[k]),w=f/Math.max(mi,0.5)**2;num+=w*tide.live[i].v;den+=w;if(f>F)F=f}
  out[k]=den?num/den*F:0}
 return out}
function depthViewAt(lat,lon,pref,data,now=Date.now()){
 const want=pref||"now",off=!data||!Array.isArray(data.tidestations),mode=want==="now"&&!off?"now":"low";
 return{want,mode,tn:mode==="now"?tideNowAt(lat,lon,data,now):null,off}}
// Where the depth tiles end, for the legend: "past about 28.75° N and 88.45° W"
const depthExtent=regs=>{const s=Math.min(...regs.map(r=>(r.box||[])[1])),e=Math.max(...regs.map(r=>(r.box||[])[2]));
 return isFinite(s)&&isFinite(e)?`past about ${s.toFixed(2)}° N and ${Math.abs(e).toFixed(2)}° W`:"far offshore"};
// bad: some tiles failed to load; chart: on the nautical chart, which has its own numbers
function depthNote(regs,v,zoom=null,bad=false,chart=false){
 const zmin=Math.min(...regs.map(r=>r.zmin||10))-1;
 if(zoom!=null&&zoom<zmin)return`Water depth: zoom in to see it, Louisiana coast only <button type="button" class="dzoom" data-dzoom>Zoom in</button>`;
 const min=depthMin(),sw=DEPTH_STOPS.map(([n,h])=>`<span class="dsc"><span class="dsw" style="background:${n<=min?"#f2784c":h}"></span><i>${n<1e9?DEPTH_LABEL.has(n)?n:"":"100+"}</i></span>`).join("");
 const seg=v.off?"":`<span class="dmode" role="group" aria-label="Shade the depth">${[["now",'<span class="dlong">Right </span>now'],["low",'<span class="dlong">At </span>low tide']]
  .map(([k,t])=>`<button type="button" data-dmode="${k}" aria-pressed="${v.mode===k}"><span class="dcap">${t}</span></button>`).join("")}</span>`;
 const mark=`<select class="dmin${min?" on":""}" data-dmin aria-label="Mark shallow water in orange"><option value="0">Shallow</option>${DEPTH_MINS.map(n=>`<option value="${n}"${n===min?" selected":""}>Under ${n} ft</option>`).join("")}</select>`;
 const tn=v.tn,how=v.mode!=="now"?"At average low tide":tn?`Tide ${ft1(tn.total)} ${pm(tn.range)} at ${esc(tn.name)}<span class="dlong">, ${clock(tn.at)}</span>`:"No tide station near: shown at low tide";
 return`<span class="dtop">${seg}${mark}</span><span class="dsws" role="img" aria-label="Depth ${v.mode==="now"?"right now":"at average low tide"}: under 1 foot is pale, over 100 feet is dark indigo"><i class="dft">ft</i>${sw}</span><span class="dln">${how}.</span> ${
  bad?`<b class="dln">Some depths didn't load. Check your signal, then move the map to try again.</b>`:""}<span class="dln"><span class="dhat" aria-hidden="true"></span>Estimated. Not for navigation.</span><button type="button" class="dwhy" data-dwhy aria-expanded="${DEPTH_WHY}">${DEPTH_WHY?"Less":"More about these depths"}</button>${DEPTH_WHY?`<span class="dln dsay">${depthSay(regs,v,zoom,chart)}</span>`:""}`}
let DEPTH_WHY=false;
const depthSay=(regs,v,zoom,chart)=>[v.mode==="now"&&v.tn?"Each area uses its nearest tide station.":"",chart?"Colors look paler over the chart.":zoom>=DEPTH_NUM_Z?"Numbers are surveyed depths in feet; a number in a dark box is the deepest spot around it, a hole or channel.":"Zoom in for numbers.",
  zoom>=12?"Lines close together are a drop-off.":"",depthMin()?"":"“Shallow” paints water under the depth you pick orange.",zoom>=12?"Coarse surveys (squares about 300 ft wide) are joined by an even slope.":"",`No color = not known: ${depthExtent(regs)}, Lake Verret, White Lake and most inland lakes.`].filter(Boolean).join(" ");
const depthOnChart=()=>MAP.getContainer().classList.contains("base-chart");
function depthNoteUp(v){const o=OVLAYER.depth;if(!o||!o.regs||!MAP)return;const c=MAP.getCenter();DEPTH_BAD=DEPTH_ERR.size>0;
 const note=depthNote(o.regs,v||depthViewAt(c.lat,c.lng,depthMode(),DATA),MAP.getZoom(),DEPTH_BAD,depthOnChart());
 if(note!==o.note){o.note=note;renderOvNote()}}
// After a move, a 15-minute tick or a new choice; redraws only when the choice or a tide (to 0.1 ft) changed
function depthRefresh(){
 const o=OVLAYER.depth;if(!o||!o.regs||!MAP)return;
 const c=MAP.getCenter(),now=Date.now(),v=depthViewAt(c.lat,c.lng,depthMode(),DATA,now),retry=DEPTH_ERR.size>0;depthNoteUp(v);
 const t=v.mode==="now"?depthTideNow(DATA,now):null;
 const redraw=()=>o.layer.again();
 if((t&&t.sig)!==(DEPTH_TIDE&&DEPTH_TIDE.sig)){DEPTH_TIDE=t;DEPTH_ERR.clear();redraw()}
 else{DEPTH_TIDE=t;if(retry){DEPTH_ERR.clear();redraw()}}   // what failed is tried again
 if(t&&!RIVER_RINGS)riverRings().then(j=>{if(j&&OVLAYER.depth===o&&DEPTH_TIDE)redraw()})}   // the river outline failed before: try again
function depthUnhook(){MAP.getContainer().classList.remove("depth-on");if(!DEPTH_HOOK)return;MAP.off("moveend",depthRefresh);clearInterval(DEPTH_HOOK);DEPTH_HOOK=null}
let DEPTH_CLICKS=false;
async function depthOverlay(){
 const regs=await depthIndex();if(!regs)return{layer:null,note:"couldn't load. Check your signal, then turn it off and on again."};
 DEPTH_ERR.clear();MAP.getContainer().classList.add("depth-on");                    // the lake and bay names turn white over the colours
 const c=MAP.getCenter(),v=depthViewAt(c.lat,c.lng,depthMode(),DATA);DEPTH_TIDE=v.mode==="now"?depthTideNow(DATA):null;
 RIVER_RINGS=await riverRings().then(r=>r&&r.rings).catch(()=>null);
 DEPTH_FLD.clear();const B=i=>regs.map(r=>r.box[i]);
 const layer=new(depthLayerClass())({bounds:L.latLngBounds([Math.min(...B(1)),Math.min(...B(0))],[Math.max(...B(3)),Math.max(...B(2))]),minZoom:Math.min(...regs.map(r=>r.zmin))-1,zIndex:30,regs});
 if(!DEPTH_HOOK){MAP.on("moveend",depthRefresh);DEPTH_HOOK=setInterval(depthRefresh,9e5)}
 if(!DEPTH_CLICKS){DEPTH_CLICKS=true;
  $("ovnote").addEventListener("click",e=>{if(e.target.closest("[data-dzoom]")){const o=OVLAYER.depth,k=MAP.getCenter();if(!o||!o.regs)return;   // in on the middle of the map, or the nearest coast with depths
    const B=i=>o.regs.map(r=>r.box[i]),cl=(v,a,b)=>Math.min(b,Math.max(a,v));
    MAP.setView([cl(k.lat,Math.min(...B(1))+.3,Math.max(...B(3))-.3),cl(k.lng,Math.min(...B(0))+.3,Math.max(...B(2))-.3)],10);return}
   if(e.target.closest("[data-dwhy]")){DEPTH_WHY=!DEPTH_WHY;depthNoteUp();const w=document.querySelector("#ovnote [data-dwhy]");if(w)w.focus();return}
   const b=e.target.closest("[data-dmode]");if(!b)return;
   try{localStorage.setItem(DEPTH_MODE_KEY,b.dataset.dmode)}catch(_){}
   depthRefresh();const nb=document.querySelector(`#ovnote [data-dmode="${b.dataset.dmode}"]`);if(nb&&nb!==b)nb.focus()});
  $("ovnote").addEventListener("change",e=>{const o=OVLAYER.depth;if(!e.target.matches("[data-dmin]")||!o||!o.layer.again)return;
   try{localStorage.setItem(DEPTH_MIN_KEY,e.target.value)}catch(_){}
   o.layer.again();depthNoteUp();const s=document.querySelector("#ovnote [data-dmin]");if(s)s.focus()})}
 return{layer,regs,note:depthNote(regs,v,MAP.getZoom(),false,depthOnChart())}}
async function depthPilotAt(ll){
 const regs=await depthIndex();if(!regs)return null;
 const z=Math.max(...regs.map(r=>r.zmax||14)),K=2**z*256,gx=Math.floor((ll.lng+180)/360*K),rad=ll.lat*Math.PI/180,
  gy=Math.floor((1-Math.log(Math.tan(rad)+1/Math.cos(rad))/Math.PI)/2*K),tx=Math.floor(gx/256),ty=Math.floor(gy/256);
 // the region holding this pixel's centre, as the build assigns them (near an edge the tapped point can be across it)
 const clon=(gx+.5)/K*360-180,clat=Math.atan(Math.sinh(Math.PI*(1-2*(gy+.5)/K)))*180/Math.PI;
 const r=regs.find(({box:[w,s,e,n]})=>clon>=w&&clon<e&&clat>s&&clat<=n);if(!r)return{none:true};
 const m=await depthRegion(r.id);if(!m||m.zmax!==z)return null;
 if(!m.have[z]||!m.have[z].has(tx+"/"+ty))return{none:true};
 const px=await depthTile(r.id,z,tx,ty);if(!px)return null;const q=((gy-ty*256)*256+(gx-tx*256))*4;
 if(!px[q+3])return{none:true};
 const ft=(px[q]*256+px[q+1])/10,src=m.sources[px[q+2]]||{};return{ft,src,near:()=>depthNear(regs,z,gx,gy,ft).catch(()=>"")}}
// Surveyed water within a quarter mile at least 3 ft and a third deeper than the tap, or ""
async function depthNear(regs,z,gx,gy,ft){const mpp=depthMpp(gy/256,z),R=Math.floor(402/mpp),F={};
 for(let b=gy-R>>8;b<=gy+R>>8;b++)for(let a=gx-R>>8;a<=gx+R>>8;a++)F[a+","+b]=await depthField(regs,z,a,b,DEPTH_TIDE,true);
 const at=(x,y)=>{const f=F[(x>>8)+","+(y>>8)],q=(y&255)*256+(x&255);return f&&f.f[q]===1?f.raw[q]/10:-1};
 const P=[];for(let j=-R;j<=R;j++)for(let i=-R;i<=R;i++){const r=i*i+j*j;if(r>R*R)continue;const v=at(gx+i,gy+j);if(v>=ft+3&&v>=ft*1.33&&Math.min(at(gx+i+1,gy+j),at(gx+i-1,gy+j),at(gx+i,gy+j+1),at(gx+i,gy+j-1))>v*.7)P.push([v,r,i,j])}
 if(!P.length)return"";const m=P.reduce((a,p)=>Math.max(a,p[0]),0);let b=null;for(const p of P)if(p[0]>=m*.9&&(!b||p[1]<b[1]))b=p;
 const yd=Math.max(10,Math.round(Math.sqrt(b[1])*mpp*1.0936/10)*10),dir=["north","northeast","east","southeast","south","southwest","west","northwest"][Math.round(Math.atan2(b[2],-b[3])/Math.PI*4+8)%8];
 return`Deeper close by: about ${Math.round(b[0])} ft${b[0]<30?" at low tide":""}, ${yd} yd ${dir}.`}
function depthShoal(ft,tn,min=depthMin()){if(!min)return"";const on=tn&&typeof tn==="object",v=on?ft+tn.total:ft;
 return v<min?`Under your ${min} ft mark${on?" right now":" at low tide"}.`:on&&v-tn.range<min?`Could be under your ${min} ft mark: the tide is only known to ${pm(tn.range)}.`:""}
// Whole feet: most inshore values are survey grids interpolated between survey lines, not single soundings
const depthFt=ft=>ft<1?"under 1":Math.round(ft).toLocaleString();
// ---- The tide right now, for depth right now. latest.json lists NOAA tide stations ("tidestations": id, name,
// lat, lon, kind, basin, c), their hourly predictions ("tidecurves", hundredths of a ft above MLLW, the datum the
// depth tiles use) and each saltwater spot's highs and lows ("tides", from its station "tide_st"; subordinate
// stations have only those). conditions.wl_anom is a station's last measured water level minus its prediction:
// wind and river pushing water in or out. The depth right now is
//   tile depth + predicted tide + anomaly - c
// where c is the station's MLLW against the MLLW the tiles were built on (scripts/tide_datums.py).
// One station only, never a blend: the nearest within 12 miles (40 where the water is over 15 ft deep), measured to
// the station itself. Far in the marsh the tide comes hours late and smaller than at the passes, so a basin station,
// or one over 8 miles away, widens the range.
const TIDE_NEAR_MI=12,TIDE_DEEP_MI=40,TIDE_DEEP_FT=15,WL_FULL_MIN=180,WL_MAX_MIN=360,WL_BORROW_MI=20;
// Predicted tide at a station at time t: the hourly curve (straight lines between hours: within 0.04 ft), else the
// highs and lows of a spot that uses it (cosine between them). null outside them.
function stationTide(st,data,t){
 const cv=data.tidecurves&&data.tidecurves[st.id];
 if(cv&&Array.isArray(cv.v)){const f=(t-Date.parse(cv.t0))/36e5,i=Math.floor(f);
  if(i>=0&&i+1<cv.v.length&&cv.v[i]!=null&&cv.v[i+1]!=null)return(cv.v[i]+(cv.v[i+1]-cv.v[i])*(f-i))/100}
 const sp=stationSpot(st,data);return sp?tideLevel(tideExt(sp),t):null}
const stationSpot=(st,data)=>(data.spots||[]).find(s=>!s.user&&Array.isArray(s.tides)&&s.tides.length>1&&
 (s.tide_st||(((s.quality||{}).sources||{}).tide||{}).source&&String((((s.quality||{}).sources||{}).tide||{}).source).split(":")[1])===st.id);
// The next low after t: from the highs and lows when a spot has them, else the bottom of the curve's next dip. The
// search starts at the hour before t (a dip's bottom can fall up to half an hour either side of its lowest hour)
// and skips a bottom at or before t.
function stationLow(st,data,t){
 const sp=stationSpot(st,data),ex=sp?tideExt(sp):[],l=ex.find(x=>x.type==="L"&&x.t>t);if(l)return{t:l.t,v:l.v};
 const cv=data.tidecurves&&data.tidecurves[st.id];if(!cv||!Array.isArray(cv.v))return null;
 const t0=Date.parse(cv.t0),v=cv.v;if(isNaN(t0))return null;
 for(let i=Math.max(1,Math.floor((t-t0)/36e5));i+1<v.length;i++)if(v[i]<=v[i-1]&&v[i]<v[i+1]){
  const a=v[i-1],b=v[i],c=v[i+1],d=a-2*b+c,o=d?(a-c)/(2*d):0;   // the bottom of a parabola through the three hours
  const lt=t0+(i+o)*36e5;if(lt>t)return{t:lt,v:(b-(a-c)*o/4)/100}}
 return null}
// The measured difference from the tide table for a station: its own reading, else the nearest within 20 miles.
// Readings count up to 6 hours old (the age is the reading's age when the data job ran plus the time since).
function stationAnom(st,data,now){
 const gen=Date.parse(data.generated),byId={};if(isNaN(gen))return null;
 for(const s of data.spots||[]){const c=s.conditions||{},w=((s.quality||{}).sources||{}).wl_anom;
  if(s.user||c.wl_anom==null||!isFinite(c.wl_anom)||!w)continue;
  const id=String(w.source||"").split(":")[1]||s.id,age=Math.max(0,Math.round((+w.age_min||0)+(now-gen)/6e4));
  if(age>WL_MAX_MIN||(byId[id]&&byId[id].age<=age))continue;
  const at=(data.tidestations||[]).find(x=>x.id===id)||s;
  byId[id]={v:+c.wl_anom,age,id,name:at.name,mi:milesJS(st.lat,st.lon,at.lat,at.lon)}}
 const own=byId[st.id];if(own)return{...own,mi:0};
 return Object.values(byId).filter(a=>a.mi<=WL_BORROW_MI).sort((a,b)=>a.mi-b.mi)[0]||null}
// The tide at a point at time now: null when there's no station near enough (or no station list), else
// {id, name, mi, at, tide (predicted ft above the station's MLLW), anom (ft or null), anomAge (min), anomFrom (the
//  station it was borrowed from, or ""), c, basin, total (tide + anom - c: add it to a tile depth), range (+/- ft), low}
// A station's tide right now: null without a prediction, else {tide, a (stationAnom), anom, c, total (tide + anom - c)}
function stationNow(s,data,now){
 const tide=stationTide(s,data,now);if(tide==null)return null;
 const a=stationAnom(s,data,now),c=s.c!=null&&isFinite(s.c)?+s.c:null,anom=a?a.v:null;
 return{tide,a,anom,c,total:tide+(anom||0)-(c||0)}}
// The stations within reach of a point, nearest first: 12 miles, or 40 where the water there is over 15 ft deep
function stationsNear(lat,lon,data,deepFt=null){
 if(!data||!Array.isArray(data.tidestations))return[];
 const lim=deepFt!=null&&deepFt>TIDE_DEEP_FT?TIDE_DEEP_MI:TIDE_NEAR_MI;
 return data.tidestations.filter(s=>s&&isFinite(s.lat)&&isFinite(s.lon)).map(s=>({s,mi:milesJS(lat,lon,s.lat,s.lon)}))
  .filter(x=>x.mi<=lim).sort((a,b)=>a.mi-b.mi)}
function tideNowAt(lat,lon,data,now=Date.now(),deepFt=null){
 for(const{s,mi}of stationsNear(lat,lon,data,deepFt)){
  const n=stationNow(s,data,now);if(!n)continue;const{tide,a,anom,c}=n;
  const r=0.3+(!a||a.age>WL_FULL_MIN?0.5:0)+(mi>8||s.basin?0.4:0)+(c==null?0.3:0),low=stationLow(s,data,now);
  return{id:s.id,name:s.name,mi:Math.round(mi*10)/10,at:now,tide:Math.round(tide*100)/100,anom,anomAge:a?a.age:null,
   anomFrom:a&&a.id!==s.id?a.name:"",c,basin:!!s.basin,total:Math.round(n.total*100)/100,
   range:Math.max(0.5,Math.round(r*2)/2),low:low&&{t:low.t,v:Math.round(low.v*100)/100}}}
 return null}
// What a tap says where there's no tide: the tide (tideNowAt), else "nodata" (stations near, but none with a
// prediction now) or "far" (none near enough); null with no station list (older data)
function tideHere(lat,lon,data,now=Date.now(),deepFt=null){
 if(!data||!Array.isArray(data.tidestations))return null;
 return tideNowAt(lat,lon,data,now,deepFt)||(stationsNear(lat,lon,data,deepFt).length?"nodata":"far")}
const ft1=v=>{const r=Math.round(v*10)/10;return(r>0?"+":"")+(r===0?0:r).toFixed(1)};
// Clock times in Louisiana's time, whatever the device's zone: "3:31 pm CT"
const clock=t=>new Date(t).toLocaleTimeString("en-US",{hour:"numeric",minute:"2-digit",timeZone:"America/Chicago"}).replace(/\s?([AP])M$/i,(m,a)=>" "+a.toLowerCase()+"m")+" CT";
const agoMin=m=>m<60?`${m} min ago`:`${Math.round(m/60)} h ago`;
// "tide +1.2 ft at Lafitte, 6 mi away (on this map's low-tide level, counting the water 0.6 ft above the tide table 40
// min ago)": the one number is what's added to the depth at average low tide (tide + anomaly - c)
function tideNowText(tn,away="away"){
 const a=tn.anom,r=a==null?0:Math.round(Math.abs(a)*10)/10,at=tn.anomFrom?` at ${tn.anomFrom}`:"",
  mi=tn.mi<1?`under 1 mi ${away}`:`${Math.round(tn.mi)} mi ${away}`,adj=tn.c!=null&&Math.abs(tn.c)>=0.05;
 const wl=a==null?"tide table only: wind can move this a foot or more":r===0?`the water right on the tide table${at} ${agoMin(tn.anomAge)}`
  :`the water ${r.toFixed(1)} ft ${a>0?"above":"below"} the tide table${at} ${agoMin(tn.anomAge)}`;
 return`tide ${ft1(tn.total)} ft at ${tn.name}, ${mi} (${adj?"on this map's low-tide level"+(a==null?"; ":", counting "):a==null?"":"counting "}${wl})`}
const pm=r=>`±${r%1?r.toFixed(1):r} ft`;
// A depth from the depth below MLLW plus the water above it, in whole feet; never negative
const depthNowFt=(ft,post)=>ft<0?`dry or under 1 ft${post}`:ft<1?`under 1 ft${post}`:`about ${Math.round(ft).toLocaleString()} ft${post}`;
const cap=s=>s[0].toUpperCase()+s.slice(1);
// Tap text, short enough for a phone: {head, src, more}. head: the depth right now and the tide's range, then at
// average low tide (in water over 30 ft, the depth alone: a foot or two of tide doesn't matter there); src: the
// survey and year, "Not for navigation."; more: the tide details (folded away), "" for none. tn: the tide here
// (tideNowAt), or "far" (stations listed, none near enough), "nodata" (stations near, none with a prediction now),
// "river", or null (no station list).
// The Atchafalaya at Morgan City above its usual low (the level the basin lakes' sonar depths are measured from):
// {add, stage, ref, age} in ft and minutes, from the NWS gauge in latest.json; null if unknown or over 6 h old
function atchRise(s,data=DATA,now=Date.now()){const r=data&&data.rivers&&data.rivers.atch;if(!s||!r||r.stage==null||!r.time)return null;
 const age=(now-Date.parse(r.time))/6e4;if(!(age>=0&&age<=360))return null;const ref=s.refgage!=null?s.refgage:2.1;
 return{add:r.stage-ref,stage:r.stage,ref,age:Math.round(age)}}
function depthLakeText(d,src,rise){const lt=d.ft<1?"under 1 ft at the river's usual low level":`about ${depthFt(d.ft)} ft at the river's usual low level`;
 const why="These lakes rise and fall with the Atchafalaya, not the tide";
 if(!rise)return{head:cap(lt),src,more:`${why}. No recent reading from the river gauge at Morgan City: high water can add several feet.`,label:"River"};
 const a=Math.round(Math.abs(rise.add)*10)/10;
 return{head:`${cap(depthNowFt(d.ft+rise.add," right now"))} (river ±0.5 ft) · ${lt}`,src,label:"River",
  more:`${why}. The river at Morgan City is ${rise.stage.toFixed(1)} ft (NWS gauge, ${agoMin(rise.age)}), ${a===0?"right at":`${a.toFixed(1)} ft ${rise.add>0?"above":"below"}`} its usual low of ${rise.ref.toFixed(1)} ft. Wind can pile water up or blow it out.`}}
function depthPilotText(d,tn){const s=d.src,yr=s.y?`, ${s.y}`:"",old=s.y&&s.y<1990?"; an old survey: depths may have changed":"";
 const lt=d.ft<1?"under 1 ft at average low tide":`about ${depthFt(d.ft)} ft at average low tide`;
 const src=(s.k==="survey"?`${s.n}${yr}${s.via?"; via "+s.via:""}${old}`
  :`Estimated: no survey right here (${s.n}${yr}${s.via&&!s.n.includes("BlueTopo")?"; via "+s.via:""}${old})`)+". Not for navigation.";
 if(s.ref==="atch")return depthLakeText(d,src,atchRise(s));
 if(tn==="river")return{head:cap(lt),src,more:"On the Mississippi River the depth follows the river stage, not the tide.",label:"River"};
 if(d.ft>=30)return{head:`About ${depthFt(d.ft)} ft`,src,more:""};
 if(tn==="far"||tn==="nodata")return{head:`${cap(lt)}; the tide usually adds 0-2 ft`,src,
  more:`${tn==="far"?"No tide station near enough here":"No tide prediction here right now"}; strong north winds can leave less.`};
 if(!tn||typeof tn!=="object")return{head:cap(lt),src,more:""};
 const nl=tn.low&&tn.low.t>tn.at&&tn.low.t-tn.at<=12*36e5?tn.low:null;
 return{head:`${cap(depthNowFt(d.ft+tn.total," right now"))} (tide ${pm(tn.range)}) · ${lt}`,src,
  more:`${cap(tideNowText(tn))}.${nl?` ${cap(depthNowFt(d.ft+nl.v+(tn.anom||0)-(tn.c||0),""))} at the ${clock(nl.t)} low.`:""} Wind and old surveys can make it shallower.`}}
// The tap's box: the depth, the source, the tide details folded away, then the position
function depthTapHTML(t,pos){
 return`<b class="dnow">${esc(t.head)}</b>${t.warn?`<b class="dwarn">${esc(t.warn)}</b>`:""}<span class="dsrc">${esc(t.src)}</span>${t.more?`<details class="dmore"><summary>${t.label||"Tide"} details</summary>${esc(t.more)}</details>`:""}<span class="dpos">${esc(pos)}</span>`}
// The Mississippi below Baton Rouge (river.json): its depth follows the river stage, not the tide
const RIVER_BOX=[-91.32,29.05,-89.2,30.6];let RIVER=null,RIVER_RINGS=null;
// a failed fetch isn't kept, so the next tap tries again
function riverRings(){if(!RIVER)RIVER=fetch(dataPath("river.json")).then(r=>r.ok?r.json():null).catch(()=>null)
  .then(j=>{if(!j||!Array.isArray(j.rings))RIVER=null;else RIVER_RINGS=j.rings;return j||null});return RIVER}
function inRings(rings,lat,lon){let inside=false;
 for(const r of rings||[])for(let i=0,j=r.length-1;i<r.length;j=i++){const[ya,xa]=r[i],[yb,xb]=r[j];
  if((ya>lat)!==(yb>lat)&&lon<(xb-xa)*(lat-ya)/(yb-ya)+xa)inside=!inside}
 return inside}
const inRiverBox=(lat,lon)=>lon>=RIVER_BOX[0]&&lat>=RIVER_BOX[1]&&lon<=RIVER_BOX[2]&&lat<=RIVER_BOX[3];
async function onRiver(lat,lon){return inRiverBox(lat,lon)&&inRings(((await riverRings())||{}).rings,lat,lon)}
// What our marsh map has at a point ("water", "marsh", "swamp", "land"...), or null: a tap with no depth says which
async function marshKindAt(ll){const ix=await marshIndex(),r=ll.lat*Math.PI/180;
 for(let z=ix.zmax;z>=9;z--){const K=2**z,fx=(ll.lng+180)/360*K,fy=(1-Math.log(Math.tan(r)+1/Math.cos(r))/Math.PI)/2*K,n=marshHas(ix,z,Math.floor(fx),Math.floor(fy));
  if(n==null)continue;if(!n)return"water";const d=await marshTile(n).catch(()=>null);if(!d)continue;   // not saved and no signal: the next wider one
  const k=(ix.kinds||MARSH_KINDS)[d[Math.floor(fy%1*512)*512+Math.floor(fx%1*512)]]||"land";return/beach|sand/.test(k)?"beach":/flat|mud/.test(k)?"flat":k}
 return null}
// A tap with no surveyed depth: what's known, in the same box as a depth. kind: marshKindAt; lake, avg: the nearest
// spot's name and its published average depth
function depthNoneText(kind,lake,avg){
 const dry={marsh:"marsh",swamp:"swamp",beach:"beach",flat:"a mud flat",land:"land",town:"land",road:"land"}[kind];
 if(dry)return{head:`No depth here: this is ${dry}`,src:`On our marsh map, mostly from 2021 aerial photos. ${dry==="land"||dry==="beach"?"":"Small ponds and ditches here may not be surveyed. "}Tap open water for a depth.`};
 return{head:"Depth not known here",src:`We have no survey of the bottom here. ${avg?`${lake} averages about ${avg} ft (published survey). `:""}Go slow and watch your depth finder.`}}
let DEPTH_TAPN=0;
async function depthAt(ll){const tap=++DEPTH_TAPN,stale=()=>tap!==DEPTH_TAPN;   // a slow answer never replaces a newer tap's
 $("depthinfo").classList.remove("hint");
 const el=$("depthinfo"),pos=`${dm(ll.lat,"N","S")}, ${dm(ll.lng,"E","W")} (${ll.lat.toFixed(4)}, ${ll.lng.toFixed(4)})`;
 if(DEPTHPIN)DEPTHPIN.setLatLng(ll);else DEPTHPIN=L.marker(ll,{icon:L.divIcon({className:"depthpin",iconSize:[12,12]}),interactive:false}).addTo(MAP);
 el.textContent=`${pos} · looking up depth…`;
 const dp=await depthPilotAt(ll).catch(()=>null);if(stale())return;
 if(dp&&dp.ft!=null){
  const tn=await onRiver(ll.lat,ll.lng).catch(()=>false)?"river":tideHere(ll.lat,ll.lng,DATA,Date.now(),dp.ft);if(stale())return;
  const t=depthPilotText(dp,tn);if(dp.src.ref!=="atch")t.warn=depthShoal(dp.ft,tn);el.innerHTML=depthTapHTML(t,pos);
  dp.near().then(n=>{const a=el.querySelector(".dsrc");if(n&&a&&!stale())a.insertAdjacentHTML("beforebegin",`<span class="dnear">${esc(n)}</span>`)});
 
  await habitatShow(el,ll);if(stale())return;await grassTap(ll,el).catch(()=>{});if(stale())return;
  saveMySpotForm(ll,dp.ft<1?Math.max(.1,+dp.ft.toFixed(1)):Math.round(dp.ft));chlTap(ll);radarTap(ll);return}   // 0 would mean "not set"
 // outside the depth tiles' coverage and not water on our marsh map: nothing to look up (and no wait for NOAA)
 const kind=await marshKindAt(ll).catch(()=>null),dryHere=dp&&dp.none&&kind&&kind!=="water",m=dryHere?0:await depthMeters(ll.lat,ll.lng);if(stale())return;
 // NOAA's model has the sea floor, not lake bottoms: inland lakes come back as their surface height above sea
 // level, and shallow coastal lakes and marsh as about 0. Under 2 ft is treated as "not known", never as 0 ft.
 const ok=m!=null&&m<=-0.6,ft=ok?Math.round(-m*3.28084):null;
 const near=DATA&&DATA.spots.filter(s=>!s.user&&s.lat!=null&&s.zone!=="offshore").map(s=>({s,d:milesJS(ll.lat,ll.lng,s.lat,s.lon)})).sort((a,b)=>a.d-b.d)[0];
 const lake=near&&near.d<=6?near.s.name:null;
 if(m==null)el.innerHTML=depthTapHTML({head:"Couldn't look up the depth",src:"NOAA's depth service didn't answer. Switch the map to Nautical chart to read depths."},pos);
 else if(ok)el.innerHTML=depthTapHTML({head:`About ${ft.toLocaleString()} ft deep`,src:`${DEPTH_SRC}: a depth model, not a survey right here. Check your depth finder.`},pos);
 else el.innerHTML=depthTapHTML(depthNoneText(dryHere||m>0?kind:null,lake,near&&near.d<=6&&/^lake average/.test(near.s.depth_src||"")&&near.s.depth_ft),pos);
 await habitatShow(el,ll);if(stale())return;await grassTap(ll,el).catch(()=>{});if(stale())return;
 const eddy=sshAt(ll),pe=el.querySelector(".dpos");if(eddy&&pe)pe.insertAdjacentHTML("beforebegin",`<span class="dsrc">${esc(eddy)}</span>`);
 saveMySpotForm(ll,ft);chlTap(ll);radarTap(ll);
}
// ---- Map overlays: temperature breaks, color lines, Loop Current/eddies, rigs, reefs ----
const OVF={weeds:"ocean.json",breaks:"ocean.json",color:"ocean.json",ssh:"ocean.json",rigs:"rigs.json",reefs:"reefs.json",oysters:"habitat.json",grass:"grass.json",launches:"launches.json",tropical:"tropical.json",deadzone:"deadzone.json"},OVDATA={},OVLAYER={};
const OVCOL={weed:"#ffdd1f",breaks:"#ff4d2e",breakcool:"#1f6fff",color03:"#7ad6ff",color1:"#a6ee5a",warm:"#ff2d7a",cold:"#3d6bff",rig:"#ffb400",reef:"#2bd4c4",oyster:"#f2a33a",seed:"#f2a33a",grass:"#c9f24b",grassline:"#0f4a2a",grassfar:"#6a9c00"};
async function ovData(f){if(!(f in OVDATA))OVDATA[f]=fetch(dataPath(f)+"?t="+Math.floor(Date.now()/36e5)).then(r=>r.ok?r.json():null).then(d=>d&&deepClean(d)).catch(()=>null).then(d=>{if(!d)delete OVDATA[f];return d});return OVDATA[f]}   // a failed file is asked for again next time
const ovDate=t=>{const d=new Date(t);return isNaN(d)?"":d.toLocaleDateString([],{timeZone:CT_TZ,month:"short",day:"numeric"})};
async function buildOverlay(k){
 if(k==="depth")return depthOverlay();
 if(k==="wind")return{layer:L.layerGroup(),note:windNote()};
 if(k==="radar")return radarOverlay();
 if(k==="friends")return friendOverlay();
 if(k==="launches")return launchOverlay(await ovData(OVF.launches));
 if(k==="grass"&&!await ovData(OVF.grass)){delete OVDATA[OVF.grass];return{layer:null,note:"didn't load. Check your signal, then turn the layer off and on again."}}
 const d=await ovData(OVF[k]);
 if(!d&&k==="tropical"){delete OVDATA[OVF[k]];return{layer:null,note:`<b class="tropold">couldn't load storm info. That doesn't mean there are no storms. Check the ${NHC_LINK}.</b>`}}
 if(!d)return{layer:null,note:k==="deadzone"
  ?"couldn't load the survey map. Check your signal, then turn this layer off and on"
  :"isn't available yet (it's added by the next data update)"};
 const R=L.canvas({padding:.5}),line=(lines,color,w,dash)=>L.polyline(lines,{renderer:R,color,weight:w,opacity:.95,dashArray:dash,interactive:false});
 if(k==="breaks")return breakOverlay(d);
 if(k==="color")return colorOverlay(d.color_lines);
 if(k==="ssh")return sshOverlay(d);
 if(k==="weeds")return weedOverlay(d.sargassum);
 if(k==="oysters")return oysterOverlay(d);
 if(k==="reefs")return reefOverlay(d);
 if(k==="grass")return grassOverlay(d);
 if(k==="tropical")return tropOverlay(d);
 if(k==="deadzone")return deadzoneOverlay(d);
 if(k==="rigs")return rigOverlay(d,await ovData("chartrigs.json"));
}
// Color lines: where satellite chlorophyll crosses 0.3 (blue water edge) and 1 mg/m3 (green water edge). With c.clean,
// each line's points run with the cleaner water on their left and c.ages has a digit per point: days older than c.time.
const COLOR_MAX_D=10,COLOR_KINDS={"0.3":{name:"Blue water edge",short:"Blue",col:"color03",tip:"Blue water meets green here. Bait gathers on the edge, and tuna, wahoo and mahi hunt it."},
 "1":{name:"Green water edge",short:"Green",col:"color1",tip:"Murky green water meets cleaner water here. Bait gathers on the edge, and kingfish and cobia hunt it."}};
// corners cut twice: the picture's squares are about 2.5 miles wide, so its sharp bends aren't real
function colorSmooth(pts){for(let n=0;n<2;n++){const o=[pts[0]];for(let i=1;i<pts.length;i++){const[a,b]=pts[i-1],[c,d]=pts[i];o.push([a*.75+c*.25,b*.75+d*.25],[a*.25+c*.75,b*.25+d*.75])}o.push(pts[pts.length-1]);pts=o}return pts}
const colorMiles=l=>l.reduce((t,p,i)=>i?t+milesJS(l[i-1][0],l[i-1][1],p[0],p[1]):0,0);
// Days each date was seen, most points first: [[days older than c.time, points], …]
function colorAges(c){const n={};for(const k in c.ages||{})for(const s of c.ages[k])for(const x of s)n[x]=(n[x]||0)+1;return Object.entries(n).map(([d,v])=>[+d,v]).sort((a,b)=>b[1]-a[1])}
const colorDay=(c,d)=>ovDate(new Date(c.time).getTime()-d*864e5);
function colorWhen(c){const a=colorAges(c);if(!a.length)return`newest picture ${ovDate(c.time)}, older where it was cloudy`;
 const old=Math.max(...a.map(x=>x[0]));return old>a[0][0]?`mostly ${colorDay(c,a[0][0])}, oldest ${colorDay(c,old)}`:`${a.length>1?"mostly ":""}${colorDay(c,a[0][0])}`}
const bearingTo=([a,b],[c,d])=>{const r=Math.PI/180,y=Math.sin((d-b)*r)*Math.cos(c*r),x=Math.cos(a*r)*Math.sin(c*r)-Math.sin(a*r)*Math.cos(c*r)*Math.cos((d-b)*r);return(Math.atan2(y,x)/r+360)%360};
const WIND8={N:"north",NE:"northeast",E:"east",SE:"southeast",S:"south",SW:"southwest",W:"west",NW:"northwest"},dir8=b=>WIND8[Object.keys(WIND8)[Math.round(b/45)%8]];
const PASSES=[["Sabine Pass",29.65,-93.83],["Calcasieu Pass",29.76,-93.345],["Freshwater Bayou",29.535,-92.31],["Southwest Pass at Marsh Island",29.58,-92.04],
 ["Cat Island Pass",29.08,-90.575],["Belle Pass",29.085,-90.225],["Barataria Pass",29.27,-89.95],["Southwest Pass",28.906,-89.429],
 ["South Pass",28.99,-89.14],["Pass a Loutre",29.19,-89.03]];
// The pass nearest a place, how far, and the compass heading there from it
function passNear(la,lo){const p=PASSES.map(x=>({n:x[0],la:x[1],lo:x[2],d:milesJS(x[1],x[2],la,lo)})).sort((a,b)=>a.d-b.d)[0];p.b=bearingTo([p.la,p.lo],[la,lo]);return p}
const passSay=(la,lo)=>{const p=passNear(la,lo);return p.d<3?`Right off ${p.n}.`:`${Math.round(p.d)} miles ${dir8(p.b)} of ${p.n} (heading ${Math.round(p.b)}° true).`};
// What a tap on a line says. la, lo: the tapped point on it
function colorTipHTML(c,k,la,lo){
 let best=null;(c.levels[k]||[]).forEach((l,i)=>l.forEach((p,j)=>{const m=milesJS(la,lo,p[0],p[1]);if(!best||m<best.m)best={m,i,j}}));if(!best)return"";
 const l=c.levels[k][best.i],age=((c.ages||{})[k]||[])[best.i],a=l[Math.max(0,best.j-2)],b=l[Math.min(l.length-1,best.j+2)],K=COLOR_KINDS[k];
 const clean=c.clean==="left"&&(a[0]!==b[0]||a[1]!==b[1])?dir8((bearingTo(a,b)+270)%360):"";
 const t=age?new Date(c.time).getTime()-age[best.j]*864e5:null,days=t&&Math.max(0,Math.round((Date.now()-t)/864e5));
 return`<b>${K.name}</b><p>${K.tip}</p><p>${clean?`<b>Cleaner water: ${clean} side.</b> `:""}${passSay(la,lo)}</p><p class="note">${t?`Satellite saw it ${ovDate(t)}${days>1?`, ${days} days ago`:""}.`:`Newest satellite picture ${ovDate(c.time)}; this part may be older.`} Lines drift, so look a few miles either way.</p>`}
function colorOverlay(c){
 if(!c||!c.levels)return{layer:null,note:"no satellite picture from the last 10 days (clouds, or the satellite feed is down)"};
 const days=(Date.now()-new Date(c.time))/864e5;if(!(days<=COLOR_MAX_D+1))return{layer:null,note:`the last satellite picture is from ${ovDate(c.time)||"an unknown day"}, too old to show`};
 const R=L.canvas({padding:.3}),G=L.layerGroup(),on=[],ticks=[],sets=[];let near=null;
 for(const k of["0.3","1"]){const ls=(c.levels[k]||[]).filter(l=>colorMiles(l)>=8).map(colorSmooth);if(!ls.length)continue;   // shorter bits are a stray pixel or two
  const ring=l=>l[0][0]===l[l.length-1][0]&&l[0][1]===l[l.length-1][1]&&colorMiles(l)<35,far=ls.filter(l=>!ring(l));   // patches under about 10 miles across only show from zoom 9
  const o={renderer:R,interactive:false,lineJoin:"round",smoothFactor:1},dash=k==="0.3"?null:"9 7";
  const tk=c.clean==="left"?[L.polyline([],{...o,color:"#06283a",weight:4.5}),L.polyline([],{...o,color:OVCOL[COLOR_KINDS[k].col],weight:2})]:[];
  tk.forEach(x=>G.addLayer(x));if(tk.length)ticks.push([ls,tk,far]);
  const under=L.polyline(ls,{...o,color:"#06283a",weight:5});G.addLayer(under);const pl=L.polyline(ls,{...o,color:OVCOL[COLOR_KINDS[k].col],weight:2.8,dashArray:dash});G.addLayer(pl);on.push([k,pl]);sets.push([ls,far,[under,pl]])}
 if(!on.length)return{layer:null,note:`no clear color line in the ${ovDate(c.time)} satellite picture`};
 // short marks on the cleaner side, every 44 px of the lines in view
 const marks=()=>{if(!MAP)return;const B=MAP.getBounds().pad(.3),z=MAP.getZoom();if(near!==(near=z>=9))for(const[ls,far,pl]of sets)pl.forEach(x=>x.setLatLngs(near?ls:far));
 for(const[ls,tk,far]of ticks){const out=[];
  if(z>6)for(const l of near?ls:far){let left=22;for(let i=1;i<l.length;i++){if(!B.intersects([l[i-1],l[i]]))continue;const a=MAP.project(l[i-1],z),b=MAP.project(l[i],z),n=a.distanceTo(b);if(!n)continue;
   const ux=(b.x-a.x)/n,uy=(b.y-a.y)/n;let d=left;for(;d<=n;d+=44){const p=L.point(a.x+ux*d,a.y+uy*d);out.push([MAP.unproject(p,z),MAP.unproject(p.add([uy*9,-ux*9]),z)])}left=d-n}}
  tk.forEach(x=>x.setLatLngs(out))}};
 // the map's own tap, so it works under other layers too, and the depth there still shows
 const tap=e=>{if(pinNear(e.containerPoint))return;let hit=null;for(const[k,pl]of on){const q=pl.closestLayerPoint(e.layerPoint);if(q&&q.distance<=(matchMedia("(pointer:coarse)").matches?18:10)&&(!hit||q.distance<hit.q.distance))hit={k,q}}
  if(!hit)return;const ll=MAP.layerPointToLatLng(hit.q),ph=isPhoneLayout();
  L.popup({maxWidth:ph?250:290,className:"colorpop",autoPanPaddingTopLeft:ph?[60,12]:[440,80],autoPanPaddingBottomRight:ph?[110,20]:[130,20]}).setLatLng(ll).setContent(colorTipHTML(c,hit.k,ll.lat,ll.lng)).openOn(MAP)};
 // the day each stretch was seen, on the line itself
 const words=()=>on.flatMap(([k])=>(c.levels[k]||[]).flatMap((l,n)=>colorMiles(l)<50?[]:lineSpots(l,420).map(at=>({at,t:p=>{const a=((c.ages||{})[k]||[])[n];return`${COLOR_KINDS[k].short} edge${a?" · "+colorDay(c,+a[p.i]):""}`},c:"wl-"+(k==="1"?"g":"u"),w:130}))));
 G.on("add",()=>{marks();MAP.on("moveend",marks);MAP.on("click",tap);mapWords("color",words)});
 G.on("remove",()=>{mapWords("color");MAP.off("moveend",marks);MAP.off("click",tap);document.querySelectorAll(".colorpop .leaflet-popup-close-button").forEach(b=>b.click())});
 return{layer:G,note:`${on.map(([k])=>`<span class="legendline colorkey" style="border-color:${OVCOL[COLOR_KINDS[k].col]}${k==="1"?";border-top-style:dashed":""}"></span>${COLOR_KINDS[k].name.toLowerCase()}`).join(" ")}, ${colorWhen(c)}${ticks.length?". Marks point to cleaner water":""}. Tap a line for more`}}
// Rigs, from rigs.json: [lat, lon, "SS 129 A", depth ft, kind, year put in, 1 = its lease has ended]; files from before
// January 2027 stop after the name. Kinds: P on legs, C a single well pipe, F floating, T a deepwater tower. Drawn as
// Rows from chartrigs.json (scripts/chart_platforms.py) are state water, where BOEM has no list: kind N, or X in ruins, year of
// the chart's source in place of the year put in, name as charted. All are drawn as squares with a dot, as on NOAA's charts, so they don't read as score pins or reefs. Rigs too close to tell apart at
// this zoom share one mark, so zoomed out it's a pattern and not a blob. The marks take no taps themselves: the map's
// tap handler asks rigTap, so they still answer with another layer's canvas on top.
const RIG_AREA={WC:"West Cameron",EC:"East Cameron",VR:"Vermilion",SM:"South Marsh Island",EI:"Eugene Island",SS:"Ship Shoal",ST:"South Timbalier",PL:"South Pelto",GI:"Grand Isle",WD:"West Delta",SP:"South Pass",MP:"Main Pass",BS:"Breton Sound",BM:"Bay Marchand",CA:"Chandeleur",SX:"Sabine Pass",HI:"High Island",MO:"Mobile",VK:"Viosca Knoll",MC:"Mississippi Canyon",GC:"Green Canyon",GB:"Garden Banks",EW:"Ewing Bank",WR:"Walker Ridge",EB:"East Breaks"};
const RIG_PORTS=["Cameron","Grand Chenier","Intracoastal City","Cypremort Point","Morgan City","Cocodrie","Port Fourchon","Grand Isle","Empire","Venice","Hopedale"];
// "MC 807 A (Mars)" -> {block:"Mississippi Canyon 807", id:"A", nick:"Mars"}. BOEM cuts names at 15 letters, so a nickname
// with no closing bracket loses a last word of 3 letters or fewer ("Allegheny Sea").
function rigName(n){n=String(n||"").replace(/\s+/g," ").trim();const m=/^([A-Z]{2}) ((?:A ?)?\d+[A-Z]?)(?: (.*))?$/.exec(n);
 if(!m||!RIG_AREA[m[1]])return{block:n,id:"",nick:""};
 const k=/^(.*?)\s*\(([^)]{3,})(\)?)/.exec(m[3]||""),nick=k?k[3]?k[2]:k[2].replace(/ \S{1,3}$/,""):"";
 return{block:`${RIG_AREA[m[1]]} ${m[2]}`,id:(k?k[1]:m[3]||"").trim(),nick}}
const rigTitle=r=>{if(r[4]==="N")return"Rig in state water";if(r[4]==="X")return"Old rig, in ruins";const n=rigName(r[2]);return n.nick?`${n.nick} (${n.block})`:[n.block||"Oil and gas platform",n.id].filter(Boolean).join(" · ")};
// Rigs within px of a bigger (or earlier) one at zoom z join its mark: [{r, list}], small ones first so big ones draw on top
function rigMarks(list,z,px){
 const K=256*2**z,C=new Map(),out=[],rank={F:0,T:0,C:2,N:3,X:4};
 for(const r of list.slice().sort((a,b)=>(rank[a[4]]??1)-(rank[b[4]]??1))){
  const y=Math.sin(r[0]*Math.PI/180),X=(r[1]+180)/360*K,Y=(.5-Math.log((1+y)/(1-y))/(4*Math.PI))*K,cx=Math.floor(X/px),cy=Math.floor(Y/px);let hit=null,bd=px;
  for(let i=-1;i<2;i++)for(let j=-1;j<2;j++)for(const m of C.get((cx+i)+","+(cy+j))||[]){const d=Math.hypot(m.X-X,m.Y-Y);if(d<bd){bd=d;hit=m}}
  if(hit){hit.list.push(r);continue}
  const m={r,list:[r],X,Y},k=cx+","+cy;out.push(m);if(C.has(k))C.get(k).push(m);else C.set(k,[m])}
 return out.reverse()}
const rigFill=k=>({C:"#fff1cc",N:"#fff",X:"#0b2233"})[k]||OVCOL.rig;
const rigSize=z=>z<8?3:z<10?3.6:z<12?4.8:6;   // half a side, in px
const RigMark=HAS_L&&L.CircleMarker.extend({_updatePath(){
 const R=this._renderer;if(!R._drawing||this._empty())return;
 const x=R._ctx,o=this.options,p=this._point,s=o.half*(o.kind==="C"?.72:1);x.beginPath();
 if(o.kind==="F"||o.kind==="T"){const d=s*1.55;x.moveTo(p.x,p.y-d);x.lineTo(p.x+d,p.y);x.lineTo(p.x,p.y+d);x.lineTo(p.x-d,p.y);x.closePath()}else x.rect(p.x-s,p.y-s,2*s,2*s);
 x.fillStyle=rigFill(o.kind);x.fill();x.lineWidth=o.half<4?1:1.4;x.strokeStyle="#0b2233";x.stroke();
 if(o.kind==="X"){const q=s*.5;x.beginPath();x.moveTo(p.x-q,p.y-q);x.lineTo(p.x+q,p.y+q);x.moveTo(p.x+q,p.y-q);x.lineTo(p.x-q,p.y+q);x.strokeStyle="#fff";x.stroke()}
 else if(o.half>4&&o.kind!=="C"){x.beginPath();x.arc(p.x,p.y,s*.3,0,7);x.fillStyle="#0b2233";x.fill()}}});
let RIGS_ON=null;
function rigOverlay(d,ch){
 const fed=d.rigs||[];if(!fed.length)return{layer:null,note:"no locations loaded"};
 const st=((ch&&ch.rigs)||[]).map(r=>[r[0],r[1],r[4]||"",null,r[2],r[3],0]),list=fed.concat(st);
 const R=L.canvas({padding:.3}),G=L.layerGroup(),on={layer:G,marks:[],as_of:d.as_of||""},tip=L.tooltip({direction:"top",offset:[0,-6]});let zoom=null,over=null,all=[];
 // grouped once per zoom; only what's near the screen is drawn
 const draw=()=>{const z=MAP.getZoom(),h=rigSize(z),b=MAP.getBounds().pad(.3);hide();if(z!==zoom){zoom=z;all=rigMarks(list,z,h*2+1.5)}on.marks=all.filter(m=>b.contains([m.r[0],m.r[1]]));G.clearLayers();structNames();
  for(const m of on.marks)G.addLayer(new RigMark([m.r[0],m.r[1]],{renderer:R,radius:h*1.55,half:h,kind:m.r[4],interactive:false}))};
 const hide=()=>{if(over){over=null;MAP.removeLayer(tip);MAP.getContainer().style.cursor=""}};
 const move=e=>{const m=e.originalEvent.buttons?null:rigNear(e.containerPoint,5);if(m===over)return;hide();if(!m)return;over=m;
  tip.setLatLng([m.r[0],m.r[1]]).setContent(m.list.length>1?`${m.list.length} rigs${/[NX]/.test(m.r[4])?" close together":` near ${esc(rigName(m.r[2]).block)}`}`:`Rig: ${esc(rigTitle(m.r))}`).addTo(MAP);MAP.getContainer().style.cursor="pointer"};
 const mouse=matchMedia("(hover:hover)").matches;
 G.on("add",()=>{RIGS_ON=on;zoom=null;draw();MAP.on("moveend",draw);if(mouse)MAP.on("mousemove",move).on("mouseout",hide)});
 G.on("remove",()=>{if(RIGS_ON===on)RIGS_ON=null;hide();structNames();MAP.off("moveend",draw);if(mouse)MAP.off("mousemove",move).off("mouseout",hide)});
 const key=(k,t)=>{const b=k==="F"?`<path d="M7 .8 13.2 7 7 13.2 .8 7z"`:k==="C"?`<rect x="3.5" y="3.5" width="7" height="7"`:`<rect x="2" y="2" width="10" height="10"`;
  return`<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" style="vertical-align:-2px;margin:0 3px 0 6px">${b} fill="${rigFill(k)}" stroke="#0b2233" stroke-width="1.4"/>${k==="X"?'<path d="M4.5 4.5l5 5m0-5-5 5" stroke="#fff" stroke-width="1.5"/>':k==="C"?"":`<circle cx="7" cy="7" r="1.6" fill="#0b2233"/>`}</svg>${t}`};
 const kinds=fed.some(r=>r[4]),when=d.as_of||d.generated,old=(Date.now()-Date.parse(when))/864e5>120;
 return{layer:G,note:`${key("P",kinds?"platform":"rig")}${kinds?key("C","single well pipe")+key("F","deepwater"):""}${st.length?key("N","state water")+key("X","in ruins"):""} · ${fed.length.toLocaleString()} still standing, ${d.as_of?"BOEM list of":"checked with BOEM"} ${ovDate(d.as_of?d.as_of+"T18:00:00Z":d.generated)}${old?" (old: some may be gone)":""}${st.length?`; ${st.length.toLocaleString()} more in state water from NOAA's charts, some may be gone`:""}. Zoomed out, one mark can be several.`}}
// The rig mark nearest a point on the screen, within reach px of its edge
function rigNear(p,reach){if(!RIGS_ON)return null;const h=rigSize(MAP.getZoom());let hit=null,bd=h+reach;
 for(const m of RIGS_ON.marks){const q=MAP.latLngToContainerPoint([m.r[0],m.r[1]]),d=Math.hypot(q.x-p.x,q.y-p.y);if(d<bd){bd=d;hit=m}}return hit}
// "34 mi SSW of Port Fourchon", in a straight line, from the nearest port and from the home town if that's another port
function rigRun(la,lo){
 const at=t=>{const k=Math.cos((la+t.lat)*Math.PI/360),b=Math.atan2((lo-t.lon)*k,la-t.lat)*180/Math.PI;
   return`${Math.round(milesJS(la,lo,t.lat,t.lon))} mi ${["N","NNE","NE","ENE","E","ESE","SE","SSE","S","SSW","SW","WSW","W","WNW","NW","NNW"][Math.round((b+360)/22.5)%16]} of ${t.n}`},
  ports=TOWNS.filter(t=>RIG_PORTS.includes(t.n)),near=ports.reduce((a,t)=>milesJS(la,lo,t.lat,t.lon)<milesJS(la,lo,a.lat,a.lon)?t:a),h=homeTown();
 return at(near)+(h&&h!==near&&ports.includes(h)?`, ${at(h)}`:"")}
// The course from the nearest pass, for places out past it: "14 mi from Belle Pass, course 152° true"
function passRun(la,lo){const p=PASSES.map(p=>({p,mi:milesJS(la,lo,p[1],p[2])})).sort((a,b)=>a.mi-b.mi)[0];
 return p.mi>=2&&p.p[1]-la>p.mi/230?` ${Math.round(p.mi)} mi from ${p.p[0]}, course ${Math.round(bearingTo([p.p[1],p.p[2]],[la,lo]))}° true.`:""}
// Filled in after a rig's or reef's card shows: the depth there if its list has none, and the nearest public launch
async function structMore(ll,ft){
 const n=DEPTH_TAPN,el=$("smore"),[dp,d]=await Promise.all([ft?null:depthPilotAt(ll).catch(()=>null),ovData(OVF.launches)]);if(n!==DEPTH_TAPN||!el)return;
 const l=launchList(d).map(r=>({r,mi:milesJS(ll.lat,ll.lng,r.la,r.lo)})).sort((a,b)=>a.mi-b.mi)[0];
 el.textContent=(dp&&dp.ft!=null?`${depthPilotText(dp,null).head} (${dp.src.k==="survey"?"":"an estimate, "}our depth map). `:"")+(l&&l.mi<=25&&!passRun(ll.lat,ll.lng)?`Nearest public launch: ${launchName(l.r)}, ${l.mi<1?"under 1":Math.round(l.mi)} mi ${dir8(bearingTo([ll.lat,ll.lng],[l.r.la,l.r.lo]))} in a straight line.`:"")}
const gpsBtn=(la,lo)=>`<button type="button" class="t" data-gps="${(+la).toFixed(5)}, ${(+lo).toFixed(5)}">Copy GPS</button>`;
if(typeof document!=="undefined"&&document.addEventListener)document.addEventListener("click",async e=>{const b=e.target&&e.target.closest&&e.target.closest("[data-gps]");if(!b)return;
 try{await navigator.clipboard.writeText(b.dataset.gps);b.textContent="Copied"}catch(x){b.textContent="Couldn't copy: use the numbers above"}},true);   // true: Leaflet's popups keep clicks to themselves
// What anglers usually fish for at a rig this deep
const rigFish=(ft,kind)=>kind==="F"?"Tuna, wahoo and marlin country: it floats, so fish around it, not on the bottom.":!ft?"":
 ft<60?"Nearshore rigs hold sheepshead, specks, Spanish mackerel, cobia and bull reds, each in its season.":
 ft<150?"This depth is known for red and mangrove snapper, cobia and king mackerel, each in its season.":
 ft<=600?"This depth is known for snapper, amberjack and blackfin tuna, each in its season.":"Deep rigs draw amberjack and tuna, each in its season.";
function rigHTML(m){
 const[la,lo,,ft,kind,yr,over]=m.r,n=m.list.length-1,what={C:"Single well pipe or small well guard",F:"Floating deepwater platform",T:"Deepwater tower"}[kind]||(kind?"Platform":"Oil and gas structure"),
  gps=`<span class="dsrc" id="smore"></span><span class="reefbtns"><span class="dpos">${dm(la,"N","S")}, ${dm(lo,"E","W")} (${la.toFixed(4)}, ${lo.toFixed(4)})</span>${gpsBtn(la,lo)}</span>`,more=n?` ${n} more structure${n>1?"s":""} close by.`:"";
 if(kind==="N"||kind==="X")return`<b class="dnow">${rigTitle(m.r)}</b><span class="dsrc">${esc(rigRun(la,lo))} in a straight line.${more}</span><span class="dsrc">Rigs this close in hold sheepshead, trout, reds and drum, each in its season.</span>
  <span class="dsrc"><b>${kind==="X"?"Hazard: what's left may be at or just under the surface.":"It may be gone."}</b> On NOAA's chart${m.r[2]?` as ${esc(m.r[2])}`:""}${yr?`, going by a ${+yr} survey or notice`:""}. Not for navigation.</span>${gps}`;
 return`<b class="dnow">${esc(rigTitle(m.r))}</b><span class="dsrc">${what}${ft>0?` in about ${(+ft).toLocaleString()} ft of water`:""}${yr>0?`, put in ${+yr}`:""}. ${esc(rigRun(la,lo))} in a straight line.${passRun(la,lo)}${more}</span>${
  rigFish(ft,kind)?`<span class="dsrc">${rigFish(ft,kind)}</span>`:""}${over===1?`<span class="dsrc"><b>May be taken out:</b> the lease it stands on has ended.</span>`:""}${gps}<span class="dsrc">From BOEM's list. Not for navigation.</span>`}
// A tap on the map: true if it was on a rig. A mark that stands for rigs further apart zooms in instead
function rigTap(p){
 const z=MAP.getZoom(),m=rigNear(p,matchMedia("(pointer:coarse)").matches?z<9?8:16:5);if(!m)return false;
 if(m.list.length>1&&z<12&&m.list.some(r=>milesJS(m.r[0],m.r[1],r[0],r[1])>.3)){MAP.setView([m.r[0],m.r[1]],Math.min(z+2,12));return true}
 DEPTH_TAPN++;SSTTAP++;   // a slow answer to an earlier tap must not replace this card
 const ll=L.latLng(m.r[0],m.r[1]),el=$("depthinfo"),ft=m.r[3]>0?m.r[3]:null;el.classList.remove("hint");
 if(DEPTHPIN)DEPTHPIN.setLatLng(ll);else DEPTHPIN=L.marker(ll,{icon:L.divIcon({className:"depthpin",iconSize:[12,12]}),interactive:false}).addTo(MAP);
 el.innerHTML=rigHTML(m);saveMySpotForm(ll,ft);$("myspotname").value=rigTitle(m.r).slice(0,40);structMore(ll,ft);return true}
// Temperature breaks (ocean.json sst_breaks): "lines" run with the warm water on their right; "sides" has, for each point,
// [cool °F, warm °F, miles between the two readings, compass bearing to the warm side]. Drawn as a red line (warm side)
// beside a blue one (cool side) on a white edge. Files from before "sides" are plain red lines.
const breakAge=t=>{const n=Math.floor((Date.now()-new Date(t))/864e5);return ovDate(t)+(n>=1?` (${n} day${n>1?"s":""} old)`:"")};
// ---- Words on the map for the water layers: how strong a break is, which day a color line was seen, temperatures. Each layer
// gives a function that lists its labels, most important first: {at: places it could go (screen px, best first), t: text or a function of
// the place, c: class, w: width}. None covers a pin, a name, the buttons or another label. ----
const WORDS={};let WORDS_G=null,wordsT=0,wordsN=0;
const wordsSoon=()=>{clearTimeout(wordsT);wordsT=setTimeout(wordsDraw,220)};
function mapWords(k,f){if(f)WORDS[k]=f;else delete WORDS[k];if(!WORDS_G){WORDS_G=L.layerGroup().addTo(MAP);MAP.on("moveend",wordsSoon)}wordsSoon()}
async function wordsDraw(){const me=++wordsN,all=[];for(const k of["breaks","color","weeds","sst"])if(WORDS[k])all.push(...await WORDS[k]());
 if(me!==wordsN)return;WORDS_G.clearLayers();depthNums();if(!all.length)return;const big=document.documentElement.classList.contains("boat")?1.2:1,o=MAP.getContainer().getBoundingClientRect(),
  used=[...document.querySelectorAll("#map .pin span,#map .nv-lab,#map .mlab span,#map .eddylab b,#mapcard .leaflet-bar,#mapcard .fab,#ovnote,#depthinfo,#main")].map(e=>{const r=e.getBoundingClientRect();return[r.left-o.left,r.top-o.top,r.right-o.left,r.bottom-o.top]}).filter(r=>r[2]>r[0]&&r[3]>r[1]),lines=[];   // temperatures keep off the lines too
 for(const l of all){const w=l.w*big/2+3,h=12*big,tmp=l.c==="wl-t";if(!tmp&&l.at.length>2)lines.push(...l.at);
  const p=l.at.find(p=>p.x>w&&p.y>h&&p.x<o.width-w&&p.y<o.height-h&&!used.some(r=>p.x+w>r[0]&&p.x-w<r[2]&&p.y+h>r[1]&&p.y-h<r[3])&&!(tmp&&lines.some(q=>Math.abs(q.x-p.x)<w+4&&Math.abs(q.y-p.y)<h)));if(!p)continue;
  used.push([p.x-w,p.y-h,p.x+w,p.y+h]);
  WORDS_G.addLayer(L.marker(MAP.containerPointToLatLng([p.x,p.y]),{interactive:false,keyboard:false,zIndexOffset:-2000,icon:L.divIcon({className:"wlab "+l.c,iconSize:[0,0],html:`<b>${typeof l.t==="function"?l.t(p):l.t}</b>`})}))}}
// Places along a line for its labels: a list for every "gap" pixels of it on screen, middle first. i: the line's nearest point
function lineSpots(l,gap){const out=[],s=MAP.getSize();let cur=[],len=0,a=null;
 l.forEach((p,i)=>{const b=MAP.latLngToContainerPoint(p);if(a){const d=a.distanceTo(b),n=Math.max(1,Math.ceil(d/14));
   for(let j=1;j<=n;j++){const x=a.x+(b.x-a.x)*j/n,y=a.y+(b.y-a.y)*j/n;if(x<0||y<0||x>s.x||y>s.y)continue;cur.push({x,y,i:j/n<.5?i-1:i});len+=d/n;if(len>=gap){out.push(cur);cur=[];len=0}}}a=b});
 if(len>gap/2||(!out.length&&len>46))out.push(cur);
 return out.map(c=>c.map((q,j)=>[Math.abs(j-c.length/2),q]).sort((x,y)=>x[0]-y[0]).map(x=>x[1]))}
let BreakLine=null;
function breakOverlay(d){
 const b=d.sst_breaks;if(!b)return{layer:null,note:"no satellite sea temperature from the last 10 days, so none are drawn"};
 const ls=(b.lines||[]).filter(l=>l.length>1);if(!ls.length)return{layer:null,note:`none strong enough to draw on ${ovDate(b.time)}. The water is about the same temperature all over`};
 const R=L.canvas({padding:.5}),sides=(b.sides||[]).length===b.lines.length?b.sides:null,mk=(w,c,off,op)=>new BreakLine(ls.map(colorSmooth),{renderer:R,color:c,weight:w,opacity:op,off,interactive:false});
 // a line shifted sideways by "off" screen pixels (+ is right of its direction), whatever the zoom
 BreakLine=BreakLine||L.Polyline.extend({_simplifyPoints(){L.Polyline.prototype._simplifyPoints.call(this);const o=this.options.off;if(!o)return;
  this._parts=this._parts.map(p=>p.map((q,i)=>{const a=p[Math.max(0,i-1)],z=p[Math.min(p.length-1,i+1)],x=z.x-a.x,y=z.y-a.y,n=Math.hypot(x,y)||1;return L.point(q.x-y/n*o,q.y+x/n*o)}))}});
 const g=L.layerGroup(sides?[mk(9,"#fff",0,.9),mk(3,OVCOL.breakcool,-1.5,1),mk(3,OVCOL.breaks,1.5,1)]:[mk(4.5,"#fff",0,.7),mk(2.5,OVCOL.breaks,0,1)]);
 g.brk={time:b.time,lines:b.lines,sides};
 if(sides){const say=s=>{const d=Math.round(s[1]-s[0]);return`${d<1?"Under 1":d}° break`};
  g.on("add",()=>mapWords("breaks",()=>b.lines.flatMap((l,n)=>lineSpots(l,330).map(at=>({at,t:p=>say(sides[n][p.i]),c:"wl-b",w:66})))));g.on("remove",()=>mapWords("breaks"))}
 const key=(c,t)=>`<span class="legendline" style="border-color:${c}"></span>${t}`,df=sides?sides.flatMap(s=>s.map(x=>x[1]-x[0])):[],
  lo=Math.max(1,Math.round(Math.min(...df))),hi=Math.max(1,Math.round(Math.max(...df)));
 return{layer:g,note:`${sides?`Temperature breaks: ${key(OVCOL.breaks,"warm side")} ${key(OVCOL.breakcool,"cool side")}, about ${lo<hi?`${lo} to ${hi}`:hi} °F apart`:key(OVCOL.breaks,"temperature breaks")}, ${breakAge(b.time)}. Tap a line for details`};
}
// The break within "px" screen pixels of a point: {d, la, lo, s: that place's "sides" entry}, or null
function breakNear(brk,p,px,toPx){
 let best=null;brk.lines.forEach((l,i)=>{let a=toPx(l[0]);for(let j=1;j<l.length;j++){const z=toPx(l[j]),x=z.x-a.x,y=z.y-a.y,t=Math.max(0,Math.min(1,((p.x-a.x)*x+(p.y-a.y)*y)/(x*x+y*y||1))),
   d=Math.hypot(a.x+t*x-p.x,a.y+t*y-p.y);if(d<=px&&(!best||d<best.d))best={d,la:l[j-1][0]+t*(l[j][0]-l[j-1][0]),lo:l[j-1][1]+t*(l[j][1]-l[j-1][1]),s:brk.sides&&brk.sides[i][t<.5?j-1:j]};a=z}});
 return best}
function breakText(h,time){
 const s=h.s,df=s?Math.round(s[1]-s[0]):0;
 return`<b>Temperature break${s?`: ${df<1?"under 1":"about "+df} °F`:""}</b>${s?` Warm side is ${dir8(s[3])}, near ${Math.round(s[1])} °F. Cool side is near ${Math.round(s[0])} °F, ${s[2]} miles across.`:""} ${passSay(h.la,h.lo)} Bait gathers along an edge like this and bigger fish hunt it. The line can be a few miles off, so watch your temperature gauge as you cross and look for a color change, a rip or floating weed. Satellite, ${breakAge(time)}.`}
// Adds the break under a tap to the tap's box
function breakTap(ll){
 const g=OVLAYER.breaks&&OVLAYER.breaks.layer,el=$("depthinfo");if(!g||!g.brk||!DEPTHPIN||!DEPTHPIN.getLatLng().equals(ll))return;
 const h=breakNear(g.brk,MAP.latLngToContainerPoint(ll),matchMedia("(pointer:coarse)").matches?22:12,q=>MAP.latLngToContainerPoint(q)),old=el.querySelector(".brk-tap");
 if(old)old.remove();if(h)el.insertAdjacentHTML("afterbegin",`<span class="brk-tap">${breakText(h,g.brk.time)}</span>`)}
// ---- Names and depths beside the rigs, reefs and launches, zoomed in. They give way to score pins, to every symbol and to
// the map's own names, and are laid out again each time the map stops. Plain elements, so the theme colors them (mapui.css).
const depthNums=()=>{const o=OVLAYER.depth;if(o&&o.layer.nums)o.layer.nums()};   // laid out again, clear of the other layers' words and marks
let SLAB=null,SLAB_T=0,LAUNCH_ON=null;   // LAUNCH_ON: the ramps drawn now, while that layer is on
const structNames=()=>{if(!SLAB_T&&MAP)SLAB_T=setTimeout(()=>{SLAB_T=0;structDraw()},40)};
const boxHit=(b,list)=>list.some(q=>b[0]<q[2]&&b[2]>q[0]&&b[1]<q[3]&&b[3]>q[1]);
// How far below a point a badge must hang to clear the score pins over it; 0 if none are
const pinDrop=(p,w,up,dn,pins)=>{const h=pins.filter(q=>boxHit([p.x-w,p.y-up,p.x+w,p.y+dn],[q]));return h.length?Math.round(Math.min(40,Math.max(8,...pins.filter(q=>boxHit([p.x-w,p.y,p.x+w,p.y+34],[q])).map(q=>q[3]-p.y+4)))):0};
function pinBoxes(){const o=[];for(const k in MK){const m=MK[k],c=m._icon&&MAP.hasLayer(m)&&m._icon.classList;if(!c)continue;const{x,y}=MAP.latLngToContainerPoint(m.getLatLng());
  if(/\b(mini|nv-dot|p-far)\b/.test(c))o.push([x-7,y-7,x+7,y+7]);else o.push([x-18,y-36,x+18,y+2],...(c.contains("p-best")?[[x-62,y,x+62,y+26]]:[]))}return o}
// What to write: [point, gap to the right, left and above or below, name, second line]
function structItems(z,at,full){
 const out=[],said=new Set(),sym=(p,r)=>full.push([p.x-r,p.y-r,p.x+r,p.y+r]);
 if(REEFS)for(const g of REEFS.marks){const p=at(g.la,g.lo),r=g.rs[0],n=g.rs.length,one=g.rs.every(x=>x.site===r.site),ds=g.rs.map(x=>x.depth).filter(Boolean),a=Math.min(...ds),b=Math.max(...ds);sym(p,11);if(n>1)full.push([p.x,p.y-8,p.x+26,p.y+10]);
  if(z<11||!one)continue;out.push([p,n>1?28:14,14,12,said.has(r.site)?"":r.name,ds.length?a===b?`${a} ft`:`${a}-${b} ft`:""]);said.add(r.site)}
 for(const l of LAUNCH_ON||[]){const p=at(l.la,l.lo);full.push(l.dn?[p.x-(l.r?16:26),p.y+l.dn-8,p.x+(l.r?16:26),p.y+l.dn+28]:[p.x-16,p.y-36,p.x+16,p.y+2]);if(z>=12&&l.r&&(l.r.n||l.r.w))out.push([L.point(p.x,p.y+(l.dn?l.dn+13:-18)),18,18,18,l.r.n||l.r.w,""])}
 if(RIGS_ON)for(const m of RIGS_ON.marks){const p=at(m.r[0],m.r[1]),n=rigName(m.r[2]);sym(p,7);if(z>=12&&m.r[4]!=="N"&&m.r[4]!=="X")out.push([p,11,11,9,n.nick||String(m.r[2]||"").replace(/ *\(.*/,""),m.r[3]>0?`${(+m.r[3]).toLocaleString()} ft`:""])}
 return out}
function structDraw(){
 const z=MAP.getZoom(),on=z>=11&&(RIGS_ON||REEFS||LAUNCH_ON);
 if(!SLAB){if(!on)return;const P=MAP.createPane("structnames");P.style.zIndex=560;P.style.pointerEvents="none";SLAB=L.DomUtil.create("div","slabs",P);SLAB.setAttribute("aria-hidden","true");
  MAP.on("zoomstart",()=>{SLAB.textContent=""})}
 if(!on){SLAB.textContent="";return}
 const S=MAP.getSize(),full=pinBoxes(),fs=document.documentElement.classList.contains("boat")?15:12.5,o=MAP.getContainer().getBoundingClientRect(),c=structDraw.c||(structDraw.c=document.createElement("canvas").getContext("2d"));
 if(MARSH_LAB){for(const d of MARSH_LAB._pool)if(!d._off){const r=d._s.getBoundingClientRect();full.push([r.left-o.left,r.top-o.top,r.right-o.left,r.bottom-o.top])}if(MARSH_GOT===1)setTimeout(structNames,900)}
 c.font=`600 ${fs}px ${getComputedStyle(document.documentElement).getPropertyValue("--font-ui")||"sans-serif"}`;let h="";
 for(const[p,r,l,v,a,b]of structItems(z,(la,lo)=>MAP.latLngToContainerPoint([la,lo]),full)){if(p.x<-60||p.y<-40||p.x>S.x+60||p.y>S.y+40)continue;
  for(const t of a&&b?[[a,b],[a]]:[[a||b]]){if(!t[0])break;const w=Math.max(...t.map(x=>c.measureText(x).width))+4,H=t.length*(fs+3),
    q=[[p.x+r,p.y-H/2,""],[p.x-l-w,p.y-H/2,"right"],[p.x-w/2,p.y+v,"center"],[p.x-w/2,p.y-v-H,"center"]].find(q=>!boxHit([q[0],q[1],q[0]+w,q[1]+H],full));
   if(!q)continue;full.push([q[0],q[1],q[0]+w,q[1]+H]);h+=`<span style="left:${Math.round(q[0])}px;top:${Math.round(q[1])}px;width:${Math.ceil(w)}px;text-align:${q[2]||"left"}">${esc(t[0])}${t[1]?`<i>${t[1]}</i>`:""}</span>`;break}}
 SLAB.innerHTML=h;depthNums();L.DomUtil.setPosition(SLAB,MAP.containerPointToLayerPoint([0,0]))}
// ---- Artificial reefs (reefs.json): a dome, teal for inshore and under 100 ft, navy for 100 ft and deeper. Ones too close
// to tell apart are drawn as one with a count; a tap on the map asks reefTap first, so other layers' taps still work.
const REEF_DEEP_FT=100;
// One row, [lat, lon, label, index into d.materials], in plain words. LDWF's labels read
// "Site, water or port: piece (depth ft) · LDWF inshore reef"; NOAA's are just "Name (depth ft)".
function reefInfo(row,d){
 const[la,lo,label,mi]=row,[a,src]=String(label||"").split(" · LDWF "),m=a.match(/^(.*?)(?: \((\d+) ft\))?$/),depth=m[2]?+m[2]:null,o={la,lo,depth,ldwf:src!=null};
 if(src==null){const n=m[1].replace(/^Spmid\b/i,"Large pyramid").replace(/^Pmid\b/i,"Pyramid").replace(/^SteelPmid\b/i,"Steel pyramid").replace(/^Eco\b/i,"Eco-reef")||"Artificial reef";
  const made=mi!=null&&(d.materials||[])[mi];
  return{...o,site:n,name:n,deep:depth>=REEF_DEEP_FT,kind:"Artificial reef",made:made?made.replace(/withsteel/,"with steel"):""}}
 const kind=src.replace(/ reef$/,""),i=m[1].indexOf(": "),head=i<0?m[1]:m[1].slice(0,i),piece=i<0?"":m[1].slice(i+2),c=head.indexOf(", "),site=c<0?head:head.slice(0,c),nm=(d.port_nm||{})[site];
 const rig=piece.match(/^([A-Z]{2}(?:-A)?-\d+[A-Z]?) ?"([^"']+)["']\s*(.*)$/);   // EI-286 "K" (Base): the block and platform it came from
 const made=rig?`Sunken oil or gas platform, ${rig[1]} ${rig[2]}${rig[3]?" "+rig[3].toLowerCase():""}`:/\bRCS\b/.test(piece)?"Recycled concrete structures"
  :/^(limestone|shell|reef balls|bridge rubble|concrete rubble)/i.test(piece)?piece[0]+piece.slice(1).toLowerCase().replace(/- site/,", site"):piece?`Listed as ${piece}`:"";
 return{...o,site,name:site,rig:!!rig,deep:kind==="offshore"||depth>=REEF_DEEP_FT,where:c<0?"":head.slice(c+2),nm:nm||null,
  kind:kind==="offshore"?"Offshore reef":kind==="nearshore"?"Nearshore reef":kind==="inshore"?"Inshore reef":"Artificial reef",made}}
// Fish usually found on a reef this deep: a rough guide, the same depths the scores use where they have them
const REEF_FISH=[["sheepshead",25,100],["speckled trout",25,45],["red snapper",45,400],["mangrove snapper",30,350],["cobia",30,300],["triggerfish",60,300],["amberjack",70,600],["grouper",150,1000]];
function reefFish(x){
 if(x.depth==null&&x.deep)return"";
 if(x.depth==null||x.depth<25)return"speckled trout, redfish, flounder, sheepshead and black drum";
 const f=REEF_FISH.filter(([,lo,hi])=>x.depth>=lo&&x.depth<=hi).map(r=>r[0]);if(x.depth>=300)f.push("tuna and wahoo passing by");
 return f.length>1?f.slice(0,-1).join(", ")+" and "+f[f.length-1]:f[0]||""}
// Groups reefs whose symbols would overlap: pts are [x, y] in screen pixels at this zoom. Returns lists of indexes.
function reefGroups(pts,px){
 const cell=new Map(),out=[];
 pts.forEach(([x,y],i)=>{const cx=Math.floor(x/px),cy=Math.floor(y/px);let hit=null,best=px*px;
  for(let a=-1;a<=1;a++)for(let b=-1;b<=1;b++)for(const g of cell.get((cx+a)+"/"+(cy+b))||[]){const q=(g.x-x)**2+(g.y-y)**2;if(q<best){best=q;hit=g}}
  if(hit){hit.ix.push(i);return}
  const g={x,y,ix:[i]},k=cx+"/"+cy;if(!cell.has(k))cell.set(k,[]);cell.get(k).push(g);out.push(g)});
 return out.map(g=>g.ix)}
const REEF_DOME="M1 15A9 12 0 0 1 19 15Z",REEF_HOLES=[[6.2,11.4],[10,7.4],[13.8,11.4]],reefCols=deep=>deep?["#0f3557","#0f3557","#7ff0e4"]:[OVCOL.reef,"#06302f","#06302f"];
const reefKey=deep=>{const[f,s,h]=reefCols(deep);return`<svg viewBox="-1 0 22 17" width="20" height="15" aria-hidden="true" style="vertical-align:-3px;margin:0 3px 0 6px"><path d="${REEF_DOME}" fill="${f}" stroke="#fff" stroke-width="4" stroke-linejoin="round"/><path d="${REEF_DOME}" fill="${f}" stroke="${s}" stroke-width="1.5" stroke-linejoin="round"/>${REEF_HOLES.map(([x,y])=>`<circle cx="${x}" cy="${y}" r="1.7" fill="${h}"/>`).join("")}</svg>`};
const ReefMark=HAS_L&&L.CircleMarker.extend({_updatePath(){
 const r=this._renderer,g=r._ctx,o=this.options,p=this._point;if(!r._drawing||!p||this._empty())return;
 const[f,s,h]=reefCols(o.deep),path=new Path2D(REEF_DOME);
 g.save();g.globalAlpha=1;g.setLineDash([]);g.translate(p.x,p.y);g.scale(o.size,o.size);g.translate(-10,-9);g.lineJoin="round";
 if(o.sel){g.lineWidth=10;g.strokeStyle="#ffb400";g.stroke(path)}
 g.lineWidth=4;g.strokeStyle="#fff";g.stroke(path);g.fillStyle=f;g.fill(path);g.lineWidth=1.5;g.strokeStyle=s;g.stroke(path);
 g.fillStyle=h;for(const[x,y]of REEF_HOLES){g.beginPath();g.arc(x,y,1.7,0,7);g.fill()}
 g.restore();
 if(o.n>1){g.save();g.globalAlpha=1;g.setLineDash([]);g.font="700 11px system-ui,sans-serif";g.textBaseline="middle";g.lineJoin="round";g.lineWidth=3.5;g.strokeStyle="#fff";g.fillStyle="#0f3557";
  const x=p.x+10*o.size+2;g.strokeText(o.n,x,p.y+2);g.fillText(o.n,x,p.y+2);g.restore()}}});
let REEFS=null;   // while the layer is on: {marks: the groups drawn now, lay, sel: the reef the box is about}
const ReefLayer=HAS_L&&L.LayerGroup.extend({
 onAdd(map){L.LayerGroup.prototype.onAdd.call(this,map);this._rr=L.canvas({padding:.3});this._tip=L.tooltip({direction:"top",offset:[0,-8]});
  REEFS={marks:[],lay:this,sel:null};map.on("moveend",this.draw,this);map.on("mousemove",this.hover,this);this.draw()},
 onRemove(map){map.off("moveend",this.draw,this);map.off("mousemove",this.hover,this);this._tip.remove();map.getContainer().style.cursor="";
  L.LayerGroup.prototype.onRemove.call(this,map);this.clearLayers();this._rr.remove();this._z=null;REEFS=null;structNames()},
 // Grouped once per zoom (so a drag doesn't reshuffle them); only what's near the screen is drawn
 draw(){const map=this._map;if(!map)return;const z=map.getZoom(),ls=this.list;
  if(this._z!==z){this._z=z;this._tip.remove();
   this._gr=reefGroups(ls.map(r=>{const p=map.project([r.la,r.lo],z);return[p.x,p.y]}),32).map(ix=>{const rs=ix.map(i=>ls[i]);
    return{rs,la:rs[0].la,lo:rs[0].lo,deep:rs.filter(r=>r.deep).length*2>rs.length}})}
  this.clearLayers();const b=map.getBounds().pad(.3);REEFS.marks=this._gr.filter(g=>b.contains([g.la,g.lo]));
  for(const g of REEFS.marks)this.addLayer(new ReefMark([g.la,g.lo],{renderer:this._rr,radius:36,weight:0,interactive:false,deep:g.deep,sel:g.rs.includes(REEFS.sel),n:g.rs.length,size:g.rs.length>1?1.05:.9}));
  structNames();if(this._rr._container)this._rr._container.style.pointerEvents="none"},      // taps go through to the layers below and the map
 hover(e){const t=e.originalEvent&&e.originalEvent.target,g=!(t&&t.closest&&t.closest(".leaflet-marker-icon,.leaflet-control"))&&matchMedia("(hover:hover)").matches&&reefAt(e.containerPoint,11);
  if(g===this._hov)return;this._hov=g;this._map.getContainer().style.cursor=g?"pointer":"";
  if(!g){this._tip.remove();return}
  this._tip.setLatLng([g.la,g.lo]).setContent(esc(reefTitle(g.rs))).addTo(this._map)}});
function reefTitle(rs){
 if(rs.length===1)return rs[0].name;
 const sites=new Set(rs.map(r=>r.site)).size;return sites===1?`${rs[0].site}: ${rs.length} ${rs.every(r=>r.rig)?"sunken platforms":"structures"}`:`${rs.length} reefs close together`}
function reefOverlay(d){
 const list=(d.reefs||[]).filter(r=>Array.isArray(r)&&isFinite(r[0])&&isFinite(r[1])).map(r=>reefInfo(r,d));if(!list.length)return{layer:null,note:"no locations loaded"};
 const lay=new ReefLayer();lay.list=list;
 const when=d.ldwf&&new Date(d.ldwf+"T12:00:00Z").toLocaleDateString([],{timeZone:CT_TZ,month:"short",year:"numeric"});
 return{layer:lay,note:`Artificial reefs:${reefKey(false)}inshore or under ${REEF_DEEP_FT} ft${reefKey(true)}${REEF_DEEP_FT} ft or deeper. A number means that many close together. ${when?`From LDWF's list (${when}) and NOAA's.`:"From NOAA's list."}`}}
// The reef (or group) drawn nearest a screen point, within px; a group's number, to its right, counts too
function reefAt(pt,px){
 if(!REEFS||!MAP)return null;let best=null,bd=px;
 for(const g of REEFS.marks){const p=MAP.latLngToContainerPoint([g.la,g.lo]),dx=pt.x-p.x,d=Math.hypot(g.rs.length>1&&dx>0?Math.max(0,dx-16):dx,pt.y-p.y);if(d<=bd){bd=d;best=g}}
 return best}
// A map tap: true if it was on a reef. Different reefs close together: zoom in. One reef, or one site's pieces: say what it is.
function reefTap(pt){
 const g=reefAt(pt,isPhoneLayout()?22:16);if(!g){if(REEFS&&REEFS.sel){REEFS.sel=null;REEFS.lay.draw()}return false}
 const z=MAP.getZoom(),mz=Math.min(16,MAP.getMaxZoom()),zoomTo=()=>{const b=L.latLngBounds(g.rs.map(r=>[r.la,r.lo]));MAP.setView(b.getCenter(),Math.min(mz,Math.max(z+2,MAP.getBoundsZoom(b.pad(.3)))))};
 if(g.rs.length>1&&new Set(g.rs.map(r=>r.site)).size>1&&z<mz){zoomTo();return true}
 DEPTH_TAPN++;SSTTAP++;   // a slow answer to an earlier tap must not replace this card
 // The group's symbol sits on its first reef, so that's the position given. An amber edge marks it in place of the tap dot.
 const r=g.rs[0],many=g.rs.length>1,ll=L.latLng(r.la,r.lo),el=$("depthinfo"),fish=reefFish(r);
 if(DEPTHPIN){DEPTHPIN.remove();DEPTHPIN=null}REEFS.sel=r;REEFS.lay.draw();
 const line=[r.kind,r.depth!=null?`about ${r.depth} ft of water`:"depth not listed",r.nm?`${r.nm} nautical miles from ${r.where}`:r.where].filter(Boolean).join(" · ");
 el.classList.remove("hint");
 el.innerHTML=`<b class="dnow">${esc(many?reefTitle(g.rs):r.name)}</b><span class="dsrc">${esc(line)}</span>${!many&&r.made?`<span class="dsrc">${esc(r.made)}</span>`:""}${r.kind==="Inshore reef"?"":`<span class="dsrc">${esc(rigRun(r.la,r.lo))} in a straight line.${passRun(r.la,r.lo)}</span>`}
  ${fish?`<span class="dsrc">Fish to expect${r.depth!=null?" this deep":""}: ${esc(fish)}. Check what's in season.</span>`:""}
  <span class="dsrc" id="smore"></span><span class="reefbtns"><span class="dpos">${many?"The marked one: ":""}${esc(`${dm(r.la,"N","S")}, ${dm(r.lo,"E","W")} (${r.la.toFixed(5)}, ${r.lo.toFixed(5)})`)}</span>
  ${gpsBtn(r.la,r.lo)}${many&&z<mz?`<button type="button" class="t" id="reefzoom">Zoom in to each</button>`:""}</span>
  <span class="dsrc">From ${r.ldwf?"LDWF's":"NOAA's"} reef list. Reefs can shift or bury, so check your depth finder. Not for navigation.</span>`;
 if($("reefzoom"))$("reefzoom").onclick=zoomTo;
 saveMySpotForm(ll,r.depth);const nm=$("myspotname");if(nm)nm.value=r.name.slice(0,40);structMore(ll,r.depth);
 return true}
// ---- Loop Current and eddies (ocean.json "ssh"): sea height contours. Warm water stands high and turns clockwise, cold
// water sits low and turns counterclockwise. warm_kt / cold_kt (current along each line, in knots) and week (where the
// eddies were a week before) came later: everything works without them.
// Only deep water counts: over the shelf the same contours are wind and tide, not eddies. This is the 200 m line, roughly.
const SSH_DEEP=[[29.8,-87.1],[29.4,-87.5],[29.2,-88.5],[28.6,-89.3],[28.7,-89.9],[28.3,-89.9],[28.1,-90.2],[27.9,-91.7],[28,-92.8],[27.7,-93.5],[27.9,-95.1],[27.4,-96.2],[26.3,-96.3],[23.8,-97.3],[22.6,-97.5],[20.5,-96.6],[18.9,-95.4],[18.7,-94.3],[20,-92.2],[22.1,-92.3],[22.6,-90.4],[23.9,-88.7],[22.9,-87.1],[21.5,-86.4],[21.8,-84.5],[23.2,-82.5],[24.4,-82],[24.8,-84],[27.9,-84.8],[29.2,-86]];
const SSH_PASSES=[["South Pass",28.99,-89.14],["Southwest Pass",28.9,-89.43],["Grand Isle",29.27,-89.95],["Port Fourchon",29.08,-90.2],["Cocodrie",29.08,-90.58],["Freshwater City",29.53,-92.31],["Cameron",29.76,-93.34]];
const SSH_MIN_MI=30,SSH_NEAR_MI=100,SSH_MAX_DAYS=10,SSH_EDGE_MI=10;   // satellites can't see smaller eddies, or place an edge closer than about 10 miles
const SSH_NAME={loop:"Loop Current",warm:"warm eddy",cold:"cold eddy"};
const sshXY=(la,lo,la0,lo0)=>[(lo-lo0)*69.1*Math.cos(la0*Math.PI/180),(la-la0)*69.1];   // miles east and north of a point
const sshDir=(x,y)=>["N","NE","E","SE","S","SW","W","NW"][Math.round((Math.atan2(x,y)*180/Math.PI+360)%360/45)%8];
const sshWhat=s=>(s.t==="loop"?"the ":"a ")+(s.part?`patch of ${s.t} water along the shelf`:SSH_NAME[s.t]);
// [{t: "loop" | "warm" | "cold", line (in the direction the water runs), kt, c: centre, mi: miles across, moved}]. A patch
// of warm or cold water that runs up on the shelf isn't a whole eddy: {t, line, kt, part: true, ring}, its deep-water edge only
function sshShapes(h){
 const out=[];
 for(const t of["warm","cold"])(h[t]||[]).forEach((l,n)=>{
  if(!Array.isArray(l)||l.length<3)return;
  let kt=(h[t+"_kt"]||[])[n];if(!Array.isArray(kt)||kt.length!==l.length)kt=null;
  const a=l[0],b=l[l.length-1],flip=()=>{l=l.slice().reverse();kt=kt&&kt.slice().reverse()};
  if(a[0]!==b[0]||a[1]!==b[1]){                       // open: only the Loop Current, in by Yucatan and out past Florida
   const w=a[1]<b[1]?a:b,e=w===a?b:a;
   if(t==="warm"&&w[1]>-89&&w[1]<-84&&w[0]<23&&e[1]>-84.5){if(w!==a)flip();out.push({t:"loop",line:l,kt});return}
   if(inRing(...a,SSH_DEEP)||inRing(...b,SSH_DEEP))return}   // otherwise it ends at the coast, which closes it
  let A=0,x=0,y=0;const[la0,lo0]=a;
  for(let i=1;i<=l.length;i++){const[x1,y1]=sshXY(...l[i-1],la0,lo0),[x2,y2]=sshXY(...l[i%l.length],la0,lo0),q=x1*y2-x2*y1;A+=q/2;x+=(x1+x2)*q;y+=(y1+y2)*q}
  if(!A)return;const c=[la0+y/(6*A)/69.1,lo0+x/(6*A)/69.1/Math.cos(la0*Math.PI/180)],mi=2*Math.sqrt(Math.abs(A)/Math.PI);
  if(mi<SSH_MIN_MI)return;
  if((A>0)===(t==="warm"))flip();
  const deep=l.map(p=>inRing(...p,SSH_DEEP));
  if(a[0]!==b[0]||a[1]!==b[1]||!inRing(...c,SSH_DEEP)||deep.filter(Boolean).length<l.length/2){
   for(let i=0,j;i<l.length;i=j+1){for(j=i;j<l.length&&deep[j];)j++;
    // a line that only follows the shelf edge is shelf water, so the patch has to reach well out past it
    if(l.slice(i,j).some(p=>eddyEdge({line:[...SSH_DEEP,SSH_DEEP[0]]},...p).mi>=2*SSH_MIN_MI))out.push({t,line:l.slice(i,j),kt:kt&&kt.slice(i,j),part:true,ring:l})}
   return}
  const s={t,line:l,kt,c,mi},wk=h.week&&(h.week[t]||[]).map(w=>({w,d:milesJS(c[0],c[1],w[0],w[1])})).filter(o=>o.d<80&&o.w[2]>mi*.67&&o.w[2]<mi*1.5).sort((p,q)=>p.d-q.d)[0];
  if(wk)s.moved={mi:wk.d,dir:sshDir(...sshXY(c[0],c[1],wk.w[0],wk.w[1]))};
  out.push(s)});
 return out}
// The nearest point of a shape's edge: {mi, dir (from the point to it), kt, to (the way the water runs there)}
function eddyEdge(s,la,lo){
 let best=null;const P=s.line.map(p=>sshXY(p[0],p[1],la,lo));
 for(let i=1;i<P.length;i++){const[x1,y1]=P[i-1],dx=P[i][0]-x1,dy=P[i][1]-y1,f=Math.max(0,Math.min(1,-(x1*dx+y1*dy)/(dx*dx+dy*dy||1))),x=x1+f*dx,y=y1+f*dy,mi=Math.hypot(x,y);
  if(!best||mi<best.mi)best={mi,dir:sshDir(x,y),kt:s.kt?s.kt[i]:null,to:sshDir(dx,dy)}}
 return best}
// The shape whose edge comes closest to a Louisiana pass: {s, mi, pass}
function sshNearest(shapes){let b=null;for(const s of shapes)for(const[pass,la,lo]of SSH_PASSES){const mi=eddyEdge(s,la,lo).mi;if(!b||mi<b.mi)b={s,mi,pass}}return b}
const sshMi=m=>m<20?Math.round(m):Math.round(m/5)*5;
// What the layer says about a tapped point in deep water, or "" (on the shelf, or the layer is off)
function sshTap(shapes,la,lo){
 if(!shapes.length||!inRing(la,lo,SSH_DEEP))return"";
 const inn=shapes.find(s=>s.t!=="loop"&&inRing(la,lo,s.ring||s.line));
 const near=shapes.map(s=>({s,e:eddyEdge(s,la,lo)})).sort((a,b)=>a.e.mi-b.e.mi)[0],s=inn&&near.e.mi>SSH_EDGE_MI?inn:near.s,e=eddyEdge(s,la,lo),on=e.mi<=SSH_EDGE_MI;
 const nm=sshWhat(s),far=sshNearest([s]);
 const size=s.c?`It's about ${sshMi(s.mi)} miles across and turns ${s.t==="warm"?"clockwise":"counterclockwise"}`+
   (s.moved?s.moved.mi>=10?`, and moved about ${sshMi(s.moved.mi)} miles ${s.moved.dir} in the last week`:", and hasn't moved much in a week":"")+". ":"";
 const close=`Its closest edge to Louisiana is about ${sshMi(far.mi)} miles from ${far.pass}.`;
 if(on)return`On the edge of ${nm} (give or take 10 miles). ${e.kt!=null?`Current about ${e.kt.toFixed(1)} knots, running`:"Current runs"} ${e.to}. Bait piles up along edges like this, and tuna, marlin, wahoo and mahi follow it. ${size}${close}`;
 if(s===inn)return`Inside ${nm}. Tuna, marlin and wahoo are more often along its edge than in the middle: nearest edge about ${sshMi(e.mi)} miles ${e.dir}. ${size}${close}`;
 return`Nearest eddy or Loop Current edge: ${nm}, about ${sshMi(e.mi)} miles ${e.dir} of here. ${close}`}
function sshNote(shapes,day,age){
 const b=sshNearest(shapes),has=t=>shapes.some(s=>s.t===t),key=(t,col,tx,st="")=>has(t)?`<span class="legendline" style="border-color:${col}${st}"></span>${tx} `:"";
 const mi=sshMi(b.mi),nm=sshWhat(b.s);
 return key("loop",OVCOL.warm,"Loop Current",";border-top-width:6px")+key("warm",OVCOL.warm,"warm eddy ↻")+key("cold",OVCOL.cold,"cold eddy ↺",";border-top-style:dashed")+
  `(arrows: current) · ${mi>SSH_NEAR_MI?`No edge within ${SSH_NEAR_MI} miles of our passes; the nearest is`:"Nearest edge:"} ${nm}, about ${mi} miles from ${b.pass} · ${day}${age>=4?` (${age} days old, so edges may have moved)`:""}`}
function sshOverlay(d,now=Date.now()){
 const h=d.ssh,t=h&&new Date(h.time),age=h?Math.floor((now-t)/864e5):NaN;
 if(!(age<=SSH_MAX_DAYS))return{layer:null,note:`no satellite sea height map from the last ${SSH_MAX_DAYS} days`};
 const day=t.toLocaleDateString([],{timeZone:"UTC",month:"short",day:"numeric"}),shapes=sshShapes(h);   // a whole UTC day, so its own date, not ours
 if(!shapes.length)return{layer:null,note:`no eddies or Loop Current edge found in deep water on ${day}`};
 // SVG, not canvas: it lets taps through to the rigs, reefs and weed under it
 const R=L.svg({padding:.5}),marks=L.layerGroup(),g=L.layerGroup();
 for(const s of shapes){const col=s.t==="cold"?OVCOL.cold:OVCOL.warm,o={renderer:R,interactive:false,smoothFactor:1};
  g.addLayer(L.polyline(s.line,{...o,color:"#fff",weight:s.t==="loop"?8:6,opacity:.75,fill:!!s.c,fillColor:col,fillOpacity:.1}));
  g.addLayer(L.polyline(s.line,{...o,color:col,weight:s.t==="loop"?5:3,opacity:1,dashArray:s.t==="cold"?"7 6":null}))}
 g.addLayer(marks);
 const draw=()=>{if(MAP)sshMarks(shapes,marks)};
 g.on("add",()=>{MAP.on("moveend",draw);draw()});g.on("remove",()=>MAP.off("moveend",draw));
 return{layer:g,shapes,note:sshNote(shapes,day,age)}}
// Arrowheads about every 80 px along the lines (bigger where the current is faster) and a name in each eddy, on screen only
function sshMarks(shapes,marks){
 marks.clearLayers();const view=MAP.getBounds().pad(.1),px=p=>MAP.project(p),
  add=(p,html,cls)=>marks.addLayer(L.marker(p,{interactive:false,keyboard:false,zIndexOffset:-2000,icon:L.divIcon({className:cls,iconSize:[0,0],html})}));
 for(const s of shapes){const P=s.line.map(px),col=s.t==="cold"?OVCOL.cold:OVCOL.warm;
  let len=0;for(let i=1;i<P.length;i++)len+=P[i].distanceTo(P[i-1]);
  if(len>60){const gap=len/Math.max(3,Math.round(len/80));let next=gap/2,at=0;
   for(let i=1;i<P.length;i++){const a=P[i-1],b=P[i],d=b.distanceTo(a);
    for(;next<=at+d;next+=gap){const p=MAP.unproject(a.add(b.subtract(a).multiplyBy((next-at)/(d||1))));if(!view.contains(p))continue;
     const kt=s.kt&&s.kt[i],z=Math.round(kt==null?15:Math.max(11,Math.min(22,10+kt*5)));
     add(p,`<svg width="${z}" height="${z}" viewBox="-8 -8 16 16" aria-hidden="true"><path transform="rotate(${Math.round(Math.atan2(b.y-a.y,b.x-a.x)*180/Math.PI)})" d="M7 0L-5 -6L-2 0L-5 6Z" fill="${col}" stroke="#fff" stroke-width="1.6"/></svg>`,"eddyarr")}
    at+=d}}
  const w=s.c?s.mi*MAP.project([s.c[0]+1/69.1,s.c[1]]).distanceTo(px(s.c)):0,seen=s.line.filter(p=>MAP.getBounds().pad(-.12).contains(p)),at=s.c||seen[seen.length>>1]||s.line[s.line.length>>1],kt=s.kt?Math.max(...s.kt):0;
  if((s.c?w>=44:s.t==="loop"&&len>=200)&&view.contains(at))add(at,`<b class="${s.t}">${s.t==="loop"?"Loop Current":w>=84?s.t==="warm"?"Warm eddy ↻":"Cold eddy ↺":s.t==="warm"?"Warm":"Cold"}${kt&&(w>=84||s.t==="loop")?`<small>up to ${kt.toFixed(1)} kt</small>`:""}</b>`,"eddylab")}}
// The same words for a tap on the map, when the layer is on
const sshAt=ll=>OVLAYER.ssh&&OVLAYER.ssh.shapes?sshTap(OVLAYER.ssh.shapes,ll.lat,ll.lng):"";
// ---- Boat launches: OpenStreetMap's public ramps (launches.json) plus the three it lacks ----
const LAUNCH_NOT=/\b(coast guard|uscg|navy|naval|military|air force|army|national guard|police|sheriff|fire department|seaplane|taxiway|mardi gras pass)\b/i;   // same as NOT_PUBLIC in oc_ingest/places.py
const LAUNCH_EXTRA=[[29.11503,-90.19116,"Irvin P. Melancon public boat launch","free"],[29.2473,-90.21011,"Leeville public boat launch","free"],[29.68504,-90.1017,"Joe's Landing",""]];   // same as EXTRA_RAMPS there (tests/check_launches.js compares them)
const launchNoName=n=>!n||/^(public )?boat (launch|ramps?)$/i.test(n);
// The file's rows as [{la,lo,n,fee,more,yr,extra}] (files before Jan 2027 have no more or yr): no military or seaplane ramps, our three added unless they've since
// been mapped, and one marker where the same ramp was mapped twice (within about 160 ft), keeping the one with a name
const launchName=r=>r.n||(r.w?`Boat launch near ${r.w}`:"Public boat launch");
function launchList(d){
 const rows=(d&&Array.isArray(d.launches)?d.launches:[]).filter(x=>Array.isArray(x)&&isFinite(x[0])&&isFinite(x[1])&&!LAUNCH_NOT.test(x[2]||""));
 if(!rows.length)return[];
 const near=(a,la,lo,mi)=>Math.abs(a[0]-la)<.01&&milesJS(a[0],a[1],la,lo)<mi;
 const all=rows.map(([la,lo,n,fee,more,yr,w])=>({la,lo,w:w||"",n:launchNoName(n)?"":String(n),fee:fee||"",more:more||"",yr:+yr||0,extra:false}))
  .concat(LAUNCH_EXTRA.filter(e=>!rows.some(r=>near(r,e[0],e[1],.5))).map(([la,lo,n,fee])=>({la,lo,n,fee,more:"",yr:0,extra:true})));
 all.sort((a,b)=>(b.n?1:0)-(a.n?1:0));
 const out=[];
 for(const r of all){const o=out.find(o=>near([o.la,o.lo],r.la,r.lo,.03)&&(!r.n||r.n===o.n));
  if(o){o.fee=o.fee||r.fee;o.more=o.more||r.more}else out.push(r)}
 return out}
// Ramps that would overlap on the screen at this zoom, as [{la,lo,m:[ramps]}]; from zoom 14 every ramp stands alone
function launchGroups(list,z){
 if(z>=14)return list.map(r=>({la:r.la,lo:r.lo,m:[r]}));
 const reach=z<=8?62:z<=10?48:34,k=256*2**z,px=r=>{const t=Math.sin(r.la*Math.PI/180);return[(r.lo+180)/360*k,(.5-Math.log((1+t)/(1-t))/(4*Math.PI))*k]},out=[];
 for(const r of list){const[x,y]=px(r),g=out.find(g=>Math.abs(g.x-x)<reach&&Math.abs(g.y-y)<reach*.7);
  if(g)g.m.push(r);else out.push({x,y,m:[r]})}
 return out.map(g=>({la:g.m.reduce((a,r)=>a+r.la,0)/g.m.length,lo:g.m.reduce((a,r)=>a+r.lo,0)/g.m.length,m:g.m}))}
const LAUNCH_SVG='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8.2 2.6 10.9 3.3 10.5 5.3 20.8 8.100C20 11 17.8 12.6 14.9 11.800L4.2 8.9 5.2 3.9 7.7 4.600z" fill="currentColor"/><path d="M2 11.6 14.5 16.400M11 21q1.700-2 3.5 0t3.5 0 3.5 0" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"/><circle cx="9.5" cy="12.4" r="1.9" fill="currentColor"/></svg>';
const launchMi=m=>m<1?"Under 1 mile":`About ${Math.round(m)} mile${Math.round(m)===1?"":"s"}`;
// What a tapped ramp says. Only what the lists say: no fee, lanes or parking listed means we say so.
function launchHTML(r){
 const by=(l,lim)=>l.map(t=>({t,mi:milesJS(t.lat,t.lon,r.la,r.lo)})).filter(x=>x.mi<=lim).sort((a,b)=>a.mi-b.mi)[0];
 const town=by(TOWNS,40),home=homeTown(),hm=home&&milesJS(home.lat,home.lon,r.la,r.lo),spot=DATA&&by((DATA.spots||[]).filter(s=>s.lat!=null&&s.zone!=="offshore"),15);
 const dir=town&&town.mi>=1?["north","northeast","east","southeast","south","southwest","west","northwest"][Math.round(Math.atan2((r.lo-town.t.lon)*Math.cos(r.la*Math.PI/180),r.la-town.t.lat)/Math.PI*4+8)%8]:"";
 const paddle=/\b(kayak|canoe|paddle|blueway)\b/i.test(r.n+" "+r.more);
 const where=!town?"":town.mi<1?`In or near ${town.t.n}`:`${launchMi(town.mi)} ${dir} of ${town.t.n}`;
 return`<b>${esc(launchName(r))}</b>${r.n||r.w?"":'<div class="lnote">No name on the map we use</div>'}
 ${where?`<div>${esc(where)}</div>`:""}${home&&(!town||home.k!==town.t.k)&&hm<=150?`<div>${launchMi(hm)} from ${esc(home.n)}, straight line</div>`:""}
 <div>${r.fee==="free"?"<strong>Free</strong> to launch":r.fee==="fee"?"<strong>Charges a fee</strong>":/\bpay\b/i.test(r.more)?"":"Fee not listed"}${r.more?(r.fee||!/\bpay\b/i.test(r.more)?" · ":"")+esc(r.more):""}</div>
 ${paddle?"<div>Looks like a kayak or canoe launch: it may not take a trailer.</div>":""}
 <div class="lbtn"><a class="lgo" href="https://www.google.com/maps/dir/?api=1&destination=${(+r.la).toFixed(5)},${(+r.lo).toFixed(5)}" target="_blank" rel="noopener">Directions</a>${spot?`<button type="button" class="lsp" data-lspot="${esc(spot.t.id)}">Nearest spot: ${esc(spot.t.name)}, ${spot.mi<1?"under 1":Math.round(spot.mi)} mi</button>`:""}${gpsBtn(r.la,r.lo)}</div>
 <div class="lnote">${dm(r.la,"N","S")}, ${dm(r.lo,"E","W")}<br>${r.extra?"From a public ramp list, checked Jan 2027.":`Mapped by OpenStreetMap volunteers${r.yr?`, last edited in ${r.yr}`:""}.`} Ramps close and storms damage them: check before you tow.</div>`}
function launchOpen(r){
 const el=document.createElement("div");el.className="lpop";el.innerHTML=launchHTML(r);
 const b=el.querySelector("[data-lspot]");if(b)b.onclick=()=>{MAP.closePopup();const m=MK[b.dataset.lspot];if(m)m.fire("click")};
 const phone=matchMedia("(max-width:899px)").matches;
 L.popup({maxWidth:270,offset:[0,-22],...(phone?{autoPanPaddingTopLeft:[12,document.documentElement.classList.contains("boat")?250:200],autoPanPaddingBottomRight:[12,document.body.classList.contains("mapfull")?100:20]}:{autoPanPaddingTopLeft:[440,80],autoPanPaddingBottomRight:[130,20]})}).setLatLng([r.la,r.lo]).setContent(el).openOn(MAP)}
function launchOverlay(d){
 const list=launchList(d);
 if(!list.length){delete OVDATA[OVF.launches];return{layer:null,note:"the list didn't load. Check your signal, then turn this layer off and on again."}}   // not kept, so turning it on again tries again
 const day=ovDate(d.generated),old=Date.now()-Date.parse(d.generated)>45*864e5,layer=L.layerGroup(),byZoom={};let on={};
 // Only the ramps on the screen (and a little past it) are drawn, and ones already there stay put
 const draw=()=>{if(!layer._map)return;const z=Math.round(MAP.getZoom()),box=MAP.getBounds().pad(.15),next={},pins=pinBoxes();LAUNCH_ON=[];
  for(const g of byZoom[z]||(byZoom[z]=launchGroups(list,z))){if(!box.contains([g.la,g.lo]))continue;
   const n=g.m.length,p=MAP.latLngToContainerPoint([g.la,g.lo]),w=n>1?24:15,dn=pinDrop(p,w,n>1?14:34,n>1?14:2,pins),id=`${g.la},${g.lo},${n},${dn}`;   // dn: a score pin is in the way, so the badge hangs this far below
   LAUNCH_ON.push({la:g.la,lo:g.lo,r:n>1?null:g.m[0],dn});if(on[id]){next[id]=on[id];delete on[id];continue}
   const r=g.m[0],say=n>1?`${n} boat launches here: tap to zoom in`:`Boat launch${r.n?": "+r.n:""}`;
   const m=L.marker([g.la,g.lo],{title:say,alt:say,riseOnHover:true,zIndexOffset:-1500,icon:L.divIcon({className:"lpin"+(n>1?" many":"")+(dn?" dn":""),iconSize:[0,0],html:`<span${dn?` style="--dn:${dn}px"`:""}>${LAUNCH_SVG}${n>1?n:""}</span>`})});
   m.on("click",()=>{if(n===1)return launchOpen(r);
    const b=L.latLngBounds(g.m.map(x=>[x.la,x.lo]));phone=matchMedia("(max-width:899px)").matches,pad=phone?[[60,100],[60,170]]:[[460,80],[140,80]];
    if(Math.min(14,MAP.getBoundsZoom(b,false,L.point(pad[0]).add(pad[1])))>MAP.getZoom())MAP.fitBounds(b,{paddingTopLeft:pad[0],paddingBottomRight:pad[1],maxZoom:14});
    else MAP.setView(b.getCenter(),MAP.getZoom()+1)});
   next[id]=m;layer.addLayer(m);const e=m.getElement();if(e)e.setAttribute("aria-label",say)}
  for(const id in on)layer.removeLayer(on[id]);on=next;structNames()};
 layer.on("add",()=>{MAP.on("moveend",draw);draw()});layer.on("remove",()=>{MAP.off("moveend",draw);LAUNCH_ON=null;structNames()});
 return{layer,note:`<span class="lkey">${LAUNCH_SVG}</span>public boat launches (${list.length.toLocaleString()} in all; a number means that many close together). Tap one for directions. ${day?`List from ${esc(day)}${old?", so it may be out of date":""}. `:""}© OpenStreetMap contributors`}}
// Weedlines: the hourly job's weed map (ocean.json sargassum.map, see weed_map in oc_ingest/features.py). Marks are runs of
// satellite pixels about a mile across: [row, col, length, ...] counted from lat0, lon0. Drawn as tiles, so a phone only paints
// what's on screen and taps go through to the map, where weedTap adds a line about the nearest mark.
const WEED_MAX_D=10,WEED_CLEAR=8;   // days an image is worth using; pixels that make a clear mark (fewer: faint)
let WEEDMAP=null,WeedLayer=null;
const weedAge=m=>Math.max(0,Math.floor((Date.now()-new Date(m.time))/864e5));
function weedRead(m){const[sa,so]=m.step;
 return{...m,list:m.marks.map(r=>{let n=0,s=90,w=180,N=-90,E=-180;const runs=[];
  for(let i=0;i<r.length;i+=3){const la=m.lat0+r[i]*sa,a=m.lon0+(r[i+1]-.5)*so,b=a+r[i+2]*so;n+=r[i+2];runs.push([la,a,b]);s=Math.min(s,la);N=Math.max(N,la);w=Math.min(w,a);E=Math.max(E,b)}
  return{n,clear:n>=WEED_CLEAR,runs,box:[s-sa/2,w,N+sa/2,E],mi:Math.max(1,Math.round(milesJS(s-sa/2,w,N+sa/2,E)))}})}}
const weedDir=g=>["N","NNE","NE","ENE","E","ESE","SE","SSE","S","SSW","SW","WSW","W","WNW","NW","NNW"][Math.round(g/22.5)%16];
const weedBearing=(a,b,c,d)=>bearingTo([a,b],[c,d]);
// The nearest point of any mark (list) to a place, {k, la, lo, d miles}, or null
function weedNearest(list,la,lo){let o=null;for(const k of list)for(const[a,w,e]of k.runs){const x=Math.max(w,Math.min(e,lo)),d=milesJS(la,lo,a,x);if(!o||d<o.d)o={k,la:a,lo:x,d}}return o}
function weedFromPass(la,lo){const p=passNear(la,lo),g=p.b;
 return{d:p.d,txt:`${Math.round(p.d)} mi ${weedDir(g)} of ${p.n}`,head:`heading ${Math.round(g)}° true`}}
const weedSeen=(m,la,lo)=>{const r=m.mask[Math.floor(Math.round((la-m.lat0)/m.step[0])/m.mask_n)],c=Math.floor(Math.round((lo-m.lon0)/m.step[1])/m.mask_n);return!!r&&r[c]==="1"};
const weedWinter=m=>{const k=new Date(m.time).getUTCMonth();return k>9||k<2};
function weedOverlay(g){WEEDMAP=null;
 if(!g)return{layer:null,note:"no recent satellite weed image. Try again later."};
 if(!g.map)return{layer:null,note:"the detailed weed map comes with the next hourly update."};
 const m=weedRead(g.map),age=weedAge(m),when=`the 7 days to ${ovDate(m.time)}`;
 if(age>WEED_MAX_D)return{layer:null,note:`the newest satellite image is ${age} days old. Weed has drifted too far since to run to.`};
 WEEDMAP=m;const clear=m.list.filter(k=>k.clear),faint=m.list.length-clear.length;
 const first=clear.flatMap(k=>k.runs.map(([a,w,e])=>({...weedFromPass(a,(w+e)/2),la:a,lo:(w+e)/2}))).sort((a,b)=>a.d-b.d)[0];
 const sw=(c,t)=>`<span class="weedkey${c}"></span>${t}`;
 const old=age<1?"":`, ${age} day${age===1?"":"s"} old`;
 const say=!m.list.length?`No weed found in ${when}${old}.`
  :`${[clear.length&&sw("","weed"),faint&&sw(" faint","faint, may not be weed")].filter(Boolean).join(" ")}. Seen in ${when}${old}. ${first?`Closest clear mark: ${first.txt}.`:"No clear weedlines, only faint marks."}`;
 // the closest clear mark carries its distance
 const words=()=>{if(!first)return[];const q=MAP.latLngToContainerPoint([first.la,first.lo]);return[{at:[{x:q.x,y:q.y-19},{x:q.x,y:q.y+19}],t:first.txt,c:"wl-w",w:first.txt.length*6.6+10}]};
 return{layer:L.layerGroup([weedTiles(m),L.polyline(m.seen,{color:"#12263a",weight:3,opacity:.5,interactive:false}),L.polyline(m.seen,{color:"#fff",weight:1.4,opacity:.95,dashArray:"4 7",interactive:false})]).on("add",()=>mapWords("weeds",words)).on("remove",()=>mapWords("weeds")),
  note:`${say}${clear.length<5&&weedWinter(m)?" Scarce in winter; most comes April to August.":""} <span class="legendline weedlim"></span>not checked past here: muddy water near shore, and west of ${Math.abs(m.west).toFixed(0)}° W.${m.clear<.5?" Clouds hid much of the Gulf.":""}`}}
function weedTiles(m){if(!WeedLayer)WeedLayer=L.GridLayer.extend({createTile(c){
  const N=(window.devicePixelRatio||1)>1.4?512:256,el=document.createElement("canvas");el.width=el.height=N;
  const g=el.getContext("2d"),S=256*2**c.z,X=lo=>(lo+180)/360*S-c.x*256,Y=la=>(1-Math.asinh(Math.tan(la*Math.PI/180))/Math.PI)/2*S-c.y*256,m=this.options.map,sa=m.step[0]/2;g.scale(N/256,N/256);
  const on=[];for(const k of m.list)if(X(k.box[3])>-4&&X(k.box[1])<260&&Y(k.box[0])>-4&&Y(k.box[2])<260)for(const[la,w,e]of k.runs){
   let x=X(w),x2=X(e),y=Y(la+sa),y2=Y(la-sa);const gx=Math.max(0,2.4-(x2-x))/2,gy=Math.max(0,2.4-(y2-y))/2;if(x2<-4||x>260||y2<-4||y>260)continue;on.push([x-gx,y-gy,x2-x+2*gx,y2-y+2*gy,k.clear])}
  // a dark edge all round, then the weed on top: reads on the pale marsh map, the chart and dark satellite water
  const px=m.step[1]/360*S,o=c.z>=8?1.5:.9;
  g.fillStyle="#2b2400";for(const[x,y,w,h,cl]of on)if(cl)g.fillRect(x-o,y-o,w+2*o,h+2*o);
  g.globalAlpha=.75;for(const[x,y,w,h,cl]of on)if(!cl)g.fillRect(x-o,y-o,w+2*o,h+2*o);g.globalAlpha=1;
  for(const cl of[false,true]){g.fillStyle=cl?OVCOL.weed:"#b9a866";for(const r of on)if(r[4]===cl)g.fillRect(r[0],r[1],r[2]+.3,r[3]+.3)}
  return el}});
 return new WeedLayer({map:m,zIndex:40,opacity:.92,maxZoom:18,bounds:L.latLngBounds([m.lat0-.1,m.lon0-.1],[m.lat0+m.mask.length*m.mask_n*m.step[0]+.1,m.lon0+m.mask[0].length*m.mask_n*m.step[1]+.1]),attribution:"Weed: USF / NOAA AOML"})}
// What a tap says: the nearest mark, how to get there, how old and how sure, and how to fish it
function weedTapHTML(m,la,lo,data){const o=weedNearest(m.list,la,lo),seen=weedSeen(m,la,lo),mi=Math.round;
 const hid=lo<m.west?`The weed image stops at ${Math.abs(m.west).toFixed(0)}° W, so there's nothing to go on here.`:"The satellite can't check for weed right here (land, muddy water or cloud).";
 if(!o||o.d>40)return seen?`<b>No weed seen</b> within 40 mi of here in the 7 days to ${ovDate(m.time)}. Small patches don't show from space.`:hid;
 const p=weedFromPass(o.la,o.lo),at=o.d<1?"Weed marked here":`Weed marked ${mi(o.d)} mi ${weedDir(weedBearing(la,lo,o.la,o.lo))}`;
 const c=((data&&data.spots)||[]).filter(s=>!s.user&&s.zone==="offshore"&&s.conditions&&s.conditions.cur!=null).map(s=>({v:s.conditions.cur,d:milesJS(o.la,o.lo,s.lat,s.lon)})).sort((a,b)=>a.d-b.d)[0];
 const day=c&&c.d<=40?mi(c.v*27.6):0;   // knots for 24 hours, in miles
 const w=weedWinter(m);
 return`<b>${at}</b> (${o.k.clear?`about ${o.k.mi} mi across`:"small and faint, may not be weed"}): ${dm(o.la,"N","S")}, ${dm(o.lo,"E","W")}, ${p.txt}, ${p.head} in a straight line. Seen in the 7 days to ${ovDate(m.time)}; it drifts${day?`. The current there runs about ${day} mi a day, and wind adds to it`:", often miles a day"}.`
  +(o.d<=15&&o.k.clear?` Fish the edges: ${w?"in winter try wahoo, trolled deep along it; mahi and tripletail are fewer.":"mahi and tripletail sit in its shade, wahoo run deeper along it."}`:"")+(seen||o.d<1?"":` ${hid}`)}
function weedTap(ll){const el=$("depthinfo");if(!OVLAYER.weeds||!WEEDMAP||!el||!DEPTHPIN||!DEPTHPIN.getLatLng().equals(ll))return;
 const s=document.createElement("div");s.className="weedtap";s.innerHTML=weedTapHTML(WEEDMAP,ll.lat,ll.lng,DATA);el.insertBefore(s,$("myspotform"))}
// Oyster bottom (LDWF's reef and cultch outlines, TNC reefs) and LDWF's public seed grounds, from habitat.json.
// Polygons are [[ring, ...holes], ...] with [lat, lon] corners. Nothing here takes taps: it has its own pane under the
// other layers, so rigs and ramps stay tappable, and a map tap says what's under it or how far the nearest is (habitatAt).
const yr=t=>{const d=new Date(t);return isNaN(d)?"":d.getFullYear()};
const OYPLANT="#b5411f",oyPlanted=n=>/cultch plant|former artificial/i.test(n||"");
// the closer in, the more the chart's soundings show through the shapes
const oyStyle=z=>z<11?{weight:0,fillOpacity:.9}:z<13?{weight:1,fillOpacity:.6}:{weight:1.5,fillOpacity:.5};
function oysterOverlay(d){
 const reefs=d.reefs||[],seed=d.seed||[];if(!reefs.length)return{layer:null,note:"no oyster reefs loaded"};
 const pane=MAP.getPane("oysters")||MAP.createPane("oysters");pane.style.zIndex=390;pane.style.pointerEvents="none";
 const R=L.canvas({padding:.5,pane:"oysters"}),at=o=>({renderer:R,pane:"oysters",interactive:false,...o});
 // seed grounds: a dark dash on a light line, so it shows on marsh, chart and satellite
 const seeds=seed.flatMap(([n,a,polys])=>[L.polygon(polys,at({color:"#fff",weight:4,opacity:.75,fill:false})),L.polygon(polys,at({color:"#6b2f00",weight:2,dashArray:"7 5",fill:false}))]);
 const rs=reefs.slice().sort((a,b)=>oyPlanted(a[0])-oyPlanted(b[0])).map(([n,a,polys])=>{const p=oyPlanted(n);   // planted ones on top
  return L.polygon(polys,at({color:p?"#4a1300":"#5a3200",fillColor:p?OYPLANT:OVCOL.oyster,smoothFactor:.5,...oyStyle(MAP.getZoom())}))});
 const layer=L.layerGroup(seeds.concat(rs));let w=oyStyle(MAP.getZoom()).weight;
 const restyle=()=>{const st=oyStyle(MAP.getZoom());if(st.weight!==w){w=st.weight;rs.forEach(p=>p.setStyle(st))}};
 layer.on("add",()=>{restyle();MAP.on("zoomend",restyle)}).on("remove",()=>{MAP.off("zoomend",restyle);R.remove()});   // the canvas too: Leaflet leaves it behind
 return{layer,note:`<span class="legendline" style="border-color:${OVCOL.oyster};border-top-width:9px"></span>oyster bottom <span class="legendline" style="border-color:${OYPLANT};border-top-width:9px"></span>planted shell or rock <span class="legendline" style="border-color:#6b2f00;border-top-style:dashed;background:#fff;box-shadow:0 0 0 1px #fff"></span>public seed ground · mostly LDWF surveys from 2012-13; many reefs aren't mapped`};
}
// Grass beds from grass.json: [[kind, polygons, photo year], ...], polygons as in the oyster layer. Drawn in a pane of
// their own under the other overlays, which takes no taps (so rigs, reefs and pins on top still do): a map tap
// names the bed through grassTap. Lime with dark blades, because plain green is lost on the marsh and the score pins.
function grassFill(solid){
 if(solid)return OVCOL.grassfar;
 const c=document.createElement("canvas"),g=c.getContext("2d");c.width=c.height=36;g.scale(2,2);
 g.fillStyle=OVCOL.grass;g.fillRect(0,0,18,18);g.strokeStyle=OVCOL.grassline;g.lineWidth=1.3;g.lineCap="round";
 for(const[x,y]of[[5,8],[14,17]]){g.beginPath();g.moveTo(x,y);g.lineTo(x,y-5.5);g.moveTo(x-.6,y);g.quadraticCurveTo(x-1.2,y-3,x-3,y-4);g.moveTo(x+.6,y);g.quadraticCurveTo(x+1.2,y-3,x+3,y-4);g.stroke()}
 const p=g.createPattern(c,"repeat");p.setTransform(new DOMMatrix([.5,0,0,.5,0,0]));return p}
const grassYears=beds=>{const y=beds.map(b=>b[2]).filter(Boolean);if(!y.length)return"about 2008";const a=Math.min(...y),b=Math.max(...y);return a===b?`${a}`:`${a} to ${b}`};
function grassOverlay(d){
 const beds=(d.beds||[]).filter(b=>b[1]&&b[1].length);if(!beds.length)return{layer:null,note:"no grass beds loaded"};
 const P=MAP.getPane("grass")||MAP.createPane("grass");P.style.zIndex=390;P.style.pointerEvents="none";
 const far=()=>MAP.getZoom()<10,near=grassFill(false),style=()=>far()   // zoomed out a bed is a speck: one solid color, no outline to swallow it
  ?{color:OVCOL.grassfar,weight:1.5,fillColor:OVCOL.grassfar,fillOpacity:.9}:{color:OVCOL.grassline,weight:1.2,fillColor:near,fillOpacity:.85};
 const R=L.canvas({padding:.5,pane:"grass"}),lay=[];let was=far();
 for(const[,polys]of beds)for(const p of polys)lay.push(L.polygon(p,{renderer:R,pane:"grass",interactive:false,...style()}));
 const G=L.layerGroup(lay),zoom=()=>{if(far()!==was){was=far();G.eachLayer(l=>l.setStyle(style()))}};
 G.on("add",()=>{zoom();MAP.on("zoomend",zoom)}).on("remove",()=>MAP.off("zoomend",zoom));
 return{layer:G,note:`<span class="grasskey"></span>grass beds, ${grassYears(beds)} photos, with gaps`};
}
// Acres of a [[outer, ...holes]] polygon with [lat, lon] corners
function polyAcres([outer,...holes]){
 const a=r=>{let s=0;for(let i=0,j=r.length-1;i<r.length;j=i++)s+=r[j][1]*r[i][0]-r[i][1]*r[j][0];return Math.abs(s)/2};
 return(a(outer)-holes.reduce((s,h)=>s+a(h),0))*111320**2*Math.cos(outer[0][0]*Math.PI/180)/4046.86}
const GRASS_FISH={"Seagrass":"Speckled trout and redfish feed over it. Fish the edges and the sandy holes.",
 "Brackish grass":"Redfish feed in it. Fish the edges and the open lanes; trout sit on the deeper side.",
 "Freshwater grass":"Bass hold along the edges, and redfish do too near the coast."};
// What to say about the bed under a point: "" if there isn't one. month is 0 to 11.
function grassText(d,la,lo,month){
 for(const[k,polys,y]of(d&&d.beds)||[])for(const p of polys)if(inPolys(la,lo,[p])){
  const a=polyAcres(p),n=a>=100?Math.round(a/10)*10:Math.round(a);
  return`${k}${/bed/i.test(k)?"":" bed"}, about ${n.toLocaleString()} acre${n===1?"":"s"}. ${GRASS_FISH[k]||"Fish feed along the edges."} Mapped from ${y||"about 2008"} photos, and beds move, so look before you count on it.${month===11||month<3?" Grass thins out in winter.":""}`}
 return""}
// The bed under a tapped point goes on top of the depth box
async function grassTap(ll,el){
 if(!OVLAYER.grass)return;const t=grassText(await ovData("grass.json"),ll.lat,ll.lng,new Date().getMonth());
 if(!t||!DEPTHPIN||!DEPTHPIN.getLatLng().equals(ll))return;
 const s=document.createElement("span");s.className="dnow dgrass";s.textContent=t;el.prepend(s)}
// Point in polygon (ray casting) on [lat, lon] rings; holes cut out
function inRing(la,lo,r){let c=false;for(let i=0,j=r.length-1;i<r.length;j=i++){const[a1,o1]=r[i],[a2,o2]=r[j];
 if((o1>lo)!==(o2>lo)&&la<(a2-a1)*(lo-o1)/(o2-o1)+a1)c=!c}return c}
const inPolys=(la,lo,polys)=>polys.some(([outer,...holes])=>inRing(la,lo,outer)&&!holes.some(h=>inRing(la,lo,h)));
// What the oyster layer has at a tapped point: the patch under it (with that patch's own size: the source's acreage
// can be for hundreds of patches together), or the nearest patch within 3 miles, and the seed ground it's in.
function ringAcres(r){let a=0;const k=Math.cos(r[0][0]*Math.PI/180),[y0,x0]=r[0];
 for(let i=0,j=r.length-1;i<r.length;j=i++)a+=(r[j][1]-x0)*(r[i][0]-y0)-(r[i][1]-x0)*(r[j][0]-y0);
 return Math.abs(a)/2*k*69.05**2*640}
function oysterTap(d,la,lo){
 const sg=(d.seed||[]).find(r=>inPolys(la,lo,r[2])),out={seed:sg?sg[0]:null,reef:null,mi:null,dir:null,acres:null};
 const ky=69.05,kx=ky*Math.cos(la*Math.PI/180),MAX=3;let best=MAX,bx=0,by=0,hit=null;
 for(const[n,,polys]of d.reefs||[])for(const p of polys){
  if(inPolys(la,lo,[p])){if(!hit||oyPlanted(n))hit={n,p};continue}
  if(hit)continue;
  const g=p[0];for(let i=1;i<g.length;i++){
   const y1=(g[i-1][0]-la)*ky,y2=(g[i][0]-la)*ky;if(Math.min(Math.abs(y1),Math.abs(y2))>best&&y1*y2>0)continue;
   const x1=(g[i-1][1]-lo)*kx,dx=(g[i][1]-lo)*kx-x1,dy=y2-y1,q=dx*dx+dy*dy,t=q?Math.max(0,Math.min(1,-(x1*dx+y1*dy)/q)):0,x=x1+t*dx,y=y1+t*dy,m=Math.hypot(x,y);
   if(m<best){best=m;bx=x;by=y;out.reef=n}}}
 // 20 miles from every mapped reef (offshore, or dry land up north) there's nothing worth saying about oysters
 if(!hit&&!out.reef)out.far=!(d.reefs||[]).some(r=>r[2].some(p=>Math.hypot((p[0][0][0]-la)*ky,(p[0][0][1]-lo)*kx)<20));
 if(hit){out.reef=hit.n;out.mi=0;out.acres=Math.max(0,ringAcres(hit.p[0])-hit.p.slice(1).reduce((s,h)=>s+ringAcres(h),0))}
 else if(out.reef){out.mi=best;out.dir=["N","NE","E","SE","S","SW","W","NW"][Math.round(Math.atan2(bx,by)*4/Math.PI+8)%8]}
 return out}
function oysterTapHTML(o){
 const kind=oyPlanted(o.reef)?o.reef.replace(/^LDWF cultch plant \((.*)\)$/,"$1 planted by LDWF to grow oysters").replace(/^Former.*/,"a former LDWF artificial reef"):/Conservancy/.test(o.reef||"")?"an oyster reef mapped by The Nature Conservancy":"oyster bottom mapped by LDWF (natural reef or planted shell)";
 const ac=o.acres==null?"":o.acres<1?", under 1 acre":`, about ${Math.round(o.acres).toLocaleString()} acre${Math.round(o.acres)===1?"":"s"} in this patch`;
 const far=o.mi==null?"":o.mi<.1?"under 0.1 mi":`about ${o.mi.toFixed(1)} mi`,h=[];
 if(o.mi===0)h.push(`<b>On ${esc(kind)}</b>${ac}. Trout, redfish, drum and sheepshead feed around shell. Work the edges, and ease in: it can be shallow.`);
 else if(o.mi!=null)h.push(`<b>Nearest mapped oyster bottom:</b> ${far} ${o.dir}.`);
 else if(!o.far)h.push("No mapped oyster bottom within 3 miles. Many reefs were never mapped.");
 if(o.seed)h.push(`Inside ${esc(o.seed)}.`);
 const a=(u,t)=>`<a href="${u}" target="_blank" rel="noopener">${t}</a>`;
 return`<div class="dhab">${h.join(" ")}${o.mi===0||o.seed?`<details class="dmore"><summary>Taking oysters?</summary>${a("https://legis.la.gov/Legis/Law.aspx?d=105292","State law")}: two sacks a person a day at most, only in public areas open for harvest and in water the health department has approved. On a private lease you need the leaseholder's written permission; leases aren't shown on this map. Check ${a("https://www.wlf.louisiana.gov/page/oyster-season","LDWF's season page")} and the ${a("https://ldh.la.gov/bureau-of-sanitarian-services/molluscan-shellfish-program","LDH shellfish maps")} first.</details>`:""}</div>`}
async function habitatAt(ll){
 if(!OVLAYER.oysters)return"";const d=await ovData("habitat.json");
 return d&&(d.reefs||[]).length?oysterTapHTML(oysterTap(d,ll.lat,ll.lng)):""}
// adds it to the tap's box, unless another tap has come since
async function habitatShow(el,ll){const h=await habitatAt(ll).catch(()=>"");if(h&&DEPTHPIN&&DEPTHPIN.getLatLng().equals(ll))el.insertAdjacentHTML("beforeend",h)}
// The NWS radar service sends colours, not numbers. radarDbz turns one ("R, G, B" or "R, G, B, A")
// back into dBZ with the service's colour scale, a straight-line blend between these colours every 0.5 dBZ.
// Matched pixel by pixel against the raw NOAA MRMS readings for the same 2-minute frame (Dec 2026, -10 to 54.5
// dBZ, every step exact). Above 55 dBZ the service darkens the red, then goes to pink, purple and white: any
// colour like that counts as 60. Colours the scale doesn't have (non-rain echoes) give null.
const RADAR_RAMP=[[-10,210,212,180],[0,148,155,181],[5,99,118,168],[10,67,94,159],[15,94,173,207],[20,82,214,162],
 [25,14,214,20],[30,11,136,15],[35,9,94,9],[40,255,226,0],[45,255,177,0],[50,255,0,0],[55,178,0,0]];
const RADAR_LUT=(()=>{const t=[];for(let i=0;i<RADAR_RAMP.length-1;i++){const a=RADAR_RAMP[i],b=RADAR_RAMP[i+1];
 for(let d=a[0];d<b[0];d+=.5){const f=(d-a[0])/(b[0]-a[0]);t.push([d,...[1,2,3].map(k=>a[k]+(b[k]-a[k])*f)])}}
 t.push(RADAR_RAMP[RADAR_RAMP.length-1]);return t})();
function radarDbz(px){
 const m=String(px??"").match(/^\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*(\d+))?/);if(!m)return null;   // "NoData", empty
 const [r,g,b]=[+m[1],+m[2],+m[3]],a=m[4]==null?255:+m[4];if(a===0)return null;
 let best=null,bd=1e9;for(const [d,R,G,B] of RADAR_LUT){const e=(r-R)**2+(g-G)**2+(b-B)**2;if(e<bd){bd=e;best=d}}
 if(bd<=12**2)return best;
 if((r>=110&&g<=60&&b<=60)||(r>=140&&b>=140&&g<r-40)||(r>=230&&g>=230&&b>=230))return 60;  // dark red, pink/purple, white
 return null}
// ---- Radar: live NWS rain on the map, and storms near the selected spot ----
// NOAA/NWS's own time-stamped radar pictures (MRMS, 1 km, a new one every 2 minutes, the last 2 hours kept; the
// source of radar.weather.gov). Public, no key. The page reads each picture's colours back into strengths
// (radarDbz), so it can draw them in plain steps, say when there's no rain, and measure how far a storm is.
const RADAR="https://opengeo.ncep.noaa.gov/geoserver/conus/conus_bref_qcd/ows",RADAR_CELL=1113;   // one radar cell in map metres
const RADAR_STEPS=[[20,"#46d160","Light"],[30,"#0a7d33","Rain"],[40,"#ffd21f","Heavy"],[50,"#e0161b","Storm"],[55,"#8a1fb0","Danger"]];   // from this dBZ up
const RADAR_LINK='<a href="https://radar.weather.gov/" target="_blank" rel="noopener">radar.weather.gov</a>';
const radarStep=d=>{let s=null;for(const x of RADAR_STEPS)if(d>=x[0])s=x;return s};
function radarParse(xml){const m=String(xml).match(/<Dimension[^>]*name="time"[^>]*>([^<]+)/),a=(m?m[1]:"").split(",").map(s=>Date.parse(s.trim())).filter(t=>t>0).sort((a,b)=>a-b);
 if(!a.length)throw new Error("no radar times");return a}
let RADAR_T={t:0,p:null};                        // the picture times, asked for at most once a minute
function radarTimes(){
 if(Date.now()-RADAR_T.t<6e4)return RADAR_T.p;
 const ac=new AbortController(),k=setTimeout(()=>ac.abort(),2e4);
 const p=fetch(RADAR+"?service=WMS&version=1.3.0&request=GetCapabilities",{signal:ac.signal}).then(r=>{if(!r.ok)throw new Error("radar "+r.status);return r.text()}).then(radarParse).finally(()=>clearTimeout(k));
 RADAR_T={t:Date.now(),p};p.catch(()=>{if(RADAR_T.p===p)RADAR_T.t=0});return p}
// The last hour in 5-minute steps (10 on a slow connection), oldest first, ending with the newest picture
const radarGap=()=>{const c=navigator.connection;return c&&(c.saveData||/2g|3g/.test(c.effectiveType||""))?10:5};
function radarPick(ts,gap=10){const last=ts[ts.length-1],o=new Set();
 for(let m=60;m>0;m-=gap){const w=last-m*6e4,t=ts.reduce((b,x)=>Math.abs(x-w)<Math.abs(b-w)?x:b);if(Math.abs(t-w)<=gap*3e4)o.add(t)}
 o.add(last);return[...o].sort((a,b)=>a-b)}
// One picture as strengths: a Uint8Array of dBZ, row by row from the north-west corner (0 = nothing)
const RADAR_MEMO=new Map();
function radarFrame(g,t){return new Promise((ok,no)=>{
 const im=new Image(),k=setTimeout(()=>{im.src="";no(new Error("slow"))},25e3);im.crossOrigin="anonymous";
 im.onerror=()=>{clearTimeout(k);no(new Error("radar picture"))};
 im.onload=()=>{clearTimeout(k);try{
  const c=document.createElement("canvas");c.width=g.w;c.height=g.h;const x=c.getContext("2d",{willReadFrequently:true});x.drawImage(im,0,0);
  const p=x.getImageData(0,0,g.w,g.h).data,d=new Uint8Array(g.w*g.h);
  for(let i=0,q=0;i<d.length;i++,q+=4){if(!p[q+3])continue;const h=p[q]<<16|p[q+1]<<8|p[q+2];let v=RADAR_MEMO.get(h);
   if(v===undefined){v=Math.max(0,Math.floor(radarDbz(`${p[q]},${p[q+1]},${p[q+2]}`)||0));RADAR_MEMO.set(h,v)}d[i]=v}
  ok({t,d})}catch(e){no(e)}};
 im.src=`${RADAR}?service=WMS&version=1.1.1&request=GetMap&layers=conus_bref_qcd&styles=&srs=EPSG:3857&bbox=${[g.x0,g.y1-g.h*g.res,g.x0+g.w*g.res,g.y1].map(v=>v.toFixed(1)).join()}&width=${g.w}&height=${g.h}&format=image/png&transparent=true&time=${new Date(t).toISOString()}`})}
// A picture's grid: x0,y1 = north-west corner in map metres, w x h cells of res metres
const radarXY=(la,lo)=>[lo*MERC/180,Math.log(Math.tan((90+la)*Math.PI/360))*MERC/Math.PI];
function radarGrid(cx,cy,hw,hh,res){const w=Math.ceil(2*hw/res),h=Math.ceil(2*hh/res);return{x0:cx-w*res/2,y1:cy+h*res/2,w,h,res}}
// The closest cell at least this strong, as {mi, dir}, or null. A lone cell is skipped: it's more often an echo off
// a boat, a tower or the sea than a storm.
const RADAR_DIR=["north","northeast","east","southeast","south","southwest","west","northwest"];
function radarNearest(g,d,la,lo,min){
 const [px,py]=radarXY(la,lo),cx=(px-g.x0)/g.res-.5,cy=(g.y1-py)/g.res-.5;let best=1e18,bx=0,by=0;
 for(let y=0,i=0;y<g.h;y++)for(let x=0;x<g.w;x++,i++){if(d[i]<min)continue;const e=(x-cx)**2+(y-cy)**2;if(e>=best)continue;
  if(!((x&&d[i-1]>=min)||(x<g.w-1&&d[i+1]>=min)||(y&&d[i-g.w]>=min)||(y<g.h-1&&d[i+g.w]>=min)))continue;best=e;bx=x-cx;by=cy-y}
 if(best===1e18)return null;
 return{mi:Math.max(0,Math.sqrt(best)-.5)*g.res*Math.cos(la*Math.PI/180)/1609.34,dir:RADAR_DIR[Math.round(Math.atan2(bx,by)/(Math.PI/4)+8)%8]}}
const radarClock=t=>new Date(t).toLocaleTimeString("en-US",{timeZone:CT_TZ,hour:"numeric",minute:"2-digit"});
const radarAge=(t,now=Date.now())=>Math.max(0,Math.round((now-t)/6e4));
const radarMi=m=>{const n=Math.round(m);return n<1?"under a mile":`${n} mile${n===1?"":"s"}`};
const RadarCanvas=HAS_L&&L.ImageOverlay.extend({_initImage(){
 const c=this._image=L.DomUtil.create("canvas","leaflet-image-layer"+(this._zoomAnimated?" leaflet-zoom-animated":""));c.setAttribute("aria-hidden","true")}});
// The layer. have: pictures held for grid g; list: the ones being shown (one, or the last hour while it plays)
let RADLIVE=null,RADAR_HOOK=false;
function radarOverlay(){
 if(!MAP.getPane("radar")){const p=MAP.createPane("radar");p.style.zIndex=350;p.style.pointerEvents="none"}
 const R=RADLIVE={g:null,have:[],list:[],i:0,st:"wait",play:false,busy:false,at:0,req:0};
 R.lyr=new RadarCanvas("",[[29,-91],[30,-90]],{opacity:.72,pane:"radar",interactive:false,attribution:"Radar: NOAA/NWS"});
 const move=()=>{if(RADLIVE!==R)return;if(!radarCovers(R.g)){radarStop(R);radarLoad(R)}else{if(R.list.length&&radarMoved(R))radarShow(R,R.i);renderOvNote()}};
 R.timer=setInterval(()=>radarTick(R),6e4);MAP.on("moveend",move);
 R.lyr.on("remove",()=>{clearInterval(R.timer);clearTimeout(R.step);MAP.off("moveend",move);if(RADLIVE===R)RADLIVE=null});
 if(!RADAR_HOOK){RADAR_HOOK=true;
  $("ovnote").addEventListener("click",e=>{const b=e.target.closest("#radplay,#radagain");if(!b||!RADLIVE)return;
   if(b.id==="radagain"){RADLIVE.st="wait";renderOvNote();radarLoad(RADLIVE)}else radarPlay(RADLIVE)})}
 MAP.whenReady(()=>radarLoad(R));                // a saved layer comes on before the map has its place
 return{layer:R.lyr,get note(){return radarNote(R)}}}
// A new picture about every 3 minutes, only while the page is on screen; sooner after a failure
function radarTick(R){if(RADLIVE!==R||document.hidden)return;if(R.st==="bad"||Date.now()-R.at>17e4)radarLoad(R);else renderOvNote()}
const radarNeed=()=>{const b=MAP.getBounds(),a=radarXY(b.getSouth(),b.getWest()),z=radarXY(b.getNorth(),b.getEast());const px=(z[0]-a[0])/Math.max(1,MAP.getSize().x);return{a,z,res:Math.max(RADAR_CELL,px),res1:px/Math.min(3,devicePixelRatio||1)}};
function radarCovers(g){if(!g)return false;const n=radarNeed();
 return g.res<=n.res*1.5&&n.a[0]>=g.x0&&n.z[0]<=g.x0+g.w*g.res&&n.z[1]<=g.y1&&n.a[1]>=g.y1-g.h*g.res}
async function radarLoad(R){
 const req=++R.req,here=()=>RADLIVE===R&&R.req===req;
 if(!radarCovers(R.g)){R.st="wait";renderOvNote()}
 try{
  const ts=await radarTimes();if(!here())return;
  const last=ts[ts.length-1],want=R.play?radarPick(ts,radarGap()):[last],n=radarNeed();let g=R.g;
  // a little more than the screen, and at least about 120 miles across, so small moves need no new download
  if(!radarCovers(g)){const hw=Math.max((n.z[0]-n.a[0])*.6,11e4),hh=Math.max((n.z[1]-n.a[1])*.6,11e4);g=radarGrid((n.a[0]+n.z[0])/2,(n.a[1]+n.z[1])/2,hw,hh,Math.max(n.res,2*hw/1800,2*hh/1800))}
  const old=g===R.g?R.have:[],fr=await Promise.all(want.map(t=>old.find(f=>f.t===t)||radarFrame(g,t).catch(()=>null)));
  if(!here())return;if(!fr[fr.length-1])throw new Error("no newest picture");
  const shown=R.list[R.i],got=fr.filter(Boolean);
  R.have=[...old.filter(f=>f.t>last-65*6e4&&!got.includes(f)),...got];R.g=g;R.list=got;R.at=Date.now();R.st="ok";
  const k=R.play&&shown?got.findIndex(f=>f.t===shown.t):-1;radarShow(R,k<0?got.length-1:k)
 }catch(e){if(!here())return;R.st="bad";radarStop(R)}
 renderOvNote()}
// Strength steps as a picture n times finer than the radar's cells, with the stairs smoothed off (a quadratic blend over
// the 3 x 3 cells around each dot). A step counts from 30% cover, so a storm is never drawn smaller than its cells.
function radarFine(g,d,n,ink){
 const W=g.w,H=g.h,w=W*n,o=new Uint32Array(w*H*n),B=new Uint8Array(W*H),b=[0,0,0,0,0,0,0,0,0],T=[];for(let i=0;i<B.length;i++)B[i]=RADAR_BAND[d[i]];
 const q=u=>[(.5-u)**2/2,.75-u*u,(.5+u)**2/2];
 for(let y=0;y<n;y++)for(let x=0;x<n;x++){const a=q((x+.5)/n-.5),c=q((y+.5)/n-.5);T.push(c.flatMap(v=>a.map(u=>u*v)))}
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){let hi=0,lo=9;
  for(let j=0,m=0;j<3;j++){const r=Math.min(H-1,Math.max(0,y+j-1))*W;for(let i=-1;i<2;i++,m++){const v=b[m]=B[r+Math.min(W-1,Math.max(0,x+i))];if(v>hi)hi=v;if(v<lo)lo=v}}
  if(!hi)continue;
  for(let t=0;t<T.length;t++){let k=hi;
   if(hi>lo)for(const f=T[t];k>lo;k--){let s=0;for(let m=0;m<9;m++)if(b[m]>=k)s+=f[m];if(s>=.3)break}
   o[(y*n+(t/n|0))*w+x*n+t%n]=ink[k]}}
 return o}
const RADAR_BAND=Uint8Array.from({length:256},(_,d)=>RADAR_STEPS.filter(s=>d>=s[0]).length);
const RADAR_INK=Uint32Array.from([0,...RADAR_STEPS.map(x=>{const c=parseInt(x[1].slice(1),16);return(255<<24|(c&255)<<16|c&65280|c>>16)>>>0})]);
// The part of grid g to draw: the screen and a quarter more on each side, n dots to a cell (one per screen dot, within
// about 3 million dots)
function radarWin(g){
 const n=radarNeed(),px=(n.z[0]-n.a[0])*.25,py=(n.z[1]-n.a[1])*.25,cut=(v,m)=>Math.max(0,Math.min(m,v)),
  x=cut(Math.floor((n.a[0]-px-g.x0)/g.res),g.w),y=cut(Math.floor((g.y1-n.z[1]-py)/g.res),g.h),w=cut(Math.ceil((n.z[0]+px-g.x0)/g.res),g.w)-x,h=cut(Math.ceil((g.y1-n.a[1]+py)/g.res),g.h)-y;
 return{x,y,w,h,n:Math.max(1,Math.min(16,Math.ceil(g.res/n.res1),Math.floor(Math.sqrt(3e6/(w*h)))))}}
// Moving the map: draw again only when the screen leaves that part, or a zoom changes how fine it should be
function radarMoved(R){const g=R.g,v=R.win,n=radarNeed();return!v||v.n!==radarWin(g).n&&v.z!==MAP.getZoom()
 ||n.a[0]<g.x0+v.x*g.res||n.z[0]>g.x0+(v.x+v.w)*g.res||n.z[1]>g.y1-v.y*g.res||n.a[1]<g.y1-(v.y+v.h)*g.res}
function radarShow(R,i){
 const f=R.list[i],c=R.lyr._image;if(!f||!c)return;R.i=i;const g=R.g,deg=v=>Math.atan(Math.sinh(v/MERC*Math.PI))*180/Math.PI;
 const v=R.win=radarWin(g),x0=g.x0+v.x*g.res,y1=g.y1-v.y*g.res;v.z=MAP.getZoom();if(v.w<1||v.h<1)return;
 R.lyr.setBounds([[deg(y1-v.h*g.res),x0/MERC*180],[deg(y1),(x0+v.w*g.res)/MERC*180]]);
 c.width=v.w*v.n;c.height=v.h*v.n;
 // an hour-old picture is no radar: nothing is drawn, and the key says so
 if(radarAge(R.list[R.list.length-1].t)<=60){const x=c.getContext("2d"),im=x.createImageData(c.width,c.height),d=new Uint8Array(v.w*v.h);for(let k=0;k<v.h;k++)d.set(f.d.subarray((v.y+k)*g.w+v.x,(v.y+k)*g.w+v.x+v.w),k*v.w);new Uint32Array(im.data.buffer).set(radarFine(v,d,v.n,RADAR_INK));x.putImageData(im,0,0)}
 const t=$("radtime");if(t)t.textContent=radarWhen(R)}
function radarWhen(R){const f=R.list[R.i];return f?`${radarClock(f.t)}, ${radarAge(f.t)} min ago`:""}
// The last hour, played over and over; with reduced motion on, each press shows the next picture instead
const radarStill=()=>matchMedia("(prefers-reduced-motion:reduce)").matches;
function radarStop(R){clearTimeout(R.step);if(!R.play)return;R.play=R.busy=false;if(R.list.length){R.list=R.list.slice(-1);radarShow(R,0)}}
async function radarPlay(R){
 const foc=()=>{renderOvNote();const b=$("radplay");if(b)b.focus({preventScroll:true})};
 if(R.play){if(R.busy)return;
  if(radarStill()&&R.i<R.list.length-1)radarShow(R,R.i+1);else radarStop(R);
  return foc()}
 R.play=R.busy=true;foc();await radarLoad(R);if(RADLIVE!==R||!R.play)return;
 R.busy=false;if(R.list.length<2){radarStop(R);return foc()}
 radarShow(R,0);foc();if(radarStill())return;
 const step=()=>{if(RADLIVE!==R||!R.play)return;if(!document.hidden)radarShow(R,(R.i+1)%R.list.length);R.step=setTimeout(step,R.i===R.list.length-1?1800:3600/R.list.length)};
 R.step=setTimeout(step,900)}
function radarNote(R){
 const f=R.list[R.list.length-1],again='<button type="button" id="radagain" class="radbtn">Try again</button>';
 if(R.st==="wait"&&(!f||!radarCovers(R.g)))return'<span class="radkey" role="status">Radar: loading…</span>';
 const old=f?radarAge(f.t):0;
 if(!f||old>60||(R.st==="bad"&&!radarCovers(R.g)))return`<span class="radkey" role="status"><b>Radar didn't load</b>, so the map can't show rain right now. ${again} <span class="dlong">or see ${RADAR_LINK}</span></span>`;
 const still=radarStill(),lab=!R.play?(still?"Step through last hour":"Play last hour"):R.busy?"Loading…":still?(R.i<R.list.length-1?"Next picture":"Done"):"Stop";
 let none="";
 if(!R.play){const n=radarNeed(),g=R.g,x0=Math.max(0,Math.floor((n.a[0]-g.x0)/g.res)),x1=Math.min(g.w,Math.ceil((n.z[0]-g.x0)/g.res)),y0=Math.max(0,Math.floor((g.y1-n.z[1])/g.res)),y1=Math.min(g.h,Math.ceil((g.y1-n.a[1])/g.res));let wet=false;
  for(let y=y0;y<y1&&!wet;y++)for(let x=x0;x<x1;x++)if(f.d[y*g.w+x]>=RADAR_STEPS[0][0]){wet=true;break}
  if(!wet&&old<=20){const c=MAP.getCenter(),near=radarNearest(g,f.d,c.lat,c.lng,RADAR_STEPS[0][0]);none=`<span class="radnone">No rain on this map${near?`; nearest is ${radarMi(near.mi)} ${near.dir} of its center`:""}.</span>`}}
 return`<span class="radkey"><span class="radtop"><b>Radar</b> <span id="radtime">${radarWhen(R)}</span><button type="button" id="radplay" class="radbtn">${lab}</button></span>${old>20?`<b class="radold">This picture is ${old} minutes old: storms have moved since.</b>`:""}${none}<span class="radsw">${RADAR_STEPS.map(s=>`<span><b style="background:${s[1]}"></b>${s[2]}</span>`).join("")}</span><span class="dlong">Radar doesn't show lightning. If you hear thunder, get off the water.</span></span>`}
// What the radar has at a tapped point, when the layer is on
function radarTap(ll){
 const R=RADLIVE,f=R&&R.list[R.list.length-1],form=$("myspotform");if(!f||!form||radarAge(f.t)>20)return;
 const g=R.g,[px,py]=radarXY(ll.lat,ll.lng),x=Math.floor((px-g.x0)/g.res),y=Math.floor((g.y1-py)/g.res);if(x<0||y<0||x>=g.w||y>=g.h)return;
 const s=radarStep(f.d[y*g.w+x]),W={Light:"light rain here",Rain:"steady rain here",Heavy:"heavy rain here, maybe with lightning",Storm:"thunderstorm here, lightning likely",Danger:"dangerous storm here, hail and strong wind possible"};
 const near=s?null:radarNearest(g,f.d,ll.lat,ll.lng,RADAR_STEPS[0][0]),e=document.createElement("span");e.className="chltap radtap";
 e.innerHTML=`${s?`<i style="background:${s[1]}"></i>`:""}<b>Radar ${radarClock(f.t)}:</b> ${s?W[s[2]]:"no rain here"+(near?`; nearest is ${radarMi(near.mi)} ${near.dir}`:"")}.`;
 form.parentNode.insertBefore(e,form)}
// The spot page's line: every radar cell within about 50 miles of the spot, and how far the nearest storm was half an
// hour earlier. r: {t, storm, heavy, rain, was} with {mi, dir} or null; was is undefined when it isn't known.
function radarSay(r,now=Date.now()){
 if(!r)return`Couldn't check the radar just now. See ${RADAR_LINK} before you go.`;
 const age=radarAge(r.t,now),stamp=` <span class="radage">NWS radar, ${radarClock(r.t)}</span>`,in10=x=>x&&x.mi<=10;
 if(age>20)return`The newest radar picture is ${age} minutes old, too old to go by. See ${RADAR_LINK}.`;
 if(in10(r.storm))return`<span class="gono nogo">Thunderstorms on radar within 10 miles. Lightning is likely: get off the water.</span>`+stamp;
 if(in10(r.heavy))return`<span class="gono caution">Heavy rain or storm cells on radar within 10 miles. Watch for lightning.</span>`+stamp;
 const rain=in10(r.rain)?"Rain showers on radar within 10 miles.":"No rain on radar within 10 miles right now.",h=r.heavy,w=r.was;
 if(!h)return rain+stamp;
 const at=`eavy rain or a storm is ${radarMi(h.mi)} ${h.dir}`;
 if(w&&w.mi-h.mi>=5)return`<span class="gono caution">H${at}, closer than 30 minutes ago (${radarMi(w.mi)}). Keep an eye on it.</span>${rain}${stamp}`;
 return`${rain} H${at}${w&&h.mi-w.mi>=5?`, farther than 30 minutes ago (${radarMi(w.mi)})`:""}.${stamp}`}
const RADAR_NEAR={};let RADAR_NEAR_T=null;
async function radarNear(spot){
 const el=$("radarnear");if(!el||!spot||spot.lat==null||!document.body.classList.contains("nv-spot"))return;   // only once its page is open (mapui.js asks then)
 const key=spot.id,hit=RADAR_NEAR[key];
 const show=r=>{if(sel!==key||!$("radarnear"))return;$("radarnear").innerHTML=radarSay(r);
  clearTimeout(RADAR_NEAR_T);RADAR_NEAR_T=setTimeout(radarNearAgain,301e3)};                                   // and again while it stays open
 if(hit&&Date.now()-hit.t<3e5){hit.p.then(show);return}   // also joins a check that's still running
 const p=(async()=>{
  const ts=await radarTimes(),last=ts[ts.length-1],[x,y]=radarXY(spot.lat,spot.lon),half=8e4/Math.cos(spot.lat*Math.PI/180),g=radarGrid(x,y,half,half,RADAR_CELL);
  const at=(f,min)=>{const n=radarNearest(g,f.d,spot.lat,spot.lon,min);return n&&n.mi<=49?n:null},f=await radarFrame(g,last),r={t:last,storm:at(f,50),heavy:at(f,40),rain:at(f,20)};
  if(r.heavy&&r.heavy.mi>10){const w=ts.reduce((b,t)=>Math.abs(t-last+18e5)<Math.abs(b-last+18e5)?t:b);if(Math.abs(w-last+18e5)<5*6e4)r.was=await radarFrame(g,w).then(o=>at(o,40),()=>undefined)}
  return r})().catch(()=>{delete RADAR_NEAR[key];return null});                                                    // service down: try again next time
 RADAR_NEAR[key]={t:Date.now(),p};show(await p);
}
function radarNearAgain(){if(!document.hidden&&DATA)radarNear(DATA.spots.find(s=>s.id===sel))}
document.addEventListener("visibilitychange",()=>{if(document.hidden)return;if(RADLIVE)radarTick(RADLIVE);radarNearAgain()});
// ---- Tidal current at the nearest NOAA current station ----
function currentPanel(spot){
 const c=spot.current;if(!c)return"";
 const tf=t=>new Date(t).toLocaleString([],{timeZone:CT_TZ,weekday:"short",hour:"numeric",minute:"2-digit"}),now=Date.now();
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
// One ship's survey each July. It's a guide while the bottom is short of oxygen (May to October of the survey's year, the
// same months as hypoxia_flag) and history after that: then it's drawn fainter with a dashed edge, and the words say so.
const DZ_COL="#7a1fa2",DZ_NEAR=5;
const dzNow=(d,c=ctParts())=>d.year===c.y&&c.mo>=5&&c.mo<=10;
// "July 24 to 30, 2026", or "summer 2026" when the file has no cruise dates
function dzWhen(d){
 const[a,b]=String(d.cruise||"").split("/").map(x=>{const m=/^(\d{4})-(\d\d)-(\d\d)$/.exec(x);return m&&{y:+m[1],m:["January","February","March","April","May","June","July","August","September","October","November","December"][m[2]-1],d:+m[3]}});
 if(!a||!b||!a.m||!b.m)return d.year?`summer ${+d.year}`:"a past summer";
 return`${a.m} ${a.d} to ${a.m===b.m?"":b.m+" "}${b.d}, ${b.y}`}
// What the map is worth today, in a sentence
function dzToday(d,c=ctParts()){
 if(dzNow(d,c))return c.mo>=9?"Wind or a storm may have broken it up since.":"Wind and currents move it, so the edge is a guide.";
 return c.mo>=5&&c.mo<=10?`That was ${c.y-d.year>1?"years ago":"last summer"}. Low oxygen can be back now, but not in exactly this place. The new map usually comes out in August.`:
  "It clears in the fall, so there's no need to stay away now. Use it to see where to watch next summer."}
// The tracing's steps aren't real: each point is averaged with its neighbors, then the corners are cut twice
function dzRing(r){const m=r.length;if(m>12)r=r.map((_,i)=>[0,1].map(k=>(r[(i+m-2)%m][k]+2*r[(i+m-1)%m][k]+3*r[i][k]+2*r[(i+1)%m][k]+r[(i+2)%m][k])/9));
 for(let n=0;n<2;n++){const o=[];r.forEach(([a,b],i)=>{const[c,d]=r[(i+1)%r.length];o.push([a*.75+c*.25,b*.75+d*.25],[a*.25+c*.75,b*.25+d*.75])});r=o}return r}
// The nearest edge: {mi, la, lo}
function dzEdge(la,lo,rings){let best=null;const k=Math.cos(la*Math.PI/180);
 for(const r of rings)r.forEach((p,i)=>{const q=r[(i+1)%r.length],x=(q[1]-p[1])*k,y=q[0]-p[0],t=Math.max(0,Math.min(1,((lo-p[1])*k*x+(la-p[0])*y)/(x*x+y*y||1))),
  a=p[0]+t*y,o=p[1]+t*(q[1]-p[1]),mi=milesJS(la,lo,a,o);if(!best||mi<best.mi)best={mi,la:a,lo:o}});return best}
// What a tap says: inside the area, or (in season) just outside it; "" anywhere else
function dzText(d,rings,la,lo,c=ctParts()){
 const inside=rings.some(r=>inRing(la,lo,r)),now=dzNow(d,c),e=dzEdge(la,lo,rings);if(!e||!inside&&!(now&&e.mi<=DZ_NEAR))return"";
 const mi=e.mi<1?"under a mile":`about ${Math.round(e.mi)} mile${Math.round(e.mi)>1?"s":""}`,way=dir8(bearingTo([la,lo],[e.la,e.lo]));
 if(!inside)return`<b>Just outside the dead zone</b> The edge is ${mi} ${way}. Shrimp and bottom fish pushed out by low oxygen often crowd within a couple of miles of it, so this side is worth a look. Surveyed ${dzWhen(d)}. ${dzToday(d,c)}`;
 return now?`<b>Dead zone: low oxygen on the bottom</b> Surveyed ${dzWhen(d)}. Most fish and shrimp leave the bottom here. Fish higher up, like the upper part of a rig, or try the edge, ${mi} ${way}. ${dzToday(d,c)}`:
  `<b>Dead zone in ${+d.year||"a past summer"}</b> A ship found too little oxygen for most fish on the bottom here, ${dzWhen(d)}. ${dzToday(d,c)}`}
// Adds the dead zone under a tap to the tap's box
async function deadzoneTap(ll){
 const el=$("depthinfo"),g=()=>OVLAYER.deadzone&&OVLAYER.deadzone.layer.dz,here=()=>g()&&DEPTHPIN&&DEPTHPIN.getLatLng().equals(ll);if(!ll||!here())return;
 const z=g(),t=dzText(z.d,z.rings,ll.lat,ll.lng);if(!t)return;
 if(!z.rings.some(r=>inRing(ll.lat,ll.lng,r))){const k=await marshKindAt(ll).catch(()=>null);if(k&&k!=="water"||!here())return}   // the beach isn't "just outside"
 const old=el.querySelector(".dz-tap");if(old)old.remove();el.insertAdjacentHTML("afterbegin",`<span class="brk-tap dz-tap">${t}</span>`)}
function deadzoneOverlay(d){
 const now=dzNow(d),rings=(d.areas||[]).filter(r=>r.length>2).map(dzRing),lines=(d.lines||[]).filter(l=>l.length>1);
 if(!rings.length&&!lines.length)return{layer:null,note:"no survey map to show"};
 // stripes, so the chart and the sea under them still read; a white edge keeps it clear on dark water
 const R=L.svg({padding:.5}),o={renderer:R,interactive:false,lineJoin:"round"},dash=now?null:"7 6",G=L.layerGroup([
  ...rings.map(r=>L.polygon(r,{...o,stroke:false,fillColor:"url(#dzhatch)",fillOpacity:now?.75:.5})),
  ...[["#fff",now?5:4,.85],[DZ_COL,2.4,1]].flatMap(([color,weight,opacity])=>[...rings.map(r=>L.polygon(r,{...o,fill:false,color,weight,opacity,dashArray:color===DZ_COL?dash:null})),
   ...lines.map(l=>L.polyline(l,{...o,color,weight,opacity,dashArray:color===DZ_COL?dash:null}))])]);
 G.dz={d,rings};
 G.on("add",()=>{const s=R._container;if(s&&!s.querySelector("#dzhatch"))s.insertAdjacentHTML("afterbegin",`<defs><pattern id="dzhatch" width="12" height="12" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0H12V12H0Z" fill="${DZ_COL}" fill-opacity=".22"/><path d="M2 0V12" stroke="${DZ_COL}" stroke-width="3"/><path d="M4.25 0V12" stroke="#fff" stroke-width="1.5" stroke-opacity=".7"/></pattern></defs>`)});
 return{layer:G,note:`<span class="dzkey${now?"":" past"}"></span>${now?"Dead zone: low oxygen on the bottom":"Past dead zone"}, <b>surveyed ${dzWhen(d)}</b>. ${
  now?"Fish the edges or up off the bottom":ctParts().mo>=5&&ctParts().mo<=10?"An old map: this summer's usually comes out in August":"Not there now: it forms each summer and clears in the fall"}${rings.length?". Tap it for more":""}`};
}
// ---- Compare spots side by side ----
let CMP=null,CMP_Z=null;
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
 const rows=[[nowState().old?`Score at the last readings (${readDay()})`:"Score now",x=>x.r.gate?`<span class="note">${esc(x.r.gate)}</span>`:`<b style="color:${col(x.r.total)}">${x.r.total}</b> ${lab(x.r.total)}`],
  ["Best 3 hours (next 36 h)",x=>x.w?`<b style="color:${col(x.w.v)}">${x.w.v}</b> ${esc(winTxt(x.w))}`:"—"],
  ["Wind &amp; waves score",x=>x.r.wind?`<b style="color:${col(x.r.wind.score)}">${x.r.wind.score}</b> ${lab(x.r.wind.score)}`:"—"],
  ["Wind",x=>x.c.wind!=null?`${x.c.wind} mph${x.c.wdir!=null?" "+windCompass(x.c.wdir):""}`:"—"],
  ["Water temp",x=>x.c.temp!=null?x.c.temp+"°F":"—"],
  ["Visibility",x=>x.c.vis!=null?x.c.vis+" ft":"—"],
  ["Salinity",x=>x.c.sal!=null?x.c.sal+" ppt":"—"],
  ["Tide",x=>x.c.tide||"—"],
  ["Tidal current",x=>x.c.tcur!=null?`${x.c.tcur} kt ${(x.c.tdir||"").toLowerCase()}`:"—"],
  ["Waves",x=>x.c.wave!=null?(x.c.wave<1?"under 1 ft":x.c.wave+" ft"):"—"],
  ["Alerts",x=>(x.s.alerts||[]).length?`<span style="color:var(--r)">${esc(x.s.alerts.map(a=>a.event).join(", "))}</span>`:x.s.alerts?"None":"Couldn't check"]];
 const opt=cur=>DATA.spots.map(s=>`<option value="${s.id}"${s.id===cur?" selected":""}>${esc(s.name)}</option>`).join("");
 el.innerHTML=`<h3>Compare spots: ${SP[sp].name}</h3><div style="overflow-x:auto"><table class="cmp"><tr><th></th>${R.map((x,i)=>`<th><select data-cmp="${i}" aria-label="Spot ${i+1}">${opt(x.s.id)}</select></th>`).join("")}</tr>
  ${rows.map(([l,fn],ri)=>`<tr><td class="note">${l}</td>${R.map(x=>`<td${ri===0&&!x.r.gate&&x.r.total===top?' class="win"':""}>${fn(x)}</td>`).join("")}</tr>`).join("")}</table></div>`;
 el.querySelectorAll("[data-cmp]").forEach(s=>s.onchange=()=>{CMP[+s.dataset.cmp]=s.value;compareSpots()});
}
// ---- Season calendar ----
function seasonCal(){
 const el=$("seasonbody");if(!el||el.dataset.done===sp)return;el.dataset.done=sp;
 const m=ctParts().mo-1,shade=v=>v==null?"transparent":`color-mix(in srgb, var(--g) ${Math.round(v*100)}%, var(--bg))`;
 const closedIn=(p,mi)=>{if(!p.closed&&!p.dated)return false;const now=ctParts(),y=now.y+(mi<now.mo-1?1:0);   // the next 12 months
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
// Tiles are fetched readable (CORS: NOAA and USGS allow it), so the browser counts their real size; the old
// "no-cors" copies were counted at about 1 MB each against the phone's storage
async function savedTilesInfo(){
 if(!("caches" in window))return null;const c=await caches.open(TILE_CACHE),keys=await c.keys();let mb=null;
 try{const e=navigator.storage&&navigator.storage.estimate&&await navigator.storage.estimate();if(e&&e.usage!=null)mb=e.usage/1e6}catch(e){}
 return{n:keys.length,mb}}
async function showSavedTiles(){const el=$("delmap");if(!el)return;const i=await savedTilesInfo().catch(()=>null);
 el.hidden=!i||!i.n;if(i&&i.n)el.textContent=`Delete saved map areas (${i.n.toLocaleString()} tiles)`}
async function deleteSavedMaps(){
 if(!("caches" in window))return;await caches.delete(TILE_CACHE);
 $("savemapmsg").textContent="Saved map areas deleted.";showSavedTiles()}
// fetch, given up and asked again if no answer has begun after each of these seconds (the street names' server stalls at random)
async function askAgain(u,secs){for(const s of secs){const a=new AbortController(),t=setTimeout(()=>a.abort(),s*1000);try{return await fetch(u,{mode:"cors",credentials:"omit",signal:a.signal})}catch(e){if(s===secs[secs.length-1]||e.name!=="AbortError")throw e}finally{clearTimeout(t)}}}
async function saveMapOffline(){
 const msg=t=>{$("savemapmsg").textContent=t};
 if(!MAP||!BASELAYER||!("caches" in window))return msg("Offline maps aren't supported in this browser.");
 const base=$("basesel").value;
 const b=MAP.getBounds(),zm=BASES[base].save||BASES[base].max,z0=Math.min(zm,Math.max(5,MAP.getZoom())),z1=Math.min(z0+3,zm),tz=BASELAYER._tileZoom;let urls=[];
 const t=(lat,lon,z)=>[Math.floor((lon+180)/360*2**z),Math.floor((1-Math.log(Math.tan(lat*Math.PI/180)+1/Math.cos(lat*Math.PI/180))/Math.PI)/2*2**z)];
 if(base==="marsh"){try{urls=await marshUrls(b,t,z0,z1)}catch(e){return msg("Couldn't reach the map. Try again with a connection.")}}
 else for(let z=z0;z<=z1;z++){const[x0,y0]=t(b.getNorth(),b.getWest(),z),[x1,y1]=t(b.getSouth(),b.getEast(),z);
  BASELAYER._tileZoom=z;   // Leaflet's own tile layers take the zoom from here, not from the tile asked for
  for(let x=x0;x<=x1;x++)for(let y=y0;y<=y1;y++)if(base!=="street"||z>8)urls.push(BASELAYER.getTileUrl({x,y,z}))}
 BASELAYER._tileZoom=tz;urls=[...new Set(urls)];
 if(base==="shade"||base==="street")try{urls=[...urls,...await marshUrls(b,t,z0,z1)]}catch(e){return msg("Couldn't reach the map. Try again with a connection.")}   // both are drawn on our own map
 if(OVLAYER.depth)urls.push(...await depthOfflineUrls(b,t));
 if(urls.length>1500)return msg(`That's ${urls.length.toLocaleString()} map tiles. Zoom in closer to the area you fish, then try again.`);
 const c=await caches.open(TILE_CACHE);let done=0,ok=0,miss=0,gone=0,full=false;   // gone: USGS has no tile there (open water), so trying again won't help
 const work=urls.slice(),run=async()=>{while(work.length&&!full){const u=work.pop();
   try{const r=await askAgain(u,/tigerweb/.test(u)?[5,8,40]:[60]);if(r.status===404&&/nationalmap/.test(u)){gone++}else if(!r.ok){miss++}else{await c.put(u,r);ok++}}
   catch(e){if(e&&e.name==="QuotaExceededError")full=true;else miss++}
   msg(`Saving map… ${++done} of ${urls.length}`)}};
 await Promise.all([run(),run(),run(),run()]);
 const z=`zoom ${z0}–${z1}`;
 if(full)msg(`The phone's storage for this site is full: saved ${ok} of ${urls.length} tiles (${z}). Delete saved map areas, or save a smaller area.`);
 else if(!ok)msg(`Couldn't save any of the ${urls.length} map tiles (no signal, or the map server is down). Try again with a connection.`);
 else msg(`Saved ${ok} of ${urls.length-gone} map tiles for this area (${z}). They'll show with no signal.${miss?` ${miss} couldn't be downloaded; try again for those.`:""}`);
 showSavedTiles();
}
// Depth tiles for "Save this area for offline": every listed tile of the regions in view, down to zoom 14, plus
// index.json and the regions' sources.json (read back by depthJSON with no signal)
async function depthOfflineUrls(b,t){
 const regs=await depthIndex();if(!regs)return[];const out=[DEPTH_DIR+"index.json"],z0=Math.max(10,MAP.getZoom());
 for(const r of regs){const[w,s,e,n]=r.box;if(e<b.getWest()||w>b.getEast()||n<b.getSouth()||s>b.getNorth())continue;
  const m=await depthRegion(r.id);if(!m)continue;out.push(depthPath(r.id)+"sources.json");
  for(let z=Math.min(z0,m.zmax);z<=Math.min(z0+3,m.zmax);z++){   // the same four zooms as the base map's tiles
   const[x0,y0]=t(b.getNorth(),b.getWest(),z),[x1,y1]=t(b.getSouth(),b.getEast(),z),h=m.have[z]||new Set();
   for(let x=x0;x<=x1;x++)for(let y=y0;y<=y1;y++)if(h.has(x+"/"+y))out.push(depthPath(r.id)+z+"/"+x+"/"+y+".png")}}
 return out.map(u=>new URL(u,location.href).href)}
// ---- Tropical storms (NHC): banner, map layer, and effect on offshore go / no-go ----
const WWCOL={HWR:"#e0161b",HWA:"#ff6ec7",TWR:"#2563eb",TWA:"#f2c200"},WWTXT={HWR:"Hurricane warning",HWA:"Hurricane watch",TWR:"Tropical storm warning",TWA:"Tropical storm watch"};
const NHC_LINK=`<a href="https://www.nhc.noaa.gov/" target="_blank" rel="noopener">National Hurricane Center</a>`;
const tropAge=t=>(Date.now()-new Date(t).getTime())/36e5,TROP_OLD_H=3;     // the job runs hourly; NHC updates every 3 to 6 hours
const tropAgo=h=>!(h>=0)?"at an unknown time":h<1.5?"about an hour ago":h<36?`${Math.round(h)} hours ago`:`${Math.round(h/24)} days ago`;
const tropIsOld=t=>!(tropAge(t)<=TROP_OLD_H);
const tropWhen=(t,day="short")=>{const d=new Date(t);return isNaN(d)?"":d.toLocaleString("en-US",{timeZone:CT_TZ,weekday:day,hour:"numeric",minute:d.getMinutes()?"2-digit":undefined})};
const tropStamp=t=>`${ovDate(t)}, ${new Date(t).toLocaleTimeString("en-US",{timeZone:CT_TZ,hour:"numeric",minute:"2-digit"})}`;
const tropMph=kt=>Math.round(kt*1.15078/5)*5;                              // NHC gives winds to the nearest 5 mph
// NHC's forecast points say "Hurricane Ida", its track and cone "Ida": keep the storm's own name
const tropName=n=>{const s=String(n||"");return s.replace(/^((major |post-tropical |potential |sub-?tropical |tropical )*(hurricane|cyclone|storm|depression) )+/i,"")||s};
const tropKind=kt=>kt>=96?["M","#7a0a8a",`Category ${kt>=137?5:kt>=113?4:3} hurricane`]:kt>=64?["H","#c4161b",`Category ${kt>=83?2:1} hurricane`]
 :kt>=34?["S","#f2c200","Tropical storm strength"]:["D","#2f7fc4","Weaker than a tropical storm"];
const tropPct=p=>{const n=parseInt(p,10);return isNaN(n)?0:n},tropPctCol=n=>n>=70?"#e0161b":n>=40?"#f08d45":"#f2d000";   // NHC's own colors
function tropTip(s,p){
 const[,,tau,kt0,,when,at]=p,kt=kt0!=null&&kt0<250?kt0:null,k=kt?tropKind(kt):null,wind=k?`${k[2]}, ${tropMph(kt)} mph winds`:"";
 if(!tau){const dir=["north","northeast","east","southeast","south","southwest","west","northwest"][Math.round((s.move_deg||0)/45)%8];
  return`<b>${esc(s.type)} ${esc(tropName(s.name))}</b>${s.advisory?` at ${esc(tropWhen(s.advisory))}`:", latest position"}<br>${wind}${s.gust_kt?`, gusts ${tropMph(s.gust_kt)}`:""}`
   +(s.move_kt&&s.move_deg!=null?`<br>Moving ${dir} at ${Math.round(s.move_kt*1.15078)} mph`:"")
   +(s.now_mi!=null?`<br>${s.now_mi<15?"Center at the Louisiana coast":`Center about ${(Math.round(s.now_mi/10)*10).toLocaleString()} miles from the Louisiana coast`}`:"")}
 return`<b>Forecast for ${at?esc(tropWhen(at,"long")):when?`${esc(String(when))} (storm's local time)`:`${Math.round(tau)} hours out`}</b><br>${wind?wind+"<br>":""}The center could be anywhere in the cone by then.`}
// Where NHC expects winds of 39 mph (k 1) or 74 mph (k 2) at some time in its forecast: its four wind distances at each
// forecast time, filled in every hour or two along the track, as rings to draw on top of each other
function tropReach(s,k){
 const at=new Map((s.points||[]).map(p=>[+p[2],p])),W=(s.winds||[]).filter(w=>w[k]&&at.has(w[0])),o=[];
 W.forEach((w,i)=>{const n=W[i+1],a=at.get(w[0]),b=n&&at.get(n[0]),m=n&&n[0]-w[0]<=24?Math.max(1,Math.round((n[0]-w[0])*k/2)):1;
  for(let j=0;j<m;j++){const f=j/m,mix=(x,y)=>f?x+(y-x)*f:x,la=mix(a[0],b&&b[0]),lo=mix(a[1],b&&b[1]),c=Math.cos(la*Math.PI/180),g=[];
   w[k].forEach((v,q)=>{const R=mix(v,n&&n[k]&&n[k][q])/60;if(!R)return g.push([la,lo]);
    for(let t=0;t<=90;t+=9){const z=(q*90+t)*Math.PI/180;g.push([la+R*Math.cos(z),lo+R*Math.sin(z)/c])}});o.push(g)}});
 return o}
const TROP_WIND=[[1,"#f08a24","#a34b00"],[2,"#e0161b","#7a0a0e"]];
function tropOverlay(d){
 if(!TROP_NOTE_ON){TROP_NOTE_ON=true;$("ovnote").addEventListener("click",e=>{if(e.target.closest("[data-tropfit]"))tropFit(TROP_SHOWN)})}
 TROP_SHOWN=d;
 const ls=[],R=L.svg(),storms=d.storms||[],out=d.outlook||[],tip={className:"troptip",direction:"top",opacity:1};
 const halo=(p,w,o)=>ls.push(L.polyline(p,{renderer:R,color:"#fff",weight:w,opacity:o,interactive:false}));
 const mark=(ll,cls,html,t,z)=>{const m=L.marker(ll,{keyboard:!!t,interactive:!!t,bubblingMouseEvents:false,zIndexOffset:z,icon:L.divIcon({className:"tropt "+cls,iconSize:cls==="tropa"?[46,28]:/^t-now/.test(cls)?[30,30]:[22,22],html})});
  if(t)m.bindTooltip(t,{...tip,offset:[0,-12]}).on("tooltipopen",tropTipFit);ls.push(m)};
 for(const o of out){const n=tropPct(o.prob7),c=tropPctCol(n),n2=tropPct(o.prob2);
  const t=`<b>Area to watch, no storm yet</b><br>${n}% chance one forms here in the next 7 days${o.prob2!=null?`, ${n2}% in the next 2 days`:""}.`;
  for(const ring of o.rings){halo([...ring,ring[0]],5,.55);
   ls.push(L.polygon(ring,{renderer:R,color:c,weight:2.5,dashArray:"7 5",fillColor:c,fillOpacity:.14,interactive:false}))}
  const b=o.rings[0]&&L.latLngBounds(o.rings[0]);if(b)mark(b.getCenter(),"tropa",`<span>${n}%</span>`,t,-900)}
 if(!MAP.getPane("tropwind")){const p=MAP.createPane("tropwind");p.style.zIndex=390;p.style.pointerEvents="none"}
 const RW=L.svg({pane:"tropwind",padding:.5});
 for(const[k,c,edge] of TROP_WIND)for(const w of[4,0])for(const s of storms)for(const g of tropReach(s,k))   // every edge first, then the fills over them, so only the outside edge shows
  ls.push(L.polygon(g,{renderer:RW,pane:"tropwind",interactive:false,stroke:!!w,color:edge,weight:w,fillColor:c,fillOpacity:1}));
 for(const s of storms){
  for(const ring of s.cone||[])ls.push(L.polygon(ring,{renderer:R,stroke:false,fillColor:"#fff",fillOpacity:.32,interactive:false}));
  for(const ring of s.cone||[]){const r=[...ring,ring[0]];halo(r,4.5,.75);ls.push(L.polyline(r,{renderer:R,color:"#1c2733",weight:2,interactive:false}))}
  for(const p of s.track||[]){halo(p,5,.8);ls.push(L.polyline(p,{renderer:R,color:"#1c2733",weight:2.5,dashArray:"2 6",interactive:false}))}
  for(const w of s.ww||[]){halo(w.path,9,.85);ls.push(L.polyline(w.path,{renderer:R,color:WWCOL[w.kind]||"#e0161b",weight:5.5}).bindTooltip(`<b>${WWTXT[w.kind]||"Storm watch or warning"}</b> for this stretch of coast`,{...tip,sticky:true}))}
  for(const p of s.points||[]){const[la,lo,tau,kt,,,at]=p,k=tropKind(kt||0),day=tau%24===0;
   mark([la,lo],`${tau?day?"t-day":"t-half":"t-now"}${k[0]==="S"?" t-dk":""}`,`<i style="background:${k[1]}">${kt?k[0]:"?"}</i>${tau?at?`<span>${esc(tropWhen(at))}</span>`:"":`<span>${esc(tropName(s.name))}</span>`}`,tropTip(s,p),tau?-800:-700)}
 }
 const head=tropIsOld(d.generated)?`<b class="tropold">Old storm info: last checked ${tropAgo(tropAge(d.generated))}. Don't rely on it. Check the ${NHC_LINK}.</b> `:"",
  tail=` Checked ${tropStamp(d.generated)} Central. ${head?"":`Official word: ${NHC_LINK}.`}`,noOut=d.outlook_ok===false?" The list of areas to watch didn't load.":"";
 if(!ls.length){const m=+new Date().toLocaleDateString("en-US",{timeZone:CT_TZ,month:"numeric"}),season=m>=6&&m<=11;
  return{layer:null,note:head?head+`It showed no storms then.`:`none active in the Atlantic or Gulf${noOut?"."+noOut:", and no areas to watch."}${season?"":" Hurricane season is June 1 to November 30."}${tail}`}}
 const line=(c,t,dash)=>`<span class="tropk"><span class="legendline" style="border-color:${c}${dash?";border-top-style:dashed":""}"></span>${t}</span> `,kinds=new Set(storms.flatMap(s=>(s.ww||[]).map(w=>w.kind)));
 const lg=L.layerGroup(ls),z=()=>{const c=MAP.getContainer().classList,n=MAP.getZoom();c.toggle("trop-far",n<5);c.toggle("trop-mid",n===5)};
 z();lg.on("add",()=>{MAP.on("zoomend",z);z()}).on("remove",()=>MAP.off("zoomend",z));
 return{layer:lg,note:head+storms.map(s=>{const adv=s.advisory,h=adv?tropAge(adv):0;
   return`<b>${esc(s.type)} ${esc(tropName(s.name))}</b>${s.wind_kt?`, ${tropMph(s.wind_kt)} mph`:""}${adv?h>9?`. <b class="tropold">Its last advisory is ${tropAgo(h)}</b>`:`, ${esc(tropWhen(adv))} advisory`:""}.`
    +(s.now_mi!=null&&s.move_kt&&s.move_deg!=null?` ${s.now_mi<15?"At the Louisiana coast":`About ${(Math.round(s.now_mi/10)*10).toLocaleString()} miles from the Louisiana coast`}, moving ${RADAR_DIR[Math.round(s.move_deg/45)%8]} at ${Math.round(s.move_kt*1.15078)} mph.`:"")
    +(s.coast_wind?` <b>${Date.parse(s.coast_wind)>Date.now()?`Winds of 39 mph could reach the Louisiana coast as early as ${esc(tropWhen(s.coast_wind))}`:"Winds of 39 mph may already be reaching the Louisiana coast"}.</b>`:"")
    +(s.wind_kt>=34&&!tropReach(s,1).length?" How far its strong winds reach didn't load.":"")
    +((s.missing||[]).includes("ww")?` <b class="tropold">Watches and warnings didn't load; they may be out of date here.</b>`:"")}).join(" ")
  +(storms.length||out.length?` <button type="button" class="tropfit" data-tropfit>${storms.length?storms.length>1?"Show storms":"Show storm":"Show areas"}</button>`:"")+`<div class="dlong">`
  +(storms.length?line("#1c2733","where the center may go; danger reaches farther"):"")
  +(w=>w.length?`<span class="tropk">winds expected: ${w.map(([k,c])=>`<i class="tropw" style="background:${c}"></i>${k>1?"74":"39"}+ mph`).join("&ensp;")}</span> `:"")(TROP_WIND.filter(([k])=>storms.some(s=>tropReach(s,k).length)))
  +["HWR","HWA","TWR","TWA"].filter(k=>kinds.has(k)).map(k=>line(WWCOL[k],WWTXT[k].toLowerCase())).join("")
  +(storms.length?`<span class="tropk">D depression, S storm, H hurricane, M major hurricane</span> `:"")
  +(out.length?line(tropPctCol(Math.max(...out.map(o=>tropPct(o.prob7)))),"area to watch, and its 7-day chance",1)+" ":"")
  +`</div><div>${noOut}${head?"":tail}</div>`};
}
let TROP_SHOWN=null,TROP_NOTE_ON=false;
// Keep an opened storm tip on the screen: slide it in from the sides, and put it under the dot near the top
function tropTipFit(e){
 const el=e.tooltip.getElement(),c=el.style;c.marginLeft=c.marginTop="";
 const a=el.getBoundingClientRect(),b=MAP.getContainer().getBoundingClientRect(),cs=getComputedStyle(el);
 const dx=Math.max(0,b.left+8-a.left)-Math.max(0,a.right-b.right+(isPhoneLayout()&&a.top<b.top+190?114:8));   // clear of the Layers buttons
 if(dx)c.marginLeft=parseFloat(cs.marginLeft)+dx+"px";
 if(a.top<b.top+8)c.marginTop=parseFloat(cs.marginTop)+a.height+36+"px"}
function tropFit(d){
 if(!MAP||!d)return;const pts=[[29.3,-90.5]];
 for(const s of d.storms||[])for(const p of s.points||[])if(p[2]<=48)pts.push([p[0],p[1]]);
 if(!(d.storms||[]).length)for(const o of d.outlook||[])for(const r of o.rings)pts.push(...r);
 const phone=isPhoneLayout(),opt={paddingTopLeft:phone?[30,60]:[320,60],paddingBottomRight:phone?[60,190]:[90,120],maxZoom:7};
 if(pts.length>1)MAP.fitBounds(L.latLngBounds(pts),opt);if(MAP.getZoom()<4)MAP.setZoom(4)}
// Each data refresh: get the storm file again (other layers keep their first copy), and keep the "last checked" line true
async function tropRefresh(){
 const o=OVLAYER.tropical;if(!o)return;
 const f=OVF.tropical,old=await OVDATA[f];delete OVDATA[f];const d=await ovData(f)||old;
 if(d)OVDATA[f]=Promise.resolve(d);else delete OVDATA[f];
 if(!d||OVLAYER.tropical!==o||!MAP)return;
 const same=old&&d.generated===old.generated,n=tropOverlay(d);
 if(!n.layer)n.note="Tropical storms: "+n.note;
 if(same&&n.layer)o.note=n.note;else{MAP.removeLayer(o.layer);OVLAYER.tropical={layer:n.layer||L.layerGroup(),note:n.note};OVLAYER.tropical.layer.addTo(MAP)}
 renderOvNote();
}
function tropBanner(){
 const el=$("tropbar"),t=DATA&&DATA.tropical;if(!el)return;
 const mon=+new Date().toLocaleDateString("en-US",{timeZone:CT_TZ,month:"numeric"}),link=NHC_LINK.replace(/>[^<]+</,">Hurricane center<");
 // null: the hourly job got nothing from NHC for 12 hours. In hurricane season, silence would read as "no storms"
 if(t===null&&mon>=6&&mon<=11){el.className="tropbar l2";el.hidden=false;el.innerHTML=`<span>Storm info isn't loading right now. That doesn't mean there are no storms.</span> ${link}`;return}
 if(!t||t.rank<2){el.hidden=true;return}
 const old=t.stale||tropIsOld(t.generated);
 el.className="tropbar l"+t.rank;el.hidden=false;
 el.innerHTML=`<span>${old?`Last checked ${tropAgo(tropAge(t.generated))}, so this may have changed. `:""}🌀 ${esc(t.text)}</span>
  <button type="button" id="tropmap">Show on map</button>${link}`;
 $("tropmap").onclick=showTropical;
}
async function showTropical(){
 const cb=document.querySelector('#overlays [data-ov="tropical"]'),m=$("mapcard");if(MAP&&isPhoneLayout())setMapFull(true);else if(m&&m.scrollIntoView)m.scrollIntoView({behavior:"smooth",block:"start"});
 if(cb&&!cb.checked){cb.checked=true;moreCount();await setOverlay("tropical",true)}
 if(MAP&&DATA&&DATA.tropical&&DATA.tropical.rank>=2){if(isPhoneLayout())await new Promise(r=>setTimeout(r,380));   // the map is still growing to full screen
  MAP.invalidateSize({animate:false});tropFit(await ovData(OVF.tropical))}
}
let NOTE_ALL=false;   // every line of a long map key is showing
function renderOvNote(){
 const sat=SATKEY&&!SATKEY.startsWith("<")?[SATKEY]:[],ls=[...sat,...Object.values(OVLAYER).map(o=>o.note),PHOTO_NOTE].filter(Boolean),box=$("ovnote");
 const moves=Object.keys(OVLAYER).some(x=>x==="breaks"||x==="color"||x==="ssh")?"Satellite analysis; lines move daily.":"";
 const bar=SATKEY.startsWith("<"),n=ls.length+(bar?1:0),W=!!OVLAYER.wind,ph=isPhoneLayout(),big=bar+!!OVLAYER.depth+!!OVLAYER.radar+!!OVLAYER.tropical;
 // A long key would cover the map: from 3 layers one line each, and just a button from 5, on a phone from 3 with tall keys or any with the wind bar. Storms, and the radar's time beside the wind bar, stay
 const fold=n>4||ph&&(W?n>1:big>2),many=n>2||fold;
 box.innerHTML=shadeNote()+(SATKEY.startsWith("<")?SATKEY:"")+(ls.length>1?ls.map(x=>`<div class="ovrow${/<(button|div)|couldn't load|tropical storms/i.test(x)?" whole":""}${/tropical storms|data-tropfit/i.test(x)||ph&&W&&/radkey/.test(x)?" stay":""}">${x}</div>`).join("")+(moves?`<div class="ovrow">${moves}</div>`:"")
  :ls.join("")+(moves?" · "+moves:""))+(many?`<button type="button" class="t ovmore" aria-expanded="${NOTE_ALL}">${NOTE_ALL?(fold?"Hide key":"Less"):fold?`Map key (${n} layers)`:"More"}</button>`:"");
 box.classList.toggle("brief",many&&!NOTE_ALL);box.classList.toggle("fold",fold&&!NOTE_ALL);box.classList.toggle("long",many&&NOTE_ALL);
 const m=box.querySelector(".ovmore");if(m)m.onclick=()=>{NOTE_ALL=!NOTE_ALL;renderOvNote();$("ovnote").querySelector(".ovmore").focus()};
 const b=$("shagain");if(b)b.onclick=()=>BASELAYER.again()}
const OVREQ={},OVWANT={};
async function setOverlay(k,on){
 if(!MAP)return;const req=OVREQ[k]=(OVREQ[k]||0)+1;OVWANT[k]=on;
 if(OVLAYER[k]){MAP.removeLayer(OVLAYER[k].layer);delete OVLAYER[k]}
 if(k==="depth"&&!on)depthUnhook();                 // no 15-minute tick or move hook with the layer off
 if(on){const o=await buildOverlay(k);if(OVREQ[k]!==req){if(k==="depth"&&!OVWANT[k])depthUnhook();return}   // turned off (or on again) while it loaded
  if(o.layer){o.layer.addTo(MAP);OVLAYER[k]=o}else OVLAYER[k]={layer:L.layerGroup(),note:`${{weeds:"Weedlines",breaks:"Temp breaks",color:"Color lines",ssh:"Loop Current",rigs:"Rigs",reefs:"Artificial reefs",oysters:"Oyster reefs",depth:"Water depth",grass:"Grass beds",launches:"Boat launches",tropical:"Tropical storms",radar:"Radar",deadzone:"Dead zone",friends:"Friends' spots"}[k]}: ${o.note}`}}
 if(k==="depth"&&matchMedia("(max-width:899px)").matches)$("depthinfo").classList.add("hint");   // phone: the legend comes back
 renderOvNote();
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
  if(FC&&FC.spots&&FC.spots[s.base])FC.spots[s.id]=FC.spots[s.base];
  const w=LIVE_WX.get(s.id);if(w&&Date.now()-w.at<LIVE_WX_MS)applyLiveWx(s,w)}
}
// Your own pins: the weather at the pin, asked for only when you open one (nothing about your pins leaves the
// phone until then), at about 1 km (2 decimals; Open-Meteo's grid is coarser than that), and kept 20 minutes
const LIVE_WX=new Map(),LIVE_WX_MS=20*6e4;
function applyLiveWx(s,w){COND_CACHE.delete(s);Object.assign(s.conditions,w.cond);
 const src={source:"Open-Meteo near your pin",age_min:Math.round((Date.now()-w.at)/6e4)};Object.assign(s.quality.sources=s.quality.sources||{},{wind_mph:src,cloud:src,...(w.cond.pres?{pres:src}:{})})}
async function liveWeather(s){
 const w0=LIVE_WX.get(s.id);if(w0&&Date.now()-w0.at<LIVE_WX_MS)return;
 try{
  const r=await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${(+s.lat).toFixed(2)}&longitude=${(+s.lon).toFixed(2)}&current=wind_speed_10m,wind_direction_10m,cloud_cover,surface_pressure&hourly=surface_pressure&past_hours=4&forecast_hours=1&wind_speed_unit=mph&timezone=GMT`);
  if(!r.ok)return;const j=await r.json(),c=j.current,h=j.hourly;
  const i=h.time.findIndex(t=>Date.parse(t+"Z")>=Date.parse(c.time+"Z")-3*36e5),d=i>=0&&h.surface_pressure[i]!=null?c.surface_pressure-h.surface_pressure[i]:null;
  const cond={wind:Math.round(c.wind_speed_10m),wdir:Math.round(c.wind_direction_10m),cloud:Math.round(c.cloud_cover)};
  if(d!=null)cond.pres=d<=-1?"Falling":d>=1?"Rising":"Steady";
  const w={at:Date.now(),cond};LIVE_WX.set(s.id,w);
  const cur=DATA&&DATA.spots.find(x=>x.id===s.id);if(cur)applyLiveWx(cur,w);
  if(DATA&&sel===s.id)render();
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
 itemGone("spot",id);saveMy(getMy().filter(m=>m.id!==id));if(MK[id]&&MAP){MAP.removeLayer(MK[id]);delete MK[id]}
 DATA.spots=DATA.spots.filter(s=>s.id!==id);if(sel===id)sel=bestSpotId(sp);render();
}
function regsHTML(spId,spot){
 const p=SP[spId],R=regFor(spId,spot),fresh=FRESH_SP.has(spId),cl=closedNow(p),chk=new Date(REGS_CHECKED+"T12:00:00").toLocaleDateString([],{timeZone:CT_TZ,month:"short",day:"numeric",year:"numeric"});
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
 const pool=DATA.spots.filter(s=>s.lat!=null&&!s.user),area=getArea();
 // With a plan from a home area: the pick, its backups and the home town
 if(area&&PLAN.fish===sp&&PLAN.ids.length){const H=homeTown(),pts=pool.filter(s=>PLAN.ids.includes(s.id)).map(s=>[s.lat,s.lon]);if(H&&areaOf(H)===area)pts.push([H.lat,H.lon]);if(pts.length>1)return pts}
 let pts=area?pool.filter(s=>nearHome(s,area)&&(s.zone==="offshore")===(SP[sp].zone==="offshore")):[];
 if(pts.length<2){const top=pool.map(s=>({s,r:score(sp,s)})).filter(x=>!x.r.gate).sort((a,b)=>b.r.total-a.r.total).slice(0,8).map(x=>x.s);
  pts=top.length?top.filter(s=>milesJS(s.lat,s.lon,top[0].lat,top[0].lon)<=80):[];         // the best spot and the good ones near it
  if(pts.length===1){const n=pool.filter(s=>s!==pts[0]&&milesJS(s.lat,s.lon,pts[0].lat,pts[0].lon)<=25);if(n.length)pts=pts.concat(n)}}
 if(pts.length<2)pts=pool;
 return pts.map(s=>[s.lat,s.lon])}
function fitStart(){if(!MAP||!DATA)return;try{MAP.fitBounds(startPoints(),{paddingTopLeft:[30,40],paddingBottomRight:isPhoneLayout()?[125,70]:[30,30],maxZoom:10})}catch(e){}}
function mapInit(){
 if(typeof L==="undefined"||MAP){if(typeof L==="undefined")$("mapcard").hidden=true;return}
 try{MAP=L.map("map",{scrollWheelZoom:false,tapTolerance:15,touchZoom:true,dragging:true});
  let base="marsh";try{base=localStorage.getItem("la-fish-mapbase")||"marsh";
   // The chart used to be the map everyone started on, and was saved as if they'd chosen it: move them over once
   if(!localStorage.getItem("oc-map2")){localStorage.setItem("oc-map2","1");if(base==="chart")base="marsh"}}catch(e){}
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
  // Phones: the sheet covers the map, so a button that stays in view goes back to it, saying how many layers are on
  const showN=()=>{const n=document.querySelectorAll("#overlays input:checked").length;$("layersshow").textContent=n?`Show map · ${n} layer${n>1?"s":""} on`:"Show map"};
  $("layersshow").onclick=()=>{lp(false);const b=$("layersbtn");if(b)b.focus()};$("mapbar").addEventListener("change",showN);showN();
  document.addEventListener("keydown",e=>{if(e.key==="Escape"&&$("mapcard").classList.contains("layers-open")&&!document.querySelector("dialog[open]")){lp(false);const b=$("layersbtn");if(b)b.focus()}});
  let ME=null;
  $("locate").onclick=()=>{if(!navigator.geolocation){$("depthinfo").textContent="Location isn't available in this browser.";return}
   $("depthinfo").textContent="Finding you…";
   navigator.geolocation.getCurrentPosition(p=>{const ll=[p.coords.latitude,p.coords.longitude];
    if(ME)MAP.removeLayer(ME);ME=L.circleMarker(ll,{radius:8,color:"#fff",weight:3,fillColor:"#2f8cff",fillOpacity:1}).addTo(MAP);
    MAP.setView(ll,Math.max(MAP.getZoom(),11));depthAt({lat:ll[0],lng:ll[1]})},
    ()=>{$("depthinfo").textContent="Couldn't get your location (permission off or no signal)."},{enableHighAccuracy:true,timeout:15000})};
  MAP.on("click",e=>{const id=pinNear(e.containerPoint),ll=e.latlng;if(id)return MK[id].fire("click");$("pinprev").hidden=true;   // a spot's card would hide what this tap finds
   if(reefTap(e.containerPoint))return;if(rigTap(e.containerPoint)){deadzoneTap(DEPTHPIN&&DEPTHPIN.getLatLng());return}
   const d=Promise.resolve(depthAt(ll));sstTap(ll,d);breakTap(ll);deadzoneTap(ll);d.catch(()=>{}).then(()=>{breakTap(ll);deadzoneTap(ll);photoTap(ll);weedTap(ll)})});   // the break shows while the depth loads
  initOverlays();
  $("savemap").onclick=saveMapOffline;if($("delmap")){$("delmap").onclick=deleteSavedMaps;showSavedTiles()}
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
 if(OVLAYER.wind&&windRef())return windIcon(s);
 const na=!r||r.gate,v=na?"–":r.total;
 return L.divIcon({className:`pin${na?" na":""}${!na&&r.nogo?" nogo":""}${!na&&!r.nogo&&r.total>=90?" top":""}${s.id===sel?" sel":""}${s.user?" user":""}${s.zone==="offshore"?" off":""}`,iconSize:[0,0],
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
 if(day)list=list.map(({s,r})=>{if(r.gate)return{s,r};const w=dayScore(s,sp,day);return{s,r:w?{...r,total:w.v,win:w,nogo:boat()!=="none"&&w.lv===0}:{...r,gate:"no forecast for that day"}}});
 else list=list.map(({s,r})=>r.gate?{s,r}:{s,r:{...r,nogo:nogoNow(s)}});
 list.forEach(({s,r})=>{const m=MK[s.id];if(!m)return;
  const ok=s.id===sel||passesFilter(s,r,f,favs);if(ok)shown++;
  if(ok&&!MAP.hasLayer(m))m.addTo(MAP);else if(!ok&&MAP.hasLayer(m)){MAP.removeLayer(m);return}else if(!ok)return;
  m.setIcon(pinIcon(s,r));m.setZIndexOffset(s.id===sel?1000:0);
  m.unbindTooltip().bindTooltip(OVLAYER.wind&&windRef()?windTip(s):`${esc(s.name)}${day?` (${esc(dayLong(day))})`:""}: ${r.gate?"n/a":r.total+" "+lab(r.total)}${r.win?`, best ${esc(winTxt(r.win,false))}`:""}${!r.gate&&r.nogo?` · no-go for your ${esc(BOAT_SHORT[boat()]||"boat")}`:""}`,{direction:"top",offset:[0,-16]})});
 if(OVLAYER.wind)windBarSync();
 mapFilterUI(shown,list.length);
 list.forEach(({s,r})=>PINPRI[s.id]=r.gate?-1:r.nogo?r.total/200:r.total);
 declutterPins();
}
// When pins overlap (zoomed out), the best-scoring one keeps its full pin and the others become small
// dots; zooming in brings their labels back. The selected spot, starred spots and your own pins always
// keep a full pin. Tap a dot to open that spot.
const PINPRI={};
// A tap that just misses a pin (the dots are small, and decks move) opens the nearest one within reach of a fingertip
function pinNear(p){const reach=matchMedia("(pointer:coarse)").matches?24:10;let id=null,bd=reach;
 for(const k in MK){const m=MK[k];if(!MAP.hasLayer(m))continue;const q=MAP.latLngToContainerPoint(m.getLatLng()),d=Math.hypot(q.x-p.x,q.y-p.y);if(d<=bd){bd=d;id=k}}
 return id}
function declutterPins(){
 if(!MAP||!DATA)return;const favs=getFavs(),items=[],wind=!!(OVLAYER.wind&&windRef());
 for(const s of DATA.spots){const m=MK[s.id];if(!m||!MAP.hasLayer(m))continue;const el=m.getElement();if(!el)continue;
  const always=s.id===sel||s.user||favs.includes(s.id);
  items.push({el,always,w:wind?windWide(s):42,pri:(always?1e4:0)+(wind?windPri(s):0)+(PINPRI[s.id]??-1),p:MAP.latLngToContainerPoint(m.getLatLng())})}
 items.sort((a,b)=>b.pri-a.pri);
 const kept=[];
 for(const it of items){
  const clash=kept.some(k=>Math.abs(k.p.x-it.p.x)<(k.w+it.w)/2&&Math.abs(k.p.y-it.p.y)<30);
  const mini=!it.always&&clash;
  it.el.classList.toggle("mini",mini);
  if(!mini)kept.push(it);
 }
 windField(kept,items);
}

// ---- Wind and waves, boats and the wind map layer: the code is in wind.js; the time bar is wired up here ----
document.addEventListener("DOMContentLoaded",()=>{
 const rg=$("wbrange");if(!rg)return;
 let raf=0;rg.addEventListener("input",()=>{WIND_I=+rg.value;cancelAnimationFrame(raf);raf=requestAnimationFrame(windPins)});   // once a screen frame, however fast the thumb moves
 document.querySelectorAll("#windbar [data-wstep]").forEach(b=>b.onclick=()=>{const r=windRef();if(!r)return;WIND_I=Math.max(0,Math.min(r.n-1,windIdx()+ +b.dataset.wstep));windPins()});
 $("wbnow").onclick=()=>{WIND_I=-1;windPins()};
 $("wboff").onclick=()=>{const cb=document.querySelector('#overlays [data-ov="wind"]');cb.checked=false;cb.dispatchEvent(new Event("change",{bubbles:true}))};
});
// Fold-away sections of the detail card. Open/closed is remembered per section.
function secState(){try{return JSON.parse(localStorage.getItem("oc-secs")||"{}")||{}}catch(e){return{}}}
(()=>{const st=secState();document.querySelectorAll("details[data-fold]").forEach(d=>{if(st["f-"+d.dataset.fold]!=null)d.open=!!st["f-"+d.dataset.fold];
 d.addEventListener("toggle",()=>{const s2=secState();s2["f-"+d.dataset.fold]=d.open;try{localStorage.setItem("oc-secs",JSON.stringify(s2))}catch(e){}})})});
function sec(k,title,body,open){if(!body)return"";const st=secState()[k];
 return`<details class="dsec" data-sec="${k}"${(st==null?open:st)?" open":""}><summary>${title}</summary><div class="dsec-b">${body}</div></details>`}
// Oyster reefs, seed ground, artificial reefs and platforms near the spot (worked out by the hourly update from
// the map layers' files; map data only, it doesn't change the score)
function structHTML(spot){
 const S=spot.structure;if(!S)return"";
 const at=o=>o.mi<0.1?"at the spot":`${o.mi} mi ${o.dir}`,rows=[],layers=[];
 if(S.oyster){rows.push(`<b>Oyster reef</b> ${at(S.oyster)} <span class="note">(${esc(S.oyster.name)}${S.oyster.n>1?`; ${S.oyster.n} mapped within 3 mi`:""})</span>`);layers.push("oysters")}
 if(S.seed){rows.push(`<b>Inside</b> ${esc(S.seed)} <span class="note">(oyster harvest follows LDWF's seed ground seasons)</span>`);if(!layers.includes("oysters"))layers.push("oysters")}
 if(S.reef){rows.push(`<b>Artificial reef</b> ${esc(S.reef.name)}, ${at(S.reef)}${S.reef.n>1?` <span class="note">(${S.reef.n} reef sites within 5 mi)</span>`:""}`);layers.push("reefs")}
 if(S.rigs){rows.push(S.rigs.n>1?`<b>${S.rigs.n} platforms</b> within 5 mi <span class="note">(nearest ${S.rigs.mi} mi ${S.rigs.dir})</span>`:`<b>Nearest platform</b> ${at(S.rigs)}`);layers.push("rigs")}
 if(!rows.length)return"";
 return`<ul class="struct">${rows.map(x=>`<li>${x}</li>`).join("")}</ul>
  <p class="note">Measured from the spot's pin, from LDWF, NOAA and BOEM maps. Reefs get buried or moved and many oyster reefs were never mapped, so check your depth finder. Not for navigation.</p>
  <button type="button" class="t" data-structmap="${layers.join(",")}" data-lat="${spot.lat}" data-lon="${spot.lon}">Show on map</button>`;
}
document.addEventListener("click",e=>{const b=e.target.closest("[data-structmap]");if(!b)return;
 for(const k of b.dataset.structmap.split(",")){const cb=document.querySelector(`#overlays [data-ov="${k}"]`);if(cb&&!cb.checked){cb.checked=true;setOverlay(k,true)}}
 moreCount();
 if(document.body.classList.contains("nomap"))setMapHidden(false);
 if(isPhoneLayout())setMapFull(true);else{const m=$("mapcard");if(m&&m.scrollIntoView)m.scrollIntoView({behavior:"smooth",block:"start"})}
 if(MAP)MAP.setView([+b.dataset.lat,+b.dataset.lon],Math.max(MAP.getZoom(),12))});
let RANK_STATE=false,RANK_ALL=false,NA_OPEN=false;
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
// A new address (a pasted link, an edited hash, or a notification opening a spot while the page is open) also fires
// popstate, on an entry with no state, and so does back or forward between two addresses with no layer open: those
// are left alone so the hashchange handler opens the spot the address names.
addEventListener("popstate",e=>{
 if(e.state==null&&OVL_SKIP===0){try{history.replaceState({oc:1},"")}catch(x){}return}
 if(OVL_SKIP>0)OVL_SKIP--;
 else if(OVL.length)OVL.pop().close();
 else return;
 writeHash()});
try{if(history.state==null)history.replaceState({oc:1},"")}catch(e){}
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
  <p class="pp-why">${r.gate?esc(r.gate):verdictTxt(r)}</p>${OVLAYER.wind&&windRef()?`
  <p class="pp-why"><b>Wind${windTime()==="Now"?" now":", "+windTime()}:</b> ${windLine(spot)}</p>`:""}
  <div class="pp-btns"><button type="button" class="t on pp-go">See details</button><button type="button" class="t pp-log">Log a catch</button></div>`;
 el.hidden=false;
 el.querySelector(".pp-x").onclick=()=>{el.hidden=true};
 el.querySelector(".pp-log").onclick=()=>quickLog(sp,spot.id);
 el.querySelector(".pp-go").onclick=()=>{if(isPhoneLayout()){document.querySelectorAll(".panel-tabs [data-panel],#bnav [data-panel]").forEach(b=>b.classList.toggle("on",b.dataset.panel==="fish"));for(const p of ["fish","log","friends"])$("panel-"+p).hidden=p!=="fish";openSheet();return}
  setMapFull(false);showPanel("fish");setTimeout(()=>$("detail").scrollIntoView({behavior:"smooth",block:"start"}),360)};
}
function pick(noSheet){countView();
 const s=DATA&&DATA.spots.find(x=>x.id===sel);
 if(sel)ocEvent("spot:"+(s&&s.user?"mine":sel));                // your own pins count as one: no per-pin id
 if(s&&s.user)liveWeather(s);
 render();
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
document.addEventListener("click",e=>{const b=e.target.closest(".bb-ans,.bb-alt");if(!b||!SP[b.dataset.k])return;sp=b.dataset.k;sel=b.dataset.id;pick()});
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
function openHow(){const d=$("howdlg");$("modeldate").textContent=new Date(MODEL_UPDATED+"T12:00:00").toLocaleDateString([],{timeZone:CT_TZ,month:"long",day:"numeric",year:"numeric"});
 $("howclose").onclick=()=>d.close();d.onclick=e=>{if(e.target===d)d.close()};if(d.showModal)d.showModal();else d.setAttribute("open","")}
document.addEventListener("click",e=>{if(e.target.closest("[data-howto]")){e.preventDefault();openHow()}});
document.addEventListener("click",e=>{if(!e.target.closest("[data-gowind]"))return;const d=document.querySelector('details[data-sec="wind"]');if(d)d.open=true;
 const w=$("windwaves");if(w)w.scrollIntoView({behavior:"smooth",block:"start"})});
function scoreAge(r,q){const gen=DATA&&DATA.generated?Math.max(0,(Date.now()-new Date(DATA.generated))/6e4):null;
 const a=(r.rows||[]).map(x=>(q.sources||{})[SRC[x.k]]).filter(s=>s&&s.age_min!=null).map(s=>s.age_min+(gen||0)).sort((x,y)=>x-y);
 return a.length?a[Math.floor(a.length/2)]:gen}
const ageTxt=m=>m==null?"":m<2?"just now":m<90?`${Math.round(m)} min old`:m<2880?`${Math.round(m/60)} hr old`:`${Math.round(m/1440)} days old`;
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
function hsDays(f){const out=[],now=Date.now(),end=Date.parse(f.start)+(f.temp.length-1)*36e5;
 for(let d=0;d<8;d++){const t0=ctMidnight(now,d);if(t0>end)break;
  if(d===0&&ctHour(now)>=19&&HSDAY!==t0)continue;   // kept when today was picked (the outlook's today button)
  out.push({k:t0,n:d===0?"Today":d===1?"Tomorrow":`${new Date(t0).toLocaleDateString([],{timeZone:CT_TZ,weekday:"short"})} ${ctParts(t0).d}`})}
 return out}
function hourStrip(){
 const el=$("hourly");if(!el)return;
 const spot=DATA&&DATA.spots.find(s=>s.id===sel),f=FC&&FC.spots&&FC.spots[sel];
 if(!spot||!f||!f.temp){el.innerHTML="";el.hidden=true;return}
 const days=hsDays(f);if(!days.length){el.hidden=true;return}
 if(!days.some(d=>d.k===HSDAY))HSDAY=days[0].k;
 const d0=HSDAY,night=!!SP[sp].night,h0=night?0:4,h1=night?23:21,n=h1-h0+1;
 const hs=fcHours(spot,sp,f,d0,d0+864e5-1).filter(h=>{const hr=ctHour(h.ts);return hr>=h0&&hr<=h1});
 if(!hs.length){el.hidden=true;return}
 el.hidden=false;
 const S=seaSeries(f),t0=Date.parse(f.start),ix=ts=>Math.round((ts-t0)/36e5),B=BOATS[boat()];
 const W=Math.max(300,Math.min(720,(el.clientWidth||($("detail")||{}).clientWidth||360)-4)),cw=W/n,X=hr=>(hr-h0)*cw;
 const hrOf=ts=>ctHour(ts),w=pickWindow(hs),dayName=days.find(d=>d.k===d0).n;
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
   g+=`<circle cx="${x}" cy="${y}" r="3.5" fill="var(--accent)"/><text x="${Math.min(W-4,Math.max(4,x))}" y="${e.type==="H"&&x>=70?y-6:y+15}" class="hs-t" text-anchor="${x<40?"start":x>W-40?"end":"middle"}">${e.type==="H"?"High":"Low"} ${new Date(e.t).toLocaleTimeString([],{timeZone:CT_TZ,hour:"numeric",minute:"2-digit"})}</text>`}}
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
 for(let hr=h0;hr<=h1;hr+=3)g+=`<text x="${X(hr)+cw/2}" y="${Ys.axis-6}" class="hs-t" text-anchor="middle">${new Date(d0+hr*36e5).toLocaleTimeString([],{timeZone:CT_TZ,hour:"numeric"}).replace(":00","").replace(" ","").toLowerCase()}</text>`;
 if(spot.lat!=null){const dd=ctParts(d0),u0=Date.UTC(dd.y,dd.mo-1,dd.d),m=sunMins(spot.lat,spot.lon,u0);
  for(const[lbl,mins]of[["Sunrise",m.rise],["Sunset",m.set]]){const t=u0+mins*6e4,hr=(t-d0)/36e5;if(hr<h0||hr>h1+1)continue;
   g+=`<text x="${Math.min(W-4,Math.max(4,(hr-h0)*cw))}" y="${Ys.axis+12}" class="hs-t" text-anchor="${hr-h0<2?"start":h1-hr<2?"end":"middle"}">${lbl} ${new Date(t).toLocaleTimeString([],{timeZone:CT_TZ,hour:"numeric",minute:"2-digit"})}</text>`}}
 // headline in words
 const lit=hs.filter(h=>!h.dark),lvs=lit.map(h=>h.lv).filter(v=>v!=null);
 const boatTxt=!B||!lvs.length?"":lvs.every(v=>v===2)?` Go all day for your ${BOAT_SHORT[boat()]}.`:lvs.some(v=>v===0)?` No-go at times for your ${BOAT_SHORT[boat()]}.`:` Caution at times for your ${BOAT_SHORT[boat()]}.`;
 const head=w?(w.steady?`${dayName}: good all day (${w.steady.lo}–${w.steady.hi}).`:`${dayName}: best ${winTxt(w,false)} (${w.v}).`)+boatTxt:`${dayName}: not enough forecast to score.`;
 const tabs=days.map(d=>`<button type="button" class="hs-day${d.k===d0?" on":""}" data-hsday="${d.k}" aria-pressed="${d.k===d0}">${esc(d.n)}</button>`).join("");
 const rows=hs.filter(h=>!h.dark||night).map((h,i)=>{const k=ix(h.ts),tv=tex.length>=2?tideAt(tex,h.ts):null,tn=tex.length>=2&&tideAt(tex,h.ts+36e5);
  return`<tr><td>${new Date(h.ts).toLocaleTimeString([],{timeZone:CT_TZ,hour:"numeric"})}</td><td>${h.v??"–"}</td><td>${tv==null?"–":(tn!=null&&tn>tv?"Rising":"Falling")}</td><td>${S.wind[k]==null?"–":wspd(S.wind[k])+(S.gust[k]!=null?` (${wspd(S.gust[k])})`:"")}</td><td>${h.lv==null||!B?"–":LV_TXT[h.lv]}</td></tr>`}).join("");
 el.innerHTML=`<h3 class="dh">Hour by hour</h3>${tzNote()}<div class="hs-days" role="group" aria-label="Day">${tabs}</div>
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
const STALE_MIN=360;   // the readings are more than 6 hours old: the hourly update has stopped
const dataStale=()=>!!(DATA&&DATA.generated&&(Date.now()-new Date(DATA.generated))/6e4>=STALE_MIN);
function confLabel(cov){return dataStale()?"Old data":cov>=0.75?"Solid data":cov>=0.5?"Partial data":"Low data"}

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
const SETUP_KEY="oc-setup",AREA_KEY="oc-area";
let DAILY=null;
function isSetupDone(){try{return localStorage.getItem(SETUP_KEY)==="1"}catch(e){return true}}
function getArea(){let a="";try{a=localStorage.getItem(AREA_KEY)||""}catch(e){}return AREAS.some(x=>x.k===a)?a:null}
function setupFish(){const f=getMyFish()[0];return f&&SP[f]?f:(SP[sp]?sp:"redfish")}
// No-go for the chosen boat right now. Such spots aren't put forward as the best spot anywhere (map rings, the
// fish picker, setup), so the biggest number on screen is never one you shouldn't take your boat to.
function nogoNow(x){if(boat()==="none")return false;
 const B=boatNow(x,{...x.conditions,alerts:(x.alerts||[]).map(a=>a.event).join("|")});return!!(B&&!B.wait&&B.lv===0)}
function bestCandidates(fish,area,n){
 const tropNo=DATA&&DATA.tropical&&DATA.tropical.rank>=4,out=[];
 for(const x of DATA.spots){
  if(x.user||!nearHome(x,area)||!fitsYou(x)||(tropNo&&x.zone==="offshore"))continue;
  const q=score(fish,x);
  if(q.gate||q.total==null||(q.coverage!=null&&q.coverage<.65)||nogoNow(x))continue;
  out.push({x,v:q.total,reason:q.reason||""})}
 // Within about 2 points, the nearer spot first (measured from the chosen launch area): a 92 a mile away
 // beats a 93 fifty miles away. The score shown doesn't change.
 const A=homeOf(area),near=x=>A&&x.lat!=null?2*(1-Math.min(milesJS(A.lat,A.lon,x.lat,x.lon),60)/60):0;
 for(const o of out)o.rank=o.v+near(o.x);
 out.sort((a,b)=>b.rank-a.rank);return out.slice(0,n)}
function windowTxt(x,fish){const w=bestWindowFor(x,fish);return w?winTxt(w):""}
function trendOf(x,fish,v){if(!DAILY)return null;const y=DAILY[ymd(Date.now()-864e5)],p=y&&y[x.id+"|"+fish];return p==null||v==null?null:v-p}
// ---- Today: the answer first, a day picker, one ranked list with the boat verdict on every row ----
let BBDAY="now",BBALL=false;
const dayKey=ts=>ctDay(ts);
// Said once per section when the phone is on another time zone: every forecast time on the page is Louisiana's
const tzNote=()=>ctOther()?`<p class="note tznote">Times are Louisiana time (Central).</p>`:"";
// Days the forecast covers: "now", then today (while daylight is left) and each following day
function bbDays(){
 const f=FC&&FC.spots&&Object.values(FC.spots)[0];const out=[{k:"now",n:nowState().old?"Last":"Now"}];if(!f)return out;
 const end=Date.parse(f.start)+(f.temp.length-1)*36e5,now=Date.now();
 for(let d=0;d<7;d++){const t=ctMidnight(now,d)+12*36e5;if(t>end)break;
  if(d===0&&!todayOpen())continue;
  const dt=new Date(t);out.push({k:dayKey(t),t,n:d===0?"Today":`${dt.toLocaleDateString([],{timeZone:CT_TZ,weekday:"short"})} ${ctParts(t).d}`})}
 return out}
// The day strip shows every day's best score, which means scoring the whole week. The chosen day comes first; the other
// days are worked out just after, one at a time, so a tap answers straight away.
const bbKey=(fish,area,day)=>[fish,area,(homeTown()||{}).k,day,day==="now"?Math.floor(Date.now()/6e4):""].join("|");
let BB_FILL=0;
function bbFill(fish,area,keys){clearTimeout(BB_FILL);BB_FILL=setTimeout(()=>{
 const k=keys.find(k=>!memo().lists.has(bbKey(fish,area,k)));if(k==null){renderBestBets();return}
 bbRank(fish,area,k);bbFill(fish,area,keys)},0)}
// Every spot in the area, scored for the chosen day: now (current score and boat verdict now), or that day's
// best 3-hour window that ends before dark and is safe for the boat
function bbRank(fish,area,day){
 // Every day's list is kept (the day strip shows them all). "Now" is redone each minute, like the spot page's score.
 const lists=memo().lists,key=bbKey(fish,area,day);
 if(lists.has(key))return lists.get(key);
 const A=homeOf(area),at=day==="now"?Date.now():ctKeyStart(day)+12*36e5,tropNo=DATA.tropical&&DATA.tropical.rank>=4,out=[];
 for(const x of DATA.spots){
  if(x.user||!nearHome(x,area)||!fitsYou(x,at)||(tropNo&&x.zone==="offshore"))continue;
  const mi=A&&x.lat!=null?milesJS(A.lat,A.lon,x.lat,x.lon):null;let o=null;
  if(day==="now"){const q=score(fish,x);if(q.gate||q.total==null||(q.coverage!=null&&q.coverage<.65))continue;
   const B=boatNow(x,condFor(x)),w=FC?bestWindowFor(x,fish):null;o={x,v:q.total,reason:q.reason||"",lv:B&&!B.wait?B.lv:null,why:B&&B.why||"",win:w?winTxt(w):"",wlv:w&&!w.safe?w.lv:null,w}}
  else{const w=dayScore(x,fish,day);if(!w)continue;
   o={x,v:w.v,reason:"",lv:w.lv,why:w.safe?"":"wind or waves over your boat's limit all day",win:winTxt(w,false),w}}
  o.mi=mi;o.rank=o.v+(mi==null?0:2*(1-Math.min(mi,60)/60));out.push(o)}
 out.sort((a,b)=>b.rank-a.rank);lists.set(key,out);return out}
// One spot's forecast for a day picked in the day strip: its best 3-hour window (as in bbRank), or null.
// Used by the map pins and the spot page, so they show the same score as the list for that day.
function dayScore(s,fish,day){
 const f=FC&&FC.spots&&FC.spots[s.id];if(!f)return null;
 return remember(s,"day|"+fish+"|"+day,()=>{const d0=ctKeyStart(day);return pickWindow(fcHours(s,fish,f,d0,d0+864e5-1))})}
const dayLong=day=>{const t=typeof day==="string"?ctKeyStart(day)+12*36e5:+day;return ctDay(t)===ctDay(Date.now())?"Today":new Date(t).toLocaleDateString([],{timeZone:CT_TZ,weekday:"long"})};
// The boat verdict chip. "now" chips are about this hour only; a window that's rough for the boat gets its own
// "then" chip next to its time, so a green "Go now" can't be read as covering the best fishing time.
// S: what nowState() says, for a chip about this hour; left out for a day's best hours.
const boatChip=(lv,small,S)=>lv==null||boat()==="none"?"":`<span class="ww-b l${lv}${small?" sm":""}">${S?lvNow(lv,S):LV_TXT[lv]}</span>`;
const winPlain=t=>String(t||"").replace(/, (no-go|caution) for your boat$/i,"");
const thenChip=(lv,txt)=>lv==null||boat()==="none"?"":` <span class="ww-b l${lv} sm" title="At that time, for your boat">${LV_TXT[lv]} ${txt||"then"}</span>`;
// After setup: one tap to be told when this fish turns on in this area (shown in the app; no permission asked).
// Later, once the person has something worth keeping, an iPhone tip to put the site on the Home Screen
// (iPhones only allow notifications and keep a site's data reliably for Home Screen apps).
function offerHTML(fish,area){let st=null,a2=null;try{st=localStorage.getItem("oc-alertoffer");a2=+localStorage.getItem("oc-a2hs-until")||0}catch(e){}
 if(ASK)return"";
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
// The spots on the plan (the pick, then its backups), so the map rings the same ones
let PLAN={key:"",fish:"",ids:[]};
// When to be there. Every 3 hours scoring about the same is a steady day: say that, and point to the lightest wind.
function planWhen(o,day){const w=o.w;if(!w)return null;
 const h=t=>new Date(t).toLocaleTimeString([],{timeZone:CT_TZ,hour:"numeric"}),d=day!=="now"?"":ctDay(w.from)===ctDay(Date.now())?"Today ":"Tomorrow ";
 const sp3=(a,b)=>{const[x,m]=h(a).split(" "),[y,n]=h(b).split(" ");return m===n?`${x}–${y} ${n}`:`${h(a)}–${h(b)}`};
 if(!w.steady)return{t:`${d}${sp3(w.from,w.to)}`,n:"best 3 hours"};
 const c=calmHours(o.x,w.steady.from,w.steady.to);
 return{t:`${d}${sp3(w.steady.from,w.steady.to)}`,n:"about the same all day"+(c?`, lightest wind ${sp3(c,c+3*36e5)}`:"")}}
// The start of the calmest 3 hours between two times, when it's at least 3 mph calmer than the windiest; else null
function calmHours(s,from,to){const f=FC&&FC.spots&&FC.spots[s.id];if(!f||!f.wind)return null;
 const S=seaSeries(f),t0=Date.parse(f.start);let lo=null,hi=-1;
 for(let i=0;i+2<S.n;i++){const t=t0+i*36e5;if(t<from||t+3*36e5>to)continue;const w=S.wind.slice(i,i+3);if(w.some(v=>v==null))continue;
  const a=(w[0]+w[1]+w[2])/3;if(!lo||a<lo.a)lo={a,t};if(a>hi)hi=a}
 return lo&&hi-lo.a>=3?lo.t:null}
// The forecast wind over the plan's hours: "wind 8 to 12 mph, gusts 18"
function windSpan(s,w){const f=FC&&FC.spots&&FC.spots[s.id];if(!f||!f.wind||!w)return"";
 const S=seaSeries(f),t0=Date.parse(f.start),a=(w.steady||w).from,b=(w.steady||w).to,W=[],G=[];
 for(let i=0;i<S.n;i++){const t=t0+i*36e5;if(t<a||t>=b)continue;if(S.wind[i]!=null)W.push(S.wind[i]);if(S.gust[i]!=null)G.push(S.gust[i])}
 if(!W.length)return"";const lo=wspd(Math.min(...W)),hi=wspd(Math.max(...W)),g=G.length?Math.max(...G):0;
 return`wind ${lo===hi?lo:`${lo} to ${hi}`} ${windUnit()}${g>=Math.max(...W)+5?`, gusts ${wspd(g)}`:""}`}
function rampHTML(s){const L=s.launch;if(!L||!L.name)return`<span class="note">We don't know of a public ramp within 15 miles.</span>`;
 const n=/^boat (launch|ramps?)$/i.test(L.name)?"":esc(L.name),mi=L.mi<1?"under a mile":`${Math.round(L.mi)} mi`;
 // Our ramp list has gaps, so a far one is called the nearest we know of, not the ramp for this spot
 return`${L.mi>6?`<span class="note">Nearest we know of:</span> ${n||"public ramp"}, ${mi} away. <span class="note">There may be a closer one.</span>`:`${n||"Public ramp"} <span class="note">${mi} from the spot</span>`} <a href="https://www.google.com/maps/dir/?api=1&destination=${(+L.lat).toFixed(5)},${(+L.lon).toFixed(5)}" target="_blank" rel="noopener">Directions</a>`}
function renderBestBets(){
 drawAsk();
 const c=$("bestbets");if(!c||!DATA||!DATA.spots)return;
 const fish=setupFish(),area=getArea(),a=AREAS.find(x=>x.k===area),days=bbDays();
 if(!days.some(d=>d.k===BBDAY))BBDAY="now";
 const day=days.find(d=>d.k===BBDAY),all=bbRank(fish,area,BBDAY),NS=BBDAY==="now"?nowState(fish):null;
 // Day chips, each with that day's best score near you
 const dayTop={},todo=days.map(d=>d.k).filter(k=>k!==BBDAY&&!memo().lists.has(bbKey(fish,area,k)));
 if(todo.length)bbFill(fish,area,todo);
 const dd=$("bbdays");dd.innerHTML=days.length>1?days.map(d=>{
  if(todo.includes(d.k))return`<button type="button" class="bb-day wait" data-day="${esc(d.k)}" aria-pressed="false" aria-label="${esc(d.n)}"><span>${esc(d.n)}</span><b class="score">…</b></button>`;
  const r=bbRank(fish,area,d.k),top=r.find(o=>o.lv==null||o.lv>=1);dayTop[d.k]=top||null;
  const lbl=top?`${d.n}: best ${top.v}`:r.length?`${d.n}: too rough for your ${BOAT_SHORT[boat()]||"boat"}`:`${d.n}: no scores`;
  return`<button type="button" class="bb-day${d.k===BBDAY?" on":""}" data-day="${esc(d.k)}" aria-pressed="${d.k===BBDAY}" aria-label="${esc(lbl)}"><span>${esc(d.n)}</span>${top?`<b class="score" data-s="${SCN(top.v)}">${top.v}</b>`:r.length?`<b class="ww-b l0 sm">No-go</b>`:`<b class="note">–</b>`}</button>`}).join(""):"";
 bbDaysEdges(dd,true);
 const ok=all.filter(o=>o.lv==null||o.lv>=1),rough=all.filter(o=>o.lv===0);
 const goNow=o=>o.lv==null||o.lv===2,pick=ok.find(o=>goNow(o)&&o.wlv==null)||ok.find(goNow)||ok[0];
 // The answer: one spot, a time, the boat and water checks, how to get on the water, and two backups
 const ans=$("bbanswer"),from=area?homeName(area):"",bs=esc(BOAT_SHORT[boat()]||"boat");
 PLAN={key:bbKey(fish,area,BBDAY),fish,ids:[]};
 if(pick){const dn=NS?NS.old?`Last readings, ${readDay()} (${ageTxt(dataAge())})`:NS.dark?"Right now, after dark":"Right now":day.n==="Today"?"Today":new Date(day.t).toLocaleDateString([],{timeZone:CT_TZ,weekday:"long"});
  const W=planWhen(pick,BBDAY),H2O=waterFor(pick.x,BBDAY),none=boat()==="none",wind=NS?pick.why:windSpan(pick.x,pick.w);
  // Backups: the next two you could go to. Otherwise the next two on the list.
  const rest=ok.filter(o=>o!==pick),back=[...rest.filter(goNow),...rest.filter(o=>!goNow(o))].slice(0,2);
  PLAN.ids=[pick,...back].map(o=>o.x.id);
  // Spots within 2 points of the pick are a tie, near enough: say so rather than let the order look exact
  const ties=rest.filter(o=>Math.abs(o.v-pick.v)<=2).length;
  // The top score was passed over for being rough for your boat: say so, so the higher number isn't a puzzle
  const top=ok[0],why=top!==pick&&top.v>pick.v?top.lv===1?`caution for a ${bs}${NS&&!NS.old?" now":""}`:top.wlv!=null?`${LV_TXT[top.wlv].toLowerCase()} for a ${bs} in its best hours`:"":"";
  const line=(k,v)=>v?`<div><dt>${k}</dt><dd>${v}</dd></div>`:"";
  ans.hidden=false;ans.dataset.s=SCN(pick.v);
  ans.innerHTML=`<p class="bb-kick">${esc(dn)} · ${esc(SP[fish].name)}${from?` · ${homeOf(area)===homeTown()&&homeTown()?"from":"near"} ${esc(from)}`:""}</p>
   <button type="button" class="bb-ans" data-id="${esc(pick.x.id)}" data-k="${esc(fish)}"><span class="rd-sc">${pick.v}</span><span class="bb-at"><b class="bb-hl">${esc(pick.x.name)}</b>
    <span class="bb-sub">${lab(pick.v)}${pick.mi!=null&&homeTown()?` · ${Math.round(pick.mi)} mi from ${esc(from)}`:""}</span></span></button>
   <dl class="bb-plan">${line("When",W&&`<b>${esc(W.t)}</b>${pick.wlv!=null?thenChip(pick.wlv):""}${W.n?` <span class="note">${esc(W.n)}</span>`:""}`)}
    ${none?line("Wind",wind&&esc(wind.replace(/^wind /,""))):line("Boat",pick.lv==null?FC_WAIT?"Checking the wind…":"":`${boatChip(pick.lv,true,NS)} <span class="note">${esc(wind?wind+" · "+(BOAT_SHORT[boat()]||"boat"):"for a "+(BOAT_SHORT[boat()]||"boat"))}</span>`)}
    ${line("Water",H2O&&`<b class="h2o l${H2O.lv}">${esc(H2O.label)}</b> <span class="note">${esc(H2O.txt)}</span>`)}
    ${none?line("Fish from",esc((ACCESS[pick.x.id]||{}).bank||"")+` <span class="note">Check it's open before you go.</span>`):pick.x.zone==="offshore"?"":line("Ramp",rampHTML(pick.x))}</dl>
   ${back.length?`<div class="bb-back"><p>${back.length>1?"Backups":"Backup"}</p>${back.map(o=>`<button type="button" class="bb-alt" data-id="${esc(o.x.id)}" data-k="${esc(fish)}"><b class="score" data-s="${SCN(o.v)}">${o.v}</b><span>${esc(o.x.name)}${o.lv!=null&&o.lv<2&&!none?` <span class="note">${esc(NS?lvNow(o.lv,NS):LV_TXT[o.lv])}</span>`:""}</span><span aria-hidden="true">›</span></button>`).join("")}</div>`:""}
   ${ties>2?`<p class="note bb-tie">${ties} spots score about the same as this one, so go by distance and what you know.</p>`:""}
   ${why?`<button type="button" class="bb-alt bb-rough" data-id="${esc(top.x.id)}" data-k="${esc(fish)}"><b class="score" data-s="${SCN(top.v)}">${top.v}</b><span>${esc(top.x.name)} scores higher, but ${why}</span><span aria-hidden="true">›</span></button>`:""}`}
 else{ans.hidden=true;ans.innerHTML=""}
 {const of=$("bboffer");if(of){const h=PLAN.ids.length?offerHTML(setupFish(),getArea()):"";of.hidden=!h;if(h&&of.dataset.h!==h){of.innerHTML=h;of.dataset.h=h}}}
 $("bbtitle").textContent=NS?NS.old?"Best spots at the last readings":"Best spots now":`Best spots ${day.n==="Today"?"today":new Date(day.t).toLocaleDateString([],{timeZone:CT_TZ,weekday:"long"})}`;
 $("bbsub").textContent=`${SP[fish].name} · ${from?"near "+from:"all of Louisiana"}${BBDAY==="now"?"":" · each spot's best 3 hours that day"}${ctOther()?" · Louisiana time":""}`;
 const row=o=>{const d=BBDAY==="now"?trendOf(o.x,fish,o.v):null;
  return`<li><button type="button" class="bb-row" data-id="${esc(o.x.id)}" data-k="${esc(fish)}">
   <span class="score bb-sc" data-s="${SCN(o.v)}">${o.v}</span>
   <span class="bb-t"><b>${esc(o.x.name)}</b><span class="note">${esc(BBDAY==="now"?(o.reason||lab(o.v)):lab(o.v))}${o.win?` · best ${esc(BBDAY==="now"?winPlain(o.win):o.win)}${BBDAY==="now"?thenChip(o.wlv):""}`:""}${o.mi!=null?` · ${Math.round(o.mi)} mi`:""}</span>${o.lv===0&&o.why?`<span class="note bb-why">${esc(o.why)}</span>`:""}${d!=null&&d!==0?`<span class="bb-tr ${d>0?"up":"dn"}">${d>0?"▲":"▼"} ${Math.abs(d)} vs yesterday</span>`:""}</span>
   ${boatChip(o.lv,true,NS)}</button></li>`};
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
 const when=BBDAY==="now"?nowState(fish).old?"in the last readings":"right now":"that day",bn=BOAT_SHORT[boat()]||"boat";
 const ahead=days.filter(d=>d.k!=="now"&&d.k!==BBDAY&&dayTop[d.k]).sort((x,y)=>dayTop[y.k].v-dayTop[x.k].v)[0];
 const dayBtn=ahead?` <button type="button" class="linkbtn" data-bbday="${esc(ahead.k)}">See ${esc(ahead.n==="Today"?"today":ahead.n)} (best ${dayTop[ahead.k].v})</button>`:"";
 const off=a&&a.zone==="offshore",hn=area?homeName(area):"",none=boat()==="none";
 if(all.length)return`Every ${off?"offshore spot":`spot${hn?` near ${esc(hn)}`:""}`} is too rough for your ${esc(bn)} ${when}; they're in the list below.${dayBtn}`;
 // No boat, and no bank or pier we know of near home for this fish: the closest ones that do have it
 if(none&&SP[fish].zone!=="offshore"){const H=homeOf(area),bank=bbRank(fish,null,BBDAY).filter(o=>!o.x.user).map(o=>({...o,d:H?milesJS(H.lat,H.lon,o.x.lat,o.x.lon):0})).sort((x,y)=>x.d-y.d).slice(0,3);
  if(bank.length)return`We don't know of a public bank or pier${hn?` near ${esc(hn)}`:""} for ${esc(SP[fish].name.toLowerCase())} ${when}. ${H?"The closest ones:":"Try:"} ${bank.map(o=>`<button type="button" class="t bb-alt" data-id="${esc(o.x.id)}" data-k="${esc(fish)}">${esc(o.x.name)}${H?`, ${Math.round(o.d)} mi`:""} <b class="score" data-s="${SCN(o.v)}">${o.v}</b></button>`).join(" ")}`}
 // No scores at all: the fish doesn't live in these waters, is closed, or the readings are missing
 const zone=SP[fish].zone||"inshore",wrong=a&&DATA.spots.some(x=>!x.user&&nearHome(x,area))&&DATA.spots.filter(x=>!x.user&&nearHome(x,area)).every(x=>(x.zone||"inshore")!==zone);
 // Other fish that score here now, the area's own kind first (offshore fish for Offshore)
 const fits=k=>off?SP[k].zone==="offshore":SP[k].zone!=="offshore";
 const alt=Object.keys(SP).filter(k=>k!==fish).map(k=>{const t=bestCandidates(k,area,1)[0];return t?{k,v:t.v,f:fits(k)}:null}).filter(Boolean).sort((x,y)=>(y.f-x.f)||(y.v-x.v)).slice(0,3);
 const why=wrong?`${esc(SP[fish].name)} ${zone==="offshore"?"are caught offshore":"live inshore"}, but ${off?"the Offshore area":esc(hn)} only has ${zone==="offshore"?"inshore":"offshore"} spots.`
  :`No spots have enough data for ${esc(SP[fish].name.toLowerCase())}${hn?` near ${esc(hn)}`:""} ${when}.`;
 const fishBtns=alt.length?` Try: ${alt.map(o=>`<button type="button" class="t bb-alt" data-bbfish="${esc(o.k)}">${esc(SP[o.k].name)} <b class="score" data-s="${SCN(o.v)}">${o.v}</b></button>`).join(" ")}`:"";
 return why+(fishBtns||" Try another fish or area.")+(wrong?"":dayBtn)}
// The day chips scroll sideways on phones: fade whichever edge has more days past it
function bbDaysEdges(dd,toSel){if(!dd)return;
 if(toSel){const on=dd.querySelector(".bb-day.on");if(on&&(on.offsetLeft<dd.scrollLeft||on.offsetLeft+on.offsetWidth>dd.scrollLeft+dd.clientWidth))dd.scrollLeft=on.offsetLeft-8}
 const more=dd.scrollWidth>dd.clientWidth+2;dd.classList.toggle("more-l",more&&dd.scrollLeft>2);dd.classList.toggle("more-r",more&&dd.scrollLeft+dd.clientWidth<dd.scrollWidth-2)}
// ---- The four questions: fish (already picked), where from, what you fish from, which day ----
// Asked once, in place at the top of Today, each answer one tap. The Fish, From and Boat buttons open one on its own.
let ASK=null;   // {step, all: asking everything, msg, q}
const ASK_STEPS=["home","boat","day"];
const askStart=(step,all)=>{ASK={step:step||"home",all:!!all,msg:"",q:""};renderBestBets();const a=$("ask"),sh=$("main");
 if(a){const h=a.querySelector("h3");if(h)h.focus({preventScroll:true});a.scrollIntoView({block:"nearest"})}};
function askTowns(q){return TOWNS.filter(t=>findIn(t.n,q)).slice(0,5)}
function drawAsk(){const el=$("ask");if(!el)return;if(!ASK){if(!el.hidden){el.hidden=true;el.innerHTML="";el.dataset.h=""}return}
 const A=ASK,i=ASK_STEPS.indexOf(A.step),opt=(attr,n,sub,on)=>`<button type="button" class="ask-o${on?" on":""}" ${attr}><b>${esc(n)}</b>${sub?`<span>${esc(sub)}</span>`:""}</button>`;
 const area=getArea(),town=homeTown(),b0=(()=>{try{return localStorage.getItem("boat")}catch(e){return null}})();let q="",body="";
 if(A.step==="home"){q="Where do you launch from?";
  body=`<div class="ask-find"><input id="askq" type="search" placeholder="Type your town" aria-label="Your town" autocomplete="off" enterkeyhint="search" value="${esc(A.q)}"><button type="button" class="t" data-askloc>Use my location</button></div><div id="asktowns"></div><p class="note ask-msg" role="status">${esc(A.msg)}</p>
  <div class="ask-g">${AREAS.filter(a=>!a.zone||a.k===area).map(a=>opt(`data-askarea="${a.k}"`,a.n,a.sub,!town&&a.k===area)).join("")}${A.all?"":opt('data-askarea=""',"All of Louisiana","",!area)}</div>`}
 else if(A.step==="boat"){q="What do you fish from?";
  body=`<div class="ask-g">${[["small","Boat under 25 ft","Bay boat, skiff, bass boat"],["mid","25 to 35 ft boat",""],["large","Boat over 35 ft",""],["none","No boat","Bank, pier or wading"]].map(([k,n,x])=>opt(`data-askboat="${k}"`,n,x,b0===k)).join("")}</div>`}
 else{q="Which day?";const D=bbDays();body=`<div class="ask-g ask-d">${D.map((d,i)=>opt(`data-askday="${esc(d.k)}"`,i===0?nowState().old?"Latest":"Right now":d.n,"",false)).join("")}</div>${D.length<2?`<p class="note">${FC_WAIT?"Loading the forecast for the next days…":"The forecast for later days isn't available right now."}</p>`:""}`}
 const h=`<div class="ask-t"><span class="note">${A.all?`${i+1} of 3 · for <button type="button" class="linkbtn" data-askfish>${esc(SP[setupFish()].name)}, change</button>`:""}</span>${A.all?`<button type="button" class="linkbtn" data-askskip>Skip</button>`:`<button type="button" class="t" data-askskip aria-label="Close">✕</button>`}</div>
  <h3 tabindex="-1">${q}</h3>${body}${A.all&&i?`<button type="button" class="linkbtn ask-b" data-askback>‹ Back</button>`:""}`;
 // Redrawn only when it changes, so typing isn't interrupted
 const key=[A.step,A.all,A.msg,area,town&&town.k,b0,setupFish(),A.step==="day"?h.length:""].join("|");
 if(el.hidden||el.dataset.h!==key){el.innerHTML=h;el.dataset.h=key;el.hidden=false;askList()}}
function askList(){const t=$("asktowns");if(!t||!ASK)return;const L=askTowns(ASK.q);
 t.innerHTML=L.length?`<div class="ask-g">${L.map(x=>`<button type="button" class="ask-o" data-asktown="${x.k}"><b>${esc(x.n)}</b></button>`).join("")}</div>`:plainTxt(ASK.q).length>1?`<p class="note">We don't have that town. Try a bigger one nearby, or pick an area below.</p>`:""}
function setHome(area,town){try{if(area)localStorage.setItem(AREA_KEY,area);else localStorage.removeItem(AREA_KEY);
  if(town)localStorage.setItem("oc-home",town);else localStorage.removeItem("oc-home")}catch(e){}if(area)ocEvent("area:"+area)}
// On to the next question, or show the answer
function askNext(){const i=ASK_STEPS.indexOf(ASK.step);
 if(ASK.all&&i<2){ASK={...ASK,step:ASK_STEPS[i+1],msg:"",q:""};replan();const h=document.querySelector("#ask h3");if(h)h.focus({preventScroll:true});return}
 const all=ASK.all;ASK=null;if(all)askDone(true);replan(true);
 const a=document.querySelector("#bbanswer .bb-ans")||$("bbnone");if(a){if(a.focus)a.focus({preventScroll:true});$("bestbets").scrollIntoView({block:"start"})}}
function askDone(done){ocEvent("setup:"+(done?"done":"skipped"));
 try{localStorage.setItem(SETUP_KEY,"1");localStorage.setItem("oc-myfish-asked","1");localStorage.setItem("oc-welcomed","1");
  if(done){if(!getMyFish().length)setMyFish([setupFish()]);if(getArea()&&!getAlerts().length&&!localStorage.getItem("oc-alertoffer"))localStorage.setItem("oc-alertoffer","show")}}catch(e){}}
// Something the plan depends on changed: redraw it, and bring the map to the new pick
function replan(move){BBALL=false;RANK_STATE=false;sp=setupFish();const t=bbRank(sp,getArea(),BBDAY)[0];if(t)sel=t.x.id;
 render();if(PLAN.ids[0]&&PLAN.ids[0]!==sel){sel=PLAN.ids[0];render()}if(move)fitStart()}
// ---- Search: spots, towns and fish in one box ----
function openFind(){const d=$("finddlg"),q=$("findq");if(!d||!DATA)return;q.value="";drawFind();if(!d.open)d.showModal();q.focus()}
function drawFind(){const q=$("findq").value,el=$("findlist");if(!plainTxt(q)){el.innerHTML=`<p class="note">Try “Venice”, “Toledo Bend”, “specks” or “sac a lait”.</p>`;return}
 const sc=s=>{const r=score(sp,s);return r.gate||r.total==null?`<span class="note">n/a</span>`:`<b class="score" data-s="${SCN(r.total)}">${r.total}</b>`};
 const spots=DATA.spots.filter(s=>findIn(s.name+" "+((ACCESS[s.id]||{}).bank||""),q)).sort((a,b)=>findIn(b.name,q)-findIn(a.name,q)).slice(0,8),towns=askTowns(q).slice(0,4),fish=Object.keys(SP).filter(k=>fishFinds(k,q)).slice(0,6);
 const grp=(t,x)=>x.length?`<h4>${t}</h4>${x.join("")}`:"";
 el.innerHTML=grp("Fish",fish.map(k=>`<button type="button" class="find-r" data-findfish="${k}"><span>${esc(SP[k].name)}</span><span class="note">Plan for this fish</span></button>`))
  +grp("Towns",towns.map(t=>`<button type="button" class="find-r" data-findtown="${t.k}"><span>${esc(t.n)}</span><span class="note">Plan from here</span></button>`))
  +grp(`Spots, ${esc(SP[sp].name)} score`,spots.map(s=>`<button type="button" class="find-r" data-id="${esc(s.id)}"><span>${esc(s.name)}${shutOn(s)?` <span class="note">closed to the public</span>`:""}</span>${sc(s)}</button>`))
  ||`<p class="note">Nothing matches “${esc(q)}”.</p>`}
function wireSetup(){
  $("bblist").onclick=$("bbnogo").onclick=e=>{const b=e.target.closest("[data-id]");if(!b)return;sp=b.dataset.k;sel=b.dataset.id;pick()};
  $("bbdays").onclick=e=>{const b=e.target.closest("[data-day]");if(!b)return;BBDAY=b.dataset.day;BBALL=false;renderBestBets();drawRanks();
   if(MAP&&DATA)mapUpdate(DATA.spots.map(s=>({s,r:score(sp,s)})))};
  $("bbdays").addEventListener("scroll",()=>bbDaysEdges($("bbdays")),{passive:true});
  addEventListener("resize",()=>bbDaysEdges($("bbdays")));
  $("bbnone").onclick=e=>{const go=e.target.closest("[data-id]");if(go){sp=go.dataset.k;sel=go.dataset.id;pick();return}const d=e.target.closest("[data-bbday]"),f=e.target.closest("[data-bbfish]");
   if(d){BBDAY=d.dataset.bbday;BBALL=false;renderBestBets();drawRanks();return}
   if(f&&SP[f.dataset.bbfish]){const k=f.dataset.bbfish;setMyFish([k,...getMyFish().filter(x=>x!==k)]);BBDAY="now";BBALL=false;setSpecies(k);renderBestBets()}};
  $("bbmore").onclick=()=>{BBALL=!BBALL;renderBestBets()};
  $("rerunsetup").onclick=()=>{toggleAppear(false);if(innerWidth<900)showPanel("fish");askStart("home",true)};
  const ask=$("ask");
  ask.addEventListener("input",e=>{if(e.target.id==="askq"&&ASK){ASK.q=e.target.value;askList()}});
  ask.addEventListener("keydown",e=>{if(e.target.id==="askq"&&e.key==="Enter"){const b=$("asktowns").querySelector("[data-asktown]");if(b){e.preventDefault();b.click()}}});
  ask.onclick=e=>{const b=e.target.closest("button");if(!b||!ASK)return;const d=b.dataset;
   if("askskip"in d){const all=ASK.all;ASK=null;if(all)askDone(false);renderBestBets();return}
   if("askback"in d){ASK={...ASK,step:ASK_STEPS[ASK_STEPS.indexOf(ASK.step)-1],msg:""};renderBestBets();return}
   if("askfish"in d){openPicker();return}
   if("askloc"in d){ASK.q="";ASK.msg="Finding your location…";renderBestBets();
    const say=m=>{if(ASK&&ASK.step==="home"){ASK.msg=m;renderBestBets()}};
    if(!navigator.geolocation){say("Location isn't available here. Type your town or pick an area.");return}
    // Only the nearest town is kept, never the position itself
    navigator.geolocation.getCurrentPosition(p=>{if(!ASK||ASK.step!=="home")return;const near=TOWNS.map(t=>({t,d:milesJS(p.coords.latitude,p.coords.longitude,t.lat,t.lon)})).sort((x,y)=>x.d-y.d)[0];
      if(near.d>60){say("You look to be outside Louisiana. Type the town you'll launch near.");return}setHome(areaOf(near.t),near.t.k);askNext()},
     ()=>say("Location was not allowed. Type your town or pick an area."),{timeout:8000,maximumAge:600000});return}
   if(d.asktown){setHome(areaOf(TOWNS.find(t=>t.k===d.asktown)),d.asktown);askNext();return}
   if("askarea"in d){setHome(d.askarea,"");askNext();return}
   if(d.askboat){try{localStorage.setItem("boat",d.askboat)}catch(x){}askNext();return}
   if(d.askday){BBDAY=d.askday;askNext()}};
  $("findbtn").onclick=openFind;$("findclose").onclick=()=>$("finddlg").close();$("findq").oninput=drawFind;
  $("findq").onkeydown=e=>{if(e.key==="Enter"){const b=$("findlist").querySelector("button");if(b){e.preventDefault();b.click()}}};
  $("finddlg").onclick=e=>{if(e.target===$("finddlg")){$("finddlg").close();return}
   const b=e.target.closest(".find-r");if(!b)return;const d=b.dataset;$("finddlg").close();
   if(d.id){sel=d.id;pick();return}
   if(d.findfish){if(getMyFish().length)setMyFish([d.findfish,...getMyFish().filter(x=>x!==d.findfish)].slice(0,12));sp=d.findfish}
   if(d.findtown)setHome(areaOf(TOWNS.find(t=>t.k===d.findtown)),d.findtown);
   if(innerWidth<900)showPanel("fish");setSpecies(setupFish());replan(true)};
}
document.addEventListener("DOMContentLoaded",wireSetup);
function drawRanks(){
 const favs=getFavs();
 // The list follows the plan: spots near home that suit how you fish, for the chosen day (plus your own pins), or every
 // spot in Louisiana right now when that's asked for
 const planned=!RANK_STATE;
 const list=(planned?[...bbRank(sp,getArea(),BBDAY).map(o=>({s:o.x,r:{total:o.v,lv:o.lv}})),...DATA.spots.filter(s=>s.user).map(s=>({s,r:score(sp,s)}))]:DATA.spots.map(s=>({s,r:score(sp,s)}))).sort((a,b)=>{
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
 const scope=`<button type="button" class="t more" data-rankstate>${RANK_STATE?"Show only spots that fit my plan":"Show every spot in Louisiana"}</button>`;
 $("ranks").innerHTML=(okL.length?shown.map(rankRow).join(""):`<div class="note" style="margin:6px 0 10px">No spot ${planned?"that fits your plan ":""}can be scored for ${esc(SP[sp].name)} ${BBDAY==="now"||!planned?"right now":"that day"}.</div>`)
  +(shown.length<okL.length?`<button type="button" class="t more" data-rankall>Show all ${okL.length} spots</button>`:RANK_ALL&&okL.length>CAP+2?`<button type="button" class="t more" data-rankall>Show fewer</button>`:"")
  +(naL.length?`<details class="narow"${NA_OPEN||naL.some(x=>x.s.id===sel)?" open":""}><summary>${naL.length} other spot${naL.length>1?"s":""} <span class="note">wrong water for ${esc(SP[sp].name)}</span></summary>${naL.map(rankRow).join("")}</details>`:"")+scope;
 const nar=$("ranks").querySelector(".narow");if(nar)nar.ontoggle=()=>{NA_OPEN=nar.open};}
function render(){
 if(sheetIsOpen())sheetHead();
 renderSpeciesBar();
 drawRanks();const favs=getFavs();
 const spot=DATA.spots.find(s=>s.id===sel),r=score(sp,spot),mi=moonInfo(spot),c={...spot.conditions,zone:spot.zone,alerts:(spot.alerts||[]).map(a=>a.event).join("|"),light:lightNow(spot),moon:mi,mon:monthOf(Date.now())},q=spot.quality||{},p=SP[sp];
 addCtx(c,spot,Date.now());
 writeHash();
 const BW=!r.gate&&FC&&FC.spots&&FC.spots[sel]?bestWindowFor(spot,sp,36):null;
 // A day picked in the day strip: that day's forecast first, and the hourly chart opens on that day
 const DW=typeof BBDAY==="string"&&BBDAY!=="now"&&!r.gate?dayScore(spot,sp,BBDAY):null;
 if(DW)HSDAY=ctKeyStart(BBDAY);
 const dayBox=DW?`<div class="dayfc" style="--c:${col(DW.v)}"><span class="dayfc-sc" data-s="${SCN(DW.v)}">${DW.v}</span><div class="dayfc-t">
  <span class="note">${esc(dayLong(BBDAY))}'s forecast</span><b>${lab(DW.v)}, best ${esc(winTxt(DW,false))}</b>
  <span class="dayfc-b"><button type="button" class="t" data-hsday="${ctKeyStart(BBDAY)}" data-dayjump="1">Hour by hour</button><button type="button" class="t" data-daynow="1">Show now instead</button></span></div></div>`:"";
 const NS=nowState(sp,spot),BN=boatNow(spot,c),NG=!r.gate&&!DW&&BN&&!BN.wait&&BN.lv===0;
 let h=dayBox+`<div class="big"><div class="dial${NG?" nogo":""}" style="--p:${r.gate?0:r.total};--c:${r.gate||NG?"var(--mu)":col(r.total)}"${NG?` title="Fishing score ${r.total}, but no-go for your boat now"`:""}><span style="color:var(--c)">${r.gate?"—":r.total}</span></div><div>
  <div style="font-size:17px;font-weight:600">${p.name} at ${esc(spot.name)} <button class="fav ${favs.includes(spot.id)?"on":""}" data-fav="${spot.id}" title="Pin spot" aria-label="Pin ${esc(spot.name)}" aria-pressed="${favs.includes(spot.id)}">★</button></div>
  ${(W=>W?`<div class="gorow"><span class="ww-b l${W.lv}">${W.label}</span> <span class="note">${esc(W.txt)}</span></div>`:"")(waterAccess(spot))}
  ${spot.launch&&spot.launch.name?`<div class="gorow note">Nearest launch: ${esc(spot.launch.name)}, ${spot.launch.mi} mi${spot.launch.note?" ("+esc(spot.launch.note)+")":""} <span class="nowrap">· <a href="https://www.google.com/maps/dir/?api=1&destination=${(+spot.launch.lat).toFixed(5)},${(+spot.launch.lon).toFixed(5)}" target="_blank" rel="noopener">Directions</a></span></div>`:""}
  ${(B=>B&&B.wait?`<div class="gorow"><span class="ww-b lw">Checking wind…</span></div>`:B?`<div class="gorow"><button type="button" class="ww-b l${B.lv} gochip" data-gowind aria-label="${B.old?LV_TXT[B.lv]:lvNow(B.lv,NS)} for a ${B.boat}: ${esc(B.why)}. Open wind and waves">${B.old?LV_TXT[B.lv]:lvNow(B.lv,NS)} · ${B.boat}</button> <span class="note">${B.why?esc(B.why):""}</span></div>`:"")(BN)}
  ${BW&&!BW.safe&&BW.lv!=null&&boat()!=="none"?`<div class="gorow"><span class="ww-b l${BW.lv}">${LV_TXT[BW.lv]} at best time</span> <span class="note">${esc(winPlain(winTxt(BW)))}, when fishing scores highest</span></div>`:""}
  ${r.gate?`<span class="pill" style="background:var(--surface-2);color:var(--ink-2);border:var(--bw) solid var(--line-strong)">Not applicable</span> <span class="note">${esc(r.gate)}</span>`
  :`<span class="pill${NG?" nogo":""}" data-s="${SCN(r.total)}">${lab(r.total)}${NG?` fishing, but not for your boat${NS.old?"":" now"}`:""}</span>${r.wind?` <span class="pill windsc" data-s="${SCN(r.wind.score)}" title="Wind and waves score for ${esc(p.name)}: ${esc(r.wind.txt)}. How the water is for a boat, scored on its own. The fishing score counts wind only for how it moves the fish.">Wind &amp; waves ${r.wind.score}</span>`:""}
     <span class="conf ${dataStale()?"bad old":confClass(r.coverage)}${(scoreAge(r,q)||0)>180?" stale":""}" title="How many of the readings this score uses are available, and how old they are"><span class="dot"></span>${confLabel(r.coverage)}${scoreAge(r,q)!=null?` · ${ageTxt(scoreAge(r,q))}`:""}</span>
     <span class="moon" title="Moon">${mi.txt}</span>${r.tuned?` <span class="tuned" title="Weights adjusted from your catch log. Turn off under My catches.">Tuned to your catches</span>`:""}${r.comm?` <span class="tuned" title="Weights adjusted a little from ${r.comm.caught+r.comm.slow} anonymous trips${r.comm.area!=="all"?" in "+esc(areaName(r.comm.area)):""}. See Community reports under My catches.">Community-tuned</span>`:""}
     <p class="verdict">${verdictTxt(r)}</p>`}</div></div>`;
 // Best 3-hour daylight window in the next 36 hours, from the forecast
 let bestToday="";
 if(!r.gate&&FC&&FC.spots&&FC.spots[sel]){
  const best=BW,now=Date.now();
  if(best){
   const dk=ctDay,today=dk(now),tmw=ctDay(ctMidnight(now,1));
   const when=dk(best.from)===today?"today":dk(best.from)===tmw?"tomorrow":new Date(best.from).toLocaleDateString([],{timeZone:CT_TZ,weekday:"long"});
   const rough=best.rough?` <span class="note">Higher scores ${winTxt(best.rough,false).replace(/, .*$/,"")} (${best.rough.v}), but ${LV_TXT[best.rough.lv].toLowerCase()} for your boat.</span>`:"";
   bestToday=`<div class="bestwin">${best.steady?`Good all ${when==="today"||when==="tomorrow"?when:"day"}`:`Best window ${when}`}: <b>${winTxt(best,false)}</b> (score about ${best.v})${rough}</div>`;
  }
 }
  const cell=(l,v,u="")=>`<div><span class="note">${l}</span><b>${v==null?"—":v+u}</b></div>`;
 const wdirTxt=c.wdir!=null?`${windCompass(c.wdir)} (${c.wdir}°)`:null;
 const clarTxt=c.clar==null?null:(c.clar+(q.clarity_method==="satellite"?" (sat)":(q.estimated||[]).includes("clar")?" (est.)":""));
 const wcolorHtml=c.wcolor?`<span class="wswatch" style="background:${chlColor(c.chl)}"></span>${c.wcolor}${c.chl!=null?` · ${c.chl} mg/m³`:""}`:null;
 // ---- 1. Safety first: alerts, storms, go / no-go and nearby storms, right under the score
 if(spot.alerts&&spot.alerts.length)h+=`<div class="warn bad"><b>Active weather alerts:</b> ${spot.alerts.map(a=>esc(a.event)+(a.ends?` (until ${new Date(a.ends).toLocaleString([],{timeZone:CT_TZ,weekday:"short",hour:"numeric"})})`:"")).join("; ")}. Check the NWS marine forecast before you go.</div>`;
 if(!spot.alerts)h+=`<div class="warn bad"><b>Couldn't check for weather warnings</b> in the last update. Check the NWS marine forecast before you go.</div>`;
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
 h+=`<h3 class="dh">${NS.old?`Last readings · ${readDay()}`:"Right now"}</h3><div class="grid key">${key.filter(Boolean).filter(x=>x[1]!=null).slice(0,6).map(x=>cell(x[0],x[1],x[2])).join("")}</div>`;
 h+=sec("cond","All conditions",fullGrid,false);
 h+=sec("struct","Structure nearby",structHTML(spot),false);
 // ---- 4. One tip up front, the rest folded
 const tips=tipsFor(spot,c);
 if(p.tip&&!r.gate)tips.push(`${p.name}: ${p.tip}`);
 if(tips.length){h+=`<div class="tip1"><span class="tip-ic" aria-hidden="true">💡</span><span>${esc(tips[0])}</span></div>`;
  if(tips.length>1)h+=sec("tips",`More tips (${tips.length-1})`,`<ul class="tips">${tips.slice(1).map(x=>`<li>${esc(x)}</li>`).join("")}</ul>`,false)}
 // ---- 5. Tides: the next change up front, chart, table and currents folded
 const tt=tideTimes(spot);
 if(tt.length){const tf=t=>new Date(t).toLocaleString([],{timeZone:CT_TZ,weekday:"short",hour:"numeric",minute:"2-digit"});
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
  h+=`<div class="spotnote">Your spot, saved on this device. Water readings (temperature, salinity, tide, clarity) come from ${esc(bq.from)}, ${bq.mi} mi away; wind, clouds and pressure are for your pin. ${acctCfg()?(w=>`<button type="button" class="t" data-sharespot="${esc(spot.id)}" style="font-size:12px;padding:3px 10px;min-height:0">${w.length?`Shared with ${seesTxt(w)}`:"Share with friends"}</button> `)(whoSees("spot",spot.id)):""}<button type="button" class="t" data-rmspot="${esc(spot.id)}" style="font-size:12px;padding:3px 10px;min-height:0">Remove</button></div>`}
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
   (r.snap?`<h4 class="why-g">Cold snap: score ×${r.snap.deep?"1.10":"0.85"}</h4><div class="note">${esc(r.snap.txt)}. From a night of 28°F or colder through the 5 days after, trout and redfish scores go up at spots with water 15 ft or deeper within about a mile and down at the rest. This follows tagging studies and freeze reports; it hasn't been tested on Louisiana catch yet.</div>`:"")+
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
 mapUpdate(DATA.spots.map(s=>({s,r:score(sp,s)})));outlook();hourStrip();seaState();renderHealth();compareSpots();seasonCal();radarNear(spot);
}

// ---- Personal tuning: learn from the catch log which factors matched good days ----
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
const areaName=k=>(AREAS.find(a=>a.k===k)||{}).n||"";
// ---- My alerts and phone notifications: the code is in myalerts.js; links that open the card or lead on from it ----
document.addEventListener("click",e=>{
 if(e.target.closest("[data-findmap]")){if(document.body.classList.contains("nomap"))setMapHidden(false);
  if(isPhoneLayout())setMapFull(true);else{const m=$("mapcard");if(m&&m.scrollIntoView)m.scrollIntoView({behavior:"smooth",block:"start"})}return}
 if(e.target.closest("[data-firstcatch]")){logFormOpen(true);const fm=$("logForm");if(fm){if(fm.closest("details"))fm.closest("details").open=true;fm.scrollIntoView({behavior:"smooth",block:"start"});const x=$("logSp");if(x)setTimeout(()=>x.focus({preventScroll:true}),350)}return}
 if(e.target.closest("[data-addfriend]")){const x=$("frin");if(x){x.scrollIntoView({behavior:"smooth",block:"center"});setTimeout(()=>x.focus({preventScroll:true}),300)}return}
});
document.addEventListener("click",e=>{const b=e.target.closest("[data-alerts]");if(b){e.preventDefault();openAlerts(b.dataset.alerts?{sp:b.dataset.alSp0,where:b.dataset.alerts}:null)}});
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
// ---- Catch log, photos, community reports and Patterns: the code is in catches.js; the privacy note link is wired up here ----
document.addEventListener("click",e=>{if(e.target.closest("[data-commpriv]")){const d=document.querySelector("#commBox .commpriv");if(d){d.open=true;d.scrollIntoView({behavior:"smooth",block:"center"})}}});


// ---- Species picker: one big button, quick picks, and a searchable grouped list ----
const FISH_SVG='<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M3 16c5-7 14-9 21-4l5-4v16l-5-4c-7 5-16 3-21-4z" fill="currentColor"/><circle cx="21" cy="15" r="1.5" fill="var(--card)"/></svg>';
const SP_GROUPS=[["salt","Saltwater inshore"],["fresh","Freshwater"],["off","Offshore"]];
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
 if(!isSetupDone())return;
 if(!asked&&n===3)myFishCard(true)}
function getRecent(){try{const a=JSON.parse(localStorage.getItem("oc-recent-sp")||"[]");return Array.isArray(a)?a.filter(isFish):[]}catch(e){return[]}}
function setSpecies(k){if(!SP[k])return;sp=k;ocEvent("fish:"+k);
 {const cur=DATA&&DATA.spots.find(x=>x.id===sel);if(cur&&(SP[k].zone||"inshore")!==(cur.zone||"inshore"))sel=bestSpotId(k)}   // offshore fish at an inshore spot (or the reverse)
 try{localStorage.setItem("oc-recent-sp",JSON.stringify([k,...getRecent().filter(x=>x!==k)].slice(0,6)))}catch(e){}render()}
// The spot to open on when nothing says which: the best score for this fish, in the launch area picked at
// setup if it has one that isn't closed or the wrong water, with at least half the readings available
function bestSpotId(k){const area=getArea(),cand=[];
 for(const x of DATA.spots){const r=score(k,x);if(!r.gate)cand.push({id:x.id,v:r.total-(r.coverage<.5?30:0),mine:(!area||nearHome(x,area))&&fitsYou(x)})}
 cand.sort((a,b)=>(b.mine-a.mine)||(b.v-a.v));return cand.length?cand[0].id:DATA.spots[0].id}
function bestFor(k){let b=null,nb=null;
 const area=getArea();
 for(const x of DATA.spots){if(!x.user&&(!nearHome(x,area)||!fitsYou(x)))continue;const r=score(k,x);if(r.gate)continue;
  if(nogoNow(x)){if(!nb||r.total>nb.v)nb={v:r.total,s:x,nogo:true}}else if(!b||r.total>b.v)b={v:r.total,s:x}}
 return b||nb}
function renderSpeciesBar(){
 const b=bestFor(sp),p=SP[sp],grp=SP_GROUPS.find(g=>g[0]===spGroup(sp))[1];
 $("spbar").innerHTML=`<button type="button" class="sppick" id="sppick" aria-haspopup="dialog"><span class="ic">${FISH_SVG}</span>
  <span class="tx"><span class="lbl">${grp}</span><span class="nm">${esc(p.name)}</span><span class="bst">${b?`${nowState().old?"Best at the last readings":"Best now"}: <b style="color:${col(b.v)}">${b.v}</b> at ${esc(b.s.name)}${b.nogo?` (too rough for your ${esc(BOAT_SHORT[boat()]||"boat")})`:""}`:closedNow(p)?`Closed season now (${esc(p.closedTxt)})`:"No spot has data for this fish right now"}</span></span>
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
   const ks=Object.keys(SP).filter(k=>spGroup(k)===g&&(!t||SP[k].name.toLowerCase().includes(t)||fishFinds(k,t)));
   if(!ks.length)return"";
   return`<div class="spgrp">${lab}</div><div class="spgrid">${ks.map(k=>{const b=scores[k];
    return`<button type="button" class="spitem${k===sp?" on":""}" data-k="${k}"><span class="b score${b?"":" na"}"${b?` data-s="${SCN(b.v)}"`:""}>${b?b.v:"–"}</span>
     <span class="t2"><b>${esc(SP[k].name)}</b><span>${b?`best at ${esc(b.s.name)}${b.nogo?", too rough now":""}`:closedNow(SP[k])?"closed season now":getArea()?"none near you":"no data right now"}</span></span></button>`}).join("")}</div>`}).join("")||`<p class="note">No fish match “${esc(q.value)}”.</p>`};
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

// ---- Accounts: the code is in account.js (loaded before this file). Any change to a synced setting is saved to
// the account a moment later (and phone alert settings to the notification service):
(()=>{try{const S=window.Storage&&Storage.prototype;if(!S||S.__oc)return;S.__oc=1;const set=S.setItem,rem=S.removeItem;
 S.setItem=function(k,v){set.call(this,k,v);if(this===window.localStorage){if(SYNC_KEYS.includes(k))acctDirty();try{if(pushWatches(k))pushDirty()}catch(e){}}};
 S.removeItem=function(k){rem.call(this,k);if(this===window.localStorage){if(SYNC_KEYS.includes(k))acctDirty();try{if(pushWatches(k))pushDirty()}catch(e){}}}}catch(e){}})();
(()=>{const w=$("welcome");if(!w)return;let seen=false;try{seen=localStorage.getItem("oc-welcomed")==="1"||localStorage.getItem("oc-setup")==="1"}catch(e){}
 const ws=$("wspecies");if(ws)ws.textContent=Object.keys(SP).length;
 const ab=$("aboutlink");if(ab)ab.onclick=()=>{w.hidden=false;if(innerWidth<900)showPanel("fish");w.scrollIntoView({behavior:"smooth",block:"center"})};
 w.hidden=true;$("welcomeok").onclick=()=>{w.hidden=true;try{localStorage.setItem("oc-welcomed","1")}catch(e){}}})();
initAccounts();
// ---- Theme: automatic (follows the device), light or dark ----
// Feather "settings" icon (MIT licence)
const GEAR_ICON='<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>';
function boatMode(){try{return localStorage.getItem("oc-boatmode")==="1"}catch(e){return false}}
const marshRepaint=()=>{MARSH_PAL=null;if(MAP&&BASELAYER&&MarshLayer&&(BASELAYER instanceof MarshLayer||BASELAYER instanceof ShadeLayer)){BASELAYER.redraw();renderOvNote()}marshFit();
 if(MAP){structNames();if(WORDS_G)wordsSoon();if(OVLAYER.wind)declutterPins()}};   // the theme or boat mode changed its colours
function setBoatMode(on){try{if(on)localStorage.setItem("oc-boatmode","1");else localStorage.removeItem("oc-boatmode")}catch(e){}
 document.documentElement.classList.toggle("boat",on);marshRepaint();if(MAP)setTimeout(()=>MAP.invalidateSize(),50)}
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
 marshRepaint();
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
// Written only when the data is newer than the saved copy: about 0.5 MB of text, and writing it holds up the page
function writeSaved(d){try{const g=String(d.generated||""),gk=LATEST_KEY+"-gen";
 if(g&&localStorage.getItem(gk)===g&&localStorage.getItem(LATEST_KEY)!==null)return;
 localStorage.setItem(LATEST_KEY,JSON.stringify(d));localStorage.setItem(gk,g)}catch(e){}}
let FRESH=null,FROM_SAVED=false;const SW_SAVED=new WeakSet();
const LOAD_TIMEOUT=20000;let REFRESH_FAILED=false;
// "Updated 12 min ago" in the header pill and on the map; refreshed every minute so it never goes stale.
function showAge(){
 if(!DATA)return;const age=(Date.now()-new Date(DATA.generated))/3600000,old=age>3;
 const off=navigator.onLine===false;
 // On a phone the pill is narrow: a warning takes the place of the age ("30 hr old", "not updated"), the worst one only
 const failed=REFRESH_FAILED&&!off,st=$("status");st.classList.toggle("warn",old||failed);
 st.innerHTML=(off?`<b>Offline</b> · `:"")+`<span class="st-age">`+(FROM_SAVED?`Saved ${ago(DATA.generated)}${off||REFRESH_FAILED?"":" · updating…"}`:`<span class="st-long">Updated </span>${ago(DATA.generated)}`)+`</span>`
  +(old?`<span class="st-warn r"><span class="st-long"> · over 3 hours old</span><span class="st-short">${Math.round(age)} hr old</span></span>`:"")
  +(failed?`<span class="st-warn o"><span class="st-long"> · couldn't refresh</span><span class="st-short">not updated</span></span>`:"");
 const c=$("agechip");if(c){c.hidden=false;c.classList.toggle("old",old);c.textContent=old?`Scores are ${Math.round(age)} h old`:`Updated ${ago(DATA.generated)}`}
}
setInterval(showAge,60000);
function showLoadErr(why){
 $("status").innerHTML=`<span class="st-warn r"><span class="st-long">Couldn't load the latest scores</span><span class="st-short">Couldn't load</span></span>`;
 const el=$("loaderr");if(!el)return;$("main").hidden=false;
 el.innerHTML=`<h3>Couldn't load the latest scores</h3><p class="note">${esc(why)} Check your connection and try again.</p><button type="button" class="t on" id="retryload">Try again</button>`;
 el.hidden=false;$("retryload").onclick=()=>{el.hidden=true;$("status").textContent="Loading…";load(false)};
}
async function load(isRefresh){
 const sk=$("skeleton");let refreshFailed=false;
 if(!isRefresh&&!DATA){document.body.classList.add("loading");$("main").hidden=false;if(sk)sk.hidden=false}
 if(isRefresh)$("status").textContent="Refreshing…";
 {const le=$("loaderr");if(le)le.hidden=true}
 try{
  let d=null;
  if(isRefresh&&FRESH){d=FRESH;FRESH=null}
  else{
   const ctl=typeof AbortController==="function"?new AbortController():null,tmo=setTimeout(()=>{if(ctl)ctl.abort()},LOAD_TIMEOUT);
   // The first load uses the request map.html already started in its <head>, if there is one
   const early=!isRefresh&&!DATA&&!IS_APP&&window.OC_EARLY;window.OC_EARLY=null;
   const req=early?Promise.race([early,new Promise((_,no)=>setTimeout(()=>{const e=new Error("slow");e.name="AbortError";no(e)},LOAD_TIMEOUT))])
    :fetch(dataPath("latest.json")+"?t="+Date.now(),ctl?{signal:ctl.signal}:{});
   const net=req.finally(()=>clearTimeout(tmo)).then(r=>{if(!r.ok)throw new Error(r.status);const sv=!!r.headers.get("X-OC-Saved");return r.json().then(x=>{if(sv&&x&&typeof x==="object")SW_SAVED.add(x);return x})})
    .then(x=>{if(!x||!Array.isArray(x.spots)||!x.spots.length)throw new Error("empty");return x});
   const saved=!isRefresh&&!DATA?readSaved():null;
   if(saved){
    // Give the network a moment; if it's slower, show the saved scores now and swap when it arrives
    d=await Promise.race([net,new Promise(r=>setTimeout(()=>r(null),1200))]).catch(()=>null);
    if(!d){d=saved;FROM_SAVED=true;
     net.then(x=>{if(SW_SAVED.has(x)&&DATA&&String(x.generated)<=String(DATA.generated))return;FRESH=x;load(true)}).catch(()=>{FROM_SAVED=false;REFRESH_FAILED=true;showAge()})}
   }else d=await net;
  }
  if(!d||!Array.isArray(d.spots)||!d.spots.length)throw new Error("empty");
  if(!DATA&&!sel&&!location.hash){const f=getMyFish()[0];if(f&&SP[f])sp=f}
  deepClean(d);          // feed text is shown in many places; make sure none of it can carry markup
  // The offline cache (sw.js) answered with its saved copy because the network was slow or down: show it as
  // saved, not as fresh, and swap in the download when the cache says it has arrived
  if(SW_SAVED.has(d)){FROM_SAVED=true;setTimeout(()=>{if(FROM_SAVED&&DATA===d){REFRESH_FAILED=true;showAge()}},LOAD_TIMEOUT+10e3)}
  else if(isRefresh)FROM_SAVED=false;
  if(!FROM_SAVED)writeSaved(d);           // only fresh downloads replace the saved copy
  DATA=d;
  setOffline(!navigator.onLine);
 }catch(e){
  // Offline only when the phone says so; online, the server or the data failed: say it couldn't refresh
  if(DATA){if(navigator.onLine===false)setOffline(true);else{refreshFailed=true;REFRESH_FAILED=true}}
  if(!DATA){
   showLoadErr(navigator.onLine?(e&&e.name==="AbortError"?"The connection is too slow right now.":"The data server didn't answer."):"You appear to be offline, and no saved scores are on this device yet.");
   if(sk)sk.hidden=true;document.body.classList.remove("loading");
   return;
  }
  // keep showing previous DATA when refresh fails
 }
 if(!refreshFailed&&(!isRefresh||!FROM_SAVED))REFRESH_FAILED=false;
 showAge();
 tropBanner();if(isRefresh)tropRefresh();
 if(!isRefresh){
  $("tabs").onclick=e=>{const b=e.target.closest("button");if(!b)return;if(b.dataset.all)openPicker();else if(b.dataset.k)setSpecies(b.dataset.k)};
  $("spbar").onclick=e=>{if(e.target.closest("#sppick"))openPicker()};
   $("favs").onclick=savedClick;
  $("ranks").onclick=e=>{
   const favBtn=e.target.closest("[data-fav]");
   if(favBtn){e.stopPropagation();toggleFav(favBtn.dataset.fav);return}
   if(e.target.closest("[data-rankall]")){RANK_ALL=!RANK_ALL;render();return}
   if(e.target.closest("[data-rankstate]")){RANK_STATE=!RANK_STATE;render();return}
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
  try{localStorage.removeItem("la-fish-depth")}catch(e){}   // the old "Fishing depth" box, removed in v129
  // Private catch log
  $("lognew").onclick=()=>{logFormOpen(true);if(LOG_EDIT!=null)setLogEdit(null);const a=$("logSp"),b=$("logSpot");if(a&&!a.dataset.touched&&SP[sp])a.value=sp;if(b&&!b.dataset.touched&&sel)b.value=sel;
   $("logDate").value=localDate();$("logTime").value=hhmm();sharePreview();baitHint();$("logwrap").scrollIntoView({behavior:"smooth",block:"start"});const c=$("logForm").querySelector(".resbtns .on");if(c)setTimeout(()=>c.focus({preventScroll:true}),300)};
  $("logCancel").onclick=()=>{const was=LOG_EDIT;logFormOpen(false);
   if(was!=null){for(const id of ["logLen","logLbs","logKept","logRel","logBait","logNotes","logPhoto","logDepth"])$(id).value="";$("logPhotoPrev").innerHTML="";
    const it=document.querySelector(`#logList [data-logid="${CSS.escape(String(was))}"]`);if(it){it.scrollIntoView({block:"center"});return}}
   $("lognew").focus()};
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
   e.preventDefault();ocEvent(LOG_EDIT!=null?"catch:edited":"catch:logged");
   const spv=$("logSp").value, spotId=$("logSpot").value;
   const spot=DATA.spots.find(s=>s.id===spotId);
   const depthV=$("logDepth").value===""?null:+$("logDepth").value;
   // Readings are only kept for today, so a score and snapshot are stored only for today's date, taken at the time
   // fished (not the time of logging). A time still to come counts as now.
   const isToday=$("logDate").value===localDate(),timeV=timeTxt($("logTime").value)?$("logTime").value:null,nowMs=Date.now();
   const asked=tripTs($("logDate").value,timeV),at=isToday?asked==null?nowMs:Math.min(nowMs,asked):asked;
   let scoreAtLog=null,snap=null,factors=null,cond=null,na=null,est=null;
   if(spot&&isToday){
    const was=TUNE_ON;TUNE_ON=false;COMM_PLAIN=true;    // store the plain model, not a tuned one
    const then=spotAt(spot,at,nowMs);let r;try{r=score(spv,then,at)}finally{TUNE_ON=was;COMM_PLAIN=false}
    if(!r.gate){scoreAtLog=r.total;factors=Object.fromEntries(r.rows.map(x=>[x.k,Math.round(x.v*100)/100]))}
    const C=then.conditions||{};snap={temp:C.temp,sal:C.sal,wind:C.wind,tide:C.tide,pres:C.pres,clar:C.clar,wave:C.wave,moon:moonLabel(moonPhase(at))};
    // everything the score used, so this trip can be re-scored when the model improves
    cond=condFor(then,at);na=(spot.quality||{}).not_applicable||[];est=(spot.quality||{}).estimated||[];
   }
   const nv=id=>{const v=$(id).value;return v===""||!isFinite(+v)||+v<0?null:+v};
   const photoFile=$("logPhoto").files&&$("logPhoto").files[0];
   const entry={id:Date.now(),sp:spv,spot:spotId,date:$("logDate").value,time:timeV,at:at==null?null:new Date(at).toISOString(),depth:depthV,result:$("logResult").value,
    lenIn:nv("logLen"),lbs:nv("logLbs"),kept:nv("logKept"),released:nv("logRel"),bait:($("logBait").value||"").trim().slice(0,60),
    notes:($("logNotes").value||"").slice(0,240),scoreAtLog,snap,factors,cond,na,est,photo:!!photoFile,savedAt:new Date().toISOString()};
   // Anonymous community report: only the fish, the big area, the result and how the readings graded
   const shareTo=LOG_EDIT==null&&$("logShare").checked&&!$("anonShare").hidden?shareArea(spot,isToday,factors):null;
   if(shareTo){entry.shared=shareTo;queueReport({sp:spv,region:shareTo,result:entry.result,score:scoreAtLog,factors})}
   // Editing: keep the entry's id, when it was saved, and its stored readings if the fish, spot, day and time are the
   // same. A changed time gets that time's readings if it was today; later, readings from over 2 hours off are
   // dropped rather than kept under the wrong time. A new photo replaces the old one.
   const editing=LOG_EDIT!=null?getLogs().find(x=>String(x.id)===String(LOG_EDIT)):null;
   if(editing){entry.id=editing.id;entry.savedAt=editing.savedAt||entry.savedAt;entry.editedAt=new Date().toISOString();entry.shared=editing.shared||null;
    const readAt=Date.parse(editing.at||editing.savedAt),sameTime=(editing.time||null)===timeV||!timeV||!isToday&&Math.abs(readAt-at)<=72e5;
    if(editing.sp===entry.sp&&editing.spot===entry.spot&&editing.date===entry.date&&editing.scoreAtLog!=null&&sameTime){entry.at=editing.at||editing.savedAt||null;
     Object.assign(entry,{scoreAtLog:editing.scoreAtLog,snap:editing.snap,factors:editing.factors,cond:editing.cond,na:editing.na,est:editing.est})}
    if(!photoFile)entry.photo=editing.photo;else if(PHOTO_URLS[entry.id]){URL.revokeObjectURL(PHOTO_URLS[entry.id]);delete PHOTO_URLS[entry.id]}}
   const arr=getLogs();if(editing){const i=arr.findIndex(x=>String(x.id)===String(editing.id));arr[i]=entry}else arr.push(entry);saveLogs(arr);
   if(!ACCT.user)keepStorage();
   const done=ok=>{const w=ACCT.user?"Saved to your account.":"Saved on this device only."+(storageAtRisk()?" On iPhone, add OceanCast to your Home Screen or download a backup now and then, or Safari may clear it after a week away.":"");
    $("logMsg").textContent=(editing?"Changes saved. ":"")+(isToday||editing&&entry.scoreAtLog!=null?w:w+" No model score is stored for past dates.")+(photoFile?(ok?" Photo saved on this device.":" The photo couldn't be saved."):"")
     +(shareTo?` Sharing it anonymously with the ${areaName(shareTo)} area…`:"");
    if(shareTo)flushReports().then(n=>{const m=$("logMsg");if(!m.textContent.includes("anonymously"))return;
     m.textContent=m.textContent.replace(/ Sharing it anonymously.*$/,n.sent?` Shared anonymously with the ${areaName(shareTo)} area. Thank you!`:n.left?" It will be shared anonymously when you're back online.":" It couldn't be shared this time.")});
    for(const id of ["logLen","logLbs","logKept","logRel","logBait","logNotes","logPhoto"])$(id).value="";$("logPhotoPrev").innerHTML="";$("logLen").dispatchEvent(new Event("input"));
    logFormOpen(false);renderLog();const it=editing&&document.querySelector(`#logList [data-logid="${CSS.escape(String(entry.id))}"]`);
    if(it){it.classList.add("lg-flash");it.scrollIntoView({behavior:"smooth",block:"center"})}else{const m=$("logMsg");if(m)m.scrollIntoView({behavior:"smooth",block:"center"})}};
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
 const fcP=fetch(dataPath("forecast.json"),{cache:"no-cache"}).then(r=>r.ok?r.json():null).then(j=>{if(j)FC=deepClean(j)}).catch(()=>{}).finally(()=>{FC_WAIT=false});
 const commLate=await Promise.race([commP.then(()=>false),new Promise(r=>setTimeout(()=>r(true),800))]);
 if(commLate)commP.then(ok=>{if(ok&&DATA&&sel){render();renderLog()}});
 fetch(dataPath("scores-daily.json"),{cache:"no-cache"}).then(r=>r.ok?r.json():null).then(j=>{if(j&&typeof j==="object"){DAILY=j;if(DATA&&sel)renderBestBets()}}).catch(()=>{});
 fetch(dataPath("history.json"),{cache:"no-cache"}).then(r=>r.ok?r.json():null).then(h=>{if(h&&h.t){HIST=h;if(DATA&&sel)render()}}).catch(()=>{});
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
 {const f=/^#fish-([a-z]+)$/.exec(location.hash||"");if(!isRefresh&&f&&isFish(f[1])){sp=f[1];const mf=getMyFish();if(mf.length)setMyFish([sp,...mf.filter(x=>x!==sp)].slice(0,12));sel=null}}   // a fish picked on the home page
 if(!isRefresh&&!linkOK&&!isSetupDone())ASK={step:"home",all:true,msg:"",q:""};
 if(!sel||!DATA.spots.some(s=>s.id===sel))sel=bestSpotId(sp);
 if(sk)sk.hidden=true;
 document.body.classList.remove("loading");
 $("main").hidden=false;
 if(!MAP)mapInit();
 render();
 if(linkOK){window.OC_LINK=true;if(innerWidth<900)openSheet()}   // mapui.js opens the spot panel on wider screens
 if(MAP)setTimeout(()=>MAP.invalidateSize(),200);
 fcP.then(()=>{if(!FC){if(DATA&&sel)render();return}      // no forecast (offline): stop "Checking wind…", judge on the last reading
  for(const x of DATA.spots)if(x.user&&FC.spots&&FC.spots[x.base])FC.spots[x.id]=FC.spots[x.base];   // your own pins use the nearest spot's forecast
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
// Later than that, or once the page has been touched, the new version simply applies next time, so nothing is lost.
if("serviceWorker"in navigator){const had=!!navigator.serviceWorker.controller,t0=Date.now();let swReloaded=false,used=false;
 for(const ev of["pointerdown","keydown"])addEventListener(ev,()=>{used=true},{once:true,capture:true});
 navigator.serviceWorker.addEventListener("message",e=>{const m=e.data||{};if(!/latest\.json$/.test(m.path||"")||!DATA||!FROM_SAVED)return;
  // The download has just been saved: read it from there rather than downloading it again
  if(m.type==="oc-fresh")caches.match(m.path).then(r=>r&&r.json()).then(x=>{if(x&&Array.isArray(x.spots)&&x.spots.length&&DATA&&FROM_SAVED){FRESH=x;load(true)}}).catch(()=>{});else if(m.type==="oc-failed"){REFRESH_FAILED=true;showAge()}});
 navigator.serviceWorker.addEventListener("controllerchange",()=>{if(had&&!swReloaded&&!used&&Date.now()-t0<15000){swReloaded=true;location.reload()}});
 addEventListener("load",()=>navigator.serviceWorker.register("sw.js").then(r=>{try{r.update()}catch(e){}}).catch(()=>{}))}
let ip=null;addEventListener("beforeinstallprompt",e=>{e.preventDefault();ip=e;$("install").hidden=false});
$("install").onclick=()=>{if(ip){ip.prompt();ip=null;$("install").hidden=true}};
