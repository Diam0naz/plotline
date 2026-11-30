#!/usr/bin/env python3
"""
Plotline Land Guard: survey-plan beacons -> WGS84 GeoJSON parcel.

Nigerian survey plans usually give beacon coordinates (Easting, Northing) on
the Minna datum, either in a Nigerian Transverse Mercator belt or in UTM.
This script converts them to WGS84 lon/lat for Earth Engine and the Plotline map.

Input CSV columns: beacon,easting,northing   (in traversal order around the plot)

    python coords.py beacons.csv --crs west --plan-area-ha 0.0648 -o parcel.geojson

Always check one converted beacon against a GPS reading on site. Datum shifts
between Minna and WGS84 can be off by several metres, depending on which
transformation parameters pyproj picks.
"""
import argparse
import csv
import json
import sys

from pyproj import CRS, Transformer

CRS_ALIASES = {
    "west": "EPSG:26391",   # Minna / Nigeria West Belt (Lagos, Ogun, Oyo, Osun, Ondo...)
    "mid": "EPSG:26392",    # Minna / Nigeria Mid Belt (FCT, Kogi, Benue, Kwara...)
    "east": "EPSG:26393",   # Minna / Nigeria East Belt
    "utm31": "EPSG:26331",  # Minna / UTM zone 31N
    "utm32": "EPSG:26332",  # Minna / UTM zone 32N
    "wgs84utm31": "EPSG:32631",
    "wgs84utm32": "EPSG:32632",
}


def read_beacons(path):
    beacons = []
    with open(path, newline="", encoding="utf-8-sig") as f:
        for row in csv.DictReader(f):
            row = {k.strip().lower(): v for k, v in row.items()}
            try:
                beacons.append((row.get("beacon", str(len(beacons) + 1)).strip(),
                                float(row["easting"]), float(row["northing"])))
            except (KeyError, ValueError) as e:
                raise SystemExit(f"Bad row {row}: need beacon,easting,northing ({e})")
    if len(beacons) < 3:
        raise SystemExit("A parcel needs at least 3 beacons.")
    return beacons


def shoelace_area(xy):
    """Planar area in the projected CRS (m^2). Positive = counter-clockwise."""
    s = 0.0
    for (x1, y1), (x2, y2) in zip(xy, xy[1:] + xy[:1]):
        s += x1 * y2 - x2 * y1
    return s / 2.0


def segments_intersect(p1, p2, p3, p4):
    def orient(a, b, c):
        return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    d1, d2 = orient(p3, p4, p1), orient(p3, p4, p2)
    d3, d4 = orient(p1, p2, p3), orient(p1, p2, p4)
    return (d1 * d2 < 0) and (d3 * d4 < 0)


def self_intersects(xy):
    n = len(xy)
    edges = [(xy[i], xy[(i + 1) % n]) for i in range(n)]
    for i in range(n):
        for j in range(i + 2, n):
            if i == 0 and j == n - 1:
                continue  # adjacent via closing edge
            if segments_intersect(*edges[i], *edges[j]):
                return True
    return False


def convert(beacons, src_crs):
    tf = Transformer.from_crs(CRS(src_crs), CRS("EPSG:4326"), always_xy=True)
    xy = [(e, n) for _, e, n in beacons]
    area = shoelace_area(xy)
    if self_intersects(xy):
        raise SystemExit("Beacons cross each other: check their order around the plot.")
    lonlat = [tf.transform(e, n) for e, n in xy]
    if area < 0:  # GeoJSON exterior rings should be counter-clockwise
        lonlat.reverse()
    ring = [[round(lon, 8), round(lat, 8)] for lon, lat in lonlat]
    ring.append(ring[0])
    return ring, abs(area)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("csv")
    ap.add_argument("--crs", default="west",
                    help=f"one of {', '.join(CRS_ALIASES)} or any EPSG code (default: west)")
    ap.add_argument("--plan-area-ha", type=float, help="area printed on the survey plan, to cross-check")
    ap.add_argument("--name", default=None, help="parcel name")
    ap.add_argument("-o", "--out", default="-")
    a = ap.parse_args()

    src = CRS_ALIASES.get(a.crs.lower(), a.crs)
    beacons = read_beacons(a.csv)
    ring, area_m2 = convert(beacons, src)
    area_ha = area_m2 / 10_000

    props = {
        "name": a.name,
        "source": "survey_plan",
        "source_crs": src,
        "beacons": [b for b, _, _ in beacons],
        "computed_area_ha": round(area_ha, 4),
    }
    if a.plan_area_ha:
        diff = (area_ha - a.plan_area_ha) / a.plan_area_ha * 100
        props["plan_area_ha"] = a.plan_area_ha
        props["area_diff_pct"] = round(diff, 2)
        if abs(diff) > 2:
            print(f"WARNING: computed area {area_ha:.4f} ha differs from plan "
                  f"{a.plan_area_ha} ha by {diff:+.1f}%. Check the CRS/belt and beacon values.",
                  file=sys.stderr)

    feature = {"type": "Feature", "properties": props,
               "geometry": {"type": "Polygon", "coordinates": [ring]}}
    out = json.dumps(feature, indent=2)
    if a.out == "-":
        print(out)
    else:
        with open(a.out, "w") as f:
            f.write(out + "\n")
        print(f"Wrote {a.out}  ({area_ha:.4f} ha, {len(beacons)} beacons, {src})", file=sys.stderr)


if __name__ == "__main__":
    main()
