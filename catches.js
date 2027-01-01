// OceanCast catch log: logging a trip (the catch form, sizes against the limits), catch photos (kept on this device),
// the log list, anonymous community reports (opt-in) and Patterns (what your good days had in common). map.html
// loads it after myalerts.js and before app.js; its start-up code stays in app.js. Moved here unchanged from app.js.
const OC_BUILD_CATCHES="__OC_BUILD__";   // the deploy stamps this with the build id app.js checks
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
 try{const r=scoreC(L.sp,L.cond,{not_applicable:L.na||[],estimated:L.est||[]},Date.parse(L.at||L.savedAt)||Date.now());return r.gate?null:r.total}catch(e){return null}finally{TUNE_ON=was;COMM_PLAIN=false}}
// Open the catch form already filled in for this fish and spot
function quickLog(spId,spotId){setMapFull(false);showPanel("log");logFormOpen(true);if(LOG_EDIT!=null)setLogEdit(null);
 setTimeout(()=>{const a=$("logSp"),b=$("logSpot");if(SP[spId])a.value=spId;if(DATA.spots.some(x=>x.id===spotId))b.value=spotId;$("logDate").value=localDate();$("logTime").value=hhmm();sharePreview();renderCommunity();
  $("logForm").scrollIntoView({behavior:"smooth",block:"start"});const c=$("logForm").querySelector(".resbtns .on");if(c)c.focus({preventScroll:true})},60)}
// ---- The time of the trip, so a morning trip logged at supper keeps the morning's readings ----
const hhmm=(ts=Date.now())=>{const p=ctParts(ts);return String(p.h).padStart(2,"0")+":"+String(p.mi).padStart(2,"0")};
// "2026-12-31" and "06:30" (Louisiana time) as a moment, or null. Worked out from midnight, then put right if the
// clocks changed in between.
function tripTs(date,time){const m=/^([01]\d|2[0-3]):([0-5]\d)$/.exec(time||"");if(!m||!/^\d{4}-\d\d-\d\d$/.test(date||""))return null;
 const want=+m[1]*60+ +m[2],ts=ctKeyStart(date)+want*6e4,p=ctParts(ts),off=want-(p.h*60+p.mi);return ts+(Math.abs(off)<=60?off:0)*6e4}
const timeTxt=t=>{const m=/^(\d\d):(\d\d)$/.exec(t||"");if(!m)return"";const h=+m[1];return`${h%12||12}:${m[2]} ${h<12?"AM":"PM"}`};
const TRIP_NOW_MS=45*6e4,TRIP_NEAR_MS=90*6e4,TRIP_KEEP_MS=3*36e5;
// A spot's tide direction at a moment, from its predicted highs and lows: slack within half an hour of a turn, as
// the hourly update words it. Null when the list doesn't reach back that far.
function tideWord(spot,ts){const ex=tideExt(spot);
 for(let i=0;i+1<ex.length;i++){const a=ex[i],b=ex[i+1];if(ts<a.t||ts>b.t)continue;
  if(Math.min(ts-a.t,b.t-ts)<=18e5)return"Slack";return b.v===a.v?null:b.v>a.v?"Incoming":"Outgoing"}
 return null}
// The spot as it was at ts, earlier today: the hourly readings saved nearest that time, the tide from the tide
// table, and the daily readings (rain, swing, cold front) as they are. Anything that changes by the hour and wasn't
// saved is left blank rather than filled with the reading from hours later.
function spotAt(spot,ts,now=Date.now()){
 const c={...spot.conditions},gone=now-ts;if(gone<=TRIP_NOW_MS)return spot;
 const far=gone>TRIP_KEEP_MS,H=HIST&&HIST.spots&&HIST.spots[spot.base||spot.id],T=HIST&&HIST.t||[];
 let bi=-1,bd=TRIP_NEAR_MS;for(let i=T.length-1;i>=0;i--){const d=Math.abs(Date.parse(T[i])-ts);if(d<=bd){bd=d;bi=i}}
 const old=k=>bi>=0&&H&&H[k]&&H[k].length===T.length?H[k][bi]:null;
 for(const k of["temp","sal"]){const v=old(k);if(v!=null)c[k]=v}              // slow to change: today's reading stands in
 for(const k of["wind","vis","wl_anom"]){const v=old(k);if(v!=null)c[k]=v;else if(far&&c[k]!=null)c[k]=null}
 if(far)for(const k of["pres","cloud","wave","cur","tcur","tdir","wdir"])if(c[k]!=null)c[k]=null;
 if((spot.tides||[]).length)c.tide=tideWord(spot,ts);
 return{...spot,conditions:c}}
const LOG_KEY="la-fish-catches-v1";
let LOG_EDIT=null;      // the id of the catch being edited in the form, or null for a new one
// The log can arrive from another device or a backup file, so each entry is cleaned when read
function cleanLog(L,i){if(!L||typeof L!=="object")return null;
 const num=v=>v==null||v===""||!isFinite(+v)?null:+v,pos=v=>{const n=num(v);return n==null||n<0?null:n},txt=(v,n)=>v==null?v:String(v).slice(0,n),S=L.snap&&typeof L.snap==="object"?L.snap:null;
 return{...L,id:/^[\w.-]{1,40}$/.test(String(L.id))?L.id:"x"+i,sp:txt(L.sp,40),spot:txt(L.spot,40),date:/^\d{4}-\d\d-\d\d$/.test(L.date)?L.date:"",
  time:/^([01]\d|2[0-3]):[0-5]\d$/.test(L.time)?L.time:null,at:typeof L.at==="string"&&!isNaN(Date.parse(L.at))?L.at:null,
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
 const box=$("anonShare");if(!box)return;box.hidden=!shareOn()||!DATA||LOG_EDIT!=null;if(box.hidden)return;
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
let LOGF={sp:"",spot:""};
const niceDate=d=>{const m=/^(\d{4})-(\d\d)-(\d\d)$/.exec(d||"");if(!m)return d||"";const t=new Date(+m[1],+m[2]-1,+m[3]);
 return t.toLocaleDateString([],{weekday:"short",month:"short",day:"numeric",...(t.getFullYear()!==new Date().getFullYear()?{year:"numeric"}:{})})};
// The bait box suggests what you used last time for this fish
function baitHint(){const b=$("logBait"),k=$("logSp")&&$("logSp").value;if(!b)return;
 const last=getLogs().slice().reverse().find(L=>L.sp===k&&L.bait);b.placeholder=last?`Last time: ${last.bait}`:"e.g. live shrimp under a popping cork"}
// The catch form opens on demand ("+ Log a catch"), so your history comes first
// Editing a saved catch: the same form, filled in. LOG_EDIT is the id being edited, or null for a new catch.
function setLogEdit(L){LOG_EDIT=L?L.id:null;const h=$("logwrap");if(h)h.classList.toggle("editing",!!L);
 const sv=$("logSave");if(sv)sv.textContent=L?"Save changes":"Save catch";
 const t=$("logEditT");if(t){t.hidden=!L;t.textContent=L?`Editing ${SP[L.sp]?.name||"catch"} · ${niceDate(L.date)}`:""}
 const an=$("anonShare");if(an&&L)an.hidden=true;else if(an&&!L)sharePreview()}
function editLog(id){const L=getLogs().find(x=>String(x.id)===String(id));if(!L)return;
 logFormOpen(true);setLogEdit(L);
 const set=(i,v)=>{const el=$(i);if(el)el.value=v==null?"":v};
 if(SP[L.sp])set("logSp",L.sp);if(DATA.spots.some(x=>x.id===L.spot))set("logSpot",L.spot);
 set("logDate",L.date);set("logTime",L.time);set("logDepth",L.depth);set("logLen",L.lenIn);set("logLbs",L.lbs);set("logKept",L.kept);set("logRel",L.released);set("logBait",L.bait);set("logNotes",L.notes);
 const pv=$("logPhotoPrev");if(pv)pv.innerHTML=L.photo&&PHOTO_URLS[L.id]?`<img alt="Current photo" src="${PHOTO_URLS[L.id]}">`:"";
 const rb=$("logForm").querySelector(`[data-res="${L.result}"]`);if(rb)rb.click();
 const more=$("logForm").querySelector("details.logmore");if(more&&(L.lenIn!=null||L.lbs!=null||L.kept!=null||L.released!=null||L.bait||L.notes))more.open=true;
 $("logLen").dispatchEvent(new Event("input"));baitHint();
 setTimeout(()=>{$("logwrap").scrollIntoView({behavior:"smooth",block:"start"})},40)}
function logFormOpen(open){const w=$("logwrap"),b=$("lognew");if(!w)return;w.hidden=!open;if(!open&&LOG_EDIT!=null)setLogEdit(null);if(b){b.hidden=open;b.setAttribute("aria-expanded",open)}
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
 const timeEl=$("logTime");if(timeEl&&!timeEl.value&&LOG_EDIT==null)timeEl.value=hhmm();
 sharePreview();renderCommunity();
 const allLogs=getLogs(),logs=allLogs.map((L,i)=>[L,i]).sort((a,b)=>String(b[0].date).localeCompare(String(a[0].date))||b[1]-a[1]).map(x=>x[0]);   // newest trip first
 const list=$("logList"),spotNm=id=>DATA.spots.find(s=>s.id===id)?.name||id,spNm=k=>SP[k]?.name||k;
 // At a glance: trips, how many with fish, the biggest, and this month
 const sum=$("logSum");
 if(sum){const n=allLogs.length,c=allLogs.filter(L=>L.result==="caught").length,mon=localDate().slice(0,7),m=allLogs.filter(L=>String(L.date).startsWith(mon)).length;
  const big=allLogs.filter(L=>L.lenIn!=null).sort((x,y)=>y.lenIn-x.lenIn)[0];
  sum.hidden=!n;sum.innerHTML=n?`<div class="lg-stats"><div><b>${n}</b><span>trip${n===1?"":"s"}</span></div><div><b>${c}</b><span>with fish</span></div><div><b>${m}</b><span>this month</span></div></div>${acctCfg()?`<button type="button" class="t lg-share" data-sharemany="pick">Share catches with friends</button>`:""}
   ${big&&n<3?`<p class="note lg-best">Biggest: <b>${esc(spNm(big.sp))} ${esc(big.lenIn)} in</b> at ${esc(spotNm(big.spot))} · ${esc(niceDate(big.date))}</p>`:""}
   ${(()=>{if(n<3)return"";
    // Your records: catch rate, the spot that's worked best (2+ trips), and the biggest of each fish
    const by={};for(const L of allLogs){const o=by[L.spot]=by[L.spot]||{n:0,c:0};o.n++;if(L.result==="caught")o.c++}
    const best=Object.entries(by).filter(([,o])=>o.n>=2&&o.c).sort((a,b)=>b[1].c/b[1].n-a[1].c/a[1].n||b[1].n-a[1].n)[0];
    const pb={};for(const L of allLogs)if(L.lenIn!=null&&(!pb[L.sp]||L.lenIn>pb[L.sp].lenIn))pb[L.sp]=L;
    const pbs=Object.values(pb).sort((a,b)=>b.lenIn-a.lenIn).slice(0,6);
    return`<div class="lg-rec"><div class="lg-rech">Your records</div><ul>
     <li><span>Catch rate</span><b>${Math.round(100*c/n)}%</b><em>${c} of ${n} trips had fish</em></li>
     ${best?`<li><span>Best spot</span><b>${esc(spotNm(best[0]))}</b><em>fish on ${best[1].c} of ${best[1].n} trips</em></li>`:""}
     ${pbs.map(L=>`<li><span>Biggest ${esc(spNm(L.sp))}</span><b>${esc(L.lenIn)} in</b><em>${esc(niceDate(L.date))}</em></li>`).join("")}</ul></div>`})()}`:""}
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
  // Grouped by month, newest first, each with its trips and how many had fish
  const monKey=L=>String(L.date).slice(0,7),monN={};for(const L of shown){const k=monKey(L);monN[k]=monN[k]||{n:0,c:0};monN[k].n++;if(L.result==="caught")monN[k].c++}
  let lastMon=null;
  list.innerHTML=shown.map(L=>{
   const mk=monKey(L),mh=mk!==lastMon?(lastMon=mk,(()=>{const m=/^(\d{4})-(\d\d)$/.exec(mk),M=monN[mk];
    return`<div class="lg-mon"><b>${m?new Date(+m[1],+m[2]-1,1).toLocaleDateString([],{month:"long",year:"numeric"}):"No date"}</b><span>${M.n} trip${M.n===1?"":"s"} · ${M.c} with fish</span></div>`})()):"";
   const res=L.result==="caught"?"Caught":L.result==="slow"?"Slow":"Nothing";
   const S=L.snap||{},cond=[S.temp!=null?`${S.temp}°F water`:"",S.tide?`${S.tide.toLowerCase()} tide`:"",S.wind!=null?`wind ${S.wind} mph`:"",S.pres?"pressure "+S.pres.toLowerCase():"",S.clar?S.clar.toLowerCase()+" water":""].filter(Boolean).join(" · ");
   const fish=[L.lenIn!=null?`biggest ${L.lenIn} in`:"",L.lbs!=null?`${L.lbs} lb`:"",L.kept!=null?`${L.kept} kept`:"",L.released!=null?`${L.released} released`:"",L.amount||""].filter(Boolean).join(" · ");
   const now=rescore(L),rs=now!=null&&L.scoreAtLog!=null&&now!==L.scoreAtLog?` <span class="note" title="What today's scoring says about this trip">(today's model: ${now})</span>`:"";
   return mh+`<div class="log-item" data-logid="${esc(L.id)}">${L.photo?`<span class="log-photo" data-photo="${esc(L.id)}"></span>`:""}<div class="log-txt">
    <div class="lg-top"><b>${esc(spNm(L.sp))}</b><span class="note">${esc(niceDate(L.date))}${L.time?` · ${esc(timeTxt(L.time))}`:""}</span>
     <details class="lg-menu"><summary aria-label="More for this catch">•••</summary><div class="lg-pop"><button type="button" class="t" data-logedit="${esc(L.id)}">Edit</button><button type="button" class="t" data-logagain="${esc(L.id)}">Log again here</button>${acctCfg()?`<button type="button" class="t" data-logshare="${esc(L.id)}">Share with friends</button>`:""}<button type="button" class="t" data-del="${esc(L.id)}">Delete</button></div></details></div>
    <div class="note">${DATA.spots.some(x=>x.id===L.spot)?`<button type="button" class="linkbtn lg-spot" data-logspot="${esc(L.spot)}" data-logsp="${esc(L.sp)}">${esc(spotNm(L.spot))}</button>`:esc(spotNm(L.spot))}${L.depth!=null?` · ${esc(L.depth)} ft`:""}</div>
    <div class="lg-res"><span class="res ${L.result}">${res}</span>${L.scoreAtLog!=null?`<span class="score" data-s="${SCN(L.scoreAtLog)}" title="The model's score that day">${L.scoreAtLog}</span>`:""}${rs}${L.shared?`<span class="shared" title="Sent without your name, spot or location">Shared anonymously</span>`:""}${(w=>w.length?`<button type="button" class="shared fr" data-logshare="${esc(L.id)}" title="Friends who can see this catch">Shared with ${seesTxt(w)}</button>`:"")(whoSees("catch",L.id))}</div>
    ${cond?`<div class="note lg-cond">${esc(cond)}</div>`:""}
    ${fish?`<div class="note">${esc(fish)}</div>`:""}${L.bait?`<div class="note">Bait: ${esc(L.bait)}</div>`:""}${L.notes?`<div class="note lg-notes">${esc(L.notes.slice(0,240))}</div>`:""}</div></div>`;
  }).join("");
  showLogPhotos(list);
 }
 list.onclick=e=>{
  if(e.target.closest("[data-lgclear]")){LOGF.sp="";LOGF.spot="";renderLog();return}
  const ed=e.target.closest("[data-logedit]");if(ed){const m=ed.closest("details");if(m)m.open=false;editLog(ed.dataset.logedit);return}
  const ls=e.target.closest("[data-logspot]");if(ls){if(SP[ls.dataset.logsp])sp=ls.dataset.logsp;sel=ls.dataset.logspot;showPanel("fish");pick();return}
  const sh=e.target.closest("[data-logshare]");if(sh){const m=sh.closest("details");if(m)m.open=false;openShare("catch",sh.dataset.logshare);return}
  const ag=e.target.closest("[data-logagain]");if(ag){const L=getLogs().find(x=>String(x.id)===ag.dataset.logagain);if(L)quickLog(L.sp,L.spot);return}
  const b=e.target.closest("[data-del]");if(!b)return;
  if(!b.classList.contains("confirm")){b.classList.add("confirm");b.textContent="Delete this catch?";setTimeout(()=>{if(b.isConnected){b.classList.remove("confirm");b.textContent="Delete"}},4000);return}
  delPhoto(b.dataset.del);if(PHOTO_URLS[b.dataset.del]){URL.revokeObjectURL(PHOTO_URLS[b.dataset.del]);delete PHOTO_URLS[b.dataset.del]}
  itemGone("catch",b.dataset.del);saveLogs(getLogs().filter(L=>String(L.id)!==b.dataset.del));renderLog()};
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
