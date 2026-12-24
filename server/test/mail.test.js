import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

const mails = [];
const mock = http.createServer((req, res) => {
  let b = '';
  req.on('data', (c) => { b += c; });
  req.on('end', () => { mails.push({ auth: req.headers.authorization, ...JSON.parse(b) }); res.end('{}'); });
});
await new Promise((r) => mock.listen(0, r));
Object.assign(process.env, {
  MELODY_DB: ':memory:', RESEND_API_KEY: 'test-key', MAIL_FROM: 'Melody <hallo@example.com>', MAIL_URL: `http://127.0.0.1:${mock.address().port}/`,
  MELODY_ADMIN_EMAIL: 'chef@example.com', MELODY_ADMIN_PASSWORD: 'nur-fuer-den-test', PUBLIC_URL: 'https://melody.example.com',
});
const { server } = await import('../index.js');
const { db } = await import('../db.js');
let base;
before(() => new Promise((r) => server.listen(0, () => { base = `http://127.0.0.1:${server.address().port}/api`; r(); })));
after(() => { server.close(); mock.close(); });

async function call(path, body, cookie = '') {
  const r = await fetch(base + path, { method: body ? 'POST' : 'GET', headers: { cookie, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body && JSON.stringify(body) });
  return { status: r.status, data: await r.json(), cookie: r.headers.get('set-cookie')?.split(';')[0] };
}
const register = (email) => call('/auth/register', { name: 'Mia', email, password: 'geheim123', acceptTerms: true });
async function mailTo(to, subject) {
  for (let i = 0; i < 100; i++) {
    const i2 = mails.findIndex((m) => m.to[0] === to && m.subject.includes(subject));
    if (i2 >= 0) return mails.splice(i2, 1)[0];
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('Keine E-Mail angekommen');
}
const tokenOf = (m) => m.text.match(/https:\/\/melody\.example\.com\/#\/(?:reset|verify)\/([\w-]+)/)[1];

test('Adresse bestätigen: E-Mail nach der Anmeldung, Link gilt einmal', async () => {
  const u = await register('mia@example.com');
  assert.equal(u.data.account.emailVerified, false);
  const m = await mailTo('mia@example.com', 'bestätige');
  assert.equal(m.auth, 'Bearer test-key');
  assert.equal((await call('/auth/reset', { token: tokenOf(m), password: 'anderes-passwort' })).status, 400, 'Bestätigungs-Link darf kein Passwort setzen');
  assert.equal((await call('/auth/verify', { token: tokenOf(m) })).status, 200);
  assert.equal((await call('/me', null, u.cookie)).data.account.emailVerified, true);
  assert.equal((await call('/auth/verify', { token: tokenOf(m) })).status, 400);
});

test('Passwort vergessen: neuer Zugang, alte Sitzungen und altes Passwort gelten nicht mehr', async () => {
  const u = await register('ben@example.com');
  assert.equal((await call('/auth/forgot', { email: ' BEN@example.com ' })).status, 200);
  const token = tokenOf(await mailTo('ben@example.com', 'Neues Passwort'));
  assert.equal((await call('/auth/reset', { token, password: 'kurz' })).status, 400);
  const r = await call('/auth/reset', { token, password: 'neues-passwort' });
  assert.equal(r.data.account.emailVerified, true);
  assert.equal((await call('/me', null, r.cookie)).status, 200);
  assert.equal((await call('/me', null, u.cookie)).status, 401);
  assert.equal((await call('/auth/login', { email: 'ben@example.com', password: 'geheim123' })).status, 401);
  assert.equal((await call('/auth/reset', { token, password: 'noch-ein-passwort' })).status, 400);
});

test('Unbekannte Adressen und der Admin bekommen dieselbe Antwort, aber keine E-Mail', async () => {
  mails.length = 0;
  for (const email of ['niemand@example.com', 'chef@example.com']) assert.deepEqual((await call('/auth/forgot', { email })).data, { ok: true });
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(mails.length, 0);
});

test('Abgelaufene Links gelten nicht, der Token liegt nicht im Klartext in der Datenbank', async () => {
  await register('eva@example.com');
  await call('/auth/forgot', { email: 'eva@example.com' });
  const token = tokenOf(await mailTo('eva@example.com', 'Neues Passwort'));
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM user_tokens WHERE token_hash = ?').get(token).n, 0);
  db.prepare('UPDATE user_tokens SET expires = 1').run();
  assert.equal((await call('/auth/reset', { token, password: 'neues-passwort' })).status, 400);
});

test('Höchstens 3 E-Mails pro Stunde an dieselbe Adresse', async () => {
  const codes = [];
  for (let i = 0; i < 4; i++) codes.push((await call('/auth/forgot', { email: 'viel@example.com' })).status);
  assert.ok(codes.includes(429), codes.join());
});
