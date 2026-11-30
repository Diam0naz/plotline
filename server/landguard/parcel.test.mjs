import test from 'node:test';
import assert from 'node:assert/strict';
import { makeParcel, parcelId, validateBoundary, importSurveyPlan, normalizeBoundaryInput, PARCEL_SOURCES } from './parcel.mjs';

// A square plot of ~sideM metres whose south-west corner is lat/lon (WGS84).
function square(lat, lon, sideM = 100) {
  const dLat = sideM / 111_320;
  const dLon = sideM / (111_320 * Math.cos((lat * Math.PI) / 180));
  return [{ lat, lon }, { lat, lon: lon + dLon }, { lat: lat + dLat, lon: lon + dLon }, { lat: lat + dLat, lon }];
}

test('validateBoundary accepts a WGS84 ring and rejects malformed input', () => {
  assert.equal(validateBoundary(square(9.9, 8.9)).ok, true);
  assert.equal(validateBoundary('nope').ok, false);
  assert.deepEqual(validateBoundary([{ lat: 9.9, lon: 8.9 }]).errors, ['a boundary needs at least 3 points']);
  assert.equal(validateBoundary([{ lat: 9.9, lon: 8.9 }, { lat: 200, lon: 8.9 }, { lat: 9.9, lon: 9 }]).ok, false, 'out-of-range lat');
});

test('makeParcel normalises a parcel: area, geohash, evidence placeholders', async () => {
  const r = await makeParcel({ owner: 'diaspora-1', label: 'Kaduna plot', boundary: square(9.9, 8.9, 100) });
  assert.equal(r.ok, true, JSON.stringify(r));
  const p = r.parcel;
  assert.match(p.id, /^PCL-[0-9a-f]{12}$/);
  assert.ok(Math.abs(p.areaHa - 1) < 0.05, `~1 ha for a 100 m square, got ${p.areaHa}`);
  assert.equal(typeof p.geohash, 'string');
  assert.equal(p.source, 'gnss-walk');
  assert.deepEqual(p.evidence, []);
  assert.equal(p.baseline, null);
  assert.equal(p.watch, null);
});

test('parcel id is stable for the same owner + boundary, and differs otherwise', async () => {
  const b = square(9.9, 8.9, 100);
  assert.equal(await parcelId('owner-a', b), await parcelId('owner-a', b));
  assert.notEqual(await parcelId('owner-a', b), await parcelId('owner-b', b));
  assert.notEqual(await parcelId('owner-a', b), await parcelId('owner-a', square(9.95, 8.95, 100)));
  const r = await makeParcel({ owner: 'owner-a', boundary: b });
  assert.equal(r.parcel.id, await parcelId('owner-a', b), 'makeParcel uses the same id scheme');
});

test('makeParcel rejects a bad boundary or an unknown source', async () => {
  assert.equal((await makeParcel({ owner: 'x', boundary: 'bad' })).error, 'bad_boundary');
  assert.equal((await makeParcel({ owner: 'x', boundary: square(9.9, 8.9), source: 'telepathy' })).error, 'bad_source');
  assert.ok(PARCEL_SOURCES.includes('survey-plan'));
});

test('importSurveyPlan points at the coords.py tool (the transform lives there, not in the server)', () => {
  assert.throws(() => importSurveyPlan(), /coords\.py/);
});

test('normalizeBoundaryInput accepts {lat,lon}, GeoJSON rings, and GeoJSON Features', () => {
  const objs = [{ lat: 6.47, lon: 3.96 }, { lat: 6.47, lon: 3.961 }, { lat: 6.471, lon: 3.961 }];
  assert.deepEqual(normalizeBoundaryInput(objs), objs);

  // a GeoJSON [lon,lat] ring with a closing vertex (what coords.py emits)
  const ring = [[3.96, 6.47], [3.961, 6.47], [3.961, 6.471], [3.96, 6.47]];
  assert.deepEqual(normalizeBoundaryInput(ring), [{ lon: 3.96, lat: 6.47 }, { lon: 3.961, lat: 6.47 }, { lon: 3.961, lat: 6.471 }]);

  // a full GeoJSON Feature
  const feature = { type: 'Feature', properties: { source: 'survey_plan' }, geometry: { type: 'Polygon', coordinates: [ring] } };
  assert.equal(normalizeBoundaryInput(feature).length, 3);
  assert.equal(normalizeBoundaryInput({ type: 'Polygon', coordinates: [ring] }).length, 3);
  assert.equal(normalizeBoundaryInput('nope'), null);
});
