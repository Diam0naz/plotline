// Land Guard — per-parcel tamper-evident evidence log.
//
// The moat: a hash-chained trail that threads a parcel's baseline → change
// observations → alerts → ground-verification photos, so nobody (including us) can
// quietly rewrite what was seen and when. Same append-only, hash-chained design as
// server/ledger.mjs — each entry commits to the previous one, so altering any past
// entry breaks every entry after it.
//
// One chain holds entries for many parcels (each tagged with parcelId), like the
// registry's single replayable log. The raw imagery/photos are NOT stored here — only
// their hashes, metadata and verdicts — so the log stays small and shareable.

import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { canonical } from '../../core.js';

export const ZERO = '0'.repeat(64);
const sha = (s) => createHash('sha256').update(s).digest('hex');

export const EVIDENCE_TYPES = Object.freeze(['onboard', 'baseline', 'observation', 'alert', 'ground_check', 'note']);
// A field agent's verdict on an alert — this is what accrues the labelled dataset.
export const VERDICTS = Object.freeze(['confirmed', 'false_positive', 'inconclusive']);

export function entryHash(e) {
  return sha(canonical({ seq: e.seq, ts: e.ts, parcelId: e.parcelId, type: e.type, data: e.data, prev: e.prev }));
}

export function verifyChain(entries) {
  let prev = ZERO;
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    if (e.seq !== i + 1) return { ok: false, at: e.seq, reason: 'sequence gap' };
    if (e.prev !== prev) return { ok: false, at: e.seq, reason: 'previous-hash mismatch' };
    if (entryHash(e) !== e.hash) return { ok: false, at: e.seq, reason: 'entry was altered' };
    prev = e.hash;
  }
  return { ok: true, length: entries.length, head: prev };
}

const iso = (now) => (now instanceof Date ? now : new Date(now)).toISOString();

export class EvidenceLog {
  // file: optional JSONL path to persist to; omit for an in-memory log.
  constructor(file = null) {
    this.file = file;
    this.entries = [];
    this.byHash = new Map();
    if (file) {
      mkdirSync(dirname(file), { recursive: true });
      if (existsSync(file)) {
        this.entries = readFileSync(file, 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
        const v = verifyChain(this.entries);
        if (!v.ok) throw new Error(`Evidence log failed verification at entry ${v.at}: ${v.reason}`);
        for (const e of this.entries) this.byHash.set(e.hash, e);
      }
    }
  }

  head() {
    const last = this.entries[this.entries.length - 1];
    return last ? { seq: last.seq, hash: last.hash } : { seq: 0, hash: ZERO };
  }

  verify() {
    return verifyChain(this.entries);
  }

  // Low-level: append one typed entry for a parcel.
  append(parcelId, type, data, now = new Date()) {
    if (typeof parcelId !== 'string' || !parcelId) throw new Error('evidence entry needs a parcelId');
    if (!EVIDENCE_TYPES.includes(type)) throw new Error(`unknown evidence type: ${type}`);
    const h = this.head();
    const e = { seq: h.seq + 1, ts: iso(now), parcelId, type, data: data ?? {}, prev: h.hash };
    e.hash = entryHash(e);
    if (this.file) appendFileSync(this.file, JSON.stringify(e) + '\n');
    this.entries.push(e);
    this.byHash.set(e.hash, e);
    return e;
  }

  // Onboard a parcel: the chain IS the parcel store, so a parcel is reconstructed from
  // its latest onboard entry (re-onboarding updates it) and the whole history is kept.
  recordOnboard(parcel, now) {
    if (!parcel?.id) throw new Error('recordOnboard needs a parcel with an id');
    return this.append(parcel.id, 'onboard', parcel, now);
  }

  // The Sentinel-1/2 snapshot taken at onboarding (store references + metadata, not pixels).
  recordBaseline(parcelId, baseline, now) {
    return this.append(parcelId, 'baseline', baseline, now);
  }

  // A raw change-detection observation (the parsed EE result), kept for audit.
  recordObservation(parcelId, observation, now) {
    return this.append(parcelId, 'observation', observation, now);
  }

  // An alert raised from a changewatch evaluation (a raw-observation evaluateChange()
  // result, or an evaluationFromReport() of a watch.py report). Extra fields from the
  // report path — summary, thumbnail images, the report's own evidence hash — ride along.
  recordAlert(evaluation, now) {
    const parcelId = evaluation?.parcelId;
    if (!parcelId) throw new Error('recordAlert needs an evaluation carrying a parcelId');
    const { severity, signals, status, window, cloudy, source, summary, images, evidenceHash } = evaluation;
    return this.append(parcelId, 'alert', {
      severity, signals, status, window, cloudy,
      ...(source ? { source } : {}),
      ...(summary ? { summary } : {}),
      ...(images ? { images } : {}),
      ...(evidenceHash ? { evidenceHash } : {}),
    }, now);
  }

  // A field agent resolving an alert with geotagged photos and a verdict. `alertHash`
  // links back to the alert entry; the verdict is the field label that trains the system.
  recordGroundCheck(parcelId, { alertHash, verdict, photos = [], agent = null, note = null }, now) {
    if (!VERDICTS.includes(verdict)) throw new Error(`verdict must be one of ${VERDICTS.join(', ')}`);
    const alert = alertHash ? this.byHash.get(alertHash) : null;
    if (!alert || alert.type !== 'alert' || alert.parcelId !== parcelId) {
      throw new Error('recordGroundCheck needs alertHash of a known alert for this parcel');
    }
    const cleanPhotos = (Array.isArray(photos) ? photos : []).map((p) => ({
      hash: p.hash ?? null, lat: p.lat ?? null, lon: p.lon ?? null, ts: p.ts ?? null,
    }));
    return this.append(parcelId, 'ground_check', { alertHash, verdict, photos: cleanPhotos, agent, note }, now);
  }

  // ---- reads ----
  // Every onboarded parcel, latest record per id.
  parcels() {
    const latest = new Map();
    for (const e of this.entries) if (e.type === 'onboard') latest.set(e.parcelId, e.data);
    return [...latest.values()];
  }

  parcel(parcelId) {
    let found = null;
    for (const e of this.entries) if (e.type === 'onboard' && e.parcelId === parcelId) found = e.data;
    return found;
  }

  forParcel(parcelId) {
    return this.entries.filter((e) => e.parcelId === parcelId);
  }

  alertsForParcel(parcelId) {
    return this.entries.filter((e) => e.parcelId === parcelId && e.type === 'alert');
  }

  // Alerts not yet resolved by a ground_check that references them.
  openAlerts(parcelId) {
    const resolved = new Set(
      this.entries.filter((e) => e.parcelId === parcelId && e.type === 'ground_check').map((e) => e.data.alertHash),
    );
    return this.alertsForParcel(parcelId).filter((a) => !resolved.has(a.hash));
  }

  // The labelled-alert dataset: every alert with the field verdict that resolved it
  // (or null if still open). This is what the change thresholds get re-tuned against.
  labelledAlerts(parcelId = null) {
    const checks = this.entries.filter((e) => e.type === 'ground_check');
    const verdictByAlert = new Map(checks.map((c) => [c.data.alertHash, c.data.verdict]));
    return this.entries
      .filter((e) => e.type === 'alert' && (parcelId === null || e.parcelId === parcelId))
      .map((a) => ({ parcelId: a.parcelId, alertHash: a.hash, ts: a.ts, severity: a.data.severity, signals: a.data.signals, verdict: verdictByAlert.get(a.hash) ?? null }));
  }

  list(from = 1, limit = 1000) {
    return this.entries.slice(Math.max(0, from - 1), Math.max(0, from - 1) + limit);
  }
}
