import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseIcs, parseJsonLdEvents, guessCategory, wordPressPostsText } from '../scrapers/parsers.js';

test('iCal: local and UTC times, all-day event', () => {
  const ics = [
    'BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'SUMMARY:Újévi koncert', 'DTSTART;TZID=Europe/Budapest:20270110T180000',
    'DTEND;TZID=Europe/Budapest:20270110T200000', 'LOCATION:Művelődési Központ\\, Kalocsa', 'END:VEVENT',
    'BEGIN:VEVENT', 'SUMMARY:Reggeli futás', 'DTSTART:20270111T070000Z', 'END:VEVENT',
    'BEGIN:VEVENT', 'SUMMARY:Vásár', 'DTSTART;VALUE=DATE:20270112', 'END:VEVENT', 'END:VCALENDAR',
  ].join('\r\n');
  const ev = parseIcs(ics, 'Kalocsa');
  assert.equal(ev.length, 3);
  assert.deepEqual([ev[0].date, ev[0].startTime, ev[0].endTime, ev[0].venue], ['2027-01-10', '18:00', '20:00', 'Művelődési Központ, Kalocsa']);
  assert.equal(ev[1].startTime, '08:00'); // 07:00 UTC becomes 08:00 in winter.
  assert.equal(ev[2].startTime, null);
});

test('Extract JSON-LD events from @graph', () => {
  const html = `<script type="application/ld+json">{"@graph":[{"@type":"WebPage"},{"@type":"MusicEvent","name":"Jazz est","startDate":"2027-03-05T19:30:00+01:00","location":{"name":"Színház","address":{"addressLocality":"Kalocsa"}},"isAccessibleForFree":true}]}</script>`;
  const ev = parseJsonLdEvents(html, 'Kalocsa');
  assert.equal(ev.length, 1);
  assert.deepEqual([ev[0].title, ev[0].date, ev[0].startTime, ev[0].venue, ev[0].free], ['Jazz est', '2027-03-05', '19:30', 'Színház', true]);
});

test('Resolve relative event links against the source page', () => {
  const html = '<script type="application/ld+json">{"@type":"Event","name":"Városi koncert","startDate":"2027-01-20","url":"/programok/koncert"}</script>';
  const [event] = parseJsonLdEvents(html, 'Paks', 'https://csengey.hu/esemenyek/');
  assert.equal(event.url, 'https://csengey.hu/programok/koncert');
});

test('Extract WordPress posts with their original event-page links', () => {
  const text = wordPressPostsText(JSON.stringify([{
    title: { rendered: 'Paksi koncert' },
    content: { rendered: '<p>Január 20-án 19:00</p>' },
    link: 'https://csengey.hu/paksi-koncert/',
  }]));
  assert.match(text, /Paksi koncert/);
  assert.match(text, /https:\/\/csengey\.hu\/paksi-koncert\//);
});

test('Keyword-based categorization', () => {
  assert.equal(guessCategory('Várandós torna'), 'baba-mama');
  assert.equal(guessCategory('Néptáncgála'), 'hagyomanyorzes');
  assert.equal(guessCategory('Lásd a honlap oldalán'), 'egyeb');
  assert.equal(guessCategory('Bolhapiac a főtéren'), 'vasar-piac');
});
