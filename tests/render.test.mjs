import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorkspace, reduceWorkspace, UI_ACTIONS } from '../src/ui/workspace.mjs';
import { renderWorkspace, renderMessages, escapeHtml } from '../design/render.mjs';
import { fixtures } from '../design/fixtures.mjs';
import { captionWindow, voiceCaption } from '../design/voice-render.mjs';

const step = (state, type, extra = {}) => reduceWorkspace(state, { type, ...extra });
const source = fixtures.sources[0];
const submitted = () => step(step(createWorkspace(), 'NAVIGATE', { view: 'workspace' }), 'SUBMIT', { question: '示例问题', runId: 'run', userMessageId: 'user', answerMessageId: 'assistant' });
const complete = () => step(step(submitted(), 'APPEND_ANSWER', { runId: 'run', text: '示例回答' }), 'COMPLETE_ANSWER', { runId: 'run', sources: [source], suggestions: ['相关一', '相关二', '相关三'] });

test('minimal subtitles follow the current position and keep the final segment on pause and completion', () => {
  const text = '开头'.repeat(55) + '\n当前正在显示最后一段依据。';
  const excerpt = captionWindow(text, text.length);
  assert.ok(excerpt.endsWith('当前正在显示最后一段依据。'));
  assert.ok(Array.from(excerpt).length <= 37);
  assert.ok(!excerpt.includes('\n'));
  let state = step(complete(), 'START_VOICE', { sessionId: 'voice' });
  state.conversations[0].messages.at(-1).text = text;
  for (const status of ['playing', 'paused', 'completed', 'interrupted']) {
    state.voice.output = { messageId: 'assistant', status, offset: text.length };
    assert.equal(voiceCaption(state).text, excerpt);
  }
});

test('all rendered controls have a declared action contract', () => {
  const initial = createWorkspace(), voice = step(initial, 'START_VOICE');
  const samples = [initial, submitted(), complete(), step(submitted(), 'FAIL_ANSWER', { runId: 'run', message: '示例失败' }),
    step(initial, 'ADD_ATTACHMENT', { attachment: fixtures.attachments[1] }), voice,
    step(voice, 'COLLAPSE_VOICE'), step(voice, 'REQUEST_NEW', { id: 'new' }),
    step(initial, 'NAVIGATE', { view: 'dashboard' }), step(initial, 'OPEN_HELP'),
    step(initial, 'OPEN_EVIDENCE', { source }), step(initial, 'OPEN_IMAGE', { attachment: fixtures.attachments[1] })];
  const declared = new Set(UI_ACTIONS.map(item => item.id));
  for (const state of samples) {
    const html = renderWorkspace(state, fixtures);
    for (const match of html.matchAll(/data-action="([^"]+)"/g)) assert.ok(declared.has(match[1]), match[1]);
    const fullVoice = state.view === 'voice' || (state.view === 'dashboard' && state.voice.active);
    assert.equal([...html.matchAll(/id="composer-form"/g)].length, fullVoice || state.view === 'home' ? 0 : 1);
    if (fullVoice) {
      assert.match(html, /data-live-asr/); assert.match(html, /data-output-text/);
      assert.match(html, /class="voice-mini-chat"/); assert.match(html, /data-mini-chat-scroll/);
      assert.doesNotMatch(html, /class="sidebar"/);
    }
    assert.match(html, /交互设计稿 · 未连接真实服务/);
    assert.doesNotMatch(html, /data-action="(?:voiceprint|confirm-speak|queue|replay)"/);
  }
});

test('persistent voice chat and enlarged history share messages without duplicate chart identities', () => {
  let state = step(complete(), 'START_VOICE', { sessionId: 'voice' });
  state.conversations[0].messages.at(-1).chart = fixtures.dashboardFor('电气三班');
  state = step(state, 'OPEN_HISTORY');
  const html = renderWorkspace(state, fixtures);
  assert.equal([...html.matchAll(/data-message-id="assistant"/g)].length, 2);
  assert.equal([...html.matchAll(/class="message-rich-chart"/g)].length, 2);
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(match => match[1]);
  assert.equal(ids.length, new Set(ids).size);
  assert.match(renderWorkspace(step(createWorkspace(), 'START_VOICE'), fixtures), /对话会显示在这里/);
});

test('full-screen BI keeps the ASR dock and history preserves rich charts and unique SVG labels', () => {
  let state = step(complete(), 'START_VOICE', { sessionId: 'voice' });
  state = step(state, 'NAVIGATE', { view: 'dashboard' });
  const board = renderWorkspace(state, fixtures);
  assert.match(board, /voice-experience-bi/); assert.match(board, /data-live-asr/);
  const conversation = structuredClone(state.conversations[0]);
  conversation.messages.push({ ...conversation.messages.at(-1), id: 'chart-one', sources: [], chart: fixtures.dashboardFor('电气三班') });
  conversation.messages.push({ ...conversation.messages.at(-1), id: 'chart-two' });
  const html = renderMessages(conversation, { ...fixtures, voiceActive: true });
  assert.equal([...html.matchAll(/class="message-rich-chart"/g)].length, 2);
  const ids = [...html.matchAll(/id="([^"]+)"/g)].map(match => match[1]);
  assert.equal(new Set(ids).size, ids.length);
  assert.match(html, /data-action="play-output"/);
});

test('user content and metadata are text, not executable HTML', () => {
  const payload = '<img src=x onerror="globalThis.injected=true">';
  let state = step(step(createWorkspace(), 'NAVIGATE', { view: 'workspace' }), 'SET_DRAFT', { text: payload });
  state = step(state, 'ADD_ATTACHMENT', { attachment: { id: 'unsafe', name: payload, kind: 'image', url: 'javascript:alert(1)' } });
  state = step(state, 'SUBMIT', { question: payload, runId: 'safe', userMessageId: 'u', answerMessageId: 'a' });
  const html = renderWorkspace(state, fixtures);
  assert.ok(html.includes(escapeHtml(payload)));
  assert.ok(!html.includes('<img src=x'));
  assert.ok(!html.includes('src="javascript:'));
});

test('HOME, ordinary questions and ordinary BI never render avatar resources or implicit media playback', () => {
  for (const view of ['home', 'workspace', 'dashboard']) {
    const state = step(complete(), 'NAVIGATE', { view });
    const html = renderWorkspace(state, fixtures);
    assert.ok(html.includes('data-action="home"'));
    assert.ok(html.includes('data-action="start-voice"'));
    assert.doesNotMatch(html, /assets\/avatar\.svg|<video|class="voice-panel|data-action="play-output"/);
  }
  const home = renderWorkspace(createWorkspace(), fixtures);
  assert.match(home, /data-home-page/); assert.match(home, /data-home-voice-entry/); assert.match(home, /data-home-text-entry/);
});

test('evidence highlights the full matching quote and presents a single dialog', () => {
  const html = renderWorkspace(step(complete(), 'OPEN_EVIDENCE', { source }), fixtures);
  assert.match(html, /示例资料·非作业依据/);
  assert.ok(html.includes(`<mark>${escapeHtml(source.quote)}</mark>`));
  assert.ok(html.includes(source.location));
  assert.equal([...html.matchAll(/role="dialog"/g)].length, 1);
});

test('message presentation keeps three suggestions separate from failure and stop', () => {
  const messages = complete().conversations[0];
  assert.equal([...renderMessages(messages, fixtures).matchAll(/data-action="suggestion"/g)].length, 3);
  assert.equal([...renderMessages(step(submitted(), 'STOP_ANSWER').conversations[0], fixtures).matchAll(/data-action="suggestion"/g)].length, 0);
  const failed = step(submitted(), 'FAIL_ANSWER', { runId: 'run', message: '失败状态' });
  assert.match(renderMessages(failed.conversations[0], fixtures), /data-action="retry"/);
});

test('BI values come from the selected local sample scope', () => {
  const all = fixtures.dashboardFor('全部单位');
  assert.equal(all.metrics.checks, 120);
  assert.equal(all.metrics.findings, 24);
  assert.equal(all.metrics.pending, 6);
  assert.equal(all.metrics.completionRate, 75);
  const filtered = fixtures.dashboardFor('电气三班');
  assert.equal(filtered.rows.length, 1);
  assert.equal(filtered.metrics.findings, 5);
  assert.equal(filtered.metrics.pending, 1);
});

test('an old BI answer does not pretend to use the new visible scope', () => {
  let state = step(createWorkspace(), 'SUBMIT', { question: '分析全部单位', kind: 'bi', runId: 'bi', userMessageId: 'bu', answerMessageId: 'ba' });
  state = step(state, 'COMPLETE_ANSWER', { runId: 'bi', suggestions: ['一','二','三'], sources: [] });
  const html = renderMessages(state.conversations[0], { ...fixtures, currentUnit: '电气三班' });
  assert.match(html, /此回答依据：全部单位；当前看板范围已变更/);
});
