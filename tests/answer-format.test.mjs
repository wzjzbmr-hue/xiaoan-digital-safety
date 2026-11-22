import test from 'node:test';
import assert from 'node:assert/strict';
import {renderAnswer} from '../app/answer-format.mjs';

test('answer presentation escapes executable content and formats only supported text',()=>{
  const html=renderAnswer('### 核查\n**防护要求**\n<img src=x onerror=alert(1)>\n[外部链接](javascript:alert(1))');
  assert.match(html,/<strong>核查<\/strong>/);assert.match(html,/<strong>防护要求<\/strong>/);
  assert.ok(!html.includes('<img'));assert.ok(!html.includes('<a '));assert.match(html,/&lt;img/);
});
test('answer table keeps empty cells and numeric order without interpreting external HTML',()=>{
  const html=renderAnswer('| 项目 | 数值 | 备注 |\n| --- | --- | --- |\n| A | 35 | |\n| B | 110 | **复核** |');
  assert.match(html,/<table/);assert.match(html,/<td>\s*35\s*<\/td><td> <\/td>/);
  assert.ok(html.indexOf('35')<html.indexOf('110'));assert.match(html,/<strong>复核<\/strong>/);
});
