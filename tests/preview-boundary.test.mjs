import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { createPreviewServer, root } from '../tools/preview.mjs';

test('preview server does not expose repository metadata or create API fallbacks', async t => {
  const server = createPreviewServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = `http://127.0.0.1:${server.address().port}`;
  assert.equal((await fetch(origin + '/api/chat')).status, 404);
  assert.equal((await fetch(origin + '/.git/config')).status, 404);
  assert.equal((await fetch(origin + '/package.json')).status, 404);
  assert.equal((await fetch(origin + '/api/chat', { method: 'POST' })).status, 405);
  assert.equal((await fetch(origin + '/design/fixtures.mjs')).status, 200);
  assert.equal((await fetch(origin + '/design/%2e%2e%2f.git/config')).status, 404);
  assert.equal((await fetch(origin + '/design/%2e%2e%2fREADME.md')).status, 404);
});

test('UI contracts remain independent of design fixtures and suppliers', async () => {
  const folder = path.join(root, 'src/ui');
  const files = (await readdir(folder)).filter(file => file.endsWith('.mjs'));
  assert.ok(files.length > 0);
  for (const file of files) {
    const code = await readFile(path.join(folder, file), 'utf8');
    assert.doesNotMatch(code, /(?:from|import\s*\()\s*['"][^'"]*design\//);
    assert.doesNotMatch(code, /open\.xiling\.baidu\.com|TEXT_STREAM_RENDER|\/api\/rag\/(?:submit|status|confirm)/);
  }
});
