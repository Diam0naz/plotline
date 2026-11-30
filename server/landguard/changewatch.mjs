// Land Guard — change-detection decision logic.
//
// This module does NOT call Earth Engine. It takes a *change observation* (the parsed
// result of an S1+S2 run over a parcel's boundary for a time window) and decides what,
// if anything, to tell a human. The EE call is injected (see watchParcel), so this core
// is pure and testable offline, and swapping EE for another provider never touches it.
//
// Design rules (see ./README.md):
//  - A satellite signal is EVIDENCE, not proof. No alert is ever "confirmed" here; every
//    alert requires a ground check first.
//  - Radar (Sentinel-1) and building footprints work through rainy-season cloud; optical
//    (NDVI/NDBI) does not, so optical signals are discounted — not dropped — under cloud.
//  - Thresholds are defaults to be re-tuned from the field-labelled true/false dataset.

export const DEFAULT_THRESHOLDS = Object.freeze({
  ndviDropPct: 0.30, // fractional NDVI drop vs baseline → possible clearing
  ndbiRise: 0.15,    // absolute NDBI rise vs baseline → possible bare ground / construction
  sarChangeDb: 3.0,  // |VV backscatter change| in dB → possible new structure / disturbance
  cloudFraction: 0.6, // above this, optical signals are treated as unreliable
});

const TEXT = {
  clearing: (m) => `Vegetation loss: NDVI fell ${Math.round(m * 100)}% vs baseline (possible clearing)`,
  construction: (m) => `Built-up index rose ${m.toFixed(2)} vs baseline (possible bare ground / construction)`,
  structure: (m) => `Radar backscatter changed ${m.toFixed(1)} dB (possible new structure; seen through cloud)`,
  new_building: (n) => `${n} new building footprint(s) inside the boundary, absent from the baseline`,
};

// Evaluate one change observation for a parcel.
// observation: {
//   window?: { from, to },
//   ndvi?:   { baseline, current, dropPct },   // dropPct = fraction NDVI fell (0..1)
//   ndbi?:   { baseline, current, rise },       // rise = absolute NDBI increase
//   sar?:    { backscatterChangeDb },           // VV change in dB (signed)
//   newBuildings?: number,                      // footprints now, absent in Open Buildings baseline
//   cloudFraction?: number,                     // 0..1 cloud over the scene
// }
export function evaluateChange(observation, { thresholds = {}, parcel = null } = {}) {
  const t = { ...DEFAULT_THRESHOLDS, ...thresholds };
  const o = observation || {};
  const cloudy = Number(o.cloudFraction ?? 0) >= t.cloudFraction;
  const signals = [];

  const ndviDrop = o.ndvi?.dropPct ?? 0;
  if (ndviDrop >= t.ndviDropPct) signals.push({ type: 'clearing', magnitude: ndviDrop, cloudRobust: false, text: TEXT.clearing(ndviDrop) });

  const ndbiRise = o.ndbi?.rise ?? 0;
  if (ndbiRise >= t.ndbiRise) signals.push({ type: 'construction', magnitude: ndbiRise, cloudRobust: false, text: TEXT.construction(ndbiRise) });

  const sar = Math.abs(o.sar?.backscatterChangeDb ?? 0);
  if (sar >= t.sarChangeDb) signals.push({ type: 'structure', magnitude: sar, cloudRobust: true, text: TEXT.structure(sar) });

  const newB = o.newBuildings ?? 0;
  if (newB >= 1) signals.push({ type: 'new_building', magnitude: newB, cloudRobust: true, text: TEXT.new_building(newB) });

  // Confidence: cloud-robust signals (radar, new buildings) always count; optical signals
  // count toward severity only when the scene isn't too cloudy to trust them.
  const robust = signals.filter((s) => s.cloudRobust);
  const opticalReliable = signals.filter((s) => !s.cloudRobust && !cloudy);
  const countingSignals = robust.length + opticalReliable.length;
  const strong = robust.some((s) => s.type === 'new_building') || (robust.length > 0 && countingSignals >= 2);

  let severity = 'none';
  if (signals.length > 0) severity = 'low';
  if (countingSignals >= 2) severity = 'medium';
  if (strong) severity = 'high';

  const alert = signals.length > 0;
  return {
    parcelId: parcel?.id ?? null,
    window: o.window ?? null,
    cloudy,
    signals,
    severity, // none | low | medium | high
    alert, // is there anything worth a human/agent's attention?
    status: alert ? 'unconfirmed' : 'clear', // satellite alone never yields "confirmed"
    requiresGroundCheck: alert,
  };
}

// Orchestrator: fetch a parcel's change observation (injected, so the Earth Engine call
// stays outside this process and this stays testable offline), then evaluate it.
// `fetchObservation(parcel, window)` returns an observation object.
export async function watchParcel(parcel, fetchObservation, { window = null, thresholds } = {}) {
  if (typeof fetchObservation !== 'function') throw new Error('watchParcel needs a fetchObservation(parcel, window) function');
  const observation = await fetchObservation(parcel, window);
  return evaluateChange(observation, { thresholds, parcel });
}

// Adapt a watch.py report (schema plotline.landguard.watch/v1) — which already did its
// own polygon-level detection on Earth Engine — into the same evaluation shape, so the
// richer output flows through the alert, evidence, notify and report pipeline unchanged.
const REPORT_SEVERITY = { none: 'none', watch: 'medium', alert: 'high' };
export function evaluationFromReport(report, { parcel = null } = {}) {
  const r = report || {};
  const findings = Array.isArray(r.findings) ? r.findings : [];
  const signals = findings.map((f) => ({
    type: f.type,
    magnitude: f.area_m2 ?? null,
    cloudRobust: f.d_vv_db != null,
    text: `${f.type === 'clearing' ? 'Vegetation clearing' : 'Possible construction'} ~${Math.round(f.area_m2 ?? 0)} m²`
      + (f.new_structure_candidate ? ' — no known building footprint' : ''),
  }));
  const severity = REPORT_SEVERITY[r.alert_level] ?? 'none';
  const alert = !!r.alert_level && r.alert_level !== 'none';
  const t = r.thumbnails || null;
  return {
    parcelId: parcel?.id ?? null,
    window: r.windows ?? null,
    cloudy: r.confidence === 'low',
    signals,
    severity,
    alert,
    status: alert ? 'unconfirmed' : 'clear',
    requiresGroundCheck: alert,
    source: 'ee-report',
    summary: r.summary ?? null,
    images: t ? { baseline: t.before ?? null, current: t.after ?? null, change: t.change ?? null } : null,
    evidenceHash: r.evidence_hash ?? null,
  };
}
