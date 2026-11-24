import {validBox,pixels} from '../src/shared/image-geometry.mjs';
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const number=value=>Number(value.toFixed(3));

function captionLayout(regions,findings,image,uniformRed) {
  const placed=[];
  return regions.map(r=>{
    const index=findings.findIndex(f=>f.id===r.findingId),finding=findings[index];
    let short=String(finding.label??'风险位置').replace(/^作业人员/,'').replace(/进入施工现场|穿着|装备有效性/g,'').replace(/未佩戴/g,'未戴').replace(/地面线缆\/软管随意敷设未采取保护措施/g,'管线敷设缺少保护').replace(/黄色箱体及蓝色柜体性质不明且无安全标识/g,'箱柜安全标识不明').replace(/未采取保护措施/g,'缺少保护').replace(/待核实|需核实/g,'');
    const chars=[...short];if(chars.length>12)short=chars.slice(0,12).join('')+'…';
    const pending=finding.classification!=='supported';
    const text=uniformRed?`${index+1} ${finding.severityShort??'级别待核'} · ${short}${pending?'＊':''}`:`${index+1} ${short}${pending?' · 待核实':''}`;
    const width=[...text].reduce((n,c)=>n+(/[^\x00-\xff]/.test(c)?18:9),16),height=30;
    const [x1,y1,x2,y2]=pixels(r.box,image.width,image.height),cx=(x1+x2)/2,cy=(y1+y2)/2;
    const angles=x2-x1<width?[-25,0]:[0,-25];
    const candidates=[];
    for(const angle of angles){
      const rad=angle*Math.PI/180,w=width*Math.cos(rad)+height*Math.abs(Math.sin(rad)),h=height*Math.cos(rad)+width*Math.abs(Math.sin(rad));
      const points=[[x1,y1-h-9],[x1,y2+9],[x2+9,y1],[x1-w-9,y1]];
      for(let y=8;y+h<image.height;y+=44)for(const x of [8,image.width-w-8])points.push([x,y]);
      for(const [rawX,rawY]of points){
        const x=Math.max(4,Math.min(image.width-w-4,rawX)),y=Math.max(4,Math.min(image.height-h-4,rawY));
        const overlap=placed.reduce((sum,b)=>sum+Math.max(0,Math.min(x+w,b.x+b.w)-Math.max(x,b.x))*Math.max(0,Math.min(y+h,b.y+b.h)-Math.max(y,b.y)),0);
        const distance=Math.hypot(x+w/2-cx,y+h/2-cy);
        candidates.push({x,y,w,h,angle,score:overlap*1000+distance+(angle===angles[0]?0:50)});
      }
    }
    const best=candidates.sort((a,b)=>a.score-b.score)[0];placed.push(best);
    const anchorY=best.y+(best.angle<0?width*Math.sin(-best.angle*Math.PI/180):0);
    return `<g class="region-caption" data-caption-for="${escape(r.findingId)}" data-certainty="${pending?'pending':'high'}" data-tone="${uniformRed?'risk':'certainty'}" pointer-events="none" aria-hidden="true">
      <path d="M${number(cx)} ${number(cy)} L${number(best.x+best.w/2)} ${number(best.y+best.h/2)}"/>
      <g transform="translate(${number(best.x)} ${number(anchorY)}) rotate(${best.angle})"><rect width="${number(width)}" height="${height}" rx="4"/><text x="8" y="22">${escape(text)}</text></g></g>`;
  }).join('');
}

// The source image and ALL boxes share ONE SVG viewBox/contain transform.
// A homepage's object-fit:cover thumbnail is deliberately not annotated.
export function renderOverlay({image,analysisId,findings,result,visible=true,showLabels=false,uniformRed=false}) {
  if(!/^\/api\/cases\/site-worker\/image\?version=[a-f0-9]{64}$/.test(image.url??''))return '';
  if (![image.width,image.height].every(x=>Number.isFinite(x)&&x>0&&x<=20000))
    return `<img src="${escape(image.url)}" alt="施工现场原图，标注尺寸无效" style="max-width:100%;max-height:100%">`;
  const bound=result?.status==='located' && result.binding?.imageVersion===image.version &&
    result.binding?.analysisId===analysisId;
  const regions=visible && bound ? result.regions.filter(r=>validBox(r.box) &&
    findings.some(f=>f.id===r.findingId && f.spatial==='visible')) : [];
  // Paint broad context regions first so they cannot intercept smaller targets.
  const area=r=>(r.box[2]-r.box[0])*(r.box[3]-r.box[1]);
  const frames=[...regions].sort((a,b)=>area(b)-area(a)).map(r=>{
    // A missing region must not renumber the remaining findings.
    const index=findings.findIndex(f=>f.id===r.findingId);
    const [x1,y1,x2,y2]=pixels(r.box,image.width,image.height);
    const finding=findings[index],title=finding.label;
    const certainty=finding.classification==='supported'?'high':'pending';
    return `<g class="evidence-region" data-finding="${escape(r.findingId)}" data-certainty="${certainty}" data-tone="${uniformRed?'risk':'certainty'}" role="group" aria-label="位置${index+1}：${escape(title)}">
      <title>${escape(title)}</title><rect pointer-events="all" x="${number(x1)}" y="${number(y1)}" width="${number(x2-x1)}" height="${number(y2-y1)}"/>
      <rect class="number-background" x="${number(x1)}" y="${number(Math.max(0,y1-38))}" width="38" height="38"/>
      <text x="${number(x1+19)}" y="${number(Math.max(0,y1-38)+28)}" text-anchor="middle">${index+1}</text></g>`;
  }).join('');
  return `<svg class="photo-overlay" role="group" aria-label="施工现场原图与本轮风险位置" viewBox="0 0 ${image.width} ${image.height}" preserveAspectRatio="xMidYMid meet">
    <image role="img" aria-label="施工现场原图" href="${escape(image.url)}" width="${image.width}" height="${image.height}"/>${frames}${showLabels?captionLayout(regions,findings,image,uniformRed):''}</svg>`;
}
