import { test } from 'node:test';
import assert from 'node:assert/strict';
import { periodRanges, listeningInsights } from '../js/recap-data.js';

const day = (music, genres = {}, tracks = {}, hour = 20) => {
  const hours = Array(24).fill(0);
  hours[hour] = music;
  return { music, podcast: 0, radio: 0, hours, genres, tracks, artists: {} };
};

test('Hörverlauf vergleicht volle Sieben-Tage-Fenster ohne Lücken', () => {
  assert.deepEqual(periodRanges('week', new Date(2026, 4, 10)), {
    current: { start: '2026-05-04', end: '2026-05-10' },
    previous: { start: '2026-04-27', end: '2026-05-03' },
  });
});

test('Insights berechnen Veränderung, Hörmuster und lokale Musiktipps', () => {
  const now = new Date(2026, 4, 10, 12);
  const src = { days: {
    '2026-04-29': day(1000, { Jazz: 800 }, { old: 1000 }, 21),
    '2026-05-04': day(600, { Pop: 400, Jazz: 100 }, { current: 600 }, 20),
  } };
  const tracks = [
    { id: 'favorite', title: 'Pop-Liebling', genre: 'Pop', artist: 'Lina', favorite: true, plays: 3 },
    { id: 'current', title: 'Schon gehört', genre: 'Pop', artist: 'Lina', favorite: false },
    { id: 'untagged', title: 'Ohne Genre', genre: '', artist: 'Unbekannt', favorite: false },
  ];
  const result = listeningInsights('week', src, tracks, now);
  assert.equal(result.current.total, 600);
  assert.equal(result.previous.total, 1000);
  assert.equal(result.change, -0.4);
  assert.equal(result.strongestWeekday, 'Montag');
  assert.equal(result.peakHour, 20);
  assert.equal(result.leadingGenre, 'Pop');
  assert.equal(result.genreTrend.genre, 'Pop');
  assert.deepEqual(result.suggestions.map((track) => track.id), ['favorite']);
});

test('Vormonatsvergleich passt die Tageszahl im Februar an', () => {
  assert.deepEqual(periodRanges('month', new Date(2024, 2, 31)).previous, {
    start: '2024-02-01', end: '2024-02-29',
  });
});
