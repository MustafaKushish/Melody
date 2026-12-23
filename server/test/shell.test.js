import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

process.env.MELODY_DB = ':memory:';
const { server } = await import('../index.js');
let base;
before(() => new Promise((r) => server.listen(0, () => { base = `http://127.0.0.1:${server.address().port}/`; r(); })));
after(() => server.close());

// One missing file is enough to make the whole offline installation fail.
test('Alle Dateien der Offline-Version werden ausgeliefert', async () => {
  const sw = fs.readFileSync(new URL('../../sw.js', import.meta.url), 'utf8');
  const files = [...sw.match(/const SHELL = \[(.*?)\];/s)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  assert.ok(files.length > 30);
  for (const f of files) assert.equal((await fetch(base + f)).status, 200, f);
  assert.equal((await fetch(base + 'css/fonts/archivo-latin.woff2')).headers.get('content-type'), 'font/woff2');
});
