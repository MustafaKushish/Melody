import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.MELODY_DB = ':memory:';
process.env.MELODY_ADMIN_EMAIL = 'Chef@example.com';
process.env.MELODY_ADMIN_PASSWORD = 'nur-fuer-den-test';
delete process.env.MELODY_ADMIN_TOKEN;

const { server } = await import('../index.js');
const { db } = await import('../db.js');
const { ensureAdmin, hashPassword, createSession } = await import('../auth.js');
let base;
before(() => new Promise((r) => server.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); })));
after(() => server.close());

async function call(path, body, cookie = '') {
  const r = await fetch(base + '/api' + path, {
    method: body ? 'POST' : 'GET', headers: { cookie, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body && JSON.stringify(body),
  });
  return { status: r.status, data: await r.json(), cookie: r.headers.get('set-cookie')?.split(';')[0] };
}
const login = (password = process.env.MELODY_ADMIN_PASSWORD) => call('/auth/login', { email: 'chef@example.com', password });

test('Admin kann sich sofort anmelden und ist ohne Abo unbegrenzt freigeschaltet', async () => {
  db.prepare('UPDATE users SET trial_ends = 0').run();
  const { status, data, cookie } = await login();
  assert.equal(status, 200);
  assert.equal(data.account.admin, true);
  assert.equal(data.account.access, true);
  assert.equal((await call('/admin/students', null, cookie)).status, 200);
  assert.equal((await call('/account/delete', { password: process.env.MELODY_ADMIN_PASSWORD }, cookie)).status, 409);
});

test('Andere Konten haben keine Admin-Rechte', async () => {
  const u = await call('/auth/register', { name: 'X', email: 'x@example.com', password: 'geheim123', acceptTerms: true });
  assert.equal(u.data.account.admin, false);
  assert.equal((await call('/admin/students', null, u.cookie)).status, 401);
  assert.equal((await call('/admin/students')).status, 401);
  assert.equal((await call('/auth/register', { name: 'X', email: 'CHEF@example.com', password: 'geheim123', acceptTerms: true })).status, 409);
});

test('Neustart: Konto kommt nach Datenverlust zurück, fremdes Passwort und alte Sitzungen gelten nicht', async () => {
  const id = () => db.prepare("SELECT id FROM users WHERE email = 'chef@example.com'").get()?.id;
  db.prepare('DELETE FROM users WHERE id = ?').run(id());
  ensureAdmin();
  assert.equal((await login()).status, 200);
  db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?').run(hashPassword('fremdes-passwort'), id());
  const old = 'melody_session=' + createSession(id());
  ensureAdmin();
  assert.equal((await call('/me', null, old)).status, 401);
  assert.equal((await login('fremdes-passwort')).status, 401);
  assert.equal((await login()).status, 200);
});
