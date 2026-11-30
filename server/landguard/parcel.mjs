// Land Guard — core Parcel model (groundwork scaffold).
//
// A Parcel is the shared object behind BOTH Land Guard (encroachment watch) and
// Farm Verify (deforestation due-diligence). This file defines the data shape,
// boundary validation and a stable id; the baseline snapshot, change-watch and
// alert pipeline are separate modules (see ./README.md). Zero dependencies, same
// offline-first, hash-chained spirit as the rest of the server.
//
// See docs/ROADMAP-landguard.md for the product direction this serves.

import { canonical, geohash, m2ToHa, polygonAreaM2, sha256Hex } from '../../core.js';

// Where a boundary came from. A GNSS walk is already WGS84; a survey plan needs a
// Minna→WGS84 transform first (see importSurveyPlan).
export const PARCEL_SOURCES = Object.freeze(['gnss-walk', 'survey-plan', 'map-draw']);

const finite = (n) => Number.isFinite(n);
const validPoint = (p) => !!p && finite(p.lat) && finite(p.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180;

// Validate a WGS84 boundary (the format a GNSS walk already produces).
export function validateBoundary(polygon) {
  const errors = [];
  if (!Array.isArray(polygon)) return { ok: false, errors: ['boundary must be an array of {lat, lon} points'] };
  if (polygon.length < 3) errors.push('a boundary needs at least 3 points');
  if (polygon.length > 2000) errors.push('a boundary of more than 2000 points is rejected');
  if (!polygon.every(validPoint)) errors.push('every point needs a finite lat (±90) and lon (±180)');
  return { ok: errors.length === 0, errors };
}

// Normalise a boundary given as [{lat,lon}], a GeoJSON [lon,lat] ring, or a GeoJSON
// Feature/geometry (what coords.py emits) into [{lat,lon}]. A closing vertex is dropped.
// Returns null if nothing usable is found.
export function normalizeBoundaryInput(input) {
  let raw = input;
  if (input && typeof input === 'object' && !Array.isArray(input)) {
    const geom = input.type === 'Feature' ? input.geometry : input;
    if (geom?.type === 'Polygon') raw = geom.coordinates?.[0];
    else if (geom?.type === 'MultiPolygon') raw = geom.coordinates?.[0]?.[0];
  }
  if (!Array.isArray(raw)) return null;
  const pts = [];
  for (const p of raw) {
    if (p && typeof p === 'object' && !Array.isArray(p) && Number.isFinite(p.lat) && Number.isFinite(p.lon)) {
      pts.push({ lat: p.lat, lon: p.lon });
    } else if (Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1])) {
      pts.push({ lon: p[0], lat: p[1] }); // GeoJSON is [lon, lat]
    }
  }
  if (pts.length >= 2 && pts[0].lat === pts[pts.length - 1].lat && pts[0].lon === pts[pts.length - 1].lon) pts.pop();
  return pts.length ? pts : null;
}

function boundaryCentroid(polygon) {
  const n = polygon.length;
  const lat = polygon.reduce((a, p) => a + p.lat, 0) / n;
  const lon = polygon.reduce((a, p) => a + p.lon, 0) / n;
  return { lat, lon };
}

// A stable id for a parcel: the hash of its canonical boundary + owner, so the same
// land re-onboarded by the same owner is recognisable and de-duplicable.
export async function parcelId(owner, boundary) {
  const h = await sha256Hex(canonical({ owner: String(owner ?? ''), boundary }));
  return 'PCL-' + h.slice(0, 12);
}

// Build a normalised Parcel. The baseline/watch/evidence fields are placeholders the
// pipeline modules fill in later; nothing here touches the network.
export async function makeParcel({ owner, label = null, boundary, source = 'gnss-walk', contact = null, now = new Date() } = {}) {
  const v = validateBoundary(boundary);
  if (!v.ok) return { ok: false, error: 'bad_boundary', details: v.errors };
  if (!PARCEL_SOURCES.includes(source)) {
    return { ok: false, error: 'bad_source', details: [`source must be one of ${PARCEL_SOURCES.join(', ')}`] };
  }
  const centroid = boundaryCentroid(boundary);
  const parcel = {
    id: await parcelId(owner, boundary),
    label,
    owner: String(owner ?? ''),
    contact: contact ? String(contact).trim().slice(0, 40) : null, // landowner phone for alerts
    source,
    boundary,
    areaHa: Math.round(m2ToHa(polygonAreaM2(boundary)) * 1000) / 1000,
    geohash: geohash(centroid.lat, centroid.lon, 9),
    createdAt: (now instanceof Date ? now : new Date(now)).toISOString(),
    baseline: null, // set by the baseline-snapshot module (Sentinel-1/2 at onboarding)
    watch: null,    // set by the change-detection scheduler
    evidence: [],   // hash-chained snapshots, alerts and ground-verification photos
  };
  return { ok: true, parcel };
}

// Import a boundary from a Nigerian survey plan's beacon coordinates.
//
// Survey plans commonly use the Minna datum (Clarke 1880 ellipsoid) on a Nigerian
// Transverse Mercator belt — West (EPSG:26391), Mid (EPSG:26392) or East
// (EPSG:26393) — NOT WGS84. Beacon eastings/northings must be inverse-projected and
// datum-shifted to WGS84 lat/lon before use.
//
// This transform lives in the Python tool `scripts/landguard/coords.py` (pyproj), not
// in the zero-dependency Node server — a wrong Minna→WGS84 shift mislocates a boundary
// by tens of metres, which for a land-security product is worse than no transform, so
// it uses a verified library. Run coords.py on the beacon CSV, then onboard its GeoJSON
// via `POST /api/landguard/parcel` with `{ geojson }` (normalizeBoundaryInput handles it).
export function importSurveyPlan() {
  throw new Error('importSurveyPlan: use scripts/landguard/coords.py (pyproj Minna→WGS84), then onboard the GeoJSON');
}
