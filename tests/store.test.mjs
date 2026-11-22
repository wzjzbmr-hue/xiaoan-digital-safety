import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, existsSync, unlinkSync, rmdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createStore, StoreError, STORE_SCHEMA} from '../src/server/store.mjs';

const owner = 'owner-a';
const opened = t => {
  const store = createStore({filename: ':memory:'}); t.after(() => store.close()); return store;
};
const accept = (store, conversationId, key, question = '请解释当前资料', extra = {}) =>
  store.acceptRun(owner, conversationId, {question, idempotencyKey: key, ...extra});
const failure = (code, status = 409) => error => error instanceof StoreError && error.code === code && error.status === status && Boolean(error.userMessage);
const originalText = '第一章 第三条：进入作业区前应完成安全交底。';

test('schema is the executable source and public conversation state never includes resource bodies or run manifests', t => {
  const store = opened(t), convo = store.createConversation(owner);
  assert.ok(STORE_SCHEMA.includes('CREATE TABLE IF NOT EXISTS resources'));
  assert.equal(convo.draft, ''); assert.equal(convo.activeRunId, null);
  const resource = store.addResource(owner, convo.id, {name: '授权样本文档', text: originalText, version: 'v1'});
  const submitted = accept(store, convo.id, 'key');
  assert.equal(submitted.run.status, 'running'); assert.equal(submitted.run.seq, 0);
  assert.equal(submitted.run.manifest.resources[0].text, originalText);
  assert.match(resource.hash, /^[0-9a-f]{64}$/);
  const publicState = store.getConversation(owner, convo.id);
  assert.equal(publicState.resources[0].active, true); assert.equal(publicState.messages.length, 2);
  assert.equal(publicState.activeRunId, submitted.run.id);
  assert.equal(publicState.messages[0].attachments[0].version, 'v1');
  assert.equal(JSON.stringify(publicState).includes(originalText), false);
  assert.equal('manifest' in publicState.messages[1], false);
});

test('owner cookie identities isolate lists, conversations, drafts, resources, submissions and every run mutation', t => {
  const store = opened(t), convo = store.createConversation(owner);
  const resource = store.addResource(owner, convo.id, {name: 'A', text: originalText});
  const {run} = accept(store, convo.id, 'secret-key');
  assert.deepEqual(store.listConversations('owner-b'), []);
  const foreign = [
    () => store.getConversation('owner-b', convo.id), () => store.setDraft('owner-b', convo.id, '窥探'),
    () => store.addResource('owner-b', convo.id, {name: 'B', text: '其他内容'}),
    () => store.removeResource('owner-b', convo.id, resource.id), () => store.getRun('owner-b', run.id),
    () => store.findSubmission('owner-b', convo.id, 'secret-key'),
    () => store.acceptRun('owner-b', convo.id, {question: '其他问题', idempotencyKey: 'other'}),
    () => store.appendRun('owner-b', run.id, '注入'), () => store.completeAnswer('owner-b', run.id, {}),
    () => store.setSuggestions('owner-b', run.id, {}), () => store.finishRun('owner-b', run.id, 'cancelled'),
  ];
  for (const action of foreign) assert.throws(action, failure('NOT_FOUND', 404));
  assert.equal(store.getRun(owner, run.id).text, ''); assert.equal(store.getRun(owner, run.id).status, 'running');
});

test('same idempotency key reuses the original acceptance before reading changed history or current resources', t => {
  const store = opened(t), convo = store.createConversation(owner);
  const a = store.addResource(owner, convo.id, {name: 'A', text: originalText, version: 'v1'});
  const first = accept(store, convo.id, 'same-key');
  store.appendRun(owner, first.run.id, '本轮有效答案');
  store.completeAnswer(owner, first.run.id, {sources: [{id: 's1', sourceVersion: 'v1'}], provenance: 'local'});
  store.removeResource(owner, convo.id, a.id);
  store.addResource(owner, convo.id, {name: 'B', text: '第二份资料', version: 'v2'});
  const reused = accept(store, convo.id, 'same-key', '  请解释当前资料  ');
  assert.equal(reused.reused, true); assert.equal(reused.run.id, first.run.id);
  assert.deepEqual(reused.run.manifest, first.run.manifest);
  assert.equal(reused.run.text, '本轮有效答案'); assert.equal(store.getConversation(owner, convo.id).messages.length, 2);
  assert.throws(() => accept(store, convo.id, 'same-key', '另一个问题'), failure('IDEMPOTENCY_CONFLICT'));
  assert.equal(store.findSubmission(owner, convo.id, 'same-key').id, first.run.id);
  assert.equal(store.findSubmission(owner, convo.id, 'never'), null);
});

test('retry creates a real new run from the original immutable question, material versions and history after A was replaced by B', t => {
  const store = opened(t), convo = store.createConversation(owner);
  const history = accept(store, convo.id, 'history', '先问一个背景问题');
  store.appendRun(owner, history.run.id, '背景信息'); store.completeAnswer(owner, history.run.id, {});
  const a = store.addResource(owner, convo.id, {name: 'A', text: originalText, version: 'v1'});
  const first = accept(store, convo.id, 'original');
  store.appendRun(owner, first.run.id, '保留有效部分'); store.finishRun(owner, first.run.id, 'failed', {code: 'NETWORK', userMessage: '连接中断'});
  store.removeResource(owner, convo.id, a.id);
  store.addResource(owner, convo.id, {name: 'B', text: '不能替代A的新版材料', version: 'v2'});
  const newer = accept(store, convo.id, 'newer', '这是另一个问题');
  store.appendRun(owner, newer.run.id, '不能混入重试的后续历史'); store.completeAnswer(owner, newer.run.id, {});
  const retry = accept(store, convo.id, 'retry', first.run.manifest.question, {retryRunId: first.run.id});
  assert.notEqual(retry.run.id, first.run.id); assert.deepEqual(retry.run.manifest, first.run.manifest);
  assert.equal(retry.run.text, ''); assert.equal(retry.run.manifest.resources[0].text, originalText);
  assert.deepEqual(retry.run.manifest.history.map(item => item.content), ['先问一个背景问题', '背景信息']);
  assert.equal(store.getConversation(owner, convo.id).resources.filter(item => item.active)[0].name, 'B');
  retry.run.manifest.resources[0].text = '外部对象修改';
  assert.equal(store.getRun(owner, retry.run.id).manifest.resources[0].text, originalText);
  assert.throws(() => accept(store, convo.id, 'wrong-retry', '改了问题', {retryRunId: first.run.id}), failure('RETRY_INPUT_MISMATCH'));
  assert.equal(store.getConversation(owner, convo.id).activeRunId, retry.run.id);
});

test('new acceptance atomically cancels only its conversation old run; late updates cannot revive it', t => {
  const store = opened(t), a = store.createConversation(owner), b = store.createConversation(owner);
  const old = accept(store, a.id, 'old'), independent = accept(store, b.id, 'other');
  store.appendRun(owner, old.run.id, '原答案部分');
  const next = accept(store, a.id, 'next', '打断并问新问题');
  assert.equal(next.cancelledRunId, old.run.id); assert.equal(store.getRun(owner, old.run.id).status, 'cancelled');
  assert.equal(store.getRun(owner, old.run.id).text, '原答案部分');
  assert.equal(store.getConversation(owner, a.id).messages.find(item => item.id === old.assistantMessage.id).status, 'stopped');
  for (const change of [() => store.appendRun(owner, old.run.id, '迟到内容'),
    () => store.completeAnswer(owner, old.run.id, {}), () => store.finishRun(owner, old.run.id, 'failed')]) assert.equal(change().changed, false);
  assert.equal(store.getConversation(owner, a.id).activeRunId, next.run.id);
  assert.equal(store.getRun(owner, independent.run.id).status, 'running');
});

test('invalid resources or failed acceptance leave the prior run and draft intact', t => {
  const store = opened(t), convo = store.createConversation(owner), old = accept(store, convo.id, 'old');
  store.setDraft(owner, convo.id, '不能丢的草稿');
  const pending = store.addResource(owner, convo.id, {name: '待处理', text: '', state: 'processing'});
  assert.throws(() => accept(store, convo.id, 'blocked'), failure('RESOURCE_NOT_READY'));
  assert.equal(store.getRun(owner, old.run.id).status, 'running');
  assert.equal(store.getConversation(owner, convo.id).activeRunId, old.run.id);
  assert.equal(store.getConversation(owner, convo.id).draft, '不能丢的草稿');
  store.removeResource(owner, convo.id, pending.id);
  assert.throws(() => accept(store, convo.id, 'empty', '  '), failure('INVALID_INPUT', 400));
  assert.equal(store.getConversation(owner, convo.id).messages.length, 2);
});

test('a database insert failure rolls back cancellation and message creation together', t => {
  let count = 0;
  const ids = ['conversation', 'run-1', 'user-1', 'answer-1', 'run-1', 'user-2', 'answer-2'];
  const store = createStore({filename: ':memory:', id: () => ids[count++]}); t.after(() => store.close());
  const convo = store.createConversation(owner), old = accept(store, convo.id, 'old');
  store.appendRun(owner, old.run.id, '有效内容');
  assert.throws(() => accept(store, convo.id, 'insert-conflict'));
  assert.equal(store.getRun(owner, old.run.id).status, 'running');
  assert.equal(store.getRun(owner, old.run.id).text, '有效内容');
  assert.equal(store.getConversation(owner, convo.id).activeRunId, old.run.id);
  assert.equal(store.getConversation(owner, convo.id).messages.length, 2);
  assert.equal(store.findSubmission(owner, convo.id, 'insert-conflict'), null);
});

test('completion wins once, persists exact sources and suffix, and suggestions fail independently of newer work', t => {
  const store = opened(t), convo = store.createConversation(owner), first = accept(store, convo.id, 'first');
  assert.equal(store.appendRun(owner, first.run.id, '答案').run.seq, 1);
  const sources = [{id: 's1', sourceVersion: 'v1', locator: {chapter: '第一章', article: '第三条'}, quote: '安全交底'}];
  const completed = store.completeAnswer(owner, first.run.id, {sources, provenance: {kind: 'local'}, suffix: '\n来源：本地资料'});
  sources[0].quote = '外部修改';
  assert.equal(completed.changed, true); assert.equal(completed.run.seq, 2); assert.equal(completed.run.status, 'completed');
  assert.equal(completed.run.text, '答案\n来源：本地资料'); assert.equal(store.getRun(owner, first.run.id).sources[0].quote, '安全交底');
  assert.equal(store.getConversation(owner, convo.id).activeRunId, null);
  assert.equal(store.finishRun(owner, first.run.id, 'failed').changed, false);
  assert.equal(store.completeAnswer(owner, first.run.id, {suffix: '不能重复追加'}).changed, false);
  const next = accept(store, convo.id, 'next', '新的问题');
  const suggestions = store.setSuggestions(owner, first.run.id, {suggestions: [], status: 'failed'});
  assert.equal(suggestions.run.status, 'completed'); assert.equal(suggestions.run.suggestionsStatus, 'failed');
  assert.equal(suggestions.run.seq, 3); assert.equal(store.getConversation(owner, convo.id).activeRunId, next.run.id);
  assert.equal(store.setSuggestions(owner, next.run.id, {suggestions: ['不该提早出现'], status: 'ready'}).changed, false);
  const publicAnswer = store.getConversation(owner, convo.id).messages.find(item => item.id === first.assistantMessage.id);
  assert.equal(publicAnswer.status, 'completed'); assert.equal(publicAnswer.suggestionsStatus, 'failed');
});

test('cancelled and failed terminals preserve valid text; no later success, suggestions or failure can change the terminal', t => {
  const store = opened(t), convo = store.createConversation(owner);
  for (const status of ['cancelled', 'failed']) {
    const {run} = accept(store, convo.id, status);
    store.appendRun(owner, run.id, '有效部分');
    const terminal = store.finishRun(owner, run.id, status, {code: 'UPSTREAM_TIMEOUT', userMessage: '服务超时'});
    assert.equal(terminal.changed, true); assert.equal(terminal.run.text, '有效部分');
    assert.equal(terminal.run.status, status); assert.equal(terminal.run.seq, 2);
    assert.equal(store.completeAnswer(owner, run.id, {}).changed, false);
    assert.equal(store.setSuggestions(owner, run.id, {suggestions: ['迟到建议']}).changed, false);
    assert.equal(store.finishRun(owner, run.id, 'failed').changed, false);
    assert.equal(store.getConversation(owner, convo.id).activeRunId, null);
  }
});

test('persistent restart recovers drafts, unbound original versions, completed answers and suggestions, failing only active generations', t => {
  const folder = mkdtempSync(join(tmpdir(), 'xiaoan-store-')), filename = join(folder, 'store.sqlite');
  let store = createStore({filename});
  t.after(() => {
    store.close();
    for (const suffix of ['', '-wal', '-shm']) if (existsSync(filename + suffix)) unlinkSync(filename + suffix);
    rmdirSync(folder);
  });
  const convo = store.createConversation(owner);
  store.addResource(owner, convo.id, {name: 'A', text: originalText, version: 'v1'});
  const done = accept(store, convo.id, 'done'); store.appendRun(owner, done.run.id, '完整答案');
  store.completeAnswer(owner, done.run.id, {sources: [{id: 's1'}], provenance: 'local'});
  store.setSuggestions(owner, done.run.id, {suggestions: ['第一问', '第二问', '第三问'], status: 'ready'});
  const running = accept(store, convo.id, 'running'); store.appendRun(owner, running.run.id, '重启前有效部分');
  store.setDraft(owner, convo.id, '刷新后仍然存在');
  const resourceId = running.run.manifest.resources[0].id;
  store.removeResource(owner, convo.id, resourceId);
  store.close(); store = createStore({filename});
  const restored = store.getConversation(owner, convo.id), interrupted = store.getRun(owner, running.run.id);
  assert.equal(restored.draft, '刷新后仍然存在'); assert.equal(restored.resources[0].active, false);
  assert.equal(restored.activeRunId, null); assert.equal(interrupted.status, 'failed');
  assert.equal(interrupted.error.code, 'server_restarted'); assert.equal(interrupted.text, '重启前有效部分');
  assert.equal(interrupted.seq, 2); assert.equal(interrupted.manifest.resources[0].text, originalText);
  assert.equal(store.findSubmission(owner, convo.id, 'running').id, running.run.id);
  assert.equal(store.getRun(owner, done.run.id).status, 'completed');
  assert.deepEqual(store.getRun(owner, done.run.id).suggestions, ['第一问', '第二问', '第三问']);
  assert.equal(store.getRun(owner, done.run.id).sources[0].id, 's1');
  const retry = accept(store, convo.id, 'restart-retry', interrupted.manifest.question, {retryRunId: interrupted.id});
  assert.deepEqual(retry.run.manifest, interrupted.manifest); assert.equal(retry.run.status, 'running');
});
