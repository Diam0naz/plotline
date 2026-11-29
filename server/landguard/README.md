# server/landguard — Land Guard & Farm Verify groundwork

Scaffolding for the Land Security direction described in
[`../../docs/ROADMAP-landguard.md`](../../docs/ROADMAP-landguard.md). Zero‑dependency
`.mjs`, offline‑first and hash‑chained like the rest of `server/`.

## Status

| File | State |
|------|-------|
| `parcel.mjs` | **done (core)** — Parcel model, boundary validation, stable id. Survey‑plan (Minna→WGS84) import is a deliberate stub. |
| `changewatch.mjs` | **done (core)** — change-signal evaluation + alert decision (NDVI/NDBI/SAR/new-building, cloud-aware, ground-check gated). The Earth Engine fetch is injected, so this is the pure, testable core; the EE script that produces the observation is still to build. |
| `evidence.mjs` | **done** — per-parcel tamper-evident hash-chained log (onboard → baseline → observation → alert → ground-check), parcels reconstructed from the chain, field-verdict dataset (`labelledAlerts`), optional JSONL persistence. |
| server API (in `../server.mjs`) | **done** — operator-gated `/api/landguard/*`: onboard a parcel (boundary array **or** typed `coordinatesText`), list, detail+evidence, `POST .../watch` (evaluates a posted observation — EE run manually in the MVP), `POST .../ground-check`. Persists to `<dataDir>/landguard.jsonl`. |
| operator console (`../../console.html` + `console.js`) | **done** — a **Land Guard** tab: onboard from typed corners, list parcels with open-alert badges, open a parcel to run a change check (paste an observation), resolve alerts with a verdict, and read the evidence trail. |
| `*.test.mjs` + `../landguard-api.test.mjs` | tests (parcel: 5, changewatch: 8, evidence: 7, API: 1 end-to-end) |

Everything else below is planned, not built.

## Task → file map (from the roadmap's "suggested next tasks")

1. **Parcel model + import** → `parcel.mjs` *(model done)*. Manual entry works today: onboard from typed `lat, lon` corners via `core.parseCoordinates` — also added to the farmer app's farm mapping ("I already have the coordinates", flagged as hand‑entered / not GNSS‑verified). **Still stubbed:** `importSurveyPlan` (a verified proj4/pyproj Minna EPSG:2639x → WGS84 transform, tested against known beacons).
2. **Change detection** → `changewatch.mjs` *(decision logic done)* + `../../scripts/landguard/ee_observe.py` *(hardened; one live run still needed)*. `evaluateChange(observation)` turns an observation into signals + severity + a ground-check-gated alert; the Python script produces that observation from Sentinel-1/2 (per-pixel s2cloudless masking, SAR speckle reduction, empty-window handling) + Open Buildings, and `--post`s straight to `/watch` (automation tested against a live local server). **Still to do:** one real EE run with a service account to confirm the numbers (PyPI/EE auth weren't available in the build env).
3. **Alert report** → `report.mjs` *(done)*. `alertReportHtml(...)` renders a self-contained, print-to-PDF page: parcel boundary (inline SVG), fired signals, severity, before/after image slots, and the evidence hash. Served at `GET /api/landguard/parcel/:id/report?alert=<hash>` and linked from the console. **Still to do:** attach real before/after imagery (from the EE run) to the slots.
4. **Alert notify** → `notify.mjs` *(done, stub channel)*. `formatAlertMessage` + `sendAlert` message a landowner contact when a parcel changes; a watch that raises an alert calls it. **Still to do:** a real WhatsApp/SMS sender in place of the stub.
5. **Ground‑verification flow** → `evidence.mjs` *(log done)* + app side. The log links a field agent's geotagged photos + verdict to an alert; **still to build:** the PWA capture flow that produces those photos and calls `recordGroundCheck`.
6. **Farm Verify** → `farmverify.mjs` — forest‑loss‑since‑2020‑12‑31 check on a plot polygon → per‑plot pass/flag.

## Design rules

- **A boundary is only trusted in WGS84.** A survey‑plan import must transform first, and a bad transform is worse than none — never ship an unverified one.
- **No alert is "confirmed" without a ground check.** Satellite signals (10 m, cloud, false positives) are evidence, not proof — mirror how the carbon side treats NDVI/fire.
- **Everything of record is hash‑chained.** Baselines, alerts and verification photos go in the evidence log the same way field records do, so the trail is tamper‑evident.
- **The moat is the labelled‑alert dataset.** Capture each field agent's true/false verdict on every alert from day one.
