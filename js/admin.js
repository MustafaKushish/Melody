// Admin page: what is set up, people, vouchers, student requests, song wishes. Only for the admin account.
import { api } from './api.js';
import { icon } from './icons.js';
import { $, esc, state, hooks, toast, fmtDate, plural, skeleton, openSheet } from './core.js';

const TABS = [['start', 'Übersicht'], ['users', 'Konten'], ['vouchers', 'Gutscheine'], ['students', 'Schüler'], ['wishes', 'Musikwünsche'], ['reports', 'Meldungen']];
const LOAD = {
  start: () => api('/admin/overview'), users: () => api('/admin/users?q=' + encodeURIComponent(A.q)),
  vouchers: () => api('/admin/vouchers'), students: () => api('/admin/students'), wishes: () => api('/admin/wishes'), reports: () => api('/admin/feedback'),
};
const A = { tab: '', data: null, error: '', q: '', fresh: [], run: 0 };

async function load(tab = A.tab) {
  if (tab !== A.tab) Object.assign(A, { tab, data: null, fresh: [] });
  const run = ++A.run;
  A.error = '';
  try {
    const data = await LOAD[tab]();
    if (run !== A.run) return;
    A.data = data;
  } catch (e) {
    if (run !== A.run) return;
    A.error = e.message;
  }
  if (state.route.view === 'admin') hooks.rerender();
}

const months = (id) => `<select class="input" id="${id}" aria-label="Wie lange">${[1, 3, 6, 12].map((m) => `<option value="${m}">${plural(m, 'Monat', 'Monate')}</option>`).join('')}</select>`;
const nothing = (text) => `<p class="muted">${text}</p>`;
const copy = (code, what) => `<button class="icon-btn" data-action="copy-code" data-code="${esc(code)}" aria-label="${what} kopieren" title="${what} kopieren">${icon('copy')}</button>`;

const userState = (u) => (u.admin ? 'Admin' : u.status === 'premium' ? `Premium${u.premiumUntil ? ` bis ${fmtDate(u.premiumUntil)}` : ''}`
  : u.status === 'trial' ? `Test bis ${fmtDate(u.trialEnds)}` : 'Abgelaufen');

const PAGES = {
  start: (d) => `${d.reports ? `<button class="btn btn-primary" data-action="nav" data-view="admin" data-param="reports">${icon('mail')}${plural(d.reports, 'neue Meldung', 'neue Meldungen')} lesen</button>` : ''}<dl class="ad-stats">${[['Konten', d.users], ['mit Premium', d.premium], ['neu in 7 Tagen', d.week], ['offene Gutscheine', d.vouchersOpen]].map(([l, n]) => `<div><dt>${l}</dt><dd>${n}</dd></div>`).join('')}</dl>
    <div class="panel"><h3>Eingerichtet?</h3><ul class="ad-checks">${d.checks.map((c) => `<li class="${c.ok ? 'ok' : c.optional ? 'later' : 'open'}">${icon(c.ok ? 'check' : c.optional ? 'add' : 'close')}
      <div><b>${esc(c.label)}</b> <span class="muted small">${c.ok ? 'bereit' : c.optional ? 'freiwillig' : 'fehlt noch'}</span>${!c.ok && c.hint ? `<p class="muted small">${esc(c.hint)}</p>` : ''}</div></li>`).join('')}</ul>
      <p class="muted small">Die Namen in Großbuchstaben trägst du beim Server ein, bei Render unter „Environment“.</p></div>`,
  users: (d) => `<form data-form="admin-search" role="search"><label class="search">${icon('search')}<input class="input" name="q" type="search" value="${esc(A.q)}" placeholder="Name oder E-Mail" aria-label="Konto suchen" enterkeyhint="search"></label></form>
    <div class="panel">${d.users.length ? `<div class="ad-rows">${d.users.map((u) => `<div class="ad-row"><div><b>${esc(u.name)}</b><span class="muted small">${esc(u.email)}</span><span class="small">${userState(u)}</span></div>
      ${u.admin ? '' : `<button class="btn" data-action="admin-user" data-id="${u.id}">Verwalten</button>`}</div>`).join('')}</div>${d.users.length === 50 ? nothing('Es werden 50 Konten gezeigt. Such nach Name oder E-Mail, um andere zu finden.') : ''}` : nothing('Kein Konto gefunden.')}</div>`,
  vouchers: (d) => `<div class="panel"><h3>Gutscheine erstellen</h3><p>Jeder Code schaltet Premium einmal frei, ohne Zahlung.</p>
      <form class="row" data-form="admin-vouchers">${months('ad-months')}
        <label class="ad-count">Anzahl<input class="input" name="count" type="number" min="1" max="50" value="1" required inputmode="numeric"></label>
        <button class="btn btn-primary">${icon('gift')}Erstellen</button></form>
      ${A.fresh.length ? `<div class="ad-fresh" role="status"><b>${plural(A.fresh.length, 'neuer Gutschein', 'neue Gutscheine')}</b><pre>${esc(A.fresh.join('\n'))}</pre>
        <button class="btn" data-action="copy-code" data-code="${esc(A.fresh.join('\n'))}">${icon('copy')}Kopieren</button></div>` : ''}</div>
    <div class="panel"><h3>Letzte Gutscheine</h3>${d.vouchers.length ? `<div class="voucher-list">${d.vouchers.map((v) => `<div class="voucher-row"><code>${esc(v.code)}</code><span>${plural(v.months, 'Monat', 'Monate')}</span>
      <span class="${v.redeemedAt ? 'muted' : 'ok'}">${v.redeemedAt ? 'eingelöst' : 'offen'}</span>${v.redeemedAt ? '' : copy(v.code, 'Code')}</div>`).join('')}</div>` : nothing('Noch keine Gutscheine.')}</div>`,
  students: (d) => `<div class="panel"><h3>Offene Anfragen</h3>${d.pending.length ? `<div class="ad-rows">${d.pending.map((s) => `<div class="ad-row"><div><b>${esc(s.name)}</b><span class="muted small">${esc(s.email)}</span>
      <span class="small">${esc({ schule: 'Schule', ausbildung: 'Ausbildung', studium: 'Studium' }[s.type] || '')}: ${esc(s.school)} (bis ${fmtDate(s.validUntil)})</span></div>
      <div class="row"><button class="btn btn-primary" data-action="admin-student" data-id="${s.id}" data-ok="1">Bestätigen</button><button class="btn" data-action="admin-student" data-id="${s.id}">Ablehnen</button></div></div>`).join('')}</div>`
    : nothing('Keine offenen Anfragen. Ohne MELODY_STUDENT_AUTO_APPROVE=0 schaltet Melody Anfragen sofort frei.')}</div>`,
  wishes: (d) => `<div class="panel"><h3>Gewünschte Songs</h3>${d.wishes.length ? `<ol class="ad-wishes">${d.wishes.map((w) => `<li><b>${esc(w.title)}</b> ${esc(w.artist)} <span class="muted small">${plural(w.users, 'Wunsch', 'Wünsche')}</span></li>`).join('')}</ol>` : nothing('Noch keine Wünsche.')}</div>`,
  reports: (d) => `<div class="panel"><h3>Gemeldete Probleme</h3>${d.reports.length ? `<div class="ad-rows">${d.reports.map((r) => `<div class="ad-row report-row${r.done ? ' done' : ''}"><div><span class="muted small">${esc(r.name || 'Gelöschtes Konto')}${r.email ? `, ${esc(r.email)}` : ''}, ${fmtDate(r.createdAt)}</span>
      <p>${esc(r.text)}</p><details><summary>Gerät</summary><span class="muted small">${esc(r.info)}</span></details></div>
      <button class="btn" data-action="admin-report" data-id="${r.id}" data-done="${r.done ? '' : 1}">${r.done ? 'Wieder öffnen' : 'Erledigt'}</button></div>`).join('')}</div>` : nothing('Noch keine Meldungen. Tester finden „Problem melden“ in den Einstellungen.')}</div>`,
};

export function viewAdmin() {
  if (!state.account?.admin) return `<div class="empty">${icon('lock')}<b>Nur für den Admin</b><p>Melde dich mit dem Admin-Konto an.</p></div>`;
  const tab = PAGES[state.route.param] ? state.route.param : 'start';
  if (tab !== A.tab) load(tab);
  return `<h1>Verwaltung</h1>
    <div class="tabs">${TABS.map(([id, l]) => `<button class="chip${id === tab ? ' on' : ''}" data-action="nav" data-view="admin" data-param="${id}" aria-pressed="${id === tab}">${l}</button>`).join('')}</div>
    ${A.error ? `<div class="empty">${icon('cloud')}<b>${esc(A.error)}</b><button class="btn" data-action="admin-reload">Erneut versuchen</button></div>` : A.data ? PAGES[tab](A.data) : skeleton(4)}`;
}

const attempt = async (fn) => { try { await fn(); } catch (e) { toast(e.message); } };
export const adminActions = {
  'admin-reload': () => { A.error = ''; A.data = null; hooks.rerender(); load(); },
  'admin-user': (el) => {
    const u = A.data?.users?.find((x) => x.id === Number(el.dataset.id));
    if (!u) return;
    openSheet(`<h3>${esc(u.name)}</h3><div style="padding:0 10px 10px"><p class="muted">${esc(u.email)}<br>${userState(u)}<br>Dabei seit ${fmtDate(u.createdAt)}</p>
      <h4>Premium schenken</h4><div class="row">${months('ad-grant')}<button class="btn btn-primary" data-action="admin-grant" data-id="${u.id}">${icon('gift')}Schenken</button></div>
      <h4>Passwort vergessen?</h4><p class="muted small">Der Link gilt 24 Stunden und nur einmal. Schick ihn nur an die Person, der das Konto gehört.</p>
      <button class="btn" data-action="admin-link" data-id="${u.id}">${icon('lock')}Passwort-Link erstellen</button><div id="ad-link"></div></div>`);
  },
  'admin-grant': (el) => attempt(async () => {
    const m = Number($('#ad-grant').value);
    await api('/admin/users/premium', { method: 'POST', body: { userId: Number(el.dataset.id), months: m } });
    hooks.closeSheet();
    toast(`${plural(m, 'Monat', 'Monate')} Premium geschenkt`);
    await load();
  }),
  'admin-link': (el) => attempt(async () => {
    const { url } = await api('/admin/users/reset-link', { method: 'POST', body: { userId: Number(el.dataset.id) } });
    const box = $('#ad-link');
    if (box) box.innerHTML = `<div class="share-link"><input class="input plain" readonly aria-label="Passwort-Link" value="${esc(url)}"><button class="btn btn-primary" data-action="copy-link" data-text="${esc(url)}">${icon('copy')}Kopieren</button></div>`;
  }),
  'copy-link': async (el) => { try { await navigator.clipboard.writeText(el.dataset.text); toast('Link kopiert'); } catch { toast('Bitte markiere den Link und kopiere ihn selbst.'); } },
  'admin-report': (el) => attempt(async () => { await api('/admin/feedback/done', { method: 'POST', body: { id: Number(el.dataset.id), done: !!el.dataset.done } }); await load(); }),
  'admin-student': (el) => attempt(async () => {
    await api('/admin/students/decide', { method: 'POST', body: { userId: Number(el.dataset.id), approve: !!el.dataset.ok } });
    toast(el.dataset.ok ? 'Bestätigt' : 'Abgelehnt');
    await load();
  }),
};
export const adminForms = {
  'admin-search': (form) => { A.q = form.q.value.trim(); return load(); },
  'admin-vouchers': (form) => attempt(async () => {
    const r = await api('/admin/vouchers', { method: 'POST', body: { months: Number(form.querySelector('#ad-months').value), count: Number(form.count.value) } });
    A.fresh = r.codes;
    await load();
  }),
};
