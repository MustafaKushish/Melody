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
  const r = await fetch(base + '/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, email: `t${++n}@example.com`, password: 'geheim123', acceptTerms: true }) });
  return client(r.headers.get('set-cookie').split(';')[0]);
}
const S = (...k) => k.map((x) => ({ k: `cat:${x}`, t: x.toUpperCase(), a: 'Band' }));
const keys = (l) => l.items.map((i) => i.k.slice(4)).join('');

// Only a few accounts may be created per hour, so the two of them are shared by most tests.
let known;
async function pair(fresh = false) {
  const [a, b] = !fresh && known ? known : [await user('Anna'), await user('Ben')];
  if (!fresh) known = [a, b];
  const { list } = await a('/together/create', { name: 'Urlaub', items: S('a', 'b') });
  const { code } = await a('/together/invite', { id: list.id });
  return { a, b, id: list.id, code };
}

test('Einladen, beitreten und zusammen füllen', async () => {
  const { a, b, id, code } = await pair();
  const p = await b('/together/peek?code=' + code);
  assert.deepEqual([p.name, p.from, p.songs, p.member], ['Urlaub', 'Anna', 2, false]);
  assert.equal((await b('/together/add', { id, items: S('x') })).status, 404, 'ohne Einladung geht nichts');
  await b('/together/join', { code });
  await Promise.all([a('/together/add', { id, items: S('c') }), b('/together/add', { id, items: S('d', 'a') })]);
  const l = (await a('/together')).lists.find((x) => x.id === id);
  assert.equal([...keys(l)].sort().join(''), 'abcd', 'beide Änderungen bleiben, nichts doppelt');
  assert.equal(l.items.find((i) => i.k === 'cat:d').by, 'Ben');
  assert.deepEqual(l.members.map((m) => [m.name, m.me, m.owner]), [['Anna', true, true], ['Ben', false, false]]);
  assert.ok(!JSON.stringify(l).includes('@'), 'E-Mail-Adressen bleiben privat');
});

test('Verschieben, entfernen und umbenennen', async () => {
  const { a, id } = await pair();
  await a('/together/add', { id, items: S('c', 'd') });
  assert.equal(keys((await a('/together/move', { id, key: 'cat:d', before: 'cat:b' })).list), 'adbc');
  assert.equal(keys((await a('/together/move', { id, key: 'cat:a', before: null })).list), 'dbca');
  assert.equal(keys((await a('/together/remove', { id, key: 'cat:b' })).list), 'dca');
  assert.equal((await a('/together/rename', { id, name: ' Sommer ' })).list.name, 'Sommer');
  assert.equal((await a('/together/rename', { id, name: ' ' })).status, 400);
});

test('Entfernte Personen kommen mit dem alten Link nicht zurück', async () => {
  const { a, b, id, code } = await pair();
  const ben = (await b('/together/join', { code })).list.members.find((m) => m.me).id;
  const anna = (await a('/together')).lists.find((x) => x.id === id).members.find((m) => m.me).id;
  assert.equal((await b('/together/kick', { id, member: anna })).status, 403);
  await a('/together/kick', { id, member: ben });
  assert.equal((await b('/together')).lists.some((x) => x.id === id), false);
  assert.equal((await b('/together/join', { code })).status, 404);
});

test('Wer die Playlist gestartet hat, kann gehen; die anderen behalten sie', async () => {
  const { a, b, id, code } = await pair(true);
  await b('/together/join', { code });
  await a('/account/delete', { password: 'geheim123' });
  const l = (await b('/together')).lists[0];
  assert.equal(l.owner, true);
  assert.equal(keys(l), 'ab');
  assert.equal(l.items[0].by, '');
  await b('/together/leave', { id });
  assert.equal((await b('/together/join', { code })).status, 404, 'die letzte Person nimmt die Playlist mit');
});

test('Ungültige Titel werden verworfen', async () => {
  const { a, id } = await pair();
  const r = await a('/together/add', { id, items: [{ k: 'boese:1' }, null, { k: 'jam:1', url: 'https://fremd.example/x' }, { k: 'ia:album_1/01%20Song.mp3', t: 'S', a: 'A' }] });
  assert.equal(r.added, 1);
});

test('Problem melden: nur der Admin liest es', async () => {
  const u = await user('Tester');
  assert.equal((await u('/feedback', { text: 'x' })).status, 400);
  assert.equal((await u('/feedback', { text: 'Im Auto geht der Ton aus.', info: 'Android 15' })).status, 200);
  assert.equal((await u('/admin/feedback')).status, 401);
  const r = await fetch(base + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'chef@example.com', password: 'nur-fuer-den-test' }) });
  const boss = client(r.headers.get('set-cookie').split(';')[0]);
  const { reports } = await boss('/admin/feedback');
  assert.equal(reports[0].text, 'Im Auto geht der Ton aus.');
  assert.equal((await boss('/admin/overview')).reports, 1);
  await boss('/admin/feedback/done', { id: reports[0].id });
  assert.equal((await boss('/admin/overview')).reports, 0);
});
