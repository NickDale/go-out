// Tests for the API worker endpoints using in-memory mocks instead of external
// services (GitHub, AI, Turnstile, and Brevo).
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import worker, { sendWeekly } from '../worker/src/index.js';
import { utf8ToB64, b64ToUtf8 } from '../worker/src/util.js';
import { todayLocal, addDays } from '../shared/validate.js';

const ORIGIN = 'https://pelda.github.io';
let files;
let sentMails;
let aiReply;
let kv;

function makeKV() {
  const m = new Map();
  return {
    m,
    async get(k) { return m.has(k) ? m.get(k) : null; },
    async put(k, v) { m.set(k, v); },
    async delete(k) { m.delete(k); },
    async list({ prefix = '' } = {}) {
      return { keys: [...m.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true };
    },
  };
}

const env = () => ({
  GITHUB_REPO: 'pelda/kalocsa-programok', GITHUB_BRANCH: 'main', DATA_PATH: 'site/data',
  ALLOWED_ORIGINS: ORIGIN, SITE_URL: `${ORIGIN}/kalocsa-programok/`, API_URL: 'https://api.pelda.dev',
  SENDER_EMAIL: 'programok@pelda.hu', ANTHROPIC_API_KEY: 'titkos-ai', GITHUB_TOKEN: 'titkos-gh',
  BREVO_API_KEY: 'titkos-brevo', TURNSTILE_SECRET: 'titkos-ts',
  EMAIL_ENC_KEY: Buffer.alloc(32, 7).toString('base64'), HMAC_KEY: 'hmac-titok-123', ADMIN_TOKEN: 'admin-jelszo-hosszu',
  STATE: kv,
});

beforeEach(() => {
  files = { 'site/data/events.json': [], 'site/data/recurring.json': [] };
  sentMails = [];
  kv = makeKV();
  aiReply = null;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (u.startsWith('https://challenges.cloudflare.com')) return Response.json({ success: true });
    if (u.startsWith('https://api.anthropic.com')) {
      return Response.json({ content: [{ type: 'text', text: JSON.stringify(aiReply) }] });
    }
    if (u.startsWith('https://api.brevo.com')) {
      sentMails.push(JSON.parse(init.body));
      return Response.json({ messageId: 'x' });
    }
    if (u.startsWith('https://api.github.com/repos/pelda/kalocsa-programok/contents/')) {
      const path = u.split('/contents/')[1].split('?')[0];
      if (init.method === 'PUT') {
        const b = JSON.parse(init.body);
        files[path] = JSON.parse(b64ToUtf8(b.content));
        return Response.json({});
      }
      if (!(path in files)) return new Response('', { status: 404 });
      return Response.json({ content: utf8ToB64(JSON.stringify(files[path])), sha: 'abc' });
    }
    if (u.startsWith('https://www.kalocsa.hu/')) {
      return new Response('<html><body><h1>Farsangi bál</h1><script>x</script></body></html>', { headers: { 'Content-Type': 'text/html' } });
    }
    throw new Error(`Váratlan kérés: ${u}`);
  };
});

const post = (path, body, headers = {}) => worker.fetch(new Request(`https://api.pelda.dev${path}`, {
  method: 'POST', headers: { Origin: ORIGIN, 'Content-Type': 'application/json', 'CF-Connecting-IP': '1.2.3.4', ...headers }, body: JSON.stringify(body),
}), env(), { waitUntil() {} });

const day = (n) => addDays(todayLocal(), n);

test('Reject requests from untrusted origins', async () => {
  const res = await post('/api/submit', { kind: 'text' }, { Origin: 'https://gonosz.example' });
  assert.equal(res.status, 403);
});

test('Text submission immediately adds an event', async () => {
  aiReply = { verdict: 'ok', reason: '', events: [{ title: 'Jótékonysági koncert', date: day(4), startTime: '18:00', town: 'Kalocsa', category: 'koncert' }], recurring: [] };
  const res = await post('/api/submit', { kind: 'text', text: 'Jótékonysági koncert jövő héten a templomban, mindenkit várunk!', turnstileToken: 't' });
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.equal(body.added.length, 1);
  assert.equal(files['site/data/events.json'].length, 1);
});

test('Photo submission does not persist the image', async () => {
  aiReply = { verdict: 'uncertain', reason: 'homályos', events: [{ title: 'Ovis néptánc bemutató', date: day(6), town: 'Kalocsa' }], recurring: [] };
  const img = 'A'.repeat(5000);
  const res = await post('/api/submit', { kind: 'photo', image: img, mediaType: 'image/jpeg', turnstileToken: 't' });
  const body = await res.json();
  assert.equal(body.added[0].status, 'unconfirmed');
  const everything = JSON.stringify(files) + JSON.stringify([...kv.m.values()]);
  assert.equal(everything.includes(img.slice(0, 200)), false);
});

test('Rejected submissions are logged but not published', async () => {
  aiReply = { verdict: 'reject', reason: 'Termékreklám', events: [{ title: 'Akciós matrac', date: day(2), town: 'Kalocsa' }], recurring: [] };
  const res = await post('/api/submit', { kind: 'text', text: 'Akciós matrac csak most, hívjon most azonnal!', turnstileToken: 't' });
  assert.equal((await res.json()).ok, false);
  assert.equal(files['site/data/events.json'].length, 0);
  assert.equal([...kv.m.keys()].some((k) => k.startsWith('rej:')), true);
});

test('Provide instructions instead of fetching Facebook links', async () => {
  const res = await post('/api/submit', { kind: 'link', url: 'https://www.facebook.com/groups/123', turnstileToken: 't' });
  assert.equal(res.status, 400);
  assert.match((await res.json()).error, /képernyőképet/);
});

test('Links from trusted sites are verified', async () => {
  aiReply = { verdict: 'ok', reason: '', events: [{ title: 'Farsangi bál', date: day(9), town: 'Kalocsa' }], recurring: [] };
  const res = await post('/api/submit', { kind: 'link', url: 'https://www.kalocsa.hu/farsang', turnstileToken: 't' });
  const body = await res.json();
  assert.equal(body.added[0].status, 'verified');
});

test('Submission rate limit is enforced', async () => {
  aiReply = { verdict: 'ok', events: [], recurring: [] };
  let last;
  for (let i = 0; i < 11; i++) last = await post('/api/submit', { kind: 'text', text: 'valami hosszabb szöveg ide, ami elég', turnstileToken: 't' });
  assert.equal(last.status, 429);
});

test('Subscription: encrypted storage, confirmation, weekly email, and unsubscribe', async () => {
  const res = await post('/api/subscribe', { email: 'Anna@Pelda.hu', towns: ['Kalocsa'], types: [], consent: true, turnstileToken: 't' });
  assert.equal(res.status, 200);
  // The address is never stored in plaintext.
  assert.equal([...kv.m.values()].some((v) => v.toLowerCase().includes('anna@pelda.hu')), false);
  const confirmUrl = sentMails[0].htmlContent.match(/https:\/\/api\.pelda\.dev\/api\/confirm\?t=[0-9a-f]+/)[0];

  // GET displays a confirmation button but does not confirm the subscription.
  await worker.fetch(new Request(confirmUrl), env(), {});
  assert.equal([...kv.m.keys()].some((k) => k.startsWith('sub:')), false);
  await worker.fetch(new Request(confirmUrl, { method: 'POST' }), env(), {});
  const subKey = [...kv.m.keys()].find((k) => k.startsWith('sub:'));
  assert.ok(subKey);

  // Return the same response when the address is already subscribed.
  const again = await post('/api/subscribe', { email: 'anna@pelda.hu', consent: true, turnstileToken: 't' });
  assert.equal((await again.json()).message, (await res.clone().json()).message);

  // Weekly email.
  files['site/data/events.json'] = [{ id: 'e000000000001', title: 'Hétfői előadás', date: day(((8 - new Date(`${todayLocal()}T12:00:00Z`).getUTCDay()) % 7) || 7), town: 'Kalocsa', category: 'konyvtar-eloadas', status: 'ok', hidden: false }];
  sentMails = [];
  const n = await sendWeekly(env());
  assert.equal(n, 1);
  assert.equal(sentMails[0].messageVersions[0].to[0].email, 'anna@pelda.hu');
  const unsub = sentMails[0].messageVersions[0].headers['List-Unsubscribe'].slice(1, -1);

  // Reject an invalid signature.
  const bad = await worker.fetch(new Request(unsub.replace(/s=[0-9a-f]+/, `s=${'0'.repeat(32)}`), { method: 'POST' }), env(), {});
  assert.equal(bad.status, 400);
  // One-click unsubscribe removes the address.
  await worker.fetch(new Request(unsub, { method: 'POST' }), env(), {});
  assert.equal([...kv.m.keys()].some((k) => k.startsWith('sub:')), false);
});

test('Count one report per client and hide after reports from three clients', async () => {
  files['site/data/events.json'] = [{ id: 'e0000000000aa', title: 'Gyanús', date: day(3), town: 'Kalocsa', reports: 0, hidden: false }];
  await post('/api/report', { id: 'e0000000000aa', turnstileToken: 't' });
  await post('/api/report', { id: 'e0000000000aa', turnstileToken: 't' });
  assert.equal(files['site/data/events.json'][0].reports, 1);
  await post('/api/report', { id: 'e0000000000aa', turnstileToken: 't' }, { 'CF-Connecting-IP': '5.5.5.5' });
  await post('/api/report', { id: 'e0000000000aa', turnstileToken: 't' }, { 'CF-Connecting-IP': '6.6.6.6' });
  assert.equal(files['site/data/events.json'][0].hidden, true);
});

test('Admin action rejects missing credentials and works with a valid token', async () => {
  files['site/data/events.json'] = [{ id: 'e0000000000bb', title: 'Tréfa', date: day(3), town: 'Kalocsa' }];
  const no = await post('/api/admin/hide', { id: 'e0000000000bb' }, { Authorization: 'Bearer rossz' });
  assert.equal(no.status, 401);
  const yes = await post('/api/admin/hide', { id: 'e0000000000bb' }, { Authorization: 'Bearer admin-jelszo-hosszu' });
  assert.equal(yes.status, 200);
  assert.equal(files['site/data/events.json'][0].hidden, true);
});

test('Responses and data files do not expose secret keys', async () => {
  aiReply = { verdict: 'ok', events: [{ title: 'Koncert', date: day(3), town: 'Kalocsa' }], recurring: [] };
  const res = await post('/api/submit', { kind: 'text', text: 'Koncert jövő héten, mindenkit szeretettel várunk', turnstileToken: 't' });
  const all = (await res.text()) + JSON.stringify(files);
  for (const s of ['titkos-ai', 'titkos-gh', 'titkos-brevo', 'titkos-ts', 'hmac-titok', 'admin-jelszo']) {
    assert.equal(all.includes(s), false, s);
  }
});
