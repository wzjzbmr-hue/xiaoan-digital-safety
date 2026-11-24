import {VoiceCall} from './voice-call.js';
import {createStreamingSpeech} from './speech-stream.js';
import {isHangupIntent} from './speech-policy.js';

/** Coordinates adapters; contains no service URLs, credentials, UI selectors or BI data. */
export class InteractionSession extends EventTarget {
  constructor({avatar,createRecognition,answer,connect=()=>avatar.connect(),prepareMicrophone=async()=>({stop(){}}),prepareSpeech,
    route=async()=>null,toSpeech=String,mediaOptional=false,clock=globalThis,idleMs=120000,maxMs=600000}={}) {
    super();
    if(!avatar||typeof createRecognition!=='function'||typeof answer!=='function')throw new TypeError('avatar, createRecognition and answer adapters are required');
    Object.assign(this,{avatar,answerAdapter:answer,connectAdapter:connect,prepareSpeech,route,toSpeech,clock});
    this.mediaOptional=mediaOptional;this.mediaError='';this.generation=0;this.sequence=0;this.turns=[];this.draft='';this.submitted='';this.answer='';this.level=0;this.warning='';this.error='';this.destroyed=false;this.listeners=[];this.textOnly=false;
    this.counts={submitted:0,renderStarted:0,renderFinished:0};
    this.call=new VoiceCall({createRecognition:()=>{
      const recognition=createRecognition();recognition.onlevel=level=>{this.level=this.call.shouldListen()?level:0;this.emit('level',{level:this.level});};
      recognition.ondiagnostic=detail=>this.emit('diagnostic',{component:'recognition',...detail});return recognition;
    },prepareMicrophone,connect:async()=>{
      const generation=this.generation;try{await this.connectAdapter({signal:this.connection.signal,avatar});}catch(error){if(this.connection.signal.aborted||!this.mediaOptional)throw error;this.mediaError=error.message||'人物连接失败，语音问答仍可使用。';}
      if(generation!==this.generation||!this.call.active){if(!this.call.active)avatar.disconnect();throw new DOMException('Connection cancelled','AbortError');}
    },disconnect:()=>avatar.disconnect(),interrupt:()=>this.abortTurn(),onTurn:(text,trace)=>this.runTurn(text,trace),clock,idleMs,maxMs});
    avatar.keepAlive=()=>this.call.active;
    this.bind(this.call,'state',()=>this.publish());
    this.bind(this.call,'transcript',({detail})=>{this.draft=detail.text??this.draft;if(detail.submittedText)this.submitted=detail.submittedText;if(detail.text)this.warning='';this.publish();});
    this.bind(this.call,'input-warning',({detail})=>{this.warning=detail.message;this.publish();});
    this.bind(this.call,'microphone',({detail})=>{if(!detail.listening){this.level=0;this.emit('level',{level:0});}this.publish();});
    this.bind(this.call,'error',({detail})=>{this.error=detail.message;this.publish();});
    this.bind(this.call,'ended',()=>{this.generation++;this.connection?.abort();this.abortTurn();this.draft='';this.submitted='';this.answer='';this.warning='';this.level=0;this.publish();});
    this.bind(avatar,'submitted',({detail})=>{if(this.call.active&&this.job){if(detail?.requestId)this.job.requestId=detail.requestId;this.counts.submitted++;this.publish();}});
    this.bind(avatar,'renderstart',({detail})=>{if(!this.isCurrentRender(detail))return;this.counts.renderStarted++;this.call.speaking(this.answer);this.publish();});
    this.bind(avatar,'speechend',({detail})=>{if(!this.isCurrentRender(detail))return;if(detail.action==='FINISHED')this.counts.renderFinished++;this.publish();});
    for(const type of ['audio','muted'])this.bind(avatar,type,()=>this.publish());
    this.bind(avatar,'state',({detail})=>{if(['connecting','connected'].includes(detail.state)){this.mediaError='';this.publish();}if(this.call.active&&(detail.state==='error'||this.call.transportReady&&detail.state==='disconnected')){if(this.mediaOptional){this.mediaError=detail.message||'人物连接已断开，语音问答仍可使用。';this.publish();}else this.call.failStart(detail.message||'人物连接已断开。');}});
  }
  bind(target,type,listener){target.addEventListener(type,listener);this.listeners.push(()=>target.removeEventListener(type,listener));}
  emit(type,detail){this.dispatchEvent(new CustomEvent(type,{detail}));}
  publish(){this.emit('change',this.state());}
  state(){return {phase:this.call.phase,active:this.call.active,ready:this.call.ready,busy:!!this.call.busy,muted:this.call.muted,textOnly:this.textOnly,
    media:{state:this.avatar.state,error:this.mediaError},audioBlocked:!!this.avatar.audioBlocked,level:this.level,draft:this.draft,submitted:this.submitted,answer:this.answer,inputWarning:this.warning,error:this.error,
    history:structuredClone(this.turns),counts:{...this.counts}};}
  isCurrentRender(detail){return !!(this.call.active&&this.job&&detail?.requestId&&this.job.requestId===detail.requestId);}
  async start({textOnly=false}={}){
    if(this.destroyed)throw new Error('InteractionSession has been destroyed');
    if(this.call.active)return;
    this.generation++;this.mediaError='';this.connection=new AbortController();this.textOnly=textOnly;this.turns=[];this.draft='';this.submitted='';this.answer='';this.error='';this.warning='';this.counts={submitted:0,renderStarted:0,renderFinished:0};
    if(!textOnly)return this.call.start({keywordBarge:true,prepareSpeech:this.prepareSpeech});
    const generation=this.generation;this.call.active=true;this.call.generation++;this.call.turnId=0;this.call.busy=false;this.call.muted=false;this.call.state('connecting','正在连接文字通话…');
    try{await this.call.connect();if(generation!==this.generation||!this.call.active)return;this.call.transportReady=true;this.call.ready=true;this.call.startedAt=this.call.lastActivity=this.call.now();this.call.state('listening','文字通话已连接');this.call.tickTimer=this.clock.setInterval(()=>this.call.tick(),250);}
    catch(error){if(generation===this.generation)this.call.failStart(error.message);}
  }
  async runTurn(text,trace){
    if(isHangupIntent(text)){this.end();return;}
    this.error='';this.warning='';this.draft='';this.submitted=text;this.answer='';
    const item={id:++this.sequence,question:text,answer:'',status:'streaming',speech:'pending',sources:[]};this.turns.push(item);if(this.turns.length>20)this.turns.shift();
    const job={controller:new AbortController(),generation:this.generation,item,kind:'answer'};this.job=job;const signal=job.controller.signal;
    const current=()=>this.job===job&&job.generation===this.generation&&!signal.aborted&&this.call.active;
    const speech=createStreamingSpeech(this.avatar,signal,{toSpeech:this.toSpeech});this.publish();
    const onUpdate=value=>{if(!current())return;if(typeof value!=='string')throw new TypeError('onUpdate expects cumulative text');this.answer=value;item.answer=this.answer;this.call.updateAnswer(this.answer);speech.update(this.answer);this.publish();};
    try{
      const context={text,signal,trace,history:structuredClone(this.turns.slice(0,-1)),onUpdate};
      let result=await this.route(context);if(!current())return;
      if(result===null||result===undefined)result=await this.answerAdapter(context);
      if(!current())return;
      if(!result||typeof result.text!=='string')throw new TypeError('answer/route must return {text: string, sources?: []}');
      if(!result.text.trim())throw new Error('问答返回了空文本，请检查后端字段映射。');
      if(result.status&&result.status!=='done')throw new Error(result.error||'回答未完成。');
      item.answer=result.text;item.sources=result.sources||[];this.answer=result.text;this.call.updateAnswer(result.text);item.status='done';item.speech='speaking';this.publish();
      await speech.finish(result.text);if(!current())return;item.speech='finished';this.publish();
    }catch(error){
      if(!current()||error.name==='AbortError')return;
      this.avatar.interrupt();item.error=error.message;this.error=error.message;
      if(item.status==='done')item.speech='error';else{item.status='error';item.speech='not-started';}
      this.publish();
    }finally{if(this.job===job)this.job=null;}
  }
  abortTurn(){
    if(this.job){const job=this.job;this.job=null;job.controller.abort();if(job.item.status==='streaming')job.item.status='interrupted';if(job.item.speech!=='finished')job.item.speech='interrupted';}
    this.avatar.interrupt();this.answer='';this.publish();
  }
  ask(text){if(!this.call.active||!this.call.ready||this.call.busy||this.call.inputHolds.size)return false;const value=String(text).trim();if(!value)return false;this.call.sendText(value);return true;}
  interrupt(){this.call.barge();}
  setMuted(muted){this.call.setMuted(!!muted);}
  toggleMic(){if(!this.call.active)return this.start();if(this.textOnly){this.textOnly=false;this.call.setMuted(false);}else this.setMuted(!this.call.muted);}
  async setInputDevice(deviceId){
    if(!this.call.active)return;
    const recognition=this.call.recognition;if(!recognition)return;
    if(typeof recognition.setDevice!=='function')throw new Error('当前识别适配器不支持通话中切换麦克风。');
    const release=this.pauseInput('正在切换麦克风…');
    try{await recognition.setDevice(deviceId);}finally{release();}
  }
  pauseInput(message='输入已暂停'){return this.call.holdInput(message);}
  clearCurrent(){this.call.barge();this.draft='';this.submitted='';this.answer='';this.publish();}
  retry(){const item=this.turns.at(-1);return item?.status==='error'?this.ask(item.question):false;}
  async replay(text,{signal,item=null}={}){
    if(!this.call.active||!this.call.ready||this.call.busy||!String(text).trim())return false;
    signal?.throwIfAborted();
    const delivery=item||{answer:text,status:'done',speech:'speaking'};
    const job={controller:new AbortController(),generation:this.generation,item:delivery,kind:'replay'};
    const current=()=>this.job===job&&job.generation===this.generation&&!job.controller.signal.aborted&&this.call.active;
    const cancel=()=>{if(this.job===job)this.interrupt();};signal?.addEventListener('abort',cancel,{once:true});
    this.job=job;this.error='';this.answer=text;this.call.busy=true;this.call.didSpeak=false;this.call.updateAnswer(text);this.call.lastActivity=this.call.now();
    this.call.state('thinking','正在准备重播已保存的回答…');delivery.speech='speaking';this.publish();
    try{await this.avatar.speak(this.toSpeech(text),job.controller.signal);if(!current())return false;delivery.speech='finished';return true;}
    catch(error){if(!current()||error.name==='AbortError')return false;delivery.speech='error';this.error=error.message;throw error;}
    finally{
      signal?.removeEventListener('abort',cancel);
      if(this.job===job){this.job=null;this.call.rememberSpeech();this.call.busy=false;this.call.lastActivity=this.call.now();this.call.state(this.call.muted?'muted':'listening',this.call.muted?'麦克风已静音':'我在听，继续说吧');this.call.listen();}
      this.publish();
    }
  }
  async recoverAudio(){
    if(!this.call.active||!this.call.ready)return;this.avatar.unmute(false);this.publish();
    const item=this.turns.at(-1);if(!item?.answer||item.status!=='done'||this.call.busy||item.speech==='finished')return;
    return this.replay(item.answer,{item});
  }
  end(){this.connection?.abort();this.call.end();}
  destroy(){if(this.destroyed)return;this.end();this.destroyed=true;for(const off of this.listeners.splice(0))off();this.avatar.keepAlive=null;}
}
