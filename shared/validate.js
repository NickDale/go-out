// Strictly validate incoming data extracted by AI or received from a source.
// Do not trust AI output; validate and sanitize every field here.

import { clean } from './text.js';
import {
  eventCategoryIds, recurringCategoryIds, ageGroupIds, ENABLED_TOWNS,
} from './categories.js';
import { normalize } from './text.js';

export const TZ = 'Europe/Budapest';

// Get today's date in Budapest as YYYY-MM-DD.
export function todayLocal(now = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: TZ }).format(now);
}

export function addDays(isoDate, days) {
  const d = new Date(`${isoDate}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function validDate(s) {
  if (!DATE_RE.test(s)) return false;
  const d = new Date(`${s}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function matchTown(town, allowedTowns) {
  const n = normalize(town);
  return allowedTowns.find((t) => normalize(t) === n) || null;
}

function cleanUrl(u) {
  if (!u) return null;
  try {
    const url = new URL(String(u));
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    return url.toString().slice(0, 500);
  } catch {
    return null;
  }
}

function cleanPrice(p) {
  return clean(p, 80) || null;
}

/**
 * Validate a one-time event.
 * @returns {{ok: boolean, errors: string[], event?: object}}
 */
export function validateEvent(raw, { now = new Date(), allowedTowns = ENABLED_TOWNS } = {}) {
  const errors = [];
  const title = clean(raw?.title, 150);
  if (title.length < 3) errors.push('Hiányzik a program címe.');

  const date = String(raw?.date ?? '').slice(0, 10);
  if (!validDate(date)) errors.push('Hiányzik vagy hibás a dátum.');
  const today = todayLocal(now);
  if (validDate(date)) {
    if (date < today) errors.push('A program dátuma már elmúlt.');
    if (date > addDays(today, 366)) errors.push('A dátum több mint egy évvel későbbi.');
  }

  const startTime = TIME_RE.test(raw?.startTime ?? '') ? raw.startTime : null;
  const endTime = TIME_RE.test(raw?.endTime ?? '') ? raw.endTime : null;
  let endDate = validDate(raw?.endDate ?? '') ? raw.endDate : null;
  if (endDate && endDate < date) endDate = null;
  if (endDate && endDate > addDays(date, 31)) endDate = null;

  const town = matchTown(raw?.town ?? '', allowedTowns);
  if (!town) errors.push(`A helyszín nem a lefedett területen van (${allowedTowns.join(', ')}).`);

  const category = eventCategoryIds.includes(raw?.category) ? raw.category : 'egyeb';
  const ageGroups = Array.isArray(raw?.ageGroups)
    ? [...new Set(raw.ageGroups.filter((a) => ageGroupIds.includes(a)))]
    : [];

  if (errors.length) return { ok: false, errors };

  return {
    ok: true,
    errors: [],
    event: {
      title,
      description: clean(raw.description, 600),
      date,
      endDate,
      startTime,
      endTime,
      town,
      venue: clean(raw.venue, 120) || null,
      category,
      ageGroups,
      free: typeof raw.free === 'boolean' ? raw.free : null,
      price: cleanPrice(raw.price),
      organizer: clean(raw.organizer, 120) || null,
      url: cleanUrl(raw.url),
    },
  };
}

/**
 * Validate a recurring (weekly) activity.
 */
export function validateRecurring(raw, { now = new Date(), allowedTowns = ENABLED_TOWNS } = {}) {
  const errors = [];
  const title = clean(raw?.title, 150);
  if (title.length < 3) errors.push('Hiányzik a foglalkozás neve.');

  const schedule = (Array.isArray(raw?.schedule) ? raw.schedule : [])
    .map((s) => ({
      weekday: Number(s?.weekday),
      start: TIME_RE.test(s?.start ?? '') ? s.start : null,
      end: TIME_RE.test(s?.end ?? '') ? s.end : null,
    }))
    .filter((s) => Number.isInteger(s.weekday) && s.weekday >= 1 && s.weekday <= 7)
    .slice(0, 14);
  if (!schedule.length) errors.push('Hiányzik, hogy a hét mely napján van a foglalkozás.');

  const town = matchTown(raw?.town ?? '', allowedTowns);
  if (!town) errors.push(`A helyszín nem a lefedett területen van (${allowedTowns.join(', ')}).`);

  if (errors.length) return { ok: false, errors };

  const today = todayLocal(now);
  let seasonFrom = validDate(raw?.seasonFrom ?? '') ? raw.seasonFrom : null;
  let seasonTo = validDate(raw?.seasonTo ?? '') ? raw.seasonTo : null;
  if (seasonTo && seasonTo < today) {
    return { ok: false, errors: ['A foglalkozás időszaka már lejárt.'] };
  }
  if (seasonFrom && seasonTo && seasonFrom > seasonTo) seasonFrom = null;

  return {
    ok: true,
    errors: [],
    recurring: {
      title,
      description: clean(raw.description, 600),
      institution: clean(raw.institution, 120) || null,
      venue: clean(raw.venue, 120) || null,
      town,
      category: recurringCategoryIds.includes(raw?.category) ? raw.category : 'egyeb',
      ageGroups: Array.isArray(raw?.ageGroups)
        ? [...new Set(raw.ageGroups.filter((a) => ageGroupIds.includes(a)))]
        : [],
      schedule,
      seasonFrom,
      seasonTo,
      free: typeof raw.free === 'boolean' ? raw.free : null,
      price: cleanPrice(raw.price),
      contact: clean(raw.contact, 120) || null,
      url: cleanUrl(raw.url),
    },
  };
}
