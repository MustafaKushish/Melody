// Merging and cleaning of the synced library. Losing a playlist would be the worst bug of all.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EMPTY, cleanDoc, merge, fingerprint, split, join, keyOf, refOf, harmless, mergeHistory } from '../js/library-data.js';
import { cleanSmartRules, matchesSmartRules, smartTrackIds } from '../js/smart-playlists.js';

const R = (...k) => k.map((x) => ({ k: `cat:${x}`, t: x, a: '' }));
const P = (id, name, ...songs) => ({ id, name, createdAt: 1, items: R(...songs) });
const D = (playlists = [], favs = []) => ({ v: 1, playlists, favs: R(...favs), radio: [], pods: [] });
const songs = (d, id) => d.playlists.find((p) => p.id === id)?.items.map((r) => r.k.slice(4)).join('');

test('Erster Abgleich: beide Seiten werden zusammengelegt, nichts verschwindet', () => {
  const m = merge(EMPTY, D([P('a', 'A', 'x')], ['x']), D([P('b', 'B', 'y')], ['y']));
  assert.deepEqual(m.playlists.map((p) => p.id).sort(), ['a', 'b']);
  assert.equal(m.favs.length, 2);
});
test('Löschen und Hinzufügen kommen auf der anderen Seite an', () => {
  const base = D([P('a', 'A', 'x', 'y'), P('b', 'B', 'z')], ['x', 'y']);
  const m = merge(base, D([P('a', 'A', 'x')], ['x', 'z']), base);
  assert.equal(songs(m, 'a'), 'x');
  assert.equal(songs(m, 'b'), undefined);
  assert.deepEqual(m.favs.map((f) => f.k), ['cat:x', 'cat:z']);
});
test('Gleichzeitige Änderungen an einer Playlist bleiben beide', () => {
  const base = D([P('a', 'A', 'x', 'y', 'z')]);
  const m = merge(base, D([P('a', 'Neu', 'x', 'n', 'y', 'z')]), D([P('a', 'A', 'z', 'x', 'r')]));
  assert.equal(m.playlists[0].name, 'Neu');
  assert.equal(songs(m, 'a'), 'zxnr');
});
test('Hier gelöscht, dort geändert: die Playlist bleibt', () => {
  const base = D([P('a', 'A', 'x')]);
  assert.equal(songs(merge(base, D(), D([P('a', 'A', 'x', 'y')])), 'a'), 'xy');
  assert.equal(songs(merge(base, D([P('a', 'A', 'x', 'y')]), D()), 'a'), 'xy');
});
test('Beliebige Reihenfolge von zwei Geräten endet auf demselben Stand', () => {
  let seed = 7;
  const rnd = (n) => (seed = (seed * 16807) % 2147483647) % n;
  const change = (d) => {
    const n = structuredClone(d);
    const p = n.playlists[rnd(n.playlists.length || 1)];
    const what = rnd(5);
    if (what === 0) n.playlists.push(P('p' + rnd(1e6), 'N', 'q'));
    else if (what === 1 && p) n.playlists.splice(n.playlists.indexOf(p), 1);
    else if (what === 2 && p) p.items.splice(rnd(p.items.length + 1), 0, ...R('s' + rnd(1e6)));
    else if (what === 3 && p?.items.length) p.items.splice(rnd(p.items.length), 1);
    else n.favs.push(...R('f' + rnd(1e6)));
    return n;
  };
  let server = D([P('a', 'A', 'x', 'y')]);
  const dev = [0, 1].map(() => ({ base: EMPTY, now: D() }));
  const sync = (d) => { const m = merge(d.base, d.now, server); d.now = d.base = server = structuredClone(m); };
  for (let i = 0; i < 400; i++) { const d = dev[rnd(2)]; if (rnd(3)) d.now = change(d.now); else sync(d); }
  sync(dev[0]); sync(dev[1]); sync(dev[0]);
  assert.equal(fingerprint(dev[0].now), fingerprint(dev[1].now));
  assert.deepEqual(dev[0].now.playlists.map((p) => p.items.map((r) => r.k)), dev[1].now.playlists.map((p) => p.items.map((r) => r.k)));
});
test('Songs, die auf einem Gerät fehlen, behalten ihren Platz', () => {
  const items = R('a', 'b', 'c', 'd');
  const have = new Set(['cat:a', 'cat:c']);
  const { ids, missing } = split(items, (r) => (have.has(r.k) ? r.k : null));
  assert.deepEqual(ids, ['cat:a', 'cat:c']);
  assert.deepEqual(join(ids.map((k) => items.find((r) => r.k === k)), missing), items);
});
test('Schlüssel: eigene Dateien nach Dateiname und Größe, Umlaute egal wie geschrieben', () => {
  assert.equal(keyOf({ fileName: 'Mu\u0308ller.mp3', size: 5 }), keyOf({ fileName: 'M\u00fcller.mp3', size: 5 }));
  assert.equal(refOf({ source: 'audius', id: 'aud:abc', title: 'T', artist: 'A', duration: 3, artwork: 'javascript:alert(1)' }).art, '');
  assert.equal(refOf({ source: 'jamendo', id: 'jam:12', title: 'T', artist: 'A', url: 'https://boese.example/x.mp3' }), null);
});
test('Fremde Daten werden geprüft', () => {
  assert.equal(cleanDoc({ v: 2 }), null);
  const d = cleanDoc({ v: 1, playlists: [{ id: '"><img>', name: 'x', items: [] }, { id: 'ok', name: 'n'.repeat(500), items: [{ k: 'cat:a' }, { k: 'cat:a' }, { k: 'x:y' }, null] }],
    favs: 'nein', radio: [{ id: 'r1', url: 'javascript:1' }, { id: 'r2', url: 'https://a.de/x', favicon: 'http://b' }], pods: [{ feed: 'podcasts/melody-insider/feed.xml' }, { feed: 'file:///etc' }] });
  assert.deepEqual(d.playlists.map((p) => [p.id, p.name.length, p.items.length]), [['ok', 100, 1]]);
  assert.deepEqual([d.favs.length, d.radio.map((r) => r.id), d.radio[0].favicon, d.pods.length], [0, ['r2'], '', 1]);
  assert.deepEqual(cleanDoc(d), d);
});
test('Sicherung: Verläufe ohne Doppelte, kein Markup aus Dateien', () => {
  assert.deepEqual(mergeHistory([{ at: 2 }], [{ at: 3 }, { at: 2 }]), [{ at: 3 }, { at: 2 }]);
  assert.deepEqual(mergeHistory({ a: 1 }, { a: 9, b: 2 }), { a: 1, b: 2 });
  assert.ok(!/[<>"]/.test(harmless({ x: '<img src="a">' }).x));
  assert.equal(JSON.stringify(harmless(JSON.parse('{"__proto__":{"a":1},"b":2}'))), '{"b":2}');
});

test('Smart-Playlists prüfen Regeln und begrenzen Ergebnisse', () => {
  const rules = cleanSmartRules({ genre: 'Rock', favorite: true, notPlayedDays: 30, minPlays: 2, bpmMin: 100, bpmMax: 180, limit: 2, sort: 'plays' });
  const now = Date.UTC(2026, 0, 31);
  const tracks = [
    { id: 'a', title: 'A', genre: 'Alternative Rock', favorite: true, plays: 3, lastPlayed: Date.UTC(2025, 11, 1), bpm: 120 },
    { id: 'b', title: 'B', genre: 'Rock', favorite: true, plays: 8, lastPlayed: 0, bpm: 150 },
    { id: 'c', title: 'C', genre: 'Jazz', favorite: true, plays: 9, lastPlayed: 0, bpm: 140 },
  ];
  assert.equal(matchesSmartRules(tracks[0], rules, now), true);
  assert.equal(matchesSmartRules(tracks[2], rules, now), false);
  assert.deepEqual(smartTrackIds(tracks, rules, now), ['b', 'a']);
});

test('Smart-Regeln werden bei Fremddaten bereinigt', () => {
  const d = cleanDoc({ v: 1, playlists: [{ id: 'smart', name: 'Workout', createdAt: 1, items: [], smart: { genre: '<Rock>', favorite: true, limit: 9999, bpmMin: -10, bpmMax: 999 } }], favs: [], radio: [], pods: [] });
  assert.equal(d.playlists[0].smart.genre, '<Rock>');
  assert.equal(d.playlists[0].smart.limit, 500);
  assert.equal(d.playlists[0].smart.bpmMin, 0);
  assert.equal(d.playlists[0].smart.bpmMax, 300);
});
