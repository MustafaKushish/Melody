// Live radio: the free directory radio-browser.info and the saved stations.
import { changed } from './db.js';

const FAV_KEY = 'melody.radioFavs';
export const RADIO_TAGS = ['Pop', 'Rock', 'Hip-Hop', 'Electronic', 'Jazz', 'Klassik', 'Chillout', 'Schlager', 'Dance', 'News', '80s', 'Lofi'];
const TAG_QUERY = { Klassik: 'classical', 'Hip-Hop': 'hiphop', Electronic: 'electronic', News: 'news', Chillout: 'chillout', Lofi: 'lofi' };

let favs = (() => { try { const l = JSON.parse(localStorage.getItem(FAV_KEY) || '[]'); return Array.isArray(l) ? l : []; } catch { return []; } })();
export const radioFavs = () => favs;
export const isRadioFav = (id) => favs.some((f) => f.id === id);
export function setRadioFavs(list) {
  favs = list;
  try { localStorage.setItem(FAV_KEY, JSON.stringify(favs)); } catch { /* storage full */ }
  changed();
}
export function toggleRadioFav(s) {
  const had = isRadioFav(s.id);
  setRadioFavs(had ? favs.filter((f) => f.id !== s.id) : [...favs, s]);
  return !had;
}

async function radioApi(path) {
  for (const host of ['de1', 'nl1', 'at1']) {
    try {
      const r = await fetch(`https://${host}.api.radio-browser.info/json/${path}`, { signal: AbortSignal.timeout(8000) });
      if (r.ok) return await r.json();
    } catch { /* try next mirror */ }
  }
  throw new Error('Radio-Verzeichnis nicht erreichbar');
}

const toStation = (s) => ({
  id: s.stationuuid,
  name: (s.name || 'Unbekannter Sender').trim(),
  url: s.url_resolved || s.url,
  favicon: /^https:\/\//.test(s.favicon || '') ? s.favicon : '',
  tags: (s.tags || '').split(',').slice(0, 3).join(', '),
  country: s.countrycode || '',
  codec: s.codec || '',
  bitrate: s.bitrate || 0,
});

// Most popular first. Without name and genre: what Germany listens to.
export async function findStations({ query = '', tag = '', country = query || tag ? '' : 'DE', limit = 60 } = {}) {
  const params = new URLSearchParams({ limit: String(limit), hidebroken: 'true', order: 'clickcount', reverse: 'true' });
  if (query) params.set('name', query);
  if (tag) params.set('tag', TAG_QUERY[tag] || tag.toLowerCase());
  if (country) params.set('countrycode', country);
  const list = (await radioApi('stations/search?' + params)).map(toStation);
  const secure = location.protocol === 'https:';
  const seen = new Set();
  return list.filter((s) => /^https?:\/\//.test(s.url) && (!secure || s.url.startsWith('https://')))
    .filter((s) => (seen.has(s.name.toLowerCase()) ? false : seen.add(s.name.toLowerCase())));
}
