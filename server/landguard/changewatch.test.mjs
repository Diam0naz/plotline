import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateChange, watchParcel, evaluationFromReport, DEFAULT_THRESHOLDS } from './changewatch.mjs';

test('no change signals: clear, no alert, no ground check', () => {
  const r = evaluateChange({ ndvi: { dropPct: 0.05 }, ndbi: { rise: 0.02 }, sar: { backscatterChangeDb: 0.5 }, newBuildings: 0 });
  assert.equal(r.alert, false);
  assert.equal(r.severity, 'none');
  assert.equal(r.status, 'clear');
  assert.equal(r.requiresGroundCheck, false);
  assert.deepEqual(r.signals, []);
});

test('an NDVI drop raises a single low-severity clearing alert that needs a ground check', () => {
  const r = evaluateChange({ ndvi: { dropPct: 0.44 } });
  assert.equal(r.alert, true);
  assert.equal(r.severity, 'low');
  assert.equal(r.status, 'unconfirmed');
  assert.equal(r.requiresGroundCheck, true, 'never confirmed from satellite alone');
  assert.equal(r.signals.length, 1);
  assert.equal(r.signals[0].type, 'clearing');
});

test('a new building footprint is a strong (high-severity) signal on its own', () => {
  const r = evaluateChange({ newBuildings: 1 }, { parcel: { id: 'PCL-abc' } });
  assert.equal(r.severity, 'high');
  assert.equal(r.alert, true);
  assert.equal(r.parcelId, 'PCL-abc');
  assert.equal(r.signals[0].type, 'new_building');
});

test('cross-sensor corroboration (radar + optical) is high severity', () => {
  // A structural radar change backed by an NDVI loss is two independent sensors
  // agreeing — a strong case, so it escalates past medium.
  const r = evaluateChange({ ndvi: { dropPct: 0.4 }, sar: { backscatterChangeDb: 4 } });
  assert.equal(r.signals.length, 2);
  assert.equal(r.severity, 'high');
});

test('radar + new building (robust) gives high severity even under heavy cloud', () => {
  const r = evaluateChange({ sar: { backscatterChangeDb: 5 }, newBuildings: 2, cloudFraction: 0.9 });
  assert.equal(r.cloudy, true);
  assert.equal(r.severity, 'high');
  assert.equal(r.alert, true);
});

test('heavy cloud discounts optical signals: an NDVI-only drop still alerts but stays low', () => {
  const clear = evaluateChange({ ndvi: { dropPct: 0.4 }, ndbi: { rise: 0.2 }, cloudFraction: 0.1 });
  assert.equal(clear.severity, 'medium', 'two optical signals count when the sky is clear');

  const cloudy = evaluateChange({ ndvi: { dropPct: 0.4 }, ndbi: { rise: 0.2 }, cloudFraction: 0.9 });
  assert.equal(cloudy.cloudy, true);
  assert.equal(cloudy.alert, true, 'still worth a ground check');
  assert.equal(cloudy.severity, 'low', 'but optical signals under cloud do not escalate');
  assert.equal(cloudy.signals.length, 2, 'the signals are reported, just not trusted for severity');
});

test('thresholds are overridable', () => {
  const obs = { sar: { backscatterChangeDb: 2 } };
  assert.equal(evaluateChange(obs).alert, false, `default sar threshold is ${DEFAULT_THRESHOLDS.sarChangeDb} dB`);
  assert.equal(evaluateChange(obs, { thresholds: { sarChangeDb: 1.5 } }).alert, true);
});

test('evaluationFromReport maps a watch.py report to the evaluation shape', () => {
  const report = {
    schema: 'plotline.landguard.watch/v1',
    alert_level: 'alert', confidence: 'normal',
    summary: 'ALERT: ~620 m² of possible construction. Ground check needed.',
    windows: { baseline: ['2025-09-01', '2025-11-30'], current: ['2026-09-01', '2026-11-30'] },
    findings: [{ type: 'construction', area_m2: 620, d_ndvi: -0.31, d_ndbi: 0.18, d_vv_db: 4.2, new_structure_candidate: true }],
    thumbnails: { before: 'https://x/b.png', after: 'https://x/a.png', change: 'https://x/c.png' },
    evidence_hash: 'a'.repeat(64),
  };
  const e = evaluationFromReport(report, { parcel: { id: 'PCL-abc123def456' } });
  assert.equal(e.severity, 'high');          // alert → high
  assert.equal(e.alert, true);
  assert.equal(e.requiresGroundCheck, true);
  assert.equal(e.parcelId, 'PCL-abc123def456');
  assert.equal(e.source, 'ee-report');
  assert.equal(e.signals.length, 1);
  assert.match(e.signals[0].text, /construction ~620 m².*no known building footprint/);
  assert.deepEqual(e.images, { baseline: 'https://x/b.png', current: 'https://x/a.png', change: 'https://x/c.png' });
  assert.equal(e.evidenceHash, 'a'.repeat(64));

  // alert_level maps: watch → medium, none → none (no alert, no signals)
  assert.equal(evaluationFromReport({ alert_level: 'watch', findings: [{ type: 'clearing', area_m2: 800 }] }).severity, 'medium');
  const quiet = evaluationFromReport({ alert_level: 'none', findings: [] });
  assert.equal(quiet.alert, false);
  assert.equal(quiet.severity, 'none');
  assert.equal(quiet.images, null);
});

test('watchParcel wires an injected observation fetch to the evaluator', async () => {
  const parcel = { id: 'PCL-xyz' };
  const window = { from: '2026-10-01', to: '2026-10-31' };
  const fetchObservation = async (p, w) => {
    assert.equal(p, parcel);
    assert.equal(w, window);
    return { window: w, ndvi: { dropPct: 0.5 }, newBuildings: 1 };
  };
  const r = await watchParcel(parcel, fetchObservation, { window });
  assert.equal(r.parcelId, 'PCL-xyz');
  assert.deepEqual(r.window, window);
  assert.equal(r.severity, 'high');
  await assert.rejects(watchParcel(parcel, null), /needs a fetchObservation/);
});
