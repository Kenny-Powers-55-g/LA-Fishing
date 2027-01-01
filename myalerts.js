// OceanCast alerts: the "tell me when..." rules (My alerts), what each one matches now or in the next two days
// (alertHits, which the hourly scripts/push.js also asks), and phone notifications (web push). map.html loads it
// after wind.js and before app.js; the click handlers that open the alerts card stay in app.js. Moved here
// unchanged from app.js.
const OC_BUILD_ALERTS="__OC_BUILD__";   // the deploy stamps this with the build id app.js checks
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
 if(rule.where.startsWith("area:")){const k=rule.where.slice(5);return DATA.spots.filter(s=>!s.user&&(s.zone==="offshore"?nearHome(s,k):inArea(s,k))&&fitsYou(s))}
 return rule.where==="mine"?DATA.spots.filter(s=>s.user||favs.includes(s.id)):DATA.spots.filter(s=>s.id===rule.where)}
const whereTxt=rule=>rule.where.startsWith("area:")?"near "+((AREAS.find(a=>"area:"+a.k===rule.where)||{}).n||"your area"):rule.where==="mine"?"my spots":((DATA&&DATA.spots.find(s=>s.id===rule.where))||{}).name||"a spot that's no longer saved";
const alertTxt=rule=>rule.type==="warn"?`Weather warnings for ${whereTxt(rule)}`:`${SP[rule.sp].name} ${rule.where.startsWith("area:")?"":"at "}${whereTxt(rule)} reaches ${rule.min}+${rule.days==="weekend"?" (Fri to Sun)":""}`;
// What each rule matches right now, or in the next 48 hours of forecast
// "Right now" only counts when someone could go: light enough now and for two more hours (fish that bite at night
// don't need it), and not no-go for the person's boat. Otherwise the coming hours are checked instead, so a good
// morning tomorrow still gets its alert this evening.
function fishableNow(spot,fish,now){
 if(dataAge()>=GO_MAX_MIN)return false;                                       // old readings say nothing about now
 if(!SP[fish].night&&[0,72e5].some(dt=>lightNow(spot,now+dt)==="Night"))return false;
 const b=boatNow(spot,condFor(spot));return!(b&&!b.wait&&b.lv===0)}
let AL_CACHE={k:"",hits:[]};
function alertHits(){
 const rules=getAlerts();if(!DATA||!rules.length)return[];
 const k=[DATA.generated,FC?(FC.generated||1):0,JSON.stringify(rules),getFavs().join(),getMy().length,boat(),TUNE_ON,COMM_ON,Math.floor(Date.now()/9e5)].join("|");
 if(AL_CACHE.k===k)return AL_CACHE.hits;
 const hits=[],now=Date.now(),dayOk=(rule,ts)=>rule.days!=="weekend"||WEEKEND.includes(ctParts(ts).wd);
 const fmt=ts=>new Date(ts).toLocaleTimeString([],{timeZone:CT_TZ,hour:"numeric"}),wd=ts=>ctDay(ts)===ctDay(now)?"today":new Date(ts).toLocaleDateString([],{timeZone:CT_TZ,weekday:"short"});
 for(const rule of rules)for(const spot of alertSpots(rule)){
  if(rule.type==="warn"){if(spot.alerts&&spot.alerts.length)hits.push({rule,spot,kind:"warn",sp:sp,ts:now,txt:`${spot.alerts.map(a=>a.event).join(", ")} at ${spot.name}`});continue}
  const r=score(rule.sp,spot);
  if(!r.gate&&r.total>=rule.min&&dayOk(rule,now)&&fishableNow(spot,rule.sp,now)){hits.push({rule,spot,kind:"now",sp:rule.sp,v:r.total,ts:now,txt:`${SP[rule.sp].name} at ${spot.name} is ${r.total} right now`});continue}
  const f=FC&&FC.spots&&FC.spots[spot.id];if(!f||!f.temp)continue;
  // Weekend alerts look ahead through the coming Sunday; others two days. Only daylight windows that are
  // safe for the person's boat count.
  const sun=new Date(ctMidnight(now,(7-ctParts(now).wd)%7)+(23*60+59)*6e4);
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
// ---- Phone notifications (web push): the same alerts, delivered while OceanCast is closed ----
// Turning them on asks the browser for a push address, then saves it with a copy of this device's alert rules
// and the settings that change their answers (starred spots, boat, tuning) through oc_push_save(), with
// the site's public key and never the person's sign-in. Every hour scripts/push.js checks each copy with this
// page's own alertHits() and sends what's new. A random key that stays on this device is the only way to change
// or delete the copy. Off unless config.js has pushKey and a Supabase project.
const PUSH_KEY="oc-push";
function pushWatches(k){return["oc-alerts","la-fish-favs","boat","la-fish-tune","oc-commtune","la-fish-catches-v1","oc-myfish"].includes(k)}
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
 const ids=new Set((DATA?DATA.spots:[]).filter(s=>!s.user).map(s=>s.id)),rules=getAlerts();   // the site's spots only, never your own pins
 const w={v:1,rules,favs:getFavs().filter(x=>typeof x==="string"&&ids.has(x)).slice(0,200),boat:boat(),fish:setupFish()};
 if(!COMM_ON)w.comm=false;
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
