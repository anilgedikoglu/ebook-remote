import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp, searchArgs, validBookId, inside } from '../server.mjs';

test('arama filtreleri ve tam kitap kimliği doğrulanır', () => {
  assert.deepEqual(searchArgs({ query: ' Austen ', format: 'epub', language: 'english', from_year: '2000' }),
    { query: 'Austen', page: 1, count: 10, extensions: ['epub'], languages: ['english'], from_year: 2000 });
  assert.throws(() => searchArgs({ query: 'x', from_year: 2025, to_year: 2000 }));
  assert.throws(() => searchArgs({ query: 'x', format: '--output' }));
  assert.equal(validBookId('123:abc456'), true);
  for (const invalid of ['123', '../secret', '1:hash/../../x', '1:hash\n']) assert.equal(validBookId(invalid), false);
  assert.equal(inside(path.resolve('books'), path.resolve('books-other', 'x')), false);
});

test('eşleştirme, kaynak kontrolü, tek indirme ve aynı dosyanın telefona sunulması', async t => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'ebook-test-'));
  const directory = path.join(temp, 'books'); await mkdir(directory);
  let downloads = 0;
  const client = { async call(name, args) {
    if (name === 'download_book') {
      downloads++; const file = path.join(directory, 'Türkçe Kitap.epub');
      await writeFile(file, 'ebook-content'); return { path: file };
    }
    return { books: [{ id: '123:abc', name: '<script>untrusted</script>' }], page: 1, total_pages: 1 };
  } };
  const app = await createApp({ client, directory, stateDir: path.join(temp, 'state'), token: 'test-secret', publicURL: 'https://example.test', frontendURL: 'https://example.github.io/ebook/' });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  t.after(async () => { await new Promise(resolve => app.server.close(resolve)); await rm(temp, { recursive: true, force: true }); });
  assert.equal((await fetch(base + '/api/jobs')).status, 401);
  const preflight = await fetch(base + '/api/jobs', { method: 'OPTIONS', headers: { Origin: 'https://example.github.io', 'Access-Control-Request-Headers': 'authorization' } });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), 'https://example.github.io');
  assert.equal((await fetch(base + '/api/jobs', { method: 'OPTIONS', headers: { Origin: 'https://other.github.io' } })).status, 403);
  assert.equal((await fetch(base + '/api/session', { method: 'POST', headers: { Origin: 'https://evil.test' }, body: '{}' })).status, 403);
  assert.equal((await fetch(base + '/api/session', { method: 'POST', body: '{"token":"wrong"}' })).status, 401);
  const session = await fetch(base + '/api/session', { method: 'POST', body: '{"token":"test-secret"}' });
  assert.equal(session.status, 200);
  assert.match(session.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);
  const headers = { Cookie: session.headers.get('set-cookie').split(';')[0], 'Content-Type': 'application/json' };
  assert.equal((await fetch(base + '/api/search', { method: 'POST', headers, body: '{"query":"x","format":"invalid"}' })).status, 400);
  assert.equal((await fetch(base + '/api/book', { method: 'POST', headers, body: '{"id":"../x"}' })).status, 400);
  const submitted = await fetch(base + '/api/jobs', { method: 'POST', headers, body: '{"id":"123:abc","title":"Kitap"}' });
  assert.equal(submitted.status, 202); const job = await submitted.json();
  for (let i = 0; i < 40 && app.jobs[0].status === 'downloading'; i++) await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(app.jobs[0].status, 'complete');
  const duplicate = await fetch(base + '/api/jobs', { method: 'POST', headers, body: '{"id":"123:abc"}' });
  assert.equal((await duplicate.json()).id, job.id); assert.equal(downloads, 1);
  const file = await fetch(base + '/api/files/' + job.id, { headers });
  assert.equal(await file.text(), 'ebook-content');
  assert.match(file.headers.get('content-disposition'), /filename\*=UTF-8/);
  const partial = await fetch(base + '/api/files/' + job.id, { headers: { ...headers, Range: 'bytes=0-4' } });
  assert.equal(partial.status, 206); assert.equal(await partial.text(), 'ebook');
  assert.equal((await fetch(base + '/api/files/' + job.id, { headers: { ...headers, Range: 'bytes=99-' } })).status, 416);
  assert.equal((await fetch(base + '/api/files/' + job.id)).status, 401);
  const ticketResponse = await fetch(base + '/api/file-ticket', { method: 'POST', headers, body: JSON.stringify({ id: job.id }) });
  const ticket = (await ticketResponse.json()).ticket;
  const signedFile = await fetch(base + '/api/files/' + job.id + '?ticket=' + encodeURIComponent(ticket));
  assert.equal(signedFile.status, 200); assert.equal(await signedFile.text(), 'ebook-content');
  assert.equal((await fetch(base + '/api/files/other?ticket=' + encodeURIComponent(ticket))).status, 401);
  assert.equal((await fetch(base + '/api/files/' + job.id + '?ticket=' + encodeURIComponent(ticket + 'tampered'))).status, 401);
  const outside = path.join(temp, 'secret.txt'); await writeFile(outside, 'secret');
  app.jobs[0].path = outside;
  assert.equal((await fetch(base + '/api/files/' + job.id, { headers })).status, 403);
});

test('servis kapanınca yarım kalan iş otomatik tekrar indirilmez', async t => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'ebook-restart-'));
  const stateDir = path.join(temp, 'state'); await mkdir(stateDir);
  await writeFile(path.join(stateDir, 'jobs.json'), JSON.stringify([{ id: 'job', bookId: '1:abc', status: 'downloading' }]));
  const app = await createApp({ client: { call() { throw new Error('Tekrar indirilmemeli'); } }, directory: path.join(temp, 'books'), stateDir, token: 'secret' });
  assert.equal(app.jobs[0].status, 'interrupted');
  t.after(() => rm(temp, { recursive: true, force: true }));
});

test('Zlib arızası Swarm sonuçlarını engellemez ve kaynak kimlikleri karışmaz', async t => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'ebook-sources-'));
  let swarmArgs;
  const app = await createApp({
    client: { async call() { throw new Error('Zlib bağlantısı yok'); } },
    swarm: { async search(args) { swarmArgs = args; return { books: [{ id: 'swarm:42', name: 'Yerel kitap', source: 'swarm' }], page: 2, has_more: false }; },
      async getBook(id) { return { id, name: 'Yerel kitap', download_supported: false }; } },
    directory: path.join(temp, 'books'), stateDir: path.join(temp, 'state'), token: 'secret'
  });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  t.after(async () => { await new Promise(resolve => app.server.close(resolve)); await rm(temp, { recursive: true, force: true }); });
  const headers = { Authorization: 'Bearer secret', 'Content-Type': 'application/json' };
  assert.equal((await fetch(base + '/api/search/swarm', { method: 'POST', body: '{}' })).status, 401);
  const input = JSON.stringify({ query: 'Kitap', format: 'pdf', language: 'turkish', page: 2 });
  const [zlib, swarm] = await Promise.all([
    fetch(base + '/api/search', { method: 'POST', headers, body: input }),
    fetch(base + '/api/search/swarm', { method: 'POST', headers, body: input })
  ]);
  assert.equal(zlib.status, 502); assert.equal(swarm.status, 200);
  assert.equal((await swarm.json()).books[0].id, 'swarm:42');
  assert.deepEqual(swarmArgs.extensions, ['pdf']); assert.deepEqual(swarmArgs.languages, ['turkish']); assert.equal(swarmArgs.page, 2);
  const detail = await fetch(base + '/api/book', { method: 'POST', headers, body: '{"id":"swarm:42"}' });
  assert.equal((await detail.json()).download_supported, false);
  const wrongDownload = await fetch(base + '/api/jobs', { method: 'POST', headers, body: '{"id":"swarm:42"}' });
  assert.equal(wrongDownload.status, 400);
});
