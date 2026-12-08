import {createHash, randomBytes, scrypt, timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
import {readFileSync, mkdirSync, chmodSync} from 'node:fs';
import {dirname} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {AppError} from './contracts.mjs';

const derive = promisify(scrypt);
export const AUTH_POLICY = Object.freeze({sessionMs:12*3600000, deviceMs:30*86400000, attemptMs:300000, attempts:10, devices:128, sessions:512});
export const DEVICE_SCHEMA = `CREATE TABLE IF NOT EXISTS trusted_devices (
 token_hash TEXT PRIMARY KEY, credential_version TEXT NOT NULL,
 fingerprint_hash TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL
);`;
const SESSION='__Host-xiaoan_session', DEVICE='__Host-xiaoan_device';
const digest=value=>createHash('sha256').update(value).digest('hex');
function cookies(req){return Object.fromEntries((req.headers.cookie||'').split(';').map(x=>x.trim().split('=')).filter(x=>x.length===2));}
function tokenHash(value){return /^[a-f0-9]{64}$/.test(value||'')?digest(value):'';}
function setCookie(res,name,value,seconds){
  const previous=res.getHeader('Set-Cookie')||[];
  res.setHeader('Set-Cookie',[...(Array.isArray(previous)?previous:[previous]),`${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${seconds}`]);
}
function reply(res,status,value){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(value));}
async function input(req){
  if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))throw new AppError('JSON_REQUIRED','请使用登录表单。',415);
  const parts=[];let length=0;
  for await(const part of req){length+=part.length;if(length>4096)throw new AppError('BODY_TOO_LARGE','登录信息过长。',413);parts.push(part);}
  try{const value=JSON.parse(Buffer.concat(parts));if(!value||typeof value!=='object'||Array.isArray(value))throw Error();return value;}
  catch{throw new AppError('INVALID_JSON','登录信息格式不正确。');}
}

// The optional gate owns authentication only. Conversation ownership and providers
// remain independent. A configured but invalid gate must fail closed at startup.
export function createLoginGate({credentialsFile,databaseFile,now=Date.now,policy={}}={}){
  if(!credentialsFile)return null;
  const config=JSON.parse(readFileSync(credentialsFile,'utf8'));
  if(typeof config.username!=='string'||!config.username.length||config.username.length>128||! /^[a-f0-9]{32}$/.test(config.salt)||! /^[a-f0-9]{64}$/.test(config.hash))throw Error('Invalid login credential configuration');
  const rules={...AUTH_POLICY,...policy},version=digest(config.username+config.salt+config.hash);
  mkdirSync(dirname(databaseFile),{recursive:true,mode:0o700});
  const db=new DatabaseSync(databaseFile);chmodSync(databaseFile,0o600);db.exec(DEVICE_SCHEMA);
  db.prepare('DELETE FROM trusted_devices WHERE credential_version<>? OR expires_at<=?').run(version,now());
  const sessions=new Map(),attempts=new Map();let deriving=0;
  function drop(key){const session=sessions.get(key);if(!session)return;sessions.delete(key);clearTimeout(session.timer);for(const target of session.targets)target.destroy();}
  function revoke(device){if(!device)return;db.prepare('DELETE FROM trusted_devices WHERE token_hash=?').run(device);for(const[key,s]of sessions)if(s.device===device)drop(key);}
  function findDevice(key){return key?db.prepare('SELECT * FROM trusted_devices WHERE token_hash=? AND credential_version=? AND expires_at>?').get(key,version,now()):null;}
  function issue(res,device){
    while(sessions.size>=rules.sessions)drop(sessions.keys().next().value);
    const token=randomBytes(32).toString('hex'),key=digest(token),expiresAt=Math.min(now()+rules.sessionMs,device.expires_at);
    const session={device:device.token_hash,expiresAt,targets:new Set(),timer:null};
    session.timer=setTimeout(()=>drop(key),Math.max(1,expiresAt-now()));session.timer.unref();sessions.set(key,session);
    setCookie(res,SESSION,token,Math.max(1,Math.floor((expiresAt-now())/1000)));
    return session;
  }
  function authenticate(req,res){
    const jar=cookies(req),key=tokenHash(jar[SESSION]);let session=sessions.get(key);
    if(session&&(session.expiresAt<=now()||!findDevice(session.device))){drop(key);session=null;}
    if(!session&&res){const device=findDevice(tokenHash(jar[DEVICE]));if(device)session=issue(res,device);}
    return session||null;
  }
  function watch(session,target){session.targets.add(target);const done=()=>session.targets.delete(target);target.once('close',done);if('writableEnded'in target)target.once('finish',done);}
  function requireSession(req,res){
    const session=authenticate(req,res);if(session){watch(session,res);return session;}
    if(req.method==='GET'&&!req.url.startsWith('/api/')){res.writeHead(302,{Location:'/login/?next='+encodeURIComponent(req.url.startsWith('/app/')?req.url:'/app/')});res.end();}
    else reply(res,401,{error:{code:'AUTH_REQUIRED',userMessage:'请登录后继续。'}});
    return null;
  }
  async function handle(req,res,pathname){
    if(pathname==='/api/auth/session'&&req.method==='GET'){
      const session=authenticate(req,res);reply(res,200,session?{authenticated:true,username:config.username,expiresAt:session.expiresAt}:{authenticated:false});return true;
    }
    if(!['/api/auth/login','/api/auth/logout'].includes(pathname))return false;
    if(req.method!=='POST')throw new AppError('METHOD_NOT_ALLOWED','请使用登录页面。',405);
    if(req.headers.origin!=='http://'+req.headers.host)throw new AppError('ORIGIN_REJECTED','请求来源不匹配。',403);
    if(pathname.endsWith('/logout')){
      await input(req);const jar=cookies(req),s=sessions.get(tokenHash(jar[SESSION]));
      revoke(tokenHash(jar[DEVICE]));if(s)revoke(s.device);
      setCookie(res,SESSION,'',0);setCookie(res,DEVICE,'',0);reply(res,200,{ok:true});return true;
    }
    const key=req.headers['x-real-ip']||req.socket.remoteAddress||'local',time=now();
    for(const[k,v]of attempts)if(v.until<=time)attempts.delete(k);
    const attempt=attempts.get(key)||{count:0,until:time+rules.attemptMs};
    if(attempt.count>=rules.attempts||attempts.size>=4096||deriving>=2){res.setHeader('Retry-After','60');throw new AppError('LOGIN_THROTTLED','尝试过于频繁，请稍后再试。',429);}
    attempt.count++;attempts.set(key,attempt);
    const value=await input(req);
    if(typeof value.username!=='string'||typeof value.password!=='string'||value.username.length>128||!value.password.length||value.password.length>1024)throw new AppError('LOGIN_INVALID','账号或密码不正确，请重新输入。',401);
    deriving++;let hash;
    try{hash=await derive(value.password,Buffer.from(config.salt,'hex'),32,{N:32768,r:8,p:1,maxmem:64*1024*1024});}finally{deriving--;}
    if(!timingSafeEqual(hash,Buffer.from(config.hash,'hex'))||value.username.trim()!==config.username)throw new AppError('LOGIN_INVALID','账号或密码不正确，请重新输入。',401);
    attempts.delete(key);revoke(tokenHash(cookies(req)[DEVICE]));
    db.prepare('DELETE FROM trusted_devices WHERE expires_at<=?').run(now());
    const rows=db.prepare('SELECT token_hash FROM trusted_devices ORDER BY created_at').all();
    for(const row of rows.slice(0,Math.max(0,rows.length-rules.devices+1)))revoke(row.token_hash);
    const token=randomBytes(32).toString('hex'),device={token_hash:digest(token),expires_at:now()+rules.deviceMs};
    // UA digest is diagnostic metadata, never a credential or a sole match rule.
    db.prepare('INSERT INTO trusted_devices VALUES (?,?,?,?,?)').run(device.token_hash,version,digest(String(req.headers['user-agent']||'').slice(0,1024)),now(),device.expires_at);
    setCookie(res,DEVICE,token,Math.floor(rules.deviceMs/1000));const session=issue(res,device);
    reply(res,200,{authenticated:true,expiresAt:session.expiresAt,deviceExpiresAt:device.expires_at});return true;
  }
  const cleanup=setInterval(()=>db.prepare('DELETE FROM trusted_devices WHERE expires_at<=?').run(now()),3600000);cleanup.unref();
  return {handle,authenticate,requireSession,watch,close(){clearInterval(cleanup);for(const key of sessions.keys())drop(key);db.close();}};
}
