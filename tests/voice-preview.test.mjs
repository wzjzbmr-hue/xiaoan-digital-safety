import test from 'node:test';
import assert from 'node:assert/strict';
import { voiceIntent, revisionFrames, installVoicePreview } from '../design/voice-preview.mjs';
import { createWorkspace } from '../src/ui/workspace.mjs';
import { dashboardSnapshot, previewAnswer } from '../design/fixtures.mjs';

test('ordinary playback or rehearsal cannot implicitly start a paid-media session', () => {
  const state = createWorkspace(), commands = [];
  const preview = installVoicePreview({ getState: () => state, dispatch: command => commands.push(command), submit: () => assert.fail('unexpected question'), notify: () => {}, id: () => assert.fail('unexpected media identity') });
  preview.play('old-answer'); preview.rehearse('knowledge');
  assert.deepEqual(commands, []); assert.equal(state.voice.active, false);
  preview.dispose();
});

test('BI control requires a complete imperative rather than a question mentioning a command', () => {
  for (const text of ['打开BI看板', '请帮我打开BI看板。', '小安，打开看板']) assert.equal(voiceIntent(text), 'open-bi');
  for (const text of ['退出BI看板', '关闭看板吧', '回到数字人']) assert.equal(voiceIntent(text), 'close-bi');
  for (const text of ['为什么打开BI看板后数据不同？', '退出看板会丢失数据吗？', '请解释“打开BI看板”', '分析当前看板数据', '打开BI看板的方法是什么？']) assert.equal(voiceIntent(text), 'question');
});

test('free preview frames grow by characters and the final frame is the entire bounded utterance', () => {
  const text = '分析😀当前看板数据';
  const frames = revisionFrames(text);
  assert.equal(frames.at(-1), text);
  for (const frame of frames) { assert.ok(text.startsWith(frame)); assert.ok(!frame.endsWith('\ud83d')); }
  assert.deepEqual(revisionFrames('  '), []);
  assert.equal(Array.from(revisionFrames('字'.repeat(600)).at(-1)).length, 400);
});

test('sample BI answer and chart use the question snapshot rather than a later visible filter', () => {
  const original = dashboardSnapshot('电气三班');
  const answer = previewAnswer('分析当前数据', { kind: 'bi', unit: '全部单位', snapshot: original });
  assert.match(answer.text, /电气三班/); assert.match(answer.text, /28条巡检记录/);
  assert.deepEqual(answer.chart.rows, original.rows);
  answer.chart.rows[0].findings = 999;
  assert.equal(original.rows[0].findings, 5);
  assert.equal(dashboardSnapshot('电气三班').rows[0].findings, 5);
});
