# Notes for Claude sessions

## Research sources
Before searching for fish research, papers or datasets, read `research/SOURCES.md`: it lists everything already used or
checked. Whenever a new source is used (or checked and rejected), add it to `research/SOURCES.md` in the same commit, and
add it to the Sources section of the review doc "OceanCast Fish Scoring Model: Review Guide"
(https://claude.ai/artifact/Y7q8sSkRLc69pGXCxRy5z6) with the docs tools if they are available. If a scoring setting
described in that doc changes, update the doc too.

## Workflow
- Run `node scripts/csp.js map.html` (and about.html) after editing those pages.
- Tests: `for t in tests/check_*.js; do node $t; done` and `python3 -m pytest -q tests/test_ingest.py`. After
  editing `supabase/setup.sql`, `bash tests/check_sql.sh` (local Postgres only). After Friends changes,
  `node scripts/friendflows.js . <data dir> <out dir>` and look at the shots.
- After changes to the questions, answer card, search or `ACCESS`/`TOWNS`, `node scripts/planflows.js <data dir> <out dir>`
  (also with `W=desktop`) and look at the shots.
- After layout or style changes, `node scripts/screens.js map <dir>` and `node scripts/screens.js pages <dir>` screenshot
  every map panel state and site page (light/dark, desktop/phone) and report page errors and overflow. Look at the shots.
- Look: colours, type sizes and corners come only from `tokens.css`. Copper is for fishing scores; green, yellow and red
  are only for the boat check. The landing page's app pictures (`shot-*.webp`) are real screenshots: retake them when
  the answer card, spot page or map changes.
- Bump the version in `sw.js` on each deploy. Merge to main and deploy only when the user says so.
- Never commit secrets (VAPID_PRIVATE_KEY, SUPABASE_SECRET_KEY); don't write to live Supabase from tests.
