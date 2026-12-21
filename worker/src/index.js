// API backend implemented as a Cloudflare Worker.
// Secrets are configured here as encrypted environment variables (wrangler secrets).
// The website contains no secrets and calls this endpoint only.

import { extractWithAI } from '../../shared/extract.js';
import { applyExtraction } from '../../shared/pipeline.js';
import { applyReport, applyRecurringFeedback, adminHide, setTrustedDomains } from '../../shared/store.js';
import { todayLocal, addDays } from '../../shared/validate.js';
import { ENABLED_TOWNS, eventCategoryIds } from '../../shared/categories.js';
import { readJsonFile, writeJsonFile, updateJsonFile } from './github.js';
import {
  json, html, corsHeaders, originAllowed, hmacHex, safeEqual, encryptJson, decryptJson,
  randomToken, escapeHtml,
} from './util.js';
import { sendOne, sendBatch, confirmEmail, alreadySubscribedEmail, weeklyEmail } from './email.js';

const MAX_BODY = 6 * 1024 * 1024; // 6 MB for a compressed photo encoded as base64.
const LIMITS = { submit: 10, report: 20, feedback: 20, subscribe: 5, prefs: 20 };

const dataPath = (env, name) => `${env.DATA_PATH || 'site/data'}/${name}`;

// ---------- Entry point ----------
export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const cors = corsHeaders(env, request);
    try {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
      if (env.TRUSTED_DOMAINS) setTrustedDomains(env.TRUSTED_DOMAINS.split(','));

      // Links opened from email have no Origin header.
      if (url.pathname === '/api/confirm') return confirmSubscription(request, env, url);
      if (url.pathname === '/api/unsubscribe') return unsubscribe(request, env, url);

      // Admin endpoints.
      if (url.pathname.startsWith('/api/admin/')) {
        const res = await admin(request, env, url);
        return withHeaders(res, cors);
      }

      // Requests from the website are accepted only from the configured origin.
      if (!originAllowed(env, request)) return json({ error: 'Nem engedélyezett forrás.' }, 403);

      let res;
      if (request.method === 'POST' && url.pathname === '/api/submit') res = await submit(request, env);
      else if (request.method === 'POST' && url.pathname === '/api/report') res = await report(request, env);
      else if (request.method === 'POST' && url.pathname === '/api/recurring-feedback') res = await recurringFeedback(request, env);
      else if (request.method === 'POST' && url.pathname === '/api/subscribe') res = await subscribe(request, env);
      else if (url.pathname === '/api/prefs') res = await prefs(request, env, url);
      else res = json({ error: 'Nincs ilyen végpont.' }, 404);
      return withHeaders(res, cors);
    } catch (err) {
      if (err?.status === 413) return withHeaders(json({ error: 'Túl nagy fájl.' }, 413), cors);
      // Do not expose internal errors or implementation details in responses.
      console.error('Hiba:', err?.message);
      return withHeaders(json({ error: 'Váratlan hiba történt, kérjük, próbáld újra később.' }, 500), cors);
    }
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(sendWeekly(env));
  },
};

function withHeaders(res, extra) {
  const h = new Headers(res.headers);
  for (const [k, v] of Object.entries(extra)) h.set(k, v);
  return new Response(res.body, { status: res.status, headers: h });
}

// ---------- Security helpers ----------
async function readBody(request) {
  const len = Number(request.headers.get('Content-Length') || 0);
  if (len > MAX_BODY) throw Object.assign(new Error('too-large'), { status: 413 });
  const text = await request.text();
  if (text.length > MAX_BODY) throw Object.assign(new Error('too-large'), { status: 413 });
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
}

// Store only a daily, non-reversible IP digest for 24 hours.
async function clientKey(env, request) {
  const ip = request.headers.get('CF-Connecting-IP') || 'ismeretlen';
  return hmacHex(env.HMAC_KEY, `ip:${ip}:${todayLocal()}`);
}

async function rateLimit(env, request, action) {
  const key = `rl:${action}:${(await clientKey(env, request)).slice(0, 32)}`;
  const count = Number((await env.STATE.get(key)) || 0);
  if (count >= LIMITS[action]) return false;
  await env.STATE.put(key, String(count + 1), { expirationTtl: 86400 });
  return true;
}

async function verifyTurnstile(env, request, token) {
  if (!env.TURNSTILE_SECRET) return false;
  if (!token) return false;
  const form = new FormData();
  form.append('secret', env.TURNSTILE_SECRET);
  form.append('response', String(token).slice(0, 2048));
  const ip = request.headers.get('CF-Connecting-IP');
  if (ip) form.append('remoteip', ip);
  const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form });
  const data = await res.json().catch(() => ({}));
  return data.success === true;
}

async function guard(env, request, body, action) {
  if (!(await verifyTurnstile(env, request, body.turnstileToken))) {
    return json({ error: 'A robotszűrő ellenőrzés nem sikerült, kérjük, próbáld újra.' }, 400);
  }
  if (!(await rateLimit(env, request, action))) {
    return json({ error: 'Mára elérted a beküldési korlátot. Holnap újra próbálhatod.' }, 429);
  }
  return null;
}

// ---------- Submissions ----------
const BLOCKED_LINK_HOSTS = ['facebook.com', 'fb.com', 'fb.me', 'fb.watch', 'instagram.com', 'messenger.com'];

function htmlToText(s) {
  return s
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<(br|\/p|\/div|\/li|\/h\d|\/tr)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();
}

async function fetchLinkText(rawUrl) {
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    throw Object.assign(new Error('Érvénytelen link.'), { userMessage: 'Érvénytelen link.' });
  }
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw Object.assign(new Error('bad-protocol'), { userMessage: 'Csak http(s) link küldhető be.' });
  }
  const host = url.hostname.replace(/^www\.|^m\./, '');
  if (BLOCKED_LINK_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) {
    throw Object.assign(new Error('facebook'), {
      userMessage: 'Facebook- és Instagram-bejegyzéseket nem tudunk automatikusan megnyitni. Készíts róla képernyőképet és töltsd fel fotóként, vagy másold be a szövegét.',
    });
  }
  const res = await fetch(url.toString(), {
    headers: { 'User-Agent': 'KalocsaiProgramokBot/1.0 (+nonprofit programajanlo)', Accept: 'text/html,text/plain' },
    redirect: 'follow',
    cf: { cacheTtl: 300 },
  });
  if (!res.ok) throw Object.assign(new Error('fetch'), { userMessage: `Az oldal nem nyitható meg (${res.status}).` });
  const type = res.headers.get('Content-Type') || '';
  if (!/text\/(html|plain)/.test(type)) {
    throw Object.assign(new Error('type'), { userMessage: 'A link nem weboldalra mutat. Képet fotóként tölts fel.' });
  }
  const raw = (await res.text()).slice(0, 600000);
  return htmlToText(raw).slice(0, 30000);
}

async function saveExtraction(env, extraction, source) {
  const now = new Date();
  for (let attempt = 0; attempt < 4; attempt++) {
    const [ev, rec] = await Promise.all([
      readJsonFile(env, dataPath(env, 'events.json')),
      readJsonFile(env, dataPath(env, 'recurring.json')),
    ]);
    const out = await applyExtraction(extraction, source, { events: ev.data, recurring: rec.data }, { now, allowedTowns: ENABLED_TOWNS });
    const changed = out.summary.added.length + out.summary.merged.length > 0;
    if (!changed) return out.summary;
    const evChanged = out.summary.added.concat(out.summary.merged).some((x) => x.kind === 'event');
    const recChanged = out.summary.added.concat(out.summary.merged).some((x) => x.kind === 'recurring');
    const msg = `Beküldés: ${out.summary.added.length} új, ${out.summary.merged.length} összevont`;
    if (evChanged) {
      const w = await writeJsonFile(env, dataPath(env, 'events.json'), out.events, ev.sha, msg);
      if (w.conflict) continue;
    }
    if (recChanged) {
      const w = await writeJsonFile(env, dataPath(env, 'recurring.json'), out.recurring, rec.sha, msg);
      if (w.conflict) continue; // Reload and retry; applying the merge again does not create duplicates.
    }
    return out.summary;
  }
  throw new Error('conflict');
}

async function logRejected(env, kind, summary) {
  // Store only event data and the reason; never store submitter information.
  const key = `rej:${new Date().toISOString()}:${randomToken(4)}`;
  await env.STATE.put(key, JSON.stringify({
    at: new Date().toISOString(),
    kind,
    verdict: summary.verdict,
    reason: summary.reason,
    items: summary.rejected.slice(0, 10),
  }), { expirationTtl: 60 * 60 * 24 * 30 });
}

async function submit(request, env) {
  const body = await readBody(request);
  const blocked = await guard(env, request, body, 'submit');
  if (blocked) return blocked;

  const kind = ['photo', 'link', 'text'].includes(body.kind) ? body.kind : null;
  if (!kind) return json({ error: 'Ismeretlen beküldési mód.' }, 400);

  const input = { kind };
  let sourceUrl = null;
  if (kind === 'photo') {
    const mediaType = ['image/jpeg', 'image/png', 'image/webp'].includes(body.mediaType) ? body.mediaType : null;
    if (!mediaType || typeof body.image !== 'string' || body.image.length < 1000) {
      return json({ error: 'Hiányzik vagy hibás a fénykép.' }, 400);
    }
    // Keep the image only in memory for this request; do not persist it.
    input.imageBase64 = body.image;
    input.mediaType = mediaType;
  } else if (kind === 'link') {
    try {
      input.text = await fetchLinkText(String(body.url || ''));
      sourceUrl = new URL(body.url).toString();
      input.sourceUrl = sourceUrl;
    } catch (e) {
      return json({ error: e.userMessage || 'A link nem nyitható meg.' }, 400);
    }
  } else {
    const text = String(body.text || '').trim();
    if (text.length < 20) return json({ error: 'Túl rövid a szöveg.' }, 400);
    input.text = text.slice(0, 10000);
  }

  const extraction = await extractWithAI(input, {
    apiKey: env.ANTHROPIC_API_KEY,
    model: env.AI_MODEL || undefined,
    allowedTowns: ENABLED_TOWNS,
  });
  delete input.imageBase64; // Discard the image immediately.

  const source = {
    type: kind === 'link' ? 'link' : 'submission',
    submissionId: randomToken(6),
    ...(sourceUrl ? { url: sourceUrl } : {}),
  };
  const summary = await saveExtraction(env, extraction, source);
  if (summary.rejected.length && !summary.added.length && !summary.merged.length) {
    await logRejected(env, kind, summary);
  }
  return json({
    ok: summary.added.length + summary.merged.length > 0,
    verdict: summary.verdict,
    reason: summary.reason,
    added: summary.added,
    merged: summary.merged,
    rejected: summary.rejected,
  });
}

// ---------- Reports ----------
async function onePerClient(env, request, scope, id, days) {
  const k = `once:${scope}:${id}:${(await clientKey(env, request)).slice(0, 24)}`;
  if (await env.STATE.get(k)) return false;
  await env.STATE.put(k, '1', { expirationTtl: 86400 * days });
  return true;
}

async function report(request, env) {
  const body = await readBody(request);
  const blocked = await guard(env, request, body, 'report');
  if (blocked) return blocked;
  const id = String(body.id || '').slice(0, 40);
  if (!/^e[0-9a-f]{12}$/.test(id)) return json({ error: 'Hibás azonosító.' }, 400);
  if (!(await onePerClient(env, request, 'report', id, 1))) return json({ ok: true, already: true });

  const result = await updateJsonFile(env, dataPath(env, 'events.json'), async (events) => {
    const r = applyReport(events, id);
    return { data: r.events, changed: !!r.item, result: r.item };
  }, 'Hibajelzés egy programon');
  if (!result) return json({ error: 'A program nem található.' }, 404);
  return json({ ok: true, hidden: !!result.hidden });
}

async function recurringFeedback(request, env) {
  const body = await readBody(request);
  const blocked = await guard(env, request, body, 'feedback');
  if (blocked) return blocked;
  const id = String(body.id || '').slice(0, 40);
  const kind = body.kind === 'active' ? 'active' : body.kind === 'ended' ? 'ended' : null;
  if (!/^r[0-9a-f]{12}$/.test(id) || !kind) return json({ error: 'Hibás kérés.' }, 400);
  if (!(await onePerClient(env, request, `rec-${kind}`, id, 7))) return json({ ok: true, already: true });

  const result = await updateJsonFile(env, dataPath(env, 'recurring.json'), async (items) => {
    const r = applyRecurringFeedback(items, id, kind);
    return { data: r.items, changed: !!r.item, result: r.item };
  }, kind === 'active' ? 'Foglalkozás megerősítve' : 'Foglalkozás megszűntnek jelezve');
  if (!result) return json({ error: 'A foglalkozás nem található.' }, 404);
  return json({ ok: true, hidden: !!result.hidden });
}

// ---------- Subscriptions ----------
const EMAIL_RE = /^[^\s@<>()[\]\\,;:"]{1,64}@[a-z0-9.-]{1,253}\.[a-z]{2,24}$/i;

function cleanPrefs(body) {
  const towns = (Array.isArray(body.towns) ? body.towns : []).filter((t) => ENABLED_TOWNS.includes(t));
  const types = (Array.isArray(body.types) ? body.types : []).filter((t) => eventCategoryIds.includes(t));
  return { towns: towns.length ? towns : [...ENABLED_TOWNS], types, recurring: body.recurring !== false };
}

const subId = (env, email) => hmacHex(env.HMAC_KEY, `sub:${email.toLowerCase()}`).then((h) => h.slice(0, 32));
const sig = (env, purpose, id) => hmacHex(env.HMAC_KEY, `${purpose}:${id}`).then((h) => h.slice(0, 32));

async function links(env, id) {
  const api = env.API_URL.replace(/\/$/, '');
  const site = env.SITE_URL.replace(/\/?$/, '/');
  const us = await sig(env, 'unsub', id);
  const ps = await sig(env, 'prefs', id);
  return {
    unsubscribeUrl: `${api}/api/unsubscribe?u=${id}&s=${us}`,
    // Keep the settings link after # so it is not sent to servers or included in logs.
    prefsUrl: `${site}#beallitasok/${id}/${ps}`,
  };
}

async function subscribe(request, env) {
  const body = await readBody(request);
  const blocked = await guard(env, request, body, 'subscribe');
  if (blocked) return blocked;
  // Always return the same response so subscription status cannot be discovered.
  const generic = json({ ok: true, message: 'Ha a cím helyes, hamarosan kapsz egy megerősítő levelet.' });

  const email = String(body.email || '').trim().toLowerCase();
  if (!EMAIL_RE.test(email) || email.length > 254) return generic;
  if (body.consent !== true) return json({ error: 'A feliratkozáshoz el kell fogadnod az adatkezelési tájékoztatót.' }, 400);

  const id = await subId(env, email);
  if (await env.STATE.get(`sub:${id}`)) {
    const l = await links(env, id);
    await sendOne(env, { to: email, ...alreadySubscribedEmail({ ...l, siteUrl: env.SITE_URL }) });
    return generic;
  }

  const token = randomToken(24);
  const prefsData = cleanPrefs(body);
  await env.STATE.put(`pend:${token}`, await encryptJson(env.EMAIL_ENC_KEY, {
    email, ...prefsData, requestedAt: new Date().toISOString(),
  }), { expirationTtl: 60 * 60 * 48 });

  const confirmUrl = `${env.API_URL.replace(/\/$/, '')}/api/confirm?t=${token}`;
  await sendOne(env, { to: email, ...confirmEmail({ confirmUrl, siteUrl: env.SITE_URL }) });
  return generic;
}

// GET displays a confirmation button so email link scanners cannot confirm on the user's behalf.
// POST performs the actual confirmation.
async function confirmSubscription(request, env, url) {
  const token = (url.searchParams.get('t') || '').replace(/[^0-9a-f]/g, '').slice(0, 64);
  if (request.method === 'GET') {
    return html(`<h1>Feliratkozás megerősítése</h1><p>Kattints a gombra a heti programajánló bekapcsolásához.</p>
      <form method="post" action="/api/confirm?t=${token}"><button style="padding:12px 20px;font-size:16px">Megerősítem</button></form>`);
  }
  if (request.method !== 'POST') return html('<p>Hibás kérés.</p>', 405);
  const enc = token && (await env.STATE.get(`pend:${token}`));
  if (!enc) return html('<h1>A link lejárt vagy már felhasználták.</h1><p>Iratkozz fel újra a weboldalon.</p>', 410);
  const p = await decryptJson(env.EMAIL_ENC_KEY, enc);
  const id = await subId(env, p.email);
  await env.STATE.put(`sub:${id}`, await encryptJson(env.EMAIL_ENC_KEY, {
    email: p.email, towns: p.towns, types: p.types, recurring: p.recurring,
    consentAt: p.requestedAt, confirmedAt: new Date().toISOString(),
  }));
  await env.STATE.delete(`pend:${token}`);
  const l = await links(env, id);
  return html(`<h1>Kész! ✅</h1><p>Minden vasárnap este megkapod a következő hét programjait.</p>
    <p><a href="${escapeHtml(env.SITE_URL)}">Vissza a programokhoz</a> · <a href="${escapeHtml(l.prefsUrl)}">Beállítások</a></p>`);
}

async function checkSig(env, purpose, id, s) {
  if (!/^[0-9a-f]{32}$/.test(id || '') || !/^[0-9a-f]{32}$/.test(s || '')) return false;
  return safeEqual(await sig(env, purpose, id), s, env.HMAC_KEY);
}

async function unsubscribe(request, env, url) {
  const id = url.searchParams.get('u');
  const s = url.searchParams.get('s');
  if (!(await checkSig(env, 'unsub', id, s))) return html('<h1>Érvénytelen leiratkozási link.</h1>', 400);
  if (request.method === 'GET') {
    return html(`<h1>Leiratkozás</h1><p>Biztosan nem kéred tovább a heti programajánlót? Az e-mail címedet véglegesen töröljük.</p>
      <form method="post" action="/api/unsubscribe?u=${id}&s=${s}"><button style="padding:12px 20px;font-size:16px">Leiratkozom</button></form>`);
  }
  // POST handles the button action or an email client's one-click unsubscribe request.
  await env.STATE.delete(`sub:${id}`);
  return html(`<h1>Leiratkoztál.</h1><p>Az e-mail címedet töröltük. <a href="${escapeHtml(env.SITE_URL)}">Vissza a programokhoz</a></p>`);
}

function maskEmail(email) {
  const [u, d] = email.split('@');
  return `${u.slice(0, 2)}${'•'.repeat(Math.max(1, u.length - 2))}@${d}`;
}

async function prefs(request, env, url) {
  if (!(await rateLimit(env, request, 'prefs'))) return json({ error: 'Túl sok kérés.' }, 429);
  const body = request.method === 'POST' ? await readBody(request) : {};
  const id = body.u || url.searchParams.get('u');
  const s = body.s || url.searchParams.get('s');
  if (!(await checkSig(env, 'prefs', id, s))) return json({ error: 'Érvénytelen link.' }, 400);
  const enc = await env.STATE.get(`sub:${id}`);
  if (!enc) return json({ error: 'Ez a feliratkozás már nem létezik.' }, 404);
  const sub = await decryptJson(env.EMAIL_ENC_KEY, enc);
  if (request.method === 'POST') {
    Object.assign(sub, cleanPrefs(body), { updatedAt: new Date().toISOString() });
    await env.STATE.put(`sub:${id}`, await encryptJson(env.EMAIL_ENC_KEY, sub));
  }
  const l = await links(env, id);
  return json({ email: maskEmail(sub.email), towns: sub.towns, types: sub.types, recurring: sub.recurring, unsubscribeUrl: l.unsubscribeUrl });
}

// ---------- Admin endpoints ----------
async function admin(request, env, url) {
  const auth = request.headers.get('Authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (!env.ADMIN_TOKEN || !token || !(await safeEqual(token, env.ADMIN_TOKEN, env.HMAC_KEY))) {
    await new Promise((r) => setTimeout(r, 800)); // Slow down token guessing.
    return json({ error: 'Nincs jogosultság.' }, 401);
  }

  if (request.method === 'POST' && url.pathname === '/api/admin/hide') {
    const body = await readBody(request);
    const isRec = body.kind === 'recurring';
    const id = String(body.id || '');
    const hidden = body.hidden !== false;
    const result = await updateJsonFile(env, dataPath(env, isRec ? 'recurring.json' : 'events.json'), async (list) => {
      const r = adminHide(list, id, hidden);
      return { data: r.list, changed: !!r.item, result: r.item };
    }, hidden ? 'Vészgomb: tétel eltávolítva' : 'Vészgomb: tétel visszaállítva');
    if (!result) return json({ error: 'Nem található.' }, 404);
    return json({ ok: true, item: { id: result.id, title: result.title, hidden: result.hidden } });
  }

  if (request.method === 'GET' && url.pathname === '/api/admin/rejected') {
    const list = await env.STATE.list({ prefix: 'rej:', limit: 200 });
    const items = await Promise.all(list.keys.map(async (k) => JSON.parse((await env.STATE.get(k.name)) || '{}')));
    return json({ items: items.sort((a, b) => String(b.at).localeCompare(String(a.at))) });
  }

  if (request.method === 'GET' && url.pathname === '/api/admin/stats') {
    let count = 0;
    let cursor;
    do {
      const page = await env.STATE.list({ prefix: 'sub:', cursor });
      count += page.keys.length;
      cursor = page.list_complete ? null : page.cursor;
    } while (cursor);
    return json({ subscribers: count }); // Return only the count, never email addresses.
  }

  return json({ error: 'Nincs ilyen végpont.' }, 404);
}

// ---------- Weekly email (Sunday evening) ----------
export async function sendWeekly(env) {
  const today = todayLocal();
  // When run on Sunday, include the following Monday through Sunday.
  const d = new Date(`${today}T12:00:00Z`);
  const daysToMonday = ((8 - d.getUTCDay()) % 7) || 7;
  const from = addDays(today, daysToMonday);
  const to = addDays(from, 6);
  const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString();

  const [ev, rec] = await Promise.all([
    readJsonFile(env, dataPath(env, 'events.json')),
    readJsonFile(env, dataPath(env, 'recurring.json')),
  ]);
  const events = ev.data
    .filter((e) => !e.hidden && !e.removed)
    .filter((e) => (e.endDate || e.date) >= from && e.date <= to)
    .sort((a, b) => (a.date + (a.startTime || '')).localeCompare(b.date + (b.startTime || '')));
  const newRecurring = rec.data.filter((r) => !r.hidden && !r.removed && !r.stale && r.createdAt >= weekAgo);

  const messages = [];
  let cursor;
  do {
    const page = await env.STATE.list({ prefix: 'sub:', cursor });
    for (const k of page.keys) {
      const enc = await env.STATE.get(k.name);
      if (!enc) continue;
      const sub = await decryptJson(env.EMAIL_ENC_KEY, enc);
      const mine = events.filter((e) => sub.towns.includes(e.town) && (!sub.types.length || sub.types.includes(e.category)));
      const myRec = sub.recurring ? newRecurring.filter((r) => sub.towns.includes(r.town)) : [];
      if (!mine.length && !myRec.length) continue; // Do not send empty emails.
      const id = k.name.slice(4);
      const l = await links(env, id);
      messages.push({ to: sub.email, ...weeklyEmail({ events: mine, recurring: myRec, from, to, siteUrl: env.SITE_URL, ...l }) });
    }
    cursor = page.list_complete ? null : page.cursor;
  } while (cursor);

  const sent = messages.length ? await sendBatch(env, messages) : 0;
  console.log(`Heti levél: ${sent} címzett, ${events.length} program.`); // Never log email addresses.
  return sent;
}
