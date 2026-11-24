from pathlib import Path
import json,time,hashlib
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parent
OUT=ROOT.parents[1]/'work/ui-review-20261125/captures'
OUT.mkdir(parents=True,exist_ok=True)
result={'kind':'clickable UI design review, synthetic dialogue; no real ASR/RAG/avatar/BI-model certification','assertions':[],'screenshots':[],'errors':[],'requests':[]}
def check(name,value):result['assertions'].append({'name':name,'pass':bool(value)});assert value,name
def shot(page,ident,title,condition):
 page.screenshot(path=str(OUT/(ident+'.png')));result['screenshots'].append({'id':ident,'title':title,'condition':condition,'file':ident+'.png','viewport':page.viewport_size,'view':page.evaluate('document.documentElement.dataset.view'),'phase':page.evaluate('document.documentElement.dataset.phase'),'sha256':hashlib.sha256((OUT/(ident+'.png')).read_bytes()).hexdigest()})
def ready(p):p.wait_for_function('()=>window.UI_REVIEW_READY')
def scenario(p,name):
 p.locator('.review-notice summary').click();p.locator('[data-case='+name+']').click()
def ask(p,text):p.locator('[data-composer] textarea').fill(text);p.locator('[data-composer]').evaluate('(form)=>form.requestSubmit()');p.wait_for_function("()=>document.documentElement.dataset.phase!=='thinking'")
with sync_playwright()as pw:
 browser=pw.chromium.launch(channel='chrome',headless=True)
 context=browser.new_context(viewport={'width':1440,'height':960},record_video_dir=str(OUT/'video'),record_video_size={'width':1440,'height':960})
 context.add_init_script("window.__reviewAudio={created:0,closed:0};const A=window.AudioContext;window.AudioContext=class extends A{constructor(...a){super(...a);window.__reviewAudio.created++}close(){window.__reviewAudio.closed++;return super.close()}};")
 p=context.new_page();p.on('pageerror',lambda e:result['errors'].append(str(e)));p.on('request',lambda r:result['requests'].append(r.url))
 try:
  p.goto('http://127.0.0.1:4396/');ready(p);p.wait_for_timeout(200);shot(p,'D00','首页','首次进入；未点击语音')
  check('首页采用闪电形象且保留小安名称',p.locator('.home-orb .orb-glyph svg path').count()==1 and p.locator('.orb-glyph').inner_text()=='' and '小安' in p.locator('[data-orb]').get_attribute('aria-label'))
  check('共享视觉样式及空间背景加载成功',p.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--ui-blue').trim()==='#2364ff'&&getComputedStyle(document.querySelector('.shell')).backgroundImage.includes('concept-scene.svg')"))
  check('首页只有语音主按钮重点且无媒体框',p.locator('.hero-actions .primary').inner_text()=='开始语音对话'and p.locator('.human-preview,iframe').count()==0)
  p.locator('.starters [data-action=question]').first.click();p.wait_for_selector('.source-chip');shot(p,'D01','文字问答','点击冷启动问题，当前会话生成合成UI答复')
  check('正常结果恰好三个可点建议',p.locator('.suggestions button').count()==3)
  p.locator('.source-chip').first.click();p.wait_for_selector('[role=dialog]');p.locator('.parent-context summary').click();shot(p,'D02','引用原文与父片段','点击引用，逐字高亮完整合成依据；展开父片段')
  check('完整依据标红且父片段可展开',p.locator('mark').inner_text().startswith('作业前')and p.locator('.parent-context').get_attribute('open')is not None)
  p.keyboard.press('Escape');check('关闭原文恢复来源入口焦点',p.evaluate("document.activeElement.classList.contains('source-chip')"))
  p.locator('[data-action=document]').first.click();ask(p,'这份资料还要求核对哪些信息？');p.wait_for_selector('.source-chip');shot(p,'D03','文档持续上下文','添加资料后再次提问，无独立追问模式')
  check('资料持续留在同会话',p.locator('.document-tag').count()==1 and p.locator('.message.user').count()==2)
  p.locator('.top-actions [data-action=voice]').click();shot(p,'V00','语音连接中','一次明确进入；人物待连接显示轨道占位')
  p.wait_for_function("()=>document.documentElement.dataset.phase==='listening'");shot(p,'V01','人物语音与常驻历史','人物就绪预演，原历史与资料保留，无二次拨打')
  check('进入语音保留原消息',p.locator('.voice-chat .message.user').count()==2)
  p.locator('[data-action=simulate]').click();p.wait_for_function("()=>document.querySelector('[data-asr]').textContent.includes('B爱')");shot(p,'V02','实时临时字幕','第一版临时识别，请打开B爱')
  p.wait_for_function("()=>document.querySelector('[data-asr]').textContent.includes('BI看板')");shot(p,'V03','修订后的字幕','同一句修订为请打开BI看板，尚未另建会话')
  p.wait_for_selector('.bi-open');p.frame_locator('[data-board-frame]').locator('body').wait_for();p.wait_for_function("()=>document.documentElement.dataset.boardStatus==='ready'");p.wait_for_timeout(350);shot(p,'V04','语音内BI与人物小窗','最终打开意图：同一会话保留语音条及人物小窗')
  check('语音BI保留聊天、识别和人物区域',p.locator('.voice-chat').is_visible()and p.locator('[data-asr]').is_visible()and p.locator('.bi-open .stage').is_visible())
  ask(p,'分析当前看板');p.wait_for_selector('.voice-chat .context-chart');shot(p,'V08','语音内图表结果','当前会话问看板，图表在极简历史内展示；合成结果标识常显');check('语音历史可展示完整图表',p.locator('.voice-chat .context-chart').is_visible());
  count=p.locator('.message.user').count();ask(p,'退出看板');check('语音退出看板不退出通话',p.locator('.voice-room').count()==1 and p.locator('.bi-open').count()==0 and p.locator('.message.user').count()>count)
  scenario(p,'fallback');shot(p,'V05','独立虚拟形象','渲染不支持或人物失败但音频可用的目标降级状态预演')
  check('语音替代形象同步采用闪电',p.locator('.stage .orb-glyph svg path').count()==1 and p.locator('.stage .orb-glyph').inner_text()=='')
  check('替代形象无虚假LIVE提示','LIVE'not in p.locator('.voice-room').inner_text()and p.locator('.stage.human').count()==0)
  scenario(p,'speaking');p.wait_for_function("()=>Number(document.documentElement.dataset.actualRms)>.01",timeout=20000);shot(p,'V06','真实音频驱动球体呼吸','同源合成音频实际播放，RMS使球体平滑呼吸，椭圆轨道不变形')
  samples=p.evaluate("""async()=>{const a=[];for(let i=0;i<12;i++){const orb=document.querySelector('.stage [data-orb]');a.push([Number(document.documentElement.dataset.actualRms||0),Number(orb.dataset.breathScale),Number(orb.dataset.breathHz)]);await new Promise(r=>setTimeout(r,100));}return a;}""")
  peaks=[a[0]for a in samples];scales=[a[1]for a in samples];rates=[a[2]for a in samples]
  check('音波来自实际播放而非随机动画',max(peaks)>.01 and len(set(peaks))>5)
  check('球体呼吸幅度克制且跟随实际声音变化',max(scales)>1.001 and max(scales)<=1.1 and len(set(scales))>5)
  check('呼吸频率平滑受限且随声音变化',len([r for r in rates if r>0])>2 and all(r==0 or .65<=r<=1.55 for r in rates) and len(set(rates))>2)
  if p.locator('[data-action=interrupt]').is_disabled():
   scenario(p,'speaking');p.wait_for_function("()=>Number(document.documentElement.dataset.actualRms)>.01");p.locator('[data-action=interrupt]').wait_for(state='visible')
  p.locator('[data-action=interrupt]').click();p.wait_for_timeout(150);shot(p,'V07','中断与文字保留','点击打断，释放本地输出并归零音波')
  check('停止声音立即归零且只有一路输出',p.evaluate("Number(document.querySelector('[data-orb]').dataset.outputRms)===0&&window.__reviewAudio.created===window.__reviewAudio.closed&&Number(document.querySelector('[data-orb]').dataset.breathScale)===1"))
  scenario(p,'permission');shot(p,'E00','麦克风权限未开放','拒权状态预演；不显示正在聆听，提供重试/文字入口')
  check('未授权不假装正在聆听','权限未开放'in p.locator('[data-input-state]').inner_text()and p.locator('[data-action=retry-input]').is_visible());p.locator('[data-action=retry-input]').click()
  scenario(p,'audio-error');shot(p,'E01','不支持声音播放','音频能力不可用状态预演，保留文字与重试入口')
  check('无声音时有明确状态','声音播放不可用'in p.locator('[data-call-status]').inner_text()and p.locator('.stage-copy [data-action=play]').is_visible())
  p.locator('[data-action=end]').click();shot(p,'D04','结束语音回问答','结束只释放媒体，消息与资料继续保留')
  check('结束后返回文字页，无语音舞台',p.locator('.voice-room').count()==0 and p.locator('.document-tag').count()==1)
  p.locator('.nav [data-action=bi]').click();p.frame_locator('.plain-bi iframe').locator('body').wait_for();p.wait_for_function("()=>document.documentElement.dataset.boardStatus==='ready'");p.wait_for_timeout(400);shot(p,'D05','普通BI无人物','普通导航打开用户提供的看板，不启动数字人')
  check('普通BI不出现人物或轨道语音舞台',p.locator('.voice-room,[data-orb]').count()==0)
  p.locator('[data-action=analyze-bi]').click();p.wait_for_selector('.context-chart');shot(p,'D06','图表结果的历史展示','分析结果展示预演；合成图表标识与本轮一起保留')
  p.locator('.nav [data-action=home]').click();p.locator('.feature-card[data-action=image]').click();p.wait_for_selector('.risk-box');p.wait_for_function("()=>document.documentElement.dataset.phase!=='thinking'");shot(p,'D07','图片风险标注展示','图片识别案例的UI预演，半透明红框；并非本轮真实识别结果')
  check('标注与描述半透明且最多五项',p.locator('.risk-box').count()<=5 and '风险标注'in p.locator('[data-message-text]').last.inner_text())
  p.set_viewport_size({'width':390,'height':844});p.locator('.mobile-nav [data-action=home]').click();shot(p,'M00','手机首页','390px响应式导航与语音主入口')
  check('手机首页无横向溢出',p.evaluate('document.documentElement.scrollWidth<=innerWidth'))
  p.locator('.hero-actions [data-action=voice]').click();p.wait_for_function("()=>document.documentElement.dataset.phase==='listening'");shot(p,'M01','手机语音与极简历史','同屏显示人物/历史/实时语音条')
  check('手机语音历史与语音条均在视口',p.locator('.voice-chat').bounding_box()['y']>0 and p.locator('.voice-dock').bounding_box()['y']+p.locator('.voice-dock').bounding_box()['height']<=844)
  p.locator('.input-settings summary').click();p.locator('select[aria-label="麦克风输入设备"]').select_option(label='Realtek 麦克风阵列');shot(p,'M02','手机麦克风选择','展开输入设置并选择设备；本设计不采集硬件')
  check('设备选项选择反馈清楚','Realtek'in p.locator('[data-device-label]').inner_text())
  p.locator('[data-action=bi]').click();p.wait_for_selector('.bi-open');p.frame_locator('[data-board-frame]').locator('body').wait_for();p.wait_for_function("()=>document.documentElement.dataset.boardStatus==='ready'");p.wait_for_timeout(400);shot(p,'M03','手机语音内BI','看板、脸部小窗、历史与语音条同屏')
  check('手机BI不横向溢出且小窗可见',p.evaluate('document.documentElement.scrollWidth<=innerWidth')and p.locator('.bi-open .stage').is_visible())
  p.locator('[data-action=close-bi]').click();p.locator('.voice-chat .source-chip').last.click();shot(p,'M04','手机原文详情','手机常驻历史中打开原文，不退出通话');p.keyboard.press('Escape')
  p.locator('[data-action=mute]').click();revision=p.locator('.voice-room').get_attribute('data-asr-revision');p.locator('[data-action=simulate]').evaluate('(b)=>b.click()');p.wait_for_timeout(600);shot(p,'M05','手机静音','静音阻断输入，不清理消息')
  check('静音不提交新识别',p.locator('.voice-room').get_attribute('data-asr-revision')==revision)
  scenario(p,'fallback');shot(p,'M06','手机替代形象与静音','云渲染不支持的UI预演，闪电轨道仍保留；输入静音明确反馈');check('手机替代形象可见且静音反馈一致',p.locator('.stage .orb-glyph').is_visible()and '静音'in p.locator('[data-stage-title]').inner_text());
  p.locator('[data-action=end]').click();check('结束后无活动音频',p.evaluate('window.__reviewAudio.created===window.__reviewAudio.closed'))
  p.emulate_media(reduced_motion='reduce');p.locator('.mobile-nav [data-action=home]').click();p.wait_for_timeout(300);frame=p.locator('[data-orb]').get_attribute('data-frame');p.wait_for_timeout(300);check('减少动态偏好停止持续动画',p.locator('[data-orb]').get_attribute('data-frame')==frame)
  check('无云模型/音视频请求',all(u.startswith('http://127.0.0.1:4396/')or u.startswith('data:')for u in result['requests']))
  check('浏览器无脚本异常',not result['errors']);result['status']='PASS'
 except Exception as exc:result['status']='FAIL';result['errors'].append(type(exc).__name__+': '+str(exc));p.screenshot(path=str(OUT/'failure.png'))
 finally:
  context.close();browser.close();result['sourceSnapshot']={p.name:hashlib.sha256(p.read_bytes()).hexdigest()for p in ROOT.iterdir()if p.name in ['review.mjs','orb.mjs','review.css','index.html','serve.py','test_review.py','board-theme.css','board-presentation.mjs','visual-tokens.css','concept-scene.svg']};(OUT/'result.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8',newline='\n');print(json.dumps({'status':result['status'],'assertions':len(result['assertions']),'screenshots':len(result['screenshots']),'errors':result['errors']},ensure_ascii=True));
if result['status']!='PASS':raise SystemExit(1)
