// Land Guard — alert notifications (pluggable, vendor-agnostic).
//
// Formats the short message a landowner gets when a parcel changes, and sends it
// through an injected channel. The default sender is a stub that only records the
// intent, so the pipeline never hard-codes a provider; a real sender would call a
// WhatsApp/SMS API (e.g. the WhatsApp Cloud API or an SMS gateway). Keeping the
// provider out of here means it's testable offline and swappable.

// A short, human message. Honest: a satellite signal is not confirmation.
export function formatAlertMessage({ parcel, evaluation }) {
  const name = parcel.label || parcel.owner || parcel.id;
  const lines = [
    `Plotline Land Guard — ${String(evaluation.severity).toUpperCase()} alert`,
    `Parcel: ${name} (${parcel.id})`,
    '',
    ...(evaluation.signals || []).map((s) => `• ${s.text}`),
    '',
    'This is a satellite signal, not confirmation. A local agent will check on the ground before it counts as confirmed.',
  ];
  return lines.join('\n');
}

// Default channel: records the message instead of sending it. Returns a result the
// caller can log/store. Pass your own `(payload) => Promise<result>` for a real one.
export function stubSender(sink = []) {
  return async ({ to, message, parcelId }) => {
    const record = { to: to ?? null, parcelId: parcelId ?? null, message, sentAt: new Date().toISOString(), stub: true };
    if (Array.isArray(sink)) sink.push(record);
    return { ok: true, stub: true, to: to ?? null };
  };
}

// Send an alert for a parcel through `sender`. `to` is the landowner contact (parcel
// may carry one); when there's no contact, nothing is sent and the caller is told.
export async function sendAlert(sender, { parcel, evaluation }) {
  const to = parcel.contact ?? null;
  if (!to) return { ok: false, reason: 'no_contact' };
  const message = formatAlertMessage({ parcel, evaluation });
  const result = await sender({ to, message, parcelId: parcel.id });
  return { ok: result?.ok !== false, to, result };
}
