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
  const pending=authorizeDownload().then(()=>{approved=true;});
  assert.equal(message.type,'authorize-download');
  window.ebookReaderDownloadAuthorizationResult({requestId:'other',ok:true});
  assert.equal(approved,false);
  window.ebookReaderDownloadAuthorizationResult({requestId:message.requestId,ok:true});
  await pending;assert.equal(approved,true);
  const denied=authorizeDownload();
  window.ebookReaderDownloadAuthorizationResult({requestId:message.requestId,ok:false,error:'Premium gerekli'});
  await assert.rejects(denied,/Premium/);
  await assert.rejects(authorizeDownload({timeout:5}),/tamamlanmadı/);
  delete globalThis.window;
});
