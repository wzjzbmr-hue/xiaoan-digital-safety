import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createApplication} from '../src/server/http.mjs';
import {createVisionProvider,createTextProvider} from '../src/server/providers.mjs';
import {imageReference,readCaseImage} from '../src/server/image-analysis.mjs';
import {IMAGE_CASE,STARTERS,imageCaseUrl} from '../src/shared/demo-cases.mjs';
import {createStore} from '../src/server/store.mjs';
import {buildMessages} from '../src/server/answer-stream.mjs';

const observation={summary:'合成测试现场',observations:[{text:'可见测试人员及防护用品',certainty:'visible'}],uncertainties:['无法判断设备带电状态'],query:'现场劳动防护要求'};
test('model history excludes application attribution without altering stored messages or user content',()=>{
  const footer='\n\n依据来源：本地知识库。本次未联网搜索。';
  const manifest={question:'继续',history:[{role:'user',content:'请解释'+footer},{role:'assistant',content:'原回答[1]'+footer+footer}]};
  const input=buildMessages(manifest,[],'ok');
  assert.equal(input[1].content,manifest.history[0].content);assert.equal(input[2].content,'原回答[1]');
  assert.equal(manifest.history[1].content,'原回答[1]'+footer+footer);
});
const quote='现场作业应正确使用个人防护用品，并按规定履行安全确认手续。';
const textProvider={async *stream(){yield quote+'[1]<metadata>'+JSON.stringify({evidence:[{source:'1',quote}],suggestions:['怎样确认防护用品？','需要检查哪些作业条件？','现场发现风险如何处理？']})+'</metadata>';}};
const parse=s=>s.split('\n\n').filter(x=>x.startsWith('data: ')).map(x=>JSON.parse(x.slice(6)));
async function fixture(t,{visionProvider={async inspect(){return observation;}},onSearch=()=>{},...options}={}) {
  const directory=await mkdtemp(path.join(os.tmpdir(),'xiaoan-image-case-'));
  const app=createApplication({env:{XIAOAN_DATA_DIR:directory},testMode:true,textProvider,visionProvider,retrievalProvider:{async search(x){onSearch(x);return [{title:'合成测试依据',text:quote,id:'test',sourceVersion:'fixture',sourceId:'fixture'}];}},...options});
  await new Promise(r=>app.server.listen(0,'127.0.0.1',r));let cookie='';const base='http://127.0.0.1:'+app.server.address().port;
  t.after(async()=>{await app.close();assert.equal(path.dirname(directory),path.resolve(os.tmpdir()));assert.ok(path.basename(directory).startsWith('xiaoan-image-case-'));await rm(directory,{recursive:true,force:true});});
  const call=async(route,body)=>{const r=await fetch(base+route,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json',Cookie:cookie},...(body!==undefined&&{body:JSON.stringify(body)})});cookie ||=r.headers.get('set-cookie')?.split(';')[0]??'';return r;};
  const c=await(await call('/api/conversations',{})).json();return {app,call,id:c.conversation.id,route:'/api/conversations/'+c.conversation.id+'/turns'};
}
test('case asset is the exact requested PNG and versioned URL rejects substitutions',async t=>{
  const f=await fixture(t),image=await f.call(imageCaseUrl(IMAGE_CASE));assert.equal(image.status,200);assert.match(image.headers.get('content-type'),/image\/png/);
  assert.equal(createHash('sha256').update(Buffer.from(await image.arrayBuffer())).digest('hex'),IMAGE_CASE.version);
  assert.equal((await f.call('/api/cases/site-worker/image?version=wrong')).status,404);
  await assert.rejects(readCaseImage({...imageReference(IMAGE_CASE.id),version:'changed'}),e=>e.code==='IMAGE_VERSION_UNAVAILABLE');
});
test('one real run binds image, observations, retrieval and citations; followup and refresh retain image',async t=>{
  const seen=[];let calls=0;
  const f=await fixture(t,{visionProvider:{async inspect(x){calls++;seen.push(x);return observation;}},onSearch:x=>seen.push(x)});
  const input={question:IMAGE_CASE.question,imageCaseId:IMAGE_CASE.id,idempotencyKey:'image-case-one'};
  const events=parse(await(await f.call(f.route,input)).text()),answer=events.find(e=>e.type==='answer_done').payload;
  assert.equal(events.at(-1).payload.status,'completed');assert.equal(events[0].payload.userMessage.attachments[0].version,IMAGE_CASE.version);
  assert.equal(createHash('sha256').update(seen[0].image.bytes).digest('hex'),IMAGE_CASE.version);assert.equal(seen[0].question,IMAGE_CASE.question);
  assert.match(seen[1].query,/现场劳动防护要求/);assert.equal(answer.sources[0].verification,'verified');assert.equal(answer.provenance.imageAnalysis.image.version,IMAGE_CASE.version);assert.ok(answer.provenance.imageAnalysis.findings[0].id.startsWith(events[0].runId));assert.equal(answer.provenance.imageAnalysis.findings[0].bbox,null);
  await(await f.call(f.route,input)).text();assert.equal(calls,1,'same-key recovery must not re-analyze');
  const next=parse(await(await f.call(f.route,{question:'图中的防护用品应如何检查？',idempotencyKey:'image-case-next'})).text());assert.equal(calls,2);assert.equal(next[0].payload.userMessage.attachments[0].version,IMAGE_CASE.version);
  const c=await(await f.call('/api/conversations/'+f.id)).json();assert.equal(c.conversation.messages.filter(m=>m.role==='user').length,2);assert.equal(c.conversation.messages[0].attachments[0].url,imageCaseUrl(IMAGE_CASE));
});
test('image snapshot survives SQLite restart and retries keep the original image',async t=>{
  const directory=await mkdtemp(path.join(os.tmpdir(),'xiaoan-image-case-')),filename=path.join(directory,'state.sqlite');
  let store=createStore({filename});
  t.after(async()=>{store.close();assert.equal(path.dirname(directory),path.resolve(os.tmpdir()));await rm(directory,{recursive:true,force:true});});
  const c=store.createConversation('owner');const image=imageReference(IMAGE_CASE.id);
  const accepted=store.acceptRun('owner',c.id,{question:'图片问题',idempotencyKey:'image-persist-one',image});store.finishRun('owner',accepted.run.id,'failed');store.close();
  store=createStore({filename});
  assert.deepEqual(store.getRun('owner',accepted.run.id).manifest.image,image);
  const next=store.acceptRun('owner',c.id,{question:'继续问这张图',idempotencyKey:'image-persist-next'});assert.deepEqual(next.run.manifest.image,image);
  const retried=store.acceptRun('owner',c.id,{question:'图片问题',idempotencyKey:'image-persist-retry',retryRunId:accepted.run.id});assert.deepEqual(retried.run.manifest.image,image);assert.equal(retried.userMessage.attachments[0].version,image.version);
});
test('vision outage is explicit, never answered as image-free text; normal text remains available',async t=>{
  const f=await fixture(t,{visionProvider:null});const status=await(await f.call('/api/status')).json();assert.equal(status.capabilities.vision,false);
  const r=await f.call(f.route,{question:IMAGE_CASE.question,imageCaseId:IMAGE_CASE.id,idempotencyKey:'missing-vision'});assert.equal(r.status,503);assert.equal((await r.json()).error.code,'VISION_UNAVAILABLE');
  const e=parse(await(await f.call(f.route,{question:'普通文字问题',idempotencyKey:'normal-text-one'})).text());assert.equal(e.at(-1).payload.status,'completed');
});
test('cancel during uncooperative vision fences late observations before retrieval/generation',async t=>{
  let release,searches=0;const blocked=new Promise(r=>release=r);
  const f=await fixture(t,{visionProvider:{async inspect(){await blocked;return observation;}},onSearch:()=>searches++});
  const response=await f.call(f.route,{question:IMAGE_CASE.question,imageCaseId:IMAGE_CASE.id,idempotencyKey:'cancel-image-one'}),reader=response.body.getReader();const first=new TextDecoder().decode((await reader.read()).value);const accepted=parse(first)[0];assert.equal(accepted.type,'accepted');
  await f.call('/api/runs/'+accepted.runId+'/cancel',{});release();let remaining='';while(true){const n=await reader.read();if(n.done)break;remaining+=new TextDecoder().decode(n.value);}
  assert.equal(searches,0);assert.equal(parse(remaining).at(-1).payload.status,'cancelled');assert.ok(!remaining.includes('answer_done'));
});
test('image and question are part of idempotent intent; retry cannot add an image to a text run',async t=>{
  const f=await fixture(t);const x={question:'同一个问题',idempotencyKey:'image-intent-one'};const e=parse(await(await f.call(f.route,x)).text());
  const conflict=await f.call(f.route,{...x,imageCaseId:IMAGE_CASE.id});assert.equal(conflict.status,409);
  const retry=await f.call(f.route,{...x,idempotencyKey:'image-retry-one',retryRunId:e[0].runId,imageCaseId:IMAGE_CASE.id});assert.equal(retry.status,409);
});
test('vision adapter sends original bytes through its own port and preserves text-only validation',async()=>{
  const bytes=await readCaseImage(imageReference(IMAGE_CASE.id));let wire;
  const provider=createVisionProvider({url:'http://localhost:9999/vision',model:'vision-test',enableThinking:false,fetchImpl:async(_,request)=>{wire=JSON.parse(request.body);const out='data: '+JSON.stringify({choices:[{delta:{content:JSON.stringify(observation)}}]})+'\n\ndata: [DONE]\n\n';return new Response(out,{headers:{'content-type':'text/event-stream'}});}});
  assert.deepEqual(await provider.inspect({image:{mimeType:'image/png',bytes},question:'图中可见什么？'}),observation);
  const content=wire.messages.at(-1).content;assert.equal(content[0].image_url.url,'data:image/png;base64,'+bytes.toString('base64'));assert.equal(wire.model,'vision-test');assert.equal(wire.enable_thinking,false);
  const plain=createTextProvider({url:'http://localhost:9999/text',fetchImpl:()=>{throw Error('must not fetch');}});await assert.rejects(async()=>{for await(const ignored of plain.stream({messages:[{role:'user',content}]}))void ignored;},e=>e.code==='INVALID_INPUT');
});

test('vision rejects malformed structured observations and untyped provider options',async()=>{
  assert.throws(()=>createVisionProvider({url:'http://localhost/vision',enableThinking:'false'}),e=>e.code==='INVALID_CONFIG');
  const bytes=await readCaseImage(imageReference(IMAGE_CASE.id));
  for(const value of [null,[],{...observation,observations:[{text:'不可验证',certainty:'certain'}]}]) {
    const provider=createVisionProvider({url:'http://localhost/vision',fetchImpl:async()=>new Response('data: '+JSON.stringify({choices:[{delta:{content:JSON.stringify(value)}}]})+'\n\ndata: [DONE]\n\n')});
    await assert.rejects(provider.inspect({image:{mimeType:'image/png',bytes},question:'现场问题'}),e=>e.code==='UPSTREAM_PROTOCOL');
  }
});
test('starter questions and ordinary questions use the same model-generated recommendations',async t=>{
  const f=await fixture(t);const s=STARTERS[0];assert.ok(STARTERS.every(item=>!('answer' in item)&&!('suggestions' in item)));
  const events=parse(await(await f.call(f.route,{question:s.question,idempotencyKey:'curated-questions'})).text());
  assert.deepEqual(events.find(e=>e.type==='suggestions').payload.suggestions,['怎样确认防护用品？','需要检查哪些作业条件？','现场发现风险如何处理？']);
  const next=parse(await(await f.call(f.route,{question:'其他自由主题',idempotencyKey:'ordinary-question'})).text());assert.deepEqual(next.find(e=>e.type==='suggestions').payload.suggestions,events.find(e=>e.type==='suggestions').payload.suggestions);
});
