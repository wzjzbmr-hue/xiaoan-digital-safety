import {readFile} from 'node:fs/promises';
import {AppError} from './contracts.mjs';
// Provider configuration stays private; the browser only gets the vendor's scoped session URL.
export function createBaiduAvatarProvider({paramsFile}={}){
  if(!paramsFile)return null;
  return {frameOrigins:['https://open.xiling.baidu.com'],async session({signal}={}){
    signal?.throwIfAborted();
    const params=JSON.parse(await readFile(paramsFile,'utf8'));
    signal?.throwIfAborted();
    if(typeof params.token!=='string'||!params.token||!params.figureId)throw new AppError('AVATAR_CONFIG','人物配置无效，语音问答仍可使用。',503);
    const url=new URL('https://open.xiling.baidu.com/cloud/realtime');
    for(const [key,value]of Object.entries(params))if(['string','number','boolean'].includes(typeof value))url.searchParams.set(key,String(value));
    for(const [key,value]of Object.entries({initMode:'noAudio',showDebugger:'false',closeLog:'true','cp-inactiveDisconnectSec':'120','cp-preAlertSec':'20'}))url.searchParams.set(key,value);
    return {url:url.href};
  }};
}
