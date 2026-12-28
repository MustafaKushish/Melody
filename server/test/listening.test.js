import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

Object.assign(process.env, { MELODY_DB: ':memory:', MELODY_ADMIN_EMAIL: 'chef@example.com', MELODY_ADMIN_PASSWORD: 'nur-fuer-den-test' });
const { server } = await import('../index.js');
let base, n = 0;
before(() => new Promise((r) => server.listen(0, () => { base = `http://127.0.0.1:${server.address().port}/api`; r(); })));
after(() => server.close());

const client = (cookie) => async (path, body) => {
  const x = await fetch(base + path, { method: body ? 'POST' : 'GET', headers: { cookie, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body && JSON.stringify(body) });
  return { status: x.status, ...(await x.json()) };
};
async function user(name) {
  const r = await fetch(base + '/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, email: `listen${++n}@example.com`, password: 'geheim123', acceptTerms: true }) });
  return client(r.headers.get('set-cookie').split(';')[0]);
}

test('Hörraum: Host erstellt, Gäste treten bei und lesen den gemeinsamen Raum', async () => {
  const host = await user('Anna'), guest = await user('Ben');
  const { room } = await host('/listening/create', { name: 'Roadtrip' });
  assert.equal(room.host, true);
  assert.equal(room.members.length, 1);
  const joined = await guest('/listening/join', { code: room.code });
  assert.equal(joined.room.name, 'Roadtrip');
  assert.deepEqual(joined.room.members.map((m) => m.name), ['Anna', 'Ben']);
  assert.equal((await guest('/listening/room?id=' + room.id)).room.host, false);
  const outsider = await user('Außenstehend');
  assert.equal((await outsider('/listening/room?id=' + room.id)).status, 404);
});

test('Nur der Host kann Wiedergabe veröffentlichen; Nachrichten sind bereinigt', async () => {
  const host = await user('Host'), guest = await user('Gast');
  const { room } = await host('/listening/create', { name: 'Test' });
  await guest('/listening/join', { code: room.code });
  assert.equal((await guest('/listening/state', { id: room.id, state: { item: { k: 'cat:test' }, playing: true } })).status, 403);
  const state = await host('/listening/state', { id: room.id, state: { item: { k: 'cat:test', t: 'Song', a: 'Band' }, playing: true, position: 12 } });
  assert.deepEqual([state.state.item.k, state.state.playing, state.state.position], ['cat:test', true, 12]);
  await guest('/listening/message', { id: room.id, text: '🎵 Schön!' });
  const latest = (await host('/listening/room?id=' + room.id)).room;
  assert.equal(latest.state.item.t, 'Song');
  assert.deepEqual(latest.messages.map((m) => [m.name, m.text]), [['Gast', '🎵 Schön!']]);
  assert.equal((await guest('/listening/message', { id: room.id, text: ' ' })).status, 400);
});

test('Gast kann den Raum verlassen; Host beendet den Raum für alle', async () => {
  const host = await user('Host'), guest = await user('Gast');
  const { room } = await host('/listening/create', { name: 'Test' });
  await guest('/listening/join', { code: room.code });
  await guest('/listening/leave', { id: room.id });
  assert.equal((await guest('/listening/room?id=' + room.id)).status, 404);
  await host('/listening/leave', { id: room.id });
  assert.equal((await host('/listening/room?id=' + room.id)).status, 404);
});
