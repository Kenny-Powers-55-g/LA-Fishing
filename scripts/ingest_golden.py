"""Before/after check for changes to ingest.py that must not change its output (moving code into modules, tidying).

Runs the whole hourly pipeline (ingest.run_once) offline against the canned answers in tests/fakes.py, with the
clock stopped, once per scenario (every source answering, satellite or gauge outages, a storm, a second run an hour
later...), and writes every file each run leaves behind plus which sources were asked how often and the warnings
logged. Run it on the old code and on the new, then compare:

    python3 scripts/ingest_golden.py <out dir> [--at 2026-12-14T16:00:00Z] [--only name,name]
    diff -r <out dir before> <out dir after>

Nothing touches the network: fakes.install() swaps every fetch for a canned answer, and tests/conftest.py makes any
other connection fail at once (so a fetch that slips past the fakes shows up as a warning or a failed scenario).

The scenarios run about 70% of ingest.py and the unit tests 80% (81% together). Code neither reaches (the maintenance
commands discover, check-usgs, check-map, and a few fallbacks) is covered only by `python3 -m pyflakes`, which must
stay clean: it catches a name a moved function can no longer see.
"""
import json, os, shutil, subprocess, sys, tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
AT = "2026-12-14T16:00:00+00:00"

# name -> switches for tests/fakes.py (STATE), plus "runs": how many hourly runs in a row (an hour apart)
SCENARIOS = {
    "normal": {},
    "second_run": {"runs": 2},
    "olci": {"olci": True},
    "chl_down": {"chl_down": True},
    "kd_stale": {"kd": "stale"},
    "kd_copernicus": {"kd": "stale", "cmems": True},
    "usgs_down": {"usgs_down": True},
    "usgs_empty": {"wd_empty": True},
    "openmeteo_batch_fails": {"om_batch_fails": True},
    "boem_files": {"boem_files": True},
    "no_storm": {"storm": False},
    "sargassum": {"afai": True},
}


def one(name, out, at):
    """Child process: one scenario, clock stopped at `at`."""
    import datetime as dtm
    import logging
    base = dtm.datetime.fromisoformat(at)
    clock = {"t": base}

    class Frozen(dtm.datetime):
        @classmethod
        def now(cls, tz=None):
            t = clock["t"]
            return t if tz is None or tz is dtm.timezone.utc else t.astimezone(tz)

        @classmethod
        def utcnow(cls):
            return clock["t"].replace(tzinfo=None)

    dtm.datetime = Frozen               # before ingest and the fakes import it
    os.environ["INGEST_WORKERS"] = "1"   # one spot at a time, so the order is always the same
    sys.path[:0] = [ROOT, os.path.join(ROOT, "tests")]
    import conftest                      # noqa: F401  (blocks every network connection, as in the tests)
    work = tempfile.mkdtemp()
    os.chdir(work)
    import ingest, fakes                 # noqa: E401
    warnings = []

    class Keep(logging.Handler):
        def emit(self, rec):
            if rec.levelno >= logging.WARNING:
                warnings.append(f"{rec.levelname} {rec.getMessage()}")

    logging.getLogger().addHandler(Keep())
    logging.getLogger().setLevel(logging.INFO)
    sc = dict(SCENARIOS[name])
    runs = sc.pop("runs", 1)
    calls = []
    for i in range(runs):
        fakes.install(ingest)
        fakes.STATE.update(sc)
        for cache in ("_KD_FAILS", "_OM_PRE"):
            if hasattr(getattr(ingest, cache, None), "clear"):
                getattr(ingest, cache).clear()
        ingest.run_once()
        calls.append(dict(sorted(fakes.CALLS.items())))
        clock["t"] = clock["t"] + dtm.timedelta(hours=1)
    os.makedirs(out, exist_ok=True)
    import sqlite3
    found = [(d, f, work) for d, _, fs in os.walk(work) for f in fs]
    found += [(d, f, fakes.TMP) for d, _, fs in os.walk(fakes.TMP) for f in fs]   # the satellite caches
    for dirpath, f, top in sorted(found):
        if True:
            src = os.path.join(dirpath, f)
            rel = os.path.relpath(src, top) if top == work else os.path.join("_fakes_tmp", os.path.relpath(src, top))
            dst = os.path.join(out, rel)
            if f.endswith(".db"):          # a database file's bytes vary; its rows are what matter
                con = sqlite3.connect(src)
                with open(dst + ".sql", "w") as fh:
                    fh.write("\n".join(sorted(con.iterdump())) + "\n")
                con.close()
                continue
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            try:
                with open(src) as fh:
                    data = json.load(fh)
                with open(dst, "w") as fh:
                    json.dump(data, fh, indent=1, sort_keys=True)
                    fh.write("\n")
            except (ValueError, UnicodeDecodeError):
                shutil.copyfile(src, dst)
    with open(os.path.join(out, "_calls.json"), "w") as fh:
        json.dump(calls, fh, indent=1)
    with open(os.path.join(out, "_warnings.txt"), "w") as fh:
        fh.write("\n".join(warnings) + "\n")
    shutil.rmtree(work, ignore_errors=True)


def main(argv):
    if len(argv) >= 3 and argv[0] == "--one":
        return one(argv[1], argv[2], argv[3])
    args = list(argv)
    at, only = AT, None
    if "--at" in args:
        i = args.index("--at"); at = args[i + 1].replace("Z", "+00:00"); del args[i:i + 2]
    if "--only" in args:
        i = args.index("--only"); only = set(args[i + 1].split(",")); del args[i:i + 2]
    if len(args) != 1:
        print(__doc__); return 2
    out = os.path.abspath(args[0])
    shutil.rmtree(out, ignore_errors=True)
    os.makedirs(out)
    bad = 0
    for name in SCENARIOS:
        if only and name not in only:
            continue
        r = subprocess.run([sys.executable, os.path.abspath(__file__), "--one", name, os.path.join(out, name), at],
                           capture_output=True, text=True, timeout=900)
        n = sum(len(f) for _, _, f in os.walk(os.path.join(out, name)))
        print(f"{name:24s} {'ok' if r.returncode == 0 else 'FAILED'}  {n} files")
        if r.returncode:
            bad += 1
            print(r.stderr[-3000:])
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
