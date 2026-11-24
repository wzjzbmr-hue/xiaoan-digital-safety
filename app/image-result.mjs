import {renderOverlay} from './image-overlay.mjs';
const escape=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function renderImageResult(message,{large=false}={}){
  const analysis=message.provenance?.imageAnalysis,a=analysis?.annotation;
  if(!a||a.status==='disabled')return '';
  if(a.binding?.analysisId!==message.runId||a.binding?.imageVersion!==analysis.image?.version)return '';
  if(a.status!=='located'||!a.regions?.length)return '<p class="app-annotation-note">本轮未取得可靠框选位置，文字分析与原图已保留。</p>';
  const content=renderOverlay({image:a.image,analysisId:message.runId,findings:a.findings,result:a,showLabels:true,uniformRed:true});
  if(!content)return '';
  return `<figure class="app-annotation${large?' app-annotation-large':''}" data-annotation-run="${escape(message.runId)}"><figcaption>本轮风险标注 · 最多5项 · 红色半透明 · ＊待核实</figcaption><div class="app-annotation-canvas">${content}</div>${large?'':`<button type="button" class="text-button" data-action="annotation-details" data-message="${escape(message.id)}">查看标注大图</button>`}<details><summary>查看标注说明</summary><ol>${a.findings.filter(f=>a.regions.some(r=>r.findingId===f.id)).map(f=>`<li value="${a.findings.findIndex(x=>x.id===f.id)+1}">${escape(f.label)}${f.classification==='supported'?'':'（待核实）'}：${escape(f.text)}${f.missingConditions?.length?'；待核实：'+escape(f.missingConditions.join('；')):''}</li>`).join('')}</ol></details></figure>`;
}
