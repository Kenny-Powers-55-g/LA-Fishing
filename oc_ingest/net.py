"""HTTP helpers (retries, mirrors, host-down tracking) and unit conversions.

Part of the ingestion worker; see ingest.py for usage."""
import gzip, json, math, threading, time
from datetime import datetime
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlparse
from urllib.request import Request, urlopen

from .config import APP, CONTACT, log, UTC


# ---------------------------------------------------------------- HTTP
# Hosts that time out when hit by several workers at once get a small concurrency limit.
_HOST_GATES = {"open-meteo.com": threading.Semaphore(2), "api.weather.gov": threading.Semaphore(3)}

# NOAA ERD's ERDDAP is sometimes busy (HTTP 503); upwell is its sister server with the same datasets.
ERDDAP_MIRRORS = ("https://coastwatch.pfeg.noaa.gov/erddap", "https://upwell.pfeg.noaa.gov/erddap")

def erddap_json(path, tries=1, timeout=12):
    """GET an ERDDAP path (e.g. 'griddap/jplMURSST41.json?...') from the first mirror that answers."""
    for base in ERDDAP_MIRRORS:
        j = get_json(f"{base}/{path}", tries=tries, timeout=timeout)
        if j is not None:
            return j
    return None

# A host that keeps failing is skipped for the rest of the run, so one slow or broken service can't eat the
# whole time budget (Open-Meteo, for one, sometimes stops answering for a while).
HOST_GIVE_UP = 6                      # failed calls in a row
_HOST_FAILS, _HOST_LOCK = {}, threading.Lock()
_NOT_FOUND = set()                    # URLs that answered 404: really missing, not just a blip

def host_down(url):
    with _HOST_LOCK:
        return _HOST_FAILS.get(urlparse(url).netloc, 0) >= HOST_GIVE_UP

def host_result(url, ok):
    host = urlparse(url).netloc
    with _HOST_LOCK:
        if ok:
            _HOST_FAILS[host] = 0
            return
        _HOST_FAILS[host] = _HOST_FAILS.get(host, 0) + 1
        if _HOST_FAILS[host] == HOST_GIVE_UP:
            log.warning("%s failed %d times in a row; skipping it for the rest of this run", host, HOST_GIVE_UP)

def _body(r):
    """A response's bytes, unzipped when the server sent them gzip-compressed (asked for with GZIP below: a
    weather.gov forecast grid is 231 kB plain and 11 kB compressed)."""
    body = r.read()
    enc = (getattr(r, "headers", None) or {}).get("Content-Encoding", "")
    return gzip.decompress(body) if "gzip" in str(enc).lower() else body

GZIP = {"Accept-Encoding": "gzip"}

def get_json(url, params=None, tries=3, timeout=None, headers=None):
    if params:
        url += "?" + urlencode(params)
    if host_down(url):
        return None
    # Chlorophyll / busy mirrors: fail faster so one stuck host does not eat the job budget
    # (only when the caller didn't ask for a wait on purpose, like the 90 s for 0.6 MB chlorophyll passes)
    if timeout is None and ("erddap" in url or "coastwatch" in url):
        timeout, tries = 12, min(tries, 1)
    timeout = timeout or 15
    hdr = {"User-Agent": f"{APP} ({CONTACT})", **GZIP, **(headers or {})}
    gate = next((g for host, g in _HOST_GATES.items() if host in url), None)
    for i in range(tries):
        try:
            req = Request(url, headers=hdr)
            if gate:
                gate.acquire()
            try:
                with urlopen(req, timeout=timeout) as r:
                    body = _body(r)
                host_result(url, True)
                try:
                    return json.loads(body)
                except UnicodeDecodeError:                # some ArcGIS servers send Windows-1252 text
                    return json.loads(body.decode("cp1252", "replace"))
            finally:
                if gate:
                    gate.release()
        except HTTPError as e:
            log.warning("HTTP %s for %s", e.code, url)
            if e.code < 500:
                host_result(url, True)                    # the server answered; the request was the problem
                return None
        except (URLError, TimeoutError, OSError, ValueError, EOFError) as e:   # ValueError: not JSON; EOFError: cut-off gzip
            log.warning("fetch failed (%s): %s", str(e)[:120], url)
        if i + 1 < tries:
            time.sleep(2 ** i)
    host_result(url, False)
    return None

def get_bytes(url, timeout=60, quiet_404=False):
    """Raw bytes of a download (zip files), or None."""
    try:
        with urlopen(Request(url, headers={"User-Agent": f"{APP} ({CONTACT})"}), timeout=timeout) as r:
            return r.read()
    except HTTPError as e:
        if not (quiet_404 and e.code == 404):
            log.warning("fetch failed (HTTP %s): %s", e.code, url)
    except (URLError, TimeoutError, OSError) as e:
        log.warning("fetch failed (%s): %s", e, url)
    return None

def get_text(url, params=None, quiet_404=False):
    if params:
        url += "?" + urlencode(params)
    if host_down(url):
        return None
    try:
        with urlopen(Request(url, headers={"User-Agent": f"{APP} ({CONTACT})", **GZIP}), timeout=20) as r:
            txt = _body(r).decode("utf-8", "replace")
        host_result(url, True)
        return txt
    except HTTPError as e:
        host_result(url, e.code < 500)
        if e.code == 404:
            _NOT_FOUND.add(url)
        if not (quiet_404 and e.code == 404):
            log.warning("fetch failed (HTTP %s): %s", e.code, url)
    except (URLError, TimeoutError, OSError, EOFError) as e:
        host_result(url, False)
        log.warning("fetch failed (%s): %s", e, url)
        return None

def miles(lat1, lon1, lat2, lon2):
    p1, p2 = math.radians(lat1), math.radians(lat2)
    a = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lon2 - lon1) / 2) ** 2
    return 3959 * 2 * math.asin(math.sqrt(a))

def fnum(x):
    try:
        return float(x)
    except (TypeError, ValueError):
        return None

def parse_gmt(s):
    return datetime.strptime(s, "%Y-%m-%d %H:%M").replace(tzinfo=UTC)

# ---------------------------------------------------------------- conversions
def f_from_c(c): return c * 9 / 5 + 32

def psu(cond_ms_cm, temp_c):
    """Practical salinity (PSS-78) from conductivity at temp_c, 1 atm."""
    R = cond_ms_cm / 42.914
    rt = 0.6766097 + temp_c * (0.0200564 + temp_c * (1.104259e-4 + temp_c * (-6.9698e-7 + temp_c * 1.0031e-9)))
    Rt = R / rt
    if Rt <= 0:
        return 0.0
    a = [0.008, -0.1692, 25.3851, 14.0941, -7.0261, 2.7081]
    b = [0.0005, -0.0056, -0.0066, -0.0375, 0.0636, -0.0144]
    A = sum(a[i] * Rt ** (i / 2) for i in range(6))
    B = sum(b[i] * Rt ** (i / 2) for i in range(6))
    return max(0.0, A + (temp_c - 15) / (1 + 0.0162 * (temp_c - 15)) * B)
