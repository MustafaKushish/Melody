// Free music from the Internet Archive (archive.org): albums that artists and small labels released under a free licence.
import { icon, hydrateIcons } from './icons.js';
import { $, esc, state, hooks, plural, skeleton } from './core.js';
import { albumOf, songsOf, words } from './archive-data.js';

const SITE = 'https://archive.org';
export const ARCHIVE_PREFIX = 'ia:';
const GENRES = [['', 'Alle'], ['electronic', 'Electronic'], ['ambient', 'Ambient'], ['classical', 'Klassik'], ['jazz', 'Jazz'], ['rock', 'Rock'], ['folk', 'Folk'],
  ['piano', 'Klavier'], ['techno', 'Techno'], ['house', 'House'], ['hip hop', 'Hip-Hop'], ['soundtrack', 'Filmmusik'], ['experimental', 'Experimentell']];
const I = { genre: '', list: null, error: '', req: 0, cache: new Map(), album: null, albumError: '', albumReq: 0 };

async function get(url) {
  const hit = I.cache.get(url);
  if (hit && Date.now() - hit.t < 10 * 60000) return hit.data;
  if (!navigator.onLine) throw new Error('Keine Internetverbindung.');
  let r;
  try { r = await fetch(url, { signal: AbortSignal.timeout(20000) }); } catch (e) {
    throw new Error(e.name === 'TimeoutError' ? 'Das Internet Archive antwortet gerade nicht.' : 'Das Internet Archive ist gerade nicht erreichbar.');
  }
  if (!r.ok) throw new Error(`Das Internet Archive antwortet nicht (${r.status}).`);
  const data = await r.json();
  I.cache.set(url, { t: Date.now(), data });
  return data;
}

async function albums(term, rows = 60) {
  const q = ['mediatype:audio', 'collection:netlabels', 'format:MP3', '(licenseurl:*publicdomain* OR licenseurl:*creativecommons*)', 'NOT licenseurl:*nc*', 'NOT licenseurl:*nd*', term].filter(Boolean).join(' AND ').replaceAll('AND NOT', 'NOT');
  const p = new URLSearchParams({ q, rows, page: 1, output: 'json' });
  for (const f of ['identifier', 'title', 'creator', 'licenseurl', 'year']) p.append('fl[]', f);
  p.append('sort[]', 'week desc');
  const d = await get(`${SITE}/advancedsearch.php?${p}`);
  return (d.response?.docs || []).map(albumOf).filter(Boolean);
}
export const search = (q, rows = 12) => {
  const w = words(q);
  return w ? albums(`(title:(${w}) OR creator:(${w}))`, rows) : Promise.resolve([]);
};

const cover = (id) => `${SITE}/services/img/${id}`;
// `path` is "album/file", the same text that identifies the song in playlists.
export function toTrack({ path, title, artist, album = '', duration = 0, genre = '', year = '', no = 0 }) {
  const id = ARCHIVE_PREFIX + path;
  const have = state.map.get(id);
  if (have) return have;
  const at = path.indexOf('/');
  const box = path.slice(0, at);
  const t = {
    id, source: 'archive', archiveId: box, temp: true, url: `${SITE}/download/${box}/${path.slice(at + 1).replaceAll('%2F', '/')}`,
    title: title || 'Ohne Titel', artist: artist || 'Unbekannt', albumArtist: '', album: album || 'Internet Archive', year, genre, trackNo: no, duration,
    cover: null, artwork: cover(box), permalink: `${SITE}/details/${box}`, plays: 0, favorite: false, downloaded: false, addedAt: Date.now(), size: 0, fileName: '', type: 'audio/mpeg',
  };
  state.map.set(id, t);
  return t;
}

const card = (a) => `<button class="card" data-action="nav" data-view="archive" data-param="${esc(a.id)}"><div class="cover md"><img src="${cover(a.id)}" alt="" loading="lazy" onerror="this.remove()"></div>
  <div class="t">${esc(a.title)}</div><div class="a">${esc(a.artist)}</div></button>`;

function listHTML() {
  if (I.error) return `<div class="empty">${icon('cloud')}<b>${esc(I.error)}</b><button class="btn" data-action="ia-retry">Erneut versuchen</button></div>`;
  if (!I.list) return skeleton();
  return I.list.length ? `<div class="grid">${I.list.map(card).join('')}</div>` : '<div class="empty">Hier gibt es gerade keine freien Alben.</div>';
}
const show = (sel, html) => { const el = $(sel); if (el) { el.innerHTML = html; hydrateIcons(el); } };

async function loadList() {
  const my = ++I.req;
  Object.assign(I, { error: '', list: null });
  show('#ia-list', listHTML());
  try {
    const list = await albums(I.genre ? `subject:"${I.genre}"` : '');
    if (my !== I.req) return;
    I.list = list;
  } catch (e) {
    if (my !== I.req) return;
    I.error = e.message;
  }
  show('#ia-list', listHTML());
}

async function loadAlbum(id) {
  const my = ++I.albumReq;
  Object.assign(I, { album: null, albumError: '', albumId: id });
  try {
    const { album, songs } = songsOf(await get(`${SITE}/metadata/${encodeURIComponent(id)}`));
    if (my !== I.albumReq) return;
    if (!album || !songs.length) throw new Error('Dieses Album ist nicht frei verfügbar.');
    I.album = { ...album, tracks: songs.map((s) => toTrack({ path: `${album.id}/${s.file}`, title: s.title, artist: s.artist, album: album.title, year: album.year, duration: s.duration, no: s.no })) };
  } catch (e) {
    if (my !== I.albumReq) return;
    I.albumError = e.message;
  }
  if (state.route.view === 'archive' && state.route.param === id) hooks.rerender();
}

function viewAlbum(id) {
  const back = `<button class="chip back" data-action="back">${icon('back')}Zurück</button>`;
  if (I.albumId !== id) loadAlbum(id);
  if (I.albumError) return `${back}<div class="empty">${icon('cloud')}<b>${esc(I.albumError)}</b><button class="btn" data-action="ia-album-retry">Erneut versuchen</button></div>`;
  const a = I.album;
  if (!a) return back + skeleton();
  const key = hooks.registerList(a.tracks.map((t) => t.id));
  return `${back}<div class="hero"><div class="cover lg"><img src="${cover(a.id)}" alt="" onerror="this.remove()"></div>
      <div><h1>${esc(a.title)}</h1><div class="muted">${esc(a.artist)}${a.year ? `, ${esc(a.year)}` : ''}. ${plural(a.tracks.length, 'Titel', 'Titel')}</div>
      <div class="hero-actions"><button class="btn btn-primary" data-action="play-in" data-list="${key}" data-index="0">${icon('play')}Abspielen</button>
        <button class="btn" data-action="ia-add">${icon('add')}Zu Playlist</button></div></div></div>
    ${hooks.trackRows(a.tracks, { noAlbum: true, trackNo: true })}
    <p class="aud-note">${icon('heartOutline')}<span>Von ${esc(a.artist)} frei veröffentlicht: <a href="${esc(a.licence.url)}" target="_blank" rel="noopener">${esc(a.licence.name)}</a>. <a href="${SITE}/details/${esc(a.id)}" target="_blank" rel="noopener">Album beim Internet Archive ansehen</a></span></p>`;
}

export function viewArchive(tabs = '') {
  if (state.route.param) return viewAlbum(state.route.param);
  return `<div class="aud-hero"><h1>Freie Musik</h1>
      <p class="sub">Ganze Alben kleiner Labels aus dem Internet Archive, kostenlos und ohne Werbung.</p>
      ${tabs}
      <form data-form="archive-search" role="search"><label class="search">${icon('search')}<input class="input" id="ia-q" type="search" placeholder="Album oder Künstler im Archiv suchen …" autocomplete="off" enterkeyhint="search"></label></form></div>
    <div id="ia-search"></div>
    <div class="tabs aud-genres">${GENRES.map(([g, l]) => `<button class="chip${I.genre === g ? ' on' : ''}" data-action="ia-genre" data-genre="${g}" aria-pressed="${I.genre === g}">${l}</button>`).join('')}</div>
    <h2>Diese Woche beliebt</h2><div id="ia-list">${listHTML()}</div>
    <p class="aud-note">${icon('globe')}<span>Das <a href="https://archive.org" target="_blank" rel="noopener">Internet Archive</a> ist eine gemeinnützige Online-Bibliothek. Melody zeigt nur Alben, die jeder frei nutzen darf (gemeinfrei, CC BY oder CC BY-SA).</span></p>`;
}
export function afterArchiveRender() {
  if (!state.route.param && (!I.list || I.error)) loadList();
}

let timer = 0, req = 0;
export function searchInto(q, el) {
  clearTimeout(timer);
  if (!el) return;
  const my = ++req;
  if (!q || q.length < 3 || !navigator.onLine) { el.innerHTML = ''; return; }
  const own = el.id === 'ia-search'; // on its own page say so when nothing was found
  if (own) el.innerHTML = skeleton(3);
  timer = setTimeout(async () => {
    let html = '';
    try {
      const list = await search(q);
      if (list.length) html = `<section class="sr-sec"><h2>Freie Alben (Internet Archive)</h2><div class="scroller">${list.map(card).join('')}</div></section>`;
      else if (own) html = '<div class="empty">Dazu gibt es kein freies Album.</div>';
    } catch (e) {
      if (own) html = `<div class="empty">${icon('cloud')}<b>${esc(e.message)}</b></div>`;
    }
    if (my !== req || !el.isConnected) return;
    el.innerHTML = html;
    hydrateIcons(el);
  }, 500);
}

export const archiveActions = {
  'ia-genre': (el) => { I.genre = el.dataset.genre; I.list = null; hooks.render(); },
  'ia-retry': () => loadList(),
  'ia-album-retry': () => { I.albumId = ''; hooks.rerender(); },
  'ia-add': () => hooks.addToPlaylist(I.album.tracks.map((t) => t.id)),
};
export const archiveForms = {
  'archive-search': (form) => { const i = form.querySelector('#ia-q'); searchInto(i.value.trim(), $('#ia-search')); i.blur(); },
};
export function onArchiveInput(el) {
  if (el.id !== 'ia-q') return false;
  searchInto(el.value.trim(), $('#ia-search'));
  return true;
}
