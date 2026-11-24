const svg=body=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true">${body}</svg>`;
const back=svg('<path d="M20 12H4m6-6-6 6 6 6"/>'),end=svg('<path d="M4 10c5-4 11-4 16 0l1 4-5 1-1-3h-6l-1 3-5-1Z"/>'),hand=svg('<path d="M8 12V5a2 2 0 0 1 4 0v7-9a2 2 0 0 1 4 0v9-6a2 2 0 0 1 4 0v9c0 4-3 7-7 7h-1l-7-9a2 2 0 0 1 3-2l2 2"/>');
export function renderVoiceShell(conversation,{escapeHtml:e,icons,renderMessage}){
 return `<main class="voice-experience" data-voice-surface data-voice-conversation="${e(conversation.id||'')}">
 <header class="voice-room-header"><nav class="voice-exit-navigation" aria-label="离开语音并结束连接"><button type="button" class="voice-workspace-link voice-home-link" data-action="home" title="返回HOME并结束语音">${icons.home}<span>HOME</span></button><button type="button" class="voice-workspace-link" data-action="workspace" title="返回文字问答并结束语音">${back}<span>文字问答 <span class="voice-exit-note">· 结束语音</span></span></button></nav><div class="voice-room-heading"><h1>与小安对话</h1><p>${e(conversation.title||'当前会话')}</p></div><div class="voice-room-actions"><button type="button" class="voice-header-button" data-action="open-bi">${icons.chart}<span>BI看板</span></button><button type="button" class="voice-header-button" data-action="voice-history" title="阅读当前会话全部消息与依据">${icons.retry}<span>历史</span></button></div></header>
 <div class="voice-room-stage voice-stage-person"><div class="voice-bi-main" data-bi-host hidden></div><div class="voice-person-main"><div class="voice-stage-label"><span data-voice-media-label>正在连接人物…</span></div><div class="voice-person-figure" data-voice-video aria-label="数字人实时画面"></div><p class="voice-person-error" data-voice-error role="status"></p><button type="button" class="voice-header-button" data-action="voice-reconnect" hidden>重新连接语音</button><button type="button" class="voice-header-button" data-action="voice-reconnect-media" hidden>重试人物连接</button></div><aside class="voice-side-column"><section class="voice-mini-chat" aria-label="当前会话常驻聊天框"><header><h2>对话</h2><span>同一会话 · 连续上下文</span></header><div class="voice-mini-chat-scroll" data-message-scroll><div class="messages voice-mini-messages" data-messages>${conversation.messages?.map(renderMessage).join('')||'<p class="voice-mini-chat-empty">对话会显示在这里。直接说出问题，文字和原文依据会留在当前会话。</p>'}</div></div><button class="app-read-notice" type="button" data-action="latest" hidden>有新内容 · 回到底部</button></section></aside><div class="voice-answer-region"><section class="voice-answer-subtitles"><div class="voice-caption-meta"><span data-voice-output-status>准备就绪后开始</span><div class="voice-caption-actions"><button type="button" data-action="voice-replay" title="重新播报已生成的真实回答">重播</button><button type="button" class="voice-full-answer" data-action="voice-history">展开历史</button><button type="button" data-action="voice-recover" title="已自动请求播放；仅听不到声音时使用" hidden>声音帮助</button></div></div><p class="voice-caption-text" data-voice-output>从一句话开始</p></section></div></div>
 <footer class="voice-dock"><div class="voice-asr" data-voice-asr aria-label="实时识别字幕"><div class="voice-input-settings"><label for="voice-input-device">麦克风</label><select id="voice-input-device" data-voice-device aria-label="麦克风输入设备"><option value="">系统默认</option></select><span data-voice-device-status role="status"></span></div><div class="voice-asr-inner"><span class="voice-asr-icon">${icons.mic}</span><div class="voice-asr-copy"><p class="voice-asr-status" data-voice-input-status>正在准备实时识别…</p><p class="voice-asr-transcript" data-live-asr>可以直接说话，识别文字会边说边修订。</p></div><span class="voice-asr-tag" data-voice-input-tag></span></div></div><div class="voice-call-controls"><button type="button" class="voice-control-button" data-action="voice-mute" aria-pressed="false">${icons.mic}<span data-voice-mute-label>静音</span></button><button type="button" class="voice-control-button" data-action="voice-interrupt" disabled>${hand}<span>打断</span></button><button type="button" class="voice-control-button voice-end-button" data-action="end-voice">${end}<span>结束语音</span></button></div><p class="voice-dock-disclaimer">实时识别与回答属于当前会话；离开语音页面即释放麦克风和人物连接。</p></footer><script type="application/json" data-voice-state>{}</script></main>`;
}
export function patchVoiceShell(root,state,{answer='',turns=0}={}){
 const set=(selector,value)=>{const node=root.querySelector(selector);if(node&&node.textContent!==value)node.textContent=value;};
 const phase=state.phase||'connecting',input=state.draft||state.submitted||'',media=state.media||{};
 set('[data-voice-media-label]',media.state==='connected'?'人物已连接':media.state==='error'?'人物暂不可用 · 语音问答可继续':'人物连接准备中…');
 set('[data-voice-error]',[media.error,state.error,state.inputWarning].filter(Boolean).join(' '));
 set('[data-voice-input-status]',state.devices?.switching?'正在切换麦克风…':state.muted?'麦克风已静音':state.draft?'识别中 · 内容持续修订':state.submitted?'本句已提交':state.ready?'我在听，请说出你的问题':phase==='ended'?'语音已结束':'正在准备实时识别…');
 set('[data-live-asr]',input||(state.muted?'已暂停输入；已受理的回答仍可继续。':'可以直接说话，识别文字会边说边修订。'));
 set('[data-voice-input-tag]',state.draft?'实时':'');
 set('[data-voice-output-status]',state.replaying?'正在重播':phase==='speaking'?'数字人正在播报':state.busy?'正在组织回答':answer?'本轮回答已保留，可展开历史阅读':'从一句话开始');
 set('[data-voice-output]',answer?answer.replace(/\s+/g,' ').slice(-160):'说出问题，或从已有对话继续。');
 set('[data-voice-mute-label]',state.muted?'取消静音':'静音');
 const mute=root.querySelector('[data-action=voice-mute]');if(mute){mute.disabled=!state.active;mute.setAttribute('aria-pressed',String(!!state.muted));}
 const stop=root.querySelector('[data-action=voice-interrupt]');if(stop)stop.disabled=!state.busy&&!state.replaying&&!state.draft;
 const replay=root.querySelector('[data-action=voice-replay]');if(replay)replay.disabled=!state.active||state.busy||!answer;
 const recover=root.querySelector('[data-action=voice-recover]');if(recover)recover.hidden=!state.audioBlocked;
 const badge=root.querySelector('[data-voice-asr]');if(badge)badge.dataset.asrRevision=String(state.revision||0);
 const restart=root.querySelector('[data-action=voice-reconnect]');if(restart)restart.hidden=!!state.active||!['ended','error'].includes(phase);
 const mediaRetry=root.querySelector('[data-action=voice-reconnect-media]');if(mediaRetry)mediaRetry.hidden=!state.active||media.state!=='error';
 patchInputDevices(root,state);
 const snapshot=root.querySelector('[data-voice-state]');if(snapshot)snapshot.textContent=JSON.stringify({...state,turns});
}

function patchInputDevices(root,state){
 const devices=state.devices||{items:[]},select=root.querySelector('[data-voice-device]');if(!select)return;
 const items=[{id:'',label:'系统默认'},...(devices.items||[])];
 if(devices.selectedId&&!items.some(d=>d.id===devices.selectedId))items.push({id:devices.selectedId,label:'已选麦克风（已断开或不可用）',disabled:true});
 const signature=JSON.stringify(items);
 if(select.dataset.options!==signature){select.replaceChildren(...items.map(d=>{const option=select.ownerDocument.createElement('option');option.value=d.id;option.textContent=d.label;option.disabled=!!d.disabled;return option;}));select.dataset.options=signature;}
 select.value=devices.selectedId||'';select.disabled=!!devices.loading||!!devices.switching||!!state.active&&!state.ready;
 const status=root.querySelector('[data-voice-device-status]');if(status)status.textContent=devices.switching?'正在切换…':devices.error||'';
}
