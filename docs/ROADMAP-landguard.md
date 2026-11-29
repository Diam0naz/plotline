# Plotline — Land Guard & Farm Verify roadmap

> Context handoff captured 2026‑11‑29. This is the authoritative roadmap for the
> Land Security direction. The accreditation backlog for the carbon product lives
> in [`../ROADMAP.md`](../ROADMAP.md) §5; this document covers the new front doors.

## Who this is for

Josh (Joshua Utenoh Ilemona), Nigeria — full‑stack blockchain developer and
agronomist (TypeScript, React/Next.js, Rust, Solana/Anchor, Solidity). Plotline is
being built as a long‑term company, not a hackathon project. It is the project
behind a Thiel Fellowship application and a possible Emergent Ventures application;
early Land Guard revenue and traction strengthen both.

## What Plotline is today

Began at the GNSS 4 Space Applications in Africa (G4‑SAA) hackathon, Challenge II
(Agriculture & Geomatics). An offline‑first PWA with:

- GNSS boundary walk (capture the plot polygon on foot)
- Field scouting, heat map, input calculator
- Signed records in a free, hash‑chained ledger (tamper‑evident evidence trail)

Goal: make it a landmark agricultural resource in Nigeria.

## Decisions (2026‑11‑29)

1. **Build Land Security & Encroachment Guard ("Land Guard") early and push it hard** — win the market before it gets crowded.
2. **Build Cooperative/Outgrower Verification for cocoa & oil palm ("Farm Verify") as a side feature,** tested in development regardless of EU policy timing.
   - EUDR: large/medium operators were due **30 Dec 2026**, micro/small **30 Jun 2027**, with a review clause that allows more changes — **re‑check status before relying on it.** Rule being checked: *no deforestation after 31 Dec 2020.*
3. **Skip "Precision Crop Intelligence"** (variable‑rate maps, etc.) for now — crowded market, and Nigerian farms rarely have variable‑rate equipment.

## Architecture: one shared core, two front doors

**Core object = `Parcel`** (scaffolded at [`../server/landguard/parcel.mjs`](../server/landguard/parcel.mjs)):

- `boundary` — GeoJSON/WGS84 polygon, from a Plotline GNSS walk **or** survey‑plan beacon coordinates.
  - Nigerian survey plans often use the **Minna datum** / Nigerian TM belts, so a conversion to WGS84 is required (proj4 / pyproj). **Not yet implemented** — a wrong transform mislocates boundaries by tens–hundreds of metres, so wire a verified implementation and test against known beacons first.
- `baseline` — Sentinel‑2 (optical) + Sentinel‑1 (SAR radar) snapshot at onboarding, logged in the ledger.
- `watch` — scheduled change detection on the boundary.
- `evidence` — hash‑chained log of satellite snapshots, alerts and ground‑verification photos.

### Front door A — Land Guard (priority)

- **Customers:** absentee / diaspora landowners, urban land investors. **Channels:** estate agents, surveyors, property lawyers.
- **Flow:** onboard parcel → baseline → change detection every 2–4 weeks → alert (WhatsApp + PDF with before/after imagery) → local agent ground‑checks with geotagged photos in Plotline → evidence pack.
- **Change signals:** NDVI drop = clearing · NDBI rise = construction · Sentinel‑1 backscatter change = new structures (works through rainy‑season cloud).
- **Baseline buildings:** Google Open Buildings footprints — a new structure not in the baseline is a strong signal.
- **Limits to design around:** 10 m resolution (misses fences/foundations), rainy‑season cloud, false positives. **A ground check is required before any alert counts as "confirmed."**
- **Pricing:** per‑parcel subscription (monthly/quarterly); physical verification visits charged extra.
- **Go‑to‑market:** deliver by hand to the first ~5 landowners (Earth Engine run manually + PDF), learn, then automate.

### Front door B — Farm Verify (side feature)

- **Customers:** cocoa/palm exporters, aggregators, cooperatives, ag‑banks.
- **Flow:** plot polygon from the GNSS walk → check forest‑loss history since 2020‑12‑31 → per‑plot pass/flag report → export polygons in the format due‑diligence statements need.

## Moat thesis

Satellite data is free for everyone. The moat is **verified ground boundaries + a
trusted local verification network + a tamper‑evident evidence trail**, plus our own
dataset of alerts labelled true/false by field agents.

## Open‑source spatial AI / tools (check each licence before building on it)

- **Google Earth Engine** (Sentinel‑1/2, Landsat) — starting point for the change pipeline.
- **segment‑geospatial (samgeo)** — SAM for outlining new structures/clearings in reports.
- **TorchGeo**, **Raster Vision**, **eo‑learn** — custom pipelines.
- **Prithvi** (IBM/NASA), **Clay** — EO foundation models, to fine‑tune later on our own labelled alerts.
- **DeepForest** — tree‑crown detection (cocoa/palm later).
- **Google Open Buildings**, **AlphaEarth embeddings** in Earth Engine.

## Suggested next tasks (maps to [`../server/landguard/`](../server/landguard/))

1. `Parcel` model + survey‑plan coordinate import (Minna → WGS84). *(model scaffolded; transform stubbed)*
2. Earth Engine change‑detection script (S1 + S2, NDVI/NDBI/SAR diff) for one parcel → JSON result.
3. Alert PDF generator (before/after imagery, change polygons, ledger hash).
4. WhatsApp alert hook (stub first).
5. Ground‑verification flow in the PWA that links an agent's photos to an alert in the ledger.
6. (Side) Farm Verify: forest‑loss‑since‑2020 check on a plot polygon.
