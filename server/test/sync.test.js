import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.MELODY_DB = ':memory:';
const { server } = await import('../index.js');
const { db } = await import('../db.js');
let base, n = 0;
before(() => new Promise((r) => server.listen(0, () => { base = `http://127.0.0.1:${server.address().port}/api`; r(); })));
after(() => server.close());

async function user() {
  const r = await fetch(base + '/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'S', email: `sync${++n}@example.com`, password: 'geheim123', acceptTerms: true }) });
  const cookie = r.headers.get('set-cookie').split(';')[0];
  return async (path, body) => {
    const x = await fetch(base + path, { method: body ? 'POST' : 'GET', headers: { cookie, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body && JSON.stringify(body) });
    return { status: x.status, ...(await x.json()) };
  };
}
const doc = (name) => ({ v: 1, playlists: [{ id: 'p1', name, items: [] }] });

test('Stand speichern und auf einem anderen Gerät lesen', async () => {
  const u = await user();
  assert.deepEqual(await u('/sync'), { status: 200, rev: 0, lineage: '', data: null });
  const w = await u('/sync', { rev: 0, lineage: '', data: doc('Sommer') });
  assert.equal(w.rev, 1);
  const r = await u('/sync');
  assert.equal(r.lineage, w.lineage);
  assert.equal(r.data.playlists[0].name, 'Sommer');
});

test('Ein veralteter Stand überschreibt nie einen neueren', async () => {
  const u = await user();
  const a = await u('/sync', { rev: 0, lineage: '', data: doc('A') });
  assert.equal((await u('/sync', { rev: 0, lineage: '', data: doc('B') })).status, 409);
  assert.equal((await u('/sync', { rev: 1, lineage: 'andere', data: doc('B') })).status, 409);
  assert.equal((await u('/sync')).data.playlists[0].name, 'A');
  assert.equal((await u('/sync', { ...a, data: doc('B') })).rev, 2);
});

test('Nach dem Löschen beginnt eine neue Linie, Konten bleiben getrennt', async () => {
  const [u, other] = [await user(), await user()];
  const a = await u('/sync', { rev: 0, lineage: '', data: doc('A') });
  assert.equal((await other('/sync')).data, null);
  await other('/sync/delete', {});
  assert.equal((await u('/sync')).rev, 1);
  await u('/sync/delete', {});
  const gone = await u('/sync');
  assert.deepEqual([gone.data, gone.rev], [null, 2], 'andere Geräte erkennen, dass gelöscht wurde');
  assert.equal((await u('/sync', { ...a, data: doc('A') })).status, 409);
  assert.equal((await u('/sync', { rev: 0, lineage: '', data: doc('A') })).status, 409);
  assert.notEqual(gone.lineage, a.lineage);
  assert.equal((await u('/sync', { rev: gone.rev, lineage: gone.lineage, data: doc('Neu') })).rev, 3);
});

test('Falsches Format, zu große Daten und Abgemeldete werden abgelehnt', async () => {
  const u = await user();
  for (const data of [null, [], 'x', { v: 2 }]) assert.equal((await u('/sync', { rev: 0, lineage: '', data })).status, 400);
  assert.equal((await u('/sync', { rev: 0, lineage: '', data: { v: 1, x: 'a'.repeat(1100000) } })).status, 413);
  assert.equal((await fetch(base + '/sync')).status, 401);
});

test('Konto löschen entfernt auch den Abgleich', async () => {
  const u = await user();
  await u('/sync', { rev: 0, lineage: '', data: doc('A') });
  const before = db.prepare('SELECT COUNT(*) AS n FROM user_sync').get().n;
  await u('/account/delete', { password: 'geheim123' });
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM user_sync').get().n, before - 1);
});

test('Andere Geräte erfahren sofort von einer Änderung', async () => {
  const u = await user();
  const cookie = await (async () => {
    const r = await fetch(base + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: `sync${n}@example.com`, password: 'geheim123' }) });
    return r.headers.get('set-cookie').split(';')[0];
  })();
  const ctrl = new AbortController();
  const s = await fetch(base + '/connect/stream?device=geraet-0001&name=X', { headers: { cookie }, signal: ctrl.signal });
  const w = await u('/sync', { rev: 0, lineage: '', data: doc('A') });
  let text = '';
  const reader = s.body.pipeThrough(new TextDecoderStream()).getReader();
  while (!text.includes('event: library')) text += (await reader.read()).value;
  assert.match(text, new RegExp(`"lineage":"${w.lineage}"`));
  ctrl.abort();
});
