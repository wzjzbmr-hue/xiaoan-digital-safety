// Presentation only: preserve the original data, calculations and persistence handlers.
const $=s=>document.querySelector(s);
function node(tag,cls,text){const n=document.createElement(tag);if(cls)n.className=cls;if(text)n.textContent=text;return n;}
function attribute(el,name,value){if(el&&el.getAttribute(name)!==value)el.setAttribute(name,value);}
const nav=$('.nav'),tabs=$('.navtabs'),overview=$('#p-ov');
if(nav&&tabs&&overview){
 const header=node('header','bi-report-header');
 const title=node('div','bi-report-title');title.append(node('span','bi-eyebrow','SAFETY INSIGHT / 安全质量督查'),node('h1','','违章积分看板'));
 const metadata=$('#navmeta');if(metadata){metadata.classList.add('bi-data-version');title.append(metadata);}
 const actions=node('div','bi-report-actions');const present=node('button','bi-present-button','演示视图');present.type='button';present.dataset.biPresent='';present.setAttribute('aria-pressed','false');
 present.addEventListener('click',()=>{const active=document.body.classList.toggle('bi-presentation');present.textContent=active?'退出演示':'演示视图';present.setAttribute('aria-pressed',String(active));});actions.append(present);header.append(title,actions);nav.before(header);
 const maintenance=node('details','bi-maintenance'),summary=node('summary','','数据管理');maintenance.append(summary);const menu=node('div','bi-maintenance-menu');
 for(const key of ['off','up']){const tab=$('.ntab[data-p="'+key+'"]');if(tab)menu.append(tab);}
 maintenance.append(menu);tabs.after(maintenance);menu.addEventListener('click',event=>{if(event.target.closest('.ntab'))maintenance.open=false;});
 const trend=$('#trend')?.closest('.sec'),types=$('#types')?.closest('.sec'),units=$('#grid')?.closest('.sec');
 if(trend)trend.classList.add('bi-trend-card');if(types)types.classList.add('bi-types-card');if(units)units.classList.add('bi-units-card');
 const overviewGrid=node('div','bi-overview-grid');if(trend)overviewGrid.append(trend);if(types)overviewGrid.append(types);$('#kpis')?.after(overviewGrid);
 function disclosure(section,target,limit,kind){
  if(!section||!target)return;target.classList.add('bi-limited');const footer=node('div','bi-list-footer');const text=node('span','bi-list-count');const toggle=node('button','bi-view-all');toggle.type='button';toggle.setAttribute('aria-expanded','false');toggle.dataset.biExpand=kind;
  const sync=()=>{const count=target.querySelectorAll(kind==='units'?'.ucard':'.rk').length,expanded=target.classList.contains('bi-expanded');const value=expanded?'收起':'查看全部';if(toggle.textContent!==value)toggle.textContent=value;attribute(toggle,'aria-expanded',String(expanded));toggle.hidden=count<=limit;const label=count>limit&&!expanded?'展示前'+limit+'项，共'+count+'项':'共'+count+'项';if(text.textContent!==label)text.textContent=label;};
  toggle.addEventListener('click',()=>{target.classList.toggle('bi-expanded');sync();});footer.append(text,toggle);section.append(footer);new MutationObserver(sync).observe(target,{childList:true});sync();
 }
 disclosure(types,$('#types'),5,'types');disclosure(units,$('#grid'),6,'units');
 if(units){const hint=node('span','bi-scope-hint','类别筛选仅影响下方单位列表');units.querySelector('.sec-h')?.append(hint);}
 const foot=$('#ovFoot');if(foot){const details=node('details','bi-source-details'),label=node('summary','','数据来源与统计口径');details.append(label);foot.before(details);details.append(foot);}
 // Preserve the first native month callback: the original rerender drops cb after one click.
 // Reusing that callback fixes only event wiring, without writing curMonth or computing data here.
 // Reflow existing SVG geometry only; all text, titles and series values remain original.
 function layoutTrend(){
  const svg=$('#trend svg');if(!svg||svg.dataset.biLayout)return;
  const sx=900/1360,sy=330/310;
  for(const el of svg.querySelectorAll('line,rect,circle,polyline,text')){
   for(const name of ['x','x1','x2','cx','width'])if(el.hasAttribute(name)){const v=Number(el.getAttribute(name));if(Number.isFinite(v))el.setAttribute(name,String(v*sx));}
   for(const name of ['y','y1','y2','cy','height'])if(el.hasAttribute(name)){const v=Number(el.getAttribute(name));if(Number.isFinite(v))el.setAttribute(name,String(v*sy));}
   if(el.hasAttribute('points'))el.setAttribute('points',el.getAttribute('points').trim().split(/\s+/).map(pair=>{const [x,y]=pair.split(',').map(Number);return (x*sx)+','+(y*sy);}).join(' '));
  }
  const labels=[...svg.querySelectorAll('text')];
  for(const label of labels.filter(t=>t.hasAttribute('font-weight'))){const x=Number(label.getAttribute('x')),y=Number(label.getAttribute('y'));const other=labels.find(t=>t.getAttribute('font-size')==='11.5'&&Math.abs(Number(t.getAttribute('x'))-x)<1&&Math.abs(Number(t.getAttribute('y'))-y)<23);if(other)label.setAttribute('y',String(Math.min(y,Number(other.getAttribute('y')))-23));}
  svg.setAttribute('viewBox','0 0 900 330');svg.dataset.biLayout='geometry-only';svg.dataset.biScale=JSON.stringify({x:sx,y:sy});
 }
 const monthCallbacks=new Map();
 function cacheMonths(){for(const item of document.querySelectorAll('#months .mbtn'))if(!monthCallbacks.has(item.dataset.m)&&typeof item.onclick==='function')monthCallbacks.set(item.dataset.m,item.onclick);}
 cacheMonths();
 document.addEventListener('click',event=>{const item=event.target.closest('#months .mbtn');if(!item)return;const callback=monthCallbacks.get(item.dataset.m);if(callback){event.stopImmediatePropagation();callback.call(item,event);schedule();}},true);
 let queued=false,drawerWasOpen=false,restoreFocus=null;
 function schedule(){if(!queued){queued=true;requestAnimationFrame(()=>{queued=false;sync();});}}
 function setTabs(container,label,selector){if(!container)return;attribute(container,'role','tablist');attribute(container,'aria-label',label);for(const item of container.querySelectorAll(selector)){attribute(item,'role','tab');attribute(item,'aria-selected',String(item.classList.contains('on')));attribute(item,'tabindex',item.classList.contains('on')?'0':'-1');}}
 function sync(){
  layoutTrend();cacheMonths();setTabs(tabs,'看板业务视图','.ntab');setTabs(menu,'数据管理视图','.ntab');setTabs($('#grpTabs'),'单位类别','.tab');setTabs($('#months'),'统计月份','.mbtn');
  for(const item of document.querySelectorAll('.ucard')){attribute(item,'role','button');attribute(item,'tabindex','0');attribute(item,'aria-label','查看'+item.dataset.u+'的积分与违章明细');}
  for(const item of document.querySelectorAll('#mrank .rk[data-u]')){attribute(item,'role','button');attribute(item,'tabindex','0');attribute(item,'aria-label','查看'+item.dataset.u+' '+item.dataset.m+'月明细');}
  for(const cell of document.querySelectorAll('#drb td.pt'))if(typeof cell.onclick==='function'){attribute(cell,'role','button');attribute(cell,'tabindex','0');attribute(cell,'aria-label','查看'+cell.dataset.u+' '+cell.dataset.m+'月明细');}
  for(const item of document.querySelectorAll('#types .nm,.ucard .nm'))attribute(item,'title',item.textContent.trim());
  for(const svg of document.querySelectorAll('#trend svg')){attribute(svg,'role','img');attribute(svg,'aria-label','月度违章积分柱形与典型违章起数折线，双轴单位分别为分与起');}
  const active=$('.ntab.on');const page=active?.dataset.p||'ov';attribute(document.body,'data-bi-page',page);attribute(summary,'aria-current',['off','up'].includes(page)?'page':'false');
  const drawer=$('#drawer'),open=drawer?.classList.contains('on');attribute(drawer,'role','dialog');attribute(drawer,'aria-modal','true');attribute(drawer,'aria-labelledby','drt');attribute(drawer,'aria-hidden',String(!open));if(drawer)drawer.inert=!open;attribute($('#drx'),'aria-label','关闭单位详情');
  if(open&&!drawerWasOpen){restoreFocus=document.activeElement;$('#drx')?.focus({preventScroll:true});}
  if(!open&&drawerWasOpen)restoreFocus?.focus?.({preventScroll:true});drawerWasOpen=!!open;
 }
 document.addEventListener('keydown',event=>{
  const target=event.target.closest('.ntab,.tab,.mbtn,.ucard,#mrank .rk[data-u],#drb td.pt[tabindex]');
  if(target&&['Enter',' '].includes(event.key)){event.preventDefault();target.click();}
  if(target?.getAttribute('role')==='tab'&&['ArrowLeft','ArrowRight'].includes(event.key)){const group=target.closest('[role=tablist]');if(group){const list=[...group.querySelectorAll('[role=tab]')],i=list.indexOf(target),next=list[(i+(event.key==='ArrowRight'?1:-1)+list.length)%list.length];event.preventDefault();next?.click();const focusTarget=group.querySelector('.on')||next;if(focusTarget){attribute(focusTarget,'tabindex','0');focusTarget.focus();}}}
  const drawer=$('#drawer');if(event.key==='Tab'&&drawer?.classList.contains('on')){const focusable=[...drawer.querySelectorAll('button,a[href],input,select,textarea,[tabindex="0"]')].filter(el=>el.getClientRects().length);if(event.shiftKey&&document.activeElement===focusable[0]){event.preventDefault();focusable.at(-1)?.focus();}else if(!event.shiftKey&&document.activeElement===focusable.at(-1)){event.preventDefault();focusable[0]?.focus();}}
 });
 for(const selector of ['#trend','#grid','#types','#months','#grpTabs','#drawer','#navmeta','.navtabs','.bi-maintenance-menu']){const target=$(selector);if(target)new MutationObserver(schedule).observe(target,{childList:true,subtree:true,attributes:true,attributeFilter:['class']});}
 sync();document.documentElement.dataset.biPresentationReady='true';
}
