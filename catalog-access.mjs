import { createHmac } from 'node:crypto';

// Public application credential: never grants family or desktop-admin access.
export const catalogToken = secret => createHmac('sha256', secret).update('leader-reader-catalog-v1').digest('base64url');
