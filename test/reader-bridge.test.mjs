import { test } from 'node:test';
import assert from 'node:assert/strict';

test('uygulama aktarımı ancak yerel kütüphane onayı geldiğinde tamamlanır', async () => {
  globalThis.window = {};
  const { hasReaderBridge, sendToReader } = await import('../public/reader-bridge.js');
  assert.equal(hasReaderBridge(), false);
  await assert.rejects(sendToReader({}), /bulunamadı/);
  let message;
  window.LeaderReader = { postMessage(value) { message = JSON.parse(value); } };
  let finished = false;
  const promise = sendToReader({ jobId: 'job', filename: 'book.epub' }).then(() => { finished = true; });
  assert.equal(finished, false);
  assert.equal(message.type, 'import-book');
  assert.equal(message.filename, 'book.epub');
  window.ebookReaderImportResult({ requestId: 'unknown', ok: true });
  assert.equal(finished, false);
  window.ebookReaderImportResult({ requestId: message.requestId, ok: true });
  await promise;
  assert.equal(finished, true);
  const failed = sendToReader({});
  window.ebookReaderImportResult({ requestId: message.requestId, ok: false, error: 'Dosya bozuk' });
  await assert.rejects(failed, /Dosya bozuk/);
  await assert.rejects(sendToReader({}, { timeout: 5 }), /doğrulanamadı/);
  delete globalThis.window;
});

test('Premium download authorization requires a matching native approval', async () => {
  globalThis.window = {LeaderReader:{postMessage(value){message=JSON.parse(value);}}};
  let message;
  const {authorizeDownload}=await import('../public/reader-bridge.js?authorization-test');
  let approved=false;
  const pending=authorizeDownload('swarm:1').then(permit=>{assert.equal(permit,'server-signed-permit-for-book');approved=true;});
  assert.equal(message.type,'authorize-download');
  assert.equal(message.bookId,'swarm:1');
  window.ebookReaderDownloadAuthorizationResult({requestId:'other',ok:true});
  assert.equal(approved,false);
  window.ebookReaderDownloadAuthorizationResult({requestId:message.requestId,ok:true,permit:'server-signed-permit-for-book'});
  await pending;assert.equal(approved,true);
  const denied=authorizeDownload('swarm:1');
  window.ebookReaderDownloadAuthorizationResult({requestId:message.requestId,ok:false,error:'Premium gerekli'});
  await assert.rejects(denied,/Premium/);
  const old=authorizeDownload('swarm:1');
  window.ebookReaderDownloadAuthorizationResult({requestId:message.requestId,ok:true});
  await assert.rejects(old,/güncelle/);
  await assert.rejects(authorizeDownload('swarm:1',{timeout:5}),/tamamlanmadı/);
  delete globalThis.window;
});
