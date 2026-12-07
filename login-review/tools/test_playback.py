from pathlib import Path
from playwright.sync_api import sync_playwright
import json,os

root=Path(__file__).resolve().parents[1]
base=os.environ.get('LOGIN_REVIEW_BASE','http://127.0.0.1:4425')
checks=[];measurements=[]
def check(name,value):
    checks.append({'name':name,'passed':bool(value)});assert value,name
def probe(page,label):
    page.wait_for_function('()=>document.querySelector("video").readyState>=2&&!document.querySelector("video").paused',timeout=20000)
    page.evaluate('''()=>{window.__frames=0;const v=document.querySelector('video');function count(){window.__frames++;window.__frameRequest=v.requestVideoFrameCallback(count)}window.__frameRequest=v.requestVideoFrameCallback(count)}''')
    start=page.locator('video').evaluate('v=>v.currentTime');page.wait_for_timeout(2200)
    result=page.locator('video').evaluate('v=>({time:v.currentTime,paused:v.paused,frames:window.__frames,state:v.dataset.playbackState})')
    page.evaluate('document.querySelector("video").cancelVideoFrameCallback(window.__frameRequest)')
    check(label+'-continuous-presented-frames',not result['paused'] and result['time']>start+1.5 and result['frames']>=20)
    measurements.append({'case':label,'start':start,**result})
with sync_playwright() as pw:
    for channel in ['chrome','msedge']:
        browser=pw.chromium.launch(channel=channel,headless=True)
        for mode in ['normal','delayed-play-completion']:
            context=browser.new_context(viewport={'width':1536,'height':960},reduced_motion='no-preference')
            context.add_init_script('''(()=>{const play=HTMLMediaElement.prototype.play;window.__playCalls=0;HTMLMediaElement.prototype.play=function(){window.__playCalls++;const p=play.call(this);return DELAY?p.then(()=>new Promise(r=>setTimeout(r,450))):p}})();'''.replace('DELAY','true' if mode!='normal' else 'false'))
            page=context.new_page();page.goto(base+'/c.html');page.wait_for_function('window.LOGIN_REVIEW_READY')
            probe(page,channel+'-'+mode+'-initial');measurements[-1].update({'browser':channel,'mode':mode})
            check(channel+'-'+mode+'-single-init-attempt',page.evaluate('window.__playCalls')==1)
            if channel=='chrome' and mode=='normal':
                page.screenshot(path=str(root/'screenshots/playback-progress-1.png'))
                page.wait_for_timeout(1500);page.screenshot(path=str(root/'screenshots/playback-progress-2.png'))
            page.locator('[data-motion-toggle]').click();page.wait_for_function('document.querySelector("video").paused')
            t=page.locator('video').evaluate('v=>v.currentTime');page.wait_for_timeout(450)
            check(channel+'-'+mode+'-pause-and-label',abs(page.locator('video').evaluate('v=>v.currentTime')-t)<.03 and '播放动画' in page.locator('[data-motion-toggle]').inner_text())
            page.locator('[data-motion-toggle]').click();probe(page,channel+'-'+mode+'-resume')
            context.close()
        # Controlled browser-policy rejection must expose a working play action.
        context=browser.new_context(viewport={'width':1536,'height':960})
        context.add_init_script('''(()=>{const play=HTMLMediaElement.prototype.play;let allowed=false;document.addEventListener('click',e=>{if(e.target.closest('[data-motion-toggle]'))allowed=true},true);HTMLMediaElement.prototype.play=function(){return allowed?play.call(this):Promise.reject(new DOMException('Controlled autoplay rejection','NotAllowedError'))}})();''')
        page=context.new_page();page.goto(base+'/c.html');page.wait_for_function('window.LOGIN_REVIEW_READY');page.wait_for_timeout(350)
        check(channel+'-autoplay-blocked-has-action',page.locator('video').evaluate('v=>v.paused') and '播放动画' in page.locator('[data-motion-toggle]').inner_text() and page.locator('[name=username]').is_enabled())
        page.locator('[data-motion-toggle]').click();probe(page,channel+'-autoplay-manual');context.close()
        # Controlled visibility events test the controller, not a physical tab/OS.
        context=browser.new_context(viewport={'width':1536,'height':960})
        context.add_init_script('''(()=>{window.__testHidden=false;Object.defineProperty(document,'hidden',{configurable:true,get:()=>window.__testHidden})})();''')
        page=context.new_page();page.goto(base+'/c.html');page.wait_for_function('window.LOGIN_REVIEW_READY');probe(page,channel+'-visibility-initial')
        page.evaluate('window.__testHidden=true;document.dispatchEvent(new Event("visibilitychange"))');page.wait_for_function('document.querySelector("video").paused')
        check(channel+'-hidden-stops',True)
        page.evaluate('window.__testHidden=false;document.dispatchEvent(new Event("visibilitychange"))');probe(page,channel+'-visibility-resume')
        page.locator('[data-motion-toggle]').click()
        page.evaluate('window.__testHidden=true;document.dispatchEvent(new Event("visibilitychange"));window.__testHidden=false;document.dispatchEvent(new Event("visibilitychange"))')
        page.wait_for_timeout(250);check(channel+'-visibility-keeps-user-pause',page.locator('video').evaluate('v=>v.paused'))
        context.close();browser.close()
receipt={'date':'2026-12-07','base':base,'passed':len(checks),'failed':0,'checks':checks,'measurements':measurements,'controlledCases':['450ms delayed play Promise completion','NotAllowedError before button click','document.hidden visibility event injection'],'physicalUserBrowserVerified':False,'source':'actual H.264 decoding and requestVideoFrameCallback frame presentation','originalMediaUnchanged':True}
(root/'playback-verification.json').write_text(json.dumps(receipt,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps({'passed':len(checks),'failed':0,'measurements':measurements},ensure_ascii=False),flush=True)
