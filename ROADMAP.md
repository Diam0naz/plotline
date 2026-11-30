# Plotline — Build Roadmap (v0.2: on-chain integrity)

Status: **planning**. Branch: `feat/onchain`. `main` stays at the stable demo build (`a62fdc0`).

## TL;DR

Two external AI reviews proposed next steps. Verdict:

- **GCF "AI Carbon" → ERC‑1155 "Green AI License Marketplace" (DeepSeek): reject the pivot.** It misread what Plotline is. Keep at most one tiny optional ESG footnote.
- **Solana "blockchain super‑app" (Grok): well‑grounded but over‑reaches.** Take exactly one gem — *anchor the ledger head on‑chain* — and defer the tokenised‑credit / derivatives / DAO scope, which contradicts Plotline's core positioning.

**Guiding principle: anchor proofs, don't tokenise the asset.** Lead with verifiability and honesty (the moat); add tradability only behind real accreditation.

---

## 1. Analysis of the two proposals

### 1a. GCF AI Carbon Checklist → "Green AI License Marketplace" — reject

- The GCF checklist measures the carbon footprint of **AI systems and data centres** (PUE, WUE, INT8 quantisation, GPU lifecycle, renewable %). Plotline is **agroforestry MRV for Nigerian smallholders** — a different domain entirely.
- The proposal pattern‑matched the word "plotline" to a generic ERC‑1155 token project and invented a marketplace for *AI‑model sustainability licenses*. That is a different product, not an upgrade to this one. There is no shared data model, user, or value chain.
- **Only real touch‑point:** Plotline itself calls vision models (field‑photo classification) and satellite APIs. We *could* self‑score Plotline on the GCF checklist as an ESG/governance disclosure — our tooling is already low‑carbon by design (offline‑first, zero‑dependency, CPU‑only, minimal data transfer). That is a nice‑to‑have honesty footnote, **not** a pivot. → Optional, low priority.

**Value to Plotline: near zero as a product direction; marginal as a one‑page self‑disclosure.**

### 1b. Solana "blockchain super‑app" roadmap — mine the gem, resist the rest

Well‑contextualised: it clearly read the real architecture (offline‑first, device ECDSA P‑256 keys, Merkle‑sealed records, hash‑chained ledger, planned Solana head anchoring, GNSS scoring, VIIRS/NDVI/CHIRPS, 60/25/5/10 splits).

**Take now:**

- **Anchor the ledger head on‑chain.** Our own README already names this as the missing piece that turns the hash‑chained log from tamper‑*evident* into tamper‑*proof*: *"becomes immutable only when its head is published somewhere the operator cannot edit … Anchoring the head on Solana is the natural next one."* It is the honest version of "going on‑chain" — publish the head hash where the operator can't edit it, keep farmer records private. Small, contained, completes a property we already advertise.

**Defer / resist (and why):**

- **Minting serials as transferable Token‑2022 / compressed NFTs.** Directly contradicts our stated, defensible honesty: *"issuance is a registry entry, not a carbon credit recognised by any standard … Do not present the credits as tradable."* Tokenising unaccredited credits in front of bankers, climate experts, and a 2029 Nigerian ETS is a credibility and legal landmine. Anchor proofs; don't mint tradable assets until accreditation exists.
- **Parametric / abstract futures (drought, yield, pest derivatives).** Large regulatory + product scope; turns a farmer‑trust MRV tool into a speculation venue; unclear farmer benefit at this stage. Park it.
- **DAO governance, verifier staking/slashing, DID reputation.** Premature — v3 concerns once the core is accredited and live.
- **The core tension:** the proposal itself warns "never force wallets on farmers," yet most of its roadmap pulls toward wallets and tokens. Our moat is the opposite — offline‑first, no‑wallet‑for‑farmers, radical honesty. Keep it.

**Value to Plotline: one genuinely high‑value next step, plus a useful map of what *not* to build yet.**

---

## 2. The real next‑build path

Plotline's own README "Next steps" + "Limits to be honest about" are already a better‑prioritised backlog than either AI gave us, because they are honest about what is simulated. Lead with trust and measurement, not tradability.

### Phase 1 — Make the ledger truly immutable (the gem) · smallest, highest integrity
- Periodically publish the registry log **head hash** to a public, operator‑uneditable target (Solana memo is the planned target; any public, append‑only surface works).
- **Public verifier:** check the local hash‑chain against the anchored head; surface "last anchored at height / tx" in the reconcile and log views.
- ✅ Harden the anchor endpoint: writes are now **closed by default** — `POST /api/anchor` requires `ANCHOR_API_KEY` (Bearer) **and** a device signature over `{root,count}` (the key gates access; the signature attributes each entry to the identity that sealed the batch, stored alongside the hash so the chain format stays backward‑compatible). With no key configured the endpoint refuses writes (reads stay public); `ANCHOR_ALLOW_OPEN=1` is a development‑only escape hatch. Per‑IP quotas kept. *(done on `feat/onchain`)*
- *Deliverable:* anyone can verify the registry's history wasn't rewritten, against an external source — an honest "on‑chain" story with no tokens.

### Phase 2 — Verification & key integrity · closes real honesty gaps
- ✅ **Accredited‑verifier records (standard, scope, expiry) are now logged, replayable chain events** (`verifier_accredited` / `verifier_revoked`), replacing the hand‑maintained `verifiers-accred.json` side file. Accreditation history rides the same tamper‑evident, Solana‑anchorable ledger as issuances; `decide()` rejects a revoked verifier; legacy side files still seed at boot for back‑compat. *(done on `feat/onchain`)*
- ✅ **Reversal consumes buffer** for unsold/held units, and a **buyer dispute path now covers *sold* credits from the buffer pool** (`openDispute` / `resolveDispute` → `dispute_opened` / `dispute_resolved` chain events; resolve `covered` retires buffer serials as cover so the buyer stays whole, or `rejected` with a note moves nothing). Fixed a latent buffer-accounting bug so `reconcile` stays balanced once a reversal/dispute draws down buffer (`bufferReversed` counter; `buffered = bufferUnits − bufferReversed`). The operator console's Market panel now drives the whole flow (open a dispute on an order, cover from buffer, or reject with a note) and shows per-order dispute status; the same change repaired the panel's stale lots/orders reads, which were hitting non-existent routes. *(done on `feat/onchain`)*
- ✅ Device signing‑key **backup / recovery** — passphrase‑encrypted export (PBKDF2‑SHA‑256, 310k iterations → AES‑GCM‑256), downloadable as a file and restorable on a fresh phone from the login screen *before* any identity exists. Pure self‑custody; the operator never holds the key. *(already shipped on the stable base, commit `0e7308b`; verified against the chosen design)*
- ✅ The key‑backup crypto now lives in `core.js` as pure, exported `encryptKeypair` / `decryptKeypair` (app.js delegates to them), with unit tests: round‑trip + still‑signs, wrong passphrase, tampered ciphertext, bad format, empty passphrase, missing key pair.

### Phase 3 — Credible measurement · what climate experts will probe
- ✅ **Measured-biomass methodology shipped** as the versioned, opt-in `DEMO-AGROFORESTRY-2` (v3): per-tree species/DBH/height → Chave 2014 Eq. 7 AGB → IPCC root:shoot + 0.47 carbon fraction → CO₂e, net of a matched-baseline counterfactual, with a 15% conservativeness deduction. The farmer app's survival step now captures the per-tree measurements; the registry computes and stores a reproducible breakdown on each submission/issuance; `checks` rejects a v2 submission with missing/implausible measurements. **It is now the registry default** (a project-bound submission uses its project's methodology); the flat-factor v0/v1 stay for reproducibility of past issuances and remain selectable per project. *(done on `feat/phase3-allometric`, default flip on `feat/default-measured-methodology`)*
- This is what turns "simulated" into "accreditable."
- **Remaining to be fully accreditable** (see "What is left" below): audited species+region wood densities, a field-sampled baseline, height estimation where height is unmeasured, per-plot uncertainty, and periodic re-measurement (monitoring-period renewals that credit the *increment*, not standing biomass).

### Phase 4 — Rails to real money & recognised credits · partner‑gated
- Replace the sandbox payout with a **licensed mobile‑money partner**.
- **Pursue two CSI (Carbon Standards International) endorsements** that map to Plotline's two halves: an **Endorsed dMRV provider** (Global Tree C‑Sink) for the measurement/data layer, and an **Endorsed C‑Sink Trader** for the buyer‑market/retirement layer. Plotline feeds + retires into CSI's Global C‑Sink Tool/Registry (which does issuance + VVB verification) rather than being its own registry. Full requirement‑by‑requirement gap analysis and path for both: **[`docs/ROADMAP-csi-endorsement.md`](docs/ROADMAP-csi-endorsement.md)**. The **Trader** endorsement is the faster first win (Plotline's serial/retirement/double‑count core is already built); the **dMRV** gate is ±10% validated accuracy + a real pilot. Real transferability comes through CSI's registry — not a bespoke NFT.

### Optional / parallel
- A GCF self‑assessment page scoring Plotline's own compute footprint — an on‑brand honesty artifact (see §1a).

---

## 3. Where blockchain genuinely fits

**Anchoring and public verifiability — not tokenisation.** That keeps the Solana piece honest, cheap, and aligned with the pitch's own line: *"a registry you can audit without trusting us."*

## 4. Sequencing

Phase 1 is the first unit of work on this branch. Phases 2–4 can each branch off `main` as they land. Keep the client dead‑simple and offline‑first throughout; never force wallets on farmers for basic use.

---

## 5. Accreditation backlog — what's left on measurement (itemized, 2026‑11‑29)

The measured‑biomass methodology (`DEMO‑AGROFORESTRY‑2`) is now the default, but it is still demo‑grade. To be genuinely accreditable:

**A. The measurement itself**
- **A1 — Audited wood densities.** Replace the approximate species means in `WOOD_DENSITY` with audited species+region values (Global Wood Density Database), and map the app's species list to them (today "Mixed native" falls back to a default ρ).
- **A2 — Field‑sampled baseline.** Swap the modelled counterfactual (fixed DBH 3 cm / height 2 m) for measurements from matched unenrolled plots (same ecoregion, species mix, planting age). *(highest‑value for a climate reviewer)*
- **A3 — Height–diameter model.** Add a local H–D model (e.g. Feldpausch 2012) so DBH‑only samples work when height isn't measured.
- **A4 — Credit the increment, not standing biomass.** Monitoring‑period re‑measurement: credit `CO₂e_now − CO₂e_previous` across renewals, building on the registry's existing renewal path. *(highest‑value for a climate reviewer)*
- **A5 — Per‑plot uncertainty.** Derive the conservativeness deduction from propagated measurement/allometric uncertainty (VCS VMD0055), not the flat 15%.

**B. Rails to real money & recognised credits (Phase 4, partner‑gated)**
- **B6 — Licensed mobile‑money payout partner** (replace the sandbox payout simulation).
- **B7 — NCCC‑approved verification body + recognised registry/methodology** before any real transferability.

**C. Other open integrity items**
- **C8 — Live Solana anchoring** — set `SOLANA_RPC_URL` + `SOLANA_PAYER_KEYPAIR_JSON` to move the head anchor from dry‑run to actually immutable.
- **C9 — Native GNSS (raw measurements)** for stronger location proof than the browser plausibility score.

---

## 6. Next horizon — Land Guard & Farm Verify (new product direction, 2026‑11‑29)

A parallel, revenue‑first direction that reuses Plotline's core (verified ground boundaries + trusted local verification network + tamper‑evident evidence trail). Full context, architecture and task breakdown live in **[`docs/ROADMAP-landguard.md`](docs/ROADMAP-landguard.md)**; groundwork scaffolding is under **[`server/landguard/`](server/landguard/)**.

- **Land Guard (priority)** — land‑security / encroachment watch for absentee & diaspora landowners: onboard a parcel → Sentinel‑1/2 baseline → change detection every 2–4 weeks → WhatsApp + PDF alert → local agent ground‑check → evidence pack. Per‑parcel subscription; verification visits charged extra.
- **Farm Verify (side feature)** — EUDR‑style deforestation‑since‑2020 check on a GNSS‑walked plot for cocoa/palm exporters, cooperatives and ag‑banks.
- **Shared core = `Parcel`** — a boundary (GNSS walk or survey‑plan beacons, Minna→WGS84), a satellite baseline, a scheduled change‑watch, and a hash‑chained evidence log.

**Moat:** the satellite data is free to everyone; the moat is the verified boundaries, the local verification network, and our own dataset of field‑labelled true/false alerts.
