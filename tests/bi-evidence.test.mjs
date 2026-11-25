import test from 'node:test';
import assert from 'node:assert/strict';
import {selectBIEvidenceCharts,renderBIMessage,renderBIPanel} from '../app/bi-view.mjs';
import {createBIService} from '../src/server/bi-service.mjs';
import {createFileBIProvider} from '../src/server/bi-provider.mjs';
const data=()=>({ver:'synthetic evidence selection',UNITS:[{n:'甲供电公司',g:'供电单位',m:{1:[1,2,3,4,5],3:[0,1,2,3,2]}},{n:'乙供电公司',g:'供电单位',m:{1:[0,0,1,2,1]}}],V:[]});
const snapshot=(scope={})=>createBIService(createFileBIProvider({data:data()})).snapshot(scope);
const message=s=>({runId:'run-original',provenance:{kind:'bi',bi:s}});

test('unit points questions use ranking even while the dashboard displays trend',()=>{
 const s=snapshot();for(const q of ['当前范围哪个单位违章积分最高？','请按单位积分排名','单位积分最低的是谁？'])assert.deepEqual(selectBIEvidenceCharts(q,s),['ranking']);
 const html=renderBIMessage(message(s),{question:'哪个单位违章积分最高？'});assert.match(html,/data-bi-chart="ranking"/);assert.doesNotMatch(html,/data-bi-chart="trend"/);assert.match(renderBIPanel({snapshot:s}),/data-bi-chart="trend"/);assert.equal(s.scope.chart,'trend');
});
test('grade distribution uses grade counts; only actual monthly points questions use trend',()=>{
 const s=snapshot();assert.deepEqual(selectBIEvidenceCharts('当前范围各类违章数量如何分布？',s),['severity']);assert.deepEqual(selectBIEvidenceCharts('各等级严重违章占比如何？',s),['severity']);
 for(const q of ['哪个月积分最高？','每个月积分有什么变化？','请分析月度趋势','积分趋势有什么变化？'])assert.deepEqual(selectBIEvidenceCharts(q,s),['trend']);
 assert.deepEqual(selectBIEvidenceCharts('3月哪个单位积分最高？',s),['ranking']);
});
test('general advice and unsupported metrics never get an unrelated default chart',()=>{
 const s=snapshot();for(const q of ['分析当前看板的数据，指出主要风险和改进建议','下一步如何整改？','工作负责人有哪些职责？','各单位违章数量排名','哪个单位违章最多？','每个月违章次数如何变化？','工作票和安全帽等违章行为类型如何分布？'])assert.deepEqual(selectBIEvidenceCharts(q,s),[],q);
 const html=renderBIMessage(message(s),{question:'如何改进管理？'});assert.doesNotMatch(html,/<figure/);assert.match(html,/<details><summary>核对统计口径与数值/);assert.ok(html.includes(s.snapshotId.slice(0,12)));
});
test('explicit current-chart reference uses the original snapshot, not a later live tab',()=>{
 const original=snapshot(),m=message(original);const before=renderBIMessage(m,{question:'这个图表说明什么？'});const later=snapshot({chart:'severity',month:1});assert.notEqual(original.snapshotId,later.snapshotId);assert.equal(renderBIMessage(m,{question:'这个图表说明什么？'}),before);assert.match(before,/data-bi-chart="trend"/);
});
test('negative clauses and missing original questions do not recreate default evidence',()=>{
 const s=snapshot();assert.deepEqual(selectBIEvidenceCharts('不要月度趋势，只看各等级违章分布',s),['severity']);assert.deepEqual(selectBIEvidenceCharts('单位排名不需要展示',s),[]);assert.deepEqual(selectBIEvidenceCharts('',s),[]);assert.doesNotMatch(renderBIMessage(message(s)),/<figure/);
});
test('multiple expressly requested views remain in the same immutable data scope',()=>{
 const s=snapshot({month:1}),before=JSON.stringify(s);assert.deepEqual(selectBIEvidenceCharts('比较单位积分排名和各等级违章分布',s),['ranking','severity']);const html=renderBIMessage(message(s),{question:'比较单位积分排名和各等级违章分布'});assert.equal((html.match(/<figure/g)||[]).length,2);assert.ok(html.includes(s.snapshotId));assert.equal(JSON.stringify(s),before);
});
test('BI control receipts and unavailable chart series do not create charts',()=>{
 const s=snapshot();assert.equal(renderBIMessage({provenance:{kind:'bi-control',bi:s}},{question:'显示单位排名'}),'');assert.deepEqual(selectBIEvidenceCharts('单位积分排名',{...s,charts:{trend:s.charts.trend}}),[]);
});
