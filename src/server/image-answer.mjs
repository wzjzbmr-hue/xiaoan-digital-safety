// Project the same freshly reviewed findings used by spatial annotation.
// No model, provider, stored answers or coordinates are introduced here.
export function reviewedImageReply(analysis){
 const findings=analysis?.annotation?.findings;
 if(!findings?.length)return null;
 const evidence=[];
 const answer=findings.map((f,index)=>{
  const pending=f.classification!=='supported';
  const refs=[...new Set((f.evidence||[]).filter(e=>e.verified&&/^\d+$/.test(e.sourceId)).map(e=>e.sourceId))];
  for(const e of f.evidence||[])if(e.verified&&refs.includes(e.sourceId)&&!evidence.some(x=>x.source===e.sourceId&&x.quote===e.quote))evidence.push({source:e.sourceId,quote:e.quote});
  const conditions=[...new Set(f.missingConditions||[])];
  return `${index+1}. ${f.label}${pending?'（待核实/风险观察）':''}：${f.text}${refs.map(id=>'['+id+']').join('')}${conditions.length?'\n需现场核实：'+conditions.join('；')+'。':''}${!refs.length?'\n本项未取得直接规程依据，仅作为风险观察与整理建议。':''}`;
 }).join('\n\n');
 return answer+'\n\n上述内容与本轮框选采用同一份风险复核结果；不可见条件由现场人员核实。\n<metadata>'+JSON.stringify({evidence,suggestions:[]})+'</metadata>';
}
