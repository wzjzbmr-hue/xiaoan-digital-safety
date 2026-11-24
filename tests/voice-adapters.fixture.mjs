/** Deterministic contract adapters. They do not perform speech recognition or render a real person. */
export class ScriptedRecognition {
  requiresFinal=true;
  start(){this.active=true;this.onstart?.();}
  inject(text,final=true){if(!this.active||this.paused)return;this.onresult?.({results:[Object.assign([{transcript:text}],{isFinal:final})],trace:{inputType:'simulated-asr'}});}
  setPaused(value){this.paused=value;}
  resetResults(){}
  abort(){this.active=false;}
  get inputAvailable(){return !!this.active;}
}
export class DemoAvatar extends EventTarget {
  constructor(host,{delayMs=250}={}){super();this.host=host;this.delayMs=delayMs;this.state='disconnected';this.audioBlocked=false;this.epoch=0;this.jobs=new Set();}
  emit(type,detail={}){this.dispatchEvent(new CustomEvent(type,{detail}));}
  async connect(){this.state='connected';this.epoch++;if(this.host){this.host.textContent='离线协议示例：此处没有真实数字人视频';this.host.style.padding='60px 20px';}this.emit('state',{state:this.state});}
  textStream(signal){
    const requestId='demo-'+crypto.randomUUID();let resolve,reject,started=false,ended=false;
    const completion=new Promise((a,b)=>{resolve=a;reject=b;});
    const job={requestId,cancel:()=>{if(ended)return;ended=true;clearTimeout(job.timer);this.jobs.delete(job);signal?.removeEventListener('abort',job.cancel);this.emit('speechend',{action:'RENDER_INTERRUPTED',requestId});reject(new DOMException('Interrupted','AbortError'));}};
    this.jobs.add(job);signal?.addEventListener('abort',job.cancel,{once:true});if(signal?.aborted)job.cancel();
    return{completion,push:()=>{if(ended)return;if(!started){started=true;this.emit('submitted',{requestId});this.emit('renderstart',{requestId});}},finish:()=>{if(ended)return;job.timer=setTimeout(()=>{if(ended)return;ended=true;this.jobs.delete(job);signal?.removeEventListener('abort',job.cancel);this.emit('speechend',{action:'FINISHED',requestId});resolve();},this.delayMs);}};
  }
  async speak(text,signal){const stream=this.textStream(signal);stream.push(text);stream.finish();return stream.completion;}
  interrupt(){for(const job of [...this.jobs])job.cancel();}
  unmute(){this.audioBlocked=false;this.emit('audio',{blocked:false});}
  disconnect(){this.interrupt();this.state='disconnected';this.epoch++;this.emit('state',{state:this.state});}
}
