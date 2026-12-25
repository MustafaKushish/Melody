import { test } from 'node:test';
import assert from 'node:assert/strict';
import { albumOf, licence, songsOf, words } from '../js/archive-data.js';
import { cleanRef } from '../js/library-data.js';

test('Nur wirklich freie Lizenzen', () => {
  assert.equal(licence('http://creativecommons.org/licenses/by/3.0/').name, 'CC BY 3.0');
  assert.equal(licence(['https://creativecommons.org/licenses/by-sa/4.0/']).name, 'CC BY-SA 4.0');
  assert.equal(licence('http://creativecommons.org/publicdomain/zero/1.0/').name, 'CC0');
  assert.equal(licence('https://creativecommons.org/publicdomain/mark/1.0/').name, 'Gemeinfrei');
  for (const u of ['http://creativecommons.org/licenses/by-nc/3.0/', 'http://creativecommons.org/licenses/by-nd/3.0/', 'http://creativecommons.org/licenses/by-nc-sa/3.0/', 'https://boese.example/creativecommons.org/licenses/by/3.0/', '', undefined]) assert.equal(licence(u), null, u);
});

const META = {
  metadata: { identifier: 'album_1', title: 'Album', creator: 'Band', licenseurl: 'http://creativecommons.org/licenses/by/3.0/', date: '2011-02-03' },
  files: [
    { name: '02 Zwei & Drei.mp3', format: 'VBR MP3', source: 'original', track: '2/9', length: '3:05', title: 'Zwei & Drei' },
    { name: '01_Eins.flac', format: 'Flac', source: 'original', track: '1' },
    { name: '01_Eins_64kb.mp3', format: '64Kbps MP3', source: 'derivative', original: '01_Eins.flac', track: '1', length: '100.4' },
    { name: '01_Eins.mp3', format: 'VBR MP3', source: 'derivative', original: '01_Eins.flac', track: '1', length: '100.4' },
    { name: "cd2/It's Ümlaut.mp3", format: 'VBR MP3', source: 'original', track: '3' }, { name: 'cover.jpg', format: 'JPEG' },
  ],
};
test('Eine Datei pro Song, in der richtigen Reihenfolge', () => {
  const { album, songs } = songsOf(META);
  assert.equal(album.year, '2011');
  assert.deepEqual(songs.map((s) => [s.title, s.duration, s.artist]), [['Eins', 100.4, 'Band'], ['Zwei & Drei', 185, 'Band'], ["It's Ümlaut", 0, 'Band']]);
  assert.equal(songs[0].file, '01_Eins.mp3');
  for (const s of songs) assert.ok(cleanRef({ k: `ia:album_1/${s.file}`, t: s.title, a: s.artist }), s.file);
});
test('Gesperrte Alben und Unsinn ergeben nichts', () => {
  assert.equal(songsOf({ ...META, metadata: { ...META.metadata, 'access-restricted-item': 'true' } }).songs.length, 0);
  assert.equal(songsOf({}).album, null);
});
test('Suchwörter können die Abfrage nicht verändern', () => {
  assert.equal(words('jazz) OR mediatype:(movies'), 'jazz or mediatype movies');
  assert.equal(words('  Müller & Söhne "x" '), 'Müller Söhne x');
});

test('Titel ohne Künstler und Katalognummer davor und dahinter', () => {
  const title = (title, creator) => albumOf({ identifier: 'x', title, creator, licenseurl: 'https://creativecommons.org/licenses/by/4.0/' }).title;
  assert.equal(title('Dmitriy Samoylenko - The Elements of Knowledge [USC-WR-1203.0034]', 'Dmitriy Samoylenko'), 'The Elements of Knowledge');
  assert.equal(title('[GT233] Auxomaux - Anthology (2002 - 2011)', undefined), 'Auxomaux - Anthology (2002 - 2011)');
  assert.equal(title('Alma', 'Alma'), 'Alma');
  assert.equal(title('Almanach', 'Alma'), 'Almanach');
  assert.equal(title('Live [Remix]', 'Alma'), 'Live [Remix]');
  assert.equal(title('[AB12]', 'Alma'), 'x');
});
