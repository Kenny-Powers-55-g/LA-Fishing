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
`fsfast.py` is the re-scorer and the LA Creel metrics; `yearclass.py` is step 3.
