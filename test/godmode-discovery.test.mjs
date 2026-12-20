import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { encodeConnection, decodeConnection, validConnection, publishDiscovery } from '../godmode-discovery.mjs';

test('bağlantı paketi mevcut aile biçiminde saklanır, sır düz metin çıkmaz', () => {
  const config = { server: 'https://reader-test.trycloudflare.com', token: 'x'.repeat(43) }, key = randomBytes(32);
  const bytes = encodeConnection(config, key);
  assert.deepEqual(decodeConnection(bytes, key), config);
  assert.equal(bytes.includes(Buffer.from(config.token)), false);
  assert.equal(bytes.includes(Buffer.from(config.server)), false);
  assert.throws(() => validConnection({ ...config, server: 'https://example.org' }));
});

test('yayın yalnız adres/anahtar değiştiğinde güncellenir, sırlar GitHub istek gövdesinde şifrelidir', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'discovery-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const key = randomBytes(32), token = 's'.repeat(43);
  await writeFile(path.join(dir, 'godmode-key.bin'), key);
  await writeFile(path.join(dir, 'pairing-key.txt'), token);
  await writeFile(path.join(dir, 'public-url.txt'), 'https://first-reader.trycloudflare.com');
  let saved, writes = 0;
  const run = async (args, body) => {
    if (args[1] === 'GET') return saved ? JSON.stringify(saved) : null;
    assert.equal(body.includes(token), false);
    const request = JSON.parse(body);
    if (saved) assert.equal(request.sha, saved.sha);
    saved = { sha: 'revision-' + ++writes, content: request.content };
    return '{}';
  };
  assert.equal(await publishDiscovery(dir, run), true);
  assert.equal(await publishDiscovery(dir, run), false);
  await writeFile(path.join(dir, 'public-url.txt'), 'https://second-reader.trycloudflare.com');
  assert.equal(await publishDiscovery(dir, run), true);
  assert.equal(writes, 2);
  assert.equal(decodeConnection(Buffer.from(saved.content, 'base64'), key).server, 'https://second-reader.trycloudflare.com');
});
