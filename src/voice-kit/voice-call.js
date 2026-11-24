import {recognitionFailureMessage} from './mic-capability.js';
import {interruptionIntent,matchBackchannel,looksLikeVoiceRequest,looksLikeSpeechTail,looksLikeIncompleteConditional} from './speech-policy.js';

export function normalizeSpeech(text){return String(text).toLowerCase().replace(/[^a-z0-9\u3400-\u9fff]/g,'');}
export function looksLikeEcho(text,answer){
  const echoForm=s=>normalizeSpeech(s).replace(/10(?:kv|千伏)/g,'十千伏');
  const t=echoForm(text),a=echoForm(answer);
  // Only collapse short assistant acknowledgements, never arbitrary user requests.
  const acknowledgement=/^(?:(?:收到|稍等|请稍等|好的)我?|我)(?:来)?查(?:询)?(?:一下|下)?(?:知识库|资料)$/;
  if(acknowledgement.test(t)&&acknowledgement.test(a))return true;
  if(t.length<4||!a)return false;if(a.includes(t))return true;
  if(t.length<8)return false;let matches=0;for(let i=0;i<t.length-1;i++)if(a.includes(t.slice(i,i+2)))matches++;
  return matches/(t.length-1)>.85;
}
export class VoiceCall extends EventTarget{
  constructor({createRecognition,prepareMicrophone,connect,disconnect,onTurn,interrupt,clock=globalThis,idleMs=30000,maxMs=600000,requiresFinalAction=r=>!!r.requiresFinalActions}){
    super();Object.assign(this,{createRecognition,prepareMicrophone,connect,disconnect,onTurn,interrupt,clock,idleMs,maxMs,requiresFinalAction});
    this.active=false;this.ready=false;this.transportReady=false;this.phase='idle';this.generation=0;this.muted=false;this.automaticBarge=false;this.keywordBarge=false;this.recognition=null;this.text='';this.answer='';this.echoAnswer='';this.echoUntil=0;this.inputHolds=new Set();
  }
  emit(type,detail={}){this.dispatchEvent(new CustomEvent(type,{detail}));}
  now(){return this.clock.now?this.clock.now():Date.now();}
  state(phase,message){this.phase=phase;this.emit('state',{phase,message,active:this.active,muted:this.muted});}
  async start({automaticBarge=false,keywordBarge=false,prepareSpeech}={}){
    if(this.active)return;this.active=true;this.ready=false;this.transportReady=false;const id=++this.generation;this.turnId=0;this.muted=false;this.automaticBarge=automaticBarge;this.keywordBarge=keywordBarge&&!automaticBarge;this.networkErrors=0;this.text='';this.answer='';this.startedAt=null;this.idleHoldUntil=0;
    this.echoAnswer='';this.echoUntil=0;this.didSpeak=false;this.busy=false;this.clearPendingClause();
    const current=()=>this.active&&id===this.generation;
    this.preparationTimer=this.clock.setTimeout(()=>{
      if(current())this.failStart('等待麦克风权限超时。请在地址栏允许使用麦克风后重试，或改用文字。');
    },25000);
    this.state('permission','正在检查麦克风…');
    try{
      if(!current())return;
      if(!this.createRecognition)throw new Error('当前浏览器不支持持续语音识别，请使用 Edge / Chrome 或文字对话。');
      const microphone=await this.prepareMicrophone();
      if(!current()){microphone.stop();return;}
      this.clock.clearTimeout(this.preparationTimer);
      this.microphone=microphone;
      if(prepareSpeech){
        this.preparationTimer=this.clock.setTimeout(()=>{
          if(current())this.failStart('服务端中文识别连接超时，请稍后重试，或改用文字。');
        },15000);
        this.state('preparing-speech','正在准备服务端中文识别…');
        if(!current())return;
        await prepareSpeech();
        if(!current())return;
        this.clock.clearTimeout(this.preparationTimer);
      }
      this.state('connecting','正在拨打数字人…');
      if(!current())return;
      await this.connect();
      if(!current())return;
      this.transportReady=true;
      this.startedAt=this.lastActivity=this.now();
      if(this.muted){this.ready=true;this.state('muted','已接通，麦克风已静音');this.emit('connected');}
      else{this.state('starting-recognition','已连接人物，正在启动语音识别…');this.listen();}
      if(!this.active||id!==this.generation)return;
      this.tickTimer=this.clock.setInterval(()=>this.tick(),250);
    }catch(error){if(current())this.failStart(error.message||'通话连接未完成');}
  }
  shouldListen(){return this.active&&this.transportReady&&!this.muted&&!this.inputHolds.size&&(!this.busy||this.automaticBarge||this.keywordBarge);}
  failStart(message){this.end(message);this.emit('error',{message});}
  failRecognition(message){this.end(message);this.emit('error',{message,source:'recognition'});}
  listen(){
    if(!this.shouldListen()||this.recognition)return;this.clock.clearTimeout(this.restartTimer);
    let recognition;
    try{recognition=this.createRecognition();}
    catch(error){this.failRecognition(recognitionFailureMessage(error.name));return;}
    const generation=this.generation;this.recognition=recognition;
    this.recognitionStartTimer=this.clock.setTimeout(()=>{
      if(this.active&&generation===this.generation&&this.recognition===recognition)
        this.failRecognition('语音识别启动超时，请检查网络，或使用文字提问。');
    },45000);
    recognition.lang='zh-CN';recognition.continuous=true;recognition.interimResults=true;
    recognition.onstart=()=>{
      if(this.recognition!==recognition||generation!==this.generation)return;
      this.clock.clearTimeout(this.recognitionStartTimer);
      const first=!this.ready;this.ready=true;
      if(!this.busy&&!this.inputHolds.size)this.state(this.muted?'muted':'listening',this.muted?'麦克风已静音':'已接通，我在听');
      if(first)this.emit('connected');
      recognition.setPaused?.(this.inputHolds.size>0);this.emit('microphone',{listening:this.shouldListen()});
    };
    recognition.onresult=event=>{
      if(this.recognition!==recognition||generation!==this.generation||!this.shouldListen())return;
      this.inputTrace=event.trace||{inputType:'speech'};
      const results=Array.from(event.results);
      let text=results.map(result=>result[0]?.transcript||'').join('').trim();
      if(!text){
        if(this.text||this.protectedDraft){
          this.text='';this.protectedDraft=false;this.clearSecondary();
          this.clock.clearTimeout(this.sentenceTimer);
          this.emit('transcript',{text:'',final:false});
        }
        return;
      }
      if((this.now()<this.echoUntil&&looksLikeEcho(text,this.echoAnswer))||(this.busy&&looksLikeEcho(text,this.answer))){this.clearEchoDraft();return;}
      if(this.pendingClause){
        if(interruptionIntent(text).interrupt||/^(?:数字人[，,\s]*)?(?:请|帮我|我改|我换)/.test(text))this.clearPendingClause();
        else{
          if(!text.startsWith(this.pendingClause))text=this.pendingClause.replace(/[。.!！]+$/,'，')+text;
          this.armClauseTimeout();
        }
      }
      // Protected partials are provisional: the final whole-turn check may
      // reject a later speaker change. Showing text must not execute commands.
      if(this.requiresFinalAction(recognition)&&!results.at(-1)?.isFinal){
        this.protectedDraft=true;this.text='';this.lastActivity=this.now();
        this.clock.clearTimeout(this.sentenceTimer);this.secondary=!!this.busy;
        this.emit('transcript',{text,final:false,secondary:this.secondary,provisional:true});return;
      }
      this.protectedDraft=false;
      if(results.at(-1)?.isFinal&&looksLikeIncompleteConditional(text)){this.deferClause(text);return;}
      if(results.at(-1)?.isFinal)this.clearPendingClause();
      if(results.at(-1)?.isFinal&&looksLikeSpeechTail(text)){
        this.text='';this.clock.clearTimeout(this.sentenceTimer);this.clearSecondary();this.lastActivity=this.now();
        this.emit('transcript',{text:'',final:false});
        this.emit('input-warning',{message:'没有听到完整问题，请在安静环境重说。'});return;
      }
      const intent=interruptionIntent(text);
      if(intent.interrupt){
        if(this.busy){this.rememberSpeech();this.turnId++;this.busy=false;this.interrupt();this.emit('barge');}
        this.text='';this.clock.clearTimeout(this.sentenceTimer);text=intent.question;
        this.state('listening',text?'已打断，正在听新问题':'已打断，请说出新的问题');
        if(!text){this.emit('transcript',{text:'',final:false});return;}
      }
      if(this.busy){
        if(looksLikeEcho(text,this.answer))return;
        const norm=normalizeSpeech(text);
        if(norm.length<2)return;
        // 自身TTS回声防护：识别文本被当前答案包含即视为回声，忽略（补足 looksLikeEcho 对短词的放行）。
        const a=normalizeSpeech(this.answer);
        if(a&&a.includes(norm))return;
        if(this.keywordBarge){
          const isFinal=!!results.at(-1)?.isFinal;
          if(matchBackchannel(text)||!looksLikeVoiceRequest(text)){this.clearSecondary();return;}
          // 全双工模式下，正在回答时的新输入显示在secondary区域（上方小字浅色）
          this.secondary=true;
          this.emit('transcript',{text,final:isFinal,secondary:true});
          // 显式停止指令（打断/等一下/我有问题）：立即停播并等待，不把它当新问题。
          // 全双工意图打断：仅在"完整句 + 非附和 + 足够长"时判为新意图 → 打断并直接执行这句。
          if(!isFinal)return;                 // 等完整句，避免半句误打断
          if(matchBackchannel(text))return;   // 附和/碎语（嗯/对/好的）不打断
          if(norm.length<3)return;            // 过短不作为新意图
          if(!looksLikeVoiceRequest(text))return;
          this.rememberSpeech();this.turnId++;this.busy=false;this.interrupt();this.clock.clearTimeout(this.sentenceTimer);
          this.text=text;this.lastActivity=this.now();
          this.state('listening','已打断，正在听新问题');this.emit('barge');
          this.submit(true);return;
        }
        // automaticBarge（耳机自动插话）：任何有效语音即打断，走原有流程。
        this.turnId++;this.busy=false;this.interrupt();this.state('listening','已打断，我在听');this.emit('barge');
      }
      this.networkErrors=0;this.text=text;this.lastActivity=this.now();this.emit('transcript',{text,final:!!results.at(-1)?.isFinal,secondary:false});
      this.clock.clearTimeout(this.sentenceTimer);
      if(recognition.requiresFinal){if(results.at(-1)?.isFinal)this.submit();}
      else this.sentenceTimer=this.clock.setTimeout(()=>this.submit(),results.at(-1)?.isFinal?700:1600);
    };
    recognition.onerror=event=>{
      if(this.recognition!==recognition||generation!==this.generation)return;
      if(['not-allowed','service-not-allowed','audio-capture','language-not-supported','local-engine'].includes(event.error)||
         (event.error==='network'&&++this.networkErrors>=2)){
        this.failRecognition(event.message||recognitionFailureMessage(event.error));
      }
    };
    recognition.onend=()=>{
      if(this.recognition!==recognition||generation!==this.generation)return;this.recognition=null;this.emit('microphone',{listening:false});
      if(this.shouldListen()){
        if(this.text.trim()){this.clock.clearTimeout(this.sentenceTimer);this.sentenceTimer=this.clock.setTimeout(()=>this.submit(),700);}
        else this.restartTimer=this.clock.setTimeout(()=>this.listen(),300);
      }
    };
    try{
      const started=recognition.start();
      started?.catch?.(error=>{if(this.recognition===recognition)this.failRecognition(error.message||recognitionFailureMessage(error.name));});
    }catch(error){this.failRecognition(recognitionFailureMessage(error.name));}
  }
  stopRecognition(){
    this.clock.clearTimeout(this.restartTimer);this.clock.clearTimeout(this.recognitionStartTimer);const recognition=this.recognition;this.recognition=null;
    if(recognition){recognition.onend=recognition.onresult=recognition.onerror=recognition.onstart=null;try{recognition.abort();}catch{}}
    this.emit('microphone',{listening:false});
  }
  resetRecognition(){
    if(this.recognition?.resetResults)this.recognition.resetResults();
    else this.stopRecognition();
  }
  async submit(force=false){
    this.clock.clearTimeout(this.sentenceTimer);if((!this.shouldListen()&&!force)||!this.active||!this.text.trim())return;
    if(this.inputTrace?.inputType!=='text'&&looksLikeIncompleteConditional(this.text)){this.deferClause(this.text);return;}
    const text=this.text.trim();this.text='';this.resetRecognition();const generation=this.generation,turn=++this.turnId;this.busy=true;this.didSpeak=false;this.lastActivity=this.now();this.answer='';this.state('thinking','正在想你的问题…');
    const transcript={text:'',final:true};
    if(!force)transcript.submittedText=text;
    this.emit('transcript',transcript);
    if(this.automaticBarge||this.keywordBarge)this.listen();
    try{await this.onTurn(text,this.inputTrace||{inputType:'speech'});}catch(error){if(this.active&&generation===this.generation&&turn===this.turnId)this.emit('error',{message:error.message||'这轮回答未完成'});}
    if(this.active&&generation===this.generation&&turn===this.turnId){
      this.rememberSpeech();this.busy=false;this.lastActivity=this.now();this.state(this.muted?'muted':'listening',this.muted?'麦克风已静音':'我在听，继续说吧');
      this.restartTimer=this.clock.setTimeout(()=>this.listen(),600);
    }
  }
  speaking(answer=''){
    if(!this.active)return;this.answer=answer||this.answer;this.didSpeak=true;
    if(this.busy){this.state('speaking','数字人正在回答');if(!this.automaticBarge&&!this.keywordBarge)this.stopRecognition();}
  }
  clearPendingClause(){this.clock.clearTimeout(this.pendingClauseTimer);this.pendingClause='';}
  armClauseTimeout(){
    this.clock.clearTimeout(this.pendingClauseTimer);const generation=this.generation;
    this.pendingClauseTimer=this.clock.setTimeout(()=>{
      if(!this.active||generation!==this.generation||!this.pendingClause)return;
      this.clearPendingClause();this.text='';this.clearSecondary();this.emit('transcript',{text:'',final:false});
      this.emit('input-warning',{message:'还没有听到完整问题，请重新说出你的问题。'});
    },8000);
  }
  deferClause(text){
    this.pendingClause=text;this.text='';this.clock.clearTimeout(this.sentenceTimer);this.recognition?.resetResults?.();this.lastActivity=this.now();this.armClauseTimeout();
    this.emit('transcript',{text,final:false,secondary:!!this.busy});
    this.emit('input-warning',{message:'问题还没有说完整，我在听，请继续。'});
  }
  updateAnswer(text){this.answer=text;}
  clearSecondary(){if(this.secondary){this.secondary=false;this.emit('transcript',{text:'',secondary:true});}}
  clearEchoDraft(){const hadText=!!this.text;this.text='';this.clock.clearTimeout(this.sentenceTimer);this.clearSecondary();if(hadText)this.emit('transcript',{text:'',final:false});}
  rememberSpeech(){if(this.didSpeak&&this.answer){this.echoAnswer=this.answer;this.echoUntil=this.now()+4000;}}
  sendText(text){text=String(text).trim();if(!this.active||!text)return;this.barge();this.inputTrace={inputType:'text'};this.text=text;return this.submit(true);}
  barge(){
    this.clearPendingClause();
    if(!this.active||!this.ready)return;this.rememberSpeech();this.turnId++;this.busy=false;this.interrupt();this.text='';this.clock.clearTimeout(this.sentenceTimer);this.resetRecognition();this.lastActivity=this.now();
    this.state(this.muted?'muted':'listening',this.muted?'请先打开麦克风':'已打断，现在请说');this.listen();
  }
  setMuted(muted){
    this.clearPendingClause();
    if(!this.active)return;
    this.muted=muted;this.microphone?.mute?.(muted);this.text='';this.clock.clearTimeout(this.sentenceTimer);this.lastActivity=this.now();
    if(!this.transportReady){this.emit('state',{phase:this.phase,message:muted?'接通后保持麦克风静音':'接通后开启麦克风',active:true,muted});return;}
    if(muted){const first=!this.ready;this.ready=true;this.stopRecognition();this.state(this.busy?this.phase:'muted','麦克风已静音');if(first)this.emit('connected');}
    else{this.state(this.busy?this.phase:'starting-recognition',this.busy?'数字人正在回应':'正在开启麦克风与语音识别…');this.listen();}
  }
  holdInput(message='语音输入已暂停'){
    this.clearPendingClause();
    if(!this.active)return ()=>{};
    const key=Symbol(),generation=this.generation;this.inputHolds.add(key);
    this.clock.clearTimeout(this.sentenceTimer);this.text='';this.recognition?.setPaused?.(true);
    this.emit('transcript',{text:'',final:false});this.emit('microphone',{listening:false});
    if(this.active){this.holdIdleFor(135000);this.state(this.busy?this.phase:'input-paused',message);}
    let released=false;
    return ()=>{
      if(released)return;released=true;
      if(generation!==this.generation)return;
      this.inputHolds.delete(key);
      if(this.inputHolds.size||!this.active)return;
      this.releaseIdleHold();this.lastActivity=this.now();this.recognition?.resetResults?.();
      this.recognition?.setPaused?.(false);
      if(this.recognition?.inputAvailable===false){this.state('input-error','语音输入未恢复，请重试输入连接；文字提问仍可使用。');return;}
      this.state(this.muted?'muted':this.busy?(this.didSpeak?'speaking':'thinking'):'listening',this.muted?'麦克风已静音':this.busy?'数字人正在回应':'语音输入已恢复');
      this.emit('microphone',{listening:!!this.recognition&&this.shouldListen()});this.listen();
    };
  }
  holdIdleFor(ms){
    if(this.active)this.idleHoldUntil=Math.max(this.idleHoldUntil||0,this.now()+Math.min(ms,135000));
  }
  releaseIdleHold(){
    if(!this.active||!this.idleHoldUntil)return;
    this.idleHoldUntil=0;this.lastActivity=this.now();
  }
  tick(){
    if(!this.active||this.startedAt===null)return;const now=this.now(),elapsed=now-this.startedAt,idle=now-this.lastActivity;
    if(elapsed>=this.maxMs){this.end('已达到单次十分钟上限，通话已挂断');return;}
    const waiting=this.busy||now<this.idleHoldUntil;
    if(!waiting&&idle>=this.idleMs){this.end((this.idleMs>=60000?Math.round(this.idleMs/60000)+'分钟':Math.round(this.idleMs/1000)+'秒')+'无交流，已自动挂断');return;}
    this.emit('tick',{elapsedMs:elapsed,idleRemainingMs:waiting?null:Math.max(0,this.idleMs-idle)});
  }
  end(message='已挂断'){
    this.clearPendingClause();
    const hadSession=this.active;this.inputHolds.clear();this.active=false;this.ready=false;this.transportReady=false;this.generation++;this.turnId++;this.busy=false;this.text='';
    this.clock.clearTimeout(this.sentenceTimer);this.clock.clearTimeout(this.restartTimer);this.clock.clearTimeout(this.preparationTimer);this.clock.clearTimeout(this.recognitionStartTimer);this.clock.clearInterval(this.tickTimer);this.stopRecognition();
    this.microphone?.stop();this.microphone=null;if(hadSession){this.interrupt();this.disconnect();}
    this.state('ended',message);this.emit('ended',{message});
  }
}
