const DAYS = 86400000;

export function cleanSmartRules(v) {
  if (!v || typeof v !== 'object') return null;
  const num = (x, max) => {
    const n = Number(x);
    return Number.isFinite(n) ? Math.min(max, Math.max(0, Math.round(n))) : 0;
  };
  const text = (x, max) => String(x || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
  const rules = {
    favorite: !!v.favorite,
    genre: text(v.genre, 80),
    notPlayedDays: num(v.notPlayedDays, 3650),
    minPlays: num(v.minPlays, 100000),
    bpmMin: num(v.bpmMin, 300),
    bpmMax: num(v.bpmMax, 300),
    limit: num(v.limit, 500) || 50,
    sort: ['added', 'plays', 'title', 'random'].includes(v.sort) ? v.sort : 'added',
  };
  return Object.values(rules).some((x) => !!x && x !== 50 && x !== 'added') ||
    rules.limit !== 50 || rules.favorite ? rules : null;
}

export function matchesSmartRules(track, rules, now = Date.now()) {
  if (!rules) return false;
  if (rules.favorite && !track.favorite) return false;
  if (rules.genre && !(track.genre || '').toLowerCase().includes(rules.genre.toLowerCase())) return false;
  if (rules.minPlays && (track.plays || 0) < rules.minPlays) return false;
  if (rules.notPlayedDays) {
    const cutoff = now - rules.notPlayedDays * DAYS;
    if (track.lastPlayed && track.lastPlayed >= cutoff) return false;
  }
  const bpm = track.bpm || 0;
  if (rules.bpmMin && (!bpm || bpm < rules.bpmMin)) return false;
  if (rules.bpmMax && (!bpm || bpm > rules.bpmMax)) return false;
  return true;
}

export function smartTrackIds(tracks, rules, now = Date.now()) {
  if (!rules) return [];
  const list = tracks.filter((t) => matchesSmartRules(t, rules, now));
  if (rules.sort === 'plays') list.sort((a, b) => (b.plays || 0) - (a.plays || 0) || a.title.localeCompare(b.title));
  else if (rules.sort === 'title') list.sort((a, b) => a.title.localeCompare(b.title));
  else if (rules.sort === 'added') list.sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
  else if (rules.sort === 'random') {
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
  }
  return list.slice(0, rules.limit || 50).map((t) => t.id);
}
