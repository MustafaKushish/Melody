import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tileCoords, areaTiles, tileUrl } from '../js/offline-maps.js';

test('Offline map tiles use the Leaflet/Web Mercator grid', () => {
  assert.deepEqual(tileCoords(51.16, 10.45, 6), { x: 33, y: 21, n: 64 });
});

test('Offline area covers a small 3x3 tile block per zoom', () => {
  const tiles = areaTiles(51.16, 10.45);
  assert.equal(tiles.length, 45);
  assert.equal(tiles.filter((tile) => tile.zoom === 16).length, 9);
  assert.equal(new Set(tiles.map((tile) => `${tile.zoom}/${tile.x}/${tile.y}`)).size, 45);
});

test('Offline tile URLs replace all grid placeholders', () => {
  const url = tileUrl('https://tiles.example/{z}/{x}/{y}.png', 51.16, 10.45, 12);
  assert.match(url, /^https:\/\/tiles\.example\/12\/\d+\/\d+\.\png$/);
});
