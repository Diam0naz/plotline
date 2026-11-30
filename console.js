// console.js — registry console: unified login + dashboards
import * as C from './core.js';
import { createRealtimeClient } from './vendor/neon-realtime-client.js';

/* ── Helpers ── */
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const naira = (k) => '₦' + (k / 100).toLocaleString('en-NG', { maximumFractionDigits: 2 });
const when = (iso) => new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
const ago  = (iso) => { const s = Math.floor((Date.now() - +new Date(iso)) / 1000); return s < 60 ? 'just now' : s < 3600 ? `${Math.floor(s/60)}m ago` : s < 86400 ? `${Math.floor(s/3600)}h ago` : `${Math.floor(s/86400)}d ago`; };

let tt;
function toast(m) {
  const t = $('#toast'); t.textContent = m; t.classList.add('show');
  clearTimeout(tt); tt = setTimeout(() => t.classList.remove('show'), 3500);
}

/* ── Session state ── */
let session = null; // { role, username, expiresAt }

/* ── API helper ── */
async function api(path, { method = 'GET', body, base = 'api/registry/' } = {}) {
  const res = await fetch(base + path, {
    method,
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, json };
}
async function authApi(path, opts = {}) { return api(path, { ...opts, base: 'api/auth/' }); }
const fail = (r) => toast(r.json?.error || r.json?.message || `Request failed (${r.status})`);

/* ══════════════════════════════════════════════
   AUTH SCREEN — sign in (accounts are created in the app)
══════════════════════════════════════════════ */

// Role-based redirection upon successful authentication
function handleRoleRedirection(s) {
  const role = s?.role;
  if (role === 'admin') {
    enterConsole();
    activatePanel('overview'); // route admin to console/admin dashboard
  } else if (role === 'verifier') {
    enterConsole();
    activatePanel('verify'); // route verifier to the submissions queue
  } else {
    // Not an approved verifier (yet): the console has nothing for this account.
    notApproved(s);
  }
}

// A signed-in account without verifier or operator rights stays on the sign-in
// screen with an explanation, instead of being bounced somewhere unexpected.
function notApproved(s) {
  showAuthScreen();
  const box = $('#auth-notice');
  box.innerHTML = `<div><b>${esc(s?.username || 'This account')}</b> is not an approved verifier yet. `
    + `The console opens once the operator approves your application and you activate it with the code they send. `
    + `<a href="app.html">Apply or enter your code in the app →</a></div>`;
  box.hidden = false;
}

// Password reveal toggle (same control as the app gateway).
$$('.pw-toggle').forEach((btn) => {
  const input = document.getElementById(btn.dataset.pwFor);
  if (!input) return;
  btn.addEventListener('click', () => {
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    btn.setAttribute('aria-pressed', String(show));
    btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    btn.title = btn.getAttribute('aria-label');
    btn.querySelector('.pw-eye').hidden = show;
    btn.querySelector('.pw-eye-off').hidden = !show;
    input.focus({ preventScroll: true });
  });
});

// Sign-in
$('#login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = $('#login-btn');
  btn.disabled = true; btn.textContent = 'Signing in…';
  const errBox = $('#login-err');
  errBox.hidden = true;
  $('#auth-notice').hidden = true;
  const user = $('#login-user'), pass = $('#login-pass');
  const problem = !user.value.trim() ? ['Enter your email or username.', user] : !pass.value ? ['Enter your password.', pass] : null;
  if (problem) { errBox.textContent = problem[0]; errBox.hidden = false; problem[1].focus(); btn.disabled = false; btn.textContent = 'Sign in →'; return; }
  try {
    const res = await fetch('api/auth/login', {
      method: 'POST', credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: $('#login-user').value.trim(), password: $('#login-pass').value }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      errBox.textContent = res.status === 429 ? 'Too many attempts — wait a minute and try again.'
        : res.status === 401 ? 'That email/username and password do not match a console account.'
        : json.error || 'Sign-in failed.';
      errBox.hidden = false; pass.select(); return;
    }
    $('#login-pass').value = '';
    session = json.session;
    handleRoleRedirection(session);
  } finally { btn.disabled = false; btn.textContent = 'Sign in →'; }
});

$('#logout-btn').addEventListener('click', async () => {
  await fetch('api/auth/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => {});
  session = null;
  exitConsole();
});

async function checkExistingSession() {
  try {
    const r = await fetch('api/auth/session', { credentials: 'same-origin' });
    if (r.ok) {
      const j = await r.json();
      session = j.session;
      handleRoleRedirection(session);
      return;
    }
  } catch {}
  showAuthScreen();
}

function showAuthScreen() {
  document.body.classList.add('auth-page');
  $('#auth-screen').hidden    = false;
  $('#console-shell').hidden  = true;
}

function exitConsole() {
  document.body.classList.add('auth-page');
  $('#auth-screen').hidden   = false;
  $('#console-shell').hidden = true;
}

/* ══════════════════════════════════════════════
   CONSOLE SHELL — enter, wire nav
══════════════════════════════════════════════ */
function enterConsole() {
  const role  = session?.role || 'user';
  if (role !== 'admin' && role !== 'verifier') { notApproved(session); return; }

  document.body.classList.remove('auth-page');
  $('#auth-screen').hidden    = true;
  $('#console-shell').hidden  = false;

  const uname = session?.username || '?';

  // Session pill
  $('#session-label').textContent = `${uname} · ${role}`;
  $('#role-dot').className = 'role-dot ' + (role === 'admin' ? 'admin' : '');

  // Show correct nav tabs
  $$('.admin-tab').forEach(b    => { b.style.display = role === 'admin'    ? '' : 'none'; });
  $$('.verifier-tab').forEach(b => { b.style.display = role === 'verifier' ? '' : 'none'; });

  // Activate appropriate initial tab for the role
  const targetPanel = role === 'verifier' ? 'verify' : 'overview';
  activatePanel(targetPanel);

  wireVerifierKey();
  loadAll();
  wireRealtime();
  loadNeonStatus();
}

/* ── Panel navigation ── */
$$('.cnav button[data-p]').forEach((b) => b.addEventListener('click', () => activatePanel(b.dataset.p)));

function activatePanel(id) {
  $$('.cnav button').forEach((b) => b.classList.toggle('on', b.dataset.p === id));
  $$('.panel').forEach((p) => p.classList.toggle('active', p.id === 'p-' + id));
  if (id === 'log') renderLog();
  if (id === 'landguard') loadLandguard();
  if ((id === 'queue' || id === 'verify') && map) setTimeout(() => map.invalidateSize(), 50);
}

/* ══════════════════════════════════════════════
   VERIFIER KEY (browser-local ECDSA key)
══════════════════════════════════════════════ */
const VKEY = 'plotline.verifier';
let V = null;

async function wireVerifierKey() {
  try { V = JSON.parse(localStorage.getItem(VKEY)); } catch { V = null; }
  if (!V) {
    const keys = await C.generateKeys();
    V = { keys, fp: await C.fingerprint(keys.pub) };
    try { localStorage.setItem(VKEY, JSON.stringify(V)); } catch {}
  }
  const box = $('#vinfo');
  if (box) box.innerHTML = `Verifier key <code>${esc(V.fp)}</code>. Decisions are signed with this key — the signature stays in the registry.`;
}

/* ══════════════════════════════════════════════
   NEON REALTIME
══════════════════════════════════════════════ */
let rtClient = null, rtSubscription = null, stopRenewing = null;
const RENEW_EARLY_MS = 10_000;

async function wireRealtime() {
  const statusBox = $('#rt-status');
  const feed = $('#rt-feed');
  if (!statusBox || !feed) return;
  const fetchSealed = () => fetch('api/realtime/events', { credentials: 'same-origin' })
    .then(async (r) => { if (!r.ok) throw new Error((await r.json().catch(()=>({}))).error || `HTTP ${r.status}`); return r.json(); });
  const render = (snap) => {
    const rows = snap.data ?? [];
    statusBox.textContent = `${snap.status} · ${rows.length} event(s)`;
    feed.innerHTML = rows.map((e) =>
      `<div class="rt-entry"><span class="rt-time">${esc(new Date(e.created_at).toLocaleTimeString([], {timeStyle:'short'}))}</span><span class="rt-kind">${esc(e.kind)}</span> ${esc(e.detail?.farmer||e.detail?.order||e.detail?.verifier||'')} </div>`
    ).join('');
  };
  try {
    const { url, sealed } = await fetchSealed();
    rtClient ??= createRealtimeClient({ url });
    rtSubscription?.unsubscribe();
    stopRenewing?.();
    rtSubscription = rtClient.subscribe(sealed);
    rtSubscription.onChange(render);
    let timer;
    const schedule = (delay) => { clearTimeout(timer); timer = setTimeout(renew, delay); };
    async function renew() {
      try { const next = (await fetchSealed()).sealed; schedule(Math.max(0, next.expiresAt - Date.now() - RENEW_EARLY_MS)); rtSubscription.renew(next).catch(()=>{}); }
      catch { schedule(1000); }
    }
    schedule(Math.max(0, sealed.expiresAt - Date.now() - RENEW_EARLY_MS));
    stopRenewing = () => clearTimeout(timer);
  } catch (e) { if (statusBox) statusBox.textContent = e.message; }
}

async function loadNeonStatus() {
  const box = $('#neon-status');
  if (!box) return;
  try {
    const j = await fetch('api/neon/status').then(r => r.json());
    const chip = (v) => v==='up'?'🟢 up':v==='fallback'?'🟡 fallback':v==='not-configured'?'⚪ not configured':`🔴 ${v}`;
    box.innerHTML = [['Postgres',chip(j.postgres)],['Neon Auth',chip(j.auth)],['Realtime',chip(j.realtime)],['Functions',chip(j.function)]]
      .map(([k,v])=>`<div class="recon-row"><span>${esc(k)}</span><span>${esc(v)}</span></div>`).join('');
    const nchip = $('#neon-chip');
    if (nchip) nchip.textContent = `Neon: ${j.postgres==='up'?'connected':'local fallback'}`;
  } catch { if (box) box.textContent = 'Could not reach the server.'; }
}

/* ══════════════════════════════════════════════
   LOAD ALL — entry point called on login + reload
══════════════════════════════════════════════ */
async function loadAll() {
  const role = session?.role;
  if (!role) return;

  loadQueue();
  loadProjects();
  loadMarket();
  loadMoney();
  loadFarmers();
  loadOverviewStats();

  if (role === 'admin') {
    loadVerifiersList();
    loadApplications();
  }
}

/* ══════════════════════════════════════════════
   OVERVIEW STATS
══════════════════════════════════════════════ */
async function loadOverviewStats() {
  const r = await api('submissions');
  if (!r.ok) return;
  const all = r.json.submissions || [];
  const set = (id, v) => { const el = $('#' + id); if (el) el.textContent = v; };
  set('stat-submissions', all.length);
  set('stat-pending', all.filter(s => s.status === 'pending').length);
  // Credits from reconcile
  const rc = await api('reconcile');
  if (rc.ok) set('stat-credits', rc.json.issued ?? '—');
  // Unique farmer keys
  const fk = new Set(all.map(s => s.farmerKey));
  set('stat-farmers', fk.size);

  // Render recent submissions in overview panel
  const box = $('#overview-queue');
  if (box) box.innerHTML = all.slice(0, 5).map(s => itemHtml(s)).join('') || '<div class="muted small">No submissions yet.</div>';

  // Application badge
  const ar = await authApi('apply');
  if (ar.ok) {
    const pending = (ar.json.applications || []).filter(a => a.status === 'pending');
    const badge = $('#apply-badge');
    if (badge) { badge.textContent = pending.length + ' pending'; badge.hidden = pending.length === 0; }
    const obox = $('#overview-applies');
    if (obox) obox.innerHTML = pending.slice(0, 3).map(appItemHtml).join('') || '<div class="muted small">No pending applications.</div>';
  }
}

/* ══════════════════════════════════════════════
   SUBMISSIONS QUEUE (admin view + map)
══════════════════════════════════════════════ */
let map = null, mapLayer = null, subs = [], selected = null;
const fires = new Map();

function initMap(mapId) {
  const el = $('#' + mapId);
  if (!el || typeof L === 'undefined') return;
  if (mapId === 'cmap' && map) { map.invalidateSize(); return; }
  const m = L.map(mapId).setView([9.9, 8.9], 12);
  L.tileLayer(C.TILE_URL, {
    maxZoom: 19,
    attribution: C.TILE_ATTRIBUTION,
    crossOrigin: true, // see makeMap in app.js: CORS responses are status-readable
    keepBuffer: 4,
    updateWhenIdle: false,
  }).addTo(m);
  const l = L.layerGroup().addTo(m);
  if (mapId === 'cmap') { map = m; mapLayer = l; }
  return { map: m, layer: l };
}

async function loadQueue() {
  const r = await api('submissions');
  if (!r.ok) return;
  subs = r.json.submissions || [];
  renderQueue();
  if (!map) initMap('cmap');
  drawMap();
}

const STATUS_COLOUR = { pending: '#b4761e', approved: '#476633', rejected: '#a33a32', flagged: '#a33a32' };

function itemHtml(s) {
  const flags = (s.flags?.length || 0) + (s.hard?.length || 0);
  return `<button class="item ${selected === s.subId ? 'sel' : ''}" data-id="${esc(s.subId)}">
    <div class="lead"><strong>${esc(s.farmName || 'Plot')} · ${s.units} tCO₂e</strong>
    <span class="sub">${esc(s.farmerKey?.slice(0,12))}… · ${esc(ago(s.receivedAt))}${flags ? ' · <span class="text-amber">'+flags+' flag(s)</span>' : ''}</span></div>
    <span class="badge ${s.status==='approved'?'good':s.status==='pending'?'ok':'bad'}">${esc(s.status)}</span>
  </button>`;
}

function renderQueue() {
  const box = $('#queue');
  const filter = $('#queue-filter')?.value || '';
  if (!box) return;
  const filtered = filter ? subs.filter(s => s.status === filter) : subs;
  box.innerHTML = filtered.length ? filtered.map(itemHtml).join('') : '<div class="muted small">No submissions.</div>';
  box.querySelectorAll('[data-id]').forEach(b => b.addEventListener('click', () => select(b.dataset.id)));
}

$('#queue-filter')?.addEventListener('change', renderQueue);

function select(id) {
  selected = id;
  renderQueue();
  drawMap();
  renderDetail();
  loadFireCheck();
}

function drawMap() {
  if (!map || !mapLayer) return;
  mapLayer.clearLayers();
  const pts = [];
  for (const s of subs) {
    if (!s.polygon?.length) continue;
    const ll = s.polygon.map(p => [p.lat, p.lon]);
    pts.push(...ll);
    L.polygon(ll, { color: STATUS_COLOUR[s.status] || '#888', weight: selected===s.subId?4:2, fillOpacity: selected===s.subId?.35:.12 })
      .bindTooltip(`${esc(s.farmName||'Plot')} (${s.status})`).addTo(mapLayer)
      .on('click', () => select(s.subId));
  }
  if (pts.length) map.fitBounds(pts, { padding: [24, 24], maxZoom: 16 });
}

function renderDetail() {
  const box = $('#detail');
  if (!box) return;
  const s = subs.find(x => x.subId === selected);
  if (!s) { box.innerHTML = '<div class="placeholder"><span style="font-size:32px">🗂</span><p>Select a submission.</p></div>'; return; }
  const flags = [...(s.flags||[]), ...(s.hard||[])];
  box.innerHTML = `
    <div class="stack">
      <div class="row between">
        <h2 style="font-size:18px">${esc(s.farmName||'Plot')} <span class="badge ${s.status==='approved'?'good':s.status==='pending'?'ok':'bad'}" style="vertical-align:middle">${esc(s.status)}</span></h2>
        <span class="muted small">${esc(when(s.receivedAt))}</span>
      </div>
      <dl class="kv">
        <dt>Submission ID</dt><dd class="mono">${esc(s.subId)}</dd>
        <dt>Farmer key</dt><dd class="mono">${esc(s.farmerKey)}</dd>
        <dt>Trees planted</dt><dd>${s.trees ?? '—'}</dd>
        <dt>Alive (sample)</dt><dd>${s.alive ?? '—'} / ${s.sample ?? '—'}</dd>
        <dt>Area</dt><dd>${s.areaHa ? s.areaHa.toFixed(3) + ' ha' : '—'}</dd>
        <dt>Credits</dt><dd>${s.units} tCO₂e</dd>
        <dt>Methodology</dt><dd>${esc(s.methodology||'—')}</dd>
        <dt>Project</dt><dd>${esc(s.projectId||'—')}</dd>
      </dl>
      ${flags.length ? `<div class="alert-box amber"><div><b>${flags.length} check flag(s)</b><br>${flags.map(f=>`<div class="text-sm" style="margin-top:4px">· ${esc(f?.text ?? f)}</div>`).join('')}</div></div>` : ''}
      <div id="fire-box" class="muted small">Fire check loading…</div>
      ${s.status==='pending' ? decisionForm(s) : s.decision ? decisionRecord(s.decision) : ''}
    </div>`;
  bindDecision(s);
}

function decisionForm(s) {
  return `<div style="border-top:1px solid var(--border-2);padding-top:var(--s3)">
    <h3 style="margin-bottom:var(--s3)">Sign a decision</h3>
    <label style="margin-bottom:var(--s3)">Reason <span class="hint">Required when approving a flagged submission.</span>
      <textarea id="dec-reason" rows="2" maxlength="400" placeholder="Brief reason or notes…"></textarea>
    </label>
    <div class="row">
      <button id="dec-approve" class="secondary">✓ Approve</button>
      <button id="dec-reject"  class="danger">✗ Reject</button>
    </div>
    <div id="dec-msg" class="muted small"></div>
  </div>`;
}

function decisionRecord(d) {
  return `<div class="alert-box ${d.decision==='approve'?'green':'red'}">
    <b>${d.decision==='approve'?'Approved':'Rejected'}</b> by ${esc(d.by)} · ${esc(when(d.ts))}
    ${d.note ? `<div class="text-sm" style="margin-top:4px">"${esc(d.note)}"</div>` : ''}
  </div>`;
}

function bindDecision(s) {
  $('#dec-approve')?.addEventListener('click', () => decide(s, 'approve'));
  $('#dec-reject')?.addEventListener('click',  () => decide(s, 'reject'));
}

async function decide(s, action) {
  if (!V) { toast('No verifier key — cannot sign.'); return; }
  const reason = $('#dec-reason')?.value?.trim() || '';
  const msg = $('#dec-msg');
  if (msg) msg.textContent = 'Signing…';
  const verifierId = session?.role === 'verifier' ? session.username : null;
  if (!verifierId) { if (msg) msg.textContent = 'Sign in with a verifier account to sign decisions.'; return; }
  // An approved verifier whose slot is still pending binds this browser's key first.
  const bind = await authApi('verifier-key', { method: 'POST', body: { pub: V.keys.pub } });
  if (!bind.ok) { if (msg) msg.textContent = ''; fail(bind); return; }
  // Sign exactly the body registry.decide() rebuilds: field names, the note cap,
  // and the fire evidence as the server normalised it (it is signed in).
  const body = { subId: s.subId, decision: action, note: reason.slice(0, 500), verifierId, ts: new Date().toISOString() };
  const fireEntry = fires.get(s.subId);
  if (fireEntry?.fromServer && fireEntry.evidence) body.fire = fireEntry.evidence;
  const { sig } = await C.signBody(body, V.keys.priv);
  const r = await api('decide', { method: 'POST', body: { ...body, sig } });
  if (r.ok) { toast(`Submission ${action}d.`); loadAll(); selected = null; }
  else { if (msg) msg.textContent = ''; fail(r); }
}

/* ══════════════════════════════════════════════
   SEASON PRACTICE LOGS  (verifier vets what a farmer ticked)
══════════════════════════════════════════════ */
async function loadPractices() {
  const r = await api('practices');
  const box = $('#practice-list');
  if (!box) return;
  if (!r.ok) { box.innerHTML = '<div class="muted small">Could not load practice logs.</div>'; return; }
  const all = r.json.practices || [];
  const pending = all.filter((p) => p.status === 'pending');
  const decided = all.filter((p) => p.status !== 'pending').slice(0, 20);
  const row = (p) => {
    const badge = p.status === 'pending' ? '<span class="badge ok">pending</span>'
      : p.status === 'approved' ? '<span class="badge good">approved</span>'
      : '<span class="badge bad">rejected</span>';
    const actions = p.status === 'pending'
      ? `<div class="row" style="margin-top:var(--s2);gap:var(--s2)">
           <button class="sm secondary prac-approve" data-id="${esc(p.practiceId)}">Approve</button>
           <button class="sm danger prac-reject" data-id="${esc(p.practiceId)}">Reject</button>
         </div>` : '';
    return `<div class="item" style="display:block;cursor:default">
      <div class="row" style="justify-content:space-between;align-items:center"><strong>${esc(C.practiceSummary(p.practices))}</strong>${badge}</div>
      <div class="muted small">${esc(p.farmerKey?.slice(0, 12))}… · season ${esc(String(p.season))} · ${esc(when(p.submittedAt))}${p.note ? ' · ' + esc(p.note) : ''}</div>
      ${actions}</div>`;
  };
  box.innerHTML = (pending.length || decided.length)
    ? pending.map(row).join('') + decided.map(row).join('')
    : '<div class="muted small">No practice logs yet.</div>';
  box.querySelectorAll('.prac-approve').forEach((b) => b.addEventListener('click', () => decidePractice(b.dataset.id, 'approve')));
  box.querySelectorAll('.prac-reject').forEach((b) => b.addEventListener('click', () => decidePractice(b.dataset.id, 'reject')));
}
$('#practice-refresh')?.addEventListener('click', () => loadPractices());

async function decidePractice(practiceId, action) {
  if (!V) { toast('No verifier key — cannot sign.'); return; }
  const verifierId = session?.role === 'verifier' ? session.username : null;
  if (!verifierId) { toast('Sign in with a verifier account to sign decisions.'); return; }
  const bind = await authApi('verifier-key', { method: 'POST', body: { pub: V.keys.pub } });
  if (!bind.ok) { fail(bind); return; }
  const body = { practiceId, decision: action, note: '', verifierId, ts: new Date().toISOString() };
  const { sig } = await C.signBody(body, V.keys.priv);
  const r = await api('practice/decide', { method: 'POST', body: { ...body, sig } });
  if (r.ok) { toast(`Practice log ${action}d.`); loadPractices(); }
  else fail(r);
}

/* ── Fire check ── */
function centroid(poly) {
  const n = poly.length||1; return { lat: poly.reduce((a,p)=>a+p.lat,0)/n, lon: poly.reduce((a,p)=>a+p.lon,0)/n };
}
async function loadFireCheck(force=false) {
  const s = subs.find(x => x.subId === selected);
  if (!s) return;
  if (!force && fires.get(s.subId)?.evidence) { paintFire(s); return; }
  fires.set(s.subId, { loading: true });
  paintFire(s);
  const c = centroid(s.polygon||[]);
  const r = await api(`fires?lat=${c.lat.toFixed(6)}&lon=${c.lon.toFixed(6)}&radiusKm=5&days=30`);
  fires.set(s.subId, { loading: false, fromServer: r.ok, evidence: r.ok ? r.json : { status:'unavailable', error:`http_${r.status}` } });
  paintFire(s);
}
function paintFire(s) {
  const box = $('#fire-box');
  if (!box) return;
  const entry = fires.get(s.subId);
  if (!entry || entry.loading) { box.innerHTML = '<span class="muted small">Checking fires near plot…</span>'; return; }
  const e = entry.evidence;
  if (!e||e.status!=='ok') { box.innerHTML = `<span class="muted small">Fire check unavailable${e?.error?' ('+esc(e.error)+')':''}.</span>`; return; }
  if (!e.count) box.innerHTML = `<div class="alert-box green" style="padding:var(--s2) var(--s3)">✓ No VIIRS fire detections within ${e.radiusKm} km in ${e.days} days.</div>`;
  else box.innerHTML = `<div class="alert-box ${e.nearestKm<=1?'red':'amber'}" style="padding:var(--s2) var(--s3)">⚠ ${e.count} detection(s) within ${e.radiusKm} km — nearest ${e.nearestKm} km. Inspect before approving.</div>`;
}

/* ══════════════════════════════════════════════
   PROJECTS
══════════════════════════════════════════════ */
async function loadProjects() {
  const r = await api('projects');
  const box = $('#prj-list');
  if (!box || !r.ok) return;
  const list = r.json.projects || [];
  box.innerHTML = list.length ? list.map(p=>`<div class="item" style="cursor:default">
    <div class="lead"><strong>${esc(p.name)}</strong><span class="sub">${esc(p.id)} · ${esc(p.methodology||'—')} · ${esc(p.proponent||'')}</span></div>
    <span class="badge good">active</span></div>`).join('') : '<div class="muted small">No projects registered.</div>';
}

$('#prj-new-btn')?.addEventListener('click', () => { $('#prj-form-card').hidden = false; });
$('#prj-cancel')?.addEventListener('click',  () => { $('#prj-form-card').hidden = true; });
$('#prj-submit')?.addEventListener('click', async () => {
  const body = {
    name: $('#prj-name').value.trim(), proponent: $('#prj-proponent').value.trim(),
    boundaryHash: $('#prj-boundary').value.trim()||null, ecoregion: $('#prj-ecoregion').value.trim()||null,
    methodologyId: $('#prj-methodology').value.trim()||'CURRENT',
    creditingStart: $('#prj-start').value, creditingEnd: $('#prj-end').value,
    additionality: $('#prj-additionality').value.trim(), landUsePrior: $('#prj-tenure').value,
    fpicRef: $('#prj-fpic').value.trim()||null, validationRef: $('#prj-validation').value.trim(),
  };
  const r = await api('projects', { method: 'POST', body });
  const msg = $('#prj-msg');
  if (r.ok) { toast('Project registered: ' + r.json.project.id); msg.textContent = ''; $('#prj-form-card').hidden = true; loadProjects(); }
  else { msg.textContent = r.json.error || 'Failed.'; }
});

/* ══════════════════════════════════════════════
   VERIFIERS MANAGEMENT (admin)
══════════════════════════════════════════════ */
async function loadVerifiersList() {
  const r = await authApi('verifiers');
  const box = $('#ver-list');
  if (!box || !r.ok) return;
  const list = r.json.verifiers || [];
  box.innerHTML = list.length ? list.map(v => `<div class="item" style="cursor:default">
    <div class="lead"><strong>${esc(v.username)}</strong><span class="sub">Created ${esc(when(v.createdAt))}</span></div>
    <div class="row tight" style="gap:var(--s2)">
      ${v.disabledAt ? '<span class="badge bad">disabled</span>' : '<span class="badge good">active</span>'}
      <button class="sm danger ver-del-btn" data-id="${esc(v.username)}">Remove</button>
    </div>
  </div>`).join('') : '<div class="muted small">No verifier accounts yet.</div>';
  box.querySelectorAll('.ver-del-btn').forEach(b => b.addEventListener('click', async () => {
    if (!confirm(`Remove verifier account "${b.dataset.id}"?`)) return;
    const r2 = await authApi(`verifiers/${b.dataset.id}`, { method: 'DELETE' });
    r2.ok ? (toast('Removed.'), loadVerifiersList()) : fail(r2);
  }));
}

$('#ver-create')?.addEventListener('click', async () => {
  const username = $('#ver-username').value.trim();
  const password = $('#ver-password').value;
  const msg = $('#ver-msg');
  if (!username || password.length < 8) { msg.textContent = 'Username required and password must be 8+ chars.'; return; }
  const r = await authApi('verifiers', { method: 'POST', body: { username, password } });
  if (r.ok) { toast(`Account created for ${username}`); msg.textContent = ''; $('#ver-username').value=''; $('#ver-password').value=''; loadVerifiersList(); }
  else { msg.textContent = r.json.error || 'Failed.'; }
});

$('#ver-list-refresh')?.addEventListener('click', loadVerifiersList);

/* ══════════════════════════════════════════════
   VERIFIER APPLICATIONS (admin)
══════════════════════════════════════════════ */
function appItemHtml(a) {
  return `<div class="apply-card ${a.status==='pending'?'new':''}" data-appid="${esc(a.id)}">
    <div class="row between">
      <span class="ac-name">${esc(a.name)}</span>
      <span class="badge ${a.status==='pending'?'ok':a.status==='approved'?'good':'bad'}">${esc(a.status)}</span>
    </div>
    <div class="ac-email">${esc(a.email)}${a.org?' · '+esc(a.org):''}</div>
    <div class="ac-reason">${esc(a.reason)}</div>
    <div class="muted small">${esc(ago(a.submittedAt))}</div>
    ${a.status==='pending' ? `<div class="row" style="margin-top:var(--s2)">
      <button class="sm secondary app-approve-btn" data-id="${esc(a.id)}">Approve &amp; generate activation code</button>
      <button class="sm danger app-reject-btn" data-id="${esc(a.id)}">Reject</button>
    </div>` : ''}
  </div>`;
}

async function loadApplications() {
  const r = await authApi('apply');
  if (!r.ok) return;
  const apps = r.json.applications || [];
  const pending = apps.filter(a => a.status === 'pending');

  const countEl = $('#apps-count');
  if (countEl) { countEl.textContent = pending.length; countEl.hidden = pending.length === 0; }

  const box = $('#applications-list');
  const emptyEl = $('#applications-empty');
  if (!box) return;
  box.innerHTML = apps.map(appItemHtml).join('');
  if (emptyEl) emptyEl.hidden = apps.length > 0;

  box.querySelectorAll('.app-approve-btn').forEach(b => b.addEventListener('click', async () => {
    const r2 = await authApi(`apply/${b.dataset.id}/approve`, { method: 'POST' });
    if (r2.ok) {
      const { username, activationCode, password } = r2.json;
      toast(`Approved! Activation code: ${activationCode || username}`);
      // Show activation code clearly
      const d = $('#apply-dialog');
      $('#apply-dialog-body').innerHTML = `<div class="alert-box green"><b>Application approved!</b></div>
        <p class="muted small" style="margin-top:var(--s3)">Provide this activation code off-band to the applicant. They will enter it in the app to activate their Verifier status.</p>
        <dl class="kv" style="margin-top:var(--s3)">
          <dt>Username</dt><dd class="mono">${esc(username)}</dd>
          ${activationCode ? `<dt>Activation Code</dt><dd class="token-box">${esc(activationCode)}</dd>` : ''}
          ${password ? `<dt>Temporary Password</dt><dd class="mono">${esc(password)}</dd>` : ''}
        </dl>`;
      $('#apply-approve').hidden = true;
      $('#apply-reject').hidden  = true;
      d.showModal();
      loadApplications(); loadVerifiersList();
    } else fail(r2);
  }));

  box.querySelectorAll('.app-reject-btn').forEach(b => b.addEventListener('click', async () => {
    const r2 = await authApi(`apply/${b.dataset.id}/reject`, { method: 'POST' });
    r2.ok ? (toast('Application rejected.'), loadApplications()) : fail(r2);
  }));
}

$('#apply-close')?.addEventListener('click',   () => $('#apply-dialog')?.close());
$('#apply-approve')?.addEventListener('click', () => {});
$('#apply-reject')?.addEventListener('click',  () => $('#apply-dialog')?.close());

/* ══════════════════════════════════════════════
   MARKET
══════════════════════════════════════════════ */
// The market, its orders and its disputes all come from the one public
// `market` + `disputes` reads, so a dispute action and the orders it touches
// always refresh together.
let marketOrders = []; // last-loaded orders, so the dispute dialog can show context

async function loadMarket() {
  const [mr, dr] = await Promise.all([api('market'), api('disputes')]);
  const m = mr.ok ? mr.json : {};
  const disputes = dr.ok ? (dr.json.disputes || []) : [];

  const box = $('#mk-sum');
  if (box) box.textContent = `${m.available ?? 0} credits available · ₦${(((m.available||0)*(m.priceKobo||0))/100).toLocaleString('en-NG')} notional value`;

  const lots = $('#lots');
  if (lots) lots.innerHTML = (m.lots||[]).length
    ? m.lots.map(l=>`<div class="item" style="cursor:default">
        <div class="lead"><strong>${esc(l.id)}</strong><span class="sub">${l.units} issued · ${l.remaining} available · buffer ${l.bufferUnits}</span></div>
        <span class="badge good">${esc(l.projectId||'—')}</span></div>`).join('')
    : '<div class="muted small">No lots yet.</div>';

  marketOrders = m.orders || [];
  // An open dispute isn't reflected on the order record (only resolutions are),
  // so the per-order status is read from the disputes list, newest first.
  const latestByOrder = new Map();
  for (const d of disputes) {
    const prev = latestByOrder.get(d.orderId);
    if (!prev || (d.openedAt || '') > (prev.openedAt || '')) latestByOrder.set(d.orderId, d);
  }
  const orders = $('#orders');
  if (orders) {
    orders.innerHTML = marketOrders.length
      ? marketOrders.map(o=>{
          const d = latestByOrder.get(o.orderId);
          const open = d && d.status === 'open';
          const base = o.retired ? '<span class="badge good">retired</span>' : '<span class="badge ok">sold</span>';
          const dBadge = !d ? ''
            : open ? ' <span class="badge bad">disputed</span>'
            : d.status === 'covered' ? ' <span class="badge info">dispute covered</span>'
            : ' <span class="badge empty">dispute rejected</span>';
          const act = open ? '' : `<button class="sm quiet dispute-open-btn" data-order="${esc(o.orderId)}">Dispute</button>`;
          return `<div class="item" style="cursor:default">
            <div class="lead"><strong>${esc(o.buyer)}</strong><span class="sub">${esc(o.orderId)} · ${o.units} tCO₂e · ${esc(when(o.soldAt))}</span></div>
            <div class="row" style="gap:var(--s2);align-items:center">${base}${dBadge}${act}</div>
          </div>`;
        }).join('')
      : '<div class="muted small">No orders yet.</div>';
    orders.querySelectorAll('.dispute-open-btn').forEach(b =>
      b.addEventListener('click', () => openDisputeDialog(b.dataset.order)));
  }

  renderDisputes(disputes);
}

/* ══════════════════════════════════════════════
   BUYER DISPUTES  (operator: open · cover from buffer · reject)
══════════════════════════════════════════════ */
function renderDisputes(disputes) {
  const box = $('#disputes');
  if (!box) return;
  const list = disputes.slice().sort((a, b) => (b.openedAt || '').localeCompare(a.openedAt || ''));
  box.innerHTML = list.length ? list.map(d=>{
    const badge = d.status === 'open' ? '<span class="badge bad">open</span>'
      : d.status === 'covered' ? '<span class="badge info">covered</span>'
      : '<span class="badge empty">rejected</span>';
    const cover = (d.cover||[]).length
      ? `<div class="muted small">Covered from buffer: ${d.cover.map(c=>`${esc(c.serialFrom)}–${esc(c.serialTo)}`).join(', ')}</div>` : '';
    const note = d.note ? `<div class="muted small">Note: ${esc(d.note)}</div>` : '';
    const actions = d.status === 'open'
      ? `<div class="row" style="margin-top:var(--s2);gap:var(--s2)">
           <button class="sm secondary dispute-cover-btn" data-id="${esc(d.disputeId)}">Cover from buffer</button>
           <button class="sm danger dispute-reject-btn" data-id="${esc(d.disputeId)}">Reject</button>
         </div>` : '';
    return `<div class="item" style="cursor:default;display:block">
      <div class="row" style="justify-content:space-between;align-items:center">
        <strong>${esc(d.disputeId)}</strong>${badge}
      </div>
      <div class="muted small">${esc(d.orderId)} · ${d.units} tCO₂e · ${esc(when(d.openedAt))}</div>
      <div class="small" style="margin-top:var(--s1)">${esc(d.reason)}</div>
      ${cover}${note}${actions}
    </div>`;
  }).join('') : '<div class="muted small">No disputes.</div>';

  box.querySelectorAll('.dispute-cover-btn').forEach(b =>
    b.addEventListener('click', () => openResolveDialog(b.dataset.id, 'covered')));
  box.querySelectorAll('.dispute-reject-btn').forEach(b =>
    b.addEventListener('click', () => openResolveDialog(b.dataset.id, 'rejected')));
}

// The one dialog serves three jobs; `disputeMode` says which, and the Go button
// routes to the matching endpoint.
let disputeMode = null;   // 'open' | 'covered' | 'rejected'
let disputeTarget = null; // orderId (open) or disputeId (resolve)

function showDisputeErr(msg) {
  const el = $('#dispute-err');
  if (!el) return;
  el.textContent = msg; el.hidden = !msg;
}

function openDisputeDialog(orderId) {
  const o = marketOrders.find(x => x.orderId === orderId);
  if (!o) return;
  disputeMode = 'open'; disputeTarget = orderId;
  $('#dispute-title').textContent = 'Open a buyer dispute';
  $('#dispute-context').textContent = `${o.orderId} · ${o.buyer} · ${o.units} tCO₂e`;
  $('#dispute-units-l').hidden = false;
  $('#dispute-evidence-l').hidden = false;
  $('#dispute-text-label').textContent = 'Reason the buyer is raising this (5–300 characters)';
  const units = $('#dispute-units'); units.max = o.units; units.value = o.units;
  $('#dispute-text').value = ''; $('#dispute-evidence').value = '';
  const go = $('#dispute-go'); go.textContent = 'Open dispute'; go.className = 'primary';
  showDisputeErr('');
  $('#dispute-dialog').showModal();
}

function openResolveDialog(disputeId, resolution) {
  disputeMode = resolution; disputeTarget = disputeId;
  const covered = resolution === 'covered';
  $('#dispute-title').textContent = covered ? 'Cover dispute from buffer' : 'Reject dispute';
  $('#dispute-context').textContent = covered
    ? `${disputeId} — retire buffer serials so the buyer's claim stays whole.`
    : `${disputeId} — deny the claim. Nothing moves on the ledger.`;
  $('#dispute-units-l').hidden = true;
  $('#dispute-evidence-l').hidden = true;
  $('#dispute-text-label').textContent = covered ? 'Note (optional)' : 'Reason for rejecting (5–300 characters, required)';
  $('#dispute-text').value = '';
  const go = $('#dispute-go'); go.textContent = covered ? 'Cover from buffer' : 'Reject dispute';
  go.className = covered ? 'primary' : 'danger';
  showDisputeErr('');
  $('#dispute-dialog').showModal();
}

$('#dispute-cancel')?.addEventListener('click', () => $('#dispute-dialog')?.close());
$('#disputes-refresh')?.addEventListener('click', () => loadMarket());

$('#dispute-go')?.addEventListener('click', async () => {
  const text = $('#dispute-text').value.trim();
  let r;
  if (disputeMode === 'open') {
    if (text.length < 5) { showDisputeErr('Give a reason of at least 5 characters.'); return; }
    const units = +$('#dispute-units').value;
    const evidence = $('#dispute-evidence').value.trim();
    r = await api('dispute', { method: 'POST', body: { orderId: disputeTarget, units, reason: text, evidence: evidence || undefined } });
  } else {
    if (disputeMode === 'rejected' && text.length < 5) { showDisputeErr('Rejecting needs a note of at least 5 characters.'); return; }
    r = await api('dispute/resolve', { method: 'POST', body: { disputeId: disputeTarget, resolution: disputeMode, note: text || undefined } });
  }
  if (r.ok) {
    $('#dispute-dialog').close();
    toast(disputeMode === 'open' ? 'Dispute opened.' : disputeMode === 'covered' ? 'Dispute covered from buffer.' : 'Dispute rejected.');
    loadMarket();
  } else {
    showDisputeErr(r.json?.error || r.json?.message || `Request failed (${r.status})`);
  }
});

$('#buy')?.addEventListener('click', async () => {
  const r = await api('buy', { method:'POST', body:{ buyer:$('#buyer').value.trim(), units:+$('#units').value } });
  const msg = $('#mk-msg');
  if (r.ok) { toast('Order placed.'); if (msg) msg.textContent = `Order ${r.json.order?.id} — ${r.json.order?.units} credits.`; loadMarket(); }
  else fail(r);
});
$('#check-serial')?.addEventListener('click', async () => {
  const v = $('#serial').value.trim();
  const r = await api(`serial/${encodeURIComponent(v)}`);
  const out = $('#serial-out');
  if (!out) return;
  if (r.ok) out.innerHTML = `<div class="result"><b>${esc(v)}</b> — ${esc(r.json.state||'—')} · project ${esc(r.json.project||'—')} · vintage ${esc(String(r.json.vintage||'—'))}</div>`;
  else out.innerHTML = `<div class="alert-box red">${esc(r.json.error||'Not found')}</div>`;
});

/* ══════════════════════════════════════════════
   MONEY
══════════════════════════════════════════════ */
async function loadMoney() {
  const rr = await api('reconcile');
  const box = $('#recon');
  if (box && rr.ok) {
    const d = rr.json;
    box.innerHTML = [
      ['Issued', d.issued], ['Sold', d.sold], ['Available', d.available],
      ['Buffer', d.buffer], ['Reversed', d.reversed],
    ].map(([k,v])=>`<div class="recon-row"><span>${esc(k)}</span><b>${v??'—'}</b></div>`).join('');
  }
}
async function loadFarmers() {
  const r = await api('farmers');
  const box = $('#farmers');
  if (!box || !r.ok) return;
  const list = r.json.farmers || [];
  box.innerHTML = list.length ? list.map(f=>`<div class="item" style="cursor:default">
    <div class="lead"><strong>${esc(f.key?.slice(0,14))}…</strong><span class="sub">${f.credits||0} credits · ${naira(f.pendingKobo||0)} pending</span></div>
    <span class="badge good">${f.credits||0} tCO₂e</span></div>`).join('') : '<div class="muted small">No farmers yet.</div>';
}

/* ══════════════════════════════════════════════
   AUDIT LOG
══════════════════════════════════════════════ */
async function renderLog() {
  const box = $('#loglist');
  const check = $('#logcheck');
  if (!box) return;
  const r = await fetch('api/ledger').then(r=>r.json()).catch(()=>null);
  if (!r) { if (check) check.textContent='Could not load ledger.'; return; }
  // Verify chain integrity in-browser
  let prev = null; let broken = false;
  for (const e of r.entries||[]) {
    if (prev && e.prev !== prev) { broken = true; break; }
    prev = e.hash;
  }
  if (check) {
    const chainHtml = broken
      ? '<div class="alert-box red">⚠ Chain integrity check FAILED — an entry has been modified.</div>'
      : `<div class="alert-box green">✓ Chain intact · ${(r.entries||[]).length} entries · head ${esc(r.head?.hash?.slice(0,12)||'—')}</div>`;
    check.innerHTML = chainHtml + await anchorStatusHtml();
  }
  box.innerHTML = (r.entries||[]).slice().reverse().map(e=>`
    <div class="item" style="cursor:default">
      <div class="lead"><strong>#${e.seq} · ${esc(e.root?.slice(0,12))}…</strong><span class="sub">${e.count} records · ${esc(when(e.ts))}</span></div>
      <span class="mono text-sm">${esc(e.hash?.slice(0,10))}…</span>
    </div>`).join('');
}

// External-anchoring status: has the ledger head been published somewhere the
// operator cannot edit, and does the live chain still carry every anchored head?
async function anchorStatusHtml() {
  const v = await fetch('api/anchor/verify').then(r => r.json()).catch(() => null);
  if (!v) return '';
  const la = v.lastAnchored;
  if (!la) {
    return '<div class="alert-box" style="margin-top:var(--s2)">○ Not yet anchored externally — publish the head to make the history tamper-proof.</div>';
  }
  if (!v.anchorsIntact) {
    return '<div class="alert-box red" style="margin-top:var(--s2)">⚠ A previously anchored head is missing — history may have been rewound.</div>';
  }
  const live = v.lastLiveAnchored;
  const link = live && /^https:\/\//.test(live.explorer || '')
    ? ` · <a href="${esc(live.explorer)}" target="_blank" rel="noopener">view on-chain ↗</a>` : '';
  const tag = live ? 'live on Solana' : 'dry-run — not yet on-chain';
  return `<div class="alert-box green" style="margin-top:var(--s2)">⚓ Anchored: head #${la.seq} · ${esc(tag)} · ${esc(when(la.ts))}${link}</div>`;
}

/* ══════════════════════════════════════════════
   LAND GUARD  (operator: onboard · watch · confirm on the ground)
══════════════════════════════════════════════ */
const lg = (path, opts = {}) => api(path, { ...opts, base: 'api/landguard/' });
const SEV = { none: 'empty', low: 'ok', medium: 'ok', high: 'bad' };
let lgSelected = null; // currently open parcel id

async function loadLandguard() {
  const r = await lg('parcels');
  const box = $('#lg-parcels');
  if (!box) return;
  if (!r.ok) { box.innerHTML = '<div class="muted small">Could not load parcels.</div>'; return; }
  const parcels = r.json.parcels || [];
  box.innerHTML = parcels.length ? parcels.map(p => `
    <button class="item lg-parcel" data-id="${esc(p.id)}" style="text-align:left">
      <div class="lead"><strong>${esc(p.label || p.owner || p.id)}</strong><span class="sub">${esc(p.id)} · ${p.areaHa} ha · ${esc(p.source)}</span></div>
      <span class="badge ${p.openAlerts ? 'bad' : 'good'}">${p.openAlerts ? p.openAlerts + ' open' : 'clear'}</span>
    </button>`).join('') : '<div class="muted small">No parcels yet. Onboard one on the left.</div>';
  box.querySelectorAll('.lg-parcel').forEach(b => b.addEventListener('click', () => openParcel(b.dataset.id)));
  if (lgSelected && parcels.some(p => p.id === lgSelected)) openParcel(lgSelected);
}

$('#lg-refresh')?.addEventListener('click', () => loadLandguard());
$('#lg-detail-close')?.addEventListener('click', () => { lgSelected = null; $('#lg-detail-card').hidden = true; });

$('#lg-onboard')?.addEventListener('click', async () => {
  const owner = $('#lg-owner').value.trim();
  const msg = $('#lg-onboard-msg');
  if (!owner) { if (msg) msg.textContent = 'Enter the owner.'; return; }
  const body = { owner, label: $('#lg-label').value.trim() || null, contact: $('#lg-contact').value.trim() || null, source: $('#lg-source').value, coordinatesText: $('#lg-coords').value };
  const r = await lg('parcel', { method: 'POST', body });
  if (r.ok) {
    if (msg) msg.textContent = r.json.duplicate ? `Already onboarded: ${r.json.parcel.id}` : `Onboarded ${r.json.parcel.id} (${r.json.parcel.areaHa} ha).`;
    $('#lg-coords').value = ''; $('#lg-label').value = ''; $('#lg-contact').value = '';
    lgSelected = r.json.parcel.id;
    loadLandguard();
  } else {
    if (msg) msg.textContent = r.json?.message || r.json?.error || 'Could not onboard this parcel.';
  }
});

async function openParcel(id) {
  lgSelected = id;
  const r = await lg(`parcel/${encodeURIComponent(id)}`);
  const card = $('#lg-detail-card');
  const box = $('#lg-detail');
  if (!card || !box) return;
  card.hidden = false;
  if (!r.ok) { box.innerHTML = '<div class="alert-box red">Could not load this parcel.</div>'; return; }
  const { parcel, evidence, openAlerts } = r.json;
  $('#lg-detail-title').textContent = parcel.label || parcel.owner || parcel.id;

  const alertsHtml = (openAlerts || []).length ? openAlerts.map(a => `
    <div class="item" style="display:block">
      <div class="row" style="justify-content:space-between;align-items:center">
        <strong>${esc(a.data.severity)} severity</strong><span class="badge ${SEV[a.data.severity] || 'ok'}">open · ${esc(when(a.ts))}</span>
      </div>
      <div class="small" style="margin-top:var(--s1)">${(a.data.signals || []).map(s => esc(s.text)).join('<br>') || 'change detected'}</div>
      <div class="row" style="margin-top:var(--s2);gap:var(--s2);align-items:center">
        <select class="sm lg-verdict" data-alert="${esc(a.hash)}">
          <option value="confirmed">Confirmed</option>
          <option value="false_positive">False positive</option>
          <option value="inconclusive">Inconclusive</option>
        </select>
        <input class="sm lg-agent" data-alert="${esc(a.hash)}" placeholder="Agent" maxlength="40" style="flex:1">
        <a class="sm quiet" href="api/landguard/parcel/${esc(id)}/report?alert=${esc(a.hash)}" target="_blank" rel="noopener" style="text-decoration:none">Open report</a>
        <button class="sm secondary lg-resolve" data-alert="${esc(a.hash)}">Record ground check</button>
      </div>
    </div>`).join('') : '<div class="muted small">No open alerts.</div>';

  box.innerHTML = `
    <div class="muted small" style="display:grid;grid-template-columns:auto 1fr;gap:4px 12px;margin-bottom:var(--s3)">
      <span>ID:</span><code class="mono">${esc(parcel.id)}</code>
      <span>Owner:</span><span>${esc(parcel.owner || '—')}</span>
      <span>Area:</span><span>${parcel.areaHa} ha · ${esc(parcel.source)}</span>
    </div>
    <div class="section-head"><h2>Open alerts</h2></div>
    ${alertsHtml}
    <div class="section-head" style="margin-top:var(--s4)"><h2>Run a change check</h2></div>
    <p class="muted small">Paste a <code>watch.py</code> result (schema <code>plotline.landguard.watch/v1</code>) or a raw Sentinel-1/2 observation, as JSON.</p>
    <textarea id="lg-obs" rows="4" placeholder='{ "ndvi": { "dropPct": 0.4 }, "sar": { "backscatterChangeDb": 4 }, "newBuildings": 1, "cloudFraction": 0.3 }'></textarea>
    <div class="row" style="margin-top:var(--s2)"><button id="lg-watch" class="primary sm">Run check</button><span id="lg-watch-msg" class="muted small"></span></div>
    <div class="section-head" style="margin-top:var(--s4)"><h2>Evidence trail <span class="badge">${(evidence || []).length}</span></h2></div>
    <div class="list">${(evidence || []).slice().reverse().map(e => `
      <div class="item" style="cursor:default"><div class="lead"><strong>${esc(e.type)}</strong><span class="sub">${esc(when(e.ts))} · ${esc(e.hash.slice(0, 12))}…</span></div></div>`).join('')}</div>`;

  box.querySelectorAll('.lg-resolve').forEach(b => b.addEventListener('click', async () => {
    const alertHash = b.dataset.alert;
    const verdict = box.querySelector(`.lg-verdict[data-alert="${alertHash}"]`)?.value;
    const agent = box.querySelector(`.lg-agent[data-alert="${alertHash}"]`)?.value.trim() || null;
    const r2 = await lg(`parcel/${encodeURIComponent(id)}/ground-check`, { method: 'POST', body: { alertHash, verdict, agent } });
    if (r2.ok) { toast('Ground check recorded.'); openParcel(id); loadLandguard(); } else fail(r2);
  }));

  $('#lg-watch')?.addEventListener('click', async () => {
    const msg = $('#lg-watch-msg');
    let parsed;
    try { parsed = JSON.parse($('#lg-obs').value); }
    catch { if (msg) msg.textContent = 'That is not valid JSON.'; return; }
    // A watch.py report (schema plotline.landguard.watch/v1) goes as `report`; a raw
    // Sentinel-1/2 observation goes as `observation`.
    const isReport = parsed && (parsed.schema === 'plotline.landguard.watch/v1' || 'alert_level' in parsed);
    const body = isReport ? { report: parsed } : { observation: parsed };
    const r2 = await lg(`parcel/${encodeURIComponent(id)}/watch`, { method: 'POST', body });
    if (r2.ok) {
      const e = r2.json.evaluation;
      if (msg) msg.textContent = e.alert ? `Alert raised: ${e.severity} severity (${e.signals.length} signal${e.signals.length === 1 ? '' : 's'}).` : 'No change — nothing to flag.';
      openParcel(id); loadLandguard();
    } else { if (msg) msg.textContent = r2.json?.message || r2.json?.error || 'Check failed.'; }
  });
}

/* ══════════════════════════════════════════════
   CERTIFICATE DIALOG
══════════════════════════════════════════════ */
$('#cert-close')?.addEventListener('click', () => $('#cert')?.close());

/* ══════════════════════════════════════════════
   BOOT
══════════════════════════════════════════════ */
checkExistingSession();
