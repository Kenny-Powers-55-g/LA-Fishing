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
| LA Creel offshore catch per trip vs Mississippi flow, 2019-2025 (80 months) | used | `mflowYft`, `mflowMahi` river-flow factors. |
| LDWF Atchafalaya Basin MP-B 2026 | used | Falling-floodwater low-oxygen risk (`bwRisk`), swamp fish-kill recovery. |
| LDWF Spring Bayou MP-B 2021, Tchefuncte River MP-B 2021, Blind River MP-B 2025, Lake Bistineau MP-B 2023 | used | Freshwater ranges; ~1 year bass recovery after hurricane kills (`KILL_SPOTS` in ingest.py). |
| LDWF Red Drum Fishery Management Plan 2024 | used | Redfish ranges and stock notes. |
| LDWF coastwide fish and shellfish monitoring project document + field manual | used | How LDWF gill net / seine / trawl sampling works. |
| LDWF 2026 recreational regulations | used | Season closures (`closedTxt`). |
| CPRA 2017 Coastal Master Plan HSI models, Attachment C3-16 (adult spotted seatrout) | used | `cpraTrout` temperature + salinity curve. |
| SEAMAP bottom longline (SEAMAPBLCSV.zip, GSMFC + NOAA) | used | Bull red temperature, depth (>50 ft ~6%), month, longitude (`bullLonRR`). GLM: scratch `research/seamap_bll/glm.py`. |
| SEAMAP trawl (SEAMAPDATAV3CSV.zip) | used | Sand seatrout highest <30 ft and off the delta. Shrimp/croaker not analysed yet. |
| TPWD Caddo Lake 2021 and Toledo Bend 2023 survey reports | checked | Creel catch rates similar across lakes, so no lake factor added. |
| USFWS Habitat Suitability Index models (largemouth bass, crappie, bluegill, channel catfish, etc.) | used | Freshwater temperature, depth, turbidity ranges. |
| NOAA / NCEI Gulf Hypoxia Watch | used | Dead-zone flag (`hypoxia_flag` in ingest.py, `oxy` factor). |
| USGS 07374000 Mississippi River at Baton Rouge | used | `miss_flow` in ingest.py; monthly normals in `MISS_FLOW_NORMAL_KCFS`. |

## Published studies (used for ranges and weights)

Farrell et al. 2014 (mahi); Hoolihan et al. 2014 (yellowfin depth/temperature); Rooker et al. 2012, 2013 (tunas, billfish, Loop Current);
Karnauskas et al. 2017 (reef fish); Ramirez-Mendoza et al. 2024 (offshore habitat); Orbesen et al. 2017 and Oxenford 2003 (dolphinfish);
Kitchens et al. 2014; Bolser et al. 2020; George et al. 2007; Meador & Kelso 1990 (bass and salinity, coastal Louisiana);
Coutant 1985 (striped bass temperature/oxygen); Snedden et al. 1999 (spotted gar, Atchafalaya); Heyman et al. 2005 (cubera full-moon spawning, Belize).
Full "what came from where" table: Sources section of the review doc.

## Every file uploaded so far

The user downloaded these and sent them to a chat. They are not stored in this repo: the repo is public, some are
copyrighted journal articles, and the SEAMAP zips are over GitHub's 100 MB limit. If you need one again, ask the user
to re-upload it rather than searching for it.

**LDWF and Louisiana state documents**
- 2026 Louisiana Recreational Fishing Regulations (26LAFW.pdf): season closures.
- LDWF Red Drum Fishery Management Plan 2024; Spotted Seatrout FMP 2022; Black Drum FMP 2019.
- Spotted seatrout statewide and basin trends, LWFC presentation, Nov 2021 (2021_LWFC_SST_102721.pdf).
- Assessment of Southern Flounder in Louisiana Waters, 2025 report (Sflounder_LA_2025.pdf); LDWF southern flounder brochure.
- January 2025 freeze, preliminary fish kill assessment (LDWF).
- LDWF Marine Fisheries Independent Sampling field manual (2018, updated 2019); LA Coastwide Fish and Shellfish project document (175).
- Waterbody management plans: Atchafalaya Basin MP-B 2026, Henderson Lake MP-B 2023, Spring Bayou MP-B 2021,
  Tchefuncte River MP-B 2021, Blind River MP-B 2025, Lake Bistineau MP-B 2023, Poverty Point MP-B 2022,
  Lake Bruin MP-A 2026, Lake Fausse Pointe MP-A 2020, Barataria Basin MP-A 2023, Toledo Bend Reservoir MP-A 2025,
  Caddo Lake AVCP 2021.
- CPRA 2017 Coastal Master Plan (full book) and Attachment C3-16 (spotted seatrout HSI model).
- Horst, "Marsh Bass" (article on brackish-marsh largemouth bass).

**Federal reports**
- USFWS Habitat Suitability Index models (FWS/OBS-82/10.x): largemouth bass (10.16), channel catfish (10.2), bluegill, black crappie (10.6, .ris citation).
- NOAA National Estuarine Inventory Supplement 3 (1989): Mississippi delta region estuaries, physical and hydrologic data.
- Texas Parks & Wildlife survey reports: Caddo Lake 2021 (pwd_rp_t3200_1262), Toledo Bend 2023 (pwd_rp_t3200_1384).

**Survey data**
- LA Creel exports (gridTest.csv / gridResults.csv, and the _1 copies for 2014-2018): trips and landings.
- SEAMAP bottom longline (SEAMAPBLCSV.zip) and SEAMAP trawl/full database (SEAMAPDATAV3CSV.zip, ~110 MB).

**Journal articles and theses**
- Rooker et al. 2013, PLOS ONE: pelagic fish abundance in the Gulf (pone.0076080).
- Ramirez-Mendoza et al. 2024, Scientific Reports: mesoscale activity and yellowfin habitat.
- Hoolihan et al. 2014, Marine and Coastal Fisheries: yellowfin vertical and horizontal movements.
- Karnauskas et al. 2017, Marine and Coastal Fisheries: red snapper on natural habitat (mcf20050).
- Bolser et al. 2020, Marine and Coastal Fisheries: fish distributions among petroleum platforms.
- Orbesen et al. 2017, Bulletin of Marine Science: diurnal patterns of pelagic predators on longlines (noaa_69846).
- Farrell et al. 2014, Fisheries Research: dolphinfish and ocean conditions (ScienceDirect zip; other two files in that zip are unrelated front matter).
- Kitchens & Rooker 2014, Fisheries Oceanography: dolphinfish larvae habitat.
- Oxenford & Murray 2003, Gulf and Caribbean Research: biology of wahoo.
- Vinson & Angradi 2011, PLOS ONE: lunar cycle and muskellunge catch (file.pdf).
- Shaw et al. 2021, PLOS ONE: angler and environmental influences on walleye/muskellunge catch.
- LSU theses/dissertations: George 2007 (black drum acoustic tagging); Callihan 2011 (spatial ecology of adult
  spotted seatrout); Bramer 2015 (trout habitat in Lake Pontchartrain); Harmon 2002 (fall cold fronts and nekton,
  Port Fourchon); Reeves 2018 (river discharge and fish at nearshore platforms); Taylor 2020 (freshwater inflow,
  nekton and blue crab); Jaworski 1971 (blue crab fishery, Barataria).

## Still wanted

- LDWF MP-B (spring bass electrofishing) for Toledo Bend, Caddo, Cross, Vernon, Black/Clear, Claiborne, Kincaid, Caney Creek, D'Arbonne,
  Concordia, Poverty Point, False River, Bruin, Verret/Palourde. Needed for a lake-to-lake ranking.
- LDWF fishery-independent gill net / seine CPUE by coastal study area (needs an email request to LDWF Office of Fisheries).
- SEAMAP reef fish video survey station counts west of 89 W (contact: NOAA Pascagoula lab).

## Access notes (don't retry these)

- wlf.louisiana.gov blocks automated downloads. Ask the user to download PDFs in a browser and upload them.
- The SEAMAP data portal refuses plain scripted requests. Don't work around it; the user downloads the zips.
- SEAMAP data are public (GSMFC/NOAA); credit them on about.html. Using them on a paid site is fine with attribution.
