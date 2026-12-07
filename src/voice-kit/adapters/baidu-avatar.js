const ORIGIN='https://open.xiling.baidu.com';
const errorCodes={1002:'应用已失效，请核对组件权益。',1003:'Demo 签名已过期，请填写 AppID / AppKey 重新签名。',1004:'已购并发已占满，请关闭其他数字人页面后重试。',1005:'这个形象未获得授权，请检查形象权益。',1009:'应用签名无效。',1011:'人物裁剪参数无效。',1014:'分辨率或编码参数不被支持。',2001:'云端渲染任务建立失败。',3001:'云端资源繁忙，请稍后重试。',4913:'应用未绑定交互组件，或人物不可用。'};
function connectionError(content){
  let body=content.body;try{if(typeof body==='string')body=JSON.parse(body);}catch{body=null;}
  const reason=[content.message,content.msg,content.error?.message,body?.message,body?.msg,body?.error_message,body?.error?.message].find(value=>typeof value==='string'&&value.trim());
  return reason?reason.replace(/token=[^&\s"']+/gi,'token=[隐藏]').replace(/[a-f0-9]{64}/gi,'[签名隐藏]').replace(/sk-[\w-]+/g,'[密钥隐藏]').slice(0,180):'';
}
export function safeSpeechText(text){return String(text).replace(/\[\d{1,3}(?:\.\d{1,3})*\]/g,'').replace(/\[\d{0,3}(?:\.\d{0,3})*$/,'').replace(/[<>]/g,c=>c==='<'?'＜':'＞').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'').replace(/[*#`]/g,'');}
export async function audioToPCM(blob){
  const context=new AudioContext();
  try{
    const original=await context.decodeAudioData(await blob.arrayBuffer());
    const renderer=new OfflineAudioContext(1,Math.ceil(original.duration*16000),16000);
    const node=renderer.createBufferSource();node.buffer=original;node.connect(renderer.destination);node.start();
    const samples=(await renderer.startRendering()).getChannelData(0),bytes=new Uint8Array(samples.length*2),view=new DataView(bytes.buffer);
    for(let i=0;i<samples.length;i++){const s=Math.max(-1,Math.min(1,samples[i]));view.setInt16(i*2,Math.round(s*(s<0?32768:32767)),true);}
    return bytes;
  }finally{await context.close();}
}
export class BaiduSession extends EventTarget{
  constructor(host,win=globalThis.window){super();this.host=host;this.win=win;this.state='disconnected';this.pending=new Map();this.epoch=0;this.audioMuted=false;this.audioBlocked=false;this.reportedMuted=null;}
  emit(type,detail){this.dispatchEvent(new CustomEvent(type,{detail}));}
  stateTo(state,message){this.state=state;this.emit('state',{state,message});}
  post(type,content){if(!this.frame||this.state!=='connected')throw new Error('请先连接百度人物。');this.frame.contentWindow.postMessage({type,content},ORIGIN);this.lastActivity=Date.now();if(['TEXT_RENDER','TEXT_STREAM_RENDER','AUDIO_STREAM_RENDER'].includes(content.action)&&content.body!=='<interrupt></interrupt>')this.emit('submitted',{requestId:content.requestId});}
  async connect(sessionUrl){
    this.disconnect();const url=new URL(sessionUrl);
    if(url.origin!==ORIGIN||url.pathname!=='/cloud/realtime')throw new Error('人物会话地址不正确。');
    // noAudio means no vendor-side microphone input; it does not mean muted output.
    this.audioMuted=false;this.audioBlocked=false;this.reportedMuted=null;this.audioRetryUsed=false;this.mediaAudioApplied=false;
    const frame=this.win.document.createElement('iframe');this.frame=frame;frame.title='百度真人实时画面';frame.allow='autoplay';frame.referrerPolicy='no-referrer';
    const width=Number(url.searchParams.get('resolutionWidth')),height=Number(url.searchParams.get('resolutionHeight'));
    if(Number.isFinite(width)&&Number.isFinite(height)&&width>0&&height>0){
      frame.dataset.mediaFit='contain';
      frame.style.setProperty('--avatar-frame-ratio',String(width/height));
    }
    this.stateTo('connecting','正在连接百度云渲染…');this.startedAt=performance.now();this.lastActivity=Date.now();
    return new Promise((resolve,reject)=>{
      this.rejectConnect=reject;let rtc=false,ws=false;
      this.listener=event=>{
        if(event.origin!==ORIGIN||event.source!==frame.contentWindow||!event.data?.content)return;
        const {type,content}=event.data;
        const code=Number(content.code),reason=code?connectionError(content):'';
        this.emit('diagnostic',{type,action:String(content.action||''),code:content.code!==undefined&&Number.isFinite(code)?code:undefined,readyState:content.readyState,reason});
        if(type==='rtcState'){
          if(content.action==='remoteVideoConnected')rtc=true;
          if(content.action==='localVideoMuted')this.audioReport(content.body);
          if(content.action==='remotevideoon'&&this.state==='connected'&&!this.mediaAudioApplied){this.mediaAudioApplied=true;if(!this.audioMuted)this.applyAudioPreference(true,'media-ready');}
          if(content.action==='error')this.fail('实时视频连接失败，请检查网络或组件授权。');
        }
        if(type==='wsState'){
          ws=content.readyState===1;
          if(this.state==='connected'&&[2,3].includes(content.readyState)){this.fail('人物通信已断开，点击重新连接。');return;}
        }
        if(type==='msg'){
          if(content.action==='CONNECT'&&Number.isFinite(code)&&code!==0&&code!==1000){this.fail(`百度会话失败（${code}）：`+(reason||errorCodes[code]||(code===50002?'账户余额或可用额度不足，请核对已购组件的订单、额度及应用绑定。':'请核对已购组件与账户状态。')));return;}
          if(content.code&&errorCodes[content.code]){this.fail(errorCodes[content.code]);return;}
          if(content.action==='TIMEOUT_EXIT'){this.disconnect('空闲会话已释放，点击可重新连接。');return;}
          if(content.action==='DISCONNECT_ALERT')this.emit('notice',{message:'人物即将因空闲断开，继续对话可保持连接。'});
          if(content.action==='RENDER_START'){if(!this.audioMuted&&this.reportedMuted===true)this.applyAudioPreference(true,'render-start');this.emit('renderstart',{requestId:content.requestId});}
          if(['FINISHED','RENDER_INTERRUPTED','RENDER_ERROR'].includes(content.action)){
            const job=this.pending.get(content.requestId);
            if(job){job.cleanup();if(content.action==='RENDER_ERROR')job.reject(new Error('百度播报失败，请检查文本、音色或额度。'));else if(content.action==='RENDER_INTERRUPTED')job.reject(new DOMException('人物播报已中断','AbortError'));else job.resolve();}
            this.emit('speechend',{action:content.action,requestId:content.requestId});
          }
        }
        if(this.state==='connecting'&&rtc&&ws){
          clearTimeout(this.connectTimer);this.rejectConnect=null;this.stateTo('connected','真人实时已连接');
          // Request audible playback as soon as both control and media are ready.
          // A command is a request, not proof that a browser allowed sound.
          this.reportedMuted=null;this.audioBlocked=false;this.applyAudioPreference(true,'connected');
          this.emit('connected',{firstFrameMs:Math.round(performance.now()-this.startedAt)});
          this.idleTimer=setInterval(()=>{if(Date.now()-this.lastActivity>30000&&!this.keepAlive?.())this.disconnect('三十秒无交流，人物连接已结束。');},1000);
          resolve();
        }
      };
      this.win.addEventListener('message',this.listener);
      this.connectTimer=setTimeout(()=>this.fail('连接超过 35 秒，请检查网络、签名、并发与形象权益。'),35000);
      frame.onload=()=>this.emit('diagnostic',{type:'frame',action:'loaded'});
      frame.src=url.href;this.host.replaceChildren(frame);
    });
  }
  fail(message){this.disconnect(message);this.stateTo('error',message);}
  audioState(reason,automatic=false){this.emit('audio',{muted:this.audioMuted,blocked:this.audioBlocked,reportedMuted:this.reportedMuted,reason,automatic});}
  applyAudioPreference(automatic=false,reason='requested'){
    this.post('command',{subType:'muteAudio',subContent:this.audioMuted});
    if(!this.audioMuted)this.post('command',{subType:'playVideo',subContent:true});
    this.audioState(reason,automatic);
  }
  audioReport(body){
    const reported=body===true||body==='true'?true:body===false||body==='false'?false:null;
    if(reported===null)return;this.reportedMuted=reported;
    if(this.state!=='connected')return; // Initial reports precede our first enable-sound request.
    this.audioBlocked=reported&&!this.audioMuted;
    if(this.audioBlocked&&!this.audioRetryUsed){this.audioRetryUsed=true;this.applyAudioPreference(true,'autoplay-retry');}
    this.audioState('reported');
    if(this.audioBlocked)this.emit('muted',{blocked:true});
  }
  unmute(muted=false){
    if(!this.frame||this.state!=='connected')throw new Error('请先连接百度人物。');
    this.audioMuted=Boolean(muted);this.audioBlocked=false;this.reportedMuted=null;this.applyAudioPreference(false,'requested');
  }
  waitFor(requestId,signal,timeout=180000){
    if(signal?.aborted)return Promise.reject(new DOMException('已取消','AbortError'));
    return new Promise((resolve,reject)=>{
      const cleanup=()=>{clearTimeout(timer);signal?.removeEventListener('abort',cancel);this.pending.delete(requestId);};
      const cancel=()=>{cleanup();reject(new DOMException('已取消','AbortError'));};
      const timer=setTimeout(()=>{cleanup();reject(new Error('等待人物播报完成超时。'));},timeout);
      this.pending.set(requestId,{resolve,reject,cleanup});signal?.addEventListener('abort',cancel,{once:true});
    });
  }
  textStream(signal){
    const requestId=crypto.randomUUID(),epoch=this.epoch;
    let sent=false,closed=false,tail='';const completion=this.waitFor(requestId,signal);completion.catch(()=>{});
    return {requestId,completion,push:text=>{
      if(closed||epoch!==this.epoch||signal?.aborted)return;
      text=safeSpeechText(text);if(!text)return;
      // Retain a short real-text tail: the H5 renderer does not reliably finish
      // a request whose terminal packet is empty, especially for short replies.
      const chars=Array.from(tail+text);tail=chars.slice(-16).join('');
      if(chars.length<=16)return;
      this.post('message',{action:'TEXT_STREAM_RENDER',requestId,body:JSON.stringify({text:chars.slice(0,-16).join(''),first:!sent,last:false})});sent=true;
    },finish:()=>{
      if(closed||epoch!==this.epoch||signal?.aborted)return;closed=true;
      if(tail)this.post('message',{action:'TEXT_STREAM_RENDER',requestId,body:JSON.stringify({text:tail,first:!sent,last:true})});
      else{const job=this.pending.get(requestId);job?.cleanup();job?.resolve();}
    }};
  }
  async speak(text,signal){
    const requestId=crypto.randomUUID(),done=this.waitFor(requestId,signal);done.catch(()=>{});
    try{this.post('message',{action:'TEXT_RENDER',body:safeSpeechText(text),requestId});}catch(error){const job=this.pending.get(requestId);job?.cleanup();job?.reject(error);}
    return done;
  }
  async speakAudio(blob,signal){
    const epoch=this.epoch,pcm=await audioToPCM(blob);if(epoch!==this.epoch||signal?.aborted)throw new DOMException('已取消','AbortError');
    const requestId=crypto.randomUUID(),done=this.waitFor(requestId,signal,pcm.length/32+30000);done.catch(()=>{});
    try{
      const size=6000;
      for(let offset=0;offset<pcm.length;offset+=size){
        if(epoch!==this.epoch||signal?.aborted)throw new DOMException('已取消','AbortError');
        const chunk=pcm.subarray(offset,offset+size);let binary='';for(const byte of chunk)binary+=String.fromCharCode(byte);
        this.post('audioData',{action:'AUDIO_STREAM_RENDER',requestId,body:JSON.stringify({audio:btoa(binary),first:offset===0,last:offset+size>=pcm.length})});
        if(offset+size<pcm.length)await new Promise(r=>setTimeout(r,40));
      }
    }catch(error){const job=this.pending.get(requestId);job?.cleanup();job?.reject(error);}
    return done;
  }
  interrupt(){
    this.epoch++;
    for(const job of [...this.pending.values()]){job.cleanup();job.reject(new DOMException('已打断','AbortError'));}
    if(this.state==='connected')this.post('message',{action:'TEXT_RENDER',body:'<interrupt></interrupt>',requestId:crypto.randomUUID()});
  }
  disconnect(message='人物尚未连接'){
    this.epoch++;clearTimeout(this.connectTimer);clearInterval(this.idleTimer);
    this.audioBlocked=false;this.reportedMuted=null;this.mediaAudioApplied=false;this.audioRetryUsed=false;
    this.rejectConnect?.(new DOMException('连接已取消','AbortError'));this.rejectConnect=null;
    for(const job of [...this.pending.values()]){job.cleanup();job.reject(new DOMException('人物已断开','AbortError'));}
    if(this.listener)this.win.removeEventListener('message',this.listener);this.listener=null;
    this.frame?.remove();this.frame=null;this.stateTo('disconnected',message);
  }
}
