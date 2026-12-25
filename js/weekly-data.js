// Puts the weekly mix together. Pure logic, no DOM – see tests/weekly-data.test.mjs.
const DAY = 86400000;
const pad = (n) => String(n).padStart(2, '0');
// The Monday a day belongs to; a new Monday means a new mix.
export function mondayOf(d = new Date()) {
  const m = new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7));
  return `${m.getFullYear()}-${pad(m.getMonth() + 1)}-${pad(m.getDate())}`;
}
export function seeded(text) {
  let h = 2166136261;
  for (const c of text) h = Math.imul(h ^ c.codePointAt(0), 16777619);
  return () => { h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
}

// What somebody likes: listening time of the last weeks, hearts and play counts.
export function taste(tracks, days = {}, now = Date.now()) {
  const artists = new Map(), genres = new Map();
  const add = (m, k, v) => { if (k) m.set(k.toLowerCase(), (m.get(k.toLowerCase()) || 0) + v); };
  for (const [day, d] of Object.entries(days)) {
    const age = (now - new Date(day + 'T12:00').getTime()) / DAY;
    if (!(age < 60)) continue;
    const w = age < 14 ? 2 : 1;
    for (const [a, s] of Object.entries(d?.artists || {})) add(artists, a, (s / 60) * w);
    for (const [g, s] of Object.entries(d?.genres || {})) add(genres, g, (s / 60) * w);
  }
  for (const t of tracks) {
    const v = (t.favorite ? 6 : 0) + Math.min(t.plays || 0, 20) * 0.5;
    if (v) { add(artists, t.artist, v); add(genres, t.genre, v); }
  }
  const order = (m) => [...m].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  return { artists, genres, topGenres: order(genres).slice(0, 3) };
}

// Two songs from the library, one new song, and so on. At most three songs per artist, never two in a row.
export function buildWeek({ tracks, days = {}, fresh = [], rnd = Math.random, now = Date.now(), size = 30 }) {
  const { artists, genres } = taste(tracks, days, now);
  const score = (t) => rnd() * 3 + Math.log1p(artists.get((t.artist || '').toLowerCase()) || 0) * 1.4 + Math.log1p(genres.get((t.genre || '').toLowerCase()) || 0)
    + (t.favorite ? 1.5 : 0) - (t.lastPlayed > now - 3 * DAY ? 2.5 : 0);
  const rank = (list) => list.map((t) => [score(t), t]).sort((a, b) => b[0] - a[0]).map(([, t]) => t);
  const have = new Set(tracks.map((t) => t.id));
  const known = rank(tracks), news = rank(fresh.filter((t) => !have.has(t.id)));
  const out = [], per = new Map();
  const take = (list) => {
    const last = out[out.length - 1]?.artist;
    let i = list.findIndex((t) => t.artist !== last && (per.get(t.artist) || 0) < 3);
    if (i < 0) i = list.findIndex((t) => (per.get(t.artist) || 0) < 3);
    if (i < 0) return false;
    const [t] = list.splice(i, 1);
    per.set(t.artist, (per.get(t.artist) || 0) + 1);
    out.push(t);
    return true;
  };
  while (out.length < size) {
    const wantNew = out.length % 3 === 2;
    if (!(wantNew ? take(news) || take(known) : take(known) || take(news))) break;
  }
  return out;
}
