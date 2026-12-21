# Scripts for research/experiments-2026-12.md

1. `node dump.js REPO_DIR COND.json FISH dump_FISH.json` for each fish: every factor's daily subscore from the
   map.html in REPO_DIR (a main-branch checkout for v1), checked against scoreC (prints the number of differences).
2. Set FS_COND (scripts/fullscore_build.py output), FS_CREEL (folder with LA Creel EFFORT.csv and LANDINGS.csv) and
   FS_WORK (folder holding the dumps), then run from this folder:
   - `python3 cv.py` step 1, procedures P0-P4, forward-chained
   - `python3 features.py` step 4, features F1-F3
   - `python3 run_f5.py`, `diag_f5.py`, `run_f6.py`, `run_div.py`, `per_year.py` steps 6, 6 (diagnostic), 8, 9, 10
   - `check_new.py` compares dumps of the new page (prefix dumpnew_) with v1 and the intended settings
   - `condition_map.py` step 12 (output in condition_map.txt)
   - offshore: `offshore_cond.py` (history to page readings), then `dump.js` per fish, `offfast.py` and `offfast_consistent.py`
   - `flounder_closure.py` flounder numbers of the first full-score test and held-out check, closure from 2022 only
   - `bootstrap.py` year-resampling intervals on the gains (inshore live against v1; OFFDIR for offshore); output bootstrap.txt
   - fronts: `fronts_build.py` (daily history to fronts, `front`, `pres`), `dump.js ... FRONTS.json` per fish, then
     `fronts_test.py run` (with and without) and `fronts_test.py report`; outputs fronts_*.txt
     `fronts_daily.py` daily and monthly size of the front effect from a pair of dumps (live page: dump.js with /tmp checkout of main)
`fsfast.py` is the re-scorer and the LA Creel metrics; `yearclass.py` is step 3.
