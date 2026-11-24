from pathlib import Path
import json,time,sys,subprocess,wave,argparse
import soundcard
from mic_signal_lab.runtime import session,clean_url
from mic_signal_lab.controlled import play_file
ROOT=Path(__file__).resolve().parents[1];ADAPTER=json.loads((ROOT/'tests/scenarios/voice-adapter.json').read_text(encoding='utf-8'));FIX=None
INSTRUMENT=r'''()=>{const f=window.__fault={micError:'',badASR:false,avatarMode:'',tracks:[],sockets:[],turnFailure:false,dropLogs:false,turnRequests:0};const gum=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);navigator.mediaDevices.getUserMedia=async c=>{if(f.micError)throw new DOMException('controlled test',f.micError);const stream=await gum(c);f.tracks.push(...stream.getTracks());if(f.holdMic)await new Promise(r=>f.releaseMic=r);return stream;};const W=window.WebSocket;window.WebSocket=class extends W{constructor(url,...args){const u=new URL(url,location.href);if(f.badASR&&u.pathname==='/api/voice/asr')u.searchParams.set('sessionId','test-invalid-permit');super(u.href,...args);f.sockets.push(this);}};const fetch0=window.fetch.bind(window);window.fetch=async(input,options={})=>{const u=String(input?.url||input);if(u.endsWith('/turns'))f.turnRequests++;if(u.endsWith('/avatar')){if(f.avatarMode==='fail')return new Response(JSON.stringify({error:{userMessage:'人物服务测试性故障，识别和问答可继续。'}}),{status:503,headers:{'Content-Type':'application/json'}});if(f.avatarMode==='hang')return new Promise((resolve,reject)=>{options.signal?.addEventListener('abort',()=>reject(options.signal.reason),{once:true});});const r=await fetch0(input,options);if(f.avatarMode==='hold')await new Promise(resolve=>f.releaseAvatar=()=>resolve());return r;}if(f.dropLogs&&u==='/api/voice/events')throw new TypeError('Controlled log network failure');if(f.turnFailure&&u.endsWith('/turns')){f.turnFailure=false;return new Response(JSON.stringify({error:{code:'TEXT_UNAVAILABLE',userMessage:'测试：生成服务不可用，本轮未受理。'}}),{status:503,headers:{'Content-Type':'application/json'}});}return fetch0(input,options);};}'''
READ="""()=>{const raw=document.querySelector('[data-voice-state]');const s=raw?JSON.parse(raw.textContent):{active:false,ready:false,busy:false,phase:'outside',counts:{}};return {...s,uiError:document.querySelector('[data-voice-error]')?.textContent||'',conversationId:document.querySelector('[data-voice-conversation]')?.dataset.voiceConversation||'',frames:document.querySelectorAll('[data-voice-video] iframe').length,liveTracks:window.__fault?.tracks.filter(t=>t.readyState==='live').length||0,liveASR:window.__fault?.sockets.filter(s=>s.url.includes('/api/voice/asr')&&s.readyState===1).length||0,attemptedTurns:window.__fault?.turnRequests||0,canonicalUsers:document.querySelectorAll('.voice-mini-chat .message-user').length,canonicalAnswer:document.querySelector('.voice-mini-chat [data-messages]')?.textContent||'',reconnectVisible:!!document.querySelector('[data-action=voice-reconnect]:not([hidden])')};}"""
class Check:
 def __init__(self,page,out,data):self.page=page;self.out=out;self.d=data;self.last='';self.start=time.monotonic();self.feedback_seen=set()
 def sample(self):
  s=self.page.evaluate(READ);s['t']=round(time.monotonic()-self.start,3);sig=json.dumps({k:v for k,v in s.items()if k not in ['level','t']},ensure_ascii=False)
  if sig!=self.last:
   self.last=sig;s['screenshot']=f'state-{len(self.d["ui"]):04d}.jpg'
   if len(self.d['ui'])<100:self.page.screenshot(path=str(self.out/s['screenshot']))
   self.d['ui'].append(s)
  if self.d.get('feedbackActive'):
   for file in sorted((self.out/'output-chunks').glob('*.wav')):
    if file.name not in self.feedback_seen:self.feedback_seen.add(file.name);play_file(self.page,file,gain=.55,lane='echo')
  return s
 def wait(self,fn,timeout=35):
  end=time.monotonic()+timeout
  while True:
   s=self.sample()
   if fn(s):return s
   if time.monotonic()>end:raise AssertionError('Wait timed out; '+json.dumps({k:s.get(k)for k in ['phase','active','ready','busy','media','uiError','liveTracks','liveASR']},ensure_ascii=False))
   self.page.wait_for_timeout(180)
 def assert_(self,name,condition):
  self.d['assertions'].append({'name':name,'pass':bool(condition),'t':round(time.monotonic()-self.start,3)});assert condition,name
 def click(self,selector):self.d['events'].append({'op':'click','selector':selector,'t':round(time.monotonic()-self.start,3)});self.page.locator(selector).click();self.sample()
 def set(self,**values):self.page.evaluate('(v)=>Object.assign(window.__fault,v)',values)
 def begin(self):self.click('.home-voice-entry')
 def ready(self,media=False):return self.wait(lambda s:s.get('ready') and s.get('active') and(not media or s.get('media',{}).get('state')=='connected'),65)
 def end(self):self.click('[data-action=end-voice]');self.wait(lambda s:not s['active']and not s['frames']and not s['liveTracks']and not s['liveASR'])
 def speak(self):self.d['events'].append({'op':'synthetic_audio','file':'fixtures/corners/question-b.wav'});v=play_file(self.page,FIX/'corners/question-b.wav');self.wait(lambda s:bool(s.get('submitted')),25);return v
 def retry_input(self):self.click('[data-action=voice-reconnect]');return self.ready()

def denied(t):
 t.set(micError='NotAllowedError');t.begin();s=t.wait(lambda s:s['phase']=='ended');t.assert_('拒权有准确说明且释放资源','权限被拒绝'in s['uiError']and s['liveTracks']==s['liveASR']==s['frames']==0);cid=s['conversationId'];t.set(micError='');s=t.retry_input();t.assert_('明确重试恢复同一会话',s['conversationId']==cid);t.end()
def occupied(t):
 t.set(micError='NotReadableError');t.begin();s=t.wait(lambda s:s['phase']=='ended');t.assert_('占用错误准确说明且可恢复','无法读取'in s['uiError']and s['liveTracks']==0);t.set(micError='');t.retry_input();t.end()
def asr_start_failure(t):
 t.set(badASR=True);t.begin();s=t.wait(lambda s:s['phase']=='ended');t.assert_('ASR被拒后不假装聆听且媒体释放',not s['ready']and not s['frames']and not s['liveTracks']);t.set(badASR=False);t.retry_input();t.end()
def avatar_failure(t):
 t.set(avatarMode='fail');t.begin();t.ready();t.wait(lambda s:s.get('media',{}).get('state')=='error');t.speak();s=t.wait(lambda s:s.get('history')and s['history'][-1]['status']=='done'and not s['busy'],65);t.assert_('人物失败不阻断真实识别/回答',bool(s['history'][-1]['answer'])and s['active']and s['liveASR']==1 and s['canonicalUsers']==1);requests=len(t.d['requests']);t.set(avatarMode='');t.click('[data-action=voice-reconnect-media]');t.ready(True);t.click('[data-action=voice-replay]');t.wait(lambda s:not s.get('replaying')and any(n.get('action')=='FINISHED'for n in t.d['native']),70);t.assert_('重连后主动重播原答案不重新问答',len(t.d['requests'])==requests);t.end()
def device_ended(t):
 t.begin();t.ready();t.page.evaluate("()=>{for(const track of window.__fault.tracks.filter(t=>t.readyState==='live')){track.stop();track.dispatchEvent(new Event('ended'));}}")
 s=t.wait(lambda s:s['phase']=='ended');t.assert_('设备结束不继续假聆听且有恢复入口',s['liveASR']==s['liveTracks']==s['frames']==0 and '断开'in s['uiError']and s['reconnectVisible']);t.retry_input();t.end()
def asr_disconnect(t):
 t.begin();t.ready();t.speak();t.wait(lambda s:s['busy']and len(t.d['requests'])>=1);t.page.evaluate("()=>window.__fault.sockets.filter(s=>s.url.includes('/api/voice/asr')).forEach(s=>s.close(4000,'controlled network disconnect'))");s=t.wait(lambda s:s['phase']=='ended');t.assert_('识别断开取消当前轮并释放媒体',s['frames']==s['liveASR']==s['liveTracks']==0 and not s['busy']);cid=s['conversationId'];t.retry_input();t.assert_('断连恢复不暗建业务会话',t.sample()['conversationId']==cid);t.end()
def late_mic(t):
 t.set(holdMic=True);t.begin();t.wait(lambda s:bool(t.page.evaluate('!!window.__fault.releaseMic')));t.click('[data-action=home]');t.page.evaluate('()=>window.__fault.releaseMic()');s=t.wait(lambda s:s['liveTracks']==s['liveASR']==s['frames']==0);t.assert_('退出后迟到麦克风轨道立即关闭',not s['active']);
def late_avatar(t):
 t.set(avatarMode='hold');t.begin();t.ready();t.wait(lambda s:bool(t.page.evaluate('!!window.__fault.releaseAvatar')));t.click('[data-action=home]');t.page.evaluate('()=>window.__fault.releaseAvatar()');s=t.wait(lambda s:s['liveTracks']==s['liveASR']==s['frames']==0);t.assert_('退出后迟到签名不复活人物',not s['active']);
def refresh(t):
 t.begin();t.ready(True);before=sum('/avatar'in x for x in t.d['apiRequests']);t.page.reload(wait_until='domcontentloaded');t.page.wait_for_timeout(600);s=t.sample();t.assert_('刷新语音URL不自动接通或请求签名',not s['frames']and not s['active']and sum('/avatar'in x for x in t.d['apiRequests'])==before and t.page.locator('.home-voice-entry').is_visible())
def generation_rejected(t):
 t.set(turnFailure=True);t.begin();t.ready();t.speak();s=t.wait(lambda s:s.get('error')and not s['busy'],35);t.assert_('明确未受理显示真实错误而不是未知状态','本轮未受理'in s['uiError']);t.assert_('明确拒绝保留可读原问题与输入',bool(s.get('submitted'))and s['active']);t.speak();s=t.wait(lambda s:s.get('history')and s['history'][-1]['speech']=='finished',65);t.assert_('同样的真实重复提问不被回声规则误杀',s['attemptedTurns']==2 and len(t.d['requests'])==1 and len(s.get('history',[]))==2);t.end()
def log_failure(t):
 t.set(dropLogs=True);t.begin();t.ready();t.speak();s=t.wait(lambda s:s.get('history')and s['history'][-1]['speech']=='finished',65);t.assert_('日志失败不阻断真实问答/播报',s['active']and bool(s['history'][-1]['answer']));t.end()
def avatar_timeout(t):
 t.set(avatarMode='hang');t.begin();t.ready();t.speak();s=t.wait(lambda s:s.get('media',{}).get('state')=='error'and not s['busy'],48);t.assert_('签名无响应有有限等待且ASR继续',s['active']and s['liveASR']==1 and s.get('history')and s['history'][-1]['status']=='done');t.end()
def vendor_disconnect(t):
 t.begin();t.ready(True);frame=next(f for f in t.page.frames if f.url.startswith('https://open.xiling.baidu.com/cloud/realtime'));count=frame.evaluate("()=>{const sockets=window.__testVendorSockets.filter(s=>s.readyState===1);setTimeout(()=>sockets.forEach(s=>s.close(4000,'controlled disconnect')),0);return sockets.length;}");t.assert_('关闭的是实际供应商通信连接',count>0);s=t.wait(lambda s:s.get('media',{}).get('state')=='error');t.assert_('人物断连不结束ASR',s['active']and s['liveASR']==1);t.speak();s=t.wait(lambda s:s.get('history')and s['history'][-1]['status']=='done'and not s['busy'],65);t.assert_('实际人物断连后仍有真实可读回答',bool(s['history'][-1]['answer'])and s['canonicalUsers']==1);t.end()
def mobile(t):
 t.begin();t.ready(True);t.wait(lambda s:any(n.get('action')=='remotevideoon'for n in t.d['native']),35);t.page.evaluate('()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');t.page.screenshot(path=str(t.out/'state-first-frame.jpg'));t.assert_('人物首帧加载事件已到达',True);m=t.page.evaluate("()=>({width:innerWidth,height:innerHeight,scroll:document.documentElement.scrollWidth,dock:document.querySelector('.voice-dock').getBoundingClientRect().toJSON(),chat:document.querySelector('.voice-mini-chat').getBoundingClientRect().toJSON(),asr:document.querySelector('[data-live-asr]').getBoundingClientRect().toJSON()})");t.d['layout']=m;t.assert_('390宽页面无横向溢出且常驻聊天/语音条可见',m['scroll']<=m['width']+1 and m['chat']['height']>=100 and m['asr']['height']>0 and m['dock']['bottom']<=m['height']+1);t.end()
def playback_blocked(t):
 t.begin();t.ready();s=t.wait(lambda s:s.get('audioBlocked')or s.get('media',{}).get('state')=='error',48);rejections=0
 for frame in t.page.frames:
  try:rejections+=frame.evaluate('window.__testPlayRejected||0')
  except:pass
 t.d['playbackRejections']=rejections;t.assert_('实际拦截了供应商HTML媒体播放请求',rejections>0);t.assert_('播放受阻有恢复入口且输入仍可用',s['active']and s['liveASR']==1 and(t.page.locator('[data-action=voice-recover]').is_visible()or t.page.locator('[data-action=voice-reconnect-media]').is_visible()))
 for frame in t.page.frames:
  try:frame.evaluate("()=>{window.__testBlockPlayback=false;sessionStorage.setItem('testAllowPlayback','1');}")
  except:pass
 if t.page.locator('[data-action=voice-reconnect-media]').is_visible():t.click('[data-action=voice-reconnect-media]')
 else:t.click('[data-action=voice-recover]')
 t.ready(True);t.speak();t.wait(lambda s:s.get('history')and s['history'][-1]['speech']=='finished',70);t.assert_('解除播放限制后真实新回答正常播报',any(x.get('action')=='FINISHED'for x in t.d['native']));t.end()
def replay_echo(t):
 t.begin();t.ready(True);t.speak();t.wait(lambda s:s.get('history')and s['history'][-1]['speech']=='finished',70);t.page.wait_for_timeout(4500);before=len(t.d['requests']);t.feedback_seen.update(f.name for f in(t.out/'output-chunks').glob('*.wav'));t.d['feedbackActive']=True;t.click('[data-action=voice-replay]');t.wait(lambda s:not s.get('replaying'),70);end=time.monotonic()+4
 while time.monotonic()<end:t.sample();t.page.wait_for_timeout(180)
 t.d['feedbackActive']=False;t.page.evaluate('window.__micSignalLabInput.stop("echo")');t.assert_('主动重播后的软件回声不生成额外问题',len(t.d['requests'])==before);t.end()
CASES=[('F01-permission-denied',denied),('F02-device-occupied',occupied),('F03-asr-start-rejected',asr_start_failure),('F04-avatar-failure-replay',avatar_failure),('F05-device-ended',device_ended),('F06-asr-disconnect',asr_disconnect),('F07-late-microphone',late_mic),('F08-late-avatar',late_avatar),('F09-refresh-no-autostart',refresh),('F10-generation-rejected',generation_rejected),('F11-log-failure',log_failure),('F12-avatar-sign-timeout',avatar_timeout),('F13-vendor-disconnect',vendor_disconnect),('F14-mobile-viewport',mobile),('F15-playback-blocked',playback_blocked),('F16-replay-echo',replay_echo)]
def run(name,fn,base,*,input_pattern='Realtek',audio_output=None,viewport=None):
 out=base/name
 if(out/'result.json').exists():raise FileExistsError(out)
 out.mkdir(parents=True,exist_ok=True);before=soundcard.default_speaker().name;pattern='ToDesk'if'ToDesk'in before else'Realtek';need_audio=audio_output if audio_output is not None else name in ['F04-avatar-failure-replay','F10-generation-rejected','F11-log-failure','F15-playback-blocked','F16-replay-echo'];data={'case':{'id':name,'name':fn.__name__},'status':'INCOMPLETE','kind':'Actual UI with explicit browser/API/device-event fault injection; live ASR/QA/avatar where applicable; synthetic audio only','ui':[],'assertions':[],'errors':[],'native':[],'asr':[],'requests':[],'apiRequests':[],'events':[]};capture=None
 silence=out/'capture-silence.wav'
 with wave.open(str(silence),'wb')as w:w.setparams((1,2,48000,0,'NONE','not compressed'));w.writeframes(bytes(96000))
 stop=out/'stop-loopback'
 if need_audio:capture=subprocess.Popen([sys.executable,'-m','mic_signal_lab.loopback','--device',pattern,'--out',str(out/'speaker-output.wav'),'--stop',str(stop),'--max-seconds','240','--chunks-dir',str(out/'output-chunks')],stdout=(out/'loopback.log').open('w',encoding='utf-8'),stderr=subprocess.STDOUT)
 try:
  with session(silence,'chrome',False,(viewport or ({'width':390,'height':844}if name=='F14-mobile-viewport'else{'width':1100,'height':800})),native_devices=True,input_pattern=input_pattern,output_pattern=pattern,audible=need_audio,video_dir=out/'video',controlled_input=True)as(_,context,meta):
   data['capture']=meta
   if name=='F15-playback-blocked':context.add_init_script("if(window!==window.top){window.__testBlockPlayback=sessionStorage.getItem('testAllowPlayback')!=='1';window.__testPlayRejected=0;const play0=HTMLMediaElement.prototype.play;HTMLMediaElement.prototype.play=function(...args){if(window.__testBlockPlayback){window.__testPlayRejected++;return Promise.reject(new DOMException('controlled playback block','NotAllowedError'));}return play0.apply(this,args);};}")
   context.add_init_script("window.__testVendorSockets=[];const VendorWS=window.WebSocket;window.WebSocket=class extends VendorWS{constructor(...args){super(...args);window.__testVendorSockets.push(this)}};");context.expose_binding('__faultNative',lambda source,event:data['native'].append(event));context.add_init_script('window.addEventListener("message",e=>{const m=('+ADAPTER['map_message']+')(e);if(m)window.__faultNative(m)});');page=context.new_page();page.set_default_timeout(12000);page.on('pageerror',lambda e:data.setdefault('expectedInjectedErrors',[]).append(str(e))if'controlled playback block'in str(e)else data['errors'].append(str(e)[:300]));page.on('request',lambda req:data['apiRequests'].append(clean_url(req.url))if'/api/'in req.url else None)
   def on_request(req):
    if req.method=='POST'and req.url.endswith('/turns'):data['requests'].append({'question':req.post_data_json.get('question'),'t':time.time()})
   page.on('request',on_request)
   def websocket(ws):
    if '/api/voice/asr'in ws.url:ws.on('framereceived',lambda message:data['asr'].append(json.loads(message))if isinstance(message,str)and message.startswith('{')else None)
   page.on('websocket',websocket);page.goto(ADAPTER['url']);page.evaluate(INSTRUMENT);t=Check(page,out,data);t.sample();fn(t);data['status']='PASS'if not data['errors']else'FAIL'
 except Exception as error:data['errors'].append(type(error).__name__+': '+str(error)[:1000]);data['status']='FAIL'
 finally:
  stop.touch()
  if capture:
   try:capture.wait(timeout=12)
   except subprocess.TimeoutExpired:capture.terminate()
   p=out/'speaker-output.json'
   if p.exists():data['output']={k:v for k,v in json.loads(p.read_text(encoding='utf-8')).items()if k!='levels'}
   if data.get('output',{}).get('peak',0)<.003:data['errors'].append('Selected output silent');data['status']='FAIL'
  after=soundcard.default_speaker().name;data['outputPattern']=pattern;data['defaultOutputChanged']=before!=after
  if before!=after:data['status']='UNVERIFIED_DEVICE_CHANGED'
  (out/'result.json').write_text(json.dumps(data,ensure_ascii=False,indent=2),encoding='utf-8',newline='\n')
 return {'case':name,'status':data['status'],'errors':data['errors'],'assertions':len(data['assertions']),'outputPattern':pattern,'defaultOutputChanged':data['defaultOutputChanged']}
if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('--package-root',required=True);p.add_argument('--url');p.add_argument('--out',required=True);p.add_argument('--cases',nargs='*');a=p.parse_args();FIX=Path(a.package_root).resolve()/'mic-signal-lab/fixtures';ADAPTER['url']=a.url or ADAPTER['url'];base=Path(a.out).resolve();base.mkdir(parents=True,exist_ok=True);rows=[]
 for name,fn in CASES:
  if a.cases and name not in a.cases:continue
  print('START '+name,flush=True);row=run(name,fn,base);rows.append(row);(base/'summary.json').write_text(json.dumps(rows,ensure_ascii=False,indent=2),encoding='utf-8',newline='\n');print(name+' '+row['status'],flush=True)
 raise SystemExit(0 if all(r['status']=='PASS'for r in rows)else 1)
