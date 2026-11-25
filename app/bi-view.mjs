import {BI_CHARTS} from '../src/shared/bi-contract.mjs';
const e=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const n=value=>new Intl.NumberFormat('zh-CN',{maximumFractionDigits:2}).format(value);
export function renderBIChart(s,{compact=false,chart=s.scope.chart}={}){
 const rows=s.charts[chart]||[],unit=chart==='severity'?'条':'分',shown=chart==='ranking'?rows.slice(0,compact?5:10):rows,max=Math.max(1,...shown.map(r=>r.value));
 return `<figure class="bi-chart" data-bi-chart="${e(chart)}"><figcaption>${e(BI_CHARTS[chart])}<span>单位：${unit}${chart==='ranking'?' · 前'+shown.length+'位':''}</span></figcaption><div class="bi-bars">${shown.map(r=>`<div class="bi-bar-row"><span class="bi-bar-label" title="${e(r.label)}">${e(r.label)}</span><span class="bi-bar-track"><i style="width:${r.value/max*100}%"></i></span><strong>${n(r.value)}</strong></div>`).join('')||'<p>所选范围未收录记录。</p>'}</div></figure>`;
}
export function renderBIPanel(state={}){
 const s=state.snapshot;
 if(!s)return `<section class="dashboard-panel bi-panel" aria-label="BI看板"><header class="bi-title"><h2>安全监察看板</h2><div class="bi-title-actions"><button type="button" data-action="refresh-bi" ${state.loading?'disabled':''}>刷新数据</button><button type="button" data-action="close-bi">退出看板</button></div></header><p role="status">${e(state.error||'正在读取看板数据…')}</p><button type="button" data-action="refresh-bi" ${state.loading?'disabled':''}>重新读取</button></section>`;
 const f=s.facts;
 return `<section class="dashboard-panel bi-panel" data-bi-snapshot="${e(s.snapshotId)}" data-bi-scope="${e(JSON.stringify(s.scope))}" aria-label="BI看板"><header class="bi-title"><div><span class="section-kicker">BI · 电力安全监察</span><h2>违章积分与风险分析</h2></div><div class="bi-title-actions"><button type="button" data-action="refresh-bi" ${state.loading?'disabled':''}>刷新数据</button><button type="button" data-action="close-bi">退出看板</button></div></header><p class="bi-source">${e(s.datasetLabel)}<br><span>版本 ${e(s.datasetVersion.slice(0,12))} · 快照 ${e(s.snapshotId.slice(0,12))}</span></p>
 <div class="bi-filters"><label>单位<select data-bi-filter="unitId" ${state.loading?'disabled':''}><option value="all" ${s.scope.unitId==='all'?'selected':''}>全部责任单位</option>${s.catalog.units.map(u=>`<option value="${e(u.id)}" ${s.scope.unitId===u.id?'selected':''}>${e(u.name)}</option>`).join('')}</select></label><label>月份<select data-bi-filter="month" ${state.loading?'disabled':''}><option value="" ${s.scope.month===null?'selected':''}>全部已收录月份</option>${s.catalog.months.map(m=>`<option value="${m}" ${s.scope.month===m?'selected':''}>${m}月</option>`).join('')}</select></label><button type="button" data-action="reset-bi" ${state.loading?'disabled':''}>重置筛选</button></div>
 <p class="bi-receipt ${state.error?'bi-error':''}" role="status">${e(state.error||state.receipt||s.scopeLabel)}</p>
 <div class="bi-metrics">${[['违章积分',f.points,'分'],['台账违章',f.ledgerViolations,'条'],['严重违章',f.severe,'条'],['通报现场',f.reportSites,'个']].map(([label,value,unit])=>`<div><span>${label}</span><strong>${n(value)}<small>${unit}</small></strong></div>`).join('')}</div>
 <div class="bi-chart-tabs" role="group" aria-label="选择看板图表">${Object.entries(BI_CHARTS).map(([key,label])=>`<button type="button" data-action="bi-chart" data-chart="${key}" aria-pressed="${s.scope.chart===key}" ${state.loading?'disabled':''}>${label}</button>`).join('')}</div>${renderBIChart(s)}
 <p class="bi-basis">${e(s.coverage.note)}${s.coverage.missingMonths.length?' 缺少'+s.coverage.missingMonths.map(m=>m+'月').join('、')+'数据，不补零。':''}</p>
 <div class="bi-questions"><button type="button" data-action="bi-question" data-question="分析当前看板的数据，指出主要风险和改进建议" ${state.loading?'disabled':''}>分析当前看板</button><button type="button" data-action="bi-question" data-question="当前范围哪个单位违章积分最高？" ${state.loading?'disabled':''}>哪个单位积分最高？</button><button type="button" data-action="bi-question" data-question="当前范围各类违章数量如何分布？" ${state.loading?'disabled':''}>各类违章如何分布？</button></div></section>`;
}
// Evidence is a projection of this run's immutable question + snapshot, never the live tab.
// Ambiguous questions keep the audit details without guessing a chart or another metric.
export function selectBIEvidenceCharts(question,snapshot){
 const selected=new Set();
 for(const clause of String(question||'').split(/[，,。；;！？?\n]/)){
  if(/不要|不用|无需|不需要|别(?:给|展|显|看|附)|不看/.test(clause))continue;
  const points=/积分/.test(clause),counts=/数量|条数|次数|违章(?:最多|最少|总数)/.test(clause);
  if((/单位/.test(clause)&&points&&/排名|排行|排序|最高|最低|最多|最少|领先/.test(clause))||/单位排名/.test(clause)&&!counts)selected.add('ranking');
  if((/月度趋势/.test(clause)&&(!counts||points))||points&&(/(?:哪|每|各)(?:一|个)?月(?:份)?/.test(clause)||/趋势|逐月|环比/.test(clause)||/月.*(?:相比|比|增长|下降|变化|增加|减少)/.test(clause)))selected.add('trend');
  if(/各类违章|各等级|各级别|违章等级|违章级别|违章分级|[ⅠⅡⅢ一二三]类严重/.test(clause)&&!/安全帽|工作票|操作票|监护|关键词|行为类型/.test(clause))selected.add('severity');
  if(/(?:当前|这个|这张|该)(?:图表|图)/.test(clause)&&Object.hasOwn(BI_CHARTS,snapshot?.scope?.chart))selected.add(snapshot.scope.chart);
 }
 return [...selected].filter(chart=>Array.isArray(snapshot?.charts?.[chart]));
}
export function renderBIMessage(message,{question=''}={}){
 const s=message.provenance?.bi;if(!s||message.provenance.kind==='bi-control')return '';
 const charts=selectBIEvidenceCharts(question,s);
 return `<section class="bi-answer-evidence" data-bi-answer-snapshot="${e(s.snapshotId)}" aria-label="本轮看板数据依据"><p>本轮看板范围：${e(s.scopeLabel)}<span>快照 ${e(s.snapshotId.slice(0,12))} · 图表取自本轮数据版本</span></p>${charts.map(chart=>renderBIChart(s,{compact:true,chart})).join('')}<details><summary>核对统计口径与数值</summary><p>${e(s.coverage.note)}</p><p>台账违章 ${n(s.facts.ledgerViolations)}条；积分 ${n(s.facts.points)}分；通报 ${n(s.facts.reportSites)}个现场、${n(s.facts.reportItems)}条行为。</p></details></section>`;
}
