// Shared playlists: several people fill one playlist. The list lives on the server; this device keeps a copy for offline.
import { api, DEMO } from './api.js';
import { icon } from './icons.js';
import { $, esc, state, hooks, toast, plural, skeleton, openSheet, closeSheet, promptSheet, confirmSheet, getTrack, fmt } from './core.js';
import { refOf, cleanRef } from './library-data.js';
import { openRef, findRef } from './library.js';
import { player } from './player.js';

const KEY = 'melody.together';
const T = { lists: null, who: null, error: '', run: 0, invite: null };
const who = () => String(state.account?.id ?? '');
const signedIn = () => !DEMO && !!state.account?.access;

const clean = (l) => ({ ...l, items: (l.items || []).map((i) => { const r = cleanRef(i); return r && { ...r, by: String(i.by || ''), mine: !!i.mine }; }).filter(Boolean) });
function keep() { try { localStorage.setItem(KEY, JSON.stringify({ who: who(), lists: T.lists })); } catch { /* storage full */ } }
const seen = () => ['playlists', 'together'].includes(state.route.view);
function repaint() { if (seen() && !document.activeElement?.closest?.('#main input')) hooks.rerender(); }

export function sharedLists() {
  if (!signedIn()) return [];
  if (T.who !== who()) {
    Object.assign(T, { who: who(), lists: null, error: '' });
    try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s?.who === who()) T.lists = s.lists.map(clean); } catch { /* damaged copy */ }
  }
  return T.lists || [];
}
export async function loadTogether() {
  if (!signedIn()) return;
  sharedLists();
  const run = ++T.run;
  try {
    const { lists } = await api('/together');
    if (run !== T.run) return;
    T.lists = lists.map(clean);
    T.error = '';
    keep();
  } catch (e) {
    if (run !== T.run) return;
    T.error = e.message;
  }
  repaint();
}
export function forgetTogether() {
  Object.assign(T, { lists: null, who: null, error: '' });
  T.run++;
  try { localStorage.removeItem(KEY); } catch { /* storage blocked */ }
}
window.addEventListener('online', () => loadTogether());

// Every change goes to the server first; the answer is the list as it is now, with what others did.
async function step(name, body) {
  try {
    const r = await api('/together/' + name, { method: 'POST', body });
    T.run++; // an older answer still on its way must not win
    if (r.list) {
      const l = clean(r.list);
      const at = sharedLists().findIndex((x) => x.id === l.id);
      T.lists ||= [];
      if (at < 0) T.lists.push(l); else T.lists[at] = l;
      keep();
    }
    return r;
  } catch (e) {
    toast(e.status === 0 ? 'Dafür brauchst du Internet.' : e.message);
    if (e.status === 404) loadTogether();
    return null;
  }
}

const refsOf = (ids) => ids.map(getTrack).filter(Boolean).map(refOf).filter(Boolean);
const onlyHere = (refs) => refs.filter((r) => r.k.startsWith('own:')).length;
const hint = (n) => (n ? ` ${n === 1 ? 'Eine eigene Datei hören' : `${n} eigene Dateien hören`} andere nur, wenn sie dieselbe Datei haben.` : '');

export async function addShared(id, ids) {
  const refs = refsOf(ids);
  const r = await step('add', { id, items: refs });
  if (!r) return;
  toast(r.added ? `Zu „${r.list.name}“ hinzugefügt.${hint(onlyHere(refs))}` : 'Schon in der Playlist');
  repaint();
}
export async function createShared(name, ids = []) {
  const refs = refsOf(ids);
  const r = await step('create', { name, items: refs });
  if (!r) return;
  hooks.go('together', r.list.id);
  await inviteSheet(r.list.id);
}

// ---------- Pages ----------
const picture = (x) => x.art || (x.k.startsWith('cat:') ? `catalog/${x.k.slice(4)}.jpg` : '');
const coverOf = (x, size) => { const u = x && picture(x); return `<div class="cover ${size}">${u ? `<img src="${esc(u)}" alt="" loading="lazy" onerror="this.remove()">` : icon('playlist')}</div>`; };
const people = (l) => l.members.map((m) => (m.me ? 'du' : m.name)).join(', ');

export function togetherSection() {
  if (!signedIn()) return '';
  const lists = sharedLists();
  return `<h2>Gemeinsam mit anderen</h2><div class="grid">
    <button class="card" data-action="tg-new"><div class="cover md blank">${icon('add')}</div><div class="t">Gemeinsame Playlist</div><div class="a">Freunde einladen</div></button>
    ${lists.map((l) => `<button class="card" data-action="nav" data-view="together" data-param="${esc(l.id)}">${coverOf(l.items.find(picture), 'md')}<div class="t">${esc(l.name)}</div><div class="a">${esc(people(l))}</div></button>`).join('')}</div>
    ${T.error && !lists.length ? `<p class="muted small">${esc(T.error)}</p>` : ''}`;
}

export function viewTogether() {
  const back = `<button class="chip back" data-action="nav" data-view="playlists">${icon('back')}Playlists</button>`;
  const l = sharedLists().find((x) => x.id === state.route.param);
  if (!l) {
    if (!T.lists && !T.error) { loadTogether(); return back + skeleton(); }
    return `${back}<div class="empty">${icon('playlist')}<b>${T.lists ? 'Diese Playlist gibt es nicht mehr' : esc(T.error)}</b><p>Vielleicht wurde sie beendet, oder du bist nicht mehr dabei.</p></div>`;
  }
  const sort = l.items.length > 1;
  const rows = l.items.map((x, i) => {
    const own = x.k.startsWith('own:') && !findRef(x);
    const cur = player.mode === 'library' && player.track && findRef(x)?.id === player.currentId;
    return `<div class="track${own ? ' unavailable' : ''}${cur ? ' current' : ''}" data-action="tg-play" data-i="${i}"${sort ? ' data-sort-item' : ''}>
      ${sort ? `<button class="num drag-handle" data-drag data-action="drag-noop" aria-label="${esc(x.t)} verschieben (Pfeiltasten hoch/runter)" title="Ziehen zum Verschieben">${icon('drag')}</button>` : '<span class="num">1</span>'}
      ${coverOf(x, 'sm')}<div class="meta"><div class="t">${esc(x.t)}</div><div class="a">${esc(x.a)}${own ? ', Datei fehlt auf diesem Gerät' : !x.mine && x.by ? ` (von ${esc(x.by)} hinzugefügt)` : ''}</div></div>
      <span class="dur">${x.d ? fmt(x.d) : ''}</span>
      <button class="icon-btn" data-action="tg-remove" data-key="${esc(x.k)}" aria-label="${esc(x.t)} entfernen" title="Entfernen">${icon('close')}</button></div>`;
  }).join('');
  return `${back}<div class="hero">${coverOf(l.items.find(picture), 'lg')}<div><h1>${esc(l.name)}</h1>
      <div class="muted">${plural(l.items.length, 'Titel', 'Titel')}. Dabei: ${esc(people(l))}</div>
      <div class="hero-actions">${l.items.length ? `<button class="btn btn-primary" data-action="tg-play" data-i="0">${icon('play')}Abspielen</button>` : ''}
        <button class="btn${l.items.length ? '' : ' btn-primary'}" data-action="tg-invite">${icon('share')}Einladen</button>
        <button class="icon-btn" data-action="tg-menu" aria-label="Optionen" title="Optionen">${icon('more')}</button></div></div></div>
    ${rows ? `<div class="tracks${sort ? ' sortable' : ''}"${sort ? ` data-sort="tg:${esc(l.id)}"` : ''}>${rows}</div>` : `<div class="empty">${icon('note')}<b>Noch leer</b><p>Tippe bei einem Song auf die drei Punkte und dann auf „Zu Playlist hinzufügen“.</p></div>`}`;
}

export function viewJoin() {
  const code = state.route.param;
  if (DEMO) return `<h1>Einladung</h1><div class="empty">${icon('playlist')}<b>Das geht in dieser Version nicht</b><p>Gemeinsame Playlists brauchen den Melody-Server. Öffne den Link dort, wo du dein Melody-Konto hast.</p></div>`;
  if (T.invite?.code !== code) {
    T.invite = { code };
    api('/together/peek?code=' + encodeURIComponent(code)).then((d) => { T.invite = { code, d }; }, (e) => { T.invite = { code, error: e.message }; })
      .finally(() => { if (state.route.view === 'join') hooks.render(); });
  }
  const { d, error } = T.invite;
  if (error) return `<h1>Einladung</h1><div class="empty">${icon('playlist')}<b>${esc(error)}</b></div>`;
  if (!d) return `<h1>Einladung</h1>${skeleton(3)}`;
  return `<h1>Einladung</h1><div class="panel"><h3>„${esc(d.name)}“</h3><p>${d.from ? `${esc(d.from)} lädt dich ein, diese Playlist mitzugestalten.` : 'Du bist eingeladen, diese Playlist mitzugestalten.'} Bisher ${plural(d.songs, 'Titel', 'Titel')}. Alle, die dabei sind, sehen deinen Namen und die Songs, die du hinzufügst.</p>
    <button class="btn btn-primary" data-action="${d.member ? 'nav' : 'tg-join'}" data-view="together" data-param="${esc(d.id)}">${d.member ? 'Playlist öffnen' : 'Mitmachen'}</button></div>`;
}

const here = () => sharedLists().find((x) => x.id === state.route.param);
async function inviteSheet(id) {
  const r = await step('invite', { id });
  const l = sharedLists().find((x) => x.id === id);
  if (!r || !l) return;
  const url = `${location.origin}${location.pathname}#/join/${r.code}`;
  const text = `Mach mit bei meiner Playlist „${l.name}“ auf Melody:`;
  openSheet(`<div class="share-sheet"><h3>Zu „${esc(l.name)}“ einladen</h3>
    <p class="muted small">Schick den Link nur an Leute, die mitmachen sollen. Sie brauchen ein Melody-Konto und können Songs hinzufügen, verschieben und entfernen.</p>
    <div class="share-link"><input class="input plain" readonly value="${esc(url)}" id="share-url" aria-label="Einladungs-Link"><button class="btn btn-primary" data-action="share-copy">${icon('copy')}Kopieren</button></div>
    <div class="share-targets">${navigator.share ? `<button class="chip" data-action="share-native">${icon('share')}Teilen …</button>` : ''}
      <a class="chip" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}">WhatsApp</a>
      <a class="chip" target="_blank" rel="noopener" href="https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}">Telegram</a></div></div>`);
  state.menu = { shareUrl: url, shareText: text, shareTitle: l.name };
}

export const moveShared = (from, to, id) => {
  const l = sharedLists().find((x) => x.id === id);
  if (!l) return;
  const [x] = l.items.splice(from, 1);
  l.items.splice(to, 0, x);
  hooks.rerender();
  step('move', { id, key: x.k, before: l.items[to + 1]?.k ?? null }).then(repaint);
};

export const togetherActions = {
  'tg-new': async () => { const name = await promptSheet('Gemeinsame Playlist', '', 'Erstellen'); if (name) createShared(name); },
  'tg-from': () => { const p = state.playlists.find((x) => x.id === state.menu?.playlistId); closeSheet(); if (p) createShared(p.name, p.trackIds); },
  'tg-add': (el) => { const ids = state.menu?.addIds || []; closeSheet(); return addShared(el.dataset.id, ids); },
  'tg-play': async (el) => {
    const items = here()?.items || [];
    const want = items[+el.dataset.i];
    const list = [];
    for (const x of items) { const t = findRef(x) || (await openRef(x).catch(() => null)); if (t) list.push([x.k, t.id]); }
    const at = list.findIndex(([k]) => k === want?.k);
    if (at < 0 && +el.dataset.i > 0) { toast('Diese Datei ist nicht auf deinem Gerät.'); return; }
    if (!list.length) { toast('Keiner dieser Songs ist auf deinem Gerät.'); return; }
    player.setShuffle(false);
    hooks.play(list.map(([, id]) => id), Math.max(0, at));
  },
  'tg-remove': async (el) => { if (await step('remove', { id: state.route.param, key: el.dataset.key })) repaint(); },
  'tg-invite': () => { closeSheet(); return inviteSheet(state.route.param); },
  'tg-join': async () => { const r = await step('join', { code: state.route.param }); if (r) { toast(`Du bist jetzt bei „${r.list.name}“ dabei`); hooks.go('together', r.list.id); } },
  'tg-menu': () => {
    const l = here();
    if (!l) return;
    openSheet(`<h3>${esc(l.name)}</h3>
      <button class="sheet-item" data-action="tg-rename">${icon('edit')}Umbenennen</button>
      <button class="sheet-item" data-action="tg-copy">${icon('add')}Als eigene Playlist kopieren</button>
      ${l.owner ? l.members.filter((m) => !m.me).map((m) => `<button class="sheet-item" data-action="tg-kick" data-id="${m.id}">${icon('person')}${esc(m.name)} entfernen</button>`).join('') : ''}
      <button class="sheet-item danger" data-action="tg-leave">${icon('close')}${l.members.length > 1 ? 'Playlist verlassen' : 'Playlist löschen'}</button>`);
  },
  'tg-rename': async () => { const l = here(); const name = await promptSheet('Umbenennen', l.name); if (name && await step('rename', { id: l.id, name })) hooks.rerender(); },
  'tg-copy': async () => {
    const l = here();
    closeSheet();
    const ids = [];
    for (const x of l.items) { const t = findRef(x) || (await openRef(x).catch(() => null)); if (t) ids.push(t.id); }
    const p = await hooks.createPlaylist(l.name, ids);
    toast(`„${p.name}“ gespeichert`);
    hooks.go('playlist', p.id);
  },
  'tg-kick': async (el) => {
    const l = here();
    const m = l.members.find((x) => x.id === +el.dataset.id);
    if (await confirmSheet(`${m.name} aus „${l.name}“ entfernen? Der bisherige Einladungs-Link gilt dann nicht mehr.`, 'Entfernen') && await step('kick', { id: l.id, member: m.id })) hooks.rerender();
  },
  'tg-leave': async () => {
    const l = here();
    const alone = l.members.length < 2;
    if (!(await confirmSheet(alone ? `„${l.name}“ löschen?` : `„${l.name}“ verlassen? Die anderen behalten die Playlist.`, alone ? 'Löschen' : 'Verlassen'))) return;
    if (!(await step('leave', { id: l.id }))) return;
    T.lists = sharedLists().filter((x) => x.id !== l.id);
    keep();
    hooks.go('playlists');
  },
};
