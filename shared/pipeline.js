// Process extracted data: validate, merge, and assign status.

import { validateEvent, validateRecurring } from './validate.js';
import { upsertEvent, upsertRecurring } from './store.js';

/**
 * @param {object} extraction Output from parseModelJson.
 * @param {object} source {type, name?, url?, submissionId?}
 * @param {object} data {events, recurring}
 * @returns {Promise<{events, recurring, summary}>}
 */
export async function applyExtraction(extraction, source, data, { now = new Date(), allowedTowns } = {}) {
  const summary = {
    verdict: extraction.verdict,
    reason: extraction.reason,
    added: [],
    merged: [],
    rejected: [],
  };
  let { events, recurring } = data;

  // Ignore the AI verdict for official sources; only extract their data.
  const official = source.type === 'official';
  if (!official && extraction.verdict === 'reject') {
    summary.rejected.push({ title: extraction.events[0]?.title || extraction.recurring[0]?.title || '(ismeretlen)', errors: [extraction.reason || 'Nem programhirdetés.'] });
    return { events, recurring, summary };
  }

  const verdict = official ? 'ok' : extraction.verdict;
  const src = { ...source, verdict };

  for (const raw of extraction.events) {
    const v = validateEvent(raw, { now, allowedTowns });
    if (!v.ok) {
      summary.rejected.push({ title: raw?.title || '(cím nélkül)', errors: v.errors });
      continue;
    }
    const r = await upsertEvent(events, v.event, src, now);
    events = r.events;
    summary[r.action === 'added' ? 'added' : 'merged'].push({ kind: 'event', id: r.id, title: r.item.title, status: r.item.status });
  }

  for (const raw of extraction.recurring) {
    const v = validateRecurring(raw, { now, allowedTowns });
    if (!v.ok) {
      summary.rejected.push({ title: raw?.title || '(cím nélkül)', errors: v.errors });
      continue;
    }
    const r = await upsertRecurring(recurring, v.recurring, src, now);
    recurring = r.items;
    summary[r.action === 'added' ? 'added' : 'merged'].push({ kind: 'recurring', id: r.id, title: r.item.title, status: r.item.status });
  }

  return { events, recurring, summary };
}
