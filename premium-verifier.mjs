import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { AppStoreServerAPIClient, SignedDataVerifier, Environment } from '@apple/app-store-server-library';
import { GoogleAuth } from 'google-auth-library';

const bundleId = 'com.futurastic.leaderreader';
const packageName = 'com.futurastic.palma_okuyucu';
const products = new Set(['leader_reader_weekly', 'leader_reader_monthly', 'leader_reader_yearly']);
const legacy = 'leader_reader_full';
export class EntitlementError extends Error {
  constructor(message = 'İndirme için geçerli Premium üyelik gerekli.', status = 403) { super(message); this.status = status; }
}
const unavailable = () => new EntitlementError('Üyelik doğrulama servisi hazır değil. Daha sonra tekrar dene.', 503);

// Provider responses are fetched server-to-server. No client boolean grants access.
export function entitlementVerifier({ apple, google, allowSandbox = false, now = Date.now }) {
  return async proof => {
    if (!proof || typeof proof !== 'object') throw new EntitlementError();
    if (proof.platform === 'apple-app') {
      if (!apple) throw unavailable();
      if (typeof proof.signedTransaction !== 'string' || proof.signedTransaction.length > 24000) throw new EntitlementError();
      const original = await apple.decodeApp(proof.signedTransaction);
      const latest = await apple.currentApp(original);
      // Build 43 introduced subscriptions; old paid-app customers keep access.
      if (latest.bundleId !== bundleId || latest.appAppleId !== 6841044739 || latest.receiptType !== 'Production' ||
          !/^[1-9]\d*$/.test(latest.originalApplicationVersion || '') || Number(latest.originalApplicationVersion) >= 43) throw new EntitlementError();
      return { expires: now() + 300000 };
    }
    if (proof.platform === 'apple') {
      if (!apple) throw unavailable();
      if (typeof proof.signedTransaction !== 'string' || proof.signedTransaction.length > 24000) throw new EntitlementError();
      const initial = await apple.decode(proof.signedTransaction);
      if (initial.environment !== 'Production' && !(allowSandbox && initial.environment === 'Sandbox')) throw new EntitlementError();
      const latest = await apple.current(initial);
      if (!latest || latest.bundleId !== bundleId || latest.environment !== initial.environment || latest.revocationDate != null) throw new EntitlementError();
      if (latest.productId === legacy && latest.type === 'Non-Consumable') return { expires: now() + 300000 };
      if (!products.has(latest.productId) || latest.type !== 'Auto-Renewable Subscription' || !Number.isFinite(latest.expiresDate) || latest.expiresDate <= now()) throw new EntitlementError();
      return { expires: Math.min(latest.expiresDate, now() + 300000) };
    }
    if (proof.platform === 'google') {
      if (!google) throw unavailable();
      if (typeof proof.purchaseToken !== 'string' || proof.purchaseToken.length < 8 || proof.purchaseToken.length > 4096) throw new EntitlementError();
      if (proof.productId !== legacy && !products.has(proof.productId)) throw new EntitlementError();
      const purchase = await google(proof.productId, proof.purchaseToken);
      if (proof.productId === legacy) {
        if (purchase.purchaseState !== 0 || purchase.productId !== legacy || purchase.consumptionState !== 0 || (!allowSandbox && purchase.purchaseType === 0)) throw new EntitlementError();
        return { expires: now() + 300000 };
      }
      if (!allowSandbox && purchase.testPurchase != null) throw new EntitlementError();
      if (!['SUBSCRIPTION_STATE_ACTIVE', 'SUBSCRIPTION_STATE_CANCELED'].includes(purchase.subscriptionState)) throw new EntitlementError();
      const expiry = Math.max(0, ...(purchase.lineItems || []).filter(item => item.productId === proof.productId).map(item => Date.parse(item.expiryTime) || 0));
      if (expiry <= now()) throw new EntitlementError();
      return { expires: Math.min(expiry, now() + 300000) };
    }
    throw new EntitlementError();
  };
}

export async function configuredVerifier(stateDir) {
  let settings = {};
  try { settings = JSON.parse(await readFile(path.join(stateDir, 'premium-verification.json'), 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw new Error('Üyelik doğrulama yapılandırması okunamadı.'); }
  let apple, google;
  if (settings.apple?.privateKeyPath && settings.apple?.keyId && settings.apple?.issuerId) {
    const roots = await Promise.all(['AppleRootCA-G2.cer', 'AppleRootCA-G3.cer'].map(name => readFile(fileURLToPath(new URL('./certificates/' + name, import.meta.url)))));
    const key = await readFile(settings.apple.privateKeyPath, 'utf8');
    const environments = [Environment.PRODUCTION, ...(settings.allowSandbox === true ? [Environment.SANDBOX] : [])];
    const providers = environments.map(environment => ({ environment,
      verifier: new SignedDataVerifier(roots, true, environment, bundleId, 6841044739),
      api: new AppStoreServerAPIClient(key, settings.apple.keyId, settings.apple.issuerId, bundleId, environment) }));
    apple = {
      async decode(jws) {
        for (const p of providers) { try { return await p.verifier.verifyAndDecodeTransaction(jws); } catch {} }
        throw new EntitlementError();
      },
      async decodeApp(jws) { return providers[0].verifier.verifyAndDecodeAppTransaction(jws); },
      async currentApp(transaction) {
        if (!/^\d{1,40}$/.test(transaction.appTransactionId || '')) throw new EntitlementError();
        const response = await providers[0].api.getAppTransactionInfo(transaction.appTransactionId);
        const decoded = await providers[0].verifier.verifyAndDecodeAppTransaction(response.signedAppTransactionInfo);
        if (decoded.appTransactionId !== transaction.appTransactionId) throw new EntitlementError();
        return decoded;
      },
      async current(transaction) {
        const p = providers.find(item => item.environment === transaction.environment);
        if (!p || !/^\d{1,30}$/.test(transaction.transactionId || '')) throw new EntitlementError();
        // Ask Apple for current transaction state, rejecting refunds/revocations.
        const result = await p.api.getTransactionInfo(transaction.transactionId);
        const decoded = await p.verifier.verifyAndDecodeTransaction(result.signedTransactionInfo);
        if (decoded.transactionId !== transaction.transactionId || decoded.originalTransactionId !== transaction.originalTransactionId) throw new EntitlementError();
        return decoded;
      }
    };
  }
  if (settings.google?.credentialsPath) {
    const auth = new GoogleAuth({ keyFile: settings.google.credentialsPath, scopes: ['https://www.googleapis.com/auth/androidpublisher'] });
    google = async (productId, token) => {
      const root = 'https://androidpublisher.googleapis.com/androidpublisher/v3/applications/' + packageName + '/purchases/';
      const route = productId === legacy ? 'products/' + legacy + '/tokens/' : 'subscriptionsv2/tokens/';
      const client = await auth.getClient();
      const response = await client.request({ url: root + route + encodeURIComponent(token), method: 'GET', timeout: 15000, retry: false });
      return response.data;
    };
  }
  return { verify: entitlementVerifier({ apple, google, allowSandbox: settings.allowSandbox === true }), ready: { apple: !!apple, google: !!google } };
}
