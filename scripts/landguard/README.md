# scripts/landguard — Earth Engine change observation

`ee_observe.py` produces the **observation** JSON that Land Guard's decision logic
(`server/landguard/changewatch.mjs`) turns into signals + an alert. It is a
standalone operator tool — kept out of the zero-dependency Node server — matching
the MVP workflow: run it by hand for a parcel, paste the JSON into the console's
**Land Guard → Run a change check** box.

> **The live Earth Engine queries have not been run here** — `earthengine-api` can't
> be installed in the build environment (PyPI unreachable), so the EE path is written
> from the API and hardened, but **unverified against real imagery**. Running it live,
> once, with your service account is the one remaining step (below). What *is* tested
> here: the observation assembly + shape (`--self-test`), that its output drives
> `changewatch.evaluateChange` to the right signals/severity, and the `--post`
> automation against a live local server. Sanity-check the EE numbers against ground
> truth before trusting an alert.
>
> **Hardened for the live path:** per-pixel cloud masking via the s2cloudless join
> (not the weak scene-level `CLOUDY_PIXEL_PERCENTAGE`), empty-window handling (no
> imagery → clean nulls, no crash), and Sentinel-1 speckle reduction before comparing
> backscatter.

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

Or skip the paste and POST straight to the watch endpoint (automation):

```bash
python3 scripts/landguard/ee_observe.py \
  --parcel parcel.json --baseline 2026-01-01 2026-03-31 --current 2026-10-01 2026-10-31 \
  --post http://localhost:8123 --token "$ADMIN_TOKEN"        # parcel id taken from parcel.json
```

Offline checks (no EE needed):

```bash
python3 scripts/landguard/ee_observe.py --self-test          # prints a sample observation
# re-post a saved observation (what CI uses to test the --post plumbing):
python3 scripts/landguard/ee_observe.py \
  --observation-file scripts/landguard/sample-observation.json \
  --post http://localhost:8123 --parcel-id PCL-xxxxxxxxxxxx --token "$ADMIN_TOKEN"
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

## The one step that's still yours — run it live, once

Everything above is built and the plumbing is tested; what needs your environment
(EE auth + network + `pip install earthengine-api`) is a first real run:

```bash
pip install earthengine-api
export GEE_PROJECT_ID=… GEE_CLIENT_EMAIL=… GEE_PRIVATE_KEY=…   # from your .env.local
python3 scripts/landguard/ee_observe.py --parcel parcel.json \
  --baseline 2026-01-01 2026-03-31 --current 2026-10-01 2026-10-31
```

On a parcel with known ground truth, confirm the numbers are sane (NDVI 0–1, VV in
dB, building count right). Then it's trustworthy to `--post` on a schedule.

Still nice-to-have after that:
- Store the Open Buildings count at onboarding in the parcel's `baseline`, so
  `newBuildings` is a true delta (today pass `--baseline-buildings N`).
- A cron/scheduler that runs this every 2–4 weeks per parcel and `--post`s.
