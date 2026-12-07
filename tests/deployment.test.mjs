import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {createSignedBaiduProvider} from '../deploy/baidu-signed-provider.mjs';
import {spawn} from 'node:child_process';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {once} from 'node:events';

test('deployment signs fresh scoped avatar sessions without exposing application key', async () => {
  const appId = 'i-test12345678', appKey = 'testOnlyCredential12345678';
  let at = Date.parse('2026-12-07T01:00:00Z');
  const provider = createSignedBaiduProvider({appId, appKey, now: () => at, profile:{figureId:1,resolutionWidth:1280,resolutionHeight:1080,mode:'inline',videoBg:'#F7F9FF',appKey:'must-not-copy',token:'must-not-copy'}});
  const first = new URL((await provider.session()).url);
  const expires = '2026-12-07T01:30:00.000Z';
  assert.equal(first.searchParams.get('token'), [appId,createHmac('sha256',appKey).update(appId+expires).digest('hex'),expires].join('/'));
  assert.equal(first.searchParams.get('mode'), 'inline');
  assert.equal(first.searchParams.get('videoBg'), '#F7F9FF');
  assert.equal(first.searchParams.get('resolutionHeight'), '1080');
  assert.equal(first.searchParams.get('appKey'), null);
  assert.ok(!first.href.includes(appKey));
  at += 60_000;
  assert.notEqual((await provider.session()).url, first.href);
  await assert.rejects(provider.session({signal:AbortSignal.abort()}));
  assert.throws(() => createSignedBaiduProvider({appId,appKey:'',profile:{figureId:1}}));
});

test('missing avatar deployment configuration cannot prevent the chat server starting', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'xiaoan-deploy-'));
  const child = spawn(process.execPath, ['deploy/start.mjs'], {env:{...process.env,PORT:'0',XIAOAN_DATA_DIR:directory,XIAOAN_BAIDU_PROFILE:path.join(directory,'missing.json'),DASHSCOPE_API_KEY:'test-only-key',ASR_SERVICE_URL:'ws://127.0.0.1:1/'},stdio:['ignore','pipe','pipe']});
  try {
    const port = await new Promise((resolve,reject) => {
      let output = '';
      const deadline = setTimeout(() => reject(Error('Deployment startup timed out')), 5000);
      child.stdout.on('data', data => {
        output += data;
        const match = /ready on 127\.0\.0\.1:(\d+)/.exec(output);
        if(match){clearTimeout(deadline);resolve(Number(match[1]));}
      });
      child.once('exit', () => {clearTimeout(deadline);reject(Error('Deployment exited before startup'));});
    });
    const status = await (await fetch('http://127.0.0.1:'+port+'/api/status')).json();
    assert.equal(status.capabilities.avatar, false);
    assert.equal(status.capabilities.text, true);
    assert.equal(status.capabilities.voice, true);
  } finally {
    if(child.exitCode === null && child.signalCode === null){const exited = once(child,'exit'); child.kill(); await exited;}
    assert.equal(path.dirname(path.resolve(directory)), path.resolve(tmpdir()));
    assert.ok(path.basename(directory).startsWith('xiaoan-deploy-'));
    await rm(directory,{recursive:true,force:true});
  }
});
