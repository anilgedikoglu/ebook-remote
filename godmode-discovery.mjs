import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { catalogToken } from './catalog-access.mjs';

export function validConnection(value) {
  if (!value || typeof value !== 'object' ||
      !/^https:\/\/[a-z0-9-]+\.trycloudflare\.com\/?$/.test(value.server) ||
      !/^[A-Za-z0-9_-]{32,128}$/.test(value.token)) throw new Error('Bağlantı geçersiz.');
  return { server: new URL(value.server).origin, token: value.token };
}

// Mevcut aile dosyalarıyla aynı AES-GCM paket biçimi: nonce, içerik, etiket.
export function encodeConnection(value, key) {
  if (key.length !== 32) throw new Error('Aile anahtarı yapılandırılmadı.');
  const config = validConnection(value), nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  return Buffer.concat([nonce, cipher.update(JSON.stringify(config)), cipher.final(), cipher.getAuthTag()]);
}

export function decodeConnection(bytes, key) {
  if (bytes.length < 28 || bytes.length > 8192) throw new Error('Kayıt geçersiz.');
  const cipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
  cipher.setAuthTag(bytes.subarray(-16));
  return validConnection(JSON.parse(Buffer.concat([cipher.update(bytes.subarray(12, -16)), cipher.final()]).toString('utf8')));
}

function github(args, input) {
  return new Promise((resolve, reject) => {
    const child = spawn('gh', ['api', ...args], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let output = '', errorSize = 0;
    child.stdout.on('data', data => { output += data; });
    child.stderr.on('data', data => { errorSize += data.length; });
    child.on('error', () => reject(new Error('GitHub bağlantı aracı çalışmadı.')));
    child.on('close', code => {
      if (code === 0) return resolve(output);
      // gh hata çıktısı/istek gövdesi kullanıcıya dökülmez.
      if (args[0] === '--method' && args[1] === 'GET') {
        try { if (Number(JSON.parse(output).status) === 404) return resolve(null); } catch {}
      }
      reject(new Error(`GodMode bağlantı kaydı güncellenemedi (${code}, ${errorSize > 0 ? 'GitHub hatası' : 'bağlantı hatası'}).`));
    });
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}

export async function publishDiscovery(stateDir, run = github) {
  const key = await readFile(path.join(stateDir, 'godmode-key.bin'));
  const config = validConnection({
    server: (await readFile(path.join(stateDir, 'public-url.txt'), 'utf8')).trim(),
    token: (await readFile(path.join(stateDir, 'pairing-key.txt'), 'utf8')).trim(),
  });
  const endpoint = 'repos/anilgedikoglu/ebook-remote/contents/godmode/connection.bin';
  const raw = await run(['--method', 'GET', endpoint + '?ref=main']);
  const previous = raw ? JSON.parse(raw) : null;
  if (previous?.content) {
    try {
      if (JSON.stringify(decodeConnection(Buffer.from(previous.content, 'base64'), key)) === JSON.stringify(config)) return false;
    } catch { /* Tünel veya anahtar değiştiyse yeni kayıt yayımlanır. */ }
  }
  const body = { message: 'Refresh encrypted GodMode connection', branch: 'main',
    content: encodeConnection(config, key).toString('base64'), ...(previous?.sha ? { sha: previous.sha } : {}) };
  await run(['--method', 'PUT', endpoint, '--input', '-'], JSON.stringify(body));
  return true;
}

// Public catalog credential is deliberately separate from the family credential.
export async function publishCatalogDiscovery(stateDir, run = github) {
  const config = validConnection({
    server: (await readFile(path.join(stateDir, 'public-url.txt'), 'utf8')).trim(),
    token: (await readFile(path.join(stateDir, 'pairing-key.txt'), 'utf8')).trim(),
  });
  const value = {server: config.server, token: catalogToken(config.token)};
  const endpoint = 'repos/anilgedikoglu/ebook-remote/contents/reader/connection.json';
  const raw = await run(['--method','GET',endpoint+'?ref=main']);
  const previous = raw ? JSON.parse(raw) : null;
  const content = JSON.stringify(value);
  if (previous?.content && Buffer.from(previous.content,'base64').toString('utf8') === content) return false;
  await run(['--method','PUT',endpoint,'--input','-'],JSON.stringify({message:'Refresh public catalog connection',branch:'main',content:Buffer.from(content).toString('base64'),...(previous?.sha?{sha:previous.sha}:{})}));
  return true;
}
