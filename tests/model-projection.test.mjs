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
  for (const file of ['src/ui/voice-state.mjs', 'design/voice-preview.mjs', 'design/voice-render.mjs',
    'design/navigation.mjs', 'design/render.mjs', 'design/styles.css']) {
    assert.equal(typeof contract.sourceDigests[file], 'string');
    assert.match(contract.sourceDigests[file], /^[a-f0-9]{64}$/);
  }
  const temporary = await copiedProjection(t);
  await appendFile(path.join(temporary, 'src/ui/voice-state.mjs'), '\n// Changed input/output contract candidate.\n');
  rejectsDrift(check(temporary));
});

test('home and media projections retain explicit entry, separate lifetimes and guarded history', async t => {
  assert.ok(contract.views.some(view => view.id === 'home'));
  assert.match(contract.voice.entryBoundary, /Only explicit START_VOICE/);
  assert.ok(contract.generatedArtifacts.includes('docs/models/ui-media-navigation.mmd'));
  assert.ok(!contract.observedNavigation.some(probe => probe.from === 'CV' || probe.to === 'CV'));
  const media = new Map(contract.voice.mediaProbes.map(probe => [probe.id, probe]));
  for (const id of ['MEDIA-01','MEDIA-02','MEDIA-03','MEDIA-05','MEDIA-06','MEDIA-07','MEDIA-08',
    'MEDIA-09','MEDIA-10','MEDIA-13','MEDIA-14']) assert.equal(media.get(id).after.active,false,id);
  assert.equal(media.get('MEDIA-05').after.activeRun,null);
  assert.equal(media.get('MEDIA-07').after.activeRun,media.get('MEDIA-07').before.activeRun);
  assert.equal(media.get('MEDIA-11').after.sessionId,media.get('MEDIA-11').before.sessionId);
  assert.equal(media.get('MEDIA-15').after.sessionId,'explicit-new-session');
  const routes = new Map(contract.voice.routeProbes.map(probe => [probe.id,probe]));
  assert.deepEqual(routes.get('ROUTE-03').plan,{view:'dashboard',endVoice:false});
  for (const id of ['ROUTE-04','ROUTE-05','ROUTE-09']) assert.deepEqual(routes.get(id).plan,{view:'dashboard',endVoice:true});
  for (const id of ['ROUTE-01','ROUTE-10','ROUTE-12']) assert.equal(routes.get(id).after.active,false);
  const voiceDocument = await readFile(path.join(root,'docs/voice-interaction.md'),'utf8');
  assert.doesNotMatch(voiceDocument,/返回工作台不结束语音|到BI或工作台只改呈现|工作台点回放由根控制器先START/);
  const temporary = await copiedProjection(t);
  await appendFile(path.join(temporary,'design/navigation.mjs'),'\n// History/media-session guard changed after review.\n');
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
