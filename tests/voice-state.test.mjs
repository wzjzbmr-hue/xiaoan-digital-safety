import test from 'node:test';
import assert from 'node:assert/strict';
import {createVoiceState, reduceVoiceState, VOICE_EVENTS, ASR_STATUSES, OUTPUT_STATUSES} from '../src/ui/voice-state.mjs';
import {createWorkspace, currentConversation, reduceWorkspace} from '../src/ui/workspace.mjs';
const freeze = value => { if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); } return value; };
const v = (state, type, command = {}, context = {}) => reduceVoiceState(freeze(state), {type, ...command}, context);
const w = (state, type, command = {}) => reduceWorkspace(freeze(state), {type, ...command});
const start = (sessionId = 's1') => v(createVoiceState(), 'START_VOICE', {sessionId});
const begin = (state, utteranceId = 'u1') => v(state, 'ASR_START', {sessionId: state.sessionId, utteranceId});
const asr = (state, type, extra = {}) => v(state, type, {sessionId: 's1', utteranceId: 'u1', ...extra});
const message = {id: 'm1', role: 'assistant', status: 'completed', text: '示例字幕', chart: {unit: '甲'}, sources: [{id: 'source'}]};
const context = {messages: [message]};
const play = (state, playbackId = 'p1') => v(state, 'PLAY_OUTPUT', {messageId: 'm1', playbackId}, context);
const tick = (state, extra = {}) => v(state, 'OUTPUT_TICK', {messageId: 'm1', playbackId: 'p1', offset: 1, ...extra});
const submit = (state, run = 'r1', extra = {}) => w(state, 'SUBMIT',
  {question: '分析当前范围', runId: run, userMessageId: 'q-' + run, answerMessageId: 'a-' + run, ...extra});
const assistant = state => currentConversation(state).messages.find(m => m.role === 'assistant');

test('voice constants describe preview states; repeat start preserves the session and mute choice', () => {
  assert.deepEqual(ASR_STATUSES, ['idle', 'partial', 'final', 'cancelled']);
  assert.ok(OUTPUT_STATUSES.includes('interrupted')); assert.ok(VOICE_EVENTS.includes('ASR_CONSUME'));
  let state = v(start(), 'TOGGLE_MIC');
  state = v(state, 'START_VOICE', {sessionId: 'must-not-rebind'});
  assert.equal(state.sessionId, 's1'); assert.equal(state.muted, true); assert.equal(state.mode, 'preview');
  assert.equal(begin(state), state);
  const missing = v(createVoiceState(), 'START_VOICE');
  assert.equal(missing.active, true); assert.equal(missing.sessionId, null); assert.equal(begin(missing), missing);
});

test('partial revisions replace the complete sentence; final may correct at the same revision only once', () => {
  let state = asr(begin(start()), 'ASR_PARTIAL', {revision: 1, text: '打开看版'});
  state = asr(state, 'ASR_PARTIAL', {revision: 2, text: '打开看板'});
  assert.equal(state.asr.text, '打开看板');
  assert.equal(asr(state, 'ASR_PARTIAL', {revision: 1, text: '旧字'}), state);
  assert.equal(asr(state, 'ASR_PARTIAL', {revision: 2, text: '重复'}), state);
  assert.equal(asr(state, 'ASR_FINAL', {revision: 1, text: '旧终稿'}), state);
  state = asr(state, 'ASR_FINAL', {revision: 2, text: '请打开看板。'});
  assert.equal(state.asr.status, 'final'); assert.equal(state.asr.text, '请打开看板。');
  assert.equal(asr(state, 'ASR_FINAL', {revision: 3, text: '重复终稿'}), state);
  assert.equal(asr(state, 'ASR_PARTIAL', {revision: 4, text: '终态后临时字'}), state);
});

test('invalid revisions, missing text and foreign identities cannot alter the current sentence', () => {
  const state = begin(start());
  for (const revision of [-1, 0, 1.5, NaN, Infinity, '1']) {
    assert.equal(asr(state, 'ASR_PARTIAL', {revision, text: 'x'}), state);
  }
  assert.equal(asr(state, 'ASR_PARTIAL', {revision: 1}), state);
  assert.equal(asr(state, 'ASR_PARTIAL', {sessionId: 'other', revision: 1, text: 'x'}), state);
  assert.equal(asr(state, 'ASR_FINAL', {utteranceId: 'other', revision: 1, text: 'x'}), state);
});

test('final is consumed once; a pending final cannot be silently replaced by a new start', () => {
  const partial = begin(start()); assert.equal(asr(partial, 'ASR_CONSUME'), partial);
  const final = asr(partial, 'ASR_FINAL', {revision: 1, text: '完整问题'});
  assert.equal(begin(final, 'u2'), final);
  const consumed = asr(final, 'ASR_CONSUME');
  assert.equal(consumed.asr.consumed, true); assert.equal(asr(consumed, 'ASR_CONSUME'), consumed);
  assert.equal(asr(consumed, 'ASR_CANCEL'), consumed);
  const next = begin(consumed, 'u2'); assert.equal(next.asr.utteranceId, 'u2');
  assert.equal(asr(next, 'ASR_CONSUME'), next);
});

test('new utterances fence all old events including late START, without a queue', () => {
  let state = asr(begin(start()), 'ASR_PARTIAL', {revision: 1, text: '未说完'});
  state = begin(state, 'u2');
  assert.equal(state.asr.text, ''); assert.deepEqual(state.seenUtteranceIds, ['u1', 'u2']);
  for (const type of ['ASR_START', 'ASR_PARTIAL', 'ASR_FINAL', 'ASR_CONSUME', 'ASR_CANCEL']) {
    assert.equal(asr(state, type, {revision: 9, text: '旧句迟到'}), state);
  }
});

test('explicit cancel fences a partial or unconsumed final; muting preserves already accepted final work', () => {
  const partial = asr(begin(start()), 'ASR_PARTIAL', {revision: 1, text: '临时'});
  const muted = v(partial, 'TOGGLE_MIC'); assert.equal(muted.asr.status, 'cancelled');
  assert.equal(asr(muted, 'ASR_FINAL', {revision: 2, text: '迟到'}), muted);
  const final = asr(begin(start()), 'ASR_FINAL', {revision: 1, text: '终稿'});
  const cancelled = asr(final, 'ASR_CANCEL'); assert.equal(cancelled.asr.status, 'cancelled');
  assert.equal(asr(cancelled, 'ASR_CONSUME'), cancelled); assert.equal(begin(cancelled, 'u2').asr.utteranceId, 'u2');
  const mutedFinal = v(final, 'TOGGLE_MIC'); assert.equal(mutedFinal.asr.status, 'final');
  assert.equal(asr(mutedFinal, 'ASR_CONSUME').asr.consumed, true);
});

test('ending and restarting resets session-local identities and rejects old-session final/consume', () => {
  const ended = v(begin(start()), 'END_VOICE');
  assert.equal(ended.active, false); assert.equal(ended.sessionId, null);
  assert.equal(ended.asr.status, 'cancelled'); assert.deepEqual(ended.seenUtteranceIds, []);
  assert.equal(asr(ended, 'ASR_FINAL', {revision: 1, text: '迟到'}), ended);
  const fresh = begin(v(ended, 'START_VOICE', {sessionId: 's2'}));
  assert.equal(fresh.sessionId, 's2'); assert.equal(fresh.asr.utteranceId, 'u1');
  assert.equal(asr(fresh, 'ASR_CONSUME'), fresh);
});

test('playback accepts only active current-conversation completed assistants with a new playback identity', () => {
  assert.equal(play(createVoiceState()).output.status, 'idle');
  const state = start();
  for (const bad of [{...message, role: 'user'}, {...message, status: 'streaming'}, {...message, status: 'failed'}]) {
    assert.equal(v(state, 'PLAY_OUTPUT', {messageId: 'm1', playbackId: 'p1'}, {messages: [bad]}), state);
  }
  assert.equal(v(state, 'PLAY_OUTPUT', {messageId: 'foreign', playbackId: 'p1'}, context), state);
  assert.equal(v(state, 'PLAY_OUTPUT', {messageId: 'm1'}, context), state);
  const playing = tick(play(state), {offset: 2});
  assert.equal(v(playing, 'PLAY_OUTPUT', {messageId: 'm1', playbackId: 'p1'}, context), playing);
});

test('pause/resume preserves the timeline; ticks are monotonic, identity-scoped and terminal-safe', () => {
  const playing = tick(play(start()), {offset: 2});
  const paused = v(playing, 'PAUSE_OUTPUT'); assert.equal(paused.output.offset, 2);
  assert.equal(tick(paused, {offset: 3, status: 'completed'}), paused);
  const resumed = v(paused, 'RESUME_OUTPUT'); assert.equal(resumed.output.playbackId, 'p1');
  for (const extra of [{offset: 1}, {offset: NaN}, {offset: Infinity}, {messageId: 'other'}, {playbackId: 'other'}, {status: 'paused'}]) {
    assert.equal(tick(resumed, extra), resumed);
  }
  const completed = tick(resumed, {offset: 4, status: 'completed'});
  assert.equal(completed.output.status, 'completed');
  assert.equal(tick(completed, {offset: 5}), completed);
  assert.equal(v(completed, 'RESUME_OUTPUT'), completed);
});

test('replaying the same message uses a new timeline so an old tick cannot advance it', () => {
  const stopped = v(tick(play(start()), {offset: 2}), 'STOP_OUTPUT');
  assert.equal(stopped.output.status, 'interrupted');
  const replay = play(stopped, 'p2'); assert.equal(replay.output.offset, 0);
  assert.equal(tick(replay, {offset: 50, status: 'completed'}), replay);
  const advanced = tick(replay, {playbackId: 'p2', offset: 1}); assert.equal(advanced.output.offset, 1);
  const listening = begin(advanced); assert.equal(listening.output.status, 'interrupted');
  assert.equal(tick(listening, {playbackId: 'p2', offset: 2}), listening);
});

test('full-screen voice and dashboard transitions keep ASR; ending voice chooses the correct destination', () => {
  let state = w(createWorkspace(), 'START_VOICE', {sessionId: 's1'});
  assert.equal(state.view, 'voice');
  state = w(state, 'ASR_START', {sessionId: 's1', utteranceId: 'u1'});
  state = w(state, 'ASR_PARTIAL', {sessionId: 's1', utteranceId: 'u1', revision: 1, text: '打开看板'});
  assert.equal(state.view, 'voice'); assert.equal(currentConversation(state).messages.length, 0);
  state = w(state, 'NAVIGATE', {view: 'dashboard'}); const asrBefore = state.voice.asr;
  state = w(state, 'CLOSE_DASHBOARD'); assert.equal(state.view, 'voice'); assert.deepEqual(state.voice.asr, asrBefore);
  assert.equal(w(state, 'END_VOICE').view, 'workspace');
  assert.equal(w(w(state, 'NAVIGATE', {view: 'dashboard'}), 'END_VOICE').view, 'dashboard');
  const inactive = createWorkspace(); assert.equal(w(inactive, 'NAVIGATE', {view: 'voice'}), inactive);
});

test('a consumed voice BI command only permits explicit navigation; it does not create an extra question', () => {
  let state = w(createWorkspace(), 'START_VOICE', {sessionId: 's1'});
  state = w(state, 'ASR_START', {sessionId: 's1', utteranceId: 'u1'});
  state = w(state, 'ASR_FINAL', {sessionId: 's1', utteranceId: 'u1', revision: 1, text: '打开BI'});
  state = w(state, 'ASR_CONSUME', {sessionId: 's1', utteranceId: 'u1'});
  const again = w(state, 'ASR_CONSUME', {sessionId: 's1', utteranceId: 'u1'}); assert.equal(again, state);
  state = w(state, 'NAVIGATE', {view: 'dashboard'});
  state = w(state, 'SET_DASHBOARD_CONTEXT', {snapshot: {unit: '甲', version: 'v1'}});
  assert.equal(state.view, 'dashboard'); assert.equal(state.voice.active, true);
  assert.equal(state.voice.asr.consumed, true); assert.equal(currentConversation(state).messages.length, 0);
});

test('rich history playback and nested sources/images do not create runs, alter messages or stop voice', () => {
  let state = submit(createWorkspace());
  const chart = {unit: '甲', rows: [{value: 2}]};
  state = w(state, 'COMPLETE_ANSWER', {conversationId: 'c-1', runId: 'r1', sources: message.sources, suggestions: [], chart});
  chart.rows[0].value = 900;
  state = w(state, 'START_VOICE', {sessionId: 's1'});
  state = w(state, 'PLAY_OUTPUT', {messageId: 'a-r1', playbackId: 'p1'});
  const before = currentConversation(state).messages;
  state = w(state, 'OPEN_HISTORY');
  state = w(state, 'OPEN_EVIDENCE', {source: message.sources[0]}); assert.equal(state.overlay.returnTo, 'history');
  state = w(state, 'OPEN_IMAGE', {attachment: {id: 'image'}}); assert.equal(state.overlay.returnTo, 'history');
  state = w(state, 'CLOSE_OVERLAY'); assert.deepEqual(state.overlay, {type: 'history'});
  state = w(state, 'CLOSE_OVERLAY'); assert.equal(state.overlay, null);
  assert.deepEqual(currentConversation(state).messages, before); assert.equal(currentConversation(state).active, null);
  assert.equal(assistant(state).chart.rows[0].value, 2); assert.equal(state.voice.output.status, 'playing');
  state = submit(state, 'r2'); assert.equal(state.voice.output.status, 'interrupted');
  assert.equal(currentConversation(state).active.runId, 'r2');
});

test('BI snapshots are cloned, frozen in the question and isolated between conversations', () => {
  const snapshot = {unit: '甲', version: 'v1', rows: [{value: 2}]};
  let state = w(createWorkspace(), 'SET_DASHBOARD_CONTEXT', {snapshot}); snapshot.rows[0].value = 500;
  state = submit(state); assert.equal(assistant(state).input.dashboardSnapshot.rows[0].value, 2);
  state = w(state, 'SET_DASHBOARD_CONTEXT', {snapshot: {unit: '甲', version: 'v2'}});
  const originalInput = assistant(state).input; assert.equal(originalInput.dashboardSnapshot.version, 'v1');
  state = w(state, 'REQUEST_NEW', {id: 'c-2'}); assert.equal(currentConversation(state).dashboardContext, null);
  state = submit(state, 'other'); assert.equal(assistant(state).input.dashboardSnapshot, null);
  state = w(state, 'REQUEST_SELECT', {id: 'c-1'});
  assert.equal(currentConversation(state).dashboardContext.version, 'v2');
  state = submit(state, 'explicit', {dashboardSnapshot: {unit: '丙', version: 'v3'}});
  assert.equal(currentConversation(state).active.input.dashboardSnapshot.unit, '丙');
  state = submit(state, 'retry', {inputSnapshot: originalInput, dashboardSnapshot: {unit: '不应使用'}});
  assert.equal(currentConversation(state).active.input.dashboardSnapshot.unit, '甲');
  assert.equal(currentConversation(state).active.input.dashboardSnapshot.version, 'v1');
});


test('accepted speech start stops a streaming voice answer before its late completion can restart output', () => {
  let state = w(createWorkspace(), 'START_VOICE', {sessionId: 's1'});
  state = submit(state, 'old-voice', {source: 'voice'});
  state = w(state, 'APPEND_ANSWER', {conversationId: 'c-1', runId: 'old-voice', text: '有效部分'});
  state = w(state, 'ASR_START', {sessionId: 's1', utteranceId: 'new-utterance'});
  assert.equal(state.voice.asr.status, 'partial');
  assert.equal(currentConversation(state).active, null);
  assert.equal(assistant(state).status, 'stopped'); assert.equal(assistant(state).text, '有效部分');
  const late = w(state, 'COMPLETE_ANSWER', {conversationId: 'c-1', runId: 'old-voice', sources: [], suggestions: []});
  assert.equal(late, state);
  assert.equal(w(late, 'PLAY_OUTPUT', {messageId: 'a-old-voice', playbackId: 'late-play'}), late);
});

test('rejected ASR starts never stop a voice answer, and accepted starts preserve independent text answers', () => {
  const state = submit(w(createWorkspace(), 'START_VOICE', {sessionId: 's1'}), 'voice', {source: 'voice'});
  const foreign = w(state, 'ASR_START', {sessionId: 'other', utteranceId: 'u1'});
  assert.equal(foreign, state); assert.equal(currentConversation(foreign).active.runId, 'voice');
  const muted = w(state, 'TOGGLE_MIC');
  assert.equal(w(muted, 'ASR_START', {sessionId: 's1', utteranceId: 'u1'}), muted);
  assert.equal(currentConversation(muted).active.runId, 'voice');
  let text = submit(w(createWorkspace(), 'START_VOICE', {sessionId: 's1'}), 'text', {source: 'text'});
  text = w(text, 'ASR_START', {sessionId: 's1', utteranceId: 'u1'});
  assert.equal(currentConversation(text).active.runId, 'text'); assert.equal(assistant(text).status, 'streaming');
});


test('ending cancels unconsumed final input and active output without enabling a late consume or resume', () => {
  let state = asr(begin(start()), 'ASR_FINAL', {revision: 1, text: '尚未处理'});
  state = play(state);
  const ended = v(state, 'END_VOICE');
  assert.equal(ended.active, false); assert.equal(ended.sessionId, null);
  assert.equal(ended.asr.status, 'cancelled'); assert.equal(ended.asr.text, '尚未处理');
  assert.equal(ended.output.status, 'interrupted'); assert.equal(asr(ended, 'ASR_CONSUME'), ended);
  assert.equal(v(ended, 'RESUME_OUTPUT'), ended); assert.equal(play(ended, 'p2'), ended);
  assert.equal(tick(ended, {status: 'completed'}), ended);
  const consumed = asr(asr(begin(start()), 'ASR_FINAL', {revision: 1, text: '已经处理'}), 'ASR_CONSUME');
  assert.equal(v(consumed, 'END_VOICE').asr.consumed, true);
});


test('voice BI retains its session while restoring an ordinary BI entry requires END before navigation', () => {
  let state = w(createWorkspace(), 'START_VOICE', {sessionId: 'voice-entry'});
  state = w(state, 'ASR_START', {sessionId: 'voice-entry', utteranceId: 'u1'});
  state = w(state, 'ASR_PARTIAL', {sessionId: 'voice-entry', utteranceId: 'u1', revision: 1, text: '未说完'});
  state = w(state, 'SET_DASHBOARD_CONTEXT', {snapshot: {unit: '甲', version: 'v1'}});
  const voiceBi = w(state, 'NAVIGATE', {view: 'dashboard'});
  assert.equal(voiceBi.voice.active, true); assert.equal(voiceBi.voice.sessionId, 'voice-entry');
  assert.equal(voiceBi.voice.asr.text, '未说完');
  assert.equal(w(voiceBi, 'CLOSE_DASHBOARD').view, 'voice');
  let ordinaryBi = w(voiceBi, 'END_VOICE');
  ordinaryBi = w(ordinaryBi, 'NAVIGATE', {view: 'dashboard'});
  assert.equal(ordinaryBi.view, 'dashboard'); assert.equal(ordinaryBi.voice.active, false);
  assert.equal(ordinaryBi.voice.sessionId, null); assert.equal(ordinaryBi.voice.asr.status, 'cancelled');
  assert.equal(currentConversation(ordinaryBi).dashboardContext.version, 'v1');
  assert.equal(w(ordinaryBi, 'NAVIGATE', {view: 'voice'}), ordinaryBi);
  assert.equal(w(ordinaryBi, 'CLOSE_DASHBOARD').view, 'workspace');
  const fresh = w(ordinaryBi, 'START_VOICE', {sessionId: 'explicit-new-entry'});
  assert.equal(fresh.view, 'voice'); assert.equal(fresh.voice.sessionId, 'explicit-new-entry');
  assert.equal(fresh.voice.asr.status, 'idle');
});
