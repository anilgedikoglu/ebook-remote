import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const execute = promisify(execFile);
const bridge = fileURLToPath(new URL('./swarm_bridge.py', import.meta.url));
export class SwarmClient {
  constructor(stateDir) { this.stateDir = stateDir; }
  async configuration() {
    let directory, python;
    try {
      directory = (await readFile(path.join(this.stateDir, 'swarm-path.txt'), 'utf8')).trim();
      python = (await readFile(path.join(this.stateDir, 'swarm-python.txt'), 'utf8')).trim();
    } catch { throw new Error('Swarmholler henüz kurulmadı. Bilgisayarda setup-swarm.ps1 çalıştırılmalı.'); }
    try { await stat(path.join(directory, 'swarmholler.db')); }
    catch { throw new Error('Swarmholler kataloğu hazırlanıyor. Hazır olduğunda bu bölümde sonuçlar görünecek.'); }
    return { directory, python };
  }
  async call(operation, args) {
    const { directory, python } = await this.configuration();
    let aria2Directory = '';
    if (operation === 'download') {
      try { aria2Directory = path.dirname((await readFile(path.join(this.stateDir, 'swarm-aria2.txt'), 'utf8')).trim()); }
      catch { throw new Error('Kaynak B indirme motoru kurulmamış.'); }
    }
    const input = Buffer.from(JSON.stringify(args)).toString('base64url');
    let stdout;
    try {
      ({ stdout } = await execute(python, [bridge, directory, operation, input], {
        timeout: operation === 'download' ? 930_000 : 25_000, maxBuffer: 2 * 1024 * 1024, windowsHide: true,
        encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8', ...(aria2Directory ? { PATH: aria2Directory + path.delimiter + (process.env.PATH || process.env.Path || '') } : {}) }
      }));
    } catch (error) {
      if (error.killed) throw new Error(operation === 'download' ? 'Kaynak B indirmesi zaman aşımına uğradı. Daha sonra tekrar dene.' : 'Kaynak B araması zaman aşımına uğradı. Daha belirgin bir başlık dene.');
      throw new Error('Swarmholler kataloğu okunamadı. Bilgisayardaki kurulumu kontrol et.');
    }
    const result = JSON.parse(stdout);
    if (result.error) throw new Error(result.error);
    return result;
  }
  search(args) { return this.call('search', args); }
  getBook(id) { return this.call('book', { id }); }
  downloadBook(id, directory) { return this.call('download', { id, directory }); }
}
