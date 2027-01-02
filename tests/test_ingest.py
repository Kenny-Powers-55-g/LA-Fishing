"""Offline tests for ingest.py. Every network call is answered by tests/fakes.py.

Run with:  python -m unittest discover -s tests -v
"""
import json, math, os, shutil, sys, tempfile, unittest
from datetime import datetime, timedelta, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
sys.path.insert(0, HERE)

import ingest   # noqa: E402
import fakes    # noqa: E402


class Conversions(unittest.TestCase):
    def test_salinity_of_seawater(self):
        # Standard seawater: 42.914 mS/cm at 15 C is 35 PSU
        self.assertAlmostEqual(ingest.psu(42.914, 15.0), 35.0, places=1)

    def test_fresh_water_is_zero(self):
        self.assertLess(ingest.psu(0.2, 20.0), 0.2)

    def test_visibility_drops_as_water_gets_murkier(self):
        clear, stained, muddy = (ingest.vis_from_kd490(k) for k in (0.1, 0.8, 3.0))
        self.assertGreater(clear, stained)
        self.assertGreater(stained, muddy)
        self.assertGreater(ingest.vis_from_turbidity(2), ingest.vis_from_turbidity(50))

    def test_clarity_labels_follow_visibility(self):
        self.assertEqual(ingest.clarity_from_vis(6), "Clear")
        self.assertEqual(ingest.clarity_from_vis(2), "Stained")
        self.assertEqual(ingest.clarity_from_vis(0.5), "Muddy")

    def test_tide_stage(self):
        t0 = fakes.now
        pts = [(t0 - ingest.timedelta(hours=3), 0.1, "L"), (t0 + ingest.timedelta(hours=3), 1.2, "H")]
        self.assertEqual(ingest.stage_at(pts, t0)[0], "Incoming")
        pts = [(t0 - ingest.timedelta(hours=3), 1.2, "H"), (t0 + ingest.timedelta(hours=3), 0.1, "L")]
        self.assertEqual(ingest.stage_at(pts, t0)[0], "Outgoing")

    def test_gauges_and_beaches(self):
        ids = {s["id"] for s in ingest.SPOTS}
        for sid in ingest.SPOT_GAUGES:
            self.assertIn(sid, ids, f"gauge listed for unknown spot {sid}")
        surf = [s for s in ingest.SPOTS if s.get("surf")]
        self.assertGreaterEqual(len(surf), 5)
        self.assertTrue(all(s["tide"] for s in surf), "beach spots need a tide station")

    def test_lake_elevation_and_oxygen(self):
        from datetime import datetime, timedelta, timezone
        t = datetime(2027, 3, 1, 12, tzinfo=timezone.utc)
        out = {}
        ingest.usgs_points("62615", [(t - timedelta(hours=6), 167.0), (t, 167.4)], out)
        ingest.usgs_points("00300", [(t, 3.2)], out)
        self.assertAlmostEqual(out["level_d6"][0], 0.4, places=3)
        self.assertEqual(out["do_mgl"][0], 3.2)

    def test_weak_tide_still_moves(self):
        # A 0.4 ft neap tide is Incoming mid-way, and Slack only near the turn
        from datetime import datetime, timedelta, timezone
        t0 = datetime(2027, 1, 10, 12, tzinfo=timezone.utc)
        pts = [(t0 - timedelta(hours=6), 0.2, "L"), (t0 + timedelta(hours=6), 0.6, "H")]
        self.assertEqual(ingest.stage_at(pts, t0)[0], "Incoming")
        self.assertEqual(ingest.stage_at(pts, t0 - timedelta(hours=5, minutes=45))[0], "Slack")


class OpenMeteoBatches(unittest.TestCase):
    """If a batch request fails, each spot still gets its weather by asking on its own."""

    def setUp(self):
        fakes.install(ingest)
        ingest._OM_PRE.clear()

    def tearDown(self):
        fakes.STATE.pop("om_batch_fails", None)
        ingest._OM_PRE.clear()

    def test_batch_answer_is_shared_out_in_order(self):
        spots = [s for s in ingest.SPOTS][:3]
        ingest.prefetch_open_meteo(spots)
        for s in spots:
            self.assertIsNotNone(ingest._om_prefetched("wx", s["lat"], s["lon"]), s["id"])
        self.assertIsNotNone(ingest.weather(spots[0]["lat"], spots[0]["lon"]))
        self.assertFalse(fakes.CALLS.get("om-wx-single"))

    def test_failed_batch_falls_back_to_one_request_per_spot(self):
        fakes.STATE["om_batch_fails"] = True
        spots = ingest.SPOTS[:3]
        ingest.prefetch_open_meteo(spots)
        self.assertEqual(fakes.CALLS.get("om-wx-batch-failed"), 1)
        self.assertIsNone(ingest._om_prefetched("wx", spots[0]["lat"], spots[0]["lon"]))
        w = ingest.weather(spots[0]["lat"], spots[0]["lon"])
        self.assertIsNotNone(w)
        self.assertEqual(fakes.CALLS.get("om-wx-single"), 1)

    def test_weather_has_daily_wind_and_pressure_by_louisiana_date(self):
        # Speckled trout's score compares the day's mean wind with the week before and its pressure with the day
        # before, so the summary must cover the whole hourly series (not the 48 h the rest keeps), by local date
        s = ingest.SPOTS[0]
        w = ingest.weather(s["lat"], s["lon"])
        days = w["days"]
        self.assertGreaterEqual(len(days), 8)
        dates = [d[0] for d in days]
        self.assertEqual(dates, sorted(dates))
        full = [d for d in days if d[1] is not None]
        self.assertGreaterEqual(len(full), 7)
        self.assertTrue(all(d[2] is not None for d in full))
        self.assertTrue(all(isinstance(d[1], float) and 3 < d[1] < 13 for d in full))

    def test_day_summary_needs_most_of_the_day_and_uses_local_dates(self):
        from datetime import datetime, timedelta, timezone
        t0 = datetime(2027, 7, 1, 5, tzinfo=timezone.utc)          # midnight in Louisiana (CDT)
        times = [t0 + timedelta(hours=h) for h in range(30)]
        H = {"wind_speed_10m": [10.0] * 24 + [20.0] * 6, "pressure_msl": [1010.0 + h for h in range(30)]}
        H["wind_speed_10m"][7] = 16.0                                 # one gusty hour: the day's highest wind
        H["temperature_2m"] = [40.0] * 30
        H["temperature_2m"][6] = 27.4                                 # the night's low: a hard freeze
        days = ingest.day_summary(times, H)
        self.assertEqual(days[0], ["2027-07-01", round((23 * 10 + 16) / 24, 1), round(1010 + 11.5, 1), 16.0, 27.4])
        self.assertEqual(days[1], ["2027-07-02", None, None, None, None])      # only 6 hours: no mean, no highest, no low
        self.assertIsNone(ingest.day_summary(times, {k: v for k, v in H.items() if k != "temperature_2m"})[0][4])
        H["wind_speed_10m"][7] = 10.0
        H["wind_speed_10m"][3] = None
        self.assertEqual(ingest.day_summary(times, H)[0][1], 10.0)  # one missing hour still counts as a day

    def test_usgs_key_with_stray_line_breaks_is_trimmed(self):
        import importlib, os as _os
        old = _os.environ.get("USGS_API_KEY")
        _os.environ["USGS_API_KEY"] = "abc123\n\n"
        try:
            fresh = importlib.reload(ingest)
            self.assertEqual(fresh.USGS_KEY, "abc123")
        finally:
            if old is None:
                _os.environ.pop("USGS_API_KEY", None)
            else:
                _os.environ["USGS_API_KEY"] = old
            importlib.reload(ingest)
            fakes.install(ingest)


class SatelliteKept(unittest.TestCase):
    """NOAA's satellite servers go down for hours at a time: readings are kept between runs in the station cache,
    reused for a few hours without asking again, and stand in when no server answers."""

    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        self.saved_cache = ingest.STATION_CACHE
        ingest.STATION_CACHE = os.path.join(self.tmp, "stations_cache.json")
        fakes.install(ingest)
        fakes.STATE["sstssh"] = True
        ingest._KD_FAILS.clear(); ingest._CM.clear(); ingest._GULF_SLA.clear(); ingest._KEPT_SEEN.clear()

    def tearDown(self):
        for k in ("sstssh", "sat_down", "newest"):
            fakes.STATE.pop(k, None)
        ingest._GULF_SLA.clear(); ingest._KD_FAILS.clear(); ingest._CM.clear()
        ingest.STATION_CACHE = self.saved_cache
        shutil.rmtree(self.tmp, ignore_errors=True)

    def next_run(self, cache, hours_later):
        """The cache a later run starts with: only the kept readings, fetched `hours_later` hours earlier."""
        kept = json.loads(json.dumps(cache["satkept"]))
        for e in kept.values():
            e["at"] = (ingest.parse_iso(e["at"]) - timedelta(hours=hours_later)).isoformat()
        ingest._GULF_SLA.clear()
        return {"satkept": kept}

    def test_recent_reading_is_used_without_asking_again(self):
        c1 = {}
        first = ingest.sat_sst(28.5, -90.0, c1, keep=True)
        self.assertIsNotNone(first)
        self.assertEqual(fakes.CALLS.get("sst"), 1)
        again = ingest.sat_sst(28.5, -90.0, self.next_run(c1, 1), keep=True)
        self.assertEqual(again, first)
        self.assertEqual(fakes.CALLS.get("sst"), 1)                  # an hour later: not asked again
        fakes.STATE["newest"] = fakes.now.strftime("%Y-%m-%dT12:00:00Z")
        ingest.sat_sst(28.5, -90.0, self.next_run(c1, ingest.SAT_REFRESH_H + 1), keep=True)
        self.assertEqual(fakes.CALLS.get("sst"), 2)                  # older, and a newer image out: asked again

    def test_same_image_is_not_asked_for_again(self):
        c1 = {}
        first = ingest.sat_sst(28.5, -90.0, c1, keep=True)
        ingest.sat_ssh_edge(28.5, -90.0, c1, keep=True)
        self.assertEqual((fakes.CALLS.get("sst"), fakes.CALLS.get("sla")), (1, 1))
        c2 = self.next_run(c1, ingest.SAT_REFRESH_H + 2)              # past the 3 hours, same image on the server
        self.assertEqual(ingest.sat_sst(28.5, -90.0, c2, keep=True), first)
        ingest.sat_sst(28.6, -90.1, c2, keep=True)                    # another spot in the same cell
        ingest.sat_ssh_edge(28.5, -90.0, c2, keep=True)
        self.assertEqual((fakes.CALLS.get("sst"), fakes.CALLS.get("sla")), (1, 1))   # not asked again
        self.assertEqual(fakes.CALLS.get("newest"), 2)                # one question per dataset
        fakes.STATE["newest"] = fakes.now.strftime("%Y-%m-%dT12:00:00Z")
        ingest.sat_sst(28.5, -90.0, self.next_run(c1, ingest.SAT_REFRESH_H + 2), keep=True)
        self.assertEqual(fakes.CALLS.get("sst"), 2)                   # a newer image: asked again
        fakes.STATE.pop("newest")
        ingest.sat_sst(28.5, -90.0, self.next_run(c1, ingest.SAT_SAME_IMAGE_H + 1), keep=True)
        self.assertEqual(fakes.CALLS.get("sst"), 3)                   # a day old: asked again whatever the server says

    def test_servers_down_use_the_kept_readings(self):
        c1, now = {}, datetime.now(timezone.utc)
        sst = ingest.sat_sst(28.5, -90.0, c1, keep=True)
        ssh = ingest.sat_ssh_edge(28.5, -90.0, c1, keep=True)
        gulf = ingest.gulf_mean_sla(c1)
        kd = ingest.sat_kd490(29.3, -90.0, c1, now, keep=True)
        self.assertTrue(sst and ssh and gulf is not None and kd)
        fakes.STATE["sat_down"] = True
        c2 = self.next_run(c1, 6)
        self.assertEqual(ingest.sat_sst(28.5, -90.0, c2, keep=True), sst)
        self.assertEqual(ingest.sat_ssh_edge(28.5, -90.0, c2, keep=True), ssh)
        self.assertEqual(ingest.gulf_mean_sla(c2), gulf)
        self.assertEqual(ingest.sat_kd490(29.3, -90.0, c2, now, keep=True), kd)   # image time back as a datetime
        self.assertGreater(fakes.CALLS.get("sat-down", 0), 0)       # the servers were asked first

    def test_health_check_asks_the_servers_themselves(self):
        c1, now = {}, datetime.now(timezone.utc)
        ingest.sat_sst(28.5, -90.0, c1, keep=True)
        ingest.sat_kd490(29.3, -90.0, c1, now, keep=True)
        fakes.STATE["sat_down"] = True
        c2 = self.next_run(c1, 6)
        self.assertIsNone(ingest.sat_sst(28.5, -90.0, c2))
        self.assertIsNone(ingest.sat_kd490(29.3, -90.0, c2, now))

    def test_whole_run_keeps_offshore_readings_through_an_outage(self):
        cwd = os.getcwd()
        os.chdir(self.tmp)
        try:
            ingest.run_once()
            with open("latest.json") as f:
                before = {s["id"]: s for s in json.load(f)["spots"]}
            with open(ingest.STATION_CACHE) as f:
                disk = json.load(f)
            self.assertIn("satkept", disk)                           # saved for the next run
            for e in disk["satkept"].values():
                e["at"] = (ingest.parse_iso(e["at"]) - timedelta(hours=6)).isoformat()
            with open(ingest.STATION_CACHE, "w") as f:
                json.dump(disk, f)
            fakes.STATE["sat_down"] = True
            ingest._GULF_SLA.clear(); ingest._KD_FAILS.clear(); ingest._CM.clear()
            ingest.run_once()
            with open("latest.json") as f:
                after = {s["id"]: s for s in json.load(f)["spots"]}
        finally:
            os.chdir(cwd)
        off = [i for i, s in before.items() if s["conditions"].get("ssh_edge") is not None]
        self.assertTrue(off)
        for i in off:
            for k in ("ssh_edge", "ssh_anom", "ssat", "sbreak"):
                self.assertEqual(after[i]["conditions"].get(k), before[i]["conditions"].get(k), (i, k))
            self.assertNotIn("ssh_edge", after[i]["quality"]["missing"])
        withsal = [s for s in after.values() if s["zone"] == "inshore" and isinstance(s["conditions"].get("sal"), (int, float))]
        self.assertTrue(withsal)
        for s in withsal:                                               # daily salinity reaches the page
            self.assertEqual(len(s["saldays"]), ingest.SAL_DAYS)
            self.assertIsNotNone(s["saldays"][-1][1])
        self.assertTrue(all(len(d) == 5 for s in after.values() for d in (s.get("wxdays") or [])))
        va, vb = after["barat"]["quality"]["sources"]["vis"], before["barat"]["quality"]["sources"]["vis"]
        self.assertEqual((va["source"], va["method"]), (vb["source"], vb["method"]))   # age_min moves with the clock


class BloscReader(unittest.TestCase):
    """The standard-library reader for Copernicus Marine's Blosc/LZ4 Zarr chunks."""
    # 600 floats (i % 37 * 0.01 + 0.05), compressed by the Blosc library with LZ4 and byte shuffle
    FRAME = bytes.fromhex(
        "020121046009000060090000d60000001400000032000000ff16cd90290aecccae90b829990a7beb5ccc3dae1e8fffb87129e19a52"
        "0ac37b33eca45c15cd852500ffff1d500aecccae9032000000ff16ccc25cd751cc47c21e5c99d714518fcc0a4785c2ff1e3d5c7a99"
        "b8d7f5143351708faecceb2500ffff1d50d751cc47c232000000ff164c758fa3b8cce1f5050f19232e38424c57616b757f858a8f94"
        "999ea3a8aeb3b8bdc2c7ccd12500ffff1d50a3b8cce1f51c000000133d01001f3e0100090324001f3d2400090f2500fff8503d3d3d3d3d")

    def test_lz4_with_shuffle(self):
        got = ingest.floats_le(ingest.blosc_decode(self.FRAME))
        self.assertEqual(len(got), 600)
        for i, v in enumerate(got):
            self.assertAlmostEqual(v, i % 37 * 0.01 + 0.05, places=5)

    def test_stored_frame_and_bad_input(self):
        import struct
        raw = struct.pack("<3f", 1.5, -999.0, 0.25)
        self.assertEqual(ingest.floats_le(ingest.blosc_decode(fakes.blosc_frame(raw))), (1.5, -999.0, 0.25))
        zstd = bytearray(self.FRAME); zstd[2] = 0x81          # another codec
        with self.assertRaises(ValueError):
            ingest.blosc_decode(bytes(zstd))
        with self.assertRaises(ValueError):
            ingest.blosc_decode(self.FRAME[:100])             # cut short


class SatellitePhoto(unittest.TestCase):
    """The map's 30 m satellite photo layer: the hourly job scores recent Landsat / Sentinel-2 passes for clear and
    cloudy coast and publishes which to stack (ocean.json "photo")."""

    def setUp(self):
        fakes.install(ingest)

    def tearDown(self):
        fakes.STATE.pop("gibs", None)

    def test_png_decoder_every_filter(self):
        px = lambda x, y: ((x * 37 + y * 11) % 256, (x * y) % 256, (200 - x * 3) % 256, 255 if (x + y) % 5 else 0)
        data = fakes.png(19, 10, px, filters=(0, 1, 2, 3, 4))
        w, h, rows = ingest.png_rgba(data)
        self.assertEqual((w, h), (19, 10))
        for y in range(h):
            self.assertEqual(bytes(rows[y]), bytes(b for x in range(w) for b in px(x, y)), y)
        with self.assertRaises(ValueError):
            ingest.png_rgba(b"not a png")

    def test_clear_and_cloud_shares(self):
        # left quarter cloud (white), next quarter muddy water, right half no imagery
        tile = fakes.png(64, 64, lambda x, y: ((240, 240, 240, 255) if x < 16 else (90, 80, 50, 255)) if x < 32 else (0, 0, 0, 0))
        clear, cloud = ingest.tile_scores(tile)
        self.assertAlmostEqual(clear, 0.25, places=2)
        self.assertAlmostEqual(cloud, 0.25, places=2)

    def test_stack_prefers_clear_coverage_over_newest_scraps(self):
        today = datetime(2026, 12, 15).date()
        t = lambda *c: [[v, 0.0] for v in c] + [[0.0, 0.0]] * (len(ingest.PHOTO_TILES) - len(c))
        passes = [{"date": "2026-12-13", "clear": 0.01, "cloud": 0.3, "tiles": t(0.04, 0.02)},     # newest: a cloudy scrap
                  {"date": "2026-12-11", "clear": 0.3, "cloud": 0.0, "tiles": t(1.0, 1.0)},
                  {"date": "2026-12-10", "clear": 0.3, "cloud": 0.0, "tiles": t(0.9, 0.9)},       # same ground, older
                  {"date": "2026-12-08", "clear": 0.2, "cloud": 0.1, "tiles": t(0, 0, 0.8, 0.8)}]
        for p in passes:
            p["clear"] = sum(c for c, _ in p["tiles"]) / len(p["tiles"])
        st = ingest.pick_stack(passes, today)
        self.assertEqual(sorted(st), [1, 3])                  # the scrap and the duplicate are left out
        self.assertEqual(st[0], 3)                            # the cloudier pass at the bottom

    def test_hourly_job_and_refresh(self):
        fakes.STATE["gibs"] = True
        now, cache = datetime.now(timezone.utc), {}
        out = ingest.photo_passes(now, cache)
        n = len(ingest.PHOTO_SRC) * ingest.PHOTO_DAYS * len(ingest.PHOTO_TILES)
        self.assertEqual(fakes.CALLS["gibs"], n)
        self.assertEqual([(p["who"], p["date"]) for p in out["passes"]],
                         [("Landsat", (now - timedelta(days=1)).date().isoformat()),
                          ("Sentinel-2", (now - timedelta(days=2)).date().isoformat())])
        self.assertEqual(out["passes"][1]["clear"], 1.0)
        self.assertEqual(out["passes"][0]["cloud"], 0.125)
        self.assertEqual([out["passes"][i]["who"] for i in out["stack"]], ["Sentinel-2"])   # covers it all already
        self.assertIs(ingest.photo_passes(now + timedelta(hours=1), cache), out)            # not asked again yet
        self.assertEqual(fakes.CALLS["gibs"], n)
        later = now + timedelta(hours=ingest.PHOTO_REFRESH_H)
        ingest.photo_passes(later, cache)    # later: only the newest PHOTO_RECHECK_D days are scored again (a day that
        # starts after midnight is one of them, and the older days are already known)
        self.assertEqual(fakes.CALLS["gibs"], n + len(ingest.PHOTO_SRC) * ingest.PHOTO_RECHECK_D * len(ingest.PHOTO_TILES))

    def test_gibs_down_keeps_the_last_list(self):
        now = datetime.now(timezone.utc)
        old = {"checked": (now - timedelta(hours=8)).isoformat(), "all": [], "passes": [{"date": "x"}], "stack": [0]}
        with self.assertLogs(ingest.log, "WARNING"):
            self.assertIs(ingest.photo_passes(now, {"photo": old}), old)

    def test_whole_run_publishes_it(self):
        fakes.STATE["gibs"] = True
        d = tempfile.mkdtemp(); cwd = os.getcwd(); os.chdir(d)
        saved = ingest.STATION_CACHE
        ingest.STATION_CACHE = os.path.join(d, "stations_cache.json")
        try:
            ingest.run_once()
            with open(ingest.OCEAN) as f:
                ph = json.load(f)["photo"]
            with open(ingest.STATION_CACHE) as f:
                self.assertIn("photo", json.load(f))         # scores kept for the next run
        finally:
            os.chdir(cwd); ingest.STATION_CACHE = saved; shutil.rmtree(d, ignore_errors=True)
        self.assertEqual(set(ph), {"checked", "stack", "passes"})
        self.assertEqual(set(ph["passes"][0]), {"id", "who", "date", "clear", "cloud"})   # no per-tile scores


class CopernicusClarity(unittest.TestCase):
    """Offshore water clarity from Copernicus Marine's gap-free product, once NOAA's Kd490 is stale."""

    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        self.saved_cache = ingest.STATION_CACHE
        ingest.STATION_CACHE = os.path.join(self.tmp, "stations_cache.json")
        fakes.install(ingest)
        fakes.STATE["cmems"] = True
        ingest._KD_FAILS.clear(); ingest._CM.clear(); ingest._KEPT_SEEN.clear()

    def tearDown(self):
        fakes.STATE.pop("cmems", None)
        fakes.STATE["kd"] = "fresh"
        ingest._KD_FAILS.clear(); ingest._CM.clear()
        ingest.STATION_CACHE = self.saved_cache
        shutil.rmtree(self.tmp, ignore_errors=True)

    def test_old_noaa_sets_are_skipped_for_a_day(self):
        # Only the gap-filled sets answer, and their newest image is 15 days old: asked once, then skipped
        fakes.STATE["kd"] = "old"
        now, cache, dine = datetime.now(timezone.utc), {}, "kd:noaacwNPPN20S3AkdSCIDINEOF2kmDaily"
        fakes.CALLS.pop(dine, None)
        for lat in (29.1, 29.3, 29.5):
            self.assertIsNone(ingest.sat_kd490(lat, -90.0, cache, now, keep=True))
        self.assertEqual(fakes.CALLS[dine], 2)                 # the two addresses, once each
        self.assertEqual(len(cache["kdold"]), 2)
        cache2 = {"kdold": cache["kdold"]}                      # the next run, an hour later: still skipped
        ingest.sat_kd490(29.7, -90.0, cache2, now + timedelta(hours=1), keep=True)
        self.assertEqual(fakes.CALLS[dine], 2)
        cache3 = {"kdold": cache["kdold"]}                      # a day later: checked again
        ingest.sat_kd490(29.7, -90.0, cache3, now + timedelta(hours=25), keep=True)
        self.assertEqual(fakes.CALLS[dine], 4)
        fakes.STATE["kd"] = "stale"                             # a 9-day-old image is still usable: not skipped
        cache4 = {}
        ingest.sat_kd490(29.1, -90.0, cache4, now, keep=True)
        self.assertEqual(cache4.get("kdold"), {})

    def test_reading_and_downloads(self):
        now = datetime.now(timezone.utc)
        kd = ingest.sat_kd490_cmems(28.5, -90.6, {}, now)
        self.assertEqual((round(kd[0] * ingest.CMEMS_TO_VIIRS, 4), kd[1], kd[2]), (0.05, fakes.CM_NEWEST + timedelta(hours=12), ingest.CMEMS_LABEL))
        for s in [s for s in ingest.SPOTS if s.get("marine")]:
            self.assertIsNotNone(ingest.sat_kd490_cmems(s["lat"], s["lon"], {}, now), s["id"])
        self.assertEqual(fakes.CALLS["cmems-meta"], 2)        # the store's layout and newest day: once a run
        self.assertLessEqual(fakes.CALLS["cmems-chunk"], 4)  # time + two or three 10-degree chunks
        iy = 11 * 256                                        # first row of a chunk: land in the fake
        self.assertIsNone(ingest._cm_cell(9, iy, 8 * 256 + 10))
        self.assertEqual(round(ingest._cm_cell(9, iy + 1, 8 * 256 + 10), 4), 0.05)

    def test_store_down(self):
        fakes.STATE["cmems"] = False
        now = datetime.now(timezone.utc)
        with self.assertLogs(ingest.log, "WARNING"):
            self.assertIsNone(ingest.sat_kd490_cmems(28.5, -90.6, {}, now))
        self.assertIsNone(ingest.sat_kd490_cmems(28.0, -91.0, {}, now))
        self.assertEqual(fakes.CALLS["cmems-meta"], 1)        # not asked again this run

    def test_kept_reading_stands_in(self):
        now = datetime.now(timezone.utc)
        c1 = {}
        kd = ingest.sat_kd490_cmems(28.5, -90.6, c1, now, keep=True)
        kept = json.loads(json.dumps(c1["satkept"]))
        for e in kept.values():
            e["at"] = (ingest.parse_iso(e["at"]) - timedelta(hours=6)).isoformat()
        fakes.STATE["cmems"] = False; ingest._CM.clear()
        self.assertEqual(ingest.sat_kd490_cmems(28.5, -90.6, {"satkept": kept}, now, keep=True), kd)

    def test_whole_run_uses_it_offshore_only(self):
        """Offshore spots get it; inshore spots and the near-shore marine spots in CMEMS_SKIP don't."""
        fakes.STATE["kd"] = "stale"                          # NOAA: only a 9-day-old gap-filled image
        cwd = os.getcwd()
        os.chdir(self.tmp)
        try:
            ingest.run_once()
            with open("latest.json") as f:
                spots = {s["id"]: s for s in json.load(f)["spots"]}
        finally:
            os.chdir(cwd)
        for s in ingest.SPOTS:
            vis = spots[s["id"]]["quality"]["sources"].get("vis") or {}
            if s.get("marine") and s["id"] not in ingest.CMEMS_SKIP:
                self.assertIn("Copernicus", vis.get("source", ""), s["id"])
                self.assertEqual(vis["method"], "satellite")
                self.assertEqual(spots[s["id"]]["conditions"]["kd490"], round(0.05 / ingest.CMEMS_TO_VIIRS, 3))
            else:
                self.assertNotIn("Copernicus", vis.get("source", ""), s["id"])


class SatelliteAge(unittest.TestCase):
    """Satellite readings older than SAT_MAX_AGE_D (10 days) are left out."""

    def test_age_limit(self):
        now = datetime.now(timezone.utc)
        self.assertEqual(ingest.SAT_MAX_AGE_D, 10)
        self.assertTrue(ingest.sat_fresh("test", now - timedelta(days=9), now))
        self.assertTrue(ingest.sat_fresh("test", now - timedelta(days=10), now))
        self.assertFalse(ingest.sat_fresh("test", now - timedelta(days=10, hours=1), now))
        self.assertTrue(ingest.sat_fresh("test", None, now), "an undated reading is left to the caller")
        self.assertLessEqual(ingest.SARG_MAX_AGE_D, ingest.SAT_MAX_AGE_D)
        # Map layers (ocean.json) get the same limit, from their ISO time strings
        self.assertFalse(ingest._layer_fresh("test", (now - timedelta(days=12)).isoformat(), now))
        self.assertTrue(ingest._layer_fresh("test", (now - timedelta(days=2)).isoformat(), now))
        self.assertFalse(ingest._layer_fresh("test", "not a time", now))


class ChlorophyllPasses(unittest.TestCase):
    """Water colour comes from a composite of recent single VIIRS passes, kept between runs in chl_passes.json."""

    def setUp(self):
        fakes.install(ingest)
        fakes.STATE.pop("chl_down", None); fakes.STATE.pop("chl_days", None)
        self.now = datetime.now(timezone.utc)

    def tearDown(self):
        fakes.STATE.pop("chl_down", None); fakes.STATE.pop("chl_days", None)
        ingest._CHL_COMP.clear()

    def rerun(self):
        ingest._CHL_COMP.clear(); fakes.CALLS.clear()
        return ingest.chl_composite(self.now)

    def test_composite_fills_clouds_from_other_passes(self):
        c = ingest.chl_composite(self.now)
        self.assertEqual(fakes.CALLS.get("chl-times"), 2)
        self.assertEqual(fakes.CALLS.get("chl-pass"), 14, "7 passes from each satellite")
        self.assertEqual(c["sats"], ["NOAA-20", "NOAA-21"])
        self.assertEqual(c["lats"], sorted(c["lats"]))
        self.assertTrue(all(v is not None for row in c["val"] for v in row), "every cell clear in some pass")
        self.assertGreater(c["newest"], self.now - timedelta(days=1))
        self.assertIs(ingest.chl_composite(self.now), c, "worked out once per run")
        v, t = ingest.chl_near(c, 28.5, -89.5)
        self.assertTrue(0.1 < v < 2)
        self.assertGreater(ingest.parse_iso(t), self.now - timedelta(days=3))

    def test_kept_passes_are_not_fetched_again(self):
        ingest.chl_composite(self.now)
        self.assertTrue(os.path.exists(ingest.CHL_FILE))
        c = self.rerun()
        self.assertEqual(fakes.CALLS.get("chl-times"), 2)
        self.assertIsNone(fakes.CALLS.get("chl-pass"))
        self.assertIsNotNone(c)
        fakes.STATE["chl_days"] = (5, 4, 3, 2, 1, 0, -0.5)       # one new pass each
        self.rerun()
        self.assertEqual(fakes.CALLS.get("chl-pass"), 2)
        with open(ingest.CHL_FILE) as f:
            self.assertEqual(len(json.load(f)["passes"]), 14, "passes that left the list are dropped")

    def test_server_down_uses_kept_passes(self):
        ingest.chl_composite(self.now)
        fakes.STATE["chl_down"] = True
        c = self.rerun()
        self.assertIsNotNone(c)
        self.assertEqual(c["sats"], ["NOAA-20", "NOAA-21"])
        self.assertIsNotNone(ingest.chl_near(c, 28.5, -89.5))

    def test_old_passes_are_dropped(self):
        fakes.STATE["chl_days"] = (13, 12, 11, 3)
        ingest.chl_composite(self.now)
        self.assertEqual(fakes.CALLS.get("chl-pass"), 2, "only the 3-day-old pass from each satellite")
        fakes.STATE["chl_down"] = True
        self.now += timedelta(days=8)
        self.assertIsNone(self.rerun(), "kept passes age out too")
        self.assertIsNone(ingest.chl_near(None, 28.5, -89.5))

    def test_olci_first_viirs_as_backup(self):
        fakes.STATE["olci"] = True
        try:
            c = ingest.chl_best(self.now)
            self.assertEqual(c["sats"], ["Sentinel-3A", "Sentinel-3B"])
            self.assertEqual(fakes.CALLS.get("olci-pass"), 14, "7 days from each satellite")
            self.assertIsNone(fakes.CALLS.get("chl-pass"), "VIIRS not fetched while OLCI is current")
            self.assertTrue(os.path.exists(ingest.OLCI_FILE))
            v, _ = ingest.chl_near(c, 28.5, -89.5)
            self.assertTrue(0.1 < v < 2)
            # OLCI's server down and nothing kept: the VIIRS passes take over
            os.remove(ingest.OLCI_FILE); fakes.STATE["olci_down"] = True
            ingest._CHL_COMP.clear(); fakes.CALLS.clear()
            self.assertEqual(ingest.chl_best(self.now)["sats"], ["NOAA-20", "NOAA-21"])
        finally:
            fakes.STATE.pop("olci", None); fakes.STATE.pop("olci_down", None)

    def test_copernicus_is_the_last_backup_offshore_only(self):
        fakes.STATE["olci_down"] = fakes.STATE["chl_down"] = True
        fakes.STATE["cmems"] = True
        try:
            c = ingest.chl_best(self.now)
            self.assertEqual(c["src"], "cm")
            self.assertEqual(c["lats"], sorted(c["lats"]))
            self.assertAlmostEqual(c["lats"][0], 26.4, delta=1 / 24)
            self.assertAlmostEqual(c["lons"][-1], -87.4, delta=1 / 24)
            self.assertIs(ingest.chl_cmems(self.now), c, "worked out once per run")
            v, t, label = ingest.sat_chlorophyll(28.5, -89.5, {}, self.now, cm_ok=True)
            self.assertEqual((v, label), (0.05, ingest.CMEMS_CHL_LABEL))
            self.assertGreater(ingest.parse_iso(t), self.now - timedelta(days=2))
            # inshore (or near-coast) spots never take the Copernicus value
            got = ingest.sat_chlorophyll(29.3, -90.0, {}, self.now)
            self.assertTrue(got is None or got[2] != ingest.CMEMS_CHL_LABEL)
            # the map's colour lines use it too
            self.assertIs(ingest.chl_best(self.now), c)
            # store down as well: nothing
            ingest._CHL_COMP.clear(); ingest._CM.clear(); fakes.STATE["cmems"] = False
            self.assertIsNone(ingest.chl_best(self.now))
        finally:
            for k in ("olci_down", "chl_down", "cmems"):
                fakes.STATE.pop(k, None)
            ingest._CM.clear()

    def test_copernicus_fills_a_cloudy_week_offshore(self):
        fakes.STATE["olci"] = fakes.STATE["cmems"] = True
        try:
            comp = ingest.chl_best(self.now)
            self.assertEqual(comp["src"], "olci")
            for row in comp["val"]:                         # every cell near the spot clouded over all week
                row[:] = [None] * len(row)
            fakes.STATE["chl_down"] = True                  # and no VIIRS passes
            v = ingest.sat_chlorophyll(28.5, -89.5, {}, self.now, cm_ok=True)
            self.assertEqual(v[2], ingest.CMEMS_CHL_LABEL)
            # with OLCI clear at the spot, OLCI is used and Copernicus isn't fetched
            ingest._CHL_COMP.clear(); ingest._CM.clear(); fakes.CALLS.clear()
            v = ingest.sat_chlorophyll(28.5, -89.5, {}, self.now, cm_ok=True)
            self.assertEqual(v[2], ingest.OLCI_LABEL)
            self.assertIsNone(fakes.CALLS.get("cmems-meta"))
        finally:
            for k in ("olci", "cmems", "chl_down"):
                fakes.STATE.pop(k, None)
            ingest._CM.clear()

    def test_near_takes_the_median_and_widens_once(self):
        t0, t1 = self.now - timedelta(days=2), self.now - timedelta(days=1)
        c = {"lats": [28.44, 28.5, 28.56], "lons": [-89.56, -89.5, -89.44],
             "val": [[None, 0.2, None], [0.3, 0.9, 0.4], [None, None, None]],
             "t": [[None, t0, None], [t1, t0, t0], [None, None, None]]}
        v, t = ingest.chl_near(c, 28.5, -89.5)
        self.assertEqual(v, 0.4, "median of 0.2, 0.3, 0.4, 0.9 (upper middle)")
        self.assertEqual(t, t1.isoformat(), "time of the newest cell used")
        self.assertEqual(ingest.chl_near(c, 28.5, -89.5, reach=(0.01,))[0], 0.9)
        self.assertEqual(ingest.chl_near(c, 28.63, -89.5)[0], 0.4, "no clear cell within 0.07: widened to 0.14")
        self.assertIsNone(ingest.chl_near(c, 29.5, -89.5))

    def test_spots_outside_the_box_use_the_old_datasets(self):
        self.assertIsNotNone(ingest.sat_chlorophyll(28.5, -89.5, {}, self.now))
        self.assertIsNotNone(fakes.CALLS.get("chl-pass"))


class GaugeTemperatureHold(unittest.TestCase):
    """A gauge that misses one run keeps its last water temperature (up to 6 hours) instead of the spot
    jumping to the air-temperature estimate for an hour."""

    def setUp(self):
        fakes.install(ingest)
        self.spot = next(s for s in ingest.SPOTS if s["id"] == "atch")    # a USGS-gauged spot in the fakes
        self.tmp = tempfile.mkdtemp(); self.cwd = os.getcwd(); os.chdir(self.tmp)

    def tearDown(self):
        fakes.STATE.pop("usgs_down", None)
        os.chdir(self.cwd); shutil.rmtree(self.tmp, ignore_errors=True)

    def src(self, r):
        return (r["quality"]["sources"] or {}).get("temp_f", {})

    def test_last_reading_stands_in_then_expires(self):
        cache = {}
        r1 = ingest.collect(self.spot, fakes.now, cache)
        first = self.src(r1)
        self.assertTrue(first["source"].startswith("usgs:"), first)
        self.assertIn(("wtemp", "atch"), cache)
        # Saved and read back between runs like the station lookups
        ingest.save_station_cache(cache)
        cache = {}
        ingest.hydrate_station_cache(cache, ingest.load_station_cache())
        self.assertIn(("wtemp", "atch"), cache)
        # Next run the gauge doesn't answer: its last reading is used, labelled, with its real age
        fakes.STATE["usgs_down"] = True
        r2 = ingest.collect(self.spot, fakes.now + timedelta(hours=1), cache)
        held = self.src(r2)
        self.assertTrue(held["source"].endswith("(last reading)"), held)
        self.assertGreaterEqual(held["age_min"], 60)
        self.assertEqual(r2["conditions"]["temp"], r1["conditions"]["temp"])
        self.assertNotIn("temp", r2["quality"].get("estimated") or [])
        # Seven hours on, still no gauge: too old to stand in, so the spot falls back as before
        r3 = ingest.collect(self.spot, fakes.now + timedelta(hours=7), cache)
        self.assertFalse(self.src(r3).get("source", "").endswith("(last reading)"), self.src(r3))


class AirTempLakes(unittest.TestCase):
    """Lakes marked "air_temp" don't borrow the nearest temperature gauge (a creek or a salt bay on other water)."""

    def setUp(self):
        fakes.install(ingest)
        self.tmp = tempfile.mkdtemp(); self.cwd = os.getcwd(); os.chdir(self.tmp)

    def tearDown(self):
        os.chdir(self.cwd); shutil.rmtree(self.tmp, ignore_errors=True)

    def run_spot(self, **extra):
        spot = dict(id="testlake", name="Test Lake", lat=30.1, lon=-91.6, water=[], tide=None, fresh=True, gauges=[], **extra)
        # A temperature gauge 5 miles away, already looked up this week
        cache = {("sites", "testlake", "00010"): [("07381515", 5.0)],
                 ("sitesd", "testlake", "00010"): ingest.datetime.now(ingest.UTC).date().isoformat()}
        r = ingest.collect(spot, fakes.now, cache)
        return r["quality"]["sources"]["temp_f"]["source"], cache

    def test_nearest_gauge_used_by_default(self):
        self.assertEqual(self.run_spot()[0], "usgs:07381515")

    def test_air_temp_lake_uses_the_estimate(self):
        src, cache = self.run_spot(air_temp=True)
        self.assertTrue(src.startswith("estimated from air temperature"), src)
        self.assertNotIn(("wtemp", "testlake"), cache)

    def test_air_temp_lake_ignores_a_held_gauge_reading(self):
        spot_cache_src, _ = self.run_spot()           # as before the flag: the gauge reading is kept for 6 h
        self.assertEqual(spot_cache_src, "usgs:07381515")
        spot = dict(id="testlake", name="Test Lake", lat=30.1, lon=-91.6, water=[], tide=None, fresh=True, gauges=[], air_temp=True)
        cache = {("wtemp", "testlake"): [66.0, fakes.now.isoformat(), "usgs:07381515"]}
        r = ingest.collect(spot, fakes.now + timedelta(hours=1), cache)
        self.assertTrue(r["quality"]["sources"]["temp_f"]["source"].startswith("estimated"), r["quality"]["sources"]["temp_f"])


class ForecastShape(unittest.TestCase):
    def test_ragged_series_are_caught(self):
        d = tempfile.mkdtemp(); cwd = os.getcwd(); os.chdir(d)
        try:
            now = datetime.now(timezone.utc).isoformat()
            spots = [{"id": f"s{i}", "conditions": {"temp": 70}, "quality": {"completeness": 1}} for i in range(20)]
            with open("latest.json", "w") as f:
                json.dump({"generated": now, "spots": spots}, f)
            fc = {"generated": now, "spots": {f"s{i}": {"start": now, "temp": [70] * 168, "wind": [5] * 168} for i in range(20)}}
            with open("forecast.json", "w") as f:
                json.dump(fc, f)
            self.assertFalse([p for p in ingest.validate("latest.json", min_spots=20) if "different lengths" in p])
            fc["spots"]["s3"]["wind"] = [5] * 100
            with open("forecast.json", "w") as f:
                json.dump(fc, f)
            self.assertTrue([p for p in ingest.validate("latest.json", min_spots=20) if "different lengths" in p and "s3" in p])
        finally:
            os.chdir(cwd); shutil.rmtree(d, ignore_errors=True)


class NoGaugeNearby(unittest.TestCase):
    """When the new USGS service says an area has no gauge, the old (retiring, slowed) one isn't asked,
    and the answer is remembered for a week, not forever, so a new gauge is still found later."""

    def setUp(self):
        fakes.install(ingest)
        fakes.STATE["wd_empty"] = True
        # the spot closest to the made-up gauge in tests/fakes.py (29.9 N, 91.0 W)
        self.spot = min(ingest.SPOTS, key=lambda s: ingest.miles(s["lat"], s["lon"], 29.9, -91.0))

    def tearDown(self):
        fakes.STATE.pop("wd_empty", None)

    def test_empty_answer_skips_old_service_and_is_remembered_for_a_week(self):
        cache = {}
        self.assertEqual(ingest.near_sites(self.spot, cache, "00010"), [])
        self.assertFalse(fakes.CALLS.get("legacy-site"), "the old USGS service should not be asked")
        self.assertEqual(fakes.CALLS.get("wd:latest-continuous"), 1)
        nokey = ("nosites", self.spot["id"], "00010")
        self.assertIn(nokey, cache)
        self.assertNotIn(("sites", self.spot["id"], "00010"), cache, "an empty list must not be kept forever")
        # Same week: not asked again
        self.assertEqual(ingest.near_sites(self.spot, cache, "00010"), [])
        self.assertEqual(fakes.CALLS.get("wd:latest-continuous"), 1)
        # Saved and read back between runs like the other lookups
        d = tempfile.mkdtemp(); cwd = os.getcwd(); os.chdir(d)
        try:
            ingest.save_station_cache(cache)
            again = {}
            ingest.hydrate_station_cache(again, ingest.load_station_cache())
            self.assertEqual(again.get(nokey), cache[nokey])
        finally:
            os.chdir(cwd); shutil.rmtree(d, ignore_errors=True)
        # A week later: asked again, and a gauge that has appeared is found
        cache[nokey] = (datetime.now(timezone.utc).date() - timedelta(days=ingest.NO_SITES_RECHECK_D)).isoformat()
        fakes.STATE.pop("wd_empty")
        self.assertTrue(ingest.near_sites(self.spot, cache, "00010"))
        self.assertEqual(fakes.CALLS.get("wd:latest-continuous"), 2)


class GaugeListsRechecked(unittest.TestCase):
    """A spot's list of nearby USGS gauges is found again every week, so a gauge that stops reporting drops out
    (two dead gauges were asked every run until Dec 2026)."""

    def setUp(self):
        fakes.install(ingest)
        self.spot = min(ingest.SPOTS, key=lambda s: ingest.miles(s["lat"], s["lon"], 29.9, -91.0))
        self.key, self.dkey = ("sites", self.spot["id"], "00010"), ("sitesd", self.spot["id"], "00010")

    def tearDown(self):
        fakes.STATE.pop("usgs_down", None); fakes.STATE.pop("wd_empty", None)

    def test_old_list_gets_a_spread_date_then_is_redone(self):
        today = datetime.now(timezone.utc).date()
        cache = {self.key: [("301104089253400", 12)]}                 # saved before lists had dates
        got = ingest.near_sites(self.spot, cache, "00010")
        age = (today - datetime.fromisoformat(cache[self.dkey]).date()).days
        self.assertLess(age, ingest.SITES_RECHECK_D)
        self.assertEqual(got, [("301104089253400", 12)])               # kept until its week is up
        self.assertFalse(fakes.CALLS.get("wd:latest-continuous"))
        cache[self.dkey] = (today - timedelta(days=ingest.SITES_RECHECK_D)).isoformat()
        with self.assertLogs(ingest.log, "INFO") as lg:
            got = ingest.near_sites(self.spot, cache, "00010")
        self.assertEqual([s for s, _ in got], ["07381600"])            # only the gauge reporting now
        self.assertIn("301104089253400", "".join(lg.output))
        self.assertEqual(cache[self.dkey], today.isoformat())
        # saved and read back between runs
        d = tempfile.mkdtemp(); cwd = os.getcwd(); os.chdir(d)
        try:
            ingest.save_station_cache(cache)
            again = {}
            ingest.hydrate_station_cache(again, ingest.load_station_cache())
            self.assertEqual(again.get(self.dkey), today.isoformat())
        finally:
            os.chdir(cwd); shutil.rmtree(d, ignore_errors=True)

    def test_service_down_keeps_the_old_list(self):
        old = (datetime.now(timezone.utc).date() - timedelta(days=30)).isoformat()
        cache = {self.key: [("07381600", 5)], self.dkey: old}
        fakes.STATE["usgs_down"] = True
        self.assertEqual(ingest.near_sites(self.spot, cache, "00010"), [("07381600", 5)])
        self.assertEqual(cache[self.dkey], old)                        # tried again next run
        self.assertFalse(fakes.CALLS.get("legacy-site"))

    def test_area_with_no_gauges_left(self):
        old = (datetime.now(timezone.utc).date() - timedelta(days=8)).isoformat()
        cache = {self.key: [("301324090382400", 9)], self.dkey: old}
        fakes.STATE["wd_empty"] = True
        self.assertEqual(ingest.near_sites(self.spot, cache, "00010"), [])
        self.assertNotIn(self.key, cache)
        self.assertIn(("nosites", self.spot["id"], "00010"), cache)


class MarineForecastFolders(unittest.TestCase):
    """Offshore zones are in the offshore folder: the "not found" from the coastal folder isn't logged."""

    def test_no_warning_when_the_second_folder_has_it(self):
        fakes.install(ingest)
        saved = ingest.get_text
        seen = []
        def text(url, params=None, quiet_404=False):
            seen.append((url, quiet_404))
            return "FZNT24 KNHC\nGMZ041-151515-\nSW Louisiana Offshore Waters-\n.TONIGHT...NW winds 20 kt.\n$$" if "/offshore/" in url else None
        ingest.get_text = text
        try:
            with self.assertNoLogs(ingest.log, "WARNING"):
                fc = ingest.marine_forecast("GMZ041", {})
            self.assertEqual(fc["periods"][0]["name"], "Tonight")
            self.assertTrue(all(q for _, q in seen))
            with self.assertLogs(ingest.log, "WARNING"):
                self.assertIsNone(ingest.marine_forecast("GMZ999", {}))
        finally:
            ingest.get_text = saved

    def test_offshore_warning_headline_becomes_an_alert(self):
        fakes.install(ingest)
        saved = ingest.get_text
        ingest.get_text = lambda url, params=None, quiet_404=False: (
            "FZNT24 KNHC\n233 PM EST Wed Dec 23 2026\nGMZ056-240745-\nN Central Gulf Offshore Waters-\n233 PM EST Wed Dec 23 2026\n\n"
            "...GALE WARNING...\n\n.TONIGHT...W winds 25 to 30 kt.\n$$") if "/offshore/" in url else None
        try:
            fc = ingest.marine_forecast("GMZ056", {})
        finally:
            ingest.get_text = saved
        self.assertEqual(fc["issued"], "233 PM EST Wed Dec 23 2026")
        res = [{"mzone": "GMZ056", "alerts": []}, {"mzone": "GMZ056", "alerts": None},
               {"mzone": "GMZ553", "alerts": []}]
        marine = {"GMZ056": fc, "GMZ553": dict(fc, zone="GMZ553")}
        ingest.offshore_warnings(res, marine)
        ingest.offshore_warnings(res, marine)                 # never added twice
        self.assertEqual([a["event"] for a in res[0]["alerts"]], ["Gale Warning"])
        self.assertEqual([a["event"] for a in res[1]["alerts"]], ["Gale Warning"])
        self.assertEqual(res[2]["alerts"], [])                # coastal zones: the alert feed has them


class KeepLastLines(unittest.TestCase):
    """A map layer NOAA didn't answer for stays as it was in the last file, with its own date, for up to 10 days."""

    def test_fills_only_missing_and_young_layers(self):
        from oc_ingest.features import keep_last_lines
        now = datetime(2027, 1, 1, 17, tzinfo=timezone.utc)
        cwd, tmp = os.getcwd(), tempfile.mkdtemp()
        os.chdir(tmp)
        try:
            self.assertEqual(keep_last_lines({"generated": "x"}, now), {"generated": "x"})        # no last file
            with open("ocean.prev.json", "w") as f:
                json.dump({"sst_breaks": {"time": "2026-12-31T12:00:00Z", "lines": [1]}, "color_lines": {"time": "2026-12-01T12:00:00Z"},
                           "ssh": {"time": "2026-12-30T00:00:00Z", "warm": ["old"]}, "photo": {"time": "2026-12-31T12:00:00Z"}}, f)
            out = keep_last_lines({"ssh": {"time": "2026-12-31T00:00:00Z", "warm": ["new"]}}, now)
        finally:
            os.chdir(cwd)
            shutil.rmtree(tmp)
        self.assertEqual(out["sst_breaks"]["lines"], [1])
        self.assertEqual(out["ssh"]["warm"], ["new"])
        self.assertNotIn("color_lines", out)               # a month old
        self.assertNotIn("photo", out)

class FullRun(unittest.TestCase):
    """Runs the whole pipeline once against canned data and checks what the page will read."""

    @classmethod
    def setUpClass(cls):
        cls.cwd = os.getcwd()
        cls.tmp = tempfile.mkdtemp()
        os.chdir(cls.tmp)
        fakes.install(ingest)
        ingest._KD_FAILS.clear(); ingest._CM.clear()
        ingest.run_once()
        with open("latest.json") as f:
            cls.latest_text = f.read()
            cls.latest = json.loads(cls.latest_text)
        with open("forecast.json") as f:
            cls.forecast = json.load(f)
        cls.spots = {s["id"]: s for s in cls.latest["spots"]}

    @classmethod
    def tearDownClass(cls):
        os.chdir(cls.cwd)
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def test_every_spot_is_written(self):
        self.assertEqual(len(self.latest["spots"]), len(ingest.SPOTS))

    def test_output_passes_validation(self):
        self.assertEqual(ingest.validate("latest.json"), [])

    def test_core_readings_present(self):
        c = self.spots["barat"]["conditions"]
        for k in ("temp", "wind", "pres", "tide", "sal", "clar", "vis"):
            self.assertIsNotNone(c[k], k)

    def test_open_meteo_is_asked_in_batches(self):
        # A few requests for all spots instead of one each (fewer connections to time out)
        n_wx = len({(s["lat"], s["lon"]) for s in ingest.SPOTS})
        n_mar = len({(s["lat"], s["lon"]) for s in ingest.SPOTS if s.get("marine")})
        self.assertEqual(fakes.CALLS.get("om-wx-batch"), -(-n_wx // ingest.OM_BATCH))
        self.assertEqual(fakes.CALLS.get("om-mar-batch"), -(-n_mar // ingest.OM_BATCH))
        self.assertFalse(fakes.CALLS.get("om-wx-single"), "no spot should need its own weather request")
        self.assertFalse(fakes.CALLS.get("om-mar-single"), "no spot should need its own marine request")
        self.assertIsNotNone(self.spots["barat"]["conditions"]["wind"])

    def test_usgs_uses_new_api_with_key(self):
        self.assertIn("wd:continuous", fakes.CALLS)
        self.assertNotIn("legacy-usgs", fakes.CALLS)
        self.assertTrue(fakes.STATE["usgs_key_sent"])
        self.assertEqual(self.spots["atch"]["quality"]["sources"]["temp_f"]["source"], "usgs:07381515")

    def test_rivers_and_spillway_watch(self):
        r = self.latest["rivers"]
        self.assertEqual(r["miss"]["lid"], "NORL1")
        self.assertTrue(r["miss"]["spillway_watch"])
        self.assertIn("upstream", r["atch"])
        self.assertEqual(self.spots["pont"]["conditions"]["riv"]["trend"], "Rising")
        self.assertIsNone(self.spots["barat"]["conditions"]["riv"])

    def test_alerts_come_from_one_request(self):
        self.assertEqual(fakes.CALLS.get("alerts-batch"), 1)
        self.assertFalse(fakes.CALLS.get("nws-point"), "no spot should need its own alerts request")
        ev = lambda i: [a["event"] for a in self.spots[i]["alerts"]]
        self.assertEqual(ev("barat"), ["Small Craft Advisory"])           # listed zone, no shape
        self.assertEqual(ev("off40"), ["Special Marine Warning"])         # inside the warning's shape
        self.assertNotIn("Tornado Warning", [a["event"] for s in self.spots.values() for a in s["alerts"] or []])

    def test_tide_predictions_kept(self):
        disk = ingest.load_station_cache()
        self.assertTrue(any(k.startswith("hilo|") for k in disk.get("tidepred", {})))
        self.assertTrue(any(k.startswith("six|") for k in disk.get("tidepred", {})))

    def test_water_level_vs_tide_table(self):
        self.assertAlmostEqual(self.spots["barat"]["conditions"]["wl_anom"], 0.65, places=2)
        self.assertIn("wl_anom", self.spots["atch"]["quality"]["not_applicable"])

    def test_offshore_depths(self):
        self.assertEqual(self.spots["midlump"]["depth_ft"], 206)
        self.assertEqual(self.spots["midlump"]["depth_src"], "published")
        self.assertEqual(self.spots["bullwinkle"]["depth_src"], "NOAA NCEI bathymetry")
        # inshore water never gets a single-point model lookup; Barataria gets its sampled area depth and range
        self.assertEqual((self.spots["barat"]["depth_src"], self.spots["barat"]["depth_range"]), ("area published", "3-13"))

    def test_tides_reach_back_to_the_last_high_or_low(self):
        # a daily tide's highs and lows are 14-17 h apart: the one before now must still be in the list
        t = [ingest.parse_iso(x["t"]) for x in self.spots["barat"]["tides"]]
        now = ingest.parse_iso(self.latest["generated"])
        self.assertTrue(any(now - timedelta(hours=18) <= x < now - timedelta(hours=7) for x in t), t[:3])
        self.assertTrue(all(x >= now - timedelta(hours=18) for x in t))
        self.assertEqual(self.spots["barat"]["tide_st"], "8761724")

    def test_tide_stations_and_hourly_curves(self):
        st = {s["id"]: s for s in self.latest["tidestations"]}
        self.assertIn("8761724", st)
        self.assertIn("8761819", st)                                   # Hackberry Bay: no spot uses it, but it's listed
        for s in st.values():
            self.assertEqual(set(s), {"id", "name", "lat", "lon", "kind", "basin", "c"})
        self.assertTrue(st["8761899"]["basin"])                        # Lafitte
        self.assertAlmostEqual(st["8761305"]["c"], 0.67, places=2)     # Shell Beach: its MLLW is below VDatum's
        self.assertIsNone(st["8761724"]["c"])                          # Grand Isle: no NAVD88 datum
        cv = self.latest["tidecurves"]
        self.assertNotIn("8760172", cv)                                # subordinate: highs and lows only
        now = ingest.parse_iso(self.latest["generated"])
        g = cv["8761724"]
        self.assertEqual(len(g["v"]), min(72, 91 - now.hour))          # 72, or to 72 h after the UTC day's start
        self.assertEqual(ingest.parse_iso(g["t0"]), now.replace(minute=0, second=0, microsecond=0) - timedelta(hours=18))
        self.assertTrue(all(isinstance(v, int) for v in g["v"]))
        self.assertEqual(set(cv), {i for i, s in st.items() if s["kind"] == "harmonic"})
        # each curve's values on one line; the rest still indented as before
        line = next(x for x in self.latest_text.splitlines() if x.strip().startswith('"v": [') and str(g["v"][5]) in x)
        self.assertEqual(json.loads(line.strip()[5:].rstrip(",")), g["v"])
        self.assertIn('\n  "generated": ', self.latest_text)
        self.assertIn('\n  "tidecurves": {\n    "', self.latest_text)
        self.assertNotIn("@@tidecurve", self.latest_text)

    def test_tides_and_forecast(self):
        self.assertTrue(self.spots["barat"]["tides"])
        f = self.forecast["spots"]["barat"]
        self.assertEqual(len(f["wind"]), 168)

    def test_wind_and_waves_forecast(self):
        f = self.forecast["spots"]["barat"]
        self.assertEqual(len(f["gust"]), 168)                # Open-Meteo gusts and direction for every spot
        self.assertEqual(len(f["wdir"]), 168)
        sea = f["sea"]                                       # NWS grid: wind, gusts, direction, waves
        self.assertEqual(sea["src"], "nws")
        self.assertEqual(sea["office"], "LIX")
        for k in ("wind", "gust", "dir", "wave", "per"):
            self.assertEqual(len(sea[k]), 168, k)
        self.assertEqual(sea["wind"][0], 12)                 # 20 km/h -> 12 mph, from a span that began earlier
        self.assertEqual(sea["wind"][3], 19)                 # 30 km/h -> 19 mph
        self.assertEqual(sea["gust"][0], 25)
        self.assertEqual(sea["dir"][0], 45)
        self.assertEqual(sea["wave"][0], 2.0)                # 0.6096 m -> 2.0 ft
        self.assertIsNone(sea["wave"][15])                   # the gap stays empty
        self.assertEqual(sea["wave"][30], 4.0)
        self.assertIsNone(sea["wave"][120])                  # past the last span

    def test_fog_forecast(self):
        f = self.forecast["spots"]["barat"]
        self.assertEqual(len(f["fog"]), 168)                 # miles, only when under 3; clear hours stay empty
        self.assertEqual(f["fog"][5:9], [0.12] * 4)          # 200 m of dense fog
        self.assertEqual(f["fog"][9], 0.62)
        self.assertIsNone(f["fog"][4])
        self.assertIsNone(f["fog"][10])

    def test_no_nws_grid_far_offshore(self):
        f = self.forecast["spots"]["off_deep"]
        self.assertNotIn("sea", f)                           # beyond the NWS grid: model forecast only
        self.assertEqual(len(f["wdir"]), 168)
        self.assertTrue(any(v is not None for v in f["wave"]))
        with open(ingest.STATION_CACHE) as fh:
            disk = json.load(fh)
        self.assertEqual(disk.get("ngrid|off_deep"), [])     # remembered, so it isn't asked again
        self.assertEqual(disk.get("ngrid|barat"), ["LIX", 70, 60])

    def test_grid_time_spans(self):
        self.assertEqual(ingest.iso_span("2026-11-19T09:00:00+00:00/PT3H")[1], 3)
        self.assertEqual(ingest.iso_span("2026-11-19T09:00:00+00:00/P1DT6H")[1], 30)
        self.assertEqual(ingest.iso_span("2026-11-19T09:00:00+00:00/P2D")[1], 48)
        self.assertIsNone(ingest.iso_span("nonsense"))
        start = ingest.parse_iso("2026-11-19T09:00:00+00:00")
        h = ingest.grid_hourly({"uom": "wmoUnit:furlongs", "values": [{"validTime": "2026-11-19T09:00:00+00:00/PT3H", "value": 1}]},
                               start, ingest._LEN_TO_FT, hours=6)
        self.assertEqual(h, [None] * 6)                      # unknown unit: no values rather than wrong ones

    def test_visibility_methods(self):
        self.assertEqual(self.spots["atch"]["quality"]["vis_method"], "turbidity gauge")
        self.assertTrue(self.spots["barat"]["quality"]["vis_method"].startswith("satellite"))

    def test_history_written(self):
        with open("history.json") as f:
            h = json.load(f)
        self.assertEqual(len(h["t"]), 1)
        self.assertEqual(len(h["spots"]["barat"]["temp"]), 1)
        self.assertIn("miss", h["rivers"])

    def test_sargassum_weedline(self):
        with open("ocean.json") as f:
            o = json.load(f)
        sg = o["sargassum"]
        self.assertTrue(sg["patches"])
        self.assertTrue(all(27.3 < la < 27.9 and -91.6 < lo < -89.4 for la, lo, n in sg["patches"]))
        self.assertLessEqual(self.spots["off90"]["conditions"]["weed"], 20)          # 27.8 N, about 14 mi from the line
        self.assertGreater(self.spots["off_west40"]["conditions"]["weed"], 50)
        self.assertIsNone(self.spots["barat"]["conditions"]["weed"])                 # inshore
        self.assertIn("weed", self.spots["barat"]["quality"]["not_applicable"])
        m = sg["map"]                                                                # what the Weedlines layer draws
        self.assertEqual(m["time"], sg["time"])
        for r in m["marks"]:
            for k in range(0, len(r), 3):
                self.assertTrue(27.3 < m["lat0"] + r[k] * m["step"][0] < 27.9)
        self.assertTrue(m["marks"])
        self.assertLessEqual(self.spots["off90"]["quality"]["sources"]["weed"]["map_mi"], 20)

    def test_fronts_field(self):
        self.assertEqual(self.spots["barat"]["fronts"], [])        # canned weather has a steady south wind


    def test_ocean_lines(self):
        with open("ocean.json") as f:
            o = json.load(f)
        b = o["sst_breaks"]
        self.assertTrue(b["lines"])
        self.assertEqual([len(x) for x in b["lines"]], [len(x) for x in b["sides"]])
        self.assertTrue(o["ssh"]["warm"])
        for k in ("warm", "cold"):                         # a current speed for every point of every line
            self.assertEqual([len(x) for x in o["ssh"][k]], [len(x) for x in o["ssh"][k + "_kt"]])
        self.assertTrue(all(0 <= v < 6 for ln in o["ssh"]["warm_kt"] for v in ln if v is not None))
        la, lo, mi = o["ssh"]["week"]["warm"][0]           # the fake eddy sits at 26 N, 88 W
        self.assertTrue(abs(la - 26) < 0.3 and abs(lo + 88) < 0.3 and 100 < mi < 300, (la, lo, mi))
        self.assertIn("0.3", o["color_lines"]["levels"])
        for k, lines in o["color_lines"]["levels"].items():                 # one age digit per point
            self.assertEqual([len(x) for x in lines], [len(x) for x in o["color_lines"]["ages"][k]])

    def test_color_edge(self):
        """Cleaner water is always on the line's left, whichever way the color runs; ages follow the pass used."""
        from oc_ingest.features import _smooth, color_edge
        new = datetime(2026, 12, 29, 12, tzinfo=timezone.utc)
        lats, lons = [28 + .05 * i for i in range(9)], [-90 + .05 * i for i in range(9)]
        when = [[new - timedelta(days=6 if j < 4 else 0) for j in range(9)] for i in range(9)]
        for north_green in (True, False):
            g = [[(i - 4.5) * (1 if north_green else -1) for j in range(9)] for i in range(9)]
            g[1][4] = None                                                  # a one-cell gap is filled
            (ln,), (age,) = color_edge(_smooth(g), lats, lons, 0.0, when, new)
            self.assertEqual(ln[-1][1] < ln[0][1], north_green)             # clean south: the line runs west
            self.assertEqual(age if ln[0][1] < ln[-1][1] else age[::-1], "666600000")
        speck = [[1.0] * 9 for _ in range(9)]
        speck[4][4] = -1.0
        self.assertEqual(color_edge(_smooth(speck), lats, lons, 0.0, when, new), ([], []))

    def test_one_line_per_temperature_break(self):
        from oc_ingest.features import break_lines
        import math
        la, lo = [27 + .05 * i for i in range(41)], [-91 + .05 * j for j in range(41)]
        # cool to the north, warm to the south, 6 F apart, sharpest at 28 N; land in the north-west corner
        grid = [[None if a > 28.5 and b < -90 else 73 - 3 * math.tanh((a - 28) / .12) for b in lo] for a in la]
        got = break_lines(grid, la, lo)
        self.assertEqual(len(got), 1)                                          # not a bundle of side-by-side lines
        p, s = got[0]["p"], got[0]["s"]
        self.assertTrue(all(abs(a - 28) < .03 for a, b in p))                  # on the sharpest change
        self.assertGreater(abs(p[-1][1] - p[0][1]), 1.7)                       # and all the way across
        self.assertLess(p[0][1], p[-1][1])                                     # runs east: warm water on its right
        self.assertTrue(all(3 < w - c < 3.6 and mi == 10 and abs(b - 180) < 3 for c, w, mi, b in s))   # 5 miles each side
        self.assertEqual(break_lines([[70.0] * 41 for _ in la], la, lo), [])   # even water: none
        self.assertEqual(break_lines([[None] * 41 for _ in la], la, lo), [])

    def test_rigs_and_reefs(self):
        with open("rigs.json") as f:
            rigs = json.load(f)["rigs"]
        self.assertEqual(len(rigs), 16)                    # 4 of 20 have a removal date
        with open("reefs.json") as f:
            r = json.load(f)
        names = [x[2] for x in r["reefs"]]
        self.assertTrue(names[0].endswith("· LDWF inshore reef"))          # LDWF's lists come first
        self.assertIn("South Timbalier 128", names)                        # then the older NOAA copy
        self.assertEqual(r["ldwf"], "2025-02-19")

    def test_ldwf_reef_merge(self):
        import tempfile
        from oc_ingest import places
        with tempfile.TemporaryDirectory() as d:
            lp, rp = os.path.join(d, "ldwf.json"), os.path.join(d, "reefs.json")
            with open(lp, "w") as f:   # one structure on top of the fake NOAA reef, one named like it far off
                json.dump({"generated": "2025-02-19", "reefs": [
                    {"name": "Ship Shoal 26", "kind": "nearshore", "water": "Cocodrie", "structure": "SS-26-LS-4", "lat": 28.525, "lon": -90.05},
                    {"name": "West Cameron 586", "kind": "offshore", "port": "98 nm - Cameron", "depth_ft": 236,
                     "structure": 'WC-556 "A"', "lat": 28.17, "lon": -93.29}]}, f)
            places._reefs(ingest.datetime.now(ingest.UTC), rp, lambda p: True, ldwf_path=lp)
            with open(rp) as f:
                r = json.load(f)
            self.assertEqual([x[2] for x in r["reefs"]], ["Ship Shoal 26, Cocodrie: SS-26-LS-4 · LDWF nearshore reef",
                                                         'West Cameron 586: WC-556 "A" (236 ft) · LDWF offshore reef'])
            # A newer LDWF list rebuilds reefs.json even when it isn't a week old
            with open(lp) as f:
                j = json.load(f)
            j["generated"] = "2026-03-01"; j["reefs"] = j["reefs"][1:]
            with open(lp, "w") as f:
                json.dump(j, f)
            places._reefs(ingest.datetime.now(ingest.UTC), rp, lambda p: False, ldwf_path=lp)
            with open(rp) as f:
                r = json.load(f)
            self.assertEqual(r["ldwf"], "2026-03-01")
            self.assertIn("South Timbalier 128", [x[2] for x in r["reefs"]])   # no longer hidden by an LDWF structure
        # Missing LDWF depths come from NOAA's copy of the same site; a listed one and NOAA's 0 ft are left alone
        rows = [[28.5, -90.0, "Grand Isle 9: #02 · LDWF nearshore reef"], [28.5, -90.0, "Grand Isle 9: #08 (50 ft) · LDWF nearshore reef"],
                [29.0, -90.0, "Bird Island, Lake Pelto: Limestone · LDWF inshore reef"]]
        places.reef_depths(rows, [{"properties": {"reefname": n, "waterdepthfeet": ft}, "geometry": {"type": "Point", "coordinates": [lo, la]}}
                                  for n, ft, la, lo in (("Grand Isle 9", 43, 28.505, -90.0), ("Bird Island", 0, 29.0, -90.0), ("Other", 9, 29.005, -90.0))])
        self.assertEqual([r[2] for r in rows], ["Grand Isle 9: #02 (43 ft) · LDWF nearshore reef",
                         "Grand Isle 9: #08 (50 ft) · LDWF nearshore reef", "Bird Island, Lake Pelto: Limestone · LDWF inshore reef"])
        self.assertEqual(places.reef_key("St. Tammany Pier, Lake Pontchartrain: Bridge Rubble · LDWF inshore reef"),
                         places.reef_key("Saint Tammany Pier (7 ft)"))

    def test_oyster_habitat(self):
        with open("habitat.json") as f:
            h = json.load(f)
        self.assertEqual([r[0] for r in h["reefs"]], ["LDWF cultch plant (limestone)", "LDWF oyster reef"])   # duplicate dropped
        self.assertEqual(h["reefs"][0][1], 12)
        ring = h["reefs"][0][2][0][0]
        self.assertEqual(ring[0], [29.8, -89.6])                 # [lat, lon]
        self.assertEqual(ring[0], ring[-1])
        self.assertEqual(len(h["reefs"][1][2][0][0]), 6)         # too small to simplify: kept whole
        self.assertEqual(h["seed"][0][0], "Primary Public Oyster Seed Ground (East of MS River)")

    def test_oyster_habitat_kept_when_server_down(self):
        import tempfile
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, "habitat.json")
            with open(path, "w") as f:
                json.dump({"generated": "2020-01-01T00:00:00+00:00", "reefs": [["old", 1, []]], "seed": []}, f)
            fakes.STATE["oyster_down"] = True
            try:
                ingest.static_layers(ingest.datetime.now(ingest.UTC), rigs_path=os.path.join(d, "r.json"),
                                     reefs_path=os.path.join(d, "f.json"), launches_path=os.path.join(d, "l.json"),
                                     habitat_path=path)
            finally:
                fakes.STATE["oyster_down"] = False
            with open(path) as f:
                self.assertEqual(json.load(f)["reefs"][0][0], "old")

    def test_nearby_structure(self):
        import tempfile
        from oc_ingest import places
        sq = lambda la, lo, d: [[[la, lo], [la, lo + d], [la + d, lo + d], [la + d, lo], [la, lo]]]
        with tempfile.TemporaryDirectory() as d:
            hp, rp, gp = (os.path.join(d, n) for n in ("h.json", "r.json", "g.json"))
            with open(hp, "w") as f:
                json.dump({"reefs": [["LDWF cultch plant (limestone)", 12, [sq(30.01, -89.60, .005)]],
                                     ["LDWF oyster reef", 1, [sq(29.98, -89.60, .002)]],
                                     ["LDWF oyster reef", 1, [sq(30.30, -89.60, .002)]]],          # 20 mi away
                           "seed": [["Lake Borgne Public Oyster Seed Ground", 76848, [sq(29.9, -89.7, .3)]]]}, f)
            with open(rp, "w") as f:
                json.dump({"reefs": [[30.05, -89.60, "Lake Borgne Shell Pad, Rigolets: LB-RB-1 · LDWF inshore reef"],
                                     [30.051, -89.601, "Lake Borgne Shell Pad, Rigolets: LB-RB-2 · LDWF inshore reef"],
                                     [30.02, -89.55, "Old Reef (7 ft)"]]}, f)
            with open(gp, "w") as f:
                json.dump({"rigs": [[30.0, -89.55, "MP 1"], [30.0, -89.56, "MP 2"], [31.5, -89.5, "far"]]}, f)
            res = [{"id": "a", "lat": 30.0, "lon": -89.6}, {"id": "b", "lat": 30.0, "lon": -89.6, "fresh": True},
                   {"id": "c", "lat": 32.0, "lon": -92.0}]
            places.nearby_structure(res, rp, hp, gp)
        st = res[0]["structure"]
        self.assertEqual((st["oyster"]["name"], st["oyster"]["dir"], st["oyster"]["n"]), ("LDWF cultch plant (limestone)", "N", 2))
        self.assertAlmostEqual(st["oyster"]["mi"], 0.7, delta=0.1)
        self.assertEqual(st["seed"], "Lake Borgne Public Oyster Seed Ground")
        self.assertEqual(st["reef"]["name"], "Old Reef")
        self.assertEqual(st["reef"]["n"], 2)                       # two sites: the shell pad's two structures count once
        self.assertEqual((st["rigs"]["n"], st["rigs"]["dir"]), (2, "E"))
        self.assertNotIn("structure", res[1])                    # freshwater spots get none
        self.assertNotIn("structure", res[2])                    # nothing near
        self.assertEqual(places.poly_distance(30.0, -89.6, [sq(29.99, -89.61, .02)]), (0.0, ""))

    def test_simplify(self):
        from oc_ingest.places import simplify
        line = [(0, 0), (1, 0.001), (2, 0), (3, 0.5), (4, 0)]
        self.assertEqual(simplify(line, 0.01), [(0, 0), (2, 0), (3, 0.5), (4, 0)])
        ring = [(0, 0), (1, 0), (1, 1), (0.5, 1.0001), (0, 1), (0, 0)]
        self.assertEqual(simplify(ring, 0.01), [(0, 0), (1, 0), (1, 1), (0, 1), (0, 0)])

    def test_wrong_depths_dropped(self):
        from oc_ingest.places import drop_wrong_depths
        field = [[28.95, -90.02 + i * .01, f"GI 47 {i}", 90, "P", 2000, 0] for i in range(4)] + [[28.95, -90.05, "GI 48 J", 24, "P", 2000, 0]]
        beach = [[29.3, -89.5 + i * .01, f"WD 1 {i}", 23, "P", 2000, 0] for i in range(4)] + [[29.3, -89.53, "WD 1 J", 8, "P", 2000, 0]]
        drop_wrong_depths(field + beach)
        self.assertEqual([p[3] for p in field], [90] * 4 + [None])
        self.assertEqual([p[3] for p in beach], [23] * 4 + [8])          # close in, the bottom really does change fast

    def test_boem_platform_files(self):
        fakes.STATE["boem_files"] = True
        try:
            info = {}
            pts = ingest.boem_platforms((-94.5, 26.4, -87.5, 30.6), info)
            # A rigs.json with the older, shorter rows is rebuilt at once, not a week later; then it's left alone
            import tempfile
            from oc_ingest import places
            with tempfile.TemporaryDirectory() as d:
                path, now = os.path.join(d, "rigs.json"), ingest.datetime.now(ingest.UTC)
                with open(path, "w") as f:
                    json.dump({"generated": now.isoformat(), "rigs": [[29.0, -90.0, "old"]]}, f)
                places._rigs(now, path, (-94.5, 26.4, -87.5, 30.6), lambda p: False)
                with open(path) as f:
                    j = json.load(f)
                self.assertEqual((j["as_of"], j["rigs"]), ("2026-12-01", pts))
                fakes.STATE["boem_files"] = False
                places._rigs(now, path, (-94.5, 26.4, -87.5, 30.6), lambda p: False)
                with open(path) as f:
                    self.assertEqual(json.load(f), j)
        finally:
            fakes.STATE["boem_files"] = False
        # 10003 is outside the box and 10004 has a removal date
        self.assertEqual(pts, [[28.75, -90.25, "ST 128 A", 98, "P", 1981, 1], [28.2, -91.6, "EI 330 B", None, "C", None, 0]])
        self.assertEqual(info["as_of"], "2026-12-01")

    def test_marine_forecast(self):
        m = self.latest["marine"]["GMZ550"]
        self.assertEqual(m["periods"][0]["name"], "Today")
        self.assertIn("Northeast winds", m["periods"][0]["text"])
        self.assertEqual(self.spots["barat"]["mzone"], "GMZ550")
        self.assertEqual(self.spots["off90"]["mzone"], "GMZ089")

    def test_phone_alerts_dry_run_and_no_repeats(self):
        import subprocess
        if not shutil.which("node"):
            self.skipTest("node not installed")
        with open("alerts.json", "w") as f:
            json.dump({"rules": [{"species": "redfish", "spots": ["barat", "cocodrie"], "min_score": 0},
                                 {"species": "redfish", "spots": ["barat"], "min_score": 101}]}, f)
        env = dict(os.environ, ALERTS_DIR=os.getcwd(), ALERTS_RECORD_DRY="1")
        env.pop("NTFY_TOPIC", None)
        script = os.path.join(os.path.dirname(HERE), "scripts", "alerts.js")
        out1 = subprocess.run(["node", script], env=env, capture_output=True, text=True, timeout=60)
        self.assertEqual(out1.returncode, 0, out1.stderr)
        self.assertEqual(out1.stdout.count("[dry run] Redfish at"), 2, out1.stdout)
        out2 = subprocess.run(["node", script], env=env, capture_output=True, text=True, timeout=60)
        self.assertNotIn("[dry run]", out2.stdout)                    # same day: not sent again
        with open("alerts_state.json") as f:
            self.assertEqual(len(json.load(f)["sent"]), 2)

    def test_tropical_storm_threat(self):
        with open("tropical.json") as f:
            t = json.load(f)
        self.assertEqual(len(t["storms"]), 1)
        st = t["storms"][0]
        self.assertEqual(st["name"], "Tester")
        self.assertEqual(st["type"], "Hurricane")
        self.assertEqual(st["level"], "watch")             # TS watch segment on the Louisiana coast
        self.assertTrue(st["cone"] and st["track"] and st["ww"])
        self.assertLess(st["closest_mi"], 60)
        self.assertEqual(t["outlook"][0]["prob7"], "30%")
        self.assertEqual(self.latest["tropical"]["level"], "watch")
        self.assertEqual(self.latest["tropical"]["rank"], 5)
        self.assertIn("Tester", self.latest["tropical"]["text"])

    def test_safety_alerts(self):
        import subprocess
        if not shutil.which("node"):
            self.skipTest("node not installed")
        d = tempfile.mkdtemp(dir=os.getcwd())
        for fn in ("latest.json", "forecast.json"):
            shutil.copy(fn, d)
        with open(os.path.join(d, "alerts.json"), "w") as f:
            json.dump({"safety": {"enabled": True, "spots": ["barat", "off90"], "nws": True, "wind_mph": 10,
                                  "tropical": "near"}, "rules": []}, f)
        env = dict(os.environ, ALERTS_DIR=d, ALERTS_RECORD_DRY="1")
        env.pop("NTFY_TOPIC", None)
        script = os.path.join(os.path.dirname(HERE), "scripts", "alerts.js")
        out = subprocess.run(["node", script], env=env, capture_output=True, text=True, timeout=60)
        self.assertEqual(out.returncode, 0, out.stderr)
        self.assertIn("Small Craft Advisory in effect for", out.stdout)
        self.assertIn("Wind over 10 mph coming", out.stdout)
        self.assertIn("Tropical: watch", out.stdout)
        self.assertEqual(out.stdout.count("[dry run]"), 3, out.stdout)
        again = subprocess.run(["node", script], env=env, capture_output=True, text=True, timeout=60)
        self.assertNotIn("[dry run]", again.stdout)                 # each is sent once

    def test_health_report_survives_a_missing_buoy(self):
        saved = ingest.buoy_obs, ingest.map_checks
        ingest.buoy_obs, ingest.map_checks = (lambda sid: None), (lambda: [])
        try:
            fails = ingest.health("health.md")
        finally:
            ingest.buoy_obs, ingest.map_checks = saved
        with open("health.md") as f:
            rep = f.read()
        self.assertIn("| NDBC buoy 42001 | **FAIL** | no data |", rep)
        self.assertIn("| NHC tropical storms | OK |", rep)
        self.assertIn("| Artificial reefs | OK |", rep)
        self.assertIn("| NWS radar map | OK |", rep)
        self.assertNotIn("Beach water quality", rep)
        self.assertGreaterEqual(fails, 1)

    def test_tidal_currents(self):
        c = self.spots["barat"]["current"]
        self.assertEqual(c["station"], "ACT0001")
        self.assertIn(c["dir"], ("Flood", "Ebb", "Slack"))
        self.assertLessEqual(abs(c["now"]), 2.2)
        self.assertTrue(any(e["type"] == "slack" for e in c["events"]))
        self.assertEqual(self.spots["barat"]["conditions"]["tcur"], round(abs(c["now"]), 1))
        self.assertEqual(len(self.forecast["spots"]["barat"]["tcur"]), 168)
        self.assertIsNone(self.spots["calc"]["current"])                 # no station within 12 mi
        self.assertIn("tcur", self.spots["calc"]["quality"]["not_applicable"])
        with open("stations_cache.json") as f:
            sc = json.load(f)
        self.assertEqual(sc["cstations"][0][0], "ACT0001")                 # kept for next run
        self.assertEqual(sc["cstn|calc"], [])                              # "none nearby" remembered too

    def test_diversions(self):
        dv = self.latest["diversions"]
        self.assertEqual(dv["bonnet"]["status"], "Open")
        self.assertEqual(dv["davis"]["status"], "Flowing")

    def test_dead_zone(self):
        with open("deadzone.json") as f:
            dz = json.load(f)
        self.assertEqual(dz["year"], fakes.now.year)                     # newest year's layer chosen
        self.assertTrue(dz["areas"])
        july = fakes.now.replace(month=7, day=15)
        off40 = next(s for s in ingest.SPOTS if s["id"] == "off40")
        off90 = next(s for s in ingest.SPOTS if s["id"] == "off90")
        self.assertEqual(ingest.hypoxia_flag(off40, dz, july), "Low")
        self.assertEqual(ingest.hypoxia_flag(off90, dz, july), "OK")
        self.assertIsNone(ingest.hypoxia_flag(off40, dz, july.replace(month=12)))   # out of season
        self.assertIsNone(ingest.hypoxia_flag(off40, dict(dz, year=2019), july))   # old survey

    def test_stations_without_data_are_skipped_next_time(self):
        with open("stations_cache.json") as f:
            self.assertIn("kvaf", json.load(f).get("deadbuoys", []))
        self.assertEqual(fakes.CALLS.get("ndbc-404"), 1)          # asked once, then remembered

    def test_status_file(self):
        with open("status.json") as f:
            st = json.load(f)
        self.assertEqual(st["spots_failed"], [])


class DeadZoneFallback(unittest.TestCase):
    """NOAA's hypoxia service is offline; the LSU-LUMCON cruise map traced into deadzone_lumcon.json stands in."""
    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        self.path = os.path.join(self.tmp, "deadzone.json")
        self.lum = os.path.join(self.tmp, "deadzone_lumcon.json")
        self.saved = (ingest.LUMCON_FILE, ingest.get_json, ingest.get_text)
        ingest.LUMCON_FILE = self.lum
        fakes.install(ingest)

    def tearDown(self):
        ingest.LUMCON_FILE, ingest.get_json, ingest.get_text = self.saved
        shutil.rmtree(self.tmp, ignore_errors=True)

    def lumcon(self, year):
        with open(self.lum, "w") as f:
            json.dump({"year": year, "areas": [[[28.3, -91.0], [28.3, -90.2], [28.8, -90.2], [28.8, -91.0]]], "lines": [],
                       "source": "LSU-LUMCON shelfwide hypoxia cruise"}, f)

    def noaa_down(self):
        real = ingest.get_json
        ingest.get_json = lambda url, *a, **k: None if "ypoxia" in url else real(url, *a, **k)

    def test_noaa_down_uses_lumcon(self):
        self.lumcon(2026); self.noaa_down()
        dz = ingest.deadzone(fakes.now, self.path)
        self.assertIn("LUMCON", dz["source"])
        self.assertEqual(dz["year"], 2026)
        with open(self.path) as f:
            self.assertIn("LUMCON", json.load(f)["source"])           # kept for the weekly refresh

    def test_noaa_down_and_no_lumcon_keeps_nothing(self):
        self.noaa_down()
        self.assertIsNone(ingest.deadzone(fakes.now, self.path))

    def test_newer_survey_wins(self):
        self.lumcon(fakes.now.year + 1)                               # LUMCON newer than NOAA's layer
        self.assertIn("LUMCON", ingest.deadzone(fakes.now, self.path)["source"])
        os.remove(self.path)
        self.lumcon(fakes.now.year - 1)                               # NOAA newer
        self.assertIn("NOAA", ingest.deadzone(fakes.now, self.path)["source"])

    def test_same_year_prefers_noaa(self):
        self.lumcon(fakes.now.year)
        self.assertIn("NOAA", ingest.deadzone(fakes.now, self.path)["source"])

    def test_kept_file_still_gives_way_to_newer_lumcon(self):
        self.lumcon(fakes.now.year - 1)
        ingest.deadzone(fakes.now, self.path)                         # NOAA this year, written today
        self.lumcon(fakes.now.year + 1)
        self.assertIn("LUMCON", ingest.deadzone(fakes.now, self.path)["source"])

    def test_traced_2026_map(self):
        """The committed 2026 trace: inside the Terrebonne patch is Low in July, the open shelf is OK."""
        with open(self.saved[0]) as f:
            dz = json.load(f)
        self.assertEqual(dz["year"], 2026)
        self.assertLess(abs(dz["area_km2"] - dz["stated_km2"]) / dz["stated_km2"], 0.15)   # matches LUMCON's 3449 km2
        july = datetime(2026, 7, 31, tzinfo=timezone.utc)
        inside = {"marine": True, "lat": 28.85, "lon": -90.55}
        outside = {"marine": True, "lat": 28.3, "lon": -92.0}
        self.assertEqual(ingest.hypoxia_flag(inside, dz, july), "Low")
        self.assertEqual(ingest.hypoxia_flag(outside, dz, july), "OK")
        self.assertIsNone(ingest.hypoxia_flag(inside, dz, july.replace(month=12)))      # out of season
        self.assertIsNone(ingest.hypoxia_flag(inside, dz, july.replace(year=2027)))     # last year's survey

    def test_lumcon_posted(self):
        ingest.get_text = lambda url, **k: "<a>Bottom Dissolved Oxygen Map</a>"
        self.assertTrue(ingest.lumcon_posted(2027))
        ingest.get_text = lambda url, **k: "<p>Cruise planned</p>"
        self.assertFalse(ingest.lumcon_posted(2027))
        def nf(url, **k):
            ingest._NOT_FOUND.add(url); return None
        ingest.get_text = nf
        self.assertFalse(ingest.lumcon_posted(2031))
        ingest.get_text = lambda url, **k: None                        # site unreachable: unknown
        self.assertIsNone(ingest.lumcon_posted(2032))


class Tropical(unittest.TestCase):
    def test_service_down_keeps_last_file(self):
        tmp = tempfile.mkdtemp()
        path = os.path.join(tmp, "tropical.json")
        fakes.install(ingest)
        self.assertIsNotNone(ingest.tropical(fakes.now, path))
        saved = ingest.get_json
        ingest.get_json = lambda *a, **k: None
        try:
            self.assertIsNone(ingest.tropical(fakes.now, path))
            prev = ingest.previous_tropical(fakes.now, path)
        finally:
            ingest.get_json = saved
        self.assertTrue(prev["stale"])
        self.assertEqual(prev["level"], "watch")

    def test_quiet_season(self):
        tmp = tempfile.mkdtemp()
        fakes.install(ingest)
        fakes.STATE["storm"] = False
        try:
            t = ingest.tropical(fakes.now, os.path.join(tmp, "t.json"))
        finally:
            fakes.STATE["storm"] = True
        self.assertEqual(t["level"], "none")
        self.assertEqual(t["storms"], [])

    def _with(self, change, path=None):
        """tropical() with the fake NHC service, after change(url, features) has had a go at each answer."""
        fakes.install(ingest)
        mod = sys.modules["oc_ingest.tropical"]
        saved = mod.arcgis_geojson
        mod.arcgis_geojson = lambda url, **k: change(int(url.rsplit("/", 1)[1]), saved(url, **k))
        path = path or os.path.join(tempfile.mkdtemp(), "t.json")
        try:
            short = ingest.tropical(fakes.now, path)
        finally:
            mod.arcgis_geojson = saved
        with open(path) as f:
            return short, json.load(f)

    def test_real_point_fields(self):
        # Field values as NHC published them for Ida, advisory 9 (archive al092021_5day_009.zip)
        def ida(lid, fs):
            if lid == 6:
                for f, (valid, kt) in zip(fs, (("28/1200", 75), ("29/1200", 115), ("30/1200", 60), ("31/1200", 25))):
                    f["properties"].update(stormname="Hurricane Ida", advdate="1000 AM CDT Sat Aug 28 2021", validtime=valid,
                                           maxwind=kt, tcdir=315, tcspd=14, gust=9999)
            return fs
        short, t = self._with(ida)
        st = t["storms"][0]
        self.assertTrue(short["text"].startswith("Hurricane Ida (85 mph)"), short["text"])      # not "Hurricane Hurricane Ida"
        self.assertEqual(st["advisory"], "2021-08-28T15:00:00+00:00")
        self.assertEqual([p[6] for p in st["points"]], ["2021-08-28T15:00:00+00:00", "2021-08-29T12:00:00+00:00",
                                                        "2021-08-30T12:00:00+00:00", "2021-08-31T12:00:00+00:00"])
        self.assertEqual((st["move_deg"], st["move_kt"], st["gust_kt"]), (315, 14, None))        # 9999 means missing
        adv = ingest.parse_iso("2021-08-30T15:00:00Z")
        trop = sys.modules["oc_ingest.tropical"]
        self.assertEqual(trop._valid_time("01/1200", adv).isoformat(), "2021-09-01T12:00:00+00:00")   # over a month end
        self.assertEqual(trop._ct(trop._valid_time("01/0000", adv)), "Tue 7 PM")
        self.assertIsNone(trop._advisory_time("soon"))
        for n, want in (("Potential Tropical Cyclone Nine", "Nine"), ("Post-Tropical Cyclone Ida", "Ida"), ("Ida", "Ida")):
            self.assertEqual(trop._called(n), want)

    def test_watches_that_fail_to_load_are_not_read_as_none(self):
        path = os.path.join(tempfile.mkdtemp(), "t.json")
        down = lambda lid, fs: None if lid == 9 else fs
        short, t = self._with(down, path)                             # nothing saved to fall back on: says so
        self.assertEqual(t["storms"][0]["missing"], ["ww"])
        self.assertIn("didn't load", short["text"])
        self._with(lambda lid, fs: fs, path)
        short, t = self._with(down, path)                             # the last file's watch lines stay up
        self.assertEqual(short["level"], "watch")
        self.assertEqual(t["storms"][0]["missing"], ["ww"])

    def test_warned_coast_goes_to_the_page(self):
        trop = sys.modules["oc_ingest.tropical"]
        st = lambda kind, path, **k: {"ww": [{"kind": kind, "path": path}], "missing": [], **k}
        la, fl = [[29.2, -91.5], [29.301, -89.9]], [[25.0, -81.0], [26.0, -82.0]]
        self.assertEqual(trop._warned([st("HWR", la), st("TWR", la), st("HWA", la), st("HWR", fl)]),
                         [["H", [[29.2, -91.5], [29.3, -89.9]]], ["T", [[29.2, -91.5], [29.3, -89.9]]]])
        self.assertEqual(trop._warned([]), [])
        self.assertEqual(trop._warned([{"ww": [], "missing": ["ww"]}]), None)      # couldn't be read: not "none"
        self.assertEqual(self._with(lambda lid, fs: fs)[0]["warn"], [])            # a watch is not a warning
        self.assertFalse(self._with(lambda lid, fs: fs)[0]["warn_unsure"])
        self.assertTrue(trop._unsure([st("HWR", la), {"ww": [], "missing": ["ww"]}]))   # two storms, one not read: says so

    def test_wind_reach_and_arrival(self):
        # Ida, advisory 9: NHC's forecast radii and earliest-reasonable-arrival lines (cut down to where they pass the coast)
        q = lambda kt, tau, *v: {"geometry": None, "properties": dict(radii=kt, tau=tau, **dict(zip(("ne", "se", "sw", "nw"), v)))}
        ln = lambda when, *c: {"geometry": {"type": "LineString", "coordinates": [list(x) for x in c]}, "properties": when}
        def ida(lid, fs):
            if lid == 6:
                fs[0]["properties"].update(advdate="1000 AM CDT Sat Aug 28 2021")
            if lid == 16:
                return [q(34, 12, 120, 100, 70, 100), q(64, 12, 20, 20, 15, 20), q(34, 0, 110, 100, 60, 100), q(50, 0, 50, 40, 20, 30),
                        q(34, 96, 0, 0, 0, 0)]
            if lid == 19:
                return [ln({"arrival_time": "Sat 8 pm"}, (-91.0, 27.2), (-89.83, 27.74), (-88.6, 28.9)),
                        ln({"arrival_time": None, "popupinfo": "<table><tr><td>Sun 2 am</td></tr></table>"}, (-92.3, 28.2), (-90.9, 28.87), (-89.0, 29.7)),
                        ln({"arrival_time": "Sun 8 am"}, (-93.5, 29.5), (-91.14, 30.25)), ln({"arrival_time": ""}, (-90, 29), (-91, 29))]
            return fs
        st = self._with(ida)[1]["storms"][0]
        self.assertEqual(st["winds"], [[0, [110, 100, 60, 100], None], [12, [120, 100, 70, 100], [20, 20, 15, 20]]])
        self.assertEqual(st["coast_wind"], "2021-08-29T01:00:00+00:00")           # 8 PM CDT: before the coast, never after
        t = self._with(lambda lid, fs: None if lid in (16, 19) else fs)[1]["storms"][0]
        self.assertEqual((t["winds"], t["coast_wind"], t["missing"]), ([], None, ["winds"]))
        trop = sys.modules["oc_ingest.tropical"]
        adv = ingest.parse_iso("2021-08-31T02:00:00Z")                              # 9 PM CDT, Aug 30
        self.assertEqual(trop._arrival_time({"arrival_time": "Mon 8 pm"}, adv, "CDT").isoformat(), "2021-08-31T01:00:00+00:00")
        self.assertEqual(trop._arrival_time({"arrival_time": "Wed 12 am"}, adv, "CDT").isoformat(), "2021-09-01T05:00:00+00:00")
        self.assertIsNone(trop._arrival_time({"arrival_time": "soon"}, adv, "CDT"))

    def test_areas_being_watched(self):
        box = lambda w, s, **p: {"geometry": {"type": "Polygon", "coordinates": [[[w, s], [w + 2, s], [w + 2, s + 2], [w, s + 2], [w, s]]]},
                                 "properties": {"basin": "Atlantic", **p}}
        areas = [box(-60, 12, prob7day="80%"), box(-93, 26, prob7day="20%"), box(-91, 26, prob7day="60%"),
                 box(-43, 26, prob7day="0%"), {**box(-97, 18, prob7day="90%"), "properties": {"basin": "East Pacific", "prob7day": "90%"}}]
        only = lambda fs: lambda lid, _: fs if lid == 3 else []
        short, t = self._with(only(areas))
        self.assertEqual([(o["prob7"], o["gulf"]) for o in t["outlook"]], [("80%", False), ("60%", True), ("20%", True)])
        self.assertEqual(short["level"], "gulf")
        self.assertIn("in the Gulf (60% chance", short["text"])
        short, t = self._with(only(areas[:1]))
        self.assertEqual(short["level"], "none")
        self.assertIn("Atlantic or Caribbean (80% chance", short["text"])
        short, t = self._with(only(None))
        self.assertFalse(t["outlook_ok"])
        self.assertIn("didn't load", short["text"])

    def test_point_in_cone(self):
        ring = [[28, -91], [28, -89], [30, -89], [30, -91]]
        self.assertTrue(ingest._inside(29, -90, ring))
        self.assertFalse(ingest._inside(31, -90, ring))


class Fronts(unittest.TestCase):
    def series(self, front_at=None, hours=216, drop=14, rise=6):
        t0 = fakes.now.replace(minute=0) - ingest.timedelta(hours=48)
        t = [t0 + ingest.timedelta(hours=h) for h in range(hours)]
        s = {"t": t, "pres": [], "air": [], "wdir": [], "wind": []}
        for h in range(hours):
            after = front_at is not None and h >= front_at
            daily = 6 * __import__("math").sin(h / 24 * 6.283)          # normal day-night swing
            s["air"].append((72 - drop if after else 72) + daily)
            s["pres"].append(1012 + (rise * min(1, (h - front_at) / 12) if after else 0))
            s["wdir"].append(340 if after else 190)
            s["wind"].append(20 if after and h < front_at + 18 else 10)
        return s

    def test_finds_a_front_ahead(self):
        fr = ingest.find_fronts(self.series(front_at=120), fakes.now)
        self.assertEqual(len(fr), 1)
        t = ingest.parse_iso(fr[0]["t"])
        self.assertAlmostEqual((t - fakes.now.replace(minute=0)).total_seconds() / 3600, 72, delta=2)
        self.assertGreaterEqual(fr[0]["drop_f"], 10)
        self.assertEqual(fr[0]["nwind"], 20)

    def test_day_night_swing_and_sea_breeze_are_not_fronts(self):
        s = self.series()
        s["wdir"] = [190 if (h % 24) < 12 else 20 for h in range(len(s["t"]))]   # land/sea breeze flips
        self.assertEqual(ingest.find_fronts(s, fakes.now), [])

    def test_weak_shift_without_cooling_is_ignored(self):
        self.assertEqual(ingest.find_fronts(self.series(front_at=120, drop=2), fakes.now), [])


class Sargassum(unittest.TestCase):
    def test_weed_map_marks_lines_not_mud_edges_or_specks(self):
        lats = [27 + 0.015 * i for i in range(90)]
        lons = [-92.15 + 0.015 * j for j in range(120)]
        g = [[-0.0012 + 0.00005 * ((i * 7 + j * 3) % 3) for j in range(120)] for i in range(90)]
        for i in range(90):
            for j in range(120):
                if i >= 70:
                    g[i][j] = -0.002                        # muddy coastal water: the index bottoms out
                if j < 10:
                    g[i][j] = None                          # no image west of 92 W
        for j in range(50, 70):
            g[30][j] = 0.0005                               # a weedline
        for j in range(80, 85):
            g[45][j] = -0.0002                              # a small, fainter mark
        g[20][30] = g[50][50] = 0.002                       # single bright pixels: a rig or a ship
        m = ingest.weed_map("2026-07-10T12:00:00Z", lats, lons, g)
        self.assertEqual(m["marks"], [[30, 50, 20], [45, 80, 5]])
        self.assertEqual(m["west"], -92.0)
        cell = lambda i, j: m["mask"][i // m["mask_n"]][j // m["mask_n"]]
        self.assertEqual((cell(30, 60), cell(80, 60), cell(30, 3)), ("1", "0", "0"))   # clear water, mud, no image
        self.assertIsNone(ingest.weed_map("t", lats, lons, [[None] * 120 for _ in lats]))
        sg = {"map": m}
        self.assertEqual(ingest.weed_map_mi({"lat": 27.45, "lon": -91.4}, sg), 0)
        self.assertIsNone(ingest.weed_map_mi({"lat": 27.45, "lon": -91.4}, {"map": dict(m, marks=[[45, 80, 5]])}))  # faint only

    def test_land_and_cloud_edges_are_skipped(self):
        lats = [27 + 0.03 * i for i in range(40)]
        lons = [-91 + 0.03 * j for j in range(40)]
        g = [[0.00005] * 40 for _ in lats]
        for j in range(40):
            g[0][j] = None                                  # land along the top edge
            g[3][j] = 0.002                                 # bright, but right next to land
            g[20][j] = 0.002                                # a real weedline offshore
        p = ingest.sargassum_patches(lats, lons, g)
        self.assertTrue(p)
        self.assertTrue(all(abs(la - 27.65) < 0.1 for la, lo, n in p))

    def test_old_image_is_not_scored(self):
        spot = {"marine": True, "lat": 28, "lon": -90}
        self.assertIsNone(ingest.weed_near(spot, {"age_days": 20, "patches": [[28, -90, 3]]}, fakes.now))
        self.assertEqual(ingest.weed_near(spot, {"age_days": 3, "patches": [[28, -90, 3]]}, fakes.now), 0)


class History(unittest.TestCase):
    def test_appends_pads_and_trims(self):
        tmp = tempfile.mkdtemp()
        path = os.path.join(tmp, "h.json")
        t0 = fakes.now - ingest.timedelta(days=20)
        spot = lambda sid, temp: {"id": sid, "conditions": {"temp": temp, "sal": 10, "wind": 5, "vis": 2.0, "wl_anom": None}}
        ingest.update_history([spot("a", 60)], {}, t0, path)                     # old, should be trimmed
        ingest.update_history([spot("a", 61)], {"miss": {"stage": 5.0}}, fakes.now - ingest.timedelta(hours=1), path)
        h = ingest.update_history([spot("a", 62), spot("b", 70)], {"miss": {"stage": 5.2}}, fakes.now, path)
        self.assertEqual(len(h["t"]), 2)
        self.assertEqual(h["spots"]["a"]["temp"], [61, 62])
        self.assertEqual(h["spots"]["b"]["temp"], [None, 70])                   # new spot padded
        self.assertEqual(h["rivers"]["miss"]["stage"], [5.0, 5.2])
        shutil.rmtree(tmp, ignore_errors=True)


class DeadSources(unittest.TestCase):
    """A reading missing at every spot (a source that's down or blocked) must be noticed."""
    def spot(self, marine, **cond):
        na = ["chl", "kd490"] + (["sal"] if marine else ["sbreak", "ssat"])
        return {"conditions": cond, "quality": {"not_applicable": na}}

    def test_satellite_missing_everywhere_is_reported(self):
        spots = [self.spot(True, sbreak=None, ssat=None, sal=None, temp=70, wind=5, tide="Incoming") for _ in range(4)]
        spots += [self.spot(False, chl=None, kd490=None, sal=12, temp=68, wind=8, tide="Outgoing") for _ in range(4)]
        dead = " ".join(ingest.dead_sources(spots))
        for k in ("chl", "kd490", "sbreak", "ssat"):
            self.assertIn(f"({k})", dead)
        self.assertNotIn("(sal)", dead)      # offshore spots don't use salinity; inshore ones have it

    def test_one_reading_anywhere_is_enough(self):
        spots = [self.spot(True, sbreak=None, ssat=None) for _ in range(4)] + [self.spot(True, sbreak=0.2, ssat=75.0)]
        self.assertEqual([d for d in ingest.dead_sources(spots) if "sbreak" in d or "ssat" in d], [])

    def test_deploy_only_warns_but_health_check_fails(self):
        d = tempfile.mkdtemp()
        try:
            path = os.path.join(d, "latest.json")
            spots = [self.spot(True, sbreak=None, ssat=None, temp=70, wind=5, tide="Incoming") for _ in range(20)]
            for s in spots:
                s["quality"]["completeness"] = 0.9
            with open(path, "w") as f:
                json.dump({"generated": ingest.datetime.now(ingest.UTC).isoformat(), "spots": spots}, f)
            self.assertEqual(ingest.validate(path, min_spots=15), [])
            self.assertTrue(any("sbreak" in p for p in ingest.validate(path, min_spots=15, strict=True)))
        finally:
            shutil.rmtree(d)


class NetworkTrouble(unittest.TestCase):
    """A blip must not be remembered as "nothing here", and a dead host must not eat the run."""
    def setUp(self):
        # A separate copy of ingest.py and its oc_ingest modules: the other tests swap in fake network
        # functions on the shared one
        import importlib.util
        shared = {k: v for k, v in sys.modules.items() if k == "oc_ingest" or k.startswith("oc_ingest.")}
        for k in shared:
            del sys.modules[k]
        spec = importlib.util.spec_from_file_location("ingest_net", os.path.join(os.path.dirname(HERE), "ingest.py"))
        self.ing = importlib.util.module_from_spec(spec)
        sys.modules["ingest_net"] = self.ing
        try:
            spec.loader.exec_module(self.ing)
        finally:
            for k in [k for k in sys.modules if k == "ingest_net" or k == "oc_ingest" or k.startswith("oc_ingest.")]:
                del sys.modules[k]
            sys.modules.update(shared)

    def test_gzip_answers_are_unzipped(self):
        import gzip as gz, io
        ing = self.ing
        class R(io.BytesIO):
            headers = {"Content-Encoding": "gzip"}
            def __enter__(self): return self
            def __exit__(self, *a): return False
        seen = {}
        def fake(req, timeout=None):
            seen["enc"] = req.get_header("Accept-encoding")
            return R(gz.compress(b'{"ok": 1}'))
        ing.urlopen = fake
        self.assertEqual(ing.get_json("https://zip.example/a"), {"ok": 1})
        self.assertEqual(seen["enc"], "gzip")
        self.assertEqual(ing.get_text("https://zip.example/b"), '{"ok": 1}')

    def test_failing_host_is_skipped_after_a_few_calls(self):
        ing = self.ing
        calls = []
        def boom(*a, **k):
            calls.append(1); raise OSError("down")
        ing.urlopen, sleep = boom, ing.time.sleep
        ing.time.sleep = lambda s: None
        try:
            for _ in range(10):
                self.assertIsNone(ing.get_text("https://slow.example/x"))
            self.assertEqual(len(calls), ing.HOST_GIVE_UP)         # then no more attempts this run
            self.assertIsNone(ing.get_json("https://slow.example/y"))
            self.assertEqual(len(calls), ing.HOST_GIVE_UP)
            self.assertIsNone(ing.get_text("https://other.example/x"))
            self.assertEqual(len(calls), ing.HOST_GIVE_UP + 1)     # other hosts are still tried
        finally:
            ing.time.sleep = sleep

    def test_buoy_blip_is_not_a_dead_buoy(self):
        ing = self.ing
        def boom(*a, **k):
            raise OSError("timeout")
        ing.urlopen = boom
        self.assertEqual(ing.buoy_obs("42001"), {})            # not None: don't mark it dead
        def gone(req, *a, **k):
            raise ing.HTTPError(req.full_url, 404, "Not Found", {}, None)
        ing.urlopen = gone
        self.assertIsNone(ing.buoy_obs("kxyz"))                  # a real 404: no realtime file

    def test_empty_station_list_is_fetched_again(self):
        ing = self.ing
        cache = {"buoys": []}
        real = ing.buoy_list
        ing.buoy_list = lambda: [("42001", 25.9, -89.7)]
        try:
            ing.near_buoys({"lat": 26.0, "lon": -89.7}, cache)
            self.assertEqual(cache["buoys"], [("42001", 25.9, -89.7)])
        finally:
            ing.buoy_list = real

    def test_old_dead_buoys_get_another_chance(self):
        ing = self.ing
        cache = {"buoys": [("42001", 25.9, -89.7)], "deadbuoys": ["42001"],
                 "deadbuoys_t": (ing.datetime.now(ing.UTC) - ing.timedelta(days=8)).isoformat()}
        self.assertEqual([b[0] for b in ing.near_buoys({"lat": 26.0, "lon": -89.7}, cache)], ["42001"])
        self.assertEqual(cache["deadbuoys"], [])


class StricterCheck(unittest.TestCase):
    def write(self, d, spots=None, hist=None, prev=None, temp=70, fc=None):
        # A normal run has every spot (the check wants at least 80% of SPOTS)
        spots = len(ingest.SPOTS) if spots is None else spots
        fc = spots if fc is None else fc
        sp = [{"id": f"s{i}", "conditions": {"temp": temp, "wind": 5}, "quality": {"completeness": 0.9}} for i in range(spots)]
        with open(os.path.join(d, "latest.json"), "w") as f:
            json.dump({"generated": ingest.datetime.now(ingest.UTC).isoformat(), "spots": sp}, f)
        with open(os.path.join(d, "forecast.json"), "w") as f:
            json.dump({"spots": {f"s{i}": {} for i in range(fc)}}, f)
        if hist is not None:
            with open(os.path.join(d, "history.json"), "w") as f:
                json.dump({"t": list(range(hist))}, f)
        if prev is not None:
            with open(os.path.join(d, "history.json.prev"), "w") as f:
                json.dump({"t": list(range(prev))}, f)
        return os.path.join(d, "latest.json")

    def check(self, **kw):
        d = tempfile.mkdtemp()
        try:
            return ingest.validate(self.write(d, **kw))
        finally:
            shutil.rmtree(d)

    def test_a_normal_run_passes(self):
        self.assertEqual(self.check(hist=331, prev=330), [])

    def test_too_few_spots(self):
        self.assertTrue(any("spots" in p for p in self.check(spots=40, fc=40)))

    def test_forecast_missing_for_most_spots(self):
        self.assertTrue(any("forecast.json" in p for p in self.check(fc=10)))

    def test_history_wiped(self):
        self.assertTrue(any("shrank" in p for p in self.check(hist=1, prev=330)))

    def test_broken_sensors(self):
        self.assertTrue(any("out of range" in p for p in self.check(temp=212)))


class BoatLaunches(unittest.TestCase):
    SAMPLE = {"elements": [
        {"type": "node", "lat": 29.2512, "lon": -90.2101, "tags": {"leisure": "slipway", "name": "Leeville public launch", "fee": "no"}},
        {"type": "way", "center": {"lat": 29.25121, "lon": -90.21012}, "tags": {"leisure": "slipway", "name": "Leeville public launch"}},
        {"type": "node", "lat": 29.30, "lon": -90.30, "tags": {"leisure": "slipway", "access": "private", "name": "Camp ramp"}},
        {"type": "node", "lat": 29.66, "lon": -90.11, "tags": {"leisure": "slipway", "operator": "Jefferson Parish", "fee": "yes"}},
        {"type": "node", "tags": {"leisure": "slipway"}}]}

    def test_public_ramps_only_and_no_duplicates(self):
        ramps = ingest.parse_launches(self.SAMPLE)
        self.assertEqual([r[2] for r in ramps], ["Leeville public launch", "Jefferson Parish"])
        self.assertEqual(ramps[0][3], "free")
        self.assertEqual(ramps[1][3], "fee")

    def test_ramp_details_and_things_that_are_not_ramps(self):
        el = lambda lat, when="2018-03-01T00:00:00Z", **t: {"type": "node", "lat": lat, "lon": -90.0, "timestamp": when, "tags": {"leisure": "slipway", **t}}
        ramps = ingest.parse_launches({"elements": [
            el(29.1, lanes="2", surface="concrete", fee="yes", charge="10"),
            el(29.2), el(29.2001, name="Named Ramp"),                                  # mapped twice: the name is kept
            el(29.3, condition="not_working"), el(29.4, name="Water taxiway"), el(29.5, name="Mardi Gras Pass", designation="Channel"),
            el(29.6, when="", description="Electric boats only.", lanes="1", canoe="designated"),
            el(29.7, description="x" * 200, charge="ask", surface="<b>")]})
        by = {r[0]: r for r in ramps}
        self.assertEqual(len(ramps), 4)
        self.assertEqual(by[29.1][3:], ["fee", "2 lanes, concrete ramp, listed at $10", 2018])
        self.assertEqual(by[29.2001][2], "Named Ramp")
        self.assertEqual(by[29.6][4:], ["canoe and kayak launch; Electric boats only.", None])
        self.assertEqual(by[29.7][4], "")

    def test_unnamed_ramps_get_their_water(self):
        import tempfile
        from oc_ingest import places
        rows = [[29.4498, -90.4654, "Boat launch", ""], [29.45, -90.465, "Somebody's Landing", "fee"], [29.0, -91.5, "Boat launch", ""]]
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, "launches.json")
            with open(path, "w") as f:
                json.dump({"generated": "2027-01-01T00:00:00+00:00", "launches": rows}, f)
            for _ in range(2):                                            # the second time there's nothing to do
                places._name_waters(path)
                with open(path) as f:
                    j = json.load(f)
            self.assertEqual(j["launches"][0], rows[0] + ["", None, "Bayou Pointe au Chien"])
            self.assertEqual(j["launches"][1:], rows[1:])
            self.assertEqual(j["generated"], "2027-01-01T00:00:00+00:00")
            places._name_waters(os.path.join(d, "none.json"))             # no file: nothing happens

    def test_nearest_launch_per_inshore_spot(self):
        d = tempfile.mkdtemp()
        try:
            path = os.path.join(d, "launches.json")
            with open(path, "w") as f:
                json.dump({"launches": ingest.parse_launches(self.SAMPLE)}, f)
            spots = [{"id": "leeville", "lat": 29.25, "lon": -90.21, "zone": "inshore"},
                     {"id": "off40", "lat": 28.5, "lon": -90.6, "zone": "offshore"},
                     {"id": "toledo", "lat": 31.4, "lon": -93.7, "zone": "inshore"}]
            ingest.nearest_launches(spots, path)
            self.assertEqual(spots[0]["launch"]["name"], "Leeville public launch")
            self.assertLess(spots[0]["launch"]["mi"], 1)
            self.assertNotIn("launch", spots[1])          # offshore spots don't get one
            self.assertNotIn("launch", spots[2])          # nothing within 15 miles
        finally:
            shutil.rmtree(d)

    def test_ramp_across_the_mississippi_is_not_offered(self):
        from oc_ingest import places
        ring = places.river_ring()
        self.assertGreater(len(ring), 100)
        self.assertTrue(places.across_river(ring, (29.63, -89.95), (29.535, -89.720)))      # Myrtle Grove to Mardi Gras Pass
        self.assertFalse(places.across_river(ring, (29.67, -90.11), (29.685, -90.102)))     # Lafitte to Joe's Landing
        self.assertFalse(places.across_river([], (29.63, -89.95), (29.535, -89.720)))
        d = tempfile.mkdtemp()
        try:
            path = os.path.join(d, "launches.json")
            with open(path, "w") as f:
                json.dump({"launches": [[29.535, -89.720, "Mardi Gras Pass", ""]]}, f)
            spots = [{"id": "myrtlegrove", "lat": 29.63, "lon": -89.95, "zone": "inshore"},
                     {"id": "lafitte", "lat": 29.67, "lon": -90.11, "zone": "inshore"}]
            ingest.nearest_launches(spots, path)
            self.assertEqual(spots[1]["launch"]["name"], "Joe's Landing")       # one OpenStreetMap doesn't have
            self.assertEqual(spots[0]["launch"]["name"], "Joe's Landing")       # its own side of the river
        finally:
            shutil.rmtree(d)

    def test_coast_guard_and_military_ramps_are_left_out(self):
        j = {"elements": [{"type": "node", "lat": 29.26, "lon": -89.96, "tags": {"leisure": "slipway", "name": "U.S. Coast Guard - Station Grand Isle"}},
                          {"type": "node", "lat": 29.27, "lon": -89.97, "tags": {"leisure": "slipway", "operator": "US Navy"}},
                          {"type": "node", "lat": 29.28, "lon": -89.98, "tags": {"leisure": "slipway", "name": "Venice Marina Boat Launch"}}]}
        self.assertEqual([r[2] for r in ingest.parse_launches(j)], ["Venice Marina Boat Launch"])

    def test_named_ramp_preferred_when_nearly_as_close(self):
        d = tempfile.mkdtemp()
        try:
            path = os.path.join(d, "launches.json")
            with open(path, "w") as f:   # an older weekly file can still hold a Coast Guard ramp
                json.dump({"launches": [[29.250, -90.210, "Coast Guard", ""], [29.255, -90.210, "Boat launch", ""],
                                        [29.270, -90.210, "Bayou Lafourche public launch", "free"]]}, f)
            spots = [{"id": "leeville", "lat": 29.25, "lon": -90.21, "zone": "inshore"}]
            ingest.nearest_launches(spots, path)
            self.assertEqual(spots[0]["launch"]["name"], "Bayou Lafourche public launch")
        finally:
            shutil.rmtree(d)

    def test_failed_download_waits_before_retrying(self):
        d = tempfile.mkdtemp()
        calls = []
        real = ingest.urlopen
        def boom(*a, **k):
            calls.append(1); raise OSError("busy")
        try:
            ingest.urlopen = boom
            cache, path, now = {}, os.path.join(d, "launches.json"), ingest.datetime.now(ingest.UTC)
            ingest._launches(now, path, lambda p: True, cache)
            first = len(calls)
            self.assertEqual(first, len(ingest.OVERPASS_URLS))       # every mirror tried once
            ingest._launches(now + ingest.timedelta(hours=1), path, lambda p: True, cache)
            self.assertEqual(len(calls), first)                       # an hour later: no new attempt
            ingest._launches(now + ingest.timedelta(hours=7), path, lambda p: True, cache)
            self.assertEqual(len(calls), 2 * first)                   # after six hours: tries again
            self.assertFalse(os.path.exists(path))                    # nothing written from failures
            saved = os.path.join(d, "c.json")
            real_path, ingest.STATION_CACHE = ingest.STATION_CACHE, saved
            try:
                ingest.save_station_cache(cache)
                self.assertIn("launches_tried", ingest.load_station_cache())   # remembered between runs
            finally:
                ingest.STATION_CACHE = real_path
        finally:
            ingest.urlopen = real
            shutil.rmtree(d)

    def test_missing_file_is_fine(self):
        spots = [{"id": "x", "lat": 29.0, "lon": -90.0, "zone": "inshore"}]
        ingest.nearest_launches(spots, "/nonexistent/launches.json")
        self.assertNotIn("launch", spots[0])


if __name__ == "__main__":
    unittest.main()


class CarryForecast(unittest.TestCase):
    """A spot whose weather fetch failed keeps the last run's forecast for a few hours."""
    def test_recent_forecast_is_kept_old_one_is_not(self):
        from datetime import datetime, timedelta, timezone
        now = datetime(2026, 11, 28, 12, tzinfo=timezone.utc)
        ids = [s["id"] for s in ingest.SPOTS][:3]
        old = {"spots": {ids[0]: {"start": (now - timedelta(hours=2)).isoformat(), "wind": [5]},
                         ids[1]: {"start": (now - timedelta(hours=9)).isoformat(), "wind": [5]},
                         ids[2]: {"start": (now - timedelta(hours=1)).isoformat(), "wind": [9]},
                         "not-a-spot": {"start": now.isoformat(), "wind": [1]}}}
        d = tempfile.mkdtemp(); self.addCleanup(shutil.rmtree, d)
        p = os.path.join(d, "forecast.json")
        with open(p, "w") as f:
            json.dump(old, f)
        fc = {"spots": {ids[2]: {"start": now.isoformat(), "wind": [3]}}}
        kept = ingest.carry_forecasts(fc, now, p)
        self.assertEqual(kept, [ids[0]])                       # 9 h old is too old; unknown ids are dropped
        self.assertEqual(fc["spots"][ids[2]]["wind"], [3])     # this run's forecast wins
        self.assertIn("carried_from", fc["spots"][ids[0]])
        # Carried again an hour later: the age still counts from the original run
        with open(p, "w") as f:
            json.dump({"spots": {ids[0]: {**fc["spots"][ids[0]], "carried_from": (now - timedelta(hours=7)).isoformat()}}}, f)
        self.assertEqual(ingest.carry_forecasts({"spots": {}}, now, p), [])

    def test_missing_file_is_fine(self):
        self.assertEqual(ingest.carry_forecasts({"spots": {}}, None, "/nonexistent/forecast.json"), [])


class LakeAverageDepth(unittest.TestCase):
    """Lakes get a published average depth; marsh and bays still get none (a point value misleads)."""
    def test_lakes(self):
        spot = {s["id"]: s for s in ingest.SPOTS}
        self.assertEqual(ingest.bottom_depth(spot["toledo"], {}), (24, "lake average (LDWF)"))
        self.assertEqual(ingest.bottom_depth(spot["salvador"], {}), (6, "lake average"))
        self.assertEqual(ingest.bottom_depth(spot["swpass"], {}), (45, "channel"))
        self.assertEqual(ingest.bottom_depth(spot["barat"], {}), (5, "area published"))
        self.assertEqual(ingest.depth_extra(spot["barat"])[0], "3-13")
        self.assertEqual(ingest.bottom_depth(spot["concordia"], {}), (12, "area published"))
        self.assertEqual(ingest.depth_extra(spot["concordia"]), ("10-15 only", None))
        for k, a in ingest.AREA_DEPTHS.items():
            self.assertIn(k, spot)
            self.assertTrue(a["ft"] is not None or (a["lo"] is not None and a["hi"] > a["lo"]), k)
        for k in ingest.CHANNEL_DEPTH_FT:
            self.assertIn(k, spot)
            self.assertNotIn(k, ingest.LAKE_AVG_DEPTH_FT)
        for k, (ft, src) in ingest.LAKE_AVG_DEPTH_FT.items():
            self.assertIn(k, spot)
            self.assertTrue(0 < ft < 200 and src in ("LDWF", "published"))


class ForecastWaterHolds(unittest.TestCase):
    """Forecast clarity keeps today's muddy water for a day or two; water temp can't swing faster than water does."""
    def test_clarity_hold(self):
        h = ingest.clarity_hold
        self.assertEqual(h("Muddy", "Clear", 5), "Muddy")
        self.assertEqual(h("Muddy", "Clear", 30), "Stained")
        self.assertEqual(h("Muddy", "Clear", 50), "Clear")
        self.assertEqual(h("Clear", "Muddy", 2), "Muddy")      # a forecast blow still muddies it
        self.assertEqual(h(None, "Stained", 2), "Stained")


class ColdDays(unittest.TestCase):
    """Days below 44 F in the last 14 (LDWF's Winter Severity Index measure), from history.json."""
    def test_count(self):
        from datetime import datetime, timedelta, timezone
        now = datetime(2026, 1, 20, 12, tzinfo=timezone.utc)
        t = [now - timedelta(hours=h) for h in range(240, 0, -1)]          # 10 days, hourly
        temps = [40 if h <= 72 else 55 for h in range(240, 0, -1)]          # the last 3 days cold
        d = tempfile.mkdtemp(); p = os.path.join(d, "h.json")
        with open(p, "w") as f:
            json.dump({"t": [x.strftime("%Y-%m-%dT%H:%MZ") for x in t], "spots": {"a": {"temp": temps}, "b": {"temp": [None] * 240}}}, f)
        res = [{"id": "a", "zone": "inshore", "conditions": {"temp": 39}}, {"id": "b", "zone": "inshore", "conditions": {"temp": 50}},
               {"id": "o", "zone": "offshore", "conditions": {"temp": 70}}]
        ingest.add_cold_days(res, now, path=p)
        self.assertAlmostEqual(res[0]["conditions"]["cold"], 3.0, delta=0.1)
        self.assertNotIn("cold", res[1]["conditions"])                       # no history: unknown, not zero
        self.assertNotIn("cold", res[2]["conditions"])
        shutil.rmtree(d)


class SalDays(unittest.TestCase):
    """Daily mean salinity by Louisiana date from history.json plus this run (redfish's week-on-week reading)."""
    def test_daily_means(self):
        now = datetime(2027, 3, 10, 18, tzinfo=timezone.utc)                  # noon in Louisiana (CDT)
        t = [now - timedelta(minutes=30 * k) for k in range(12 * 48, 0, -1)]   # 12 days, every half hour
        loc = lambda x: x.astimezone(ingest.ZoneInfo("America/Chicago"))
        sal = [10.0 + loc(x).day for x in t]                                  # a level per Louisiana day
        sal[-1] = None                                                          # a missing reading is skipped
        gap = [None if loc(x).day == 5 and loc(x).hour >= 8 else v for x, v in zip(t, sal)]   # Mar 5: 8 hours only
        d = tempfile.mkdtemp(); p = os.path.join(d, "h.json")
        with open(p, "w") as f:
            json.dump({"t": [x.strftime("%Y-%m-%dT%H:%MZ") for x in t], "spots": {"a": {"sal": gap}}}, f)
        res = [{"id": "a", "zone": "inshore", "conditions": {"sal": 20.6}}, {"id": "b", "zone": "inshore", "conditions": {"sal": 5.0}},
               {"id": "c", "zone": "inshore", "conditions": {"sal": None}}, {"id": "o", "zone": "offshore", "conditions": {"sal": 30.0}}]
        ingest.add_sal_days(res, now, path=p)
        S = dict(res[0]["saldays"])
        self.assertEqual(len(res[0]["saldays"]), ingest.SAL_DAYS)
        self.assertEqual(res[0]["saldays"][-1][0], "2027-03-10")
        self.assertEqual(S["2027-03-09"], 19.0)
        self.assertIsNone(S["2027-03-05"])                                     # readings in 8 of 24 hours: no mean
        today = [v for x, v in zip(t, gap) if loc(x).day == 10 and v is not None] + [20.6]
        self.assertEqual(S["2027-03-10"], round(sum(today) / len(today), 1))  # today: the readings so far
        self.assertEqual(res[1]["saldays"][-1], ["2027-03-10", 5.0])           # no history yet: today only
        self.assertIsNone(res[1]["saldays"][-2][1])
        self.assertNotIn("saldays", res[2]); self.assertNotIn("saldays", res[3])
        shutil.rmtree(d)


class MissFlow(unittest.TestCase):
    """Mississippi flow at Baton Rouge as a share of the month's normal; stale or missing readings give None."""
    def test_ratio(self):
        now = datetime(2026, 12, 1, 18, tzinfo=timezone.utc)
        feats = [{"properties": {"time": "2026-12-01T15:00:00+00:00", "value": "632000"}},
                 {"properties": {"time": "2026-12-01T12:00:00+00:00", "value": "600000"}},
                 {"properties": {"time": "2026-12-01T16:00:00+00:00", "value": "-999999"}}]
        old = ingest.wd_items
        try:
            ingest.wd_items = lambda *a, **k: feats
            r = ingest.miss_flow(now)
            self.assertEqual(r["kcfs"], 632); self.assertEqual(r["normal_kcfs"], 316); self.assertEqual(r["ratio"], 2.0)
            self.assertIsNone(ingest.miss_flow(now + timedelta(days=4)))
            ingest.wd_items = lambda *a, **k: None
            self.assertIsNone(ingest.miss_flow(now))
        finally:
            ingest.wd_items = old

class StormPasses(unittest.TestCase):
    """A storm centre passing near an inshore spot is remembered (station cache) and shows for 30 days."""
    def test_pass(self):
        from datetime import datetime, timedelta, timezone
        d = tempfile.mkdtemp(); p = os.path.join(d, "t.json")
        now = datetime(2026, 9, 1, 12, tzinfo=timezone.utc)
        with open(p, "w") as f:
            json.dump({"storms": [{"name": "Ida", "points": [[29.3, -90.6, 0, 110, "Hurricane", "x"], [30.5, -90.8, 12, 70, "Hurricane", "y"]]}]}, f)
        res = [{"id": "near", "zone": "inshore", "lat": 29.26, "lon": -90.66, "conditions": {}},
               {"id": "far", "zone": "inshore", "lat": 32.7, "lon": -93.9, "conditions": {}},
               {"id": "off", "zone": "offshore", "lat": 29.3, "lon": -90.6, "conditions": {}}]
        cache = {}
        ingest.storm_passes(res, cache, now, path=p)
        self.assertEqual(res[0]["conditions"]["storm"], {"days": 0.0, "hu": True, "name": "Ida"})
        self.assertNotIn("storm", res[1]["conditions"]); self.assertNotIn("storm", res[2]["conditions"])
        # ten days later, no storm in the file: still remembered
        with open(p, "w") as f:
            json.dump({"storms": []}, f)
        res2 = [{"id": "near", "zone": "inshore", "lat": 29.26, "lon": -90.66, "conditions": {}}]
        ingest.storm_passes(res2, cache, now + timedelta(days=10), path=p)
        self.assertEqual(res2[0]["conditions"]["storm"]["days"], 10.0)
        # after 46 days it's forgotten
        res3 = [{"id": "near", "zone": "inshore", "lat": 29.26, "lon": -90.66, "conditions": {}}]
        ingest.storm_passes(res3, cache, now + timedelta(days=46), path=p)
        self.assertNotIn("storm", res3[0]["conditions"]); self.assertNotIn(("storm", "near"), cache)
        shutil.rmtree(d)

    def test_swamp_kill_lasts_a_year(self):
        d = tempfile.mkdtemp(); p = os.path.join(d, "t.json")
        now = datetime(2026, 9, 1, 12, tzinfo=timezone.utc)
        with open(p, "w") as f:
            json.dump({"storms": [{"name": "Ida", "points": [[30.1, -90.6, 0, 110, "Hurricane", "x"]]}]}, f)
        spot = lambda: [{"id": "maurepas", "zone": "inshore", "lat": 30.25, "lon": -90.5, "conditions": {}},
                        {"id": "pont", "zone": "inshore", "lat": 30.15, "lon": -90.1, "conditions": {}}]
        cache = {}
        ingest.storm_passes(spot(), cache, now, path=p)
        with open(p, "w") as f:
            json.dump({"storms": []}, f)
        r = spot(); ingest.storm_passes(r, cache, now + timedelta(days=200), path=p)
        self.assertEqual(r[0]["conditions"]["storm"], {"days": 200.0, "hu": True, "name": "Ida", "kill": True})
        self.assertNotIn("storm", r[1]["conditions"]); self.assertNotIn(("storm", "pont"), cache)
        r = spot(); ingest.storm_passes(r, cache, now + timedelta(days=371), path=p)
        self.assertNotIn("storm", r[0]["conditions"]); self.assertNotIn(("storm", "maurepas"), cache)
        shutil.rmtree(d)


class FewerRequests(unittest.TestCase):
    """Tide predictions kept for the day; one alerts request for every spot, with a per-spot fallback."""
    def tearDown(self):
        fakes.install(ingest)

    def test_tides_kept_for_the_day(self):
        from oc_ingest import outlook, marine
        fakes.install(ingest)
        # early in the UTC day, so "30 minutes later" is still the same day whenever the tests run
        now, cache = fakes.now.replace(hour=1, minute=0, second=0, microsecond=0), {}
        a = outlook.tide_pts("8761724", now, cache)
        self.assertEqual(outlook.tide_pts("8761724", now, cache), a)
        self.assertEqual(fakes.CALLS.get("tides"), 1)                       # asked once
        disk = json.loads(json.dumps(cache["tidepred"]))                   # as saved and loaded
        self.assertEqual(outlook.tide_pts("8761724", now + timedelta(minutes=30), {"tidepred": disk}), a)
        self.assertEqual(fakes.CALLS.get("tides"), 1)
        outlook.tide_pts("8761724", now + timedelta(days=1), {"tidepred": disk})
        self.assertEqual(fakes.CALLS.get("tides"), 2)                       # a new day: asked again
        t = now - timedelta(minutes=6)
        self.assertEqual(marine.six_minute_tide("8761724", t, cache), 0.8)
        self.assertEqual(marine.six_minute_tide("8761724", t + timedelta(minutes=3), cache), 0.8)
        self.assertEqual(fakes.CALLS.get("tides6"), 1)

    def test_hourly_tide_kept_for_the_day(self):
        from oc_ingest import outlook
        fakes.install(ingest)
        fakes.CALLS.pop("tidesh", None)
        now, cache = fakes.now.replace(hour=1, minute=20, second=0, microsecond=0), {}
        a = outlook.tide_hourly("8761724", now, cache)
        self.assertEqual(len(a["v"]), 72)
        self.assertEqual(a["t0"], (now.replace(minute=0) - timedelta(hours=18)).isoformat())
        self.assertAlmostEqual(a["v"][0] / 100, 0.6 + 0.5 * math.cos(2 * math.pi / 24.8), places=2)   # the fake's hour 1
        disk = json.loads(json.dumps(cache["tidepred"]))                   # as saved and loaded
        self.assertEqual(len(disk["hourly|8761724"]["v"]), 91)              # the day asked: 18 h before it to 72 h after
        b = outlook.tide_hourly("8761724", now + timedelta(hours=20), {"tidepred": disk})
        self.assertEqual(fakes.CALLS.get("tidesh"), 1)                      # asked once for the whole UTC day
        self.assertEqual(len(b["v"]), 70)                                   # 21:00: to the asked curve's end, 72 h on
        self.assertEqual(b["v"][:52], a["v"][20:])                          # the same day's curve, 20 h on
        outlook.tide_hourly("8761724", now + timedelta(days=1), cache)
        self.assertEqual(fakes.CALLS.get("tidesh"), 2)                      # a new day: asked again

    def test_hourly_tide_failure_is_tried_again(self):
        from oc_ingest import outlook
        fakes.install(ingest)
        fakes.CALLS.pop("tidesh", None)
        d0 = fakes.now.replace(hour=0, minute=0, second=0, microsecond=0)
        cache = {}
        outlook.tide_hourly("8761724", d0 + timedelta(hours=2), cache)                  # yesterday's curve, say
        good = cache["tidepred"]["hourly|8761724"]["v"]                                  # from d0 - 18 h, 91 hours
        try:
            for bad in ("none", "error", "short"):
                fakes.STATE["tidesh_bad"] = bad
                # the next day, late: CO-OPS fails, so yesterday's curve answers (it reaches 24 h past 23:00)
                late = d0 + timedelta(days=1, hours=23, minutes=50)
                c = json.loads(json.dumps(cache))
                fakes.CALLS["tidesh"] = 1
                got = [outlook.tide_hourly("8761724", late + timedelta(minutes=k), c) for k in (0, 1, 2, 3, 4)]
                self.assertEqual(fakes.CALLS["tidesh"], 4, bad)             # asked again on later runs, 3 times a day
                self.assertEqual(c["tidepred"]["hourly|8761724"]["tries"], 3)
                for g in got:
                    self.assertEqual(g["t0"], (late.replace(minute=0) - timedelta(hours=18)).isoformat())
                    self.assertEqual(len(g["v"]), 44)                       # to 48 h after yesterday's start: 25 h on
                    self.assertEqual(g["v"], good[47:])                     # from d0 + 29 h
            # no curve kept at all: nothing, and still at most 3 tries a day
            c = {}
            fakes.CALLS["tidesh"] = 0
            for k in range(5):
                self.assertIsNone(outlook.tide_hourly("8761819", d0 + timedelta(hours=1, minutes=k), c))
            self.assertEqual(fakes.CALLS["tidesh"], 3)
            # a good answer on a later try is kept, and the station isn't asked again that day
            c, fakes.CALLS["tidesh"] = {}, 0
            outlook.tide_hourly("8761819", d0 + timedelta(hours=1), c)
            fakes.STATE.pop("tidesh_bad")
            ok = outlook.tide_hourly("8761819", d0 + timedelta(hours=2), c)
            outlook.tide_hourly("8761819", d0 + timedelta(hours=3), c)
            self.assertEqual((len(ok["v"]), fakes.CALLS["tidesh"]), (72, 2))
            self.assertNotIn("tries", c["tidepred"]["hourly|8761819"])
        finally:
            fakes.STATE.pop("tidesh_bad", None)

    def test_tide_stations_ask_harmonic_stations_only(self):
        from oc_ingest import outlook
        fakes.install(ingest)
        fakes.CALLS.pop("tidesh", None)
        st, cv = outlook.tide_stations(fakes.now, {})
        harm = [s["id"] for s in st if s["kind"] == "harmonic"]
        self.assertEqual(fakes.CALLS.get("tidesh"), len(harm))              # subordinates aren't asked
        self.assertEqual(set(cv), set(harm))

    def test_alerts_fall_back_to_each_spot(self):
        from oc_ingest import marine
        fakes.install(ingest)
        fakes.STATE["alerts_batch_down"] = True
        try:
            cache, spot = {}, {"id": "x", "lat": 29.3, "lon": -90.0}
            marine.prefetch_alerts([spot], cache)
            self.assertNotIn(("alerts", "x"), cache)
            self.assertEqual([a["event"] for a in marine.spot_alerts(spot, cache)], ["Small Craft Advisory"])
            self.assertEqual(fakes.CALLS.get("nws-point"), 1)
        finally:
            fakes.STATE.pop("alerts_batch_down", None)
        sq = [[[-91, 28], [-90, 28], [-90, 29], [-91, 29], [-91, 28]]]
        self.assertTrue(marine.in_geometry(28.5, -90.6, {"type": "MultiPolygon", "coordinates": [sq]}))
        self.assertFalse(marine.in_geometry(28.5, -89.6, {"type": "Polygon", "coordinates": sq}))

    def test_severe_alerts_listed_first(self):
        from oc_ingest import marine
        f = lambda e, sv: {"properties": {"event": e, "severity": sv}}
        got = marine._alert_list([f("Small Craft Advisory", "Minor"), f("Gale Warning", "Moderate"), f("Hurricane Warning", "Extreme")])
        self.assertEqual([a["event"] for a in got], ["Hurricane Warning", "Gale Warning", "Small Craft Advisory"])


class DeadChlorophyllSets(unittest.TestCase):
    """The old per-spot VIIRS chlorophyll sets are asked for their newest image once a day and skipped when too old
    or silent, so their timeouts don't cost a minute of each run or knock out the sea temperature server."""
    def setUp(self):
        from oc_ingest import satellite
        self.sat, self.calls, self.newest = satellite, [], {}
        def fake(url, *a, **k):
            self.calls.append(url)
            ds = url.split("/griddap/")[1].split(".json")[0]
            base = url.split("/griddap/")[0]
            if url.endswith("?time[(last)]"):
                t = self.newest.get(base)
                return {"table": {"rows": [[t]]}} if t else None
            return {"table": {"rows": [[self.newest[base], 0.0, 31.0, -92.0, 1.5]]}} if self.newest.get(base) else None
        satellite.get_json = fake
        satellite._SAT_DISABLED, satellite._SAT_FAILS = False, 0

    def tearDown(self):
        self.sat._SAT_DISABLED, self.sat._SAT_FAILS = False, 0
        fakes.install(ingest)

    def test_old_and_silent_sets_are_skipped_for_a_day(self):
        sat, now = self.sat, datetime.now(timezone.utc)
        old = (now - timedelta(days=30)).strftime("%Y-%m-%dT12:00:00Z")
        self.newest = {sat.CHL_SETS[0][0]: old, sat.CHL_SETS[1][0]: old}      # the third doesn't answer at all
        cache = {}
        self.assertIsNone(sat.sat_chlorophyll(31.0, -92.0, cache, now))      # an inland spot, outside the shelf box
        self.assertIsNone(sat.sat_chlorophyll(32.0, -93.0, cache, now))
        self.assertEqual(len(self.calls), 3)                                 # one date question per set, no spot requests
        self.assertTrue(all(u.endswith("?time[(last)]") for u in self.calls))
        nxt = {"chlold": json.loads(json.dumps(cache["chlold"]))}            # the next run, as saved and loaded
        sat.sat_chlorophyll(31.0, -92.0, nxt, now + timedelta(hours=5))
        self.assertEqual(len(self.calls), 3)                                 # not asked again within the day
        fresh = (now - timedelta(days=1)).strftime("%Y-%m-%dT12:00:00Z")
        self.newest = {sat.CHL_SETS[0][0]: fresh}                            # NOAA restarted the first set
        later = now + timedelta(hours=sat.CHL_RECHECK_H + 1)
        got = sat.sat_chlorophyll(31.0, -92.0, {"chlold": nxt["chlold"]}, later)
        self.assertEqual(got[0], 1.5)                                        # checked again a day later, and used

