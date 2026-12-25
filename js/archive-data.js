// Reads what archive.org answers: which albums may be used freely and which files are the songs.
// Pure logic, no DOM – see tests/archive-data.test.mjs.
const one = (v) => String((Array.isArray(v) ? v[0] : v) ?? '').trim();

// Only licences that allow use by everybody: public domain, CC0, CC BY and CC BY-SA. "NC" and "ND" stay out.
export function licence(url) {
  const m = /^https?:\/\/(?:www\.)?creativecommons\.org\/(licenses|publicdomain)\/([a-z-]+)(?:\/(\d\.\d))?/i.exec(one(url));
  if (!m) return null;
  const [kind, name, v] = [m[1].toLowerCase(), m[2].toLowerCase(), m[3] || ''];
  if (kind === 'publicdomain') return { name: name === 'zero' ? 'CC0' : 'Gemeinfrei', url: one(url) };
  if (name === 'publicdomain') return { name: 'Gemeinfrei', url: one(url) };
  if (name !== 'by' && name !== 'by-sa') return null;
  return { name: `CC ${name.toUpperCase()}${v ? ' ' + v : ''}`, url: one(url) };
}

// "Lina - Nacht [USC-WR-1203.0034]" → "Nacht": labels like to add the artist and their catalogue number.
const tidy = (title, artist) => {
  const t = title.replace(/\s*\[[a-z][\w.-]*\d[\w.-]*\]\s*/gi, ' ').trim();
  const cut = t.toLowerCase().startsWith(artist.toLowerCase()) ? t.slice(artist.length).replace(/^\s+[-–—:]\s+/, '\n') : t;
  return cut[0] === '\n' && cut.length > 1 ? cut.slice(1) : t;
};

export function albumOf(doc) {
  const l = licence(doc?.licenseurl);
  const id = one(doc?.identifier);
  if (!l || !/^[\w.-]{1,100}$/.test(id)) return null;
  const artist = one(doc.creator) || 'Unbekannt';
  return { id, title: tidy(one(doc.title), artist) || id, artist, year: (one(doc.year) || one(doc.date)).slice(0, 4), licence: l };
}

const seconds = (v) => {
  const p = String(v ?? '').split(':').map(Number);
  return p.length && p.every(Number.isFinite) ? p.reduce((s, x) => s * 60 + x, 0) : 0;
};
const encode = (name) => encodeURIComponent(name).replace(/'/g, '%27');
const better = (f) => (/^VBR MP3$/i.test(f.format) ? 3 : /^MP3$/i.test(f.format) ? 2 : /^(128|192|256|320)/.test(f.format) ? 1 : 0);

// The same song is often there in several qualities: one file per song, in album order.
export function songsOf(meta) {
  const album = albumOf(meta?.metadata);
  if (!album || one(meta.metadata['access-restricted-item']) === 'true') return { album: null, songs: [] };
  const best = new Map();
  for (const f of meta.files || []) {
    if (!/mp3/i.test(f.format || '') || !/\.mp3$/i.test(f.name || '') || f.private === 'true') continue;
    const key = String(f.source === 'derivative' && f.original ? f.original : f.name).replace(/\.\w+$/, '').replace(/_(vbr|64kb)$/i, '');
    if (!best.has(key) || better(f) > better(best.get(key))) best.set(key, f);
  }
  const songs = [...best.values()].map((f) => ({
    file: encode(f.name), no: parseInt(f.track, 10) || 0, duration: seconds(f.length),
    title: one(f.title) || f.name.replace(/^.*\//, '').replace(/\.mp3$/i, '').replace(/^\d+[\s._-]+/, '').replace(/_/g, ' '),
    artist: one(f.artist) || one(f.creator) || album.artist,
  })).filter((s) => s.file.length <= 400);
  songs.sort((a, b) => a.no - b.no || (a.file < b.file ? -1 : 1));
  return { album, songs };
}

// Search terms go into a query language: only letters and digits get through.
export const words = (q) => String(q).normalize('NFC').replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\b(AND|OR|NOT|TO)\b/g, (w) => w.toLowerCase()).trim().slice(0, 80);
