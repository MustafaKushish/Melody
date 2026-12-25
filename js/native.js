// Bridge to the Android app (android/). The app shows Melody in a web view and adds what a web page can't do there:
// the player in the notification and on the car screen, the alarm clock, speech, saving and sharing files.
// `MelodyNative` exists only inside the app and only for the address the listener chose. Everywhere else this file does nothing.
import { player } from './player.js';
import { state, getTrack } from './core.js';
import { radioFavs } from './radio.js';

const port = window.MelodyNative;
export const isNative = () => !!port;
export const app = { version: '', mode: '', exact: true, notify: true, alarms: [], next: 0 };
const send = (type, data = {}) => port?.postMessage(JSON.stringify({ type, ...data }));
export const openNative = (what) => send('open', { what });
export const saveAlarms = (list) => { app.alarms = list; send('alarms', { list }); };

export const themeChanged = (color, dark) => send('theme', { color, dark });

const abs = (u) => { try { return new URL(u, location.href).href; } catch { return ''; } };
const base64 = (blob) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] || ''); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });

// Saves a file through the app. Returns false in a normal browser, which then downloads it itself.
export async function saveFile(blob, name) {
  if (!port) return false;
  send('save', { name, mime: blob.type || 'application/octet-stream', data: await base64(blob) });
  return true;
}

// ---------- What is playing ----------
let artOf = '', last = null;
async function sendCover(t) {
  const key = t?.cover ? t.id : '';
  if (!key || key === artOf) return;
  artOf = key;
  try {
    const bmp = await createImageBitmap(t.cover);
    const k = Math.min(1, 512 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.85));
    send('cover', { key, data: await base64(blob) });
  } catch { /* the notification then shows the Melody sign */ }
}
export function nowPlaying() {
  const i = player.nowInfo();
  const m = player.media;
  const t = i.track;
  const many = player.mode === 'radio' ? player.stations.length > 1 : player.mode === 'library' && player.queue.length > 1;
  return {
    title: i.title || '', artist: i.artist || '', album: t?.album || '', cover: t?.cover ? t.id : '', image: t ? (t.cover ? '' : abs(t.artwork || '')) : i.image ? abs(i.image) : '',
    mode: player.mode, playing: player.playing, waiting: player.playing && m.readyState < 3, position: m.currentTime || 0, duration: Number.isFinite(m.duration) ? m.duration : 0, rate: m.playbackRate || 1, many,
  };
}
function report(force) {
  const s = nowPlaying();
  if (!s.title) return;
  const expected = last ? last.s.position + (last.s.playing ? ((Date.now() - last.at) / 1000) * last.s.rate : 0) : -1;
  if (!force && last && Math.abs(expected - s.position) < 1.5 && last.s.duration === s.duration && last.s.waiting === s.waiting) return; // the app counts along by itself
  last = { s, at: Date.now() };
  send('state', s);
  sendCover(player.mode === 'library' ? player.track : null);
}

// ---------- What the car screen may offer while the app is closed ----------
// Only music that streams from the internet: files on the phone stay inside the web view.
const entry = (t) => ({ id: t.id, title: t.title, artist: t.artist || '', url: abs(t.url), image: abs(t.artwork || (t.source === 'catalog' ? `catalog/${t.catalogId}.jpg` : '')) });
export function snapshot() {
  const songs = (list) => list.filter((t) => t?.url).slice(0, 200).map(entry);
  const lists = [{ id: 'favs', name: 'Lieblingssongs', songs: songs(state.tracks.filter((t) => t.favorite)) }, ...state.playlists.map((p) => ({ id: p.id, name: p.name, songs: songs(p.trackIds.map(getTrack)) }))];
  return { radio: radioFavs().slice(0, 100).map((s) => ({ id: s.id, title: s.name, artist: s.tags || 'Radio', url: s.url, image: s.favicon || '' })), lists: lists.filter((l) => l.songs.length).slice(0, 50) };
}
let timer = 0;
export function shareLibrary(ms = 2000) {
  if (!port) return;
  clearTimeout(timer);
  timer = setTimeout(() => send('library', snapshot()), ms);
}

// ---------- Things Android's web view lacks ----------
let heard = null;
const speaking = new Map();
function addMissing() {
  const put = (obj, name, value) => Object.defineProperty(obj, name, { value, configurable: true, writable: true });
  put(navigator, 'share', async ({ title = '', text = '', url = '', files } = {}) => {
    if (files?.length) await saveFile(files[0], files[0].name);
    else send('share', { title, text: [text, url].filter(Boolean).join(' ') });
  });
  put(navigator, 'canShare', (d) => !d?.files);
  let locks = 0;
  put(navigator, 'wakeLock', { request: async () => {
    if (!locks++) send('awake', { on: true });
    let held = true;
    return { release: async () => { if (held) { held = false; if (!--locks) send('awake', { on: false }); } }, addEventListener() {} };
  } });
  let n = 0;
  put(window, 'SpeechSynthesisUtterance', class { constructor(text) { this.text = String(text || ''); } });
  put(window, 'speechSynthesis', {
    speak(u) { const id = `s${++n}`; speaking.set(id, u); send('speak', { id, text: u.text.slice(0, 500), rate: u.rate || 1 }); },
    cancel() { if (speaking.size) send('hush'); const l = [...speaking.values()]; speaking.clear(); l.forEach((u) => u.onend?.()); },
    getVoices: () => [], addEventListener() {},
  });
  const Listen = class {
    start() { heard = this; send('listen'); }
    stop() { send('listen-stop'); }
    abort() { heard = null; send('listen-stop'); }
  };
  put(window, 'SpeechRecognition', Listen);
  put(window, 'webkitSpeechRecognition', Listen);
  document.addEventListener('click', (e) => {
    const a = e.target.closest?.('a[download][href^="blob:"]');
    if (!a) return;
    e.preventDefault();
    fetch(a.href).then((r) => r.blob()).then((b) => saveFile(b, a.download)).catch(() => {});
  }, true);
}

const COMMANDS = { play: () => player.play(), pause: () => player.pause(), next: () => player.next(), prev: () => player.prev(), seek: (v) => player.seek(v) };
const listeners = new Set();
export const onNative = (fn) => listeners.add(fn);
function receive(m) {
  if (m.type === 'command') COMMANDS[m.cmd]?.(Number(m.value) || 0);
  else if (m.type === 'hello') { Object.assign(app, { version: m.version, mode: m.mode, exact: m.exact, notify: m.notify, alarms: m.alarms || [], next: m.next || 0 }); }
  else if (m.type === 'heard') {
    const h = heard;
    heard = null;
    if (h && m.text) h.onresult?.({ results: [[{ transcript: m.text }]] });
    else if (h && m.error) h.onerror?.({ error: m.error });
    h?.onend?.();
  } else if (m.type === 'spoken') { const u = speaking.get(m.id); speaking.delete(m.id); u?.onend?.(); }
  for (const fn of listeners) fn(m);
}

if (port) {
  document.documentElement.dataset.native = 'android';
  addMissing();
  port.onmessage = (e) => { try { receive(JSON.parse(e.data)); } catch (err) { console.warn('App', err); } };
  for (const ev of ['track', 'state']) player.addEventListener(ev, () => report(true));
  player.addEventListener('time', () => report(false));
  window.addEventListener('melody-library', () => shareLibrary());
}
export function startNative() { if (port) { send('ready'); report(true); shareLibrary(500); } }
