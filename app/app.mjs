import {requireAuthentication,logout,watchAuthentication} from './auth-client.mjs';
import {syncPresentation} from './presentation.mjs';
import {createBIController} from './bi-controller.mjs';
import {renderBIPanel,renderBIMessage} from './bi-view.mjs';
import {renderVoiceShell,patchVoiceShell} from './voice-view.mjs';
import {createVoiceController} from './voice-controller.mjs';
import {renderEvidence} from './source-reader.mjs';
import {renderAnswer} from './answer-format.mjs';
import {renderImageResult} from './image-result.mjs';
import {STARTERS, IMAGE_CASE, DOCUMENT_CASE, imageCaseUrl} from './demo-cases.mjs';
// S1: server-owned conversations and same-origin streaming. No media or example answers.
const app=document.querySelector('#app'),picker=document.querySelector('#file-input'),toast=document.querySelector('#toast');
const e=v=>String(v??'').replace(/[&<>"']/g,c=>( {
  '&':'&amp;',
  '<':'&lt;',
  '>':'&gt;',
  '"':'&quot;',
  "'":'&#39;'
}[c]));
const shape=b=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${b}</svg>`;
const icons= {
  bolt:shape('<path d="m13 2-9 12h7l-1 8 10-13h-8l1-7Z" fill="currentColor" stroke="none"/>'),
  home:shape('<path d="m3 10 9-7 9 7v10h-6v-7H9v7H3Z"/>'),
  chat:shape('<path d="M21 11a9 9 0 0 1-9 9H5l-3 2V11a9 9 0 1 1 19 0Z"/><path d="M7 9h10m-10 4h6"/>'),
  mic:shape('<rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3"/>'),
  plus:shape('<path d="M12 5v14M5 12h14"/>'),
  arrow:shape('<path d="M5 12h14m-5-5 5 5-5 5"/>'),
  send:shape('<path d="m5 11 7-7 7 7m-7-7v16"/>'),
  stop:shape('<rect x="6" y="6" width="12" height="12" rx="2"/>'),
  file:shape('<path d="M14 3H5v18h14V8Zm0 0v5h5M8 12h8m-8 4h8"/>'),
  close:shape('<path d="m6 6 12 12M6 18 18 6"/>'),
  copy:shape('<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M15 8V3H3v12h5"/>'),
  book:shape('<path d="M12 5C9 3 6 3 3 4v15c3-1 6-1 9 1 3-2 6-2 9-1V4c-3-1-6-1-9 1Zm0 0v15"/>'),
  chart:shape('<path d="M4 3v17h17M8 15v-4m5 4V6m5 9V9"/>'),
  image:shape('<rect x="3" y="3" width="18" height="18" rx="3"/><path d="m3 17 6-6 4 4 3-3 5 5"/>'),
  layers:shape('<path d="m12 3 10 5-10 5L2 8Zm-9 9 9 5 9-5m-18 5 9 5 9-5"/>'),
  retry:shape('<path d="M4 9a8 8 0 1 1 0 6M4 4v5h5"/>')
};
const state= {
  view:location.hash==='#/dashboard'?'dashboard':location.hash==='#/workspace'?'workspace':'home',
  status:null,
  statusError:'',
  summaries:[],
  currentId:null,
  conversations:new Map(),
  attempts:new Map(),
  uploads:new Map(),
  overlay:null,
  loading:false,
  caseStarting:false
};
const drafts=new Map(),draftTimers=new Map(),draftChains=new Map();
const scrollPositions=new Map();
let composing=false,uploadTarget=null,noticeTimer,returnFocus=null,loadEpoch=0;
const current=()=>state.conversations.get(state.currentId);
let voiceController=null,voiceSnapshot={},voiceConversationId=null;
const voiceActive=()=>state.view==='voice'&&!!voiceController;
function stopVoice(){if(bi.state().visible)bi.close();voiceController?.stop();voiceController=null;voiceSnapshot={};voiceConversationId=null;}
function updateVoice(){if(state.view!=='voice')return;const c=current(),last=[...(c?.messages||[])].reverse().find(m=>m.role==='assistant');patchVoiceShell(app,voiceSnapshot,{answer:last?.text||'',turns:c?.messages.filter(m=>m.role==='user').length||0});syncPresentation(app,voiceSnapshot);updateComposer();}
async function startVoice(){
 if(voiceActive())return;
 if(!state.status?.capabilities?.voice){info('语音功能暂不可用','实时识别未配置，可继续文字提问。');return;}
 const c=await ensureConversation();voiceConversationId=c.id;state.view='voice';state.overlay=null;location.hash='#/voice';render();
 const controller=createVoiceController({videoHost:app.querySelector('[data-voice-video]'),conversationId:c.id,onChange:s=>{if(voiceController===controller){voiceSnapshot=s;updateVoice();}},answer:async context=>{const result=await startTurn(context.text,{conversationId:c.id,voiceContext:context});if(!result)throw Error('本轮尚未受理，请核对上一轮状态后重试。');return result;},route:context=>bi.route(context,async(ctx,biInput)=>{const result=await startTurn(ctx.text,{conversationId:c.id,voiceContext:ctx,biInput});if(!result)throw Error('本轮BI操作尚未确认，请重试。');return result;})});
 voiceController=controller;void controller.start();
}

const bi=createBIController({request,conversationId:()=>state.currentId,onChange:()=>patchBI(),onVisibility:visible=>{
 if(voiceActive()){location.hash=visible?'#/voice/bi':'#/voice';}
 else{state.view=visible?'dashboard':state.view==='dashboard'?'workspace':state.view;location.hash='#/'+state.view;}
 render();
}});
function patchBI(){
 const b=bi.state(),host=app.querySelector('[data-bi-host]');
 const stage=app.querySelector('.voice-room-stage');
 if(stage){stage.classList.toggle('voice-stage-bi',b.visible);stage.classList.toggle('voice-stage-person',!b.visible);}
 if(host){host.hidden=state.view==='voice'&&!b.visible;const markup=renderBIPanel(b);if(host.dataset.content!==markup){host.innerHTML=markup;host.dataset.content=markup;}}
 const entry=app.querySelector('[data-action=open-bi]');if(entry){entry.setAttribute('aria-pressed',String(b.visible));entry.setAttribute('aria-busy',String(b.loading));entry.disabled=b.loading;}
}
async function openBI(){await ensureConversation();notify('正在打开看板…');try{await bi.open();if(toast.textContent==='正在打开看板…'){clearTimeout(noticeTimer);toast.hidden=true;}}catch(error){notify(error.message);}}
function askBI(question){if(bi.state().loading){notify('正在应用看板范围，请稍候再提问。');return;}return voiceActive()?voiceController.ask(question):startTurn(question,{biInput:bi.reference()});}
const terminal=s=>['completed','cancelled','failed'].includes(s);
const uid=()=>crypto.randomUUID();
const json=(method,body)=>( {
  method,
  body:JSON.stringify(body)
});
function notify(text) {
  clearTimeout(noticeTimer);
  toast.textContent=text;
  toast.hidden=false;
  noticeTimer=setTimeout(()=> {
    toast.hidden=true;
  },4500);
}
function showError(error) {
  notify(error.message||'请求失败。');
}
async function request(url,options= {}) {
  const response=await fetch(url, {
    credentials:'same-origin',
    cache:'no-store',
    ...options,
    headers: {
      ...(options.body? {
        'Content-Type':'application/json'
      }: {}),
      ...options.headers
    }
  });
  requireAuthentication(response);
  const data=await response.json().catch(()=>null);
  if(!response.ok) {
    const error=new Error(data?.error?.userMessage||'请求未完成，请稍后重试。');
    error.code=data?.error?.code;
    error.httpStatus=response.status;
    throw error;
  }
  return data;
}
function updateSummary(c) {
  const row= {
    id:c.id,
    title:c.title,
    draft:c.draft,
    createdAt:c.createdAt,
    updatedAt:c.updatedAt
  };
  const at=state.summaries.findIndex(x=>x.id===c.id);
  if(at<0)state.summaries.unshift(row);
  else state.summaries[at]= {
    ...state.summaries[at],
    ...row
  };
}
function markDraft(id,text) {
  const c=state.conversations.get(id);
  if(!c)return;
  c.draft=text;
  const old=drafts.get(id)|| {
    revision:0
  };
  drafts.set(id, {
    revision:old.revision+1,
    error:'',
    dirty:true
  });
  clearTimeout(draftTimers.get(id));
  draftTimers.set(id,setTimeout(()=>persistDraft(id),500));
}
function persistDraft(id) {
  clearTimeout(draftTimers.get(id));
  const meta=drafts.get(id),c=state.conversations.get(id);
  if(!meta?.dirty||!c)return draftChains.get(id)||Promise.resolve();
  const revision=meta.revision,text=c.draft;
  meta.dirty=false;
  const task=(draftChains.get(id)||Promise.resolve()).catch(()=> {}).then(()=>request('/api/conversations/'+encodeURIComponent(id),json('PATCH', {
    draft:text
  }))).then(()=> {
    if(drafts.get(id)?.revision===revision)drafts.get(id).error='';
    paintDraft();
  }).catch(()=> {
    if(drafts.get(id)?.revision===revision) {
      drafts.get(id).error='草稿尚未保存';
      drafts.get(id).dirty=true;
    }paintDraft();
  });
  draftChains.set(id,task);
  return task;
}
function paintDraft() {
  const node=app.querySelector('[data-draft-state]');
  if(node) {
    const m=drafts.get(state.currentId);
    node.textContent=m?.error||(m?.dirty?'草稿待保存':'草稿自动保存');
    node.classList.toggle('app-draft-error',Boolean(m?.error));
  }
}
async function loadConversation(id) {
  if(state.conversations.has(id))return state.conversations.get(id);
  const data=await request('/api/conversations/'+encodeURIComponent(id));
  const c=data.conversation;
  bi.restore(id,c.biContext);
  c.messages??=[];
  c.resources=(c.resources||[]).filter(r=>r.active!==false);
  c.draft??='';
  state.conversations.set(id,c);
  updateSummary(c);
  if(c.activeRunId&&!state.attempts.has(id)) {
    state.attempts.set(id, {
      runId:c.activeRunId,
      phase:'unconfirmed',
      accepted:true,
      recovered:true
    });
    await checkRun(id,c.activeRunId);
  }
  return c;
}
let creating=null;
async function ensureConversation() {
  if(state.currentId)return loadConversation(state.currentId);
  if(state.summaries.length) {
    state.currentId=state.summaries[0].id;
    return loadConversation(state.currentId);
  }
  if(!creating)creating=request('/api/conversations',json('POST', {})).then(data=> {
    const c= {
      ...data.conversation,
      messages:[],
      resources:[],
      draft:data.conversation.draft||''
    };
    state.currentId=c.id;
    sessionStorage.setItem('xiaoan.currentConversation',c.id);
    state.conversations.set(c.id,c);
    updateSummary(c);
    return c;
  }).finally(()=> {
    creating=null;
  });
  return creating;
}
function navigate(view) {
  if(!['home','workspace'].includes(view))return;
  if(state.view==='voice')stopVoice();
  else if(bi.state().visible)bi.close();
  if(state.currentId)persistDraft(state.currentId);
  state.view=view;
  state.overlay=null;
  location.hash='#/'+view;
  if(view==='workspace')ensureConversation().then(render).catch(showError);
  else render();
}
async function selectConversation(id) {
  if(voiceController)stopVoice();else if(bi.state().visible)bi.close();
  const epoch=++loadEpoch;
  if(state.currentId)persistDraft(state.currentId);
  state.currentId=id;
  sessionStorage.setItem('xiaoan.currentConversation',id);
  state.view='workspace';
  state.overlay=null;
  state.loading=true;
  location.hash='#/workspace';
  render();
  try {
    await loadConversation(id);
  }catch(error) {
    if(epoch===loadEpoch)notify(error.message);
  }finally {
    if(epoch===loadEpoch) {
      state.loading=false;
      render();
    }
  }
}
async function newConversation() {
  if(state.currentId)persistDraft(state.currentId);
  const data=await request('/api/conversations',json('POST', {}));
  const c= {
    ...data.conversation,
    messages:[],
    resources:[],
    draft:''
  };
  state.conversations.set(c.id,c);
  updateSummary(c);
  await selectConversation(c.id);
  return c;
}
async function runCase(caseId) {
  if(state.caseStarting)return;
  const preset=caseId===IMAGE_CASE.id ? IMAGE_CASE : STARTERS.find(x=>x.id===caseId);
  if(!preset)return;
  if(!state.status?.capabilities?.text || caseId===IMAGE_CASE.id && !state.status?.capabilities?.vision){notify('该能力暂不可用，请稍后重试。');return;}
  state.caseStarting=true;
  try {
    const conversation=await newConversation();
    state.caseStarting=false;
    return startTurn(preset.question,{conversationId:conversation.id,imageCaseId:caseId===IMAGE_CASE.id?caseId:null});
  } finally {state.caseStarting=false;}
}
async function runDocumentCase(){
 if(state.caseStarting)return;if(!state.status?.capabilities?.documentCase){notify('周管控计划案例暂不可用，可添加资料继续问。');return;}
 if(state.attempts.has(state.currentId)){notify('请先等待或停止当前回答，再载入文档案例。');return;}
 state.caseStarting=true;
 try{
  navigate('workspace');const c=await ensureConversation();notify('正在载入周管控计划…');
  const result=await request('/api/conversations/'+encodeURIComponent(c.id)+'/document-case',json('POST',{id:DOCUMENT_CASE.id}));
  state.conversations.set(c.id,result.conversation);updateSummary(result.conversation);render();state.caseStarting=false;
  return startTurn(DOCUMENT_CASE.question,{conversationId:c.id});
 }catch(error){showError(error);}finally{state.caseStarting=false;}
}
function starterQuestions() {
  return `<section class="app-starters" aria-label="精选提问"><h2>试着问小安</h2><p>点击提问，查看回答与原文依据</p><div>${STARTERS.map(item=>`<button type="button" data-action="start-case" data-id="${e(item.id)}" ${state.caseStarting?'disabled':''}>${icons.book}<span>${e(item.label)}</span>${icons.arrow}</button>`).join('')}</div></section>`;
}
function brand() {
  return `<button type="button" class="brand" data-action="home" aria-label="小安工作台，返回HOME">
<span class="brand-mark">${icons.bolt}</span>
<span>小安工作台</span>
</button>`;
}
function nav(cls='view-navigation') {
  return `<nav class="${cls}" aria-label="主导航">${[['home','首页','home'],['workspace','文字问答','chat'],['open-bi','违章积分看板','chart'],['voice','全屏语音','mic']].map(([action,label,glyph])=>`<button class="nav-item ${state.view===action?'selected':''}" type="button" data-action="${action}" ${state.view===action?'aria-current="page"':''}>${icons[glyph]}<span>${label}</span>
</button>`).join('')}</nav>`;
}
function statusBar() {
  return `<div class="app-status-bar ${state.statusError?'app-status-error':''}">
<strong>文字问答与资料溯源</strong>
<span>${state.statusError?'服务连接失败':!state.status?'正在连接服务':state.status.capabilities?.text?'文字服务已配置':'文字服务尚未配置'}</span>
</div>`;
}
function home() {
 return `<div class="workspace-shell presentation-home" data-home-page>${sidebar()}<main class="main-workspace"><header class="workspace-header"><span>工作台 / 首页</span><span class="presentation-domain">电力安全监察</span></header><div class="presentation-home-scroll"><section class="presentation-hero"><div data-presentation-orb data-framing="wide" class="presentation-home-orb"></div><h1>你好，我是小安</h1><p>电力安全监察，让每一次回答有据可依</p><div class="home-entry-actions"><button class="home-voice-entry" type="button" data-action="voice">${icons.mic}开始语音对话</button><button class="home-text-entry" type="button" data-action="workspace">${icons.chat}文字提问</button></div>${starterQuestions()}</section><section class="starter-grid app-home-cards">${[
 ['workspace','book','规程问答与溯源','自由提问，点击引用核对原文'],[state.status?.capabilities?.documentCase?'document-case':'document','file','围绕文档持续提问',state.status?.capabilities?.documentCase?'今天有哪些作业现场？哪些作业点需重点关注？':'添加资料，持续在同一会话提问'],['image-case','image','图片违章识别','查看现场风险与对应标注'],['open-bi','chart','违章积分看板分析','点击或语音打开，继续同一会话']
 ].map(([action,glyph,title,description])=>`<button class="starter-card" type="button" data-action="${action}"><span class="starter-icon">${icons[glyph]}</span><span class="starter-title">${title}</span><span class="starter-description">${description}</span>${icons.arrow}</button>`).join('')}</section><p class="presentation-home-foot">依据可核验 · AI建议需结合现场复核<span>进入语音才连接数字人 · 文字问答不启动媒体</span></p></div></main></div>`;
}
function sidebar() {
  return `<aside class="sidebar" aria-label="会话与导航">${brand()}<button class="new-chat-button" type="button" data-action="new-chat" title="新建会话" aria-label="新建会话">${icons.plus}<span>新会话</span>
</button>${nav()}<div class="conversation-list">
<h2>会话</h2>
<nav aria-label="选择会话">${state.summaries.map(c=>`<button type="button" class="conversation-link ${c.id===state.currentId?'selected':''}" data-action="select-chat" data-id="${e(c.id)}" title="${e(c.title||'新会话')}">
<span>${e(c.title||'新会话')}</span>${state.attempts.has(c.id)?'<span class="conversation-activity" aria-label="本轮尚未结束"></span>':''}</button>`).join('')}</nav>
</div>
<div class="sidebar-footer">${state.status?.authentication?.enabled?'<button type="button" class="text-button" data-action="logout">退出登录 · 忘记此设备</button>':''}
<p>资料与历史保存在服务器<span>普通页面不启动数字人</span>
</p>
</div>
</aside>`;
}
function empty() {
  return `<div class="app-empty">
<span class="section-kicker">当前会话 · 自由提问</span>
<h1>你想了解什么？</h1>
<p>直接输入问题，或添加资料后围绕原文继续问。资料会持续留在当前会话中。</p>
<div class="app-empty-hint">${icons.file}<span>支持TXT、Markdown；每份最多${Math.round((state.status?.uploads?.maxBytes||2097152)/1048576)}MB。引用会展示可核验的原文依据。</span>
</div>
${starterQuestions()}<button class="app-inline-image-case" type="button" data-action="image-case">${icons.image}<span><strong>施工现场违章识别</strong><small>${e(IMAGE_CASE.question)}</small></span>${icons.arrow}</button>
</div>`;
}
function locationText(s) {
  const loc=s.location;
  if(typeof loc==='string')return loc;
  const parts=[];
  for(const key of ['chapter','article','clause','section'])if(loc?.[key]&&!parts.includes(String(loc[key])))parts.push(String(loc[key]));
  if(loc?.pages) {
    const pages=Array.isArray(loc.pages)?loc.pages.join('、'):String(loc.pages);
    if(pages)parts.push(/页/.test(pages)?pages:'第'+pages+'页');
  }return parts.join(' · ')||'未提供章节/条款定位';
}
function sourceList(m) {
  return m.sources?.length?`<div class="message-sources">
<span class="source-label">参考原文</span>${m.sources.map((s,i)=>`<button class="source-chip" type="button" data-action="source" data-message="${e(m.id)}" data-source="${e(s.id)}">
<span class="source-number">${e(s.id)}</span>
<span>${e(s.name||'来源文档')}<small>${e(locationText(s))}</small>
</span>${icons.arrow}</button>`).join('')}</div>`:'';
}
function messageStatus(m) {
  if(m.status==='failed')return '回答失败 · '+(m.error?.userMessage||m.error||'本轮未完成');
  if(['cancelled','stopped'].includes(m.status))return '已停止 · 保留已有内容';
  if(m.status==='completed'&&m.suggestionsStatus==='pending')return '回答已完成 · 正在生成建议问题';
  if(['completed','success'].includes(m.status))return '本轮回答已完成';
  return !m.text&&m.attachments?.some(a=>a.kind==='image')?'正在识别图片并组织回答…':'正在回答…';
}
function messageParts(m) {
  const failed=['failed','cancelled','stopped'].includes(m.status);
  const question=m.runId?current()?.messages.find(item=>item.role==='user'&&item.runId===m.runId)?.text||'':'';
  return {
    sources:sourceList(m),
    annotation:(m.status==='completed'?renderImageResult(m):'')+renderBIMessage(m,{question}),
    footer:`<span class="app-message-status status-${e(m.status)}">${e(messageStatus(m))}</span>
<span class="message-tools">${state.view==='voice'&&m.status==='completed'&&m.text?`<button type="button" class="text-button" data-action="voice-replay" data-message="${e(m.id)}" title="重播这条真实回答">重播</button>`:''}${failed&&m.runId?`<button class="text-button" type="button" data-action="retry" data-run="${e(m.runId)}" data-message="${e(m.id)}">${icons.retry}重试原问题</button>`:''}${m.text?`<button class="icon-button" type="button" data-action="copy" data-message="${e(m.id)}" title="复制回答" aria-label="复制回答">${icons.copy}</button>`:''}</span>`,
    suggestions:m.suggestions?.length?`<div class="suggestions">
<p>继续提问</p>
<div>${m.suggestions.slice(0,3).map(q=>`<button type="button" data-action="suggestion" data-question="${e(q)}">
<span>${e(q)}</span>${icons.arrow}</button>`).join('')}</div>
</div>`:m.suggestionsStatus==='failed'?'<p class="app-suggestion-note failed">相关问题暂时不可用，已完成的回答保留。</p>':''
  };
}
function renderMessage(m) {
  const mine=m.role==='user',p=mine? {}:messageParts(m);
  return `<article class="message ${mine?'message-user':'message-assistant'}" data-message-id="${e(m.id)}">
<div class="message-heading">${mine?'我':`<span class="assistant-mark">${icons.layers}</span>小安`}</div>
<div class="message-content">${mine&&m.attachments?.length?`<div class="message-attachments">${m.attachments.map(a=>a.kind==='image'?`<button type="button" class="app-message-image" data-action="image-details" data-message="${e(m.id)}" data-id="${e(a.id)}" aria-label="查看本轮图片${e(a.name)}"><img src="${e(a.url)}" alt="本轮识别图片${e(a.name)}"><span>${e(a.name)} · 查看大图</span></button>`:`<span class="message-file">${icons.file}<span>${e(a.name)}</span></span>`).join('')}</div>`:''}<div class="message-body" data-message-body>${!mine&&m.status==='completed'?renderAnswer(m.text||''):e(m.text||'')}</div>${mine?'':`<div data-annotation>${p.annotation}</div><div data-sources>${p.sources}</div>
<div class="message-footer" data-footer>${p.footer}</div>
<div data-suggestions>${p.suggestions}</div>`}</div>
</article>`;
}
function resources(c) {
  const locked=Boolean(state.attempts.get(c.id)&&!state.attempts.get(c.id).accepted);
  const imageMessage=[...c.messages].reverse().find(m=>m.role==='user'&&m.attachments?.some(a=>a.kind==='image')),image=imageMessage?.attachments?.find(a=>a.kind==='image');
  return `<div class="attachment-tray" aria-label="持续使用的会话资料">${image?`<button class="attachment-chip app-context-image" type="button" data-action="image-details" data-message="${e(imageMessage.id)}" data-id="${e(image.id)}"><img src="${e(image.url)}" alt=""><span>当前图片 · ${e(image.name)}<small>可继续针对这张图提问</small></span></button>`:''}${c.resources.map(r=>`<div class="attachment-chip app-resource-chip">
<span class="attachment-document">${icons.file}<span>${e(r.name)}</span>
</span>
<span class="app-resource-state">${e(r.state==='ready'?'已就绪':r.state||'已添加')}</span>
<button class="attachment-remove" type="button" data-action="remove-resource" data-conversation="${e(c.id)}" data-id="${e(r.id)}" title="不再用于后续提问；历史依据保留" aria-label="移除资料${e(r.name)}" ${locked?'disabled':''}>${icons.close}</button>
</div>`).join('')}${(state.uploads.get(c.id)||[]).map(f=>`<div class="attachment-chip">
<span>${e(f.name)}</span>
<span class="app-resource-state ${f.error?'app-resource-error':''}">${e(f.error||'正在上传…')}</span>
</div>`).join('')}</div>`;
}
function submission(c) {
  const a=state.attempts.get(c.id);
  if(!a)return '';
  if(a.phase==='unconfirmed')return `<div class="submission-notice is-uncertain">
<p>${e(a.notice||'本轮状态尚未确认。已保留原问题和资料，不会自动重复提交。')}</p>${a.runId?`<button type="button" data-action="check-run" data-id="${e(a.runId)}">核对本轮状态</button>`:'<button type="button" data-action="retry-submission">按原提交重试</button>'}</div>`;
  if(a.progressNotice)return `<div class="submission-notice" data-progress-notice data-progress-code="${e(a.progressCode)}">
<p>${e(a.progressNotice)}</p>
</div>`;
  if(a.accepted)return '';
  return `<div class="submission-notice">
<p>${a.cancelRequested?'已请求停止，正在确认本轮是否受理…':'正在提交本轮问题…'}</p>
</div>`;
}
function workspace() {
  const c=current();
  return `<div class="workspace-shell app-workspace">${sidebar()}<main class="main-workspace">
<header class="workspace-header">
<div>
<span class="workspace-eyebrow">当前会话 / ${state.view==='dashboard'?'违章积分看板':'文字问答'}</span>
<p>${e(c?.title||'新会话')}</p>
</div>
<span class="app-session-state" data-draft-state>草稿自动保存</span>
</header>${state.status&&!state.status.capabilities.text?'<p class="app-warning">文字服务尚未配置。你仍可添加并保留资料和草稿；当前不会生成答案。</p>':''}<div class="work-area ${state.view==='dashboard'?'app-bi-layout':'chat-layout'}">${state.view==='dashboard'?'<div class="bi-ordinary-host" data-bi-host>'+renderBIPanel(bi.state())+'</div>':''}
<section class="conversation-panel" data-conversation-surface="${e(c?.id||'')}" aria-label="当前会话问答">${state.loading||!c?'<p class="app-loading">正在读取会话…</p>':`<div class="message-scroll" data-message-scroll>
<div class="messages" data-messages>${c.messages.length?c.messages.map(renderMessage).join(''):empty()}</div>
<button class="app-read-notice" type="button" data-action="latest" hidden>有新内容 · 回到底部</button>
</div>
<div class="app-resources" data-resources>${resources(c)}</div>
<div class="composer-wrap">
<div data-submission role="status" aria-live="polite" aria-atomic="true">${submission(c)}</div>
<form id="composer-form" class="composer">
<label class="sr-only" for="composer">输入问题</label>
<textarea id="composer" rows="2" placeholder="输入问题，或添加资料后继续问…" maxlength="8000">${e(c.draft)}</textarea>
<div class="composer-toolbar">
<button class="composer-action" type="button" data-action="upload" title="添加TXT或Markdown文档">${icons.plus}<span>添加资料</span>
</button>
<button class="send-button" id="send-button" type="submit">
<span data-send-icon>${icons.send}</span>
<span data-send-label>发送</span>
</button>
</div>
</form>
<p class="composer-note app-composer-note">
<span>TXT / MD · 每份最多2MB · 资料持续用于当前会话</span>
<span>Enter发送 · Shift+Enter换行</span>
</p>
</div>`}</section>
</div>
</main>
</div>`;
}
function overlay() {
  const o=state.overlay;
  if(!o)return '';
  let content,title;
  if(o.type==='source') {
    const s=o.source;
    title=s.location?.kind==='work-plan'?'表格依据':'原文依据';
    content=`<p class="app-source-verification ${s.verification==='verified'?'':'app-source-unverified'}">${s.checking?'正在核验本次回答的完整原文依据…':s.checkError?'依据核验暂未完成，可关闭后重新打开重试。':s.verification==='verified'?(s.location?.kind==='work-plan'?'已匹配本次表格摘录；汇总数字由程序统计，红色标记为本次参考依据。':'原文已匹配，红色标记为完整引用依据。'):'当前来源尚无已核验的逐字引用；仅展示检索原文，不标红推测依据。'}</p>
<h3 class="source-document-title">${e(s.name||'来源文档')}</h3>
<dl class="source-metadata">
<div>
<dt>${s.location?.kind==='work-plan'?'表格位置':'章节位置'}</dt>
<dd>${e(locationText(s))}</dd>
</div>
<div>
<dt>${s.origin==='upload'?'上传快照':'资料版本'}</dt>
<dd>${s.origin==='upload'?'内容指纹 '+e(String(s.version||'').slice(0,12)):s.versionKnown?e(s.version):'当前检索快照（原文版本未知）'}</dd>
</div>
</dl>
<div class="reading-heading">${s.location?.kind==='work-plan'?'表格摘录与统计口径':'相邻原文'}</div>
<div class="evidence-text">${renderEvidence(s.context||s.text||s.quote,s)}</div>${s.parentText?`<details class="parent-evidence">
<summary>展开所在完整父片段</summary>
<div class="evidence-text">${renderEvidence(s.parentText,s)}</div>
</details>`:''}`;
  }else if(o.type==='voice-history'){
    title='当前会话完整历史';content='<div class="voice-history-surface" data-voice-history data-message-scroll><div data-messages>'+((current()?.messages||[]).map(renderMessage).join('')||'<p>对话会保留在当前会话。</p>')+'</div></div>';
  }else if(o.type==='annotation') {
    title='本轮风险标注';content=renderImageResult(o.message,{large:true});
  }else if(o.type==='image') {
    title='现场图片';
    content=`<figure class="app-image-view"><img src="${e(o.image.url)}" alt="${e(o.image.name)}"><figcaption>${e(o.image.name)} · 本轮使用的原图片</figcaption></figure>`;
  }else {
    title=o.title;
    content=`<div class="help-intro">${e(o.title)}</div>
<p class="drawer-footnote">${e(o.text)}</p>`;
  }
  return `<div class="overlay-layer">
<button type="button" class="overlay-scrim" data-action="close-overlay" aria-label="关闭详情">
</button>
<aside class="detail-drawer" role="dialog" aria-modal="true" aria-labelledby="drawer-title">
<header>
<div>
<span class="section-kicker">小安工作台 · 详情</span>
<h2 id="drawer-title">${e(title)}</h2>
</div>
<button type="button" class="icon-button" data-action="close-overlay" aria-label="关闭详情" title="关闭详情">${icons.close}</button>
</header>
<div class="drawer-content">${content}</div>
</aside>
</div>`;
}
let locatedEvidence='';
function locateEvidence(){
 const o=state.overlay,key=o?.type==='source'?o.runId+':'+o.source.id+':'+o.source.verification:'';
 if(!key){locatedEvidence='';return;}
 if(key===locatedEvidence)return;
 const mark=app.querySelector('.evidence-text mark');if(!mark)return;
 locatedEvidence=key;requestAnimationFrame(()=>{if(mark.isConnected)mark.scrollIntoView({block:'center',behavior:'instant'});});
}
function render() {
  const focused=document.activeElement,caret=focused?.id==='composer'?[focused.selectionStart,focused.selectionEnd]:null;
  const previousId=app.querySelector('[data-conversation-surface]')?.dataset.conversationSurface;
  const previousScroll=app.querySelector('[data-message-scroll]');
  if(previousId&&previousScroll) {
    scrollPositions.set(previousId,{
      top:previousScroll.scrollTop,
      atBottom:previousScroll.scrollHeight-previousScroll.scrollTop-previousScroll.clientHeight<100
    });
  }
  if(state.view==='voice'){
    if(!app.querySelector('[data-voice-surface]'))app.innerHTML=`<div class="app-surface">${renderVoiceShell(current()||{messages:[]},{escapeHtml:e,icons,renderMessage,authenticationEnabled:state.status?.authentication?.enabled})}</div><div data-voice-overlays></div>`;
    app.querySelector('.app-surface').inert=!!state.overlay;app.querySelector('[data-voice-overlays]').innerHTML=overlay();syncMessages(state.currentId);updateVoice();patchBI();if(state.overlay)app.querySelector('[role="dialog"] button')?.focus({preventScroll:true});locateEvidence();document.title='语音对话 · 小安工作台';return;
  }
  app.innerHTML=statusBar()+`<div class="app-surface" ${state.overlay?'inert':''}>${state.view==='home'?home():workspace()}</div>${overlay()}`;
  for(const node of app.querySelectorAll('[data-message-id]')) {
    const m=current()?.messages.find(x=>x.id===node.dataset.messageId);
    if(m?.role==='assistant') {
      const p=messageParts(m);
      for(const key of ['annotation','sources','footer','suggestions'])node.querySelector('[data-'+key+']').dataset.signature=p[key];
    }
  }
  const input=document.getElementById('composer');
  if(caret&&input&&!state.overlay&&previousId===state.currentId) {
    input.focus( {
      preventScroll:true
    });
    input.setSelectionRange(...caret);
  }
  const scroller=app.querySelector('[data-message-scroll]');
  const saved=scrollPositions.get(state.currentId);
  if(scroller)scroller.scrollTo({top:saved&&!saved.atBottom?saved.top:scroller.scrollHeight});
  if(state.overlay)app.querySelector('[role="dialog"] button')?.focus( {
    preventScroll:true
  });
  locateEvidence();
  updateComposer();
  paintDraft();
  syncPresentation(app,{});document.title=(state.view==='home'?'HOME':'文字问答')+' · 小安工作台';
}
function updateComposer() {
  const c=current(),input=document.getElementById('composer'),button=document.getElementById('send-button');
  if(!c||!input||!button)return;
  const a=state.attempts.get(c.id),busy=Boolean(a||c.activeRunId),hasText=Boolean(c.draft.trim()),uncertain=a?.phase==='unconfirmed',submitting=a&&!a.accepted&&!uncertain;
  const uploading=(state.uploads.get(c.id)||[]).some(x=>!x.error);
  const stop=busy&&!hasText&&!uncertain,label=submitting?'提交中':uncertain?'待核对':stop?'停止':busy?'打断并发送':'发送';
  button.type=stop?'button':'submit';
  button.dataset.action=stop?'stop':'send';
  button.disabled=Boolean(submitting||uncertain||uploading||!state.status?.capabilities?.text||(!busy&&!hasText));
  button.setAttribute('aria-label',label);
  button.querySelector('[data-send-label]').textContent=label;
  button.querySelector('[data-send-icon]').innerHTML=stop?icons.stop:icons.send;
  const upload=app.querySelector('[data-action="upload"]');
  if(upload)upload.disabled=Boolean(a&&!a.accepted);
  input.style.height='auto';
  input.style.height=Math.min(input.scrollHeight,160)+'px';
}
function syncMessages(id,surface=app) {
  if(id!==state.currentId||!['workspace','voice','dashboard'].includes(state.view))return;
  const c=current(),host=surface.querySelector('[data-messages]'),scroller=surface===app?app.querySelector('[data-message-scroll]'):surface;
  if(!host)return;
  const follows=scroller.scrollHeight-scroller.scrollTop-scroller.clientHeight<100;
  if(c.messages.length) {
    if(!host.querySelector('[data-message-id]'))host.innerHTML='';
    const nodes=new Map([...host.children].filter(n=>n.dataset.messageId).map(n=>[n.dataset.messageId,n]));
    for(const m of c.messages) {
      let node=nodes.get(m.id);
      if(!node) {
        host.insertAdjacentHTML('beforeend',renderMessage(m));
        node=host.lastElementChild;
        nodes.set(m.id,node);
      }
      const body=node.querySelector('[data-message-body]'),text=String(m.text||'');
      if(body && m.role==='assistant' && m.status==='completed') {
        if(body.dataset.formatted!==text) {body.innerHTML=renderAnswer(text);body.dataset.formatted=text;}
      } else if(body) {
        if(body.childNodes.length!==1||body.firstChild.nodeType!==Node.TEXT_NODE)body.replaceChildren(document.createTextNode(text));
        else if(body.firstChild.data!==text) {
          if(text.startsWith(body.firstChild.data))body.firstChild.appendData(text.slice(body.firstChild.data.length));
          else body.firstChild.replaceData(0,body.firstChild.length,text);
        }
      }
      if(m.role!=='user') {
        const p=messageParts(m);
        for(const key of ['annotation','sources','footer','suggestions']) {
          const part=node.querySelector('[data-'+key+']');
          if(part.dataset.signature!==p[key]) {
            part.innerHTML=p[key];
            part.dataset.signature=p[key];
          }
        }
      }
    }
  }else if(state.view==='voice'){if(!host.querySelector('.voice-mini-chat-empty'))host.innerHTML='<p class="voice-mini-chat-empty">对话会显示在这里。说出问题即可开始，引用和回答保留在当前会话。</p>';}else if(!host.querySelector('.app-empty'))host.innerHTML=empty();
  if(follows)scroller.scrollTo( {
    top:scroller.scrollHeight
  });
  else {const readNotice=surface.querySelector('.app-read-notice');if(readNotice)readNotice.hidden=false;}
  const notice=app.querySelector('[data-submission]');
  if(notice) {
    const content=submission(c);
    if(notice.dataset.signature!==content) {
      notice.innerHTML=content;
      notice.dataset.signature=content;
    }
  }
  const tray=app.querySelector('[data-resources]');
  if(tray)tray.innerHTML=resources(c);
  const title=app.querySelector('.workspace-header p');
  if(title)title.textContent=c.title||'新会话';
  updateComposer();
  paintActivities();
  if(surface===app&&state.overlay?.type==='voice-history'){const history=app.querySelector('[data-voice-history]');if(history)syncMessages(id,history);}
}
function paintActivities() {
  for(const n of app.querySelectorAll('.conversation-link')) {
    const c=state.conversations.get(n.dataset.id);
    if(c)n.querySelector('span').textContent=c.title||'新会话';
    const active=state.attempts.has(n.dataset.id),dot=n.querySelector('.conversation-activity');
    if(!active)dot?.remove();
    else if(!dot)n.insertAdjacentHTML('beforeend','<span class="conversation-activity" aria-label="本轮尚未结束"></span>');
  }
}
function mergeRun(id,data) {
  const c=state.conversations.get(id);
  if(!c)return;
  for(const m of data.messages||[]) {
    const index=c.messages.findIndex(x=>x.id===m.id);
    if(index>=0)c.messages[index]=m;
    else c.messages.push(m);
  }
  if(terminal(data.run?.status)) {
    const a=state.attempts.get(id);
    if(a)a.done=true;
    c.activeRunId=null;
    state.attempts.delete(id);
  }else {
    c.activeRunId=data.run?.id||c.activeRunId;
    state.attempts.set(id, {
      ...state.attempts.get(id),
      accepted:true,
      runId:c.activeRunId,
      phase:'unconfirmed',
      notice:'服务器仍在处理，本页没有恢复实时连接。可核对状态或停止；不会后台轮询。'
    });
  }
  syncMessages(id);
}
async function checkRun(id,runId) {
  const data=await request('/api/runs/'+encodeURIComponent(runId));
  mergeRun(id,data);
  return data;
}
async function recover(id,a) {
  if(!state.conversations.has(id)||a.recovering||a.done)return;
  a.recovering=true;
  try {
    if(!a.runId) {
      const found=await request('/api/conversations/'+encodeURIComponent(id)+'/submissions/'+encodeURIComponent(a.key));
      if(found.state==='accepted')a.runId=found.runId;
      else {
        a.phase='unconfirmed';
        a.notice='未找到本次受理记录，原问题和资料已保留。可以按原提交键显式重试。';
        syncMessages(id);
        return;
      }
    }
    await checkRun(id,a.runId);
  }catch {
    a.phase='unconfirmed';
    a.notice='连接中断，本轮结果尚未确认。不会自动重问；请核对本轮状态。';
    syncMessages(id);
  }
  finally {
    a.recovering=false;
  }
}
async function cancel(id) {
  const a=state.attempts.get(id),c=state.conversations.get(id),runId=a?.runId||c?.activeRunId;
  if(!runId) {
    if(a) {
      a.cancelRequested=true;
      syncMessages(id);
    }return false;
  }
  const result=await request('/api/runs/'+encodeURIComponent(runId)+'/cancel',json('POST', {}));
  if(terminal(result.run?.status)) {
    await checkRun(id,runId);
    return true;
  }if(a)a.cancelRequested=true;
  syncMessages(id);
  return false;
}
function applyEvent(id,a,event) {
  if(state.attempts.get(id)!==a||event.runId&&a.runId&&event.runId!==a.runId)return;
  if(Number.isInteger(event.seq)) {
    if(event.seq<=a.seq)return;
    a.seq=event.seq;
  }
  const c=state.conversations.get(id),p=event.payload|| {};
  if(!c)return;
  if(event.type==='notice') {
    a.progressNotice=typeof p.userMessage==='string'?p.userMessage:'';
    a.progressCode=typeof p.code==='string'?p.code:'';
    syncMessages(id);
    return;
  }
  if(event.type==='accepted') {
    a.runId=event.runId;
    a.accepted=true;
    a.phase='streaming';
    c.activeRunId=a.runId;
    for(const m of [p.userMessage,p.assistantMessage])if(m&&!c.messages.some(x=>x.id===m.id))c.messages.push(m);
    a.answerId=p.assistantMessage?.id;
    if(!c.title||c.title==='新会话')c.title=a.question.slice(0,24);
    if(a.clearDraft&&c.draft===a.originalDraft&&(drafts.get(id)?.revision||0)===a.draftRevision) {
      markDraft(id,'');
      if(state.currentId===id) {
        const input=document.getElementById('composer');
        if(input&&!composing)input.value='';
      }persistDraft(id);
    }
    updateSummary(c);
    if(a.cancelRequested)cancel(id).catch(showError);
  }else {
    const m=c.messages.find(x=>x.id===a.answerId)||c.messages.find(x=>x.runId===a.runId&&x.role==='assistant');
    if(!m)return;
    if(event.type==='delta'){m.text=String(m.text||'')+String(p.text||'');if(!a.voiceContext?.signal.aborted)a.voiceContext?.onUpdate(m.text);}
    if(event.type==='answer_done') {
      a.progressNotice='';
      a.progressCode='';
      m.text=p.text??m.text;
      m.sources=p.sources||[];
      m.provenance=p.provenance;
      m.status='completed';
      m.suggestionsStatus=p.provenance?.kind==='bi-control'?'not_applicable':'pending';
      a.answerDone=true;
      if(!a.voiceContext?.signal.aborted)a.voiceContext?.onUpdate(m.text);
    }
    if(event.type==='suggestions') {
      m.suggestions=p.suggestions||[];
      m.suggestionsStatus=m.suggestions.length===3?'completed':'failed';
    }
    if(event.type==='suggestions_failed')m.suggestionsStatus='failed';
    if(event.type==='error') {
      a.progressNotice='';
      a.progressCode='';
      m.error= {
        code:p.code,
        userMessage:p.userMessage||'本轮回答未完成'
      };
      if(!a.answerDone)m.status='failed';
      else m.suggestionsStatus='failed';
    }
    if(event.type==='done') {
      a.progressNotice='';
      a.progressCode='';
      a.done=true;
      c.activeRunId=null;
      if(!a.answerDone)m.status=p.status||m.status;
      if(a.answerDone&&m.suggestionsStatus==='pending')m.suggestionsStatus='failed';
      state.attempts.delete(id);
    }
  }
  syncMessages(id);
  if(state.view==='voice')updateVoice();
}
async function readEvents(response,id,a) {
  if(!response.body)throw new Error('流式连接不可用');
  const reader=response.body.getReader(),decoder=new TextDecoder();
  let buffer='';
  function blocks(final=false) {
    buffer=buffer.replace(/\r\n/g,'\n');
    let end;
    while((end=buffer.indexOf('\n\n'))>=0) {
      const block=buffer.slice(0,end);
      buffer=buffer.slice(end+2);
      const text=block.split('\n').filter(l=>l.startsWith('data:')).map(l=>l.slice(5).trimStart()).join('\n');
      if(text)applyEvent(id,a,JSON.parse(text));
    }if(final&&buffer.trim()) {
      buffer+='\n\n';
      blocks();
    }
  }
  while(true) {
    const {
      done,value
    }=await reader.read();
    if(done)break;
    buffer+=decoder.decode(value, {
      stream:true
    });
    blocks();
  }buffer+=decoder.decode();
  blocks(true);
}
async function startTurn(question, {
  retryRunId=null,
  attempt=null,
  conversationId=null,
  imageCaseId=null,
  clearDraft=false,
  voiceContext=null,
  biInput=null
}= {}) {
  if(!String(question).trim())return;
  if(String(question).length>8000) {
    notify('请输入不超过8000字的问题，草稿已保留。');
    return;
  }const c=conversationId?await loadConversation(conversationId):await ensureConversation(),id=c.id;
  if(!state.status?.capabilities?.text&&!biInput?.action) {
    notify('文字服务尚未配置，问题与资料已保留。');
    return;
  }
  if((state.uploads.get(id)||[]).some(x=>!x.error)) {
    notify('资料仍在上传，请完成后发送。');
    return;
  }
  const existing=state.attempts.get(id);
  if(existing&&!attempt) {
    if(!existing.runId) {
      notify('上一轮提交尚未确认，请先核对。');
      return;
    }if(!await cancel(id)) {
      notify('正在确认上一轮停止，请稍后发送。');
      return;
    }
  }
  if(!attempt&&!retryRunId&&!imageCaseId&&!biInput&&(bi.state().visible||/(?:BI|看板)/i.test(question)))biInput=bi.reference(id);
  if(!attempt&&!retryRunId&&bi.state().loading&&biInput){notify('看板范围仍在切换，请稍候重试。');return;}
  const a=attempt|| {
    key:uid(),question:String(question).trim(),originalDraft:String(question),retryRunId,imageCaseId,biInput,clearDraft,draftRevision:drafts.get(id)?.revision||0,seq:-1,accepted:false,phase:'submitting',controller:new AbortController()
  };
  a.phase='submitting';
  a.recovering=false;
  a.voiceContext=voiceContext;
  const voiceAbort=()=>{a.cancelRequested=true;void cancel(id).catch(()=>{});};
  voiceContext?.signal.throwIfAborted();voiceContext?.signal.addEventListener('abort',voiceAbort,{once:true});
  state.attempts.set(id,a);
  syncMessages(id);
  paintActivities();
  try {
    const response=await fetch('/api/conversations/'+encodeURIComponent(id)+'/turns', {
      method:'POST',
      credentials:'same-origin',
      headers: {
        'Content-Type':'application/json',
        'Accept':'text/event-stream'
      },
      body:JSON.stringify( {
        question:a.question,
        idempotencyKey:a.key,
        ...(a.biInput?{bi:a.biInput}:{}),
        ...(a.imageCaseId?{imageCaseId:a.imageCaseId}:{}),
        ...(a.retryRunId? {
          retryRunId:a.retryRunId
        }: {})
      }),
      signal:a.controller.signal
    });
    requireAuthentication(response);
    if(!response.ok) {
      const p=await response.json().catch(()=>null);
      const error=new Error(p?.error?.userMessage||'本轮未受理，问题与资料已保留。');
      error.confirmedRejected=true;
      throw error;
    }
    await readEvents(response,id,a);
    if(!a.done)await recover(id,a);
  }catch(error) {
    if(error.confirmedRejected) {
      state.attempts.delete(id);
      notify(error.message);
      syncMessages(id);
      if(voiceContext)throw error;
    }else if(!a.done)await recover(id,a);
  }finally{voiceContext?.signal.removeEventListener('abort',voiceAbort);}
  const result=c.messages.find(m=>m.id===a.answerId);
  if(voiceContext){voiceContext.signal.throwIfAborted();if(result?.status!=='completed')throw Error(result?.error?.userMessage||'本轮结果尚未确认，请核对状态后重试。');}
  return result?.status==='completed'?{text:result.text,sources:result.sources||[],runId:result.runId,id:result.id}:null;
}
async function uploadFiles(files,id) {
  const c=state.conversations.get(id);
  if(!c)return;
  const entries=state.uploads.get(id)||[];
  state.uploads.set(id,entries);
  for(const file of files) {
    const entry= {
      id:uid(),
      name:file.name,
      error:''
    };
    entries.push(entry);
    syncMessages(id);
    try {
      const max=state.status?.uploads?.maxBytes||2097152;
      if(!/\.(txt|md)$/i.test(file.name))throw new Error('仅支持TXT或Markdown文件');
      if(file.size>max)throw new Error('文件超过2MB限制');
      const bytes=new Uint8Array(await file.arrayBuffer()),encoding=bytes[0]===255&&bytes[1]===254?'utf-16le':bytes[0]===254&&bytes[1]===255?'utf-16be':'utf-8';
      let text;
      try {
        text=new TextDecoder(encoding, {
          fatal:true
        }).decode(bytes).replace(/^\uFEFF/,'');
      }catch {
        throw new Error('文本编码无法读取，请保存为UTF-8后上传');
      }
      if(!text.trim())throw new Error('文件内容为空');
      const data=await request('/api/conversations/'+encodeURIComponent(id)+'/resources',json('POST', {
        name:file.name,
        text
      }));
      c.resources.push(data.resource);
      entries.splice(entries.indexOf(entry),1);
    }catch(error) {
      entry.error=error.message;
    }syncMessages(id);
  }
  if(id!==state.currentId)notify('资料已处理至原发起会话：'+(c.title||'新会话'));
}
async function removeResource(id,rid) {
  await request('/api/conversations/'+encodeURIComponent(id)+'/resources/'+encodeURIComponent(rid), {
    method:'DELETE'
  });
  const c=state.conversations.get(id);
  if(c)c.resources=c.resources.filter(r=>r.id!==rid);
  syncMessages(id);
}
function info(title,text) {
  state.overlay= {
    type:'info',
    title,
    text
  };
  render();
}
function closeOverlay() {
  state.overlay=null;
  render();
  if(returnFocus)[...app.querySelectorAll('[data-action]')].find(n=>Object.entries(returnFocus).every(([key,value])=>n.dataset[key]===value))?.focus( {
    preventScroll:true
  });
}
const actions= {
  home:()=>navigate('home'),
  workspace:()=>navigate('workspace'),
  'new-chat':newConversation,
  'select-chat':n=>selectConversation(n.dataset.id),
  logout:async()=>{await Promise.allSettled([...drafts.keys()].map(persistDraft));await logout();},
  voice:startVoice,
  'end-voice':()=>navigate('workspace'),
  'voice-mute':()=>voiceController?.mute(),
  'voice-interrupt':()=>voiceController?.interrupt(),
  'voice-recover':()=>voiceController?.recover(),
  'voice-reconnect':()=>{stopVoice();return startVoice();},
  'voice-reconnect-media':()=>voiceController?.reconnectMedia(),
  'voice-replay':n=>{const m=n.dataset.message?current()?.messages.find(m=>m.id===n.dataset.message&&m.role==='assistant'&&m.status==='completed'):[...(current()?.messages||[])].reverse().find(m=>m.role==='assistant'&&m.status==='completed');if(m)return voiceController?.replay(m);},
  'voice-history':()=>{state.overlay={type:'voice-history'};render();},
  'open-bi':openBI,
  'close-bi':()=>bi.close(),
  'refresh-bi':()=>bi.refresh(),
  'reset-bi':()=>bi.select({unitId:'all',month:null,chart:'trend'}),
  'bi-chart':n=>bi.select({chart:n.dataset.chart}),
  'bi-question':n=>askBI(n.dataset.question),
  'start-case':n=>runCase(n.dataset.id),
  'image-case':()=>runCase(IMAGE_CASE.id),
  'document-case':runDocumentCase,
  'annotation-details':n=>{const message=current()?.messages.find(m=>m.id===n.dataset.message);if(message){returnFocus={...n.dataset};state.overlay={type:'annotation',message};render();}},
  'image-details':n=>{
    const image=current()?.messages.find(m=>m.id===n.dataset.message)?.attachments?.find(a=>a.kind==='image'&&a.id===n.dataset.id);
    if(image){returnFocus={...n.dataset};state.overlay={type:'image',image};render();}
  },
  document:async()=> {
    navigate('workspace');
    const target=await ensureConversation();
    render();
    uploadTarget=target.id;
    picker.click();
  },
  upload:async()=> {
    const target=await ensureConversation();
    uploadTarget=target.id;
    picker.click();
  },
  'remove-resource':n=>removeResource(n.dataset.conversation,n.dataset.id),
  stop:()=>{if(voiceActive())voiceController.interrupt();return cancel(state.currentId);},
  suggestion:n=>voiceActive()?voiceController.ask(n.dataset.question):startTurn(n.dataset.question),
  retry:n=> {
    const c=current(),m=c.messages.find(x=>x.id===n.dataset.message),u=c.messages.find(x=>x.runId===n.dataset.run&&x.role==='user');
    return startTurn(m?.input?.question||u?.text||'', {
      retryRunId:n.dataset.run
    });
  },
  'retry-submission':()=> {
    const a=state.attempts.get(state.currentId);
    if(a&&!a.runId)return startTurn(a.question, {
      attempt:a
    });
  },
  'check-run':n=>checkRun(state.currentId,n.dataset.id),
  source:async n=> {
    const m=current()?.messages.find(x=>x.id===n.dataset.message),s=m?.sources?.find(x=>x.id===n.dataset.source);
    if(s) {
      returnFocus= {
        ...n.dataset
      };
      state.overlay= {
        type:'source',
        runId:m.runId,
        source:structuredClone(s)
      };
      if(s.verification!=='verified' && m.status==='completed') state.overlay.source.checking=true;
      render();
      if(state.overlay?.source.checking) {
        const ownerConversation=state.currentId, runId=m.runId;
        try {
          const result=await request('/api/runs/'+encodeURIComponent(runId)+'/evidence/verify',json('POST',{}));
          m.sources=result.sources; syncMessages(ownerConversation);
          if(state.currentId===ownerConversation && state.overlay?.type==='source' && state.overlay.runId===runId && state.overlay.source.id===s.id) state.overlay.source=structuredClone(result.sources.find(item=>item.id===s.id)||s);
        } catch { if(state.currentId===ownerConversation && state.overlay?.runId===runId && state.overlay?.source.id===s.id) state.overlay.source={...s,checkError:true}; }
        if(state.currentId===ownerConversation && state.overlay?.type==='source' && state.overlay.runId===runId && state.overlay.source.id===s.id) render();
      }
    }
  },
  'close-overlay':closeOverlay,
  copy:async n=> {
    const m=current()?.messages.find(x=>x.id===n.dataset.message);
    if(m?.text) {
      try {
        await navigator.clipboard.writeText(m.text);
        notify('已复制回答。');
      }catch {
        notify('浏览器未允许复制，可以选择文字复制。');
      }
    }
  },
  latest:()=> {
    const scroller=app.querySelector('[data-message-scroll]');
    scroller?.scrollTo( {
      top:scroller.scrollHeight
    });
    app.querySelector('.app-read-notice').hidden=true;
  }
};
app.addEventListener('click',event=> {
  const node=event.target.closest('[data-action]');
  if(!node||node.disabled||node.dataset.action==='send')return;
  Promise.resolve(actions[node.dataset.action]?.(node)).catch(showError);
});
app.addEventListener('change',event=>{if(event.target.matches('[data-voice-device]'))void voiceController?.selectInput(event.target.value);if(event.target.matches('[data-bi-filter]')){const key=event.target.dataset.biFilter;bi.select({[key]:key==='month'?(event.target.value?Number(event.target.value):null):event.target.value}).catch(showError);}});
app.addEventListener('input',event=> {
  if(event.target.id==='composer') {
    markDraft(state.currentId,event.target.value);
    updateComposer();
    paintDraft();
  }
});
app.addEventListener('compositionstart',event=> {
  composing=true;
  if(event.target.id==='composer') {
    const m=drafts.get(state.currentId)|| {
      revision:0
    };
    drafts.set(state.currentId, {
      ...m,
      revision:m.revision+1
    });
  }
});
app.addEventListener('compositionend',()=> {
  composing=false;
});
app.addEventListener('submit',event=> {
  if(event.target.id!=='composer-form')return;
  event.preventDefault();
  if(!composing&&voiceActive()){const text=current()?.draft||'';if(text.trim()&&voiceController.ask(text)===true){markDraft(state.currentId,'');document.getElementById('composer').value='';void persistDraft(state.currentId);updateComposer();return;}}
  if(!composing)startTurn(current()?.draft||'', {
    clearDraft:true
  }).catch(showError);
});
app.addEventListener('keydown',event=> {
  if(event.target.id==='composer'&&event.key==='Enter'&&!event.shiftKey&&!event.isComposing&&!composing&&event.keyCode!==229) {
    event.preventDefault();
    const b=document.getElementById('send-button');
    if(b.disabled)return;
    if(b.dataset.action==='stop')Promise.resolve(actions.stop()).catch(showError);
    else event.target.form.requestSubmit();
  }
});
picker.addEventListener('change',()=> {
  const files=[...picker.files],id=uploadTarget;
  picker.value='';
  if(id)uploadFiles(files,id).catch(showError);
});
app.addEventListener('scroll',event=> {
  const s=event.target;
  if(s.matches?.('[data-message-scroll]')&&s.scrollHeight-s.scrollTop-s.clientHeight<40) {
    const b=app.querySelector('.app-read-notice');
    if(b)b.hidden=true;
  }
},true);
document.addEventListener('keydown',event=> {
  if(event.key==='Escape'&&state.overlay) {
    event.preventDefault();
    closeOverlay();
  }
  if(event.key!=='Tab'||!state.overlay)return;
  const dialog=app.querySelector('[role="dialog"]'),nodes=[...dialog.querySelectorAll('button,a[href],summary,input,[tabindex="0"]')].filter(n=>n.getClientRects().length);
  if(event.shiftKey&&document.activeElement===nodes[0]) {
    event.preventDefault();
    nodes.at(-1)?.focus();
  }else if(!event.shiftKey&&document.activeElement===nodes.at(-1)) {
    event.preventDefault();
    nodes[0]?.focus();
  }
});
window.addEventListener('hashchange',()=> {
  if(voiceActive()&&['#/voice','#/voice/bi'].includes(location.hash)){if(location.hash==='#/voice'&&bi.state().visible)bi.close();else if(location.hash==='#/voice/bi'&&!bi.state().visible)void openBI();return;}
  const view=location.hash==='#/dashboard'?'dashboard':location.hash==='#/workspace'?'workspace':'home';
  if(state.view==='voice')stopVoice();
  if(view!==state.view) {
    state.view=view;
    state.overlay=null;
    if(view==='dashboard')void openBI();
    else if(view==='workspace')ensureConversation().then(render).catch(showError);
    else render();
  }
});
window.addEventListener('pagehide',stopVoice);
window.addEventListener('xiaoan-auth-required',()=>{stopVoice();for(const a of state.attempts.values())a.controller?.abort();});
document.addEventListener('visibilitychange',()=> {
  if(document.visibilityState==='hidden')for(const id of drafts.keys())persistDraft(id);
});
async function boot() {
  render();
  const results=await Promise.allSettled([request('/api/status'),request('/api/conversations')]);
  if(results[0].status==='fulfilled')state.status=results[0].value;
  else state.statusError=results[0].reason.message;
  if(results[1].status==='fulfilled') {
    state.summaries=results[1].value.conversations||[];
    if(state.summaries.length) {
      const saved=sessionStorage.getItem('xiaoan.currentConversation');
      state.currentId=state.summaries.some(c=>c.id===saved)?saved:state.summaries[0].id;
    }
  }else state.statusError=results[1].reason.message;
  if(state.currentId) {
    try {
      await loadConversation(state.currentId);
    }catch(error) {
      state.statusError=error.message;
    }
  }
  if(state.view==='workspace'&&!state.statusError)await ensureConversation().catch(showError);
  if(state.view==='dashboard')await openBI();
  render();
  window.XIAOAN_APP_READY=true;
}
watchAuthentication();
boot().catch(error=> {
  state.statusError=error.message;
  render();
});
