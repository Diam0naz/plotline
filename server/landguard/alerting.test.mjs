import test from 'node:test';
import assert from 'node:assert/strict';
import { formatAlertMessage, stubSender, sendAlert } from './notify.mjs';
import { alertReportHtml } from './report.mjs';
import { evaluateChange } from './changewatch.mjs';

const parcel = { id: 'PCL-abc123def456', owner: 'Diaspora Ltd', label: 'Kaduna plot', areaHa: 1.44, source: 'map-draw',
  boundary: [{ lat: 10.5, lon: 7.44 }, { lat: 10.5, lon: 7.441 }, { lat: 10.501, lon: 7.441 }, { lat: 10.501, lon: 7.44 }] };
const evaluation = evaluateChange({ newBuildings: 2, sar: { backscatterChangeDb: 5 } }, { parcel });

test('formatAlertMessage names the parcel, lists signals, and stays honest', () => {
  const msg = formatAlertMessage({ parcel, evaluation });
  assert.match(msg, /HIGH alert/);
  assert.match(msg, /Kaduna plot \(PCL-abc123def456\)/);
  assert.match(msg, /new building footprint/);
  assert.match(msg, /not confirmation/i);
});

test('sendAlert needs a contact; with one it goes through the injected channel', async () => {
  assert.equal((await sendAlert(stubSender(), { parcel, evaluation })).reason, 'no_contact');

  const sink = [];
  const r = await sendAlert(stubSender(sink), { parcel: { ...parcel, contact: '+2348031234567' }, evaluation });
  assert.equal(r.ok, true);
  assert.equal(r.to, '+2348031234567');
  assert.equal(sink.length, 1);
  assert.equal(sink[0].parcelId, 'PCL-abc123def456');
  assert.match(sink[0].message, /HIGH alert/);
});

test('alertReportHtml is a self-contained page with the parcel, signals, severity and evidence hash', () => {
  const html = alertReportHtml({ parcel, evaluation, alertEntry: { hash: 'a'.repeat(64) }, images: { current: 'https://x/after.png' }, generatedAt: new Date('2026-11-29T10:00:00Z') });
  assert.match(html, /^<!doctype html>/i);
  assert.match(html, /<\/html>\s*$/i);
  assert.ok(html.includes('PCL-abc123def456'));
  assert.ok(html.includes('HIGH'));
  assert.ok(html.includes('new building footprint'));
  assert.ok(html.includes('a'.repeat(64)), 'carries the evidence hash');
  assert.ok(html.includes('<svg'), 'draws the boundary');
  assert.ok(html.includes('https://x/after.png'), 'embeds the current image when given');
  assert.match(html, /not proof/i);
});

test('alertReportHtml escapes untrusted parcel text (no HTML injection)', () => {
  const evil = { ...parcel, label: '<script>alert(1)</script>', owner: 'A & B "Co"' };
  const html = alertReportHtml({ parcel: evil, evaluation });
  assert.ok(!html.includes('<script>alert(1)'), 'script tag is escaped');
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes('A &amp; B &quot;Co&quot;'));
});

test('a report renders even with no imagery and an empty evaluation', () => {
  const html = alertReportHtml({ parcel, evaluation: { severity: 'none', signals: [] } });
  assert.ok(html.includes('imagery attached separately'));
  assert.match(html, /^<!doctype html>/i);
});
