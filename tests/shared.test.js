import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateEvent, validateRecurring, todayLocal, addDays } from '../shared/validate.js';
import {
  upsertEvent, upsertRecurring, applyReport, applyRecurringFeedback, adminHide,
  pruneEvents, pruneRecurring, isSameEvent,
} from '../shared/store.js';
import { parseModelJson } from '../shared/extract.js';
import { applyExtraction } from '../shared/pipeline.js';

const now = new Date('2027-01-10T10:00:00Z');
const today = todayLocal(now);
const inDays = (n) => addDays(today, n);

test('Valid event passes validation and is sanitized', () => {
  const v = validateEvent({ title: '<b>Újévi koncert</b>', date: inDays(5), startTime: '18:00', town: 'kalocsa', category: 'koncert' }, { now });
  assert.equal(v.ok, true);
  assert.equal(v.event.title, 'Újévi koncert');
  assert.equal(v.event.town, 'Kalocsa');
});

test('Reject past events, events outside the enabled towns, and events without dates', () => {
  assert.equal(validateEvent({ title: 'Régi', date: inDays(-3), town: 'Kalocsa' }, { now }).ok, false);
  assert.equal(validateEvent({ title: 'Paksi buli', date: inDays(3), town: 'Paks' }, { now }).ok, true);
  assert.equal(validateEvent({ title: 'Dunakömlődi bál', date: inDays(3), town: 'Dunakömlőd' }, { now }).ok, true);
  assert.equal(validateEvent({ title: 'Bajai buli', date: inDays(3), town: 'Baja' }, { now }).ok, false);
  assert.equal(validateEvent({ title: 'Nincs dátum', town: 'Kalocsa' }, { now }).ok, false);
  assert.equal(validateEvent({ title: 'Rossz dátum', date: '2027-02-30', town: 'Kalocsa' }, { now }).ok, false);
});

test('Unknown category falls back to other and invalid URLs are discarded', () => {
  const v = validateEvent({ title: 'Valami', date: inDays(1), town: 'Kalocsa', category: 'hack', url: 'javascript:alert(1)' }, { now });
  assert.equal(v.event.category, 'egyeb');
  assert.equal(v.event.url, null);
});

test('Merge matching events with different titles', async () => {
  const a = validateEvent({ title: 'Újévi koncert a Kalocsai Színházban', date: inDays(5), startTime: '18:00', town: 'Kalocsa', venue: 'Kalocsai Színház' }, { now }).event;
  const b = validateEvent({ title: 'ÚJÉVI KONCERT!', date: inDays(5), startTime: '18:00', town: 'Kalocsa', venue: 'Színház' }, { now }).event;
  let r = await upsertEvent([], a, { type: 'submission', submissionId: 's1', verdict: 'ok' }, now);
  r = await upsertEvent(r.events, b, { type: 'submission', submissionId: 's2', verdict: 'ok' }, now);
  assert.equal(r.action, 'merged');
  assert.equal(r.events.length, 1);
  assert.equal(r.events[0].sources.length, 2);
});

test('Do not merge different events on the same day', () => {
  const a = { title: 'Néptánc gála', date: inDays(2), town: 'Kalocsa', startTime: '17:00' };
  const b = { title: 'Véradás', date: inDays(2), town: 'Kalocsa', startTime: '17:00' };
  assert.equal(isSameEvent(a, b), false);
});

test('Status: uncertain submissions are unconfirmed; official sources are verified', async () => {
  const e = validateEvent({ title: 'Farsangi bál', date: inDays(10), town: 'Kalocsa' }, { now }).event;
  let r = await upsertEvent([], e, { type: 'submission', submissionId: 's1', verdict: 'uncertain' }, now);
  assert.equal(r.item.status, 'unconfirmed');
  r = await upsertEvent(r.events, e, { type: 'official', name: 'Művelődési ház', url: 'https://example.org' }, now);
  assert.equal(r.item.status, 'verified');
});

test('Links from trusted domains are verified', async () => {
  const e = validateEvent({ title: 'Könyvbemutató', date: inDays(3), town: 'Kalocsa' }, { now }).event;
  const r = await upsertEvent([], e, { type: 'link', url: 'https://www.kalocsa.hu/hir/1', verdict: 'ok' }, now);
  assert.equal(r.item.status, 'verified');
  const paksiEvent = validateEvent({ title: 'Paksi koncert', date: inDays(3), town: 'Paks' }, { now }).event;
  const paks = await upsertEvent([], paksiEvent, { type: 'link', url: 'https://csengey.hu/esemeny/1', verdict: 'ok' }, now);
  assert.equal(paks.item.status, 'verified');
});

test('Hide an event after three reports', async () => {
  const e = validateEvent({ title: 'Kamu buli', date: inDays(3), town: 'Kalocsa' }, { now }).event;
  let { events, id } = await upsertEvent([], e, { type: 'submission', submissionId: 's', verdict: 'ok' }, now);
  for (let i = 0; i < 3; i++) events = applyReport(events, id, now).events;
  assert.equal(events[0].hidden, true);
});

test('Admin can hide and restore an item', async () => {
  const e = validateEvent({ title: 'Teszt', date: inDays(3), town: 'Kalocsa' }, { now }).event;
  const { events, id } = await upsertEvent([], e, { type: 'submission', submissionId: 's', verdict: 'ok' }, now);
  let out = adminHide(events, id, true, now);
  assert.equal(out.item.hidden, true);
  out = adminHide(out.list, id, false, now);
  assert.equal(out.item.hidden, false);
});

test('Remove past events', () => {
  const list = [{ date: inDays(-5) }, { date: inDays(-1) }, { date: inDays(2) }, { date: inDays(-3), endDate: inDays(1) }];
  assert.equal(pruneEvents(list, now).length, 3);
});

test('Recurring activities merge and combine schedules', async () => {
  const a = validateRecurring({ title: 'Ovis néptánc', institution: 'Kertvárosi Óvoda', town: 'Kalocsa', category: 'neptanc', ageGroups: ['ovis'], schedule: [{ weekday: 2, start: '16:00' }] }, { now }).recurring;
  const b = validateRecurring({ title: 'Néptánc ovisoknak', institution: 'Kertvárosi óvoda', town: 'Kalocsa', category: 'neptanc', ageGroups: ['ovis'], schedule: [{ weekday: 4, start: '16:00' }, { weekday: 2, start: '16:00' }] }, { now }).recurring;
  let r = await upsertRecurring([], a, { type: 'submission', submissionId: 's1', verdict: 'ok' }, now);
  r = await upsertRecurring(r.items, b, { type: 'submission', submissionId: 's2', verdict: 'ok' }, now);
  assert.equal(r.items.length, 1);
  assert.deepEqual(r.items[0].schedule.map((s) => s.weekday), [2, 4]);
});

test('Recurring activities become stale and can be reported as ended', async () => {
  const rec = validateRecurring({ title: 'Várandós torna', town: 'Kalocsa', category: 'varandos-torna', schedule: [{ weekday: 3, start: '10:00' }] }, { now }).recurring;
  let { items, id } = await upsertRecurring([], rec, { type: 'submission', submissionId: 's', verdict: 'ok' }, new Date('2026-06-01T10:00:00Z'));
  assert.equal(pruneRecurring(items, now)[0].stale, true);
  items = applyRecurringFeedback(items, id, 'active', now).items;
  assert.equal(pruneRecurring(items, now)[0].stale, false);
  for (let i = 0; i < 3; i++) items = applyRecurringFeedback(items, id, 'ended', now).items;
  assert.equal(items[0].hidden, true);
});

test('Parse AI output and exclude rejected submissions', async () => {
  const ext = parseModelJson('Íme: {"verdict":"reject","reason":"Termékreklám","events":[{"title":"Akció","date":"' + inDays(2) + '","town":"Kalocsa"}],"recurring":[]}');
  const { events, summary } = await applyExtraction(ext, { type: 'submission', submissionId: 'x' }, { events: [], recurring: [] }, { now });
  assert.equal(events.length, 0);
  assert.equal(summary.rejected.length, 1);
});

test('AI output adds valid events and rejects events outside allowed towns', async () => {
  const ext = parseModelJson(JSON.stringify({
    verdict: 'ok', reason: '',
    events: [
      { title: 'Paprikafesztivál', date: inDays(20), town: 'Kalocsa', category: 'fesztival-gasztro' },
      { title: 'Paksi koncert', date: inDays(20), town: 'Paks' },
      { title: 'Bajai koncert', date: inDays(20), town: 'Baja' },
    ],
    recurring: [{ title: 'Kosárlabda U12', town: 'Kalocsa', category: 'kosarlabda', ageGroups: ['iskolas'], schedule: [{ weekday: 1, start: '16:30', end: '18:00' }] }],
  }));
  const { events, recurring, summary } = await applyExtraction(ext, { type: 'submission', submissionId: 'y' }, { events: [], recurring: [] }, { now });
  assert.equal(events.length, 2);
  assert.equal(recurring.length, 1);
  assert.equal(summary.rejected.length, 1);
});
