import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createApp } from '../server.mjs';
import { catalogToken } from '../catalog-access.mjs';
import { publishCatalogDiscovery } from '../godmode-discovery.mjs';

test('ordinary search credential cannot access family or enumerate private downloads', async t => {
 const temp=await mkdtemp(path.join(os.tmpdir(),'catalog-access-'));
 const directory=path.join(temp,'books');await mkdir(directory);
 let sourceADownloads=0, sourceBDownloads=0;
 const app=await createApp({directory,stateDir:path.join(temp,'state'),token:'owner-secret',
  verifyEntitlement:async proof=>{assert.equal(proof.purchaseToken,'verified-test-purchase');return {expires:Date.now()+60000};},
  client:{async call(op){if(op==='download_book')sourceADownloads++;return {books:[]};}},
  swarm:{async search(){return {books:[{id:'swarm:1'}]};},async getBook(id){return {id,name:'Sample',download_supported:id!=='swarm:2'};},async downloadBook(id,dir){sourceBDownloads++;const file=path.join(dir,'Sample.epub');await writeFile(file,'PK fixture');return {path:file};}}
 });
 await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve));
 t.after(async()=>{await new Promise(resolve=>app.server.close(resolve));await rm(temp,{recursive:true,force:true});});
 const base=`http://127.0.0.1:${app.server.address().port}`;
 let headers={Authorization:'Bearer '+catalogToken('owner-secret'),'Content-Type':'application/json'};
 assert.equal((await fetch(base+'/api/family/books',{headers})).status,403);
 assert.equal((await fetch(base+'/api/search/swarm',{method:'POST',headers,body:'{"query":"Sample"}'})).status,200);
 assert.deepEqual(await (await fetch(base+'/api/jobs',{headers})).json(),[]);
 for(const id of ['1:abc','swarm:1'])assert.equal((await fetch(base+'/api/jobs',{method:'POST',headers,body:JSON.stringify({id})})).status,403);
 assert.equal(app.jobs.length,0);assert.equal(sourceADownloads+sourceBDownloads,0);
 const authorization=await fetch(base+'/api/download-authorization',{method:'POST',headers,body:JSON.stringify({bookId:'swarm:1',proofs:[{purchaseToken:'verified-test-purchase'}]})});
 assert.equal(authorization.status,200);
 const {permit}=await authorization.json();
 headers={...headers,'X-Download-Permit':permit};
 assert.equal((await fetch(base+'/api/jobs',{method:'POST',headers,body:'{"id":"1:abc"}'})).status,403);
 const other=await(await fetch(base+'/api/download-authorization',{method:'POST',headers,body:JSON.stringify({bookId:'swarm:2',proofs:[{purchaseToken:'verified-test-purchase'}]})})).json();
 assert.equal((await fetch(base+'/api/jobs',{method:'POST',headers:{...headers,'X-Download-Permit':other.permit},body:'{"id":"swarm:2"}'})).status,409);
 const job=await (await fetch(base+'/api/jobs',{method:'POST',headers,body:'{"id":"swarm:1"}'})).json();
 for(let i=0;i<40&&app.jobs[0].status==='downloading';i++)await new Promise(r=>setTimeout(r,10));
 assert.equal(app.jobs[0].status,'complete');assert.equal(sourceADownloads,0);assert.equal(sourceBDownloads,1);
 assert.deepEqual(await (await fetch(base+'/api/jobs',{headers})).json(),[]);
 assert.equal((await (await fetch(base+'/api/jobs?ids='+job.id,{headers})).json()).length,1);
 const plain={Authorization:headers.Authorization,'Content-Type':'application/json'};
 assert.equal((await fetch(base+'/api/files/'+job.id,{headers:plain})).status,403);
 assert.equal((await fetch(base+'/api/file-ticket',{method:'POST',headers:plain,body:JSON.stringify({id:job.id})})).status,403);
 const ticket=await (await fetch(base+'/api/file-ticket',{method:'POST',headers,body:JSON.stringify({id:job.id})})).json();
 assert.equal(await (await fetch(base+'/api/files/'+job.id+'?ticket='+encodeURIComponent(ticket.ticket))).text(),'PK fixture');
 const duplicate=await (await fetch(base+'/api/jobs',{method:'POST',headers,body:'{"id":"swarm:1"}'})).json();
 assert.equal(duplicate.id,job.id);assert.equal(sourceBDownloads,1);
});

test('public discovery never includes owner token or family key',async t=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'catalog-discovery-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const token='s'.repeat(43);
 await writeFile(path.join(dir,'pairing-key.txt'),token);await writeFile(path.join(dir,'public-url.txt'),'https://reader-test.trycloudflare.com');
 let saved,writes=0;
 const run=async(args,body)=>{if(args[1]==='GET')return saved?JSON.stringify(saved):null;const b=JSON.parse(body);const config=JSON.parse(Buffer.from(b.content,'base64'));assert.notEqual(config.token,token);assert.equal(config.token,catalogToken(token));saved={sha:'one',content:b.content};writes++;return '{}';};
 assert.equal(await publishCatalogDiscovery(dir,run),true);assert.equal(await publishCatalogDiscovery(dir,run),false);assert.equal(writes,1);
});
