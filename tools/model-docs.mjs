import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { createWorkspace, currentConversation, reduceWorkspace, UI_ACTIONS, UI_VIEWS } from '../src/ui/workspace.mjs';
import { VOICE_EVENTS, ASR_STATUSES, OUTPUT_STATUSES } from '../src/ui/voice-state.mjs';
import { voiceIntent } from '../design/voice-preview.mjs';
import { restorePresentation } from '../design/navigation.mjs';
import { dashboardSnapshot } from '../design/fixtures.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const step = (state, type, extra = {}) => reduceWorkspace(state, { type, ...extra });
const clone = value => structuredClone(value);
const fence = String.fromCharCode(96).repeat(3);
const safe = value => String(value).replaceAll('|', '\\|').replaceAll('\n', ' ');
const row = values => '| ' + values.map(safe).join(' | ') + ' |';
const table = (heads, rows) => [row(heads), row(heads.map(() => '---')), ...rows.map(row)].join('\n');
const modelBlock = source => fence + 'mermaid\n' + source.trim() + '\n' + fence;
const shape = value => Array.isArray(value) ? { type: 'array', itemExamples: value.map(shape) } : value && typeof value === 'object'
  ? { type: 'object', fields: Object.fromEntries(Object.entries(value).map(([key, child]) => [key, shape(child)])) }
  : { type: value === null ? 'null' : typeof value };

const initial = createWorkspace();
assert.equal(initial.view, 'home');
assert.equal(initial.voice.active, false);
const start = state => step(state, 'START_VOICE', { sessionId: 'model-session' });
const voice = start(initial);
const board = step(initial, 'NAVIGATE', { view: 'dashboard' });
const voiceBoard = step(voice, 'NAVIGATE', { view: 'dashboard' });
const exampleSource = { id: 'model-source', name: '结构投影用示例', quote: '示例，非业务依据' };
const exampleImage = { id: 'model-image', name: '结构投影用图片', kind: 'image', preview: true };
const states = {
  O: { label: '首页欢迎页 无媒体会话', value: initial },
  W: { label: '文字工作台 无媒体会话', value: step(initial, 'NAVIGATE', { view: 'workspace' }) },
  B: { label: '普通BI 无人物', value: board },
  V: { label: '全屏语音预览', value: voice },
  BV: { label: '语音内BI 人物小窗与底条', value: voiceBoard },
  H: { label: '同会话富历史', value: step(voice, 'OPEN_HISTORY') },
  N: { label: '等待明确切换确认', value: step(voiceBoard, 'REQUEST_NEW', { id: 'model-new' }) },
};
states.E = { label: '历史上的原文详情', value: step(states.H.value, 'OPEN_EVIDENCE', { source: exampleSource }) };
states.I = { label: '历史上的图片详情', value: step(states.H.value, 'OPEN_IMAGE', { attachment: exampleImage }) };
function presentation(state) {
  return JSON.stringify({ view: state.view, voice: state.voice.active, collapsed: state.voice.collapsed,
    overlay: state.overlay?.type ?? null, returnTo: state.overlay?.returnTo ?? null, confirm: Boolean(state.pendingNavigation) });
}
const navigationSpecs = [
  ['O','W','NAVIGATE',{view:'workspace'},'进入文字工作台 不启媒体','main'],
  ['W','O','NAVIGATE',{view:'home'},'点击小安工作台回首页','main'],
  ['O','B','NAVIGATE',{view:'dashboard'},'首页进普通BI 不启人物','main'],
  ['W','B','NAVIGATE',{view:'dashboard'},'文字入口进普通BI','main'],
  ['B','W','CLOSE_DASHBOARD',{},'退出普通BI','main'],
  ['O','V','START_VOICE',{sessionId:'model-session'},'显式点击全屏语音','main'],
  ['W','V','START_VOICE',{sessionId:'model-session'},'显式进入全屏语音','main'],
  ['B','V','START_VOICE',{sessionId:'model-session'},'显式进入人物语音','main'],
  ['V','BV','NAVIGATE',{view:'dashboard'},'当前语音内打开BI 保session','media'],
  ['BV','V','CLOSE_DASHBOARD',{},'退出语音内BI 回原舞台','media'],
  ['V','W','NAVIGATE',{view:'workspace'},'回文字 结束媒体会话','media'],
  ['BV','W','NAVIGATE',{view:'workspace'},'回文字 结束人物小窗','media'],
  ['V','O','NAVIGATE',{view:'home'},'回首页 结束媒体会话','media'],
  ['BV','O','NAVIGATE',{view:'home'},'回首页 结束人物小窗','media'],
  ['BV','N','REQUEST_NEW',{id:'model-new'},'跨会话请求','media'],
  ['N','BV','CANCEL_NAVIGATION',{},'留在当前语音会话','media'],
  ['N','W','CONFIRM_NAVIGATION',{},'结束语音并新建','media'],
  ['V','W','END_VOICE',{},'明确结束语音 回文字','media'],
  ['BV','B','END_VOICE',{},'结束语音 保普通BI','media'],
  ['V','H','OPEN_HISTORY',{},'打开完整历史','history'],
  ['H','E','OPEN_EVIDENCE',{source:exampleSource},'查看本条原文','history'],
  ['E','H','CLOSE_OVERLAY',{},'详情返回历史','history'],
  ['H','I','OPEN_IMAGE',{attachment:exampleImage},'查看本条图片','history'],
  ['I','H','CLOSE_OVERLAY',{},'图片返回历史','history'],
  ['H','V','CLOSE_OVERLAY',{},'历史返回语音舞台','history'],
];
const probes = navigationSpecs.map(([from,to,command,payload,label,group]) => {
  const result = step(states[from].value, command, payload);
  assert.equal(presentation(result), presentation(states[to].value), command + ' no longer matches navigation model');
  if (!['CONFIRM_NAVIGATION','END_VOICE'].includes(command)) {
    assert.equal(result.currentId, states[from].value.currentId);
    if (states[from].value.voice.active && result.voice.active) assert.equal(result.voice.sessionId, states[from].value.voice.sessionId);
  }
  return {from,to,command,label,group};
});
function navigationGraph(group) {
  const chosen = probes.filter(probe => probe.group === group);
  const ids = new Set(chosen.flatMap(probe => [probe.from, probe.to]));
  return ['flowchart LR', ...[...ids].map(id => '  ' + id + '["' + states[id].label + '"]'),
    ...chosen.map(probe => '  ' + probe.from + ' -->|' + probe.label + '| ' + probe.to)].join('\n') + '\n';
}

function submit(state, suffix, extra = {}) {
  return step(state, 'SUBMIT', {question:'模型投影问题',runId:'run-'+suffix,userMessageId:'user-'+suffix,
    answerMessageId:'answer-'+suffix,...extra});
}
const submitted = submit(states.W.value, 'shape');
const answerStates = {
  streaming: submitted,
  completed: step(submitted,'COMPLETE_ANSWER',{runId:'run-shape',suggestions:['一','二','三'],sources:[]}),
  stopped: step(submitted,'STOP_ANSWER'),
  failed: step(submitted,'FAIL_ANSWER',{runId:'run-shape',message:'结构投影'}),
};
for (const [name,sample] of Object.entries(answerStates)) assert.equal(currentConversation(sample).messages.at(-1).status,name);

const voiceProbes = [];
function voiceSummary(state) {
  return {view:state.view,currentId:state.currentId,active:state.voice.active,sessionId:state.voice.sessionId,
    muted:state.voice.muted,asr:clone(state.voice.asr),output:clone(state.voice.output),
    messageCount:currentConversation(state).messages.length,activeRun:currentConversation(state).active?.runId ?? null};
}
function observe(id,domain,before,type,payload,condition,verify) {
  const after = step(before,type,payload);
  verify(after,before);
  voiceProbes.push({id,domain,command:type,condition,changed:after!==before,before:voiceSummary(before),after:voiceSummary(after)});
  return after;
}
const asrIdentity = {sessionId:'model-session',utteranceId:'utt-1'};
let a = observe('ASR-01','asr',voice,'ASR_START',asrIdentity,'活动、未静音、当前session、新且未见过的utt；没有待消费终稿',s=>assert.equal(s.voice.asr.status,'partial'));
a = observe('ASR-02','asr',a,'ASR_PARTIAL',{...asrIdentity,revision:1,text:'打开'},'当前utt，整数revision严格递增；只修订字幕',s=>{assert.equal(s.voice.asr.text,'打开');assert.equal(s.view,'voice');assert.equal(currentConversation(s).messages.length,0);});
a = observe('ASR-03','asr',a,'ASR_PARTIAL',{...asrIdentity,revision:2,text:'打开BI看板'},'整句替换而非追加；partial即使已像指令也不触发BI',s=>{assert.equal(s.voice.asr.text,'打开BI看板');assert.equal(s.view,'voice');});
observe('ASR-04','asr',a,'ASR_PARTIAL',{...asrIdentity,revision:1,text:'旧字'},'较旧revision拒绝',(s,b)=>assert.equal(s,b));
const oldPartial = a;
a = observe('ASR-05','asr',a,'ASR_FINAL',{...asrIdentity,revision:2,text:'打开BI看板'},'当前utt的final revision可等于最新partial；只形成终稿',s=>{assert.equal(s.voice.asr.status,'final');assert.equal(s.voice.asr.consumed,false);assert.equal(s.view,'voice');});
observe('ASR-06','asr',a,'ASR_START',{sessionId:'model-session',utteranceId:'utt-blocked'},'前句final未消费，禁止新START静默覆盖',(s,b)=>assert.equal(s,b));
a = observe('ASR-07','asr',a,'ASR_CONSUME',asrIdentity,'当前session/utt、final且尚未消费；只成功一次',s=>assert.equal(s.voice.asr.consumed,true));
observe('ASR-08','asr',a,'ASR_CONSUME',asrIdentity,'重复消费拒绝',(s,b)=>assert.equal(s,b));
const finalIntent = voiceIntent(a.voice.asr.text);
assert.equal(finalIntent,'open-bi');
const snapshot = dashboardSnapshot('全部单位');
let biAfterFinal = step(a,'SET_DASHBOARD_CONTEXT',{snapshot});
biAfterFinal = step(biAfterFinal,'NAVIGATE',{view:'dashboard'});
assert.equal(biAfterFinal.voice.sessionId,'model-session');
assert.equal(currentConversation(biAfterFinal).messages.length,0);
assert.equal(step(biAfterFinal,'CLOSE_DASHBOARD').view,'voice');
const consumed = a;
a = observe('ASR-09','asr',a,'ASR_START',{sessionId:'model-session',utteranceId:'utt-2'},'前句已消费，新未见过utt覆盖临时槽位；旧utt不再当前',s=>assert.equal(s.voice.asr.utteranceId,'utt-2'));
observe('ASR-10','asr',a,'ASR_FINAL',{...asrIdentity,revision:9,text:'迟到终稿'},'旧utt终稿不能改新utt',(s,b)=>assert.equal(s,b));
observe('ASR-11','asr',a,'ASR_START',asrIdentity,'seenUtteranceIds阻止迟到旧START复活',(s,b)=>assert.equal(s,b));
a = observe('ASR-12','asr',a,'TOGGLE_MIC',{},'静音取消当前partial，不取消已受理业务',s=>{assert.equal(s.voice.asr.status,'cancelled');assert.equal(s.voice.muted,true);});
observe('ASR-13','asr',a,'ASR_START',{sessionId:'model-session',utteranceId:'utt-muted'},'静音期间不接新句',(s,b)=>assert.equal(s,b));
a = step(a,'TOGGLE_MIC');
a = observe('ASR-14','asr',a,'ASR_START',{sessionId:'model-session',utteranceId:'utt-3'},'重新开麦后仅新utt可开始',s=>assert.equal(s.voice.asr.status,'partial'));
a = step(a,'ASR_FINAL',{sessionId:'model-session',utteranceId:'utt-3',revision:1,text:'请再说明'});
a = observe('ASR-15','asr',a,'ASR_CANCEL',{sessionId:'model-session',utteranceId:'utt-3'},'未消费final可明确取消',s=>assert.equal(s.voice.asr.status,'cancelled'));
const ended = observe('ASR-16','asr',oldPartial,'END_VOICE',{},'结束清session/seen，当前partial取消，后续回调无效',s=>{assert.equal(s.voice.sessionId,null);assert.deepEqual(s.voice.seenUtteranceIds,[]);assert.equal(s.voice.asr.status,'cancelled');});
observe('ASR-17','asr',ended,'ASR_FINAL',{...asrIdentity,revision:9,text:'结束后迟到'},'活动session已无，拒绝旧final',(s,b)=>assert.equal(s,b));
const finalMuted = step(step(oldPartial,'ASR_FINAL',{...asrIdentity,revision:2,text:'终稿'}),'TOGGLE_MIC');
observe('ASR-18','asr',finalMuted,'ASR_CONSUME',asrIdentity,'静音不撤销此前已有终稿；消费与业务受理仍是不同事实',s=>assert.equal(s.voice.asr.consumed,true));
const sourceVoiceRun = step(submit(voice,'voice-owned',{source:'voice'}),'APPEND_ANSWER',{runId:'run-voice-owned',text:'已显示部分'});
observe('ASR-19','asr',sourceVoiceRun,'ASR_START',{sessionId:'wrong-session',utteranceId:'bad'},'未通过START guard不停止已有voice run',(s,b)=>assert.equal(s,b));
observe('ASR-20','asr',sourceVoiceRun,'ASR_START',{sessionId:'model-session',utteranceId:'barge'},'有效新句打断本语音来源旧run，保部分且不误杀新句',s=>{assert.equal(currentConversation(s).active,null);assert.equal(currentConversation(s).messages.at(-1).status,'stopped');assert.equal(s.voice.asr.utteranceId,'barge');});
const textRun = submit(voice,'text-owned');
observe('ASR-21','asr',textRun,'ASR_START',{sessionId:'model-session',utteranceId:'text-barge'},'独立文字run不被新ASR句连坐取消',s=>assert.equal(currentConversation(s).active.runId,'run-text-owned'));
observe('ASR-22','asr',finalMuted,'END_VOICE',{},'结束语音取消尚未消费的final，不再接旧输入',s=>{assert.equal(s.voice.asr.status,'cancelled');assert.equal(s.voice.sessionId,null);});

let outputReady = submit(voice,'output');
outputReady = step(outputReady,'APPEND_ANSWER',{runId:'run-output',text:'示例完整回答'});
outputReady = step(outputReady,'COMPLETE_ANSWER',{runId:'run-output',sources:[exampleSource],suggestions:['一','二','三']});
const messageCount = currentConversation(outputReady).messages.length;
let o = observe('OUT-01','output',outputReady,'PLAY_OUTPUT',{messageId:'answer-output',playbackId:'pb-1'},'仅活动语音、当前会话completed assistant、新playbackId',s=>{assert.equal(s.voice.output.status,'playing');assert.equal(currentConversation(s).messages.length,messageCount);assert.equal(currentConversation(s).active,null);});
o = observe('OUT-02','output',o,'OUTPUT_TICK',{messageId:'answer-output',playbackId:'pb-1',offset:2},'messageId+playbackId匹配、playing、有限非递减offset',s=>assert.equal(s.voice.output.offset,2));
o = observe('OUT-03','output',o,'PAUSE_OUTPUT',{},'playing才能暂停',s=>assert.equal(s.voice.output.status,'paused'));
observe('OUT-04','output',o,'OUTPUT_TICK',{messageId:'answer-output',playbackId:'pb-1',offset:3},'暂停期间tick不能推进',(s,b)=>assert.equal(s,b));
o = observe('OUT-05','output',o,'RESUME_OUTPUT',{},'paused恢复同一字幕时间线',s=>assert.equal(s.voice.output.status,'playing'));
o = observe('OUT-06','output',o,'OUTPUT_TICK',{messageId:'answer-output',playbackId:'pb-1',offset:6,status:'completed'},'预演控制器推进到文本末尾；只表示字幕时间线结束',s=>assert.equal(s.voice.output.status,'completed'));
o = observe('OUT-07','output',o,'PLAY_OUTPUT',{messageId:'answer-output',playbackId:'pb-2'},'同一完成回答重播也必须新playbackId；不新建QA',s=>{assert.equal(s.voice.output.offset,0);assert.equal(currentConversation(s).messages.length,messageCount);});
observe('OUT-08','output',o,'OUTPUT_TICK',{messageId:'answer-output',playbackId:'pb-1',offset:6,status:'completed'},'同message的上一次播放旧tick无效',(s,b)=>assert.equal(s,b));
o = observe('OUT-09','output',o,'STOP_OUTPUT',{},'先中断当前字幕时间线，不改回答',s=>assert.equal(s.voice.output.status,'interrupted'));
observe('OUT-10','output',o,'OUTPUT_TICK',{messageId:'answer-output',playbackId:'pb-2',offset:5},'已中断时间线不复活',(s,b)=>assert.equal(s,b));
observe('OUT-11','output',step(outputReady,'END_VOICE'),'PLAY_OUTPUT',{messageId:'answer-output',playbackId:'inactive'},'未活动时PLAY拒绝；普通历史回放不得隐式START',(s,b)=>assert.equal(s,b));
observe('OUT-12','output',outputReady,'PLAY_OUTPUT',{messageId:'user-output',playbackId:'user-message'},'用户消息不能当assistant回答播放',(s,b)=>assert.equal(s,b));
const outputPlaying = step(outputReady,'PLAY_OUTPUT',{messageId:'answer-output',playbackId:'pb-interrupt'});
observe('OUT-13','output',outputPlaying,'ASR_START',{sessionId:'model-session',utteranceId:'out-barge'},'有效新句先中断旧字幕，保留新utt',s=>assert.equal(s.voice.output.status,'interrupted'));
observe('OUT-14','output',outputPlaying,'SUBMIT',{question:'新问题',runId:'run-next',userMessageId:'user-next',answerMessageId:'answer-next'},'新的有效问题中断旧字幕；这是显式新轮而非重播副作用',s=>assert.equal(s.voice.output.status,'interrupted'));
observe('OUT-15','output',step(outputPlaying,'PAUSE_OUTPUT'),'END_VOICE',{},'结束活动语音也释放暂停的输出',s=>assert.equal(s.voice.output.status,'interrupted'));

const mediaProbes = [];
function mediaObserve(id, before, type, payload, condition, effect, verify) {
  const after = step(before, type, payload);
  verify(after, before);
  mediaProbes.push({id,command:type,condition,effect,before:voiceSummary(before),after:voiceSummary(after)});
  return after;
}
function withMaterials(state) {
  let next = step(state,'SET_DRAFT',{text:'尚未发送的草稿'});
  next = step(next,'ADD_ATTACHMENT',{attachment:{id:'media-material',kind:'document',name:'投影资料.pdf'}});
  return step(next,'SET_DASHBOARD_CONTEXT',{snapshot:dashboardSnapshot('全部单位')});
}
function assertMediaEnded(state, previous) {
  assert.equal(state.voice.active,false);
  assert.equal(state.voice.sessionId,null);
  assert.equal(state.currentId,previous.currentId);
  const current = currentConversation(state), before = currentConversation(previous);
  assert.equal(current.draft,before.draft);
  assert.deepEqual(current.attachments,before.attachments);
  assert.deepEqual(current.dashboardContext,before.dashboardContext);
}
mediaObserve('MEDIA-01',states.O.value,'NAVIGATE',{view:'workspace'},'默认首页无活动媒体；进入普通文字工作台','仍无媒体会话',s=>{assert.equal(s.view,'workspace');assert.equal(s.voice.active,false);});
mediaObserve('MEDIA-02',states.W.value,'SUBMIT',{question:'普通文字问题',runId:'media-text',userMessageId:'media-user',answerMessageId:'media-answer'},'普通文字问答不依赖人物','只建立文字run，不启动媒体',s=>{assert.equal(s.voice.active,false);assert.equal(currentConversation(s).active.source,'text');});
mediaObserve('MEDIA-03',states.O.value,'NAVIGATE',{view:'dashboard'},'从首页进入普通BI','无人物媒体会话',s=>{assert.equal(s.view,'dashboard');assert.equal(s.voice.active,false);});
mediaObserve('MEDIA-04',states.W.value,'NAVIGATE',{view:'voice'},'仅导航或历史路由回voice，未显式START','拒绝自动重启人物',(s,b)=>assert.equal(s,b));
const ownedVoice = withMaterials(sourceVoiceRun);
for (const [id,view] of [['MEDIA-05','workspace'],['MEDIA-06','home']]) {
  mediaObserve(id,ownedVoice,'NAVIGATE',{view},'离开语音回'+view,'停止voice run，保部分回答、当前会话素材与上下文',(s,b)=>{
    assert.equal(s.view,view);assertMediaEnded(s,b);
    assert.equal(currentConversation(s).active,null);
    assert.equal(currentConversation(s).messages.at(-1).text,'已显示部分');
    assert.equal(currentConversation(s).messages.at(-1).status,'stopped');
    assert.equal(step(s,'COMPLETE_ANSWER',{runId:'run-voice-owned'}),s);
  });
}
const ownedText = withMaterials(textRun);
for (const [id,view] of [['MEDIA-07','workspace'],['MEDIA-08','home']]) {
  mediaObserve(id,ownedText,'NAVIGATE',{view},'离开语音，当前独立text run尚在执行','媒体结束，独立文字run继续',(s,b)=>{
    assert.equal(s.view,view);assertMediaEnded(s,b);
    assert.equal(currentConversation(s).active,currentConversation(b).active);
    assert.equal(currentConversation(s).messages,currentConversation(b).messages);
  });
}
mediaObserve('MEDIA-09',oldPartial,'NAVIGATE',{view:'home'},'离开时当前句仍为partial','取消当前ASR并隔离旧终稿',(s,b)=>{
  assertMediaEnded(s,b);assert.equal(s.voice.asr.status,'cancelled');
  assert.equal(step(s,'ASR_FINAL',{...asrIdentity,revision:9,text:'迟到'}),s);
});
const leftAfterPlayback = mediaObserve('MEDIA-10',outputPlaying,'NAVIGATE',{view:'workspace'},'离开时字幕时间线正在推进','中断输出且旧tick不能复活',(s,b)=>{
  assertMediaEnded(s,b);assert.equal(s.voice.output.status,'interrupted');
  assert.equal(step(s,'OUTPUT_TICK',{messageId:'answer-output',playbackId:'pb-interrupt',offset:6,status:'completed'}),s);
});
mediaObserve('MEDIA-11',ownedVoice,'NAVIGATE',{view:'dashboard'},'当前活动语音内打开BI','保同session、voice run与人物小窗资格',(s,b)=>{
  assert.equal(s.view,'dashboard');assert.equal(s.voice,b.voice);assert.equal(currentConversation(s).active,currentConversation(b).active);
});
mediaObserve('MEDIA-12',voiceBoard,'CLOSE_DASHBOARD',{},'退出当前语音内BI','回原语音舞台，session不断',(s,b)=>{assert.equal(s.view,'voice');assert.equal(s.voice,b.voice);});
mediaObserve('MEDIA-13',leftAfterPlayback,'NAVIGATE',{view:'voice'},'结束后浏览器或普通导航回voice','不建立新媒体会话',(s,b)=>assert.equal(s,b));
mediaObserve('MEDIA-14',leftAfterPlayback,'PLAY_OUTPUT',{messageId:'answer-output',playbackId:'ordinary-history'},'普通文字历史点击字幕回放','不隐式START，不新建问答',(s,b)=>assert.equal(s,b));
mediaObserve('MEDIA-15',leftAfterPlayback,'START_VOICE',{sessionId:'explicit-new-session'},'再次显式点击语音入口','新媒体session，保原会话与历史',(s,b)=>{
  assert.equal(s.view,'voice');assert.equal(s.voice.sessionId,'explicit-new-session');
  assert.equal(s.currentId,b.currentId);assert.equal(currentConversation(s).messages,currentConversation(b).messages);
  assert.equal(step(s,'ASR_START',{sessionId:'model-session',utteranceId:'late-old'}),s);
});

const routeSpecs = [
  ['ROUTE-01',initial,{view:'voice',currentId:initial.currentId,voiceSessionId:'model-session'},'home',false,'inactive恢复voice不自动START'],
  ['ROUTE-02',voice,{view:'voice',currentId:voice.currentId,voiceSessionId:'model-session'},'voice',false,'匹配当前会话与媒体session才复用舞台'],
  ['ROUTE-03',voice,{view:'dashboard',currentId:voice.currentId,voiceSessionId:'model-session'},'dashboard',false,'同一语音BI保原人物小窗与session'],
  ['ROUTE-04',voice,{view:'dashboard',currentId:voice.currentId,voiceSessionId:null},'dashboard',true,'历史普通BI无媒体marker，先结束旧call'],
  ['ROUTE-05',voice,{view:'dashboard',currentId:voice.currentId,voiceSessionId:'old-session'},'dashboard',true,'旧session的BI不得延长当前call'],
  ['ROUTE-06',voice,{view:'voice',currentId:voice.currentId,voiceSessionId:'old-session'},'home',true,'旧语音页回首页，不重启或复用错误session'],
  ['ROUTE-07',voice,{view:'home',currentId:voice.currentId,voiceSessionId:'model-session'},'home',true,'历史回首页结束当前媒体'],
  ['ROUTE-08',voice,{view:'workspace',currentId:voice.currentId,voiceSessionId:'model-session'},'workspace',true,'历史回文字工作台结束当前媒体'],
  ['ROUTE-09',voice,{view:'dashboard',currentId:'other-conversation',voiceSessionId:'model-session'},'dashboard',true,'跨聊天会话marker不得复用当前call'],
  ['ROUTE-10',leftAfterPlayback,{view:'voice',currentId:voice.currentId,voiceSessionId:'model-session'},'home',false,'结束后前进至旧voice页不能重启'],
  ['ROUTE-11',initial,{view:'dashboard',currentId:initial.currentId,voiceSessionId:'old-session'},'dashboard',false,'普通BI历史恢复不启动人物'],
  ['ROUTE-12',initial,{view:'voice'},'home',false,'直达voice地址须回首页点显式入口'],
];
const routeProbes = routeSpecs.map(([id,before,saved,view,endVoice,condition]) => {
  const plan = restorePresentation(saved,before);
  assert.deepEqual(plan,{view,endVoice},id+' route guard changed');
  let after = plan.endVoice ? step(before,'END_VOICE') : before;
  after = step(after,'NAVIGATE',{view:plan.view});
  assert.equal(after.view,view);
  assert.equal(after.currentId,before.currentId);
  if (endVoice || !before.voice.active) assert.equal(after.voice.active,false);
  else assert.equal(after.voice.sessionId,before.voice.sessionId);
  return {id,condition,saved,plan,before:voiceSummary(before),after:voiceSummary(after)};
});

const snapshotProbes = [];
const snapshotInput = dashboardSnapshot('全部单位');
let context = step(voice,'SET_DASHBOARD_CONTEXT',{snapshot:snapshotInput});
snapshotProbes.push({id:'CTX-01',command:'SET_DASHBOARD_CONTEXT',effect:'clone到当前conversation.dashboardContext'});
assert.notEqual(currentConversation(context).dashboardContext,snapshotInput);
const snapshotFixed = clone(currentConversation(context).dashboardContext);
context = submit(context,'scope-a',{kind:'bi'});
const originalInput = clone(currentConversation(context).messages.at(-1).input);
assert.deepEqual(originalInput.dashboardSnapshot,snapshotFixed);
snapshotProbes.push({id:'CTX-02',command:'SUBMIT',effect:'本轮input.dashboardSnapshot深复制当前会话快照'});
context = step(context,'FAIL_ANSWER',{runId:'run-scope-a',message:'投影用失败'});
context = step(context,'SET_DASHBOARD_CONTEXT',{snapshot:{...snapshotFixed,id:'model-snapshot-b',unit:'另一示例范围'}});
context = submit(context,'scope-retry',{inputSnapshot:originalInput});
assert.deepEqual(currentConversation(context).active.input.dashboardSnapshot,snapshotFixed);
snapshotProbes.push({id:'CTX-03',command:'SUBMIT + inputSnapshot',effect:'原问题重试沿用A快照，不被当前B覆盖'});
const chartInput = {type:'bar',title:'纯投影示例',snapshot:clone(snapshotFixed),series:[{label:'示例',value:7}]};
context = step(context,'COMPLETE_ANSWER',{runId:'run-scope-retry',chart:chartInput,sources:[exampleSource],suggestions:['一','二','三']});
const chartStored = clone(currentConversation(context).messages.at(-1).chart);
chartInput.series[0].value = 99;
assert.deepEqual(currentConversation(context).messages.at(-1).chart,chartStored);
snapshotProbes.push({id:'CTX-04',command:'COMPLETE_ANSWER',effect:'message.chart独立clone，与原run/source保留同一历史条目'});
const contextBeforePlay = clone(currentConversation(context).dashboardContext);
context = step(context,'PLAY_OUTPUT',{messageId:'answer-scope-retry',playbackId:'pb-chart'});
assert.deepEqual(currentConversation(context).dashboardContext,contextBeforePlay);
assert.equal(currentConversation(context).messages.length,4);
snapshotProbes.push({id:'CTX-05',command:'PLAY_OUTPUT',effect:'读历史回答不回滚当前BI上下文，不增加问答run'});
context = step(context,'CLOSE_DASHBOARD');
assert.deepEqual(currentConversation(context).dashboardContext,contextBeforePlay);
context = step(context,'REQUEST_NEW',{id:'model-other-conversation'});
context = step(context,'CONFIRM_NAVIGATION');
assert.equal(currentConversation(context).dashboardContext,null);
snapshotProbes.push({id:'CTX-06',command:'CLOSE_DASHBOARD / CONFIRM_NAVIGATION',effect:'退出BI保当前上下文；新会话的context为null，不串入旧会话'});

function projectedStateGraph(domain, key, declared) {
  const selected = voiceProbes.filter(p => p.domain===domain);
  const observed = new Set();
  const grouped = new Map();
  for (const p of selected) {
    const before=p.before[key], after=p.after[key];
    observed.add(before.status); observed.add(after.status);
    if (!p.changed || JSON.stringify(before)===JSON.stringify(after)) continue;
    const route=before.status+'|'+after.status;
    if (!grouped.has(route)) grouped.set(route,new Set());
    grouped.get(route).add(p.command);
  }
  assert.deepEqual([...observed].sort(),[...declared].sort(),domain+' enum added without a modeled example');
  const labels = domain==='asr'
    ? {idle:'等待模拟输入',partial:'临时修订',final:'模拟终稿',cancelled:'本句已取消'}
    : {idle:'未开始字幕',playing:'字幕时间线推进',paused:'字幕时间线暂停',completed:'字幕时间线结束',interrupted:'字幕时间线中断'};
  return ['stateDiagram-v2','  [*] --> idle',...declared.map(s=>'  state "'+labels[s]+'" as '+s),
    ...[...grouped].map(([route,commands])=> '  '+route.split('|').join(' --> ')+': '+[...commands].join(' / '))].join('\n')+'\n';
}
const asrGraph = projectedStateGraph('asr','asr',ASR_STATUSES);
const outputGraph = projectedStateGraph('output','output',OUTPUT_STATUSES);
const mainNavigation = navigationGraph('main');
const mediaNavigation = navigationGraph('media');
const historyNavigation = navigationGraph('history');
const generation = ['stateDiagram-v2','  [*] --> streaming','  streaming --> streaming: APPEND_ANSWER',
  '  streaming --> completed: COMPLETE_ANSWER','  streaming --> stopped: STOP_ANSWER','  streaming --> failed: FAIL_ANSWER'].join('\n')+'\n';
const voiceActivity = [
  'flowchart TD','  A[显式点击全屏语音 START] --> B[ASR_START校验session与新utt]',
  '  B --> C[PARTIAL整句修订 不导航不提问]','  C --> D[FINAL后CONSUME成功一次]',
  '  D --> E{voiceIntent语义分流}',
  '  E -->|语音内进退BI| F[保原session 人物小窗或舞台]',
  '  E -->|问题| G[同会话SUBMIT预览]',
  '  F -->|回首页或文字工作台| H[结束ASR输出和voice run]',
  '  G -->|回首页或文字工作台| H'].join('\n')+'\n';
const voiceSequence = [
  'sequenceDiagram','  autonumber','  participant User as 操作者','  participant Driver as design预演控制',
  '  participant State as workspace与voice状态','  participant Intent as 本地意图分流',
  '  User->>Driver: 显式进入全屏语音',
  '  Driver->>State: START_VOICE 新session',
  '  User->>Driver: 预演自由句子',
  '  Driver->>State: ASR_START 当前session与新utt',
  '  Driver->>State: ASR_PARTIAL revision递增',
  '  State-->>Driver: 字幕整句替换 无业务提交',
  '  Driver->>State: ASR_FINAL 再CONSUME一次',
  '  State-->>Driver: 当前final已消费',
  '  Driver->>Intent: 只解析已消费的final',
  '  alt 打开或退出BI',
  '    Intent->>State: SET_DASHBOARD_CONTEXT或CLOSE_DASHBOARD',
  '  else 普通问题',
  '    Intent->>State: SUBMIT 新的预览run',
  '  end',
  '  State-->>User: 同会话视图与字幕 仍无真实声音',
  '  User->>Driver: 回首页或文字工作台',
  '  Driver->>State: NAVIGATE 先结束语音再换视图',
  '  State-->>Driver: 停ASR与输出 保素材和独立文字run'].join('\n')+'\n';

const codeFiles = [
  'src/ui/workspace.mjs','src/ui/voice-state.mjs','design/app.mjs','design/render.mjs','design/navigation.mjs',
  'design/styles.css','design/voice-preview.mjs','design/voice-render.mjs','design/voice.css','design/fixtures.mjs',
];
const sourceDigests={};
for(const file of codeFiles) sourceDigests[file]=createHash('sha256').update(await readFile(path.join(root,file))).digest('hex');
const generatedArtifacts = [
  'docs/interaction.md','docs/voice-interaction.md','docs/ui-contract.json',
  'docs/models/ui-navigation.mmd','docs/models/ui-media-navigation.mmd','docs/models/ui-answer-state.mmd','docs/models/ui-voice-history.mmd',
  'docs/models/ui-voice-activity.mmd','docs/models/ui-asr-state.mmd','docs/models/ui-output-state.mmd','docs/models/ui-voice-sequence.mmd',
];
const metadata={
  version:'S0-UI-3',scope:'actual_design_preview_only',storage:'browser_memory_only',sourceDigests,generatedArtifacts,
  views:UI_VIEWS,actions:UI_ACTIONS,observedNavigation:probes,previewStateShape:shape(submitted),answerStatuses:Object.keys(answerStates),
  voice:{commands:VOICE_EVENTS,asrStatuses:ASR_STATUSES,outputStatuses:OUTPUT_STATUSES,observedTransitions:voiceProbes,
    mediaProbes,routeProbes,snapshotProbes,voiceStateShape:shape(voice.voice),dashboardSnapshotShape:shape(snapshotFixed),
    historyMessageShape:shape(currentConversation(outputReady).messages.at(-1)),actualMicrophoneCapture:false,actualAudiblePlayback:false,
    entryBoundary:'Only explicit START_VOICE creates a media session. home/workspace end it; active voice BI preserves it. History or replay never implicitly restarts it.',
    intentBoundary:'partial never dispatches BI; only a final consumed once enters design voiceIntent',
    limitation:'These are executed pure UI-state examples; subtitle ticks and synthetic revisions do not prove ASR, audio, avatar or provider acceptance.'},
  trueApisConnected:[],productionPersistenceTables:[],userAcceptance:'pending',
  limitation:'Executable UI examples and source fingerprints do not prove real API, microphone, avatar, RAG or all-state behavior.',
};
const navMain = probes.filter(p=>p.group==='main'),navMedia = probes.filter(p=>p.group==='media'),navHistory = probes.filter(p=>p.group==='history');
const document=[
  '# S0交互设计与实际UI模型','',
  '由tools/model-docs.mjs从实际UI契约和可执行状态样例生成。修改主源后运行npm run models:generate，不另手写第二套按钮事实。','',
  '## 交付边界','',
  '这是独立/design/可点击预览，常显未连接真实服务。合成资料、图表、回答、ASR修订和无声字幕时间线只用于界面验收，不得成为正式API失败回退。实际数据仅在浏览器内存，刷新不保证会话恢复；业务持久化、真实ASR、声音与人物连接均未实现。','',
  '## 页面与区域','',table(['视图','名称','职责','需求'],UI_VIEWS.map(v=>[v.id,v.label,v.effect,v.requirement])),'',
  '默认显示HOME欢迎页，点击“小安工作台”可回首页；普通文字问答与普通BI均不加载人物，也不在后台保持语音。只有显式点击全屏语音入口才建立媒体会话；回首页或文字工作台立即结束语音状态，保当前会话的素材、草稿、历史及独立文字run。语音会话与聊天会话的生命周期分开。','',
  '首页以数字人语音交互为展示重点：语音主按钮在DOM、键盘和手机纵向顺序中均在前，采用实心蓝色；文字问答为次入口。标题与描述先呈现语音、识别修订和语音控制BI。视觉主次不改变显式点击后才START的成本边界。','',
  '全屏语音舞台默认常驻极简聊天框，没有消息时显示空态；完整历史抽屉用于放大阅读，两处同读当前conversation.messages。仅当前语音会话内的BI保留同session、底条和脸部人物小窗，退出该BI回原舞台；普通入口的BI没有人物。该小窗当前只有静态布局，尚无真实表情与播报。原文或图片详情可返回历史，跨会话需明确确认结束。详见voice-interaction.md。','',
  '## 按钮契约','',table(['action','用户操作','实际效果','条件/边界','需求'],UI_ACTIONS.map(a=>[a.id,a.label,a.effect,a.guard,a.requirement])),'',
  '## 实际导航投影','',
  '以下'+navMain.length+'条首页/普通入口、'+navMedia.length+'条媒体生命周期与'+navHistory.length+'条历史详情转移经过reducer执行；只是选择的合法样例，不穷尽所有组合。浏览器返回不倒退conversation，但返回首页/文字工作台也必须结束媒体；后退或前进、直达voice地址、普通历史回放都不能隐式START。','',
  modelBlock(mainNavigation),'',modelBlock(mediaNavigation),'',modelBlock(historyNavigation),'',
  '另执行'+routeProbes.length+'条restorePresentation纯路由守卫：只有当前聊天会话与voiceSessionId均匹配才复用语音舞台/语音BI；普通BI或旧session历史先结束旧媒体。该纯函数投影不替代浏览器popstate和实际供应商释放验证。','',
  '## 当前消息显示状态','',
  '这是预览消息状态，不是服务端权威Run或媒体播放状态。完成/停止/失败不被旧回答、引用、建议或字幕tick反改。','',modelBlock(generation),'',
  '## 输入、阅读与上下文','',
  '- 自由输入和冷启动走相同SUBMIT预览；夹具始终标示例，三个建议归属对应消息。Enter发送，Shift+Enter换行，IME组合不误提交。',
  '- 流式追加保留已有article、按钮及Text节点；离底不强制拉回。忙时空草稿停止，有草稿打断并发送；原问题重试沿输入快照，外部建议/BI操作不清新草稿。',
  '- 常驻极简聊天与完整历史均读取原message；阅读旧消息时，新回答或字幕tick不强制拉到底。半透明只用于聊天框背景，正文、引用、图表与操作仍清晰可读。',
  '- 文件仅选择元数据，不上传/解析。引用显示合成原文的定位、高亮、相邻和父段；不构成作业依据。',
  '- 只有显式语音START打开全屏媒体预览。模拟输入只用预演控件/自由文字，不采麦。静音不取消已受理回答；有效ASR新句只中断当前语音来源run。回首页/文字工作台结束ASR、输出及语音来源run，独立文字run不受牵连。',
  '- BI实际示例筛选、会话dashboardContext、本轮input.dashboardSnapshot、历史message.chart分别保存；退出BI保快照，重试不默换当前范围。',
  '- 字幕回放仅对活动语音中当前会话completed assistant；每次新playbackId，暂停/继续不新问答，历史阅读/字幕重播不回滚当前BI上下文。普通文字历史的回放操作不隐式启动人物。',
  '- 当前没有SDK连接或收费。未来只在显式语音入口装配人物/ASR与输出，离开时取消并销毁；UI inactive只证明本地状态，供应商已释放会话及停止按分钟计费须真实回执/测试确认。',
  '- 准备、失败、无声音和无采集的事实常显；设计情境只存在design入口，不能被真实服务自动启用。','',
  '## 代码一致性与差距','',
  'docs/ui-contract.json记录实际内存形状、动作/枚举、运行样例及源码SHA。npm run models:check发现主源或生成物漂移即失败；不因此证明全状态、实际服务、语音质量或用户验收通过。实际浏览器证据与真实API验收分别记录。长期目标与施工参考见docs/reference，当前差距见docs/status.md。','',
].join('\n');

const asrRows=voiceProbes.filter(p=>p.domain==='asr').map(p=>[p.id,p.command,p.condition,
  p.before.asr.status+' → '+p.after.asr.status+(p.after.asr.consumed?'；consumed=true':''),
  p.changed?'状态样例生效':'拒绝/不改变']);
const outputRows=voiceProbes.filter(p=>p.domain==='output').map(p=>[p.id,p.command,p.condition,
  p.before.output.status+' → '+p.after.output.status,p.changed?'状态样例生效':'拒绝/不改变']);
const dictionaryRows=[
  ['voice.active / sessionId','独立于聊天会话的媒体预览session；仅显式START开启','普通首页/文字/BI不启动；回home/workspace或END清session；语音内BI保原session'],
  ['voice.asr.utteranceId / seenUtteranceIds','当前句与本session已见句ID','新且未见的utt才可START；END重置seen；旧START不能复活'],
  ['voice.asr.revision / text','整数修订号、整句文本','partial必须递增；final可等于最新partial；替换整句'],
  ['voice.asr.status / consumed','ASR_STATUSES导出值与是否消费','final不是业务受理；consume只对final一次；静音只取消partial'],
  ['voice.output.messageId / playbackId','原回答与本次字幕时间线身份','同message再次PLAY也需新playbackId；旧tick双ID不匹配即丢弃'],
  ['voice.output.status / offset','OUTPUT_STATUSES及当前文本位置','这里只是无声字幕；offset为当前JS字符串索引，不是音频时间或口型进度'],
  ['conversation.dashboardContext','本会话最后显式纳入的数据快照','SET_DASHBOARD_CONTEXT深复制；新会话初始null'],
  ['message.input.dashboardSnapshot','本轮冻结输入的BI快照','显式command快照优先，否则取当前context；retry沿原input'],
  ['message.chart / sources / suggestions','同一消息的富历史信息','COMPLETE_ANSWER各自clone；历史不偷偷读取当前看板替代旧图'],
  ['overlay.type / returnTo','history/evidence/image等呈现与返回点','历史进入详情带returnTo=history；先回历史，再回舞台'],
];
const voiceDocument=[
  '# 全屏语音、识别修订与富历史：实际UI契约','',
  '由tools/model-docs.mjs执行当前workspace/voice-state纯状态样例生成。当前是S0设计预览，未连接真实服务，未采集麦克风，无真实声音；所有partial/final与playing/completed仅描述模拟输入和字幕时间线。当前无业务数据库ER，以下字典是内存对象。','',
  '## 1. 活动、导航与返回','',
  '默认HOME欢迎页不启动人物、ASR或输出；普通文字问答和普通BI也不建立媒体会话。只有显式点击全屏语音入口发出START_VOICE才进入voice视图。人物舞台默认常驻极简聊天框，尚无消息时显示空态；完整历史抽屉用于放大阅读，两处同读当前conversation.messages。聊天会话与按使用时长占用资源的媒体会话分开。','',
  '当前语音会话内打开BI保session、底条及脸部人物悬浮小窗，CLOSE_DASHBOARD回原语音舞台；小窗当前仅静态裁图，未来承接人物表情与播报，不能声称已经播放。普通home/workspace入口进入的BI不加载人物。回home/文字工作台结束ASR、输出和本语音来源run，保素材、草稿、历史及独立文字run。END在舞台回文字工作台，在语音内BI中留下普通BI。打开历史、原文、图片不挂断；跨聊天会话仍须明确确认结束。','',
  modelBlock(mediaNavigation),'',
  table(['probe','命令','前置/触发','实际结果'],mediaProbes.map(p=>[p.id,p.command,p.condition,p.effect])),'',
  '浏览器back/forward不自动START；直达voice地址也须先回首页后由用户点入口。历史恢复只有当前聊天会话与voiceSessionId都匹配，才可恢复该语音的BI与人物小窗；恢复首页、文字工作台或marker为空/不同的普通BI，须先结束旧媒体。下表直接执行navigation.mjs的restorePresentation，再执行END/NAVIGATE组合；真实popstate与页面行为仍由浏览器检查另验。','',
  table(['probe','恢复条件','目标视图','先结束媒体'],routeProbes.map(p=>[p.id,p.condition,p.plan.view,p.plan.endVoice?'是':'否'])),'',
  modelBlock(voiceActivity),'',modelBlock(historyNavigation),'',
  'ASR_PARTIAL只回改字幕，不调用voiceIntent，不触发BI，也不提交问题。只有当前FINAL成功CONSUME一次后，design控制器才将整句分流；打开/退出BI仅做控制，不要求额外新建问答run。普通问题才进入当前会话SUBMIT预览。','',
  '语音进入BI时根控制器捕获可见示例snapshot；筛选变更重新捕获。退出该语音内BI不清conversation.dashboardContext，也不结束语音底条；回home或文字工作台则结束媒体，但保留快照。历史图表来自原message.chart，原文来自该message.sources。','',
  '常驻聊天框与完整历史都保留同一消息的引用、图表与字幕回放入口；打开原文或重播只读取原message，不新增问答。阅读旧消息时，新回答、流式追加或字幕tick不会强制拉到底。聊天框的半透明效果只作用于背景，不降低正文、图表、引用和控件的可读性。','',
  '## 2. 当前ASR槽位的状态与守卫','',
  '状态值直接取ASR_STATUSES：'+ASR_STATUSES.join('、')+'。主体是voice.asr当前显示槽位；新utterance会更换身份，不是复活旧句。图由实际有效样例聚合；拒绝条件及consumed正交标志见完整表。','',
  modelBlock(asrGraph),'',
  table(['probe','事件','已核对条件/动作','UI结果','观察'],asrRows),'',
  'ASR_START的完整前置：voice.active、未静音、非空当前session、command.sessionId匹配、非空且本session未见的新utteranceId、没有未消费final。新句可替换旧partial并中断旧字幕；若旧run属于语音则保部分并停止，独立文字run继续。未通过guard的START不得停止旧run。','',
  'TOGGLE_MIC只取消partial，不抹已成final或已受理问题；final仍可由消费命令处理一次。明确ASR_CANCEL可取消未消费partial/final。END及回home/workspace会取消尚未消费的partial/final，清session/seen并阻断旧输入；已消费final可保记录但不能再消费。新的显式START重新建立槽位。没有后台受理ACK，不能把consumed写成服务已受理。','',
  '## 3. 无声字幕时间线与重播','',
  '状态值直接取OUTPUT_STATUSES：'+OUTPUT_STATUSES.join('、')+'。此处不调用TTS、音频播放器或数字人；playing是字幕推进，completed是字幕时间线结束，不证明设备可听或口型完成。','',
  modelBlock(outputGraph),'',
  table(['probe','事件','已核对条件/动作','UI结果','观察'],outputRows),'',
  'PLAY_OUTPUT只接活动语音中、当前conversation的completed assistant，并要求新的playbackId；普通文字历史回放不得隐式START人物，需用户先显式进入语音。暂停/继续/停止只改变本次输出，不增加Turn/QA run，也不重新问模型。OUTPUT_TICK须messageId和playbackId同时匹配、当前playing、offset有限非递减；取消、暂停或旧播放的tick不能推进。新有效SUBMIT/ASR_START隔离旧字幕，已完成答案仍保留。','',
  '极简字幕按当前offset展示最近的短文本窗口，归并换行，避免长回答始终卡在开头。暂停、完成或中断保留该位置；常驻极简聊天与完整历史仍从原message读取完整文本、图表与引用，字幕不替代聊天记录。窗口不是实际音频对齐或口型进度。','',
  '## 4. 会话快照、富历史与实际内存字典','',
  table(['probe','命令','实际观察'],snapshotProbes.map(p=>[p.id,p.command,p.effect])),'',
  table(['字段/归属','当前含义','关键不变量'],dictionaryRows),'',
  '当前dashboardSnapshot由design夹具构造，chart与来源也是合成布局材料。深复制只能保证身份与内容不被后续筛选改写，不能让UI自行创造真实数据版本、完整性、章条款或证据真实性。当前内存状态不能当持久化和重启恢复证明。','',
  '## 5. 一条实际纯状态预演时序','',
  '以下顺序来自上述执行样例与design控制器的纯意图函数，不是浏览器全链、真实识别或供应商调用证明。状态变更的实际位置见src/ui/voice-state.mjs、src/ui/workspace.mjs；定时预演和界面协调见design/voice-preview.mjs。','',
  modelBlock(voiceSequence),'',
  '## 6. 未来API要求与尚未实现边界','',
  table(['能力','后续真实接入必须提供/验证','当前不能声称'],
    [
      ['实时ASR','session/inputEpoch、utterance/revision、partial/final、错误与关闭；服务能力映射，必要授权与实际设备测试','文字预演不等于真实识别、实时性或准确率通过'],
      ['业务受理与问答','真实conversation/turn/run/幂等与权威终态；断流恢复，当前轮直接流式处理','ASR_CONSUME与S0 SUBMIT不等于后端已受理；不增加轮询就绪/确认播报机制'],
      ['数字人与声音','仅显式进入时装配；按能力选择native_text_av或独立TTS+audio驱动；唯一音频权威、真实启动/区间/封口/结束；离开取消/销毁及资源释放回执','普通文字/BI不能加载人物或后台占会话；字幕offset与UI completed不是音频/口型进度；本地inactive不证明供应商已停止按分钟计费'],
      ['BI与图表快照','真实dataset/snapshotVersion、范围/筛选/单位、程序计算与完整性、控制Applied回执','UI生成ID或示例图不能代替真实数据版本/执行事实'],
      ['原文依据','真实source/version、章节页标记/邻段/父段、完整引文/高亮范围与权限','合成原文、示例红字和界面关联不等于RAG核验通过'],
      ['输入/输出停止','本地立即停止与按session/run/delivery作用域取消；远端不可取消要声明local-only','不承诺供应商资源或计费已经停止；不把停止旧输出误杀当前新语句'],
      ['本地/别家替换','只预留语义契约和装配；流式修订、媒体两种输入、错误/取消和版本兼容分别验证','当前没有第二供应商/本地服务实测，不开发插件平台；首版仍无声纹，企微后置'],
    ]),'',
  '## 7. 验证与维护','',
  '投影执行了'+voiceProbes.length+'条语音输入/输出样例、'+mediaProbes.length+'条媒体生命周期样例、'+routeProbes.length+'条纯路由守卫、'+snapshotProbes.length+'条上下文样例及'+probes.length+'条导航样例；不穷尽状态组合。docs/ui-contract.json保留实际枚举、对象形状、样例及源码SHA；npm run models:check检查漂移。真实浏览器点击/焦点/截图和声音/ASR供应商验收分别记录，不将模型检查或设计夹具写成业务通过。','',
  '主源变更与本生成物、实际代码/测试同次更新。用户本轮截图状态图用于评审实际页面，属于UI证据；它们不替代未来真实麦克风、问答/引用、BI业务源、声音和人物的验收。','',
].join('\n');
const outputs=new Map([
  ['docs/interaction.md',document],['docs/voice-interaction.md',voiceDocument],
  ['docs/ui-contract.json',JSON.stringify(metadata,null,2)+'\n'],
  ['docs/models/ui-navigation.mmd',mainNavigation],['docs/models/ui-media-navigation.mmd',mediaNavigation],['docs/models/ui-answer-state.mmd',generation],
  ['docs/models/ui-voice-history.mmd',historyNavigation],['docs/models/ui-voice-activity.mmd',voiceActivity],
  ['docs/models/ui-asr-state.mmd',asrGraph],['docs/models/ui-output-state.mmd',outputGraph],['docs/models/ui-voice-sequence.mmd',voiceSequence],
]);
const write=process.argv.includes('--write'),differences=[];
for(const [name,expected] of outputs) {
  const file=path.join(root,name);
  if(write) { await mkdir(path.dirname(file),{recursive:true});await writeFile(file,expected); }
  else if(await readFile(file,'utf8').catch(()=>'')!==expected) differences.push(name);
}
if(differences.length) { console.error('UI contract/model drift: '+differences.join(', '));process.exitCode=1; }
else console.log((write?'Generated':'Checked')+' '+outputs.size+' actual UI model artifacts; real API acceptance remains pending.');
