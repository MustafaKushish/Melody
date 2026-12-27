// The portable form of a library (playlists, favourites, radio stations, podcasts) and how two versions of it are
// merged. Used by the sync between devices and by the backup file. Pure logic, no DOM – see tests/library-data.test.mjs.
//
// A song is described by a key that is the same on every device: cat:… (Melody catalog), aud:… (Audius),
// jam:… (Jamendo), ia:… (Internet Archive) or own:file name|size for the listener's own files. The audio itself is never included.

export const EMPTY = Object.freeze({ v: 1, playlists: [], favs: [], radio: [], pods: [] });

const text = (v, n) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const web = (v, httpsOnly = true) => {
  try {
    const u = new URL(String(v));
    return u.protocol === 'https:' || (!httpsOnly && u.protocol === 'http:') ? u.href.slice(0, 1000) : '';
  } catch { return ''; }
};
const arr = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []);
const unique = (list, key) => { const seen = new Set(); return list.filter((x) => x && !seen.has(x[key]) && seen.add(x[key])); };

const KEY = /^(?:cat:[\w-]{1,80}|aud:[\w-]{1,40}|jam:\d{1,20}|ia:[\w.-]{1,100}\/[\w.~%!*()-]{1,400}|own:.{1,400})$/;
export function keyOf(t) {
  if (t.source === 'catalog' || t.source === 'audius' || t.source === 'jamendo' || t.source === 'archive') return t.id;
  const s = t.fileName ? `${t.fileName}|${t.size || 0}` : `${t.title}|${t.artist}`;
  return `own:${text(s.normalize('NFC'), 390)}`; // macOS and Windows spell umlauts in file names differently
}
export function refOf(t) {
  const r = { k: keyOf(t), t: t.title, a: t.artist };
  if (['audius', 'jamendo', 'archive'].includes(t.source)) Object.assign(r, { d: t.duration || 0, g: t.genre || '', art: t.artwork || '', url: t.source === 'jamendo' ? t.url : '' });
  return cleanRef(r);
}
export function cleanRef(r) {
  const k = text(r?.k, 510);
  if (!KEY.test(k)) return null;
  const out = { k, t: text(r.t, 200), a: text(r.a, 200) };
  if (/^(?:aud|jam|ia):/.test(k)) {
    Object.assign(out, { d: num(r.d), g: text(r.g, 60), art: web(r.art) });
    if (k.startsWith('jam:')) {
      const url = web(r.url);
      if (!url || !/(^|\.)jamendo\.com$/.test(new URL(url).hostname)) return null;
      out.url = url;
    }
  }
  return out;
}
const refs = (v) => unique(arr(v, 5000).map(cleanRef), 'k');
const station = (s) => {
  const url = web(s?.url, false);
  const id = text(s?.id, 80);
  return url && /^[\w-]+$/.test(id) ? { id, name: text(s.name, 150) || 'Sender', url, favicon: web(s.favicon), tags: text(s.tags, 150), country: text(s.country, 5), codec: text(s.codec, 20), bitrate: num(s.bitrate) } : null;
};
const pod = (p) => {
  const feed = /^podcasts\/[\w-]+\/feed\.xml$/.test(p?.feed) ? p.feed : web(p?.feed, false);
  return feed ? { feed, title: text(p.title, 200) || 'Podcast', author: text(p.author, 200), image: /^podcasts\/[\w-]+\/[\w-]+\.jpg$/.test(p.image) ? p.image : web(p.image) } : null;
};

import { cleanSmartRules } from './smart-playlists.js';

// Data from the server or from a file is never trusted as it is.
export function cleanDoc(d) {
  if (!d || typeof d !== 'object' || d.v !== 1) return null;
  return {
    v: 1,
    playlists: unique(arr(d.playlists, 1000).map((p) => (/^[\w-]{1,64}$/.test(p?.id) ? {
      id: p.id,
      name: text(p.name, 100) || 'Playlist',
      createdAt: num(p.createdAt),
      items: refs(p.items),
      ...(() => {
        const smart = cleanSmartRules(p.smart);
        return smart ? { smart } : {};
      })(),
    } : null)), 'id'),
    favs: refs(d.favs), radio: unique(arr(d.radio, 500).map(station), 'id'), pods: unique(arr(d.pods, 500).map(pod), 'feed'),
  };
}

// What counts as a difference: names, songs and their order. Not covers or durations.
const plKey = (p) => JSON.stringify([p.name, p.items.map((r) => r.k), p.smart || null]);
export function fingerprint(d) {
  return JSON.stringify([
    d.playlists.map((p) => [p.id, plKey(p)]).sort((a, b) => (a[0] < b[0] ? -1 : 1)),
    d.favs.map((r) => r.k).sort(), d.radio.map((s) => s.id).sort(), d.pods.map((p) => p.feed).sort(),
  ]);
}

// Three-way merge of a list: `base` is what both sides had last time. Added on either side stays, removed on either side goes.
function mergeList(base, local, remote, key) {
  const ids = (l) => new Set(l.map((x) => x[key]));
  const [b, l, r] = [ids(base), ids(local), ids(remote)];
  const out = remote.filter((x) => l.has(x[key]) || !b.has(x[key]));
  local.forEach((x, i) => {
    if (r.has(x[key]) || b.has(x[key])) return;
    // New here: keep it behind the song it follows on this device.
    let at = out.length;
    for (let j = i - 1; j >= 0; j--) { const p = out.findIndex((y) => y[key] === local[j][key]); if (p >= 0) { at = p + 1; break; } }
    if (i === 0 && out.length) at = 0;
    out.splice(at, 0, x);
  });
  return out;
}

export function merge(base, local, remote) {
  const by = (d) => new Map(d.playlists.map((p) => [p.id, p]));
  const [B, L, R] = [by(base), by(local), by(remote)];
  const same = (x, y) => (x && plKey(x)) === (y && plKey(y));
  const playlists = [];
  for (const id of new Set([...R.keys(), ...L.keys()])) {
    const [b, l, r] = [B.get(id), L.get(id), R.get(id)];
    let p;
    if (same(l, r) || same(l, b)) p = r;
    else if (same(r, b)) p = l;
    else if (!l || !r) p = l || r; // deleted on one side, changed on the other: nothing gets lost
    else p = { ...r, name: l.name !== b?.name ? l.name : r.name, items: mergeList(b?.items || [], l.items, r.items, 'k') };
    if (p) playlists.push(p);
  }
  playlists.sort((x, y) => x.createdAt - y.createdAt);
  return {
    v: 1, playlists,
    favs: mergeList(base.favs, local.favs, remote.favs, 'k'),
    radio: mergeList(base.radio, local.radio, remote.radio, 'id'),
    pods: mergeList(base.pods, local.pods, remote.pods, 'feed'),
  };
}

// Songs of a playlist that this device doesn't have are kept aside with their place in the list.
export function split(items, find) {
  const ids = [], missing = [];
  items.forEach((ref, at) => { const id = find(ref); if (id) { if (!ids.includes(id)) ids.push(id); } else missing.push({ at, ref }); });
  return { ids, missing };
}
export function join(present, missing = []) {
  const out = [...present];
  for (const { at, ref } of [...missing].sort((a, b) => a.at - b.at)) out.splice(Math.min(at, out.length), 0, ref);
  return unique(out, 'k');
}

// ---------- Backup: histories and settings ----------
// Text from a file must not be able to become markup anywhere in the app.
export function harmless(v, depth = 0) {
  if (typeof v === 'string') return v.slice(0, 5000).replace(/</g, '‹').replace(/>/g, '›').replace(/"/g, '”');
  if (typeof v === 'number' || typeof v === 'boolean' || v === null) return v;
  if (depth > 12 || typeof v !== 'object') return null;
  if (Array.isArray(v)) return v.slice(0, 20000).map((x) => harmless(x, depth + 1));
  return Object.fromEntries(Object.entries(v).filter(([k]) => k !== '__proto__').map(([k, x]) => [harmless(k), harmless(x, depth + 1)]));
}
// Lists of events (newest first): both, without doubles. Objects: what is on the device wins.
export function mergeHistory(own, saved) {
  if (own == null) return saved;
  if (Array.isArray(own) && Array.isArray(saved)) {
    const have = new Set(own.map((x) => JSON.stringify(x)));
    return [...own, ...saved.filter((x) => !have.has(JSON.stringify(x)))].sort((a, b) => num(b?.at) - num(a?.at));
  }
  if (typeof own === 'object' && typeof saved === 'object' && saved && !Array.isArray(own) && !Array.isArray(saved)) return { ...saved, ...own };
  return own;
}
