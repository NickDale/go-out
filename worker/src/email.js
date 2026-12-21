// Send email through the Brevo transactional API and build email content.
// Brevo does not store subscriber lists; addresses are encrypted in worker KV storage,
// and Brevo is used only to send messages.

import { escapeHtml } from './util.js';
import { EVENT_CATEGORIES, RECURRING_CATEGORIES, WEEKDAYS } from '../../shared/categories.js';

const BREVO = 'https://api.brevo.com/v3/smtp/email';

function sender(env) {
  return { email: env.SENDER_EMAIL, name: env.SENDER_NAME || 'Kalocsai programok' };
}

export async function sendOne(env, { to, subject, html, text, unsubscribeUrl }, fetchImpl = fetch) {
  const body = {
    sender: sender(env),
    to: [{ email: to }],
    subject,
    htmlContent: html,
    textContent: text,
  };
  if (unsubscribeUrl) {
    body.headers = { 'List-Unsubscribe': `<${unsubscribeUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' };
  }
  const res = await fetchImpl(BREVO, {
    method: 'POST',
    headers: { 'api-key': env.BREVO_API_KEY, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Levélküldési hiba (${res.status}).`);
}

// Send to multiple recipients in one request using messageVersions to avoid worker limits.
export async function sendBatch(env, messages, fetchImpl = fetch) {
  const CHUNK = 100;
  let sent = 0;
  for (let i = 0; i < messages.length; i += CHUNK) {
    const part = messages.slice(i, i + CHUNK);
    const res = await fetchImpl(BREVO, {
      method: 'POST',
      headers: { 'api-key': env.BREVO_API_KEY, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        sender: sender(env),
        subject: part[0].subject,
        htmlContent: part[0].html,
        messageVersions: part.map((m) => ({
          to: [{ email: m.to }],
          subject: m.subject,
          htmlContent: m.html,
          textContent: m.text,
          headers: { 'List-Unsubscribe': `<${m.unsubscribeUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
        })),
      }),
    });
    if (!res.ok) throw new Error(`Levélküldési hiba (${res.status}).`);
    sent += part.length;
  }
  return sent;
}

const wrap = (inner, footer) => `<!doctype html><html lang="hu"><body style="margin:0;background:#f6f3ee;font-family:Arial,Helvetica,sans-serif;color:#222">
<div style="max-width:600px;margin:0 auto;background:#fff;padding:24px">
<h1 style="margin:0 0 4px;font-size:22px;color:#b3261e">Kalocsai programok</h1>
${inner}
<hr style="border:none;border-top:1px solid #eee;margin:24px 0">
<p style="font-size:12px;color:#777">${footer}</p></div></body></html>`;

export function confirmEmail({ confirmUrl, siteUrl }) {
  const subject = 'Erősítsd meg a feliratkozásod – Kalocsai programok';
  const html = wrap(
    `<p>Valaki (remélhetőleg te) feliratkozott a heti programajánlóra ezzel az e-mail címmel.</p>
     <p><a href="${escapeHtml(confirmUrl)}" style="display:inline-block;background:#b3261e;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none">Feliratkozás megerősítése</a></p>
     <p>Ha nem te voltál, nincs teendőd: megerősítés nélkül a címet 48 óra múlva töröljük.</p>`,
    `Nonprofit közösségi szolgáltatás · <a href="${escapeHtml(siteUrl)}">${escapeHtml(siteUrl)}</a>`,
  );
  const text = `Feliratkozás megerősítése: ${confirmUrl}\nHa nem te voltál, nincs teendőd: a címet 48 óra múlva töröljük.`;
  return { subject, html, text };
}

export function alreadySubscribedEmail({ prefsUrl, unsubscribeUrl, siteUrl }) {
  const subject = 'Már fel vagy iratkozva – Kalocsai programok';
  const html = wrap(
    `<p>Ezzel a címmel már van feliratkozás a heti programajánlóra.</p>
     <p><a href="${escapeHtml(prefsUrl)}">Beállítások módosítása</a> · <a href="${escapeHtml(unsubscribeUrl)}">Leiratkozás</a></p>`,
    `Nonprofit közösségi szolgáltatás · <a href="${escapeHtml(siteUrl)}">${escapeHtml(siteUrl)}</a>`,
  );
  return { subject, html, text: `Beállítások: ${prefsUrl}\nLeiratkozás: ${unsubscribeUrl}`, unsubscribeUrl };
}

const catLabel = (id) => EVENT_CATEGORIES.find((c) => c.id === id) || { label: 'Egyéb', icon: '📌' };
const recLabel = (id) => RECURRING_CATEGORIES.find((c) => c.id === id) || { label: 'Egyéb', icon: '📌' };

function fmtDate(iso) {
  const d = new Date(`${iso}T12:00:00Z`);
  const wd = WEEKDAYS[((d.getUTCDay() + 6) % 7) + 1];
  return `${iso.slice(5, 7)}.${iso.slice(8, 10)}. ${wd.toLowerCase()}`;
}

export function weeklyEmail({ events, recurring, from, to, siteUrl, prefsUrl, unsubscribeUrl }) {
  const subject = `Jövő heti programok (${from.slice(5).replace('-', '.')}–${to.slice(5).replace('-', '.')})`;
  const rows = events.map((e) => {
    const c = catLabel(e.category);
    const badge = e.status === 'unconfirmed' ? ' <span style="color:#a15c00;font-size:12px">(nem megerősített)</span>' : '';
    return `<tr><td style="padding:8px 0;border-bottom:1px solid #f0f0f0">
      <div style="font-size:13px;color:#777">${fmtDate(e.date)}${e.startTime ? ` · ${e.startTime}` : ''} · ${escapeHtml(e.town)}${e.venue ? `, ${escapeHtml(e.venue)}` : ''}</div>
      <div style="font-size:16px;font-weight:bold">${c.icon} ${escapeHtml(e.title)}${badge}</div>
      ${e.free === true ? '<div style="font-size:13px;color:#2e7d32">Ingyenes</div>' : ''}
      <div><a href="${escapeHtml(`${siteUrl}#program/${e.id}`)}" style="font-size:13px;color:#b3261e">Részletek</a></div></td></tr>`;
  }).join('');
  const recRows = recurring.map((r) => {
    const c = recLabel(r.category);
    const when = r.schedule.map((s) => `${WEEKDAYS[s.weekday].toLowerCase()}${s.start ? ` ${s.start}` : ''}`).join(', ');
    return `<li>${c.icon} <b>${escapeHtml(r.title)}</b> – ${escapeHtml(r.institution || r.venue || r.town)} (${when})</li>`;
  }).join('');

  const html = wrap(
    `<p style="color:#555">${from} és ${to} között, a kiválasztott beállításaid szerint.</p>
     ${events.length ? `<table style="width:100%;border-collapse:collapse">${rows}</table>` : '<p>Erre a hétre nem találtunk a beállításaidnak megfelelő programot.</p>'}
     ${recurring.length ? `<h2 style="font-size:18px;margin-top:24px">Új rendszeres foglalkozások</h2><ul>${recRows}</ul>` : ''}
     <p><a href="${escapeHtml(siteUrl)}" style="color:#b3261e">Összes program a weboldalon</a></p>`,
    `Ezt a levelet azért kapod, mert feliratkoztál a Kalocsai programok heti ajánlójára.<br>
     <a href="${escapeHtml(prefsUrl)}">Beállítások módosítása</a> · <a href="${escapeHtml(unsubscribeUrl)}">Leiratkozás egy kattintással</a>`,
  );
  const text = [
    subject, '',
    ...events.map((e) => `${fmtDate(e.date)} ${e.startTime || ''} – ${e.title} (${e.town}${e.venue ? `, ${e.venue}` : ''})`),
    '', `Weboldal: ${siteUrl}`, `Beállítások: ${prefsUrl}`, `Leiratkozás: ${unsubscribeUrl}`,
  ].join('\n');
  return { subject, html, text, unsubscribeUrl };
}
