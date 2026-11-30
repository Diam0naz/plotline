import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EvidenceLog, verifyChain, ZERO } from './evidence.mjs';
import { evaluateChange } from './changewatch.mjs';

const tmpFile = () => join(mkdtempSync(join(tmpdir(), 'evidence-')), 'evidence.jsonl');

test('entries chain together and the chain verifies; a tampered entry is caught', () => {
  const log = new EvidenceLog();
  const a = log.append('PCL-a', 'baseline', { sentinel2: 'img-hash-1' });
  const b = log.append('PCL-a', 'note', { text: 'onboarded' });
  assert.equal(a.prev, ZERO);
  assert.equal(b.prev, a.hash);
  assert.equal(log.verify().ok, true);

  // Mutating a past entry in place breaks verification.
  log.entries[0].data.sentinel2 = 'forged';
  assert.equal(log.verify().ok, false);
});

test('a full parcel trail: baseline → alert → ground check, linked and labelled', () => {
  const log = new EvidenceLog();
  log.recordBaseline('PCL-1', { sentinel2: 's2-hash', sentinel1: 's1-hash', openBuildings: 3 });

  const evaluation = evaluateChange({ newBuildings: 1, sar: { backscatterChangeDb: 5 } }, { parcel: { id: 'PCL-1' } });
  assert.equal(evaluation.alert, true);
  const alert = log.recordAlert(evaluation);
  assert.equal(alert.type, 'alert');
  assert.equal(alert.data.severity, 'high');

  // Open until a ground check resolves it.
  assert.equal(log.openAlerts('PCL-1').length, 1);

  const check = log.recordGroundCheck('PCL-1', {
    alertHash: alert.hash, verdict: 'confirmed', agent: 'agent-kaduna-2',
    photos: [{ hash: 'photo-hash', lat: 10.52, lon: 7.44, ts: '2026-11-02T10:00:00Z' }],
  });
  assert.equal(check.type, 'ground_check');
  assert.equal(check.data.alertHash, alert.hash);
  assert.equal(log.openAlerts('PCL-1').length, 0, 'the alert is now resolved');

  // The labelled dataset carries the field verdict.
  const labels = log.labelledAlerts('PCL-1');
  assert.equal(labels.length, 1);
  assert.equal(labels[0].verdict, 'confirmed');
  assert.equal(labels[0].severity, 'high');
});

test('ground check validation: unknown alert and bad verdict are rejected', () => {
  const log = new EvidenceLog();
  const alert = log.recordAlert(evaluateChange({ ndvi: { dropPct: 0.5 } }, { parcel: { id: 'PCL-2' } }));
  assert.throws(() => log.recordGroundCheck('PCL-2', { alertHash: 'nope', verdict: 'confirmed' }), /known alert/);
  assert.throws(() => log.recordGroundCheck('PCL-2', { alertHash: alert.hash, verdict: 'maybe' }), /verdict must be/);
  // an alert for one parcel can't be resolved under another parcel
  assert.throws(() => log.recordGroundCheck('PCL-OTHER', { alertHash: alert.hash, verdict: 'confirmed' }), /known alert/);
});

test('recordAlert needs a parcelId, append rejects unknown types', () => {
  const log = new EvidenceLog();
  assert.throws(() => log.recordAlert(evaluateChange({ ndvi: { dropPct: 0.5 } })), /parcelId/); // no parcel passed
  assert.throws(() => log.append('PCL-x', 'telepathy', {}), /unknown evidence type/);
  assert.throws(() => log.append('', 'note', {}), /parcelId/);
});

test('entries are filterable per parcel across one shared chain', () => {
  const log = new EvidenceLog();
  log.recordBaseline('PCL-a', { s: 1 });
  log.recordBaseline('PCL-b', { s: 2 });
  log.recordAlert(evaluateChange({ newBuildings: 1 }, { parcel: { id: 'PCL-a' } }));
  assert.equal(log.forParcel('PCL-a').length, 2);
  assert.equal(log.forParcel('PCL-b').length, 1);
  assert.equal(log.labelledAlerts().length, 1, 'labelledAlerts() with no parcel spans the whole log');
});

test('the log persists to disk, reloads, keeps chaining, and refuses a tampered file', () => {
  const file = tmpFile();
  const log = new EvidenceLog(file);
  const alert = log.recordAlert(evaluateChange({ sar: { backscatterChangeDb: 4 }, newBuildings: 1 }, { parcel: { id: 'PCL-9' } }));
  log.recordGroundCheck('PCL-9', { alertHash: alert.hash, verdict: 'false_positive', agent: 'a1' });

  const reopened = new EvidenceLog(file);
  assert.equal(reopened.head().seq, 2);
  assert.equal(reopened.verify().ok, true);
  assert.equal(reopened.labelledAlerts('PCL-9')[0].verdict, 'false_positive', 'the field label survives a restart');
  // appending after reload keeps the chain going
  reopened.recordObservation('PCL-9', { ndvi: { dropPct: 0.1 } });
  assert.equal(reopened.verify().ok, true);

  // A hand-edited file is refused on load.
  const text = readFileSync(file, 'utf8').replace('false_positive', 'confirmed');
  writeFileSync(file, text);
  assert.throws(() => new EvidenceLog(file), /failed verification/);
});

test('verifyChain is exported and catches a broken prev link', () => {
  const log = new EvidenceLog();
  log.append('PCL-a', 'note', { n: 1 });
  log.append('PCL-a', 'note', { n: 2 });
  const entries = log.list();
  entries[1].prev = ZERO; // break the link
  assert.equal(verifyChain(entries).ok, false);
});
