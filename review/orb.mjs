// Visual design: APIDOCK sunburst six-state keyframe sheet. Runtime: local Canvas/WebAudio.
export class OrbPresenter{
 constructor(host,{phase='ready',small=false}={}){
  this.host=host;this.phase=phase;this.energy=0;this.frame=0;this.destroyed=false;this.small=small;this.reduced=matchMedia('(prefers-reduced-motion: reduce)');
  host.innerHTML='<canvas aria-hidden="true"></canvas><span class="orb-glyph">安</span>';host.classList.add('orb');host.setAttribute('role','img');host.setAttribute('aria-label','小安轨道形象');this.canvas=host.querySelector('canvas');this.ctx=this.canvas.getContext('2d');this.resize=new ResizeObserver(()=>this.draw(performance.now()));this.resize.observe(host);this.tick=this.tick.bind(this);this.motionChanged=()=>this.tick(performance.now());this.reduced.addEventListener('change',this.motionChanged);this.tick(performance.now());
 }
 setPhase(phase){this.phase=phase;this.host.dataset.phase=phase;}
 setEnergy(value,audible){this.energy=audible&&this.phase==='speaking'?Math.max(0,Math.min(1,Number(value)||0)):0;this.host.dataset.outputRms=this.energy.toFixed(4);}
 tick(t){if(this.destroyed)return;cancelAnimationFrame(this.raf);this.draw(t);if(!this.reduced.matches)this.raf=requestAnimationFrame(this.tick);}
 draw(t){
  if(this.destroyed)return;const rect=this.host.getBoundingClientRect(),size=Math.max(1,Math.min(rect.width,rect.height)),dpr=Math.min(devicePixelRatio||1,2),c=this.ctx;
  if(this.canvas.width!==Math.round(size*dpr)){this.canvas.width=Math.round(size*dpr);this.canvas.height=Math.round(size*dpr);}
  c.setTransform(dpr,0,0,dpr,0,0);c.clearRect(0,0,size,size);const center=size/2,r=size*.225,time=this.reduced.matches?0:t/1000;const power=this.reduced.matches?0:this.energy;
  c.save();c.translate(center,center);const halo=c.createRadialGradient(0,0,r*.65,0,0,r*2.2);halo.addColorStop(0,'rgba(76,132,255,.22)');halo.addColorStop(1,'rgba(76,132,255,0)');c.fillStyle=halo;c.beginPath();c.arc(0,0,r*2.2,0,Math.PI*2);c.fill();
  const rings=[{angle:-.38,color:'#53bfc6',speed:.35},{angle:.6,color:'#8caeff',speed:-.25},{angle:-1.1,color:'#deb963',speed:.2}];
  for(let i=0;i<rings.length;i++){
   const ring=rings[i],rotation=ring.angle+Math.sin(time*.13+i)*.09;c.save();c.rotate(rotation);c.strokeStyle=ring.color;c.globalAlpha=.58;c.lineWidth=1;c.beginPath();
   for(let j=0;j<=120;j++){const a=j/120*Math.PI*2,dist=1+power*(.13+Math.sin(a*6+time*2)*.09),x=Math.cos(a)*r*1.9*dist,y=Math.sin(a)*r*(.68+i*.08)*dist;j?c.lineTo(x,y):c.moveTo(x,y);}c.closePath();c.stroke();
   const angle=time*ring.speed+i*2.4,x=Math.cos(angle)*r*1.9,y=Math.sin(angle)*r*(.68+i*.08);c.globalAlpha=.95;c.fillStyle=i===2?'#f0c96f':i===0?'#3bd08f':'#78cde5';c.shadowColor=c.fillStyle;c.shadowBlur=8;c.beginPath();c.arc(x,y,Math.max(2,size*.009),0,Math.PI*2);c.fill();c.restore();
  }
  c.shadowColor='rgba(43,92,230,.22)';c.shadowBlur=size*.08;const g=c.createRadialGradient(-r*.35,-r*.55,r*.05,0,0,r*1.1);g.addColorStop(0,'#83b3ff');g.addColorStop(.35,'#4f83f5');g.addColorStop(.8,'#2b5ce6');g.addColorStop(1,'#1c43b9');c.fillStyle=g;c.beginPath();c.arc(0,0,r*(1+power*.06),0,Math.PI*2);c.fill();c.shadowBlur=0;
  if(power>.005){c.strokeStyle='rgba(54,180,218,.55)';c.lineWidth=1.3;c.beginPath();for(let j=0;j<90;j++){const x=(j/89-.5)*r*3.2,y=Math.sin(j*.85+time*4)*r*.19*power*Math.sin(Math.PI*j/89);j?c.lineTo(x,y):c.moveTo(x,y);}c.stroke();}c.restore();this.frame++;this.host.dataset.frame=String(this.frame);this.host.dataset.reduced=String(this.reduced.matches);
 }
 destroy(){this.destroyed=true;cancelAnimationFrame(this.raf);this.resize.disconnect();this.reduced.removeEventListener('change',this.motionChanged);}
}
export class OutputEnergy{
 constructor(audio,onEnergy){this.audio=audio;this.onEnergy=onEnergy;this.alive=true;this.context=new AudioContext();this.source=this.context.createMediaElementSource(audio);this.analyser=this.context.createAnalyser();this.analyser.fftSize=512;this.values=new Float32Array(this.analyser.fftSize);this.source.connect(this.analyser);this.analyser.connect(this.context.destination);this.read=this.read.bind(this);this.read();}
 async start(){await this.context.resume();await this.audio.play();}
 read(){if(!this.alive)return;this.analyser.getFloatTimeDomainData(this.values);const rms=Math.sqrt(this.values.reduce((s,v)=>s+v*v,0)/this.values.length);this.onEnergy(rms,!this.audio.paused&&!this.audio.ended);this.raf=requestAnimationFrame(this.read);}
 close(){this.alive=false;cancelAnimationFrame(this.raf);this.audio.pause();this.audio.removeAttribute('src');this.source.disconnect();this.analyser.disconnect();void this.context.close();this.onEnergy(0,false);}
}
