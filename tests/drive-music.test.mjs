// Fahrermodus: spoken wishes, song matching and the watchdog for a lost connection.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { playWish, cleanWish, genreOf, wantsFree, moodOf, matching, onDevice, createWatchdog, MUSIC_APPS, STALL_MS, radioWish, pickStation } from '../js/drive-music.js';

test('„Spiel …“ unterscheidet Songtitel und Befehle', () => {
  assert.deepEqual(playWish("Spiel Don't Stop Me Now"), { wish: "Don't Stop Me Now" });
  assert.deepEqual(playWish('spiele Like a Prayer'), { wish: 'Like a Prayer' });
  assert.deepEqual(playWish('Hör auf'), { stop: true });
  assert.deepEqual(playWish('spiel weiter'), { wish: '' });
  assert.deepEqual(playWish('spiel'), { wish: '' });
  for (const t of ['spiel den nächsten Song', 'spiel lauter', 'leiser', 'nächster Song']) assert.equal(playWish(t), null, t);
});

test('Füllwörter fallen weg, der Titel bleibt ganz', () => {
  assert.equal(cleanWish('mir bitte das Lied Halo von Beyoncé'), 'Halo von Beyoncé');
  assert.equal(cleanWish('Atemlos durch die Nacht bitte'), 'Atemlos durch die Nacht');
  assert.equal(cleanWish('Musik von Mozart'), 'Mozart');
  assert.equal(cleanWish('etwas Musik'), '');
});

test('Genres und freie Musik werden erkannt, Songtitel nicht', () => {
  assert.equal(genreOf('Hip-Hop'), 'Hip-Hop/Rap');
  assert.equal(genreOf('R&B'), 'R&B/Soul');
  assert.equal(genreOf('klassische Musik'), 'Classical');
  assert.equal(genreOf('Drum and Bass'), 'Drum & Bass');
  assert.equal(genreOf('We Will Rock You'), '');
  for (const q of ['freie Musik', 'Trends', 'die aktuellen Trends']) assert.ok(wantsFree(q), q);
  assert.equal(wantsFree('Freiheit'), false);
});

test('Stimmung nur, wenn wirklich eine gemeint ist', () => {
  const moods = { 'Gute Laune': { words: ['fröhlich', 'sommer'] }, Roadtrip: { words: ['auto', 'fahrt'] } };
  assert.equal(moodOf('Gute Laune', moods), 'Gute Laune');
  assert.equal(moodOf('Fröhliches', moods), 'Gute Laune');
  assert.equal(moodOf('Autobahn', moods), null);
  assert.equal(moodOf('Autobahn', moods, true), 'Roadtrip');
});

test('Nur echte Treffer zählen, genauer Titel zuerst', () => {
  const list = [
    { title: 'Halo (Remix)', artist: 'DJ X' }, { title: 'Something else', artist: 'Halogen' },
    { title: 'Halo', artist: 'Beyoncé' }, { title: 'Ganz anders', artist: 'Niemand' },
  ];
  assert.equal(matching(list, 'halo')[0].artist, 'Beyoncé');
  assert.deepEqual(matching(list, 'Halo von Beyonce').map((t) => t.title), ['Halo']);
  assert.deepEqual(matching(list, 'Blinding Lights'), []);
  assert.equal(matching([{ title: 'Atemlos durch die Nacht', artist: 'H' }], 'atemlos durch die nacht').length, 1);
});

test('Auf dem Gerät: eigene Dateien und Downloads', () => {
  assert.equal(onDevice({}), true);
  assert.equal(onDevice({ url: 'x' }), false);
  assert.equal(onDevice({ url: 'x', downloaded: true }), true);
  assert.equal(onDevice(null), false);
});

test('Funkloch: hängender Stream wechselt aufs Gerät, laufender nicht', () => {
  const w = createWatchdog();
  const s = (o) => w({ id: 'a', time: 0, wants: true, streaming: true, failed: false, online: true, now: 0, ...o });
  s({});
  assert.equal(s({ time: 5, now: 5000 }), '');
  assert.equal(s({ time: 5, now: 5000 + STALL_MS - 1 }), '');
  assert.equal(s({ time: 5, now: 5000 + STALL_MS }), 'offline');
  // Paused or stored on the device: never.
  assert.equal(s({ time: 5, now: 1e6, wants: false }), '');
  assert.equal(s({ time: 5, now: 2e6, streaming: false }), '');
});

test('Ein kaputter Song wird übersprungen, mehrere hintereinander gelten als Funkloch', () => {
  const w = createWatchdog();
  const s = (o) => w({ time: 0, wants: true, streaming: true, failed: true, online: true, ...o });
  s({ id: 'a', now: 0 });
  assert.equal(s({ id: 'a', now: 2000 }), 'skip');
  s({ id: 'b', now: 2100 });
  assert.equal(s({ id: 'b', now: 4200 }), 'offline');
});

test('Links zu anderen Musik-Apps sind sicher kodiert', () => {
  for (const a of Object.values(MUSIC_APPS)) assert.ok(new URL(a.url('AC/DC & "Co"')).protocol === 'https:' && !/["& ]Co/.test(a.url('AC/DC & "Co"')));
});

test('Radio per Sprache: Sender, Richtung, an, aus und weiter', () => {
  const tags = ['Pop', 'Rock', 'Klassik', 'Hip-Hop'];
  const w = (t) => { const r = radioWish(t, tags); return r && (r.name || r.tag || (r.any ? 'an' : r.stop ? 'aus' : r.zap)); };
  assert.equal(w('Spiel Radio SWR3'), 'SWR3');
  assert.equal(w('Radio Hamburg'), 'Hamburg');
  assert.equal(w('Spiel bitte den Sender Antenne Bayern'), 'Antenne Bayern');
  assert.equal(w('Spiel Bayern 3 Radio'), 'Bayern 3');
  assert.equal(w('Rockradio'), 'Rock');
  assert.equal(w('Spiel Radio mit Klassik'), 'Klassik');
  assert.equal(w('Spiel Hip-Hop Radio'), 'Hip-Hop');
  for (const t of ['Radio', 'Spiel Radio', 'Radio an', 'Mach das Radio an', 'spiel mir bitte Radio.']) assert.equal(w(t), 'an', t);
  for (const t of ['Radio aus', 'Mach das Radio aus']) assert.equal(w(t), 'aus', t);
  assert.equal(w('nächster Sender'), 1);
  assert.equal(w('vorheriger Sender'), -1);
  for (const t of ['Spiel Video Killed the Radio Star', 'Spiel Halo von Beyoncé', 'nächster Song', 'Navigiere nach Senderstedt', 'lauter', 'pause']) assert.equal(radioWish(t, tags), null, t);
  assert.equal(radioWish('Spiel Radio Ga Ga').title, 'Radio Ga Ga');
});

test('Der gemeinte Sender wird gefunden, auch wenn die Spracherkennung anders schreibt', () => {
  const list = [{ name: 'SWR3 Rock' }, { name: 'SWR3' }, { name: 'Radio Hamburg' }, { name: '80s Bayern' }];
  assert.equal(pickStation(list, 'SWR 3').name, 'SWR3');
  assert.equal(pickStation(list, 'Hamburg').name, 'Radio Hamburg');
  assert.equal(pickStation(list, 'bayern').name, '80s Bayern');
  assert.equal(pickStation(list, 'Ga Ga'), null);
});
