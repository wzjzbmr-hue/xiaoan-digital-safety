(() => {
 'use strict';
 const variant=new URLSearchParams(location.search).get('v')||'a';
 const W=variant==='c'?1600:1400,H=900,TAU=Math.PI*2;
 const renderer=new THREE.WebGLRenderer({antialias:true,alpha:true,preserveDrawingBuffer:true});
 renderer.setPixelRatio(1);renderer.setSize(W,H);renderer.setClearColor(0xffffff,1);
 renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1;
 document.body.append(renderer.domElement);
 const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(variant==='b'?32:40,W/H,1,5000);camera.position.set(0,0,variant==='b'?650:variant==='a'?870:920);
 const root=new THREE.Group();scene.add(root);
 scene.add(new THREE.HemisphereLight(0xffffff,0x7d9fdd,1.1));
 for(const [x,y,z,col,power]of [[-250,400,550,0xffffff,85],[400,60,400,0x96baff,45],[-400,-100,100,0xd9fff3,25]]){
  const l=new THREE.PointLight(col,power,0,1);l.position.set(x,y,z);scene.add(l);
 }
 const env=document.createElement('canvas');env.width=1024;env.height=512;const ec=env.getContext('2d');
 const eg=ec.createLinearGradient(0,0,0,512);eg.addColorStop(0,'#ffffff');eg.addColorStop(.35,'#d8e9ff');eg.addColorStop(.6,'#8fb8f2');eg.addColorStop(1,'#426497');ec.fillStyle=eg;ec.fillRect(0,0,1024,512);
 ec.fillStyle='#ffffff';ec.fillRect(60,20,160,225);ec.fillRect(430,45,80,190);ec.fillStyle='#d5ffe9';ec.fillRect(780,50,100,180);
 const tex=new THREE.CanvasTexture(env);tex.mapping=THREE.EquirectangularReflectionMapping;tex.colorSpace=THREE.SRGBColorSpace;
 const pmrem=new THREE.PMREMGenerator(renderer);scene.environment=pmrem.fromEquirectangular(tex).texture;tex.dispose();pmrem.dispose();
 const materials={};
 function material(color,opacity=1){const k=color+opacity;if(!materials[k])materials[k]=new THREE.MeshPhysicalMaterial({color,metalness:.18,roughness:.16,clearcoat:1,clearcoatRoughness:.07,envMapIntensity:1.35,transparent:opacity<1,opacity});return materials[k];}
 const palette={index:'#185ce8',document:'#4482df',record:'#789ed3',clause:'#3ca6ac',control:'#66b9a4',scenario:'#8c9dcd'};
 const networks=[];
 function network(){
  const g=new THREE.Group();root.add(g);networks.push(g);
  const topo=window.LOGIN_TOPOLOGY;
  const points=topo.nodes.map(n=>new THREE.Vector3(...n.position));
  const linkMaterial=new THREE.MeshPhysicalMaterial({color:'#a6bee2',metalness:.1,roughness:.4,transparent:true,opacity:.42});
  for(const [a,b]of topo.edges){
   const dir=new THREE.Vector3().subVectors(points[b],points[a]),c=new THREE.Mesh(new THREE.CylinderGeometry(.65,.65,dir.length(),7),linkMaterial);
   c.position.copy(points[a]).add(points[b]).multiplyScalar(.5);c.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),dir.normalize());g.add(c);
  }
  for(const n of topo.nodes){
   const radius=n.kind==='index'?33:n.kind==='document'?22:n.kind==='control'?17:12;
   const sphere=new THREE.Mesh(new THREE.SphereGeometry(radius,36,24),material(palette[n.kind]||'#9bb5dd'));
   sphere.position.copy(points[n.id]);g.add(sphere);
   if(n.kind==='index'){
    const ring=new THREE.Mesh(new THREE.TorusGeometry(43,.8,7,100),material('#a8c8ff',.5));ring.position.copy(sphere.position);ring.rotation.x=Math.PI*.38;g.add(ring);
   }
  }
  // Low-contrast unlabelled dust is decoration, not an application data model.
  const dust=[];for(let i=0;i<72;i++){const a=i*2.3999632,z=(i/71-.5)*530,r=Math.sqrt(1-(z/290)**2)*300;dust.push(Math.cos(a)*r,Math.sin(a)*r,z);}
  const pg=new THREE.BufferGeometry();pg.setAttribute('position',new THREE.Float32BufferAttribute(dust,3));
  g.add(new THREE.Points(pg,new THREE.PointsMaterial({color:'#adc8ee',size:2.2,transparent:true,opacity:.42,depthWrite:false})));
  return g;
 }
 let orb,rings=[];
 if(variant==='b'){
  orb=new THREE.Group();root.add(orb);
  const sphere=new THREE.Mesh(new THREE.SphereGeometry(132,100,70),new THREE.MeshPhysicalMaterial({color:'#397aff',metalness:.08,roughness:.12,clearcoat:1,clearcoatRoughness:.03,envMapIntensity:1.4}));orb.add(sphere);
  const shape=new THREE.Shape();shape.moveTo(12,82);shape.lineTo(-48,-3);shape.quadraticCurveTo(-53,-12,-41,-12);shape.lineTo(-9,-12);shape.lineTo(-21,-76);shape.quadraticCurveTo(-22,-84,-15,-76);shape.lineTo(48,5);shape.quadraticCurveTo(54,15,42,15);shape.lineTo(10,15);shape.lineTo(22,77);shape.quadraticCurveTo(23,85,12,82);
  const bolt=new THREE.Mesh(new THREE.ExtrudeGeometry(shape,{depth:3,bevelEnabled:true,bevelThickness:1.5,bevelSize:1,bevelSegments:3,steps:1}),new THREE.MeshStandardMaterial({color:'#fff',roughness:.28,emissive:'#b9dcff',emissiveIntensity:.18}));bolt.position.z=135;bolt.scale.setScalar(.68);orb.add(bolt);
  for(const [radius,col,rx,rz,flatten]of [[198,'#85cbb6',1.0,-.4,.75],[216,'#cdb674',1.15,.55,.67],[178,'#98c6f0',.4,-.55,.9]]){
   const group=new THREE.Group(),ring=new THREE.Mesh(new THREE.TorusGeometry(radius,.9,8,180),material(col,.8));group.rotation.set(rx,0,rz);group.scale.y=flatten;group.add(ring);
   const bead=new THREE.Mesh(new THREE.SphereGeometry(4.8,20,14),material(col));group.add(bead);root.add(group);rings.push({group,bead,radius});
  }
 }else if(variant==='c'){
  const a=network(),b=network();a.position.set(-405,0,-20);b.position.set(405,0,-20);a.scale.setScalar(.78);b.scale.setScalar(.78);
 }else network();
 function frame(t){
  const angle=TAU*((t%36)/36);
  networks.forEach((g,i)=>g.rotation.set(-.17+.10*Math.sin(angle),angle+.5+(i?1.8:0),-.10+.04*Math.sin(angle)));
  if(orb){const size=1+.009*Math.sin(angle*3);orb.scale.setScalar(size);orb.position.y=5*Math.sin(angle);rings.forEach(({group,bead,radius},i)=>{const a=angle+(i*1.9);bead.position.set(Math.cos(a)*radius,Math.sin(a)*radius,0);group.rotation.y=.1*Math.sin(angle+i);});}
  renderer.render(scene,camera);
  return renderer.domElement.toDataURL('image/png').split(',')[1];
 }
 window.LoginArt={frame,width:W,height:H,variant,period:36};
 frame(3);window.LOGIN_ART_READY=true;
})();
