import test from 'node:test';
import assert from 'node:assert/strict';
import {renderEvidence} from '../app/source-reader.mjs';
import {locateQuote,verifyEvidence} from '../src/server/documents.mjs';

test('Source tables preserve column values, empty cells and complete highlighted rows in flattened RAG layout',()=>{
  const text='表格说明 |电压档|间距|备注| |档A|1.25|示例| |档B|2.50|| 尾注';
  const quote='|档A|1.25|示例|', start=text.indexOf(quote);
  const html=renderEvidence(text,{text,verification:'verified',quotes:[{text:quote,start,end:start+quote.length}]});
  assert.equal((html.match(/<table /g)||[]).length,1);
  assert.equal((html.match(/<th scope="col"/g)||[]).length,3);
  assert.equal((html.match(/<td>/g)||[]).length,4);
  assert.equal((html.match(/scope="row"/g)||[]).length,2);
  assert.ok(html.includes('<mark>1.25</mark>'));
  assert.ok(html.includes('<mark>档A</mark>'));
  assert.ok(html.includes('<td></td>'));
  assert.ok(html.endsWith(' 尾注'));
});
test('Standard Markdown separator is not a data row; HTML and cell contents remain escaped',()=>{
  const text='|字段|值|\n|---|---|\n|<img src=x onerror=alert(1)>|3|';
  const html=renderEvidence(text,{text,verification:'unverifiable'});
  assert.equal((html.match(/<td>/g)||[]).length,1);
  assert.ok(html.includes('&lt;img'));
  assert.equal(html.includes('<img'),false);
  assert.equal(html.includes('<mark>'),false);
});
test('Transposed table keeps row labels and units; explicit duplicated group/notes become spanning labels, never numeric data',()=>{
  const text='|电压档|档A|档B| |距离（m）|1.25|2.50| |注：合成表格|注：合成表格|注：合成表格|';
  const html=renderEvidence(text,{text,verification:'unverifiable'});
  assert.ok(html.includes('<th scope="row">距离（m）</th><td>1.25</td><td>2.50</td>'));
  assert.equal((html.match(/注：合成表格/g)||[]).length,1);
  assert.ok(html.includes('colspan="3"'));
  const groups='|电压档|间距| |交流线路|交流线路| |档A|1.25| |直流线路|直流线路| |档B|2.50|';
  const groupHtml=renderEvidence(groups,{text:groups});
  assert.equal((groupHtml.match(/scope="rowgroup"/g)||[]).length,2);
  assert.ok(groupHtml.includes('<td>2.50</td>'));
});
test('A headerless fragment never promotes its first numeric data row to column names',()=>{
  const text='|5|1.25| |9|2.50|';
  const html=renderEvidence(text,{text});
  assert.equal(html.includes('<thead>'),false);
  assert.ok(html.includes('未提供可确认的表头'));
  assert.ok(html.includes('<td>5</td><td>1.25</td>'));
});
test('A short table row cannot borrow a value from the following row or invent a column mapping',()=>{
  const text='|名称|数值|备注| |项目A|1.25| |项目B|2.50|样本|';
  const html=renderEvidence(text,{text});
  assert.equal(html.includes('<table'),false);
  assert.ok(html.includes('行列不完整'));
  assert.ok(html.includes(text));
});
test('Whitespace-only quote normalization maps back to actual original characters, preserving sparse citation IDs',()=>{
  const text='第 一条：测试设备应 当核对标识。';
  const quote='第一条：测试设备应当核对标识。';
  const found=locateQuote(text,quote);assert.equal(found.text,text);
  assert.equal(locateQuote(text,'第一条：测试设备不需核对标识。'),null);
  assert.equal(locateQuote('合成数值第一组为1 23，第二组未知','合成数值第一组为12 3，第二组未知'),null);
  const source=verifyEvidence([{citationId:'4',title:'样本',text}], '已引用[4]',{evidence:[{source:'4',quote}]})[0];
  assert.equal(source.id,'4');assert.equal(source.verification,'verified');
  assert.equal(source.quotes[0].text,text);
});
