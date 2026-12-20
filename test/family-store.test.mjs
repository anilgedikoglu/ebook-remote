import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createApp } from '../server.mjs';

test('aile aktarımı eşleştirme ister, eşzamanlı eklemeleri korur ve silme desteklemez', async t => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'family-relay-'));
  const options = { client: {}, directory: path.join(temp, 'books'), stateDir: path.join(temp, 'state'), token: 'secret' };
  const app = await createApp(options);
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  t.after(async () => { await new Promise(resolve => app.server.close(resolve)); await rm(temp, { recursive: true, force: true }); });
  const headers = { Authorization: 'Bearer secret', 'X-Family-Metadata': Buffer.from('opaque metadata').toString('base64') };
  const id = 'a'.repeat(24), url = base + '/api/family/books/' + id;
  const data = Buffer.alloc(40, 7);
  assert.equal((await fetch(url, { method: 'POST', body: data })).status, 401);
  const uploads = await Promise.all([1, 2].map(() => fetch(url, { method: 'POST', headers, body: data })));
  assert.deepEqual(uploads.map(r => r.status).sort(), [200, 201]);
  assert.equal((await fetch(base + '/api/family/books', { headers }).then(r => r.json())).books.length, 1);
  await fetch(url, { method: 'POST', headers, body: Buffer.alloc(40, 8) });
  assert.deepEqual(Buffer.from(await fetch(url, { headers }).then(r => r.arrayBuffer())), data);
  assert.equal((await fetch(url, { method: 'DELETE', headers })).status, 405);
  assert.equal((await fetch(url, { headers })).status, 200);
  assert.equal((await fetch(base + '/author-books.js')).status, 200);
  const restarted = await createApp(options);
  await new Promise(resolve => restarted.server.listen(0, '127.0.0.1', resolve));
  try {
    const r = await fetch(`http://127.0.0.1:${restarted.server.address().port}/api/family/books`, { headers });
    assert.equal((await r.json()).books.length, 1);
  } finally { await new Promise(resolve => restarted.server.close(resolve)); }
});
