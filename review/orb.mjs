// Visual reference: user-approved lightning sphere; original motion study: APIDOCK sunburst; breathing revision: latest user decision.
// Canvas presentation is independent of microphones, vendors and domain state.
export class OrbPresenter{
 constructor(host,{phase='ready',small=false}={}){
  this.host=host;this.framing=host.dataset.framing||'square';this.phase=phase;this.energy=0;this.envelope=0;this.breathAngle=0;this.lastFrame=null;this.frame=0;this.destroyed=false;this.small=small;this.reduced=matchMedia('(prefers-reduced-motion: reduce)');
  host.innerHTML='<canvas aria-hidden="true"></canvas><span class="orb-glyph" aria-hidden="true"><svg viewBox="0 0 64 88" focusable="false"><path d="M38 4C40 1 44 3 43 7L37 33H54C59 33 60 37 57 41L27 83C24 87 21 85 22 81L28 54H11C6 54 5 50 8 46Z" fill="white"/></svg></span>';
  host.classList.add('orb');host.setAttribute('role','img');host.setAttribute('aria-label','小安闪电轨道形象');this.canvas=host.querySelector('canvas');this.ctx=this.canvas.getContext('2d');this.resize=new ResizeObserver(()=>this.draw(performance.now()));this.resize.observe(host);this.tick=this.tick.bind(this);this.motionChanged=()=>this.tick(performance.now());this.reduced.addEventListener('change',this.motionChanged);this.tick(performance.now());
 }
 setPhase(phase){this.phase=phase;this.host.dataset.phase=phase;if(phase!=='speaking')this.setEnergy(0,false);}
 setEnergy(value,audible){this.energy=audible&&this.phase==='speaking'?Math.max(0,Math.min(1,Number(value)||0)):0;this.host.dataset.outputRms=this.energy.toFixed(4);if(!audible){this.envelope=0;this.breathAngle=0;this.host.style.setProperty('--orb-breath-scale','1');this.host.dataset.breathScale='1';this.host.dataset.breathHz='0';}}
 tick(t){if(this.destroyed)return;cancelAnimationFrame(this.raf);this.draw(t);if(!this.reduced.matches)this.raf=requestAnimationFrame(this.tick);}
 draw(t){
  if(this.destroyed)return;const rect=this.host.getBoundingClientRect(),width=Math.max(1,rect.width),height=Math.max(1,rect.height),size=Math.min(width,height),dpr=Math.min(devicePixelRatio||1,2),c=this.ctx;
  if(this.canvas.width!==Math.round(width*dpr)||this.canvas.height!==Math.round(height*dpr)){this.canvas.width=Math.round(width*dpr);this.canvas.height=Math.round(height*dpr);}
  c.setTransform(dpr,0,0,dpr,0,0);c.clearRect(0,0,width,height);const r=size*(this.framing==='wide'?.35:.225),time=this.reduced.matches?0:t/1000,power=this.reduced.matches?0:this.energy;
  // Follow the volume envelope, not individual sample oscillations or voice pitch.
  const dt=this.lastFrame===null?0:Math.min(.05,Math.max(0,(t-this.lastFrame)/1000));this.lastFrame=t;
  const tau=power>this.envelope?.07:.22;this.envelope+=(power-this.envelope)*(1-Math.exp(-dt/tau));
  if(this.reduced.matches)this.envelope=0;
  const level=Math.sqrt(this.envelope),hz=this.envelope>.0001?.65+level*.9:0;
  this.breathAngle=(this.breathAngle+dt*hz*Math.PI*2)%(Math.PI*2);
  const breathScale=1+level*.1*(.35+.65*(1-Math.cos(this.breathAngle))/2);
  this.host.dataset.breathScale=breathScale.toFixed(5);this.host.dataset.breathHz=hz.toFixed(3);this.host.style.setProperty('--orb-breath-scale',String(breathScale));
  c.save();c.translate(width/2,height/2);
  const halo=c.createRadialGradient(0,0,r*.6,0,0,r*2.15);halo.addColorStop(0,'rgba(111,176,255,.24)');halo.addColorStop(.6,'rgba(181,217,255,.12)');halo.addColorStop(1,'rgba(181,217,255,0)');c.fillStyle=halo;c.beginPath();c.arc(0,0,r*2.15,0,Math.PI*2);c.fill();
  const rings=[{angle:-.37,color:'#68c7b1',height:.67,speed:.29},{angle:-.37,color:'#d8c579',height:.48,speed:-.22},{angle:.12,color:'#afceff',height:.44,speed:.18}];
  const orbit=(ring,i,front)=>{
   c.save();c.rotate(ring.angle);c.lineWidth=Math.max(.65,size*(i===2?.003:.006));c.lineCap='round';c.strokeStyle=ring.color;c.globalAlpha=front?.62:.28;c.beginPath();
   const start=front?0:Math.PI;
   for(let j=0;j<=96;j++){const a=start+j/96*Math.PI,x=Math.cos(a)*r*1.95,y=Math.sin(a)*r*ring.height;j?c.lineTo(x,y):c.moveTo(x,y);}c.stroke();
   const a=(time*ring.speed+i*2.4)%(Math.PI*2),normalized=(a+Math.PI*2)%(Math.PI*2);
   if((normalized<=Math.PI)===front){c.globalAlpha=.8;c.fillStyle=i===2?'#cae6ff':i===0?'#b5f4e2':'#f6e4a4';c.shadowColor=c.fillStyle;c.shadowBlur=size*.025;c.beginPath();c.arc(Math.cos(a)*r*1.95,Math.sin(a)*r*ring.height,Math.max(1.2,size*.006),0,Math.PI*2);c.fill();}c.restore();
  };
  rings.forEach((ring,i)=>orbit(ring,i,false));
  c.save();c.scale(breathScale,breathScale);const radius=r;c.shadowColor='rgba(123,183,255,.38)';c.shadowBlur=size*.05;
  const core=c.createRadialGradient(-r*.4,-r*.5,r*.03,r*.15,r*.2,r*1.45);core.addColorStop(0,'#c8e6ff');core.addColorStop(.25,'#93beff');core.addColorStop(.52,'#6395ff');core.addColorStop(.75,'#4072ed');core.addColorStop(1,'#b4d7ff');c.fillStyle=core;c.beginPath();c.arc(0,0,radius,0,Math.PI*2);c.fill();c.shadowBlur=0;
  const glass=c.createRadialGradient(-r*.16,-r*.15,r*.58,0,0,radius);glass.addColorStop(0,'rgba(255,255,255,0)');glass.addColorStop(.87,'rgba(230,249,255,.14)');glass.addColorStop(1,'rgba(244,253,255,.86)');c.fillStyle=glass;c.fill();
  c.strokeStyle='rgba(242,253,255,.85)';c.lineWidth=Math.max(.65,size*.004);c.beginPath();c.arc(0,0,radius,Math.PI*.96,Math.PI*1.86);c.stroke();
  c.save();c.rotate(-.55);const shine=c.createRadialGradient(-r*.15,-r*.65,0,-r*.15,-r*.65,r*.55);shine.addColorStop(0,'rgba(255,255,255,.56)');shine.addColorStop(1,'rgba(255,255,255,0)');c.fillStyle=shine;c.beginPath();c.ellipse(-r*.15,-r*.65,r*.52,r*.19,0,0,Math.PI*2);c.fill();c.restore();
  c.restore();rings.forEach((ring,i)=>orbit(ring,i,true));
  c.restore();this.frame++;this.host.dataset.frame=String(this.frame);this.host.dataset.reduced=String(this.reduced.matches);
 }
 destroy(){this.destroyed=true;cancelAnimationFrame(this.raf);this.resize.disconnect();this.reduced.removeEventListener('change',this.motionChanged);}
}
export class OutputEnergy{
 constructor(audio,onEnergy){this.audio=audio;this.onEnergy=onEnergy;this.alive=true;this.context=new AudioContext();this.source=this.context.createMediaElementSource(audio);this.analyser=this.context.createAnalyser();this.analyser.fftSize=512;this.values=new Float32Array(this.analyser.fftSize);this.source.connect(this.analyser);this.analyser.connect(this.context.destination);this.read=this.read.bind(this);this.read();}
 async start(){await this.context.resume();if(!this.alive)return;await this.audio.play();}
 read(){if(!this.alive)return;this.analyser.getFloatTimeDomainData(this.values);const rms=Math.sqrt(this.values.reduce((s,v)=>s+v*v,0)/this.values.length);this.onEnergy(rms,!this.audio.paused&&!this.audio.ended);this.raf=requestAnimationFrame(this.read);}
 close(){if(!this.alive)return;this.alive=false;cancelAnimationFrame(this.raf);this.audio.pause();this.audio.removeAttribute('src');this.source.disconnect();this.analyser.disconnect();void this.context.close();this.onEnergy(0,false);}
}
