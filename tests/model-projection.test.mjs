import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtemp, appendFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
test('actual UI projections match the current source', () => {
  const result = spawnSync(process.execPath, ['tools/model-docs.mjs', '--check'], { cwd: root, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

test('changing UI code invalidates model fingerprints until explicitly regenerated', async t => {
  const parent = path.resolve(tmpdir());
  const temporary = await mkdtemp(path.join(parent, 'xiaoan-ui-model-'));
  t.after(async () => {
    assert.equal(path.dirname(path.resolve(temporary)), parent);
    assert.ok(path.basename(temporary).startsWith('xiaoan-ui-model-'));
    await rm(temporary, { recursive: true, force: true });
  });
  const files = ['tools/model-docs.mjs', 'src/ui/workspace.mjs', 'design/app.mjs', 'design/render.mjs', 'design/navigation.mjs',
    'docs/interaction.md', 'docs/ui-contract.json', 'docs/models/ui-navigation.mmd', 'docs/models/ui-answer-state.mmd'];
  for (const file of files) {
    await mkdir(path.dirname(path.join(temporary, file)), { recursive: true });
    await copyFile(path.join(root, file), path.join(temporary, file));
  }
  await appendFile(path.join(temporary, 'design/app.mjs'), '\n// Candidate source changed after review.\n');
  const result = spawnSync(process.execPath, ['tools/model-docs.mjs', '--check'], { cwd: temporary, encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /UI contract\/model drift/);
});
