import {microphoneAvailability,microphoneFailureMessage} from '../mic-capability.js';

export function pcm16(values,inputRate){
  const result=new Int16Array(Math.max(1,Math.round(values.length*16000/inputRate))),ratio=inputRate/16000;
  for(let i=0;i<result.length;i++){const p=i*ratio,left=Math.min(values.length-1,Math.floor(p)),right=Math.min(values.length-1,left+1);result[i]=Math.max(-32768,Math.min(32767,Math.round((values[left]+(values[right]-values[left])*(p-left))*32768)));}
  return result;
}
function openASROnce(url,{signal,timeoutMs=12000,WebSocketClass=globalThis.WebSocket}={}){
  return new Promise((resolve,reject)=>{
    const target=typeof url==='function'?url():url;if(!target)throw new TypeError('ASR URL is required');
    const socket=new WebSocketClass(target);socket.binaryType='arraybuffer';let settled=false;
    const cleanup=()=>{clearTimeout(timer);signal?.removeEventListener('abort',cancel);};
    const fail=error=>{if(settled)return;settled=true;cleanup();socket.close();reject(error);};
    const cancel=()=>fail(new DOMException('识别连接已取消','AbortError'));
    const timer=setTimeout(()=>fail(new Error('语音识别连接超时。')),timeoutMs);
    signal?.addEventListener('abort',cancel,{once:true});
    socket.onmessage=event=>{let data;try{data=JSON.parse(event.data);}catch{return;}if(data.type==='ready'&&!settled){settled=true;cleanup();socket.speechCapabilities=data;resolve(socket);}else if(data.type==='error')fail(new Error(data.message||'识别服务不可用。'));};
    socket.onerror=()=>fail(new Error('无法连接语音识别服务。'));socket.onclose=event=>fail(Object.assign(new Error(event.code===1013?'识别连接暂时繁忙，请稍后重试。':'识别服务在 ready 前关闭。'),{code:event.code===1013?'ASR_BUSY':'ASR_CLOSED'}));
    if(signal?.aborted)cancel();
  });
}
export async function openASRSocket(url,{signal,retryDelays=[300,700,1500,3000],...options}={}){
  for(let attempt=0;;attempt++){
    signal?.throwIfAborted();
    try{return await openASROnce(url,{signal,...options});}
    catch(error){
      if(error.code!=='ASR_BUSY'||attempt>=retryDelays.length)throw error;
      await new Promise((resolve,reject)=>{const cancel=()=>{clearTimeout(timer);signal?.removeEventListener('abort',cancel);reject(signal.reason);};const timer=setTimeout(()=>{signal?.removeEventListener('abort',cancel);resolve();},retryDelays[attempt]);signal?.addEventListener('abort',cancel,{once:true});if(signal?.aborted)cancel();});
    }
  }
}
export async function acquireMicrophone(mediaDevices,constraints,{signal,timeoutMs=25000}={}){
  let cancelled=false,cancel,timer;
  const pending=Promise.resolve().then(()=>{signal?.throwIfAborted();return mediaDevices.getUserMedia(constraints);});
  pending.then(stream=>{if(cancelled)stream.getTracks().forEach(t=>t.stop());},()=>{});
  const stopped=new Promise((_,reject)=>{
    cancel=()=>{cancelled=true;reject(signal.reason);};signal?.addEventListener('abort',cancel,{once:true});
    timer=setTimeout(()=>{cancelled=true;reject(new DOMException('等待麦克风切换超时，原输入将恢复。','TimeoutError'));},timeoutMs);
    if(signal?.aborted)cancel();
  });
  try{return await Promise.race([pending,stopped]);}finally{clearTimeout(timer);signal?.removeEventListener('abort',cancel);}
}
/** Binary PCM16 mono 16 kHz outbound; ready/partial/result/error JSON inbound. */
export class WebSocketRecognition {
  constructor({url,deviceId='',context=globalThis,openSocket,finalOnly=false}={}){Object.assign(this,{url,deviceId,context,finalOnly});this.openSocket=openSocket||((signal)=>openASRSocket(url,{signal,WebSocketClass:context.WebSocket}));this.requiresFinal=finalOnly;this.run=null;this.deviceEpoch=0;this.pendingDeviceStreams=null;this.deviceChange=null;}
  async start({stream=null}={}){
    if(this.run)throw new Error('Recognition is already running');const blocked=microphoneAvailability(this.context);if(blocked)throw new Error(blocked);
    const run={controller:new AbortController(),finals:[],partial:'',stream};this.run=run;
    try{
      const Audio=this.context.AudioContext||this.context.webkitAudioContext;run.audio=new Audio();const resume=run.audio.resume();
      try{run.stream=stream||await this.context.navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,...(this.deviceId?{deviceId:{exact:this.deviceId}}:{})},video:false});}catch(e){throw new Error(microphoneFailureMessage(e));}
      if(this.run!==run){run.stream.getTracks().forEach(t=>t.stop());return;}
      if(!run.stream.getAudioTracks().some(t=>t.readyState==='live'))throw new Error('麦克风已断开。');
      await resume;if(this.run!==run)return;if(run.audio.state!=='running')throw new Error('浏览器没有启动音频处理，请再次点击呼叫。');
      run.socket=await this.openSocket(run.controller.signal);if(this.run!==run){run.socket.close();return;}
      run.socket.onmessage=event=>{
        if(this.run!==run||run.paused)return;let data;try{data=JSON.parse(event.data);}catch{return;}
        this.ondiagnostic?.({type:data.type,text:data.text});
        if(data.type==='partial'){run.partial=String(data.text||'');this.results(run);}
        else if(data.type==='result'){if(data.text)run.finals.push(String(data.text));if(run.finals.length>200)run.finals.shift();run.partial='';this.results(run);}
        else if(data.type==='error')this.fail(run,new Error(data.message||'识别失败。'));
      };
      run.socket.onclose=()=>{if(this.run===run)this.fail(run,new Error('识别连接已中断。'));};run.socket.onerror=()=>{};
      run.source=run.audio.createMediaStreamSource(run.stream);run.processor=run.audio.createScriptProcessor(4096,1,1);run.silent=run.audio.createGain();run.silent.gain.value=0;
      run.processor.onaudioprocess=event=>{if(this.run!==run)return;const values=event.inputBuffer.getChannelData(0);const rms=Math.sqrt(values.reduce((sum,v)=>sum+v*v,0)/values.length);this.onlevel?.(run.paused?0:Math.min(1,rms*8));if(!run.paused&&run.socket.readyState===1)try{run.socket.send(pcm16(values,run.audio.sampleRate));}catch(e){this.fail(run,e);}};
      for(const track of run.stream.getAudioTracks())track.addEventListener('ended',()=>this.fail(run,new Error('麦克风已断开。')),{once:true});
      run.source.connect(run.processor);run.processor.connect(run.silent);run.silent.connect(run.audio.destination);this.onstart?.();
    }catch(error){if(this.run===run){this.cleanup(run);throw error;}}
  }
  async setDevice(deviceId){
    const previous=this.run,oldId=this.deviceId,epoch=++this.deviceEpoch;
    this.deviceChange?.abort(new DOMException('麦克风切换已取消','AbortError'));const change=new AbortController();this.deviceChange=change;
    if(!previous){this.deviceId=deviceId;return;}
    let candidate,captureError;
    try{candidate=await acquireMicrophone(this.context.navigator.mediaDevices,{audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,...(deviceId?{deviceId:{exact:deviceId}}:{})},video:false},{signal:change.signal});}
    catch(error){captureError=new Error(error.name==='TimeoutError'?error.message:microphoneFailureMessage(error));}
    const stop=stream=>stream?.getTracks().forEach(t=>t.stop());
    if(this.run!==previous||epoch!==this.deviceEpoch){stop(candidate);throw new DOMException('麦克风切换已取消','AbortError');}
    const backup=previous.stream,held=new Set([backup,candidate].filter(Boolean));this.pendingDeviceStreams=held;
    try{
      // Reset the ASR transport even on capture failure: old partials must not escape the switch boundary.
      const oldSocket=previous.socket;let closed;
      if(oldSocket&&oldSocket.readyState!==3)closed=new Promise(resolve=>{const timer=setTimeout(resolve,2000);oldSocket.addEventListener('close',()=>{clearTimeout(timer);resolve();},{once:true});});
      previous.stream=null;this.cleanup(previous);if(closed)await closed;
      if(epoch!==this.deviceEpoch)throw new DOMException('麦克风切换已取消','AbortError');
      this.deviceId=captureError?oldId:deviceId;
      try{await this.start({stream:captureError?backup:candidate});if(epoch!==this.deviceEpoch)throw new DOMException('麦克风切换已取消','AbortError');}
      catch(error){
        if(epoch!==this.deviceEpoch)throw error;
        this.deviceId=oldId;
        try{await this.start({stream:backup});}catch(restore){if(epoch===this.deviceEpoch){this.onerror?.({error:'local-engine',message:'麦克风切换失败，原输入也未恢复。请重新连接语音。'});this.onend?.();}}
        throw new Error('麦克风切换失败。'+error.message);
      }
      if(captureError)throw captureError;
    }finally{for(const stream of held)if(stream!==this.run?.stream)stop(stream);if(this.pendingDeviceStreams===held)this.pendingDeviceStreams=null;if(this.deviceChange===change)this.deviceChange=null;}
  }
  results(run){this.onresult?.({results:[...run.finals.map(text=>Object.assign([{transcript:text}],{isFinal:true})),...(run.partial?[Object.assign([{transcript:run.partial}],{isFinal:false})]:[])],trace:{inputType:'speech'}});}
  resetResults(){if(this.run){this.run.finals=[];this.run.partial='';}}
  setPaused(value){if(this.run){this.run.paused=!!value;this.resetResults();}}
  get inputAvailable(){return !!this.run?.socket;}
  fail(run,error){if(this.run!==run)return;this.cleanup(run);this.onerror?.({error:'local-engine',message:error.message});this.onend?.();}
  cleanup(run){if(this.run!==run)return;this.run=null;run.controller.abort();if(run.socket){run.socket.onmessage=run.socket.onclose=run.socket.onerror=null;try{run.socket.close();}catch{}}for(const node of [run.source,run.processor,run.silent])try{node?.disconnect();}catch{}if(run.processor)run.processor.onaudioprocess=null;run.stream?.getTracks().forEach(t=>t.stop());run.audio?.close().catch(()=>{});this.onlevel?.(0);}
  abort(){this.deviceEpoch++;this.deviceChange?.abort(new DOMException('麦克风切换已取消','AbortError'));for(const stream of this.pendingDeviceStreams||[])stream.getTracks().forEach(t=>t.stop());if(this.run)this.cleanup(this.run);}
}
