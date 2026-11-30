import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from './server.mjs';

async function boot(dir = mkdtempSync(join(tmpdir(), 'lg-api-'))) {
  const app = createApp({ dataDir: dir, adminToken: 'op' });
  await new Promise((r) => app.server.listen(0, r));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const call = async (path, { method = 'GET', body, token } = {}) => {
    const res = await fetch(base + path, {
      method,
      headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, json: await res.json().catch(() => ({})) };
  };
  return { dir, base, call, close: () => new Promise((r) => app.server.close(r)) };
}

const square = (lat, lon, m = 100) => {
  const dLat = m / 111_320;
  const dLon = m / (111_320 * Math.cos((lat * Math.PI) / 180));
  return [{ lat, lon }, { lat, lon: lon + dLon }, { lat: lat + dLat, lon: lon + dLon }, { lat: lat + dLat, lon }];
};

test('Land Guard API: onboard (array + typed coords), watch, ground-check, evidence — all operator-gated', async () => {
  let a = await boot();
  let b = null;
  try {
    // every route is operator-gated
    assert.equal((await a.call('/api/landguard/parcels')).status, 401);

    // onboard from a boundary array
    const made = await a.call('/api/landguard/parcel', { method: 'POST', token: 'op', body: { owner: 'diaspora-1', label: 'Kaduna plot', boundary: square(10.5, 7.44, 120), source: 'gnss-walk' } });
    assert.equal(made.status, 201, JSON.stringify(made.json));
    const id = made.json.parcel.id;
    assert.match(id, /^PCL-[0-9a-f]{12}$/);
    assert.ok(made.json.parcel.areaHa > 1 && made.json.parcel.areaHa < 2);

    // re-onboarding the same owner+boundary is idempotent
    const again = await a.call('/api/landguard/parcel', { method: 'POST', token: 'op', body: { owner: 'diaspora-1', boundary: square(10.5, 7.44, 120) } });
    assert.equal(again.status, 200);
    assert.equal(again.json.duplicate, true);

    // onboard from TYPED coordinates (the "I already have my corners" path)
    const typed = await a.call('/api/landguard/parcel', { method: 'POST', token: 'op', body: { owner: 'investor-2', source: 'map-draw', coordinatesText: '9.90, 8.90\n9.90, 8.902\n9.902, 8.902\n9.902, 8.90' } });
    assert.equal(typed.status, 201, JSON.stringify(typed.json));
    assert.equal(typed.json.parcel.source, 'map-draw');
    // bad coordinates are rejected with a helpful message
    const bad = await a.call('/api/landguard/parcel', { method: 'POST', token: 'op', body: { owner: 'x', coordinatesText: '9.9, 8.9\nnonsense' } });
    assert.equal(bad.status, 400);
    assert.equal(bad.json.error, 'bad_coordinates');

    // list shows both, with zero open alerts
    const list = await a.call('/api/landguard/parcels', { token: 'op' });
    assert.equal(list.json.parcels.length, 2);
    assert.ok(list.json.parcels.every((p) => p.openAlerts === 0));

    // a watch needs an observation; a benign one raises no alert
    assert.equal((await a.call(`/api/landguard/parcel/${id}/watch`, { method: 'POST', token: 'op', body: {} })).status, 400);
    const quiet = await a.call(`/api/landguard/parcel/${id}/watch`, { method: 'POST', token: 'op', body: { observation: { ndvi: { dropPct: 0.02 } } } });
    assert.equal(quiet.json.evaluation.alert, false);
    assert.equal(quiet.json.alertHash, null);

    // a change raises an alert and opens it
    const watch = await a.call(`/api/landguard/parcel/${id}/watch`, { method: 'POST', token: 'op', body: { observation: { newBuildings: 1, sar: { backscatterChangeDb: 5 } } } });
    assert.equal(watch.status, 201);
    assert.equal(watch.json.evaluation.severity, 'high');
    assert.equal(watch.json.evaluation.requiresGroundCheck, true);
    const alertHash = watch.json.alertHash;
    assert.ok(alertHash);
    assert.equal((await a.call('/api/landguard/parcels', { token: 'op' })).json.parcels.find((p) => p.id === id).openAlerts, 1);

    // an unknown parcel 404s
    assert.equal((await a.call('/api/landguard/parcel/PCL-000000000000/watch', { method: 'POST', token: 'op', body: { observation: {} } })).status, 404);

    // a field agent resolves it with a verdict
    const gc = await a.call(`/api/landguard/parcel/${id}/ground-check`, { method: 'POST', token: 'op', body: { alertHash, verdict: 'confirmed', agent: 'agent-7', photos: [{ hash: 'ph1', lat: 10.5, lon: 7.44 }] } });
    assert.equal(gc.status, 201, JSON.stringify(gc.json));
    // a bad verdict is refused
    assert.equal((await a.call(`/api/landguard/parcel/${id}/ground-check`, { method: 'POST', token: 'op', body: { alertHash, verdict: 'meh' } })).json.error, 'bad_ground_check');

    const detail = await a.call(`/api/landguard/parcel/${id}`, { token: 'op' });
    assert.equal(detail.json.openAlerts.length, 0, 'alert now resolved');
    assert.ok(detail.json.evidence.some((e) => e.type === 'onboard'));
    assert.ok(detail.json.evidence.some((e) => e.type === 'ground_check'));

    const alerts = await a.call('/api/landguard/alerts', { token: 'op' });
    assert.equal(alerts.json.alerts.find((x) => x.alertHash === alertHash).verdict, 'confirmed');

    // the evidence chain survives a restart (one chain, persisted)
    const dir = a.dir;
    await a.close();
    a = null;
    b = await boot(dir);
    const after = await b.call('/api/landguard/parcels', { token: 'op' });
    assert.equal(after.json.parcels.length, 2, 'parcels reconstructed from the log');
    assert.equal((await b.call('/api/landguard/alerts', { token: 'op' })).json.alerts[0].verdict, 'confirmed');
  } finally {
    if (a) await a.close().catch(() => {});
    if (b) await b.close().catch(() => {});
  }
});

test('Land Guard API: a watch alert notifies a contact and yields a printable report', async () => {
  const a = await boot();
  try {
    // onboard WITH a contact
    const made = await a.call('/api/landguard/parcel', { method: 'POST', token: 'op', body: {
      owner: 'Diaspora Ltd', label: 'Kaduna plot', contact: '+2348031234567',
      coordinatesText: '10.50, 7.44\n10.50, 7.441\n10.501, 7.441\n10.501, 7.44' } });
    const id = made.json.parcel.id;
    assert.equal(made.json.parcel.contact, '+2348031234567');

    const watch = await a.call(`/api/landguard/parcel/${id}/watch`, { method: 'POST', token: 'op', body: { observation: { newBuildings: 1, sar: { backscatterChangeDb: 5 } } } });
    assert.equal(watch.json.evaluation.severity, 'high');
    assert.equal(watch.json.notified.ok, true, 'landowner notified');
    assert.equal(watch.json.notified.to, '+2348031234567');
    const alertHash = watch.json.alertHash;

    // the report is operator-gated HTML
    assert.equal((await fetch(`${a.base}/api/landguard/parcel/${id}/report?alert=${alertHash}`)).status, 401);
    const res = await fetch(`${a.base}/api/landguard/parcel/${id}/report?alert=${alertHash}`, { headers: { authorization: 'Bearer op' } });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /text\/html/);
    const html = await res.text();
    assert.ok(html.startsWith('<!doctype html>'));
    assert.ok(html.includes(id) && html.includes('HIGH') && html.includes('new building footprint'));

    // a parcel without a contact is not notified
    const noContact = await a.call('/api/landguard/parcel', { method: 'POST', token: 'op', body: { owner: 'X', coordinatesText: '9.9, 8.9\n9.9, 8.901\n9.901, 8.901' } });
    const w2 = await a.call(`/api/landguard/parcel/${noContact.json.parcel.id}/watch`, { method: 'POST', token: 'op', body: { observation: { newBuildings: 1 } } });
    assert.equal(w2.json.notified.ok, false);
    assert.equal(w2.json.notified.reason, 'no_contact');
  } finally {
    await a.close();
  }
});

test('Land Guard API: onboard from GeoJSON (survey plan) and post a watch.py report', async () => {
  const a = await boot();
  try {
    // onboard from a coords.py-style GeoJSON Feature (survey plan) → source inferred
    const feature = {
      type: 'Feature',
      properties: { source: 'survey_plan', name: 'Plot 12' },
      geometry: { type: 'Polygon', coordinates: [[[3.96, 6.47], [3.9602, 6.47], [3.9602, 6.4703], [3.96, 6.4703], [3.96, 6.47]]] },
    };
    const made = await a.call('/api/landguard/parcel', { method: 'POST', token: 'op', body: { owner: 'Lekki Holdings', contact: '+2348030000000', geojson: feature } });
    assert.equal(made.status, 201, JSON.stringify(made.json));
    assert.equal(made.json.parcel.source, 'survey-plan');
    const id = made.json.parcel.id;

    // post a watch.py report (already decided its own alert_level)
    const report = {
      schema: 'plotline.landguard.watch/v1', alert_level: 'alert', confidence: 'normal',
      summary: 'ALERT: ~620 m² of possible construction. Ground check needed.',
      windows: { baseline: ['2025-09-01', '2025-11-30'], current: ['2026-09-01', '2026-11-30'] },
      findings: [{ type: 'construction', area_m2: 620, d_ndvi: -0.31, d_vv_db: 4.2, new_structure_candidate: true }],
      thumbnails: { before: 'https://ee/b.png', after: 'https://ee/a.png', change: 'https://ee/c.png' },
      evidence_hash: 'b'.repeat(64),
    };
    const watch = await a.call(`/api/landguard/parcel/${id}/watch`, { method: 'POST', token: 'op', body: { report } });
    assert.equal(watch.status, 201, JSON.stringify(watch.json));
    assert.equal(watch.json.evaluation.severity, 'high');
    assert.equal(watch.json.evaluation.source, 'ee-report');
    assert.equal(watch.json.notified.ok, true, 'contact notified');
    const alertHash = watch.json.alertHash;
    assert.ok(alertHash);

    // the report HTML embeds the watch.py thumbnails and the construction finding
    const res = await fetch(`${a.base}/api/landguard/parcel/${id}/report?alert=${alertHash}`, { headers: { authorization: 'Bearer op' } });
    const html = await res.text();
    assert.ok(html.includes('https://ee/a.png'), 'after-image thumbnail embedded');
    assert.ok(html.includes('construction ~620 m²'));

    // the full report is kept as an observation entry in the evidence chain
    const detail = await a.call(`/api/landguard/parcel/${id}`, { token: 'op' });
    const obs = detail.json.evidence.find((e) => e.type === 'observation');
    assert.equal(obs.data.schema, 'plotline.landguard.watch/v1');
  } finally {
    await a.close();
  }
});
