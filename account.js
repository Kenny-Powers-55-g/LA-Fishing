// OceanCast accounts: sign-in (emailed link, username and password), syncing saved spots, catches and settings
// between devices, usernames, friends, shared spots, trips with friends, and the bot check. map.html loads it
// after scoring.js and before app.js; app.js starts it (initAccounts) and keeps the localStorage hook that
// marks unsaved changes. Moved here unchanged from app.js.
const OC_BUILD_ACCOUNT="__OC_BUILD__";   // the deploy stamps this with the build id app.js checks
// ---- Accounts (optional): sign in with an emailed link; saved spots, your own pins, the catch log
// and settings then follow you to any device. Off unless config.js has a Supabase project. ----
const SYNC_KEYS=["oc-windunit","oc-setup","oc-area","oc-alerts","oc-boatmode","oc-myfish","oc-myfish-asked","oc-mapfilter","la-fish-favs","la-fish-myspots","la-fish-catches-v1","oc-recent-sp","oc-theme","boat","la-fish-depth","la-fish-overlays","la-fish-mapbase","oc-nomap","la-fish-tune"];
const PERSONAL_KEYS=["oc-alerts","la-fish-favs","la-fish-myspots","la-fish-catches-v1","oc-recent-sp","la-fish-tune"];
const ACCT={sb:null,user:null,state:"idle",msg:"",applying:false,timer:null,last:null};
const acctCfg=()=>{const c=window.OC_CONFIG||{};return c.supabaseUrl&&c.supabaseKey?c:null};
function localBlob(){const o={};for(const k of SYNC_KEYS){try{const v=localStorage.getItem(k);if(v!=null)o[k]=v}catch(e){}}return o}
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
 if(!cur.error&&cur.data&&cur.data.data&&!sameTime(cur.data.updated_at,ACCT.seen)){applyBlob(mergeBlobs(cur.data.data,localBlob(),true))}
 const at=new Date().toISOString();
 const {error}=cur.error?cur:await ACCT.sb.from("oc_user_data").upsert({user_id:uid,data:localBlob(),updated_at:at});
 if(error){ACCT.state="err";ACCT.msg=/oc_user_data_size/.test(error.message||"")?"Your account is full (about 1 MB, roughly 650 logged trips). Download a backup under My catches, then delete old trips so your changes can be saved again."
  :navigator.onLine?"Couldn't save to your account. It will try again with your next change.":"Offline: changes are kept on this device and saved when you're back online."}
 else{ACCT.state="ok";ACCT.msg="";ACCT.last=Date.now();ACCT.seen=at;try{localStorage.removeItem("oc-dirty-"+uid)}catch(e){}}
 acctUI();
}
const sameTime=(a,b)=>a!=null&&b!=null&&Date.parse(a)===Date.parse(b);   // the database writes "+00:00", toISOString "Z"
const pj=(v,d)=>{try{const x=v==null?d:JSON.parse(v);return Array.isArray(d)&&!Array.isArray(x)?d:x}catch(e){return d}};   // a list stays a list
function mergeBlobs(remote,local,localWins){ // keep everything from both (first sign-in on a device, or unsaved changes)
 // Ordered lists (my fish: the first is the fish shown; recent fish) keep the winning side's order, the other's extras after
 const ord=(k,n)=>{const r=pj(remote[k],[]),l=pj(local[k],[]);return JSON.stringify([...new Set(localWins?[...l,...r]:[...r,...l])].slice(0,n))};
 const out=localWins?{...remote,...local}:{...local,...remote},byId=(a,b)=>{const m=new Map();for(const x of[...a,...b])if(x&&x.id!=null&&!m.has(String(x.id)))m.set(String(x.id),x);return[...m.values()]};
 out["la-fish-favs"]=JSON.stringify([...new Set([...pj(remote["la-fish-favs"],[]),...pj(local["la-fish-favs"],[])])]);
 out["la-fish-myspots"]=JSON.stringify(byId(pj(remote["la-fish-myspots"],[]),pj(local["la-fish-myspots"],[])));
 if(remote["oc-alerts"]||local["oc-alerts"])out["oc-alerts"]=JSON.stringify(byId(pj(remote["oc-alerts"],[]),pj(local["oc-alerts"],[])).slice(0,20));
 out["la-fish-catches-v1"]=JSON.stringify(byId(pj(remote["la-fish-catches-v1"],[]),pj(local["la-fish-catches-v1"],[])));
 if(remote["oc-myfish"]||local["oc-myfish"])out["oc-myfish"]=ord("oc-myfish",12);
 out["oc-recent-sp"]=ord("oc-recent-sp",6);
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
