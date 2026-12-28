const DAY = 86400000;
const WEEKDAYS = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];

const dateKey = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const dayDate = (key) => {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day);
};
const shiftDays = (date, amount) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + amount);

export function periodRanges(period, now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let start, previousStart, previousEnd;
  if (period === 'week') {
    start = shiftDays(today, -6);
    previousEnd = shiftDays(start, -1);
    previousStart = shiftDays(previousEnd, -6);
  } else if (period === 'month') {
    start = new Date(today.getFullYear(), today.getMonth(), 1);
    previousStart = new Date(today.getFullYear(), today.getMonth() - 1, 1);
    previousEnd = new Date(previousStart.getFullYear(), previousStart.getMonth(), Math.min(today.getDate(), new Date(previousStart.getFullYear(), previousStart.getMonth() + 1, 0).getDate()));
  } else {
    start = new Date(today.getFullYear(), 0, 1);
    previousStart = new Date(today.getFullYear() - 1, 0, 1);
    previousEnd = new Date(today.getFullYear() - 1, today.getMonth(), Math.min(today.getDate(), new Date(today.getFullYear() - 1, today.getMonth() + 1, 0).getDate()));
  }
  return {
    current: { start: dateKey(start), end: dateKey(today) },
    previous: { start: dateKey(previousStart), end: dateKey(previousEnd) },
  };
}

function collect(src, range) {
  const result = { total: 0, music: 0, podcast: 0, radio: 0, activeDays: 0, genres: {}, artists: {}, hours: Array(24).fill(0), weekdays: Array(7).fill(0), tracks: {} };
  for (const [key, day] of Object.entries(src?.days || {})) {
    if (key < range.start || key > range.end) continue;
    const total = (day.music || 0) + (day.podcast || 0) + (day.radio || 0);
    result.total += total;
    result.music += day.music || 0;
    result.podcast += day.podcast || 0;
    result.radio += day.radio || 0;
    if (total > 60) result.activeDays++;
    if (Array.isArray(day.hours)) day.hours.forEach((value, hour) => { if (hour < 24) result.hours[hour] += Number(value) || 0; });
    const weekday = dayDate(key).getDay();
    result.weekdays[weekday] += total;
    for (const field of ['genres', 'artists', 'tracks']) {
      for (const [name, seconds] of Object.entries(day[field] || {})) {
        result[field][name] = (result[field][name] || 0) + (Number(seconds) || 0);
      }
    }
  }
  return result;
}

const ranked = (values) => Object.entries(values).sort((a, b) => b[1] - a[1]);
const share = (value, total) => total > 0 ? value / total : 0;

export function listeningInsights(period, src, tracks = [], now = new Date()) {
  const ranges = periodRanges(period, now);
  const current = collect(src, ranges.current);
  const previous = collect(src, ranges.previous);
  const dayCount = Math.max(1, Math.round((dayDate(ranges.current.end) - dayDate(ranges.current.start)) / DAY) + 1);
  const genreRanks = ranked(current.genres);
  const genreTrend = genreRanks.map(([genre, seconds]) => ({
    genre,
    share: share(seconds, current.music),
    previousShare: share(previous.genres[genre] || 0, previous.music),
  })).sort((a, b) => (b.share - b.previousShare) - (a.share - a.previousShare))[0] || null;
  const peakHour = current.hours.reduce((best, seconds, hour) => seconds > current.hours[best] ? hour : best, 0);
  const peakWeekday = current.weekdays.reduce((best, seconds, day) => seconds > current.weekdays[best] ? day : best, 0);
  const played = current.tracks;
  const favoriteGenres = genreRanks.slice(0, 3).map(([name]) => name.toLowerCase());
  const favoriteArtists = ranked(current.artists).slice(0, 3).map(([name]) => name.toLowerCase());
  const suggestions = tracks
    .filter((track) => !played[track.id])
    .map((track) => {
      const genre = String(track.genre || '').toLowerCase();
      const artist = String(track.artist || '').toLowerCase();
      const genreAt = genre ? favoriteGenres.findIndex((name) => genre.includes(name) || name.includes(genre)) : -1;
      const genreScore = genreAt === 0 ? 5 : genreAt === 1 ? 3 : genreAt === 2 ? 1 : 0;
      const score = genreScore + (favoriteArtists.includes(artist) ? 2 : 0) + (track.favorite ? 2 : 0)
        + Math.log1p(track.plays || 0) * 0.25
        + (track.lastPlayed && now.getTime() - track.lastPlayed > 30 * DAY ? 0.5 : 0);
      return { track, score };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || String(a.track.title).localeCompare(String(b.track.title)))
    .slice(0, 3)
    .map((item) => item.track);
  return {
    current,
    previous,
    change: previous.total > 0 ? (current.total - previous.total) / previous.total : null,
    averagePerDay: current.total / dayCount,
    strongestWeekday: current.weekdays[peakWeekday] > 0 ? WEEKDAYS[peakWeekday] : '',
    peakHour: current.hours[peakHour] > 0 ? peakHour : null,
    leadingGenre: genreRanks[0]?.[0] || '',
    genreTrend: genreTrend && genreTrend.share > 0 ? genreTrend : null,
    suggestions,
  };
}
