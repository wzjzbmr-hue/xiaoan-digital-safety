"""Actual login/device flows; only fault states use explicitly injected failures.
Private credentials/cookies never written to reports or screenshots.
"""
from pathlib import Path
import argparse,json,time
from playwright.sync_api import sync_playwright

parser=argparse.ArgumentParser();parser.add_argument('--url',default='http://127.0.0.1:4426');parser.add_argument('--credentials');parser.add_argument('--out',default='var/login-delivery-20261208/local-browser');parser.add_argument('--channel',default='chrome');args=parser.parse_args()
base=args.url.rstrip('/');out=Path(args.out);out.mkdir(parents=True,exist_ok=True)
credential=json.loads(Path(args.credentials).read_text('utf-8-sig')) if args.credentials else {'username':'tester','password':'Synthetic-test-password-2026'}
results=[]
def check(name,condition,**data):
    results.append({'name':name,'passed':bool(condition),**data});assert condition,name
def sign_in(page):
    page.locator('[name=username]').fill(credential['username']);page.locator('[name=password]').fill(credential['password']);page.get_by_role('button',name='登录工作台').click();page.wait_for_url('**/app/**',timeout=25000);page.wait_for_function('() => window.XIAOAN_APP_READY===true',timeout=25000)
def get_status(page):return page.evaluate("fetch('/api/status',{cache:'no-store'}).then(r=>r.status)")

try:
  with sync_playwright() as p:
    browser=p.chromium.launch(channel=args.channel,headless=True)
    context=browser.new_context(viewport={'width':1600,'height':1000});page=context.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto(base+'/app/#/home');page.wait_for_url('**/login/**');page.wait_for_timeout(1400)
    check('未登录访问工作台转入C版登录页',page.locator('h2').inner_text()=='欢迎回来')
    check('移除预览控件',page.locator('[data-state-picker],.review-bar').count()==0)
    panel=page.locator('.login-panel').bounding_box();art=page.locator('.hero-art').bounding_box();check('桌面图谱在左表单在右',panel['x']>art['x']+art['width']-50)
    page.screenshot(path=str(out/'01-login.png'))
    page.get_by_role('button',name='登录工作台').click();check('空表单定位缺失字段',page.locator('[name=username]').get_attribute('aria-invalid')=='true')
    page.locator('[name=password]').fill('temporary');page.get_by_role('button',name='显示密码',exact=True).click();check('密码显示与隐藏',page.locator('[name=password]').get_attribute('type')=='text');page.get_by_role('button',name='隐藏密码').click();page.locator('[name=password]').clear()
    t0=page.locator('video').evaluate('(v)=>({time:v.currentTime,frames:v.getVideoPlaybackQuality().totalVideoFrames,paused:v.paused})');page.wait_for_timeout(3200);t1=page.locator('video').evaluate('(v)=>({time:v.currentTime,frames:v.getVideoPlaybackQuality().totalVideoFrames,paused:v.paused})')
    check('实际视频持续播放且有新帧',not t1['paused'] and t1['frames']-t0['frames']>25,frames=t1['frames']-t0['frames'])
    page.get_by_role('button',name='暂停动画').click();pause=page.locator('video').evaluate('(v)=>v.currentTime');page.wait_for_timeout(400);check('动画暂停',abs(page.locator('video').evaluate('(v)=>v.currentTime')-pause)<.1);page.get_by_role('button',name='播放动画').click()
    page.locator('[name=username]').fill(credential['username']);page.locator('[name=password]').fill('invalid-synthetic-password');page.get_by_role('button',name='登录工作台').click();page.wait_for_function("() => document.querySelector('[data-form-notice]').textContent.includes('不正确')")
    check('真实错误密码拒绝且保留账号可重试',page.locator('[name=username]').input_value()==credential['username']);page.locator('[name=password]').clear();page.screenshot(path=str(out/'02-invalid.png'))
    def abort_once(route):route.abort()
    page.route('**/api/auth/login',abort_once);page.locator('[name=password]').fill(credential['password']);page.get_by_role('button',name='登录工作台').click();page.wait_for_function("() => document.querySelector('[data-form-notice]').textContent.includes('无法连接')");check('注入网络失败后可重试',page.get_by_role('button',name='登录工作台').is_enabled());page.unroute('**/api/auth/login',abort_once)
    sign_in(page);check('真实登录进入工作台',get_status(page)==200)
    cookies=context.cookies();auth=[c for c in cookies if c['name'].startswith('__Host-xiaoan_')];check('自动登记设备且Cookie安全标志正确',len(auth)==2 and all(c['secure'] and c['httpOnly'] and c['sameSite']=='Strict' for c in auth))
    check('登录后普通页面不初始化人物或麦克风',page.locator('iframe,video,audio').count()==0)
    check('设备凭证不暴露给页面脚本','__Host-xiaoan_' not in page.evaluate('document.cookie'))
    remembered=[c for c in cookies if c['name']!='__Host-xiaoan_session'];context2=browser.new_context(viewport={'width':1600,'height':1000});context2.add_cookies(remembered);page2=context2.new_page();page2.goto(base+'/login/');page2.wait_for_url('**/app/**',timeout=25000);check('只带设备凭证自动免登录',get_status(page2)==200)
    page2.get_by_role('button',name='退出登录 · 忘记此设备').click();page2.wait_for_url('**/login/**');check('主动退出返回登录页',get_status(page2)==401)
    page.reload();page.wait_for_url('**/login/**');check('另一会话中的旧设备及会话同步失效',get_status(page)==401)
    replay=browser.new_context();replay.add_cookies(cookies);rp=replay.new_page();rp.goto(base+'/app/');rp.wait_for_url('**/login/**');check('撤销后旧Cookie重放无效',get_status(rp)==401);replay.close();context2.close()
    mobile=browser.new_context(viewport={'width':390,'height':844},is_mobile=True,device_scale_factor=1,reduced_motion='reduce');mp=mobile.new_page();mp.goto(base+'/login/');mp.wait_for_timeout(700)
    check('移动端无横向溢出',mp.evaluate('document.documentElement.scrollWidth<=innerWidth'))
    check('减少动态默认静态',mp.locator('video').evaluate('(v)=>!v.getAttribute("src")&&v.paused'))
    mp.get_by_role('button',name='播放动画').click();mp.wait_for_function('() => document.querySelector("video").currentTime>0.2');check('减少动态允许主动播放',not mp.locator('video').evaluate('(v)=>v.paused'));mp.screenshot(path=str(out/'03-mobile.png'));mobile.close()
    page.goto(base+'/login/?next=https://example.com/');sign_in(page);check('恶意next不会离站',page.url.startswith(base+'/app/'))
    page.get_by_role('button',name='退出登录 · 忘记此设备').click();page.wait_for_url('**/login/**');check('浏览器无未捕获脚本错误',not errors,errors=errors)
    context.close();browser.close()
finally:
  (out/'report.json').write_text(json.dumps({'date':'2026-12-08','url':base,'channel':args.channel,'checks':results,'passed':sum(x['passed'] for x in results),'total':len(results),'faultInjection':['single login network abort'],'scope':'login and device authentication; no supplier business acceptance'},ensure_ascii=False,indent=2),'utf-8')
print(json.dumps({'passed':sum(x['passed'] for x in results),'total':len(results),'report':str(out/'report.json')},ensure_ascii=False))
