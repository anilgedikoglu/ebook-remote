import { mkdir, readdir, readFile, writeFile, rename, stat, unlink } from 'node:fs/promises';
import { createReadStream, createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import { randomUUID } from 'node:crypto';
import path from 'node:path';

// Opaque, already encrypted files. The relay never receives the family key.
export async function familyStore(stateDir) {
  const root = path.join(stateDir, 'family');
  await mkdir(root, { recursive: true });
  const valid = id => /^[a-f0-9]{24}$/.test(id);
  let queue = Promise.resolve();
  return async function handle(request, response, pathname) {
    const send = (status, data) => {
      response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      response.end(JSON.stringify(data));
    };
    if (pathname === '/api/family/books' && request.method === 'GET') {
      const books = [];
      for (const name of await readdir(root)) {
        if (!/^[a-f0-9]{24}\.json$/.test(name)) continue;
        books.push(JSON.parse(await readFile(path.join(root, name), 'utf8')));
      }
      send(200, { books }); return true;
    }
    const id = pathname.slice('/api/family/books/'.length);
    if (!pathname.startsWith('/api/family/books/') || !valid(id)) {
      send(400, { error: 'Paylaşım kimliği geçersiz.' }); return true;
    }
    const file = path.join(root, id + '.bin'), meta = path.join(root, id + '.json');
    if (request.method === 'GET') {
      try {
        await stat(meta); const info = await stat(file);
        response.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': info.size, 'Cache-Control': 'no-store' });
        await pipeline(createReadStream(file), response);
      } catch (error) { if (error.code === 'ENOENT') send(404, { error: 'Kitap bulunamadı.' }); else throw error; }
      return true;
    }
    if (request.method !== 'POST') { send(405, { error: 'Yalnız ekleme desteklenir.' }); return true; }
    const metadata = request.headers['x-family-metadata'];
    if (typeof metadata !== 'string' || metadata.length > 8192 || !/^[A-Za-z0-9+/]+={0,2}$/.test(metadata)) {
      send(400, { error: 'Kitap bilgisi geçersiz.' }); return true;
    }
    const limit = 50 * 1024 * 1024 + 28;
    if (Number(request.headers['content-length']) > limit) { send(413, { error: 'Kitap çok büyük.' }); return true; }
    const temp = path.join(root, randomUUID() + '.tmp');
    let size = 0;
    try {
      await pipeline(request, new Transform({ transform(chunk, _, callback) {
        size += chunk.length;
        callback(size > limit ? new Error('Kitap çok büyük.') : null, chunk);
      } }), createWriteStream(temp, { flags: 'wx', mode: 0o600 }));
      if (size < 28) { send(400, { error: 'Dosya eksik.' }); return true; }
      // Serialize commit only. Simultaneous members cannot replace existing books.
      const commit = queue.catch(() => {}).then(async () => {
        try { await stat(meta); return false; } catch (error) { if (error.code !== 'ENOENT') throw error; }
        await rename(temp, file);
        const metaTemp = temp + '.json';
        await writeFile(metaTemp, JSON.stringify({ id, metadata }), { mode: 0o600 });
        await rename(metaTemp, meta);
        return true;
      });
      queue = commit;
      send(await commit ? 201 : 200, { ok: true });
    } finally { await unlink(temp).catch(() => {}); }
    return true;
  };
}
