// Automated update, run early Sunday and Wednesday by GitHub Actions.
//  1. Remove expired events and flag stale recurring activities.
//  2. Check the official sources in config/sources.json.
//  3. Merge results with existing data and save to site/data.
//
// The secret AI key is provided as the ANTHROPIC_API_KEY environment variable
// from GitHub Secrets; it is never included in code or logs.

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import * as cheerio from 'cheerio';
import { extractWithAI } from '../shared/extract.js';
import { applyExtraction } from '../shared/pipeline.js';
import { pruneEvents, pruneRecurring, setTrustedDomains } from '../shared/store.js';
import { ENABLED_TOWNS } from '../shared/categories.js';
import { parseIcs, parseJsonLdEvents, guessCategory, wordPressPostsText } from './parsers.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = join(root, 'site', 'data');
const statePath = join(root, 'scrapers', 'state.json');
const readJson = (p, d) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : d);
const writeJson = (p, v) => writeFileSync(p, `${JSON.stringify(v, null, 1)}\n`);

async function fetchText(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20000);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { 'User-Agent': 'KalocsaiProgramokBot/1.0 (nonprofit programajanlo; heti 2 lekerdezes)' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return { text: await res.text(), type: res.headers.get('content-type') || '' };
  } finally {
    clearTimeout(timer);
  }
}

function pageText(html, baseUrl) {
  const $ = cheerio.load(html);
  $('script, style, noscript, svg, iframe, nav, footer, header form').remove();
  const main = $('main').length ? $('main') : $('body');
  // Keep links so the AI can include the event's own page as a source.
  main.find('a[href]').each((_, a) => {
    const href = $(a).attr('href');
    if (href && !href.startsWith('#')) {
      try {
        $(a).append(` [${new URL(href, baseUrl).href}]`);
      } catch {
        $(a).append(` [${href}]`);
      }
    }
  });
  return main.text().replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim().slice(0, 30000);
}

async function main() {
  const now = new Date();
  const cfg = readJson(process.env.SOURCES_FILE || join(root, 'config', 'sources.json'), { sources: [] });
  setTrustedDomains(cfg.trustedDomains || []);
  const scrapeState = readJson(statePath, {});
  const apiKey = process.env.ANTHROPIC_API_KEY;

  let events = readJson(join(dataDir, 'events.json'), []);
  let recurring = readJson(join(dataDir, 'recurring.json'), []);
  const before = JSON.stringify([events, recurring]);
  const beforeCount = events.length;
  events = pruneEvents(events, now);
  recurring = pruneRecurring(recurring, now);
  console.log(`Lejárt programok törölve: ${beforeCount - events.length}`);

  const report = [];
  let sourceFailures = 0;
  for (const src of cfg.sources.filter((s) => s.enabled && s.url)) {
    try {
      const { text, type } = await fetchText(src.url);
      const hash = createHash('sha256').update(text).digest('hex');
      const source = { type: 'official', name: src.name, url: src.siteUrl || src.url };
      let extraction;

      if (src.type === 'wordpress') {
        if (scrapeState[src.url]?.hash === hash) {
          report.push(`${src.name}: nem változott, kihagyva`);
          continue;
        }
        if (!apiKey) {
          report.push(`${src.name}: AI kulcs nélkül nem dolgozható fel`);
          sourceFailures++;
          continue;
        }
        extraction = await extractWithAI({
          kind: 'official',
          text: pageText(wordPressPostsText(text), src.siteUrl || src.url),
          sourceUrl: src.siteUrl || src.url,
        }, {
          apiKey, model: process.env.AI_MODEL || undefined, now, allowedTowns: ENABLED_TOWNS,
        });
      } else if (src.type === 'ical' || /text\/calendar/.test(type)) {
        extraction = { verdict: 'ok', reason: '', events: parseIcs(text, src.town, src.url).map((e) => ({ ...e, category: guessCategory(e.title + ' ' + (e.description || '')) })), recurring: [] };
      } else {
        const ld = parseJsonLdEvents(text, src.town, src.url);
        if (ld.length) {
          extraction = { verdict: 'ok', reason: '', events: ld.map((e) => ({ ...e, category: guessCategory(e.title + ' ' + (e.description || '')) })), recurring: [] };
        } else if (scrapeState[src.url]?.hash === hash) {
          report.push(`${src.name}: nem változott, kihagyva`);
          continue; // Skip unchanged pages to avoid an unnecessary AI call.
        } else if (!apiKey) {
          report.push(`${src.name}: AI kulcs nélkül nem dolgozható fel`);
          sourceFailures++;
          continue;
        } else {
          extraction = await extractWithAI({ kind: 'official', text: pageText(text, src.url), sourceUrl: src.url }, {
            apiKey, model: process.env.AI_MODEL || undefined, now, allowedTowns: ENABLED_TOWNS,
          });
        }
      }

      const out = await applyExtraction(extraction, source, { events, recurring }, { now, allowedTowns: ENABLED_TOWNS });
      events = out.events;
      recurring = out.recurring;
      scrapeState[src.url] = { hash, checkedAt: now.toISOString() };
      report.push(`${src.name}: ${out.summary.added.length} új, ${out.summary.merged.length} összevont, ${out.summary.rejected.length} kihagyott`);
    } catch (err) {
      report.push(`${src.name}: HIBA – ${err.message}`);
      sourceFailures++;
    }
  }

  console.log(report.join('\n') || 'Nincs bekapcsolt forrás.');
  if (!cfg.sources.some((s) => s.enabled && s.url)) {
    console.error('Nincs bekapcsolt, URL-lel rendelkező automatikus forrás.');
    sourceFailures++;
  }
  if (JSON.stringify([events, recurring]) !== before) {
    writeJson(join(dataDir, 'events.json'), events);
    writeJson(join(dataDir, 'recurring.json'), recurring);
    console.log('Adatok frissítve.');
  } else {
    console.log('Nem volt változás.');
  }
  writeJson(statePath, scrapeState);
  if (sourceFailures) {
    console.error(`${sourceFailures} forrás nem futott le hibátlanul.`);
    process.exitCode = 1;
  }
}

main().catch((e) => {
  console.error('Végzetes hiba:', e.message);
  process.exit(1);
});
