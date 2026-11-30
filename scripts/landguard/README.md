# scripts/landguard — survey-plan import & change detection

Two standalone operator tools (Python, kept out of the zero-dependency Node server),
plus the Plotline glue that consumes them.

| Script | Does |
|---|---|
| `coords.py` | Converts survey-plan beacons (Minna datum — Nigerian belts or UTM) to a WGS84 GeoJSON parcel. Checks beacon order (self-intersection) and compares computed vs plan area. Uses `pyproj` — a verified transform, not hand-rolled geodesy. |
| `watch.py` | Compares a parcel this season vs the same season last year on Google Earth Engine. Flags **clearing** and **construction**, checks construction against Google Open Buildings, and outputs change polygons, before/after/change thumbnails and an `evidence_hash`. |

`watch.py` is adapted from `woodgate1009/opendata_tree001` (MIT): year-over-year
Sentinel-2 NDVI, here on parcel polygons with built-up index, radar and
building-footprint checks added.

## Setup

```bash
pip install -r scripts/landguard/requirements.txt   # earthengine-api, pyproj
earthengine authenticate                            # once, on your machine
# Register a Google Cloud project for Earth Engine (free for non-commercial/research;
# commercial use needs an EE commercial licence — check before charging customers).
```

On a server, use a service-account key: `watch.py --key sa.json`.

## Use

```bash
# 1. Survey plan → parcel
python scripts/landguard/coords.py beacons.csv --crs west --plan-area-ha 0.0669 \
  --name "Plot 12, Ibeju-Lekki" -o parcel.geojson
#    --crs: west | mid | east (Minna Nigeria belts), utm31 | utm32, or any EPSG code

# 2. Watch it (default: last 90 days vs the same 90 days a year earlier)
python scripts/landguard/watch.py parcel.geojson --project YOUR_GCP_PROJECT -o result.json
python scripts/landguard/watch.py parcel.geojson --project P \
  --current 2026-09-01:2026-11-30 --baseline 2025-09-01:2025-11-30
python scripts/landguard/watch.py parcel.geojson --project P --set sar_rise_db=2.5
```

Parcels walked with Plotline's GNSS tool are already WGS84 and go straight into `watch.py`.
Samples: `sample_beacons.csv`, `sample_parcel.geojson`.

## Into Plotline (how the server consumes these)

- **Onboard from a survey plan:** `POST /api/landguard/parcel` accepts `coords.py`'s
  GeoJSON directly — send it as `{ "owner": "...", "geojson": <the Feature> }`; the
  source is recorded as `survey-plan`. (The onboard route also takes `{lat,lon}` arrays
  and pasted `lat, lon` text.)
- **Run a change check:** post `watch.py`'s output as
  `POST /api/landguard/parcel/<id>/watch` with body `{ "report": <result.json> }`. The
  server maps its `alert_level` → severity, records an alert with the findings, notifies
  the landowner, and the alert **report** (the PDF) embeds the before/after thumbnails.
  (A simpler `{ "observation": … }` body is still accepted for a quick manual check.)

## How `watch.py` decides

| Signal | Source | Meaning |
|---|---|---|
| NDVI drop > 0.20 on land that had NDVI > 0.40 | Sentinel-2 (SCL cloud-masked) | **clearing** |
| NDBI rise > 0.10 with NDVI falling | Sentinel-2 | **construction** |
| VV backscatter rise > 3 dB (NDVI falling, or no optical) | Sentinel-1, same orbit both periods | **construction** (through cloud) |
| No Open Buildings footprint within 10 m | Google Open Buildings v3 | `new_structure_candidate` |

- Minimum mapping unit: 5 connected pixels (~500 m²).
- `alert_level`: `alert` for construction ≥ 500 m², any new-structure candidate, or
  clearing ≥ 2,000 m² / 10% of the parcel; `watch` for smaller; `none` for nothing.
- `confidence: low` when < 50% of the parcel had cloud-free optical pixels both periods.
- Every finding is `status: "unconfirmed"` — only a ground check in Plotline confirms it.

## Known limits (be honest with customers)

- **10 m pixels.** A ~670 m² Lagos plot is ~6 pixels: a plot-filling building shows up,
  a fence/foundation/shack may not. Sell it as "big changes caught early" + agent visits.
- **Open Buildings is a ~2023 snapshot** — anything built since also reads as "new",
  useful for a first baseline but the first report needs a ground check.
- **Thresholds are starting guesses.** Log every ground-check verdict, then tune with
  `--set` and later train a model (Prithvi, Clay) on those labels.
- **Thumbnail URLs expire** — download them when building the PDF; they're excluded from
  `evidence_hash`.
- **Not yet run against live Earth Engine in this build env** (no network/EE auth here);
  the first run on your account may need small fixes. Always check a converted beacon
  against a GPS reading on site — Minna→WGS84 can be off by metres depending on the
  transform `pyproj` picks.
