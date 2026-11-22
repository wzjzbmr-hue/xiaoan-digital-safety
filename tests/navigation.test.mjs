import test from 'node:test';
import assert from 'node:assert/strict';
import { restorePresentation } from '../design/navigation.mjs';
import { createWorkspace, reduceWorkspace } from '../src/ui/workspace.mjs';
const start = () => reduceWorkspace(createWorkspace(), { type: 'START_VOICE', sessionId: 'call' });
const saved = view => ({ view, currentId: 'c-1', voiceSessionId: 'call' });

test('HOME, ordinary RAG and direct voice routes never initialize a media session', () => {
  const state = createWorkspace();
  for (const view of ['home', 'workspace', 'dashboard']) assert.deepEqual(restorePresentation(saved(view), state), { view, endVoice: false });
  assert.deepEqual(restorePresentation(saved('voice'), state), { view: 'home', endVoice: false });
});

test('only a matching active call can be restored into voice or its BI', () => {
  for (const view of ['voice', 'dashboard']) {
    assert.deepEqual(restorePresentation(saved(view), start()), { view, endVoice: false });
    for (const marker of [null, 'old-call']) {
      const result = restorePresentation({ ...saved(view), voiceSessionId: marker }, start());
      assert.deepEqual(result, { view: view === 'voice' ? 'home' : 'dashboard', endVoice: true });
    }
  }
});

test('back to HOME or RAG ends the call; history from another conversation cannot reuse it', () => {
  for (const view of ['home', 'workspace']) assert.deepEqual(restorePresentation(saved(view), start()), { view, endVoice: true });
  assert.deepEqual(restorePresentation({ ...saved('voice'), currentId: 'other' }, start()), { view: 'home', endVoice: true });
});
