from pathlib import Path
from playwright.sync_api import sync_playwright
import json,time,hashlib,subprocess,os

root=Path(__file__).resolve().parents[1]
base=os.environ.get('LOGIN_REVIEW_BASE','http://127.0.0.1:4425')
checks=[];errors=[];posts=[];vendor_requests=[];timings=[]
provenance=json.loads((root/'reference-provenance.json').read_text(encoding='utf-8'))
assert provenance['referenceHtmlSha256']=='3cae8e6655eccda8ea5bae88cfd77d57277a420412a685b0bc9e31c2e7d03dd0'
assert hashlib.sha256((root/'assets/reference-loop.mp4').read_bytes()).hexdigest()==provenance['outputSha256']
def check(name,passed):
    checks.append({'name':name,'passed':bool(passed)})
    assert passed,name
def shot(page,name):page.screenshot(path=str(root/'screenshots'/name),full_page=True)
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome',headless=True)
    context=browser.new_context(viewport={'width':1536,'height':960},locale='zh-CN')
    # The display page must work even when runtime WebGL is unavailable.
    context.add_init_script("""(()=>{const original=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(type,...args){if(/webgl/i.test(type))throw Error('WebGL prohibited in display preview');return original.call(this,type,...args)}})();""")
    page=context.new_page()
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('request',lambda r:posts.append(r.url) if r.method=='POST' else vendor_requests.append(r.url) if any(x in r.url for x in ['three.vendor','art-source','/api/','aliyuncs','xiling.baidu']) else None)
    for variant in ['a','b','c']:
        started=time.monotonic();page.goto(base+'/'+variant+'.html');page.wait_for_function('window.LOGIN_REVIEW_READY')
        check(variant+'-form-ready-without-WebGL',page.locator('[name=username]').is_enabled() and page.evaluate('!window.THREE&&!document.querySelector("canvas")'))
        check(variant+'-correct-reference-media',page.locator('video').get_attribute('data-src')=='assets/reference-loop.mp4' and page.locator('.motion-poster').get_attribute('src')=='assets/reference-poster.webp')
        page.wait_for_function('()=>document.querySelector("video").readyState>=2 && document.querySelector("video").currentTime>0',timeout=20000)
        t0=page.locator('video').evaluate('v=>v.currentTime');page.wait_for_timeout(1800)
        check(variant+'-continuous-playback',page.locator('video').evaluate('v=>!v.paused&&v.currentTime')>t0+1.2)
        timings.append({'variant':variant,'localReadyAndPlayingMs':round((time.monotonic()-started)*1000)})
        check(variant+'-video-format',page.locator('video').evaluate('v=>v.muted&&v.loop&&v.playsInline&&Math.abs(v.duration-36)<.1'))
        shot(page,variant+'-desktop.png')
        check(variant+'-desktop-no-horizontal-overflow',page.evaluate('document.documentElement.scrollWidth<=innerWidth'))
        if variant=='c':
            for width,height in [(1280,900),(1536,960),(1920,1080)]:
                page.set_viewport_size({'width':width,'height':height})
                check('c-right-login-'+str(width),page.evaluate("()=>{const p=document.querySelector('.login-panel').getBoundingClientRect(),g=document.querySelector('.hero-art').getBoundingClientRect();return p.left>innerWidth*.5&&g.right<=p.left&&p.right<=innerWidth&&getComputedStyle(document.querySelector('video')).transform==='none'}"))
            page.set_viewport_size({'width':1536,'height':960});shot(page,'c-desktop.png')

        page.locator('[data-motion-toggle]').click();page.wait_for_function('document.querySelector("video").paused')
        t=page.locator('video').evaluate('v=>v.currentTime');page.wait_for_timeout(180)
        check(variant+'-pause-stable',abs(page.locator('video').evaluate('v=>v.currentTime')-t)<.03)
        page.locator('[data-motion-toggle]').click();page.wait_for_function('!document.querySelector("video").paused')
        page.locator('video').evaluate('async v=>{v.pause();await new Promise(r=>{v.addEventListener("seeked",r,{once:true});v.currentTime=35.8});await v.play()}')
        page.wait_for_function('()=>{const v=document.querySelector("video");return v.currentTime<2.5&&!v.paused}',timeout=12000)
        check(variant+'-encoded-loop',True)
        page.locator('[type=submit]').click()
        check(variant+'-empty-fields',page.locator('[aria-invalid=true]').count()==2 and page.locator('[name=username]').evaluate('el=>document.activeElement===el'))
        page.locator('[name=username]').fill('review-only');page.locator('[name=password]').fill('not-a-real-password')
        page.locator('[data-password-toggle]').click()
        check(variant+'-password-visible',page.locator('[name=password]').get_attribute('type')=='text')
        page.locator('[data-password-toggle]').click()
        check(variant+'-password-hidden',page.locator('[name=password]').get_attribute('type')=='password')
        page.locator('[name=password]').press('Enter')
        check(variant+'-pending-locked',page.locator('form').get_attribute('aria-busy')=='true' and page.locator('[type=submit]').is_disabled())
        page.wait_for_function('document.querySelector("[data-form-notice]").textContent.includes("未发送登录请求")')
        check(variant+'-preview-never-pretends-authenticated',True)
        page.locator('[name=password]').fill('');page.locator('[name=username]').fill('')
        for state in ['invalid','offline','pending']:
            page.locator('[data-state-picker]').select_option(state)
            check(variant+'-'+state+'-state',page.get_attribute('body','data-form-state')==state)
            if variant=='a':shot(page,'a-'+state+'.png')
        page.locator('[data-state-picker]').select_option('default')
        for width,height in [(390,844),(320,740)]:
            page.set_viewport_size({'width':width,'height':height})
            check(variant+'-width-'+str(width),page.evaluate('document.documentElement.scrollWidth<=innerWidth'))
            check(variant+'-mobile-form',page.locator('[type=submit]').is_visible())
            if width==390:shot(page,variant+'-mobile.png')
        page.set_viewport_size({'width':1536,'height':960})
    check('no-auth-or-vendor-requests',not posts and not vendor_requests)
    check('no-page-errors',not errors)
    reduced=browser.new_context(viewport={'width':1536,'height':960},reduced_motion='reduce')
    p=reduced.new_page();p.goto(base+'/a.html');p.wait_for_function('window.LOGIN_REVIEW_READY');p.wait_for_timeout(300)
    check('reduced-motion-no-video-download',p.locator('video').get_attribute('src') is None and p.locator('[name=username]').is_enabled())
    check('reduced-motion-play-choice',p.locator('[data-motion-toggle]').is_enabled() and '播放动画' in p.locator('[data-motion-toggle]').inner_text())
    p.locator('[data-motion-toggle]').click();p.wait_for_function('()=>document.querySelector("video").currentTime>0',timeout=15000)
    check('reduced-motion-explicit-play-is-visible',p.locator('video').is_visible() and p.locator('video').evaluate('v=>!v.paused'))
    p.locator('[data-motion-toggle]').click();p.wait_for_function('document.querySelector("video").paused')
    check('reduced-motion-explicit-pause',True)
    reduced.close()
    fallback=browser.new_context(viewport={'width':1536,'height':960});fallback.route('**/*.mp4',lambda r:r.abort())
    p=fallback.new_page();p.goto(base+'/b.html');p.wait_for_function('window.LOGIN_REVIEW_READY');p.wait_for_timeout(800)
    check('video-failure-has-poster-and-form',p.locator('.motion-poster').evaluate('i=>i.complete&&i.naturalWidth>0') and p.locator('[name=username]').is_enabled())
    shot(p,'b-video-failure.png');fallback.close()
    page.goto(base+'/index.html');page.wait_for_selector('.cards');shot(page,'overview.png')
    check('overview-three-working-links',page.locator('.links .primary').count()==3)
    check('overview-thumbnail-proportions',page.locator('.thumb img').evaluate_all('xs=>xs.every(i=>{const r=i.getBoundingClientRect();return Math.abs(r.width/r.height-1.6)<.02&&r.height<400})'))
    context.close();browser.close()
    edge=pw.chromium.launch(channel='msedge',headless=True)
    p=edge.new_page(viewport={'width':1440,'height':900})
    for variant in ['a','b','c']:
        p.goto(base+'/'+variant+'.html');p.wait_for_function('window.LOGIN_REVIEW_READY')
        p.wait_for_function('()=>document.querySelector("video").currentTime>0',timeout=15000)
        check('edge-'+variant+'-video-and-form',p.locator('[name=username]').is_enabled())
    edge.close()

ffmpeg=root.parents[1]/'work/media-deps/imageio_ffmpeg/binaries/ffmpeg-win-x86_64-v9.0.2.exe'
for variant in ['a','b','c']:
    path=root/'assets'/'reference-loop.mp4';data=path.read_bytes()
    check(variant+'-mp4-faststart',0<data.find(b'moov')<data.find(b'mdat'))
    proc=subprocess.run([str(ffmpeg),'-hide_banner','-loglevel','error','-i',str(path),'-f','null','-'],capture_output=True)
    check(variant+'-full-video-decode',proc.returncode==0 and not proc.stderr)
sources=[*root.glob('*.html'),root/'login.css',root/'login.js',root/'reference-provenance.json',root/'source-manifest.json',*root.glob('assets/*.mp4'),*root.glob('assets/*.webp')]
receipt={'date':'2026-12-07','base':base,'passed':len(checks),'failed':0,'checks':checks,'measurements':timings,'measurementLimits':'Warm local static server, desktop headless Chrome; not Internet, device or SLO evidence.','browserCoverage':['Chrome desktop','Edge desktop','Chrome responsive emulation at 390 and 320'],'visualReference':{'htmlSha256':provenance['referenceHtmlSha256'],'embeddedVideoSha256':provenance['embeddedMp4Sha256'],'outputSha256':provenance['outputSha256']},'runtimeWebGL':False,'realAuthentication':False,'supplierCalls':False,'autoplayFallback':True,'publicAppModified':False,'sourceSha256':{str(p.relative_to(root)).replace('\\','/'):hashlib.sha256(p.read_bytes()).hexdigest() for p in sources},'notVerified':['Physical mobile / WeCom browser','Real authentication integration','User visual acceptance']}
(root/'verification.json').write_text(json.dumps(receipt,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps({'passed':len(checks),'failed':0,'runtimeWebGL':False,'videoCount':1},ensure_ascii=False),flush=True)
