import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {AppError} from './contracts.mjs';
const SCHEMA='xiaoan-work-plan/v1';
const validDate=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+'T12:00:00Z'))&&new Date(s+'T12:00:00Z').toISOString().slice(0,10)===s;
export function parseWorkPlan(text){
 if(typeof text!=='string'||!text.startsWith('{"schema":"'+SCHEMA+'"'))return null;
 let value;try{value=JSON.parse(text);}catch{throw new AppError('PLAN_INVALID','周管控计划数据损坏，请重新载入案例。');}
 if(!validDate(value.asOf)||typeof value.name!=='string'||!Array.isArray(value.records)||value.records.length>3000||value.records.some(r=>!r||!validDate(r.startDate)||!validDate(r.endDate)||r.endDate<r.startDate||['id','sheet','unit','site','content','time','risk'].some(k=>typeof r[k]!=='string'||r[k].length>12000)||!Number.isInteger(r.row)||r.row<1))throw new AppError('PLAN_INVALID','周管控计划结构或日期无效，请重新准备案例。');
 return value;
}
export function createWorkPlanCaseProvider(filename){
 if(!filename)return null;
 return {read(){let raw;try{raw=readFileSync(filename,'utf8');}catch{throw new AppError('DOCUMENT_CASE_UNAVAILABLE','周管控计划案例暂不可用，可添加其他资料继续提问。',503);}
 const plan=parseWorkPlan(raw);if(!plan)throw new AppError('PLAN_INVALID','预置资料不是有效的周管控计划。');
 return {name:plan.name,text:raw,version:createHash('sha256').update(raw).digest('hex'),state:'ready',asOf:plan.asOf};}};
}
const shift=(date,n)=>new Date(new Date(date+'T12:00:00Z').getTime()+n*86400000).toISOString().slice(0,10);
export function planDateScope(question,history=[],referenceDate){
 const resolve=(q,base=referenceDate)=>{
  const explicit=/(20\d{2})[年\-/](\d{1,2})[月\-/](\d{1,2})日?/.exec(q),short=/(\d{1,2})月(\d{1,2})日?/.exec(q);
  let day;if(explicit)day=`${explicit[1]}-${explicit[2].padStart(2,'0')}-${explicit[3].padStart(2,'0')}`;else if(short)day=base.slice(0,4)+'-'+short[1].padStart(2,'0')+'-'+short[2].padStart(2,'0');else if(/今天|今日|当天/.test(q))day=base;else if(/明天|明日/.test(q))day=shift(base,1);else if(/后天/.test(q))day=shift(base,2);else if(/昨天|昨日/.test(q))day=shift(base,-1);
  if(day){if(!validDate(day))throw new AppError('PLAN_DATE_INVALID','查询日期无效，请换一个日期。');return{start:day,end:day,label:day};}
  if(/本周|这周|整周|全周/.test(q)){const weekday=new Date(base+'T12:00:00Z').getUTCDay();const start=shift(base,-((weekday+6)%7));return{start,end:shift(start,6),label:start+'至'+shift(start,6)};}
  return null;
 };
 return resolve(question)||[...history].reverse().filter(m=>m.role==='user').map(m=>resolve(m.content||'',m.businessDate||referenceDate)).find(Boolean)||{start:referenceDate,end:referenceDate,label:referenceDate};
}
const safe=v=>String(v||'未填写').replace(/\|/g,'／').replace(/[\r\n]+/g,' ').replace(/1[3-9]\d{9}/g,'[联系方式已省略]');
export function workPlanSources(resource,question,history,referenceDate){
 const plan=parseWorkPlan(resource.text);if(!plan)return null;
 const scope=planDateScope(question,history,referenceDate),rows=plan.records.filter(r=>r.startDate<=scope.end&&r.endDate>=scope.start),counts=new Map();for(const r of rows)counts.set(r.risk,(counts.get(r.risk)||0)+1);
 const overview=`# ${scope.label}作业现场清单\n本次提问基准日：${referenceDate}（北京时间）。查询日期：${scope.label}。\n演示资料基准日：${plan.asOf}；原文件${plan.originalAsOf}整体平移${plan.dateShiftDays}天。\n已按完整底层记录筛选，包含隐藏行及起止日期覆盖当日的跨日任务，不按关键词抽样计数。\n符合日期的作业记录共${rows.length}条；工作地点文字去重共${new Set(rows.map(r=>r.site)).size}处，同名地点不保证是同一物理现场。原表风险标签统计：${[...counts].map(([k,v])=>safe(k)+v+'条').join('、')||'无'}。\n${rows.length?'':'该查询日期没有收录作业，不代表现场没有作业。资料时间范围：'+plan.records.reduce((v,r)=>r.startDate<v?r.startDate:v,'9999-12-31')+'至'+plan.records.reduce((v,r)=>r.endDate>v?r.endDate:v,'0000-01-01')+'。\n'}\n|原表位置|工作地点|原表风险等级|\n|---|---|---|\n`+rows.map(r=>`|${safe(r.sheet)}第${r.row}行|${safe(r.site)}|${safe(r.risk)}|`).join('\n');
 const source=(id,text,section)=>({id:resource.id+':plan:'+id,sourceId:resource.id,sourceVersion:resource.version,versionKnown:true,title:resource.name,text,context:text,parentText:'',locator:{section,pages:[],kind:'work-plan',projection:id==='overview'?'summary':'row'},origin:'upload'});
 const words=(question+' '+(history.filter(m=>m.role==='user').at(-1)?.content||'')).match(/[\u3400-\u9fff]{2,}|\d+kV/gi)||[];const terms=[...new Set(words.flatMap(w=>[w,...Array.from({length:Math.max(0,w.length-1)},(_,i)=>w.slice(i,i+2))]))];
 const score=r=>terms.reduce((s,t)=>s+(JSON.stringify(r).includes(t)?20:0),0)+(r.risk.includes('二级')?40000:r.risk.includes('三级')?30000:0);
 // Keep original risk labels. Priority selects evidence only, never asserts a violation or converts grading schemes.
 const details=[...rows].sort((a,b)=>score(b)-score(a)).slice(0,5).map(r=>source(r.id,`# ${safe(r.site)}\n原表位置：${safe(r.sheet)}第${r.row}行（地点${r.cells?.site||''}、内容${r.cells?.content||''}、时间${r.cells?.time||''}、风险${r.cells?.risk||''}）。\n工作内容：${safe(r.content)}\n工作时间：${safe(r.time)}。\n原表风险等级：${safe(r.risk)}。\n智能管控措施：${safe(r.controls)}。`,safe(r.sheet)+'第'+r.row+'行'));
 if(overview.length>18000)throw new AppError('PLAN_CONTEXT_LIMIT','当天记录过多，请指定某一天后再问；未用抽样结果代替完整清单。');
 return [source('overview',overview,scope.label+' · 全部日期匹配记录'),...details];
}
// Evidence anchors for a parsed table are data projections, not model-authored quotations.
export function workPlanEvidence(candidates,answer){
 const cited=new Set([...answer.matchAll(/\[(\d+)\]/g)].map(m=>m[1])),claims=[];
 for(const [index,s]of candidates.entries()){
  const id=String(s.citationId??index+1),location=s.locator||s.location;if(location?.kind!=='work-plan'||!cited.has(id))continue;
  const text=s.text||'';
  if(location.projection==='summary'){
   const line=text.split('\n').find(l=>l.startsWith('符合日期的作业记录共'))||'',numbers=/作业记录共(\d+)条；工作地点文字去重共(\d+)处/.exec(line);
   if(numbers&&new RegExp('(?:^|\\D)'+numbers[1]+'(?:\\D|$)').test(answer)&&new RegExp('(?:^|\\D)'+numbers[2]+'(?:\\D|$)').test(answer))claims.push({source:id,quote:line});
   for(const row of text.split('\n').filter(l=>l.startsWith('|'))){const site=row.split('|')[2]?.trim();if(site?.length>=3&&answer.includes(site))claims.push({source:id,quote:row});}
  }else{
   const site=/^# (.+)/.exec(text)?.[1];if(!site||!answer.includes(site))continue;
   for(const line of text.split('\n').filter(l=>/^(工作内容|工作时间|原表风险等级|智能管控措施)：/.test(l)))if(line.length>=8)claims.push({source:id,quote:line});
  }
 }
 return claims;
}
