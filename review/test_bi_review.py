"""Compare display redesign with the original scripts/data in isolated browser contexts."""
from pathlib import Path
import json,hashlib,re,math,zipfile
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parent;PRIVATE=ROOT.parents[1]/'work/ui-review-20261125';OUT=PRIVATE/'bi-captures';OUT.mkdir(exist_ok=True)
BASE='http://127.0.0.1:4396/reference/board/'
R={'kind':'BI display-only redesign; original data/computation/persistence preserved','assertions':[],'comparisons':[],'screenshots':[],'errors':[]}
sha=lambda b:hashlib.sha256(b).hexdigest()
canonical=lambda v:json.dumps(v,ensure_ascii=False,sort_keys=True,separators=(',',':'))
def check(name,value):R['assertions'].append({'name':name,'pass':bool(value)});assert value,name
READ="""()=>({store:JSON.parse(JSON.stringify(STORE)),month:curMonth,kpi:document.querySelector('#kpis').textContent,trend:document.querySelector('#trend').textContent,types:document.querySelector('#types').textContent,grid:[...document.querySelectorAll('#grid .ucard')].map(n=>({unit:n.dataset.u,text:n.textContent})),monthly:{stat:document.querySelector('#mstat').textContent,rank:document.querySelector('#mrank').textContent,list:document.querySelector('#mlist').textContent},contractor:{kpi:document.querySelector('#bKpis').textContent,table:document.querySelector('#bTb').textContent},offset:{kpi:document.querySelector('#okpis').textContent,table:document.querySelector('#offTb').textContent},functions:Object.fromEntries(['renderOv','drawTrend','renderMonth','openDrawer','save','load','applyX','applyP','renumTop','parseLedger','renderBld','bldStats','renderOff'].map(n=>[n,String(globalThis[n])]))})"""
def compare(name,a,b,fields):
 bad=[f for f in fields if canonical(a[f])!=canonical(b[f])];R['comparisons'].append({'name':name,'fields':fields,'equal':not bad,'before':{f:sha(canonical(a[f]).encode())for f in fields},'after':{f:sha(canonical(b[f]).encode())for f in fields}});check(name+' values equal',not bad)
def shot(p,ident,title,condition):
 p.screenshot(path=str(OUT/(ident+'.png')));R['screenshots'].append({'id':ident,'title':title,'condition':condition,'file':ident+'.png','viewport':p.viewport_size,'view':'board','phase':'display-only','sha256':sha((OUT/(ident+'.png')).read_bytes())})
def wait_ready(p):p.wait_for_function('()=>document.documentElement.dataset.biPresentationReady')
def tab(p,key,raw=False):
 target=p.locator('.ntab[data-p='+key+']')
 if not raw and key in ['off','up']:p.locator('.bi-maintenance summary').click()
 target.click();p.wait_for_selector('#p-'+key+'.on')
def new_original(browser,month=None):
 c=browser.new_context(viewport={'width':1440,'height':1000});p=c.new_page();p.goto(BASE+'original.html');p.wait_for_selector('#grid .ucard');tab(p,'mon',True)
 if month is not None:p.locator('#months .mbtn[data-m="'+str(month)+'"]').click()
 return c,p
with sync_playwright()as pw:
 browser=pw.chromium.launch(channel='chrome',headless=True)
 context=browser.new_context(viewport={'width':1440,'height':1000},record_video_dir=str(OUT/'video'),record_video_size={'width':1440,'height':1000});p=context.new_page();p.on('pageerror',lambda e:R['errors'].append(str(e)))
 original_context=browser.new_context(viewport={'width':1440,'height':1000});o=original_context.new_page();o.on('pageerror',lambda e:R['errors'].append('original:'+str(e)))
 try:
  o.goto(BASE+'original.html');o.wait_for_selector('#grid .ucard');p.goto(BASE+'dashboard.html');wait_ready(p)
  raw=o.request.get(BASE+'original.html').text();served=p.request.get(BASE+'dashboard.html').text();scripts=lambda s:re.findall(r'<script\b[^>]*>([\s\S]*?)</script>',s,re.I)
  archive=zipfile.ZipFile('C:/Users/popka/Documents/违章积分看板.zip');original_bytes=archive.read(next(n for n in archive.namelist()if n.lower().endswith('.html')));check('Original private HTML equals the user supplied ZIP bytes',sha(original_bytes)==sha((PRIVATE/'board/dashboard.html').read_bytes())==sha(raw.encode()));R['providedArchiveSHA256']=sha(Path('C:/Users/popka/Documents/违章积分看板.zip').read_bytes());
  old=scripts(raw);new=scripts(served);check('Original inline scripts unchanged byte for byte',old==new[:len(old)]);R['originalScriptSHA256']=[sha(x.encode())for x in old];R['originalHTMLSHA256']=sha(raw.encode());R['servedHTMLSHA256']=sha(served.encode())
  a=o.evaluate(READ);b=p.evaluate(READ);compare('Overview all data, function bodies and results',a,b,['store','kpi','trend','types','grid','functions'])
  # All original SVG values remain; only fixed x/y display geometry is projected.
  geo="""()=>[...document.querySelectorAll('#trend svg line,#trend svg rect,#trend svg circle,#trend svg polyline')].map(n=>({tag:n.tagName,attrs:Object.fromEntries(['x','x1','x2','cx','width','y','y1','y2','cy','height','points'].filter(k=>n.hasAttribute(k)).map(k=>[k,n.getAttribute(k)])),text:n.textContent}))"""
  before=o.evaluate(geo);after=p.evaluate(geo);sx=900/1360;sy=330/310;good=len(before)==len(after)
  for x,y in zip(before,after):
   good=good and x['tag']==y['tag']and x['text']==y['text']
   for key,value in x['attrs'].items():
    if key=='points':
     aa=[float(v)for v in re.split('[ ,]+',value)];bb=[float(v)for v in re.split('[ ,]+',y['attrs'][key])];good=good and len(aa)==len(bb)and all(math.isclose(v*(sx if i%2==0 else sy),bb[i],abs_tol=1e-7)for i,v in enumerate(aa))
    else:good=good and math.isclose(float(value)*(sx if key in ['x','x1','x2','cx','width']else sy),float(y['attrs'][key]),abs_tol=1e-7)
  check('Chart geometry has only declared constant coordinate projection',good)
  shot(p,'B00','BI总览重设计','六项原指标，月度趋势与高频类型并排，单位下钻')
  check('Collapsed views keep all records in DOM',p.locator('#grid .ucard').count()==len(a['grid'])and p.locator('#grid .ucard:visible').count()==6 and p.locator('#types .rk:visible').count()==5)
  before_mode=p.evaluate(READ);p.locator('[data-bi-present]').click();shot(p,'B01','演示视图','放大核心数字与标题，收纳维护入口，不改变统计范围');compare('Presentation mode does not mutate data',before_mode,p.evaluate(READ),['store','kpi','trend','types','grid']);check('Presentation mode can exit',p.locator('[data-bi-present]').inner_text()=='退出演示');p.locator('[data-bi-present]').click()
  p.locator('[data-bi-expand=units]').click();p.locator('[data-bi-expand=types]').click();check('View all only reveals existing rows',p.locator('#grid .ucard:visible').count()==len(a['grid'])and p.locator('#types .rk:visible').count()==o.locator('#types .rk').count());compare('Expand preserves all totals',a,p.evaluate(READ),['store','kpi','trend','types','grid'])
  group=p.locator('#grpTabs .tab').nth(1).get_attribute('data-g');p.locator('#grpTabs .tab').nth(1).click();o.locator('#grpTabs .tab').nth(1).click();compare('Unit group remains list-only filter',o.evaluate(READ),p.evaluate(READ),['store','kpi','trend','types','grid']);check('Group filter leaves KPI totals unchanged',p.evaluate(READ)['kpi']==a['kpi']);shot(p,'B02','单位类别与全部展开','使用原类别筛选，仅改变下方单位列表，不改总指标')
  p.locator('#grid .ucard').first.click();o.locator('#grid .ucard').first.click();p.wait_for_selector('#drawer.on');check('Drawer preserves unit summary and full table values',p.locator('#drm').text_content()==o.locator('#drm').text_content()and p.locator('#drb').text_content()==o.locator('#drb').text_content());shot(p,'B03','单位明细下钻','点击原单位卡片，显示原积分与逐月违章明细');p.keyboard.press('Escape');o.keyboard.press('Escape');check('Drawer returns keyboard focus',p.evaluate("document.activeElement.matches('.ucard')"));p.wait_for_function("()=>document.querySelector('#drawer').inert");check('Closed details cannot trap keyboard focus',p.evaluate("document.querySelector('#drawer').inert"))
  tab(p,'mon');months=p.locator('#months .mbtn').evaluate_all('(nodes)=>nodes.map(n=>Number(n.dataset.m))');sequence=months[:3]
  for month in sequence:
   p.locator('#months .mbtn[data-m="'+str(month)+'"]').click();c,r=new_original(browser,month);compare('Month '+str(month)+' after sequential clicks',r.evaluate(READ),p.evaluate(READ),['store','month','monthly','functions']);c.close()
  shot(p,'B04','月份连续切换','月份使用原回调，保持原统计结果；重新绘制后仍可继续选择')
  cur=p.evaluate('curMonth');p.locator('#months .mbtn.on').focus();p.keyboard.press('ArrowRight');next_month=months[(months.index(cur)+1)%len(months)];p.wait_for_function('(m)=>curMonth===m',arg=next_month);check('Keyboard month focus survives rerender',p.evaluate('Number(document.activeElement.dataset.m)')==next_month)
  tab(p,'bld');tab(o,'bld',True);compare('Contractor aggregation unchanged',o.evaluate(READ),p.evaluate(READ),['store','contractor','functions']);shot(p,'B05','施工单位汇总','保留原施工单位归并、记录与表格')
  tab(p,'off');tab(o,'off',True);compare('Offset accounting unchanged',o.evaluate(READ),p.evaluate(READ),['store','offset','functions'])
  tab(p,'up');tab(o,'up',True);shot(p,'B06','数据管理入口','原导入、备份、恢复与维护控件集中收纳，逻辑未改')
  check('Original import/export controls remain visible',all(p.locator('#'+name).is_visible()for name in ['btnExportJson','btnImportJson','btnExportXlsx','btnReset','dropX','dropP']))
  # Original JSON import runs in isolated test storage only, then original export/reload.
  fixture=json.loads(json.dumps(a['store']));unit=fixture['UNITS'][0];month_key=next(iter(unit['m']));unit['m'][month_key][4]+=0.2;unit['t'][4]=round(unit['t'][4]+0.2,2);fixture['ver']='合成UI回归备份（隔离浏览器）'
  payload={'name':'bi-ui-regression.json','mimeType':'application/json','buffer':json.dumps(fixture,ensure_ascii=False).encode()}
  for page in [o,p]:
   with page.expect_file_chooser()as chooser:page.locator('#btnImportJson').click()
   chooser.value.set_files(payload);page.wait_for_function("()=>document.querySelector('#toast').textContent.includes('备份已导入')")
  compare('Original JSON import and refreshed values unchanged',o.evaluate(READ),p.evaluate(READ),['store','kpi','trend','types','grid','functions']);check('Import still refreshes changed original values',p.evaluate(READ)['kpi']!=a['kpi'])
  for page in [o,p]:
   with page.expect_download()as download:page.locator('#btnExportJson').click()
   content=json.loads(Path(download.value.path()).read_text(encoding='utf-8'));check('Original backup exports the exact current store',canonical(content)==canonical(page.evaluate(READ)['store']))
  o.reload();p.reload();wait_ready(p);o.wait_for_selector('#grid .ucard');compare('Original persisted reload unchanged',o.evaluate(READ),p.evaluate(READ),['store','kpi','trend','types','grid','functions'])
  # New isolated page for unmodified source screenshots and mobile layout.
  mobile_context=browser.new_context(viewport={'width':390,'height':844});m=mobile_context.new_page();m.on('pageerror',lambda e:R['errors'].append(str(e)));m.goto(BASE+'dashboard.html');wait_ready(m);shot(m,'B07','手机BI总览','390px原指标与趋势自适应，无整页横向溢出');check('Phone overview has no horizontal page overflow',m.evaluate('document.documentElement.scrollWidth<=innerWidth'))
  tab(m,'mon');m.locator('#months .mbtn').first.click();shot(m,'B08','手机月份与排名','月份可连续选择，排名与明细保持原口径');check('Phone monthly view fits viewport',m.evaluate('document.documentElement.scrollWidth<=innerWidth'));m.locator('#mrank .rk[data-u]').first.click();m.wait_for_function("()=>document.querySelector('#drawer').getBoundingClientRect().left<1");shot(m,'B09','手机单位明细','全屏详情、关闭可达；宽表可横向核对');check('Phone detail close remains visible',m.locator('#drx').is_visible()and m.locator('#drx').bounding_box()['x']+m.locator('#drx').bounding_box()['width']<=390);mobile_context.close()
  check('No runtime script errors',not R['errors']);R['status']='PASS'
 except Exception as exc:
  R['status']='FAIL';R['errors'].append(type(exc).__name__+': '+str(exc));p.screenshot(path=str(OUT/'failure.png'))
 finally:
  context.close();original_context.close();browser.close();R['sourceSnapshot']={name:sha((ROOT/name).read_bytes())for name in ['board-theme.css','board-presentation.mjs','serve.py','test_bi_review.py','visual-tokens.css','concept-scene.svg']};(OUT/'result.json').write_text(json.dumps(R,ensure_ascii=False,indent=2),encoding='utf-8',newline='\n');print(json.dumps({'status':R['status'],'assertions':len(R['assertions']),'comparisons':len(R['comparisons']),'screenshots':len(R['screenshots']),'errors':R['errors']},ensure_ascii=True))
if R['status']!='PASS':raise SystemExit(1)
