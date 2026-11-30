// Land Guard — printable alert report (the "PDF" the operator sends a landowner).
//
// A self-contained HTML page: the parcel's boundary (inline SVG), the fired change
// signals, the severity, before/after imagery slots, and the evidence hash so anyone
// can tie the report back to the tamper-evident log. No dependencies, no network;
// operators print it to PDF. Honest throughout: satellite evidence, not proof.

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const SEV_COLOR = { high: '#b4231f', medium: '#b4761e', low: '#8a6d1e', none: '#4d7c4d' };

// Project a WGS84 ring into an SVG polygon (lat inverted for screen y).
function boundarySvg(boundary, w = 360, h = 220, pad = 14) {
  if (!Array.isArray(boundary) || boundary.length < 3) return '';
  const lats = boundary.map((p) => p.lat);
  const lons = boundary.map((p) => p.lon);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLon = Math.min(...lons);
  const maxLon = Math.max(...lons);
  const scale = Math.min((w - 2 * pad) / ((maxLon - minLon) || 1e-9), (h - 2 * pad) / ((maxLat - minLat) || 1e-9));
  const offX = pad + ((w - 2 * pad) - (maxLon - minLon) * scale) / 2;
  const offY = pad + ((h - 2 * pad) - (maxLat - minLat) * scale) / 2;
  const pts = boundary.map((p) => {
    const x = offX + (p.lon - minLon) * scale;
    const y = h - offY - (p.lat - minLat) * scale;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');
  return `<svg viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="Parcel boundary">
    <rect width="${w}" height="${h}" fill="#f4f1ea"/>
    <polygon points="${pts}" fill="rgba(180,118,30,0.12)" stroke="#8a5a14" stroke-width="2"/>
  </svg>`;
}

function imageSlot(label, url) {
  const inner = url
    ? `<img src="${esc(url)}" alt="${esc(label)}" style="width:100%;height:160px;object-fit:cover;border-radius:6px">`
    : `<div style="height:160px;display:flex;align-items:center;justify-content:center;background:#efece4;border-radius:6px;color:#8a8577;font-size:13px">imagery attached separately</div>`;
  return `<div style="flex:1"><div style="font-size:12px;color:#8a8577;margin-bottom:4px">${esc(label)}</div>${inner}</div>`;
}

// `images`: optional { baseline, current } URLs. `alertEntry`: the evidence 'alert'
// entry (for its hash/ts). `evaluation`: the changewatch result.
export function alertReportHtml({ parcel, alertEntry = null, evaluation, images = {}, generatedAt = new Date() }) {
  const sev = evaluation?.severity ?? 'none';
  const color = SEV_COLOR[sev] || SEV_COLOR.none;
  const name = parcel.label || parcel.owner || parcel.id;
  const when = (generatedAt instanceof Date ? generatedAt : new Date(generatedAt)).toISOString();
  const signals = (evaluation?.signals || []).map((s) => `<li>${esc(s.text)}</li>`).join('') || '<li>Change detected.</li>';
  const evHash = alertEntry?.hash ? esc(alertEntry.hash) : '—';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Land Guard alert — ${esc(parcel.id)}</title>
<style>
  :root { color-scheme: light; }
  body { font: 14px/1.5 -apple-system, Segoe UI, Roboto, sans-serif; color: #241f17; background: #fff; margin: 0; }
  .page { max-width: 760px; margin: 0 auto; padding: 28px 24px; }
  .brand { font-weight: 700; letter-spacing: .3px; }
  .brand span { color: #8a5a14; }
  .banner { margin: 16px 0; padding: 12px 14px; border-radius: 8px; color: #fff; font-weight: 600; background: ${color}; }
  h2 { font-size: 15px; margin: 22px 0 8px; }
  .grid { display: flex; gap: 12px; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  td { padding: 4px 0; vertical-align: top; }
  td.k { color: #8a8577; width: 140px; }
  ul { margin: 6px 0 0; padding-left: 18px; }
  .mono { font-family: ui-monospace, Menlo, monospace; font-size: 12px; word-break: break-all; }
  .foot { margin-top: 24px; padding-top: 12px; border-top: 1px solid #e7e3d9; color: #8a8577; font-size: 12px; }
  @media print { .page { padding: 0; } }
</style></head>
<body><div class="page">
  <div class="brand">Plot<span>line</span> · Land Guard alert</div>
  <div class="banner">${esc(sev.toUpperCase())} — change detected, pending ground verification</div>

  <table>
    <tr><td class="k">Parcel</td><td>${esc(name)} <span class="mono">(${esc(parcel.id)})</span></td></tr>
    <tr><td class="k">Owner</td><td>${esc(parcel.owner || '—')}</td></tr>
    <tr><td class="k">Area</td><td>${esc(String(parcel.areaHa ?? '—'))} ha · ${esc(parcel.source || '—')}</td></tr>
    <tr><td class="k">Report time</td><td>${esc(when)}</td></tr>
  </table>

  <h2>What changed</h2>
  <ul>${signals}</ul>

  <h2>Before / after</h2>
  <div class="grid">${imageSlot('Baseline', images.baseline)}${imageSlot('Current', images.current)}</div>

  <h2>Parcel boundary</h2>
  ${boundarySvg(parcel.boundary)}

  <div class="foot">
    <p><strong>This is satellite evidence, not proof.</strong> A 10 m pixel can miss or invent change, and cloud can hide it. This alert is <strong>not confirmed</strong> until a local agent checks the ground and signs it off.</p>
    <p>Evidence record: <span class="mono">${evHash}</span> — tied to Plotline's tamper-evident Land Guard log.</p>
  </div>
</div></body></html>`;
}
