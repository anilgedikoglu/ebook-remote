import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import QRCode from 'qrcode';
const stateDir = process.env.EBOOK_STATE_DIR;
const key = (await readFile(path.join(stateDir, 'pairing-key.txt'), 'utf8')).trim();
const serverURL = new URL(process.argv[2]);
let frontendURL;
try { frontendURL = (await readFile(path.join(stateDir, 'frontend-url.txt'), 'utf8')).trim(); } catch {}
const publicURL = new URL(frontendURL || serverURL);
publicURL.hash = new URLSearchParams({ key, server: serverURL.origin }).toString();
const link = publicURL.toString();
const qr = await QRCode.toDataURL(link, { width: 360, margin: 2, errorCorrectionLevel: 'M' });
const escape = value => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
await writeFile(path.join(stateDir, 'phone.html'), `<!doctype html><html lang="tr"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Ebook · Telefonunu bağla</title><style>body{background:#f4f7f5;color:#173c36;font:18px/1.7 system-ui;max-width:650px;margin:50px auto;padding:24px}h1{font:42px Georgia}img{max-width:100%;border-radius:18px}a{color:#173c36;word-break:break-all}code{display:block;padding:15px;background:#e2ebe4;overflow-wrap:anywhere;border-radius:10px}small{color:#62756d}</style><h1>Kitaplığın cebinde.</h1><p>iPhone kamerasıyla QR kodunu okut.</p><img src="${qr}" alt="Telefon eşleştirme QR kodu"><p>Sonra Safari’de <b>Paylaş → Ana Ekrana Ekle</b>.</p><p><a href="${escape(link)}">Uygulamayı bu bilgisayarda aç</a></p><details><summary>Bağlantı ve eşleştirme anahtarı</summary><p>Telefonda açılacak bağlantı:</p><code>${escape(link)}</code><p>Anahtar:</p><code>${escape(key)}</code></details><p><small>Bu QR ve bağlantı kitaplığına erişim verir; yalnız kendi telefonunda kullan. Bilgisayar ve servis açık kalmalı. Geçici dış bağlantı yeniden başlatıldığında adres değişebilir.</small></p></html>`, { mode: 0o600 });
