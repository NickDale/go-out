// Manage data collections: merging, statuses, reports, and expiration.
// Pure functions shared by the API worker and automated update process.

import { similarity, tokenOverlap, normalize, sha256Hex } from './text.js';
import { todayLocal, addDays } from './validate.js';

export const REPORT_HIDE_THRESHOLD = 3; // Hide after this many reports of incorrect information.
export const ENDED_HIDE_THRESHOLD = 3; // Hide a recurring activity after this many ended reports.
export const STALE_DAYS = 120; // Days without confirmation before an activity is marked stale.
export const VERIFY_SUBMISSIONS = 3; // Independent submissions needed to verify an item.

// Events from trusted domains are considered verified.
// Extend the list through the trustedDomains field in config/sources.json.
export const TRUSTED_DOMAINS = [
  'kalocsa.hu',
  'viskikarolymuzeum.hu',
  'csengey.hu',
];

let trustedDomains = [...TRUSTED_DOMAINS];
export function setTrustedDomains(list = []) {
  trustedDomains = [...new Set([...TRUSTED_DOMAINS, ...list.map((d) => String(d).toLowerCase().replace(/^www\./, ''))])];
}

export function isTrustedUrl(url, trusted = trustedDomains) {
  try {
    const host = new URL(url).hostname.replace(/^www\./, '');
    return trusted.some((d) => host === d || host.endsWith(`.${d}`));
  } catch {
    return false;
  }
}

export async function eventId(e) {
  const h = await sha256Hex(`${normalize(e.title)}|${e.date}|${normalize(e.town)}`);
  return `e${h.slice(0, 12)}`;
}

export async function recurringId(r) {
  const h = await sha256Hex(`${normalize(r.institution || r.venue || '')}|${normalize(r.title)}|${normalize(r.town)}`);
  return `r${h.slice(0, 12)}`;
}

// Events match if they share a date and town with very similar titles,
// or have similar titles and the same start time or venue.
export function isSameEvent(a, b) {
  if (a.date !== b.date) return false;
  if (normalize(a.town) !== normalize(b.town)) return false;
  const sim = Math.max(similarity(a.title, b.title), tokenOverlap(a.title, b.title));
  if (sim >= 0.75) return true;
  const sameTime = a.startTime && b.startTime && a.startTime === b.startTime;
  const sameVenue = a.venue && b.venue && similarity(a.venue, b.venue) >= 0.6;
  if (sim >= 0.45 && (sameTime || sameVenue)) return true;
  return false;
}

export function isSameRecurring(a, b) {
  if (normalize(a.town) !== normalize(b.town)) return false;
  const instA = a.institution || a.venue || '';
  const instB = b.institution || b.venue || '';
  const sameInst = instA && instB && similarity(instA, instB) >= 0.6;
  const sim = Math.max(similarity(a.title, b.title), tokenOverlap(a.title, b.title));
  const daysA = new Set(a.schedule.map((s) => s.weekday));
  const shareDay = b.schedule.some((s) => daysA.has(s.weekday));
  if (sameInst && sim >= 0.6) return true;
  if (sameInst && a.category === b.category && a.category !== 'egyeb' && shareDay) return true;
  return sim >= 0.85 && shareDay;
}

function sourceKey(s) {
  if (s.type === 'submission') return `submission:${s.submissionId}`;
  return `${s.type}:${s.url || s.name}`;
}

function computeStatus(item) {
  const srcs = item.sources || [];
  if (srcs.some((s) => s.type === 'official')) return 'verified';
  if (srcs.some((s) => s.url && isTrustedUrl(s.url))) return 'verified';
  const subs = srcs.filter((s) => s.type === 'submission').length;
  if (subs >= VERIFY_SUBMISSIONS) return 'verified';
  // If any source has an uncertain AI verdict and there is no other confirmation:
  const allUncertain = srcs.length > 0 && srcs.every((s) => s.verdict === 'uncertain');
  if (allUncertain) return 'unconfirmed';
  if (srcs.length >= 2) return 'ok';
  return srcs[0]?.verdict === 'uncertain' ? 'unconfirmed' : 'ok';
}

// Merge fields by filling gaps in existing data, unless the incoming source is official;
// official data takes precedence.
function mergeFields(existing, incoming, incomingOfficial) {
  const out = { ...existing };
  for (const [k, v] of Object.entries(incoming)) {
    if (v == null || v === '' || (Array.isArray(v) && !v.length)) continue;
    if (incomingOfficial || out[k] == null || out[k] === '' || (Array.isArray(out[k]) && !out[k].length)) {
      out[k] = v;
    } else if (k === 'description' && String(v).length > String(out[k]).length) {
      out[k] = v;
    }
  }
  return out;
}

/**
 * Add an event or merge it with an existing one.
 * @param {object[]} events Existing list; it is not mutated, a new list is returned.
 * @param {object} ev Validated event from validateEvent.
 * @param {object} source {type:'official'|'submission'|'link', name?, url?, submissionId?, verdict?}
 */
export async function upsertEvent(events, ev, source, now = new Date()) {
  const stamp = now.toISOString();
  const list = [...events];
  const idx = list.findIndex((e) => !e.removed && isSameEvent(e, ev));
  const src = { ...source, addedAt: stamp };

  if (idx >= 0) {
    const cur = list[idx];
    const merged = mergeFields(cur, ev, source.type === 'official');
    const keys = new Set((cur.sources || []).map(sourceKey));
    merged.sources = keys.has(sourceKey(src)) ? cur.sources : [...(cur.sources || []), src];
    merged.status = computeStatus(merged);
    merged.updatedAt = stamp;
    list[idx] = merged;
    return { events: list, action: 'merged', id: cur.id, item: merged };
  }

  const item = {
    id: await eventId(ev),
    ...ev,
    sources: [src],
    reports: 0,
    hidden: false,
    createdAt: stamp,
    updatedAt: stamp,
  };
  item.status = computeStatus(item);
  list.push(item);
  return { events: list, action: 'added', id: item.id, item };
}

export async function upsertRecurring(items, rec, source, now = new Date()) {
  const stamp = now.toISOString();
  const list = [...items];
  const idx = list.findIndex((r) => !r.removed && isSameRecurring(r, rec));
  const src = { ...source, addedAt: stamp };

  if (idx >= 0) {
    const cur = list[idx];
    const merged = mergeFields(cur, rec, source.type === 'official');
    // Merge schedules, for example when Tuesday and Thursday are submitted separately.
    const slots = new Map(cur.schedule.map((s) => [`${s.weekday}|${s.start}`, s]));
    for (const s of rec.schedule) {
      const k = `${s.weekday}|${s.start}`;
      if (!slots.has(k)) slots.set(k, s);
    }
    merged.schedule = [...slots.values()].sort((a, b) => a.weekday - b.weekday || String(a.start).localeCompare(String(b.start)));
    const keys = new Set((cur.sources || []).map(sourceKey));
    merged.sources = keys.has(sourceKey(src)) ? cur.sources : [...(cur.sources || []), src];
    merged.status = computeStatus(merged);
    merged.lastConfirmedAt = stamp;
    merged.endedReports = 0;
    merged.updatedAt = stamp;
    list[idx] = merged;
    return { items: list, action: 'merged', id: cur.id, item: merged };
  }

  const item = {
    id: await recurringId(rec),
    ...rec,
    sources: [src],
    lastConfirmedAt: stamp,
    confirmations: 0,
    endedReports: 0,
    hidden: false,
    createdAt: stamp,
    updatedAt: stamp,
  };
  item.status = computeStatus(item);
  list.push(item);
  return { items: list, action: 'added', id: item.id, item };
}

// Report an incorrect or cancelled event.
export function applyReport(events, id, now = new Date()) {
  let found = null;
  const list = events.map((e) => {
    if (e.id !== id) return e;
    const reports = (e.reports || 0) + 1;
    found = { ...e, reports, updatedAt: now.toISOString() };
    if (reports >= REPORT_HIDE_THRESHOLD) {
      found.hidden = true;
      found.hiddenReason = 'Többen hibásnak jelezték.';
    }
    return found;
  });
  return { events: list, item: found };
}

// Report whether a recurring activity is still running or has ended.
export function applyRecurringFeedback(items, id, kind, now = new Date()) {
  let found = null;
  const list = items.map((r) => {
    if (r.id !== id) return r;
    found = { ...r, updatedAt: now.toISOString() };
    if (kind === 'active') {
      found.lastConfirmedAt = now.toISOString();
      found.confirmations = (r.confirmations || 0) + 1;
      found.endedReports = 0;
    } else if (kind === 'ended') {
      found.endedReports = (r.endedReports || 0) + 1;
      if (found.endedReports >= ENDED_HIDE_THRESHOLD) {
        found.hidden = true;
        found.hiddenReason = 'Többen jelezték, hogy megszűnt.';
      }
    }
    return found;
  });
  return { items: list, item: found };
}

// Admin hide action: soft removal that can be reversed.
export function adminHide(list, id, hidden, now = new Date()) {
  let found = null;
  const out = list.map((x) => {
    if (x.id !== id) return x;
    found = {
      ...x,
      removed: hidden,
      hidden,
      hiddenReason: hidden ? 'Az üzemeltető eltávolította.' : undefined,
      updatedAt: now.toISOString(),
    };
    return found;
  });
  return { list: out, item: found };
}

// Remove past events, keeping events from yesterday.
export function pruneEvents(events, now = new Date()) {
  const cutoff = addDays(todayLocal(now), -1);
  return events.filter((e) => (e.endDate || e.date) >= cutoff);
}

export function isStale(rec, now = new Date()) {
  const last = new Date(rec.lastConfirmedAt || rec.createdAt || 0);
  return (now - last) / 86400000 > STALE_DAYS;
}

export function pruneRecurring(items, now = new Date()) {
  const today = todayLocal(now);
  return items
    .filter((r) => !r.seasonTo || r.seasonTo >= today)
    .map((r) => ({ ...r, stale: isStale(r, now) }));
}
