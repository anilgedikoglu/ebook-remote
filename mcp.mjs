import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

export class ZlibClient {
  constructor(executable, directory) {
    this.sequence = 0;
    this.pending = new Map();
    this.process = spawn(executable, ['mcp', '--allowed-dir', directory,
      '--disable-kindle', '--disable-weread', '--disable-history-delete',
      '--disable-metadata-edit', '--log-level', 'error'], {
      windowsHide: true, stdio: ['pipe', 'pipe', 'ignore']
    });
    createInterface({ input: this.process.stdout }).on('line', line => {
      let message;
      try { message = JSON.parse(line); } catch { return; }
      const task = this.pending.get(message.id);
      if (!task) return;
      this.pending.delete(message.id);
      clearTimeout(task.timer);
      if (message.error) task.reject(new Error(message.error.message));
      else task.resolve(message.result);
    });
    const fail = () => {
      for (const task of this.pending.values()) {
        clearTimeout(task.timer);
        task.reject(new Error('Zlib bağlantısı kapandı. Bilgisayardaki servisi yeniden başlat.'));
      }
      this.pending.clear();
    };
    this.process.on('error', fail);
    this.process.on('exit', fail);
    this.process.stdin.on('error', () => {});
    this.ready = this.request('initialize', {
      protocolVersion: '2024-11-05', capabilities: {},
      clientInfo: { name: 'ebook-remote', version: '1.0.0' }
    }).then(() => this.send({ jsonrpc: '2.0', method: 'notifications/initialized' }));
  }
  send(message) { this.process.stdin.write(JSON.stringify(message) + '\n'); }
  request(method, params, timeout = 60_000) {
    return new Promise((resolve, reject) => {
      const id = ++this.sequence;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('İşlem zaman aşımına uğradı. İndirme başlattıysan yeniden denemeden önce durumunu kontrol et.'));
      }, timeout);
      this.pending.set(id, { resolve, reject, timer });
      this.send({ jsonrpc: '2.0', id, method, params });
    });
  }
  async call(name, args) {
    await this.ready;
    const result = await this.request('tools/call', { name, arguments: args }, 600_000);
    const texts = result.content?.filter(item => item.type === 'text').map(item => item.text) ?? [];
    if (result.isError) throw new Error(texts.join('\n') || 'Zlib işlemi başarısız.');
    if (result.structuredContent) return result.structuredContent;
    try { return JSON.parse(texts.join('\n')); }
    catch { throw new Error('Zlib beklenen veri biçimini döndürmedi.'); }
  }
  close() { this.process.kill(); }
}
