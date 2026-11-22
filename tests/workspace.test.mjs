import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorkspace, currentConversation, reduceWorkspace, UI_ACTIONS, UI_VIEWS} from '../src/ui/workspace.mjs';
const apply = (state, type, args = {}) => reduceWorkspace(state, {type, ...args});
const convo = (state, id = state.currentId) => state.conversations.find(item => item.id === id);
const answer = (state, runId, id = state.currentId) => convo(state, id).messages.find(m => m.role === 'assistant' && m.runId === runId);
const submit = (state, runId = 'r-1', extra = {}) => apply(state, 'SUBMIT',
  {question: '当前资料说明什么？', runId, userMessageId: 'u-' + runId, answerMessageId: 'a-' + runId, ...extra});
const freeze = value => { if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); } return value; };
const fileA = () => ({id: 'A', name: '资料A.pdf', kind: 'document', metadata: {version: 'v1'}});

test('fresh workspaces have independent UI-only state and the declared initial view', () => {
  const a = createWorkspace(), b = createWorkspace();
  assert.equal(a.view, 'home'); assert.equal(a.currentId, 'c-1'); assert.equal(currentConversation(a).draft, '');
  assert.equal(a.voice.mode, 'preview'); assert.equal(a.voice.active, false);
  assert.equal(a.voice.sessionId, null); assert.equal(a.voice.asr.status, 'idle'); assert.equal(a.voice.output.status, 'idle');
  a.conversations[0].attachments.push(fileA());
  assert.deepEqual(b.conversations[0].attachments, []);
  assert.deepEqual(UI_VIEWS.map(v => v.id), ['home', 'workspace', 'voice', 'dashboard']);
});

test('draft and attachment changes never mutate frozen state or retain command metadata aliases', () => {
  const original = freeze(createWorkspace()), attachment = fileA();
  const added = apply(original, 'ADD_ATTACHMENT', {attachment});
  attachment.metadata.version = 'changed outside';
  const drafted = apply(freeze(added), 'SET_DRAFT', {text: '草稿'});
  assert.equal(convo(original).attachments.length, 0);
  assert.equal(convo(added).draft, '');
  assert.equal(convo(drafted).attachments[0].metadata.version, 'v1');
  assert.equal(convo(drafted).draft, '草稿');
  assert.equal(apply(drafted, 'ADD_ATTACHMENT', {attachment: fileA()}), drafted);
});

test('submission freezes input while preserving the selected materials for later questions', () => {
  let state = apply(createWorkspace(), 'ADD_ATTACHMENT', {attachment: fileA()});
  state = apply(state, 'SET_DRAFT', {text: '  第一条是什么？  '});
  const next = submit(freeze(state), 'one', {question: '  第一条是什么？  '});
  assert.equal(convo(next).draft, '');
  assert.equal(convo(next).attachments.length, 1);
  assert.equal(convo(next).active.question, '第一条是什么？');
  assert.equal(convo(next).messages.length, 2);
  assert.equal(convo(next).messages[0].text, '第一条是什么？');
  const removed = apply(next, 'REMOVE_ATTACHMENT', {id: 'A'});
  assert.equal(convo(removed).attachments.length, 0);
  assert.equal(answer(removed, 'one').input.attachments[0].id, 'A');
  assert.equal(convo(removed).messages[0].attachments[0].metadata.version, 'v1');
});

test('busy submission preserves the old partial answer and fences every late old callback', () => {
  let state = submit(createWorkspace(), 'old');
  state = apply(state, 'APPEND_ANSWER', {conversationId: 'c-1', runId: 'old', text: '已生成部分'});
  const next = submit(freeze(state), 'new', {question: '改问另一个问题'});
  assert.equal(answer(next, 'old').status, 'stopped');
  assert.equal(answer(next, 'old').text, '已生成部分');
  assert.equal(convo(next).active.runId, 'new');
  for (const type of ['APPEND_ANSWER', 'COMPLETE_ANSWER', 'FAIL_ANSWER']) {
    assert.equal(apply(next, type, {conversationId: 'c-1', runId: 'old', text: '迟到', message: '迟到错误'}), next);
  }
  assert.equal(answer(next, 'new').text, '');
});

test('an empty submit cannot stop an accepted answer; repeated identities cannot duplicate messages', () => {
  const state = submit(createWorkspace());
  assert.equal(submit(state, 'empty', {question: '  '}), state);
  assert.equal(submit(state), state);
  assert.equal(submit(state, 'bad', {userMessageId: 'same', answerMessageId: 'same'}), state);
  assert.equal(convo(state).active.runId, 'r-1');
});

test('stop keeps useful text and ignores completion, failure and text arriving afterwards', () => {
  let state = submit(createWorkspace());
  state = apply(state, 'APPEND_ANSWER', {conversationId: 'c-1', runId: 'r-1', text: '有效'});
  const stopped = apply(freeze(state), 'STOP_ANSWER');
  assert.equal(answer(stopped, 'r-1').text, '有效');
  assert.equal(answer(stopped, 'r-1').status, 'stopped');
  assert.equal(convo(stopped).active, null);
  assert.equal(apply(stopped, 'COMPLETE_ANSWER', {conversationId: 'c-1', runId: 'r-1', suggestions: ['旧建议']}), stopped);
  assert.equal(apply(stopped, 'APPEND_ANSWER', {conversationId: 'c-1', runId: 'r-1', text: '迟到'}), stopped);
});

test('text navigation preserves a background run, its own draft/materials and the event destination', () => {
  let state = apply(createWorkspace(), 'ADD_ATTACHMENT', {attachment: fileA()});
  state = submit(state, 'background');
  state = apply(state, 'SET_DRAFT', {text: '原会话草稿'});
  state = apply(state, 'REQUEST_NEW', {id: 'c-2'});
  assert.equal(state.currentId, 'c-2');
  assert.deepEqual(convo(state).attachments, []);
  assert.equal(convo(state, 'c-1').draft, '原会话草稿');
  state = apply(state, 'APPEND_ANSWER', {conversationId: 'c-1', runId: 'background', text: '背景结果'});
  state = apply(state, 'COMPLETE_ANSWER', {conversationId: 'c-1', runId: 'background', sources: [], suggestions: ['一', '二', '三']});
  assert.equal(convo(state, 'c-2').messages.length, 0);
  assert.equal(answer(state, 'background', 'c-1').status, 'completed');
  assert.equal(answer(state, 'background', 'c-1').text, '背景结果');
  assert.equal(convo(apply(state, 'REQUEST_SELECT', {id: 'c-1'})).attachments[0].id, 'A');
});

test('BI, evidence, image and collapsing remain views of the same live voice conversation', () => {
  let state = submit(apply(createWorkspace(), 'START_VOICE'), 'text', {source: 'text'});
  const source = {title: '示例依据', content: '示例原文'};
  state = apply(state, 'NAVIGATE', {view: 'dashboard'});
  state = apply(state, 'SET_FILTER', {unit: '作业一组'});
  state = apply(state, 'OPEN_EVIDENCE', {source});
  source.content = 'outside mutation';
  assert.equal(state.overlay.source.content, '示例原文');
  state = apply(state, 'CLOSE_OVERLAY');
  state = apply(state, 'OPEN_IMAGE', {attachment: {id: 'photo', kind: 'image'}});
  state = apply(state, 'COLLAPSE_VOICE');
  assert.equal(state.currentId, 'c-1'); assert.equal(state.voice.active, true);
  assert.equal(state.voice.collapsed, true); assert.equal(convo(state).active.runId, 'text');
  assert.equal(answer(state, 'text').input.dashboardUnit, '全部单位');
  assert.equal(state.dashboard.unit, '作业一组');
  state = apply(state, 'NAVIGATE', {view: 'workspace'});
  state = apply(state, 'COLLAPSE_VOICE');
  assert.equal(state.voice.collapsed, false); assert.equal(state.voice.active, false);
  assert.equal(convo(state).active.runId, 'text'); assert.equal(state.overlay, null);
});

test('muting does not cancel an accepted voice question; starting an existing preview does not unmute', () => {
  let state = submit(apply(createWorkspace(), 'START_VOICE'), 'spoken', {source: 'voice'});
  state = apply(state, 'TOGGLE_MIC');
  assert.equal(state.voice.muted, true); assert.equal(convo(state).active.runId, 'spoken');
  state = apply(state, 'START_VOICE'); assert.equal(state.voice.muted, true);
  state = apply(state, 'APPEND_ANSWER', {conversationId: 'c-1', runId: 'spoken', text: '已受理问题的回答'});
  assert.equal(answer(state, 'spoken').text, '已受理问题的回答');
});

test('ending voice stops only the current voice-sourced answer, not an accepted text answer', () => {
  const spoken = submit(apply(createWorkspace(), 'START_VOICE'), 'voice', {source: 'voice'});
  const ended = apply(freeze(spoken), 'END_VOICE');
  assert.equal(ended.voice.active, false); assert.equal(answer(ended, 'voice').status, 'stopped');
  assert.equal(apply(ended, 'APPEND_ANSWER', {conversationId: 'c-1', runId: 'voice', text: '迟到'}), ended);
  const typed = submit(apply(createWorkspace(), 'START_VOICE'), 'text', {source: 'text'});
  const kept = apply(typed, 'END_VOICE');
  assert.equal(convo(kept).active.runId, 'text'); assert.equal(answer(kept, 'text').status, 'streaming');
});

test('cross-conversation voice navigation needs confirmation and cancellation leaves all work intact', () => {
  let state = submit(apply(createWorkspace(), 'START_VOICE'), 'spoken', {source: 'voice'});
  state = apply(state, 'SET_DRAFT', {text: '保留的草稿'});
  const pending = apply(freeze(state), 'REQUEST_NEW', {id: 'c-2'});
  assert.equal(pending.currentId, 'c-1'); assert.equal(pending.voice.active, true);
  assert.deepEqual(pending.pendingNavigation, {type: 'new', id: 'c-2'});
  const cancelled = apply(pending, 'CANCEL_NAVIGATION');
  assert.equal(cancelled.pendingNavigation, null); assert.equal(convo(cancelled).active.runId, 'spoken');
  assert.equal(convo(cancelled).draft, '保留的草稿');
  const confirmed = apply(pending, 'CONFIRM_NAVIGATION');
  assert.equal(confirmed.currentId, 'c-2'); assert.equal(confirmed.voice.active, false);
  assert.equal(answer(confirmed, 'spoken', 'c-1').status, 'stopped');
  assert.equal(convo(confirmed, 'c-1').draft, '保留的草稿');
});

test('confirming voice navigation preserves the old text run and allows it to complete in its own conversation', () => {
  let state = apply(createWorkspace(), 'REQUEST_NEW', {id: 'c-2'});
  state = submit(apply(state, 'START_VOICE'), 'text-in-voice', {source: 'text'});
  state = apply(state, 'REQUEST_SELECT', {id: 'c-1'});
  assert.equal(state.currentId, 'c-2');
  state = apply(state, 'CONFIRM_NAVIGATION');
  assert.equal(state.currentId, 'c-1'); assert.equal(state.voice.active, false);
  state = apply(state, 'COMPLETE_ANSWER', {conversationId: 'c-2', runId: 'text-in-voice', sources: [], suggestions: []});
  assert.equal(answer(state, 'text-in-voice', 'c-2').status, 'completed');
  assert.equal(convo(state).messages.length, 0);
});

test('failure keeps partial answer/error separate and retry uses the original A input despite current B', () => {
  let state = apply(createWorkspace(), 'ADD_ATTACHMENT', {attachment: fileA()});
  state = submit(state, 'first', {source: 'voice', question: '只依据A说明'});
  state = apply(state, 'APPEND_ANSWER', {conversationId: 'c-1', runId: 'first', text: '已有内容'});
  state = apply(state, 'SET_DRAFT', {text: '尚未提交的新问题'});
  state = apply(state, 'FAIL_ANSWER', {conversationId: 'c-1', runId: 'first', message: '预览错误'});
  assert.equal(answer(state, 'first').text, '已有内容'); assert.equal(answer(state, 'first').error, '预览错误');
  const inputSnapshot = answer(state, 'first').input;
  state = apply(state, 'REMOVE_ATTACHMENT', {id: 'A'});
  state = apply(state, 'ADD_ATTACHMENT', {attachment: {id: 'B', name: '资料B'}});
  const retry = submit(freeze(state), 'retry', {source: 'text', question: '不应采纳', inputSnapshot});
  assert.equal(convo(retry).active.question, '只依据A说明');
  assert.equal(convo(retry).active.attachments[0].id, 'A');
  assert.equal(convo(retry).active.source, 'text'); assert.equal(convo(retry).active.input.source, 'voice');
  assert.equal(convo(retry).attachments[0].id, 'B'); assert.equal(convo(retry).draft, '尚未提交的新问题');
  assert.equal(retry.voice.active, false);
});

test('completion copies evidence/suggestions; stop and late errors cannot reverse a completed answer', () => {
  const sources = [{id: 'source', locator: {clause: '示例'}}], suggestions = ['一', '二', '三'];
  const state = apply(submit(createWorkspace()), 'COMPLETE_ANSWER', {conversationId: 'c-1', runId: 'r-1', sources, suggestions});
  sources[0].locator.clause = 'mutated'; suggestions.push('四');
  assert.equal(answer(state, 'r-1').sources[0].locator.clause, '示例');
  assert.equal(answer(state, 'r-1').suggestions.length, 3);
  assert.equal(apply(state, 'STOP_ANSWER'), state);
  assert.equal(apply(state, 'FAIL_ANSWER', {conversationId: 'c-1', runId: 'r-1', message: 'late'}), state);
});

test('current conversation selection enters ordinary workspace while invalid targets leave voice untouched', () => {
  const state = apply(createWorkspace(), 'START_VOICE');
  const same = apply(state, 'REQUEST_SELECT', {id: 'c-1'});
  assert.equal(same.view, 'workspace'); assert.equal(same.voice.active, false);
  assert.equal(apply(state, 'REQUEST_SELECT', {id: 'missing'}), state);
  assert.equal(apply(state, 'NAVIGATE', {view: 'unknown'}), state);
  assert.equal(apply(state, 'APPEND_ANSWER', {conversationId: 'missing', runId: 'late', text: 'x'}), state);
  assert.equal(apply(state, 'UNKNOWN'), state);
});

test('button/view contracts are unique, immutable and cover the actual primary navigation/safety controls', () => {
  const ids = UI_ACTIONS.map(item => item.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ['home', 'workspace', 'voice-fullscreen', 'send', 'stop', 'new-chat', 'select-chat', 'remove-attachment', 'dashboard', 'start-voice',
    'toggle-mic', 'end-voice', 'confirm-navigation', 'cancel-navigation', 'retry']) assert.ok(ids.includes(id), id);
  for (const item of UI_ACTIONS) {
    assert.ok(Object.isFrozen(item));
    for (const field of ['id', 'label', 'effect', 'guard', 'requirement']) assert.ok(item[field], field);
  }
});


test('vision and legacy image kinds bind the original image to the answer', () => {
  for (const kind of ['vision', 'image']) {
    const state = apply(createWorkspace(), 'ADD_ATTACHMENT', {attachment: {id: 'photo', kind: 'image', type: 'image/png'}});
    const next = submit(state, kind, {kind});
    assert.equal(answer(next, kind).attachmentId, 'photo');
    assert.equal(answer(next, kind).input.attachments[0].id, 'photo');
  }
});

test('selecting the current history item returns from BI to ordinary workspace and ends its voice run', () => {
  let state = submit(apply(createWorkspace(), 'START_VOICE'), 'live', {source: 'voice'});
  state = apply(state, 'SET_DRAFT', {text: '保留草稿'});
  state = apply(state, 'NAVIGATE', {view: 'dashboard'});
  const next = apply(freeze(state), 'REQUEST_SELECT', {id: 'c-1'});
  assert.equal(next.view, 'workspace'); assert.equal(next.currentId, 'c-1');
  assert.equal(next.voice.active, false); assert.equal(convo(next).active, null);
  assert.equal(answer(next, 'live').status, 'stopped');
  assert.equal(convo(next).draft, '保留草稿'); assert.equal(next.pendingNavigation, null);
  assert.equal(apply(state, 'REQUEST_NEW', {id: 'c-1'}), state);
});

test('voice navigation closes evidence/image overlays before opening a single confirmation', () => {
  let state = apply(createWorkspace(), 'REQUEST_NEW', {id: 'c-2'});
  state = apply(state, 'START_VOICE');
  const evidence = apply(state, 'OPEN_EVIDENCE', {source: {id: 'source'}});
  const pendingNew = apply(freeze(evidence), 'REQUEST_NEW', {id: 'c-3'});
  assert.equal(pendingNew.overlay, null); assert.deepEqual(pendingNew.pendingNavigation, {type: 'new', id: 'c-3'});
  assert.equal(pendingNew.voice.active, true); assert.equal(pendingNew.currentId, 'c-2');
  const image = apply(state, 'OPEN_IMAGE', {attachment: {id: 'photo'}});
  const pendingSelect = apply(freeze(image), 'REQUEST_SELECT', {id: 'c-1'});
  assert.equal(pendingSelect.overlay, null); assert.deepEqual(pendingSelect.pendingNavigation, {type: 'select', id: 'c-1'});
  const cancelled = apply(pendingSelect, 'CANCEL_NAVIGATION');
  assert.equal(cancelled.overlay, null); assert.equal(cancelled.pendingNavigation, null);
  assert.equal(cancelled.voice.active, true); assert.equal(cancelled.currentId, 'c-2');
});


test('composer send consumes its draft while external new questions may preserve an unrelated draft', () => {
  const state = apply(createWorkspace(), 'SET_DRAFT', {text: '尚未发送的自由问题'});
  const sent = submit(freeze(state), 'composer', {question: '尚未发送的自由问题'});
  assert.equal(convo(sent).draft, '');
  const external = submit(state, 'suggestion', {question: '当前建议问题', preserveDraft: true});
  assert.equal(convo(external).draft, '尚未发送的自由问题');
  assert.equal(convo(external).active.question, '当前建议问题');
  assert.equal(answer(external, 'suggestion').input.question, '当前建议问题');
  assert.equal(convo(external).messages[0].text, '当前建议问题');
});


test('home and ordinary workspace end preview media, fence late events and retain conversation resources', () => {
  for (const view of ['home', 'workspace']) {
    let state = apply(createWorkspace(), 'ADD_ATTACHMENT', {attachment: fileA()});
    state = submit(state, 'completed');
    state = apply(state, 'COMPLETE_ANSWER', {runId: 'completed'});
    state = apply(state, 'START_VOICE', {sessionId: 's1'});
    state = apply(state, 'PLAY_OUTPUT', {messageId: 'a-completed', playbackId: 'p1'});
    state = apply(state, 'ASR_START', {sessionId: 's1', utteranceId: 'u1'});
    state = apply(state, 'ASR_PARTIAL', {sessionId: 's1', utteranceId: 'u1', revision: 1, text: '未说完'});
    state = submit(state, 'spoken', {source: 'voice'});
    state = apply(state, 'APPEND_ANSWER', {runId: 'spoken', text: '有效部分'});
    state = apply(state, 'SET_DRAFT', {text: '保留草稿'});
    state = apply(state, 'SET_DASHBOARD_CONTEXT', {snapshot: {unit: '甲', version: 'v1'}});
    state = apply(state, 'OPEN_HISTORY');
    const withoutDrawer = apply(freeze(state), 'NAVIGATE', {view});
    assert.equal(withoutDrawer.overlay, null); assert.equal(withoutDrawer.voice.active, false);
    state = apply(state, 'REQUEST_NEW', {id: 'c-2'});
    const next = apply(freeze(state), 'NAVIGATE', {view});
    assert.equal(next.view, view); assert.equal(next.currentId, 'c-1');
    assert.equal(next.voice.active, false); assert.equal(next.voice.sessionId, null);
    assert.equal(next.voice.asr.status, 'cancelled'); assert.equal(next.voice.output.status, 'interrupted');
    assert.equal(next.overlay, null); assert.equal(next.pendingNavigation, null);
    assert.equal(convo(next).draft, '保留草稿'); assert.equal(convo(next).attachments[0].id, 'A');
    assert.equal(convo(next).dashboardContext.version, 'v1'); assert.equal(answer(next, 'completed').status, 'completed');
    assert.equal(answer(next, 'spoken').status, 'stopped'); assert.equal(answer(next, 'spoken').text, '有效部分');
    for (const command of [
      {type: 'ASR_FINAL', sessionId: 's1', utteranceId: 'u1', revision: 2, text: '迟到终稿'},
      {type: 'OUTPUT_TICK', messageId: 'a-completed', playbackId: 'p1', offset: 1},
      {type: 'COMPLETE_ANSWER', runId: 'spoken'}, {type: 'NAVIGATE', view: 'voice'}
    ]) assert.equal(reduceWorkspace(next, command), next);
  }
});

test('ordinary navigation retains independent text work; ordinary BI never activates voice', () => {
  for (const view of ['home', 'workspace']) {
    let state = apply(createWorkspace(), 'START_VOICE', {sessionId: 's1'});
    state = submit(state, 'typed', {source: 'text'});
    state = apply(state, 'NAVIGATE', {view});
    assert.equal(state.voice.active, false); assert.equal(convo(state).active.runId, 'typed');
    state = apply(state, 'COMPLETE_ANSWER', {runId: 'typed'});
    assert.equal(answer(state, 'typed').status, 'completed');
    state = apply(state, 'NAVIGATE', {view: 'dashboard'});
    assert.equal(state.view, 'dashboard'); assert.equal(state.voice.active, false); assert.equal(state.voice.sessionId, null);
    state = apply(state, 'CLOSE_DASHBOARD'); assert.equal(state.view, 'workspace');
    assert.equal(apply(state, 'PLAY_OUTPUT', {messageId: 'a-typed', playbackId: 'p1'}), state);
  }
});
