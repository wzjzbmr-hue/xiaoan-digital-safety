from pathlib import Path
from playwright.sync_api import sync_playwright
import base64,subprocess,json,time,hashlib

root=Path(__file__).resolve().parents[1]
workspace=root.parents[1]
ffmpeg=workspace/'work/media-deps/imageio_ffmpeg/binaries/ffmpeg-win-x86_64-v9.0.2.exe'
records=[]
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome',headless=True,args=['--enable-unsafe-swiftshader'])
    page=browser.new_page(viewport={'width':1600,'height':900})
    errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    for variant in ['a','b','c']:
        page.goto((root/'art-source.html').as_uri()+'?v='+variant)
        page.wait_for_function('()=>window.LOGIN_ART_READY',timeout=30000)
        page.evaluate('LoginArt.frame(3)')
        webp=page.evaluate("document.querySelector('canvas').toDataURL('image/webp',.92).split(',')[1]")
        (root/'assets'/f'{variant}-poster.webp').write_bytes(base64.b64decode(webp))
        dimensions=page.evaluate('({width:LoginArt.width,height:LoginArt.height})')
        start=time.monotonic();target=root/'assets'/f'{variant}-loop.mp4'
        args=[str(ffmpeg),'-hide_banner','-loglevel','error','-y','-f','image2pipe','-vcodec','png','-framerate','24','-i','pipe:0','-frames:v','864','-an','-c:v','libx264','-preset','fast','-crf','20','-pix_fmt','yuv420p','-profile:v','high','-level','4.0','-g','48','-movflags','+faststart',str(target)]
        with (root/'tools'/f'encode-{variant}.txt').open('wb') as log:
            proc=subprocess.Popen(args,stdin=subprocess.PIPE,stderr=log)
            try:
                for i in range(864):
                    png=base64.b64decode(page.evaluate('t=>LoginArt.frame(t)',3+i/24))
                    proc.stdin.write(png)
                    if i%144==0:print(f'{variant} {i}/864; {time.monotonic()-start:.1f}s',flush=True)
                proc.stdin.close();assert proc.wait(timeout=90)==0
            except BaseException:
                proc.kill();raise
        assert not errors,errors
        seamless=page.evaluate('LoginArt.frame(3)===LoginArt.frame(39)')
        record={'variant':variant,**dimensions,'fps':24,'seconds':36,'frames':864,'codec':'H.264 High / yuv420p','audio':False,'faststart':True,'sourceStartSeconds':3,'sourceSeamless':seamless,'bytes':target.stat().st_size,'sha256':hashlib.sha256(target.read_bytes()).hexdigest(),'exportSeconds':round(time.monotonic()-start,2)}
        assert seamless
        records.append(record)
        (root/'motion-export.json').write_text(json.dumps(records,indent=2),encoding='utf-8')
        print('DONE '+variant+' '+str(record['bytes'])+' bytes',flush=True)
    browser.close()
