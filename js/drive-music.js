// Fahrermodus: understanding music wishes and noticing a lost connection. Pure logic, no DOM – see tests/drive-music.test.mjs.

export const norm = (s) => String(s || '').toLowerCase().replace(/ß/g, 'ss').normalize('NFD').replace(/[\u0300-\u036f'’]/g, '')
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// "mir bitte das Lied Halo von Beyoncé" -> "Halo von Beyoncé"
const LEAD = /^(?:mir|uns|bitte|mal|jetzt|etwas|was|musik|playlist|von|(?:das|den|die|ein|einen)\s+(?:lied|song|titel|playlist))\s+/i;
export function cleanWish(text) {
  let q = String(text || '').trim();
  while (LEAD.test(q)) q = q.replace(LEAD, '');
  return q.replace(/\s+(?:bitte|ab)$/i, '').replace(/^(?:mir|uns|bitte|mal|jetzt|etwas|was|musik)$/i, '').trim();
}

// What a sentence starting with "Spiel …" / "Hör …" asks for: a song wish, or a plain player command.
export function playWish(text) {
  const t = String(text || '').trim();
  if (/^hör\w*\s+(?:bitte\s+)?auf\b/i.test(t)) return { stop: true };
  const m = t.match(/^(?:spiel\w*|hör\w*|play|leg)(?:\s+(?:auf\s+)?(.*))?$/i);
  if (!m) return null;
  const rest = (m[1] || '').trim();
  // "Spiel den nächsten Song", "Spiel weiter", "Spiel lauter" are commands, not titles.
  if (/^(?:bitte\s+)?(?:(?:den|das|die)\s+)?(?:nächste[ns]?|vorherige[ns]?)(?:\s+(?:song|lied|titel))?$/i.test(rest) || /^(?:bitte\s+)?(?:lauter|leiser|zurück)$/i.test(rest)) return null;
  if (/^weiter$/i.test(rest)) return { wish: '' };
  return { wish: rest };
}

// "Spiel Radio SWR3", "Radio an", "Jazzradio", "nächster Sender". Answers what is wanted, or null if it isn't about radio.
export function radioWish(text, tags = []) {
  const t = String(text || '').trim().replace(/[.!?]+$/, '');
  if (/^radio (?:aus|ausschalten|stopp?|beenden)$|^(?:mach|schalte?)\s+(?:bitte\s+)?(?:das\s+)?radio aus$/i.test(t)) return { stop: true };
  const z = t.match(/^(?:spiel\w*\s+)?(?:(?:den|einen)\s+)?(nächste[rn]?|andere[rn]?|vorherige[rn]?|letzte[rn]?)\s+(?:radio)?sender$/i);
  if (z) return { zap: /^(?:vor|letz)/i.test(z[1]) ? -1 : 1 };
  const m = t.match(/^(?:(?:spiel\w*|hör\w*|play|starte|öffne|mach|schalte?)\s+)?(?:(?:mir|uns|bitte|mal|jetzt|das|den|die|einen|ein|etwas)\s+)*(.*)$/i);
  const rest = m[1].trim();
  if (/^radio(?:\s+(?:an|ein|einschalten|starten|bitte|hören))?$/i.test(rest)) return { any: true };
  const x = rest.match(/^(?:radiosender|sender|radio)\s+(?:mit\s+)?(.+?)(?:\s+(?:an|ein|bitte))?$/i) || rest.match(/^(.+?)[\s-]*(?:radiosender|radio|sender)$/i);
  if (!x) return null;
  const name = x[1].trim();
  const tag = tags.find((g) => compact(g) === compact(name.replace(/[\s-]*musik$/i, '')));
  return tag ? { tag } : { name, title: rest };
}
export const compact = (s) => norm(s).replace(/ /g, '');
// The station that was meant: the exact name first, then names starting with it. Speech recognition writes "SWR 3".
export function pickStation(list, name) {
  const want = compact(name);
  if (!want) return null;
  const names = list.map((s) => compact(s.name).replace(/^radio/, ''));
  const w = want.replace(/^radio/, '') || want;
  const at = [names.findIndex((n) => n === w), names.findIndex((n) => n.startsWith(w)), names.findIndex((n) => n.includes(w))].find((i) => i >= 0);
  return at === undefined ? null : list[at];
}

// Spoken genre -> genre name at Audius.
const GENRE_WORDS = {
  'Hip-Hop/Rap': ['hip hop', 'hiphop', 'rap'], Pop: ['pop', 'popmusik'], 'R&B/Soul': ['r b', 'rnb', 'r n b', 'r and b', 'soul'],
  Electronic: ['electronic', 'elektro', 'electro', 'elektronisch', 'elektronische', 'edm'], 'Lo-Fi': ['lo fi', 'lofi'], House: ['house'],
  Techno: ['techno'], Dancehall: ['dancehall'], Latin: ['latin', 'latino'], World: ['weltmusik'], Rock: ['rock', 'rockmusik'],
  Alternative: ['alternative'], Jazz: ['jazz'], Ambient: ['ambient'], Classical: ['klassik', 'klassisch', 'klassische', 'classical'],
  'Drum & Bass': ['drum bass', 'drum and bass', 'drum n bass', 'drum und bass'], Acoustic: ['akustik', 'acoustic'],
};
const plain = (q) => norm(q).replace(/\b(?:musik|songs?|lieder|genre|freie|kostenlose)\b/g, ' ').replace(/\s+/g, ' ').trim();
export function genreOf(q) {
  const s = plain(q);
  return Object.keys(GENRE_WORDS).find((g) => GENRE_WORDS[g].includes(s)) || '';
}
export const wantsFree = (q) => /^(?:die |aktuelle )*(?:freie|kostenlose) (?:musik|songs|lieder)$|^(?:die |aktuelle[n]? )*(?:trends?|audius)$/.test(norm(q));

// A mood counts before the online search only if the wish really names one ("Spiel Autobahn" is a song, not a road trip).
export function moodOf(q, moods, loose = false) {
  const s = norm(q);
  const words = s.split(' ');
  return Object.keys(moods).find((m) => s.includes(norm(m)) || moods[m].words.some((w) => {
    const stem = norm(w);
    if (loose) return s.includes(stem);
    return words.length <= 2 && (s === stem || words.some((x) => x.startsWith(stem) && x.length - stem.length <= 3));
  })) || null;
}

const SKIP = new Set(['von', 'und', 'der', 'die', 'das', 'den', 'the', 'a', 'by', 'and', 'feat', 'ft', 'mit']);
const keyWords = (q) => {
  const all = norm(q).split(' ').filter(Boolean);
  const key = all.filter((w) => !SKIP.has(w));
  return key.length ? key : all;
};
// Songs that contain every word of the wish in title or artist, exact titles first. Online searches return
// loosely related songs as well; playing one of those would pretend the wish had been found.
export function matching(list, q) {
  const key = keyWords(q);
  if (!key.length) return [];
  const full = norm(q);
  const rank = (t) => (norm(t.title) === full || norm(`${t.title} von ${t.artist}`) === full ? 0 : norm(t.artist) === full ? 1 : 2);
  return list
    .filter((t) => { const words = norm(`${t.title} ${t.artist}`).split(' '); return key.every((k) => words.some((w) => (k.length > 2 ? w.startsWith(k) : w === k))); })
    .map((t, i) => [rank(t), i, t]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((x) => x[2]);
}

// Songs that need no internet: own files and downloads.
export const onDevice = (t) => !!t && (!t.url || !!t.downloaded);

// Songs Melody doesn't have can be looked up in the music app the listener already uses.
export const MUSIC_APPS = {
  spotify: { name: 'Spotify', url: (q) => `https://open.spotify.com/search/${encodeURIComponent(q)}` },
  ytmusic: { name: 'YouTube Music', url: (q) => `https://music.youtube.com/search?q=${encodeURIComponent(q)}` },
  apple: { name: 'Apple Music', url: (q) => `https://music.apple.com/de/search?term=${encodeURIComponent(q)}` },
};

// Called regularly with the state of a streamed song. Answers 'skip' (this one song is broken) or
// 'offline' (the connection is gone: play what is on the device), otherwise ''.
export const STALL_MS = 12000;
export function createWatchdog() {
  let key = '', since = 0, skipped = false;
  return ({ id, time, wants, streaming, failed, online, now }) => {
    if (!wants || !streaming) { key = ''; return ''; }
    const k = `${id}|${time}`;
    if (k !== key) {
      if (key && key.startsWith(`${id}|`)) skipped = false; // it plays
      key = k;
      since = now;
      return '';
    }
    if (now - since < (failed ? 2000 : STALL_MS)) return '';
    since = now;
    if (failed && online && !skipped) { skipped = true; return 'skip'; }
    return 'offline';
  };
}
