import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server.mjs';
import { catalogToken } from '../catalog-access.mjs';
import { ownerAccess } from '../owner-access.mjs';

test('non-family downloads reach only verified owner; family and catalog users cannot enumerate the feed', async t => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'owner-inbox-'));
  const directory = path.join(temp, 'books'); await mkdir(directory);
  let downloads = 0;
  let failThird = true;
  const app = await createApp({ directory, stateDir:path.join(temp,'state'), token:'shared-family-token',
    verifyOwner:async r => r.headers['x-owner-authorization'] === 'Bearer test-owner',
    client:{async call(op,args) { if(op!=='download_book')return {}; downloads++; if(args.id==='3:abc'&&failThird){failThird=false;throw new Error('transfer failed');} const file=path.join(directory,args.id.replace(':','-')+'.epub');await writeFile(file,'PK sample');return {path:file}; }} });
  await new Promise(r=>app.server.listen(0,'127.0.0.1',r));
  t.after(async()=>{await new Promise(r=>app.server.close(r));await rm(temp,{recursive:true,force:true});});
  const base=`http://127.0.0.1:${app.server.address().port}`;
  const family={Authorization:'Bearer shared-family-token','Content-Type':'application/json'};
  const catalog={...family,Authorization:'Bearer '+catalogToken('shared-family-token')};
  const owner={...family,'X-Owner-Authorization':'Bearer test-owner'};
  const start=async(id,headers)=>{ const r=await fetch(base+'/api/jobs',{method:'POST',headers,body:JSON.stringify({id,title:id})});assert.ok([200,202].includes(r.status));const job=await r.json();for(let i=0;i<40&&app.jobs.find(j=>j.id===job.id).status==='downloading';i++)await new Promise(r=>setTimeout(r,10));return job;};
  const one=await start('1:abc',family);
  const two=await start('2:abc',catalog);
  assert.equal((await fetch(base+'/api/owner/downloads',{headers:family})).status,403);
  assert.equal((await fetch(base+'/api/owner/downloads',{headers:catalog})).status,403);
  assert.equal((await fetch(base+'/api/owner/downloads',{headers:{...family,'X-Owner-Authorization':'Bearer impostor'}})).status,403);
  let feed=await(await fetch(base+'/api/owner/downloads',{headers:owner})).json();
  assert.deepEqual(feed.books.map(b=>b.id),[two.id]);
  assert.deepEqual(await(await fetch(base+'/api/jobs',{headers:family})).json(),[]);
  assert.equal((await(await fetch(base+'/api/jobs?ids='+one.id,{headers:family})).json()).length,1);
  await start('1:abc',catalog); // Completed family job now also requested by a paid ordinary user.
  await start('2:abc',family); // Must not clear the ordinary provenance.
  feed=await(await fetch(base+'/api/owner/downloads',{headers:owner})).json();
  assert.deepEqual(new Set(feed.books.map(b=>b.id)),new Set([one.id,two.id]));
  assert.equal(downloads,2);
  const failed = await start('3:abc',catalog);
  assert.equal(app.jobs.find(j=>j.id===failed.id).status,'failed');
  await start('3:abc',family);
  feed=await(await fetch(base+'/api/owner/downloads',{headers:owner})).json();
  assert.deepEqual(new Set(feed.books.map(b=>b.id)),new Set([one.id,two.id]));
  assert.equal((await fetch(base+'/api/family/books',{headers:catalog})).status,403);
  assert.deepEqual((await(await fetch(base+'/api/family/books',{headers:family})).json()).books,[]);
});

test('owner verification checks exact account and repository push permission, never trusts a family credential',async()=>{
  let login='other-account',push=true,reads=0;
  const verify=ownerAccess(async url=>{reads++;return {ok:true,json:async()=>url.endsWith('/user')?{login}:{permissions:{push}}};});
  assert.equal(await verify({headers:{}}),false);
  const request={headers:{'x-owner-authorization':'Bearer '+'a'.repeat(40)}};
  assert.equal(await verify(request),false);
  login='anilgedikoglu';push=false;assert.equal(await verify(request),false);
  push=true;assert.equal(await verify(request),true);
  const after=reads;assert.equal(await verify(request),true);assert.equal(reads,after);
});
