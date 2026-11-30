#!/usr/bin/env python3
"""
Plotline Land Guard: parcel change detection on Google Earth Engine.

Compares a parcel's recent period with the SAME season one year earlier
(so normal dry-season browning isn't flagged) and reports:

  * clearing      : vegetation lost (NDVI drop on previously vegetated land)
  * construction  : built-up signal rose (NDBI up + NDVI down), or a radar
                    backscatter jump (Sentinel-1 sees through rainy-season cloud)

Construction polygons are checked against Google Open Buildings. A change
with no known footprint nearby is flagged `new_structure_candidate`.

Every finding is UNCONFIRMED until a ground agent verifies it.

    python watch.py parcel.geojson --project my-gcp-project -o result.json
    python watch.py parcel.geojson --project p --current-end 2026-11-30 --days 90
    python watch.py parcel.geojson --project p \
        --baseline 2025-09-01:2025-11-30 --current 2026-09-01:2026-11-30
"""
import argparse
import datetime as dt
import hashlib
import json
import sys

import ee

S2 = "COPERNICUS/S2_SR_HARMONIZED"
S1 = "COPERNICUS/S1_GRD"
OPEN_BUILDINGS = "GOOGLE/Research/open-buildings/v3/polygons"
SCALE = 10  # metres

# Starting thresholds; calibrate them on ground-verified alerts.
DEFAULT_THRESHOLDS = {
    "ndvi_veg_min": 0.40,    # baseline NDVI that counts as "vegetated"
    "ndvi_drop": -0.20,      # NDVI change that counts as clearing
    "ndbi_rise": 0.10,       # NDBI change that counts as built-up gain
    "sar_rise_db": 3.0,      # VV backscatter increase (dB) suggesting a structure
    "min_pixels": 5,         # minimum mapping unit (5 px x 100 m2 = 500 m2)
    "building_conf": 0.75,   # Open Buildings confidence cut-off
    "min_valid_frac": 0.5,   # below this optical coverage, result is low-confidence
}
CLASS_NAMES = {1: "clearing", 2: "construction"}


# ---------------------------------------------------------------- inputs ---

def load_parcel(path):
    with open(path) as f:
        gj = json.load(f)
    if gj.get("type") == "FeatureCollection":
        if len(gj.get("features", [])) != 1:
            raise SystemExit("Expected exactly one parcel feature in the FeatureCollection.")
        feat = gj["features"][0]
    elif gj.get("type") == "Feature":
        feat = gj
    else:
        feat = {"type": "Feature", "properties": {}, "geometry": gj}
    if feat["geometry"]["type"] not in ("Polygon", "MultiPolygon"):
        raise SystemExit("Parcel geometry must be a Polygon or MultiPolygon.")
    feat.setdefault("properties", {})
    return feat


def parse_range(s):
    try:
        a, b = s.split(":")
        return dt.date.fromisoformat(a), dt.date.fromisoformat(b)
    except ValueError:
        raise argparse.ArgumentTypeError("use YYYY-MM-DD:YYYY-MM-DD")


def shift_year(d, years):
    try:
        return d.replace(year=d.year + years)
    except ValueError:  # 29 Feb
        return d.replace(year=d.year + years, day=28)


def resolve_windows(a):
    if a.current:
        cur = a.current
    else:
        end = dt.date.fromisoformat(a.current_end) if a.current_end else dt.date.today()
        cur = (end - dt.timedelta(days=a.days), end)
    base = a.baseline or (shift_year(cur[0], -a.years_back), shift_year(cur[1], -a.years_back))
    if base[1] > cur[0]:
        raise SystemExit("Baseline window must end before the current window starts.")
    # EE filterDate end is exclusive, so add a day
    fmt = lambda r: (r[0].isoformat(), (r[1] + dt.timedelta(days=1)).isoformat())
    return fmt(base), fmt(cur), base, cur


def canonical_hash(obj):
    return hashlib.sha256(json.dumps(obj, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


# ------------------------------------------------------------ composites ---

def s2_collection(region, start, end):
    def mask(img):
        scl = img.select("SCL")
        # drop: 1 saturated, 3 cloud shadow, 8/9 cloud, 10 cirrus, 11 snow
        clear = (scl.neq(1).And(scl.neq(3)).And(scl.neq(8))
                 .And(scl.neq(9)).And(scl.neq(10)).And(scl.neq(11)))
        return (img.select(["B2", "B3", "B4", "B8", "B11"]).divide(10000)
                .updateMask(clear).copyProperties(img, ["system:time_start"]))
    return (ee.ImageCollection(S2).filterBounds(region).filterDate(start, end)
            .filter(ee.Filter.lt("CLOUDY_PIXEL_PERCENTAGE", 80)).map(mask))


def s2_composite(col):
    comp = col.median()
    ndvi = comp.normalizedDifference(["B8", "B4"]).rename("ndvi")
    ndbi = comp.normalizedDifference(["B11", "B8"]).rename("ndbi")
    return comp.addBands(ndvi).addBands(ndbi)


def s1_collection(region, start, end, orbit):
    return (ee.ImageCollection(S1).filterBounds(region).filterDate(start, end)
            .filter(ee.Filter.eq("instrumentMode", "IW"))
            .filter(ee.Filter.listContains("transmitterReceiverPolarisation", "VV"))
            .filter(ee.Filter.eq("orbitProperties_pass", orbit))
            .select(["VV"]))


def s1_composite(col):
    # S1_GRD in EE is already in dB; a 30 m focal median damps speckle
    return col.median().focalMedian(30, "circle", "meters")


# ------------------------------------------------------------------ core ---

def run(feature, base_win, cur_win, th, thumbs=True):
    region = ee.Geometry(feature["geometry"])

    # Gather image counts first and pick the S1 orbit seen in both windows
    s2b, s2c = s2_collection(region, *base_win), s2_collection(region, *cur_win)
    counts = ee.Dictionary({
        "s2_base": s2b.size(), "s2_cur": s2c.size(),
        **{f"s1_{o}_{w}": s1_collection(region, *win, o).size()
           for o in ("ASCENDING", "DESCENDING") for w, win in (("base", base_win), ("cur", cur_win))},
    }).getInfo()
    orbit = max(("ASCENDING", "DESCENDING"),
                key=lambda o: min(counts[f"s1_{o}_base"], counts[f"s1_{o}_cur"]))
    has_s2 = counts["s2_base"] > 0 and counts["s2_cur"] > 0
    has_s1 = min(counts[f"s1_{orbit}_base"], counts[f"s1_{orbit}_cur"]) > 0
    if not (has_s2 or has_s1):
        return {"status": "no_data", "image_counts": counts,
                "message": "No usable Sentinel-1 or Sentinel-2 imagery in one of the windows."}

    empty_mask = ee.Image.constant(0).selfMask()
    if has_s2:
        b2, c2 = s2_composite(s2b), s2_composite(s2c)
        dndvi = c2.select("ndvi").subtract(b2.select("ndvi"))
        dndbi = c2.select("ndbi").subtract(b2.select("ndbi"))
        clearing = b2.select("ndvi").gt(th["ndvi_veg_min"]).And(dndvi.lt(th["ndvi_drop"]))
        build_opt = dndbi.gt(th["ndbi_rise"]).And(dndvi.lt(0))
        valid = b2.select("ndvi").mask().And(c2.select("ndvi").mask()).rename("valid")
    else:
        dndvi = dndbi = empty_mask
        clearing = build_opt = ee.Image.constant(0)
        valid = ee.Image.constant(0).rename("valid")

    if has_s1:
        dvv = s1_composite(s1_collection(region, *cur_win, orbit)).subtract(
            s1_composite(s1_collection(region, *base_win, orbit)))
        # radar rise counts if NDVI also fell, or optical is unavailable
        build_sar = dvv.gt(th["sar_rise_db"]).And(dndvi.lt(0).unmask(1))
    else:
        dvv = empty_mask
        build_sar = ee.Image.constant(0)

    construction = build_opt.unmask(0).Or(build_sar.unmask(0))
    cls = (ee.Image.constant(0).where(clearing.unmask(0), 1)
           .where(construction, 2).rename("cls").toInt().clip(region))
    cls = cls.updateMask(cls.gt(0))
    cls = cls.updateMask(cls.connectedPixelCount(256, True).gte(th["min_pixels"]))

    # Area stats
    area_by_cls = (ee.Image.pixelArea().addBands(cls.unmask(0))
                   .reduceRegion(ee.Reducer.sum().group(1, "cls"), region, SCALE, maxPixels=1e9))
    valid_frac = valid.unmask(0).reduceRegion(ee.Reducer.mean(), region, SCALE, maxPixels=1e9).get("valid")

    # Change polygons, checked against Open Buildings
    buildings = (ee.FeatureCollection(OPEN_BUILDINGS).filterBounds(region)
                 .filter(ee.Filter.gte("confidence", th["building_conf"])))
    stats_img = (ee.Image.cat([dndvi.rename("d_ndvi"), dndbi.rename("d_ndbi"), dvv.rename("d_vv_db")]))
    vectors = cls.reduceToVectors(geometry=region, scale=SCALE, geometryType="polygon",
                                  eightConnected=True, labelProperty="cls",
                                  maxPixels=1e9, bestEffort=True)

    def describe(f):
        g = f.geometry()
        means = stats_img.reduceRegion(ee.Reducer.mean(), g, SCALE)
        return (f.set("area_m2", g.area(1))
                 .set("centroid", g.centroid(1).coordinates())
                 .set("known_buildings_nearby", buildings.filterBounds(g.buffer(10)).size())
                 .set(means))
    vectors = vectors.map(describe).sort("area_m2", False).limit(50)

    payload = {
        "parcel_area_m2": region.area(1),
        "area_by_cls": area_by_cls,
        "valid_frac": valid_frac,
        "known_buildings_in_parcel": buildings.size(),
        "polygons": vectors,
    }
    if thumbs:
        tregion = region.buffer(60).bounds()
        rgb = {"bands": ["B4", "B3", "B2"], "min": 0, "max": 0.3, "dimensions": 512,
               "region": tregion, "format": "png"}
        if has_s2:
            payload["thumb_before"] = b2.getThumbURL(rgb)
            payload["thumb_after"] = c2.getThumbURL(rgb)
            overlay = ee.ImageCollection([
                c2.visualize(bands=["B4", "B3", "B2"], min=0, max=0.3),
                cls.visualize(min=1, max=2, palette=["ffd400", "ff2d2d"], opacity=0.7),
                ee.Image().byte().paint(ee.FeatureCollection([ee.Feature(region)]), 1, 2)
                  .visualize(palette=["00e5ff"]),
            ]).mosaic()
            payload["thumb_change"] = overlay.getThumbURL(
                {"dimensions": 512, "region": tregion, "format": "png"})

    r = ee.Dictionary(payload).getInfo()

    # ---- assemble the client-side report
    parcel_m2 = r["parcel_area_m2"]
    changed = {CLASS_NAMES[int(g["cls"])]: g["sum"] for g in r["area_by_cls"]["groups"] if int(g["cls"]) in CLASS_NAMES}
    findings = []
    for f in r["polygons"]["features"]:
        p = f["properties"]
        kind = CLASS_NAMES.get(int(p["cls"]), "unknown")
        item = {
            "type": kind,
            "area_m2": round(p["area_m2"], 1),
            "centroid_lonlat": [round(c, 6) for c in p["centroid"]],
            "d_ndvi": _r(p.get("d_ndvi")), "d_ndbi": _r(p.get("d_ndbi")), "d_vv_db": _r(p.get("d_vv_db")),
            "geometry": f["geometry"],
            "status": "unconfirmed",
        }
        if kind == "construction":
            item["known_buildings_nearby"] = p["known_buildings_nearby"]
            item["new_structure_candidate"] = p["known_buildings_nearby"] == 0
        findings.append(item)

    valid_frac = r.get("valid_frac") or 0.0
    low_conf = (not has_s2) or valid_frac < th["min_valid_frac"]
    level = alert_level(findings, changed, parcel_m2)
    report = {
        "status": "ok",
        "alert_level": level,
        "confidence": "low" if low_conf else "normal",
        "summary": summarize(level, findings, changed, low_conf, has_s1),
        "parcel_area_ha": round(parcel_m2 / 1e4, 4),
        "changed_area_m2": {k: round(v, 1) for k, v in changed.items()},
        "optical_valid_fraction": round(valid_frac, 3),
        "known_buildings_in_parcel": r["known_buildings_in_parcel"],
        "sensors": {"sentinel2": has_s2, "sentinel1": has_s1, "s1_orbit": orbit if has_s1 else None},
        "image_counts": counts,
        "findings": findings,
        "thumbnails": {k.replace("thumb_", ""): v for k, v in r.items() if k.startswith("thumb_")},
    }
    return report


def _r(v, n=3):
    return None if v is None else round(v, n)


def alert_level(findings, changed, parcel_m2):
    if not findings:
        return "none"
    big_build = any(f["type"] == "construction" and f["area_m2"] >= 500 for f in findings)
    new_struct = any(f.get("new_structure_candidate") for f in findings)
    clearing_m2 = changed.get("clearing", 0)
    big_clear = clearing_m2 >= 2000 or clearing_m2 >= 0.10 * parcel_m2
    if big_build or new_struct or big_clear:
        return "alert"
    return "watch"


def summarize(level, findings, changed, low_conf, has_s1):
    if level == "none":
        msg = "No significant change detected on the parcel."
    else:
        parts = []
        if changed.get("construction"):
            parts.append(f"~{changed['construction']:.0f} m² of possible construction")
        if changed.get("clearing"):
            parts.append(f"~{changed['clearing']:.0f} m² of vegetation clearing")
        n_new = sum(1 for f in findings if f.get("new_structure_candidate"))
        if n_new:
            parts.append(f"{n_new} area(s) with no known building footprint")
        msg = ("ALERT: " if level == "alert" else "Watch: ") + "; ".join(parts) + ". Ground check needed."
    if low_conf:
        msg += " Low confidence: heavy cloud cover" + (", radar used." if has_s1 else ".")
    return msg


# ------------------------------------------------------------------- cli ---

def init_ee(project, key_file):
    if key_file:
        with open(key_file) as f:
            email = json.load(f)["client_email"]
        ee.Initialize(ee.ServiceAccountCredentials(email, key_file), project=project)
    else:
        ee.Initialize(project=project)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("parcel", help="GeoJSON Feature/FeatureCollection/Polygon (WGS84)")
    ap.add_argument("--project", required=True, help="Google Cloud project registered for Earth Engine")
    ap.add_argument("--key", help="service-account JSON key (for servers); omit to use `earthengine authenticate`")
    ap.add_argument("--current", type=parse_range, help="YYYY-MM-DD:YYYY-MM-DD")
    ap.add_argument("--baseline", type=parse_range, help="YYYY-MM-DD:YYYY-MM-DD (default: same window N years earlier)")
    ap.add_argument("--current-end", help="end date of current window (default: today)")
    ap.add_argument("--days", type=int, default=90, help="current window length (default 90)")
    ap.add_argument("--years-back", type=int, default=1)
    ap.add_argument("--no-thumbs", action="store_true")
    ap.add_argument("--set", action="append", default=[], metavar="KEY=VAL", help="override a threshold")
    ap.add_argument("-o", "--out", default="-")
    a = ap.parse_args()

    th = dict(DEFAULT_THRESHOLDS)
    for kv in a.set:
        k, v = kv.split("=", 1)
        if k not in th:
            raise SystemExit(f"Unknown threshold {k}; choose from {', '.join(th)}")
        th[k] = type(th[k])(float(v)) if isinstance(th[k], int) else float(v)

    feature = load_parcel(a.parcel)
    base_win, cur_win, base_d, cur_d = resolve_windows(a)
    init_ee(a.project, a.key)

    report = run(feature, base_win, cur_win, th, thumbs=not a.no_thumbs)
    report = {
        "schema": "plotline.landguard.watch/v1",
        "generated_at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
        "parcel": {"name": feature["properties"].get("name"),
                   "geometry_hash": canonical_hash(feature["geometry"])},
        "windows": {"baseline": [d.isoformat() for d in base_d],
                    "current": [d.isoformat() for d in cur_d]},
        "thresholds": th,
        **report,
    }
    # Thumbnail URLs are temporary, so keep them out of the evidence hash
    hashed = {k: v for k, v in report.items() if k != "thumbnails"}
    report["evidence_hash"] = canonical_hash(hashed)

    out = json.dumps(report, indent=2, ensure_ascii=False)
    if a.out == "-":
        print(out)
    else:
        with open(a.out, "w") as f:
            f.write(out + "\n")
        print(f"{report.get('alert_level', report['status']).upper()}: {report.get('summary', '')}\n"
              f"-> {a.out}", file=sys.stderr)


if __name__ == "__main__":
    main()
