import test from 'node:test';
import assert from 'node:assert/strict';
import {createFileBIProvider} from '../src/server/bi-provider.mjs';
import {createBIService,biReference} from '../src/server/bi-service.mjs';
import {biIntent} from '../src/shared/bi-contract.mjs';
import {createBIController} from '../app/bi-controller.mjs';
import {renderBIPanel,renderBIMessage} from '../app/bi-view.mjs';
import {createApplication} from '../src/server/http.mjs';
import {createStore} from '../src/server/store.mjs';
const data=()=>({ver:'合成验证集',UNITS:[{n:'甲供电公司',g:'供电单位',m:{1:[1,0,2,3,1.9],3:[0,1,0,1,.6]}},{n:'乙供电公司',g:'供电单位',m:{1:[0,0,1,1,.4]}},{n:'测试施工单位',g:'施工单位',m:{1:[1,0,0,0,1]}}],V:[{m:1,o:'甲供电公司',b:'测试施工单位',i:[['安全帽未正确佩戴','Y'],['缺少监护','Ⅲ']]},{m:3,o:'甲供电公司',b:'测试施工单位',i:[['工作票问题','Ⅱ']]}]});
const provider=d=>createFileBIProvider({data:d||data()}),service=d=>createBIService(provider(d));
const parsed=text=>text.split('\n\n').filter(s=>s.startsWith('data: ')).map(s=>JSON.parse(s.slice(6)));
const suggestions=['当前月度趋势有什么变化？','如何落实整改闭环？','各等级违章如何分布？'];
async function fixture(t,{textProvider={async*stream(){yield '当前数据分析。<metadata>'+JSON.stringify({evidence:[],suggestions})+'</metadata>';}},biProvider=provider()}={}){
 const store=createStore({filename:':memory:'}),app=createApplication({env:{XIAOAN_DATA_DIR:'var/bi-test'},store,textProvider,retrievalProvider:null,biProvider,diagnostics:{healthy:true,record(){},cleanup(){}}});
 await new Promise(r=>app.server.listen(0,'127.0.0.1',r));t.after(()=>app.close());const base='http://127.0.0.1:'+app.server.address().port;let cookie='';
 const req=async(url,body,other)=>{const res=await fetch(base+url,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',Cookie:other||cookie},...(body?{body:JSON.stringify(body)}:{})});cookie||=res.headers.get('set-cookie')?.split(';')[0]||'';return res;};
 const {conversation}=await(await req('/api/conversations',{})).json();return{app,req,path:'/api/conversations/'+conversation.id};
}
test('BI arithmetic separates ledger counts, points, reports and contractor double counting',()=>{
 const s=service().snapshot();assert.equal(s.facts.points,2.9);assert.deepEqual(s.facts.ledgerCounts,[1,1,3,5]);assert.equal(s.facts.ledgerViolations,10);assert.equal(s.facts.severe,5);assert.equal(s.facts.reportSites,2);assert.equal(s.facts.reportItems,3);assert.equal(s.facts.unitCount,2);assert.deepEqual(s.coverage.missingMonths,[2]);assert.equal(Math.round(s.charts.trend.reduce((n,r)=>n+r.value,0)*100)/100,s.facts.points);
 const m=service().snapshot({unitId:s.catalog.units[0].id,month:1});assert.equal(m.facts.points,1.9);assert.equal(m.facts.reportItems,2);assert.equal(m.facts.ledgerViolations,6);
});
test('BI snapshots have exact content identity and reject stale data',()=>{
 const d=data(),svc=service(d),s=svc.snapshot();assert.equal(s.snapshotId,svc.snapshot().snapshotId);assert.notEqual(s.snapshotId,svc.snapshot({chart:'severity'}).snapshotId);d.UNITS[0].m[1][4]=3;assert.notEqual(s.datasetVersion,svc.snapshot().datasetVersion);assert.equal(s.facts.points,2.9);assert.throws(()=>svc.resolve(biReference(s)),{code:'BI_SNAPSHOT_STALE'});
});
test('BI rejects invalid scope, unsupported actions and malformed data',()=>{
 const svc=service();for(const scope of [{unitId:'fake'},{month:2},{month:'1'},{chart:'__proto__'},{bogus:1}])assert.throws(()=>svc.snapshot(scope),{code:'BI_SCOPE_INVALID'});
 assert.throws(()=>svc.resolve({...biReference(svc.snapshot()),action:'delete'}),{code:'BI_REQUEST_INVALID'});const d=data();d.UNITS[0].m[1][4]=NaN;assert.throws(()=>service(d).snapshot(),{code:'BI_DATA_INVALID'});assert.throws(()=>createBIService(null).snapshot(),{code:'BI_UNAVAILABLE'});
});
test('BI intents execute commands but not questions, negations or ambiguous units',()=>{
 assert.deepEqual(biIntent('打开违章记分看板。'),{action:'open',analyze:false});assert.deepEqual(biIntent('退出违章积分看板。',null,{open:true}),{action:'close'});
 const c=service().snapshot().catalog;
 for(const text of ['打开BI看板','请进入看板','打开比爱看板','请帮我打开。违章积分看板。'])assert.equal(biIntent(text,c)?.action,'open');
 for(const text of ['不要打开BI看板','如何打开BI看板？','刚才打开BI看板了吗','为什么显示单位排名'])assert.equal(biIntent(text,c,{open:true}),null);
 assert.equal(biIntent('退出BI看板',c,{open:true}).action,'close');assert.equal(biIntent('退出BI看板',c),null);
 assert.deepEqual(biIntent('只看甲三月的数据',c,{open:true}).scope,{unitId:c.units[0].id,month:3});assert.equal(biIntent('显示单位排名',c,{open:true}).scope.chart,'ranking');assert.equal(biIntent('查看不存在公司',c,{open:true}).action,'unsupported');assert.equal(biIntent('当前哪个单位积分最高？',c,{open:true}),null);
});
test('BI rendering escapes source content and history charts retain their own snapshot',()=>{
 const s=service().snapshot();s.datasetLabel='<img onerror=alert(1)>';const html=renderBIPanel({snapshot:s});assert.ok(!html.includes('<img'));assert.ok(html.includes('&lt;img'));assert.ok(html.includes('缺少2月'));const msg={provenance:{kind:'bi',bi:s}},before=renderBIMessage(msg);service().snapshot({month:1});assert.equal(renderBIMessage(msg),before);assert.ok(before.includes(s.snapshotId.slice(0,12)));
});
test('BI UI controller fences late/cancelled requests and preserves the latest scope',async()=>{
 const pending=[];const ctl=createBIController({request:()=>new Promise(r=>pending.push(r)),conversationId:()=> 'c',onChange(){},onVisibility(){},paint:async()=>{}});
 const open=ctl.open();ctl.close();pending[0]({snapshot:service().snapshot()});await assert.rejects(open,{name:'AbortError'});assert.equal(ctl.state().visible,false);
 const normal=ctl.open();pending[1]({snapshot:service().snapshot()});await normal;const old=ctl.select({month:1}),fresh=ctl.select({month:3});pending[3]({snapshot:service().snapshot({month:3})});await fresh;pending[2]({snapshot:service().snapshot({month:1})});await assert.rejects(old,{name:'AbortError'});assert.equal(ctl.state().snapshot.scope.month,3);
});
test('BI endpoint is owner scoped and provider absence does not block ordinary chat',async t=>{
 const f=await fixture(t,{biProvider:null});assert.equal((await f.req(f.path+'/bi')).status,503);assert.equal((await f.req(f.path+'/bi',null,'xiaoan_owner='+'f'.repeat(64))).status,404);assert.equal(parsed(await(await f.req(f.path+'/turns',{question:'普通问题',idempotencyKey:'ordinary-1'})).text()).at(-1).payload.status,'completed');
});
test('BI analysis freezes server facts, three suggestions and context without trusting client totals',async t=>{
 const seen=[],f=await fixture(t,{textProvider:{async*stream({messages}){seen.push(messages);yield '甲单位积分最高。<metadata>'+JSON.stringify({evidence:[],suggestions})+'</metadata>';}}});
 const {snapshot:s}=await(await f.req(f.path+'/bi')).json();const stream=parsed(await(await f.req(f.path+'/turns',{question:'分析当前看板',idempotencyKey:'bi-analysis-1',bi:biReference(s)})).text());const done=stream.find(e=>e.type==='answer_done').payload;assert.equal(done.provenance.bi.snapshotId,s.snapshotId);assert.equal(done.provenance.bi.facts.points,2.9);assert.ok(done.text.includes('数据依据'));assert.equal(stream.find(e=>e.type==='suggestions').payload.suggestions.length,3);assert.ok(seen[0][0].content.includes(s.snapshotId));
 const restored=await(await f.req(f.path)).json();assert.equal(restored.conversation.biContext.snapshotId,s.snapshotId);assert.equal(restored.conversation.messages.length,2);
 await(await f.req(f.path+'/turns',{question:'继续比较',idempotencyKey:'bi-analysis-2'})).text();assert.ok(seen.at(-1)[0].content.includes(s.snapshotId));
 assert.equal((await f.req(f.path+'/turns',{question:'伪造数据',idempotencyKey:'bi-analysis-3',bi:{...biReference(s),facts:{points:1}}})).status,400);
});
test('BI controls skip model, deduplicate and retry original facts after dataset changes',async t=>{
 const d=data(),f=await fixture(t,{biProvider:provider(d),textProvider:null});const {snapshot:s}=await(await f.req(f.path+'/bi')).json();const request={question:'打开BI看板',idempotencyKey:'bi-control-1',bi:biReference(s,'open')};const first=parsed(await(await f.req(f.path+'/turns',request)).text());assert.ok(first.find(e=>e.type==='answer_done').payload.text.includes('已打开违章积分看板'));const runId=first[0].runId;d.UNITS[0].m[1][4]=20;
 const repeated=parsed(await(await f.req(f.path+'/turns',request)).text());assert.equal(repeated[0].runId,runId);assert.equal(repeated.at(-1).payload.status,'completed');
 const retry=parsed(await(await f.req(f.path+'/turns',{...request,idempotencyKey:'bi-control-retry',retryRunId:runId})).text());assert.equal(retry.find(e=>e.type==='answer_done').payload.provenance.bi.facts.points,2.9);
 assert.equal((await f.req(f.path+'/turns',{...request,idempotencyKey:'bi-control-2'})).status,409);assert.equal((await(await f.req(f.path)).json()).conversation.messages.length,4);
});
