import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync,readFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {scryptSync} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import net from 'node:net';
import {createApplication} from '../src/server/http.mjs';
import {createLoginGate} from '../src/server/login-gate.mjs';

const salt='b'.repeat(32),password='Synthetic-test-password-2026';
const credentials={username:'tester',salt,hash:scryptSync(password,Buffer.from(salt,'hex'),32,{N:32768,r:8,p:1,maxmem:64*1024*1024}).toString('hex')};
async function fixture(t,policy={},extra={}){
  const dir=mkdtempSync(path.join(os.tmpdir(),'xiaoan-auth-')),file=path.join(dir,'credentials.json');writeFileSync(file,JSON.stringify(credentials));
  let time=Date.now(),app,base,jar=new Map();
  async function start(){app=createApplication({env:{XIAOAN_DATA_DIR:dir,LOGIN_REQUIRED:'true',LOGIN_CREDENTIALS_FILE:file},textProvider:null,retrievalProvider:null,loginOptions:{now:()=>time,policy},...extra});await new Promise(r=>app.server.listen(0,'127.0.0.1',r));base='http://127.0.0.1:'+app.server.address().port;}
  await start();t.after(async()=>{await app.close();rmSync(dir,{recursive:true,force:true});});
  async function request(route,{body,method,cookie,origin=base,headers={}}={}){
    const res=await fetch(base+route,{redirect:'manual',method:method||(body===undefined?'GET':'POST'),headers:{Origin:origin,'Content-Type':'application/json',Cookie:cookie??[...jar].map(([k,v])=>k+'='+v).join('; '),...headers},...(body!==undefined?{body:JSON.stringify(body)}:{})});
    for(const c of res.headers.getSetCookie()){const[k,v]=c.split(';')[0].split('=');if(v)jar.set(k,v);else jar.delete(k);}return res;
  }
  const login=()=>request('/api/auth/login',{body:{username:credentials.username,password}});
  return{request,login,jar,dir,get app(){return app;},get base(){return base;},advance(ms){time+=ms;},async restart(){await app.close();await start();}};
}

test('Login and original animation are public; app, status, images and modules require authentication',async t=>{
  const f=await fixture(t);const page=await f.request('/login/');assert.equal(page.status,200);const html=await page.text();assert.ok(!html.includes('data-state-picker'));assert.ok(html.includes('30天'));
  assert.equal((await f.request('/login/assets/reference-poster.webp')).status,200);
  const app=await f.request('/app/');assert.equal(app.status,302);assert.ok(app.headers.get('location').startsWith('/login/?next='));
  for(const p of ['/api/status','/api/cases/site-worker/image','/app/app.mjs','/src/shared/bi-contract.mjs'])assert.ok([302,401].includes((await f.request(p)).status));
  assert.equal((await(await f.request('/api/auth/session')).json()).authenticated,false);
});
test('Successful password login registers device automatically with secure cookies and hashed persistence',async t=>{
  const f=await fixture(t);const res=await f.login();assert.equal(res.status,200);
  for(const cookie of res.headers.getSetCookie())for(const flag of ['HttpOnly','Secure','SameSite=Strict','Path=/'])assert.ok(cookie.includes(flag));
  assert.equal(f.jar.size,2);assert.equal((await f.request('/api/status')).status,200);assert.ok(f.jar.has('xiaoan_owner'));
  const db=new DatabaseSync(path.join(f.dir,'trusted-devices.sqlite'));const rows=db.prepare('SELECT * FROM trusted_devices').all();db.close();assert.equal(rows.length,1);
  assert.notEqual(rows[0].token_hash,f.jar.get('__Host-xiaoan_device'));assert.ok(!JSON.stringify(rows).includes(password));
});
test('Device alone reauthenticates after browser session removal and server restart, preserving conversation ownership',async t=>{
  const f=await fixture(t);await f.login();const c=await(await f.request('/api/conversations',{body:{}})).json();const owner=f.jar.get('xiaoan_owner');
  f.jar.delete('__Host-xiaoan_session');await f.restart();assert.equal((await f.request('/api/status')).status,200);assert.equal(f.jar.get('xiaoan_owner'),owner);
  const history=await(await f.request('/api/conversations')).json();assert.ok(history.conversations.some(x=>x.id===c.conversation.id));
});
test('Logout revokes persistent device and all its sessions; replayed cookies remain unauthorized after restart',async t=>{
  const f=await fixture(t);await f.login();const saved=[...f.jar].map(([k,v])=>k+'='+v).join('; ');const oldSession=f.jar.get('__Host-xiaoan_session');
  f.jar.delete('__Host-xiaoan_session');await f.request('/api/status');assert.notEqual(f.jar.get('__Host-xiaoan_session'),oldSession);
  assert.equal((await f.request('/api/auth/logout',{body:{}})).status,200);assert.equal((await f.request('/api/status',{cookie:saved})).status,401);
  await f.restart();assert.equal((await f.request('/api/status',{cookie:saved})).status,401);
});
test('Expired device cannot authenticate even with an otherwise unexpired session',async t=>{
  const f=await fixture(t,{deviceMs:1000});await f.login();f.advance(1001);assert.equal((await f.request('/api/status')).status,401);
});
test('Expired short session silently renews from still valid device',async t=>{
  const f=await fixture(t,{sessionMs:1000});await f.login();const old=f.jar.get('__Host-xiaoan_session');f.advance(1001);assert.equal((await f.request('/api/status')).status,200);assert.notEqual(f.jar.get('__Host-xiaoan_session'),old);
});
test('Same browser parameters, invented tokens and client account names cannot bypass password login',async t=>{
  const f=await fixture(t);await f.login();f.jar.clear();assert.equal((await f.request('/api/status',{cookie:'__Host-xiaoan_device='+'c'.repeat(64)})).status,401);
  for(const username of ['unknown','tester']){const r=await f.request('/api/auth/login',{body:{username,password:'wrong'}});assert.equal(r.status,401);assert.equal((await r.json()).error.code,'LOGIN_INVALID');}
});
test('Cross-origin, no-origin and wrong-method auth changes are rejected; no native Basic popup',async t=>{
  const f=await fixture(t);for(const origin of ['https://foreign.example',''])assert.equal((await f.request('/api/auth/login',{origin,body:{username:'tester',password}})).status,403);
  assert.equal((await f.request('/api/auth/logout')).status,405);assert.equal((await f.request('/api/status')).headers.get('www-authenticate'),null);
});
test('Bad attempts are bounded and recover after rate window; secrets are never returned',async t=>{
  const f=await fixture(t,{attempts:2});for(let i=0;i<2;i++)assert.equal((await f.request('/api/auth/login',{body:{username:'tester',password:'bad'}})).status,401);
  const res=await f.login();assert.equal(res.status,429);assert.ok(!(await res.text()).includes(password));f.advance(300001);assert.equal((await f.login()).status,200);
});
test('Credential change invalidates remembered devices',async t=>{
  const f=await fixture(t);await f.login();const cfg={...credentials,username:'changed'};writeFileSync(path.join(f.dir,'credentials.json'),JSON.stringify(cfg));await f.restart();assert.equal((await f.request('/api/status')).status,401);
});
test('Configured missing/invalid credentials fail closed',()=>{
  assert.throws(()=>createLoginGate({credentialsFile:'nonexistent-login-config',databaseFile:':memory:'}));
  assert.throws(()=>createApplication({env:{LOGIN_REQUIRED:'true'}}),/required/);
});
test('Unauthenticated ASR upgrade is rejected before contacting upstream',async t=>{
  const f=await fixture(t);const result=await new Promise((resolve,reject)=>{const s=net.connect(new URL(f.base).port,'127.0.0.1',()=>s.write('GET /api/voice/asr HTTP/1.1\r\nHost: '+new URL(f.base).host+'\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n'));s.once('data',data=>{s.destroy();resolve(data.toString());});s.on('error',reject);});assert.match(result,/401 Unauthorized/);
});
test('Logout interrupts an actual authorized answer stream and cancels its provider',async t=>{
  let aborted=false;
  const f=await fixture(t,{}, {textProvider:{async *stream({signal}){yield '合成测试回答';await new Promise(resolve=>signal.addEventListener('abort',()=>{aborted=true;resolve();},{once:true}));signal.throwIfAborted();}}});
  await f.login();const {conversation}=await(await f.request('/api/conversations',{body:{}})).json();
  const stream=await f.request('/api/conversations/'+conversation.id+'/turns',{body:{question:'合成测试',idempotencyKey:'logout-stream-test'}});
  const reading=stream.text();const rejected=assert.rejects(reading);
  await new Promise(r=>setTimeout(r,60));await f.request('/api/auth/logout',{body:{}});await rejected;
  for(let i=0;i<20&&!aborted;i++)await new Promise(r=>setTimeout(r,10));assert.equal(aborted,true);
});
