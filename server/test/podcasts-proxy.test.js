import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import zlib from 'node:zlib';

const feed = `<?xml version="1.0"?><rss version="2.0"><channel><title>Test</title><item><title>Folge 1</title>
  <enclosure url="/ep1.mp3" type="audio/mpeg" length="1000"/></item></channel></rss>`;
const mp3 = Buffer.alloc(5000, 7);
const origin = http.createServer((req, res) => {
  if (req.url === '/feed') { res.writeHead(200, { 'Content-Type': 'application/rss+xml' }); return res.end(feed); }
  if (req.url === '/moved') { res.writeHead(301, { Location: '/feed' }); return res.end(); }
  if (req.url === '/ep1.mp3') { res.writeHead(200, { 'Content-Type': 'audio/mpeg', 'Content-Length': mp3.length }); return res.end(mp3); }
  if (req.url === '/abbruch.mp3') {
    res.writeHead(200, { 'Content-Type': 'audio/mpeg', 'Content-Length': mp3.length });
    res.write(mp3.subarray(0, 100));
    return setTimeout(() => res.destroy(), 50);
  }
  if (req.url === '/gzip') { res.writeHead(200, { 'Content-Type': 'text/xml', 'Content-Encoding': 'gzip' }); return res.end(zlib.gzipSync(feed)); }
  if (req.url === '/still') return undefined; // never answers
  if (req.url === '/langsam.mp3') {
    res.writeHead(200, { 'Content-Type': 'audio/mpeg', 'Content-Length': 600 });
    let n = 0;
    const t = setInterval(() => { res.write(Buffer.alloc(100, 1)); if (++n === 6) { clearInterval(t); res.end(); } }, 100);
    return undefined;
  }
  if (req.url === '/page') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end('<html>keine rss</html>'); }
  res.writeHead(404); res.end();
});
await new Promise((r) => origin.listen(0, r));
const o = `http://127.0.0.1:${origin.address().port}`;
process.env.MELODY_DB = ':memory:';
process.env.MELODY_ALLOW_PRIVATE_FETCH = '1';
const { server } = await import('../index.js');
const { open } = await import('../podcasts.js');
let base, cookie;
before(() => new Promise((r) => server.listen(0, async () => {
  base = `http://127.0.0.1:${server.address().port}`;
  const reg = await fetch(base + '/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'P', email: 'p2@example.com', password: 'geheim123', acceptTerms: true }) });
  cookie = reg.headers.get('set-cookie').split(';')[0];
  r();
})));
after(() => { server.close(); origin.close(); });

test('Feed wird geladen, Weiterleitungen werden verfolgt', async () => {
  const r = await (await fetch(base + '/api/podcasts/feed?url=' + encodeURIComponent(o + '/moved'), { headers: { cookie } })).json();
  assert.match(r.xml, /Folge 1/);
  assert.equal(r.finalUrl, o + '/feed');
});

test('Keine RSS-Datei wird abgelehnt', async () => {
  const r = await fetch(base + '/api/podcasts/feed?url=' + encodeURIComponent(o + '/page'), { headers: { cookie } });
  assert.equal(r.status, 422);
});

test('Folge wird zum Herunterladen durchgereicht', async () => {
  const r = await fetch(base + '/api/podcasts/media?url=' + encodeURIComponent(o + '/ep1.mp3'), { headers: { cookie } });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'audio/mpeg');
  assert.equal((await r.arrayBuffer()).byteLength, 5000);
});

test('Abgebrochener Download beendet den Server nicht', async () => {
  await assert.rejects(async () => {
    const r = await fetch(base + '/api/podcasts/media?url=' + encodeURIComponent(o + '/abbruch.mp3'), { headers: { cookie } });
    await r.arrayBuffer();
  });
  assert.equal((await fetch(base + '/api/health')).status, 200);
});

test('Komprimierte Feeds werden gelesen', async () => {
  const r = await (await fetch(base + '/api/podcasts/feed?url=' + encodeURIComponent(o + '/gzip'), { headers: { cookie } })).json();
  assert.match(r.xml, /Folge 1/);
});

test('Lange Downloads laufen durch, nur Stille bricht ab', async () => {
  // The whole transfer (600 ms) takes longer than the allowed silence (300 ms).
  const r = await open(new URL(o + '/langsam.mp3'), {}, 300);
  let size = 0;
  for await (const c of r) size += c.length;
  assert.equal(size, 600);
  await assert.rejects(open(new URL(o + '/still'), {}, 300), /Zeitüberschreitung/);
});
