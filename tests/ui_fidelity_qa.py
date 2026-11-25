"""Actual app rendering, synthetic API/media states only. No cloud calls or microphone."""
from pathlib import Path
from playwright.sync_api import sync_playwright
from urllib.parse import urlparse,parse_qs
import json,copy,traceback,hashlib,argparse,subprocess
parser=argparse.ArgumentParser()
parser.add_argument('--code-root',type=Path,default=Path(__file__).absolute().parents[1])
parser.add_argument('--output-dir',type=Path,required=True)
parser.add_argument('--base-url',default='http://127.0.0.1:4400')
args=parser.parse_args();ROOT=args.code_root;LAB=args.output_dir;OUT=LAB/'captures';OUT.mkdir(parents=True,exist_ok=True)
fixture_js="""
import {createFileBIProvider} from PROVIDER;
import {createBIService} from SERVICE;
const data={ver:'合成UI验证数据',UNITS:[{n:'甲供电公司',g:'供电单位',m:{9:[1,2,3,4,8.5],10:[1,0,2,3,3.2]}},{n:'乙供电公司',g:'供电单位',m:{9:[0,1,2,3,3.6],10:[0,0,2,4,1.9]}}],V:[{m:9,o:'甲供电公司',b:'',i:[['作业监护','Ⅲ']]},{m:10,o:'乙供电公司',b:'',i:[['工作票核对','Ⅱ']]}]};
const s=createBIService(createFileBIProvider({data})),out={};
for(const chart of ['trend','ranking','severity'])for(const month of [null,9,10])out[chart+'-'+month]=s.snapshot({chart,month});
console.log(JSON.stringify(out));
""".replace('PROVIDER',json.dumps((ROOT/'src/server/bi-provider.mjs').as_uri())).replace('SERVICE',json.dumps((ROOT/'src/server/bi-service.mjs').as_uri()))
snapshots=json.loads(subprocess.check_output(['node','--input-type=module','-e',fixture_js],text=True,encoding='utf8'));results=[];errors=[];nodes=[];calls=[]
quote='作业前应核对工作票，明确工作范围与安全措施。'
source={'id':'1','name':'UI验证资料（合成）','origin':'upload','version':'synthetic-1','versionKnown':True,'location':{'chapter':'第四章','article':'4.1条'},'text':quote,'context':'这是用于布局检查的合成资料。\n'+quote+'\n后续内容用于验证相邻原文可读性。','quote':quote,'verification':'verified'}
conv={'id':'ui-fidelity-test','title':'规程问答与原文依据（UI验证）','draft':'','resources':[],'messages':[{'id':'q1','role':'user','text':'作业前应核对哪些内容？','status':'completed'},{'id':'a1','runId':'r1','role':'assistant','text':quote+'[1]\n\n以上为布局验证用合成文字，不是本轮真实模型回答。','status':'completed','sources':[source],'suggestionsStatus':'completed','suggestions':['工作范围如何确认？','安全措施如何核对？','哪些情况需要重新确认工作票？']}]}
voice=r'''export function createVoiceController({onChange}) {
 let state={active:true,ready:true,phase:'listening',muted:false,busy:false,media:{state:'error',error:'受控测试：云人物未连接'},devices:{items:[{id:'test-mic',label:'测试麦克风'}],selectedId:'test-mic'}};
 const emit=()=>onChange(structuredClone(state));window.__uiVoice={patch(v){state={...state,...v};emit()}};
 return {start:async()=>emit(),stop(){state.active=false;window.__uiVoiceStopped=true},interrupt(){state.busy=false;state.draft='';state.phase='listening';emit()},mute(){state.muted=!state.muted;emit()},selectInput:async id=>{state.devices.selectedId=id;emit()},ask:async()=>false,replay:async()=>{},recoverAudio:async()=>{}};
}'''
def check(name,ok,detail=None):
 results.append({'name':name,'pass':bool(ok),'detail':detail});assert ok,name

def route(r):
 u=urlparse(r.request.url);p=u.path;calls.append(p)
 if p=='/app/voice-controller.mjs':return r.fulfill(status=200,content_type='text/javascript',body=voice)
 if not p.startswith('/api/'):return r.continue_()
 body={}
 if p=='/api/status':body={'capabilities':{'text':True,'voice':True,'vision':True,'bi':True,'documentCase':True}}
 elif p=='/api/conversations':body={'conversations':[{'id':conv['id'],'title':conv['title']}]}
 elif p.endswith('/bi'):
  q=parse_qs(u.query);chart=q.get('chart',['trend'])[0];month=q.get('month',['null'])[0];body={'snapshot':snapshots.get(chart+'-'+month,snapshots['trend-null'])}
 elif p=='/api/conversations/'+conv['id']:
  if r.request.method=='PATCH':conv['draft']=r.request.post_data_json.get('draft','')
  body={'conversation':copy.deepcopy(conv)}
 else:return r.fulfill(status=400,content_type='application/json',body=json.dumps({'error':{'userMessage':'未配置的受控测试操作'}}))
 return r.fulfill(status=200,content_type='application/json',body=json.dumps(body,ensure_ascii=False))

def shot(q,name,label,size):
 q.screenshot(path=str(OUT/(name+'.png')));nodes.append({'id':name,'label':label,'size':size,'file':name+'.png'})

def visible(q,selector):
 n=q.locator(selector).first
 return n.is_visible() and n.evaluate('(e)=>{const r=e.getBoundingClientRect();return r.x>=-1&&r.right<=innerWidth+1&&r.y>=-1&&r.bottom<=innerHeight+1}')

with sync_playwright()as p:
 b=p.chromium.launch(channel='chrome',headless=True)
 for width,height in [(1536,1024),(1920,1080),(1280,720),(1024,768),(768,1024),(390,844),(360,640)]:
  size=f'{width}x{height}';c=b.new_context(viewport={'width':width,'height':height},reduced_motion='reduce');c.route('**/*',route);q=c.new_page();q.on('pageerror',lambda e:errors.append(str(e)))
  try:
   q.goto(args.base_url.rstrip('/')+'/app/');q.wait_for_function('()=>window.XIAOAN_APP_READY');shot(q,'home-'+size,'首页',size)
   check(size+' HOME无横向溢出',q.evaluate('()=>document.documentElement.scrollWidth<=innerWidth'))
   check(size+' 首页无媒体初始化',not q.locator('iframe').count())
   cards=q.locator('.app-home-cards .starter-card').evaluate_all('(es)=>es.map(e=>e.getBoundingClientRect().height)');check(size+' 四卡等高',max(cards)-min(cards)<1)
   check(size+' 语音主入口在文字入口之前',q.locator('.home-entry-actions>button').first.get_attribute('data-action')=='voice')
   q.locator('.home-text-entry').click();q.locator('#composer').wait_for();shot(q,'chat-'+size,'文字问答与来源',size)
   check(size+' 聊天输入可达',visible(q,'#composer'))
   q.locator('[data-action=source]').first.click();q.locator('.evidence-text mark').wait_for();shot(q,'source-'+size,'引用高亮',size)
   check(size+' 原文对话框在视口内',visible(q,'.detail-drawer'))
   check(size+' 引用背景使舞台不可交互',q.locator('.app-surface').get_attribute('inert') is not None)
   q.keyboard.press('Escape');check(size+' 关闭引用后焦点归位',q.evaluate("()=>document.activeElement.dataset.action==='source'"))
   # Mobile app sidebar collapses to a top navigation rather than disappearing.
   q.locator('[data-action=open-bi]').first.click();q.locator('.app-bi-layout').wait_for();shot(q,'bi-'+size,'普通BI（无媒体）',size)
   check(size+' 普通BI不初始化语音',not q.locator('[data-voice-state]').count())
   q.locator('[data-action=close-bi]').click();q.locator('[data-action=home]').first.click();q.locator('.home-voice-entry').click();q.locator('[data-voice-state]').wait_for(state='attached');q.wait_for_function('()=>window.__uiVoice');shot(q,'voice-'+size,'语音舞台（受控状态）',size)
   check(size+' 常驻聊天可见',visible(q,'.voice-mini-chat'))
   check(size+' 字幕条可见',visible(q,'[data-voice-asr]'))
   check(size+' 麦克风选择可见',visible(q,'[data-voice-device]'))
   check(size+' 挂断可见',visible(q,'[data-action=end-voice]'))
   check(size+' BI按钮位于语音页头',q.locator('.voice-room-actions').evaluate('(e)=>e.getBoundingClientRect().bottom<=document.querySelector(".voice-room-header").getBoundingClientRect().bottom'))
   check(size+' 默认人物舞台隐藏BI',q.locator('[data-bi-host]').get_attribute('hidden') is not None)
   check(size+' 语音无横向溢出',q.evaluate('()=>document.documentElement.scrollWidth<=innerWidth'))
   q.evaluate("()=>window.__uiVoice.patch({draft:'打开BI看',revision:1})");q.wait_for_function("()=>document.querySelector('[data-live-asr]').textContent==='打开BI看'")
   q.evaluate("()=>window.__uiVoice.patch({draft:'打开BI看板',revision:2})");check(size+' 修订字幕同条替换',q.locator('[data-live-asr]').inner_text()=='打开BI看板');shot(q,'partial-'+size,'识别中实时修订（注入）',size)
   q.evaluate("()=>window.__uiVoice.patch({draft:'长语句识别修订测试'.repeat(25),revision:3})");check(size+' 长字幕不挤走挂断和输入',visible(q,'[data-action=end-voice]') and visible(q,'[data-voice-device]'))
   q.evaluate("()=>window.__uiVoice.patch({draft:'打开BI看板',revision:4})")
   q.locator('[data-action=voice-mute]').click();check(size+' 静音反馈',q.locator('[data-action=voice-mute]').get_attribute('aria-pressed')=='true')
   q.locator('[data-action=open-bi]').first.click();q.locator('.voice-stage-bi').wait_for();shot(q,'voice-bi-'+size,'语音BI与人物小窗',size)
   check(size+' BI保留人物小窗',visible(q,'.voice-person-main'))
   check(size+' BI保留聊天',visible(q,'.voice-mini-chat'))
   check(size+' BI保留字幕条',visible(q,'[data-voice-asr]'))
   check(size+' BI完成后不残留打开中提示',q.locator('#toast').is_hidden())
   check(size+' BI不重建语音会话',q.evaluate('()=>!window.__uiVoiceStopped'))
   q.locator('[data-bi-filter=month]').select_option('9');q.wait_for_function('()=>JSON.parse(document.querySelector(".bi-panel").dataset.biScope).month===9');check(size+' BI筛选保留原统计逻辑',q.locator('.bi-metrics strong').first.inner_text().startswith('12.1'))
   q.locator('[data-action=close-bi]').click();q.locator('.voice-stage-person').wait_for();shot(q,'voice-return-'+size,'退出BI保留语音和静音',size);check(size+' 退出BI保留静音',q.locator('[data-action=voice-mute]').get_attribute('aria-pressed')=='true')
   q.locator('[data-action=end-voice]').click();check(size+' 离开释放语音控制器',q.evaluate('()=>window.__uiVoiceStopped===true'));shot(q,'released-'+size,'结束语音回到文字',size)
  except Exception as e:results.append({'name':size+' scenario','pass':False,'detail':traceback.format_exc()});q.screenshot(path=str(OUT/('failure-'+size+'.png')))
  c.close()
 b.close()
value={'kind':'controlled_browser_UI_not_real_ASR_or_model','checks':results,'jsErrors':errors,'nodes':nodes,'cloud_calls':0,'microphone_capture':False}
(LAB/'result.json').write_text(json.dumps(value,ensure_ascii=False,indent=2),encoding='utf8');print(json.dumps({'checks':len(results),'failures':[x for x in results if not x['pass']],'errors':errors,'screenshots':len(nodes)},ensure_ascii=True))

