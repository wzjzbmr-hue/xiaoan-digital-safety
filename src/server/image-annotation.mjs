import {readCaseImage} from './image-analysis.mjs';
import {validBox} from '../shared/image-geometry.mjs';
import {prioritizeFindings} from '../shared/image-priority.mjs';
const string=(v,n)=>typeof v==='string'&&v.trim()&&v.length<=n;
function spans(source){let start=0;const result=[];for(const match of source.text.matchAll(/[。；;\n]|$/g)){const end=match.index+match[0].length,text=source.text.slice(start,end);if(text.trim().length>=10&&text.length<=1600)result.push({id:source.id+':R'+(result.length+1),start,end,text});start=end;}return result;}

// Optional foreground stage. No task queue, answer replay or store writes.
export async function annotateImage({provider,analysis,question,runId,sources,signal,isCurrent=()=>true,timeoutMs=40000}) {
  const binding={imageVersion:analysis.image.version,analysisId:runId};
  const failed=(status,issues=[])=>({binding,status,findings:[],regions:[],issues});
  if(!provider)return failed('disabled');
  signal.throwIfAborted();
  const controller=new AbortController();let timer,onAbort;
  const stopped=new Promise((_,reject)=>{onAbort=()=>{controller.abort();reject(Error('ANNOTATION_CANCELLED'));};signal.addEventListener('abort',onAbort,{once:true});timer=setTimeout(()=>{controller.abort();reject(Error('ANNOTATION_TIMEOUT'));},timeoutMs);});
  stopped.catch(()=>{}); // A local file read may fail before Promise.race attaches.
  try{
    const bytes=await readCaseImage(analysis.image);signal.throwIfAborted();
    if(!isCurrent())return failed('stale');
    const image={...analysis.image,width:bytes.readUInt32BE(16),height:bytes.readUInt32BE(20)};
    const context=sources.map((source,i)=>{const item={id:String(i+1),title:source.title,text:source.text};return {...item,spans:spans(item)};});
    const value=await Promise.race([Promise.resolve().then(()=>provider.review({image:{...image,bytes},question,observations:analysis.findings,sources:context,signal:controller.signal})),stopped]);
    signal.throwIfAborted();if(!isCurrent())return failed('stale');
    if(!Array.isArray(value?.findings)||value.findings.length>12)throw Error('ANNOTATION_PROTOCOL');
    const findings=[],issues=[];
    for(const [index,f]of value.findings.entries()){
      if(!f||!string(f.label,120)||!string(f.text,1200)||!string(f.target,240)||!['ppe','operation','electrical','environment'].includes(f.category)||!['visible','occluded','non_visual'].includes(f.spatial)||!Array.isArray(f.conditions)||f.conditions.length>8||f.conditions.some(s=>!string(s,500))||!Array.isArray(f.refs)||f.refs.length>4)throw Error('ANNOTATION_PROTOCOL');
      const evidence=[];let invalidReference=false;
      for(const ref of f.refs){const source=context.find(s=>s.id===ref?.sourceId);if(!Array.isArray(ref?.spanIds)||ref.spanIds.length>4)throw Error('ANNOTATION_PROTOCOL');for(const id of ref.spanIds){const span=source?.spans.find(s=>s.id===id);if(span)evidence.push({sourceId:source.id,quote:span.text,verified:true,spanId:id});else {issues.push('INVALID_REFERENCE');invalidReference=true;}}}
      // Performance certification cannot be read from a footwear outline.
      // This limits a claim; it never adds a target or supplies coordinates.
      const footwear=/绝缘.*[鞋靴]|[鞋靴].*绝缘/.test(f.label+' '+f.text);
      const equipment=/电源箱|配电箱|配电柜|带电设备/.test(f.label+' '+f.text);
      const conditions=[...f.conditions,...(invalidReference?['部分关联依据未匹配，需核实适用依据']:[]),...(footwear?['鞋靴的绝缘性能及该作业的防护要求需现场核验，不能仅凭外观判定']:[]),...(equipment?['箱体的设备属性、带电状态及条款适用性需现场核实']:[])];
      const id=runId+':risk:'+index,classification=conditions.length?'conditional':evidence.length?'supported':'observation';
      const label=footwear?'鞋类防护性能待核实':equipment?'箱体安全状态待核实':f.label;
      findings.push({id,label,title:label,text:footwear?'图中鞋类可见，但不能从外观判断是否满足绝缘防护要求。':equipment?'图中箱体的安全状态需现场检查，不能从外观确认其设备属性或带电状态。':f.text,target:f.target,category:f.category,spatial:f.spatial,certainty:f.spatial==='visible'?'visible':'uncertain',classification,missingConditions:conditions,evidence});
    }
    const ranked=prioritizeFindings(findings,context,findings.filter(f=>f.spatial==='visible').map(f=>({findingId:f.id})));
    const targets=ranked.filter(f=>f.annotated).map(f=>({findingId:f.id,target:f.target}));
    const valueBoxes=targets.length?await Promise.race([provider.locate({image:{...image,bytes},targets,signal:controller.signal}),stopped]):{regions:[]};
    signal.throwIfAborted();if(!isCurrent())return failed('stale');
    if(!Array.isArray(valueBoxes?.regions)||valueBoxes.regions.length>12)throw Error('ANNOTATION_PROTOCOL');
    const regions=[];
    for(const target of targets){
      const matches=valueBoxes.regions.filter(r=>r?.findingId===target.findingId);
      if(matches.length!==1){issues.push('MISSING_OR_DUPLICATE_TARGET');continue;}
      if(matches[0].box===null)continue;
      if(!validBox(matches[0].box)){issues.push('INVALID_BOX');continue;}
      regions.push({findingId:target.findingId,box:matches[0].box});
    }
    return {binding,status:regions.length?'located':'no_regions',image,findings:ranked.map(f=>({...f,annotated:regions.some(r=>r.findingId===f.id)})),regions,issues:[...new Set(issues)]};
  }catch(error){signal.throwIfAborted();return failed(isCurrent()?'unavailable':'stale',[error.message==='ANNOTATION_TIMEOUT'?'TIMEOUT':'ANNOTATION_FAILED']);}
  finally{clearTimeout(timer);signal.removeEventListener('abort',onAbort);controller.abort();}
}
