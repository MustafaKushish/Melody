import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mondayOf, seeded, taste, buildWeek } from '../js/weekly-data.js';

const NOW = new Date('2026-05-13T12:00').getTime();
const song = (id, artist, genre, x = {}) => ({ id, artist, genre, title: id, ...x });

test('Die Woche beginnt am Montag', () => {
  assert.equal(mondayOf(new Date(2026, 4, 11, 0, 0)), '2026-05-11');
  assert.equal(mondayOf(new Date(2026, 4, 17, 23, 59)), '2026-05-11');
  assert.equal(mondayOf(new Date(2027, 0, 1)), '2026-12-28');
});
test('Geschmack: gehörte Zeit zählt, altes nicht', () => {
  const t = taste([song('a', 'X', 'Jazz', { favorite: true })], { '2026-05-10': { genres: { Rock: 6000 }, artists: {} }, '2025-01-01': { genres: { Pop: 99999 } } }, NOW);
  assert.deepEqual(t.topGenres, ['rock', 'jazz']);
});
test('Mischt neue Songs dazu, ohne Wiederholungen', () => {
  const tracks = Array.from({ length: 40 }, (_, i) => song(`m${i}`, `K${i % 8}`, 'Rock'));
  const fresh = [tracks[0], ...Array.from({ length: 20 }, (_, i) => song(`f${i}`, `N${i % 5}`, 'Rock'))];
  const mix = buildWeek({ tracks, fresh, rnd: seeded('x'), now: NOW });
  assert.equal(mix.length, 30);
  assert.equal(new Set(mix.map((t) => t.id)).size, 30);
  assert.equal(mix.filter((t) => t.id[0] === 'f').length, 10);
  for (let i = 1; i < mix.length; i++) assert.notEqual(mix[i].artist, mix[i - 1].artist);
  const per = {};
  for (const t of mix) per[t.artist] = (per[t.artist] || 0) + 1;
  assert.ok(Math.max(...Object.values(per)) <= 3);
  assert.deepEqual(buildWeek({ tracks, fresh, rnd: seeded('x'), now: NOW }).map((t) => t.id), mix.map((t) => t.id));
});
test('Leere Bibliothek, wenig Auswahl', () => {
  assert.deepEqual(buildWeek({ tracks: [] }), []);
  assert.equal(buildWeek({ tracks: Array.from({ length: 9 }, (_, i) => song(`${i}`, 'Eine', '')) }).length, 3);
});
