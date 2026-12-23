import os from 'node:os';
import path from 'node:path';
import { publishDiscovery, publishCatalogDiscovery } from './godmode-discovery.mjs';

try {
  const state = process.env.EBOOK_STATE_DIR || path.join(process.env.LOCALAPPDATA || os.homedir(), 'EbookRemote');
  const familyChanged = await publishDiscovery(state);
  const catalogChanged = await publishCatalogDiscovery(state);
  const changed = familyChanged || catalogChanged;
  console.log(changed ? 'GodMode otomatik bağlantısı güncellendi.' : 'GodMode otomatik bağlantısı güncel.');
} catch {
  console.error('GodMode otomatik bağlantısı yayımlanamadı. Yerel yapılandırmayı ve GitHub oturumunu kontrol et.');
  process.exitCode = 1;
}
