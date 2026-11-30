// Helpers shared by tests and the seed script: build properly signed records the way the phone does.
import { fingerprint, generateKeys, geohash, hashBody, signBody } from '../core.js';

// A square plot of roughly `sideM` metres whose south-west corner is lat/lon.
export function square(lat, lon, sideM = 100) {
  const dLat = sideM / 111_320;
  const dLon = sideM / (111_320 * Math.cos((lat * Math.PI) / 180));
  return [
    { lat, lon }, { lat, lon: lon + dLon }, { lat: lat + dLat, lon: lon + dLon }, { lat: lat + dLat, lon },
  ];
}

export async function makeFarmer() {
  const keys = await generateKeys();
  return { ...keys, fp: await fingerprint(keys.pub) };
}

async function rec(farmer, kind, farmId, pt, data, ts, score = 95, flags = []) {
  const body = {
    id: `${kind}-${ts}`, kind, farmId, lat: pt.lat, lon: pt.lon, acc: 6, ts, geohash: geohash(pt.lat, pt.lon, 7),
    quality: { score, flags }, data, signer: farmer.fp,
  };
  const { hash, sig } = await signBody(body, farmer.priv);
  return { body, hash, sig };
}

// Three signed records: farm boundary, planting, survival.
export async function makeSubmission(farmer, {
  farmId = 'f1', name = 'Demo plot', polygon, trees = 400, sample = 40, alive = 34,
  plantTs = Date.parse('2026-06-01T09:00:00Z'), survTs = Date.parse('2026-10-01T09:00:00Z'), score = 95, flags = [],
  msisdn = '08031234567',
  // Per-sampled-tree measurements for the allometric methodology (now the default).
  // `measure` generates `sample` trees (`alive` of them living); or pass `sampleTrees`
  // directly. Pass `measure: null` to omit measurements (e.g. to submit under a fixed
  // methodology, or to exercise the measurements-required rejection).
  measure = { species: 'gmelina', dbh: 8, height: 5 }, sampleTrees = null,
} = {}) {
  const c = { lat: (polygon[0].lat + polygon[2].lat) / 2, lon: (polygon[0].lon + polygon[2].lon) / 2 };
  const survivalData = { sampleSize: sample, alive };
  const measured = sampleTrees ?? (measure
    ? Array.from({ length: sample }, (_, i) => ({
        species: measure.species ?? 'gmelina', dbh: measure.dbh ?? 8, height: measure.height ?? 5, alive: i < alive,
      }))
    : null);
  if (measured) survivalData.trees = measured;
  const records = [
    await rec(farmer, 'farm', farmId, c, { name, crop: 'agroforestry', polygon }, plantTs - 1000, score, flags),
    await rec(farmer, 'planting', farmId, c, { count: trees, species: 'Mixed' }, plantTs, score, flags),
    await rec(farmer, 'survival', farmId, c, survivalData, survTs, score, flags),
  ];
  return { records, pub: farmer.pub, msisdn };
}

export async function signDecision(verifier, { subId, decision, note = '', verifierId = 'ver-1', ts = '2026-11-05T10:00:00.000Z', fire }) {
  const body = { subId, decision, note, verifierId, ts };
  if (fire) body.fire = fire;
  const { sig } = await signBody(body, verifier.priv);
  return { subId, decision, note, verifierId, ts, sig, ...(fire ? { fire } : {}), hash: await hashBody(body) };
}

// A signed season practice record, the way the phone creates it.
export async function makePracticeRecord(farmer, {
  farmId = 'f1', practices = ['cover_crop', 'reduced_tillage'], season = 2026, note = null,
  ts = Date.parse('2026-10-15T09:00:00Z'), pt = { lat: 9.9, lon: 8.9 },
} = {}) {
  const record = await rec(farmer, 'practice', farmId, pt, { practices, season, note }, ts);
  return { record, pub: farmer.pub };
}

export async function signPracticeDecision(verifier, { practiceId, decision, note = '', verifierId = 'ver-1', ts = '2026-11-05T10:00:00.000Z' }) {
  const body = { practiceId, decision, note, verifierId, ts };
  const { sig } = await signBody(body, verifier.priv);
  return { practiceId, decision, note, verifierId, ts, sig };
}
