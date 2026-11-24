import {OrbPresenter,OutputEnergy} from './orb.mjs';
const app=document.querySelector('#app'),overlay=document.querySelector('#overlay'),state={view:'home',phase:'ready',media:'orb',mode:'auto',muted:false,bi:false,devices:false,draft:'',attached:false,messages:[],revision:0,device:'系统默认',dialog:null,epoch:0,connection:'idle',inputBlocked:false,outputBlocked:false,audioState:'idle',transcriptFinal:false,boardStatus:'idle'};
let orbs=[],energy=null,connectTimer=null,noticeTimer=null,lastFocus=null;
let activeReply=null,recognition=null,playbackSerial=0,boardFrame=null,clockTimer=null,callStartedAt=null,playbackTimer=null;
const messageScroll=new Map(),boardParking=document.createElement('div');boardParking.hidden=true;document.body.append(boardParking);
const e=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const glyph={stop:'<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none"/>','mic-muted':'<path d="m3 3 18 18M9 4v5m6 3V5a3 3 0 0 0-5-2M5 10v2a7 7 0 0 0 12 5m2-6v1M12 19v3"/>',bolt:'<path d="m13 2-9 12h7l-1 8 10-13h-8l1-7Z" fill="currentColor" stroke="none"/>',home:'<path d="m3 11 9-8 9 8v10H4V11m5 10v-8h6v8"/>',chat:'<path d="M21 11a8 8 0 0 1-8 8H6l-4 3V11a9 9 0 1 1 19 0Z"/><path d="M7 9h10m-10 4h6"/>',mic:'<rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2m-7 7v3"/>',arrow:'<path d="m9 5 7 7-7 7"/>',back:'<path d="M20 12H4m6-6-6 6 6 6"/>',plus:'<path d="M12 4v16M4 12h16"/>',book:'<path d="M12 5C9 3 6 3 3 4v16c3-1 6-1 9 1 3-2 6-2 9-1V4c-3-1-6-1-9 1Zm0 0v16"/>',file:'<path d="M14 3H5v18h14V8Zm0 0v5h5M8 12h8m-8 4h8"/>',image:'<rect x="3" y="3" width="18" height="18" rx="3"/><path d="m3 17 6-6 4 4 3-3 5 5"/>',chart:'<path d="M4 3v17h17M8 15v-5m5 5V6m5 9V9"/>',send:'<path d="m3 10 18-7-7 18-3-8-8-3Zm8 3L21 3"/>',close:'<path d="m6 6 12 12M6 18 18 6"/>',end:'<path d="M3 11c6-4 12-4 18 0v5h-5l-1-3H9l-1 3H3Z"/>',pause:'<path d="M8 4v16M16 4v16"/>',history:'<path d="M4 9a8 8 0 1 1 0 6M4 4v5h5m3-2v6l4 2"/>',play:'<path d="m9 5 11 7-11 7Z"/>',expand:'<path d="M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5"/>'};
const icon=name=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${glyph[name]||glyph.chat}</svg>`;
const button=(action,label,cls='',name)=>`<button type="button" data-action="${action}" class="${cls}">${name?icon(name):''}${label}</button>`;
const answerText='作业前，应先核对设备名称、作业范围和许可信息。具体要求请以有效规程及现场复核为准。';
const starters=['10kV带电线路人员安全距离是多少？','工作负责人有哪些职责？','一类典型违章行为有哪些？'];
function brand(){return `<button class="brand" data-action="home" aria-label="小安工作台，返回首页"><span class="brand-mark">${icon('bolt')}</span><span><strong>小安</strong><small>电力安全智能工作台</small></span></button>`;}
function nav(mobile=false){return `<nav class="${mobile?'mobile-nav':'nav'}" aria-label="${mobile?'移动导航':'主导航'}">${[['home','首页','home'],['chat','对话','chat'],['bi','BI看板','chart']].map(([a,t,i])=>button(a,t,state.view===(a==='bi'?'board':a)?'selected':'',i)).join('')}</nav>`;}
function sidebar(){return `<aside class="sidebar">${brand()}${button('new','新建对话','new-chat primary','plus')}${nav()}<div><h3>最近对话</h3><div class="recent">${button('chat','作业前的准备与核对')}${button('document','围绕资料继续提问')}${button('image','施工现场图片识别')}</div></div><p class="sidebar-footer">同一会话 · 连续上下文<br>普通页面不启动付费人物连接</p></aside>`;}
function topbar(){return `<header class="topbar"><span class="breadcrumb">工作台 / <strong>${state.view==='home'?'首页':state.view==='board'?'BI看板':'当前对话'}</strong></span><span class="mobile-brand">${brand()}</span><div class="top-actions"><span class="badge">电力安全监察</span>${state.view==='home'?'<a href="./map.html">交互状态图 ↗</a>':button('voice','语音对话','primary','mic')}</div></header>`;}
function shell(content){return `<div class="shell">${sidebar()}<main class="workspace">${topbar()}${content}</main>${nav(true)}</div>`;}
function home(){return shell(`<div class="home-scroll"><section class="hero"><div class="orb home-orb" data-orb data-framing="wide"></div><p class="eyebrow">DIGITAL SAFETY ASSISTANT</p><h1>你好，我是小安</h1><p>电力安全监察，让每一次回答有据可依</p><div class="hero-rule"></div><div class="hero-actions">${button('voice','开始语音对话','primary','mic')}${button('chat','文字提问','secondary','chat')}</div><div class="cost-note">进入语音后才连接数字人，退出即结束；文字问答不启动媒体。</div><div class="starters">${starters.map(q=>`<button data-action="question" data-question="${e(q)}">${e(q)} ${icon('arrow')}</button>`).join('')}</div></section><section class="feature-grid">${[['chat','book','规程问答与溯源','自由提问，点击引用核对原文'],['document','file','文档分析','添加资料，随时围绕文档提问'],['image','image','图片违章识别','查看现场风险与对应标注'],['bi','chart','BI看板分析','点击或语音打开，继续同一会话']].map(([a,i,t,d])=>`<button class="feature-card" data-action="${a}"><span>${icon(i)}</span>${icon('arrow').replace('<svg','<svg class="arrow"')}<h2>${t}</h2><p>${d}</p></button>`).join('')}</section><p class="home-foot">依据可核验 · AI建议需结合现场复核</p></div>`);}
function chart(){return `<div class="context-chart"><h4>本轮图表 · 合成UI示例，非看板真实分析</h4><div class="chart-bars"><i style="height:65%"></i><i style="height:90%"></i><i style="height:48%"></i></div><div class="chart-labels"><span>A单位</span><span>B单位</span><span>C单位</span></div></div>`;}
function message(m){return `<article class="message ${m.role==='user'?'user':''}" data-message-id="${m.id}">${m.role==='assistant'?'<span class="avatar-dot">'+icon('bolt')+'</span>':''}<div class="bubble">${m.role==='assistant'?'<h3>小安</h3>':''}${m.image?`<div class="image-case"><img src="/reference/site.png" alt="用户提供的现场案例图片"><div class="risk-box" style="left:18%;top:17%;width:30%;height:39%"><span>01 头部防护待核实</span></div><div class="risk-box" style="left:12%;top:59%;width:43%;height:30%"><span>02 通道线缆风险</span></div></div>`:''}<div data-message-text>${e(m.text)}</div>${m.status==='stopped'?'<p class="partial-state">已停止'+(m.text?' · 已有文字保留':'')+'</p>':''}${m.chart?chart():''}${m.source?`<button class="source-chip" data-action="source">${icon('file')}合成示例规程 · 第一章第一条 ${icon('arrow')}</button>`:''}${m.role==='assistant'?`<div class="message-tools">${state.view==='voice'&&m.done&&!m.status&&m.text===answerText?button('play',icon('play')+' 试听合成音频'):''}${m.text?button('copy','复制'):''}</div>${m.done&&!m.status&&!m.receipt?'<div class="suggestions">'+['这些事项应如何逐项核查？','有哪些信息需要现场确认？','如何记录核对结果？'].map(q=>`<button data-action="question" data-question="${q}">${q}</button>`).join('')+'</div>':''}`:''}</div></article>`;}
function messages(){return state.messages.map(message).join('')||`<div class="empty-chat"><div><span class="eyebrow">同一会话 · 连续上下文</span><h1>从一句话开始</h1><p style="font-size:12px;line-height:2">直接提问，也可以上传资料或说“打开BI看板”。</p></div></div>`;}
function composer(){return `<form class="composer" data-composer>${state.view==='chat'?button('document',icon('plus'),'icon-btn'):''}<textarea aria-label="输入问题" placeholder="${state.view==='voice'?'也可以输入问题…':'输入问题，或添加资料后继续问…'}" rows="1">${e(state.draft)}</textarea>${button('stop-reply',icon('stop'),'stop-reply icon-btn').replace('<button','<button hidden aria-label="停止回答" title="停止回答"')}<button type="submit" class="send primary" aria-label="发送问题">${icon('send')}</button></form>`;}
function chat(){return shell(`<section class="chat-page"><div class="messages" data-messages aria-live="polite">${messages()}</div><div class="attached">${state.attached?'<span class="document-tag">'+icon('file')+'合成核对清单.md <button data-action="remove-document" aria-label="移除资料">×</button></span>':''}</div>${composer()}<p class="composer-foot">资料持续保留在当前会话 · Enter发送，Shift+Enter换行</p></section>`);}
function voice(){return `<main class="voice-room"><header class="call-header"><button class="call-brand" data-action="home" title="返回首页并结束语音">${icon('back')}<span class="brand-caption">小安工作台</span></button><div class="call-identity"><h1>小安 · 语音对话</h1><p data-call-status>正在连接人物…</p></div><div class="call-actions">${button('bi','BI看板','bi-button','chart')}<span class="clock" aria-label="通话时长">00:00</span>${button('end','结束','hangup danger','end')}</div></header><div class="call-body"><section class="stage"><span class="stage-status" data-stage-status></span><div class="human-preview"><img src="/reference/person.jpg" alt="用户提供的数字人界面参考，仅作布局预览"></div><div data-orb></div><p class="stage-copy"><strong data-stage-title>正在连接小安</strong><span data-stage-description>对话历史与已上传资料会持续保留</span></p></section><section class="bi-stage"><header class="bi-toolbar"><span>违章积分看板 <span class="bi-context">· 同一会话</span></span>${button('close-bi','退出看板 ↗')}</header><iframe title="用户提供的违章积分看板" data-board-frame></iframe>${boardFeedback()}</section><aside class="voice-chat"><header class="voice-chat-header"><small>CONVERSATION · 连续上下文</small><h2>与小安对话</h2><p>文字、图表和原文依据始终保留</p><button data-action="history" aria-label="展开对话历史">${icon('expand')}</button></header><div class="messages" data-messages aria-live="polite">${messages()}</div>${composer()}</aside><footer class="voice-dock"><div class="live-bar"><button class="mic-circle" data-action="simulate" aria-label="预演实时识别">${icon('mic')}</button><div class="live-copy"><small data-input-state>正在准备输入</small><p data-asr>识别文字会在这里边说边修订</p></div><span class="wave" aria-hidden="true">${Array.from({length:12},(_,i)=>`<i style="--height:${4+Math.abs(Math.sin(i*1.6))*13}px"></i>`).join('')}</span></div><div class="dock-controls"><details class="input-settings"><summary>${icon('mic')}<span data-device-label>系统默认</span></summary><div><label>麦克风输入设备<select aria-label="麦克风输入设备"><option>系统默认</option><option>Realtek 麦克风阵列</option><option>夹领麦（布局示例）</option></select></label></div></details><span class="input-recovery" data-input-recovery></span>${button('mute','静音','','mic')}${button('interrupt','打断','','stop')}</div><p class="dock-note">退出语音会释放输入与人物连接；退出看板则保持通话。</p></footer></div></main>`;}
function boardFeedback(){return '<div class="board-feedback" role="status"><span data-board-status>正在加载看板…</span>'+button('retry-board','重新加载看板','secondary')+'</div>';}
function board(){return shell(`<section class="plain-bi"><header class="bi-toolbar"><span>违章积分看板 · 普通模式无数字人</span>${button('chat','返回对话')}</header><iframe data-board-frame src="/reference/board/dashboard.html" title="用户提供的违章积分看板"></iframe>${boardFeedback()}<div class="plain-bi-analysis"><span>可筛选、查看明细，继续当前会话分析</span>${button('analyze-bi','分析当前看板','primary','chart')}${button('voice','进入语音分析','secondary','mic')}</div></section>`);}
function dispose(){orbs.forEach(o=>o.destroy());orbs=[];}
function derivePhase(){
 state.phase=state.view==='voice'?(state.audioState==='starting'?'audio-starting':state.audioState==='playing'?'speaking':activeReply?'thinking':state.inputBlocked?'permission':state.outputBlocked?'audio-error':state.connection==='connecting'?'connecting':'listening'):(activeReply?'thinking':'ready');
 document.documentElement.dataset.view=state.view;document.documentElement.dataset.phase=state.phase;
}
function updateBusy(){
 for(const form of document.querySelectorAll('[data-composer]')){
  const stop=form.querySelector('.stop-reply'),send=form.querySelector('.send');
  if(stop){const hadFocus=document.activeElement===stop;stop.hidden=!activeReply;send.hidden=!!activeReply;if(hadFocus&&stop.hidden)form.querySelector('textarea').focus({preventScroll:true});}
 }
 const interrupt=app.querySelector('.dock-controls [data-action=interrupt]');if(interrupt)interrupt.disabled=!(activeReply||recognition||energy||state.audioState==='starting');
 const mic=app.querySelector('[data-action=simulate]');if(mic)mic.disabled=!!recognition||state.muted||state.inputBlocked;
}
function preserveBoard(nextRoot){
 const next=nextRoot.querySelector('[data-board-frame]');
 if(boardFrame?.isConnected&&typeof boardParking.moveBefore==='function'){
  if(next){next.removeAttribute('src');app.append(nextRoot);next.parentElement.moveBefore(boardFrame,next);next.remove();}
  else{boardParking.moveBefore(boardFrame,null);app.append(nextRoot);}
 }else{app.append(nextRoot);if(next)boardFrame=next;}
}
let boardTimer=null,boardLoadSerial=0;
function paintBoardStatus(){
 document.documentElement.dataset.boardStatus=state.boardStatus;
 for(const panel of app.querySelectorAll('.board-feedback')){panel.hidden=['idle','ready'].includes(state.boardStatus);panel.querySelector('[data-board-status]').textContent=state.boardStatus==='error'?'看板暂时无法加载；对话仍可继续。':'正在加载看板；语音和文字仍可使用。';panel.querySelector('button').hidden=state.boardStatus!=='error';panel.dataset.boardState=state.boardStatus;}
}
function ensureBoard(frame,reload=false){
 if(!frame)return;
 if(!frame.__bound){
  frame.__bound=true;
  const finish=ok=>{if(frame!==boardFrame)return;clearTimeout(boardTimer);frame.__ready=ok;state.boardStatus=ok?'ready':'error';paintBoardStatus();};
  frame.addEventListener('load',()=>{try{const doc=frame.contentDocument;if(doc?.URL==='about:blank')return;finish(!!doc?.documentElement.dataset.biPresentationReady);}catch{finish(false);}});
  frame.addEventListener('error',()=>finish(false));
 }
 if(reload||!frame.getAttribute('src')||(!frame.__ready&&state.boardStatus==='idle')){
  clearTimeout(boardTimer);const serial=++boardLoadSerial;frame.__ready=false;state.boardStatus='loading';paintBoardStatus();boardTimer=setTimeout(()=>{if(boardLoadSerial===serial&&frame===boardFrame&&!frame.__ready){state.boardStatus='error';paintBoardStatus();}},8000);
  if(reload||!frame.getAttribute('src'))frame.src='/reference/board/dashboard.html'+(reload?'?retry='+serial:'');
 }
 paintBoardStatus();
}
function render(){
 derivePhase();
 if(state.view==='voice'&&app.querySelector('.voice-room')){patchVoice();paintMessages();return;}
 if(state.view==='chat'&&app.querySelector('.chat-page')){app.querySelector('.attached').innerHTML=state.attached?'<span class="document-tag">'+icon('file')+'合成核对清单.md <button data-action="remove-document" aria-label="移除资料">×</button></span>':'';paintMessages();updateBusy();renderOverlay();return;}
 const old=app.firstElementChild;dispose();const template=document.createElement('template');template.innerHTML=state.view==='home'?home():state.view==='voice'?voice():state.view==='board'?board():chat();preserveBoard(template.content.firstElementChild);old?.remove();if(state.view==='board')ensureBoard(app.querySelector('[data-board-frame]'));
 for(const host of app.querySelectorAll('[data-orb]'))orbs.push(new OrbPresenter(host,{phase:state.view==='home'?'ready':state.phase}));
 if(state.view==='voice')patchVoice();paintMessages();updateBusy();renderOverlay();
 const scroll=messageScroll.get(state.view);for(const host of app.querySelectorAll('[data-messages]'))host.scrollTop=scroll&&!scroll.atBottom?scroll.top:host.scrollHeight;
}
function updateClock(){const clock=app.querySelector('.clock');if(!clock||callStartedAt===null)return;const seconds=Math.max(0,Math.floor((performance.now()-callStartedAt)/1000));clock.textContent=String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0');}
function patchVoice(){
 updateClock();derivePhase();const room=app.querySelector('.voice-room');if(!room)return;room.classList.toggle('bi-open',state.bi);room.classList.toggle('muted-input',state.muted);room.dataset.media=state.media;room.dataset.phase=state.phase;room.dataset.asrActive=String(!!recognition);room.dataset.inputBlocked=String(state.inputBlocked);
 const human=state.media==='human'&&state.connection==='ready'&&!state.inputBlocked&&!state.outputBlocked;app.querySelector('.stage').classList.toggle('human',human);
 const status=state.inputBlocked?'需要麦克风权限':state.outputBlocked?'声音播放不可用':state.connection==='connecting'?'人物连接中':state.media==='orb'?'虚拟形象 · 语音模式':'人物画面 · 布局预览';app.querySelector('[data-call-status]').textContent=status;app.querySelector('[data-stage-status]').textContent=status;
 const title=state.audioState==='starting'?'正在准备声音':state.audioState==='playing'?'小安正在回答':activeReply?'正在整理回答':state.inputBlocked?'允许麦克风后即可开口':state.muted?'麦克风已静音':state.outputBlocked?'文字对话仍可继续':state.connection==='connecting'?'人物连接中，可以先提问':'我在听，请说吧';app.querySelector('[data-stage-title]').textContent=title;app.querySelector('[data-stage-description]').textContent=state.inputBlocked?'权限未开放时，不会显示正在聆听':state.outputBlocked?'未显示有声播报；可在文字框继续提问':'当前会话的文字、图表与依据会一直保留';
 app.querySelector('[data-input-state]').textContent=state.inputBlocked?'麦克风权限未开放':state.muted?'麦克风已静音':recognition?'实时识别 · 内容持续修订':state.transcriptFinal?'已识别 · 可以继续说':'实时识别 · 等待输入';
 const asr=app.querySelector('[data-asr]');asr.textContent=state.inputBlocked?'请允许麦克风，或在右侧文字提问':state.muted?'已暂停输入，已受理回答仍可继续':state.transcript||'可以直接说话，也可以说“打开BI看板”';asr.classList.toggle('asr-caret',!!recognition&&!state.muted&&!state.inputBlocked);
 app.querySelector('[data-action=mute]').innerHTML=icon(state.muted?'mic-muted':'mic')+(state.muted?'取消静音':'静音');app.querySelector('[data-action=mute]').setAttribute('aria-pressed',String(state.muted));app.querySelector('[data-device-label]').textContent=state.device;app.querySelector('select[aria-label="麦克风输入设备"]').value=state.device;
 const copy=app.querySelector('.stage-copy');copy.querySelectorAll('[data-recovery]').forEach(n=>n.remove());if(state.inputBlocked||state.outputBlocked)copy.insertAdjacentHTML('beforeend','<span data-recovery>'+button(state.inputBlocked?'retry-input':'play',state.inputBlocked?'重试麦克风':'重试播放')+button('chat','文字提问')+'</span>');
 const recovery=app.querySelector('[data-input-recovery]');recovery.innerHTML=state.bi?((state.inputBlocked?button('retry-input','重试麦克风'):'')+(state.outputBlocked?button('play','重试声音'):'')):'';
 const frame=app.querySelector('[data-board-frame]');if(state.bi)ensureBoard(frame);paintBoardStatus();orbs.forEach(o=>o.setPhase(state.phase));room.dataset.asrRevision=String(state.revision);updateBusy();
}
function paintMessages(forceBottom=false){
 for(const host of document.querySelectorAll('[data-messages]')){
  const follows=forceBottom||host.scrollHeight-host.scrollTop-host.clientHeight<65,top=host.scrollTop;
  if(!state.messages.length){if(!host.querySelector('.empty-chat'))host.innerHTML=messages();continue;}
  host.querySelector('.empty-chat')?.remove();const keep=new Set(state.messages.map(m=>m.id));for(const row of host.querySelectorAll('[data-message-id]'))if(!keep.has(row.dataset.messageId))row.remove();
  for(const m of state.messages){const html=message(m);let row=host.querySelector('[data-message-id="'+m.id+'"]');if(row?.__rendered===html)continue;const active=row?.contains(document.activeElement)?document.activeElement.dataset.action:null;const template=document.createElement('template');template.innerHTML=html;const next=template.content.firstElementChild;next.__rendered=html;if(row)row.replaceWith(next);else host.append(next);if(active)next.querySelector('[data-action="'+active+'"]')?.focus({preventScroll:true});}
  host.scrollTop=follows?host.scrollHeight:top;
 }
 updateBusy();
}
function cancelRecognition(){if(recognition){clearTimeout(recognition.timer);recognition=null;}state.transcriptFinal=false;}
function cancelReply(){if(!activeReply)return;clearTimeout(activeReply.timer);const m=state.messages.find(m=>m.id===activeReply.id);if(m&&!m.done){m.status='stopped';m.done=true;}activeReply=null;}
function closeSpeech(){clearTimeout(playbackTimer);playbackSerial++;const tracker=energy;energy=null;state.audioState='idle';if(tracker){tracker.audio.onended=null;tracker.close();}orbs.forEach(o=>o.setEnergy(0,false));document.documentElement.dataset.actualRms='0';}
function interrupt(){cancelRecognition();cancelReply();closeSpeech();state.transcript='';render();}
function leaveVoice(){clearInterval(clockTimer);callStartedAt=null;cancelRecognition();closeSpeech();if(activeReply?.origin==='voice')cancelReply();state.epoch++;clearTimeout(connectTimer);state.connection='idle';state.inputBlocked=false;state.outputBlocked=false;state.muted=false;state.bi=false;state.transcript='';}
function stop(){clearInterval(clockTimer);cancelRecognition();cancelReply();closeSpeech();clearTimeout(connectTimer);state.epoch++;}
function navigate(view,{replace=false}={}){
 const host=app.querySelector('[data-messages]');if(host)messageScroll.set(state.view,{top:host.scrollTop,atBottom:host.scrollHeight-host.scrollTop-host.clientHeight<65});
 if(state.view==='voice'&&view!=='voice')leaveVoice();state.view=view;state.dialog=null;if(location.hash!=='#/'+view)history[replace?'replaceState':'pushState'](null,'','#/'+view);render();
}
function enterVoice(mode='auto'){
 if(state.view==='voice')return;const fromBoard=state.view==='board';callStartedAt=performance.now();clearInterval(clockTimer);clockTimer=setInterval(updateClock,1000);state.mode=mode;state.connection='connecting';state.inputBlocked=false;state.outputBlocked=false;state.media='orb';state.bi=fromBoard;navigate('voice');const epoch=state.epoch;
 connectTimer=setTimeout(()=>{if(state.view==='voice'&&state.epoch===epoch){state.connection='ready';state.media=mode==='fallback'?'orb':'human';render();}},1350);
}
function notify(text){clearTimeout(noticeTimer);document.querySelector('#notice').textContent=text;noticeTimer=setTimeout(()=>document.querySelector('#notice').textContent='',3500);}
function ask(question,{image=false,chart=false}={}){
 const text=String(question||'').trim();if(!text)return;if(state.view==='home')navigate('chat');if(state.view==='board'&&!chart)navigate('chat');
 cancelRecognition();cancelReply();closeSpeech();state.draft='';state.transcript=text;state.transcriptFinal=true;for(const input of document.querySelectorAll('[data-composer] textarea'))input.value='';
 const compact=text.replace(/[，。！？、,.!?\s]/g,'');
 if(state.view==='voice'&&/^(请)?(打开|进入)(BI)?看板$/i.test(compact)){const already=state.bi;state.bi=true;pushReply(text,already?'看板已经打开，语音对话继续。':'看板已展开。语音条和人物小窗会继续保留。',{receipt:true});return;}
 if(state.view==='voice'&&/^(退出|关闭|收起)(BI)?看板$/i.test(compact)){const already=!state.bi;state.bi=false;pushReply(text,already?'当前没有打开看板，语音对话继续。':'已退出看板，语音对话继续。',{receipt:true});return;}
 state.messages.push({id:crypto.randomUUID(),role:'user',text});const m={id:crypto.randomUUID(),role:'assistant',text:'',source:false,done:false,image,chart};state.messages.push(m);
 const run={id:m.id,origin:state.view,timer:null};activeReply=run;render();paintMessages(true);
 const reply=image?'以下仅预演风险标注的展示方式，具体违章需要结合现场作业类型与有效规程核实。标注最多五项、统一半透明红色。':chart?'本轮为BI结果展示预演。图表随本轮结果保留，切换看板后历史图表不变化；真实统计与模型分析另行联调。':answerText;
 let index=0;const advance=()=>{if(activeReply!==run)return;m.text=reply.slice(0,index+=4);paintMessages();if(index<reply.length)run.timer=setTimeout(advance,35);else{m.done=true;m.source=!image&&!chart;activeReply=null;render();}};run.timer=setTimeout(advance,550);
}
function pushReply(question,text,extra={}){state.messages.push({id:crypto.randomUUID(),role:'user',text:question},{id:crypto.randomUUID(),role:'assistant',text,done:true,...extra});render();paintMessages(true);}
function simulate(){
 if(state.view!=='voice'||state.muted||state.inputBlocked||recognition)return;cancelReply();closeSpeech();paintMessages();const run={timer:null};recognition=run;state.transcriptFinal=false;const revisions=['请打','请打开B爱','请打开BI看板'];let i=0;
 const valid=()=>recognition===run&&state.view==='voice'&&!state.muted&&!state.inputBlocked;
 const next=()=>{if(!valid())return;state.transcript=revisions[i++];state.revision++;patchVoice();if(i<revisions.length)run.timer=setTimeout(next,520);else run.timer=setTimeout(()=>{if(!valid())return;recognition=null;ask(revisions.at(-1));},1100);};next();
}
async function play(){
 if(state.view!=='voice'){notify('本设计仅在明确进入语音后试听合成音频。');return;}closeSpeech();state.outputBlocked=false;state.media='orb';state.audioState='starting';render();const serial=playbackSerial,epoch=state.epoch;let tracker;
 const valid=()=>state.view==='voice'&&serial===playbackSerial&&epoch===state.epoch;
 try{
  const audio=new Audio('/reference/speech.wav');tracker=new OutputEnergy(audio,(value,audible)=>{if(!valid())return;orbs.forEach(o=>o.setEnergy(Math.min(1,value*5),audible));document.documentElement.dataset.actualRms=value.toFixed(5);});energy=tracker;
  audio.onended=()=>{if(!valid()||energy!==tracker)return;closeSpeech();render();};
  playbackTimer=setTimeout(()=>{if(valid()&&state.audioState==='starting'){closeSpeech();state.outputBlocked=true;render();}},8000);
  await tracker.start();if(!valid())return;clearTimeout(playbackTimer);state.audioState='playing';render();
 }catch{
  if(!valid())return;closeSpeech();state.outputBlocked=true;render();
 }
}
function renderOverlay(){
 const d=state.dialog;app.inert=!!d;document.querySelector('.review-notice').inert=!!d;boardParking.inert=true;if(!d){overlay.innerHTML='';overlay.dataset.dialog='';return;}if(overlay.dataset.dialog===d&&overlay.firstElementChild)return;overlay.dataset.dialog=d;
 let title='当前会话历史',body=`<div data-messages>${messages()}</div>`;
 if(d==='source'){title='原文依据';body=`<p class="source-location">合成示例规程 · 第一章 / 第一条 · 第1页</p><article class="original-page"><h3>第一章　作业前核对</h3><p>本页为界面评审使用的合成原文，不是正式规程或作业指令。</p><p>第一条　<mark>${answerText}</mark></p><p>第二条　核对结果应与本次工作任务对应；缺失信息应在开工前完成确认。</p></article><details class="parent-context"><summary>展开完整父片段与相邻条文</summary><p>以上三段属于同一个合成示例父片段。正式系统仅显示RAG实际返回的同版本原文、章条款及页码，缺失字段不补造。</p></details><p class="drawer-note">红色标明完整直接依据；原文未获核验时须单独提示。</p>`;}
 overlay.innerHTML=`<div class="overlay-layer"><aside class="drawer" role="dialog" aria-modal="true" aria-labelledby="dialog-title"><header><div><p>当前会话 · ${d==='source'?'文档溯源':'完整阅读'}</p><h2 id="dialog-title">${title}</h2></div>${button('close-dialog',icon('close'),'icon-btn')}</header><div class="drawer-body">${body}</div></aside></div>`;overlay.querySelector('[data-action=close-dialog]').focus({preventScroll:true});
}
function closeDialog(){state.dialog=null;renderOverlay();if(lastFocus?.isConnected)lastFocus.focus({preventScroll:true});else app.querySelector('[data-action=history],textarea,[data-action=home]')?.focus({preventScroll:true});}
async function copyMessage(button){const id=button.closest('[data-message-id]')?.dataset.messageId,text=state.messages.find(m=>m.id===id)?.text;if(!text){notify('当前还没有可复制的文字。');return;}try{await navigator.clipboard.writeText(text);notify('已复制回答文字。');}catch{notify('复制失败，请选中文字后使用系统复制。');}}
const actions={home:()=>navigate('home'),chat:()=>navigate('chat'),voice:()=>enterVoice(),end:()=>navigate('chat'),new:()=>{stop();state.messages=[];state.attached=false;state.draft='';messageScroll.clear();navigate('chat');},bi:()=>{if(state.view==='voice'){state.bi=true;render();}else navigate('board');},'close-bi':()=>{state.bi=false;render();},'analyze-bi':()=>{if(state.view==='board')navigate('chat');ask('请分析当前看板',{chart:true});},question:n=>ask(n.dataset.question),document:()=>{state.attached=true;if(state.view!=='chat')navigate('chat');render();notify('已加入合成示例文档，后续提问仍在当前会话。');},'remove-document':()=>{state.attached=false;render();},image:()=>{navigate('chat');ask('在该施工现场中的作业人员存在哪些违章行为？',{image:true});},source:()=>{lastFocus=document.activeElement;state.dialog='source';renderOverlay();},history:()=>{lastFocus=document.activeElement;state.dialog='history';renderOverlay();},'close-dialog':closeDialog,mute:()=>{state.muted=!state.muted;cancelRecognition();state.transcript='';render();},interrupt,'stop-reply':interrupt,'retry-board':()=>ensureBoard(app.querySelector('[data-board-frame]'),true),'retry-input':()=>{state.inputBlocked=false;render();},simulate,play,copy:copyMessage};
document.addEventListener('click',event=>{
 const n=event.target.closest('[data-action]');if(n&&!n.disabled)void actions[n.dataset.action]?.(n);const preview=event.target.closest('[data-case]');if(!preview)return;
 document.querySelector('.review-notice details').open=false;const c=preview.dataset.case;if(state.view!=='voice')enterVoice(c==='fallback'?'fallback':'auto');clearTimeout(connectTimer);if(c==='speaking')state.connection='ready';
 if(c!=='speaking'){cancelRecognition();closeSpeech();state.connection=c==='connecting'?'connecting':'ready';if(c==='connected'||c==='fallback'){state.inputBlocked=false;state.outputBlocked=false;state.media=c==='connected'?'human':'orb';}if(c==='permission')state.inputBlocked=true;if(c==='audio-error')state.outputBlocked=true;}
 render();if(c==='speaking')void play();
});
document.addEventListener('submit',event=>{if(!event.target.matches('[data-composer]'))return;event.preventDefault();const textarea=event.target.querySelector('textarea');ask(textarea.value,{chart:state.bi});});
document.addEventListener('input',event=>{if(event.target.matches('[data-composer] textarea'))state.draft=event.target.value;});
document.addEventListener('change',event=>{if(event.target.matches('select[aria-label="麦克风输入设备"]')){cancelRecognition();state.transcript='';state.device=event.target.value;event.target.closest('details').open=false;patchVoice();}});
document.addEventListener('keydown',event=>{
 if(event.key==='Escape'&&state.dialog){closeDialog();return;}
 if(event.key==='Tab'&&state.dialog){const nodes=[...overlay.querySelectorAll('button:not(:disabled),summary,a,textarea,select')].filter(n=>n.getClientRects().length);if(event.shiftKey&&document.activeElement===nodes[0]){event.preventDefault();nodes.at(-1)?.focus();}else if(!event.shiftKey&&document.activeElement===nodes.at(-1)){event.preventDefault();nodes[0]?.focus();}}
 if(event.target.matches('[data-composer] textarea')&&event.key==='Enter'&&!event.shiftKey&&!event.isComposing&&event.keyCode!==229){event.preventDefault();event.target.form.requestSubmit();}
});
window.addEventListener('pagehide',()=>{stop();dispose();});
window.addEventListener('pageshow',event=>{if(event.persisted&&state.view==='voice')navigate('home',{replace:true});});
window.addEventListener('hashchange',()=>{const view=location.hash.slice(2);if(['home','chat','board'].includes(view)){if(view!==state.view)navigate(view,{replace:true});}else if(view==='voice'){if(state.view!=='voice')navigate('home',{replace:true});}else navigate('home',{replace:true});});
const initial=location.hash.slice(2);state.view=['home','chat','board'].includes(initial)?initial:'home';if(initial&&!['home','chat','board'].includes(initial))history.replaceState(null,'','#/home');
render();window.UI_REVIEW_READY=true;
