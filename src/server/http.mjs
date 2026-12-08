import {createWorkPlanCaseProvider} from './work-plan.mjs';
import {createFileBIProvider} from './bi-provider.mjs';
import {createBIService} from './bi-service.mjs';
import {createVoiceGateway} from './voice-gateway.mjs';
import {createBaiduAvatarProvider} from './avatar-provider.mjs';
import http from 'node:http';
import {randomBytes, randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createStore} from './store.mjs';
import {createTextProvider, createRetrievalProvider, createVisionProvider} from './providers.mjs';
import {imageReference, readCaseImage} from './image-analysis.mjs';
import {createDiagnostics} from './diagnostics.mjs';
import {createConversationService} from './conversation-service.mjs';
import {validateDocument} from './documents.mjs';
import {AppError, LIMITS} from './contracts.mjs';
import {createQwenAnnotationProvider} from './annotation-provider.mjs';
import {createLoginGate} from './login-gate.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const staticFiles = new Map([
  ['/app/auth-client.mjs', ['app/auth-client.mjs', 'text/javascript; charset=utf-8']],
  ['/app/presentation.css', ['app/presentation.css', 'text/css; charset=utf-8']],
  ['/app/presentation.mjs', ['app/presentation.mjs', 'text/javascript; charset=utf-8']],
  ['/app/orb-presenter.mjs', ['app/orb-presenter.mjs', 'text/javascript; charset=utf-8']],
  ['/app/concept-scene.svg', ['app/concept-scene.svg', 'image/svg+xml']],
  ['/app/', ['app/index.html', 'text/html; charset=utf-8']],
  ['/app/app.mjs', ['app/app.mjs', 'text/javascript; charset=utf-8']],
  ['/app/source-reader.mjs', ['app/source-reader.mjs', 'text/javascript; charset=utf-8']],
  ['/app/answer-format.mjs', ['app/answer-format.mjs', 'text/javascript; charset=utf-8']],
  ['/app/demo-cases.mjs', ['src/shared/demo-cases.mjs', 'text/javascript; charset=utf-8']],
  ['/app/app.css', ['app/app.css', 'text/css; charset=utf-8']],
  ['/app/image-result.mjs', ['app/image-result.mjs', 'text/javascript; charset=utf-8']],
  ['/app/image-overlay.mjs', ['app/image-overlay.mjs', 'text/javascript; charset=utf-8']],
  ['/src/shared/image-geometry.mjs', ['src/shared/image-geometry.mjs', 'text/javascript; charset=utf-8']],
  ['/app/answer-speech.mjs', ['app/answer-speech.mjs', 'text/javascript; charset=utf-8']],
  ['/app/avatar-adapter.mjs', ['app/avatar-adapter.mjs', 'text/javascript; charset=utf-8']],
  ['/app/bi-view.mjs', ['app/bi-view.mjs', 'text/javascript; charset=utf-8']],
  ['/app/bi-controller.mjs', ['app/bi-controller.mjs', 'text/javascript; charset=utf-8']],
  ['/src/shared/bi-contract.mjs', ['src/shared/bi-contract.mjs', 'text/javascript; charset=utf-8']],
  ['/app/bi.css', ['app/bi.css', 'text/css; charset=utf-8']],
  ['/app/input-devices.mjs', ['app/input-devices.mjs', 'text/javascript; charset=utf-8']],
  ['/app/voice-controller.mjs', ['app/voice-controller.mjs', 'text/javascript; charset=utf-8']],
  ['/app/pending-avatar.mjs', ['app/pending-avatar.mjs', 'text/javascript; charset=utf-8']],
  ['/app/voice-view.mjs', ['app/voice-view.mjs', 'text/javascript; charset=utf-8']],
  ['/app/voice.css', ['app/voice.css', 'text/css; charset=utf-8']],
  ['/app/voice-kit/adapters/baidu-avatar.js', ['src/voice-kit/adapters/baidu-avatar.js', 'text/javascript; charset=utf-8']],
  ['/app/voice-kit/adapters/websocket-asr.js', ['src/voice-kit/adapters/websocket-asr.js', 'text/javascript; charset=utf-8']],
  ['/app/voice-kit/mic-capability.js', ['src/voice-kit/mic-capability.js', 'text/javascript; charset=utf-8']],
  ['/app/voice-kit/session.js', ['src/voice-kit/session.js', 'text/javascript; charset=utf-8']],
  ['/app/voice-kit/speech-policy.js', ['src/voice-kit/speech-policy.js', 'text/javascript; charset=utf-8']],
  ['/app/voice-kit/speech-stream.js', ['src/voice-kit/speech-stream.js', 'text/javascript; charset=utf-8']],
  ['/app/voice-kit/voice-call.js', ['src/voice-kit/voice-call.js', 'text/javascript; charset=utf-8']],
  ['/design/styles.css', ['design/styles.css', 'text/css; charset=utf-8']],
]);
const loginFiles=new Map([
  ['/login/', ['app/login/index.html','text/html; charset=utf-8']],
  ['/login/styles.css', ['app/login/styles.css','text/css; charset=utf-8']],
  ['/login/login.js', ['app/login/login.js','text/javascript; charset=utf-8']],
  ['/login/media.js', ['app/login/media.js','text/javascript; charset=utf-8']],
  ['/login/assets/reference-loop.mp4', ['app/login/assets/reference-loop.mp4','video/mp4']],
  ['/login/assets/reference-poster.webp', ['app/login/assets/reference-poster.webp','image/webp']],
]);
function json(res, status, value) {
  if (res.destroyed || res.writableEnded) return;
  res.writeHead(status, {'Content-Type': 'application/json; charset=utf-8'}); res.end(JSON.stringify(value));
}
async function body(req) {
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] ?? '')) throw new AppError('JSON_REQUIRED', '请求必须使用JSON格式。', 415);
  const parts = []; let size = 0;
  for await (const part of req) {
    size += part.length;
    if (size > LIMITS.uploadBytes * 6 + 4096) throw new AppError('BODY_TOO_LARGE', '请求过大，请缩小资料内容。', 413);
    parts.push(part);
  }
  try {
    const value = JSON.parse(Buffer.concat(parts).toString('utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
    return value;
  } catch { throw new AppError('INVALID_JSON', '请求内容不是有效JSON。'); }
}
function publicRun(run) {
  return {id: run.id, conversationId: run.conversationId, status: run.status, seq: run.seq, error: run.error ?? null};
}

function thinkingOption(value) {
  if(value===undefined || value==='')return undefined;
  if(!['true','false'].includes(value))throw new AppError('INVALID_CONFIG','思考模式配置只能为true或false。');
  return value==='true';
}

export function createApplication(options = {}) {
  const env = options.env ?? process.env;
  const directory = path.resolve(env.XIAOAN_DATA_DIR ?? path.join(root, 'var'));
  if(env.LOGIN_REQUIRED==='true'&&!env.LOGIN_CREDENTIALS_FILE)throw Error('Login credentials are required');
  const login=createLoginGate({credentialsFile:env.LOGIN_CREDENTIALS_FILE,databaseFile:path.join(directory,'trusted-devices.sqlite'),...options.loginOptions});
  const store = options.store ?? createStore({filename: path.join(directory, 'xiaoan.sqlite')});
  const textProvider = options.textProvider === undefined ? createTextProvider({url: env.TEXT_API_URL ?? env.RAG_GEN_URL ?? env.ATTACH_GEN_URL ?? (env.DASHSCOPE_API_KEY ? 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions' : ''), apiKey: env.TEXT_API_KEY ?? env.DASHSCOPE_API_KEY, enableThinking:thinkingOption(env.TEXT_ENABLE_THINKING), model: env.TEXT_MODEL ?? env.RAG_GEN_MODEL ?? 'qwen-plus'}) : options.textProvider;
  const retrievalProvider = options.retrievalProvider === undefined ? createRetrievalProvider({url: env.RETRIEVAL_URL ?? env.BAILIAN_SEARCH_URL, apiKey: env.RETRIEVAL_API_KEY ?? env.DASHSCOPE_API_KEY, agentId: env.RETRIEVAL_AGENT_ID ?? env.BAILIAN_SEARCH_AGENT_ID}) : options.retrievalProvider;
  const visionProvider = options.visionProvider === undefined ? (env.VISION_MODEL ? createVisionProvider({url:env.VISION_API_URL || env.TEXT_API_URL || 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions',apiKey:env.VISION_API_KEY || env.DASHSCOPE_API_KEY,enableThinking:thinkingOption(env.VISION_ENABLE_THINKING),model:env.VISION_MODEL}) : null) : options.visionProvider;
  const diagnostics = options.diagnostics ?? createDiagnostics({directory: path.join(directory, 'experience-logs'), secrets: [env.TEXT_API_KEY, env.RETRIEVAL_API_KEY, env.VISION_API_KEY, env.ANNOTATION_API_KEY, env.DASHSCOPE_API_KEY]});
  const cleanupLogs = () => { try { diagnostics.cleanup?.(); } catch { /* Never block the main service. */ } };
  cleanupLogs();
  const logCleanup = setInterval(cleanupLogs, 3600000); logCleanup.unref();
  let annotationProvider=options.annotationProvider??null;
  if(options.annotationProvider===undefined&&env.VISUAL_ANNOTATIONS==='true')try{annotationProvider=createQwenAnnotationProvider({url:env.ANNOTATION_API_URL||env.VISION_API_URL||env.TEXT_API_URL||'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions',apiKey:env.ANNOTATION_API_KEY||env.VISION_API_KEY||env.DASHSCOPE_API_KEY,model:env.ANNOTATION_MODEL||env.VISION_MODEL});}catch{ /* Optional configuration cannot stop chat. */ }
  const voice=createVoiceGateway({store,diagnostics,asrURL:env.ASR_SERVICE_URL||'',avatarProvider:options.avatarProvider===undefined?createBaiduAvatarProvider({paramsFile:env.BAIDU_PARAMS_FILE}):options.avatarProvider});
  const documentCase=options.documentCaseProvider===undefined?createWorkPlanCaseProvider(env.DOCUMENT_CASE_FILE):options.documentCaseProvider;
  const bi=createBIService(options.biProvider===undefined?createFileBIProvider({filename:env.BI_DATA_FILE}):options.biProvider);
  const service = createConversationService({store, textProvider, retrievalProvider, visionProvider, annotationProvider, diagnostics, bi});
  const server = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; frame-src "+(voice.frameOrigins.length?voice.frameOrigins.join(' '):"'none'"));
    res.setHeader('Referrer-Policy', 'no-referrer');
    let streaming = false;
    try {
      const address = server.address();
      const allowedHosts = new Set(['127.0.0.1:' + address?.port, 'localhost:' + address?.port]);
      if (!allowedHosts.has(req.headers.host)) throw new AppError('INVALID_HOST', '此开发服务仅允许本机访问。', 403);
      if (req.headers.origin && req.headers.origin !== 'http://' + req.headers.host) throw new AppError('ORIGIN_REJECTED', '请求来源不匹配。', 403);
      const url = new URL(req.url, 'http://' + req.headers.host);
      const pathname = decodeURIComponent(url.pathname);
      if(req.method==='GET'&&pathname==='/login'){res.writeHead(302,{Location:'/login/'});res.end();return;}
      if(['GET','HEAD'].includes(req.method)&&loginFiles.has(pathname)){
        const[file,type]=loginFiles.get(pathname),content=await readFile(path.join(root,file));
        res.writeHead(200,{'Content-Type':type,'Content-Length':content.length});res.end(req.method==='HEAD'?undefined:content);return;
      }
      if(login&&await login.handle(req,res,pathname))return;
      if(login&&!login.requireSession(req,res))return;
      if (req.method === 'GET' && pathname === '/') { res.writeHead(302, {Location: '/app/'}); res.end(); return; }
      if (req.method === 'GET' && pathname === '/favicon.ico') { res.writeHead(204); res.end(); return; }
      if (['GET', 'HEAD'].includes(req.method) && staticFiles.has(pathname)) {
        const [file, type] = staticFiles.get(pathname); const content = await readFile(path.join(root, file));
        res.writeHead(200, {'Content-Type': type, 'Content-Length': content.length}); res.end(req.method === 'HEAD' ? undefined : content); return;
      }
      if (!pathname.startsWith('/api/')) throw new AppError('NOT_FOUND', '未找到该入口。', 404);
      const imageRoute=/^\/api\/cases\/([^/]+)\/image$/.exec(pathname);
      if(imageRoute && req.method==='GET') {
        const reference=imageReference(imageRoute[1]);
        if(url.searchParams.get('version')!==reference.version)throw new AppError('IMAGE_VERSION_UNAVAILABLE','原图片版本已不可用。',404);
        const content=await readCaseImage(reference);
        res.writeHead(200,{'Content-Type':reference.mimeType,'Content-Length':content.length,'Cache-Control':'private, max-age=31536000, immutable'});res.end(content);return;
      }
      const cookie = (req.headers.cookie ?? '').split(';').map(item => item.trim()).find(item => item.startsWith('xiaoan_owner='))?.slice(13);
      const owner = cookie && /^[a-f0-9]{64}$/.test(cookie) ? cookie : randomBytes(32).toString('hex');
      if (owner !== cookie) {const previous=res.getHeader('Set-Cookie')||[];res.setHeader('Set-Cookie', [...(Array.isArray(previous)?previous:[previous]),'xiaoan_owner=' + owner + '; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000'+(login?'; Secure':'')]);}
      if (req.method === 'GET' && pathname === '/api/status') {
        json(res, 200, {authentication:{enabled:Boolean(login)},stage: bi.available?'S1+S2+S3-candidate':voice.capabilities.voice?'S1+S2-candidate':'S1', testMode: options.testMode === true, capabilities: {text: Boolean(textProvider), retrieval: Boolean(retrievalProvider), voice: voice.capabilities.voice, avatar: voice.capabilities.avatar, bi: bi.available, vision: Boolean(visionProvider), documentCase: Boolean(documentCase), webSearch: false}, uploads: {extensions: ['.txt', '.md'], maxBytes: LIMITS.uploadBytes}, diagnostics: {healthy: diagnostics.healthy}, storage: 'sqlite'}); return;
      }
      const documentCaseRoute=/^\/api\/conversations\/([^/]+)\/document-case$/.exec(pathname);
      if(documentCaseRoute&&req.method==='POST'){
        const input=await body(req);const conversation=store.getConversation(owner,documentCaseRoute[1]);
        if(input.id!=='weekly-work-plan')throw new AppError('DOCUMENT_CASE_NOT_FOUND','未找到这个文档案例。',404);
        if(!documentCase)throw new AppError('DOCUMENT_CASE_UNAVAILABLE','周管控计划案例尚未配置，可添加资料继续提问。',503);
        const snapshot=documentCase.read(),existing=conversation.resources.find(r=>r.version===snapshot.version&&r.name===snapshot.name);
        if(!existing&&conversation.resources.length>=20)throw new AppError('RESOURCE_LIMIT','当前会话资料过多，请移除资料后重试。');
        const resource=existing||store.addResource(owner,conversation.id,snapshot);
        json(res,200,{resource,conversation:store.getConversation(owner,conversation.id),case:{id:'weekly-work-plan',asOf:snapshot.asOf}});return;
      }
      if(pathname==='/api/voice/session'&&req.method==='POST'){const input=await body(req);json(res,201,voice.create(owner,input.conversationId));return;}
      const mediaRoute=/^\/api\/voice\/session\/([a-f0-9-]+)(\/avatar)?$/.exec(pathname);
      if(mediaRoute&&req.method==='POST'&&mediaRoute[2]){await body(req);const controller=new AbortController();res.on('close',()=>{if(!res.writableEnded)controller.abort();});json(res,200,await voice.avatar(owner,mediaRoute[1],controller.signal));return;}
      if(mediaRoute&&req.method==='DELETE'&&!mediaRoute[2]){voice.stop(owner,mediaRoute[1]);json(res,200,{ok:true});return;}
      if(pathname==='/api/voice/events'&&req.method==='POST'){const input=await body(req);json(res,200,voice.events(owner,input));return;}
      if (pathname === '/api/conversations') {
        if (req.method === 'GET') { json(res, 200, {conversations: store.listConversations(owner)}); return; }
        if (req.method === 'POST') { await body(req); json(res, 201, {conversation: store.createConversation(owner)}); return; }
      }
      const biRoute=/^\/api\/conversations\/([^/]+)\/bi$/.exec(pathname);
      if(biRoute&&req.method==='GET'){store.getConversation(owner,biRoute[1]);const month=url.searchParams.get('month');json(res,200,{snapshot:bi.snapshot({unitId:url.searchParams.get('unitId')||'all',month:month?Number(month):null,chart:url.searchParams.get('chart')||'trend'})});return;}
      let match = /^\/api\/conversations\/([^/]+)$/.exec(pathname);
      if (match) {
        if (req.method === 'GET') { json(res, 200, {conversation: store.getConversation(owner, match[1])}); return; }
        if (req.method === 'PATCH') { const input = await body(req); store.setDraft(owner, match[1], input.draft); json(res, 200, {ok: true}); return; }
      }
      match = /^\/api\/conversations\/([^/]+)\/resources(?:\/([^/]+))?$/.exec(pathname);
      if (match) {
        if (req.method === 'POST' && !match[2]) {
          const resource = validateDocument(await body(req));
          const conversation = store.getConversation(owner, match[1]);
          if (conversation.resources.filter(item => item.active !== false).length >= 20) throw new AppError('RESOURCE_LIMIT', '当前会话资料数量已达20份，请移除后再添加。', 409);
          json(res, 201, {resource: store.addResource(owner, match[1], resource)}); return;
        }
        if (req.method === 'DELETE' && match[2]) { store.removeResource(owner, match[1], match[2]); json(res, 200, {ok: true}); return; }
      }
      match = /^\/api\/conversations\/([^/]+)\/submissions\/([^/]+)$/.exec(pathname);
      if (match && req.method === 'GET') {
        store.getConversation(owner, match[1]);
        const run = store.findSubmission(owner, match[1], match[2]);
        json(res, 200, run ? {state: 'accepted', runId: run.id} : {state: 'not_found'}); return;
      }
      match = /^\/api\/runs\/([^/]+)\/evidence\/verify$/.exec(pathname);
      if (match && req.method === 'POST') { await body(req); json(res, 200, {sources: await service.verifyStoredEvidence(owner, match[1])}); return; }
      match = /^\/api\/runs\/([^/]+)(\/cancel)?$/.exec(pathname);
      if (match) {
        if (req.method === 'GET' && !match[2]) {
          const run = store.getRun(owner, match[1]);
          const conversation = store.getConversation(owner, run.conversationId);
          json(res, 200, {run: publicRun(run), messages: conversation.messages.filter(message => message.runId === run.id)}); return;
        }
        if (req.method === 'POST' && match[2]) { json(res, 200, {run: publicRun(service.cancel(owner, match[1]))}); return; }
      }
      match = /^\/api\/conversations\/([^/]+)\/turns$/.exec(pathname);
      if (match && req.method === 'POST') {
        const input = await body(req);
        const disconnected = new AbortController();
        res.on('close', () => { if (!res.writableEnded) disconnected.abort(); });
        let seq = 0;
        const emit = async (type, payload, runId) => {
          if (res.destroyed || res.writableEnded) return;
          if (!streaming) { res.writeHead(200, {'Content-Type': 'text/event-stream; charset=utf-8', 'X-Accel-Buffering': 'no', Connection: 'keep-alive'}); streaming = true; }
          res.write('data: ' + JSON.stringify({type, runId, seq: ++seq, payload}) + '\n\n');
        };
        // A comment keeps intermediaries alive; it never invents progress.
        const heartbeat = setInterval(() => { if (streaming && !res.destroyed && !res.writableEnded) res.write(': keepalive\n\n'); }, 15000);
        heartbeat.unref();
        try { await service.answer(owner, match[1], input, emit, disconnected.signal); }
        finally { clearInterval(heartbeat); }
        res.end(); return;
      }
      throw new AppError('NOT_FOUND', '未找到该接口或不支持此操作。', 404);
    } catch (error) {
      const correlationId = randomUUID();
      const code = error.code ?? 'INTERNAL_ERROR';
      const userMessage = error.userMessage ?? '服务暂不可用，原资料已保留，请重试。';
      try { diagnostics.record('http.error', {code, correlationId}); } catch { /* Side channel. */ }
      if (!streaming) json(res, error.status ?? 500, {error: {code, userMessage, correlationId, retryable: (error.status ?? 500) >= 500}});
      else if (!res.destroyed && !res.writableEnded) res.end();
    }
  });
  server.on('upgrade',(req,socket,head)=>{
    if(login){const session=login.authenticate(req);if(!session){socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');return;}login.watch(session,socket);}
    voice.upgrade(req,socket,head);
  });
  server.requestTimeout = 30000;
  return {server, store, service, async close() { clearInterval(logCleanup); login?.close(); voice.close(); service.close(); await new Promise(resolve => server.close(resolve)); store.close(); }};
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const app = createApplication();
  const port = Number(process.env.PORT ?? 4382);
  app.server.listen(port, '127.0.0.1', () => console.log('Xiaoan S1: http://127.0.0.1:' + app.server.address().port + '/app/'));
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => { app.close().then(() => process.exit(0)); });
}
