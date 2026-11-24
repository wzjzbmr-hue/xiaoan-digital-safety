"""S3 approved UI, real existing BI data / QA / synthetic-only speech; private evidence."""
import argparse,json,time,wave
from pathlib import Path
import voice_fault_ui as base
from mic_signal_lab.controlled import play_file
base.READ=base.READ.replace('return {...s,uiError:',"return {...s,bi:!!document.querySelector('.voice-stage-bi'),biSnapshot:document.querySelector('[data-bi-snapshot]')?.dataset.biSnapshot||'',biScope:JSON.parse(document.querySelector('[data-bi-scope]')?.dataset.biScope||'null'),biChart:document.querySelector('[data-bi-chart]')?.dataset.biChart||'',uiError:")
SYNTH=None

def screenshot(t,name):t.page.screenshot(path=str(t.out/('state-'+name+'.jpg')))
def stored(t):return t.page.evaluate("async()=>{const id=document.querySelector('[data-voice-conversation]')?.dataset.voiceConversation||document.querySelector('[data-conversation-surface]')?.dataset.conversationSurface;return (await(await fetch('/api/conversations/'+id)).json()).conversation}")
def audio(t,path,timeout=90):
 before=len(t.sample().get('history',[]));t.d['events'].append({'op':'synthetic_audio','file':str(path)});play_file(t.page,path)
 t.wait(lambda s:len(s.get('history',[]))>before,30)
 return t.wait(lambda s:len(s.get('history',[]))>before and not s['busy'],timeout)
def successful(t,s):
 item=s['history'][-1];t.assert_('本轮完成且有真实播报完成',item['status']=='done'and item['speech']=='finished')

def ordinary(t):
 t.click('.home-navigation [data-action=open-bi]');t.page.wait_for_selector('[data-bi-snapshot]');t.assert_('普通BI不启动人物或麦克风',not t.sample()['frames']and not t.d['apiRequests'].count('/api/voice/session'))
 t.page.locator('[data-bi-filter=month]').select_option('9');t.page.wait_for_function("()=>JSON.parse(document.querySelector('[data-bi-scope]').dataset.biScope).month===9");t.click('[data-action=bi-chart][data-chart=ranking]');t.page.wait_for_function("()=>document.querySelector('[data-bi-chart]').dataset.biChart==='ranking'");snapshot=t.page.locator('[data-bi-snapshot]').get_attribute('data-bi-snapshot');screenshot(t,'ordinary-bi')
 t.click('[data-action=bi-question][data-question="当前范围哪个单位违章积分最高？"]');t.page.wait_for_function("()=>document.querySelector('.message-assistant .status-completed')",timeout=90000)
 c=stored(t);m=c['messages'][-1];t.d['verifiedBIAnswer']=m;t.assert_('看板与聊天并排且退出按钮可点击',t.page.locator('[data-bi-snapshot]').bounding_box()['x']>=220 and t.page.locator('[data-action=close-bi]').bounding_box()['x']>220);t.assert_('分析与可见图表同快照且三个建议',m['provenance']['bi']['snapshotId']==snapshot and len(m['suggestions'])==3 and t.page.locator('.bi-answer-evidence').count()==1);screenshot(t,'ordinary-answer')
 t.click('[data-action=close-bi]');t.page.wait_for_selector('#composer');t.assert_('退出普通BI回到同一会话',stored(t)['id']==c['id']);t.page.reload();t.page.wait_for_selector('#composer');t.assert_('刷新恢复历史BI图表',t.page.locator('.bi-answer-evidence').count()==1 and stored(t)['biContext']['snapshotId']==snapshot)

def voice_flow(t):
 t.begin();s=t.ready(True);cid=s['conversationId'];signs=sum('/avatar'in p for p in t.d['apiRequests']);t.page.wait_for_function("()=>document.querySelector('[data-voice-video] iframe')");
 s=audio(t,base.FIX/'rehearsal/split-bi-open-2026112407.wav');successful(t,s);t.assert_('语音打开看板保留同一人物、ASR与会话',s['bi']and s['frames']==s['liveASR']==1 and s['conversationId']==cid);screenshot(t,'voice-open')
 s=audio(t,base.FIX/'corners/bi-query.wav');successful(t,s);c=stored(t);m=c['messages'][-1];t.d['firstAnalysis']=m;t.assert_('真实分析使用当前快照并显示历史图',m['provenance']['kind']=='bi'and m['provenance']['bi']['snapshotId']==s['biSnapshot']and t.page.locator('.voice-mini-chat .bi-answer-evidence').count()>=1)
 original=m['provenance']['bi']['snapshotId'];s=audio(t,SYNTH/'filter.wav');successful(t,s);t.assert_('语音单位月份筛选已实际生效',s['biScope']['month']==9 and '乌审'in stored(t)['biContext']['scopeLabel']);screenshot(t,'voice-filter')
 s=audio(t,SYNTH/'ranking.wav');successful(t,s);t.assert_('语音切图得到实际画面回执',s['biChart']=='ranking');
 t.click('[data-action=bi-question][data-question="分析当前看板的数据，指出主要风险和改进建议"]');t.wait(lambda s:s['busy'],10);s=t.wait(lambda s:not s['busy'],100);successful(t,s);m=stored(t)['messages'][-1];t.d['filteredAnalysis']=m;t.assert_('新分析用筛选后事实，旧回答图保持旧快照',m['provenance']['bi']['snapshotId']==s['biSnapshot']and t.page.locator('.bi-answer-evidence').first.get_attribute('data-bi-answer-snapshot')==original);screenshot(t,'voice-analysis')
 s=audio(t,SYNTH/'exit.wav');successful(t,s);t.assert_('语音退出BI回舞台不挂断',not s['bi']and s['active']and s['frames']==s['liveASR']==1);t.assert_('全流程没有重建人物或暗建会话',sum('/avatar'in p for p in t.d['apiRequests'])==signs and s['conversationId']==cid);t.assert_('实际ASR包含实时临时字幕',any(x.get('type')=='partial'for x in t.d['asr']));screenshot(t,'voice-exit');t.end()

def failures(t):
 t.begin();t.ready(True);t.click('[data-action=open-bi]');s=t.wait(lambda s:s['bi']and bool(s['biSnapshot']));snapshot=s['biSnapshot'];signs=sum('/avatar'in p for p in t.d['apiRequests']);
 t.page.route('**/bi?*',lambda route:route.fulfill(status=503,content_type='application/json',body=json.dumps({'error':{'userMessage':'受控测试：BI数据服务暂不可用'}})))
 t.click('[data-action=refresh-bi]');t.page.wait_for_function("()=>document.querySelector('.bi-error')?.textContent.includes('暂不可用')");s=t.sample();t.assert_('BI读取失败保留原图且ASR人物继续',s['biSnapshot']==snapshot and s['frames']==s['liveASR']==1);screenshot(t,'read-failure');t.page.unroute('**/bi?*')
 s=audio(t,SYNTH/'negative.wav');successful(t,s);t.assert_('否定退出不执行看板关闭',s['bi']);
 # Controlled data failure never redirects to canned replay. Cancel pending open and fence late response.
 t.click('[data-action=close-bi]');t.wait(lambda s:not s['bi']);t.page.evaluate("()=>{const fetch0=window.fetch;window.fetch=async(...a)=>{const res=await fetch0(...a);if(String(a[0]).includes('/bi?'))await new Promise(r=>window.__releaseBI=r);return res;};}");t.click('[data-action=open-bi]');t.page.wait_for_function('()=>!!window.__releaseBI');t.click('[data-action=home]');t.page.evaluate('window.__releaseBI()');t.page.wait_for_timeout(800);s=t.sample();t.assert_('离页隔离迟到BI响应并释放输入输出',not s['active']and not s['bi']and not s['frames']and not s['liveASR']and not s['liveTracks']);t.assert_('BI故障不重连人物',sum('/avatar'in p for p in t.d['apiRequests'])==signs)

def narrow(t):
 t.begin();t.ready(True);t.wait(lambda s:any(n.get('action')=='remotevideoon'for n in t.d['native']),35);t.click('[data-action=open-bi]');t.wait(lambda s:s['bi']);t.page.wait_for_timeout(500);layout=t.page.evaluate("()=>({w:innerWidth,h:innerHeight,sw:document.documentElement.scrollWidth,dock:document.querySelector('.voice-dock').getBoundingClientRect().toJSON(),face:document.querySelector('[data-voice-video]').getBoundingClientRect().toJSON(),chat:document.querySelector('.voice-mini-chat').getBoundingClientRect().toJSON(),bi:document.querySelector('[data-bi-host]').getBoundingClientRect().toJSON()})");t.d['layout']=layout;t.assert_('窄屏无横向溢出，脸部小窗、聊天、看板、语音条均可见',layout['sw']<=layout['w']+1 and layout['dock']['bottom']<=layout['h']+1 and all(layout[k]['height']>50 for k in ['face','chat','bi']));screenshot(t,'narrow-bi');t.end()

if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('--package-root',required=True);p.add_argument('--out',required=True);p.add_argument('--synthetic',required=True);p.add_argument('--cases',nargs='*');a=p.parse_args();base.FIX=Path(a.package_root).resolve()/'mic-signal-lab/fixtures';SYNTH=Path(a.synthetic).resolve();out=Path(a.out).resolve();out.mkdir(parents=True,exist_ok=True);rows=[]
 for name,fn in [('B01-ordinary',ordinary),('B02-voice-flow',voice_flow),('B03-failures',failures),('B04-narrow',narrow)]:
  if a.cases and name not in a.cases:continue
  print('START '+name,flush=True);row=base.run(name,fn,out,input_pattern='Realtek',audio_output=name in ['B02-voice-flow','B03-failures'],viewport={'width':390,'height':844}if name=='B04-narrow'else {'width':1440,'height':960});rows.append(row);(out/'summary.json').write_text(json.dumps(rows,ensure_ascii=False,indent=2),encoding='utf-8',newline='\n');print(name+' '+row['status'],flush=True)
 raise SystemExit(0 if all(x['status']=='PASS'for x in rows)else 1)
