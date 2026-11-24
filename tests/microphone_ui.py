"""Actual approved UI, native device selection with synthetic-only ASR input."""
import argparse,json
from pathlib import Path
import voice_fault_ui as base

def devices(t):
 return t.wait(lambda s:len(s.get('devices',{}).get('items',[]))>=2)['devices']['items']
def item(t,name):
 state=t.wait(lambda s:any(name in d['label']for d in s.get('devices',{}).get('items',[])));return next(d for d in state['devices']['items']if name in d['label'])
def selected_label(t):
 return t.page.evaluate("()=>window.__micSignalLabMedia.filter(e=>e.type==='input-open').at(-1)?.label||''")
def choose(t,name):
 target=item(t,name);t.page.locator('[data-voice-device]').select_option(target['id']);s=t.wait(lambda s:not s.get('devices',{}).get('switching')and s.get('devices',{}).get('selectedId')==target['id']);return s,target

def live_switch(t):
 t.begin();t.ready(True);cid=t.sample()['conversationId'];before=sum('/avatar' in x for x in t.d['apiRequests']);s,target=choose(t,'ToDesk');t.assert_('actual native capture selected ToDesk, not a forced Realtek fixture','ToDesk' in selected_label(t));t.assert_('switch retains conversation, avatar and single ASR',s['conversationId']==cid and s['frames']==s['liveASR']==1 and sum('/avatar'in x for x in t.d['apiRequests'])==before)
 t.speak();t.wait(lambda s:s.get('phase')=='speaking',65);native=len(t.d['native']);choose(t,'Realtek');s=t.wait(lambda s:s.get('history')and s['history'][-1]['speech']=='finished',65);t.assert_('switch during native output does not interrupt answer',not any(n.get('action')=='RENDER_INTERRUPTED'for n in t.d['native'][native:])and len(t.d['requests'])==1 and 'Realtek'in selected_label(t))
 t.click('[data-action=voice-mute]');t.wait(lambda s:s.get('muted')and s['liveTracks']==0);captures=t.page.evaluate("window.__micSignalLabMedia.filter(e=>e.type==='input-open').length");s,target=choose(t,'ToDesk');t.assert_('selecting while muted opens no input',s['muted']and s['liveTracks']==s['liveASR']==0 and t.page.evaluate("window.__micSignalLabMedia.filter(e=>e.type==='input-open').length")==captures);t.click('[data-action=voice-mute]');t.ready();t.assert_('unmute uses committed device','ToDesk'in selected_label(t));t.end();t.click('nav[aria-label="主导航"] [data-action=voice]');s=t.ready();t.assert_('explicit reentry remembers browser microphone preference',s['devices']['selectedId']==target['id']and 'ToDesk'in selected_label(t));t.end()

def failure_and_cancel(t):
 t.begin();t.ready(True);old=t.sample()['devices']['selectedId'];target=item(t,'ToDesk');t.set(micError='NotAllowedError');t.page.locator('[data-voice-device]').select_option(target['id']);s=t.wait(lambda s:not s['devices']['switching']and bool(s['devices']['error']));t.assert_('refused switch rolls back old choice and live ASR',s['devices']['selectedId']==old and s['liveASR']==s['liveTracks']==s['frames']==1 and '权限被拒绝'in s['devices']['error']);t.set(micError='',holdMic=True);t.page.locator('[data-voice-device]').select_option(target['id']);t.wait(lambda s:bool(t.page.evaluate('!!window.__fault.releaseMic')));t.click('[data-action=voice-mute]');t.wait(lambda s:s['muted']and not s['devices']['switching']);t.page.evaluate('()=>window.__fault.releaseMic()');s=t.wait(lambda s:s['liveTracks']==s['liveASR']==0);t.assert_('mute cancels pending selection and closes late stream',s['devices']['selectedId']==old and s['muted']);t.set(holdMic=False);t.click('[data-action=voice-mute]');t.ready();t.end()

def device_removed(t):
 t.begin();t.ready(True);s,target=choose(t,'ToDesk');t.page.evaluate("id=>{const enumerate=navigator.mediaDevices.enumerateDevices.bind(navigator.mediaDevices);navigator.mediaDevices.enumerateDevices=async()=> (await enumerate()).filter(d=>d.deviceId!==id);navigator.mediaDevices.dispatchEvent(new Event('devicechange'));}",target['id']);s=t.wait(lambda s:not any(d['id']==target['id']for d in s['devices']['items']));t.assert_('missing device does not silently change selection',s['devices']['selectedId']==target['id']and t.page.locator('[data-voice-device] option:checked').is_disabled());t.page.evaluate("()=>{for(const track of window.__fault.tracks.filter(t=>t.readyState==='live')){track.stop();track.dispatchEvent(new Event('ended'));}}");t.wait(lambda s:s['phase']=='ended');choose(t,'Realtek');t.retry_input();t.assert_('available device can be selected after disconnect','Realtek'in selected_label(t));t.end()

def narrow(t):
 t.begin();t.ready(True);t.wait(lambda s:any(n.get('action')=='remotevideoon'for n in t.d['native']),35);choose(t,'Realtek');layout=t.page.evaluate("()=>({w:innerWidth,h:innerHeight,sw:document.documentElement.scrollWidth,selector:document.querySelector('[data-voice-device]').getBoundingClientRect().toJSON(),dock:document.querySelector('.voice-dock').getBoundingClientRect().toJSON()})");t.d['layout']=layout;t.assert_('microphone selector and end control fit 390px viewport',layout['sw']<=layout['w']+1 and layout['selector']['right']<=layout['w']and layout['dock']['bottom']<=layout['h']+1);t.page.screenshot(path=str(t.out/'state-device-selector.jpg'));t.end()

if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('--package-root',required=True);p.add_argument('--out',required=True);p.add_argument('--cases',nargs='*');a=p.parse_args();base.FIX=Path(a.package_root).resolve()/'mic-signal-lab/fixtures';out=Path(a.out).resolve();out.mkdir(parents=True,exist_ok=True);rows=[]
 for name,fn in [('M01-live-switch',live_switch),('M02-failed-cancelled',failure_and_cancel),('M03-removed-device',device_removed),('M04-narrow-selector',narrow)]:
  if a.cases and name not in a.cases:continue
  print('START '+name,flush=True);row=base.run(name,fn,out,input_pattern='',audio_output=name=='M01-live-switch',viewport={'width':390,'height':844}if name=='M04-narrow-selector'else None);rows.append(row);(out/'summary.json').write_text(json.dumps(rows,ensure_ascii=False,indent=2),encoding='utf-8',newline='\n');print(name+' '+row['status'],flush=True)
 raise SystemExit(0 if all(x['status']=='PASS'for x in rows)else 1)
