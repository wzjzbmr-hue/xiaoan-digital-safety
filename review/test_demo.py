"""Demo rehearsal: isolated UI cases; synthetic dialogue/ASR, local WAV, injected failures."""
from pathlib import Path
import json,hashlib,sys
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parent
PRIVATE=ROOT.parents[1]/'work/ui-review-20261125'
OUT=PRIVATE/('demo-before' if '--before' in sys.argv else 'demo-captures');OUT.mkdir(exist_ok=True)
R={'kind':'UI rehearsal; no real ASR/RAG/avatar certification; clipboard and device events controlled','cases':[],'screenshots':[],'transitions':[]}
BASE='http://127.0.0.1:4396/'
def shot(p,ident,title):
 path=OUT/(ident+'.png');p.screenshot(path=str(path));R['screenshots'].append({'id':ident,'title':title,'condition':title,'file':path.name,'viewport':p.viewport_size,'view':p.evaluate('document.documentElement.dataset.view'),'phase':p.evaluate('document.documentElement.dataset.phase'),'sha256':hashlib.sha256(path.read_bytes()).hexdigest(),'suite':'demo'})
def ready(p):p.goto(BASE);p.wait_for_function('()=>window.UI_REVIEW_READY')
def voice(p):p.locator('.hero-actions [data-action=voice]').click();p.wait_for_function("()=>document.documentElement.dataset.phase==='listening'")
def case(p,name):p.locator('.review-notice summary').click();p.locator('[data-case='+name+']').click()
def send(p,text,wait=True):
 p.locator('[data-composer] textarea').fill(text);p.locator('[data-composer]').evaluate('(f)=>f.requestSubmit()')
 if wait:p.wait_for_function("()=>document.documentElement.dataset.phase!=='thinking'")
def check(value,message):assert value,message
CASES=[]
def test(ident,title,guard):
 def wrap(fn):CASES.append((ident,title,guard,fn));return fn
 return wrap
@test('C01','静音丢弃未完成语句','临时字幕 → 静音 → 不提交最终句')
def c01(p):
 voice(p);p.locator('[data-action=simulate]').click();p.wait_for_function("()=>Number(document.querySelector('.voice-room').dataset.asrRevision)>0");p.locator('[data-action=mute]').click();p.wait_for_timeout(2400);check(p.locator('.bi-open').count()==0 and p.locator('.message.user').count()==0,'Muted partial must not open BI or submit a question')
@test('C02','切换设备废弃旧语句','临时识别 → 选择新设备 → 不提交旧麦克风语句')
def c02(p):
 voice(p);p.locator('[data-action=simulate]').click();p.locator('.input-settings summary').click();p.locator('select').select_option(label='Realtek 麦克风阵列');p.wait_for_timeout(2400);check(p.locator('.bi-open').count()==0,'Device change must invalidate unfinished recognition')
@test('C03','连续点识别只提交一遍','连续点击识别 → 一个最终句、一次打开回执')
def c03(p):
 voice(p);p.locator('[data-action=simulate]').evaluate('(b)=>{b.click();b.click()}');p.wait_for_timeout(2800);check(p.locator('.message.user').count()==1,'Repeated recognition start must not duplicate final submissions')
@test('C04','打断保留静音','静音 → 打断 → 麦克风仍静音')
def c04(p):
 voice(p);p.locator('[data-action=mute]').click();send(p,'请解释工作负责人职责',False);p.locator('[data-action=interrupt]').click();check('取消静音' in p.locator('[data-action=mute]').inner_text(),'Interrupt must not unmute the microphone')
@test('C05','拒权时文字可问且不假装收音','权限拒绝 → 文字回答完成 → 仍显示拒权')
def c05(p):
 voice(p);case(p,'permission');send(p,'工作负责人有哪些职责？');check('权限' in p.locator('[data-input-state]').inner_text() and p.locator('[data-action=retry-input]').is_visible(),'Text answer must not clear denied microphone state')
@test('C06','语音控制命令不恢复为草稿','文字打开BI → 结束语音 → 草稿为空')
def c06(p):
 voice(p);send(p,'打开BI看板');p.locator('[data-action=end]').click();check(p.locator('textarea').input_value()=='','Submitted BI command must not return as a draft')
@test('C07','从看板继续语音分析','普通BI → 进入语音分析 → 同一看板保持打开')
def c07(p):
 p.locator('.feature-card[data-action=bi]').click();p.frame_locator('iframe').locator('#grid .ucard').first.wait_for();p.locator('[data-action=voice]').last.click();p.wait_for_function("()=>document.documentElement.dataset.phase==='listening'");check(p.locator('.bi-open').count()==1,'Voice analysis entry must retain the current BI view')
@test('C08','原文抽屉隔离背景操作','打开引用 → 背景inert → Escape恢复来源焦点')
def c08(p):
 p.locator('.starters button').first.click();p.wait_for_selector('.source-chip');p.locator('.source-chip').first.click();check(p.evaluate('document.querySelector("#app").inert'),'Modal must make the background inert');p.keyboard.press('Escape');check(p.evaluate('document.activeElement.classList.contains("source-chip")'),'Source focus must restore')
@test('C09','复制产生真实文字','点击复制 → 剪贴板适配器收到本条文字')
def c09(p):
 p.locator('.starters button').first.click();p.wait_for_selector('.source-chip');p.locator('[data-action=copy]').last.click();p.wait_for_timeout(100);check(p.evaluate("window.__copied?.includes('作业前')"),'Copy must call the clipboard rather than show a placeholder toast')
@test('C10','文字回答可以立即停止','发送问题 → 停止回答 → 无迟到新增文字')
def c10(p):
 p.locator('.hero-actions [data-action=chat]').click();send(p,'这份规程要求核对什么？',False);stop=p.locator('.composer [data-action=stop-reply]');check(stop.is_visible(),'Streaming text needs a stop control');stop.click();text=p.locator('[data-message-text]').last.inner_text();p.wait_for_timeout(1100);check(text==p.locator('[data-message-text]').last.inner_text(),'Cancelled text must not continue')
@test('C11','离开后迟到播放错误不污染页面','延迟播放失败 → 返回HOME → 不变成播放错误页')
def c11(p):
 voice(p);p.evaluate("()=>{HTMLMediaElement.prototype.play=function(){return new Promise((_,reject)=>setTimeout(()=>reject(new Error('controlled late rejection')),300))}}");case(p,'speaking');p.locator('.call-brand').click();p.wait_for_timeout(650);check(p.evaluate("document.documentElement.dataset.view==='home'&&document.documentElement.dataset.phase==='ready'"),'Late playback rejection must not change the departed view');check(p.evaluate('window.__reviewAudio.created===window.__reviewAudio.closed'),'Audio resources must close once')
@test('C12','新问题立即停止旧播报','正在播报 → 新问题 → 关闭旧音频输出')
def c12(p):
 voice(p);case(p,'speaking');p.wait_for_function('()=>Number(document.documentElement.dataset.actualRms)>.01');send(p,'新的问题，请解释工作负责人职责',False);check(p.evaluate('window.__reviewAudio.created===window.__reviewAudio.closed'),'New question must interrupt old audio')
@test('C13','HOME与语音保留未发送草稿','输入草稿 → HOME → 语音 → 结束 → 原草稿仍在')
def c13(p):
 p.locator('.hero-actions [data-action=chat]').click();p.locator('textarea').fill('尚未发送的工作票问题');p.locator('.nav [data-action=home]').click();voice(p);p.locator('[data-action=end]').click();check(p.locator('textarea').input_value()=='尚未发送的工作票问题','Draft must survive navigation')
@test('C14','新消息可见且阅读旧消息不被拉走','多轮对话 → 新提问可见 → 阅读顶部 → 增量不拉回')
def c14(p):
 p.set_viewport_size({'width':390,'height':844});p.locator('.hero-actions [data-action=chat]').click()
 for i in range(5):send(p,'第'+str(i)+'个安全核对问题')
 send(p,'这是刚发送的新问题',False);last=p.locator('.message.user').last.bounding_box();box=p.locator('.chat-page .messages').bounding_box();check(last['y']>=box['y'] and last['y']<box['y']+box['height'],'New user question must be brought into view');p.locator('.messages').evaluate('(n)=>n.scrollTop=0');p.wait_for_timeout(1300);check(p.locator('.messages').evaluate('(n)=>n.scrollTop')<10,'Reading older messages must not be pulled down')
@test('C15','静音时更换设备不自动开麦','静音 → 切换输入 → 保留静音及选择')
def c15(p):
 voice(p);p.locator('[data-action=mute]').click();p.locator('.input-settings summary').click();p.locator('select').select_option(label='Realtek 麦克风阵列');check('取消静音' in p.locator('[data-action=mute]').inner_text() and 'Realtek' in p.locator('[data-device-label]').inner_text(),'Device selection must preserve mute')
@test('C16','挂断废弃待提交的语句','临时字幕 → 挂断 → 无后台打开BI或问答')
def c16(p):
 voice(p);p.locator('[data-action=simulate]').click();p.locator('[data-action=end]').click();p.wait_for_timeout(2500);check(p.locator('.voice-room').count()==0 and p.locator('.message.user').count()==0,'Hangup must invalidate pending recognition')
@test('C17','中文输入法回车不误发送','组合输入回车/Shift+Enter → 保留草稿不提交')
def c17(p):
 p.locator('.hero-actions [data-action=chat]').click();p.locator('textarea').fill('输入法正在选字');p.locator('textarea').dispatch_event('keydown',{'key':'Enter','code':'Enter','isComposing':True,'keyCode':229,'bubbles':True});check(p.locator('.message.user').count()==0,'IME Enter must not submit');p.locator('textarea').press('Shift+Enter');check(p.locator('.message.user').count()==0 and '\n' in p.locator('textarea').input_value(),'Shift Enter inserts a line break')
@test('C18','浏览器后退前进不隐式重拨','语音 → 后退 → 前进 → 不重建通话')
def c18(p):
 p.locator('.hero-actions [data-action=chat]').click();p.locator('.top-actions [data-action=voice]').click();p.wait_for_function("()=>document.documentElement.dataset.phase==='listening'");p.go_back();p.wait_for_selector('.chat-page');p.go_forward();p.wait_for_timeout(250);check(p.locator('.voice-room').count()==0,'Forward navigation must not start a paid voice session')
@test('C19','直接链接只恢复非媒体页面','直接访问chat链接 → 文字页；voice链接 → HOME')
def c19(p):
 p.goto(BASE+'?deep=chat#/chat');p.wait_for_function('()=>window.UI_REVIEW_READY');check(p.locator('.chat-page').count()==1,'Chat deep link must open chat');p.goto(BASE+'?deep=voice#/voice');p.wait_for_function('()=>window.UI_REVIEW_READY');check(p.locator('.voice-room').count()==0 and p.url.endswith('#/home'),'Voice deep link requires explicit entry and canonical HOME route')
@test('C20','小屏横屏关键操作可达','横屏/320px → 挂断、聊天输入、语音条不重叠遮挡')
def c20(p):
 voice(p)
 for w,h in [(844,390),(320,640),(768,1024)]:
  p.set_viewport_size({'width':w,'height':h});p.wait_for_timeout(100);check(p.evaluate('document.documentElement.scrollWidth<=innerWidth'),'No horizontal page overflow');end=p.locator('[data-action=end]').bounding_box();dock=p.locator('.voice-dock').bounding_box();check(end['y']>=0 and end['y']+end['height']<=h,'Hangup must remain in viewport');check(dock['y']>=0 and dock['y']+dock['height']<=h,'Input bar must remain in viewport')
@test('C21','空语音返回后正常打开BI','进入语音未打开BI → 结束 → 普通BI真实加载')
def c21(p):
 voice(p);p.locator('[data-action=end]').click();p.locator('.nav [data-action=bi]').click();p.frame_locator('[data-board-frame]').locator('#grid .ucard').first.wait_for();p.wait_for_function("()=>document.documentElement.dataset.boardStatus==='ready'");check(p.evaluate("document.documentElement.dataset.boardStatus==='ready'"),'Previously empty iframe must load BI')
@test('C22','从看板进入语音保留筛选','选择月份 → 进入语音 → 原看板实例及月份保持')
def c22(p):
 p.locator('.feature-card[data-action=bi]').click();f=p.frame_locator('[data-board-frame]');f.locator('#grid .ucard').first.wait_for();f.locator('.ntab[data-p=mon]').click();f.locator('#months .mbtn').nth(2).click();month=f.locator('#months .mbtn.on').get_attribute('data-m');p.locator('[data-board-frame]').evaluate('(f)=>f.contentWindow.__rehearsalMarker="kept"');p.locator('[data-action=voice]').last.click();p.wait_for_function("()=>document.documentElement.dataset.phase==='listening'");check(p.locator('.bi-open').is_visible()and p.frame_locator('[data-board-frame]').locator('#months .mbtn.on').get_attribute('data-m')==month,'Selected month must remain');check(p.locator('[data-board-frame]').evaluate('(f)=>f.contentWindow.__rehearsalMarker')=='kept','BI document must not reload')
@test('C23','人物连接时输入独立可用','人物尚未就绪 → 文字控制BI → 最终连接完成')
def c23(p):
 p.locator('.hero-actions [data-action=voice]').click();send(p,'打开BI看板');check(p.locator('.bi-open').count()==1 and p.locator('.message.user').count()==1,'BI must not depend on avatar connection');p.wait_for_timeout(1450);check(p.locator('.bi-open').count()==1,'Late avatar connection must not close BI')
@test('C24','播放失败不阻止文字并可重试','声音错误 → 文字提问 → 错误仍明确 → 重试实际音频')
def c24(p):
 voice(p);case(p,'audio-error');send(p,'工作前应核对哪些信息？');check('不可用'in p.locator('[data-call-status]').inner_text(),'Text completion must not falsely recover failed audio');p.locator('.stage-copy [data-action=play]').click();p.wait_for_function('()=>Number(document.documentElement.dataset.actualRms)>.01');check(p.locator('[data-action=simulate]').is_enabled(),'Audio recovery must not lock input')
@test('C25','复制失败有真实反馈','剪贴板拒绝 → 明确失败 → 不谎称复制成功')
def c25(p):
 p.locator('.starters button').first.click();p.wait_for_selector('.source-chip');p.evaluate("()=>{navigator.clipboard.writeText=async()=>{throw new Error('controlled clipboard denial')}}");p.locator('[data-action=copy]').last.click();p.wait_for_function("()=>document.querySelector('#notice').textContent.includes('复制失败')");check(p.evaluate('window.__copied===null'),'Failed clipboard must not claim a copied value')
@test('C26','播报中阅读依据并恢复焦点','实际合成音频 → 打开原文 → 焦点留在抽屉 → 返回通话')
def c26(p):
 p.locator('.starters button').first.click();p.wait_for_selector('.source-chip');p.locator('.top-actions [data-action=voice]').click();p.wait_for_function("()=>document.documentElement.dataset.phase==='listening'");case(p,'speaking');p.wait_for_function('()=>Number(document.documentElement.dataset.actualRms)>.01');p.locator('.source-chip').first.click();p.keyboard.press('Tab');check(p.evaluate('document.querySelector("[role=dialog]").contains(document.activeElement)'),'Tab must remain in dialog');p.wait_for_timeout(500);check(p.locator('[role=dialog]').count()==1 and p.evaluate('window.__reviewAudio.created>window.__reviewAudio.closed'),'Reading citation must not hang up audio');p.keyboard.press('Escape');check(p.evaluate('document.activeElement.classList.contains("source-chip")'),'Close must restore the actual source button')
@test('C27','用户文字不解释为HTML','含HTML文本 → 纯文本气泡 → 不执行脚本')
def c27(p):
 p.locator('.hero-actions [data-action=chat]').click();send(p,'<img src=x onerror="window.__injected=1">');check(p.locator('.message.user img').count()==0 and p.evaluate('window.__injected===undefined'),'User content must be escaped')
@test('C28','空提交及双回车不重复问','空白 → 不提交；连续提交 → 仅一个用户问题')
def c28(p):
 p.locator('.hero-actions [data-action=chat]').click();send(p,'   ',False);check(p.locator('.message.user').count()==0,'Whitespace must not create a turn');p.locator('textarea').fill('工作前核对要求');p.locator('[data-composer]').evaluate('(f)=>{f.requestSubmit();f.requestSubmit()}');p.wait_for_timeout(1400);check(p.locator('.message.user').count()==1,'Rapid submit must not duplicate the turn')
@test('C29','键盘高度变化后输入可达','390×480模拟软键盘空间 → 输入、发送、挂断不在视口外')
def c29(p):
 voice(p);p.set_viewport_size({'width':390,'height':480});p.locator('textarea').focus();p.wait_for_timeout(100)
 for selector in ['[data-action=end]','.voice-chat textarea','.voice-dock']:
  box=p.locator(selector).bounding_box();check(box['y']>=0 and box['y']+box['height']<=480,'Control must stay inside the shortened viewport: '+selector)
@test('C30','看板网络失败和重试','中断看板请求 → 明确失败 → 重试 → 原数据加载成功')
def c30(p):
 p.route('**/reference/board/dashboard.html*',lambda route:route.abort());p.locator('.feature-card[data-action=bi]').click();p.wait_for_function("()=>document.documentElement.dataset.boardStatus==='error'",timeout=11000);check(p.locator('[data-action=retry-board]').is_visible(),'Failed BI needs retry');shot(p,'C30E','看板网络失败与重试入口');p.unroute('**/reference/board/dashboard.html*');p.locator('[data-action=retry-board]').click();p.wait_for_function("()=>document.documentElement.dataset.boardStatus==='ready'",timeout=11000);check(p.frame_locator('[data-board-frame]').locator('#grid .ucard').count()>0,'Retry must load the actual original board')
@test('C31','停止和操作回执不生成推荐问题','停止空回答/BI操作回执 → 不提供伪建议')
def c31(p):
 p.locator('.hero-actions [data-action=chat]').click();send(p,'请解释工作前核对要求',False);p.locator('.stop-reply').click();check(p.locator('.suggestions').count()==0,'Stopped answer must not pretend to generate suggestions');check(p.locator('.partial-state').inner_text()=='已停止' and p.locator('[data-action=copy]').count()==0,'Empty stopped reply must not claim saved text or offer an empty copy');p.locator('.top-actions [data-action=voice]').click();p.wait_for_function("()=>document.documentElement.dataset.phase==='listening'");send(p,'打开BI看板');check(p.locator('.suggestions').count()==0,'A control receipt is not a normal knowledge answer')
@test('C32','连接中挂断和重新进入无旧回调','第一次连接中挂断 → 再次进入 → 仅等待新连接')
def c32(p):
 p.locator('.hero-actions [data-action=voice]').click();p.locator('[data-action=end]').click();p.wait_for_timeout(500);p.locator('.top-actions [data-action=voice]').click();p.wait_for_timeout(800);check(p.evaluate("document.documentElement.dataset.phase==='connecting'"),'Old connection timer must not mark a new call ready early');p.wait_for_function("()=>document.documentElement.dataset.phase==='listening'")
@test('C33','连续播放只保留新的声音','首个播放迟到失败 → 第二次实际播放 → 旧失败不影响新播放')
def c33(p):
 voice(p);p.evaluate("()=>{const original=HTMLMediaElement.prototype.play;let count=0;HTMLMediaElement.prototype.play=function(){if(++count===1)return new Promise((_,reject)=>setTimeout(()=>reject(new Error('controlled obsolete playback')),500));return original.call(this)}}");case(p,'speaking');p.wait_for_timeout(70);case(p,'speaking');p.wait_for_function('()=>Number(document.documentElement.dataset.actualRms)>.01');p.wait_for_timeout(600);check(p.evaluate("document.documentElement.dataset.phase==='speaking'&&window.__reviewAudio.created-window.__reviewAudio.closed===1"),'Only the latest output may remain active')
@test('C34','开始说话即停止旧回答并显示反馈','旧回答增量中 → 识别开始 → 旧回答显示已停止')
def c34(p):
 voice(p);send(p,'请说明作业前核对事项',False);p.wait_for_function("()=>document.querySelector('[data-message-text]').textContent.includes('作业前')");p.locator('[data-action=simulate]').click();check(p.locator('.partial-state').count()==1,'Barge-in must show that the old answer stopped');p.locator('[data-action=mute]').click();p.wait_for_timeout(2300);check(p.locator('.message.user').count()==1,'Cancelled new speech must not submit a hidden extra question')
@test('C35','通话时长真实递增并重置','进入语音 → 时长递增 → 结束后重新进入从零开始')
def c35(p):
 voice(p);before=p.locator('.clock').inner_text();p.wait_for_timeout(1150);after=p.locator('.clock').inner_text();check(before!=after,'Call timer must advance');p.locator('[data-action=end]').click();p.locator('.top-actions [data-action=voice]').click();check(p.locator('.clock').inner_text()=='00:00','New call must not inherit previous duration')
@test('C36','看板中可恢复播放失败','语音BI内声音失败 → 不离开看板即可重试')
def c36(p):
 voice(p);p.locator('[data-action=bi]').click();case(p,'audio-error');retry=p.locator('.input-recovery [data-action=play]');check(retry.is_visible(),'BI must expose an audio recovery action');shot(p,'C36E','看板内声音失败与重试入口');retry.click();p.wait_for_function('()=>Number(document.documentElement.dataset.actualRms)>.01');check(p.locator('.bi-open').count()==1,'Audio retry must keep BI open')
@test('C37','看板中可恢复麦克风拒权','语音BI内麦克风拒权 → 重试可见 → 保留看板和会话')
def c37(p):
 voice(p);p.set_viewport_size({'width':390,'height':844});p.locator('[data-action=bi]').click();case(p,'permission');retry=p.locator('.input-recovery [data-action=retry-input]');check(retry.is_visible(),'BI must expose input recovery without closing board');h=p.locator('.voice-chat .empty-chat h1').bounding_box();history=p.locator('.voice-chat .messages').bounding_box();check(h['y']>=history['y'] and h['y']+h['height']<=history['y']+history['height'],'Empty conversation title must not be clipped');shot(p,'C37E','看板内麦克风拒权与重试入口');box=retry.bounding_box();check(box['y']>=0 and box['y']+box['height']<=844,'Retry input must stay inside mobile viewport');retry.click();check('权限'not in p.locator('[data-input-state]').inner_text()and p.locator('.bi-open').count()==1,'Explicit retry must preserve BI and clear only the input fault')
@test('C38','声音准备中也可以打断','播放准备未完成 → 打断可用 → 释放输出回到聆听')
def c38(p):
 voice(p);p.evaluate("()=>{HTMLMediaElement.prototype.play=()=>new Promise(()=>{})}");case(p,'speaking');p.wait_for_function("()=>document.documentElement.dataset.phase==='audio-starting'");shot(p,'C38P','声音准备中可打断');check(p.locator('[data-action=interrupt]').is_enabled(),'Pending playback must be cancellable');p.locator('[data-action=interrupt]').click();check(p.evaluate("document.documentElement.dataset.phase==='listening'&&window.__reviewAudio.created===window.__reviewAudio.closed"),'Pending output must release immediately')
@test('C39','声音准备超时有恢复入口','播放准备一直未完成 → 8秒上限 → 失败提示且输入仍可用')
def c39(p):
 voice(p);p.clock.install();p.evaluate("()=>{HTMLMediaElement.prototype.play=()=>new Promise(()=>{})}");case(p,'speaking');p.clock.fast_forward(8500);p.wait_for_function("()=>document.documentElement.dataset.phase==='audio-error'");check(p.locator('.stage-copy [data-action=play]').is_visible()and p.locator('[data-action=simulate]').is_enabled(),'Timeout must expose retry and retain input');check(p.evaluate('window.__reviewAudio.created===window.__reviewAudio.closed'),'Timed out audio must close')
with sync_playwright()as pw:
 b=pw.chromium.launch(channel='chrome',headless=True)
 for ident,title,guard,fn in CASES:
  c=b.new_context(viewport={'width':1440,'height':960},record_video_dir=str(OUT/'video'),record_video_size={'width':1440,'height':960});c.add_init_script("window.__copied=null;Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.__copied=text}}});window.__reviewAudio={created:0,closed:0};const A=window.AudioContext;window.AudioContext=class extends A{constructor(...a){super(...a);window.__reviewAudio.created++}close(){window.__reviewAudio.closed++;return super.close()}};")
  p=c.new_page();p.set_default_timeout(8000);errors=[];p.on('pageerror',lambda e:errors.append(str(e)));entry={'id':ident,'title':title,'guard':guard,'pass':False}
  try:ready(p);fn(p);check(not errors,'No browser script errors');entry['pass']=True
  except Exception as exc:entry['failure']=type(exc).__name__+': '+str(exc)
  finally:
   entry['pageErrors']=errors;shot(p,ident,title);entry['video']=Path(p.video.path()).name;c.close();R['cases'].append(entry);print(json.dumps({'id':ident,'pass':entry['pass'],'failure':entry.get('failure')},ensure_ascii=True),flush=True)
 b.close()
R['status']='PASS'if all(x['pass']for x in R['cases'])else'FAIL';R['assertions']=[{'name':x['id']+' '+x['title'],'pass':x['pass']}for x in R['cases']]
R['sourceSnapshot']={n:hashlib.sha256((ROOT/n).read_bytes()).hexdigest()for n in ['review.mjs','orb.mjs','review.css','index.html','serve.py','visual-tokens.css','concept-scene.svg','test_demo.py','board-theme.css','board-presentation.mjs']}
(OUT/'result.json').write_text(json.dumps(R,ensure_ascii=False,indent=2)+'\n',encoding='utf-8',newline='\n')
print(json.dumps({'status':R['status'],'passed':sum(x['pass']for x in R['cases']),'cases':len(R['cases'])}))
if R['status']!='PASS':raise SystemExit(1)
