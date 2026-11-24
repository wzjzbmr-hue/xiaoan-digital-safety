import {microphoneAvailability,microphoneFailureMessage} from '../mic-capability.js';

export function pcm16(values,inputRate){
  const result=new Int16Array(Math.max(1,Math.round(values.length*16000/inputRate))),ratio=inputRate/16000;
  for(let i=0;i<result.length;i++){const p=i*ratio,left=Math.min(values.length-1,Math.floor(p)),right=Math.min(values.length-1,left+1);result[i]=Math.max(-32768,Math.min(32767,Math.round((values[left]+(values[right]-values[left])*(p-left))*32768)));}
  return result;
}
export function openASRSocket(url,{signal,timeoutMs=12000,WebSocketClass=globalThis.WebSocket}={}){
  return new Promise((resolve,reject)=>{
    const target=typeof url==='function'?url():url;if(!target)throw new TypeError('ASR URL is required');
    const socket=new WebSocketClass(target);socket.binaryType='arraybuffer';let settled=false;
    const cleanup=()=>{clearTimeout(timer);signal?.removeEventListener('abort',cancel);};
    const fail=error=>{if(settled)return;settled=true;cleanup();socket.close();reject(error);};
    const cancel=()=>fail(new DOMException('识别连接已取消','AbortError'));
    const timer=setTimeout(()=>fail(new Error('语音识别连接超时。')),timeoutMs);
    signal?.addEventListener('abort',cancel,{once:true});
    socket.onmessage=event=>{let data;try{data=JSON.parse(event.data);}catch{return;}if(data.type==='ready'&&!settled){settled=true;cleanup();socket.speechCapabilities=data;resolve(socket);}else if(data.type==='error')fail(new Error(data.message||'识别服务不可用。'));};
    socket.onerror=()=>fail(new Error('无法连接语音识别服务。'));socket.onclose=()=>fail(new Error('识别服务在 ready 前关闭。'));
    if(signal?.aborted)cancel();
  });
}
/** Binary PCM16 mono 16 kHz outbound; ready/partial/result/error JSON inbound. */
export class WebSocketRecognition {
  constructor({url,deviceId='',context=globalThis,openSocket,finalOnly=false}={}){Object.assign(this,{url,deviceId,context,finalOnly});this.openSocket=openSocket||((signal)=>openASRSocket(url,{signal,WebSocketClass:context.WebSocket}));this.requiresFinal=finalOnly;this.run=null;}
  async start(){
    if(this.run)throw new Error('Recognition is already running');const blocked=microphoneAvailability(this.context);if(blocked)throw new Error(blocked);
    const run={controller:new AbortController(),finals:[],partial:''};this.run=run;
    try{
      const Audio=this.context.AudioContext||this.context.webkitAudioContext;run.audio=new Audio();const resume=run.audio.resume();
      try{run.stream=await this.context.navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,...(this.deviceId?{deviceId:{exact:this.deviceId}}:{})},video:false});}catch(e){throw new Error(microphoneFailureMessage(e));}
      if(this.run!==run){run.stream.getTracks().forEach(t=>t.stop());return;}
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
  results(run){this.onresult?.({results:[...run.finals.map(text=>Object.assign([{transcript:text}],{isFinal:true})),...(run.partial?[Object.assign([{transcript:run.partial}],{isFinal:false})]:[])],trace:{inputType:'speech'}});}
  resetResults(){if(this.run){this.run.finals=[];this.run.partial='';}}
  setPaused(value){if(this.run){this.run.paused=!!value;this.resetResults();}}
  get inputAvailable(){return !!this.run?.socket;}
  fail(run,error){if(this.run!==run)return;this.cleanup(run);this.onerror?.({error:'local-engine',message:error.message});this.onend?.();}
  cleanup(run){if(this.run!==run)return;this.run=null;run.controller.abort();if(run.socket){run.socket.onmessage=run.socket.onclose=run.socket.onerror=null;try{if(run.socket.readyState===1)run.socket.send(JSON.stringify({type:'end'}));run.socket.close();}catch{}}for(const node of [run.source,run.processor,run.silent])try{node?.disconnect();}catch{}if(run.processor)run.processor.onaudioprocess=null;run.stream?.getTracks().forEach(t=>t.stop());run.audio?.close().catch(()=>{});this.onlevel?.(0);}
  abort(){if(this.run)this.cleanup(this.run);}
}
