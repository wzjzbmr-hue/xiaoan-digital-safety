// Synthetic, isolated browser-test server. Never imports deployment secrets.
import {scryptSync} from 'node:crypto';
import {mkdirSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {createApplication} from '../src/server/http.mjs';
const directory=path.resolve('var/login-browser-test'),salt='a'.repeat(32);
mkdirSync(directory,{recursive:true});
const filename=path.join(directory,'credentials.json');
writeFileSync(filename,JSON.stringify({username:'tester',salt,hash:scryptSync('Synthetic-test-password-2026',Buffer.from(salt,'hex'),32,{N:32768,r:8,p:1,maxmem:64*1024*1024}).toString('hex')}));
const app=createApplication({env:{XIAOAN_DATA_DIR:directory,LOGIN_REQUIRED:'true',LOGIN_CREDENTIALS_FILE:filename},textProvider:null,retrievalProvider:null,testMode:true});
app.server.listen(4426,'127.0.0.1',()=>console.log('Isolated login browser test:4426'));
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>app.close().then(()=>process.exit(0)));
