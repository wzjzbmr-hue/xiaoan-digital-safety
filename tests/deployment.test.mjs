import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {createSignedBaiduProvider} from '../deploy/baidu-signed-provider.mjs';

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
