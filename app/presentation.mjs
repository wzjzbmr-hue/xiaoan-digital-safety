import {OrbPresenter} from './orb-presenter.mjs';
// Visual lifecycle only: no API, recognition, conversation or vendor calls.
const mounted=new Map();let clock=null,started=null;
export function syncPresentation(root,state={}){
 for(const [host,presenter]of mounted)if(!host.isConnected){presenter.destroy();mounted.delete(host);}
 for(const host of root.querySelectorAll('[data-presentation-orb]'))if(!mounted.has(host))mounted.set(host,new OrbPresenter(host));
 const surface=root.querySelector('[data-voice-surface]');
 if(surface){if(started===null){started=performance.now();clock=setInterval(tick,1000);}const main=surface.querySelector('.voice-person-main');if(main){main.dataset.renderState=state.media?.state||'connecting';const placeholder=main.querySelector('[data-presentation-orb]');if(placeholder)placeholder.hidden=state.media?.state==='connected';}}
 else{clearInterval(clock);clock=null;started=null;}
 // Cross-origin cloud video does not expose PCM to this renderer: never invent audio energy.
 for(const presenter of mounted.values())presenter.setPhase(surface?state.phase||'connecting':'ready');
}
function tick(){const node=document.querySelector('.presentation-call-clock');if(node&&started!==null){const s=Math.floor((performance.now()-started)/1000);node.textContent=String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0');}}
window.addEventListener('pagehide',()=>{clearInterval(clock);for(const p of mounted.values())p.destroy();mounted.clear();});
