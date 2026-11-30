# Plotline → CSI endorsements — gap analysis & path

> Two complementary Carbon Standards International (CSI) endorsements cover Plotline's
> two halves:
> - **Endorsed dMRV provider** (Global Tree C‑Sink standard) — the *measurement / data*
>   layer. Source: CSI doc *4000162EN*.
> - **Endorsed C‑Sink Trader** — the *retirement / transfer / marketplace* layer. Source:
>   CSI doc *4000165EN*.
>
> Together they replace the vague "NCCC‑approved body" line in [`../ROADMAP.md`](../ROADMAP.md)
> Phase 4 with a concrete, reputable (EBC/Ithaka lineage) route.

## 1. The reframe — Plotline's two halves map to two CSI roles

| Plotline half | Code today | CSI role |
|---|---|---|
| **Measurement** — farmer app, GNSS boundaries, allometric biomass, checks, anchoring | `registry.mjs` issuance, `methodology.mjs`, `checks.mjs`, the ledger/anchor | **Endorsed dMRV provider** — produces measured, tamper‑evident data and feeds CSI's Global C‑Sink Tool/Registry |
| **Market** — buyer orders, retirement, certificates, serials, disputes | `registry.mjs` market/order/retire, certificates, `PL‑NG‑…` serials, anchoring | **Endorsed C‑Sink Trader** — retires/transfers C‑sinks on behalf of beneficiaries and mirrors them to the Registry |

The through‑line: **CSI's Tool/Registry + VVB remain the system of record; Plotline
measures *and* retires on its behalf.** This keeps Plotline's own honesty limit intact
("issuance is a registry entry, not a tradable credit"): CSI issues the tradable unit;
Plotline is the endorsed data + retirement layer.

The two can be pursued independently. The **Trader** endorsement is *less* gated by
measurement science (see §4), so it may be the faster first win.

---

## 2. Endorsed dMRV provider — Global Tree C‑Sink (doc 4000162EN)

### 2.1 Process
Intro call → register (annual fee) → signed offer (+ optional NDA) → submit docs → CSI
completeness check → **endorsement audit** (online meetings, non‑compliance findings,
deadlines) → certificate + CSI listing. Valid for one standard version; **re‑endorsement
audit every year**.

### 2.2 Gap analysis

Legend: ✅ met · 🟡 partial · ❌ to build.

**General requirements (doc §2)**

| # | Requirement | Status | Plotline / to close |
|---|---|---|---|
| G1 | Quality‑management docs (user manual, flowchart, technical description, QA process, data‑security strategy) | 🟡 | Code + README/ROADMAP exist; the named deliverables are unwritten. |
| G2 | Data collection — all standard‑required data | 🟡 | Boundary/planting/survival + per‑tree measurements; add Tree‑C‑Sink fields (2.3). |
| G3 | Aggregation + web overview + internal ID numbering | 🟡→✅ | Backtracking is a strength (ChainLog, Merkle, serials). Add a web view of data sent to the Tool. |
| G4 | Data accuracy & reliability — plausibility + quality controls | ✅ | `checks.mjs`: GNSS quality, density, sample, duplicate‑plot overlap, fire/NDVI. |
| G5 | Emission factors & default values — web table | 🟡 | Factors in `methodology.mjs` + `publicMethodologies`; surface as a web table; get CSI's factors approved. |
| G6 | Data security & privacy + backup (ISO 27001 or equivalent) | 🟡 | Strong crypto; write the policy, argue "equivalent". |
| G7 | Utilisation — real production/pilot data | ❌ | Demo/simulated → run a pilot. |
| G8 | Languages — English | ✅ | Yes. |
| G9 | Global C‑Sink Registry — units sent to the Tool | 🟡 | Reposition as the feeder (2.4). |
| G10 | Responsibility of data entries | 🟡 | Document the field‑by‑field user vs provider split. |
| G11 | Archive — 10 years | 🟡 | Append‑only ledger persists; state a retention + backup policy. |

**Global Tree C‑Sink specifics (doc §3.3)**

| # | Requirement | Status | Plotline / to close |
|---|---|---|---|
| T1 | Emission Portfolio (Carbon Expenditures) — annual project‑activity emissions, netted | ❌ | Tracks sequestration, not expenditures → emissions‑portfolio module. |
| T2 | CSU data specs — C‑Sinks (tCO₂e), Carbon Stock (tC), Biomass (t); GPS ≥5 dp; timestamps | 🟡→✅ | Biomass→tC→tCO₂e ✅; GPS 7 dp ✅; add Carbon Stock exposure + Management‑Unit grouping. |
| T3 | Carbon accounting — **±10% accuracy vs a validation dataset** | ❌ | **The hard gate.** Audited densities, field‑sampled baseline, increment re‑measurement, per‑plot uncertainty. |
| T4 | C‑Sink Unit bundling — ≤10 ha, <5 km, Management Units, C‑Sink Curve, deeplink | ❌ | No size cap / MU / curve yet → CSU bundling logic. |
| T5 | C‑Sink Curve — endorsed sequestration curve | ❌ | Model + endorse. |
| T6 | Submit to the Tool — bulk/API, monitoring‑report PDF + annex, Verification Statement | 🟡 | The Land Guard HTML→PDF generator is reusable for the monitoring report. |

### 2.3 Transfer to the Tool (doc §5)
STAG + PROD + API credentials; submit via **STOCK/SINK API** or **Excel bulk upload** →
triggers the VVB. To close: an exporter mapping a Plotline issuance → CSI STOCK/SINK.

### 2.4 Critical path
**T3 (±10% validated accuracy) + a real pilot gate everything.** The dMRV data/integrity
requirements (G3, G4, G8, most of §2) are largely met already — lead the CSI call with them.

---

## 3. Endorsed C‑Sink Trader (doc 4000165EN)

A C‑Sink Trader retires issued C‑sinks on behalf of a beneficiary, transfers them to
other owners, or runs a marketplace doing so for third parties. **This is Plotline's
buyer‑market/retirement half.**

### 3.1 Process
Intro call → register (registration fee) → offer/NDA → **EASY‑CERT cloud / Academy
credentials → complete the C‑Sink Trader Training** → submit docs → CSI completeness
check → **endorsement audit** (online meeting, non‑compliance findings, a *case study* on
how transactions mirror to the Registry) → certificate "Endorsed C‑Sink Trader" + full
Global C‑Sink Tool access + CSI listing. Valid to **31 Dec of the following year**;
annual re‑endorsement.

### 3.2 Gap analysis

| # | Requirement | Status | Plotline / to close |
|---|---|---|---|
| TR1 | Quality‑management docs — marketplace user manual (if own marketplace), **user‑workflow flowchart** for retirements/transfers showing how double counting is prevented, platform URL | 🟡 | Plotline *is* a marketplace (console + buyer market); the manual + flowchart are unwritten. |
| TR2 | **C‑Sink Trader Training** completed in EASY‑CERT/Academy before the audit | ❌ | A process step — do the training. |
| TR3 | Trading system documents all retirements; a retired C‑sink is retired for **one** beneficiary, mirrored + cross‑referenced; beneficiary gets a link/QR/confirmation (prevents double counting) | 🟡→✅ | **Strongest card.** Serials (`PL‑NG‑…`), "a sold unit can never be sold again", retirement certificates, and the anchored ledger already enforce single‑retirement + double‑count prevention. Add: the Registry mirror (TR6), and a QR on the certificate. |
| TR4 | **Transfer transaction** — to a new owner: destination company + transaction date (contracts separate) | ❌ | Plotline does sale→retire, not owner‑to‑owner transfer → add a transfer flow + ledger event. |
| TR5 | **Retirement transaction** fields in the Tool/Registry: beneficiary name, amount (tCO₂e, **min 1 kg CO₂e**), retirement start/end year, beneficiary location, country of emission, year of emission, reason; **transparency settings** (withhold name/location/reason); recorded within **1 month** | 🟡 | Retirement + certificate exist with beneficiary + amount + serials; **add** start/end year, location, country/year of emission, reason, and per‑retirement transparency flags. Note: Plotline retires whole‑tonne serials; CSI allows down to 1 kg — decide whether to support sub‑tonne. |
| TR6 | Data transfer — own marketplace must **mirror all retirements/transfers to the Registry** (manual input, or API for retirements) | ❌ | Same integration as dMRV §2.3 — a STOCK/SINK/retirement exporter. |
| TR7 | **KYC** — valid customer contracts + a know‑your‑customer process | ❌ | Buyers are unauthenticated in the demo → add buyer accounts + KYC + contracts. |
| TR8 | Data security & privacy + backup strategy | 🟡 | Strong crypto; write the policy (shared with G6). |
| TR9 | User workflow + **case study** at the audit (KYC, transactions, how mirrored) | ❌ | Documentation + a worked example. |

### 3.3 Where Plotline is strong / weak
- **Strong:** the hard core of being a registry/trader — **unique serials, single‑retirement
  enforcement, double‑count prevention, retirement certificates, and an anchored,
  tamper‑evident ledger**. That is exactly what TR3 (and the audit's "prevent double
  counting") is about, and Plotline already has it.
- **Weak:** transfers (TR4), KYC (TR7), the richer retirement metadata + transparency
  settings (TR5), the Registry mirror (TR6), and the docs + Academy training (TR1/TR2/TR9).

---

## 4. Doing both — sequencing

| | dMRV (Tree C‑Sink) | C‑Sink Trader |
|---|---|---|
| Gated by | **±10% measured accuracy + a pilot** (hard, long) | process, metadata, KYC, mirror, docs (mostly build + paperwork) |
| Plotline's head start | data/integrity layer largely met | serial/retirement/double‑count core already built |
| Biggest lifts | field baseline, re‑measurement, C‑Sink Curve, Carbon Expenditures | transfers, KYC, Registry mirror, retirement metadata |

**Recommendation:** pursue the **C‑Sink Trader** endorsement first — it is far less gated
by measurement science and builds on what Plotline already does best (serials, retirement,
anti‑double‑counting). Run the **dMRV** track in parallel, where **T3 (±10%) + a pilot** is
the long pole. The two share work: the data‑security policy (G6/TR8), the Registry
integration (T‑transfer/TR6), and the PDF generator (T6 monitoring report / retirement
confirmation).

## 5. Why pursue them

- A **named finish line** with a defined process, from a reputable standard body — versus
  the open‑ended "NCCC‑approved body".
- It turns Plotline's existing moat (tamper‑evident, measured, GPS‑verified data **and**
  serial‑based single‑retirement) into exactly what CSI endorses.
- It gives Plotline real, recognised credits and a real marketplace **without becoming its
  own registry or minting tokens** — keeping the honesty positioning intact.

**Open questions for the CSI intro calls** (not in the docs): the registration/annual/audit
fee amounts; the current Global Tree C‑Sink **version**; the STOCK/SINK + retirement API
spec; whether sub‑tonne (to 1 kg) retirement matters; what counts as "equivalent" to ISO 27001.
