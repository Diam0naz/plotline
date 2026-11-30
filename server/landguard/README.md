# server/landguard — Land Guard & Farm Verify groundwork

Scaffolding for the Land Security direction described in
[`../../docs/ROADMAP-landguard.md`](../../docs/ROADMAP-landguard.md). Zero‑dependency
`.mjs`, offline‑first and hash‑chained like the rest of `server/`.

## Status

| File | State |
|------|-------|
| `parcel.mjs` | **done** — Parcel model, boundary validation, stable id, and `normalizeBoundaryInput` ({lat,lon} / GeoJSON ring / Feature). Survey‑plan import is done in `scripts/landguard/coords.py` (pyproj). |
| `changewatch.mjs` | **done** — raw-observation decision (`evaluateChange`) **and** `evaluationFromReport` that adapts a `watch.py` report into the alert/evidence/notify/report pipeline. |
| `evidence.mjs` | **done** — per-parcel tamper-evident hash-chained log (onboard → baseline → observation → alert → ground-check), parcels reconstructed from the chain, field-verdict dataset (`labelledAlerts`), optional JSONL persistence. |
| `report.mjs` + `notify.mjs` | **done** — printable alert report (before/after thumbnails, signals, severity, evidence hash) + a pluggable landowner-notify channel. |
| EE producer (`scripts/landguard/`) | **done (untested live)** — `coords.py` (survey plan → WGS84 GeoJSON) and `watch.py` (year-over-year S1/S2 + Open Buildings → change report). |
| server API (in `../server.mjs`) | **done** — operator-gated `/api/landguard/*`: onboard (typed text / `{lat,lon}` array / **GeoJSON**), list, detail+evidence, `POST .../watch` (a `watch.py` **report** or a raw observation), `POST .../ground-check`, and the alert `report`. Persists to `<dataDir>/landguard.jsonl`. |
| operator console (`../../console.html` + `console.js`) | **done** — a **Land Guard** tab: onboard, open-alert badges, run a change check, open the report, resolve alerts, read the evidence trail. |
| `*.test.mjs` + `../landguard-api.test.mjs` | tests (parcel: 7, changewatch: 9, evidence: 7, alerting: 5, API: 3) |

Everything else below is planned, not built.

## Task → file map (from the roadmap's "suggested next tasks")

1. **Parcel model + import** → `parcel.mjs` *(done)*. Onboard from typed `lat, lon` corners (`core.parseCoordinates`, also in the farmer app, flagged as hand‑entered), `{lat,lon}` arrays, a GeoJSON ring, or a full GeoJSON Feature. **Survey‑plan import is done** via `../../scripts/landguard/coords.py` (pyproj, Minna belts/UTM → WGS84, area + beacon‑order cross‑checks); its GeoJSON posts straight to the onboard route (`{ geojson }`). The in‑process `importSurveyPlan` stays a stub that points at `coords.py` (the transform belongs in the Python tool, not the zero‑dep server).
2. **Change detection** → `changewatch.mjs` *(decision logic done)* + `../../scripts/landguard/watch.py` *(the EE producer; one live run still needed)*. `watch.py` does polygon‑level detection on Earth Engine (year‑over‑year S2 NDVI/NDBI, S1 radar, Open Buildings) and emits a `plotline.landguard.watch/v1` report; the server's `/watch` accepts that report (`evaluationFromReport` maps it into an alert, with thumbnails flowing into the PDF) **or** a simpler raw `observation` (`evaluateChange`). **Still to do:** one real EE run with a service account to confirm the numbers (PyPI/EE auth weren't available in the build env).
3. **Alert report** → `report.mjs` *(done)*. `alertReportHtml(...)` renders a self-contained, print-to-PDF page: parcel boundary (inline SVG), fired signals, severity, before/after image slots, and the evidence hash. Served at `GET /api/landguard/parcel/:id/report?alert=<hash>` and linked from the console. **Still to do:** attach real before/after imagery (from the EE run) to the slots.
4. **Alert notify** → `notify.mjs` *(done, stub channel)*. `formatAlertMessage` + `sendAlert` message a landowner contact when a parcel changes; a watch that raises an alert calls it. **Still to do:** a real WhatsApp/SMS sender in place of the stub.
5. **Ground‑verification flow** → `evidence.mjs` *(log done)* + app side. The log links a field agent's geotagged photos + verdict to an alert; **still to build:** the PWA capture flow that produces those photos and calls `recordGroundCheck`.
6. **Farm Verify** → `farmverify.mjs` — forest‑loss‑since‑2020‑12‑31 check on a plot polygon → per‑plot pass/flag.

## Design rules

- **A boundary is only trusted in WGS84.** A survey‑plan import must transform first, and a bad transform is worse than none — never ship an unverified one.
- **No alert is "confirmed" without a ground check.** Satellite signals (10 m, cloud, false positives) are evidence, not proof — mirror how the carbon side treats NDVI/fire.
- **Everything of record is hash‑chained.** Baselines, alerts and verification photos go in the evidence log the same way field records do, so the trail is tamper‑evident.
- **The moat is the labelled‑alert dataset.** Capture each field agent's true/false verdict on every alert from day one.
