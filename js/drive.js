// Fahrermodus: big controls, map with turn-by-turn guidance, voice control.
// Safety: while the car moves, typing and browsing are locked – voice or the passenger unlock them.
import { player } from './player.js';
import { icon, hydrateIcons, setIcon } from './icons.js';
import { $, esc, toast, state, getTrack, coverHTML, hooks, hue } from './core.js';
import { loadCatalog, ensureTracks, playable } from './catalog.js';
import { MOODS, localMix } from './foryou.js';
import { GENRES, trending, search as searchAudius } from './audius.js';
import { search as searchJamendo } from './jamendo.js';
import { RADIO_TAGS, findStations, radioFavs } from './radio.js';
import { cleanWish, playWish, genreOf, wantsFree, moodOf, matching, onDevice, MUSIC_APPS, createWatchdog, radioWish, pickStation, compact } from './drive-music.js';
import { cacheOfflineArea, cachedJson, cacheJson, rememberPlaces, rememberPlaceNames, recallPlaces } from './offline-maps.js';

const DEFAULT_GEO = {
  // Free OpenStreetMap services – for many users switch to a paid provider (MapTiler, Stadia, own OSRM).
  tiles: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
  search: 'https://nominatim.openstreetmap.org/search',
  route: 'https://router.project-osrm.org/route/v1/driving',
};
const geo = () => ({ ...DEFAULT_GEO, ...(window.MELODY_GEO || {}) });

// Navigation can be handed to another app: the destination opens there, Melody's music keeps playing.
const NAV_KEY = 'melody.drive.nav';
const NAV_APPS = {
  melody: { name: 'Melody' },
  google: { name: 'Google Maps', url: (d) => `https://www.google.com/maps/dir/?api=1&destination=${d.lat},${d.lng}&travelmode=driving&dir_action=navigate` },
  apple: { name: 'Apple Karten', url: (d) => `https://maps.apple.com/?daddr=${d.lat},${d.lng}&dirflg=d` },
  waze: { name: 'Waze', url: (d) => `https://waze.com/ul?ll=${d.lat},${d.lng}&navigate=yes` },
};
const navApp = () => { try { return NAV_APPS[localStorage.getItem(NAV_KEY)] ? localStorage.getItem(NAV_KEY) : 'melody'; } catch { return 'melody'; } };
function openNavApp(dest, app = navApp()) {
  const a = NAV_APPS[app];
  if (!a?.url) return false;
  const link = document.createElement('a');
  link.href = a.url(dest);
  link.target = '_blank';
  link.rel = 'noopener';
  link.click();
  return true;
}

const MOVING_KMH = 10;
const PASSENGER_MIN = 15;

const D = {
  open: false, map: null, marker: null, line: null, watch: null, pos: null, speed: 0, moving: false,
  passengerUntil: 0, route: null, step: 1, announced: {}, offCount: 0, lastReroute: 0, follow: true,
  wake: null, clock: null, results: [], listening: false,
  wish: 0, miss: '', watchdog: createWatchdog(), watchTimer: null, toldEmpty: false,
};

// ---------- Geometry ----------
const rad = (d) => (d * Math.PI) / 180;
export function distance(a, b) {
  const R = 6371000;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
function distToSegment(p, a, b) {
  const k = Math.cos(rad(p.lat)) * 111320, m = 110540;
  const ax = (a.lng - p.lng) * k, ay = (a.lat - p.lat) * m, bx = (b.lng - p.lng) * k, by = (b.lat - p.lat) * m;
  const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len)) : 0;
  return Math.hypot(ax + t * dx, ay + t * dy);
}
function distToRoute(p, coords) {
  let best = Infinity;
  for (let i = 1; i < coords.length; i++) best = Math.min(best, distToSegment(p, coords[i - 1], coords[i]));
  return best;
}

// ---------- Instructions (German) ----------
const DIR = { left: 'links', right: 'rechts', 'slight left': 'leicht links', 'slight right': 'leicht rechts', 'sharp left': 'scharf links', 'sharp right': 'scharf rechts', straight: 'geradeaus', uturn: 'wenden' };
const ARROW = { left: '←', right: '→', 'slight left': '↖', 'slight right': '↗', 'sharp left': '↙', 'sharp right': '↘', straight: '↑', uturn: '↶' };

export function instruction(s) {
  const on = s.name ? ` auf ${s.name}` : '';
  const d = DIR[s.modifier] || 'geradeaus';
  switch (s.type) {
    case 'depart': return `Losfahren${on}`;
    case 'arrive': return 'Ziel erreicht';
    case 'roundabout': case 'rotary': case 'roundabout turn': return `Im Kreisverkehr die ${s.exit || 1}. Ausfahrt nehmen${on}`;
    case 'merge': return `Einfädeln${on}`;
    case 'on ramp': return `Auffahrt ${d} nehmen${on}`;
    case 'off ramp': return `Ausfahrt ${d} nehmen${on}`;
    case 'fork': return `An der Gabelung ${d} halten${on}`;
    case 'continue': case 'new name': return s.modifier && s.modifier !== 'straight' ? `${cap(d)} halten${on}` : `Weiter geradeaus${on}`;
    default:
      if (s.modifier === 'uturn') return `Wenden${on}`;
      if (s.modifier === 'straight') return `Geradeaus weiterfahren${on}`;
      return `${cap(d)} abbiegen${on}`;
  }
}
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const arrowFor = (s) => (s.type === 'arrive' ? '⚑' : s.type?.includes('round') || s.type === 'rotary' ? '⟳' : ARROW[s.modifier] || '↑');

export function fmtDist(m) {
  if (m >= 1000) return `${(m / 1000).toLocaleString('de-DE', { maximumFractionDigits: 1 })} km`;
  return `${Math.max(10, Math.round(m / 10) * 10)} m`;
}
const spokenDist = (m) => (m >= 1000 ? `${(m / 1000).toLocaleString('de-DE', { maximumFractionDigits: 1 })} Kilometern` : `${Math.round(m / 50) * 50 || 50} Metern`);
const fmtTime = (s) => (s >= 3600 ? `${Math.floor(s / 3600)} Std. ${Math.round((s % 3600) / 60)} Min.` : `${Math.max(1, Math.round(s / 60))} Min.`);

// ---------- Voice ----------
export function speak(text) {
  if (!('speechSynthesis' in window)) return;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'de-DE';
  player.duck(true);
  u.onend = u.onerror = () => player.duck(false);
  speechSynthesis.cancel();
  speechSynthesis.speak(u);
}

function listen() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { toast('Sprachsteuerung wird von diesem Browser nicht unterstützt (am besten Chrome oder Safari).'); return; }
  const r = new SR();
  r.lang = 'de-DE';
  r.interimResults = false;
  D.listening = true;
  renderListening();
  player.duck(true);
  r.onresult = (e) => handleCommand(e.results[0][0].transcript);
  r.onerror = (e) => { if (e.error === 'not-allowed') toast('Mikrofon-Zugriff wurde abgelehnt.'); };
  r.onend = () => { D.listening = false; renderListening(); player.duck(false); };
  try { r.start(); } catch { r.onend(); }
}

function renderListening() {
  const b = $('#dv-voice');
  if (b) b.classList.toggle('listening', D.listening);
}

function matchTracks(q) {
  const s = q.toLowerCase();
  const pl = state.playlists.find((p) => p.name.toLowerCase().includes(s));
  if (pl) return { ids: pl.trackIds, label: pl.name };
  const byArtist = state.tracks.filter((t) => t.artist.toLowerCase().includes(s));
  if (byArtist.length) return { ids: byArtist.map((t) => t.id), label: byArtist[0].artist };
  const byTitle = state.tracks.filter((t) => t.title.toLowerCase().includes(s));
  if (byTitle.length) return { ids: byTitle.map((t) => t.id), label: byTitle[0].title };
  const byWords = matching(state.tracks, q); // "Halo von Beyoncé"
  return byWords.length ? { ids: byWords.map((t) => t.id), label: byWords[0].title } : null;
}
function moodMix(q, loose) {
  const mood = moodOf(q, MOODS, loose);
  if (!mood) return null;
  const r = localMix(q, mood);
  return r.ids.length ? { ids: r.ids, label: r.title } : null;
}

const ready = (id) => { const t = getTrack(id); return onDevice(t) || (!!t && navigator.onLine); };

function start(ids, label) {
  setMiss('');
  player.playList(ids, 0);
  toast(`▶ ${label}`);
}

async function playQuery(raw) {
  const q = cleanWish(raw);
  const my = ++D.wish;
  if (!q) { player.play(); return; }
  if (wantsFree(q)) return playFree();
  const genre = genreOf(q);
  if (genre) return playFree(genre);
  let m = matchTracks(q) || moodMix(q);
  if (!m) {
    const cat = await loadCatalog();
    const c = cat.filter((x) => `${x.title} ${x.artist} ${x.genre}`.toLowerCase().includes(q.toLowerCase()));
    if (c.length) { const ts = await ensureTracks(c); m = { ids: ts.map((t) => t.id), label: c[0].title }; }
    if (my !== D.wish) return;
  }
  if (m) {
    const ids = m.ids.filter(ready);
    if (!ids.length) { speak('Das ist offline nicht verfügbar.'); return; }
    start(ids, m.label);
    return;
  }
  if (!navigator.onLine) {
    speak(`Kein Internet, und ${q} ist nicht heruntergeladen.`);
    return;
  }
  toast(`Suche „${q}“ in der freien Musik …`, true);
  const found = await Promise.allSettled([searchAudius(q), searchJamendo(q)]);
  if (my !== D.wish || !D.open) return;
  const hits = found.flatMap((r) => (r.status === 'fulfilled' ? matching(r.value, q) : []));
  if (hits.length) {
    start(hits.map((t) => t.id), `${hits[0].title} · ${hits[0].artist}`);
    speak(`${hits[0].title} von ${hits[0].artist}.`);
    return;
  }
  m = moodMix(q, true);
  if (m) { start(m.ids.filter(ready), m.label); return; }
  toast(`„${q}“ nicht gefunden`);
  const why = found[0].status === 'rejected' ? 'Die freie Musik ist gerade nicht erreichbar.' : `Ich habe ${q} nicht gefunden.`;
  speak(`${why} ${locked() ? 'Im Stand kannst du den Song in einer anderen App öffnen.' : 'Du kannst den Song in einer anderen App öffnen.'}`);
  setMiss(q);
}

function startStation(s, list) {
  setMiss('');
  player.playRadio(s, list);
  toast(`Radio: ${s.name}`);
}

// Live radio by voice. A song of your own ("Radio Ga Ga") and unknown names go on as a music wish.
async function playRadio({ any, tag, name, title }) {
  const my = ++D.wish;
  if (title && state.tracks.some((t) => compact(t.title) === compact(title))) return playQuery(title);
  const favs = radioFavs();
  if (any && favs.length) { startStation(favs[0], favs); return; }
  const own = name && pickStation(favs, name);
  if (own) { startStation(own, favs); return; }
  if (!navigator.onLine) { speak('Radio braucht Internet.'); return; }
  toast('Sender wird gesucht …', true);
  try {
    let list = await findStations({ query: name || '', tag: tag || '', country: 'DE', limit: 30 });
    if (!list.length && name && compact(name) !== name.toLowerCase()) list = await findStations({ query: compact(name), country: 'DE', limit: 30 });
    if (!list.length) list = await findStations({ query: name || '', tag: tag || '', country: '', limit: 30 });
    if (my !== D.wish || !D.open) return;
    const s = name ? pickStation(list, name) : list[0];
    if (s) { startStation(s, list); speak(`Radio ${s.name.replace(/^radio\s+/i, '')}.`); return; }
  } catch {
    if (my === D.wish && D.open) speak('Das Radio ist gerade nicht erreichbar.');
    return;
  }
  playQuery(title || name || '');
}

// Free music (Audius): what is trending, optionally in one genre.
async function playFree(genre = '') {
  const my = ++D.wish;
  const label = genre ? GENRES.find((g) => g[0] === genre)?.[1] || genre : 'Freie Musik';
  if (navigator.onLine) {
    toast(`${label} wird geladen …`, true);
    try {
      let list = await trending(genre, 'week');
      if (!list.length) list = await trending(genre, 'allTime');
      if (my !== D.wish || !D.open) return;
      if (list.length) { start(list.map((t) => t.id), label); return; }
    } catch { /* below: what is on the device */ }
    if (my !== D.wish || !D.open) return;
  }
  const own = genre ? state.tracks.filter((t) => onDevice(t) && genreOf(t.genre) === genre).map((t) => t.id) : [];
  if (own.length) { start(own, `${label} · offline`); return; }
  playOffline('Die freie Musik ist gerade nicht erreichbar.');
}

// No connection: keep the music going with songs that are on the device.
function playOffline(why) {
  const later = player.queue.slice(player.index + 1).filter((id) => onDevice(getTrack(id)));
  const ids = later.length ? later : state.tracks.filter(onDevice).map((t) => [Math.random(), t.id]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  if (!ids.length) {
    if (!D.toldEmpty) speak(`${why} Auf dem Gerät sind keine Songs gespeichert.`);
    D.toldEmpty = true;
    toast('Kein Netz und keine heruntergeladenen Songs.');
    return;
  }
  D.toldEmpty = false;
  start(ids, 'Songs auf dem Gerät');
  speak(`${why} Ich spiele Songs vom Gerät.`);
}

function watchConnection() {
  if (player.mode !== 'library') return;
  const el = player.el;
  const t = player.track;
  const verdict = D.watchdog({
    id: t?.id, time: el.currentTime, wants: !!t && !el.paused && !el.ended, streaming: !onDevice(t),
    failed: !!el.error, online: navigator.onLine, now: Date.now(),
  });
  if (verdict === 'skip') player.next();
  else if (verdict === 'offline') playOffline('Die Verbindung ist weg.');
}

// The next song of the queue can't be loaded without internet: the player reports it and stops.
function onPlayerError() {
  if (!D.open || navigator.onLine || player.mode !== 'library') return;
  const t = getTrack(player.queue[player.index]);
  if (t && !onDevice(t)) playOffline('Kein Internet.');
}

// A song Melody doesn't have: offer the listener's other music apps, but never while driving.
function setMiss(q) {
  D.miss = q;
  renderMiss();
}
function renderMiss() {
  const box = $('#dv-miss');
  if (!box) return;
  const show = !!D.miss && !locked();
  box.hidden = !show;
  $('#dv-tiles').hidden = show;
  if (!show) { box.innerHTML = ''; return; }
  box.innerHTML = `<div class="dv-miss-head"><span>„${esc(D.miss)}“ gibt es nicht in Melody. Öffnen in:</span>
      <button class="dv-miss-close" data-action="dv-miss-close" aria-label="Schließen">${icon('close')}</button></div>
    <div class="dv-miss-apps">${Object.entries(MUSIC_APPS).map(([k, a]) => `<a class="dv-miss-app" data-app="${k}" href="${esc(a.url(D.miss))}" target="_blank" rel="noopener">${a.name}</a>`).join('')}</div>`;
  hydrateIcons(box);
}

export function handleCommand(text) {
  const t = text.toLowerCase().trim();
  let m;
  toast(`„${text}“`);
  if ((m = t.match(/^(?:navigier\w*|fahr\w*|route|bring mich|navigation)\s+(?:nach|zu|zur|zum|bis)\s+(.+)$/))) return searchAndRoute(m[1]);
  if (/navigation (beenden|stoppen|abbrechen)|route (beenden|abbrechen)/.test(t)) { endRoute(); speak('Navigation beendet.'); return; }
  // Before the short commands: "Spiel Don't Stop Me Now" must not stop the music.
  const radio = radioWish(text, RADIO_TAGS);
  if (radio?.stop) return player.pause();
  if (radio?.zap) return player.mode === 'radio' && player.stations.length > 1 ? player.zap(radio.zap) : playRadio({ any: true });
  if (radio) return playRadio(radio);
  const wish = playWish(text);
  const fav = wish?.wish && radioFavs().find((s) => compact(s.name) === compact(wish.wish)); // "Spiel SWR3"
  if (fav) return startStation(fav, radioFavs());
  if (wish?.stop) return player.pause();
  if (wish) return playQuery(wish.wish);
  if (/(nächst|überspring|skip)/.test(t) || t === 'weiter') return player.next();
  if (/(zurück|vorherig)/.test(t)) return player.prev();
  if (/(pause|stopp|stop|anhalten|ruhe)/.test(t)) return player.pause();
  if (/lauter/.test(t)) return setVol(0.15);
  if (/leiser/.test(t)) return setVol(-0.15);
  if (/(gefällt mir|favorit|like)/.test(t)) { if (player.track) hooks.toggleFav(player.track); return; }
  if (/(wie lange|wann .*an|ankunft)/.test(t) && D.route) return speak(etaSpeech());
  if (/(welcher song|welches lied|was läuft|wie heißt (der|das) (song|lied))/.test(t)) return hooks.recognize?.();
  speak('Das habe ich nicht verstanden.');
}

function setVol(d) {
  player.setVolume(Math.min(1, Math.max(0, player.settings.volume + d)));
  toast(`Lautstärke ${Math.round(player.settings.volume * 100)} %`);
}

// ---------- Map & position ----------
let leafletP;
function loadLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  leafletP ||= new Promise((res, rej) => {
    const css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = 'vendor/leaflet/leaflet.css';
    document.head.appendChild(css);
    const s = document.createElement('script');
    s.src = 'vendor/leaflet/leaflet.js';
    s.onload = () => res(window.L);
    s.onerror = () => rej(new Error('Karte konnte nicht geladen werden'));
    document.head.appendChild(s);
  });
  return leafletP;
}

async function initMap() {
  const L = await loadLeaflet().catch((e) => { toast(e.message); return null; });
  if (!L || !D.open) return;
  const g = geo();
  D.map = L.map('dv-map', { zoomControl: false, attributionControl: true }).setView([51.16, 10.45], 6);
  L.tileLayer(g.tiles, { maxZoom: 19, attribution: g.attribution }).addTo(D.map);
  D.map.on('dragstart', () => { D.follow = false; $('#dv-recenter').hidden = false; });
  if (D.pos) onPosition(D.pos, true);
}

function carIcon(heading) {
  return window.L.divIcon({
    className: 'dv-car',
    html: `<div class="dv-car-dot" style="transform:rotate(${heading || 0}deg)"><span></span></div>`,
    iconSize: [36, 36], iconAnchor: [18, 18],
  });
}

function startGeo() {
  if (!('geolocation' in navigator)) { setStatus('Standort wird nicht unterstützt'); return; }
  let last = null;
  D.watch = navigator.geolocation.watchPosition((p) => {
    const pos = { lat: p.coords.latitude, lng: p.coords.longitude, heading: p.coords.heading, t: p.timestamp };
    let speed = p.coords.speed;
    if ((speed == null || Number.isNaN(speed)) && last) {
      const dt = (pos.t - last.t) / 1000;
      speed = dt > 0 ? distance(last, pos) / dt : 0;
    }
    if (pos.heading == null && last && distance(last, pos) > 3) {
      pos.heading = (Math.atan2(pos.lng - last.lng, pos.lat - last.lat) * 180) / Math.PI;
    }
    last = pos;
    D.speed = Math.max(0, (speed || 0) * 3.6);
    onPosition(pos);
  }, (e) => setStatus(e.code === 1 ? 'Standortfreigabe fehlt – Karte ohne Position' : 'Kein GPS-Signal'), { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 });
}

// Exposed for tests and for a car head unit feeding positions.
export function onPosition(pos, initial = false) {
  D.pos = pos;
  const wasMoving = D.moving;
  D.moving = D.speed >= MOVING_KMH || (wasMoving && D.speed >= MOVING_KMH / 2);
  const sp = $('#dv-speed');
  if (sp) sp.textContent = Math.round(D.speed);
  setStatus('');
  if (wasMoving !== D.moving) renderLock();
  if (D.map) {
    const ll = [pos.lat, pos.lng];
    if (!D.marker) D.marker = window.L.marker(ll, { icon: carIcon(pos.heading), interactive: false }).addTo(D.map);
    else { D.marker.setLatLng(ll); D.marker.setIcon(carIcon(pos.heading)); }
    if (D.follow) D.map.setView(ll, initial || D.map.getZoom() < 14 ? 16 : D.map.getZoom(), { animate: !initial });
  }
  guide();
}

function setStatus(text) {
  const el = $('#dv-status');
  if (el) { el.textContent = text; el.hidden = !text; }
}

// ---------- Routing ----------
async function searchPlaces(q) {
  const g = geo();
  const u = new URLSearchParams({ q, format: 'json', limit: '5', 'accept-language': 'de', addressdetails: '0' });
  if (D.pos) u.set('viewbox', `${D.pos.lng - 1},${D.pos.lat + 1},${D.pos.lng + 1},${D.pos.lat - 1}`);
  const url = `${g.search}?${u}`;
  if (navigator.onLine) {
    const r = await fetch(url);
    if (!r.ok) throw new Error('Suche nicht erreichbar');
    const places = (await r.json()).map((x) => ({ name: x.display_name, lat: +x.lat, lng: +x.lon }));
    await rememberPlaces(q, places);
    await rememberPlaceNames(places);
    await cacheJson(url, places);
    return places;
  }
  const cached = await recallPlaces(q);
  if (cached.length) return cached;
  throw new Error('Ort offline nicht gespeichert');
}

async function searchAndRoute(q) {
  try {
    const res = await searchPlaces(q);
    if (!res.length) { speak(`Ich habe ${q} nicht gefunden.`); return; }
    await startRoute(res[0]);
  } catch (e) {
    toast(e.message);
    speak('Die Suche ist gerade nicht erreichbar.');
  }
}

async function fetchRoute(from, to) {
  const url = `${geo().route}/${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=geojson&steps=true`;
  let data;
  if (navigator.onLine) {
    const r = await fetch(url);
    if (!r.ok) throw new Error('Route nicht verfügbar');
    data = await r.json();
    await cacheJson(url, data);
  } else {
    data = await cachedJson(url);
    if (!data) throw new Error('Route offline nicht gespeichert');
  }
  const rt = data.routes?.[0];
  if (!rt) throw new Error('Keine Route gefunden');
  return {
    coords: rt.geometry.coordinates.map(([lng, lat]) => ({ lat, lng })),
    distance: rt.distance,
    duration: rt.duration,
    steps: rt.legs.flatMap((l) => l.steps).map((s) => ({
      type: s.maneuver.type, modifier: s.maneuver.modifier, exit: s.maneuver.exit, name: s.name,
      loc: { lat: s.maneuver.location[1], lng: s.maneuver.location[0] }, distance: s.distance,
    })),
  };
}

async function startRoute(dest, quiet = false) {
  if (!D.pos) { toast('Warte auf deinen Standort …'); speak('Ich warte noch auf deinen Standort.'); return; }
  try {
    const rt = await fetchRoute(D.pos, dest);
    D.route = { ...rt, dest };
    D.step = Math.min(1, rt.steps.length - 1);
    D.announced = {};
    D.offCount = 0;
    D.follow = true;
    D.results = [];
    drawRoute();
    renderSearch();
    if (!quiet) speak(`Route nach ${dest.name.split(',')[0]} berechnet. Fahrzeit ${fmtTime(rt.duration).replace(/\.$/, "")}. ${instruction(rt.steps[D.step])}.`);
    guide();
  } catch (e) {
    toast(e.message);
    if (!quiet) speak('Ich konnte keine Route berechnen.');
  }
}

function drawRoute() {
  if (!D.map || !D.route) return;
  if (D.line) D.line.remove();
  D.line = window.L.polyline(D.route.coords.map((c) => [c.lat, c.lng]), { color: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#8b5cf6', weight: 7, opacity: 0.9 }).addTo(D.map);
}

function endRoute() {
  D.route = null;
  if (D.line) { D.line.remove(); D.line = null; }
  $('#dv-maneuver').hidden = true;
  $('#dv-eta').hidden = true;
  renderSearch();
}

function remaining() {
  const r = D.route;
  const next = r.steps[D.step];
  const toNext = distance(D.pos, next.loc);
  const rest = r.steps.slice(D.step).reduce((s, x) => s + x.distance, 0);
  const dist = toNext + rest;
  return { dist, secs: r.duration * (dist / Math.max(1, r.distance)) };
}

function etaSpeech() {
  const { dist, secs } = remaining();
  const at = new Date(Date.now() + secs * 1000).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  return `Noch ${fmtDist(dist).replace('km', 'Kilometer').replace(' m', ' Meter')}, Ankunft um ${at} Uhr.`;
}

function guide() {
  const r = D.route;
  if (!r || !D.pos) return;
  let next = r.steps[D.step];
  let dist = distance(D.pos, next.loc);
  // Advance when the maneuver is reached – or already passed (closer to the following one than the maneuver itself is).
  const passed = () => {
    const after = r.steps[D.step + 1];
    return after && distance(D.pos, after.loc) < distance(next.loc, after.loc) - 20 && dist < 80;
  };
  while ((dist < 25 || passed()) && D.step < r.steps.length - 1) {
    D.step++;
    D.announced = {};
    next = r.steps[D.step];
    dist = distance(D.pos, next.loc);
  }
  if (next.type === 'arrive' && dist < 35) {
    speak(`Du hast dein Ziel erreicht. ${r.dest.name.split(',')[0]}.`);
    endRoute();
    return;
  }
  const text = instruction(next);
  if (dist <= 800 && dist > 250 && !D.announced.far) { D.announced.far = true; speak(`In ${spokenDist(dist)} ${text.charAt(0).toLowerCase() + text.slice(1)}.`); }
  else if (dist <= 120 && !D.announced.near) { D.announced.near = true; D.announced.far = true; speak(`Jetzt ${text.charAt(0).toLowerCase() + text.slice(1)}.`); }

  const man = $('#dv-maneuver');
  if (man) {
    man.hidden = false;
    man.innerHTML = `<span class="dv-arrow">${arrowFor(next)}</span><div><b>${fmtDist(dist)}</b><span>${esc(text)}</span></div>`;
  }
  const { dist: left, secs } = remaining();
  const eta = $('#dv-eta');
  if (eta) {
    eta.hidden = false;
    const at = new Date(Date.now() + secs * 1000).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    const ext = navApp() === 'melody' ? 'google' : navApp();
    eta.innerHTML = `<div><b>${at}</b><span>${fmtTime(secs)} · ${fmtDist(left)}</span></div>
      <button class="dv-handoff" data-action="dv-handoff" data-app="${ext}">${icon('explore')}<span>${NAV_APPS[ext].name}</span></button>
      <button class="dv-end" data-action="dv-end-route">Beenden</button>`;
    hydrateIcons(eta);
  }

  // Off-route → recalculate (at most every 15 s).
  if (distToRoute(D.pos, r.coords) > 70) {
    if (!navigator.onLine) { D.offCount = 0; return; }
    if (++D.offCount >= 3 && Date.now() - D.lastReroute > 15000) {
      D.lastReroute = Date.now();
      D.offCount = 0;
      speak('Route wird neu berechnet.');
      startRoute(r.dest, true);
    }
  } else {
    D.offCount = 0;
  }
}

// ---------- UI ----------
const locked = () => D.moving && Date.now() > D.passengerUntil;

function renderSearch() {
  const box = $('#dv-search');
  if (!box) return;
  if (D.route) { box.hidden = true; return; }
  box.hidden = false;
  if (locked()) {
    box.innerHTML = `<div class="dv-locked">${icon('mic')}<div><b>Während der Fahrt gesperrt</b><span>Sag „Navigiere nach …“ oder lass den Beifahrer tippen.</span></div></div>`;
  } else {
    const cur = navApp();
    box.innerHTML = `<form data-form="dv-search" class="dv-form">${icon('search')}<input id="dv-q" class="input plain" placeholder="Wohin geht's?" autocomplete="off" enterkeyhint="search"></form>
      <div class="dv-navapps" role="radiogroup" aria-label="Navigation mit">${Object.entries(NAV_APPS).map(([k, a]) => `<button class="dv-navapp${k === cur ? ' on' : ''}" role="radio" aria-checked="${k === cur}" data-action="dv-navapp" data-app="${k}">${a.name}</button>`).join('')}</div>
      ${D.results.length ? `<div class="dv-results">${D.results.map((x, i) => `<button class="dv-result" data-action="dv-go" data-i="${i}">${icon('explore')}<span>${esc(x.name)}</span></button>`).join('')}</div>` : ''}`;
  }
  hydrateIcons(box);
}

function renderLock() {
  renderSearch();
  renderMiss();
  const btn = $('#dv-passenger');
  if (btn) {
    btn.hidden = !D.moving;
    btn.classList.toggle('on', Date.now() < D.passengerUntil);
  }
  document.querySelector('.drive')?.classList.toggle('moving', locked());
}

function renderPlayer() {
  if (!D.open) return;
  const radio = player.mode !== 'library';
  const info = player.nowInfo();
  const t = radio ? null : player.track;
  const title = info.title;
  const artist = info.artist;
  $('#dv-title').textContent = title || 'Nichts ausgewählt';
  $('#dv-artist').textContent = artist || 'Tippe auf einen Mix';
  const c = $('#dv-cover');
  c.innerHTML = t ? coverHTML(t, 'dv') : `<div class="cover dv" style="--h:${hue(title || 'melody')}">${icon(radio ? 'radio' : 'note')}</div>`;
  setIcon($('#dv-play'), player.playing ? 'pause' : 'play');
  const fav = $('#dv-fav');
  fav.hidden = !t;
  fav.classList.toggle('fav', !!t?.favorite);
  setIcon(fav, t?.favorite ? 'heart' : 'heartOutline');
  renderProgress();
}

function renderProgress() {
  const bar = $('#dv-progress');
  if (!bar) return;
  const el = player.el;
  bar.style.width = player.mode === 'radio' ? '100%' : `${el.duration ? (el.currentTime / el.duration) * 100 : 0}%`;
}

function quickTiles() {
  const tiles = [
    ['dv-free', '', 'Freie Musik', 'waves', '#14b8a6', '#2563eb'],
    ['dv-mix', 'Roadtrip', 'Roadtrip', 'explore', '#22c55e', '#0ea5e9'],
    ['dv-mix', 'Gute Laune', 'Gute Laune', 'sparkle', '#f59e0b', '#ef4444'],
    ['dv-radio', '', 'Radio', 'radio', '#f97316', '#db2777'],
    ['dv-favs', '', 'Lieblingssongs', 'heart', '#ec4899', '#8b5cf6'],
    ['dv-catalog', '', 'Katalog', 'cloud', '#6366f1', '#06b6d4'],
  ];
  return tiles.map(([a, mood, label, ic, c1, c2]) => `<button class="dv-tile" style="--c1:${c1};--c2:${c2}" data-action="${a}" data-mood="${mood}">${icon(ic)}<span>${label}</span></button>`).join('');
}

function shell() {
  return `<div class="drive">
    <header class="dv-top">
      <button class="dv-exit" data-action="drive-close" aria-label="Fahrermodus beenden">${icon('close')}<span>Beenden</span></button>
      <button class="dv-offline" data-action="dv-cache-area" aria-label="Kartenbereich offline speichern">${icon('download')}<span>Karte speichern</span></button>
      <div class="dv-clock" id="dv-clock"></div>
      <div class="dv-speed"><b id="dv-speed">0</b><span>km/h</span></div>
      <button class="dv-pass" id="dv-passenger" data-action="dv-passenger" hidden>${icon('person')}<span>Beifahrer</span></button>
    </header>
    <div class="dv-map-wrap">
      <div id="dv-map"></div>
      <div class="dv-maneuver" id="dv-maneuver" hidden></div>
      <div class="dv-status" id="dv-status" hidden></div>
      <div class="dv-search" id="dv-search"></div>
      <div class="dv-eta" id="dv-eta" hidden></div>
      <button class="dv-recenter" id="dv-recenter" data-action="dv-recenter" hidden aria-label="Zentrieren">${icon('explore')}</button>
    </div>
    <div class="dv-player">
      <div class="dv-now">
        <div id="dv-cover"></div>
        <div class="dv-meta"><div class="dv-title" id="dv-title"></div><div class="dv-artist" id="dv-artist"></div>
          <div class="dv-bar"><i id="dv-progress"></i></div></div>
        <button class="dv-btn small" id="dv-fav" data-action="fav-current" aria-label="Favorit">${icon('heartOutline')}</button>
      </div>
      <div class="dv-controls">
        <button class="dv-btn" data-action="prev" aria-label="Zurück">${icon('prev')}</button>
        <button class="dv-btn play" id="dv-play" data-action="toggle" aria-label="Abspielen">${icon('play')}</button>
        <button class="dv-btn" data-action="next" aria-label="Weiter">${icon('next')}</button>
        <button class="dv-btn voice" id="dv-voice" data-action="dv-voice" aria-label="Sprachbefehl">${icon('mic')}</button>
      </div>
      <div class="dv-miss" id="dv-miss" hidden></div>
      <div class="dv-tiles" id="dv-tiles">${quickTiles()}</div>
    </div>
  </div>`;
}

function tickClock() {
  const el = $('#dv-clock');
  if (el) el.textContent = new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
}

async function keepAwake() {
  try { D.wake = await navigator.wakeLock?.request('screen'); } catch { /* not allowed */ }
}
const onVisible = () => { if (D.open && document.visibilityState === 'visible') keepAwake(); };

export async function openDrive() {
  if (D.open) return;
  D.open = true;
  const el = $('#drive');
  el.innerHTML = shell();
  el.hidden = false;
  hydrateIcons(el);
  tickClock();
  D.clock = setInterval(tickClock, 15000);
  D.watchTimer = setInterval(watchConnection, 1500);
  renderPlayer();
  renderLock();
  keepAwake();
  document.addEventListener('visibilitychange', onVisible);
  startGeo();
  await initMap();
  if (!localStorage.getItem('melody.driveHint')) {
    try { localStorage.setItem('melody.driveHint', '1'); } catch { /* ignore */ }
    toast('Sicher fahren: Während der Fahrt bedienst du Melody per Sprache.');
  }
}

export function closeDrive() {
  if (!D.open) return;
  D.open = false;
  if (D.watch != null) navigator.geolocation.clearWatch(D.watch);
  D.watch = null;
  clearInterval(D.clock);
  clearInterval(D.watchTimer);
  D.wish++; // drop searches that are still running
  D.wake?.release?.().catch(() => {});
  D.wake = null;
  document.removeEventListener('visibilitychange', onVisible);
  if ('speechSynthesis' in window) speechSynthesis.cancel();
  player.duck(false);
  D.map?.remove();
  Object.assign(D, { map: null, marker: null, line: null, route: null, moving: false, pos: null, results: [], miss: '', toldEmpty: false });
  $('#drive').hidden = true;
  $('#drive').innerHTML = '';
}

export const isDriveOpen = () => D.open;

player.addEventListener('track', renderPlayer);
player.addEventListener('state', renderPlayer);
player.addEventListener('time', () => { if (D.open) renderProgress(); });
player.addEventListener('error', onPlayerError);

async function playIds(ids) {
  const ok = ids.filter((id) => playable(getTrack(id)));
  if (!ok.length) { toast('Keine abspielbaren Titel.'); return; }
  player.playList(ok, 0);
}

export const driveActions = {
  drive: () => openDrive(),
  'drive-close': () => closeDrive(),
  'dv-cache-area': async () => {
    if (!D.pos) { toast('Warte auf deinen Standort …'); return; }
    toast('Speichere Kartenbereich offline …', true);
    try {
      const result = await cacheOfflineArea(geo().tiles, D.pos.lat, D.pos.lng);
      toast(`${result.saved} von ${result.total} Kartenkacheln gespeichert`);
      speak(`${result.saved} Kartenkacheln offline gespeichert.`);
    } catch (e) {
      toast(e.message);
    }
  },
  'dv-voice': () => listen(),
  'dv-passenger': () => {
    D.passengerUntil = Date.now() + PASSENGER_MIN * 60000;
    toast(`Beifahrer-Bedienung für ${PASSENGER_MIN} Minuten freigeschaltet`);
    renderLock();
  },
  'dv-recenter': () => {
    D.follow = true;
    $('#dv-recenter').hidden = true;
    if (D.pos && D.map) D.map.setView([D.pos.lat, D.pos.lng], 16);
  },
  'dv-go': (el) => {
    const dest = D.results[+el.dataset.i];
    if (openNavApp(dest)) { D.results = []; renderSearch(); return; }
    startRoute(dest);
  },
  'dv-navapp': (el) => {
    try { localStorage.setItem(NAV_KEY, el.dataset.app); } catch { /* private mode: choice lasts until reload */ }
    renderSearch();
    if (el.dataset.app !== 'melody') toast(`Ziele öffnen jetzt in ${NAV_APPS[el.dataset.app].name}. Die Musik läuft weiter.`);
  },
  'dv-handoff': (el) => { if (D.route) openNavApp(D.route.dest, el.dataset.app); },
  'dv-end-route': () => { endRoute(); speak('Navigation beendet.'); },
  'dv-free': () => playFree(),
  'dv-radio': () => playRadio({ any: true }),
  'dv-miss-close': () => setMiss(''),
  'dv-mix': (el) => playIds(localMix('', el.dataset.mood).ids),
  'dv-favs': () => {
    const ids = state.tracks.filter((t) => t.favorite).map((t) => t.id);
    if (!ids.length) { toast('Noch keine Lieblingssongs.'); return; }
    playIds(ids);
  },
  'dv-catalog': async () => playIds((await ensureTracks(await loadCatalog())).map((t) => t.id)),
};

export const driveForms = {
  'dv-search': async (form) => {
    if (locked()) return;
    const q = form.querySelector('#dv-q').value.trim();
    if (!q) return;
    try {
      D.results = await searchPlaces(q);
      if (!D.results.length) toast('Kein Ort gefunden');
    } catch (e) {
      toast(e.message);
    }
    renderSearch();
  },
};

// Test hook: simulate driving without GPS.
window.__melodyDrive = { onPosition: (p, kmh = 0) => { D.speed = kmh; onPosition(p); }, state: D, handleCommand };
