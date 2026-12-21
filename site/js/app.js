// Kalocsa events: complete website behavior, without a framework for fast loading.
// Security: all displayed data is escaped; no secret keys are included in this code.

import {
  EVENT_CATEGORIES, RECURRING_CATEGORIES, AGE_GROUPS, ENABLED_TOWNS, WEEKDAYS,
} from '../shared/categories.js';
import { icon } from './icons.js';
import { DONATE_URL } from './links.js';
import { createEventMap, groupByVenue } from './map.js';
import { eventTheme, recurringTheme } from './theme.js';
import { directionsUrl } from './venues.js';

const CFG = window.APP_CONFIG || {};
const DEMO = !CFG.apiUrl;
const API = (CFG.apiUrl || '').replace(/\/$/, '');
const TZ = 'Europe/Budapest';
const MONTHS = ['január', 'február', 'március', 'április', 'május', 'június', 'július', 'augusztus', 'szeptember', 'október', 'november', 'december'];

const state = {
  events: [],
  recurring: [],
  loaded: false,
  f: { when: 'all', cats: new Set(), age: '', free: false, q: '', town: '' },
  r: { ages: new Set(), cat: '', day: 0, q: '', mode: 'inst' },
  submitMethod: 'photo',
};
// Presentation-only state of the events page: list/map view, day picked in the week strip, map selection.
const ui = { view: 'list', day: '', venue: null, index: 0 };

// ---------- Utilities ----------
const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: TZ }).format(new Date());
function addDays(iso, n) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const isoWeekday = (iso) => ((new Date(`${iso}T12:00:00Z`).getUTCDay() + 6) % 7) + 1; // 1 = Monday
const cat = (id) => EVENT_CATEGORIES.find((c) => c.id === id) || EVENT_CATEGORIES.at(-1);
const rcat = (id) => RECURRING_CATEGORIES.find((c) => c.id === id) || RECURRING_CATEGORIES.at(-1);
const ageLabel = (id) => AGE_GROUPS.find((a) => a.id === id)?.label || id;

function fmtDay(iso) {
  const t = today();
  const label = `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}.`;
  const wd = WEEKDAYS[isoWeekday(iso)];
  if (iso === t) return { main: 'Ma', sub: `${label}, ${wd.toLowerCase()}` };
  if (iso === addDays(t, 1)) return { main: 'Holnap', sub: `${label}, ${wd.toLowerCase()}` };
  return { main: `${wd}, ${label}`, sub: '' };
}
const shortDate = (iso) => `${MONTHS[Number(iso.slice(5, 7)) - 1].slice(0, 3)}. ${Number(iso.slice(8, 10))}.`;

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove('show'), 3200);
}

const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* Storage may be unavailable in private browsing. */ } },
};

// ---------- Data ----------
async function loadData() {
  const get = async (name) => {
    try {
      const res = await fetch(`data/${name}?v=${Date.now().toString(36).slice(0, -3)}`);
      return res.ok ? res.json() : [];
    } catch {
      return [];
    }
  };
  const [events, recurring] = await Promise.all([get('events.json'), get('recurring.json')]);
  const t = today();
  state.events = events
    .filter((e) => !e.hidden && !e.removed && (e.endDate || e.date) >= t)
    .sort((a, b) => (a.date + (a.startTime || '99')).localeCompare(b.date + (b.startTime || '99')));
  state.recurring = recurring.filter((r) => !r.hidden && !r.removed && (!r.seasonTo || r.seasonTo >= t));
  state.loaded = true;
}

// ---------- API ----------
async function api(path, body, method = 'POST') {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: method === 'POST' ? { 'Content-Type': 'application/json' } : {},
    body: method === 'POST' ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Hiba történt, próbáld újra.');
  return data;
}

// Bot protection (Cloudflare Turnstile); skipped in demo mode.
let turnstileLoading;
function loadTurnstile() {
  if (DEMO || !CFG.turnstileSiteKey) return Promise.resolve(null);
  if (!turnstileLoading) {
    turnstileLoading = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      s.async = true;
      s.onload = () => resolve(window.turnstile);
      s.onerror = () => reject(new Error('A robotszűrő nem töltődött be.'));
      document.head.appendChild(s);
    });
  }
  return turnstileLoading;
}
function mountTurnstile(container) {
  const holder = { token: DEMO ? 'demo' : null, widget: null };
  if (DEMO) return holder;
  loadTurnstile().then((ts) => {
    if (!ts || !container.isConnected) return;
    holder.widget = ts.render(container, {
      sitekey: CFG.turnstileSiteKey,
      language: 'hu',
      callback: (t) => { holder.token = t; },
      'expired-callback': () => { holder.token = null; },
    });
  }).catch(() => { container.innerHTML = '<p class="hint">A robotszűrő nem töltődött be. Frissítsd az oldalt.</p>'; });
  holder.reset = () => { if (holder.widget != null && window.turnstile) { window.turnstile.reset(holder.widget); holder.token = null; } };
  return holder;
}
function needToken(holder) {
  if (holder.token) return holder.token;
  throw new Error('Várj egy pillanatot, amíg a robotszűrő ellenőriz (vagy pipáld ki).');
}

// ---------- Routing ----------
const routes = {
  programok: renderEvents,
  program: (id) => { renderEvents(); openEvent(id); },
  rendszeres: renderRecurring,
  foglalkozas: (id) => { renderRecurring(); openRecurring(id); },
  bekuldes: renderSubmit,
  ertesites: renderSubscribe,
  beallitasok: renderPrefs,
  adatvedelem: renderPrivacy,
  rolunk: renderAbout,
  bemutatkozas: renderIntro,
};

function route() {
  const [name, ...args] = location.hash.replace(/^#/, '').split('/');
  const key = routes[name] ? name : 'programok';
  const navKey = { program: 'programok', foglalkozas: 'rendszeres', beallitasok: 'ertesites' }[key] || key;
  document.querySelectorAll('[data-nav]').forEach((a) => {
    if (a.dataset.nav === navKey) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  const sheet = $('#sheet');
  if (sheet.open && !['program', 'foglalkozas'].includes(key)) sheet.close();
  const prev = route.last;
  route.last = key;
  routes[key](...args);
  if (prev && prev !== key && !['program', 'foglalkozas'].includes(key)) window.scrollTo(0, 0);
}

// ---------- EVENTS ----------
function weekRange(kind) {
  const t = today();
  const wd = isoWeekday(t);
  switch (kind) {
    case 'today': return [t, t];
    case 'tomorrow': return [addDays(t, 1), addDays(t, 1)];
    case 'weekend': return wd === 7 ? [t, t] : [addDays(t, 6 - wd), addDays(t, 7 - wd)];
    case 'thisweek': return [t, addDays(t, 7 - wd)];
    case 'nextweek': return [addDays(t, 8 - wd), addDays(t, 14 - wd)];
    default: return [t, '9999-12-31'];
  }
}

function filteredEvents() {
  const { when, cats, age, free, q, town } = state.f;
  const [from, to] = weekRange(when);
  const nq = norm(q.trim());
  return state.events.filter((e) => {
    if (e.date > to || (e.endDate || e.date) < from) return false;
    if (cats.size && !cats.has(e.category)) return false;
    if (age && !(e.ageGroups || []).includes(age)) return false;
    if (free && e.free !== true) return false;
    if (town && e.town !== town) return false;
    if (nq && !norm(`${e.title} ${e.venue || ''} ${e.description || ''} ${e.organizer || ''}`).includes(nq)) return false;
    return true;
  }).map((e) => ({ ...e, showDate: e.date < from ? from : e.date }));
}

function statusBadges(item, { recurring = false } = {}) {
  const b = [];
  if (item.status === 'verified') b.push(`<span class="badge ok" title="Hivatalos forrásból vagy több független beküldésből">${icon('check', 12)}Megerősített</span>`);
  else if (item.status === 'unconfirmed') b.push('<span class="badge warn" title="Az automatikus ellenőrzés nem volt biztos benne">Nem megerősített</span>');
  else if ((item.sources || []).length >= 2) b.push(`<span class="badge">${item.sources.length} forrás erősíti</span>`);
  if (recurring && item.stale) b.push('<span class="badge warn">Lehet, hogy már nem aktuális</span>');
  if (item.free === true) b.push('<span class="badge free">Ingyenes</span>');
  return b.join('');
}

function eventCard(e) {
  const c = cat(e.category);
  const theme = eventTheme(e.category);
  const multi = e.endDate && e.endDate !== e.date;
  const when = multi
    ? `${shortDate(e.date)}<small>– ${shortDate(e.endDate)}</small>`
    : (e.startTime ? `${esc(e.startTime)}${e.endTime ? `<small>–${esc(e.endTime)}</small>` : ''}` : 'Egész<small>nap</small>');
  const ages = (e.ageGroups || []).map((a) => `<span class="badge">${esc(ageLabel(a))}</span>`).join('');
  return `<button class="card ${theme.cls}" type="button" data-event="${esc(e.id)}">
    <span class="when${multi ? ' multi' : ''}">${when}</span>
    <span class="card-body">
      <span class="card-title">${esc(e.title)}</span>
      <span class="meta">${esc(c.label)}${e.venue ? ` · ${esc(e.venue)}` : ''}${ENABLED_TOWNS.length > 1 ? ` · ${esc(e.town)}` : ''}</span>
      <span class="badges">${ages}${statusBadges(e)}</span>
    </span>
  </button>`;
}

const WHEN_OPTIONS = [['today', 'Ma'], ['tomorrow', 'Holnap'], ['weekend', 'Hétvége'], ['thisweek', 'Ezen a héten'], ['nextweek', 'Jövő héten']];
const DAY_LETTERS = ['', 'H', 'K', 'Sze', 'Cs', 'P', 'Sz', 'V'];
const wideScreen = window.matchMedia('(min-width: 1024px)');
let eventMap = null; // Promise of the map belonging to the current events page.

const categoryChips = () => EVENT_CATEGORIES.map((c) => `<button type="button" class="chip cat ${eventTheme(c.id).cls}" data-cat="${c.id}" aria-pressed="false"><span class="dot" aria-hidden="true"></span>${esc(c.label)}</button>`).join('');

function filterPanelHtml() {
  return `<div id="filter-panel" class="filter-panel">
      <div class="filter-head">
        <h2 id="filter-title">Szűrők</h2>
        <button type="button" class="text-btn" id="ev-reset">Törlés</button>
      </div>
      <fieldset>
        <legend>Mikor?</legend>
        <div class="when-grid">
          ${WHEN_OPTIONS.map(([k, l]) => `<button type="button" data-when="${k}" aria-pressed="false">${l}</button>`).join('')}
          <button type="button" id="ev-date-toggle" aria-pressed="false" aria-expanded="false" aria-controls="ev-date">Dátum…</button>
        </div>
        <input type="date" id="ev-date" class="input" aria-label="Dátum" hidden>
      </fieldset>
      <fieldset>
        <legend>Kategória</legend>
        <div class="chips wrap">${EVENT_CATEGORIES.map((c) => `<button type="button" class="chip pick ${eventTheme(c.id).cls}" data-cat="${c.id}" aria-pressed="false"><span class="dot" aria-hidden="true"></span>${icon('check', 16)}${esc(c.label)}</button>`).join('')}</div>
      </fieldset>
      ${ENABLED_TOWNS.length > 1 ? `<fieldset><legend>Település</legend><select id="ev-town" class="compact" aria-label="Település"><option value="">Minden település</option>${ENABLED_TOWNS.map((t) => `<option>${esc(t)}</option>`).join('')}</select></fieldset>` : ''}
      <fieldset>
        <legend>Korosztály</legend>
        <div class="chips wrap">${[{ id: '', label: 'Mindenki' }, ...AGE_GROUPS].map((a) => `<button type="button" class="chip" data-ev-age="${a.id}" aria-pressed="false">${esc(a.label)}</button>`).join('')}</div>
      </fieldset>
      <label class="switch-row">
        <span><b>Csak ingyenes</b><small id="ev-free-hint">Belépődíj nélküli programok</small></span>
        <input id="ev-free" type="checkbox" role="switch" aria-label="Csak ingyenes" aria-describedby="ev-free-hint">
      </label>
    </div>`;
}

function eventsPageHtml() {
  return `<section id="ev-page" class="ev-page">
      <aside class="ev-side" id="filter-side" aria-label="Szűrők"></aside>
      <div class="ev-main">
        <div class="ev-head">
          <h1><span id="ev-month"></span><span class="sr-only"> – programok Kalocsán</span></h1>
          <label class="search" id="ev-search">${icon('search')}<input id="ev-q" type="search" placeholder="Keresés: pl. koncert, könyvtár" aria-label="Keresés a programok között"></label>
        </div>
        <div class="week" id="ev-week" role="group" aria-label="Válassz napot"></div>
        <div class="ev-controls">
          <div class="ev-toolbar">
            <button type="button" class="chip outline filter-btn" id="filter-open" aria-haspopup="dialog">${icon('list-filter', 18)}<span id="filter-label">Szűrők</span></button>
            <div id="ev-count" class="result-count" aria-live="polite"></div>
            <div class="segmented" role="group" aria-label="Nézet">
              <button type="button" data-view="list" aria-pressed="true">Lista</button>
              <button type="button" data-view="map" aria-pressed="false">Térkép</button>
            </div>
          </div>
          <div class="chips ev-cats" role="group" aria-label="Program típusa">
            <button type="button" class="chip" data-cat-all aria-pressed="true">Mind</button>
            ${EVENT_CATEGORIES.map((c) => `<button type="button" class="chip cat ${eventTheme(c.id).cls}" data-cat="${c.id}" aria-pressed="false"><span class="dot" aria-hidden="true"></span>${esc(c.label)}</button>`).join('')}
          </div>
          <div class="chips map-quick" role="group" aria-label="Gyorsszűrők">
            <button type="button" class="chip" data-quick="today" aria-pressed="false">Ma</button>
            <button type="button" class="chip" data-quick="weekend" aria-pressed="false">Hétvégén</button>
            <button type="button" class="chip" data-quick="free" aria-pressed="false">Ingyenes</button>
            <button type="button" class="chip" data-quick="day" aria-pressed="true" hidden></button>
          </div>
        </div>
        <div class="map-wrap" id="ev-map-wrap" hidden>
          <div id="ev-map" class="map" role="region" aria-label="Programok térképe"></div>
          <p class="map-note" id="ev-map-note" hidden></p>
          <div id="ev-map-card" aria-live="polite"></div>
        </div>
        <div id="ev-list" class="ev-list"></div>
      </div>
      <dialog id="filter-dialog" class="sheet filter-sheet" aria-labelledby="filter-title">
        <button type="button" class="sheet-handle" data-close-filters aria-label="Szűrők bezárása"></button>
        <div id="filter-slot">${filterPanelHtml()}</div>
        <div class="filter-foot"><button type="button" class="btn block" id="filter-apply" data-close-filters></button></div>
      </dialog>
    </section>`;
}

function renderEvents() {
  const view = $('#view');
  if (!view.querySelector('#ev-page')) {
    eventMap?.then((m) => m?.destroy()).catch(() => {});
    eventMap = null;
    ui.venue = null;
    view.innerHTML = eventsPageHtml();
    $('#ev-q').addEventListener('input', (e) => { state.f.q = e.target.value; drawEvents(); });
    const setWhen = (when) => { ui.day = ''; state.f.when = when; $('#ev-date').hidden = true; drawEvents(); };
    view.querySelectorAll('[data-when]').forEach((b) => b.addEventListener('click', () => {
      setWhen(b.getAttribute('aria-pressed') === 'true' ? 'all' : b.dataset.when);
    }));
    const pickDay = (day) => { state.f.when = 'all'; ui.day = day; drawEvents(); };
    const dateInput = $('#ev-date');
    dateInput.min = today();
    $('#ev-date-toggle').addEventListener('click', () => {
      if (ui.day) { setWhen('all'); return; }
      dateInput.hidden = !dateInput.hidden;
      $('#ev-date-toggle').setAttribute('aria-expanded', String(!dateInput.hidden));
      if (!dateInput.hidden) dateInput.focus();
    });
    dateInput.addEventListener('change', () => {
      if (dateInput.value >= today()) pickDay(dateInput.value);
      else if (ui.day) setWhen('all');
    });
    view.querySelectorAll('[data-cat]').forEach((b) => b.addEventListener('click', () => {
      const id = b.dataset.cat;
      if (state.f.cats.has(id)) state.f.cats.delete(id); else state.f.cats.add(id);
      drawEvents();
    }));
    $('[data-cat-all]').addEventListener('click', () => { state.f.cats.clear(); drawEvents(); });
    view.querySelectorAll('[data-ev-age]').forEach((b) => b.addEventListener('click', () => {
      state.f.age = state.f.age === b.dataset.evAge ? '' : b.dataset.evAge;
      drawEvents();
    }));
    $('#ev-free').addEventListener('change', (e) => { state.f.free = e.target.checked; drawEvents(); });
    $('#ev-town')?.addEventListener('change', (e) => { state.f.town = e.target.value; drawEvents(); });
    $('#ev-list').addEventListener('click', (e) => {
      const card = e.target.closest('[data-event]');
      if (card) location.hash = `program/${card.dataset.event}`;
    });
    $('#ev-week').addEventListener('click', (e) => {
      const day = e.target.closest('[data-pick-day]')?.dataset.pickDay;
      if (!day) return;
      if (day === selectedDay()) { setWhen('all'); return; }
      // Today and tomorrow use the existing period filter; other days narrow the full list.
      if (day === today()) setWhen('today');
      else if (day === addDays(today(), 1)) setWhen('tomorrow');
      else pickDay(day);
    });
    view.querySelectorAll('[data-quick]').forEach((b) => b.addEventListener('click', () => {
      const k = b.dataset.quick;
      if (k === 'free') { state.f.free = !state.f.free; $('#ev-free').checked = state.f.free; drawEvents(); }
      else if (k === 'day' || state.f.when === k) setWhen('all');
      else setWhen(k);
    }));
    $('#ev-reset').addEventListener('click', () => {
      state.f.cats.clear();
      state.f.age = '';
      state.f.free = $('#ev-free').checked = false;
      if ($('#ev-town')) state.f.town = $('#ev-town').value = '';
      setWhen('all');
    });
    view.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => {
      if (ui.view === b.dataset.view) return;
      ui.view = b.dataset.view;
      $('#ev-search').classList.toggle('open', !!state.f.q);
      window.scrollTo(0, 0);
      placeFilters();
      drawEvents();
    }));
    $('#filter-open').addEventListener('click', () => { $('#filter-dialog').showModal(); $('#filter-slot').scrollTop = 0; });
    $('#filter-dialog').addEventListener('click', (e) => {
      if (e.target.id === 'filter-dialog' || e.target.closest('[data-close-filters]')) $('#filter-dialog').close();
    });
    $('#ev-map-card').addEventListener('click', (e) => {
      const step = e.target.closest('[data-step]')?.dataset.step;
      if (step) { ui.index += Number(step); drawMapCard(); $(`#ev-map-card [data-step="${step}"]`)?.focus(); }
      if (e.target.closest('[data-close-card]')) selectVenue(null);
    });
    $('#ev-q').value = state.f.q;
    $('#ev-search').classList.toggle('open', !!state.f.q);
    $('#ev-free').checked = state.f.free;
    placeFilters();
  }
  drawEvents();
}

// The filter controls sit in the sidebar of the wide list view and in a sheet otherwise.
function placeFilters() {
  if (!$('#ev-page')) return;
  const inSidebar = wideScreen.matches && ui.view === 'list';
  $(inSidebar ? '#filter-side' : '#filter-slot').append($('#filter-panel'));
  if (inSidebar && $('#filter-dialog').open) $('#filter-dialog').close();
}

function selectedDay() {
  if (ui.day) return ui.day;
  if (state.f.when === 'today') return today();
  return state.f.when === 'tomorrow' ? addDays(today(), 1) : '';
}

const isOnDay = (e, day) => e.date <= day && (e.endDate || e.date) >= day;

function visibleEvents() {
  const items = filteredEvents();
  return ui.day ? items.filter((e) => isOnDay(e, ui.day)).map((e) => ({ ...e, showDate: ui.day })) : items;
}

function drawFilterState() {
  const press = (sel, on) => document.querySelectorAll(sel).forEach((b) => b.setAttribute('aria-pressed', String(on(b))));
  const { when, cats, age, free, town } = state.f;
  press('[data-when]', (b) => !ui.day && b.dataset.when === when);
  press('[data-ev-age]', (b) => b.dataset.evAge === age);
  press('[data-cat]', (b) => cats.has(b.dataset.cat));
  press('[data-cat-all]', () => !cats.size);
  press('[data-view]', (b) => b.dataset.view === ui.view);
  press('[data-quick]', (b) => ({ free, day: true })[b.dataset.quick] ?? (!ui.day && when === b.dataset.quick));
  const dayChip = $('[data-quick="day"]');
  dayChip.hidden = !ui.day;
  dayChip.innerHTML = ui.day ? `${shortDate(ui.day)}${icon('x', 16)}<span class="sr-only">nap szűrésének törlése</span>` : '';
  const active = cats.size + [ui.day || when !== 'all', age, free, town].filter(Boolean).length;
  $('#filter-label').textContent = active ? `Szűrők · ${active}` : 'Szűrők';
  $('#filter-open').classList.toggle('active', active > 0);
  $('#ev-reset').disabled = !active;

  const dateToggle = $('#ev-date-toggle');
  dateToggle.setAttribute('aria-pressed', String(!!ui.day));
  dateToggle.textContent = ui.day ? shortDate(ui.day) : 'Dátum…';
  $('#ev-date').value = ui.day;
  if (ui.day) $('#ev-date').hidden = false;
  dateToggle.setAttribute('aria-expanded', String(!$('#ev-date').hidden));
  const month = MONTHS[Number((selectedDay() || today()).slice(5, 7)) - 1];
  $('#ev-month').textContent = month[0].toUpperCase() + month.slice(1);

  const week = $('#ev-week');
  const focused = week.contains(document.activeElement) ? document.activeElement.dataset.pickDay : '';
  week.innerHTML = Array.from({ length: 7 }, (_, i) => {
    const day = addDays(today(), i);
    const n = state.events.filter((e) => isOnDay(e, day)).length;
    const wd = isoWeekday(day);
    return `<button type="button" class="day" data-pick-day="${day}" aria-pressed="${day === selectedDay()}" aria-label="${MONTHS[Number(day.slice(5, 7)) - 1]} ${Number(day.slice(8, 10))}., ${WEEKDAYS[wd].toLowerCase()}, ${n ? `${n} program` : 'nincs program'}">
      <span>${DAY_LETTERS[wd]}</span><b>${Number(day.slice(8, 10))}</b><i class="${n ? 'has' : ''}"></i></button>`;
  }).join('');
  if (focused) $(`[data-pick-day="${focused}"]`)?.focus();
}

function dayHeading(day) {
  const d = fmtDay(day);
  const [main, sub] = d.sub ? [d.main, d.sub] : d.main.split(', ');
  return `<h2 class="day-head">${esc(main)} <small>· ${esc(sub)}</small></h2>`;
}

function drawEvents() {
  drawFilterState();
  const isMap = ui.view === 'map';
  $('#ev-page').classList.toggle('is-map', isMap);
  $('#ev-map-wrap').hidden = !isMap;
  const list = $('#ev-list');
  if (!state.loaded) { list.innerHTML = '<p class="empty">Betöltés…</p>'; if (isMap) drawMap([]); return; }
  const items = visibleEvents().sort((a, b) => (a.showDate + (a.startTime || '99')).localeCompare(b.showDate + (b.startTime || '99')));
  $('#ev-count').textContent = `${items.length} program`;
  $('#filter-apply').textContent = `${items.length} program mutatása`;
  if (isMap) drawMap(items);
  if (!items.length) {
    list.innerHTML = `<div class="empty"><b>Nincs a szűrésnek megfelelő program.</b>
      Próbálj másik időszakot vagy típust – vagy ha tudsz egy programról, <a href="#bekuldes">küldd be</a>!</div>`;
    return;
  }
  const groups = new Map();
  for (const e of items) {
    if (!groups.has(e.showDate)) groups.set(e.showDate, []);
    groups.get(e.showDate).push(e);
  }
  list.innerHTML = [...groups].map(([day, evs]) => `<section class="day-group${evs.length > 1 ? ' wide' : ''}">${dayHeading(day)}<div class="cards">${evs.map(eventCard).join('')}</div></section>`).join('');
}

// ---------- Map view ----------
let mapGroups = [];

function sizeMap() {
  const wrap = $('#ev-map-wrap');
  if (!wrap || wrap.hidden) return;
  $('#ev-page').style.setProperty('--map-top', `${Math.round(wrap.getBoundingClientRect().top + window.scrollY)}px`);
  eventMap?.then((m) => m?.resize()).catch(() => {});
}

function drawMap(items) {
  const { groups, unknown } = groupByVenue(items);
  mapGroups = groups;
  if (!groups.some((g) => g.key === ui.venue)) { ui.venue = null; ui.index = 0; }
  const note = $('#ev-map-note');
  const text = !state.loaded ? '' : !items.length ? 'Nincs a szűrésnek megfelelő program.'
    : unknown.length ? `${unknown.length} program helyszíne nincs a térképen, a listában megtalálod.` : '';
  note.textContent = text;
  note.hidden = !text;
  sizeMap();
  const container = $('#ev-map');
  eventMap ??= createEventMap(container, {
    markerInfo: (g) => ({
      cls: eventTheme(g.events[0].category).cls,
      label: g.events.length > 1 ? `${g.events[0].venue}: ${g.events.length} program` : `${g.events[0].title}, ${g.events[0].venue}`,
    }),
    onSelect: selectVenue,
  });
  eventMap.then((m) => {
    if (!m || !container.isConnected) return;
    m.draw(mapGroups, ui.venue);
    m.reveal(mapGroups);
  }).catch(() => {
    if (container.isConnected) container.innerHTML = '<p class="empty">A térkép most nem tölthető be. A programokat a listában megtalálod.</p>';
    eventMap = null;
  });
  drawMapCard();
}

function selectVenue(key) {
  ui.venue = key;
  ui.index = 0;
  drawMapCard();
  eventMap?.then((m) => {
    m?.draw(mapGroups, ui.venue);
    const group = mapGroups.find((g) => g.key === key);
    if (group) m?.panTo(group);
  }).catch(() => {});
}

function drawMapCard() {
  const group = mapGroups.find((g) => g.key === ui.venue);
  $('#ev-map-wrap').classList.toggle('has-card', !!group);
  if (!group) { $('#ev-map-card').innerHTML = ''; return; }
  const n = group.events.length;
  ui.index = (ui.index + n) % n;
  const e = group.events[ui.index];
  $('#ev-map-card').innerHTML = `<article class="map-card ${eventTheme(e.category).cls}">
    <button type="button" class="icon-btn map-card-close" data-close-card aria-label="Bezárás">${icon('x')}</button>
    <div class="map-card-main">
      <div class="date-block"><span>${esc(WEEKDAYS[isoWeekday(e.showDate)].slice(0, 3).toUpperCase())}</span><b>${Number(e.showDate.slice(8, 10))}</b></div>
      <div><h2>${esc(e.title)}</h2><p class="meta">${e.startTime ? `${esc(e.startTime)} · ` : ''}${esc(e.venue)}</p></div>
    </div>
    ${n > 1 ? `<div class="map-card-pager">
      <button type="button" class="icon-btn" data-step="-1" aria-label="Előző program">${icon('chevron-left')}</button>
      <span>${ui.index + 1} / ${n} program itt</span>
      <button type="button" class="icon-btn" data-step="1" aria-label="Következő program">${icon('chevron-right')}</button></div>` : ''}
    <div class="map-card-actions">
      <a class="btn" href="#program/${esc(e.id)}">Részletek</a>
      <a class="btn soft" href="${esc(directionsUrl(group.venue))}" target="_blank" rel="noopener">${icon('navigation', 18)}Útvonal</a>
    </div>
  </article>`;
}

// Header search button: go to a page with search if needed, then focus its field.
function focusSearch() {
  if (!$('#ev-page') && !$('#rec-page')) { history.pushState(null, '', '#programok'); route(); }
  const box = $('#ev-search');
  if (box?.classList.contains('open') && !state.f.q) { box.classList.remove('open'); sizeMap(); if (box.offsetParent === null) return; }
  box?.classList.add('open');
  sizeMap();
  $('#ev-q, #rec-q').focus();
}

// ---------- Event details ----------
function openSheet(html) {
  $('#sheet-body').innerHTML = html;
  const sheet = $('#sheet');
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = 0;
}

function sourcesHtml(item) {
  const srcs = item.sources || [];
  const links = srcs.filter((s) => s.url).map((s) => `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer nofollow">${esc(new URL(s.url).hostname.replace(/^www\./, ''))}</a>`);
  const subs = srcs.filter((s) => s.type === 'submission').length;
  const parts = [];
  if (srcs.some((s) => s.type === 'official')) parts.push(`intézményi oldal (${srcs.filter((s) => s.type === 'official').map((s) => esc(s.name || '')).join(', ')})`);
  if (links.length) parts.push(`link: ${links.join(', ')}`);
  if (subs) parts.push(`${subs} lakossági beküldés (fotó vagy szöveg)`);
  return `<div class="sources"><b>Honnan tudjuk?</b> ${parts.join(' · ') || '–'}.<br>
    Az adatokat automatikusan dolgozzuk fel; indulás előtt érdemes a szervezőnél is ellenőrizni.</div>`;
}

function openEvent(id) {
  const e = state.events.find((x) => x.id === id);
  if (!e) {
    if (state.loaded) { toast('Ez a program már nem elérhető.'); history.replaceState(null, '', '#programok'); }
    return;
  }
  const c = cat(e.category);
  const date = e.endDate && e.endDate !== e.date ? `${fmtDay(e.date).main} – ${fmtDay(e.endDate).main}` : `${fmtDay(e.date).main}${fmtDay(e.date).sub ? ` (${fmtDay(e.date).sub})` : ''}`;
  openSheet(`
    <p class="cat-label ${eventTheme(e.category).cls}">${icon(eventTheme(e.category).icon, 16)}${esc(c.label)}</p>
    <h2 id="sheet-title">${esc(e.title)}</h2>
    <div class="badges">${statusBadges(e)}</div>
    ${e.status === 'unconfirmed' ? '<div class="notice warn">Ezt a programot lakossági beküldésből vettük fel, és az automatikus ellenőrzés nem volt teljesen biztos benne. Indulás előtt érdemes ellenőrizni.</div>' : ''}
    <ul class="facts">
      <li><span>${icon('calendar')}</span><span>${esc(date)}</span></li>
      ${e.startTime ? `<li><span>${icon('clock')}</span><span>${esc(e.startTime)}${e.endTime ? ` – ${esc(e.endTime)}` : ''}</span></li>` : ''}
      <li><span>${icon('map-pin')}</span><span>${e.venue ? `${esc(e.venue)}, ` : ''}${esc(e.town)}</span></li>
      ${e.free === true ? `<li><span>${icon('wallet')}</span><span>Ingyenes</span></li>` : e.price ? `<li><span>${icon('wallet')}</span><span>${esc(e.price)}</span></li>` : ''}
      ${e.organizer ? `<li><span>${icon('user')}</span><span>Szervező: ${esc(e.organizer)}</span></li>` : ''}
      ${(e.ageGroups || []).length ? `<li><span>${icon('users')}</span><span>${e.ageGroups.map((a) => esc(ageLabel(a))).join(', ')}</span></li>` : ''}
      ${e.url ? `<li><span>${icon('link')}</span><span><a href="${esc(e.url)}" target="_blank" rel="noopener noreferrer nofollow">Részletek a szervező oldalán</a></span></li>` : ''}
    </ul>
    ${e.description ? `<p>${esc(e.description)}</p>` : ''}
    <div class="btn-row">
      <button class="btn" type="button" id="b-ics">${icon('calendar', 18)}Naptárhoz adás</button>
      <button class="btn ghost" type="button" id="b-share">Megosztás</button>
    </div>
    ${sourcesHtml(e)}
    <div id="report-box" style="margin-top:1rem">
      <button class="btn ghost" type="button" id="b-report">${icon('triangle-alert', 18)}Hibás vagy elmaradt programot jelzek</button>
    </div>`);
  $('#b-ics').onclick = () => downloadIcs(e);
  $('#b-share').onclick = () => share(e.title, `#program/${e.id}`);
  $('#b-report').onclick = () => feedbackFlow($('#report-box'), {
    question: 'Biztosan hibás, kitalált vagy elmaradt ez a program? Ha többen jelzik, automatikusan elrejtjük.',
    confirm: 'Igen, jelzem',
    send: (token) => api('/api/report', { id: e.id, turnstileToken: token }),
    done: (r) => (r.hidden ? 'Köszönjük! A programot elrejtettük.' : 'Köszönjük a jelzést!'),
  });
}

function feedbackFlow(box, { question, confirm, send, done }) {
  box.innerHTML = `<div class="notice info">${esc(question)}</div><div class="turnstile"></div>
    <div class="btn-row"><button class="btn" type="button" data-go>${esc(confirm)}</button><button class="btn ghost" type="button" data-cancel>Mégse</button></div>`;
  const ts = mountTurnstile(box.querySelector('.turnstile'));
  box.querySelector('[data-cancel]').onclick = () => { box.innerHTML = '<p class="hint">Rendben, nem küldtünk jelzést.</p>'; };
  box.querySelector('[data-go]').onclick = async (ev) => {
    const btn = ev.currentTarget;
    try {
      btn.disabled = true;
      if (DEMO) { box.innerHTML = '<div class="notice ok">Bemutató mód: élesben itt rögzülne a jelzés.</div>'; return; }
      const r = await send(needToken(ts));
      box.innerHTML = `<div class="notice ok">${esc(done(r))}</div>`;
      await loadData();
    } catch (err) {
      btn.disabled = false;
      ts.reset?.();
      toast(err.message);
    }
  };
}

function downloadIcs(e) {
  const d = (iso) => iso.replace(/-/g, '');
  const t = (hm) => `${hm.replace(':', '')}00`;
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Kalocsai programok//HU', 'BEGIN:VEVENT',
    `UID:${e.id}@kalocsai-programok`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`];
  if (e.startTime) {
    lines.push(`DTSTART:${d(e.date)}T${t(e.startTime)}`);
    lines.push(`DTEND:${d(e.endDate || e.date)}T${t(e.endTime || e.startTime)}`);
  } else {
    lines.push(`DTSTART;VALUE=DATE:${d(e.date)}`);
    lines.push(`DTEND;VALUE=DATE:${d(addDays(e.endDate || e.date, 1))}`);
  }
  const icsEsc = (s) => String(s || '').replace(/[\\;,]/g, (m) => `\\${m}`).replace(/\n/g, '\\n');
  lines.push(`SUMMARY:${icsEsc(e.title)}`, `LOCATION:${icsEsc([e.venue, e.town].filter(Boolean).join(', '))}`,
    `DESCRIPTION:${icsEsc(e.description)}`, 'END:VEVENT', 'END:VCALENDAR');
  const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'program.ics';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

async function share(title, hash) {
  const url = `${location.origin}${location.pathname}${hash}`;
  try {
    if (navigator.share) await navigator.share({ title, url });
    else { await navigator.clipboard.writeText(url); toast('Link a vágólapra másolva.'); }
  } catch { /* The user cancelled the share action. */ }
}

// ---------- RECURRING ACTIVITIES ----------
function filteredRecurring() {
  const { ages, cat: c, day, q } = state.r;
  const nq = norm(q.trim());
  return state.recurring.filter((r) => {
    if (ages.size && !(r.ageGroups || []).some((a) => ages.has(a))) return false;
    if (c && r.category !== c) return false;
    if (day && !r.schedule.some((s) => s.weekday === day)) return false;
    if (nq && !norm(`${r.title} ${r.institution || ''} ${r.venue || ''} ${r.description || ''}`).includes(nq)) return false;
    return true;
  });
}

const slotText = (s) => `${WEEKDAYS[s.weekday].toLowerCase()}${s.start ? ` ${s.start}${s.end ? `–${s.end}` : ''}` : ''}`;

function renderRecurring() {
  const view = $('#view');
  if (!view.querySelector('#rec-page')) {
    view.innerHTML = `<section id="rec-page">
      <h1>Rendszeres foglalkozások</h1>
      <p class="lead">Heti rendszerességű programok intézményenként és korosztályonként: várandós torna, ovis néptánc, kosárlabda, balett és még sok más.</p>
      <label class="search">${icon('search')}<input id="rec-q" type="search" placeholder="Keresés: pl. néptánc, óvoda, úszás" aria-label="Keresés a foglalkozások között"></label>
      <div class="chips" role="group" aria-label="Korosztály">${AGE_GROUPS.map((a) => `<button class="chip cat" data-age="${a.id}" aria-pressed="false">${esc(a.label)}</button>`).join('')}</div>
      <div class="chips" role="group" aria-label="A hét napja"><button class="chip" data-day="0" aria-pressed="true">Bármely nap</button>${WEEKDAYS.slice(1).map((w, i) => `<button class="chip" data-day="${i + 1}" aria-pressed="false">${w}</button>`).join('')}</div>
      <div class="filter-row">
        <select id="rec-cat" class="compact" aria-label="Foglalkozás típusa"><option value="">Minden foglalkozás</option>${RECURRING_CATEGORIES.map((c) => `<option value="${c.id}">${esc(c.label)}</option>`).join('')}</select>
      </div>
      <div class="segmented" role="group" aria-label="Nézet">
        <button type="button" data-mode="inst" aria-pressed="true">Intézmények szerint</button>
        <button type="button" data-mode="week" aria-pressed="false">Heti órarend</button>
      </div>
      <div id="rec-list"></div>
    </section>`;
    $('#rec-q').addEventListener('input', (e) => { state.r.q = e.target.value; drawRecurring(); });
    view.querySelectorAll('[data-age]').forEach((b) => b.addEventListener('click', () => {
      const id = b.dataset.age;
      if (state.r.ages.has(id)) state.r.ages.delete(id); else state.r.ages.add(id);
      drawRecurring();
    }));
    view.querySelectorAll('[data-day]').forEach((b) => b.addEventListener('click', () => { state.r.day = Number(b.dataset.day); drawRecurring(); }));
    view.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => { state.r.mode = b.dataset.mode; drawRecurring(); }));
    $('#rec-cat').addEventListener('change', (e) => { state.r.cat = e.target.value; drawRecurring(); });
    $('#rec-list').addEventListener('click', (e) => {
      const el = e.target.closest('[data-rec]');
      if (el) location.hash = `foglalkozas/${el.dataset.rec}`;
    });
    $('#rec-q').value = state.r.q;
    $('#rec-cat').value = state.r.cat;
  }
  drawRecurring();
}

function drawRecurring() {
  document.querySelectorAll('[data-age]').forEach((b) => b.setAttribute('aria-pressed', String(state.r.ages.has(b.dataset.age))));
  document.querySelectorAll('[data-day]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.day) === state.r.day)));
  document.querySelectorAll('[data-mode]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === state.r.mode)));
  const list = $('#rec-list');
  if (!state.loaded) { list.innerHTML = '<p class="empty">Betöltés…</p>'; return; }
  const items = filteredRecurring();
  if (!items.length) {
    list.innerHTML = `<div class="empty"><b>Nincs a szűrésnek megfelelő foglalkozás.</b>
      Ha ismersz egyet (pl. egy hirdetés az óvoda faliújságján), <a href="#bekuldes">fotózd le és küldd be</a> – másoknak is segítesz vele!</div>`;
    return;
  }
  if (state.r.mode === 'week') {
    const days = [1, 2, 3, 4, 5, 6, 7].filter((d) => !state.r.day || d === state.r.day);
    list.innerHTML = `<div class="timetable">${days.map((d) => {
      const slots = items.flatMap((r) => r.schedule.filter((s) => s.weekday === d).map((s) => ({ r, s })))
        .sort((a, b) => String(a.s.start || '99').localeCompare(String(b.s.start || '99')));
      return `<div class="tt-day"><h3>${WEEKDAYS[d]}</h3>${slots.length ? slots.map(({ r, s }) => `<button type="button" class="tt-item ${recurringTheme(r.category).cls}" data-rec="${esc(r.id)}">
          <b>${esc(s.start || '')}${s.end ? `–${esc(s.end)}` : ''}</b>${esc(r.title)}<br><span class="meta">${esc(r.institution || r.venue || '')}</span></button>`).join('') : '<p class="hint">–</p>'}</div>`;
    }).join('')}</div>`;
    return;
  }
  const byInst = new Map();
  for (const r of items) {
    const k = r.institution || r.venue || 'Egyéb helyszín';
    if (!byInst.has(k)) byInst.set(k, []);
    byInst.get(k).push(r);
  }
  const ageOrder = (r) => { const i = AGE_GROUPS.findIndex((a) => a.id === (r.ageGroups || [])[0]); return i < 0 ? 99 : i; };
  list.innerHTML = [...byInst].sort((a, b) => a[0].localeCompare(b[0], 'hu')).map(([inst, recs]) => {
    const byAge = new Map();
    for (const r of recs.sort((a, b) => ageOrder(a) - ageOrder(b))) {
      const k = (r.ageGroups || []).map(ageLabel).join(', ') || 'Minden korosztály';
      if (!byAge.has(k)) byAge.set(k, []);
      byAge.get(k).push(r);
    }
    return `<div class="inst"><h3>${icon('landmark')}${esc(inst)}</h3>${[...byAge].map(([age, rs]) => `<div class="age">${esc(age)}</div>${rs.map((r) => `
      <button type="button" class="rec-row" data-rec="${esc(r.id)}"><span class="rec-icon ${recurringTheme(r.category).cls}">${icon(recurringTheme(r.category).icon)}</span>
        <span><b>${esc(r.title)}</b><span class="meta">${r.schedule.map(slotText).join(', ')}</span>
        <span class="badges">${statusBadges(r, { recurring: true })}</span></span></button>`).join('')}`).join('')}</div>`;
  }).join('');
}

function openRecurring(id) {
  const r = state.recurring.find((x) => x.id === id);
  if (!r) {
    if (state.loaded) { toast('Ez a foglalkozás már nem elérhető.'); history.replaceState(null, '', '#rendszeres'); }
    return;
  }
  const c = rcat(r.category);
  const season = r.seasonFrom || r.seasonTo ? `${r.seasonFrom ? shortDate(r.seasonFrom) : ''} – ${r.seasonTo ? shortDate(r.seasonTo) : ''}` : '';
  openSheet(`
    <p class="cat-label ${recurringTheme(r.category).cls}">${icon(recurringTheme(r.category).icon, 16)}${esc(c.label)}</p>
    <h2 id="sheet-title">${esc(r.title)}</h2>
    <div class="badges">${statusBadges(r, { recurring: true })}</div>
    ${r.stale ? '<div class="notice warn">Ezt a foglalkozást régóta senki nem erősítette meg. Ha tudod, hogy még működik, nyomd meg lent a „Még működik” gombot!</div>' : ''}
    <ul class="facts">
      ${r.institution ? `<li><span>${icon('landmark')}</span><span>${esc(r.institution)}</span></li>` : ''}
      <li><span>${icon('map-pin')}</span><span>${r.venue ? `${esc(r.venue)}, ` : ''}${esc(r.town)}</span></li>
      <li><span>${icon('repeat')}</span><span>${r.schedule.map(slotText).map(esc).join('<br>')}</span></li>
      ${(r.ageGroups || []).length ? `<li><span>${icon('users')}</span><span>${r.ageGroups.map((a) => esc(ageLabel(a))).join(', ')}</span></li>` : ''}
      ${season ? `<li><span>${icon('calendar')}</span><span>Időszak: ${esc(season)}</span></li>` : ''}
      ${r.free === true ? `<li><span>${icon('wallet')}</span><span>Ingyenes</span></li>` : r.price ? `<li><span>${icon('wallet')}</span><span>${esc(r.price)}</span></li>` : ''}
      ${r.contact ? `<li><span>${icon('phone')}</span><span>${esc(r.contact)}</span></li>` : ''}
      ${r.url ? `<li><span>${icon('link')}</span><span><a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer nofollow">További információ</a></span></li>` : ''}
    </ul>
    ${r.description ? `<p>${esc(r.description)}</p>` : ''}
    <div id="fb-box">
      <p class="hint">Segíts naprakészen tartani:</p>
      <div class="btn-row" style="margin-top:.4rem">
        <button class="btn" type="button" id="b-active">${icon('check', 18)}Még működik</button>
        <button class="btn ghost" type="button" id="b-ended">Megszűnt</button>
        <button class="btn ghost" type="button" id="b-share2">Megosztás</button>
      </div>
    </div>
    ${sourcesHtml(r)}`);
  const box = $('#fb-box');
  $('#b-share2').onclick = () => share(r.title, `#foglalkozas/${r.id}`);
  $('#b-active').onclick = () => feedbackFlow(box, {
    question: 'Megerősíted, hogy ez a foglalkozás jelenleg is működik?', confirm: 'Igen, működik',
    send: (token) => api('/api/recurring-feedback', { id: r.id, kind: 'active', turnstileToken: token }),
    done: () => 'Köszönjük! Frissítettük a foglalkozás állapotát.',
  });
  $('#b-ended').onclick = () => feedbackFlow(box, {
    question: 'Biztosan megszűnt ez a foglalkozás? Ha többen jelzik, eltávolítjuk.', confirm: 'Igen, megszűnt',
    send: (token) => api('/api/recurring-feedback', { id: r.id, kind: 'ended', turnstileToken: token }),
    done: (x) => (x.hidden ? 'Köszönjük! A foglalkozást eltávolítottuk.' : 'Köszönjük a jelzést!'),
  });
}

// ---------- SUBMISSIONS ----------
async function compressImage(file) {
  // Redrawing removes photo location metadata (EXIF) and reduces the file size.
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => createImageBitmap(file));
  const max = 1600;
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close?.();
  const blob = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', 0.82));
  const b64 = await new Promise((res) => {
    const fr = new FileReader();
    fr.onload = () => res(String(fr.result).split(',')[1]);
    fr.readAsDataURL(blob);
  });
  return { base64: b64, mediaType: 'image/jpeg', previewUrl: URL.createObjectURL(blob) };
}

function renderSubmit() {
  const view = $('#view');
  const m = state.submitMethod;
  view.innerHTML = `<section>
    <h1>Program beküldése</h1>
    <p class="lead">Láttál egy plakátot a faliújságon vagy egy bejegyzést a Facebookon? Küldd be, és pár másodperc múlva mindenki láthatja.</p>
    <div class="methods" role="group" aria-label="Beküldés módja">
      <button type="button" class="method" data-method="photo" aria-pressed="${m === 'photo'}">${icon('camera', 26)}Fotó</button>
      <button type="button" class="method" data-method="link" aria-pressed="${m === 'link'}">${icon('link', 26)}Link</button>
      <button type="button" class="method" data-method="text" aria-pressed="${m === 'text'}">${icon('pencil-line', 26)}Szöveg</button>
    </div>
    <form id="submit-form" class="panel" novalidate>
      ${m === 'photo' ? `
        <label class="dropzone" for="photo-input" id="dz">
          ${icon('camera', 36)}
          <b>Fotó készítése vagy kiválasztása</b>
          <span class="hint">Plakát, szórólap, faliújság – vagy képernyőkép egy Facebook-bejegyzésről</span>
        </label>
        <input id="photo-input" type="file" accept="image/*" hidden>
        <p class="privacy-note">${icon('lock', 18)}<span>A fotót csak a kiolvasáshoz használjuk, és utána azonnal töröljük – sehol nem tároljuk és nem tesszük közzé. A kép helyadatait még a feltöltés előtt eltávolítjuk.</span></p>`
      : m === 'link' ? `
        <label class="field" for="link-input">A program oldalának címe</label>
        <input id="link-input" class="input" type="url" inputmode="url" placeholder="https://…" autocomplete="off">
        <p class="hint">Facebook- és Instagram-bejegyzéseket nem tudunk automatikusan megnyitni – azokról készíts képernyőképet, vagy másold be a szövegüket.</p>`
      : `
        <label class="field" for="text-input">A program leírása</label>
        <textarea id="text-input" class="input" maxlength="10000" placeholder="Másold be ide a hirdetés vagy a bejegyzés szövegét…"></textarea>
        <p class="hint">Magánszemélyek telefonszámát, e-mail címét nem tesszük közzé.</p>`}
      <div class="turnstile" id="ts-submit"></div>
      <div id="submit-msg"></div>
      <button class="btn block" type="submit" id="submit-btn" style="margin-top:1rem">Beküldöm</button>
      <p class="hint" style="margin-top:.7rem">A beküldött programot egy automatikus ellenőrzés vizsgálja meg, és ha valós programnak tűnik, azonnal megjelenik. A beküldéssel elfogadod a <a href="#adatvedelem">felhasználási feltételeket</a>.</p>
    </form>
  </section>`;

  view.querySelectorAll('[data-method]').forEach((b) => b.addEventListener('click', () => {
    state.submitMethod = b.dataset.method;
    renderSubmit();
  }));
  const ts = mountTurnstile($('#ts-submit'));
  let photo = null;
  const input = $('#photo-input');
  if (input) {
    input.addEventListener('change', async () => {
      const f = input.files?.[0];
      if (!f) return;
      if (!f.type.startsWith('image/')) { toast('Csak képfájlt tölthetsz fel.'); return; }
      try {
        photo = await compressImage(f);
        $('#dz').innerHTML = `<img src="${photo.previewUrl}" alt="A kiválasztott fotó előnézete"><span class="hint">Másik kép választásához koppints ide</span>`;
      } catch {
        toast('Ezt a képet nem sikerült megnyitni. Próbáld JPG vagy PNG formátumban.');
      }
    });
  }

  $('#submit-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const btn = $('#submit-btn');
    const msg = $('#submit-msg');
    msg.innerHTML = '';
    let body;
    if (state.submitMethod === 'photo') {
      if (!photo) { toast('Előbb válassz ki vagy készíts egy fotót.'); return; }
      body = { kind: 'photo', image: photo.base64, mediaType: photo.mediaType };
    } else if (state.submitMethod === 'link') {
      const url = $('#link-input').value.trim();
      if (!/^https?:\/\/\S+\.\S+/.test(url)) { toast('Adj meg egy érvényes linket (https://…).'); return; }
      body = { kind: 'link', url };
    } else {
      const text = $('#text-input').value.trim();
      if (text.length < 20) { toast('Írj egy kicsit részletesebb leírást (legalább 20 karakter).'); return; }
      body = { kind: 'text', text };
    }
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner" aria-hidden="true"></span> Feldolgozás… (néhány másodperc)';
    try {
      let r;
      if (DEMO) {
        await new Promise((res) => setTimeout(res, 1400));
        r = { ok: true, verdict: 'ok', added: [{ kind: 'event', id: state.events[0]?.id, title: 'Példa: a kiolvasott program címe', status: 'ok' }], merged: [], rejected: [], demo: true };
      } else {
        r = await api('/api/submit', { ...body, turnstileToken: needToken(ts) });
      }
      msg.innerHTML = submitResultHtml(r);
      if (r.ok) {
        photo = null;
        if (!DEMO) await loadData();
      }
    } catch (err) {
      msg.innerHTML = `<div class="notice err">${esc(err.message)}</div>`;
    } finally {
      btn.disabled = false;
      btn.textContent = 'Beküldöm';
      ts.reset?.();
    }
  });
}

function submitResultHtml(r) {
  const statusText = { verified: 'megerősített', ok: 'megjelent', unconfirmed: 'megjelent, „nem megerősített” jelöléssel' };
  const items = [...(r.added || []).map((x) => ({ ...x, how: 'új' })), ...(r.merged || []).map((x) => ({ ...x, how: 'már szerepelt – összevontuk, így most több forrás erősíti' }))];
  if (r.ok) {
    return `<div class="notice ok"><b>Köszönjük! ${r.demo ? '(Bemutató mód – élesben így néz ki.)' : ''}</b>
      <ul style="margin:.4rem 0 0;padding-left:1.2rem">${items.map((x) => `<li><a href="#${x.kind === 'recurring' ? 'foglalkozas' : 'program'}/${esc(x.id)}">${esc(x.title)}</a> – ${esc(x.how)}, ${esc(statusText[x.status] || 'megjelent')}</li>`).join('')}</ul></div>
      ${(r.rejected || []).length ? `<div class="notice warn">Néhány tételt nem vettünk fel: ${r.rejected.map((x) => `${esc(x.title)} (${esc(x.errors.join(' '))})`).join('; ')}</div>` : ''}`;
  }
  const why = (r.rejected || []).map((x) => esc(x.errors.join(' '))).join(' ') || esc(r.reason || '');
  return `<div class="notice err"><b>Ezt most nem tudtuk felvenni.</b><br>${why || 'Nem találtunk benne kalocsai programot.'}<br>
    <span class="hint">Ha szerinted tévedés, próbáld meg élesebb fotóval vagy a szöveg bemásolásával.</span></div>`;
}

// ---------- SUBSCRIPTIONS ----------
function prefsFields(p = { towns: ENABLED_TOWNS, types: [], recurring: true }) {
  return `
    ${ENABLED_TOWNS.length > 1 ? `<label class="field">Települések</label><div class="checks">${ENABLED_TOWNS.map((t) => `<label><input type="checkbox" name="town" value="${esc(t)}" ${p.towns.includes(t) ? 'checked' : ''}> ${esc(t)}</label>`).join('')}</div>` : ''}
    <label class="field">Milyen programok érdekelnek?</label>
    <p class="hint" style="margin-top:0">Ha egyet sem jelölsz be, minden programot elküldünk.</p>
    <div class="checks">${EVENT_CATEGORIES.map((c) => `<label><input type="checkbox" name="type" value="${c.id}" ${p.types.includes(c.id) ? 'checked' : ''}> ${esc(c.label)}</label>`).join('')}</div>
    <label class="consent" style="margin-top:1rem"><input type="checkbox" name="recurring" ${p.recurring ? 'checked' : ''}> <span>Az új rendszeres foglalkozásokról (pl. új ovis tánc, babatorna) is kérek értesítést.</span></label>`;
}
function readPrefs(form) {
  const all = (n) => [...form.querySelectorAll(`input[name="${n}"]:checked`)].map((i) => i.value);
  return { towns: ENABLED_TOWNS.length > 1 ? all('town') : [...ENABLED_TOWNS], types: all('type'), recurring: !!form.querySelector('input[name="recurring"]')?.checked };
}

function renderSubscribe() {
  $('#view').innerHTML = `<section>
    <h1>Heti értesítő</h1>
    <p class="lead">Minden vasárnap este elküldjük a következő hét programjait – csak azokat, amelyek érdekelnek.</p>
    <form id="sub-form" class="panel" novalidate>
      <label class="field" for="sub-email">E-mail címed</label>
      <input id="sub-email" class="input" type="email" autocomplete="email" inputmode="email" required placeholder="nev@pelda.hu">
      ${prefsFields()}
      <label class="consent"><input type="checkbox" id="sub-consent"> <span>Elolvastam és elfogadom az <a href="#adatvedelem">adatkezelési tájékoztatót</a>. Az e-mail címemet csak a heti értesítő küldésére használják, és bármikor leiratkozhatok.</span></label>
      <div class="turnstile" id="ts-sub"></div>
      <div id="sub-msg"></div>
      <button class="btn block" type="submit" id="sub-btn">Feliratkozom</button>
      <p class="privacy-note">${icon('lock', 18)}<span>A címedet titkosítva tároljuk, senkinek nem adjuk ki, és nem jelenik meg sehol. A feliratkozás csak az e-mailben kapott link megerősítése után él.</span></p>
    </form>
  </section>`;
  const ts = mountTurnstile($('#ts-sub'));
  $('#sub-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const form = ev.currentTarget;
    const email = $('#sub-email').value.trim();
    const msg = $('#sub-msg');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { toast('Adj meg egy érvényes e-mail címet.'); return; }
    if (!$('#sub-consent').checked) { toast('A feliratkozáshoz fogadd el az adatkezelési tájékoztatót.'); return; }
    const btn = $('#sub-btn');
    btn.disabled = true;
    try {
      if (DEMO) {
        msg.innerHTML = '<div class="notice ok">Bemutató mód: élesben most egy megerősítő levél menne a megadott címre.</div>';
      } else {
        const r = await api('/api/subscribe', { email, ...readPrefs(form), consent: true, turnstileToken: needToken(ts) });
        msg.innerHTML = `<div class="notice ok"><b>Majdnem kész!</b> ${esc(r.message)} Nézd meg a levélszemét mappát is.</div>`;
        form.reset();
      }
    } catch (err) {
      msg.innerHTML = `<div class="notice err">${esc(err.message)}</div>`;
    } finally {
      btn.disabled = false;
      ts.reset?.();
    }
  });
}

async function renderPrefs(u, s) {
  const view = $('#view');
  view.innerHTML = '<section><h1>Értesítő beállításai</h1><p class="empty">Betöltés…</p></section>';
  if (DEMO) { view.querySelector('.empty').textContent = 'Bemutató módban nem érhető el.'; return; }
  try {
    const p = await api(`/api/prefs?u=${encodeURIComponent(u || '')}&s=${encodeURIComponent(s || '')}`, null, 'GET');
    view.innerHTML = `<section><h1>Értesítő beállításai</h1>
      <p class="lead">Feliratkozott cím: <b>${esc(p.email)}</b></p>
      <form id="prefs-form" class="panel">${prefsFields(p)}
        <div id="prefs-msg"></div>
        <div class="btn-row"><button class="btn" type="submit">Mentés</button>
        <a class="btn ghost" href="${esc(p.unsubscribeUrl)}">Leiratkozás</a></div>
      </form></section>`;
    $('#prefs-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      try {
        await api('/api/prefs', { u, s, ...readPrefs(ev.currentTarget) });
        $('#prefs-msg').innerHTML = '<div class="notice ok">Elmentettük a beállításaidat.</div>';
      } catch (err) {
        $('#prefs-msg').innerHTML = `<div class="notice err">${esc(err.message)}</div>`;
      }
    });
  } catch (err) {
    view.innerHTML = `<section><h1>Értesítő beállításai</h1><div class="notice err">${esc(err.message)}</div></section>`;
  }
}

// ---------- Information pages ----------
function renderPrivacy() {
  $('#view').innerHTML = `<section class="prose">
    <h1>Adatkezelési tájékoztató és felhasználási feltételek</h1>
    <p><b>Adatkezelő:</b> ${esc(CFG.operator || '')} · <b>Kapcsolat:</b> <a href="mailto:${esc(CFG.contactEmail || '')}">${esc(CFG.contactEmail || '')}</a></p>
    <h2>Milyen adatot kezelünk?</h2>
    <ul>
      <li><b>Heti értesítő:</b> csak az e-mail címedet és a kiválasztott beállításokat (települések, programtípusok), valamint a hozzájárulásod időpontját. Nevet nem kérünk.</li>
      <li><b>Programbeküldés:</b> a beküldött fotót, linket vagy szöveget kizárólag a program adatainak kiolvasására használjuk. A fotót nem tároljuk, a kiolvasás után azonnal töröljük. A beküldőről semmilyen adatot nem rögzítünk.</li>
      <li><b>Visszaélés elleni védelem:</b> az IP-címedből egy visszafejthetetlen lenyomatot képzünk, amelyet legfeljebb 24 óráig (jelzéseknél legfeljebb 7 napig) tárolunk a beküldési korlát miatt.</li>
    </ul>
    <h2>Mi a jogalap és a cél?</h2>
    <p>Az értesítőnél a hozzájárulásod (GDPR 6. cikk (1) a)), a cél a heti programajánló elküldése. A visszaélés elleni védelemnél jogos érdek (GDPR 6. cikk (1) f)).</p>
    <h2>Meddig tároljuk?</h2>
    <p>Az e-mail címet a leiratkozásig. Megerősítés nélkül 48 óra után automatikusan töröljük. Leiratkozáskor a címet véglegesen töröljük.</p>
    <h2>Kik férnek hozzá? (adatfeldolgozók)</h2>
    <ul>
      <li>Cloudflare – a beküldések fogadása és a feliratkozók titkosított tárolása</li>
      <li>Brevo (Sendinblue SAS, Franciaország) – a levelek kézbesítése</li>
      <li>Anthropic – a beküldött tartalom kiolvasása (a tartalmat nem használja modelltanításra)</li>
      <li>GitHub – a weboldal és a nyilvános programadatok tárolása</li>
    </ul>
    <h2>Jogaid</h2>
    <p>Kérhetsz tájékoztatást, helyesbítést, törlést, és bármikor visszavonhatod a hozzájárulásodat (minden levél alján egy kattintással leiratkozhatsz). Panaszt a Nemzeti Adatvédelmi és Információszabadság Hatóságnál (NAIH, naih.hu) tehetsz.</p>
    <h2>Felhasználási feltételek</h2>
    <ul>
      <li>Csak valós, nyilvános közösségi programot küldj be. Tilos a reklám, a megtévesztő, sértő vagy jogsértő tartalom.</li>
      <li>A programokat automatikusan dolgozzuk fel, ezért hibák előfordulhatnak. Az adatokért a szervező felel; indulás előtt érdemes nála is ellenőrizni.</li>
      <li>A hibás programot bárki jelezheti; a többször jelzett tételek automatikusan eltűnnek.</li>
    </ul>
  </section>`;
}

function renderAbout() {
  $('#view').innerHTML = `<section class="prose">
    <h1>Az oldalról</h1>
    <p>A Kalocsai programok nonprofit közösségi kezdeményezés: egy helyre gyűjti a város programjait, amelyek eddig plakátokon, faliújságokon, Facebook-csoportokban és különböző honlapokon voltak szétszórva.</p>
    <h2>Honnan jönnek a programok?</h2>
    <ul>
      <li>Hetente kétszer (vasárnap és szerda) automatikusan átnézzük az intézmények honlapjait.</li>
      <li>Bárki beküldhet programot fotóval, linkkel vagy szöveggel – ezek azonnal megjelennek.</li>
    </ul>
    <h2>Mit jelentenek a jelölések?</h2>
    <ul>
      <li><span class="badge ok">${icon('check', 12)}Megerősített</span> – intézményi forrásból vagy több, egymástól független beküldésből származik.</li>
      <li><span class="badge warn">Nem megerősített</span> – az automatikus ellenőrzés nem volt teljesen biztos benne (pl. homályos fotó, hiányos adat).</li>
      <li><span class="badge">2 forrás erősíti</span> – több helyről is beérkezett, ezért összevontuk.</li>
      <li><span class="badge warn">Lehet, hogy már nem aktuális</span> – rendszeres foglalkozás, amelyet 4 hónapja senki nem erősített meg.</li>
    </ul>
    <h2>Hibát találtál?</h2>
    <p>Minden programnál van egy „Hibás vagy elmaradt programot jelzek” gomb. Kérdésekkel írj nekünk: <a href="mailto:${esc(CFG.contactEmail || '')}">${esc(CFG.contactEmail || '')}</a></p>
  </section>`;
}

// Placeholder introduction page; replace the bracketed texts with the real content.
function renderIntro() {
  $('#view').innerHTML = `<section class="intro">
    <p class="eyebrow">Rólunk</p>
    <h1>Kik készítik a Kalocsai programokat?</h1>
    <p class="lead">Nonprofit, önkéntes és ingyenes projekt, hogy Kalocsán senki ne maradjon le a jó programokról.</p>
    <div class="panel prose">
      <h2>Bemutatkozás</h2>
      <p>[IDE JÖN A BEMUTATKOZÁS]</p>
      <h2>Miért csináljuk?</h2>
      <p>[IDE JÖN A BEMUTATKOZÁS: a projekt története és célja]</p>
      <h2>Kik vagyunk?</h2>
      <p>[IDE JÖN A BEMUTATKOZÁS: nevek, fotó, elérhetőség]</p>
    </div>
    <div class="panel support">
      <p>Nonprofit, ingyen csináljuk – egy kávé árával támogathatsz minket.</p>
      <a class="btn" href="${esc(DONATE_URL)}" target="_blank" rel="noopener">${icon('coffee')}Hívj meg egy kávéra</a>
    </div>
    <p>Hogyan működik az oldal, és mit jelentenek a jelölések? <a href="#rolunk">Az oldalról</a></p>
  </section>`;
}

// ---------- Initialization ----------
function init() {
  document.querySelectorAll('[data-icon]').forEach((el) => { el.innerHTML = icon(el.dataset.icon, Number(el.dataset.size) || 20); });
  $('#donate-link').href = DONATE_URL;
  $('#search-btn').addEventListener('click', focusSearch);
  wideScreen.addEventListener('change', placeFilters);
  window.addEventListener('resize', sizeMap);
  if (DEMO) $('#demo-banner').hidden = false;
  $('#sheet .sheet-close').addEventListener('click', () => $('#sheet').close());
  $('#sheet').addEventListener('click', (e) => { if (e.target.id === 'sheet') $('#sheet').close(); });
  $('#sheet').addEventListener('close', () => {
    const h = location.hash;
    if (h.startsWith('#program/')) history.replaceState(null, '', '#programok');
    if (h.startsWith('#foglalkozas/')) history.replaceState(null, '', '#rendszeres');
  });
  window.addEventListener('hashchange', route);
  route();
  loadData().then(() => {
    // Rerender only data-dependent views so partially completed forms are preserved.
    if (['programok', 'program', 'rendszeres', 'foglalkozas'].includes(route.last)) route();
  });
  if ('serviceWorker' in navigator && !DEMO) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

init();
