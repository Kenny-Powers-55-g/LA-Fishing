# Scoring experiments, December 2026

Written before any result below was run (protocol first, results appended under it, in order).

## Why a new protocol

The v2 proposal (x4 month and basin weights; 60-88 F temperature curve for flounder and sand trout; no river
factor for sheepshead) was chosen by judgment with its 2020-2025 scores in view, so its held-out numbers are not
blind. No 2026 LA Creel data exists yet. Every year 2014-2025 has now been looked at, so no single split is clean.
What can still be tested honestly is a *procedure*: an automatic rule that picks settings from past years only.

## Data and scorer

- Conditions: `history/cond.json` (15 coastal spots, 2014-2025; see scripts/fullscore_build.py).
- Benchmark: LA Creel harvest per angler trip by basin and month; basin-months with at least 500 trips.
- Scorer: v1 (main branch map.html), dumped per factor per spot-day (`dump.js`) and re-scored in Python
  (`fsfast.py`). Check: the re-scorer reproduces scoreC's daily totals exactly (0 differences in 336,000
  scored spot-days) and the saved held-out table (final_check.json) to 3 decimals.
- Flounder: the October 15 - November 30 closure is applied only from 2022 in every run below (it began in
  2022; earlier runs applied it to all years). This is a fix, not a choice, so it applies to every procedure.

## Measures (per fish, on held-out basin-months)

- **Forward-chaining rho (FC):** for each test year y = 2017..2025, the procedure sees only years before y
  (month and basin curves refit on those years; any setting chosen on those years), then scores year y.
  The held-out basin-months of all nine test years are pooled; FC = Spearman rho of score with harvest per trip.
- **Weather rho (W):** the same held-out basin-months, with basin x calendar-month and basin x year means
  removed from both score and log harvest per trip (two-way), then Spearman rho. This is the part of the
  score's skill that season, place and year-level shifts (such as regulation changes) cannot explain.

## Procedures

- P0 v1: v1 weights and curves; month and basin curves refit on past years.
- P1 v2 proposal, fixed (contaminated for 2020-2025; shown for comparison).
- P2 month and basin weight multiplier chosen on past years from {1, 1.5, 2, 3, 4, 6, 8, 12}.
- P3 P2 plus the temperature curve chosen on past years (the fullscore_tune.py grid), then the multiplier.
- P4 P3 plus greedy factor weights {0, .5, 1} (fullscore_tune.py's step 3).
- Inner objective for every choice: pooled rho on the training years; a change must gain at least .01.

## Adoption rules (fixed now)

1. A procedure's settings, chosen on all of 2014-2025, replace the v2 proposal for a fish only if its FC
   beats P1's FC by at least .02 and its W is not lower than P1's by more than .02.
2. A new feature (year-class salinity, freshet rule, wind out of the score, others) is adopted for a fish if,
   added to that fish's adopted settings, FC rises by at least .02 or W by at least .03, and neither falls by
   more than .02. Any parameter a feature has is fitted inside each fold.
3. Pre-registered single test of the Coffill-Rivera idea in Louisiana: Spearman rho between a basin's
   June-October mean salinity anomaly in year y-1 and its trout harvest per trip in year y (log, with basin
   and statewide-year means removed), 5 basins x 2015-2025. Expected sign positive; one-sided p < .05 counts
   as support. Lag 0 and lag 2 are exploratory.
4. Nothing is deployed, committed or pushed from this work without Reece's go-ahead.

## Results

(appended below as each step runs)

### 1. Forward-chaining comparison of procedures (2017-2025 held out, one year at a time)

FC = held-out pooled rho; W = weather rho (basin x month and basin x year removed). n = held-out basin-months.

| Fish | n | P0 v1 FC / W | P1 v2 proposal | P2 multiplier | P3 temp + multiplier | P4 + greedy weights |
|---|---|---|---|---|---|---|
| trout | 509 | .310 / .043 | .426 / .026 | **.474 / .007** | .474 / .007 | .469 / -.009 |
| redfish | 539 | -.062 / -.042 | .022 / -.049 | **.092 / -.054** | .112 / -.113 | .136 / -.123 |
| flounder | 513 | .156 / -.032 | **.340 / .023** | .186 / -.060 | .303 / -.017 | .302 / -.034 |
| black drum | 527 | .305 / .027 | .305 / .027 | **.327 / .011** | .325 / .009 | .318 / .009 |
| sheepshead | 527 | .255 / .013 | **.353 / -.003** | .296 / -.054 | .296 / -.054 | .327 / -.060 |
| sand trout | 509 | .198 / -.045 | **.640 / .115** | .534 / -.044 | .653 / .098 | .653 / .098 |

Rule 1 outcome (bold): the automatic multiplier (P2; on all years it picks x12) replaces the proposal for trout,
redfish and black drum. Flounder, sheepshead and sand trout keep the v2 proposal (nothing beat it by .02; sand
trout's P3 gains only .013). P3 and P4 fail for redfish on W (-.064 and -.074 against P1).

Notes:
- With the closure applied only from 2022, flounder's v1 FC is .156 and the proposal's is .340.
- Weather rho stays near zero for every fish and procedure (-.12 to +.12): at the basin-month scale the score's
  skill is season and place. Larger month and basin weights trade a little W for FC.
- Cost of x12: daily scores flatten. Mean within-month SD of daily scores at one spot, v1 / x4 / x12:
  trout 8.4 / 6.6 / 4.6; redfish 5.8 / 4.7 / 3.5; black drum 6.2 / 4.7 / 3.4. Day ranks within a month at one
  spot barely change, but the spread shown to anglers halves. A monthly benchmark cannot see daily skill, so it
  will always favour the season; how much daily spread to show is a design decision for Reece.

### 2. Feature tests: exact forms fixed before running

Base for each fish = its adopted procedure from step 1 (P2 for trout, redfish, black drum; P1 for the others),
run inside every fold.

- F1 wind out of the bite score: wind weight 0 (it would become a separate fishability flag).
- F2 freshet rule (trout only): extra factor, weight 2, subscore min(1, max(.02, (salinity - 2) / 3)), i.e.
  full below nothing above 5 ppt, falling to the floor at 2 ppt (below 2 ppt trout are already gated).
- F3 temperature anomaly (all six): temperature, cold-days and 24-hour-change weights set to 0 (temperature
  still applies its limit multiplier); extra factor with the old temperature weight, subscore
  trap(anomaly, [-15, -5, 99, 100]) in F, where anomaly = water temperature minus that spot's normal for the
  day of year (31-day window, training years only). Cold-for-the-date is penalised, warm-for-the-date is not.
- F4 trout year-class (only if the pre-registered test 3 is supported): per basin-year multiplier on the
  trout score, fitted inside each fold.

### 3. Pre-registered test 3: trout year-class from summer salinity (Coffill-Rivera et al. 2026 idea)

Basin June-October mean salinity anomaly in year y-1 against trout harvest per trip in year y (log; basin and
statewide-year means removed), 5 basins x 2015-2025, n = 55.

- As registered (basin mean of gauge means, then anomaly): rho +.046, one-sided p .37. Not supported.
- Corrected for gauges joining and leaving (each gauge's own anomaly, averaged per basin): rho +.078, p .29.
  Lag 0: +.006; lag 2: +.080 (exploratory). In the freshest third of basin-years, 61% were followed by
  below-median trout harvest (50% expected by chance; the Alabama study found at least 83% for recruitment).
- Outcome: no year-class adjustment (F4 not run). Limits: harvest per trip is not recruitment; Louisiana
  changed trout limits in 2023 (absorbed by the year means, along with any statewide salinity signal); n is small.

### 4. Feature tests F1-F3 (forward-chained, on each fish's adopted settings)

| Fish | Base FC / W | F1 wind out | F2 freshet (trout) | F3 temperature anomaly |
|---|---|---|---|---|
| trout | .474 / .007 | +.015 / -.017 | +.008 / +.0298 | +.001 / -.003 |
| redfish | .092 / -.054 | +.004 / +.001 | | +.001 / +.001 |
| flounder | .340 / .023 | -.007 / +.017 | | -.004 / +.012 |
| black drum | .327 / .011 | +.002 / -.007 | | -.007 / -.009 |
| sheepshead | .353 / -.003 | +.019 / -.008 | | -.001 / -.001 |
| sand trout | .640 / .115 | +.008 / -.011 | | +.002 / +.007 |

Changes shown as FC / W differences from the base.

- None passes rule 2. F2's W gain is .0298, just under .03.
- F1 (wind as a separate flag) costs nothing measurable at this scale for any fish, so it can be decided as design.
- F3 (one anomaly term in place of temperature, cold days and 24-hour change) is neutral: a simpler model at no
  measured cost, but no gain.
- Exploratory, after seeing F2 (not for adoption): the freshet effect grows with its weight. W is +.019, +.021
  and +.024 at weight 1 (full above 4, 5 and 7 ppt), +.033 to +.040 at weight 2, and +.056 to +.064 at weight 4,
  with FC up .004-.010 throughout. That looks like a real effect. Candidate for a blind test on 2026 data:
  weight 4, full above 5 ppt.

### 5. Pre-registered before running: F5 basin-specific month curves

v1 multiplies one statewide month curve by one basin level. F5 gives each basin its own month curve, shrunk
toward the statewide one: curve_b = (1 - lambda) x statewide + lambda x basin's own (each fitted the
fit_month way on the training years), lambda chosen on training years from {0, .25, .5, .75, 1} (a lambda above
0 must gain at least .01 in training pooled rho). For fish on P2, the multiplier is re-chosen for each lambda.
Judged by rule 2 against each fish's adopted settings.

### 6. F5 results: basin-specific month curves

| Fish | Base FC / W | F5 FC / W | Change | Folds choosing basin curves | Rule 2 |
|---|---|---|---|---|---|
| trout | .474 / .007 | .548 / -.002 | +.074 / -.009 | 9 of 9 | **adopted** |
| redfish | .092 / -.054 | .292 / -.099 | +.200 / -.045 | 9 of 9 | fails on W |
| flounder | .340 / .023 | .340 / .023 | 0 / 0 | 0 of 9 | no change |
| black drum | .327 / .011 | .322 / -.026 | -.005 / -.037 | 9 of 9 | fails |
| sheepshead | .353 / -.003 | .341 / -.026 | -.012 / -.023 | 1 of 9 | fails |
| sand trout | .640 / .115 | .687 / .002 | +.047 / -.113 | 9 of 9 | fails on W |

On all years, F5's choice is lambda = 1 (each basin's own curve) wherever it is chosen.

Diagnostic run after the result (it does not change the decisions above): with one fixed set of curves for all
years, F5 leaves W unchanged for every fish (trout .065 / .066, redfish -.019 / -.017, black drum .043 / .044,
sand trout .076 / .076). In-sample pooled rho rises: trout .514 to .593, redfish .178 to .396, black drum .337
to .357, sand trout .683 to .734. So forward-chained W also measures month curves being refit between test
years, which is noisier for single-basin curves. Redfish and sand trout fail rule 2 as written; the diagnostic
suggests the failing measure is the artifact. Recommendation for Reece: adopt basin curves for redfish and sand
trout too. Not applied without his decision.

**Amendment A1 (made before any feature after F5 is run):** for a feature that changes only the fitted month
or basin curves, rule 2's W condition uses W with all-year curves (no refits between test years), comparing
base and feature. FC remains forward-chained. F5's decisions above stand as made.

### 7. Pre-registered before running: F6 lower month-curve floor

v1's month curves have a floor of .25 for most fish (.03 otherwise), which caps how low the off-season can
score. F6 chooses the floor on training years from {.05, .15, .25} (a change must gain .01 in training pooled
rho), on top of each fish's adopted settings (including trout's basin curves). Judged by rule 2 with A1.

### 8. F6 results: lower month-curve floor

Never chosen: in every fold and on all years each fish keeps its default floor (.25, or .03 for sand trout),
so FC and W are unchanged. Not adopted.

### 9. Adopted settings put into map.html (working tree of scoring-tune; not committed or deployed)

- LAC_W: trout, redfish and black drum x12; sheepshead and sand trout x4 (unchanged from the proposal).
- Trout uses its basin's own month curve (LA_CREEL_MON_B; factor key `monb`, built in addCtx from month and
  basin; the statewide curve stays for spots without a basin). Curves fitted on 2014-2025.
- Flounder and sand trout 60-88 F temperature curves, and no sheepshead river factor, as before.
- New, because of a failing check: tests/check_scoring.js requires an open Bonnet Carré to cut a May
  Pontchartrain trout score by 20+ points and name the spillway. At x12 the season outweighed it. For trout only,
  an open spillway is now a limit like lethal water (`SP.trout.limits`, used by scoreC's limit and reason).
  Forward-chained cost: trout FC -.005, W +.010 (redfish -.009 / -.001 and black drum -.005 / -.015, so not
  applied to them). It touches 397 of 6,563 Pontchartrain trout spot-days with a spillway reading.
- Checks: the re-scorer reproduces the new page's daily totals exactly; in-sample pooled rho of the new page vs v1:
  trout .593 vs .337, redfish .174 vs -.017, black drum .335 vs .298, sheepshead .400 vs .308, sand trout .680 vs
  .178, flounder .349 vs .189 (flounder's live month curve is fitted on 2022-2025 only, as before). csp.js run;
  all tests/check_*.js pass; tests/test_ingest.py 86 passed. scripts/fullscore_exp.js now sets c.monb like addCtx.

### 10. Robustness by test year (held-out pooled rho, v1 vs adopted, one year at a time, ~55 basin-months each)

| Fish | Years adopted beats v1 | Lowest / highest year, adopted |
|---|---|---|
| trout | 9 of 9 | .43 (2020) / .76 (2024) |
| redfish | 9 of 9 | -.04 (2019) / .26 (2017) |
| flounder | 8 of 9 | .04 (2024) / .59 (2018) |
| black drum | 5 of 9 | .16 (2025) / .46 (2023) |
| sheepshead | 9 of 9 | .28 (2019) / .50 (2017) |
| sand trout | 9 of 9 | .52 (2021) / .80 (2018) |

Black drum's x12 passed rule 1 by .002 and helps in only 5 of 9 years: the weakest adopted change.

### 11. Ready if Reece agrees: basin month curves for redfish and sand trout (failed rule 2 on W; see step 6)

Fitted on 2014-2025 in the page's format, for LA_CREEL_MON_B:

    redfish:{C:[1,.93,.64,.54,.68,.55,.46,.73,.87,.81,.71,.8],V:[.39,.61,.45,.71,.78,1,.96,.97,.76,.59,.57,.59],T:[.56,.57,.58,.6,.64,.71,.59,.63,1,.91,.73,.68],B:[.81,.85,.91,.9,.91,.75,.58,.69,.91,1,.92,.81],P:[.68,.58,.76,.98,1,.97,.87,.9,.94,.92,.78,.65]}
    whitetrout:{C:[.11,.08,.04,.04,.1,.2,.27,.35,.71,1,.76,.33],V:[.04,.03,.03,.04,.07,.17,.29,.49,.93,1,.51,.14],T:[.04,.03,.03,.04,.13,.32,.4,.44,.92,1,.42,.13],B:[.18,.07,.05,.11,.33,.32,.47,.6,.98,1,.69,.38],P:[.11,.06,.05,.08,.23,.39,.57,.71,.92,1,.63,.37]}

Forward-chained FC with them: redfish .092 to .292, sand trout .640 to .687.

### 12. Exploratory: which raw conditions carry signal (not used for any decision above)

Basin-month means of each raw condition against log harvest per trip, both with basin x month and basin x year
means removed, 2014-2025, n = 719 basin-months, 42 tests, Benjamini-Hochberg q (full table in
experiments-2026-12/condition_map.txt). q < .1:

| Fish | Condition | rho | q |
|---|---|---|---|
| sand trout | salinity | +.161 | .001 |
| sand trout | water temperature | +.153 | .001 |
| sheepshead | cold days (below 44 F, last 14) | -.151 | .001 |
| trout | water temperature | +.130 | .005 |
| redfish | water temperature | -.108 | .030 |

Warmer-than-usual months go with more trout and sand trout harvest and less redfish harvest. F3 likely missed
this because its curve only penalised days 5 F or more below normal, and monthly departures are mostly smaller.

### Registered now for a blind test on 2026 LA Creel data (chosen after seeing 2014-2025, so not tested here)

Each on the adopted settings, judged by rule 2 with 2026 basin-months as the test set:

1. Freshet rule for trout at weight 4, full above 5 ppt.
2. Linear temperature-anomaly term, weight 1.5: subscore clip(.75 + .05 x anomaly in F, .02, 1) for trout and sand
   trout, and clip(.75 - .05 x anomaly, .02, 1) for redfish.
3. Sand trout salinity weight doubled.
4. Sheepshead cold-days weight doubled.
5. Basin month curves for redfish and sand trout (step 11 values), if Reece has not adopted them already.

## Where things stand (end of this run)

- Code: la-fishing working tree on branch scoring-tune (map.html, scripts/fullscore_exp.js, this file and
  experiments-2026-12/). Nothing committed, pushed or deployed. When committed, run the checks again and bump
  sw.js before any deploy (CLAUDE.md).
- Adopted: see steps 1, 6 and 9. Waiting on Reece: step 11 curves, the daily-spread question, black drum's x12.
- No new literature sources were used in this run, so research/SOURCES.md needs no new entries from it.

## Offshore (added December 6, before running)

LA Creel's "Offshore" area gives monthly harvest and angler trips for 2014-2025, with no basins. The workspace
cannot download offshore condition history (sea temperature, waves, sea height, chlorophyll; Open-Meteo, ERDDAP
and USGS were all unreachable), so the offshore score cannot be rebuilt day by day. Three tests use what is on
disk. Measure: Spearman rho on log harvest per trip by month.

- O1 river (a holdout test): the page's Mississippi flow factors were fitted on LA Creel 2019-2025 (yellowfin lower
  at high flow, mahi higher). Baton Rouge stage (USGS 07374000, daily) for 2014-2018 never entered that fit.
  Test: monthly mean stage anomaly (month-of-year means removed) against log harvest per trip with month-of-year
  and year means removed, 2014-2018, n = 60 months. The factor holds if the sign matches with one-sided p < .05.
  2019-2025 is shown for reference; other offshore fish are exploratory.
- O2 month curves: each year 2017-2025, a month curve fitted (fit_month's way) on LA Creel offshore data from the
  years before it, against the researched SEASON curve the page used before. Measure: pooled rho of curve value
  against that year's log harvest per trip, all held-out months (n = 108 per fish). Fish already on LA Creel
  curves keep them unless the researched curve wins by .05; king mackerel (still on its researched curve) moves
  to an LA Creel curve if that wins by .05.
- O3 sea state (exploratory): monthly share of days with daily mean wind at or below 15 mph at the four outer
  coastal spots (Cameron, Timbalier, Barataria Bay mouth, Lake Borgne; ERA5 via the backfill), against two-way
  residual log harvest per trip; Benjamini-Hochberg q.

### Offshore results (output in experiments-2026-12/offshore.txt)

O1 river, holdout 2014-2018 (n = 59 months):
- mahi: rho +.264, one-sided p .022. The river factor **holds** in years it never saw (2019-2025: +.175).
- yellowfin: rho -.076, one-sided p .28. **Not confirmed** (2019-2025 with this test: -.039). An exploratory
  re-run in the original fit's style (month means and a linear trend removed) gives -.084 for 2014-2018 and
  -.144 (p .19) for 2019-2025: the sign holds, but it is weak. No action was registered for this case; the
  yellowfin river weight (2) is left for Reece to decide.
- Exploratory, other fish 2014-2018: wahoo +.31 (p .015) and tripletail -.26 (p .043); neither repeats in 2019-2025.

O2 month curves, held out a year at a time (2017-2025, n = 108 months each), LA Creel curve vs researched curve:

| Fish | LA Creel | Researched | Outcome |
|---|---|---|---|
| yellowfin | .243 | -.104 | keep LA Creel |
| cobia | .572 | .199 | keep LA Creel |
| swordfish | .364 | .137 | keep LA Creel |
| tripletail | .547 | .392 | keep LA Creel |
| wahoo | .495 | .357 | keep LA Creel |
| blackfin | .164 | .186 | keep LA Creel (gap under .05) |
| mahi | .602 | .655 | **back to the researched curve** |
| gray snapper | .689 | .768 | **back to the researched curve** (78% of its harvest is offshore) |
| king mackerel | -.134 | .077 | keep the researched curve |

Applied in map.html (mahi and mangrove removed from LA_CREEL_MON) and in scripts/lacreel_months.py (so a rebuild
does not add them back). csp.js run; all checks pass.

O3 sea state: no fish shows a link between calm months and harvest per trip once month and year means are
removed (all q >= .38). Harvest per trip is counted only on trips that went out, so this says nothing about
whether rough weather stops trips.

What could not be tested offshore: sea temperature, temperature breaks, sea height and eddy edges, chlorophyll,
weedlines, waves and currents. They need daily satellite or model history for 2014-2025 at the offshore spots,
which this workspace cannot download. With it, the same forward-chaining test would apply, at one offshore area
with months as the unit.

### Offshore full-score test: protocol (written before any offshore condition history was downloaded or seen)

Data: scripts/offshore_backfill.py, run by Reece (this workspace cannot reach the servers), gives daily readings at
the 23 offshore spots for 2014-2025. offshore_cond.py turns them into the page's condition keys the way ingest.py
does: temp (satellite sea temperature, else the model's), dtemp (the model's 24 h change, else the satellite's),
sbreak, ssh_edge, ssh_anom (spot anomaly minus the Gulf mean), chl, vis (from chlorophyll, Morel 2007 and
Poole-Atkins, as ingest.py), wave, cur, wind, front (24 h air change), mflow (Baton Rouge flow over
MISS_FLOW_NORMAL_KCFS), bdepth where the spot lists depth_ft. Left out (no daily history): light, moon, pressure
trend, weedlines, cloud, alerts, depth model.

Score: the scoring-tune page (tonight's version), dumped per factor per spot-day as for inshore. Benchmark: LA Creel
offshore harvest per angler trip by month. A month's score = mean of all scored spot-days (at least 60).
Fish: yellowfin, mahi, blackfin, wahoo, cobia, king mackerel, tripletail, gray snapper, vermilion snapper
(seasons not set by regulation). Red snapper, amberjack and triggerfish are left out: their harvest follows
season openings.

Measures, as inshore with months as the unit: FC = forward-chained pooled rho over held-out months 2017-2025
(n = 108); W = rho with month-of-year and year means removed from both score and log harvest per trip.

Procedures: Q0 the page as it stands (LA Creel month curves refit on past years for fish that use them);
Q2 Q0 with the season weight multiplied by a value chosen on past years from {.25, .5, 1, 2, 4, 8};
Q4 Q2 plus greedy factor weights {0, .5, 1} over the factors present, chosen on past years.
Rule 1 applies against Q0 (FC +.02 or more and W not down by more than .02). Exploratory, after: each factor's own
W (its subscore's monthly mean against harvest, two-way), with Benjamini-Hochberg q.

## Decisions (December 7, 2026)

Reece decided the items left open above:
- Step 11 adopted: redfish and sand trout use the basin month curves (LA_CREEL_MON_B). Item 5 of the 2026 blind-test
  list is therefore no longer pending.
- Yellowfin river-flow weight lowered from 2 to 1 (O1 did not confirm it on 2014-2018).
- Black drum keeps x12.
- Daily spread: wind and waves are taken out of every fish score and shown together as one 0-100 "wind & waves"
  score (each fish's own wind and wave curves and weights, combined as a weighted geometric mean)
  per F1 for wind (no measurable cost; waves were not tested). Boat wind and wave limits are unchanged.

## Offshore full-score test: results (December 7)

Data: offshore_history.json.gz from Reece's run of scripts/offshore_backfill.py (0 missing pieces). Sea temperature
and breaks every year from one product (MUR); wind, air and Baton Rouge flow every day; sea height from 2017 (the
NOAA blended dataset starts then); waves, currents and model sea temperature from mid-2021 (Open-Meteo marine);
chlorophyll on 3-22% of spot-days (clouds). dump.js reproduces the page's scoreC on all 98,921 scored spot-days.

Page tested: main at a6b02ca, i.e. after the December 7 decisions (wind and waves out of the fish score). A first run
on the December 6 page, before those decisions, is superseded; taking wind and waves out had by itself already
raised yellowfin's held-out match from .09 to .21.

Because readings join part-way through, the test was also run with currents left out of every year
(offfast_consistent.py; waves are no longer in the fish score). Decided before that run: a change is kept only if it
passes rule 1 in both runs.

| Fish | Page FC / W | Registered: best passing | Same readings: best passing | Outcome |
|---|---|---|---|---|
| wahoo | .380 / -.008 | season x4: .471 / .059 | season x4: .482 / .066 | **adopted x4** |
| king mackerel | .054 / -.207 | season x4: .076 / -.070 | season x4: .076 / -.070 | **adopted x4** (still weak overall) |
| yellowfin | .213 / -.044 | season x8: .234 / .155 | season x8: .225 / .154 | not adopted (below) |
| vermilion | .245 / -.384 | season x8: .370 / -.026 | season x0.5: .405 / .169 | not adopted: the runs disagree |
| gray snapper | .737 / -.237 | x8, currents out: .782 / .385 | none (+.015) | not adopted |
| mahi | .644 / .135 | none (+.008) | none | no change |
| cobia | .562 / -.153 | none (+.005) | none | no change |
| tripletail | .560 / .018 | none | none | no change |
| blackfin | .201 / -.092 | none (worse) | none | no change |

Yellowfin: x8 passes both runs, but tests/check_scoring.js requires a current edge to add 4+ points on the day and
at x8 it adds 3 (x6: 3, x5: 4). A season weight cannot change which offshore spot ranks first on a day (all share
the month), but it shrinks the gaps, and monthly catch cannot judge where to go, so the check stands. At x5, fixed:
registered FC .232 (+.019, short of .02), same readings .222; so no change.

Vermilion: its page FC is .245 with currents in and .367 with them out. Its current factor (weight 1.2) may be
hurting; candidate for the 2026 blind test.

Exploratory, each factor's own W (46 tests, Benjamini-Hochberg): mahi river flow rho +.30, q .011 (agrees with the
2014-2018 holdout, O1); gray snapper sea temperature rho -.24, q .078 (warmer months, less harvest per trip).

Applied (map.html): `OFF_SEASON_X={wahoo:4,kingmack:4}` on the `mon` factor. csp.js run; all checks pass; the dumped
page matches the intended settings exactly for wahoo and king mackerel; other offshore fish and inshore fish are
unchanged. Outputs: experiments-2026-12/offshore_registered.txt and offshore_same_readings.txt.

Added to the 2026 blind-test list: vermilion without its current factor; gray snapper sea temperature as a factor.

## Confidence intervals on the gains (December 7; written before running)

The forward-chained gains are single numbers from nine test years. To show how much they could move, the nine
test years 2017-2025 are drawn with replacement 4,000 times (a year drawn twice counts twice; a whole year is the
unit because its months share weather, river and fishing pressure), and FC and W are recomputed on each draw for
both sides of a comparison on the same held-out scores. Reported: the 95% percentile interval of the gain and the
share of draws in which the gain is above 0. Comparisons: the live inshore settings against v1 (each fish, and the
mean of the six), and offshore wahoo and king mackerel, season weight chosen year by year, against the page
(registered and same-readings runs). The same draws are used for the fronts test below. bootstrap.py.

## Fronts and pressure, inshore (December 7; written before running)

Front phase (all six inshore fish, weight .6-1.2), the 24-hour air-temperature change `front` (trout .75, redfish
.6), the pressure trend `pres` (trout and redfish .25) and the flounder fall run `frun` (1.5, Sept-Dec) are live
but were left out of every test so far: the history had no fronts. The daily weather history (history/weather.csv,
ERA5 via Open-Meteo, 15 spots) has daily mean, minimum and maximum air temperature, wind, maximum wind and pressure,
but no wind direction, so fronts are rebuilt approximately:

- A front on day d at a spot: daily mean air temperature on d-1 minus d+1 at least 6 F, and pressure on d+1 minus
  d-1 at least 2 hPa (ingest.py's find_fronts thresholds, applied to daily means); time 15:00 UTC on day d; at most
  one front per 2 days; drop_f = that temperature drop; nwind = the next day's maximum wind (mph; direction unknown).
- `fphase` = the page's own frontInfo over that list (so fronts are "known" 1-2 days ahead, as a forecast would
  know them); `frun` = the page's frunInfo; shrimp then follows the page as well.
- `front` = daily mean air temperature on d minus d-1. `pres` = Falling / Rising when daily pressure changed by
  3 hPa or more from the day before, else Steady (the live page uses a 3-hour change of 1 hPa; no hourly history).

Test: the live inshore settings (forward-chained as in the live-model table) with these readings present against
absent, all six fish. Rule 2: the front readings earn their place if FC rises .02 or W .03; if FC falls .02 or more,
or W .03 or more, lowering their weights is proposed (not applied). Exploratory: flounder's fall run alone, and
monthly front counts against harvest (two-way).

### Results: confidence intervals (December 7)

4,000 draws of the nine test years (bootstrap.txt). Gain = live minus v1 (offshore: season weight chosen year by year
minus the page), with the 95% interval and the share of draws above 0.

| Fish | FC gain | above 0 | W gain | above 0 |
|---|---|---|---|---|
| Trout | +.242 [+.174, +.306] | 100% | -.048 [-.134, +.020] | 7% |
| Redfish | +.358 [+.292, +.441] | 100% | -.056 [-.166, +.040] | 12% |
| Flounder | +.177 [+.115, +.234] | 100% | +.071 [-.003, +.152] | 97% |
| Black drum | +.024 [-.011, +.067] | 90% | -.022 [-.063, +.023] | 18% |
| Sheepshead | +.116 [+.091, +.144] | 100% | -.024 [-.084, +.032] | 23% |
| Sand trout | +.495 [+.387, +.598] | 100% | +.027 [-.091, +.132] | 74% |
| Mean of the six | +.235 [+.203, +.274] | 100% | -.009 [-.052, +.028] | 35% |
| Wahoo (registered) | +.083 [+.032, +.119] | 100% | +.075 [+.020, +.170] | 99% |
| Wahoo (same readings) | +.067 [+.020, +.105] | 100% | +.077 [+.008, +.159] | 98% |
| King mackerel (both runs) | +.022 [-.012, +.062] | 92% | +.137 [-.020, +.356] | 95% |

Reading: the FC gains (getting the right months and basins) hold up in every draw for five of six inshore fish; black
drum's is small and not clear of 0. The weather gains (W) are not established for any inshore fish: flounder comes
closest, and trout and redfish lean slightly negative. Wahoo's x4 season weight is clear of 0 on both measures and in
both runs; king mackerel's is not (it has no wave or current factor, so its two runs are the same). Nine years is few
blocks for a bootstrap, so these intervals are, if anything, a little narrow, and they cover year-to-year luck only,
not the choices made after seeing results (the redfish and sand trout basin curves, wind out of the fish score).

### Results: fronts and pressure, inshore (December 7)

The rebuilt history has 4,277 fronts at the 15 spots, about 24 a year per spot, almost all October-April
(fronts_build.py output). The forward-chained comparison used dumps of the v1 page (la-main) with and without
them, with the live settings applied on top as in the live-model table; 0 totals differ from the page's own scorer.

| Fish (front readings it uses) | FC present - absent | W present - absent | Rule 2 |
|---|---|---|---|
| Trout (fphase, front, pres) | -.000 [-.002, +.001] | +.002 [-.003, +.008] | no clear change |
| Redfish (fphase, front, pres) | -.000 [-.004, +.004] | +.003 [-.002, +.008] | no clear change |
| Flounder (fphase, frun) | -.002 [-.004, +.002] | +.005 [-.002, +.013] | no clear change |
| Black drum (fphase) | +.002 [-.005, +.009] | +.001 [-.013, +.014] | no clear change |
| Sheepshead (fphase) | +.000 [-.002, +.002] | -.002 [-.007, +.004] | no clear change |
| Sand trout (fphase) | -.001 [-.002, +.001] | -.021 [-.065, +.005] | no clear change |

No front reading earns or loses its place: nothing is proposed. Taking one part out at a time (fronts_report.txt)
moves FC and W by .004 or less. Flounder's fall run alone: FC -.001, W -.002 when it is taken out.

Why the test cannot see them (fronts_daily_effect.txt, `fronts_daily.py` on dumps of the live page, origin/main
v85, with and without fronts): on the live page fronts move the daily score by 1-4 points (front day -1.0 to -3.3,
the day after a strong front -1.6 to -4.3, the day before +0.3 to +1.4; redfish -2.8, -3.8 and +0.4; trout -1.8,
-2.7 and +0.8), but they come and go within a month, so the monthly mean moves by a median of 0.3-0.9 points.
(The first version of this paragraph quoted the v1 page, where the season counts less and the same fronts move
scores 2-9 points; both are in the output file.) Monthly harvest can only test what lasts a month.
Exploratory, fronts per month against harvest per trip (two-way): rho -.06 to +.03 all months, -.05 to +.08 October-March,
none below p .09. The front readings stay as they are; the test that can judge them needs daily catch, which is the
LA Creel trip-level (interview) records: requested from LDWF (see SOURCES.md).

### Flounder closure rerun (December 7)

The first full-score test (`scripts/fullscore_test.py`) and the held-out check of the v2 proposal
(`scripts/fullscore_final.py`) applied flounder's October 15 - November 30 closure to every year; it began in 2022.
(Every forward-chained run in this log already applied it from 2022 only.) `flounder_closure.py` recomputes their
flounder numbers from the v1 dump. With the closure in every year the same code gives the published numbers
exactly (A .162, B .134, C -.012; held-out .117 / .281; all years .162 / .388), so the only change is the closure.

| Flounder | Closure every year (published) | Closure from 2022 only |
|---|---|---|
| Full score vs harvest per trip, all years (A) | .16 (n 637) | .19 (n 690) |
| Environment-only score (B) | .13 | .18 |
| Unusual conditions vs unusual catch (C) | -.01 | -.003 |
| Held-out 2020-2025: v1 / proposal | .12 / .28 (n 323) | .12 / .27 (n 335) |
| All years: v1 / proposal | .16 / .39 | .19 / .35 |

No conclusion changes: the proposal's held-out gain over v1 goes from .16 to .15, and the conditions alone still
do not track unusual catch.

## Season curves, round 3 (December 16; public LA Creel export only)

Every fish with 24 or more months of public landings was tested a year at a time on 2017-2025: an LA Creel month curve
fitted on 2014 to the year before, and the page's current curve, each ranked against that year's monthly catch per
trip (Spearman over the 12 months). Adopt where the mean gain is .02 or more and its 95% range (4,000 resamples of
the 9 years) is above 0. The curves put on the page are those of `scripts/lacreel_months.py` (fitted on 2014-2025),
and the same test was run on that script's recipe before adopting them.

| Fish | Current curve rank match | LA Creel curve | Gain (95% range) | Years better | Outcome |
|---|---|---|---|---|---|
| grouper (all kinds) | -.233 | .378 | .611 (.386 to .872) | 9 of 9 | **adopted** (landings follow its seasons) |
| amberjack | .272 | .454 | .182 (.125 to .251) | 9 of 9 | **adopted** (landings follow its seasons) |
| white bass | -.177 | .442 | .618 (.365 to .863) | 8 of 9 | **adopted at tidal spots only**; inland keeps the spring-run curve |
| jack crevalle | .540 | .590 | .050 (.015 to .088) | 7 of 9 | **adopted** (small change: the old curve had nearly this shape) |
| striped / hybrid bass | .127 | .265 | .138 (-.108 to .386) | 6 of 9 | not adopted |

Striped bass first looked like a pass (+.265) because its current curve was read as flat: every spot in the test
dump is outside the striper spot list, so the page gates it there. Compared with its real curve (SEASON.striper),
it does not pass. Of the other fish, 16 already use LA Creel curves and for 8 the current curve does as well or better.
Closed months still gate amberjack and other closed fish before any curve applies (tests/check_scoring.js).

## Speckled trout's daily settings (v110, December 20)

The v110 trout score is the first to use LDWF's LA Creel dockside interviews (requested Dec 7, received Dec 10; see
`research/SOURCES.md`). Those records are confidential except in aggregates of three or more trips (LAC 76:I.321),
and LDWF's terms of use have not arrived yet, so the interviews, the per-day and per-basin results and the test
tables are kept out of this repo. What is here is the settings and how they were chosen.

**How it was tested.** Each basin-day with three or more targeted trout trips was a unit (2016-2025). The score's
skill is its Spearman rank match with catch per angler within each basin-month, averaged, with 95% ranges from a
paired basin-month bootstrap (4,000 draws). Settings were fitted forward-chained on 2019-2023 (each year scored with
settings fitted on the years before it), then checked once on 2024-2025, which had been opened in an earlier round,
so that check is not blind. The bar, written before the search: a gain of .02 or more on 2019-2023 with its range
above 0, a gain above 0 on 2024-2025, and the public monthly test (`fsfast.metrics`, pooled and anomaly, 2017-2025)
falling by no more than .02. Before shipping, a re-check (rules written down first) asked four more things: does the
simpler version (the day's wind alone) do as well; does the front-timing change matter; does the gain hold for
private boats on their own and for charters on their own; and can the page compute every reading. The version that
ships passed all of them. It leaves out the front-timing change (x6): the test without it did as well, so the
simpler set ships. Redfish and sand trout settings from the same round are not shipped: redfish
needed a week of salinity history that the data feed didn't keep yet (added in v112; redfish's settings follow below),
and sand trout's gain did not hold for private boats on their own.

**What changed for speckled trout** (scoring.js, after the LA Creel weights):

| Reading | Before | v110 |
|---|---|---|
| Day's average wind (new) | not in the fish score | weight 6; full credit 4-8 mph, gone by 11 |
| Day's wind against the 7 days before (new) | none | weight 3; full credit -4.4 to +0.9 mph |
| Pressure change since yesterday (new) | none | weight 2; full credit +0.6 to +7.5 hPa |
| Water clarity | weight 2 | weight 12 (6 when estimated, as it nearly always is) |
| Water temperature | live curve, weight 1.5 | full credit 61.7-72.9°F, falling to 87.8°F; the live curve stays only as the limit for lethal water |
| Tide swing | live curve | full credit 0.25-0.98 ft |
| Water temperature change in 24 h | weight 1 | weight 6; full credit 0.1-2.5°F warmer |
| Monthly level (TROUT_ADJ) | none | each spot-month's score divided by its 2016-2023 average ratio of new to old, capped at 100 |

Curves that end at the floor keep .3, not 0, like the other trout readings. The monthly level keeps each month's
average score where it was, so mainly the ranking of days within a month changes. On the 2014-2025 history days the
monthly means move by under 1 point; a typical day moves 6 points and about 1 day in 4 changes label.

**The page reproduces the tested scores.** The day readings come from a new daily summary in the data feed
(`wxdays`: mean wind and mean sea-level pressure for each Louisiana date, ten days back through the forecast, at least
20 hourly readings a day), the same daily means as the Open-Meteo archive history the settings were tested on. With
those history readings, the v110 page code gives the tested score on every one of 45,412 history days before the
monthly level, and after it on all but 76, which differ by 1 point from rounding the level table to 4 decimals.
The day's wind is rounded to a whole mph with halves going to the even number, as the tested history did.

## Redfish's daily settings (v113, December 21)

Same data, units, measure, rules and re-check as speckled trout's (above; the interview results stay out of this
repo). Round 2's redfish settings passed the re-check with the monthly level, but they use two readings the page
could not compute: salinity against the week before and the strongest wind two days before. Without the salinity
reading they fail the public monthly test's weather match, so they waited for the data feed. v112 adds both to the
feed: `saldays` (each inshore spot's daily mean salinity by Louisiana date, from history.json's per-run readings, a
past day needing readings in 18 of its hours) and a fourth `wxdays` column (the day's highest hourly wind). These are
the same daily values as the test history: USGS and CO-OPS daily means for salinity, the Open-Meteo archive's daily
highest wind.

**What changed for redfish** (scoring.js, after speckled trout's):

| Reading | Before | v113 |
|---|---|---|
| Day's average wind (new) | not in the fish score | weight 6; full credit at 4 mph, falling to the floor by 15 (the rare calmer day also gets the floor) |
| Salinity against the 7 days before (new) | none | weight 3; full credit when it fell 1.9-5.4 ppt, gone once it fell less than 0.13 ppt |
| Strongest wind two days before (new) | none | weight 2; full credit 14.8-20.6 mph |
| Water temperature | live curve, weight 2.5 | rising from 63.9°F to full credit at 83.6-84.8°F, gone by 85.8°F; the live curve stays only as the limit for lethal water |
| Water clarity, front timing | weights .5 and 1.2 | left out |
| Monthly level (REDFISH_ADJ) | none | each spot-month's score divided by its 2016-2023 average ratio of new to old, capped at 100 |

As for trout, curves that end at the floor keep .3, not 0, and a missing reading is left out of the score. There is
no salinity forecast, so a later day carries the latest day's salinity forward, as the outlook holds salinity at
today's value. On the 2014-2025 history days a typical day moves 3 points and about 1 day in 7 changes label.

**The page reproduces the tested scores.** With the history's daily readings in the new summaries, the v113 page code
gives the tested day readings on all 65,745 history days and the tested score, monthly level included, on all 64,963
scored days.
