// Full-screen voice UI preview. Pure markup only; no microphone, audio or service access.
const svg = body => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const voiceIcons = Object.freeze({
  back: svg('<path d="M20 12H4m6-6-6 6 6 6"/>'),
  history: svg('<path d="M4 9a8 8 0 1 1 0 6M4 4v5h5M12 7v5l3 2"/>'),
  play: svg('<path d="m9 5 11 7-11 7Z"/>'),
  pause: svg('<path d="M8 5v14M16 5v14"/>'),
  end: svg('<path d="M4 10c5-4 11-4 16 0l1 4-5 1-1-3h-6l-1 3-5-1Z"/>'),
  interrupt: svg('<path d="M8 12V5a2 2 0 0 1 4 0v6-8a2 2 0 0 1 4 0v8-5a2 2 0 0 1 4 0v9c0 4-3 7-7 7h-1c-2 0-4-1-5-3l-4-6a2 2 0 0 1 3-2l2 2"/>'),
});
function currentConversation(state) {
  return state.conversations.find(item => item.id === state.currentId) ?? {title:'当前会话',messages:[],active:null};
}
function outputMessage(conversation, output) {
  const selected = conversation.messages.find(message => message.id === output?.messageId && message.role === 'assistant');
  const latest = [...conversation.messages].reverse().find(message => message.role === 'assistant');
  // A new submission interrupts output. Its new answer must replace the old caption.
  return selected && ['playing','paused','completed'].includes(output?.status) ? selected : latest ?? selected;
}
export function captionWindow(text, offset) {
  const prefix = String(text).slice(0, Math.max(0, Number(offset) || 0)).replace(/\s+/g, ' ');
  const characters = Array.from(prefix);
  return (characters.length > 36 ? '…' : '') + characters.slice(-36).join('');
}
export function voiceCaption(state) {
  const conversation = currentConversation(state);
  const output = state.voice?.output ?? {status:'idle',offset:0};
  const message = outputMessage(conversation, output);
  if (!message) return {message:null,text:'可以提问，也可以说“打开BI看板”。当前为交互预演。',status:'从一句话开始',playing:false,paused:false};
  const selected = output.messageId === message.id;
  const playing = selected && output.status === 'playing';
  const paused = selected && output.status === 'paused';
  const replay = selected && ['playing','paused','completed','interrupted'].includes(output.status);
  const text = String(message.text ?? '');
  const excerpt = replay ? captionWindow(text, output.offset) : text;
  const stateLabel = message.status === 'streaming' ? '示例回答展示中' : message.status === 'failed' ? '本轮预览未完成' : message.status === 'stopped' ? '回答已停止' : playing ? '字幕回放中 · 无声音' : paused ? '字幕回放已暂停 · 无声音' : replay && output.status === 'interrupted' ? '字幕回放已中断' : replay && output.status === 'completed' ? '字幕回放已结束' : '示例回答 · 未实际播报';
  return {message,text:excerpt || (message.status === 'failed' ? message.error || '原问题与资料已保留，可以在历史中重试。' : playing ? '开始字幕回放…' : '正在展示本轮示例回答…'),status:stateLabel,playing,paused};
}
export function renderVoiceCaption(state, fixtures, helpers) {
  const {escapeHtml:e, icons} = helpers;
  const {message,text,status,playing,paused}=voiceCaption(state);
  if (!message) return `<section class="voice-answer-subtitles voice-answer-empty" aria-label="回答字幕"><p data-output-status>${status}</p><span data-output-text>${e(text)}</span><div data-output-controls></div></section>`;
  return `<section class="voice-answer-subtitles" aria-label="当前回答字幕" data-caption-message="${e(message.id)}">
    <div class="voice-caption-meta"><span>小安 <i data-output-status>${status}</i></span><div class="voice-caption-actions" data-output-controls>
      ${playing ? `<button type="button" data-action="pause-output" title="暂停字幕回放，无声音" aria-label="暂停字幕回放">${voiceIcons.pause}</button>` : paused ? `<button type="button" data-action="resume-output" title="继续字幕回放，无声音" aria-label="继续字幕回放">${voiceIcons.play}</button>` : message.status === 'completed' && text ? `<button type="button" data-action="play-output" data-message="${e(message.id)}" title="字幕回放预览，无声音，不重新生成" aria-label="字幕回放预览，无声音">${voiceIcons.play}</button>` : ''}
      ${playing || paused ? `<button type="button" data-action="stop-output" title="结束本次字幕回放，保留回答" aria-label="结束字幕回放">${icons.stop}</button>` : ''}
      <button type="button" class="voice-full-answer" data-action="voice-history" title="${message.chart?'在历史中查看完整回答与原图表':'在历史中查看完整回答'}">${message.chart?'回答与图表':'完整回答'}${icons.arrow}</button>
    </div></div>
    <p class="voice-caption-text" data-voice-caption-text data-output-text>${e(text)}</p>
    ${message.sources?.length ? `<div class="voice-caption-sources">${message.sources.slice(0,2).map((source,index) => `<button type="button" data-action="open-source" data-message="${e(message.id)}" data-source="${e(source.id)}" title="查看示例原文：${e(source.location)}">${icons.book}<span>${index+1} · ${e(source.location || source.name)}</span></button>`).join('')}</div>` : ''}
  </section>`;
}
export function voiceAsr(state) {
  const voice=state.voice ?? {};
  const asr=voice.asr ?? {status:'idle',text:'',revision:0,consumed:false};
  const labels={
    idle:'等待输入 · 未采集麦克风',
    partial:'识别中 · 内容持续修订（预演）',
    final:asr.consumed?'本句已处理（预演）':'识别完成 · 整句已确认（预演）',
    cancelled:'本句已取消（预演）',
  };
  const status=asr.status ?? 'idle';
  const label=voice.muted?'输入已静音（预览）':labels[status] || labels.idle;
  const placeholder=voice.muted?'已暂停输入预演；已受理的回答仍可继续。':'从上方“模拟语音输入”开始预演。当前不会采集麦克风。';
  return {text:asr.text || placeholder,status:label+(voice.muted && status==='final'?' · 保留已确认句子':''),statusKey:status,revision:asr.revision || 0,tag:status==='partial'?'临时':status==='final'?'确认':'',icon:voice.muted?'micOff':status==='final'?'check':'mic'};
}
export function renderVoiceAsr(state, helpers) {
  const {escapeHtml:e,icons}=helpers;
  const asr=voiceAsr(state);
  return `<div class="voice-asr-inner" data-asr-state="${e(asr.statusKey)}" data-asr-revision="${e(asr.revision)}"><span class="voice-asr-icon">${icons[asr.icon]}</span><div class="voice-asr-copy"><p class="voice-asr-status" data-asr-status>${e(asr.status)}</p><p class="voice-asr-transcript ${asr.statusKey==='partial'?'asr-partial':''} ${asr.statusKey==='cancelled'?'asr-cancelled':''}" data-voice-transcript data-live-asr>${e(asr.text)}</p></div>${asr.tag?`<span class="voice-asr-tag ${asr.statusKey==='final'?'is-final':''}">${asr.tag}</span>`:''}</div>`;
}
function renderPreviewControls(e,icons) {
  return `<details class="voice-preview-controls"><summary>${icons.mic}<span>模拟语音输入</span>${icons.collapse}</summary><div class="voice-preview-popover"><strong>设计预演 · 未采集麦克风</strong><p>逐段展示临时文字、整句修订与确认；不会调用语音或问答服务。</p><div class="voice-preview-presets"><button type="button" data-action="preview-utterance" data-id="knowledge">规程提问</button><button type="button" data-action="preview-utterance" data-id="open-bi">打开BI</button><button type="button" data-action="preview-utterance" data-id="analyze-bi">分析看板</button><button type="button" data-action="preview-utterance" data-id="close-bi">退出BI</button></div><form id="voice-preview-form"><label for="voice-preview-input">自由预演一句话</label><div><input id="voice-preview-input" name="utterance" placeholder="例如：巡检记录要写哪些内容？" autocomplete="off"><button type="submit" title="预演这句话的识别修订">预演${icons.arrow}</button></div></form></div></details>`;
}
function renderHistory(state,fixtures,helpers) {
  const {icons,renderMessages}=helpers;
  const conversation=currentConversation(state);
  return `<div class="overlay-layer voice-history-layer"><button type="button" class="overlay-scrim" data-action="close-overlay" aria-label="关闭历史，返回语音舞台"></button><aside class="detail-drawer voice-history-drawer" role="dialog" aria-modal="true" aria-labelledby="voice-history-title"><header><div><span class="section-kicker">同一会话 · 完整内容</span><h2 id="voice-history-title">对话历史</h2></div><button type="button" class="icon-button" data-action="close-overlay" title="返回语音舞台" aria-label="关闭历史，返回语音舞台">${icons.close}</button></header><div class="voice-history-notice">示例回答与数据 · 字幕回放预览，无声音</div><div class="voice-history-scroll" data-message-scroll><div class="messages" data-messages>${conversation.messages.length?renderMessages(conversation,fixtures):'<div class="voice-history-empty"><h3>当前会话还没有回答</h3><p>返回舞台，从“模拟语音输入”预演一个问题。问题、资料和回答会留在同一会话。</p></div>'}</div></div></aside></div>`;
}
function renderMiniChat(state,fixtures,helpers) {
  const {icons,renderMessages}=helpers;
  const conversation=currentConversation(state);
  const contents=conversation.messages.length
    ? renderMessages(conversation,{...fixtures,chartIdentityPrefix:'mini-'})
    : `<div class="voice-mini-chat-empty"><span>${icons.chat}</span><h3>对话会显示在这里</h3><p>从“模拟语音输入”预演一句话，双方消息、引用和图表会留在同一会话。</p><small>当前未采集麦克风，尚无对话消息。</small></div>`;
  return `<section class="voice-mini-chat" aria-label="当前会话常驻聊天框"><header><h2>对话</h2><span>同一会话 · 示例内容</span></header><div class="voice-mini-chat-scroll" data-mini-chat-scroll data-message-scroll><div class="messages voice-mini-messages" data-messages data-chart-identity-prefix="mini-">${contents}</div></div></section>`;
}
export function renderVoiceExperience(state, fixtures = {}, helpers) {
  const {escapeHtml:e,icons,renderDashboard,renderOverlay}=helpers;
  const conversation=currentConversation(state);
  const voice=state.voice ?? {};
  const inBi=state.view==='dashboard';
  const modal=Boolean(state.overlay || state.pendingNavigation);
  const error=fixtures.previewScenario==='media-error';
  const busy=Boolean(conversation.active) || ['playing','paused'].includes(voice.output?.status) || voice.asr?.status==='partial';
  const answers=conversation.messages.filter(message=>message.role==='assistant').length;
  return `<div class="review-bar voice-review-bar"><span>${icons.info}<strong>交互设计稿 · 未连接真实服务</strong><span class="review-detail">未采集麦克风 · 无真实声音</span></span><button type="button" data-action="design-help">预览说明${icons.arrow}</button></div>
    <main class="voice-experience ${inBi?'voice-experience-bi':''}" ${modal?'inert':''}>
      <header class="voice-room-header"><nav class="voice-exit-navigation" aria-label="离开语音并结束连接"><button type="button" class="voice-workspace-link voice-home-link" data-action="home" title="返回HOME首页并结束语音">${icons.home}<span>HOME</span></button><button type="button" class="voice-workspace-link" data-action="workspace" title="返回文字问答并结束语音，保留会话内容">${voiceIcons.back}<span>文字问答 <span class="voice-exit-note">· 结束语音</span></span></button></nav><div class="voice-room-heading"><h1>与小安对话</h1><p data-voice-context>${e(conversation.dashboardContext ? '当前BI范围：'+(conversation.dashboardContext.unitLabel || conversation.dashboardContext.unit || state.dashboard?.unit || '全部单位') : conversation.title || '当前会话')}</p></div><div class="voice-room-actions">
        ${renderPreviewControls(e,icons)}
        <button type="button" class="voice-header-button" data-action="${inBi?'close-dashboard':'dashboard'}" title="${inBi?'关闭BI，回到人物舞台':'打开BI，保留语音与当前会话'}">${icons.chart}<span>${inBi?'退出BI':'BI看板'}</span></button>
        <button type="button" class="voice-header-button" data-action="voice-history" title="查看完整回答、图表、引用及字幕回放">${voiceIcons.history}<span>历史</span>${answers?`<small>${answers}</small>`:''}</button>
      </div></header>
      <div class="voice-room-stage ${inBi?'voice-stage-bi':'voice-stage-person'}">
        ${inBi?`<div class="voice-bi-main">${renderDashboard(state,fixtures,conversation)}</div><aside class="voice-side-column"><section class="voice-bi-picture ${error?'person-unavailable':''}" aria-label="小安人物脸部小窗，未连接数字人"><div><span>小安</span><small>人物小窗</small></div><span class="voice-bi-face"><img src="./assets/avatar.svg" alt="小安原创静态脸部插画，未连接数字人，不代表实际表情或口型"></span><p>${error?'人物不可用（预演）':'人物未连接'}</p></section>${renderMiniChat(state,fixtures,helpers)}</aside>`:`<div class="voice-person-main ${error?'person-unavailable':''}"><div class="voice-stage-label"><span>${error?'人物不可用（状态预览）':'静态人物示意 · 未连接数字人'}</span></div><div class="voice-person-figure"><img src="./assets/avatar.svg" alt="小安原创静态人物插画，仅用于全屏语音布局"></div>${error?'<p class="voice-person-error">人物不可用不影响文字提问和BI。当前仅预览此状态。</p>':''}</div><aside class="voice-side-column">${renderMiniChat(state,fixtures,helpers)}</aside>`}
        <div class="voice-answer-region" data-voice-caption>${renderVoiceCaption(state,fixtures,helpers)}</div>
      </div>
      <footer class="voice-dock"><div class="voice-asr" data-voice-asr aria-label="实时识别字幕预演">${renderVoiceAsr(state,helpers)}</div><div class="voice-call-controls">
        <button type="button" class="voice-control-button ${voice.muted?'control-muted':''}" data-action="toggle-mic" aria-pressed="${voice.muted?'true':'false'}" title="切换输入静音预览，立即生效">${icons[voice.muted?'micOff':'mic']}<span>${voice.muted?'取消静音':'静音'}</span></button>
        <button type="button" class="voice-control-button" data-action="interrupt-voice" title="停止当前句子、回答或字幕回放；保留已生成内容" ${busy?'':'disabled'}>${voiceIcons.interrupt}<span>打断</span></button>
        <button type="button" class="voice-control-button voice-end-button" data-action="end-voice" title="结束语音预览，保留会话与独立文字任务">${voiceIcons.end}<span>结束语音</span></button>
      </div><p class="voice-dock-disclaimer">仅交互预演，不采集音频，不连接数字人，不实际播报。</p></footer>
    </main>${state.overlay?.type==='history'?renderHistory(state,fixtures,helpers):renderOverlay(state)}`;
}
