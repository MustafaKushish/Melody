import { api, DEMO } from './api.js';
import { icon } from './icons.js';
import { $, esc, state, hooks, toast, plural, skeleton, openSheet, closeSheet, promptSheet, confirmSheet } from './core.js';
import { refOf } from './library-data.js';
import { openRef } from './library.js';
import { player } from './player.js';

const L = { rooms: null, room: null, error: '', loading: false, loadingId: '', roomsLoading: false, applying: false, lastPublish: 0, publishTimer: 0, syncedAt: 0, generation: 0 };
const isRoomPage = () => state.route.view === 'listen-room';
const repaint = () => { if (['listening', 'listen-room', 'listen-join'].includes(state.route.view)) hooks.rerender(); };

async function loadRooms() {
  if (L.roomsLoading) return;
  L.roomsLoading = true;
  const generation = L.generation;
  try {
    const { rooms } = await api('/listening');
    if (generation !== L.generation) return;
    L.rooms = rooms;
    L.error = '';
  } catch (e) { if (generation === L.generation) L.error = e.message; }
  finally { if (generation === L.generation) L.roomsLoading = false; }
  repaint();
}

async function loadRoom(id) {
  if (L.loadingId === id) return;
  L.loading = true;
  L.loadingId = id;
  const generation = L.generation;
  try {
    const { room } = await api('/listening/room?id=' + encodeURIComponent(id));
    if (generation !== L.generation || state.route.param !== id || !isRoomPage()) return;
    L.room = room;
    L.error = '';
    if (!room.host) await applyPlayback(room.state);
  } catch (e) {
    if (generation !== L.generation) return;
    L.error = e.message;
    L.room = null;
  } finally {
    if (generation === L.generation && L.loadingId === id) { L.loading = false; L.loadingId = ''; }
    repaint();
  }
}

function roomCard(room) {
  return `<button class="card" data-action="nav" data-view="listen-room" data-param="${esc(room.id)}">
    <div class="cover md blank">${icon('radio')}</div>
    <div class="t">${esc(room.name)}</div>
    <div class="a">${room.state?.item ? `${room.state.playing ? '▶' : '❚❚'} ${esc(room.state.item.t)}` : 'Noch keine Musik'} · ${plural(room.members.length, 'Person', 'Personen')}</div>
  </button>`;
}

export function viewListening() {
  if (DEMO) return `<h1>Gemeinsam hören</h1><div class="empty">${icon('radio')}<b>In der Demo nicht verfügbar</b><p>Hörräume benötigen den Melody-Server und ein Konto mit Zugang.</p></div>`;
  if (!L.rooms && !L.error) { if (!L.roomsLoading) loadRooms(); return `<h1>Gemeinsam hören</h1>${skeleton(3)}`; }
  return `<h1>Gemeinsam hören</h1>
    <p class="sub">Erstellt einen Hörraum: Gastgeber steuert die Musik, alle hören möglichst synchron mit.</p>
    <div class="row">
      <button class="btn btn-primary" data-action="listen-create">${icon('add')}Hörraum erstellen</button>
      <button class="btn" data-action="listen-join-prompt">${icon('share')}Mit Code beitreten</button>
    </div>
    ${L.error ? `<p class="muted">${esc(L.error)}</p>` : ''}
    ${L.rooms?.length ? `<h2>Deine Hörräume</h2><div class="grid">${L.rooms.map(roomCard).join('')}</div>` : '<div class="empty">Noch keine Hörräume. Erstelle einen oder tritt mit Einladungscode bei.</div>'}`;
}

function inviteSheet(room) {
  const url = `${location.origin}${location.pathname}#/listen-join/${encodeURIComponent(room.code)}`;
  openSheet(`<div class="share-sheet"><h3>Zu „${esc(room.name)}“ einladen</h3>
    <p class="muted small">Teile den Link mit Freunden. Sie brauchen ein Melody-Konto und Premium-Zugang.</p>
    <div class="share-link"><input class="input plain" readonly value="${esc(url)}" aria-label="Einladungslink">
      <button class="btn btn-primary" data-action="listen-copy" data-url="${esc(url)}">${icon('copy')}Kopieren</button></div>
    ${navigator.share ? `<button class="chip" data-action="listen-share" data-url="${esc(url)}" data-name="${esc(room.name)}">${icon('share')}Teilen …</button>` : ''}</div>`);
}

export function viewListenJoin() {
  return `<h1>Hörraum beitreten</h1><div class="panel">
    <p>Du wurdest zu einem gemeinsamen Hörraum eingeladen.</p>
    <button class="btn btn-primary" data-action="listen-join-code" data-code="${esc(state.route.param)}">${icon('radio')}Beitreten</button>
  </div>`;
}

export function viewListeningRoom() {
  const id = state.route.param;
  if (L.room?.id !== id) {
    if (L.loadingId !== id) loadRoom(id);
    return `<h1>Hörraum</h1>${skeleton(3)}`;
  }
  if (!L.room && L.loading) return `<h1>Hörraum</h1>${skeleton(3)}`;
  if (!L.room) return `<button class="chip back" data-action="nav" data-view="listening">${icon('back')}Hörräume</button><div class="empty">${esc(L.error || 'Hörraum wird geladen …')}</div>`;
  const room = L.room;
  const messages = room.messages.map((m) => `<div class="listen-message"><b>${esc(m.name)}</b><span>${esc(m.text)}</span><small>${new Date(m.at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}</small></div>`).join('');
  const stateLine = room.state?.item ? `${room.state.playing ? '▶' : '❚❚'} ${esc(room.state.item.t)} · ${esc(room.state.item.a)}` : 'Der Gastgeber hat noch nichts abgespielt.';
  return `<button class="chip back" data-action="nav" data-view="listening">${icon('back')}Hörräume</button>
    <div class="hero"><div class="cover lg blank">${icon('radio')}</div><div>
      <div class="kind">${room.host ? 'Du bist Gastgeber' : 'Live-Hörraum'}</div><h1>${esc(room.name)}</h1>
      <div class="muted">${esc(stateLine)}</div>
      <div class="hero-actions">
        ${room.host ? `<button class="btn" data-action="listen-invite">${icon('share')}Einladen</button>` : ''}
        <button class="btn" data-action="listen-leave">${icon('close')}${room.host ? 'Raum beenden' : 'Verlassen'}</button>
      </div></div></div>
    <div class="panel"><h2>Wer hört mit?</h2><div class="listen-members">${room.members.map((m) => `<span class="chip">${icon(m.host ? 'sparkle' : 'person')}${esc(m.name)}${m.me ? ' (du)' : ''}</span>`).join('')}</div></div>
    <div class="panel listen-chat"><h2>Chat & Reaktionen</h2>
      <div class="listen-reactions">${['❤️', '👏', '🔥', '🎶', '😂'].map((emoji) => `<button class="chip" data-action="listen-react" data-text="${emoji}" aria-label="Reaktion ${emoji}">${emoji}</button>`).join('')}</div>
      <div class="listen-messages" aria-live="polite">${messages || '<p class="muted">Sag Hallo oder sende eine Reaktion.</p>'}</div>
      <form data-form="listen-message" class="listen-compose"><input class="input" name="text" maxlength="280" placeholder="Nachricht …" autocomplete="off" required>
        <button class="btn btn-primary">${icon('share')}Senden</button></form>
    </div>`;
}

async function sendPlayback() {
  const room = L.room;
  if (!room?.host || L.applying) return;
  const track = player.mode === 'library' ? player.track : null;
  const item = track ? refOf(track) : null;
  const stateData = {
    item,
    position: player.media?.currentTime || 0,
    duration: player.media?.duration || track?.duration || 0,
    playing: !!item && player.playing,
  };
  try {
    const { state: updated } = await api('/listening/state', { method: 'POST', body: { id: room.id, state: stateData } });
    room.state = updated;
    L.lastPublish = Date.now();
  } catch (e) { if (e.status !== 0) toast(e.message); }
}

function schedulePlayback() {
  if (!L.room?.host || L.applying) return;
  clearTimeout(L.publishTimer);
  const wait = Math.max(0, 2000 - (Date.now() - L.lastPublish));
  L.publishTimer = setTimeout(sendPlayback, wait);
}

async function applyPlayback(playback) {
  if (!playback || !L.room || L.room.host || playback.updatedAt <= L.syncedAt) return;
  L.syncedAt = playback.updatedAt;
  L.applying = true;
  try {
    if (!playback.item) {
      if (player.playing) player.pause();
      return;
    }
    const t = player.track && refOf(player.track)?.k === playback.item.k ? player.track : await openRef(playback.item);
    if (!t) { toast(`„${playback.item.t}“ ist auf diesem Gerät nicht verfügbar.`); return; }
    const target = Math.max(0, playback.position + (playback.playing ? (Date.now() - playback.updatedAt) / 1000 : 0));
    if (player.track?.id !== t.id || player.mode !== 'library') {
      await player.playList([t.id], 0, target);
    } else if (Math.abs((player.media.currentTime || 0) - target) > 2.5) {
      player.seek(target);
    }
    if (playback.playing && !player.playing) await player.play();
    else if (!playback.playing && player.playing) player.pause();
  } finally { L.applying = false; }
}

export async function listeningChanged(event) {
  const id = String(event?.id || '');
  if (event?.kind === 'ended' && L.room?.id === id) {
    L.room = null;
    L.error = 'Der Gastgeber hat den Hörraum beendet.';
    repaint();
    return;
  }
  if (L.room?.id === id && isRoomPage()) await loadRoom(id);
  else if (state.route.view === 'listening') await loadRooms();
}

export function forgetListening() {
  clearTimeout(L.publishTimer);
  Object.assign(L, { rooms: null, room: null, error: '', loading: false, loadingId: '', roomsLoading: false, syncedAt: 0, generation: L.generation + 1 });
}

player.addEventListener('track', schedulePlayback);
player.addEventListener('state', schedulePlayback);
player.addEventListener('time', schedulePlayback);

export const listeningActions = {
  'listen-create': async () => {
    const name = await promptSheet('Hörraum erstellen', '', 'Erstellen');
    if (!name) return;
    try {
      const { room } = await api('/listening/create', { method: 'POST', body: { name } });
      L.room = room;
      L.rooms = [room, ...(L.rooms || [])];
      hooks.go('listen-room', room.id);
      schedulePlayback();
    } catch (e) { toast(e.message); }
  },
  'listen-join-prompt': async () => {
    const code = await promptSheet('Mit Hörraum-Code beitreten', '', 'Beitreten');
    if (code) await joinWithCode(code.trim());
  },
  'listen-join-code': (el) => joinWithCode(el.dataset.code),
  'listen-invite': () => { if (L.room?.code) inviteSheet(L.room); else toast('Nur der Gastgeber kann einladen.'); },
  'listen-copy': async (el) => {
    try { await navigator.clipboard.writeText(el.dataset.url); closeSheet(); toast('Einladungslink kopiert'); }
    catch { toast('Link konnte nicht kopiert werden.'); }
  },
  'listen-share': async (el) => {
    try { await navigator.share({ title: `Melody: ${el.dataset.name}`, url: el.dataset.url }); closeSheet(); }
    catch (e) { if (e.name !== 'AbortError') toast('Teilen nicht möglich.'); }
  },
  'listen-react': (el) => postMessage(el.dataset.text),
  'listen-leave': async () => {
    const room = L.room;
    if (!room) return;
    const question = room.host ? `„${room.name}“ für alle beenden?` : `„${room.name}“ verlassen?`;
    if (!(await confirmSheet(question, room.host ? 'Raum beenden' : 'Verlassen'))) return;
    try {
      await api('/listening/leave', { method: 'POST', body: { id: room.id } });
      L.room = null;
      L.rooms = (L.rooms || []).filter((x) => x.id !== room.id);
      hooks.go('listening');
      toast(room.host ? 'Hörraum beendet' : 'Hörraum verlassen');
    } catch (e) { toast(e.message); }
  },
};

async function joinWithCode(code) {
  try {
    const { room } = await api('/listening/join', { method: 'POST', body: { code } });
    L.room = room;
    L.syncedAt = 0;
    hooks.go('listen-room', room.id);
    await applyPlayback(room.state);
  } catch (e) { toast(e.message); }
}

async function postMessage(text) {
  const room = L.room;
  if (!room) return false;
  try {
    await api('/listening/message', { method: 'POST', body: { id: room.id, text } });
    await loadRoom(room.id);
    return true;
  } catch (e) { toast(e.message); return false; }
}

export const listeningForms = {
  'listen-message': async (form) => {
    const input = form.elements.namedItem('text');
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    if (!await postMessage(text) && input.isConnected) input.value = text;
  },
};
