"""Exercise actual app message pairing and BI evidence projection with synthetic persisted data."""
from pathlib import Path
from playwright.sync_api import sync_playwright
from urllib.parse import urlparse,parse_qs
import argparse,subprocess,json,copy
parser=argparse.ArgumentParser();parser.add_argument('--code-root',type=Path,required=True);parser.add_argument('--output-dir',type=Path,required=True);parser.add_argument('--base-url',default='http://127.0.0.1:4400');a=parser.parse_args();a.output_dir.mkdir(parents=True,exist_ok=True)
js='''import {createFileBIProvider}from PROVIDER;import{createBIService}from SERVICE;const svc=createBIService(createFileBIProvider({data:{ver:'合成证据投影测试',UNITS:[{n:'甲供电公司',g:'供电单位',m:{1:[1,2,3,4,5],3:[0,1,2,3,2]}},{n:'乙供电公司',g:'供电单位',m:{1:[0,0,1,2,1]}}],V:[]}}));console.log(JSON.stringify({original:svc.snapshot(),changed:svc.snapshot({month:1,chart:'severity'})}));'''.replace('PROVIDER',json.dumps((a.code_root/'src/server/bi-provider.mjs').as_uri())).replace('SERVICE',json.dumps((a.code_root/'src/server/bi-service.mjs').as_uri()))
snaps=json.loads(subprocess.check_output(['node','--input-type=module','-e',js],text=True,encoding='utf8'));original=snaps['original'];checks=[];errors=[]
cases=[('ranking','哪个单位违章积分最高？',['ranking']),('severity','各类违章数量如何分布？',['severity']),('advice','分析当前看板，给出风险改进建议',[]),('trend','哪个月违章积分最高？',['trend']),('counts','哪个单位违章次数最多？',[]),('keyword','安全帽和工作票违章有哪些风险？',[])]
messages=[]
for key,q,wanted in cases:messages.extend([{'id':'q-'+key,'runId':'r-'+key,'role':'user','text':q,'status':'completed'},{'id':'a-'+key,'runId':'r-'+key,'role':'assistant','text':'合成UI测试回答，用于核对本轮问题与依据图的关系。','status':'completed','sources':[],'suggestions':[],'provenance':{'kind':'bi','bi':copy.deepcopy(original)}}])
conv={'id':'bi-evidence-synthetic','title':'BI依据图回归（合成数据）','resources':[],'draft':'','messages':messages,'biContext':original}
def check(name,ok):checks.append({'name':name,'pass':bool(ok)});assert ok,name

def api(route):
 u=urlparse(route.request.url);p=u.path
 if not p.startswith('/api/'):return route.continue_()
 if p=='/api/status':body={'capabilities':{'text':True,'voice':False,'bi':True}}
 elif p=='/api/conversations':body={'conversations':[{'id':conv['id'],'title':conv['title']}]}
 elif p.endswith('/turns'):
  question=route.request.post_data_json['question'];run='r-stream-'+str(len(conv['messages']));user={'id':'u-'+run,'runId':run,'role':'user','text':question,'status':'completed'};answer={'id':'a-'+run,'runId':run,'role':'assistant','text':'合成流式回答。','status':'completed','sources':[],'suggestions':[],'provenance':{'kind':'bi','bi':copy.deepcopy(original)}};conv['messages'].extend([user,answer]);events=[('accepted',{'userMessage':user,'assistantMessage':{**answer,'text':'','status':'streaming'}}),('delta',{'text':answer['text']}),('answer_done',{'text':answer['text'],'sources':[],'provenance':answer['provenance']}),('done',{'status':'completed'})];return route.fulfill(status=200,content_type='text/event-stream',body=''.join('data: '+json.dumps({'type':kind,'runId':run,'payload':payload},ensure_ascii=False)+'\n\n'for kind,payload in events))
 elif p.endswith('/bi'):body={'snapshot':snaps['changed']if parse_qs(u.query).get('chart')==['severity']else original}
 elif p=='/api/conversations/'+conv['id']:body={'conversation':conv}
 else:raise AssertionError('Unexpected API '+p)
 route.fulfill(status=200,content_type='application/json',body=json.dumps(body,ensure_ascii=False))

with sync_playwright()as p:
 b=p.chromium.launch(channel='chrome',headless=True)
 for w,h in [(1536,1024),(390,844)]:
  c=b.new_context(viewport={'width':w,'height':h},reduced_motion='reduce');c.route('**/*',api);q=c.new_page();q.on('pageerror',lambda e:errors.append(str(e)));q.goto(a.base_url+'/app/#/workspace');q.wait_for_function('()=>window.XIAOAN_APP_READY')
  for key,_,wanted in cases:
   article=q.locator(f'[data-message-id="a-{key}"]');charts=article.locator('.bi-answer-evidence [data-bi-chart]').evaluate_all('(es)=>es.map(e=>e.dataset.biChart)');check(f'{w} {key} only relevant evidence',charts==wanted)
   check(f'{w} {key} original scope and snapshot',article.locator('[data-bi-answer-snapshot]').get_attribute('data-bi-answer-snapshot')==original['snapshotId'])
   check(f'{w} {key} audit collapsed',article.locator('details').get_attribute('open') is None)
   if key in ['ranking','severity','advice','trend']:
    article.scroll_into_view_if_needed();q.screenshot(path=str(a.output_dir/f'{key}-{w}.png'))
  # Current chart changes, but existing evidence belongs to immutable question/snapshot.
  q.locator('[data-action=open-bi]').first.click();q.locator('[data-bi-snapshot]').wait_for();q.locator('[data-action=bi-chart][data-chart=severity]').click();q.wait_for_function('()=>JSON.parse(document.querySelector("[data-bi-scope]").dataset.biScope).chart==="severity"')
  check(f'{w} live tab switched independently',q.locator('.bi-panel [data-bi-chart]').get_attribute('data-bi-chart')=='severity')
  check(f'{w} ranking answer not changed by live tab',q.locator('[data-message-id=a-ranking] [data-bi-chart]').get_attribute('data-bi-chart')=='ranking')
  check(f'{w} advice still has no chart',q.locator('[data-message-id=a-advice] figure').count()==0)
  q.locator('[data-action=close-bi]').click();q.wait_for_url('**/#/workspace');q.reload();
  try:q.wait_for_function('()=>window.XIAOAN_APP_READY',timeout=15000)
  except:
   q.screenshot(path=str(a.output_dir/f'reload-failure-{w}.png'));print('RELOAD FAILURE',errors,q.locator('body').inner_text()[:2000]);raise
  check(f'{w} refresh retains original ranking evidence',q.locator('[data-message-id=a-ranking] [data-bi-chart]').get_attribute('data-bi-chart')=='ranking')
  q.locator('#composer').fill('当前范围哪个单位违章积分最高？');q.locator('#send-button').click();q.wait_for_function('()=>[...document.querySelectorAll(".message-assistant")].at(-1)?.querySelector(".status-completed")');latest=q.locator('.message-assistant').last
  check(f'{w} streamed answer pairs accepted original question',latest.locator('[data-bi-chart]').get_attribute('data-bi-chart')=='ranking')
  check(f'{w} streamed answer never follows live default trend',latest.locator('[data-bi-chart=trend]').count()==0)
  c.close()
 b.close()
check('No script errors',not errors);(a.output_dir/'result.json').write_text(json.dumps({'kind':'controlled app UI; synthetic persisted conversation and BI','checks':checks,'errors':errors,'realModelCalls':0,'scopeChartForAllAnswers':'trend','cases':cases},ensure_ascii=False,indent=2),encoding='utf8');print(json.dumps({'checks':len(checks),'failures':sum(not x['pass']for x in checks),'errors':errors}))
