import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { entitlementVerifier, configuredVerifier } from '../premium-verifier.mjs';
import { downloadPermits } from '../download-permit.mjs';

const now=()=>2000000000000;
const active={bundleId:'com.futurastic.leaderreader',environment:'Production',transactionId:'123',originalTransactionId:'123',productId:'leader_reader_monthly',type:'Auto-Renewable Subscription',expiresDate:now()+600000};
test('Apple requires the latest server-verified matching product, active expiry and no revocation',async()=>{
 let current={...active};let reads=0;
 const verify=entitlementVerifier({now,apple:{decode:async()=>active,current:async()=>{reads++;return current;}}});
 assert.equal((await verify({platform:'apple',signedTransaction:'signed-proof'})).expires,now()+300000);assert.equal(reads,1);
 for(const change of [{revocationDate:now()-1},{expiresDate:now()-1},{bundleId:'another.app'},{environment:'Sandbox'},{productId:'not-premium'},{type:'Consumable'}]){
  current={...active,...change};await assert.rejects(verify({platform:'apple',signedTransaction:'signed-proof'}));
 }
});
test('Google accepts canceled-but-unexpired subscriptions and denies pending, refunded, expired and test purchases',async()=>{
 let current={subscriptionState:'SUBSCRIPTION_STATE_ACTIVE',lineItems:[{productId:'leader_reader_monthly',expiryTime:new Date(now()+600000).toISOString()}]};
 const verify=entitlementVerifier({now,google:async()=>current});
 const proof={platform:'google',productId:'leader_reader_monthly',purchaseToken:'store-purchase-token'};
 assert.equal((await verify(proof)).expires,now()+300000);
 current.subscriptionState='SUBSCRIPTION_STATE_CANCELED';await verify(proof);
 for(const state of ['SUBSCRIPTION_STATE_PENDING','SUBSCRIPTION_STATE_EXPIRED','SUBSCRIPTION_STATE_ON_HOLD']){current.subscriptionState=state;await assert.rejects(verify(proof));}
 current.subscriptionState='SUBSCRIPTION_STATE_ACTIVE';current.testPurchase={};await assert.rejects(verify(proof));
 delete current.testPurchase;current.lineItems[0].expiryTime=new Date(now()-1).toISOString();await assert.rejects(verify(proof));
 current.lineItems=[{productId:'other',expiryTime:new Date(now()+600000).toISOString()}];await assert.rejects(verify(proof));
});
test('only a verified non-consumable grants legacy in-app purchase access',async()=>{
 let current={purchaseState:0,consumptionState:0,productId:'leader_reader_full'};
 const verify=entitlementVerifier({now,google:async()=>current});
 const proof={platform:'google',productId:'leader_reader_full',purchaseToken:'store-token'};
 await verify(proof);current.purchaseState=1;await assert.rejects(verify(proof));
});
test('old paid iOS app entitlement requires Apple-verified original build before subscription change',async()=>{
 let current={bundleId:active.bundleId,appAppleId:6841044739,receiptType:'Production',originalApplicationVersion:'42'};
 const verify=entitlementVerifier({now,apple:{decodeApp:async()=>current,currentApp:async()=>current}});
 const proof={platform:'apple-app',signedTransaction:'signed-app-proof'};
 await verify(proof);
 for(const version of ['43','61','1.0','']){current.originalApplicationVersion=version;await assert.rejects(verify(proof));}
});
test('missing credentials fail closed without changing family or search access',async t=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'premium-config-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const config=await configuredVerifier(dir);assert.deepEqual(config.ready,{apple:false,google:false});
 await assert.rejects(config.verify({platform:'apple',signedTransaction:'not-a-proof'}),e=>e.status===503);
 await assert.rejects(config.verify({platform:'google',productId:'leader_reader_monthly',purchaseToken:'not-a-token'}),e=>e.status===503);
 await assert.rejects(config.verify({premium:true}));
});
test('download permit expires, is book-specific and cannot be replaced with catalog or family credentials',()=>{
 let clock=now();const permits=downloadPermits('server-private-token',()=>clock);
 const permit=permits.issue('swarm:1',clock+10000);
 assert.equal(permits.valid(permit,'swarm:1'),true);
 assert.equal(permits.valid(permit,'swarm:2'),false);
 assert.equal(permits.valid('public-catalog-token','swarm:1'),false);
 assert.equal(permits.valid(permit+'.extra','swarm:1'),false);
 clock+=10001;assert.equal(permits.valid(permit,'swarm:1'),false);
});
