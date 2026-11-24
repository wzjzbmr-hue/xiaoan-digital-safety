import http from 'node:http';
import https from 'node:https';
import {randomUUID} from 'node:crypto';
import {AppError} from './contracts.mjs';
export function createVoiceGateway({store,avatarProvider=null,asrURL='',diagnostics,now=Date.now,maxConnections=2}={}){
  const sessions=new Map();let upstreamURL=null;
  try{const u=new URL(asrURL);if(!['ws:','wss:'].includes(u.protocol)||u.username||u.password||u.search)throw Error();upstreamURL=u;}catch{/* Unavailable config cannot block ordinary chat. */}
  const record=(type,data)=>{try{diagnostics?.record(type,data);}catch{}};
  const stopItem=item=>{item.active=false;for(const socket of item.sockets)socket.destroy();item.sockets.clear();};
  const gc=()=>{for(const [id,item]of sessions)if(now()-item.createdAt>660000){stopItem(item);sessions.delete(id);}};
  const get=(owner,id)=>{gc();const item=sessions.get(id);if(!item||item.owner!==owner)throw new AppError('VOICE_NOT_FOUND','语音会话已结束，请重新进入。',404);return item;};
  return {
    frameOrigins:(avatarProvider?.frameOrigins||[]).filter(value=>{try{const url=new URL(value);return url.protocol==='https:'&&url.origin===value;}catch{return false;}}),
    capabilities:{voice:!!upstreamURL,avatar:!!avatarProvider},
    create(owner,conversationId){
      gc();store.getConversation(owner,conversationId);
      if(!upstreamURL)throw new AppError('VOICE_UNAVAILABLE','实时语音识别尚未配置，可继续文字提问。',503);
      for(const [id,item]of sessions)if(item.owner===owner){stopItem(item);sessions.delete(id);}
      if(sessions.size>=32){const retired=[...sessions].find(([,item])=>!item.active);if(retired)sessions.delete(retired[0]);}
      if(sessions.size>=32)throw new AppError('VOICE_BUSY','语音连接已满，请稍后重试。',429);
      const sessionId=randomUUID(),item={owner,conversationId,createdAt:now(),active:true,sockets:new Set()};sessions.set(sessionId,item);
      record('voice.started',{owner,conversationId,mediaSessionId:sessionId});
      return {sessionId,asrPath:'/api/voice/asr?sessionId='+sessionId,avatarAvailable:!!avatarProvider};
    },
    async avatar(owner,id,signal){const item=get(owner,id);if(!item.active)throw new AppError('VOICE_ENDED','语音会话已结束。',409);if(!avatarProvider)throw new AppError('AVATAR_UNAVAILABLE','人物暂不可用，实时识别和问答仍可使用。',503);const value=await avatarProvider.session({signal});signal?.throwIfAborted();if(!item.active)throw new AppError('VOICE_ENDED','语音会话已结束。',409);return value;},
    stop(owner,id){const item=get(owner,id);stopItem(item);record('voice.ended',{owner,conversationId:item.conversationId,mediaSessionId:id});},
    events(owner,input){
      const item=get(owner,input.sessionId);
      if(!Array.isArray(input.events)||input.events.length>20)throw new AppError('INVALID_VOICE_LOG','语音日志格式无效。',400);
      for(const event of input.events){
        if(!event||!['asr','state','decision','output','error'].includes(event.kind))throw new AppError('INVALID_VOICE_LOG','语音日志类型无效。',400);
        const value={};for(const key of ['type','text','phase','runId','messageId','decision'])if(typeof event[key]==='string')value[key==='type'?'eventType':key]=event[key].slice(0,key==='text'?8000:160);
        record('voice.'+event.kind,{owner,conversationId:item.conversationId,mediaSessionId:input.sessionId,...value});
      }
      return {accepted:input.events.length};
    },
    upgrade(req,socket,head){
      let item;
      const reject=()=>{socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');};
      try{
        const host=req.headers.host||'';
        if(!/^(?:127\.0\.0\.1|localhost)(?::\d+)?$/.test(host)||req.headers.origin!=='http://'+host||!upstreamURL)return reject();
        const url=new URL(req.url,'http://localhost');if(url.pathname!=='/api/voice/asr'||[...url.searchParams.keys()].some(k=>k!=='sessionId'))return reject();
        const owner=(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith('xiaoan_owner='))?.slice(13);
        item=get(owner,url.searchParams.get('sessionId'));if(!item.active||item.sockets.size||[...sessions.values()].reduce((n,s)=>n+s.sockets.size,0)>=maxConnections)return reject();
      }catch{return reject();}
      item.sockets.add(socket);let peer=null;
      const url=new URL(upstreamURL);url.protocol=url.protocol==='wss:'?'https:':'http:';
      const transport=url.protocol==='https:'?https:http;
      const upstream=transport.request(url,{headers:{host:url.host,connection:'Upgrade',upgrade:'websocket','sec-websocket-version':'13','sec-websocket-key':req.headers['sec-websocket-key']},timeout:12000});
      socket.once('close',()=>{item.sockets.delete(socket);upstream.destroy();peer?.destroy();});socket.on('error',()=>{upstream.destroy();peer?.destroy();});
      upstream.on('upgrade',(response,connection,rest)=>{
        peer=connection;if(socket.destroyed||!item.active){peer.destroy();return;}
        socket.write('HTTP/1.1 101 Switching Protocols\r\n'+Object.entries(response.headers).map(([k,v])=>k+': '+v).join('\r\n')+'\r\n\r\n');
        if(head.length)peer.write(head);if(rest.length)socket.write(rest);socket.pipe(peer);peer.pipe(socket);
        peer.on('error',()=>socket.destroy());peer.once('close',()=>socket.destroy());
      });
      upstream.on('response',response=>{response.resume();socket.destroy();});upstream.on('error',()=>socket.destroy());upstream.on('timeout',()=>upstream.destroy());upstream.end();
    },
    close(){for(const item of sessions.values())stopItem(item);sessions.clear();}
  };
}
