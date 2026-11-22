import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorkspace, reduceWorkspace, UI_ACTIONS } from '../src/ui/workspace.mjs';
import { renderWorkspace, renderMessages, escapeHtml } from '../design/render.mjs';
import { fixtures } from '../design/fixtures.mjs';

const step = (state, type, extra = {}) => reduceWorkspace(state, { type, ...extra });
const source = fixtures.sources[0];
const submitted = () => step(createWorkspace(), 'SUBMIT', { question: '示例问题', runId: 'run', userMessageId: 'user', answerMessageId: 'assistant' });
const complete = () => step(step(submitted(), 'APPEND_ANSWER', { runId: 'run', text: '示例回答' }), 'COMPLETE_ANSWER', { runId: 'run', sources: [source], suggestions: ['相关一', '相关二', '相关三'] });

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
    assert.equal([...html.matchAll(/id="composer-form"/g)].length, 1);
    assert.match(html, /交互设计稿 · 未连接真实服务/);
    assert.doesNotMatch(html, /data-action="(?:voiceprint|confirm-speak|queue|replay)"/);
  }
});

test('user content and metadata are text, not executable HTML', () => {
  const payload = '<img src=x onerror="globalThis.injected=true">';
  let state = step(createWorkspace(), 'SET_DRAFT', { text: payload });
  state = step(state, 'ADD_ATTACHMENT', { attachment: { id: 'unsafe', name: payload, kind: 'image', url: 'javascript:alert(1)' } });
  state = step(state, 'SUBMIT', { question: payload, runId: 'safe', userMessageId: 'u', answerMessageId: 'a' });
  const html = renderWorkspace(state, fixtures);
  assert.ok(html.includes(escapeHtml(payload)));
  assert.ok(!html.includes('<img src=x'));
  assert.ok(!html.includes('src="javascript:'));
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
