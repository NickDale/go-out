// Admin controls for manually hiding items and reviewing rejected submissions.
// The password stays in memory and is never stored in a cookie or local storage.

const CFG = window.APP_CONFIG || {};
const API = (CFG.apiUrl || '').replace(/\/$/, '');
let token = '';
let items = [];

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('show'); setTimeout(() => t.classList.remove('show'), 3000); }

async function call(path, body) {
  const res = await fetch(`${API}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Hiba');
  return data;
}

async function loadItems() {
  const get = (n) => fetch(`data/${n}?t=${Date.now()}`).then((r) => (r.ok ? r.json() : [])).catch(() => []);
  const [ev, rec] = await Promise.all([get('events.json'), get('recurring.json')]);
  items = [...ev.map((e) => ({ ...e, kind: 'event' })), ...rec.map((r) => ({ ...r, kind: 'recurring' }))];
  draw();
}

function draw() {
  const q = $('#q').value.toLowerCase();
  const list = items.filter((i) => !q || i.title.toLowerCase().includes(q))
    .sort((a, b) => Number(!!a.hidden) - Number(!!b.hidden) || String(a.date || '').localeCompare(String(b.date || '')));
  $('#items').innerHTML = list.length ? list.map((i) => `<div class="panel" style="padding:.8rem;margin-bottom:.5rem">
    <b>${esc(i.title)}</b> <span class="badge">${i.kind === 'event' ? esc(i.date) : 'rendszeres'}</span>
    ${i.hidden ? `<span class="badge warn">Rejtett${i.hiddenReason ? `: ${esc(i.hiddenReason)}` : ''}</span>` : ''}
    ${i.status === 'unconfirmed' ? '<span class="badge warn">Nem megerősített</span>' : ''}
    ${i.reports ? `<span class="badge">${i.reports} jelzés</span>` : ''}
    <div class="btn-row" style="margin-top:.5rem">
      <button class="btn ${i.hidden ? 'ghost' : ''}" data-id="${esc(i.id)}" data-kind="${i.kind}" data-hide="${!i.hidden}">${i.hidden ? 'Visszaállítás' : '🛑 Eltávolítás'}</button>
    </div></div>`).join('') : '<p class="empty">Nincs találat.</p>';
}

$('#items').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-id]');
  if (!b) return;
  const hide = b.dataset.hide === 'true';
  if (hide && !confirm('Biztosan eltávolítod ezt a tételt? (Később visszaállítható.)')) return;
  b.disabled = true;
  try {
    await call('/api/admin/hide', { id: b.dataset.id, kind: b.dataset.kind, hidden: hide });
    toast(hide ? 'Eltávolítva. Az oldalon 1-2 percen belül eltűnik.' : 'Visszaállítva.');
    const it = items.find((x) => x.id === b.dataset.id);
    if (it) it.hidden = hide;
    draw();
  } catch (err) {
    toast(err.message);
    b.disabled = false;
  }
});

$('#q').addEventListener('input', draw);

$('#login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  token = $('#token').value;
  $('#token').value = '';
  try {
    const [stats, rej] = await Promise.all([call('/api/admin/stats'), call('/api/admin/rejected')]);
    $('#login').hidden = true;
    $('#panel').hidden = false;
    $('#stats').textContent = `Feliratkozók száma: ${stats.subscribers}`;
    $('#rejected').innerHTML = rej.items.length ? rej.items.map((r) => `<div class="panel" style="padding:.8rem;margin-bottom:.5rem">
      <span class="badge">${esc(new Date(r.at).toLocaleString('hu-HU'))}</span> <span class="badge">${esc(r.kind)}</span>
      <p style="margin:.4rem 0"><b>Indoklás:</b> ${esc(r.reason || '–')}</p>
      <ul>${(r.items || []).map((x) => `<li>${esc(x.title)} – ${esc((x.errors || []).join(' '))}</li>`).join('')}</ul></div>`).join('') : '<p class="empty">Nincs elutasított beküldés.</p>';
    await loadItems();
  } catch (err) {
    token = '';
    toast(err.message === 'Nincs jogosultság.' ? 'Hibás jelszó.' : err.message);
  }
});

$('#logout').addEventListener('click', () => { token = ''; location.reload(); });
