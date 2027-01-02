// The service worker (sw.js) in a real browser, against a local copy of the site stamped the way the deploy does it:
// moving over from an older version, opening on a stalled connection, refusing a half-finished deploy, switching to a
// complete one as a set, not reloading under someone's finger, and offline. Nothing is sent to the live site.
//   node scripts/swflows.js <folder with latest.json, forecast.json, ...>
const http=require("http"),fs=require("fs"),path=require("path"),{chromium}=require("playwright"),{execSync}=require("child_process");
const REPO=path.join(__dirname,".."),DATA=path.resolve(process.argv[2]||REPO);const T={js:"text/javascript",html:"text/html",css:"text/css",json:"application/json",svg:"image/svg+xml",png:"image/png",woff2:"font/woff2",webp:"image/webp",webmanifest:"application/manifest+json"};
const own=/own="([^"]+)"/.exec(fs.readFileSync(REPO+"/.github/workflows/update.yml","utf8"))[1].split(" ");
const st={build:"aaaaaaaaaaaa",css:null,hang:false,old:false,log:[]};
const body=f=>{const g=[path.join(DATA,f),path.join(REPO,f)].find(x=>fs.existsSync(x)&&fs.statSync(x).isFile());if(!g)return null;if(f==="sw.js"&&st.old)return execSync("git show 0f2e397:sw.js",{cwd:REPO});   // v132
 let b=fs.readFileSync(g);if(own.includes(f)||f==="sw.js"){const bl=(st.mix&&f===st.mix)?"oldoldoldold":st.build;b=b.toString().split("__OC_BUILD__").join(bl);if(!/html$|sw.js/.test(f))b+=`\n/* build ${bl} */\n`}return b};
const srv=http.createServer((q,r)=>{const u=new URL(q.url,"http://x");let f=decodeURIComponent(u.pathname.slice(1))||"index.html";st.log.push(f+u.search);if(st.hang){hung.push(r);return}const b=body(f);if(!b){r.writeHead(404);return r.end()}r.writeHead(200,{"content-type":T[f.split(".").pop()]||"application/octet-stream","cache-control":"max-age=600"});r.end(b)});
const hung=[];const free=()=>{st.hang=false;hung.splice(0).forEach(r=>r.destroy())};let bad=0;const VER=/const V = "([^"]+)"/.exec(fs.readFileSync(REPO+"/sw.js","utf8"))[1];const ok=(n,v,x)=>{if(!v)bad++;console.log(v?"ok  ":"FAIL",n,x===undefined?"":JSON.stringify(x))};const sl=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{await new Promise(r=>srv.listen(8099,r));const b=await chromium.launch();const c=await b.newContext({viewport:{width:390,height:844}});const p=await c.newPage();const E=[];p.on("pageerror",e=>E.push(e.message));let navs=0;p.on("domcontentloaded",()=>navs++);
 await c.addInitScript(()=>{for(const k of ["oc-setup","oc-welcomed","oc-nvtip"])localStorage.setItem(k,"1")});
 await c.route(/supabase\.co/,r=>r.abort());const U="http://localhost:8099/";
 const info=()=>p.evaluate(async()=>{const o={};for(const k of await caches.keys())o[k]=(await (await caches.open(k)).keys()).length;return{o,build:document.querySelector('meta[name="oc-build"]')?.content,score:document.querySelector("#bblist li .bb-sc")?.textContent,st:document.querySelector("#status")?.innerText}});
 const until=async(f,ms=15000)=>{const t=Date.now();while(Date.now()-t<ms){if(await f().catch(()=>0))return true;await sl(150)}return false};
 const has=k=>until(async()=>(await info()).o&&Object.keys((await info()).o).includes(k)&&await p.evaluate(()=>!!navigator.serviceWorker.controller));
 // 1. someone on the old version moves to the new one
 st.old=true;await p.goto(U+"map.html");ok("old worker installed",await has("la-fishing-v132"));await sl(1500);
 st.old=false;await p.goto(U+"map.html");ok("moves to the new worker",await has(VER+"aaaaaaaaaaaa"));await until(async()=>!Object.keys((await info()).o).includes("la-fishing-v132"));let i=await info();ok("old cache gone, data kept",!i.o["la-fishing-v132"]&&i.o["la-fishing-data"]>=4,i.o);await sl(1500);
 // 2. next open: nothing of the app is downloaded
 st.log.length=0;await p.goto(U+"map.html");await sl(1500);const dl=st.log.filter(f=>own.includes(f.split("?")[0]));ok("no app files downloaded on the next open",!dl.length,dl);
 // 3. stalled connection
 st.hang=true;let t=Date.now();await p.goto(U+"map.html",{waitUntil:"commit"});ok("scores on a stalled connection",await until(async()=>(await info()).score),Date.now()-t);ok("says saved",/saved|old|ago/i.test((await info()).st),(await info()).st);
 await p.goto(U+"map.html?code=x#redfish/cocodrie",{waitUntil:"commit"});ok("link with a query opens too",await until(async()=>(await info()).score));free();
 // 4. a deploy whose files aren't all there yet is refused, and the old set keeps working
 st.build="bbbbbbbbbbbb";st.mix="app.css";await p.goto(U+"map.html");await sl(3000);i=await info();ok("mixed deploy refused",i.build==="aaaaaaaaaaaa"&&i.score&&!(i.o[VER+"bbbbbbbbbbbb"]>20),i);
 // 5. complete: switches within one open, one reload
 st.mix=null;navs=0;await p.goto(U+"map.html");ok("complete deploy taken",await until(async()=>(await info()).build==="bbbbbbbbbbbb"),navs+" page loads");await sl(1500);i=await info();ok("one set left",!i.o[VER+"aaaaaaaaaaaa"],i.o);ok("at most one reload",navs<=2,navs);
 const same=await p.evaluate(async own=>{const c=(await caches.keys()).find(k=>/^la-fishing-v\d+-/.test(k)),x=await caches.open(c),bad=[];for(const f of own){const t=await(await x.match(f))?.text();if(!t||!t.includes("bbbbbbbbbbbb"))bad.push(f)}return bad},own);ok("every saved file is from that build",!same.length,same);
 // 6. touched page isn't reloaded
 st.build="cccccccccccc";navs=0;await p.goto(U+"map.html",{waitUntil:"commit"});await p.waitForSelector("#bblist li");await p.mouse.click(200,5);const n0=navs;await sl(5000);ok("no reload under someone's finger",navs===n0,[n0,navs]);
 await p.goto(U+"map.html");ok("new version next time",await until(async()=>(await info()).build==="cccccccccccc"));
 // 7. fully offline
 await sl(1500);await c.setOffline(true);for(const[g,s]of [["map.html","#bblist li"],["about.html","h1"],["index.html","h1"]]){await p.goto(U+g);ok("offline "+g,await p.waitForSelector(s,{timeout:6000}).then(()=>1,()=>0))}await c.setOffline(false);
 // 8. landing page alone saves the app
 const c2=await b.newContext();const q=await c2.newPage();await q.goto(U);let done=false;for(let k=0;k<60&&!done;k++){await sl(200);done=await q.evaluate(async()=>{for(const k of await caches.keys())if(/^la-fishing-v\d+-/.test(k)&&(await(await caches.open(k)).keys()).length>20&&navigator.serviceWorker.controller)return true;return false})}await c2.setOffline(true);await q.goto(U+"map.html").catch(()=>{});ok("app opens offline after only the home page",await q.waitForSelector("#bblist li",{timeout:8000}).then(()=>1,()=>0));
 ok("no page errors",!E.length,E.slice(0,3));process.exit(bad?1:0)})()
