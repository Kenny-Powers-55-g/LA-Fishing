"""Grid USGS's sonar survey of the lower Atchafalaya Basin lakes for the depth tiles (depth_build.py --lakes).

Source: Kroes, D.E., 2022, Mean bed elevations of waterbodies on the Atchafalaya River floodplain, Louisiana (USGS data
release, doi:10.5066/P94GULXE, ScienceBase item 60c11307d34e86b938941299; public domain, credit the DOI). Single-beam
sonar 2014-2017, bed elevation in metres NAVD88 (field Botel_m) from sonar depth under an RTK-GPS water surface,
about +-0.1 m. Download `Atchpointbathy.ppkx` (the points) and `Mean_Bed_Elevations.ppkx` (the lake outlines), both
7-zip archives: unpack each (7z x) and pass the folders.

These lakes aren't tidal, so their depths aren't below low tide (MLLW) like the rest of the map: they're below the
river's usual low level at Morgan City, REF_GAGE_FT on USGS gauge 07381600 (Lower Atchafalaya River at Morgan City),
whose zero is GAGE_DATUM_FT NAVD88. REF_GAGE_FT is the 10th percentile of its daily mean stage 2006-2015 (2.09 ft; the
last 120 days of 2026 gave 2.0-2.4 for their low months). The page adds the river's height above that ("right now").

Output: a GeoTIFF on the z14 Web Mercator pixel grid (the build's own), band 1 the bed in m NAVD88, band 2 1 = within
a pixel of a sonar track (a survey), 2 = filled in between tracks inside a surveyed lake (an estimate), 0 = none.
Only the lower basin is used (LAKES_BOX: Six Mile Lake, Grand Lake, Flat and Duck Lakes, Charenton Lake), where the
river level stays close to Morgan City's; farther up the floodway it stands feet higher.

Usage:
  python scripts/depth_lakes.py --points DIR --lakes DIR --out atch_lakes.tif
"""
import argparse, glob, os

LAKES_BOX = (-91.60, 29.70, -91.15, 30.05)      # W S E N; west edge on the region grid (w9160 boxes)
GAGE_DATUM_FT = -1.31                            # USGS 07381600 gauge zero, ft NAVD88 (NWIS site record)
REF_GAGE_FT = 2.1                                # usual low stage on that gauge, ft
REF_NAVD88_FT = round(REF_GAGE_FT + GAGE_DATUM_FT, 2)
FILL_M = 600                                     # fill between tracks only this close to one
ZMAX, R = 14, 6378137.0
RES = 2 * 3.141592653589793 * R / (2 ** ZMAX * 256)

def mercator(lon, lat):
    import numpy as np
    return np.radians(lon) * R, R * np.log(np.tan(np.pi / 4 + np.radians(lat) / 2))

def main(a):
    import numpy as np, pyogrio.raw as raw, shapely, rasterio
    from rasterio.features import rasterize
    from rasterio.warp import transform_geom
    w, s, e, n = LAKES_BOX
    (x0, x1), (y0, y1) = [np.asarray(v) for v in zip(mercator(w, s), mercator(e, n))]
    half = 2 * 3.141592653589793 * R / 2
    c0, c1 = int((x0 + half) // RES), int((x1 + half) // RES) + 1       # z14 pixel columns / rows (rows from the top)
    r0, r1 = int((half - y1) // RES), int((half - y0) // RES) + 1
    W, H = c1 - c0, r1 - r0
    left, top = c0 * RES - half, half - r0 * RES
    tr = rasterio.transform.from_origin(left, top, RES, RES)
    bed_max = REF_NAVD88_FT / 3.28084 - 0.03                            # at least 0.1 ft of water at the usual low

    # sonar points -> the median bed per pixel (2 or more pings)
    X, Y, Z = [], [], []
    for p in sorted(glob.glob(os.path.join(a.points, "**", "*.shp"), recursive=True)):
        meta, _, geom, f = raw.read(p)
        if "Botel_m" not in list(meta["fields"]):
            continue
        g = shapely.from_wkb(geom)
        X.append(shapely.get_x(g)); Y.append(shapely.get_y(g)); Z.append(np.asarray(f[list(meta["fields"]).index("Botel_m")], float))
    X, Y, Z = np.concatenate(X), np.concatenate(Y), np.concatenate(Z)
    ok = (X >= w) & (X < e) & (Y >= s) & (Y < n) & np.isfinite(Z) & (Z > -30) & (Z < bed_max)
    mx, my = mercator(X[ok], Y[ok])
    col = ((mx - left) // RES).astype(int); row = ((top - my) // RES).astype(int)
    z = Z[ok]
    idx = row * W + col
    o = np.lexsort((z, idx)); idx, z = idx[o], z[o]
    u, start, cnt = np.unique(idx, return_index=True, return_counts=True)
    keep = cnt >= 2
    med = z[start + (cnt - 1) // 2]
    bed = np.full(H * W, np.nan, "float32"); bed[u[keep]] = med[keep]; bed = bed.reshape(H, W)
    print(f"{int(ok.sum())} pings in the box, {int(keep.sum())} pixels")

    # widen each track by a pixel (the mean of its sonar neighbours): still within about 10 m of a ping
    def neigh_mean(v, m):
        sm = np.zeros_like(v); nn = np.zeros(v.shape, "float32")
        p = np.pad(np.where(m, v, 0), 1); pm = np.pad(m, 1).astype("float32")
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                sm += p[1 + dy:1 + dy + v.shape[0], 1 + dx:1 + dx + v.shape[1]]
                nn += pm[1 + dy:1 + dy + v.shape[0], 1 + dx:1 + dx + v.shape[1]]
        return sm, nn
    m = ~np.isnan(bed)
    sm, nn = neigh_mean(bed, m)
    grow = ~m & (nn >= 2)
    bed[grow] = sm[grow] / nn[grow]
    surv = ~np.isnan(bed)

    # the surveyed lakes' outlines (NHD polygons USGS measured), on the same grid
    meta, _, geom, f = raw.read(glob.glob(os.path.join(a.lakes, "**", "waterbodies.shp"), recursive=True)[0])
    names = list(meta["fields"]); srcf = f[names.index("Source")]
    shapes = []
    for i, gb in enumerate(geom):
        if str(srcf[i]) not in ("bathy", "bathy_near_bathy", "multibeam"):
            continue
        g = shapely.geometry.shape(transform_geom(meta["crs"], "EPSG:3857", shapely.geometry.mapping(shapely.from_wkb(gb))))
        shapes.append((g, 1))
    lake = rasterize(shapes, out_shape=(H, W), transform=tr, fill=0, dtype="uint8") > 0

    # fill between tracks inside those lakes: a push-pull pyramid (block means down, then back up and smoothed)
    def fill(v):
        m = ~np.isnan(v)
        if min(v.shape) < 4:
            return np.where(m, v, np.nanmean(v) if m.any() else np.nan)
        h2, w2 = (v.shape[0] + 1) // 2, (v.shape[1] + 1) // 2
        vp = np.full((h2 * 2, w2 * 2), np.nan, "float32"); vp[:v.shape[0], :v.shape[1]] = v
        b = vp.reshape(h2, 2, w2, 2); bm = ~np.isnan(b)
        cnt = bm.sum(axis=(1, 3)); sm = np.where(bm, b, 0).sum(axis=(1, 3))
        coarse = fill(np.where(cnt > 0, sm / np.maximum(cnt, 1), np.nan).astype("float32"))
        up = np.kron(coarse, np.ones((2, 2), "float32"))[:v.shape[0], :v.shape[1]]
        m2 = ~np.isnan(up)
        s2, n2 = neigh_mean(np.where(m2, up, 0), m2)
        up = np.where(n2 > 0, s2 / np.maximum(n2, 1), up)
        return np.where(m, v, up)
    # how close to a track: by block (16 px, ~150 m), then dilated FILL_M
    b = 16; hb, wb = -(-H // b), -(-W // b)
    sp = np.zeros((hb * b, wb * b), bool); sp[:H, :W] = surv
    near = sp.reshape(hb, b, wb, b).any(axis=(1, 3))
    for _ in range(int(round(FILL_M / (b * RES)))):
        q = np.pad(near, 1)
        near = q[1:-1, 1:-1] | q[:-2, 1:-1] | q[2:, 1:-1] | q[1:-1, :-2] | q[1:-1, 2:]
    near = np.kron(near, np.ones((b, b), bool))[:H, :W]
    want = lake & ~surv & near
    filled = fill(np.where(surv & lake, bed, np.nan).astype("float32"))
    out = np.where(surv, bed, np.where(want, filled, np.nan)).astype("float32")
    kind = np.where(surv, 1, np.where(want & ~np.isnan(filled), 2, 0)).astype("uint8")
    out[out >= bed_max] = np.nan; kind[np.isnan(out)] = 0
    print(f"survey px {int((kind == 1).sum())}, filled px {int((kind == 2).sum())}; bed m NAVD88 median "
          f"{np.nanmedian(out[kind == 1]):.2f} (tracks), {np.nanmedian(out[kind == 2]):.2f} (filled)")
    with rasterio.open(a.out, "w", driver="GTiff", width=W, height=H, count=2, dtype="float32", crs="EPSG:3857",
                       transform=tr, nodata=np.nan, compress="deflate", predictor=3, tiled=True) as d:
        d.write(out, 1); d.write(kind.astype("float32"), 2)
        d.update_tags(ref_navd88_ft=str(REF_NAVD88_FT), ref_gage_ft=str(REF_GAGE_FT), gauge="USGS 07381600",
                      source="Kroes 2022, doi:10.5066/P94GULXE")

if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--points", required=True); ap.add_argument("--lakes", required=True); ap.add_argument("--out", required=True)
    main(ap.parse_args())
