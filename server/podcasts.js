// Podcasts: directory search (Apple Podcasts directory) and a safe proxy for RSS feeds and episode downloads.
import dns from 'node:dns/promises';
import net from 'node:net';
import http from 'node:http';
import https from 'node:https';
import zlib from 'node:zlib';
import { pipeline } from 'node:stream/promises';
import { HttpError } from './auth.js';

const ALLOW_PRIVATE = process.env.MELODY_ALLOW_PRIVATE_FETCH === '1'; // tests only
const UA = 'Melody/2.0 Podcast (+https://github.com/MustafaKushish/Melody)';

// Address ranges that are not on the public internet. IPv4 rules also match IPv4-mapped IPv6 (::ffff:7f00:1).
const BLOCKED = new net.BlockList();
for (const [range, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3],
]) BLOCKED.addSubnet(range, bits, 'ipv4');
for (const [range, bits] of [
  ['::', 96], // ::, ::1 and IPv4-compatible
  ['64:ff9b::', 96], ['64:ff9b:1::', 48], ['2001::', 32], ['2002::', 16], // tunnels that embed an IPv4 address
  ['fc00::', 7], ['fe80::', 10], ['fec0::', 10], ['ff00::', 8],
]) BLOCKED.addSubnet(range, bits, 'ipv6');

function privateIp(ip) {
  const family = net.isIP(ip);
  return !family || BLOCKED.check(ip, family === 6 ? 'ipv6' : 'ipv4');
}

// Only public http(s) addresses – the server must never be tricked into calling internal services.
async function checkUrl(raw) {
  let u;
  try { u = new URL(raw); } catch { throw new HttpError(400, 'Ungültige Adresse.'); }
  if (!['http:', 'https:'].includes(u.protocol)) throw new HttpError(400, 'Nur http(s)-Adressen.');
  if (u.username || u.password) throw new HttpError(400, 'Ungültige Adresse.');
  if (u.port && !['80', '443', '8080'].includes(u.port) && !ALLOW_PRIVATE) throw new HttpError(400, 'Port nicht erlaubt.');
  if (!ALLOW_PRIVATE) {
    const host = u.hostname.replace(/^\[|\]$/g, '');
    const addrs = net.isIP(host) ? [{ address: host }] : await resolver.lookup(host, { all: true }).catch(() => []);
    if (!addrs.length) throw new HttpError(400, 'Adresse nicht gefunden.');
    if (addrs.some((a) => privateIp(a.address))) throw new HttpError(400, 'Diese Adresse ist nicht erlaubt.');
  }
  return u;
}

// The address is checked at the moment of connecting, and exactly the checked address is used. A name that answers
// with a public address first and an internal one afterwards (DNS rebinding) gets nowhere.
export function safeLookup(host, opts, cb) {
  resolver.lookup(host, { all: true, family: opts.family || 0 }).then((addrs) => {
    if (!addrs.length || (!ALLOW_PRIVATE && addrs.some((a) => privateIp(a.address)))) throw new HttpError(400, 'Diese Adresse ist nicht erlaubt.');
    if (opts.all) cb(null, addrs); else cb(null, addrs[0].address, addrs[0].family);
  }).catch((e) => cb(e));
}
export const resolver = { lookup: dns.lookup }; // replaceable in tests

const DECODERS = { gzip: zlib.createGunzip, 'x-gzip': zlib.createGunzip, deflate: zlib.createInflate, br: zlib.createBrotliDecompress };

// `idle` ends a connection on which nothing arrives any more. There is deliberately no limit for the whole
// transfer: a long episode on a slow line may take many minutes.
function open(u, headers, idle) {
  return new Promise((resolve, reject) => {
    const req = (u.protocol === 'https:' ? https : http).get(u, {
      lookup: safeLookup, agent: false, headers: { 'User-Agent': UA, Accept: '*/*', 'Accept-Encoding': 'identity', ...headers },
    }, resolve);
    req.setTimeout(idle, () => req.destroy(new Error('Zeitüberschreitung')));
    req.on('error', reject);
  });
}

async function safeFetch(raw, { headers = {}, idle = 15000 } = {}) {
  let url = raw;
  for (let i = 0; i < 5; i++) {
    const u = await checkUrl(url);
    let r;
    try { r = await open(u, headers, idle); } catch (e) {
      if (e instanceof HttpError) throw e;
      throw new HttpError(502, 'Der Podcast-Server antwortet nicht.');
    }
    if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location) {
      r.destroy();
      try { url = new URL(r.headers.location, u).toString(); } catch { throw new HttpError(502, 'Ungültige Weiterleitung.'); }
      continue;
    }
    return { r, finalUrl: u.toString() };
  }
  throw new HttpError(502, 'Zu viele Weiterleitungen.');
}

async function readLimited(r, max) {
  const decoder = DECODERS[String(r.headers['content-encoding'] || '').toLowerCase()];
  const chunks = [];
  let size = 0;
  const collect = async (src) => {
    for await (const c of src) {
      size += c.length;
      if (size > max) throw new HttpError(413, 'Feed ist zu groß.');
      chunks.push(c);
    }
  };
  try {
    await (decoder ? pipeline(r, decoder(), collect) : pipeline(r, collect));
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(502, 'Der Feed konnte nicht vollständig geladen werden.');
  }
  return Buffer.concat(chunks);
}

export async function searchPodcasts(q) {
  q = String(q || '').trim().slice(0, 100);
  if (q.length < 2) throw new HttpError(400, 'Suchbegriff zu kurz.');
  const u = `https://itunes.apple.com/search?${new URLSearchParams({ media: 'podcast', term: q, country: 'DE', limit: '25' })}`;
  let data;
  try {
    data = await (await fetch(u, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(10000) })).json();
  } catch {
    throw new HttpError(502, 'Podcast-Verzeichnis nicht erreichbar.');
  }
  return {
    results: (data.results || []).filter((x) => x.feedUrl).map((x) => ({
      feed: x.feedUrl, title: x.collectionName, author: x.artistName, image: x.artworkUrl600 || x.artworkUrl100 || '',
      genre: x.primaryGenreName || '', episodes: x.trackCount || 0,
    })),
  };
}

export async function proxyFeed(url) {
  const { r, finalUrl } = await safeFetch(url);
  if (r.statusCode !== 200) { r.destroy(); throw new HttpError(502, `Feed nicht erreichbar (${r.statusCode}).`); }
  const xml = (await readLimited(r, 8 * 1024 * 1024)).toString('utf8');
  if (!/<rss|<feed/i.test(xml.slice(0, 2000))) throw new HttpError(422, 'Das ist kein Podcast-Feed.');
  return { xml, finalUrl };
}

// Streams an episode to the client so it can be saved for offline listening.
export async function proxyMedia(url, res, range) {
  const { r } = await safeFetch(url, { idle: 60000, headers: range ? { Range: range } : {} });
  if (r.statusCode !== 200 && r.statusCode !== 206) { r.destroy(); throw new HttpError(502, `Folge nicht erreichbar (${r.statusCode}).`); }
  const type = r.headers['content-type'] || 'audio/mpeg';
  if (!/^(audio|video)\/|application\/octet-stream/.test(type)) { r.destroy(); throw new HttpError(415, 'Keine Audio- oder Videodatei.'); }
  const headers = { 'Content-Type': type, 'Cache-Control': 'no-store' };
  for (const h of ['content-length', 'content-range', 'accept-ranges', 'content-encoding']) if (r.headers[h]) headers[h] = r.headers[h];
  res.writeHead(r.statusCode, headers);
  // The source may break off or fall silent, or the listener may leave: end this download only, never the server.
  await pipeline(r, res).catch(() => res.destroy());
}

export { checkUrl, privateIp, open };
