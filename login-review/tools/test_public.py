from pathlib import Path
from playwright.sync_api import sync_playwright
import json

root=Path(__file__).resolve().parents[1]
base='https://182.92.212.141/videobook/xiaoan-login-review-20261207'
checks=[]
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome',headless=True)
    context=browser.new_context(viewport={'width':1536,'height':960},reduced_motion='no-preference')
    page=context.new_page();errors=[];api=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('request',lambda r:api.append(r.url) if '/api/' in r.url else None)
    response=page.goto(base+'/');assert response.status==200
    page.locator('.cards .primary').first.wait_for()
    checks.append({'name':'corrected-public-overview','passed':True})
    for variant in ['a','b','c']:
        response=page.goto(base+'/'+variant+'.html');assert response.status==200
        page.wait_for_function('window.LOGIN_REVIEW_READY')
        page.wait_for_function('()=>document.querySelector("video").currentTime>0',timeout=30000)
        assert page.locator('[name=username]').is_enabled() and page.evaluate('!window.THREE')
        assert page.locator('video').get_attribute('data-src')=='assets/reference-loop.mp4'
        checks.append({'name':variant+'-correct-reference-playback-and-form','passed':True})
        start=page.locator('video').evaluate('v=>v.currentTime')
        page.evaluate("(()=>{const v=document.querySelector('video');window.__presented=0;function count(){window.__presented++;window.__frameId=v.requestVideoFrameCallback(count)}window.__frameId=v.requestVideoFrameCallback(count)})()")
        page.wait_for_timeout(2200)
        progress=page.locator('video').evaluate('v=>({time:v.currentTime,paused:v.paused,frames:window.__presented})')
        page.evaluate('document.querySelector("video").cancelVideoFrameCallback(window.__frameId)')
        assert not progress['paused'] and progress['time']>start+1.5 and progress['frames']>=20
        checks.append({'name':variant+'-continuous-presented-frames','passed':True,'start':start,**progress})

        response=context.request.get(base+'/assets/reference-loop.mp4',headers={'Range':'bytes=0-1023'})
        assert response.status==206 and 'video/mp4' in response.headers.get('content-type','')
        checks.append({'name':variant+'-https-video-range','passed':True})
    assert not errors and not api
    result={'url':base+'/','passed':len(checks),'failed':0,'checks':checks,'errors':errors,'apiRequests':len(api),'realAuthentication':False,'visualReference':'User-specified offline HTML embedded MP4; corrected version'}
    (root/'public-verification.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps(result,ensure_ascii=False));context.close();browser.close()
