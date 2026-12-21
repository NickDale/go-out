// Parsers that do not use AI: iCal calendar files and standard event data
// embedded in web pages (schema.org Event, JSON-LD). These sources are free and precise.

import { normalize } from '../shared/text.js';

const TZ = 'Europe/Budapest';

function absoluteUrl(value, baseUrl) {
  if (!value) return null;
  try {
    const url = new URL(value, baseUrl);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

export function wordPressPostsText(postsJson) {
  const posts = JSON.parse(postsJson);
  if (!Array.isArray(posts)) throw new Error('A WordPress API nem bejegyzéslistát adott.');
  return posts.map((post) => {
    const title = post.title?.rendered || '';
    const content = post.content?.rendered || post.excerpt?.rendered || '';
    const url = absoluteUrl(post.link);
    return `${title}\n${content}${url ? `\n[Eredeti bejegyzés: ${url}]` : ''}`;
  }).join('\n\n');
}

// Convert an ISO timestamp to a local (Budapest) date and time.
function toLocal(iso) {
  if (!iso) return {};
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return { date: iso, time: null };
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return {};
  const parts = Object.fromEntries(new Intl.DateTimeFormat('sv-SE', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(d).map((p) => [p.type, p.value]));
  const hasTime = /T\d{2}:\d{2}/.test(iso);
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: hasTime ? `${parts.hour}:${parts.minute}` : null };
}

export function parseJsonLdEvents(html, town, baseUrl) {
  const out = [];
  const re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) {
    let data;
    try { data = JSON.parse(m[1].trim()); } catch { continue; }
    const stack = Array.isArray(data) ? [...data] : [data];
    while (stack.length) {
      const node = stack.pop();
      if (!node || typeof node !== 'object') continue;
      if (Array.isArray(node['@graph'])) stack.push(...node['@graph']);
      const types = [].concat(node['@type'] || []);
      if (!types.some((t) => /Event$/.test(String(t)))) continue;
      const s = toLocal(node.startDate);
      const e = toLocal(node.endDate);
      if (!s.date || !node.name) continue;
      const loc = [].concat(node.location || [])[0] || {};
      const offer = [].concat(node.offers || [])[0] || {};
      out.push({
        title: String(node.name),
        description: String(node.description || '').slice(0, 600),
        date: s.date,
        startTime: s.time,
        endDate: e.date && e.date !== s.date ? e.date : null,
        endTime: e.date === s.date ? e.time : null,
        town: loc.address?.addressLocality || town,
        venue: loc.name || null,
        free: node.isAccessibleForFree === true || offer.price === 0 || offer.price === '0' ? true : null,
        price: offer.price && Number(offer.price) > 0 ? `${offer.price} ${offer.priceCurrency || 'Ft'}` : null,
        url: absoluteUrl(node.url, baseUrl),
        organizer: [].concat(node.organizer || [])[0]?.name || null,
      });
    }
  }
  return out;
}

function unfold(text) {
  return text.replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '');
}
const icsUnescape = (s) => String(s || '').replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1').trim();

function icsDate(line) {
  // DTSTART;TZID=Europe/Budapest:20270110T180000 | DTSTART:20270110T170000Z | DTSTART;VALUE=DATE:20270110
  const [head, value] = [line.slice(0, line.indexOf(':')), line.slice(line.indexOf(':') + 1).trim()];
  const m = value.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2}))?/);
  if (!m) return {};
  const date = `${m[1]}-${m[2]}-${m[3]}`;
  if (!m[4]) return { date, time: null };
  if (value.endsWith('Z')) return toLocal(`${date}T${m[4]}:${m[5]}:00Z`);
  return { date, time: `${m[4]}:${m[5]}`, tz: head };
}

export function parseIcs(text, town, baseUrl) {
  const out = [];
  for (const block of unfold(text).split('BEGIN:VEVENT').slice(1)) {
    const body = block.split('END:VEVENT')[0];
    const lines = body.split('\n');
    const get = (key) => lines.find((l) => l.startsWith(`${key}:`) || l.startsWith(`${key};`));
    const s = get('DTSTART') ? icsDate(get('DTSTART')) : {};
    const e = get('DTEND') ? icsDate(get('DTEND')) : {};
    const summary = get('SUMMARY');
    if (!s.date || !summary) continue;
    const val = (l) => (l ? icsUnescape(l.slice(l.indexOf(':') + 1)) : null);
    out.push({
      title: val(summary),
      description: (val(get('DESCRIPTION')) || '').slice(0, 600),
      date: s.date,
      startTime: s.time,
      endDate: e.date && e.date > s.date && e.time ? e.date : null,
      endTime: e.date === s.date ? e.time : null,
      town,
      venue: val(get('LOCATION')),
      url: absoluteUrl(val(get('URL')), baseUrl),
    });
  }
  return out;
}

// Simple keyword-based categorization for sources that do not use AI.
const RULES = [
  ['baba-mama', ['baba', 'kismama', 'varandos', 'ringato', 'szules']],
  ['koncert', ['koncert', 'hangverseny', 'zenekar', 'korus', 'dal']],
  ['szinhaz-mozi', ['szinhaz', 'eloadas', 'mozi', 'film', 'musical', 'operett', 'vigjatek']],
  ['hagyomanyorzes', ['neptanc', 'tanchaz', 'folklor', 'hagyomany', 'hímzes', 'himzes']],
  ['fesztival-gasztro', ['fesztival', 'fozoverseny', 'gasztro', 'kostolo', 'paprika', 'borest', 'halaszle']],
  ['kiallitas-muzeum', ['kiallitas', 'tarlat', 'muzeum', 'galeria']],
  ['konyvtar-eloadas', ['konyvtar', 'konyvbemutato', 'iro-olvaso', 'eloadas', 'eloado']],
  ['gyerek-csalad', ['gyerek', 'csaladi', 'mese', 'jatszohaz', 'ovis']],
  ['sport', ['futas', 'verseny', 'kupa', 'torna', 'meccs', 'bajnoksag', 'turazas']],
  ['egeszseg', ['szures', 'veradas', 'egeszseg']],
  ['hitelet', ['mise', 'istentisztelet', 'imahet', 'bucsu', 'templom']],
  ['vasar-piac', ['vasar', 'piac', 'bolhapiac', 'termeloi']],
  ['kezmuves', ['kezmuves', 'workshop', 'alkotohaz', 'foglalkozas']],
  ['unnep', ['unnep', 'megemlekezes', 'koszorúzas', 'koszoruzas', 'evforduló', 'evfordulo', 'advent', 'karacsony']],
  ['klub', ['klub', 'nyugdijas']],
];
export function guessCategory(text) {
  // Match word prefixes to handle Hungarian suffixes; for example, "oldal" must not match "dal".
  const toks = normalize(text).split(' ');
  for (const [cat, words] of RULES) {
    if (words.some((w) => { const nw = normalize(w); return toks.some((t) => t.startsWith(nw)); })) return cat;
  }
  return 'egyeb';
}
