import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Registry } from './registry.mjs';
import { createApp } from './server.mjs';
import { makeFarmer, makePracticeRecord, signPracticeDecision } from './testkit.mjs';

const tmp = () => join(mkdtempSync(join(tmpdir(), 'prac-')), 'registry.jsonl');

async function setup() {
  const verifier = await makeFarmer();
  const file = tmp();
  const reg = new Registry({ file, verifiers: { 'ver-1': verifier.pub }, now: () => new Date('2026-11-05T10:00:00Z') });
  return { reg, verifier, file };
}

test('practice log: self-report is not accepted; it stays pending until a verifier approves', async () => {
  const { reg, verifier, file } = await setup();
  const farmer = await makeFarmer();

  const sub = await reg.submitPractice(await makePracticeRecord(farmer, { practices: ['cover_crop', 'reduced_tillage'] }));
  assert.equal(sub.ok, true, JSON.stringify(sub));
  assert.equal(sub.status, 'pending', 'not usable on self-report');
  const id = sub.practiceId;
  assert.match(id, /^PRC-[0-9a-f]{12}$/);
  assert.equal(reg.practicesForFarmer(farmer.fp)[0].status, 'pending');

  // re-submitting the same signed record is idempotent
  assert.equal((await reg.submitPractice(await makePracticeRecord(farmer, { practices: ['cover_crop', 'reduced_tillage'] }))).duplicate, true);

  // a verifier signs the approval
  const dec = await reg.decidePractice(await signPracticeDecision(verifier, { practiceId: id, decision: 'approve', note: 'Spot-checked the field' }));
  assert.equal(dec.ok, true, JSON.stringify(dec));
  assert.equal(dec.status, 'approved');
  const p = reg.practicesForFarmer(farmer.fp)[0];
  assert.equal(p.status, 'approved');
  assert.equal(p.decision.by, 'ver-1');
  assert.deepEqual(p.practices, ['reduced_tillage', 'cover_crop']); // cleanPractices fixes the order

  // approved status survives a replay from the log
  const reg2 = new Registry({ file, verifiers: { 'ver-1': verifier.pub } });
  assert.equal(reg2.practicesForFarmer(farmer.fp)[0].status, 'approved');

  // can't decide again
  assert.equal((await reg.decidePractice(await signPracticeDecision(verifier, { practiceId: id, decision: 'reject' }))).error, 'already_decided');
});

test('practice log: rejection, unknown ids, and bad input are refused', async () => {
  const { reg, verifier } = await setup();
  const farmer = await makeFarmer();

  // no known practices
  assert.equal((await reg.submitPractice(await makePracticeRecord(farmer, { practices: ['made_up'] }))).error, 'no_practices');
  // tampered record (hash no longer matches the body)
  const tampered = await makePracticeRecord(farmer, { practices: ['cover_crop'] });
  tampered.record.body.data.practices = ['cover_crop', 'organic_fertiliser'];
  assert.equal((await reg.submitPractice(tampered)).error, 'bad_hash');

  const id = (await reg.submitPractice(await makePracticeRecord(farmer, { practices: ['residue_kept'] }))).practiceId;
  assert.equal((await reg.decidePractice(await signPracticeDecision(verifier, { practiceId: 'PRC-000000000000', decision: 'approve' }))).error, 'unknown_practice');
  const rej = await reg.decidePractice(await signPracticeDecision(verifier, { practiceId: id, decision: 'reject', note: 'Could not confirm' }));
  assert.equal(rej.status, 'rejected');
  assert.equal(reg.practicesForFarmer(farmer.fp).find((p) => p.practiceId === id).status, 'rejected');
});

test('practice log: a farmer cannot verify their own log, and a revoked verifier is blocked', async () => {
  // verifier key IS the farmer's key → self-verification
  const farmer = await makeFarmer();
  const reg = new Registry({ file: tmp(), verifiers: { 'ver-1': farmer.pub } });
  const id = (await reg.submitPractice(await makePracticeRecord(farmer, { practices: ['cover_crop'] }))).practiceId;
  assert.equal((await reg.decidePractice(await signPracticeDecision(farmer, { practiceId: id, decision: 'approve' }))).error, 'self_verification');

  // revoked accreditation blocks the decision
  const { reg: reg2, verifier } = await setup();
  const f2 = await makeFarmer();
  const id2 = (await reg2.submitPractice(await makePracticeRecord(f2, { practices: ['cover_crop'] }))).practiceId;
  reg2.verifiersAccred.set('ver-1', { standard: 'ISO 14065', revoked: true, revokedAt: '2026-10-01' });
  assert.equal((await reg2.decidePractice(await signPracticeDecision(verifier, { practiceId: id2, decision: 'approve' }))).error, 'verifier_accreditation_revoked');
});

test('practice API over HTTP: submit is public+signed, review is verifier-gated, status reaches the farmer view', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'prac-api-'));
  const app = createApp({ dataDir: dir, adminToken: 'op' });
  await new Promise((r) => app.server.listen(0, r));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const call = async (path, { method = 'GET', body, token } = {}) => {
    const res = await fetch(base + path, {
      method, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, json: await res.json().catch(() => ({})) };
  };
  try {
    const verifier = await makeFarmer();
    assert.equal((await call('/api/registry/verifiers', { method: 'POST', token: 'op', body: { id: 'ver-1', pub: verifier.pub } })).status, 201);
    const farmer = await makeFarmer();

    const sub = await call('/api/registry/practice', { method: 'POST', body: await makePracticeRecord(farmer, { practices: ['cover_crop', 'organic_fertiliser'] }) });
    assert.equal(sub.status, 201, JSON.stringify(sub.json));
    assert.equal(sub.json.status, 'pending');
    const id = sub.json.practiceId;

    // the review queue is verifier-gated
    assert.equal((await call('/api/registry/practices')).status, 401);
    const queue = await call('/api/registry/practices', { token: 'op' });
    assert.equal(queue.json.practices.find((p) => p.practiceId === id).status, 'pending');

    // verifier signs an approval
    const dec = await call('/api/registry/practice/decide', { method: 'POST', body: await signPracticeDecision(verifier, { practiceId: id, decision: 'approve', note: 'Confirmed on a visit' }) });
    assert.equal(dec.status, 200, JSON.stringify(dec.json));
    assert.equal(dec.json.status, 'approved');

    // the farmer's own view now shows it verified
    const view = await call(`/api/registry/farmer/${farmer.fp}`);
    assert.equal(view.json.practices[0].status, 'approved');
    assert.equal(view.json.practices[0].decision.by, 'ver-1');
  } finally {
    await new Promise((r) => app.server.close(r));
  }
});
