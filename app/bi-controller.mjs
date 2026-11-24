import {biIntent} from '../src/shared/bi-contract.mjs';
const reference=(s,action)=>({scope:s.scope,snapshotId:s.snapshotId,datasetVersion:s.datasetVersion,...(action?{action}:{})});
export function createBIController({request,conversationId,onChange,onVisibility,paint=()=>new Promise(r=>requestAnimationFrame(r))}){
 const contexts=new Map();let visible=false,loading=false,error='',receipt='',epoch=0,pending=null;
 const state=()=>({visible,loading,error,receipt,snapshot:contexts.get(conversationId())||null});
 const emit=()=>onChange(state());
 async function apply(scope={},signal){
  pending?.abort();const controller=new AbortController();pending=controller;const generation=++epoch,id=conversationId();loading=true;error='';receipt='正在读取看板数据…';emit();
  try{
   const q=new URLSearchParams(Object.entries(scope).filter(([,v])=>v!==null).map(([k,v])=>[k,String(v)]));
   const result=await request('/api/conversations/'+encodeURIComponent(id)+'/bi?'+q,{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(10000),...(signal?[signal]:[])])});
   if(generation!==epoch||id!==conversationId())throw new DOMException('旧看板请求已取消','AbortError');
   contexts.set(id,result.snapshot);receipt='已应用：'+result.snapshot.scopeLabel;emit();await paint();controller.signal.throwIfAborted();signal?.throwIfAborted();if(generation!==epoch)throw new DOMException('Cancelled','AbortError');return result.snapshot;
  }catch(e){if(generation===epoch){receipt='';if(e.name!=='AbortError')error=e.name==='TimeoutError'?'读取看板超时，原范围保留，可重试。':e.message;emit();}throw e;}
  finally{if(generation===epoch){loading=false;pending=null;emit();}}
 }
 return {
  state,restore(id,snapshot){if(snapshot&&!contexts.has(id))contexts.set(id,snapshot);},
  reference(id=conversationId()){const s=contexts.get(id);return s?reference(s):null;},
  async open(signal){const previous=contexts.get(conversationId());const s=await apply(previous?.scope||{},signal);visible=true;onVisibility(true);emit();await paint();signal?.throwIfAborted();return s;},
  close(){epoch++;pending?.abort();pending=null;loading=false;visible=false;error='';receipt='已退出看板';onVisibility(false);emit();},
  select:async delta=>apply({...contexts.get(conversationId())?.scope,...delta}),
  refresh:()=>apply(contexts.get(conversationId())?.scope||{}),
  async route(context,answer){
   const intent=biIntent(context.text,contexts.get(conversationId())?.catalog,{open:visible});
   if(!intent)return null;
   if(intent.action==='unsupported')throw Error(intent.text);
   let s;
   if(intent.action==='open')s=await this.open(context.signal);
   else if(intent.action==='close'){s=contexts.get(conversationId());context.signal.throwIfAborted();this.close();await paint();}
   else s=await apply(intent.action==='reset'?{unitId:'all',month:null,chart:'trend'}:{...contexts.get(conversationId())?.scope,...intent.scope},context.signal);
   context.signal.throwIfAborted();
   return answer(context,reference(s,intent.analyze?undefined:intent.action));
  }
 };
}
