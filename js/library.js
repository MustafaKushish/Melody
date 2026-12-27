// Reads the library of this device into its portable form and puts a portable library back into place.
import { db } from './db.js';
import { state, getTrack } from './core.js';
import { keyOf, refOf, split, join, fingerprint } from './library-data.js';
import { loadCatalog, ensureTrack, keepTrack } from './catalog.js';
import { toTrack as audiusTrack } from './audius.js';
import { toTrack as jamendoTrack } from './jamendo.js';
import { toTrack as archiveTrack } from './archive.js';
import { radioFavs, setRadioFavs } from './radio.js';
import { subscriptions, setSubscriptions } from './podcasts.js';
import { player } from './player.js';

const FAVS_AWAY = '__favs-away'; // favourites whose file is not on this device, kept next to the songs
let favsAway = null;
const loadAway = async () => (favsAway ||= (await db.get('files', FAVS_AWAY)) || []);

export async function readLibrary() {
  const away = await loadAway();
  return {
    v: 1,
    playlists: state.playlists.map((p) => ({ id: p.id, name: p.name, createdAt: p.createdAt || 0, items: join(p.trackIds.map(getTrack).filter(Boolean).map(refOf).filter(Boolean), p.missing), ...(p.smart ? { smart: p.smart } : {}) })),
    favs: join(state.tracks.filter((t) => t.favorite).map(refOf).filter(Boolean), away.map((ref) => ({ at: Infinity, ref }))),
    radio: radioFavs().map((s) => ({ ...s })), pods: subscriptions(),
  };
}

export const findRef = (ref) => getTrack(ref.k) || (ref.k.startsWith('own:') ? state.tracks.find((t) => keyOf(t) === ref.k) : null);
// Turns a description into a song that can be played. Streamed songs are ready at once and are only kept if somebody
// wants to; own files have to be on the device already.
export async function openRef(ref) {
  if (ref.k.startsWith('cat:')) {
    const c = (await loadCatalog()).find((x) => 'cat:' + x.id === ref.k);
    return c ? ensureTrack(c) : null;
  }
  const id = ref.k.slice(4);
  if (ref.k.startsWith('aud:')) {
    return getTrack(ref.k) || audiusTrack({ id, title: ref.t, user: { name: ref.a }, duration: ref.d, genre: ref.g, artwork: { '480x480': ref.art } });
  }
  if (ref.k.startsWith('jam:')) {
    const t = getTrack(ref.k) || jamendoTrack({ id, name: ref.t, artist_name: ref.a, duration: ref.d, image: ref.art, audio: ref.url });
    if (t.temp && ref.g) t.genre = ref.g;
    return t;
  }
  if (ref.k.startsWith('ia:')) return archiveTrack({ path: ref.k.slice(3), title: ref.t, artist: ref.a, duration: ref.d, genre: ref.g });
  return findRef(ref) || null;
}
const bringIn = async (ref) => keepTrack(await openRef(ref));

// Writes `doc` to this device. Returns false without touching anything if the library was changed in the meantime.
export async function writeLibrary(doc, before) {
  const away = await loadAway();
  const wanted = new Map([...doc.playlists.flatMap((p) => p.items), ...doc.favs].map((r) => [r.k, r]));
  const have = new Set(state.tracks.map(keyOf));
  for (const [k, ref] of wanted) if (!have.has(k) && !k.startsWith('own:')) await bringIn(ref).catch(() => null);
  if (fingerprint(await readLibrary()) !== fingerprint(before)) return false;

  const byKey = new Map(state.tracks.map((t) => [keyOf(t), t]));
  const find = (ref) => byKey.get(ref.k)?.id;
  const writes = [];
  const keep = new Set(doc.playlists.map((p) => p.id));
  for (const p of state.playlists) if (!keep.has(p.id)) writes.push(db.del('playlists', p.id));
  const old = new Map(state.playlists.map((p) => [p.id, p]));
  state.playlists = doc.playlists.map((d) => {
    const { ids, missing } = split(d.items, find);
    const p = old.get(d.id) || { id: d.id, createdAt: d.createdAt || Date.now() };
    const next = { name: d.name, trackIds: ids, missing, ...(d.smart ? { smart: d.smart } : {}) };
    if (!d.smart) delete p.smart;
    if (JSON.stringify([p.name, p.trackIds, p.missing || [], p.smart || null]) !== JSON.stringify([d.name, ids, missing, d.smart || null])) { Object.assign(p, next); writes.push(db.put('playlists', p)); }
    return p;
  }).sort((a, b) => a.createdAt - b.createdAt);

  const fav = new Set(doc.favs.map((r) => r.k));
  for (const [k, t] of byKey) if (!!t.favorite !== fav.has(k)) { t.favorite = fav.has(k); writes.push(db.put('tracks', t)); }
  const nextAway = doc.favs.filter((r) => !byKey.has(r.k));
  if (JSON.stringify(nextAway) !== JSON.stringify(away)) { favsAway = nextAway; writes.push(db.put('files', nextAway, FAVS_AWAY)); }

  const differs = (a, b, key) => JSON.stringify(a.map((x) => x[key]).sort()) !== JSON.stringify(b.map((x) => x[key]).sort());
  if (differs(doc.radio, radioFavs(), 'id')) setRadioFavs(doc.radio);
  if (differs(doc.pods, subscriptions(), 'feed')) setSubscriptions(doc.pods);
  await Promise.all(writes);
  player.emit('state'); // hearts in the player
  return true;
}

// After an import: songs that a playlist was waiting for move into their place.
export async function adoptMissing() {
  const away = await loadAway();
  if (!away.length && !state.playlists.some((p) => p.missing?.length)) return false;
  const have = new Set(state.tracks.map(keyOf));
  const waiting = [...away, ...state.playlists.flatMap((p) => (p.missing || []).map((m) => m.ref))];
  if (!waiting.some((r) => have.has(r.k) || (!r.k.startsWith('own:') && navigator.onLine))) return false;
  const lib = await readLibrary();
  return writeLibrary(lib, lib);
}

// A file is deleted from this device only: its place in playlists and favourites stays for the other devices.
export async function parkTrack(t) {
  const ref = refOf(t);
  if (!ref) return;
  if (t.favorite) { favsAway = [...(await loadAway()), ref]; await db.put('files', favsAway, FAVS_AWAY); }
  for (const p of state.playlists) {
    if (!p.trackIds.includes(t.id)) continue;
    const at = join(p.trackIds.map(getTrack).filter(Boolean).map(refOf).filter(Boolean), p.missing).findIndex((r) => r.k === ref.k);
    p.missing = [...(p.missing || []), { at, ref }];
  }
}
export const forgetAway = () => { favsAway = []; };
