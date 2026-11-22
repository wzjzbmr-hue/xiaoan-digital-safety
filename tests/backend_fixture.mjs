// Isolated browser test server. Never imported by the real app/server.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createApplication} from '../src/server/http.mjs';
const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoan-browser-fixture-'));
const quote = '作业前必须核对设备名称和编号，并按规定履行许可手续。';
const textProvider = {async *stream({messages, signal}) {
  const question = messages.at(-1).content;
  if (question.includes('测试失败')) throw new Error('simulated test failure');
  const cited = messages[0].content.includes(quote);
  const answer = cited ? '按这份资料，' + quote + '[1]' : '本轮围绕“' + question + '”进行测试回答，未使用预制生产答案。';
  const suggestions = ['设备编号不符时如何处理？', '许可手续还需核对什么？', '现场应记录哪些检查信息？', '发现设备名称不一致如何复核？'].filter(text => text !== question).slice(0, 3);
  const metadata = {evidence: cited ? [{source: '1', quote}] : [], suggestions: question.includes('建议失败') ? [] : suggestions};
  for (const part of [answer, '<metadata>' + JSON.stringify(metadata) + '</metadata>'].flatMap(value => value.match(/.{1,6}/gs) ?? [])) {
    await new Promise(resolve => setTimeout(resolve, question.includes('慢速') ? 160 : 5));
    signal.throwIfAborted(); yield part;
  }
}};
const app = createApplication({env: {XIAOAN_DATA_DIR: directory}, textProvider, retrievalProvider: null, testMode: true});
app.server.listen(Number(process.env.TEST_FIXTURE_PORT ?? 4383), '127.0.0.1', () => console.log('Isolated S1 browser fixture: http://127.0.0.1:' + app.server.address().port + '/app/'));
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => { app.close().then(() => { fs.rmSync(directory, {recursive: true, force: true}); process.exit(0); }); });
