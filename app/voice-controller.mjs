import {InteractionSession} from './voice-kit/session.js';
import {WebSocketRecognition} from './voice-kit/adapters/websocket-asr.js';
import {createAvatarAdapter,speechText} from './avatar-adapter.mjs';
export function createVoiceController({videoHost,conversationId,answer,onChange,route=async()=>null}){
  const lifecycle=new AbortController();let permit=null,session=null,stopped=false,replay=null,flushTimer=null,flushing=false;
  const queue=[];let revision=0,permitReleased=false;
  const request=async(url,method='POST',data={},signal=lifecycle.signal)=>{
    const res=await fetch(url,{method,credentials:'same-origin',headers:{'Content-Type':'application/json'},...(method==='DELETE'?{}:{body:JSON.stringify(data)}),signal});
    const value=await res.json();if(!res.ok)throw Error(value.error?.userMessage||'语音服务暂不可用');return value;
  };
  async function flush(){
    if(flushing||!permit||!queue.length)return;flushing=true;const events=queue.splice(0,20);
    try{await fetch('/api/voice/events',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({sessionId:permit.sessionId,events}),keepalive:stopped});}catch{/* Logging is a side channel. */}finally{flushing=false;if(queue.length&&!stopped)flushTimer=setTimeout(flush,100);}
  }
  async function releasePermit(){if(!permit||permitReleased)return;permitReleased=true;await flush();await fetch('/api/voice/session/'+permit.sessionId,{method:'DELETE',credentials:'same-origin',keepalive:true}).catch(()=>{});}
  const log=event=>{queue.push(event);if(queue.length>100)queue.splice(0,queue.length-100);clearTimeout(flushTimer);flushTimer=setTimeout(flush,queue.length>=10?0:500);};
  const toSpeech=speechText;
  const publish=()=>{if(!stopped&&session)onChange({...session.state(),revision,replaying:!!replay});};
  const start=async()=>{
    try{
      permit=await request('/api/voice/session','POST',{conversationId});if(stopped)return;
      const avatar=createAvatarAdapter(videoHost,signal=>request('/api/voice/session/'+permit.sessionId+'/avatar','POST',{},signal));
      session=new InteractionSession({avatar,mediaOptional:true,connect:({signal})=>avatar.connect(signal),createRecognition:()=>new WebSocketRecognition({url:()=>{const u=new URL(permit.asrPath,location.href);u.protocol=location.protocol==='https:'?'wss:':'ws:';return u.href;}}),
        answer:async context=>{replay?.abort();replay=null;const result=await answer(context);log({kind:'output',type:'answer-ready',text:result.text,runId:result.runId||''});return result;},route,toSpeech});
      session.addEventListener('change',()=>{log({kind:'state',phase:session.state().phase});publish();});
      session.addEventListener('level',publish);
      session.addEventListener('diagnostic',({detail})=>{if(detail.component==='recognition'){revision++;log({kind:'asr',type:detail.type,text:detail.text||''});publish();}});
      session.addEventListener('change',()=>{if(session.state().phase==='ended'&&!stopped)void releasePermit();});
      await session.start();publish();
    }catch(error){if(!stopped)onChange({phase:'error',active:false,ready:false,busy:false,muted:false,draft:'',answer:'',error:error.message,media:{state:'error'},revision});}
  };
  return {
    start,
    ask(text){if(!session)return false;if(session.state().busy)session.interrupt();return session.ask(text);},
    state:()=>session?.state(),
    interrupt(){replay?.abort();replay=null;session?.interrupt();publish();},
    mute(){session?.toggleMic();publish();},
    recover(){return session?.recoverAudio();},
    reconnectMedia(){if(session?.state().active)session.avatar.connect(session.connection.signal);},
    async replay(message){
      if(!session?.state().active||session.state().busy)return;
      replay?.abort();const controller=new AbortController();replay=controller;publish();
      try{const finished=await session.replay(message.text,{signal:controller.signal});if(finished)log({kind:'output',type:'replay-finished',messageId:message.id});}
      catch(error){if(error.name!=='AbortError')onChange({...session.state(),error:error.message});}
      finally{if(replay===controller)replay=null;publish();}
    },
    stop(){
      if(stopped)return;stopped=true;replay?.abort();session?.destroy();lifecycle.abort();clearTimeout(flushTimer);
      if(permit)void releasePermit();
    }
  };
}
