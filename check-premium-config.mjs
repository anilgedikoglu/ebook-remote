import os from 'node:os';
import path from 'node:path';
import { configuredVerifier } from './premium-verifier.mjs';

// Diagnostics never print key IDs, paths, purchase evidence or access tokens.
const dir = process.env.EBOOK_STATE_DIR || path.join(process.env.LOCALAPPDATA || os.homedir(), 'EbookRemote');
try {
  const { ready } = await configuredVerifier(dir);
  console.log(JSON.stringify({ appleConfigured: ready.apple, googleConfigured: ready.google }));
  if (!ready.apple || !ready.google) process.exitCode = 2;
} catch {
  console.error('Üyelik doğrulama yapılandırması okunamadı.');
  process.exitCode = 1;
}
