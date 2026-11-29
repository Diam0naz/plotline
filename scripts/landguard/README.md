# scripts/landguard — Earth Engine change observation

`ee_observe.py` produces the **observation** JSON that Land Guard's decision logic
(`server/landguard/changewatch.mjs`) turns into signals + an alert. It is a
standalone operator tool — kept out of the zero-dependency Node server — matching
the MVP workflow: run it by hand for a parcel, paste the JSON into the console's
**Land Guard → Run a change check** box.

> **Not run against live Earth Engine here.** No network/EE auth was available in the
> build environment, so the Earth Engine queries are written from the EE API but
> **unverified live**. What *is* tested: the observation assembly + shape
> (`--self-test`), and that its output flows correctly through `changewatch`
> (`evaluateChange`). Check the EE numbers against your own project before you trust
> an alert.

## Setup

```bash
pip install earthengine-api
# auth: a service account (same env the server uses), e.g.
export GEE_SERVICE_ACCOUNT_JSON='{ ...the whole key file... }'   # recommended
export GEE_PROJECT_ID=your-ee-project
# or GEE_CLIENT_EMAIL + GEE_PRIVATE_KEY, or `earthengine authenticate` + GEE_PROJECT_ID
```

## Use

```bash
# 1. get the parcel (its boundary) from the console/API:
curl -H "authorization: Bearer $ADMIN_TOKEN" \
  http://localhost:8123/api/landguard/parcel/PCL-xxxxxxxxxxxx > parcel.json

# 2. run a baseline-vs-current observation:
python3 scripts/landguard/ee_observe.py \
  --parcel parcel.json \
  --baseline 2026-01-01 2026-03-31 \
  --current  2026-10-01 2026-10-31 > observation.json

# 3. paste observation.json into the console's "Run a change check".
```

Offline check (no EE needed):

```bash
python3 scripts/landguard/ee_observe.py --self-test   # prints a sample observation
```

## The observation contract

What the script emits and `changewatch.evaluateChange` reads:

```json
{
  "window": { "baseline": {"from":"…","to":"…"}, "current": {"from":"…","to":"…"} },
  "ndvi": { "baseline": 0.72, "current": 0.41, "dropPct": 0.43 },
  "ndbi": { "baseline": -0.10, "current": 0.18, "rise": 0.28 },
  "sar":  { "backscatterChangeDb": 4.3 },
  "buildingsNow": 4,
  "newBuildings": 2,
  "cloudFraction": 0.31
}
```

Sources: Sentinel-2 SR (NDVI/NDBI, cloud probability), Sentinel-1 GRD (VV dB),
Google Open Buildings v3 (footprint count; `newBuildings` = current − the count
recorded at onboarding). See `sample-observation.json`.

## To finish the live path

- Verify each EE query (collections, bands, scales, cloud masking) against a real
  project and a parcel with known ground truth.
- Decide the baseline-building count source (store Open Buildings count at
  onboarding in the parcel's `baseline`), so `newBuildings` is a true delta.
- Optionally wire it to run on a schedule (every 2–4 weeks) and POST straight to
  `/api/landguard/parcel/:id/watch` instead of pasting.
