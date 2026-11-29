# Plotline → CSI "Endorsed dMRV provider" — gap analysis & path

> Target: become an **Endorsed dMRV provider** for the **Global Tree C‑Sink standard**
> of Carbon Standards International (CSI). Source: CSI doc *4000162EN — Endorsement of
> dMRV for a Global C‑Sink standard* (2026‑07‑08). This is the concrete, reputable
> accreditation route for Plotline's carbon side; it replaces the vague "NCCC‑approved
> body" line in [`../ROADMAP.md`](../ROADMAP.md) Phase 4.

## 1. The reframe — Plotline is the dMRV, not the registry

Today Plotline runs its *own* registry (serials `PL‑NG‑…`, retirements, Solana anchor).
Under CSI, **CSI's Global C‑Sink Tool + Registry does issuance and the VVB does
verification; Plotline is the endorsed data layer that feeds it** (via their STOCK/SINK
API or Excel bulk upload).

This is a *gift*, not a demotion. It resolves Plotline's own stated honesty limit
("issuance is a registry entry, not a carbon credit… do not present the credits as
tradable"): CSI issues the tradable unit; Plotline supplies measured, tamper‑evident
data. The internal hash‑chained ledger, Merkle sealing and on‑chain anchor stop being a
credibility risk and become exactly the **backtracking + audit trail** the endorsement
asks for.

## 2. The endorsement process (CSI doc §1)

Intro call → register (annual fee invoiced) → signed offer (+ optional NDA) → submit
required docs → CSI completeness check → **endorsement audit** (online meetings,
non‑compliance findings, deadlines) → certificate + listing on CSI's site; audit costs
invoiced either way. Valid for one **standard version**; **re‑endorsement audit every
year**; a major standard update may force a full re‑endorsement.

**Open questions for the intro call** (not stated in the doc): the annual fee and audit
cost amounts; the current Global Tree C‑Sink **version**; API/bulk‑upload spec detail;
what counts as acceptable "equivalent" to ISO 27001.

## 3. Gap analysis

Legend: ✅ met · 🟡 partial · ❌ to build. "Plotline today" reflects the current
codebase; "to close" is the work.

### 3a. General requirements (CSI doc §2)

| # | Requirement | Status | Plotline today / to close |
|---|---|---|---|
| G1 | **Quality‑management docs** (user manual EN, flowchart, technical description, internal QA process, app+web access, data‑security strategy) | 🟡 | Code + README/ROADMAP exist; the *named deliverables* are unwritten. **To close:** author the doc set. |
| G2 | **Data collection** — track all standard‑required data | 🟡 | Farm boundary, planting, survival + per‑tree measurements captured. **To close:** add the Tree‑C‑Sink‑specific fields (see 3b). |
| G3 | **Aggregation & consolidation** + web overview + internal ID numbering for backtracking | 🟡→✅ | Backtracking is a strength (ChainLog, Merkle, serials, submission IDs). **To close:** a web view of the data aggregated *for the CSI Tool*. |
| G4 | **Data accuracy & reliability** — plausibility + quality controls | ✅ | `checks.mjs`: GNSS quality scoring, density, sample size, duplicate‑plot overlap, out‑of‑order, fire/NDVI evidence. |
| G5 | **Emission factors & default values** — accessible web table (factors + sources, equations, margin of security) | 🟡 | Factors live in `methodology.mjs` (IPCC, Zanne densities, 15% conservativeness) + `publicMethodologies`. **To close:** surface them as a web‑interface table; get CSI's factors approved. |
| G6 | **Data security & privacy** + backup (ISO 27001 *or equivalent*) | 🟡 | Strong crypto story (device‑signed records, hash‑chain, passphrase‑encrypted key backup). **To close:** a written data‑security + backup strategy; argue "equivalent". |
| G7 | **Utilisation** — real production/pilot data | ❌ | Demo/simulated. **To close:** onboard real farms (a pilot). |
| G8 | **Languages** — English app + web | ✅ | Yes. |
| G9 | **Global C‑Sink Registry** — units sent to the Tool; issuance in CSI's registry | 🟡 | Plotline has its own registry. **To close:** the integration in 3c — reposition Plotline as the feeder. |
| G10 | **Responsibility of data entries** — define user‑entered vs provider‑defined | 🟡 | Implicit in code. **To close:** document the field‑by‑field split. |
| G11 | **Archive** — 10 years of tracked data | 🟡 | Append‑only ledger persists. **To close:** a stated 10‑year retention + backup policy. |

### 3b. Global Tree C‑Sink specifics (CSI doc §3.3)

| # | Requirement | Status | Plotline today / to close |
|---|---|---|---|
| T1 | **Emission Portfolio (Carbon Expenditures)** — annual project‑activity emissions, netted | ❌ | Plotline tracks sequestration, not expenditures (land prep, transport). **To close:** an emissions‑portfolio module + annual reporting. |
| T2 | **Data specs @ CSU level** — C‑Sinks (tCO₂e), Carbon Stock (tC), Biomass (t); project‑activity GHG; Management Unit + sibling CSUs; GPS ≥5 dp; timestamps (tz, txn time, ID) | 🟡→✅ | Biomass→tC→tCO₂e chain ✅ (allometric methodology); GPS 7 dp ✅; IDs/timestamps ✅. **To close:** expose Carbon Stock (tC) explicitly; add Management‑Unit grouping; project‑activity GHG (T1). |
| T3 | **Carbon accounting** — resolution to track stock change over the monitoring period; **±10% accuracy vs a validation dataset** | ❌ | **The hard gate.** Biomass is demo‑grade (approximate densities, *modelled* baseline, no re‑measurement). **To close:** audited wood densities, a **field‑sampled baseline**, **increment‑based re‑measurement**, per‑plot uncertainty — and a validation dataset proving ±10%. |
| T4 | **C‑Sink Unit bundling** — ≤10 ha, <5 km radius, boundaries for Carbon Stock, certificate ID, Management‑Unit grouping, every C‑sink into the Registry w/ GPS + tCO₂e, C‑Sink Curve, deeplink per CSU | ❌ | No size cap / radius / MU grouping / C‑Sink Curve today. **To close:** CSU bundling logic + Management Units + per‑CSU deeplink. |
| T5 | **C‑Sink Curve** — endorsed expected‑sequestration curve per unit | ❌ | Not built. **To close:** model + endorse a sequestration curve. |
| T6 | **Submit to the Tool** — bulk‑upload/API info, **monitoring report PDF** + annex, Verification Statement, endorsed C‑Sink Curve, password‑protected deeplink | 🟡 | The HTML→PDF report generator built for Land Guard is reusable for the monitoring report. **To close:** the monitoring‑report/annex format + the deeplink. |

### 3c. Transfer to the Global C‑Sink Tool (CSI doc §5)

Receive STAG + PROD + API credentials; submit via **STOCK/SINK API transactions** or
**Excel bulk upload**, which triggers the VVB. **To close:** an exporter that maps a
Plotline issuance → CSI STOCK/SINK payload, plus the bulk‑upload format.

## 4. What this means for the roadmap

The dMRV *data & integrity* requirements (G3, G4, G8, most of §2) are **largely met
already** — that is Plotline's strongest card and the right way to open the CSI intro
call. Everything else hinges on one gate:

1. **T3 — ±10% validated accuracy** (and its inputs: audited densities, field‑sampled
   baseline, increment re‑measurement, per‑plot uncertainty). Nothing else counts until
   the numbers are real and validated. *This is the critical path.*
2. **A real pilot** (G7) — real farms, real production data.
3. **CSI‑specific accounting** — Carbon Expenditures (T1), C‑Sink Curve (T5), CSU/MU
   bundling (T4).
4. **The Tool integration** — STOCK/SINK export + monitoring‑report PDF (T6, 3c).
5. **The documentation set** (G1, G6, G10, G11).

Suggested order: **T3 + pilot first** (they gate everything and take the longest), in
parallel with the cheap documentation wins (G1/G6/G10/G11 and the G5 factors table),
then the CSI‑specific build (T1/T4/T5/T6/3c), then book the endorsement audit.

## 5. Why pursue it

- A **named finish line** with a defined process, versus the open‑ended "NCCC‑approved
  body" — and from a reputable standard body (CSI / EBC lineage).
- It turns Plotline's existing moat (tamper‑evident, measured, GPS‑verified data) into
  exactly what an endorsed dMRV is supposed to be.
- It gives the carbon side a real registry and real tradable units **without Plotline
  having to become a registry or issue tokens** — keeping the honesty positioning intact.
