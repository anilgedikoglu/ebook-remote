import { createHash } from 'node:crypto';

// Existing GitHub owner login, checked server-side. A family role alone is insufficient.
export function ownerAccess(fetcher = fetch) {
  const verified = new Map();
  return async request => {
    const authorization = request.headers['x-owner-authorization'];
    if (typeof authorization !== 'string' || !/^Bearer [A-Za-z0-9_]{20,255}$/.test(authorization)) return false;
    const fingerprint = createHash('sha256').update(authorization).digest('hex');
    if ((verified.get(fingerprint) || 0) > Date.now()) return true;
    const headers = { Authorization: authorization, Accept: 'application/vnd.github+json', 'User-Agent': 'LeaderReaderOwnerInbox', 'X-GitHub-Api-Version': '2022-11-28' };
    try {
      const user = await fetcher('https://api.github.com/user', { headers, signal: AbortSignal.timeout(8000), redirect: 'error' });
      if (!user.ok || (await user.json()).login?.toLowerCase() !== 'anilgedikoglu') return false;
      const repo = await fetcher('https://api.github.com/repos/anilgedikoglu/leader-reader-library', { headers, signal: AbortSignal.timeout(8000), redirect: 'error' });
      if (!repo.ok || (await repo.json()).permissions?.push !== true) return false;
      if (verified.size >= 16) verified.delete(verified.keys().next().value);
      verified.set(fingerprint, Date.now() + 60000);
      return true;
    } catch { return false; }
  };
}
