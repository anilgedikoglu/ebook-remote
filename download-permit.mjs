import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export function downloadPermits(secret, now = Date.now) {
  const sign = value => createHmac('sha256', secret).update('reader-download-v1:' + value).digest('base64url');
  return {
    issue(bookId, expires) {
      const payload = Buffer.from(JSON.stringify({ bookId, expires: Math.min(expires, now() + 300000), nonce: randomBytes(12).toString('hex') })).toString('base64url');
      return payload + '.' + sign(payload);
    },
    valid(permit, bookId) {
      if (typeof permit !== 'string' || permit.length > 2048) return false;
      const [payload, signature, extra] = permit.split('.');
      if (!payload || !signature || extra !== undefined) return false;
      const expected = Buffer.from(sign(payload)), actual = Buffer.from(signature);
      if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return false;
      try { const data = JSON.parse(Buffer.from(payload, 'base64url')); return data.bookId === bookId && Number.isFinite(data.expires) && data.expires > now() && data.expires <= now() + 300000; }
      catch { return false; }
    }
  };
}
