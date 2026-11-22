import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, copyFile, mkdir, mkdtemp, appendFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const contract = JSON.parse(await readFile(path.join(root, 'docs/ui-contract.json'), 'utf8'));
const check = directory => spawnSync(process.execPath, ['tools/model-docs.mjs', '--check'], { cwd: directory, encoding: 'utf8' });
async function copiedProjection(t) {
  const parent = path.resolve(tmpdir());
  const temporary = await mkdtemp(path.join(parent, 'xiaoan-ui-model-'));
  t.after(async () => {
    const absolute = path.resolve(temporary);
    assert.equal(path.dirname(absolute), parent);
    assert.ok(path.basename(absolute).startsWith('xiaoan-ui-model-'));
    await rm(absolute, { recursive: true, force: true });
  });
  const files = new Set(['tools/model-docs.mjs', ...Object.keys(contract.sourceDigests), ...contract.generatedArtifacts]);
  for (const file of files) {
    assert.ok(!path.isAbsolute(file));
    assert.ok(path.resolve(temporary, file).startsWith(temporary + path.sep));
    await mkdir(path.dirname(path.join(temporary, file)), { recursive: true });
    await copyFile(path.join(root, file), path.join(temporary, file));
  }
  return temporary;
}
function rejectsDrift(result) {
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stderr, /UI contract\/model drift/);
}

test('actual UI projections match the current source', () => {
  const result = check(root);
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

test('changing UI code invalidates model fingerprints until explicitly regenerated', async t => {
  const temporary = await copiedProjection(t);
  await appendFile(path.join(temporary, 'design/app.mjs'), '\n// Candidate source changed after review.\n');
  rejectsDrift(check(temporary));
});

test('voice contract and preview orchestration are included in source provenance', async t => {
  for (const file of ['src/ui/voice-state.mjs', 'design/voice-preview.mjs', 'design/voice-render.mjs']) {
    assert.equal(typeof contract.sourceDigests[file], 'string');
    assert.match(contract.sourceDigests[file], /^[a-f0-9]{64}$/);
  }
  const temporary = await copiedProjection(t);
  await appendFile(path.join(temporary, 'src/ui/voice-state.mjs'), '\n// Changed input/output contract candidate.\n');
  rejectsDrift(check(temporary));
});

test('voice projections preserve preview-only boundaries and generated-model provenance', async t => {
  assert.equal(contract.scope, 'actual_design_preview_only');
  assert.deepEqual(contract.trueApisConnected, []);
  assert.equal(contract.voice.actualMicrophoneCapture, false);
  assert.equal(contract.voice.actualAudiblePlayback, false);
  assert.equal(contract.userAcceptance, 'pending');
  for (const file of ['docs/voice-interaction.md', 'docs/models/ui-asr-state.mmd',
    'docs/models/ui-output-state.mmd', 'docs/models/ui-voice-sequence.mmd']) {
    assert.ok(contract.generatedArtifacts.includes(file));
  }
  const temporary = await copiedProjection(t);
  await appendFile(path.join(temporary, 'docs/models/ui-asr-state.mmd'), '\n%% Hand-edited model no longer matches executable probes.\n');
  rejectsDrift(check(temporary));
});
