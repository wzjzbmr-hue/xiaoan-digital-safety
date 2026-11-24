// Buffer this turn's speech while the independent avatar connection is preparing.
// ASR and answers can start without waiting for a video vendor.
export class PendingAvatar extends EventTarget {
  constructor(inner,sessionURL){
    super();this.inner=inner;this.sessionURL=sessionURL;this.generation=0;this.state='disconnected';
    for(const type of ['state','submitted','renderstart','speechend','audio','muted','diagnostic'])inner.addEventListener(type,({detail})=>{if(type==='state')this.state=detail.state;this.dispatchEvent(new CustomEvent(type,{detail}));});
  }
  get audioBlocked(){return this.inner.audioBlocked;}
  get epoch(){return this.inner.epoch;}
  set keepAlive(value){this.inner.keepAlive=value;}
  connect(signal){
    const generation=++this.generation;this.state='connecting';
    this.dispatchEvent(new CustomEvent('state',{detail:{state:'connecting'}}));
    const cancel=()=>{if(generation===this.generation)this.inner.disconnect();};signal.addEventListener('abort',cancel,{once:true});
    this.ready=(async()=>{const data=await this.sessionURL(signal);signal.throwIfAborted();if(generation!==this.generation)throw new DOMException('Superseded','AbortError');await this.inner.connect(data.url);signal.throwIfAborted();})();
    this.ready.catch(error=>{if(!signal.aborted&&generation===this.generation&&this.inner.state!=='error'){this.state='error';this.dispatchEvent(new CustomEvent('state',{detail:{state:'error',message:error.message}}));}}).finally(()=>signal.removeEventListener('abort',cancel));
  }
  textStream(signal){
    let stream=null,finished=false;const queue=[];let rejectAbort;
    const aborted=new Promise((_,reject)=>{rejectAbort=()=>reject(new DOMException('Speech cancelled','AbortError'));signal.addEventListener('abort',rejectAbort,{once:true});if(signal.aborted)rejectAbort();});
    const delivery=(this.ready||Promise.reject(Error('人物尚未准备'))).then(async()=>{signal.throwIfAborted();stream=this.inner.textStream(signal);for(const text of queue)stream.push(text);queue.length=0;if(finished)stream.finish();return stream.completion;});
    const completion=Promise.race([delivery,aborted]).finally(()=>signal.removeEventListener('abort',rejectAbort));
    return {completion,push(text){if(signal.aborted)return;if(stream)stream.push(text);else queue.push(text);},finish(){finished=true;stream?.finish();}};
  }
  async speak(text,signal){const stream=this.textStream(signal);stream.push(text);stream.finish();return stream.completion;}
  unmute(value){this.inner.unmute(value);}
  interrupt(){this.inner.interrupt();}
  disconnect(){this.generation++;this.inner.disconnect();}
}
