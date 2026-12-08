from pathlib import Path
import json,time
from playwright.sync_api import sync_playwright
repo=Path(__file__).resolve().parents[1];out=repo/'var/login-delivery-20261208/public-smoke';out.mkdir(parents=True,exist_ok=True)
access=json.loads((repo.parent/'work/server-deploy-20261207/private-access.json').read_text('utf-8-sig'))
base='https://182.92.212.141';report={'date':'2026-12-08','scope':'public HTTPS, login film, real RAG/citation and local BI; no BI cloud analysis','checks':{}}
check=report['checks']
try:
 with sync_playwright() as p:
  b=p.chromium.launch(channel='chrome',headless=True);c=b.new_context(viewport={'width':1600,'height':1000});page=c.new_page()
  response=page.goto(base+'/login/');report['tls']=response.security_details();check['normalTLSValidation']=response.status==200
  r=c.request.get(base+'/login/assets/reference-loop.mp4',headers={'Range':'bytes=0-1023'});check['mp4ByteRange']=r.status==206 and len(r.body())==1024
  page.wait_for_function('()=>document.querySelector("video").currentTime>.3');page.evaluate('''()=>{window.__frames=0;const v=document.querySelector('video');function tick(){window.__frames++;v.requestVideoFrameCallback(tick)}v.requestVideoFrameCallback(tick)}''')
  samples=[]
  for i in range(8):
   page.wait_for_timeout(5000);samples.append(page.locator('video').evaluate('(v)=>({time:v.currentTime,paused:v.paused,ready:v.readyState,frames:window.__frames})'))
  report['motionSamples']=samples;check['filmContinuous40SecondsAndLoop']=all(not s['paused'] and s['ready']>=3 for s in samples) and samples[-1]['frames']>600 and any(samples[i]['time']<samples[i-1]['time'] for i in range(1,len(samples)))
  page.screenshot(path=str(out/'public-login.png'))
  page.locator('[name=username]').fill(access['username']);page.locator('[name=password]').fill(access['password']);page.get_by_role('button',name='登录工作台').click();page.wait_for_url('**/app/**');page.wait_for_function('()=>window.XIAOAN_APP_READY')
  status=page.evaluate("()=>fetch('/api/status').then(r=>r.json())");report['capabilities']=status['capabilities'];check['allPreviouslyConfiguredCapabilities']=all(status['capabilities'][k] for k in ['text','retrieval','voice','avatar','bi','vision','documentCase'])
  check['ordinaryHomeNoAvatar']=not any(f.url.startswith('https://open.xiling.baidu.com/') for f in page.frames)
  page.locator('[data-action=start-case][data-id=work-leader]').first.click();page.wait_for_function("()=>document.querySelector('.message-assistant .status-completed,.message-assistant .status-failed')",timeout=120000)
  msg=page.locator('.message-assistant').first;check['realRAGCompleted']=msg.locator('.status-completed').count()==1
  citations=msg.locator('[data-action=source]');report['citationCount']=citations.count();highlight=False
  for i in range(min(4,citations.count())):
   citations.nth(i).click()
   try:page.get_by_role('dialog').last.locator('mark').first.wait_for(timeout=5000);highlight=True
   except Exception:pass
   page.keyboard.press('Escape')
   if highlight:break
  check['realCitationHighlight']=highlight
  page.locator('[data-action=open-bi]').first.click();board=page.locator('.bi-panel[data-bi-snapshot]').first;board.wait_for();prior=board.get_attribute('data-bi-snapshot');board.locator('[data-bi-filter=month]').select_option('9')
  page.wait_for_function("()=>JSON.parse(document.querySelector('.bi-panel[data-bi-scope]')?.dataset.biScope||'{}').month===9");check['localBIFilterChangesSnapshot']=prior!=board.get_attribute('data-bi-snapshot')
  board.locator('[data-action=bi-chart][data-chart=ranking]').click();page.wait_for_function("()=>JSON.parse(document.querySelector('.bi-panel[data-bi-scope]')?.dataset.biScope||'{}').chart==='ranking'");check['localBIRankingHasRows']=board.locator('[data-bi-chart=ranking] .bi-bar-row').count()>0
  board.locator('[data-action=close-bi]').click();board.wait_for(state='hidden');check['BIReturnsSameConversation']=msg.count()==1
  page.get_by_role('button',name='退出登录 · 忘记此设备').click();page.wait_for_url('**/login/**');check['logoutDeniedAPI']=page.evaluate("()=>fetch('/api/status').then(r=>r.status)")==401
  c.close();b.close()
finally:
 report['passed']=sum(bool(v) for v in check.values());report['total']=len(check);(out/'report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),'utf-8')
print(json.dumps({'passed':report['passed'],'total':report['total']}));assert all(check.values())
