import http from 'node:http';
import { readFile, writeFile, mkdir, realpath, stat } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { randomBytes, timingSafeEqual, createHmac } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ZlibClient } from './mcp.mjs';
import { SwarmClient } from './swarm.mjs';
import { catalogToken } from './catalog-access.mjs';
import { downloadPermits } from './download-permit.mjs';
import { configuredVerifier, EntitlementError } from './premium-verifier.mjs';
import { familyStore } from './family-store.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
export const validBookId = id => typeof id === 'string' && /^\d+:[a-zA-Z0-9_-]{1,128}$/.test(id);
export const validSwarmId = id => typeof id === 'string' && /^swarm:[1-9]\d{0,12}$/.test(id);
export function inside(base, file) {
  const relative = path.relative(base, file);
  return relative !== '' && !relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative);
}
function equal(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
function json(response, status, body) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(body));
}
async function body(request, limit = 8192) {
  let text = '';
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    text += chunk;
    if (size > limit) throw new Error('İstek çok büyük.');
  }
  return JSON.parse(text || '{}');
}
export function searchArgs(input) {
  const query = String(input.query ?? '').trim();
  if (!query || query.length > 300) throw new Error('1–300 karakter arasında bir kitap adı, yazar veya ISBN yaz.');
  const args = { query, count: 10, page: Math.max(1, Math.min(1000, Number(input.page) || 1)) };
  if (!Number.isInteger(args.page)) throw new Error('Sayfa geçersiz.');
  if (input.format) {
    if (!['epub', 'pdf'].includes(input.format)) throw new Error('Biçim geçersiz.');
    args.extensions = [input.format];
  } else args.extensions = ['epub', 'pdf'];
  if (input.language) {
    if (!['turkish', 'english', 'german', 'french', 'spanish'].includes(input.language)) throw new Error('Dil geçersiz.');
    args.languages = [input.language];
  }
  for (const field of ['from_year', 'to_year']) {
    if (input[field]) {
      const year = Number(input[field]);
      if (!Number.isInteger(year) || year < 1000 || year > 9999) throw new Error('Yıl geçersiz.');
      args[field] = year;
    }
  }
  if (args.from_year && args.to_year && args.from_year > args.to_year) throw new Error('Başlangıç yılı bitişten büyük olamaz.');
  return args;
}

export async function createApp({ client, swarm, directory, stateDir, token, publicURL = '', frontendURL = '', verifyEntitlement = async () => { throw new EntitlementError(); } }) {
  await mkdir(directory, { recursive: true });
  await mkdir(stateDir, { recursive: true });
  const family = await familyStore(stateDir);
  const canonicalDirectory = await realpath(directory);
  const jobsFile = path.join(stateDir, 'jobs.json');
  let jobs = [];
  try { jobs = JSON.parse(await readFile(jobsFile, 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  for (const job of jobs) if (job.status === 'downloading') {
    job.status = 'interrupted'; job.error = 'Servis kapanmış. Aynı kitabı yeniden indirmeden önce bilgisayardaki dosyayı kontrol et.';
  }
  // Serialize persistence so concurrent jobs cannot replace a newer state with an older one.
  let persistence = Promise.resolve();
  function save() {
    const data = JSON.stringify(jobs);
    persistence = persistence.catch(() => {}).then(() => writeFile(jobsFile, data, { mode: 0o600 }));
    return persistence;
  }
  await save();
  const publicJob = job => ({ id: job.id, bookId: job.bookId, title: job.title, status: job.status,
    error: job.error, filename: job.filename, created: job.created, desktopSaved: job.status === 'complete',
    fileURL: job.status === 'complete' ? '/api/files/' + job.id : undefined });
  const authFailures = new Map();
  const signTicket = (id, expires) => createHmac('sha256', token).update(`${id}:${expires}`).digest('base64url');
  function validTicket(id, ticket) {
    if (typeof ticket !== 'string') return false;
    const [expires, signature] = ticket.split('.');
    return /^\d+$/.test(expires) && Number(expires) > Date.now() &&
      Number(expires) <= Date.now() + 600_000 && equal(signature, signTicket(id, expires));
  }
  const readerToken = catalogToken(token);
  const permits = downloadPermits(token);
  let verifying = 0;
  function accessLevel(request) {
    const bearer = request.headers.authorization?.replace(/^Bearer /, '');
    const cookie = request.headers.cookie?.split(';').map(s => s.trim()).find(s => s.startsWith('ebook_session='))?.slice(14);
    if (equal(bearer, token) || equal(cookie, token)) return 'full';
    if (equal(bearer, readerToken) || equal(cookie, readerToken)) return 'catalog';
    return null;
  }
  const staticFiles = new Map([
    ['/', ['index.html', 'text/html; charset=utf-8']],
    ['/appearance.js', ['appearance.js', 'text/javascript; charset=utf-8']],
    ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
    ['/reader-bridge.js', ['reader-bridge.js', 'text/javascript; charset=utf-8']],
    ['/author-books.js', ['author-books.js', 'text/javascript; charset=utf-8']],
    ['/style.css', ['style.css', 'text/css; charset=utf-8']],
    ['/manifest.webmanifest', ['manifest.webmanifest', 'application/manifest+json']],
    ['/icon.svg', ['icon.svg', 'image/svg+xml']],
    ['/sw.js', ['sw.js', 'text/javascript; charset=utf-8']]
  ]);
  const server = http.createServer(async (request, response) => {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('X-Frame-Options', 'DENY');
    response.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    try {
      const url = new URL(request.url, 'http://localhost');
      const host = request.headers.host ?? '';
      const localHost = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host);
      let remoteHost = '';
      try { remoteHost = new URL(publicURL).host; } catch {}
      if (!localHost && host !== remoteHost) return json(response, 403, { error: 'Bu bağlantı adresine izin verilmiyor.' });
      if (request.headers.origin) {
        let originHost;
        try { originHost = new URL(request.headers.origin).host; } catch {}
        let frontendOrigin;
        try { frontendOrigin = new URL(frontendURL).origin; } catch {}
        const allowedFrontend = frontendOrigin && request.headers.origin === frontendOrigin;
        if (originHost !== host && !allowedFrontend) return json(response, 403, { error: 'İstek kaynağı geçersiz.' });
        if (allowedFrontend) {
          response.setHeader('Access-Control-Allow-Origin', frontendOrigin);
          response.setHeader('Vary', 'Origin');
          response.setHeader('Access-Control-Allow-Methods', 'GET, POST, HEAD, OPTIONS');
          response.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Download-Permit');
          response.setHeader('Access-Control-Max-Age', '600');
        }
      }
      if (request.method === 'OPTIONS') { response.writeHead(204); return response.end(); }
      if (url.pathname === '/health') return json(response, 200, { ok: true, service: 'ebook-remote' });
      if (url.pathname === '/api/session' && request.method === 'POST') {
        const ip = request.socket.remoteAddress;
        const failure = authFailures.get(ip);
        if (failure && failure.count >= 15 && Date.now() - failure.start < 300_000)
          return json(response, 429, { error: 'Çok fazla giriş denemesi. Beş dakika sonra tekrar dene.' });
        const input = await body(request);
        if (!equal(input.token, token) && !equal(input.token, readerToken)) {
          const current = failure && Date.now() - failure.start < 300_000 ? failure : { count: 0, start: Date.now() };
          current.count++; authFailures.set(ip, current);
          return json(response, 401, { error: 'Eşleştirme anahtarı yanlış.' });
        }
        authFailures.delete(ip);
        const secure = !localHost;
        response.setHeader('Set-Cookie', `ebook_session=${input.token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000${secure ? '; Secure' : ''}`);
        return json(response, 200, { ok: true });
      }
      const access = accessLevel(request);
      if (url.pathname.startsWith('/api/')) {
        const fileTicketValid = ['GET', 'HEAD'].includes(request.method) && url.pathname.startsWith('/api/files/') &&
          validTicket(url.pathname.slice('/api/files/'.length), url.searchParams.get('ticket'));
        if (!access && !fileTicketValid) return json(response, 401, { error: 'Bilgisayarınla eşleştirme gerekiyor.' });
        if (access === 'catalog' && !['/api/status','/api/search','/api/search/swarm','/api/book','/api/jobs','/api/file-ticket','/api/download-authorization'].includes(url.pathname) && !url.pathname.startsWith('/api/files/')) return json(response, 403, { error: 'Bu bağlantı yalnız kitap arama ve indirme içindir.' });
        if (url.pathname === '/api/download-authorization' && request.method === 'POST') {
          const input = await body(request, 110000);
          if (!validBookId(input.bookId) && !validSwarmId(input.bookId)) return json(response, 400, { error: 'Kitap kimliği geçersiz.' });
          if (access === 'full') return json(response, 200, { permit: permits.issue(input.bookId, Date.now() + 300000) });
          if (!Array.isArray(input.proofs) || input.proofs.length < 1 || input.proofs.length > 4) return json(response, 403, { error: 'Geçerli mağaza satın alma kanıtı gerekli.' });
          if (verifying >= 4) return json(response, 429, { error: 'Üyelik doğrulaması yoğun. Tekrar dene.' });
          verifying++;
          try {
            let failure = new EntitlementError();
            for (const proof of input.proofs) {
              try {
                const result = await verifyEntitlement(proof);
                if (!Number.isFinite(result?.expires) || result.expires <= Date.now()) throw new EntitlementError();
                return json(response, 200, { permit: permits.issue(input.bookId, result.expires) });
              } catch (error) { if (error instanceof EntitlementError) failure = error; }
            }
            return json(response, failure.status, { error: failure.message });
          } finally { verifying--; }
        }
        if (url.pathname.startsWith('/api/family/')) return await family(request, response, url.pathname);
        if (url.pathname === '/api/status' && request.method === 'GET') return json(response, 200, { connected: true, destination: 'Masaüstü / ebook' });
        if (url.pathname === '/api/search' && request.method === 'POST') {
          let args;
          try { args = searchArgs(await body(request)); } catch (error) { return json(response, 400, { error: error.message }); }
          return json(response, 200, await client.call('search_books', args));
        }
        if (url.pathname === '/api/search/swarm' && request.method === 'POST') {
          let args;
          try { args = searchArgs(await body(request)); } catch (error) { return json(response, 400, { error: error.message }); }
          if (!swarm) return json(response, 503, { error: 'Swarmholler henüz kurulmadı.' });
          return json(response, 200, await swarm.search(args));
        }
        if (url.pathname === '/api/book' && request.method === 'POST') {
          const input = await body(request);
          if (validSwarmId(input.id)) {
            if (!swarm) return json(response, 503, { error: 'Swarmholler henüz kurulmadı.' });
            return json(response, 200, await swarm.getBook(input.id));
          }
          if (!validBookId(input.id)) return json(response, 400, { error: 'Kitap kimliği geçersiz.' });
          return json(response, 200, await client.call('get_book', { id: input.id }));
        }
        if (url.pathname === '/api/jobs' && request.method === 'GET') {
          if (access !== 'catalog') return json(response, 200, jobs.map(publicJob).reverse());
          const ids = (url.searchParams.get('ids') || '').split(',').filter(Boolean);
          if (ids.length > 50 || ids.some(id => !/^[a-f0-9]{32}$/.test(id))) return json(response, 400, { error: 'İndirme listesi geçersiz.' });
          return json(response, 200, jobs.filter(job => ids.includes(job.id)).map(publicJob).reverse());
        }
        if (url.pathname === '/api/file-ticket' && request.method === 'POST') {
          const input = await body(request);
          const job = jobs.find(item => item.id === input.id && item.status === 'complete');
          if (!job) return json(response, 404, { error: 'Dosya hazır değil.' });
          if (access === 'catalog' && !permits.valid(request.headers['x-download-permit'], job.bookId)) return json(response, 403, { error: 'İndirme yetkisi gerekli. İndir düğmesine yeniden dokun.' });
          const expires = String(Date.now() + 300_000);
          return json(response, 200, { ticket: `${expires}.${signTicket(job.id, expires)}` });
        }
        if (url.pathname === '/api/jobs' && request.method === 'POST') {
          const input = await body(request);
          const fromSwarm = validSwarmId(input.id);
          if (!validBookId(input.id) && !fromSwarm) return json(response, 400, { error: 'Kitap kimliği geçersiz.' });
          if (access === 'catalog' && !permits.valid(request.headers['x-download-permit'], input.id)) return json(response, 403, { error: 'İndirme için Premium doğrulaması gerekli.' });
          let selected;
          if (fromSwarm) {
            if (!swarm?.downloadBook) return json(response, 503, { error: 'Kaynak B indirme servisi hazır değil.' });
            selected = await swarm.getBook(input.id);
            if (!selected.download_supported) return json(response, 409, { error: selected.unavailable_reason || 'Bu kitap için dosya eşleştirmesi bulunamadı.' });
          }
          const previous = jobs.find(job => job.bookId === input.id);
          if (previous?.status === 'complete' || previous?.status === 'downloading') {
            if (previous.status === 'complete') {
              try { await stat(previous.path); }
              catch { return json(response, 409, { error: 'Önceden indirilen dosya taşınmış. Bilgisayardaki ebook klasörünü kontrol et.' }); }
            }
            return json(response, 200, publicJob(previous));
          }
          if (jobs.filter(job => job.status === 'downloading').length >= 2) return json(response, 429, { error: 'İki indirme sürüyor. Tamamlanmalarını bekle.' });
          const job = previous || { id: randomBytes(16).toString('hex'), bookId: input.id };
          Object.assign(job, { title: String(selected?.name || input.title || 'Kitap').slice(0, 500), status: 'downloading', created: new Date().toISOString() });
          delete job.error;
          if (!previous) jobs.push(job);
          await save();
          json(response, 202, publicJob(job));
          void (async () => {
            try {
              const result = fromSwarm
                ? await swarm.downloadBook(input.id, canonicalDirectory)
                : await client.call('download_book', { id: input.id, dir: directory });
              if (!result.path) throw new Error('İndirme tamamlandığı doğrulanamadı. Bilgisayardaki klasörü kontrol et.');
              const file = await realpath(result.path);
              if (!inside(canonicalDirectory, file)) throw new Error('Dosya izin verilen klasörün dışında.');
              const info = await stat(file);
              if (!info.isFile() || !info.size) throw new Error('İndirilen dosya doğrulanamadı.');
              job.path = file; job.filename = path.basename(file); job.status = 'complete';
            } catch (error) { job.status = 'failed'; job.error = error.message; }
            await save();
          })().catch(() => { console.error('İndirme durumu diske kaydedilemedi.'); });
          return;
        }
        if (url.pathname.startsWith('/api/files/') && ['GET', 'HEAD'].includes(request.method)) {
          const job = jobs.find(item => item.id === url.pathname.slice('/api/files/'.length) && item.status === 'complete');
          if (!job) return json(response, 404, { error: 'Dosya hazır değil.' });
          if (access === 'catalog' && !fileTicketValid && !permits.valid(request.headers['x-download-permit'], job.bookId)) return json(response, 403, { error: 'Dosya için indirme yetkisi gerekli.' });
          let file, info;
          try { file = await realpath(job.path); info = await stat(file); }
          catch { return json(response, 404, { error: 'Dosya bilgisayarda bulunamadı.' }); }
          if (!inside(canonicalDirectory, file) || !info.isFile()) return json(response, 403, { error: 'Dosyaya erişilemiyor.' });
          const headers = { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store',
            'Content-Disposition': `attachment; filename="book${path.extname(file).replace(/[^.a-zA-Z0-9]/g, '')}"; filename*=UTF-8''${encodeURIComponent(path.basename(file)).replace(/'/g, '%27')}`,
            'Accept-Ranges': 'bytes' };
          let start = 0, end = info.size - 1, status = 200;
          if (request.headers.range) {
            const match = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range);
            if (match && (match[1] || match[2])) {
              start = match[1] ? Number(match[1]) : Math.max(0, info.size - Number(match[2]));
              end = match[1] && match[2] ? Math.min(Number(match[2]), end) : end;
              status = 206;
            } else start = -1;
            if (start < 0 || start > end || start >= info.size) {
              response.writeHead(416, { 'Content-Range': `bytes */${info.size}` }); return response.end();
            }
            headers['Content-Range'] = `bytes ${start}-${end}/${info.size}`;
          }
          headers['Content-Length'] = end - start + 1;
          response.writeHead(status, headers);
          if (request.method === 'HEAD') return response.end();
          const stream = createReadStream(file, { start, end });
          stream.on('error', () => response.destroy());
          response.on('close', () => stream.destroy());
          stream.pipe(response);
          return;
        }
        return json(response, 404, { error: 'İşlem bulunamadı.' });
      }
      const asset = staticFiles.get(url.pathname);
      if (!asset || !['GET', 'HEAD'].includes(request.method)) return json(response, 404, { error: 'Sayfa bulunamadı.' });
      const content = await readFile(path.join(root, 'public', asset[0]));
      response.writeHead(200, { 'Content-Type': asset[1], 'Cache-Control': 'no-cache' });
      response.end(request.method === 'HEAD' ? undefined : content);
    } catch (error) {
      if (!response.headersSent) json(response, 502, { error: String(error.message || 'İşlem başarısız.').replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, '[hesap]') });
      else response.destroy();
    }
  });
  return { server, setPublicURL(value) { publicURL = value; }, setFrontendURL(value) { frontendURL = value; }, jobs };
}

async function main() {
  const directory = process.env.ZLIB_DOWNLOAD_DIR || path.join(os.homedir(), 'Desktop', 'ebook');
  const stateDir = process.env.EBOOK_STATE_DIR || path.join(process.env.LOCALAPPDATA || os.homedir(), 'EbookRemote');
  await mkdir(stateDir, { recursive: true });
  const tokenFile = path.join(stateDir, 'pairing-key.txt');
  let token;
  try { token = (await readFile(tokenFile, 'utf8')).trim(); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    token = randomBytes(32).toString('base64url');
    await writeFile(tokenFile, token, { mode: 0o600, flag: 'wx' });
  }
  if (token.length < 32) throw new Error('Eşleştirme anahtarı geçersiz.');
  const client = new ZlibClient(process.env.ZLIB_EXECUTABLE || 'zlib', directory);
  await client.ready;
  const swarm = new SwarmClient(stateDir);
  const premium = await configuredVerifier(stateDir);
  const app = await createApp({ client, swarm, directory, stateDir, token, publicURL: process.env.EBOOK_PUBLIC_URL, verifyEntitlement: premium.verify });
  // Launcher writes only the current tunnel origin here; credentials stay in another file.
  const publicFile = path.join(stateDir, 'public-url.txt');
  const refreshURL = setInterval(async () => {
    try { app.setPublicURL((await readFile(publicFile, 'utf8')).trim()); } catch {}
    try { app.setFrontendURL((await readFile(path.join(stateDir, 'frontend-url.txt'), 'utf8')).trim()); } catch {}
  }, 1000);
  const port = Number(process.env.EBOOK_PORT || 8787);
  app.server.listen(port, '127.0.0.1', () => console.log(`Ebook hazır: http://127.0.0.1:${port}`));
  function stop() { clearInterval(refreshURL); app.server.close(); client.close(); process.exit(); }
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(error => { console.error(error.message); process.exit(1); });
}
