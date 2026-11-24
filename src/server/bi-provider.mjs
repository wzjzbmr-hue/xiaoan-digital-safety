import {readFileSync,statSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {AppError} from './contracts.mjs';
const sha=v=>createHash('sha256').update(v).digest('hex');
const fail=()=>{throw new AppError('BI_DATA_INVALID','看板数据未通过校验，请联系维护人员；未切换当前范围。',503);};
// Existing ledger/report file adapter. Domain/UI do not depend on its legacy field names.
export function createFileBIProvider({filename,data}={}){
 if(!filename&&!data)return null;
 return {read(){
  let raw=data;
  try{if(filename){if(statSync(filename).size>8*1024*1024)fail();raw=JSON.parse(readFileSync(filename,'utf8'));}}catch{throw new AppError('BI_DATA_UNAVAILABLE','看板数据暂不可读取，当前会话和语音仍可使用。',503);}
  if(!raw||!Array.isArray(raw.UNITS)||!raw.UNITS.length||raw.UNITS.length>1000||!Array.isArray(raw.V)||raw.V.length>20000)fail();
  const names=new Set();
  const units=raw.UNITS.map(u=>{
   if(typeof u.n!=='string'||!u.n||u.n.length>120||names.has(u.n)||!u.m||typeof u.m!=='object')fail();names.add(u.n);
   const monthly=Object.entries(u.m).map(([month,v])=>{
    if(!/^(?:[1-9]|1[0-2])$/.test(month)||!Array.isArray(v)||v.length!==5||v.some((n,i)=>typeof n!=='number'||!Number.isFinite(n)||n<0||n>1e9||(i<4&&!Number.isInteger(n))))fail();
    return {month:Number(month),counts:v.slice(0,4),points:v[4]};
   });
   const short=u.n.replace(/(?:供电公司|供电分公司)$/,'');
   return {id:'unit-'+sha(u.n).slice(0,16),name:u.n,group:String(u.g||''),aliases:short!==u.n?[short]:[],contractor:u.g==='施工单位',monthly};
  });
  const aliases={'杭锦旗供电公司':'杭锦供电公司','配带电作业处':'配电带电作业处'};
  const records=raw.V.map(v=>{
   if(!Number.isInteger(v.m)||v.m<1||v.m>12||!Array.isArray(v.i)||v.i.some(i=>!Array.isArray(i)||typeof i[0]!=='string'||!['Ⅰ','Ⅱ','Ⅲ','Y'].includes(i[1])))fail();
   return {month:v.m,owner:aliases[v.o]||String(v.o||''),contractor:String(v.b||''),items:v.i.map(([text,level])=>({text:text.slice(0,1500),level}))};
  });
  const months=[...new Set([...units.flatMap(u=>u.monthly.map(m=>m.month)),...records.map(v=>v.month)])].sort((a,b)=>a-b);
  return {version:sha(JSON.stringify(raw)),label:String(raw.ver||raw.bv||'看板数据').slice(0,200),units,records,months};
 }};
}
