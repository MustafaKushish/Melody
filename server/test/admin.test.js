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

test('Admin-Seite: Übersicht, Konten, Gutscheine und Passwort-Link', async () => {
  const { cookie } = await login();
  const u = await call('/auth/register', { name: '100% <b>Tom</b>', email: 'tom_1@example.com', password: 'geheim123', acceptTerms: true });
  const o = (await call('/admin/overview', null, cookie)).data;
  assert.ok(o.users >= 2);
  assert.equal(o.checks.find((c) => c.id === 'legal').ok, false, 'Vorlagen werden als Vorlagen erkannt');
  assert.equal(o.checks.find((c) => c.id === 'stripe').ok, false);

  const find = async (q) => (await call('/admin/users?q=' + encodeURIComponent(q), null, cookie)).data.users.map((x) => x.email);
  assert.deepEqual(await find('100%'), ['tom_1@example.com']);
  assert.deepEqual(await find('%_%_%'), []);
  const id = u.data.account.id;
  assert.equal((await call('/admin/users/premium', { userId: id, months: 3 }, cookie)).status, 200);
  assert.equal((await call('/me', null, u.cookie)).data.account.status, 'premium');
  for (const months of [0, 1.5, 99, 'x']) assert.equal((await call('/admin/users/premium', { userId: id, months }, cookie)).status, 400);

  const { url } = (await call('/admin/users/reset-link', { userId: id }, cookie)).data;
  const r = await call('/auth/reset', { token: url.split('/').pop(), password: 'neues-passwort' });
  assert.equal(r.status, 200);
  assert.equal(r.data.account.emailVerified, false, 'Link vom Admin beweist die Adresse nicht');
  const me = (await call('/me', null, cookie)).data.account.id;
  assert.equal((await call('/admin/users/reset-link', { userId: me }, cookie)).status, 409);

  const { codes } = (await call('/admin/vouchers', { months: 6, count: 2 }, cookie)).data;
  assert.equal(new Set(codes).size, 2);
  assert.equal((await call('/vouchers/redeem', { code: codes[0] }, r.cookie)).data.months, 6);
  assert.ok((await call('/admin/vouchers', null, cookie)).data.vouchers.find((v) => v.code === codes[0]).redeemedAt);
  assert.equal((await call('/admin/vouchers', { months: 1, count: 51 }, cookie)).status, 400);
});

test('Ohne Admin-Rechte ist jede Admin-Schnittstelle zu', async () => {
  const u = await call('/auth/register', { name: 'Y', email: 'y@example.com', password: 'geheim123', acceptTerms: true });
  for (const c of [u.cookie, '']) {
    for (const p of ['overview', 'users', 'vouchers', 'students', 'wishes']) assert.equal((await call('/admin/' + p, null, c)).status, 401, p);
    for (const p of ['users/premium', 'users/reset-link', 'vouchers', 'students/decide']) assert.equal((await call('/admin/' + p, { userId: 1, months: 1, count: 1 }, c)).status, 401, p);
  }
});

test('Ohne E-Mail-Versand sagt „Passwort vergessen“ ehrlich Bescheid', async () => {
  assert.equal((await call('/auth/forgot', { email: 'x@example.com' })).status, 503);
});
