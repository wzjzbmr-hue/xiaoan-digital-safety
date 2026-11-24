import test from 'node:test';import assert from 'node:assert/strict';import {reviewedImageReply} from '../src/server/image-answer.mjs';import {createAnswerFilter} from '../src/server/answer-stream.mjs';
test('image answer and boxes share reviewed findings; no added inferred violation',()=>{
 const findings=[{id:'risk1',label:'鞋类防护性能待核实',text:'鞋类可见，性能不能从外观判断。',classification:'conditional',missingConditions:['现场核验绝缘性能'],evidence:[{sourceId:'2',quote:'进入现场应正确使用劳动防护用品。',verified:true}]}];
 const wire=reviewedImageReply({annotation:{findings}}),filter=createAnswerFilter();filter.push(wire);const r=filter.finish();assert.match(r.answer,/现场核验绝缘性能/);assert.match(r.answer,/待核实/);assert.match(r.answer,/\[2\]/);assert.doesNotMatch(r.answer,/电缆过长|无证|未接地/);assert.deepEqual(r.metadata.evidence,[{source:'2',quote:'进入现场应正确使用劳动防护用品。'}]);
});
test('observation has no invented regulation; optional review failure preserves normal route',()=>{
 assert.equal(reviewedImageReply(null),null);assert.equal(reviewedImageReply({annotation:{findings:[]}}),null);const r=reviewedImageReply({annotation:{findings:[{label:'杂物',text:'可见物品堆放。',classification:'observation',evidence:[],missingConditions:[]}]}});assert.match(r,/未取得直接规程依据/);assert.doesNotMatch(r,/\[\d+\]/);
});
