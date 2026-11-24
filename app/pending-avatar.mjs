// Buffer this turn's speech while the independent avatar connection is preparing.
// ASR and answers can start without waiting for a video vendor.
export class PendingAvatar extends EventTarget {
  constructor(inner,sessionURL,{connectTimeoutMs=35000}={}){
    super();this.inner=inner;this.sessionURL=sessionURL;this.connectTimeoutMs=connectTimeoutMs;this.generation=0;this.state='disconnected';
    for(const type of ['state','submitted','renderstart','speechend','audio','muted','diagnostic'])inner.addEventListener(type,({detail})=>{if(type==='state')this.state=detail.state;this.dispatchEvent(new CustomEvent(type,{detail}));});
  }
  get audioBlocked(){return this.inner.audioBlocked;}
  get epoch(){return this.inner.epoch;}
  set keepAlive(value){this.inner.keepAlive=value;}
  connect(signal){
    const generation=++this.generation;
    this.pendingConnection?.abort(new DOMException('Superseded','AbortError'));
    const connection=new AbortController();this.pendingConnection=connection;
    this.state='connecting';this.dispatchEvent(new CustomEvent('state',{detail:{state:'connecting'}}));
    const cancel=()=>connection.abort(signal.reason);signal.addEventListener('abort',cancel,{once:true});
    let rejectAbort;
    const aborted=new Promise((_,reject)=>{rejectAbort=()=>{reject(connection.signal.reason);this.inner.disconnect();};connection.signal.addEventListener('abort',rejectAbort,{once:true});});
    const deadline=setTimeout(()=>connection.abort(new Error('人物连接超时，实时识别和文字问答仍可使用。可重试人物连接。')),this.connectTimeoutMs);
    const work=(async()=>{const data=await this.sessionURL(connection.signal);connection.signal.throwIfAborted();if(generation!==this.generation)throw new DOMException('Superseded','AbortError');await this.inner.connect(data.url);connection.signal.throwIfAborted();})();
    if(signal.aborted)cancel();
    this.ready=Promise.race([work,aborted]).finally(()=>{clearTimeout(deadline);signal.removeEventListener('abort',cancel);connection.signal.removeEventListener('abort',rejectAbort);if(this.pendingConnection===connection)this.pendingConnection=null;});
    this.ready.catch(error=>{if(!signal.aborted&&generation===this.generation&&this.inner.state!=='error'){this.state='error';this.dispatchEvent(new CustomEvent('state',{detail:{state:'error',message:error.message}}));}});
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
  disconnect(){this.generation++;this.pendingConnection?.abort(new DOMException('Connection cancelled','AbortError'));this.inner.disconnect();}
}
