<picture>
  <source media="(prefers-color-scheme: dark)" srcset="logo-dark.png">
  <img src="logo.png" alt="OceanCast — Louisiana fishing" width="420">
</picture>

# OceanCast
Live Louisiana fishing conditions and scores, built from public NOAA, USGS and weather data. 

## Pages

- `index.html` is the landing page, with `about.html`, `contact.html`, `terms.html` and `privacy.html`. They share `site.css`
  and `site.js`; `forward.js` sends old app links (deep links, sign-in links, installed icons) on to the app.
- `map.html` is the app itself: the page's markup. Its code is in these files, loaded in this order: `scoring.js` (the
  scoring model: every fish's factors, seasons, the score, best windows, size and bag limits, areas and tuning; the
  hourly scripts run the same file), `account.js` (sign-in, syncing between devices, friends, trips, the bot check),
  `wind.js` (boat sizes and the go / no-go verdict, the Wind and waves forecast, the wind map layer), `myalerts.js`
  (My alerts and phone notifications), `catches.js` (the catch log, catch photos, community reports and Patterns),
  `app.js` (the map and panels, and the start-up code) and `mapui.js` (the newer
  panel layout). For before/after comparisons in a browser, `node scripts/accountflows.js` runs the account flows
  against a stand-in for Supabase, `node scripts/windflows.js` runs wind, boats and alerts, and
  `node scripts/catchflows.js` logs a catch (photo, limits, community report) and checks the log and Patterns.
  If one of those files fails to load, the page asks for it again at once; if it still can't, it reloads once and then
  says plainly that part of OceanCast didn't load (`node scripts/loadfail.js` checks this for each file).
  The deploy stamps the app's own files and `sw.js` with one build id; if a cache ever hands over files from
  different deploys, the page reloads once. A new script or style file must go in `sw.js` `SET`, the `own` and `cp`
  lists in `.github/workflows/update.yml`, and the preload list in `map.html` (`node tests/check_site.js` and
  `node tests/check_speed.js` check).
- The app's styles are in `tokens.css` (the design system: colours, type scale, spacing, light/dark/boat palettes; custom properties only) and `app.css` (everything else). Change colours and sizes in `tokens.css`.
- Terms and Privacy are drafts marked "needs legal review"; fill in each **[PLACEHOLDER]** on the About, Terms and Privacy pages.
- To add the phone screenshot to the landing page, save it as `phone-map.png` and replace the `<div class="shot">` block
  (the HTML comment in `index.html` shows the exact `<img>`). Add `phone-map.png` to the `cp` list in `.github/workflows/update.yml` and to `PAGES` in `sw.js`.
- Weather data from Open-Meteo is used under CC BY 4.0 and its free tier is for non-commercial use: check its terms before charging for the app or showing ads.
- Wind, gusts, wind direction and waves come from the National Weather Service's gridded forecast (api.weather.gov)
  wherever it covers a spot: bays, sounds, Lake Pontchartrain and the coastal waters out to about 60 miles. It's official,
  free and needs no key. Inland lakes get wind only, and spots farther offshore use the Open-Meteo marine model instead.
  The data job looks up each spot's NWS grid cell once and keeps it in `stations_cache.json`.
- Wind layer: the arrows between pins (`windBlend` in wind.js) blend the nearest forecasts and stop 35 miles from any; they
  carry no boat verdict. The strip under the slider is the week for one spot (tapped, picked, or nearest the middle).
- Radar is redrawn finer than its 1 km cells (`radarFine`): edges are smoothed, and a storm is never drawn smaller than its cells.
- Storms: `winds` (NHC's forecast reach of 39 and 74 mph winds) and `coast_wind` (the earliest 39 mph winds could reach the
  Louisiana coast, always rounded to the earlier NHC line) in `tropical.json`. The first season storm is the first live test of
  the arrival times: check the key against nhc.noaa.gov.

## The plan (questions and answer)

On a first visit, Today asks where you launch (town, location or area), what you fish from, and which day. After that the
Fish, From and Boat buttons change one answer each. The answer is one spot with a time, the boat verdict, a "can I get
in?" water line, a ramp (or where to stand, without a boat) and two backups. The lists and the ringed map pins follow it.

- **Scores never change with any of this.** It only decides which spots are put forward (`nearHome` and `fitsYou` in
  `scoring.js`). Boats aren't sent to surf beaches. Without a boat, only places with confirmed bank, pier or beach access
  are offered.
- **Bank access and closures** are the `ACCESS` table in `scoring.js`. Sources are in `research/SOURCES.md`; re-check
  them about once a year (`ACCESS_CHECKED`). A spot that isn't in the table just has nothing confirmed.
- **Towns** are `TOWNS`, and local fish names are `NICK`, both in `scoring.js`.
- **Ramps** come from OpenStreetMap plus `EXTRA_RAMPS` in `oc_ingest/places.py`. Ramps across the Mississippi are skipped.
- Check with `node tests/check_plan.js` and `node scripts/planflows.js <data dir> <out dir>`.

## Accounts (optional)

People can sign in with an emailed link (no passwords). Their saved spots, their own map pins,
catch log and settings then follow them to any phone or computer. Without this setup the site
works as before and saves everything on each device only.

1. Create a free project at [supabase.com](https://supabase.com).
2. In the project, open **SQL Editor → New query**, paste everything from `supabase/setup.sql`, and press **Run**.
   This creates one private table; its rules only let a signed-in person read or change their own row.
3. Open **Authentication → URL Configuration**. Set **Site URL** to the site's address
   (for example `https://kenny-powers-55-g.github.io/LA-Fishing/`) and add `https://kenny-powers-55-g.github.io/LA-Fishing/**` (with the `**`) under **Redirect URLs**, because the
   app now lives at `map.html` and sign-in, reset and email-change links return there.
   Sign-in links only go to addresses listed here.
4. Open **Project Settings → API Keys** and copy the **Project URL** and the **publishable key** (`sb_publishable_…`).
   Never use the secret key in the site.
5. In GitHub, edit `config.js` and paste them into `supabaseUrl` and `supabaseKey`. Commit. The **Sign in** button appears
   after the next update.

### Usernames, passwords and friends

People can also make an account with just a username and password (email optional, for password resets),
add friends by username in the Friends tab, and choose for each friend whether they see their
pinned spots and/or their catch log (catch notes and amounts always stay private). A default
setting covers new friends and anyone not set individually. To turn this on in an existing project:

1. In Supabase, open **SQL Editor → New query**, paste everything from `supabase/setup.sql` again, and press **Run**.
   It's safe to run more than once; it only adds the new tables (`oc_profiles`, `oc_friends`, `oc_shares`)
   and rules. Run it again after updates that mention a new table.
2. Open **Authentication → Sign In / Providers → Email** and:
   - turn **off** "Confirm email" (username accounts have no inbox to confirm from), and
   - turn **off** "Secure email change" (otherwise adding a real email asks for a confirmation from the
     made-up username address too, which can never arrive).
   Email-link sign-in keeps working as before.

Nobody can list usernames. A signed-in person sees their own profile and those of people they have a friend
request or friendship with; "Add a friend" finds one exact username at a time through `oc_find_user()`, 30 searches
a day per account. The sign-up form's "is this name taken?" check allows 40 checks a day per network address
(past that the sign-up simply goes ahead and refuses a taken name itself). Spots and catches are only readable by
accepted friends, and only while sharing is switched on. (The app falls back to the old lookup until `setup.sql`
has been run again, so the order of deploying and running it doesn't matter.)

**Trips with friends.** From any spot's page a signed-in person can tap *Plan a trip* (a day, a few hours and a
short note); their accepted friends see it under Friends → Upcoming trips and can tap *I'm in*. The tables are
`oc_trips` and `oc_trip_going` in `setup.sql`: only the planner's accepted friends can see or join a trip, people
can only add or remove themselves, and each person can have at most 10 upcoming trips, up to two weeks ahead.
Until `setup.sql` has been run again the button and the section simply don't show. **Invite links** are
`map.html#add/<username>`: they open Friends ready to send that person a request (they still have to accept).

**Sharing single spots and catches.** Friends → Activity → *Share* (or *Share catches with friends* in My catches)
shares either *Everything* (all spots and the whole catch log, with only the friends ticked; this also turns off
the default so new friends don't get it automatically) or several picked spots and catches at once. A person can also share one saved
spot (from its page: *Share with friends*) or one catch (in My catches, the ••• menu) with just the friends they pick,
or open a friend's page under Friends and tick which spots and catches that friend sees. Friends find them under
Friends → Activity, can show a spot on the map and save it to their own spots. The table is `oc_item_shares` in
`setup.sql`: a row only names the item, which stays in the owner's saved data, so deleting the spot or catch stops
the share; only accepted friends can be picked, only the owner can see or change the rows, friends receive the item
through `oc_friend_data()` with the same few catch fields as before (never notes, sizes, counts, bait or photos), and
each person can make at most 3000 single shares. Until `setup.sql` has been run again, the share sheet says so and
everything else in Friends keeps working. `bash tests/check_sql.sh` runs `setup.sql` and these rules on a throwaway
local Postgres; `node scripts/friendflows.js <repo> <data dir> <out dir>` clicks through Friends with a stand-in
for Supabase and screenshots each step.

### Anonymous community reports (tune the scores from everyone's trips)

Anyone can tick **Also share anonymously to improve the scores** when they log a trip on the day they fish. No account
is needed. Once a fish has enough reports, the scores lean a little toward what the good trips had in common.
To turn it on in an existing project, run everything from `supabase/setup.sql` again in the **SQL Editor** (it's safe to
re-run). Until then the tick box still shows, and reports wait on each phone for up to 3 days.

What keeps people's spots safe:

- **Big areas only.** A report names one of the seven launch areas (Southwest, Vermilion & Acadiana,
  Terrebonne & Lafourche, New Orleans & Pontchartrain, Plaquemines & the Delta, North Louisiana lakes, Offshore).
  Never the spot, a pin, coordinates or depth. The phone works out the area and sends only its name.
- **Only what the model needs:** the fish, the result (caught / slow / nothing), the plain model's score rounded down to 5,
  and each reading's 0–1 grade rounded to 0.1. No time of day, sizes, counts, bait, notes, photos, username or account.
  Depth and light grades are left out because they hint at depth and time.
- **Not tied to anyone.** Reports go straight to the `oc_report_catch()` database function with the public key, never
  with the person's sign-in. The table has no user id, no timestamp (just the day) and no IP address.
- **Nothing to browse.** Nobody can read the table through the site. The only way out is `oc_community_stats()`, which
  returns totals and averages and leaves out any group of fewer than 5 trips. There is no feed or map of reports.
  You (the operator) can see single reports in the Supabase Table Editor (`oc_community_reports`).

How the scores use them: every hour `scripts/community.js` reads `oc_community_stats()` and writes `community.json`.
A fish is tuned only after **20 "caught" and 10 slow or empty trips**; a reading that graded higher on good trips counts
more, one that graded higher on slow trips counts less, never more than 30% either way, and less while reports are few.
One of the seven areas gets its own tuning when it passes the same bar on its own. The page, the daily snapshot and the
phone alerts all apply it, scores that use it say **Community-tuned**, and anyone can switch it off under My catches.
People's own personal tuning still takes priority on their device. Tests: `node tests/check_community.js`.

Abuse limits: 12 reports a day from one network address, 300 a day all together from senders whose address isn't
known, and 1,500 a day from everyone, after which only a sender's first 2 reports of the day still get in (so a flood
from many addresses can't shut real anglers out), up to a hard ceiling of 10,000 a day. The address comes only from Cloudflare's `cf-connecting-ip` header (a sender
can't fake it; `x-forwarded-for` is ignored because they can), and IPv6 senders are counted by their /64 network,
because a phone can use a new IPv6 address for every request. It is counted with a one-way code and a secret that's
thrown away daily, never stored with the report. To see whether Supabase passes that header, run
`select bucket = 'unknown' as no_address, sum(n) from public.oc_report_limits group by 1;` after a few reports: if
everything is `no_address`, reports still work but share the 300-a-day limit. What really limits how far bad reports
can push a score: at most 15 reports per fish, area and day count toward the tuning (picked in an order nobody can
steer, not first come), the 20/10 minimum, and the 30% cap. The public totals are worked out at most
once an hour and kept in `oc_community_snapshot`, so calling `oc_community_stats()` over and over costs almost nothing. If spam
ever gets in, delete it in the SQL Editor (for example `delete from public.oc_community_reports where reported_on = '2026-12-01';`).
To stop taking new reports, run `revoke execute on function public.oc_report_catch(text, text, text, integer, jsonb) from anon, authenticated;`
(the tick box then fails quietly and the phone drops each report after 3 days).

### Bot check (recommended)

"Confirm email" is off for username accounts, so a script could otherwise create accounts in bulk. Cloudflare
Turnstile is a free bot check, usually invisible, that Supabase supports. Do these in order (doing step 4 before
step 3 would stop everyone signing in until the site updates):

1. In the Cloudflare dashboard, open **Turnstile → Add widget**, name it OceanCast, add the hostname
   `kenny-powers-55-g.github.io`, choose **Managed**, and create it. Copy the **site key** and the **secret key**.
2. Paste the **site key** into `turnstileSiteKey` in `config.js` and commit. Never put the secret key in the repository.
3. Wait for the next update (or run "Update fishing data" in the Actions tab). The sign-in forms now show the check.
4. In Supabase, open **Authentication → Attack Protection**, turn on **CAPTCHA protection**, choose **Turnstile**,
   paste the **secret key** and save.

The iPhone app runs from its own address, which Turnstile may not accept; check sign-in there before turning step 4 on.
Each account's saved data is capped at about 1 MB (roughly 650 logged trips with their readings; photos stay on the phone).
If someone reaches it, the app tells them to download a backup and delete old trips.

Supabase's built-in email sender only allows a few sign-in emails per hour. Once more people use the site, add your own
email service under **Authentication → Emails → SMTP Settings** (Resend, SendGrid, Amazon SES and others have free tiers).

## Phone notifications

People can get their alerts (under **My alerts** in the app) as real phone notifications, even with OceanCast
closed: "Redfish at Venice / Delta Marsh: 87 now", "Speckled Trout at Barataria Bay: about 81, Sat 7 AM", or a Small
Craft Advisory at a starred spot. No account is needed. It works in Chrome, Edge, Firefox and Samsung Internet on
Android and computers, Safari on a Mac, and on iPhone (iOS 16.4 or later) once OceanCast is on the Home Screen.
The iPhone *app* doesn't get them yet (that needs Apple's own push service); inside the app, alerts still show while it's open.

To turn it on (once; until then the app works exactly as before):

1. In Supabase, open **SQL Editor → New query**, paste everything from `supabase/setup.sql`, and press **Run**
   (safe to re-run; it adds the `oc_push_devices` table and its functions).
2. Make the notification keys, once, on any computer with [Node.js](https://nodejs.org): `node scripts/webpush.js keys`.
   It prints two keys. Keep them: making new ones later stops every phone's notifications until it next opens OceanCast.
3. Paste the **public** key into `pushKey` in `config.js` and commit.
4. In GitHub, **Settings → Secrets and variables → Actions → New repository secret**:
   - `VAPID_PRIVATE_KEY`: the **private** key from step 2.
   - `SUPABASE_SECRET_KEY`: in Supabase, **Project Settings → API Keys → Secret keys**, create a key and copy it
     (`sb_secret_…`). An older `service_role` key works too. Only GitHub ever holds this key, never `config.js`.
5. After the next update, open **My alerts** on a phone: it offers **Turn on**. Within the hour that phone gets a
   "Notifications are on" message, which proves the whole path works. The run log line starting `push:` says how many
   devices were checked and sent to.

How it works:

- Turning notifications on asks the browser for a push address (from Google, Apple, Mozilla or Microsoft) and saves it in
  `oc_push_devices` with a copy of that device's alert rules and the settings that change their answers (starred spots,
  boat size, depth, personal and community tuning). It's saved through `oc_push_save()` with the public key, never
  with the person's sign-in, so it isn't tied to an account, and no name, email or network address is stored.
  A random key that stays on the device is the only way to change or delete the copy. The copy updates a few seconds
  after the person changes an alert, a star or a setting, and whenever the app opens.
- Every hour, right after the deploy, `scripts/push.js` loads each device's copy into the page's own code and asks
  `alertHits()` in `myalerts.js` what matches, the same function that fills the My alerts card. So a notification and
  the app always agree. It then sends anything new, encrypted so only that browser can read it (`scripts/webpush.js`).
- **No repeats:** at most one notification per alert, spot and day (an area alert: one a day for the whole area). A
  warning is sent again only if it's extended. A device gets at most one push per hour; several matches are listed together.
- **Safety first:** fishing matches only count daylight windows the person's boat can go out in. A "right now" match
  is skipped while it's a no-go for their boat, and for daytime fish once it's dark or will be within two hours. Offshore
  fishing alerts stop while a tropical storm threatens the coast. The app says plainly that notifications can be an hour
  or more late and are no substitute for a VHF or NOAA weather radio on the water.
- **Public run log:** the repository is public, so anyone can read the Actions logs. The job only prints counts and a
  short reason from the push service, with anything that looks like a token or address removed.
- **Quiet hours:** nothing between 9 PM and 6 AM Louisiana time except hurricane, tropical storm and storm surge
  warnings. Anything held back goes out after 6 AM if it still holds.
- **Cleanup:** a device is removed when someone turns notifications off, when the push service says the address is
  gone, after 10 refused sends in a row, or after 180 days with neither an app visit nor a delivered notification.
- **Limits:** 10 new devices a day from one network address, 3,000 a day from everyone, and 25,000 devices in total
  (`max_devices` in `oc_push_save()`; each row is about 2 KB, so raise it if the database has room). Only the push
  services' own addresses are ever accepted or posted to.
- Tests: `node tests/check_push.js` (encryption checked against RFC 8291's worked example, plus whole runs against a
  made-up push service). The site owner's own ntfy alerts in `alerts.json` keep working separately.

## Visit counts

The site counts how it's used, as anonymous daily totals in Supabase (`oc_stats`): page views, visits, how many
devices come by each day, week and month, where visits come from (Google, Facebook, typed the address...), and in
the app which fish, spots and screens a visit looked at (once per visit each). No cookies, no network addresses,
no accounts, no ids: a device only remembers the last day, week and month it was counted (`count.js`). Browsers
set to Do Not Track or Global Privacy Control aren't counted. The privacy page says all this.

To see the numbers:

1. In Supabase, run everything from `supabase/setup.sql` again (adds `oc_stats`, `oc_admins` and the functions).
2. Make yourself the owner: sign up on the site with a username (or use your existing account), then in the
   **SQL Editor** run, with your username:
   `insert into public.oc_admins (user_id) select user_id from public.oc_profiles where username = 'yourname';`
   (For an email-only account: `insert into public.oc_admins (user_id) select id from auth.users where email = 'you@example.com';`)
3. Sign in on the site and open the account panel: a **Site stats** button appears (or go to `map.html#stats`).
   It shows visitors today, this week and this month, a 30-day chart, the most viewed pages, the spots and fish
   people open, what they do in the app, and where they come from. Tick **Don't count my own visits on this
   device** on each of your devices so your own use doesn't inflate the numbers.

Limits: 600 batches a day from one network address (extra ones are quietly not counted), at most 25 counts in a
batch, and at most 3,000 different names a day. Only accounts in `oc_admins` can read the totals.
Tests: `node tests/check_count.js`.

## Rules, boat launches and search pages

- **Size and bag limits** (`REGS` in `scoring.js`) are copied from LDWF's own saltwater table and 2026 regulations PDF,
  with the date they were checked (`REGS_CHECKED`). One-year closures such as red snapper live in `SEASON_RULES`
  (`SEASONS_CHECKED`). `node tests/check_scoring.js` warns when either is about 10 months old: re-check LDWF then.
  Fish LDWF doesn't list say so in the app instead of showing a guess.
- **Boat launches** come from OpenStreetMap (ramps tagged `leisure=slipway`, © OpenStreetMap contributors, ODbL),
  downloaded weekly into `launches.json`. Each inshore spot gets its nearest public launch within 15 miles. Missing
  or wrong ramps can be fixed by anyone at openstreetmap.org and show up within a week. The page also shows the three `EXTRA_RAMPS`; `tests/check_launches.js` keeps both lists the same.
  Ramps with no name get the water they're beside (`launch_waters`, from `marsh/names.json`).
- **Rigs** (map layer): federal water comes from BOEM's list, weekly, in `rigs.json`. State water has no such list, so those
  come from NOAA's electronic charts in `chartrigs.json`, built by hand about once a year with
  `scripts/chart_platforms.py` (instructions inside) and kept in the repository. Some of them are gone, and the map says so.
- **Artificial reefs** (map layer only): LDWF's reef coordinate lists (`ldwf_reefs.json`, built from LDWF's
  "Material Summary" PDFs by `scripts/ldwf_reefs.py`; instructions inside) come first in `reefs.json`, then NOAA's
  older copy for reefs LDWF doesn't list (Mississippi, Alabama, a few deepwater sites). When LDWF posts new lists,
  download them in a browser (wlf.louisiana.gov blocks scripts), rebuild `ldwf_reefs.json` with the new date, and the
  next update rebuilds `reefs.json`.
- **Marsh map** (the default base map; no effect on scores): `marsh/` holds 6,633 small tiles (46 MB) of water, marsh, swamp,
  land, towns, roads and beach, built by hand about once a year with `scripts/marshmap_build.py` (what it needs is at the
  top of the file). Shorelines, ponds and cuts are NOAA's 1 m water map from 2021 aerial photos; marsh, swamp and land in
  the coastal parishes are NOAA's 10 m land cover from 2015-17 photos; the rest is USGS land cover (NLCD 2021, 30 m).
  Roads are Census: main roads everywhere, and close up the way in to each boat launch. Named bayous hidden by trees are
  drawn from the USGS hydrography lines. Spoil banks (strips of dirt under about 50 m wide beside canals, away from public
  roads, levees, towns and farmland) take the colour of the trees or grass on them. `scripts/marsh_fixes.json` lists ground
  the water map calls water: its mistakes, and land built up to late 2026, found with Sentinel-2 pictures (credit:
  "Contains modified Copernicus Sentinel data 2026"). Otherwise it shows 2021, not today, at whatever the water level was when the photos were
  taken. Detail is about 8 m a pixel at the closest (tile zoom 13). Zooms 12 and 13 exist only where they show something
  the wider tile doesn't. In `index.json`, `have` and `sparse` (all water) list those two zooms in runs: `1018/1695-1698`
  is column 1018, rows 1695 to 1698. `app.js` (`MarshLayer`) colours the tiles for the light, dark and boat themes, so
  there is one set. The names of lakes, bays, bayous, passes and islands (`marsh/names.json`, about 7,000) are built by
  `scripts/marsh_names.py` from the official USGS list, each placed on its own water and starting at a zoom that suits
  its size. Fixes by hand are in `scripts/marsh_names_known.json`; five big dug waterways follow the Army Corps of Engineers' lines.
- **Other backgrounds** (Layers, Map; no effect on scores). Each shows a quick map first, then one sharp picture of just
  the area on screen, asked for as you move (`ViewPic` in `app.js`). *Nautical chart*: NOAA's ready-made tiles, then
  NOAA's live chart drawn with bigger print and every depth (`chartLiveUrl`; its `display_params` settings are not
  documented by NOAA, and values of the wrong kind get a text error instead of a picture). *Street map*: our marsh map,
  then roads and street names from the Census Bureau. *Satellite*: USGS tiles (about 2017-2021), then USGS's newer
  photos from zoom 13. These servers stall at random, so a request with no answer after 3 and 8 seconds is sent again
  (`pullImg`). *Depth shading* is coloured in the page from NOAA's heights.
- **Structure nearby** (spot card and spot pages; no effect on scores): `nearby_structure` in `oc_ingest/places.py`
  gives each saltwater spot its nearest mapped oyster reef, the seed ground it sits in, the nearest artificial reef
  and nearby platforms, from `habitat.json`, `reefs.json` and `rigs.json`. Measured from the spot's pin.
- **Oyster reefs and grass beds** (map layers only; no effect on scores). `habitat.json` is downloaded weekly from
  CPRA's oyster map server: LDWF's oyster reefs and cultch plants, The Nature Conservancy's reefs and LDWF's public
  seed grounds, simplified to about 10-20 m. If the server doesn't answer, the last copy stays. `grass.json` is
  built by hand from the US Fish and Wildlife Service's National Wetlands Inventory by `scripts/nwi_grass.py`
  (instructions inside) and kept in the repository: 1,201 beds coastwide, from photos taken 2009 to 2023.
- **Depth at low tide (pilot)** (map layer and tap-for-depth; no effect on scores): Barataria Bay and Grand Isle only
  (89.80-90.25 W, 29.15-29.55 N). `scripts/depth_build.py` (run by hand, instructions inside) merges NOAA BlueTopo
  (measured channels, passes and Gulf), USGS CoNED (CPRA, Corps and NOAA surveys inshore) and NOAA VDatum (NAVD88 to
  MLLW) into 256 px tiles (zooms 10-14, about 10 m pixels, 8.4 MB). They're kept in their own repository,
  [LA-Fishing-depth](https://github.com/Kenny-Powers-55-g/LA-Fishing-depth), so this one stays small; its Pages site
  is `/LA-Fishing-depth/` on this site's address, so the page can read the pixels. Each pixel holds the depth in
  tenths of a foot below MLLW and the survey it came from (`sources.json`): a measured survey wins, then a newer
  CoNED survey, then a model estimate (striped on the map). The page colours the tiles itself (`drawDepth` in app.js):
  a quick pass, then a sharp one that blends depths between pixels, draws a line at each colour step, adds light from
  the north-west, and joins coarse survey squares by an even slope (`depthSoft`). `depthNumbers` picks the numbers;
  they're drawn on one canvas that keeps clear of names and pins. "Shallow" in the key (kept in `la-fish-shallow`)
  paints water under 1-6 ft orange, and a tap also names deeper surveyed water within a quarter mile. A tap inside the box
  reads the depth, survey and year from them instead of asking NCEI. `scripts/screens.js` and
  `tests/check_depth.js` use a clone beside this one (`../la-fishing-depth`) or `DEPTH=dir`.
- **Search pages**: every hour `scripts/pages.js` writes a page per spot (`spots/<id>.html`) and per fish
  (`fish/<id>.html`), a directory (`spots/index.html`) and `sitemap.xml`, so search engines can find "redfish
  Lake Pontchartrain" and the like. They are built on the server only (not kept in the repository). To get them
  indexed faster, add the site to Google Search Console and submit `sitemap.xml`.

## Data job

- `ingest.py` is the hourly data job's entry point (`python ingest.py once`, `validate`, `health`; the full list is at the
  top of the file). Its code is in `oc_ingest/`, one module per group of sources: `config` (settings, the spots and
  their gauges), `net` (HTTP, retries, failing hosts), `gauges` (CO-OPS and USGS), `weather` (Open-Meteo, the NWS
  forecast grid), `satellite` (fronts, sea temperature, chlorophyll, clarity), `depth`, `marine` (buoys, alerts,
  rivers, water level), `outlook` (the 7-day rows), `collect` (one spot's reading, saving the run), `features`
  (map lines, sargassum), `places` (rigs, reefs, launches), `tropical`, `coastal` (currents, diversions, dead zone,
  radar, marine forecasts) and `run` (history, the run, the check commands). Each module imports only from the ones
  listed before it in `oc_ingest/__init__.py`.
- `import ingest` still gives every name. Setting one on it (`ingest.get_json = fake`, as the tests do) changes it in
  every module that uses it.

## The forecast log

Every evening `.github/workflows/archive.yml` saves that day's readings, 7-day forecast and scores on the `forecast-log`
branch (`scripts/archive.js`, about 225 KB a day, one folder per day). A forecast can't be recreated later, so this is
what lets you check how good the forecasts and scores were, and show it. It starts once the file is on `main`; "Run
workflow" on the Actions page saves today's straight away. Don't delete the branch. Like the rest of this repository it
is public, and it holds only what the site already shows: nothing from anyone's catch log or account.

## Keeping it running

- The update is scheduled six times an hour (:05, :15, ... :55), and each slot only does the work when the live
  data is at least 45 minutes old (a run started by hand always does), so most slots stop after a few seconds and
  the site updates about once an hour. GitHub starts scheduled runs late and drops them when it's busy (two slots
  an hour once left gaps of 5 and 9 hours), hence the extra slots. Once a day it re-enables the scheduled
  workflows, because GitHub switches schedules off after 60 days without a commit.
- **Keeping the data on time (recommended):** a free outside timer can knock as well, with the same 45-minute rule,
  so a day when GitHub drops scheduled runs doesn't leave the site hours behind.
  1. GitHub → Settings → Developer settings → Fine-grained tokens → Generate new token. Repository access: only
     this repository. Permissions: **Contents: Read and write** (needed to send the knock; the timer can't change
     any file with it, but keep it private). Expiry: up to a year (put a reminder in your calendar).
  2. At cron-job.org (free), create a job: URL `https://api.github.com/repos/Kenny-Powers-55-g/LA-Fishing/dispatches`,
     every 20 minutes, method **POST**, headers `Authorization: Bearer <the token>`,
     `Accept: application/vnd.github+json`, `Content-Type: application/json`, body `{"event_type":"tick"}`.
     Use "Test run": GitHub answers 204, and a run named "Update fishing data" (event: repository_dispatch) appears
     under Actions.
- It stops (and leaves the live site as it is) if it can't fetch the live history, trends or alert state,
  if far fewer spots than usual came in, if the forecast is missing for most spots, if readings are out of
  physical range, or if the history would shrink by half.
- Side steps (search pages, trends, community tuning, alerts, phone notifications) never block the update, but a
  failure in any of them turns the run red, so GitHub emails you.
- A data source that fails six calls in a row is skipped for the rest of that run, and after 20 minutes no
  new spots are started, so one slow service can't stop every deploy. Open-Meteo's weather and marine model are
  fetched for up to 20 spots per request (8 requests in all, instead of one per spot): connections from GitHub's runners
  to Open-Meteo sometimes time out, and once that cost every spot its forecast and held back the update. A spot whose weather fetch fails keeps
  its last forecast for up to 6 hours, so its hour-by-hour view doesn't go blank.
- Satellite readings (water color, clarity, sea temperature, current edges, sargassum) older than 10 days are left
  out (`SAT_MAX_AGE_D` in `oc_ingest/satellite.py`), and the run log says when a dataset has stopped updating. (NOAA's main
  water-color dataset stopped on 17 Nov 2026; its last image had been used for 12 days.)
- Each spot's satellite sea temperature, sea height (current edges) and clarity reading is kept between runs in
  `stations_cache.json`. One fetched in the last 3 hours is used without asking NOAA again (`SAT_REFRESH_H`; the
  images change about once a day). After that the run asks each dataset once for its newest image date, and a
  reading made from that same image is used for up to 24 hours (`SAT_SAME_IMAGE_H`), so the spots are asked again
  only when there's a new image. When NOAA's servers don't answer (often from 12 Dec 2026, when they kept
  restarting) the last kept reading stands in, still subject to the 10-day limit. The health check doesn't use them.
- NOAA's old per-spot VIIRS chlorophyll composites (stopped 19 Nov 2026 and restarted 20 Dec 2026; during the gap their requests hung) are
  asked for their newest image date once a day and skipped while it's over 10 days old or they don't answer
  (`CHL_RECHECK_H`, kept as "chlold"). Asking at every spot had cost about a minute of each run and made the run stop
  asking coastwatch.noaa.gov for sea temperature and sea height after six timeouts in a row.
- Requests are kept down: every JSON and text request asks for gzip (a weather.gov forecast grid is 231 kB plain,
  11 kB compressed); weather alerts for all spots come from one weather.gov request over the spots' NWS zones
  (looked up once and kept as "azones"; a warning with its own shape counts only at spots inside it), instead of
  one per spot; and tide highs and lows and the 6-minute predictions behind "water vs tide table" are fetched once a
  UTC day per station and kept as "tidepred", since predictions don't change. Live tide gauge readings are still
  read every hour.
- NOAA's satellite clarity (Kd490) sets stopped updating in Nov-Dec 2026. Offshore spots now fall back to
  Copernicus Marine's gap-free daily 4 km Kd490 (about two days behind, no clouds), read from its public Zarr store
  with a small standard-library Blosc/LZ4 decoder (`oc_ingest/blosc.py`). It isn't used inshore: checked against
  NOAA's VIIRS passes it reads 5-8 times too clear in the bays and marshes, which keep the wind, rain and salinity
  estimate, and about 4 times too clear at three marine spots near the coast (`CMEMS_SKIP`), which keep the
  chlorophyll estimate. Elsewhere offshore it reads about 0.64 of VIIRS, so values are divided by `CMEMS_TO_VIIRS`.
  Two or three chunk downloads (about 250 kB each) cover every offshore spot.
- Water colour (chlorophyll) comes from NOAA's Sentinel-3 OLCI daily sets, then NOAA's VIIRS passes (stopped on
  5 Dec 2026, still tried), then Copernicus Marine's gap-free daily 4 km chlorophyll from the same Zarr store layout
  (`chl_cmems`). Copernicus matches OLCI over blue and blue-green water (0.92-1.00 of OLCI, 95% of cells on the same
  side of the map's 0.3 and 1 lines) but reads several times lower in muddy water, so it draws the map's colour lines
  and serves offshore spots outside `CMEMS_SKIP` only; it also fills an offshore spot that a cloudy week leaves without
  an OLCI value. Each spot's `chl` source names the set used.
- Each spot's list of nearby USGS gauges (salinity and water temperature) is found again every week
  (`SITES_RECHECK_D`), so a gauge that stops reporting drops out. Until Dec 2026 the lists were kept forever, and two
  dead gauges (Mississippi Sound at St. Joseph Island Light, stopped 2024; CRMS0061, stopped July 2026) were still
  asked every run, falling back to the retiring legacy service each time. If the USGS service is down, the old list
  is kept and tried again next run.
- NWS marine forecasts are looked up in the coastal folder, then the offshore one; the "not found" from the first
  folder for an offshore zone (GMZ041, GMZ056) is expected and no longer logged.
- The map's "Satellite photo (mud lines)" layer shows NASA's 30 m Landsat and Sentinel-2 true-colour passes (HLS, via
  GIBS). Each pass covers a strip of the coast and keeps its clouds, so every 6 hours (`PHOTO_REFRESH_H`) the job
  scores the last 16 days' passes on six coast tiles for clear and cloudy share (`oc_ingest/photo.py`, standard-library
  PNG reader) and publishes the passes and a stack of up to 6 that covers the coast with the least cloud in
  ocean.json ("photo"). Older passes count for less, and the cloudiest chosen pass is drawn at the bottom.
- Sea temperature and Water color share one drawer (`satField`, `satPut` in app.js): cells are blended, the colour fades
  out within about a cell of a gap, and the shore comes from our own marsh map. `‹ ›` in their map key steps through the
  days (`#satpass` in the Layers panel); "More contrast" gives all the colours to the temperatures on screen (never under
  3 °F). `mapWords` puts the labels on the map: °F numbers, each break's size, the day each color line was seen and the
  closest weed mark, none covering a pin, a name or another label.
- If NOAA doesn't answer for the temp breaks, color lines or eddies, the last ones (up to 10 days old) are kept with
  their own date (`keep_last_lines` in `oc_ingest/features.py`). Map only: it runs after the scores.
- A gauge that misses a run keeps its last water temperature for up to 6 hours (`WTEMP_HOLD_H`), shown as
  "(last reading)" with its real age, instead of the spot jumping to the air-temperature estimate for an hour.
- Wind readings often come from a gauge in a sheltered harbor. Where one differs from this hour's forecast by 8 mph
  or more, the spot page shows both ("3 mph SSE · forecast 16"); the boat check always uses the forecast.
- Fog: the job adds Open-Meteo's forecast visibility to forecast.json ("fog", miles, only hours under 3 miles).
  Dense fog (a quarter mile or less, `DENSE_FOG_MI` in wind.js) or an NWS Dense Fog Advisory makes the boat check
  "caution" at most, never "no-go" on its own, so best windows skip foggy mornings; the Wind tab says when it lifts.
- Spots that are no-go for the person's boat right now are never put forward as the best spot: they get no top-score
  ring and are greyed with a dashed red edge on the map, the fish picker's "best at" skips them, and on the spot card
  the score dial and rating are greyed ("Excellent fishing, but not for your boat now").
- Opening: the app's own files (`SET` in sw.js) always come from the copy saved on the phone, so it opens at once even on
  a stalled signal. The deploy's build id changes `sw.js` whenever any of them changes; the phone then saves the new files
  as one set, only if every one carries that id, and switches over (the page reloads once if that's within 15 seconds of
  opening and nobody has touched it; otherwise the next open has it). The home page saves the app too.
  `node scripts/swflows.js <data dir>` tests all of this with a real service worker.
- Offline: at install, sw.js also saves latest.json, forecast.json, history.json, scores-daily.json and the map library,
  so a phone that opened the map once has scores, wind and waves, and the map without signal. When the network is slow
  (4 s) or down, sw.js answers data files with its saved copy marked `X-OC-Saved`; the page shows it as "Saved ·
  updating…" rather than fresh, and swaps in the download when sw.js reports that it has arrived.
- Speed: scoring.js reuses one date formatter per set of options (a small shim on toLocaleTimeString /
  toLocaleDateString; identical text) and remembers sunrise and sunset, day or night, the Louisiana date and month,
  the nearest LA Creel basin and each forecast's wind series, which halved the time to draw the map and Today on a slow
  phone. `node scripts/golden.js` shows every score, window and alert unchanged. map.html asks for latest.json in its
  `<head>` (window.OC_EARLY, website only), so the scores download while the map library and scripts load; the
  forecast, history and daily scores use fixed addresses the browser re-checks (`cache:"no-cache"`) instead of a new
  address each time, so an unchanged file is a tiny "not modified" answer. The saved copy of the scores is only
  rewritten when the data is newer.
  Best hours already worked out are remembered (`memo` in scoring.js) until the readings, forecast, boat, tuning or quarter
  hour changes, and the day strip's other days are filled in just after the chosen one, so a tap doesn't rescore the week.
- Satellite clarity sets whose newest image is older than `SAT_MAX_AGE_D` (10 days) are skipped for a day
  (`KD_OLD_RECHECK_H`, kept in the station cache as "kdold"), and such old readings are never used: asking NOAA's
  stopped VIIRS sets at every spot was costing minutes of timeouts a run.
- Before publishing, the check also refuses a forecast.json whose hourly series don't line up.
- The hourly scripts that score spots (`snapshot.js` for the home page card and trends, `pages.js`, `alerts.js`)
  run the page's own scoring code through `scripts/scoring.js`, so they always agree with the app. It runs the scripts
  `map.html` loads, in the page's order (inline blocks and its own files, but not `config.js`, `count.js` or `mapui.js`).
- Before and after moving code around, `node scripts/golden.js <data dir> <out dir> --at 2026-12-14T16:00:00Z` writes
  every spot and fish score, best window, boat check, alert and notification, plus snapshot.js and pages.js output,
  from fixed copies of latest.json, forecast.json and community.json with the clock stopped. `diff -r` the two out
  folders: any difference means the move changed what people see.
- The same for the hourly data job: `python3 scripts/ingest_golden.py <out dir>` runs `ingest.py` offline against
  the canned answers in `tests/fakes.py`, clock stopped, in 11 scenarios (every source up, a second run an hour later,
  satellite, USGS and Open-Meteo outages, a storm...), and keeps every file it writes plus which sources it asked.
  `diff -r` two runs. The Python tests can't reach the internet (`tests/conftest.py`), and `python3 -m pyflakes
  ingest.py oc_ingest` must stay clean (it covers the code the scenarios and tests never run).
- Worth doing once: create a free check at healthchecks.io (period 1 hour, grace 2 hours) and save its ping
  URL as the `HEALTHCHECK_URL` repository secret; every successful update pings it, and it emails you if the
  pings stop. Also set the `USGS_API_KEY` repository secret (free at api.waterdata.usgs.gov/signup). Without a working
  key the job falls back to the old USGS service, which is slow (often 20 seconds a request, many timing out) and
  retires in February 2027. Spaces or line breaks pasted around the key are trimmed.

## iPhone app (in progress)

The page can also run inside an iPhone app built with Capacitor. Inside the app it loads the
hourly data files from the live site, set by `dataUrl` in `config.js`; the website ignores that
setting and keeps loading its own copy. If the site ever moves, change `dataUrl` and add the new
address to `connect-src` in the security policy at the top of `map.html`
(`node tests/check_page.js` checks the two match).

## Security

What the site does to keep visitors and their data safe:

- **Content Security Policy** (a `<meta>` tag at the top of `map.html`): the page may only run its own
  scripts plus two pinned libraries (named by their exact file, not their whole site) and Cloudflare's
  Turnstile folder for the bot check, and only talk to NOAA, NASA, USGS, Open-Meteo and your own
  Supabase project (not any other `*.supabase.co`). If you change `supabaseUrl` in `config.js`, change its two
  addresses in `connect-src` too; `node tests/check_page.js` checks they match. If someone ever slipped code into a spot name or a friend's shared data, the browser
  would refuse to run it. The deploy refreshes the policy's script fingerprints automatically
  (`scripts/csp.js`); `node tests/check_page.js` warns if the repository copy is stale.
- **Pinned, fingerprinted libraries**: Leaflet and the Supabase library load at exact versions with
  `integrity` hashes, so a compromised CDN can't swap in different code.
- **Everything people type is escaped** before it's shown, and saved spots are cleaned when read
  (spots can arrive from another device, a backup file or a friend).
- **Database rules** (`supabase/setup.sql`): row level security on every table; friends only ever get
  the two lists a person chose to share, never notes; saved data is capped at about 1 MB per person;
  at most 20 unanswered friend requests at a time. Anonymous community reports can only be added through one
  checked function (daily limits, strict values) and only read back as totals of 5 or more.

Recommended Supabase settings (Authentication section of the dashboard):

- **Passwords**: set the minimum length to 8 and require letters and digits.
- **Leaked password protection** (if your plan has it): blocks passwords known from data breaches.
- **Rate limits**: leave the defaults on; they slow down password guessing and sign-up floods.
- Keep the **secret / service_role key** out of this repository. Only the publishable key belongs in `config.js`.
