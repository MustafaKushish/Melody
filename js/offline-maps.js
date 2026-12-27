export const GEO_CACHE = 'melody-geo-v1';
export const PLACE_CACHE_URL = 'https://melody.local/offline-places/';

export function tileCoords(lat, lng, zoom) {
  const n = 2 ** zoom;
  const x = Math.floor((lng + 180) / 360 * n);
  const y = Math.floor((1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * n);
  return { x, y, n };
}

export function tileUrl(template, lat, lng, zoom) {
  const { x, y } = tileCoords(lat, lng, zoom);
  return template.replace('{x}', x).replace('{y}', y).replace('{z}', zoom);
}

export function areaTiles(lat, lng, zooms = [12, 13, 14, 15, 16]) {
  const out = [];
  for (const zoom of zooms) {
    const center = tileCoords(lat, lng, zoom);
    for (let y = center.y - 1; y <= center.y + 1; y++) {
      for (let x = center.x - 1; x <= center.x + 1; x++) {
        if (x >= 0 && y >= 0 && x < center.n && y < center.n) out.push({ x, y, zoom });
      }
    }
  }
  return out;
}

export async function cacheJson(url, value) {
  if (!('caches' in globalThis)) return;
  const cache = await caches.open(GEO_CACHE);
  await cache.put(url, new Response(JSON.stringify(value), {
    headers: { 'Content-Type': 'application/json' },
  }));
}

export async function cachedJson(url) {
  if (!('caches' in globalThis)) return null;
  const response = await (await caches.open(GEO_CACHE)).match(url);
  return response ? response.json() : null;
}

export async function rememberPlaces(query, places) {
  if (!places.length) return;
  const key = `${PLACE_CACHE_URL}${encodeURIComponent(query.trim().toLowerCase())}`;
  await cacheJson(key, places);
}

export async function rememberPlaceNames(places) {
  for (const place of places) await rememberPlaces(place.name, [place]);
}

export async function recallPlaces(query) {
  if (!('caches' in globalThis)) return [];
  const cache = await caches.open(GEO_CACHE);
  const responses = await cache.keys();
  const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
  const places = [];
  for (const req of responses) {
    if (!req.url.startsWith(PLACE_CACHE_URL)) continue;
    const response = await cache.match(req);
    if (!response) continue;
    for (const place of await response.json()) {
      const hay = `${place.name || ''} ${place.address || ''}`.toLowerCase();
      if (tokens.length && tokens.every((token) => hay.includes(token)) && !places.some((x) => x.lat === place.lat && x.lng === place.lng)) places.push(place);
    }
  }
  return places.slice(0, 5);
}

export async function cacheOfflineArea(template, lat, lng) {
  if (!('caches' in globalThis)) throw new Error('Offline-Karten werden von diesem Browser nicht unterstützt.');
  const cache = await caches.open(GEO_CACHE);
  const tiles = areaTiles(lat, lng);
  let saved = 0;
  for (const tile of tiles) {
    const url = template.replace('{x}', tile.x).replace('{y}', tile.y).replace('{z}', tile.zoom);
    try {
      const response = await fetch(url);
      if (!response.ok) continue;
      await cache.put(url, response.clone());
      saved++;
    } catch { /* continue with the remaining nearby tiles */ }
  }
  return { saved, total: tiles.length };
}

export async function offlineGeoFetch(url) {
  const data = await cachedJson(url);
  if (data) return data;
  throw new Error('Offline nicht verfügbar');
}
