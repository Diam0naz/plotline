// Every number in this file is a DEMO ASSUMPTION. None is a registered methodology, a legal
// benefit-sharing rule, or a market price. Replace them before any real use.
//
// Methodologies are versioned records, not a single constant: a submission records the version it
// was checked against, and issuance records the version and baseline it was credited under, so an
// old issuance stays reproducible after the rules change.

// ─────────────────────────────────────────────────────────────────────────────
// BIOMASS FACTOR — WHAT MUST REPLACE THE DEMO VALUE
// ─────────────────────────────────────────────────────────────────────────────
//
// The current `kgCO2ePerTreeYear: 18` is a placeholder. A real project MUST
// compute this from first principles for each species and ecoregion. The
// scaffold below documents the required steps; none of it runs yet.
//
// Step 1 — Above-ground biomass (AGB) via allometric equation.
//   The standard equation is from Chave et al. (2014), Equation 7 for tropical
//   moist forests:
//
//     AGB (kg) = 0.0673 × (ρ × D² × H) ^ 0.976
//
//   where:
//     ρ  = wood density (g/cm³) — look up by species in the Global Wood
//          Density Database (Zanne et al. 2009; doi:10.5061/dryad.234)
//     D  = diameter at breast height (cm), measured at 1.3 m
//     H  = total tree height (m), measured or estimated via height–diameter
//          models specific to the ecoregion
//
//   For smallholder agroforestry where H is hard to measure, the local
//   height–diameter relationship (e.g. Feldpausch et al. 2012) can substitute.
//
// Step 2 — Below-ground biomass (BGB).
//   IPCC 2006 Guidelines (Vol. 4, Table 4.4) give root:shoot ratios by forest
//   type. For tropical moist broadleaf forest the default is R = 0.37.
//
//     BGB (kg) = AGB × R
//
// Step 3 — Total tree biomass.
//
//     Total (kg dry matter) = AGB + BGB
//
// Step 4 — Carbon fraction.
//   IPCC default carbon fraction for all forest types: CF = 0.47 (dimensionless).
//
//     Carbon (kg C) = Total × CF
//
// Step 5 — CO₂ equivalent.
//
//     CO₂e (kg) = Carbon × (44/12)   // molecular weight ratio CO₂:C
//
// Step 6 — Annual increment.
//   Trees are measured at planting and at each monitoring period. The
//   increment in CO₂e per tree-year is:
//
//     kgCO2ePerTreeYear = (CO₂e_at_end - CO₂e_at_start) / years
//
//   This number varies by species, age, site quality and ecoregion and MUST be
//   re-measured at each monitoring period, not carried forward from prior years.
//
// Step 7 — Baseline.
//   A dynamic baseline requires matched unenrolled plots in the same ecoregion,
//   species mix, and planting age, measured at the same intervals. The net
//   additionality is:
//
//     net_kgCO2ePerTreeYear = kgCO2ePerTreeYear_enrolled
//                           - kgCO2ePerTreeYear_matched_baseline
//
// Step 8 — Uncertainty and conservativeness adjustment.
//   Apply a conservativeness deduction (typically 5-15 %) to account for
//   measurement uncertainty, per VCS VMD0055 or equivalent.
//
// IPCC references:
//   IPCC (2006). 2006 IPCC Guidelines for National GHG Inventories, Vol. 4
//   (Agriculture, Forestry and Other Land Use), Chapter 4.
//   https://www.ipcc-nggip.iges.or.jp/public/2006gl/vol4.html
//
// Chave et al. (2014). Improved allometric models to estimate the aboveground
//   biomass of tropical trees. Global Change Biology 20(10):3177–3190.
//   doi:10.1111/gcb.12629
//
// Zanne et al. (2009). Global wood density database. Dryad.
//   doi:10.5061/dryad.234
//
// ── LIVE allometric biomass (Chave et al. 2014) ────────────────────────────
// Used by the DEMO-AGROFORESTRY-2 methodology below. Still demo-grade: the wood
// densities are approximate species means and the baseline is a modelled
// counterfactual, not a field-sampled one. But the maths is the real maths.

export const IPCC_ROOT_SHOOT = Object.freeze({
  tropical_moist_broadleaf: 0.37,
  tropical_dry_broadleaf: 0.56,
  tropical_montane: 0.27,
  subtropical_moist: 0.37,
});
export const IPCC_CARBON_FRACTION = 0.47; // dimensionless, all forest types
export const CO2_C_RATIO = 44 / 12;       // 3.6667, molecular weight CO₂:C

// Wood density (g/cm³) — demo lookups from the Global Wood Density Database
// (Zanne et al. 2009; doi:10.5061/dryad.234). Approximate species means for
// common Nigerian agroforestry trees; replace with audited species + region
// values before any real use.
export const WOOD_DENSITY = Object.freeze({
  gmelina: 0.42, cashew: 0.49, mango: 0.52, teak: 0.58, moringa: 0.26,
  citrus: 0.56, leucaena: 0.64, acacia: 0.65, neem: 0.60, cassia: 0.60,
});
export const DEFAULT_WOOD_DENSITY = 0.57; // pantropical fallback for unknown species

export function woodDensity(species) {
  const key = String(species ?? '').trim().toLowerCase();
  return Object.hasOwn(WOOD_DENSITY, key) ? WOOD_DENSITY[key] : DEFAULT_WOOD_DENSITY;
}

/**
 * Aboveground biomass for one tree — Chave et al. (2014) Eq. 7 (pantropical):
 *   AGB (kg) = 0.0673 × (ρ · D² · H) ^ 0.976
 * Returns 0 for non-positive inputs so a missing measurement never mints credits.
 */
export function chaveAGB(woodDensity_g_cm3, dbh_cm, height_m) {
  if (!(woodDensity_g_cm3 > 0 && dbh_cm > 0 && height_m > 0)) return 0;
  return 0.0673 * Math.pow(woodDensity_g_cm3 * dbh_cm ** 2 * height_m, 0.976);
}

/**
 * Standing CO₂e (kg) for one measured tree: AGB → +BGB (root:shoot) → carbon
 * fraction → CO₂ equivalent.
 * @param {{species?:string, dbh:number, height:number}} tree
 * @param {string} forestType  key into IPCC_ROOT_SHOOT
 */
export function treeCO2e({ species, dbh, height } = {}, forestType = 'tropical_moist_broadleaf') {
  const agb = chaveAGB(woodDensity(species), dbh, height);
  const r = IPCC_ROOT_SHOOT[forestType] ?? IPCC_ROOT_SHOOT.tropical_moist_broadleaf;
  return (agb + agb * r) * IPCC_CARBON_FRACTION * CO2_C_RATIO;
}

/**
 * Convert a verified submission to kg CO₂e under its methodology, returning a
 * reproducible breakdown so an issuance can be audited and replayed.
 *
 * - Fixed methodologies (v0/v1): estAlive × kgCO2ePerTreeYear.
 * - Allometric (v2): the mean NET standing CO₂e of the live measured sample
 *   (gross per tree minus a matched-baseline counterfactual), scaled to the
 *   estimated living population, then a conservativeness deduction.
 *
 * @param {object} method   a METHODOLOGIES entry
 * @param {{estAlive?:number, survival?:object}} input
 */
export function estimateCO2e(method, { estAlive = 0, survival = {} } = {}) {
  const biomass = method.biomass ?? { model: 'fixed' };
  if (biomass.model === 'allometric') {
    const ft = biomass.forestType;
    const trees = Array.isArray(survival.trees) ? survival.trees : [];
    const live = trees.filter((t) => t && t.alive);
    const grossMean = live.length ? live.reduce((a, t) => a + treeCO2e(t, ft), 0) / live.length : 0;
    const baselinePerTree = treeCO2e(biomass.baselineTree, ft);
    const netMean = Math.max(0, grossMean - baselinePerTree);
    const c = biomass.conservativeness ?? 0;
    const kgCO2e = netMean * estAlive * (1 - c);
    return {
      model: 'allometric', kgCO2e, liveSample: live.length,
      grossMeanKgPerTree: grossMean, baselineKgPerTree: baselinePerTree,
      netMeanKgPerTree: netMean, conservativeness: c, estAlive,
    };
  }
  const factor = method.kgCO2ePerTreeYear ?? 0;
  return { model: 'fixed', kgCO2e: estAlive * factor, factor, estAlive };
}

// A credit is one tonne, rounded down (conservative).
export function creditsFromKg(kgCO2e) {
  return Math.floor((kgCO2e ?? 0) / 1000);
}
// ─────────────────────────────────────────────────────────────────────────────

export const CURRENCY = 'NGN';

// A credit is one tonne of CO2e. Verified tree-years are the activity measurement; the methodology
// converts them to credits. One serial number always means one tonne.
const SHARED = {
  status: 'DEMO ASSUMPTIONS: not a registered methodology',
  unit: 'tCO2e credit',
  activityUnit: 'verified tree-year',
  creditUnit: 'tCO2e',
  kgCO2ePerCredit: 1000,
  density: { minPerHa: 20, maxPerHa: 1600 },
  minSample: 10,
  minSampleShare: 0.1,
  minQuality: 70,
  overlap: { review: 0.2, reject: 0.8 },
};

export const METHODOLOGIES = Object.freeze({
  'DEMO-AGROFORESTRY-0': Object.freeze({
    ...SHARED,
    id: 'DEMO-AGROFORESTRY-0',
    version: 1,
    kgCO2ePerTreeYear: 20,
    bufferPct: 0,
    baseline: Object.freeze({
      id: 'baseline:none',
      description: 'No baseline. A fixed factor is applied directly to verified tree-years.',
      matchedPlots: 0,
      dynamic: false,
    }),
  }),
  'DEMO-AGROFORESTRY-1': Object.freeze({
    ...SHARED,
    id: 'DEMO-AGROFORESTRY-1',
    version: 2,
    // More conservative than v1: a buffer is withheld against reversal, and the factor is lower
    // because it is applied against a matched unenrolled baseline rather than a fixed assumption.
    kgCO2ePerTreeYear: 18,
    bufferPct: 10,
    baseline: Object.freeze({
      id: 'baseline:ng-agroforestry-demo-2026',
      description: 'Matched unenrolled plots in the same ecoregion, species mix and planting age. Demo data only.',
      matchedPlots: 10,
      dynamic: true,
    }),
  }),
  'DEMO-AGROFORESTRY-2': Object.freeze({
    ...SHARED,
    id: 'DEMO-AGROFORESTRY-2',
    version: 3,
    // Credits come from MEASURED biomass, not a flat factor: each survival-sample
    // tree carries species, DBH and height, and the registry runs the Chave 2014
    // allometry per tree. No flat tree-year factor applies.
    activityUnit: 'measured living tree',
    kgCO2ePerTreeYear: null,
    bufferPct: 15,
    biomass: Object.freeze({
      model: 'allometric',
      equation: 'Chave et al. 2014, Eq. 7 (pantropical moist)',
      forestType: 'tropical_moist_broadleaf',
      conservativeness: 0.15, // VCS VMD0055-style uncertainty deduction
      // The matched-baseline counterfactual, subtracted per enrolled tree (demo).
      baselineTree: Object.freeze({ species: 'default', dbh: 3, height: 2 }),
    }),
    baseline: Object.freeze({
      id: 'baseline:ng-agroforestry-measured-2026',
      description: 'Matched unenrolled plots: the per-tree standing CO₂e of the counterfactual (demo DBH 3 cm / height 2 m) is subtracted from each measured enrolled tree, then a 15% conservativeness deduction is applied.',
      matchedPlots: 12,
      dynamic: true,
    }),
  }),
});

export const CURRENT_METHODOLOGY_ID = 'DEMO-AGROFORESTRY-2';
export const METHODOLOGY = METHODOLOGIES[CURRENT_METHODOLOGY_ID];

export function methodologyById(id) {
  return typeof id === 'string' && Object.hasOwn(METHODOLOGIES, id) ? METHODOLOGIES[id] : null;
}

// What buyers and verifiers can see: identities and factors, not internals.
export function publicMethodologies() {
  return Object.values(METHODOLOGIES).map((m) => ({
    id: m.id,
    version: m.version,
    status: m.status,
    unit: m.unit,
    baselineId: m.baseline.id,
    baselineDescription: m.baseline.description,
    kgCO2ePerTreeYear: m.kgCO2ePerTreeYear,
    biomassModel: m.biomass?.model ?? 'fixed',
    bufferPct: m.bufferPct,
    current: m.id === CURRENT_METHODOLOGY_ID,
  }));
}

// Shares of each sale in basis points (10000 = 100%). DEMO split: Nigeria's benefit-sharing
// rules for voluntary projects were not published in the sources checked.
export const SPLIT_RULES = Object.freeze({ farmers: 6000, community: 2500, verifier: 500, platform: 1000 });

// Payout fraud controls.
export const PAYOUT_RULES = Object.freeze({
  firstPayoutCapKobo: 2_000_000,   // N20,000: a farmer's first payout is capped, the rest is held
  destinationCoolingHours: 72,     // after changing payout number, payouts are held this long
});

export const SERIAL_PREFIX = 'PL-NG';
