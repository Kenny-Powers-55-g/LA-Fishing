# OceanCast research sources

Every source the fish scoring model uses, or that was checked and turned out not to help.
Check this list **before** searching for new research, so the same papers and datasets aren't looked up twice.
When you use a new source, add it here (and to the review doc, see below) in the same change.

Review doc for outside reviewers: "OceanCast Fish Scoring Model: Review Guide"
https://claude.ai/artifact/Y7q8sSkRLc69pGXCxRy5z6 (Sources section at the end)

Status: **used** = in the model now; **checked** = read or tested, not used (reason given); **wanted** = not yet obtained.

## Louisiana and Gulf agency data

| Source | Status | What it gave us / where it's used |
|---|---|---|
| LDWF LA Creel survey export, 2014-2025 (landings + angler trips by month, basin, species, mode) | used | `LA_CREEL_MON` month weights, `LAC_AREA` basin weights in map.html. Rebuild: `scripts/lacreel_months.py`. |
| LA Creel trip-level dockside interview records, 2014-2025 (LDWF; not in the public query tool; refined data on request, per https://www.wlf.louisiana.gov/page/la-creel-data-query) | used | Daily-skill tests (fronts, tides, wind); the monthly tests cannot see daily factors. Requested Dec 7 2026, received Dec 10 2026. Confidential except in aggregate of three or more (LAC 76:I.321): no record-level data, results or tables from it are kept in this repo. |
| LA Creel offshore catch per trip vs Mississippi flow, 2019-2025 (80 months) | used | `mflowYft`, `mflowMahi` river-flow factors. |
| LDWF Atchafalaya Basin MP-B 2026 | used | Falling-floodwater low-oxygen risk (`bwRisk`), swamp fish-kill recovery. |
| LDWF Spring Bayou MP-B 2021, Tchefuncte River MP-B 2021, Blind River MP-B 2025, Lake Bistineau MP-B 2023 | used | Freshwater ranges; ~1 year bass recovery after hurricane kills (`KILL_SPOTS` in ingest.py). |
| LDWF Red Drum Fishery Management Plan 2024 | used | Redfish ranges and stock notes. |
| LDWF coastwide fish and shellfish monitoring project document + field manual | used | How LDWF gill net / seine / trawl sampling works. |
| LDWF 2026 recreational regulations | used | Season closures (`closedTxt`). |
| CPRA 2017 Coastal Master Plan HSI models, Attachment C3-16 (adult spotted seatrout) | used | `cpraTrout` temperature + salinity curve. |
| SEAMAP bottom longline (SEAMAPBLCSV.zip, GSMFC + NOAA) | used | Bull red temperature, depth (3 red drum in 157 sets at 50 ft or deeper), month, longitude (`bullLonRR`). Negative binomial GLM: `scripts/seamap_bullred_glm.py` (refit Dec 2026 on the March 2026 release: 1,498 sets, 1,830 red drum, 88.8-94 W, 2007-2025). |
| SEAMAP trawl (SEAMAPDATAV3CSV.zip) | used | Sand seatrout highest <30 ft and off the delta. Shrimp/croaker not analysed yet. |
| TPWD Caddo Lake 2021 and Toledo Bend 2023 survey reports | checked | Creel catch rates similar across lakes, so no lake factor added. |
| USFWS Habitat Suitability Index models (largemouth bass, crappie, bluegill, channel catfish, etc.) | used | Freshwater temperature, depth, turbidity ranges. |
| NOAA / NCEI Gulf Hypoxia Watch | used | Dead-zone flag (`hypoxia_flag` in ingest.py, `oxy` factor). Map service offline since 2026 (gis.ngdc.noaa.gov answers "Service not found"); the update still tries it first and uses it again if it comes back. |
| LSU-LUMCON summer shelfwide hypoxia cruise (gulfhypoxia.net, "Shelfwide Cruise <year>" pages; NOAA-funded) | used | Stand-in for NOAA's map: the bottom-oxygen map (<2 mg/L) is published only as an image, with a different layout each year, so it is traced by hand each August with `scripts/lumcon_trace.py` (control points in `scripts/lumcon/<year>.json`) into `deadzone_lumcon.json`. 2026 (cruise 24-30 July): traced 3414 km2 vs 3449 km2 stated; city-dot fit 3.5 px (~1 km). The daily health check fails from August to October once that year's map is posted but not yet traced. No terms of use stated; credited on about.html. |
| NOAA CoastWatch Sentinel-3A / 3B OLCI chlorophyll-a, near real-time global 4 km daily (`noaacwS3AOLCIchlaDaily`, `noaacwS3BOLCIchlaDaily`; Copernicus satellites, NOAA processing; coastwatch.noaa.gov, PolarWatch mirror) | used | Main water-colour source since Dec 2026 (the VIIRS passes stopped on 5 Dec). Last 7 days of each satellite, newest clear value per 4 km cell over the shelf box (`chl_olci` / `OLCI_FILE` in ingest.py). Checked 14 Dec 2026: current to 11 Dec, ~18,600 clear cells over the week; values 0.1-0.3 offshore and 5-13 mg/m3 at the coast, in line with VIIRS. |
| NOAA CoastWatch VIIRS chlorophyll-a, single passes from NOAA-20 and NOAA-21 (`noaacwN20VIIRSchlaSectorUSDaily`, `noaacwN21VIIRSchlaSectorUSDaily`; coastwatch.noaa.gov, PolarWatch mirror) | used (backup) | Water colour for the mahi `chl` factor, clarity at marine spots, and the map's colour lines. Each pass is mostly cloud, so the update keeps the last 7 passes from each satellite (every 8th 750 m cell, ~6 km) in `chl_passes.json` and uses the newest clear value per cell; passes older than 10 days drop out. Added Dec 2026 because the daily composites below stopped updating. Stopped updating itself on 5 Dec 2026; still tried when OLCI has nothing recent. |
| NOAA CoastWatch VIIRS daily chlorophyll composites (`noaacwN20VIIRSchlaDaily`, the NPP set, the DINEOF gap-filled sets) | checked | Were the source until they stopped updating in November 2026 (NOAA-20 daily last 19 Nov, NPP 16 Nov, gap-filled 3-5 Nov). Still tried as a fallback in `CHL_SETS` in case NOAA restarts them. |
| NOAA CoastWatch VIIRS chlorophyll "Sector VV00" sets (`noaacwN20VIIRSchlaDailyVV00`, `noaacwN21VIIRSchlaDailyVV00`, NSW variants) | checked | Current (Dec 2026) but cover the Pacific only (140-209 E), not the Gulf. |
| NOAA CoastWatch VIIRS NIR-SWIR US sets (`noaacwN20VIIRSchlNSWUSDaily`, `noaacwN21VIIRSchlaNSWUSDaily`) | checked | Cover the US but stopped on 7 Dec 2026, two days after the SectorUS passes. |
| USGS 07374000 Mississippi River at Baton Rouge | used | `miss_flow` in ingest.py; monthly normals in `MISS_FLOW_NORMAL_KCFS`. |
| USGS daily values 2014-2025, Louisiana coast 88.8-94 W (water temperature 00010, specific conductance 00095; gage height 00065 at 07374000 and 07381600), Water Data OGC API | used | Full-score test (Dec 2026): water temperature and salinity at the nearest reporting gauge to each of 15 test spots; river stage at Baton Rouge and Morgan City. Download `scripts/backfill_history.py`; the 2014-2025 download is saved on the `history-backfill` branch (`history/*.csv.gz`). |
| USGS active Louisiana lake and stream gauges with live data (NWIS site service, waterservices.usgs.gov; checked Dec 21 2026) | used | Chose the 7 lakes added in Dec 2026 (Anacoco, Bundick, Nantachie, Saline, Lake Arthur, Grand Bayou, Cypress-Black Bayou): each has a level gauge on the lake (`SPOT_GAUGES` in `oc_ingest/config.py`). No gauge on the lake, added later in Dec 2026 without lake level (water temperature from the air, as at Kincaid): Chicot, Lake Fausse Pointe (only a Bayou Darby gauge at the cut), Larto (Saline-Larto), Lake Providence, Bussey Brake, Sibley, Indian Creek, Wallace, Bayou Bodcau, Lake St. Joseph, Turkey Creek, Iatt, Cotile. |
| USGS daily water temperature 2025: Mississippi at Baton Rouge (07374000), Lake Cataouatche (2951190901217), Rigolets at Hwy 90 (301001089442600), East Pearl River near Claiborne MS (301141089320300) | used | Checked the temperatures freshwater spots borrow (Dec 2026). The Mississippi ran 10-17 F colder than Lake Cataouatche from December to June, so False River (an oxbow lake) now uses the air estimate (`air_temp`). The Rigolets stayed within about 1-3 F of the lake and of the East Pearl, so Pearl River and Tchefuncte keep it. |
| USGS National Map orthoimagery (basemap.nationalmap.gov, USGSImageryOnly) | used | Checked that each new lake's pin sits on open water (Dec 2026); not shown on the site. Some photos are old: Bundick Lake appears drained. |
| USGS National Map topographic map (basemap.nationalmap.gov, USGSTopo) | used | Lake names and outlines to place the 13 lakes added without a gauge (Dec 2026); not shown on the site. |
| Wikipedia lake coordinates (Anacoco Lake, Grand Bayou Reservoir) | used | Pin positions for those two lakes; the other new lakes use the gauge position moved onto open water by eye on the USGS imagery (OpenStreetMap's Overpass servers were down that day). |
| NOAA CO-OPS water temperature (hourly, 17 stations) and tide predictions (hi/lo), 2014-2025 | used | Full-score test: water temperature where a tide station is nearest; daily predicted tide range. The CO-OPS metadata service has no "conductivity" station type, so salinity came from USGS. |
| Open-Meteo historical weather API (Zippenfenig 2023, doi:10.5281/zenodo.7970649), built on ECMWF ERA5 (Hersbach et al. 2020, QJRMS 146:1999-2049, doi:10.1002/qj.3803) | used | Full-score test: daily air temperature, wind, rain, cloud and pressure at the 15 test spots, 2014-2025. |
| USACE New Orleans District, Bonnet Carre Spillway operation information | used | Full-score test: opening dates 2016-01-10..31, 2018-03-08..30, 2019-02-27..04-11, 2019-05-10..07-27, 2020-04-03..05-01 (none 2021-2025). |
| JPL MUR sea surface temperature v4.1 (`jplMURSST41`, NOAA CoastWatch West Coast ERDDAP), daily 2014-2025 | used | Offshore full-score test (Dec 2026): sea temperature and temperature breaks (+/-0.25 deg at ~0.05 deg cells) at the 23 offshore spots, one product every year. `scripts/offshore_backfill.py`. |
| NOAA CoastWatch blended sea level anomaly (`noaacwBLENDEDsshDaily`), daily 2017-2025 | used | Offshore full-score test: eddy edges and sea-height anomaly against the Gulf mean. The dataset has nothing before 2017. |
| VIIRS science-quality daily chlorophyll (`nesdisVHNSQchlaDaily` 2014-2021, `noaacwNPPVIIRSSQchlaDaily` 2022-2025) | used | Offshore full-score test: chlorophyll and clarity at the spots, on 3-22% of days (clouds). |
| Open-Meteo Marine API (wave height, ocean current, model sea temperature) | used | Offshore full-score test: available only from mid-2021, so the test was also run with currents left out of every year. |
| NOAA CoastWatch VIIRS Kd490 (water clarity) sets: global daily (`noaacwNPPVIIRSkd490Daily`, `nesdisVHNkd490Daily`, `noaacwNPPN20VIIRSkd490Daily`), Sector VY (`noaacwNPPVIIRSkd490SectorVYDaily`), single passes (`noaacwN20VIIRSkd490SectorUSDaily`, `noaacwN21VIIRSkd490SectorUSDaily`), NIR-SWIR (`noaacwN20VIIRSkd490NSWUSDaily`) | used until they stopped | `KD_SETS` in `oc_ingest/satellite.py`: visibility at spots without a turbidity gauge. All stopped with the VIIRS chlorophyll: global and VY sets on 19 Nov 2026, single passes 5 Dec, NIR-SWIR 7 Dec (checked 15 Dec). Still tried first in case NOAA restarts them. Their turbid-water algorithm gave inshore Kd490 of about 1.4-2.4 per metre in Nov 2026. |
| NOAA DINEOF gap-filled VIIRS + OLCI Kd490 (`noaacwNPPN20S3AkdSCIDINEOF2kmDaily`) | checked | Newest image 5 Nov 2026 (checked 15 Dec): past the 10-day limit. |
| Aqua MODIS Kd490 near real-time (`erdMH1kd4901day_R2022NRT`, `erdMH1kd4908day_R2022NRT`; NOAA CoastWatch West Coast ERDDAP; variable `Kd_490`) | checked, rejected | Listed as current (13 Dec 2026), but almost empty over the Gulf: 0-49 of 2,001 cells on most days checked (Jun-Dec 2026), and no value at 5 Louisiana spots on any of 16 days. Aqua is near the end of its mission. |
| NOAA CoastWatch Sentinel-3 OLCI sets | checked | Chlorophyll only (`chlor_a`); NOAA serves no OLCI Kd490. The 300 m (Sector EH) and 750 m (Sector VY) chlorophyll sets cover the Gulf and were current on 13 Dec 2026: an option for bays where the 4 km grid is land. |
| Copernicus Marine gap-free daily transparency, multi-sensor 4 km (`cmems_obs-oc_glo_bgc-transp_nrt_l4-gapfree-multi-4km_P1D`, product OCEANCOLOUR_GLO_BGC_L4_NRT_009_102; KD490 and Secchi depth ZSD) | used (offshore) | Water clarity at 20 of the 23 offshore spots since 15 Dec 2026, when NOAA's Kd490 is more than 4 days old; divided by 0.64 to match VIIRS (the median Copernicus/VIIRS ratio at 19 offshore spots, range 0.49-0.80, 15 Nov-5 Dec). Not used at Ship Shoal, Cameron rigs or 40 mi SW of Calcasieu (ratios 0.22-0.28, as far off as inshore) (`sat_kd490_cmems` in `oc_ingest/satellite.py`, read with the standard-library Blosc/LZ4 decoder in `oc_ingest/blosc.py`; median of the 5x5 cells around the spot). Current (13 Dec 2026, about 2 days behind), no clouds (space-time interpolated), public Zarr on s3.waw3-1.cloudferro.com with no account (Blosc/LZ4 chunks; near real-time days only from 15 Nov). Against NOAA's VIIRS passes on the same days (15 Nov-5 Dec, 6-18 days per spot): offshore it agrees (Copernicus/VIIRS 0.67-0.68 at two shelf spots), but inshore it reads 5-8 times clearer (ratio 0.12-0.29 at 8 bay and marsh spots; Secchi about 2 m in Barataria and Lake Pontchartrain), so it can't stand in for VIIRS inshore and inshore spots keep the wind/rain/salinity estimate. The same product has gap-free daily chlorophyll. |
| Copernicus Marine gap-free daily chlorophyll, multi-sensor 4 km (`cmems_obs-oc_glo_bgc-plankton_nrt_l4-gapfree-multi-4km_P1D`, same product OCEANCOLOUR_GLO_BGC_L4_NRT_009_102; variable `CHL`) | used (backup) | Last water-colour backup since 18 Dec 2026, after OLCI and the (stopped) VIIRS passes: the map's colour lines and the offshore spots except Ship Shoal, Cameron rigs and 40 mi SW of Calcasieu (`chl_cmems` in `oc_ingest/satellite.py`); also fills an offshore spot that a cloudy week leaves without an OLCI value. Same public Zarr store layout as the transparency set (no account; daily from Jun 2026, about 1 day behind; no cloud gaps). Against OLCI on the same days (18 Nov-16 Dec 2026, about 66,000 cells): 0.92-1.00 of OLCI where OLCI is under 1 mg/m3, and 95% of cells on the same side of the 0.3 and 1 colour lines; 20 offshore spots read 0.75-1.34 of OLCI (median per spot, 18 Nov-8 Dec), the three above 0.37-0.60. In muddy water it reads far lower (about 0.3 of OLCI above 10 mg/m3; 6-8 in every bay where OLCI reads 10-70), and a conversion table fitted on one half of the coast was off by 0.6-2.4x on the other, so inshore spots don't use it. |
| NASA Harmonized Landsat Sentinel-2 true colour, 30 m (`HLS_S30_Nadir_BRDF_Adjusted_Reflectance`, `HLS_L30_Nadir_BRDF_Adjusted_Reflectance` on NASA GIBS, gibs.earthdata.nasa.gov) | used (map only) | The map's "Satellite photo (mud lines)" layer since Dec 2026; no effect on scores. A pass every day or two, published 2-3 days late; each covers a strip of the coast out to about 20-40 mi near the Delta (not the open Gulf), and clouds are not removed. The hourly job scores the last 16 days' passes on six z7 coast tiles (clear vs cloud share, `oc_ingest/photo.py`) and publishes the stack in ocean.json. Checked 15 Dec 2026: 25 passes touched the coast in 16 days. |

## Published studies (used for ranges and weights)

Farrell et al. 2014 (mahi; northwest Atlantic, not the Gulf); Hoolihan et al. 2014 (yellowfin depth/temperature);
Rooker et al. 2012, 2013 (LARVAL billfish, swordfish, blackfin, mahi and sailfish at Loop Current and eddy features);
Karnauskas et al. 2017 (red snapper, natural habitat and artificial structures); Ramirez-Mendoza et al. 2024 (yellowfin and eddies);
Orbesen et al. 2017 (longline catch rates by time of day and moon: swordfish at night; yellowfin, wahoo, dolphinfish by day);
Oxenford, Murray & Luckhurst 2003 (WAHOO biology; Oxenford's dolphinfish review is a different paper, 1999);
Kitchens & Rooker 2014 (larval mahi were LESS common in heavy sargassum, juveniles more: does not support the adult sargassum factor);
Bolser et al. 2020 (oxygen predicted platform height for red snapper only); George 2007; Meador & Kelso 1989, 1990a, 1990b
(bass and salinity: behaviour, growth, physiology); Coutant 1985 (striped bass temperature/oxygen, a hypothesis paper);
Snedden et al. 1999 (spotted gar, lower Atchafalaya); Vinson & Angradi 2014 (not 2011) and Shaw et al. 2021 (moon/weather vs catch).
Full citations with DOIs: References section of the review doc.

| Source | Status | What it gave us / where it's used |
|---|---|---|
| Stanley & Wilson 2004, hypoxia and fish at a Louisiana platform (NAJFM 24:662-671) | checked | Direct evidence that rig fish crowd above hypoxic water; supports the .35 dead-zone value for rig fish. |
| Farrell et al. 2014 (sargassum finding) | used | 73% of recreational dolphinfish caught at sargassum; fish over ~82 cm more often away from mats. Main support for the mahi `weed` factor. |
| Merten et al. 2023, Caribbean J. Sci. 53(2):336-352, doi:10.18475/cjos.v53i2.a15 | used | Satellite floating-algae index vs dolphinfish catch, Puerto Rico 2018: 87% of catch at sargassum. Supports the mahi `weed` factor. |
| Wells & Rooker 2004, Bull. Mar. Sci. 74:81-99 (fishes on sargassum mats, NW Gulf) | checked | Only 1 dolphinfish in 10,518 fish: no help for the mahi factor. |
| Munnelly et al. 2019, habitat suitability for platform fishes in nearshore Louisiana (MEPS 608:199-219) | checked | Fish avoid hypoxic bottom water at nearshore platforms. Not used for a setting yet. |
| LA Creel hold-out test (Dec 2026), `scripts/lacreel_validate.py` | used | Leave-one-year-out check of month and basin weights; led to the 2022-2025 flounder month curve. |
| Full-score test (Dec 2026): `scripts/backfill_history.py`, `fullscore_build.py`, `fullscore_score.js`, `fullscore_test.py` | used | Every day 2014-2025 at 15 coastal spots scored with map.html's own scorer, compared with LA Creel catch per trip by basin-month. The water, weather and tide factors ranked basin-months worse than the month and basin factors alone, for all six fish tested. Flounder rerun (Dec 7 2026) with the Oct 15-Nov 30 closure from 2022 only (it was applied to every year): full score .16 -> .19, environment-only .13 -> .18, anomaly -.01 -> -.003, n 637 -> 690; held-out 2020-2025 v1 .12 -> .12, proposal .28 -> .27 (`research/experiments-2026-12/flounder_closure.py`). |
| Full-score diagnostics and held-out tuning (Dec 2026): `fullscore_diag.js`, `fullscore_analyze.py`, `fullscore_anom.py`, `fullscore_exp.js`, `fullscore_tune.py`, `fullscore_final.py` | used (proposals only) | Leave-one-factor-out; unusual conditions vs unusual catch with year trends removed; a search on 2014-2019 (it favoured month/basin x8-x12) scored on 2020-2025; the proposal (x4) was then chosen by judgment with the 2020-2025 scores in view, and `fullscore_final.py` scores it. Proposed, NOT yet in map.html: sand trout and flounder temperature best 60-88 F; month + basin weights x4 for trout, redfish, sheepshead, sand trout; no river factor for sheepshead. Superseded by the December forward-chaining test (next row), which set the weights now in map.html. |
| Offshore full-score test (Dec 2026): `scripts/offshore_backfill.py`, `research/experiments-2026-12/offshore_cond.py`, `offfast.py`, `offfast_consistent.py` | used | Every day 2014-2025 at the 23 offshore spots scored with map.html's own scorer, against LA Creel offshore catch per trip by month, forward-chained 2017-2025. Season weights chosen on past years were kept only where they held in both the registered run and a same-readings run: wahoo and king mackerel x4 (`OFF_SEASON_X`). Only mahi's river factor stood out among single factors (q .015). |
| December forward-chaining test (Dec 2026): `research/experiments-2026-12.md` (protocol written before the runs, every result, tests registered for 2026 data) and `research/experiments-2026-12/` (scripts) | used | Each year 2017-2025 scored with settings chosen by fixed rules from earlier years only, against LA Creel harvest per angler trip. Set the `LAC_W` weights (month + basin x12 for trout, redfish, black drum; x4 for sheepshead, sand trout), the trout basin month curves (`LA_CREEL_MON_B`, `monb`), the flounder and sand trout temperature curve 48/60/88/96 F, sheepshead river weight 0, and mahi and gray snapper back on their researched `SEASON` curves. Held-out Spearman rho v1 -> now: trout .31 -> .54, sand trout .20 -> .64, sheepshead .26 -> .35, flounder .16 -> .34, black drum .31 -> .33, redfish -.06 -> .09. |
| Coffill-Rivera et al. 2026, Fisheries Research 300:107823, doi:10.1016/j.fishres.2026.107823 | checked | Alabama speckled trout recruitment vs salinity. Tested in Louisiana: no signal (rho +.08); not used. |
| Callihan, Cowan & Harbison 2014, Estuaries and Coasts, doi:10.1007/s12237-014-9889-z | checked | Freshet rule for trout; proposed in December, not yet used. |
| TinHan et al. 2018, Estuaries and Coasts, doi:10.1007/s12237-018-0391-x | checked | Speckled trout temperature and salinity; used for December proposals and tests. |
| Bolser et al. 2023, Estuaries and Coasts, doi:10.1007/s12237-023-01169-y (not the 2020 paper above) | checked | Pressure change and fish backscatter; used for December proposals and tests. |
| Collins et al. 2026, PLOS One, doi:10.1371/journal.pone.0344688 | checked | Texas creel trip grades; used for December proposals and tests. |
| Quigley et al. 2023, SN Applied Sciences, doi:10.1007/s42452-023-05379-8 | checked | Solunar tables: no effect on catch. |
| Norris, DeVries & Wright 2010, Trans. Am. Fish. Soc., doi:10.1577/t09-135.1 | checked | Largemouth bass and salinity; used for December proposals and tests. |
| Lunt & Smee 2015, PeerJ, doi:10.7717/peerj.1212 | checked | Turbidity: sight vs smell feeders; used for December proposals and tests. |
| Huang & Li 2020, J. Mar. Sci. Eng., doi:10.3390/jmse8120979 | checked | Barataria water level after cold fronts; used for December proposals and tests. |
| de Mutsert et al. 2017, Ecological Modelling, doi:10.1016/j.ecolmodel.2017.06.029 | checked | Diversions ecosystem model; used for December proposals and tests. |
| Smith et al. 2023, NAJFM, doi:10.1002/nafm.10963 | checked | Reservoir level and bass catch; used for December proposals and tests. |
| Steffen et al. 2023, Estuarine, Coastal and Shelf Science, doi:10.1016/j.ecss.2023.108545 | checked | Southern flounder egress timing; used for December proposals and tests. |
| Teo & Block 2010, PLoS ONE, doi:10.1371/journal.pone.0010756 | checked | Yellowfin vs bluefin tuna and ocean conditions; used for December proposals and tests. |
| Grimes & Finucane 1991, MEPS, doi:10.3354/meps075109 | checked | Mississippi plume front and fish; used for December proposals and tests. |
| Hazen et al. 2018, Science Advances, doi:10.1126/sciadv.aar3001 | checked | EcoCast (dynamic ocean management model); used for December proposals and tests. |
| Becker et al. 2020, Ecology and Evolution, doi:10.1002/ece3.6316 | checked | GAM vs boosted regression trees for species distribution; used for December proposals and tests. |
| CPRA 2021, HSI model improvements for the 2023 Coastal Master Plan, https://coastal.la.gov/wp-content/uploads/2021/04/HSI-Model-Improvements_April2021.pdf | checked | The 2023 Master Plan's speckled trout curve; used for December proposals and tests. |
| LDWF 2019 flood sampling results, https://www.wlf.louisiana.gov/page/fisheries-flood-sampling-results | checked | Fish sampling during the 2019 Mississippi flood; used for December proposals and tests. |
| Hyman et al. 2026, NAJFM, doi:10.1093/najfmt/vqaf100 | checked, not used | Gag harvest forecasting; nothing on wind. |
| Dresser & Kneib 2007, doi:10.1111/j.1365-2400.2007.00526.x | checked, not used | Red drum site fidelity. |
| Locascio & Mann 2011 (black drum spawning); GSMFC southern flounder profile citing Stokes 1977 | cited secondhand, not checked | Not read directly. |

## Still wanted

- LDWF MP-B (spring bass electrofishing) for Toledo Bend, Caddo, Cross, Vernon, Black/Clear, Claiborne, Kincaid, Caney Creek, D'Arbonne,
  Concordia, Poverty Point, False River, Bruin, Verret/Palourde. Needed for a lake-to-lake ranking.
- LDWF fishery-independent gill net / seine CPUE by coastal study area (needs an email request to LDWF Office of Fisheries).
- SEAMAP reef fish video survey station counts west of 89 W (contact: NOAA Pascagoula lab).

## Licences for a paid site (checked Dec 7 2026)

Full write-up: "OceanCast Data Sources: Commercial-Use Check" (https://claude.ai/artifact/A4h8kxToA2TEA1wqLGNiYB).
Re-check these before the site takes payments or shows ads.

- **Needs a change first:** Open-Meteo (the free API is non-commercial only; sites with ads or subscriptions count as
  commercial; Standard plan covers forecast + marine, the historical archive needs Professional); GitHub Pages (not
  allowed for an online business or commercial SaaS); the LSU-LUMCON dead-zone map (gulfhypoxia.net, "All Rights
  Reserved", ask permission); OpenStreetMap standard tiles (commercial services warned access may be withdrawn);
  overpass-api.de (asks commercial users to self-host or pay; overpass.private.coffee allows commercial use and is
  now tried first).
- **Fine with credit:** NOAA, NWS, NHC, USGS, NASA (GIBS, MUR), BOEM, USACE (public domain); Copernicus Marine sea
  height via GCOOS ("E.U. Copernicus Marine Service Information"); ERA5 (CC BY 4.0, credit ECMWF); NOAA AOML / USF
  sargassum index; SEAMAP; Leaflet (BSD-2), supabase-js (MIT), Inter Tight and JetBrains Mono (OFL 1.1). Research
  papers: findings only, never their figures or text.
- **Dropped:** The Nature Conservancy Coastal Resilience and HIFLD Open as rig fallbacks (terms never checked).
- **LA Creel record-level data:** fishery-dependent data from individuals is confidential except in aggregate of
  three or more (LAC 76:I.321 under R.S. 56:301.4); ask LDWF for aggregated daily summaries.

## Access notes (don't retry these)

- wlf.louisiana.gov blocks automated downloads. Ask the user to download PDFs in a browser and upload them.
- The SEAMAP data portal refuses plain scripted requests. Don't work around it; the user downloads the zips.
- SEAMAP data are public (GSMFC/NOAA); credit them on about.html. Using them on a paid site is fine with attribution.
- From the Claude workspace, NOAA (CO-OPS, NDBC, ERDDAP), USGS and Open-Meteo are blocked, and GitHub Actions artifacts can't be downloaded either. For bulk history, run the download in Actions on a side branch and commit the gzipped results to that branch (see `history-backfill`).
