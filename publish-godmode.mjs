import os from 'node:os';
import path from 'node:path';
import { publishDiscovery } from './godmode-discovery.mjs';

try {
  const state = process.env.EBOOK_STATE_DIR || path.join(process.env.LOCALAPPDATA || os.homedir(), 'EbookRemote');
  const changed = await publishDiscovery(state);
  console.log(changed ? 'GodMode otomatik bağlantısı güncellendi.' : 'GodMode otomatik bağlantısı güncel.');
} catch {
  console.error('GodMode otomatik bağlantısı yayımlanamadı. Yerel yapılandırmayı ve GitHub oturumunu kontrol et.');
  process.exitCode = 1;
}
