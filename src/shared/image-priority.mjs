// Presentation priority, independent of recognition certainty and geometry.
// A formal grade is taken only from a cited, single violation record.
export function prioritizeFindings(findings,sources,regions,limit=5) {
  const rows=findings.map((finding,index)=>{
    const grades=[];
    for(const evidence of finding.evidence??[]){
      if(!evidence.verified||!/^违章行为\s*[:：]/.test(evidence.quote?.trim()??''))continue;
      const source=sources.find(s=>s.id===evidence.sourceId);
      for(const record of source?.text?.split(/(?=序号\s*[:：])/u)??[]){
        if(!record.includes(evidence.quote))continue;
        const value=/违章(?:性质|等级)\s*[:：]\s*([^\n]+)/.exec(record)?.[1]??'';
        const normalized=value.replace(/Ⅲ/g,'III').replace(/Ⅱ/g,'II').replace(/Ⅰ/g,'I');
        const tier=/(III|II|I|[一二三123])\s*类(?:严重)?违章/.exec(normalized)?.[1];
        const rank={I:1,II:2,III:3,'一':1,'二':2,'三':3,'1':1,'2':2,'3':3}[tier];
        if(rank)grades.push({rank,label:['','Ⅰ类严重违章','Ⅱ类严重违章','Ⅲ类严重违章'][rank],short:['','Ⅰ类','Ⅱ类','Ⅲ类'][rank],sourceId:source.id});
        else if(/一般违章/.test(value))grades.push({rank:4,label:'一般违章',short:'一般',sourceId:source.id});
      }
    }
    const grade=grades.sort((a,b)=>a.rank-b.rank)[0]??{rank:9,label:'级别未提供',short:'级别待核',sourceId:null};
    const quoted=(finding.evidence??[]).filter(e=>e.verified).map(e=>e.quote).join(' ');
    // When no grade is supplied, prioritize explicit consequence cues in the
    // cited text. This is a review order, never an invented official grade.
    const harm=/触电|电弧|坠落|坍塌|窒息|爆炸/.test(quoted)?3:/火灾|倾倒|物体打击|机械伤害/.test(quoted)?2:/绊倒|滑倒|割伤/.test(quoted)?1:0;
    return {...finding,severity:grade,priorityHarm:harm,originalIndex:index};
  }).sort((a,b)=>a.severity.rank-b.severity.rank||b.priorityHarm-a.priorityHarm||a.originalIndex-b.originalIndex);
  const selected=new Set(rows.filter(f=>f.spatial==='visible'&&regions.some(r=>r.findingId===f.id)).slice(0,Math.max(0,Math.min(5,limit))).map(f=>f.id));
  return rows.map(f=>({...f,annotated:selected.has(f.id),severityShort:f.severity.short}));
}
