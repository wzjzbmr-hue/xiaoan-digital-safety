import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createTextProvider, createRetrievalProvider, ProviderError, PROVIDER_LIMITS} from '../src/server/providers.mjs';

// Contract-only HTTP substitutes. No listening sockets, real hosts or APIs.
const encoder = new TextEncoder();
const endpoint = 'https://configured-provider.invalid/endpoint';
const input = [{role: 'user', content: '鄂尔多斯现场如何处理？'}];
const event = content => 'data: ' + JSON.stringify({choices: [{delta: {content}}]}) + '\n\n';
const done = 'data: [DONE]\n\n';
const collect = async iterable => { const values = []; for await (const value of iterable) values.push(value); return values; };
const errorCode = code => error => error instanceof ProviderError && error.code === code;
function response(chunks, {type = 'text/event-stream; charset=utf-8', status = 200, close = true, cancel = () => {}} = {}) {
  let index = 0;
  return new Response(new ReadableStream({
    pull(controller) {
      if (index < chunks.length) {
        const chunk = chunks[index++];
        controller.enqueue(typeof chunk === 'string' ? encoder.encode(chunk) : chunk);
      } else if (close) controller.close();
    }, cancel,
  }), {status, headers: {'content-type': type}});
}
const textProvider = (fetchImpl, extra = {}) => createTextProvider({url: endpoint, fetchImpl, timeoutMs: 5000, ...extra});
const retrieval = (fetchImpl, extra = {}) => createRetrievalProvider({url: endpoint, fetchImpl, timeoutMs: 5000, ...extra});
const jsonResponse = value => response([JSON.stringify(value)], {type: 'application/json'});

test('missing configuration is unavailable; local HTTP needs no API key', async () => {
  for (const create of [createTextProvider, createRetrievalProvider]) {
    assert.equal(create(), null);
    assert.equal(create(null), null);
    assert.equal(create({url: '  '}), null);
    assert.throws(() => create({url: 'file:///secret'}), errorCode('INVALID_CONFIG'));
    assert.throws(() => create({url: 'https://user:password@example.invalid'}), errorCode('INVALID_CONFIG'));
    assert.throws(() => create({url: endpoint, timeoutMs: 2_147_483_648}), errorCode('INVALID_CONFIG'));
  }
  let options;
  const provider = createTextProvider({url: 'http://127.0.0.1:12345/chat', fetchImpl: async (url, request) => {
    assert.equal(url, 'http://127.0.0.1:12345/chat'); options = request; return response([done]);
  }});
  assert.deepEqual(await collect(provider.stream({messages: input})), []);
  assert.equal(options.headers.authorization, undefined);
  assert.equal(options.redirect, 'error');
});

test('text request maps configuration and yields only content in upstream order', async () => {
  let requested, networkSignal;
  const provider = textProvider(async (url, options) => {
    requested = {url, ...options}; networkSignal = options.signal;
    return response([
      ': ping\n\ndata: {"choices":[{"delta":{"role":"assistant"}}]}\n\n',
      event('第一段'), event('第二段'),
      'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n',
      'data: {"choices":[],"usage":{"total_tokens":3}}\n\n', done,
    ]);
  }, {apiKey: 'configured-secret', model: 'configured-model'});
  assert.deepEqual(await collect(provider.stream({messages: input})), ['第一段', '第二段']);
  assert.equal(requested.headers.authorization, 'Bearer configured-secret');
  assert.deepEqual(JSON.parse(requested.body), {model: 'configured-model', messages: input, stream: true});
  assert.equal(networkSignal.aborted, true); // Release even after the terminal marker.
});

test('SSE reconstructs byte-split UTF8, CRLF, multiline data and final unterminated line', async () => {
  const body = ': 心跳\r\nevent: message\r\ndata: {"choices":[\r\ndata: {"delta":{"content":"晋语🙂"}}]}\r\n\r\n' +
    event('完成').replaceAll('\n', '\r\n') + 'data: [DONE]';
  const bytes = encoder.encode(body);
  const provider = textProvider(async () => response([...bytes].map(value => Uint8Array.of(value))));
  assert.deepEqual(await collect(provider.stream({messages: input})), ['晋语🙂', '完成']);
});

test('EOF or finish_reason without DONE is failure, retaining already received partial text', async () => {
  const received = [];
  const provider = textProvider(async () => response([event('已接收部分'), 'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n']));
  await assert.rejects(async () => {
    for await (const text of provider.stream({messages: input})) received.push(text);
  }, errorCode('UPSTREAM_PROTOCOL'));
  assert.deepEqual(received, ['已接收部分']);
});

test('invalid JSON, invalid UTF8, unexpected schema and wrong MIME never complete successfully', async t => {
  for (const [name, chunks, type] of [
    ['json', ['data: {broken}\n\n', done], 'text/event-stream'],
    ['utf8', [Uint8Array.of(0xff)], 'text/event-stream'],
    ['truncated utf8', [Uint8Array.of(0xe4, 0xb8)], 'text/event-stream'],
    ['schema', ['data: {"answer":"not a delta"}\n\n', done], 'text/event-stream'],
    ['nonstring', ['data: {"choices":[{"delta":{"content":[]}}]}\n\n', done], 'text/event-stream'],
    ['mime', [JSON.stringify({choices: []})], 'application/json'],
  ]) await t.test(name, async () => {
    const provider = textProvider(async () => response(chunks, {type}));
    await assert.rejects(collect(provider.stream({messages: input})), errorCode('UPSTREAM_PROTOCOL'));
  });
});

test('HTTP, network and in-stream errors expose safe codes without response bodies or secrets', async t => {
  const privateText = 'TOP_SECRET_KEY_PRIVATE_BODY';
  const cases = [
    ['http', async () => response([privateText], {status: 503}), 'UPSTREAM_HTTP'],
    ['network', async () => { throw new Error(endpoint + privateText); }, 'UPSTREAM_NETWORK'],
    ['stream', async () => response(['data: {"error":{"message":"' + privateText + '"}}\n\n']), 'UPSTREAM_REJECTED'],
  ];
  for (const [name, fetchImpl, code] of cases) await t.test(name, async () => {
    const provider = textProvider(fetchImpl, {apiKey: privateText});
    await assert.rejects(collect(provider.stream({messages: input})), error => {
      assert.ok(errorCode(code)(error));
      assert.ok(!String(error.stack).includes(privateText));
      assert.ok(!JSON.stringify(error).includes(privateText));
      assert.ok(!error.message.includes(endpoint));
      if (code === 'UPSTREAM_HTTP') assert.equal(error.status, 503);
      return true;
    });
  });
});

test('already aborted requests do not dispatch HTTP; cancellation interrupts pending headers', async () => {
  const before = new AbortController(); before.abort();
  let calls = 0;
  const unused = textProvider(async () => { calls++; return response([done]); });
  await assert.rejects(collect(unused.stream({messages: input, signal: before.signal})), errorCode('ABORTED'));
  assert.equal(calls, 0);
  const controller = new AbortController();
  let invoked;
  const started = new Promise(resolve => { invoked = resolve; });
  const pending = textProvider(async (url, {signal}) => {
    invoked(); signal.addEventListener('abort', () => { calls++; }, {once: true});
    return new Promise(() => {});
  });
  const task = collect(pending.stream({messages: input, signal: controller.signal}));
  await started; controller.abort();
  await assert.rejects(task, error => errorCode('ABORTED')(error) && error.name === 'AbortError');
  assert.equal(calls, 1);
});

test('abort during body read and breaking the iterator both cancel the stream', async () => {
  let cancelled = 0, upstreamSignal;
  const controller = new AbortController();
  const provider = textProvider(async (url, {signal}) => {
    upstreamSignal = signal;
    return response([event('部分')], {close: false, cancel() { cancelled++; }});
  });
  const iterator = provider.stream({messages: input, signal: controller.signal});
  assert.equal((await iterator.next()).value, '部分');
  const pending = iterator.next(); controller.abort();
  await assert.rejects(pending, errorCode('ABORTED'));
  assert.equal(upstreamSignal.aborted, true);
  assert.equal(cancelled, 1);
  for await (const text of provider.stream({messages: input})) { assert.equal(text, '部分'); break; }
  assert.equal(cancelled, 2);
});

test('an HTTP response arriving after cancellation is closed without being consumed', async () => {
  const controller = new AbortController();
  let returnResponse, dispatch, cancelled = false;
  const dispatched = new Promise(resolve => { dispatch = resolve; });
  const provider = textProvider(async () => {
    dispatch(); return new Promise(resolve => { returnResponse = resolve; });
  });
  const task = collect(provider.stream({messages: input, signal: controller.signal}));
  await dispatched; controller.abort();
  await assert.rejects(task, errorCode('ABORTED'));
  returnResponse(response([], {close: false, cancel() { cancelled = true; }}));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(cancelled, true);
});

test('timeout covers a stalled body after valid partial data and cancels it', async () => {
  let cancelled = false;
  const provider = textProvider(async () => response([event('开头')], {close: false, cancel() { cancelled = true; }}), {timeoutMs: 20});
  const values = [];
  await assert.rejects(async () => { for await (const value of provider.stream({messages: input})) values.push(value); }, errorCode('UPSTREAM_TIMEOUT'));
  assert.deepEqual(values, ['开头']);
  assert.equal(cancelled, true);
});

test('request, SSE event and whole response byte budgets fail without truncating into success', async t => {
  await t.test('request', async () => {
    let calls = 0;
    const provider = textProvider(async () => { calls++; return response([done]); });
    await assert.rejects(collect(provider.stream({messages: [{role: 'user', content: 'x'.repeat(PROVIDER_LIMITS.requestBytes)}]})), errorCode('UPSTREAM_LIMIT'));
    assert.equal(calls, 0);
  });
  await t.test('event', async () => {
    const provider = textProvider(async () => response([event('x'.repeat(PROVIDER_LIMITS.eventBytes)), done]));
    await assert.rejects(collect(provider.stream({messages: input})), errorCode('UPSTREAM_LIMIT'));
  });
  await t.test('response', async () => {
    const frame = ': ' + 'x'.repeat(100_000) + '\n\n';
    const provider = textProvider(async () => response([...Array(45).fill(frame), done]));
    await assert.rejects(collect(provider.stream({messages: input})), errorCode('UPSTREAM_LIMIT'));
  });
});

test('retrieval request and verified fields retain original wording and explicit locations', async () => {
  let request;
  const provider = retrieval(async (url, options) => {
    request = options;
    return jsonResponse({data: {nodes: [{id: 'chunk-1', text: '  <em title="x > y">0.7 米</em>\n不得越界。  ',
      metadata: {doc_id: 'doc-1', doc_name: '专业规程', version: '2026-01', chapter: '第二章', article: '第十条',
        clause: '第一款', section: '安全距离', pages: [12, 13], parent_text: '上文\n  0.7 米\n不得越界。  \n下文'}}]}});
  }, {apiKey: 'server-key', agentId: 'agent-safety'});
  const [source] = await provider.search({query: '安全距离'});
  assert.deepEqual(JSON.parse(request.body), {query: '安全距离', agent_id: 'agent-safety'});
  assert.equal(request.headers.authorization, 'Bearer server-key');
  assert.deepEqual(source, {id: 'chunk-1', sourceId: 'doc-1', sourceVersion: '2026-01', title: '专业规程',
    text: '  0.7 米\n不得越界。  ', parentText: '上文\n  0.7 米\n不得越界。  \n下文',
    locator: {section: '安全距离', chapter: '第二章', article: '第十条', clause: '第一款', pages: [12, 13]}, versionKnown: true});
});

test('unknown versions are explicit text snapshots; headings and page numbers are never guessed', async () => {
  const text = '第三章 第九条 第二款：原文包含这些字，但不代表服务提供了定位。';
  const provider = retrieval(async () => jsonResponse({data: {nodes: [{text, metadata: {doc_name: '资料', version: 'latest',
    parent_text: '不包含该引文的父段'}}]}}));
  const [source] = await provider.search({query: '问题'});
  assert.equal(source.versionKnown, false);
  assert.equal(source.sourceVersion, 'sha256:' + createHash('sha256').update(text).digest('hex'));
  assert.match(source.sourceId, /^snapshot:[a-f0-9]{64}$/);
  assert.equal(source.parentText, null);
  assert.deepEqual(source.locator, {section: null, chapter: null, article: null, clause: null, pages: []});
  const [again] = await provider.search({query: '另一个问题'});
  assert.equal(again.id, source.id);
});

test('canonical sources honor versionKnown=false and only retain an actual containing parent', async () => {
  const provider = retrieval(async () => jsonResponse({data: {nodes: [{id: 'c', sourceId: 'd', sourceVersion: 'opaque-snapshot',
    versionKnown: false, title: '规程', text: 'a < b，<strong>原文</strong>', parentText: '上文 a < b，<b>原文</b> 下文',
    locator: {pages: [0], chapter: '服务提供的章'}}]}}));
  const [source] = await provider.search({query: '问题'});
  assert.equal(source.versionKnown, false);
  assert.equal(source.text, 'a < b，原文');
  assert.equal(source.parentText, '上文 a < b，原文 下文');
  assert.deepEqual(source.locator.pages, [0]); // Do not silently change indexing conventions.
});

test('hier_title is a supplied section path; it does not establish chapter, article or pages', async () => {
  const provider = retrieval(async () => jsonResponse({data: {nodes: [{text: '专业原文',
    metadata: {hier_title: '安全规程 / 总则 / 作业要求'}}]}}));
  const [source] = await provider.search({query: '问题'});
  assert.deepEqual(source.locator, {section: '安全规程 / 总则 / 作业要求', chapter: null, article: null, clause: null, pages: []});
});

test('retrieval passage and document name follow the observed metadata schema, not node summary or section title', async () => {
  const passage = '  <em>实际专业片段</em>\n必须保留完整原文。  ';
  const plain = '  实际专业片段\n必须保留完整原文。  ';
  const provider = retrieval(async () => jsonResponse({data: {nodes: [{id: 'observed-node',
    text: '不同的节点摘要，不应替代实际片段', title: '节点章节标题',
    metadata: {content: passage, doc_name: '专业安全规程文档', doc_id: 'observed-doc',
      title: '第五节 作业条件', hier_title: '专业安全规程 / 第五节 作业条件', page_number: 17}}]}}));
  const [source] = await provider.search({query: '作业要求'});
  assert.equal(source.text, plain);
  assert.equal(source.title, '专业安全规程文档');
  assert.equal(source.sourceId, 'observed-doc');
  assert.equal(source.sourceVersion, 'sha256:' + createHash('sha256').update(plain).digest('hex'));
  assert.equal(source.versionKnown, false);
  assert.deepEqual(source.locator, {section: '专业安全规程 / 第五节 作业条件', chapter: null, article: null, clause: null, pages: [17]});
  assert.equal(source.parentText, null);
});

test('empty or invalid metadata content falls back to node text; supplied document names precede section titles', async () => {
  const provider = retrieval(async () => jsonResponse({data: {nodes: [
    {text: '节点正文一', title: '章节一', metadata: {content: ' \n ', document_name: '文档一', title: '章节标题一'}},
    {text: '节点正文二', metadata: {content: 123, file_name: '文档二.md', title: '章节标题二'}},
  ]}}));
  const sources = await provider.search({query: '问题'});
  assert.deepEqual(sources.map(({text, title}) => ({text, title})), [
    {text: '节点正文一', title: '文档一'}, {text: '节点正文二', title: '文档二.md'},
  ]);
});

test('retrieval no-hit is [], while transport, schema and upstream rejection are errors', async t => {
  assert.deepEqual(await retrieval(async () => jsonResponse({data: {nodes: []}})).search({query: '无命中'}), []);
  for (const [name, fetchImpl, code] of [
    ['http', async () => response(['private upstream body'], {status: 500}), 'UPSTREAM_HTTP'],
    ['network', async () => { throw new Error('private body'); }, 'UPSTREAM_NETWORK'],
    ['schema', async () => jsonResponse({data: {}}), 'UPSTREAM_PROTOCOL'],
    ['node', async () => jsonResponse({data: {nodes: [{id: 'missing-text'}]}}), 'UPSTREAM_PROTOCOL'],
    ['json', async () => response(['{bad'], {type: 'application/json'}), 'UPSTREAM_PROTOCOL'],
    ['rejected', async () => jsonResponse({error: {message: 'private body'}}), 'UPSTREAM_REJECTED'],
  ]) await t.test(name, async () => {
    await assert.rejects(retrieval(fetchImpl).search({query: '问题'}), error => {
      assert.ok(errorCode(code)(error)); assert.ok(!error.message.includes('private')); return true;
    });
  });
});

test('retrieval reconstructs split UTF8 and guards response bytes and source count', async t => {
  await t.test('split UTF8', async () => {
    const bytes = encoder.encode(JSON.stringify({data: {nodes: [{text: '原文🙂'}]}}));
    const provider = retrieval(async () => response([...bytes].map(value => Uint8Array.of(value)), {type: 'application/json'}));
    assert.equal((await provider.search({query: '问题'}))[0].text, '原文🙂');
  });
  await t.test('response bytes', async () => {
    const provider = retrieval(async () => response([' '.repeat(PROVIDER_LIMITS.retrievalResponseBytes + 1)], {type: 'application/json'}));
    await assert.rejects(provider.search({query: '问题'}), errorCode('UPSTREAM_LIMIT'));
  });
  await t.test('source count', async () => {
    const provider = retrieval(async () => jsonResponse({data: {nodes: Array(PROVIDER_LIMITS.sources + 1).fill({text: '原文'})}}));
    await assert.rejects(provider.search({query: '问题'}), errorCode('UPSTREAM_LIMIT'));
  });
});

test('retrieval cancellation and timeout interrupt unfinished bodies without waiting for upstream', async t => {
  await t.test('cancel', async () => {
    const controller = new AbortController();
    let cancelled = false, started;
    const ready = new Promise(resolve => { started = resolve; });
    const provider = retrieval(async () => { started(); return response(['{"data":'], {close: false, cancel() { cancelled = true; }}); });
    const task = provider.search({query: '问题', signal: controller.signal});
    await ready; await new Promise(resolve => setImmediate(resolve)); controller.abort();
    await assert.rejects(task, errorCode('ABORTED'));
    assert.equal(cancelled, true);
  });
  await t.test('timeout', async () => {
    let cancelled = false;
    const provider = retrieval(async () => response([], {close: false, cancel() { cancelled = true; }}), {timeoutMs: 20});
    await assert.rejects(provider.search({query: '问题'}), errorCode('UPSTREAM_TIMEOUT'));
    assert.equal(cancelled, true);
  });
});
