import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {annotateImage} from '../src/server/image-annotation.mjs';
import {createQwenAnnotationProvider} from '../src/server/annotation-provider.mjs';
import {imageReference,readCaseImage} from '../src/server/image-analysis.mjs';
import {prioritizeFindings} from '../src/shared/image-priority.mjs';
import {qwenBox} from '../src/shared/image-geometry.mjs';
import {renderImageResult} from '../app/image-result.mjs';
import {createApplication} from '../src/server/http.mjs';

const quote='现场作业应正确使用个人防护用品，并检查现场的安全条件。';
const source={title:'合成依据',text:quote,id:'fixture'};
const analysis={image:imageReference('site-worker'),findings:[{text:'合成观察'}]};
const args=()=>({analysis,question:'合成现场问题',runId:'run-test',sources:[source],signal:new AbortController().signal});
const finding=(overrides={})=>({label:'合成风险',text:'可见现场风险，需按适用规程复核。',target:'具体位置',category:'ppe',spatial:'visible',conditions:[],refs:[{sourceId:'1',spanIds:['1:R1']}],box:[100,100,300,300],...overrides});
const provider=rows=>({async review(){return {findings:rows};},async locate({targets}){return {regions:targets.map(t=>({findingId:t.findingId,box:rows[Number(t.findingId.split(':').at(-1))].box===null?null:qwenBox(rows[Number(t.findingId.split(':').at(-1))].box)??[]}))};}});
const parse=s=>s.split('\n\n').filter(x=>x.startsWith('data: ')).map(x=>JSON.parse(x.slice(6)));

test('annotation is optional and binds exact source image, original question and retrieved spans',async()=>{
  assert.equal((await annotateImage(args())).status,'disabled');
  let request;
  const a=await annotateImage({...args(),provider:{...provider([finding()]),async review(x){request=x;return {findings:[finding()]};}}});
  assert.equal(a.status,'located');assert.deepEqual(a.binding,{analysisId:'run-test',imageVersion:analysis.image.version});
  assert.equal(a.image.width,855);assert.equal(a.image.height,639);
  assert.deepEqual(request.image.bytes,await readCaseImage(analysis.image));assert.equal(request.question,'合成现场问题');
  assert.equal(request.sources[0].spans[0].text,quote);
  assert.deepEqual(a.regions[0].box,[.1,.1,.3,.3]);
  assert.equal(a.findings[0].evidence[0].quote,quote);assert.equal(a.findings[0].classification,'supported');
  assert.ok(!JSON.stringify(a).includes('"bytes"'));
});

test('invalid geometry and nonvisual targets never create invented boxes; valid sibling survives',async()=>{
  const a=await annotateImage({...args(),provider:provider([finding({box:[300,200,100,400]}),finding({box:[-1,0,200,400]}),finding({spatial:'non_visual',box:[0,0,900,900]}),finding()])});
  assert.equal(a.findings.length,4);assert.equal(a.regions.length,1);assert.ok(a.issues.includes('INVALID_BOX'));
  assert.equal(a.regions[0].findingId,'run-test:risk:3');
});

test('unknown reference IDs cannot be relabeled as confirmed evidence',async()=>{
  const a=await annotateImage({...args(),provider:provider([finding({refs:[{sourceId:'1',spanIds:['1:R1','fabricated']}]}),finding({refs:[{sourceId:'999',spanIds:['999:R1']}]})])});
  assert.equal(a.findings[0].classification,'conditional');assert.equal(a.findings[0].evidence.length,1);
  assert.equal(a.findings[1].classification,'conditional');assert.equal(a.findings[1].evidence.length,0);
  assert.deepEqual(a.issues,['INVALID_REFERENCE']);
});

test('footwear outline never certifies insulation even if model omitted conditions',async()=>{
  const a=await annotateImage({...args(),provider:provider([finding({label:'未穿绝缘鞋',text:'黑色鞋非绝缘鞋'})])});
  assert.equal(a.findings[0].classification,'conditional');assert.equal(a.findings[0].label,'鞋类防护性能待核实');
  assert.ok(a.findings[0].missingConditions.some(s=>s.includes('不能仅凭外观判定')));assert.equal(a.regions.length,1);
});

test('cabinet identity cannot be inferred as an energized distribution box',async()=>{
  const a=await annotateImage({...args(),provider:provider([finding({label:'电源箱破损',text:'可见电源箱'})])});
  assert.equal(a.findings[0].classification,'conditional');assert.equal(a.findings[0].label,'箱体安全状态待核实');
});

test('semantic review precedes separate positioning and only five selected physical targets are sent',async()=>{
  let reviewed=false,targets;
  const rows=Array.from({length:8},(_,i)=>finding({label:'风险'+i,target:'目标'+i,box:[i*10,10,100+i*10,100]}));
  const a=await annotateImage({...args(),provider:{async review(){reviewed=true;return {findings:rows};},async locate(x){assert.ok(reviewed);targets=x.targets;assert.ok(!('sources' in x));return {regions:targets.map(t=>({findingId:t.findingId,box:[.1,.1,.2,.2]}))};}}});
  assert.equal(targets.length,5);assert.equal(a.findings.length,8);assert.equal(a.regions.length,5);
});

test('late uncooperative locator is discarded immediately on cancellation',async()=>{
  const controller=new AbortController();let entered,release;
  const ready=new Promise(r=>entered=r),pending=new Promise(r=>release=r);
  const work=annotateImage({...args(),signal:controller.signal,provider:{async review(){return {findings:[finding()]};},async locate(){entered();return pending;}}});
  await ready;controller.abort();await assert.rejects(work,{name:'AbortError'});release({regions:[]});
});

test('at most five located findings are selected by grade within the cited record, not certainty',async()=>{
  const items=Array.from({length:8},(_,i)=>({id:String(i),spatial:'visible',classification:'conditional',evidence:i===7?[{verified:true,sourceId:'1',quote:'违章行为:合成高等级行为'}]:[]}));
  const sources=[{id:'1',text:'序号:1\n违章性质:Ⅲ类严重违章\n违章行为:合成低等级行为\n序号:2\n违章性质:Ⅰ类严重违章\n违章行为:合成高等级行为'}];
  const ranked=prioritizeFindings(items,sources,items.map(f=>({findingId:f.id,box:[0,0,.2,.2]})));
  assert.equal(ranked[0].id,'7');assert.equal(ranked[0].severity.rank,1);assert.equal(ranked.filter(f=>f.annotated).length,5);
  assert.equal(ranked.find(f=>f.id==='0').severity.rank,9,'unrelated grade is not borrowed');
});

test('bounded timeout and provider failure retain original observation path',async()=>{
  const a=await annotateImage({...args(),provider:{review:()=>new Promise(()=>{})},timeoutMs:10});
  assert.equal(a.status,'unavailable');assert.deepEqual(a.issues,['TIMEOUT']);assert.equal(a.findings.length,0);
  const b=await annotateImage({...args(),provider:{review:async()=>{throw Error('private-detail');}}});
  assert.deepEqual(b.issues,['ANNOTATION_FAILED']);assert.ok(!JSON.stringify(b).includes('private-detail'));
});

test('cancel races uncooperative review and rejects before late output can be used',async()=>{
  const controller=new AbortController();let release,entered;
  const ready=new Promise(r=>entered=r),pending=new Promise(r=>release=r);
  const result=annotateImage({...args(),signal:controller.signal,provider:{async review(){entered();return pending;}}});
  await ready;controller.abort();await assert.rejects(result,{name:'AbortError'});release({findings:[finding()]});
});

test('stale current-run guard rejects otherwise valid late positions',async()=>{
  let current=true;
  const a=await annotateImage({...args(),isCurrent:()=>current,provider:{async review(){current=false;return {findings:[finding()]};}}});
  assert.equal(a.status,'stale');assert.equal(a.regions.length,0);
});

test('renderer requires original run and image bindings, escapes labels, and uses versioned original',async()=>{
  const a=await annotateImage({...args(),provider:provider([finding({label:'<script>风险</script>',conditions:['需核实']})])});
  const message={id:'msg',runId:'run-test',provenance:{imageAnalysis:{...analysis,annotation:a}}};
  const html=renderImageResult(message);
  assert.match(html,/class="evidence-region"/);assert.match(html,/data-tone="risk"/);assert.match(html,/查看标注大图/);
  assert.ok(html.includes(analysis.image.url));assert.ok(!html.includes('<script>'));assert.ok(html.includes('＊'));
  assert.equal(renderImageResult({...message,runId:'other'}),'');
  assert.equal(renderImageResult({id:'old'}),'');
  a.image.url='https://attacker.invalid/pixel';assert.equal(renderImageResult(message),'');
});

test('grounding adapter uses its independent nonstreaming protocol and rejects truncated result',async()=>{
  let wire;
  const adapter=createQwenAnnotationProvider({url:'http://localhost/annotation',apiKey:'synthetic-key',model:'synthetic',fetchImpl:async(_,request)=>{wire=JSON.parse(request.body);return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({findings:[]})}}]});}});
  const out=await adapter.review({image:{bytes:Buffer.from('test')},question:'q',observations:[],sources:[],signal:new AbortController().signal});
  assert.deepEqual(out,{findings:[]});assert.equal(wire.stream,false);assert.equal(wire.enable_thinking,false);
  assert.match(wire.messages[1].content[0].image_url.url,/^data:image\/png;base64,/);
  const locator=createQwenAnnotationProvider({url:'http://localhost/annotation',model:'synthetic',fetchImpl:async(_,request)=>{wire=JSON.parse(request.body);return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({regions:[{findingId:'f',box:[100,200,300,400]}]})}}]});}});
  assert.deepEqual(await locator.locate({image:{bytes:Buffer.from('x'),width:855,height:639},targets:[{findingId:'f',target:'物理目标'}],signal:new AbortController().signal}),{regions:[{findingId:'f',box:[.1,.2,.3,.4]}]});
  const locationInput=JSON.parse(wire.messages[1].content[1].text);assert.equal(locationInput.originalWidth,855);assert.ok(!('sources' in locationInput));
  assert.throws(()=>createQwenAnnotationProvider({url:'http://public.invalid/',model:'synthetic'}));
  const bad=createQwenAnnotationProvider({url:'http://localhost/annotation',model:'synthetic',fetchImpl:async()=>Response.json({choices:[{finish_reason:'length',message:{content:'{}'}}]})});
  await assert.rejects(bad.review({image:{bytes:Buffer.from('x')},signal:new AbortController().signal}),/INCOMPLETE/);
});

async function fixture(t,annotationProvider){
  const directory=await mkdtemp(path.join(os.tmpdir(),'xiaoan-annotation-'));
  const app=createApplication({env:{XIAOAN_DATA_DIR:directory},testMode:true,annotationProvider,
    visionProvider:{async inspect(){return {summary:'合成现场',observations:[{text:'合成可见事实',certainty:'visible'}],uncertainties:[],query:'现场防护'};}},
    retrievalProvider:{async search(){return [source];}},
    textProvider:{async *stream(){yield quote+'[1]<metadata>'+JSON.stringify({evidence:[{source:'1',quote}],suggestions:['防护如何检查？','现场风险如何处理？','怎样确认适用条件？']})+'</metadata>';}}
  });
  await new Promise(r=>app.server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+app.server.address().port;let cookie='';
  t.after(async()=>{await app.close();assert.equal(path.dirname(directory),path.resolve(os.tmpdir()));assert.ok(path.basename(directory).startsWith('xiaoan-annotation-'));await rm(directory,{recursive:true,force:true});});
  const call=async(route,body)=>{const r=await fetch(base+route,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json',Cookie:cookie},...(body===undefined?{}:{body:JSON.stringify(body)})});cookie ||=r.headers.get('set-cookie')?.split(';')[0]??'';return r;};
  const id=(await(await call('/api/conversations',{})).json()).conversation.id;
  return {call,base,id,route:'/api/conversations/'+id+'/turns'};
}

test('actual SSE includes current annotation; same-key/history reads do not regenerate; fresh run does',async t=>{
  let calls=0;const f=await fixture(t,{...provider([finding()]),async review(){calls++;return {findings:[finding()]};}});
  const input={question:'施工图片问题',imageCaseId:'site-worker',idempotencyKey:'annotation-first'};
  const events=parse(await(await f.call(f.route,input)).text()),answer=events.find(e=>e.type==='answer_done').payload;
  assert.equal(events.at(-1).payload.status,'completed');assert.equal(answer.provenance.imageAnalysis.annotation.regions.length,1);
  await(await f.call(f.route,input)).text();assert.equal(calls,1);
  const history=(await(await f.call('/api/conversations/'+f.id)).json()).conversation;
  const message=history.messages.find(m=>m.role==='assistant');assert.equal(message.runId,events[0].runId);assert.match(renderImageResult(message),/evidence-region/);
  assert.equal((await fetch(f.base+'/api/conversations/'+f.id)).status,404,'separate owner cannot read snapshots');
  await(await f.call(f.route,{...input,idempotencyKey:'annotation-second'})).text();assert.equal(calls,2);
});

test('grounding outage does not block text response and ordinary text never invokes grounding',async t=>{
  let calls=0;const f=await fixture(t,{async review(){calls++;throw Error('synthetic outage');}});
  const events=parse(await(await f.call(f.route,{question:'施工图片问题',imageCaseId:'site-worker',idempotencyKey:'annotation-outage'})).text());
  const answer=events.find(e=>e.type==='answer_done').payload;assert.equal(events.at(-1).payload.status,'completed');
  assert.equal(answer.provenance.imageAnalysis.annotation.status,'unavailable');assert.equal(answer.provenance.imageAnalysis.findings[0].text,'合成可见事实');
  await(await f.call('/api/conversations',{})).json();
  const ordinary=(await(await f.call('/api/conversations',{})).json()).conversation.id;
  await(await f.call('/api/conversations/'+ordinary+'/turns',{question:'普通问题',idempotencyKey:'ordinary-text'})).text();assert.equal(calls,1);
});
