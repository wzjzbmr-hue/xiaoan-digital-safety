import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createStore} from '../src/server/store.mjs';
import {createApplication} from '../src/server/http.mjs';
import {createAnswerFilter} from '../src/server/answer-stream.mjs';
import {validateDocument, verifyEvidence} from '../src/server/documents.mjs';
import {createDiagnostics} from '../src/server/diagnostics.mjs';

const quote = '作业前必须核对设备名称和编号，并按规定履行许可手续。';
const sample = '第一章 总则\n第一条 作业要求\n' + quote;
const metadata = '<metadata>' + JSON.stringify({evidence: [{source: '1', quote}], suggestions: ['许可手续应如何核查？', '设备编号不符时如何处理？', '现场还应记录哪些信息？']}) + '</metadata>';
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
function fakeProvider({fail = false, invalidSuggestions = false, slow = false, seen = []} = {}) {
  return {async *stream({messages, signal}) {
    seen.push(messages);
    const text = messages[0].content.includes(quote) ? '应核对名称编号并履行许可手续。[1]' : '这是本轮模型知识回答。';
    for (const part of [text.slice(0, 5), text.slice(5), '<meta', metadata.slice(5)]) {
      if (slow) await pause(40);
      signal.throwIfAborted();
      yield invalidSuggestions ? part.replace('"suggestions":[', '"invalid":[\\') : part;
      if (fail) throw new Error('private upstream error must not leak');
    }
  }};
}
async function fixture(t, textProvider = fakeProvider(), extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoan-s1-'));
  const app = createApplication({env: {XIAOAN_DATA_DIR: dir}, textProvider, retrievalProvider: null, testMode: true, ...extra});
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + app.server.address().port;
  let cookie = '';
  const request = async (route, body, {method, ownerCookie} = {}) => {
    const response = await fetch(base + route, {method: method ?? (body === undefined ? 'GET' : 'POST'), headers: {'Content-Type': 'application/json', Cookie: ownerCookie ?? cookie}, ...(body !== undefined && {body: JSON.stringify(body)})});
    cookie ||= response.headers.get('set-cookie')?.split(';')[0] ?? '';
    return response;
  };
  t.after(async () => { await app.close(); fs.rmSync(dir, {recursive: true, force: true}); });
  const {conversation} = await (await request('/api/conversations', {})).json();
  const route = '/api/conversations/' + conversation.id;
  return {app, base, request, route, dir, get cookie() { return cookie; }};
}
const events = text => text.split('\n\n').filter(part => part.startsWith('data: ')).map(part => JSON.parse(part.slice(6)));

test('Historical evidence recheck uses original sparse IDs, preserves answer and denies other owners', async t => {
  const f = await fixture(t,{async *stream(){yield JSON.stringify({evidence:[{source:'4',quote}],suggestions:[]});}});
  const cid=f.route.split('/').at(-1),owner=f.cookie.split('=')[1];
  const accepted=f.app.store.acceptRun(owner,cid,{question:'原问题',idempotencyKey:'history-source-test'});
  f.app.store.appendRun(owner,accepted.run.id,'原回答[4]');
  f.app.store.completeAnswer(owner,accepted.run.id,{sources:[{id:'4',name:'合成资料',text:quote,context:quote,version:'original-v1',verification:'unverifiable',quotes:[],location:{}}]});
  const route='/api/runs/'+accepted.run.id+'/evidence/verify';
  assert.equal((await f.request(route,{}, {ownerCookie:'xiaoan_owner='+'c'.repeat(64)})).status,404);
  const result=await (await f.request(route,{})).json();
  assert.equal(result.sources[0].id,'4');assert.equal(result.sources[0].quote,quote);
  const restored=f.app.store.getRun(owner,accepted.run.id);
  assert.equal(restored.text,'原回答[4]');assert.equal(restored.status,'completed');
  assert.equal(restored.sources[0].version,'original-v1');
});

test('S1 real HTTP contract persists uploaded context over turns, uses source snapshots and returns three suggestions', async t => {
  const seen = [];
  const f = await fixture(t, fakeProvider({seen}));
  await f.request(f.route, {draft: '不应因外部提交而丢失的草稿'}, {method: 'PATCH'});
  const upload = await (await f.request(f.route + '/resources', {name: '现场要求.md', text: sample})).json();
  assert.equal(upload.resource.state, 'ready');
  for (const [index, question] of ['作业前怎么核查？', '刚才这份资料对许可有什么要求？'].entries()) {
    const response = await f.request(f.route + '/turns', {question, idempotencyKey: 'question-' + index});
    assert.equal(response.headers.get('content-type'), 'text/event-stream; charset=utf-8');
    const stream = events(await response.text());
    assert.equal(stream[0].type, 'accepted');
    assert.ok(stream.some(event => event.type === 'delta'));
    const completed = stream.find(event => event.type === 'answer_done').payload;
    assert.equal(completed.sources[0].quote, quote);
    assert.equal(completed.sources[0].verification, 'verified');
    assert.ok(completed.text.includes('本会话上传资料'));
    assert.equal(stream.find(event => event.type === 'suggestions').payload.suggestions.length, 3);
    assert.deepEqual(stream.map(event => event.seq), stream.map((_, index) => index + 1));
  }
  assert.ok(seen[1][0].content.includes(quote));
  assert.ok(seen[1].some(message => message.role === 'user' && message.content === '作业前怎么核查？'));
  const restored = (await (await f.request(f.route)).json()).conversation;
  assert.equal(restored.resources.length, 1);
  assert.equal(restored.messages.length, 4);
  assert.equal(restored.draft, '不应因外部提交而丢失的草稿');
  assert.equal(restored.activeRunId, null);
  assert.equal(JSON.stringify(restored).includes('manifest'), false);
});

test('S1 HTTP isolates browser ownership and denies private/static design-fixture access', async t => {
  const f = await fixture(t);
  for (const route of [f.route, f.route + '/submissions/not-found']) {
    assert.equal((await f.request(route, undefined, {ownerCookie: 'xiaoan_owner=' + 'b'.repeat(64)})).status, 404);
  }
  for (const route of ['/design/fixtures.mjs', '/.env', '/var/xiaoan.sqlite', '/src/server/http.mjs']) assert.equal((await f.request(route)).status, 404);
  const response = await fetch(f.base + '/api/conversations', {method: 'POST', headers: {'Content-Type': 'application/json', Origin: 'http://untrusted.example'}, body: '{}'});
  assert.equal(response.status, 403);
});

test('S1 idempotency recovers accepted submission without another provider call; changed input conflicts', async t => {
  const seen = [];
  const f = await fixture(t, fakeProvider({seen}));
  const input = {question: '自由问题，没有固定题库', idempotencyKey: 'stable-question'};
  const first = events(await (await f.request(f.route + '/turns', input)).text());
  const second = events(await (await f.request(f.route + '/turns', input)).text());
  assert.equal(first[0].runId, second[0].runId);
  assert.equal(seen.length, 1);
  const lookup = await (await f.request(f.route + '/submissions/stable-question')).json();
  assert.equal(lookup.runId, first[0].runId);
  assert.equal((await f.request(f.route + '/turns', {...input, question: '不同问题'})).status, 409);
});

test('S1 recommendation metadata failure cannot roll back the completed answer', async t => {
  const f = await fixture(t, fakeProvider({invalidSuggestions: true}));
  const stream = events(await (await f.request(f.route + '/turns', {question: '普通自由问题', idempotencyKey: 'invalid-meta'})).text());
  assert.ok(stream.some(event => event.type === 'answer_done'));
  assert.ok(stream.some(event => event.type === 'suggestions_failed'));
  assert.equal(stream.at(-1).payload.status, 'completed');
  const restored = (await (await f.request(f.route)).json()).conversation;
  assert.equal(restored.messages.at(-1).status, 'completed');
  assert.equal(restored.messages.at(-1).suggestionsStatus, 'failed');
  assert.equal(restored.messages.at(-1).text.includes('<meta'), false);
});

test('S1 missing metadata gets one bounded same-run repair; repair failure leaves the real answer intact', async t => {
  for (const repairFails of [false, true]) {
    let calls = 0;
    const f = await fixture(t, {async *stream() {
      calls++;
      if (calls === 1) { yield '这是已经生成的实际正文。'; return; }
      if (repairFails) throw new Error('metadata provider unavailable');
      yield JSON.stringify({evidence: [], suggestions: ['现场检查应记录什么？', '如何核对设备标识？', '检查结果应如何复核？']});
    }});
    const stream = events(await (await f.request(f.route + '/turns', {question: '临时自由问题', idempotencyKey: 'recover-metadata'})).text());
    assert.equal(calls, 2);
    assert.equal(stream.filter(event => event.type === 'accepted').length, 1);
    assert.equal(stream.at(-1).payload.status, 'completed');
    assert.ok(stream.find(event => event.type === 'answer_done').payload.text.includes('已经生成的实际正文'));
    assert.ok(stream.some(event => event.type === (repairFails ? 'suggestions_failed' : 'suggestions')));
  }
});

test('S1 stop wins over late provider data and retry retains original resources after detach/new upload', async t => {
  const seen = [];
  const f = await fixture(t, fakeProvider({slow: true, seen}));
  const resource = (await (await f.request(f.route + '/resources', {name: 'A.md', text: sample})).json()).resource;
  const response = await f.request(f.route + '/turns', {question: '核查原资料', idempotencyKey: 'slow-original'});
  const reader = response.body.getReader(); const decoder = new TextDecoder(); let received = '';
  while (!received.includes('\n\n')) received += decoder.decode((await reader.read()).value, {stream: true});
  const runId = events(received)[0].runId;
  const cancelled = await (await f.request('/api/runs/' + runId + '/cancel', {})).json();
  assert.equal(cancelled.run.status, 'cancelled');
  await reader.cancel();
  await f.request(f.route + '/resources/' + resource.id, undefined, {method: 'DELETE'});
  await f.request(f.route + '/resources', {name: 'B.md', text: '这是新资料，只能后续新轮使用。'});
  const retried = events(await (await f.request(f.route + '/turns', {question: '核查原资料', idempotencyKey: 'retry-original', retryRunId: runId})).text());
  assert.equal(retried.at(-1).payload.status, 'completed');
  assert.ok(JSON.stringify(seen.at(-1)).includes(quote));
  assert.equal(JSON.stringify(seen.at(-1)).includes('这是新资料'), false);
});

test('S1 unconfigured real provider returns unavailable, never a fixture answer', async t => {
  const f = await fixture(t, null);
  const result = await f.request(f.route + '/turns', {question: '任何问题', idempotencyKey: 'no-provider'});
  assert.equal(result.status, 503);
  assert.equal((await result.json()).error.code, 'TEXT_UNAVAILABLE');
});

test('S1 retrieval failure is distinct from no-hit and model answers never claim web search', async t => {
  const f = await fixture(t, fakeProvider(), {retrievalProvider: {search() { throw new Error('offline'); }}, diagnostics: {record() { throw new Error('disk full'); }, healthy: false}});
  const stream = events(await (await f.request(f.route + '/turns', {question: '如何解释设备管理？', idempotencyKey: 'offline-retrieval'})).text());
  assert.ok(stream.some(event => event.type === 'notice' && event.payload.code === 'RETRIEVAL_UNAVAILABLE'));
  const completed = stream.find(event => event.type === 'answer_done').payload;
  assert.equal(completed.provenance.retrievalStatus, 'unavailable');
  assert.equal(completed.provenance.searchedWeb, false);
  assert.ok(completed.text.includes('本次未联网搜索'));
  assert.equal(stream.at(-1).payload.status, 'completed');
});

test('Metadata delimiter is hidden at every split boundary; wrong/paraphrased citations never get verified', () => {
  const source = {title: '真实测试资料', sourceVersion: 'v1', text: quote, locator: {}};
  for (let index = 0; index <= metadata.length; index++) {
    const filter = createAnswerFilter();
    const visible = filter.push('正文[1]' + metadata.slice(0, index)) + filter.push(metadata.slice(index)) + filter.finish().tail;
    assert.equal(visible, '正文[1]');
  }
  assert.equal(verifyEvidence([source], '正文[1]', {evidence: [{source: '1', quote: '核对设备编号履行手续，这是改写。'}]})[0].verification, 'unverifiable');
  assert.deepEqual(verifyEvidence([source], '没有引用', {evidence: [{source: '1', quote}]}), []);
  assert.throws(() => validateDocument({name: 'scan.pdf', text: 'pdf'}), /TXT/);
});

test('Diagnostics enforce private retention/budget and redact keys; storage failure stays a side channel', t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoan-logs-'));
  t.after(() => fs.rmSync(directory, {recursive: true, force: true}));
  const old = path.join(directory, '2020-01-01-000000.jsonl'); fs.writeFileSync(old, 'old'); fs.utimesSync(old, 1, 1);
  const logs = createDiagnostics({directory, secrets: ['private-test-secret'], maxBytes: 500});
  for (let i = 0; i < 8; i++) assert.equal(logs.record('answer', {text: 'private-test-secret' + '文'.repeat(30)}), true);
  const files = fs.readdirSync(directory);
  assert.ok(!files.some(name => name.startsWith('2020')));
  assert.ok(files.reduce((sum, name) => sum + fs.statSync(path.join(directory, name)).size, 0) <= 500);
  assert.equal(files.map(name => fs.readFileSync(path.join(directory, name), 'utf8')).join('').includes('private-test-secret'), false);
  const noDirectory = path.join(directory, 'file'); fs.writeFileSync(noDirectory, 'blocked');
  assert.equal(createDiagnostics({directory: noDirectory}).record('answer', {}), false);
});


test('Uploaded citations retain the quoted second chapter/article and ignore chapter words inside an article title', async () => {
  const {retrieveUploads} = await import('../src/server/documents.mjs');
  const first = '第一章 总则\n第一条 本章条款适用于设备管理\n'.padEnd(1330, '甲');
  const secondQuote = '操作之前应在指定位置完成验电并记录核查结果。';
  const text = first + '\n第二章 现场作业\n第二条 操作前检查\n' + secondQuote + '\n' + '乙'.repeat(1400);
  const sources = retrieveUploads([{id: 'synthetic', version: 'v1', name: '合成资料.md', text}], secondQuote);
  const actual = sources.find(source => source.text.includes(secondQuote));
  assert.ok(actual, 'the direct basis must be retrieved');
  assert.equal(actual.locator.chapter, '第二章 现场作业');
  assert.equal(actual.locator.article, '第二条 操作前检查');
  assert.equal(actual.locator.clause, '');
  const citation = verifyEvidence([actual], '当前回答依据[1]', {evidence: [{source: '1', quote: secondQuote}]})[0];
  assert.equal(citation.verification, 'verified');
  assert.equal(citation.location.chapter, '第二章 现场作业');
  assert.equal(citation.location.article, '第二条 操作前检查');
  assert.ok(citation.context.includes(secondQuote));
  assert.ok(citation.parentText.includes(secondQuote));
  for (const source of sources.filter(source => source.locator.article === '第一条 本章条款适用于设备管理')) {
    assert.equal(source.locator.chapter, '第一章 总则');
    assert.equal(source.locator.clause, '', 'ordinary 条款 text must not become a clause heading');
  }
  const fallback = verifyEvidence([{...actual, context: '不含直接依据的上下文', parentText: '另一个父片段'}],
    '依据[1]', {evidence: [{source: '1', quote: secondQuote}]})[0];
  assert.equal(fallback.context, actual.text); assert.equal(fallback.parentText, '');
});

test('S1 oversized optional metadata cannot fail a valid completed answer or leak metadata into its text', async t => {
  const provider = {async *stream({signal}) {
    signal.throwIfAborted(); yield '这是本轮有效的完整正文。'; yield '<metadata>';
    yield JSON.stringify({suggestions: ['附'.repeat(17000)]}); yield '</metadata>';
  }};
  const f = await fixture(t, provider);
  const stream = events(await (await f.request(f.route + '/turns', {question: '合成普通问题', idempotencyKey: 'oversized-metadata'})).text());
  assert.ok(stream.some(event => event.type === 'answer_done'));
  assert.ok(stream.some(event => event.type === 'suggestions_failed'));
  assert.equal(stream.some(event => event.type === 'error'), false);
  assert.equal(stream.at(-1).payload.status, 'completed');
  const restored = (await (await f.request(f.route)).json()).conversation.messages.at(-1);
  assert.equal(restored.status, 'completed'); assert.equal(restored.suggestionsStatus, 'failed');
  assert.ok(restored.text.startsWith('这是本轮有效的完整正文。'));
  assert.equal(restored.text.includes('<metadata>'), false); assert.equal(restored.text.includes('附附'), false);
});

test('S1 transport disconnect authoritatively stops its accepted run and reusing the key never calls the provider twice', async t => {
  const seen = [], f = await fixture(t, fakeProvider({slow: true, seen}));
  const input = {question: '断流后核对原受理', idempotencyKey: 'disconnected-original'};
  const response = await f.request(f.route + '/turns', input);
  const reader = response.body.getReader(), decoder = new TextDecoder();
  let received = '';
  while (!events(received).some(event => event.type === 'delta')) {
    const next = await reader.read();
    assert.equal(next.done, false);
    received += decoder.decode(next.value, {stream: true});
  }
  const runId = events(received).find(event => event.type === 'accepted').runId;
  await reader.cancel();
  let state;
  for (let attempt = 0; attempt < 20; attempt++) {
    state = await (await f.request('/api/runs/' + runId)).json();
    if (state.run.status !== 'running') break;
    await pause(10);
  }
  assert.equal(state.run.status, 'cancelled');
  assert.ok(state.messages.find(message => message.role === 'assistant').text.length > 0);
  const recovered = events(await (await f.request(f.route + '/turns', input)).text());
  assert.equal(recovered[0].runId, runId); assert.equal(recovered[0].payload.reused, true);
  assert.equal(recovered.at(-1).payload.status, 'cancelled');
  assert.equal(seen.length, 1);
});
