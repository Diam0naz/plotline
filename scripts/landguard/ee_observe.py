#!/usr/bin/env python3
"""
Land Guard — Earth Engine change observation for one parcel.

Produces the `observation` JSON that the Land Guard decision logic
(server/landguard/changewatch.mjs `evaluateChange`) consumes. In the MVP the
operator runs this by hand for a parcel, then pastes the JSON into the console's
"Run a change check" box. It is a STANDALONE operator tool, deliberately kept
outside the zero-dependency Node server.

It compares a baseline window with a current window over the parcel boundary:
  - Sentinel-2 NDVI  -> dropPct   (vegetation loss / clearing)
  - Sentinel-2 NDBI  -> rise      (bare ground / built-up)
  - Sentinel-1 VV dB -> backscatterChangeDb (new structures; through cloud)
  - Google Open Buildings footprints inside the boundary -> buildingsNow
  - Sentinel-2 cloud probability -> cloudFraction

NOTE: the live Earth Engine path has NOT been run in this environment (no network
/ EE auth here). The observation ASSEMBLY and shape validation are covered by
`--self-test`. Verify the EE queries against your own project before relying on
numbers. See ./README.md.

Auth (service account), from the same env the server uses:
  GEE_SERVICE_ACCOUNT_JSON  (the whole key file, inline)         -- recommended
  or GEE_CLIENT_EMAIL + GEE_PRIVATE_KEY (PEM, \n-escaped ok)
  or `earthengine authenticate` creds + GEE_PROJECT_ID
"""

import argparse
import json
import os
import sys


# ---- pure, offline-testable core -------------------------------------------

def assemble_observation(raw, baseline_buildings=0, window=None):
    """Turn raw per-window band means into the changewatch observation shape."""
    ndvi_b, ndvi_c = raw.get("ndvi_base"), raw.get("ndvi_cur")
    ndbi_b = raw.get("ndbi_base") or 0.0
    ndbi_c = raw.get("ndbi_cur") or 0.0
    vv_b, vv_c = raw.get("vv_base"), raw.get("vv_cur")

    obs = {}
    if window:
        obs["window"] = window
    if ndvi_b is not None and ndvi_c is not None:
        drop = (ndvi_b - ndvi_c) / ndvi_b if ndvi_b > 0 else 0.0
        obs["ndvi"] = {"baseline": round(ndvi_b, 4), "current": round(ndvi_c, 4),
                       "dropPct": round(max(0.0, drop), 4)}
    obs["ndbi"] = {"baseline": round(ndbi_b, 4), "current": round(ndbi_c, 4),
                   "rise": round(ndbi_c - ndbi_b, 4)}
    if vv_b is not None and vv_c is not None:
        obs["sar"] = {"backscatterChangeDb": round(vv_c - vv_b, 2)}
    obs["buildingsNow"] = int(raw.get("buildings_now") or 0)
    obs["newBuildings"] = max(0, obs["buildingsNow"] - int(baseline_buildings or 0))
    obs["cloudFraction"] = round(float(raw.get("cloud_frac") or 0.0), 3)
    return obs


def validate_observation(obs):
    """Return a list of problems (empty = valid), matching what changewatch reads."""
    problems = []
    if "ndvi" in obs and not (0.0 <= obs["ndvi"]["dropPct"] <= 1.0):
        problems.append("ndvi.dropPct must be within 0..1")
    if not isinstance(obs.get("newBuildings"), int) or obs["newBuildings"] < 0:
        problems.append("newBuildings must be a non-negative integer")
    if not (0.0 <= obs.get("cloudFraction", 0.0) <= 1.0):
        problems.append("cloudFraction must be within 0..1")
    if "sar" in obs and not isinstance(obs["sar"]["backscatterChangeDb"], (int, float)):
        problems.append("sar.backscatterChangeDb must be a number")
    return problems


# ---- Earth Engine (lazy import so --self-test needs no earthengine-api) -----

def _init_ee(project):
    import ee
    sa_json = os.environ.get("GEE_SERVICE_ACCOUNT_JSON")
    email = os.environ.get("GEE_CLIENT_EMAIL")
    key = os.environ.get("GEE_PRIVATE_KEY")
    proj = project or os.environ.get("GEE_PROJECT_ID")
    if sa_json:
        data = json.loads(sa_json)
        creds = ee.ServiceAccountCredentials(data["client_email"], key_data=data["private_key"])
        ee.Initialize(creds, project=proj or data.get("project_id"))
    elif email and key:
        creds = ee.ServiceAccountCredentials(email, key_data=key.replace("\\n", "\n"))
        ee.Initialize(creds, project=proj)
    else:
        ee.Initialize(project=proj)  # relies on `earthengine authenticate` creds
    return ee


def _s2_cloud_masked(ee, geom, start, end, max_cloud_prob):
    """Sentinel-2 SR joined to s2cloudless, cloudy pixels masked out. Per-pixel, not
    the scene-level CLOUDY_PIXEL_PERCENTAGE flag, so NDVI/NDBI aren't skewed by cloud."""
    s2 = (ee.ImageCollection("COPERNICUS/S2_SR_HARMONIZED")
          .filterBounds(geom).filterDate(start, end))
    probs = (ee.ImageCollection("COPERNICUS/S2_CLOUD_PROBABILITY")
             .filterBounds(geom).filterDate(start, end))
    joined = ee.ImageCollection(ee.Join.saveFirst("cloud").apply(
        primary=s2, secondary=probs,
        condition=ee.Filter.equals(leftField="system:index", rightField="system:index")))

    def _mask(img):
        img = ee.Image(img)
        prob = ee.Image(img.get("cloud")).select("probability")
        return img.updateMask(prob.lt(max_cloud_prob))

    return joined.map(_mask)


def fetch_from_ee(boundary, windows, project=None, min_confidence=0.70, max_cloud_prob=40):
    ee = _init_ee(project)
    ring = [[p["lon"], p["lat"]] for p in boundary]
    geom = ee.Geometry.Polygon([ring])
    (b0, b1), (c0, c1) = windows["baseline"], windows["current"]

    def s2_ndxi(start, end):
        col = _s2_cloud_masked(ee, geom, start, end, max_cloud_prob)
        if col.size().getInfo() == 0:  # no usable imagery in this window
            return None, None
        img = col.median()
        stats = (img.normalizedDifference(["B8", "B4"]).rename("ndvi")
                 .addBands(img.normalizedDifference(["B11", "B8"]).rename("ndbi"))
                 .reduceRegion(ee.Reducer.mean(), geom, 10, maxPixels=int(1e9)).getInfo())
        return stats.get("ndvi"), stats.get("ndbi")

    def s1_vv(start, end):
        col = (ee.ImageCollection("COPERNICUS/S1_GRD")
               .filterBounds(geom).filterDate(start, end)
               .filter(ee.Filter.eq("instrumentMode", "IW"))
               .filter(ee.Filter.listContains("transmitterReceiverPolarisation", "VV"))
               .select("VV"))
        if col.size().getInfo() == 0:
            return None
        # Speckle-reduce before comparing (S1_GRD is already border-noise corrected).
        img = col.mean().focal_median(30, "circle", "meters")
        return img.reduceRegion(ee.Reducer.mean(), geom, 10, maxPixels=int(1e9)).getInfo().get("VV")

    def cloud_fraction(start, end):
        probs = (ee.ImageCollection("COPERNICUS/S2_CLOUD_PROBABILITY")
                 .filterBounds(geom).filterDate(start, end).select("probability"))
        if probs.size().getInfo() == 0:
            return 0.0
        mean = probs.mean().reduceRegion(ee.Reducer.mean(), geom, 10, maxPixels=int(1e9)).getInfo().get("probability")
        return (mean or 0.0) / 100.0

    ndvi_b, ndbi_b = s2_ndxi(b0, b1)
    ndvi_c, ndbi_c = s2_ndxi(c0, c1)
    buildings_now = int((ee.FeatureCollection("GOOGLE/Research/open-buildings/v3/polygons")
                         .filter("confidence >= %f" % min_confidence)
                         .filterBounds(geom)).size().getInfo())
    return {
        "ndvi_base": ndvi_b, "ndvi_cur": ndvi_c,
        "ndbi_base": ndbi_b, "ndbi_cur": ndbi_c,
        "vv_base": s1_vv(b0, b1), "vv_cur": s1_vv(c0, c1),
        "buildings_now": buildings_now,
        "cloud_frac": cloud_fraction(c0, c1),
    }


def post_watch(base_url, parcel_id, token, obs, timeout=30):
    """POST the observation straight to the Land Guard watch endpoint (automation:
    no manual paste). Stdlib only, no extra deps."""
    import urllib.request
    url = base_url.rstrip("/") + "/api/landguard/parcel/" + parcel_id + "/watch"
    body = json.dumps({"observation": obs}).encode()
    req = urllib.request.Request(url, data=body, method="POST", headers={
        "content-type": "application/json", "authorization": "Bearer " + token})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.status, json.loads(resp.read().decode())


# ---- CLI --------------------------------------------------------------------

def normalize_boundary(raw):
    """Accept a boundary as [{lat,lon}] (what the server emits), as GeoJSON [lon,lat]
    pairs, or as a GeoJSON geometry/Feature — and return [{lat,lon}]. A repeated
    closing vertex is dropped."""
    if isinstance(raw, dict):  # a GeoJSON Feature or geometry
        geom = raw.get("geometry", raw)
        coords = geom.get("coordinates") if isinstance(geom, dict) else None
        if coords:
            raw = coords[0]  # outer ring of a Polygon
    pts = []
    for p in (raw or []):
        if isinstance(p, dict):
            pts.append({"lat": float(p["lat"]), "lon": float(p["lon"])})
        elif isinstance(p, (list, tuple)) and len(p) >= 2:
            pts.append({"lon": float(p[0]), "lat": float(p[1])})  # GeoJSON is [lon, lat]
    if len(pts) >= 2 and pts[0] == pts[-1]:
        pts = pts[:-1]
    return pts


def _parcel_from_doc(doc):
    """Accept the /api/landguard/parcel/:id response, a bare parcel, a boundary list,
    or a GeoJSON geometry/Feature. Returns (boundary, baseline_buildings, parcel_id)."""
    parcel = doc.get("parcel", doc) if isinstance(doc, dict) else doc
    if isinstance(parcel, list):
        return normalize_boundary(parcel), 0, None
    raw = parcel.get("boundary", parcel) if isinstance(parcel, dict) else parcel
    baseline_buildings = (parcel.get("baseline") or {}).get("buildingsNow", 0) if isinstance(parcel, dict) else 0
    pid = parcel.get("id") if isinstance(parcel, dict) else None
    return normalize_boundary(raw), baseline_buildings, pid


def _self_test():
    raw = {"ndvi_base": 0.72, "ndvi_cur": 0.41, "ndbi_base": -0.10, "ndbi_cur": 0.18,
           "vv_base": -11.2, "vv_cur": -6.9, "buildings_now": 4, "cloud_frac": 0.31}
    obs = assemble_observation(raw, baseline_buildings=2,
                               window={"from": "2026-10-01", "to": "2026-10-31"})
    problems = validate_observation(obs)
    assert not problems, problems
    assert abs(obs["ndvi"]["dropPct"] - 0.4306) < 1e-3, obs["ndvi"]
    assert obs["ndbi"]["rise"] == 0.28, obs["ndbi"]
    assert obs["sar"]["backscatterChangeDb"] == 4.3, obs["sar"]
    assert obs["newBuildings"] == 2 and obs["buildingsNow"] == 4
    assert obs["cloudFraction"] == 0.31
    # empty windows (no imagery) must not crash or fabricate signals
    empty = assemble_observation({}, baseline_buildings=0)
    assert validate_observation(empty) == [] and "ndvi" not in empty and empty["newBuildings"] == 0
    # boundary normalisation accepts {lat,lon}, GeoJSON [lon,lat], and a closed ring
    geojson_ring = [[8.5, 9.0], [8.6, 9.0], [8.6, 9.1], [8.5, 9.0]]
    norm = normalize_boundary(geojson_ring)
    assert norm == [{"lon": 8.5, "lat": 9.0}, {"lon": 8.6, "lat": 9.0}, {"lon": 8.6, "lat": 9.1}], norm
    assert normalize_boundary([{"lat": 1.0, "lon": 2.0}, {"lat": 1.0, "lon": 3.0}, {"lat": 2.0, "lon": 3.0}]) == \
        [{"lat": 1.0, "lon": 2.0}, {"lat": 1.0, "lon": 3.0}, {"lat": 2.0, "lon": 3.0}]
    print(json.dumps(obs, indent=2))
    print("self-test OK", file=sys.stderr)


def main():
    ap = argparse.ArgumentParser(description="Earth Engine change observation for a Land Guard parcel")
    ap.add_argument("--parcel", help="parcel JSON file (the /api/landguard/parcel/:id response, or a bare parcel)")
    ap.add_argument("--baseline", nargs=2, metavar=("START", "END"), help="baseline window, YYYY-MM-DD")
    ap.add_argument("--current", nargs=2, metavar=("START", "END"), help="current window, YYYY-MM-DD")
    ap.add_argument("--baseline-buildings", type=int, default=None,
                    help="building count recorded at onboarding (else taken from the parcel's baseline)")
    ap.add_argument("--project", help="Earth Engine project id (else GEE_PROJECT_ID)")
    ap.add_argument("--min-confidence", type=float, default=0.70, help="Open Buildings confidence threshold")
    ap.add_argument("--max-cloud-prob", type=int, default=40, help="s2cloudless probability (%%) above which a pixel is masked")
    ap.add_argument("--observation-file", help="post/print an existing observation JSON instead of computing one")
    ap.add_argument("--post", metavar="BASE_URL", help="POST the observation to BASE_URL/api/landguard/parcel/<id>/watch")
    ap.add_argument("--parcel-id", help="parcel id for --post (else taken from the --parcel/--observation file)")
    ap.add_argument("--token", help="operator bearer token for --post (else ADMIN_TOKEN env)")
    ap.add_argument("--self-test", action="store_true", help="run the offline assembly/validation test and exit")
    args = ap.parse_args()

    if args.self_test:
        _self_test()
        return

    parcel_id = args.parcel_id

    if args.observation_file:
        with open(args.observation_file) as fh:
            obs = json.load(fh)
    else:
        if not (args.parcel and args.baseline and args.current):
            ap.error("--parcel, --baseline and --current are required (or use --observation-file / --self-test)")
        with open(args.parcel) as fh:
            boundary, baseline_buildings, pid = _parcel_from_doc(json.load(fh))
        parcel_id = parcel_id or pid
        if not boundary or len(boundary) < 3:
            ap.error("the parcel has no usable boundary")
        if args.baseline_buildings is not None:
            baseline_buildings = args.baseline_buildings
        window = {"baseline": {"from": args.baseline[0], "to": args.baseline[1]},
                  "current": {"from": args.current[0], "to": args.current[1]}}
        try:
            raw = fetch_from_ee(boundary, {"baseline": tuple(args.baseline), "current": tuple(args.current)},
                                project=args.project, min_confidence=args.min_confidence,
                                max_cloud_prob=args.max_cloud_prob)
        except ImportError:
            ap.error("earthengine-api is not installed: pip install earthengine-api")
        obs = assemble_observation(raw, baseline_buildings=baseline_buildings, window=window)

    problems = validate_observation(obs)
    if problems:
        print("WARNING: " + "; ".join(problems), file=sys.stderr)

    if args.post:
        token = args.token or os.environ.get("ADMIN_TOKEN")
        if not parcel_id:
            ap.error("--post needs a parcel id (--parcel-id, or a --parcel/--observation file that has one)")
        if not token:
            ap.error("--post needs an operator token (--token or ADMIN_TOKEN)")
        status, resp = post_watch(args.post, parcel_id, token, obs)
        print(json.dumps({"posted": status, "response": resp}, indent=2))
    else:
        print(json.dumps(obs, indent=2))


if __name__ == "__main__":
    main()
