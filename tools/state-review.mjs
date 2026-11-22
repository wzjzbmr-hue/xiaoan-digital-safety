// Build a screenshot-backed S0 UI review from a passing, source-pinned browser receipt.
// Run: node tools/state-review.mjs [--receipt test-results/voice/browser-qa.json] [--check]
import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const receiptFlag = args.indexOf('--receipt');
if (args.some((value, index) => value !== '--check' && value !== '--receipt' && !(receiptFlag >= 0 && index === receiptFlag + 1))) {
  throw new Error('Usage: node tools/state-review.mjs [--receipt FILE] [--check]');
}
const receiptFile = receiptFlag >= 0 ? args[receiptFlag + 1] : 'test-results/voice/browser-qa.json';
if (!receiptFile || receiptFile.startsWith('--')) throw new Error('--receipt requires a file');
const checkOnly = args.includes('--check');
const hash = value => createHash('sha256').update(value).digest('hex');
const e = value => String(value ?? '').replace(/[&<>"']/g, value => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[value]));
const slash = value => value.replaceAll('\\', '/');
const ensure = (condition, message) => { if (!condition) throw new Error(message); };
const inside = (directory, file) => file === directory || file.startsWith(directory + path.sep);
const projectPath = value => {
  const resolved = path.resolve(root, value);
  ensure(inside(root, resolved), 'Path escapes project: ' + value);
  return resolved;
};
async function filesUnder(directory) {
  const result = [];
  async function walk(current) {
    const entries = await readdir(current, {withFileTypes:true});
    for (const entry of entries.sort((a,b) => a.name.localeCompare(b.name, 'en'))) {
      const full = path.join(current, entry.name);
      ensure(!entry.isSymbolicLink(), 'Runtime snapshot cannot follow symlinks: ' + full);
      if (entry.isDirectory()) await walk(full);
      else if (entry.isFile()) result.push(slash(path.relative(root, full)));
    }
  }
  await walk(projectPath(directory));
  return result;
}
async function runtimeSnapshot() {
  const names = [...await filesUnder('src/ui'), ...await filesUnder('design')].sort();
  return Object.fromEntries(await Promise.all(names.map(async name => [name, hash(await readFile(projectPath(name)))])));
}
async function verifySnapshot(expected) {
  ensure(expected && typeof expected === 'object' && !Array.isArray(expected), 'Receipt requires a sourceSnapshot map');
  for (const [file, digest] of Object.entries(expected)) {
    ensure(/^(src|design)\/[^\\]+$/.test(file) && !file.split('/').includes('..'), 'Invalid runtime path: ' + file);
    ensure(typeof digest === 'string' && /^[a-fA-F0-9]{64}$/.test(digest), 'Invalid runtime hash: ' + file);
  }
  const actual = await runtimeSnapshot();
  const recorded = Object.keys(expected).sort(), live = Object.keys(actual).sort();
  ensure(JSON.stringify(recorded) === JSON.stringify(live), 'Runtime file set changed after browser QA');
  for (const file of live) ensure(actual[file] === expected[file].toLowerCase(), 'Runtime changed after browser QA: ' + file);
  return actual;
}
async function currentTheme() {
  const guide = process.env.DIAGRAM_STYLE_GUIDE || projectPath('docs/diagram-style.md');
  const bytes = await readFile(guide);
  const text = bytes.toString('utf8');
  const roles = {};
  for (const name of ['paper','paper-2','ink','muted','soft','rule-solid','accent','accent-tint','link']) {
    const row = text.split(/\r?\n/).find(line => line.startsWith('| `' + name + '` |'));
    const value = row?.split('|')[3]?.match(/`(#[a-fA-F0-9]{6})`/)?.[1];
    ensure(value, 'Customized style guide lacks role ' + name);
    roles[name] = value;
  }
  return {roles,styleGuideHash:hash(bytes),fontSource:'system Chinese font stack; user-approved blue/white, no shadows'};
}
const edge = (id,from,to,label,guard,action,points,labelAt,options={}) => ({id,from,to,label,guard,action,points,labelAt,...options});
const node = (id,label,x,y) => ({id,label,x,y,w:280,h:240});
const diagrams = [
  {
    id:'SR-00',title:'HOME与普通文字入口：显式进入才有数字人',scope:'普通HOME、文字问答与BI没有人物或语音连接；全屏语音只由明确入口启动。',width:880,height:880,
    nodes:[node('home','独立HOME欢迎页',40,120),node('workspace','普通文字问答',560,120),node('bi-plain','普通BI与同会话问答',560,520),node('voice-idle','显式进入全屏语音',40,520)],
    edges:[
      edge('SR-00-E01','home','workspace','使用/继续文字问答','点击次入口使用文字问答或继续当前问答；无需启动数字人。','进入当前会话的workspace；保留资料、草稿和历史，不创建语音session。',[[320,240],[560,240]],[440,208]),
      edge('SR-00-E02','workspace','bi-plain','打开普通BI','voice.active=false；点击BI导航或普通页面的BI入口。','显示数据与当前会话问答，不加载人物小窗，不申请媒体。',[[700,360],[700,520]],[708,428],{vertical:true}),
      edge('SR-00-E03','workspace','home','HOME/品牌返回','点击HOME或小安工作台品牌。','回独立欢迎页；当前问答、草稿和资料保留。普通页面不因导航启动语音。',[[560,320],[320,320]],[440,328],{below:true,return:true}),
      edge('SR-00-E04','home','voice-idle','显式进入全屏语音','用户明确点击进入全屏语音交互CTA；普通问答、历史回放或情境选择不会自动START。','START_VOICE创建新的预览session并进入人物舞台。本稿不连接真实数字人或计费服务；正式连接启停与计费须在真实依赖阶段验证。',[[180,360],[180,520]],[188,428],{vertical:true}),
    ],
  },
  {
    id:'SR-01',title:'语音内切换BI与明确结束',scope:'仅活动语音内的BI保留脸部小窗、聊天与ASR；挂断后成为无人物的普通BI。',width:880,height:880,
    nodes:[node('voice-idle','活动语音人物舞台',40,120),node('bi-open','语音BI与脸部人物小窗',560,120),node('voice-after-bi','退出BI但语音仍继续',560,520),node('bi-ended','BI挂断后回普通页面',40,520)],
    edges:[
      edge('SR-01-E01','voice-idle','bi-open','终稿：打开BI','未静音的新语句；final已确认且本utterance尚未consumed。临时结果不导航。','consume一次后执行打开BI；保持session、会话和ASR底条，脸部小窗仅在此语音模式显示，不另建问答。',[[320,240],[560,240]],[440,208]),
      edge('SR-01-E02','bi-open','voice-after-bi','终稿：退出BI','BI在活动语音内打开；退出指令final已确认并且尚未consumed。','CLOSE_DASHBOARD回人物；语音继续，最近看板快照和确认文字保留。此操作不是离开语音。',[[700,360],[700,520]],[708,428],{vertical:true}),
      edge('SR-01-E03','bi-open','bi-ended','明确结束语音','当前为语音内BI；用户点击结束语音。','END_VOICE结束本预览输入/回放及归属它的活动回答；BI与会话保留，人物、ASR和回放入口撤除。本S0不证明真实厂商停止计费。',[[560,280],[440,280],[440,640],[320,640]],[448,428],{vertical:true}),
    ],
  },
  {
    id:'SR-02',title:'整句实时识别、修订与单次处理',scope:'同一utterance的ASR投影；识别终稿与回答生成是独立状态。',width:880,height:880,
    nodes:[node('voice-idle','等待新的输入语句',40,120),node('asr-partial','临时识别文字',560,120),node('asr-revised','同一句实时纠正',560,520),node('asr-final','整句确认并处理一次',40,520)],
    edges:[
      edge('SR-02-E01','voice-idle','asr-partial','新句且未静音','voice.active，sessionId匹配，未静音；utteranceId未被使用或撤销。','ASR_START；后续partial仅替换识别文本，不创建回答或切换BI。',[[320,240],[560,240]],[440,208]),
      edge('SR-02-E02','asr-partial','asr-revised','同句更高修订','sessionId与utteranceId匹配；状态仍partial，revision更新。','用新整句替换旧partial；不是追加成两句话，也不提前提交。',[[700,360],[700,520]],[708,428],{vertical:true}),
      edge('SR-02-E03','asr-revised','asr-final','确认且仅处理一次','同句有效final；未取消且尚未consumed。','冻结终稿并consume一次；按意图创建本轮问答或仅执行BI控制。重复final、旧revision和迟到事件不再受理。',[[560,640],[320,640]],[440,608]),
    ],
  },
  {
    id:'SR-03',title:'完整回答与原文依据',scope:'详情视图投影；截图中的回放状态仅是代表组合，打开详情不改变回放或问答归属。',width:1240,height:560,
    nodes:[node('voice-answer','人物舞台的极简回答字幕',40,160),node('history-source','同会话完整回答与引用',480,160),node('evidence','章节条款与完整红色依据',920,160)],
    edges:[
      edge('SR-03-E01','voice-answer','history-source','完整回答/历史','已有当前会话消息；点击历史或完整回答。','OPEN_HISTORY呈现完整文本、图表、图片、引用；不重问、不挂断、不改变播放位置。',[[320,280],[480,280]],[400,248]),
      edge('SR-03-E02','history-source','evidence','点击本条引用','所点消息具备本条source；来源与消息归属匹配。','OPEN_EVIDENCE带returnTo=history；展示章节、条款、相邻原文，完整引用句标红，可展开父片段。',[[760,240],[920,240]],[840,208]),
      edge('SR-03-E03','evidence','history-source','返回历史','引用详情returnTo=history；点击返回历史或按Escape。','CLOSE_OVERLAY回历史，保留原会话、语音和字幕回放状态。',[[920,320],[760,320]],[840,328],{below:true,return:true}),
    ],
  },
  {
    id:'SR-04',title:'BI可见范围、语音分析与原图表',scope:'当轮分析绑定已固定的dashboardSnapshot；后续筛选不改写旧回答或旧图。',width:880,height:880,
    nodes:[node('bi-filtered','筛选到电气三班',40,120),node('bi-asr','在BI中持续识别',560,120),node('bi-answer','当前范围的回答字幕',560,520),node('history-chart','完整回答保留原图表',40,520)],
    edges:[
      edge('SR-04-E01','bi-filtered','bi-asr','新句：分析看板','可见BI范围已更新；语音未静音，新utterance开始。','ASR_START/partial修订；partial不提交、不生成图表，仍显示当前看板。',[[320,240],[560,240]],[440,208]),
      edge('SR-04-E02','bi-asr','bi-answer','终稿固定本轮范围','有效final且尚未consumed；使用本次受理时的看板范围。','创建同会话问题并固定dashboardSnapshot；示例分析与图表取同一数值，不随之后的筛选漂移。',[[700,360],[700,520]],[708,428],{vertical:true}),
      edge('SR-04-E03','bi-answer','history-chart','查看回答与图表','已完成回答携带chart；点击完整回答/历史。','渲染语义SVG和原范围标识；保留输入与语音底条。改变当前筛选不会重写这张历史图。',[[560,640],[320,640]],[440,608]),
    ],
  },
  {
    id:'SR-05',title:'字幕回放、立即静音与打断',scope:'上下两带分别展示输出回放和输入取消，二者不合成一个业务状态机。',width:1240,height:960,
    bands:[{x:40,y:56,text:'输出回放：只重显已完成回答，不重新生成'},{x:40,y:520,text:'输入取消：本句撤销后，迟到事件继续被隔离'}],
    nodes:[node('voice-answer','已回答内容的字幕回放',40,160),node('output-paused','字幕位置已暂停',480,160),node('history-replay','富历史中的字幕回放',920,160),node('asr-partial','尚未确认的临时语句',40,560),node('voice-muted','静音并撤销当前句子',480,560),node('voice-interrupted','打断并保留已有回答',920,560)],
    edges:[
      edge('SR-05-E01','voice-answer','output-paused','暂停字幕','voice.active=true；已完成回答正在字幕回放，messageId/playbackId匹配。普通RAG页没有回放入口，不会借此自动START。','PAUSE_OUTPUT冻结offset，不改变回答终态，不生成音频。',[[320,240],[480,240]],[400,208]),
      edge('SR-05-E02','output-paused','voice-answer','继续字幕','voice.active=true；同一已选回答处于paused，回放身份仍有效。','RESUME_OUTPUT从原offset继续；不新建问答、不申请声音。',[[480,320],[320,320]],[400,328],{below:true,return:true}),
      edge('SR-05-E03','voice-answer','history-replay','查看富历史','字幕回放中点击历史；当前回答已完成。','打开原完整回答及图表/引用；历史内可暂停、继续、结束或显式重播，均不重新生成。',[[180,160],[180,104],[1060,104],[1060,160]],[620,72]),
      edge('SR-05-E04','history-replay','voice-answer','返回舞台','历史打开且回放仍属当前会话；点击关闭历史。','返回极简字幕；保留messageId/playbackId和offset。',[[1060,400],[1060,456],[180,456],[180,400]],[620,424],{return:true}),
      edge('SR-05-E05','asr-partial','voice-muted','立即静音','当前为未确认语句；用户点击静音。','立即本地静音并取消本句；迟到partial/final不提交。已受理的独立回答可继续。',[[320,680],[480,680]],[400,648]),
      edge('SR-05-E06','asr-partial','voice-interrupted','明确打断','当前语句、回答或字幕回放有活动；用户点击打断。','撤销临时语句、停止当前活动回答及回放，保留已有内容；旧session/utterance/run/playback迟到事件无效。',[[180,800],[180,848],[1060,848],[1060,800]],[620,816]),
    ],
  },
  {
    id:'SR-06',title:'离开即结束、显式重进与局部降级',scope:'回HOME或文字问答结束本次语音；再次进入须显式新START。截图代表页面投影，不把旧字幕当作新session输入。',width:1240,height:1320,
    bands:[{x:40,y:56,text:'离开语音即结束；普通页面保留问答，不保留媒体连接'},{x:40,y:520,text:'人物错误只预选情境，显式进入后才展示局部降级'},{x:40,y:920,text:'普通图片路径：指定本条图片，不以预置结论冒充检测'}],
    nodes:[node('voice-after-bi','人物舞台与最近BI上下文',40,160),node('workspace-after-voice','回文字问答，语音已结束',480,160),node('home-after-voice','回HOME，语音已结束',920,160),node('voice-ended','明确挂断，历史仍保留',40,560),node('avatar-error','显式进入后的人物错误预演',480,560),node('bi-avatar-error','局部人物失败仍可使用BI',920,560),node('image-answer','普通会话中的图片回答',40,960),node('image-detail','点击指定图片查看大图',480,960)],
    edges:[
      edge('SR-06-E01','voice-after-bi','workspace-after-voice','回文字并结束','活动语音内点击返回文字问答并结束语音。','结束本预览session，清理本语音输入/回放及其活动回答；保留会话、资料、草稿、历史与独立文字任务，不留后台人物。',[[320,240],[480,240]],[400,208]),
      edge('SR-06-E02','workspace-after-voice','voice-after-bi','显式新进入语音','普通文字页的语音已结束；用户明确点击全屏语音导航。','新START_VOICE创建新session并重置ASR/回放，不复用已结束连接；保留业务会话与最近BI上下文。目标截图仅代表人物页面投影，旧输入字幕不构成新session事实。',[[480,320],[320,320]],[400,328],{below:true,return:true}),
      edge('SR-06-E03','voice-after-bi','home-after-voice','HOME并结束语音','活动语音内点击HOME或品牌返回。','结束本预览session后回欢迎页，保留当前问答与资料。真实数字人连接结束与停止计费不是S0已验证事实。',[[180,160],[180,104],[1060,104],[1060,160]],[620,72]),
      edge('SR-06-E04','voice-after-bi','voice-ended','明确挂断','当前为人物语音舞台；用户点击结束语音。','结束本语音输入/回放及归属它的活动回答；回普通文字页并保留历史、草稿和资料。浏览器返回不会自动重启。',[[280,400],[280,456],[440,456],[440,600],[320,600]],[448,468],{vertical:true}),
      edge('SR-06-E05','voice-ended','avatar-error','选择后显式进入','在预览说明中选人物不可用情境后，仍需在普通页明确点击全屏语音入口。','情境选择本身不START。只有显式新START才进入人物不可用预演；不调用厂商或麦克风，不推断真实计费。',[[320,680],[480,680]],[400,648]),
      edge('SR-06-E06','avatar-error','bi-avatar-error','有效终稿打开BI','已显式进入语音且人物处于不可用预演；输入有效且终稿只consume一次。','在当前活动语音中打开BI，保留ASR和聊天；局部人物失败不阻塞看板或问题受理。',[[760,680],[920,680]],[840,648]),
      edge('SR-06-E07','image-answer','image-detail','点击本条图片','普通会话的当前消息快照含指定图片；点击该图片。','OPEN_IMAGE展示所点图片与非真实检测声明；不启动数字人、不生成新的违章结论。关闭回原会话视图。',[[320,1080],[480,1080]],[400,1048]),
    ],
  },
];

function roundPath(points) {
  let result = `M${points[0][0]} ${points[0][1]}`;
  for (let index=1; index<points.length; index++) {
    const at=points[index], before=points[index-1], after=points[index+1];
    if (!after) {result+=` L${at[0]} ${at[1]}`;continue;}
    const dx=at[0]-before[0],dy=at[1]-before[1], nx=after[0]-at[0],ny=after[1]-at[1];
    ensure((dx===0 || dy===0) && (nx===0 || ny===0), 'Connector must be orthogonal');
    const radius=Math.min(8,Math.abs(dx||dy)/2,Math.abs(nx||ny)/2);
    const entry=[at[0]-Math.sign(dx)*radius,at[1]-Math.sign(dy)*radius];
    const exit=[at[0]+Math.sign(nx)*radius,at[1]+Math.sign(ny)*radius];
    const sweep=dx*ny-dy*nx>0?1:0;
    result+=` L${entry[0]} ${entry[1]} A${radius} ${radius} 0 0 ${sweep} ${exit[0]} ${exit[1]}`;
  }
  return result;
}
function labelWidth(value) {
  const width=Array.from(value).reduce((sum,character)=>sum+(/[^\u0000-\u007f]/.test(character)?12:7.5),0)+20;
  return Math.ceil(width/4)*4;
}
function renderSvg(diagram, screenshots, theme) {
  const c=theme.roles, prefix=diagram.id.toLowerCase();
  const markers=['arrow','arrow-accent','arrow-link'].map((name,index)=>`<marker id="${prefix}-${name}" markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto"><polygon points="0 0,8 3,0 6" fill="${index===1?c.accent:index===2?c.link:c.muted}"/></marker>`).join('');
  const paths=diagram.edges.map(item=>`<path data-edge="${item.id}" d="${roundPath(item.points)}" fill="none" stroke="${c.muted}" stroke-width="1.5" ${item.return?'stroke-dasharray="5 4"':''} marker-end="url(#${prefix}-arrow)"/>`).join('');
  const labels=diagram.edges.map(item=>{
    ensure(Array.from(item.label).length<=14,'Edge label exceeds 14 characters: '+item.id);
    const width=labelWidth(item.label),x=item.vertical?item.labelAt[0]:item.labelAt[0]-width/2,y=item.labelAt[1];
    return `<rect x="${x}" y="${y}" width="${width}" height="24" rx="2" fill="${c.paper}"/><text x="${x+width/2}" y="${y+16}" text-anchor="middle" fill="${c.soft}" font-size="12">${e(item.label)}</text>`;
  }).join('');
  const nodes=diagram.nodes.map(item=>{
    const shot=screenshots.get(item.id);
    return `<a href="#shot-${e(item.id)}" aria-label="查看完整截图：${e(shot.title)}"><rect x="${item.x}" y="${item.y}" width="${item.w}" height="${item.h}" rx="8" fill="${c.paper}" stroke="${c['rule-solid']}" stroke-width="1"/><text x="${item.x+16}" y="${item.y+28}" font-size="14" font-weight="600" fill="${c.ink}">${e(item.label)}</text><image x="${item.x+12}" y="${item.y+48}" width="256" height="160" href="${shot.dataUrl}" preserveAspectRatio="xMidYMid meet"/><text x="${item.x+16}" y="${item.y+228}" font-size="12" fill="${c.soft}">${e(shot.viewport.width)} × ${e(shot.viewport.height)} · 点击查看完整截图</text></a>`;
  }).join('');
  const bands=(diagram.bands??[]).map(band=>`<text x="${band.x}" y="${band.y}" fill="${c.muted}" font-size="14" font-weight="600">${e(band.text)}</text>`).join('');
  const legendY=diagram.height-64;
  return `<svg viewBox="0 0 ${diagram.width} ${diagram.height}" style="min-width:${diagram.width}px" role="img" aria-labelledby="${prefix}-title ${prefix}-desc"><title id="${prefix}-title">${e(diagram.title)}</title><desc id="${prefix}-desc">${e(diagram.scope)}每个节点均为通过浏览器检查的真实页面截图，点击可查看完整图片。</desc><defs>${markers}</defs><rect width="${diagram.width}" height="${diagram.height}" fill="${c.paper}"/>${paths}${labels}${nodes}${bands}<path d="M40 ${legendY}H${diagram.width-40}" fill="none" stroke="${c['rule-solid']}" stroke-width="1"/><text x="40" y="${legendY+28}" fill="${c.soft}" font-size="12">实线：条件触发　　虚线：返回或继续　　截图：代表性状态投影，非所有状态组合</text></svg>`;
}
function edgeTable(diagram) {
  return `<div class="table-scroll"><table><thead><tr><th>转移</th><th>触发与守卫</th><th>动作、保留与隔离</th></tr></thead><tbody>${diagram.edges.map(item=>`<tr><th scope="row"><code>${e(item.id)}</code><br>${e(item.label)}</th><td>${e(item.guard)}</td><td>${e(item.action)}</td></tr>`).join('')}</tbody></table></div>`;
}
function page(model,screenshots,theme) {
  const c=theme.roles;
  const css=`:root{color-scheme:light;--paper:${c.paper};--ink:${c.ink};--muted:${c.muted};--accent:${c.accent};--rule:${c['rule-solid']};font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;color:var(--ink);background:var(--paper)}*{box-sizing:border-box}html{scroll-behavior:auto}body{margin:0;font-size:14px;line-height:1.8}a{color:var(--accent);text-decoration:none}a:hover{text-decoration:underline}a:focus-visible,summary:focus-visible{outline:2px solid var(--accent);outline-offset:4px}header,main,footer{max-width:1360px;margin:auto;padding:32px 40px}header{padding-top:44px;border-bottom:1px solid var(--rule)}.eyebrow{font-size:12px;color:var(--muted);letter-spacing:.08em}h1{font-size:28px;margin:8px 0 12px;font-weight:600}header p{max-width:1000px;color:var(--muted);margin:8px 0}.verified{font-size:12px;color:var(--accent)}nav{display:flex;flex-wrap:wrap;gap:8px 20px;margin-top:21px;font-size:13px}main{padding-top:10px}.model-section{padding-top:30px;margin-top:10px;scroll-margin-top:12px;max-width:100%;min-width:0}.model-section h2{font-size:20px;font-weight:600;margin:0 0 8px}.section-description{color:var(--muted);margin:0 0 16px}.diagram-container{width:100%;max-width:100%;min-width:0;overflow-x:auto;border:1px solid var(--rule);border-radius:8px}svg{display:block;width:100%;height:auto;font-family:inherit}svg a:hover rect{stroke:var(--accent);stroke-width:2}.table-scroll{max-width:100%;overflow-x:auto;margin-top:16px}table{width:100%;border-collapse:collapse;font-size:13px;min-width:660px;text-align:left}th,td{padding:12px 14px;border-bottom:1px solid var(--rule);vertical-align:top}thead th{font-weight:600;background:${c['paper-2']}}tbody th{min-width:180px;font-weight:500}code{font:12px ui-monospace,"Cascadia Code",Consolas,monospace;color:var(--muted)}.responsive-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:16px}.responsive-grid a{display:block;padding:12px;border:1px solid var(--rule);border-radius:8px}.responsive-grid img{width:100%;height:230px;object-fit:contain;display:block;background:#fff}.responsive-grid span{display:block;font-size:12px;color:var(--muted);margin-top:8px}.snapshot{display:none;scroll-margin-top:20px;margin-top:22px;border-top:1px solid var(--rule);padding-top:22px}.snapshot:target{display:block}.snapshot h3{font-size:20px;margin:0 0 8px}.snapshot p{font-size:12px;color:var(--muted);overflow-wrap:anywhere}.snapshot img{display:block;width:auto;max-width:100%;height:auto;border:1px solid var(--rule);margin-top:14px}.snapshot-meta{display:flex;flex-wrap:wrap;gap:8px 22px}.gallery-hint,.boundary{color:var(--muted);font-size:13px}.receipt{font-size:12px;overflow-wrap:anywhere}footer{font-size:12px;border-top:1px solid var(--rule);color:var(--muted)}@media(max-width:700px){header,main,footer{padding:24px 16px}header{padding-top:28px}h1{font-size:24px}.model-section h2{font-size:18px}.responsive-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.responsive-grid img{height:200px}nav{gap:8px 14px}.diagram-container{border-radius:6px}}@media print{.diagram-container{overflow-x:visible}svg{min-width:0!important}.snapshot:target{display:block}header,main,footer{padding-inline:0}.responsive-grid{grid-template-columns:repeat(4,1fr)}}`;
  const sections=diagrams.map(diagram=>`<section class="model-section" id="${diagram.id.toLowerCase()}"><h2>${diagram.id}　${e(diagram.title)}</h2><p class="section-description">${e(diagram.scope)}</p><div class="diagram-container" tabindex="0" aria-label="${e(diagram.title)}，可横向滚动">${renderSvg(diagram,screenshots,theme)}</div>${edgeTable(diagram)}</section>`).join('');
  const responsive=model.responsiveScreens.map(id=>{const shot=screenshots.get(id);return `<a href="#shot-${e(id)}"><img src="${shot.dataUrl}" alt="${e(shot.title)}"><span>${e(shot.title)} · ${shot.viewport.width} × ${shot.viewport.height}</span></a>`;}).join('');
  const gallery=[...screenshots.values()].map(shot=>`<article class="snapshot" id="shot-${e(shot.id)}"><h3>${e(shot.title)}</h3><div class="snapshot-meta"><p>${shot.viewport.width} × ${shot.viewport.height}</p><p>截图SHA256：<code>${e(shot.sha256)}</code></p></div><p>${shot.asr? '识别文字：'+e(shot.asr):''}${shot.captionState? '　字幕状态：'+e(shot.captionState):''}</p><p><a href="#${diagrams.find(diagram=>diagram.nodes.some(item=>item.id===shot.id))?.id.toLowerCase() || 'responsive'}">返回对应状态图/布局检查</a>　<a href="#gallery">收起完整截图</a></p><img src="${shot.dataUrl}" alt="${e(shot.title)}的完整实际页面截图"></article>`).join('');
  const screenshotIndex=`<nav aria-label="全部已核验截图">${[...screenshots.values()].map(shot=>`<a href="#shot-${e(shot.id)}">${e(shot.title)}（${shot.viewport.width}px）</a>`).join('')}</nav>`;
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="description" content="通过浏览器测试与源码指纹核验的S0实际页面状态转移截图评审"><title>小安S0 · 实际页面状态转移评审</title><style>${css}</style></head><body><header><span class="eyebrow">S0 · ACTUAL UI STATE REVIEW</span><h1>小安实际页面状态转移评审</h1><p>真实可点击设计稿截图与转移条件。当前仅模拟ASR和无声字幕回放；未采集麦克风，未连接问答、数字人或视觉服务，不代表真实能力验收。</p><p class="verified">浏览器检查：${model.receipt.passed}/${model.receipt.checks}通过，失败项0；截图、运行源码文件集和SHA256已核对。</p><p>代表性截图，非所有状态组合。图中同一屏幕可用于不同状态轴的投影；不同节点的历史正文可能来自不同轮，不能据缩略图推断所有瞬间或完整事件序列。</p><nav>${diagrams.map(diagram=>`<a href="#${diagram.id.toLowerCase()}">${diagram.id} ${e(diagram.title)}</a>`).join('')}<a href="#responsive">响应式布局</a><a href="#gallery">完整截图</a></nav></header><main>${sections}<section class="model-section" id="responsive"><h2>响应式布局核验</h2><p class="section-description">390px与1280px截图是视口环境变化，不是业务转移；普通HOME/BI与活动语音分别核验。每图均来自同一份通过回执，点击可检查底部识别区、人物与BI布局。</p><div class="responsive-grid">${responsive}</div></section><section class="model-section" id="gallery"><h2>完整截图查看</h2><p class="gallery-hint">点击任意图中节点、上方布局截图或以下全部截图索引，在这里查看原尺寸图片。使用原生锚点与CSS :target，不需要JavaScript或网络。</p>${screenshotIndex}${gallery}</section><section class="model-section"><h2>保真边界与核验记录</h2><p class="boundary">保留全部回执截图和每条守卫/动作；只在图上缩短边标签。HOME/文字/普通BI不启动数字人，只有显式START才进入语音；离开到HOME或文字会结束预览session。导航、ASR、回放、看板快照与故障分开表达；没有把partial识别连到业务执行，没有把人物局部失败连成全局不可用。实际连接释放和停止计费仍需真实依赖验证。图片详情路径独立呈现，响应式变化不伪装成业务状态。未画出的组合不能视为已测试。</p><p class="receipt">回执：<code>${e(model.receipt.file)}</code><br>回执SHA256：<code>${model.receipt.sha256}</code><br>运行源码文件数：${Object.keys(model.sourceSnapshot).length}；模型与完整SHA256见<code>docs/state-review-model.json</code>。</p></section></main><footer>diagram-design · State machine · fit · balanced · engineer/mixed · 系统中文字体 · 蓝白无阴影 · 所有截图嵌入本HTML，无外部脚本或字体。</footer></body></html>
`;
}
async function main() {
  const receiptPath=projectPath(receiptFile);
  const receiptBytes=await readFile(receiptPath);
  const receipt=JSON.parse(receiptBytes.toString('utf8').replace(/^\uFEFF/,''));
  ensure(Number.isInteger(receipt.checks) && receipt.checks>0 && receipt.passed===receipt.checks, 'Browser receipt is not fully passing');
  ensure(Array.isArray(receipt.failures) && receipt.failures.length===0, 'Browser receipt contains failures');
  ensure(Array.isArray(receipt.checks_detail) && receipt.checks_detail.length===receipt.checks && receipt.checks_detail.every(item=>item.passed===true), 'Detailed browser checks do not match totals');
  const sourceSnapshot=await verifySnapshot(receipt.sourceSnapshot);
  ensure(Array.isArray(receipt.states) && receipt.states.length>0,'Receipt has no captured states');
  const screenshots=new Map();
  const allowed=projectPath('test-results/voice/states');
  for (const state of receipt.states) {
    ensure(/^[a-z0-9-]+$/.test(state.id) && !screenshots.has(state.id), 'Invalid or duplicate screenshot ID');
    ensure(state.viewport && Number.isInteger(state.viewport.width) && Number.isInteger(state.viewport.height) && state.viewport.width>0 && state.viewport.height>0, 'Screenshot lacks viewport: '+state.id);
    const file=projectPath(slash(state.file));
    ensure(inside(allowed,file) && path.extname(file).toLowerCase()==='.png','Only captured state PNGs are allowed: '+state.id);
    const bytes=await readFile(file);
    ensure(bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])),'Invalid PNG: '+state.id);
    ensure(typeof state.sha256==='string' && hash(bytes)===state.sha256.toLowerCase(),'Screenshot changed after browser QA: '+state.id);
    screenshots.set(state.id,{...state,file:slash(path.relative(root,file)),sha256:hash(bytes),dataUrl:'data:image/png;base64,'+bytes.toString('base64')});
  }
  const required=new Set(diagrams.flatMap(diagram=>diagram.nodes.map(item=>item.id)));
  for (const id of ['voice-390','bi-390','voice-1280','bi-1280','home-390','bi-plain-390'])required.add(id);
  for (const id of required)ensure(screenshots.has(id),'Required actual screenshot is missing: '+id);
  for (const diagram of diagrams) {
    ensure(diagram.nodes.length<=9 && diagram.edges.length<=12,'Diagram exceeds skill budget: '+diagram.id);
    const ids=new Set(diagram.nodes.map(item=>item.id));
    for (const item of diagram.edges)ensure(ids.has(item.from)&&ids.has(item.to),'Unknown endpoint: '+item.id);
    for (const item of diagram.nodes)for(const value of [item.x,item.y,item.w,item.h])ensure(value%4===0,'Node is off the 4px grid');
  }
  const theme=await currentTheme();
  const model={
    schemaVersion:1,
    scope:'S0 actual UI projection screenshots; synthetic ASR and silent caption playback, not real service acceptance',
    semanticPattern:'ordinary state machine with orthogonal presentation axes; no combined domain lifecycle invented',
    output:{format:'self-contained HTML + inline SVG + embedded PNG',size:'fit',detail:'balanced',audience:'engineer/mixed',maxNodes:9,maxEdges:12},
    theme,
    receipt:{file:slash(path.relative(root,receiptPath)),sha256:hash(receiptBytes),checks:receipt.checks,passed:receipt.passed,failures:[]},
    sourceSnapshot,
    diagrams,
    responsiveScreens:['voice-390','bi-390','voice-1280','bi-1280','home-390','bi-plain-390'],
    states:[...screenshots.values()].map(({dataUrl,...state})=>state),
    fidelityLedger:[
      'All receipt screenshots and exact screenshot hashes are retained; extra captures remain reachable in the full image gallery.',
      'Short labels are editorial summaries only; every edge keeps full guard and action in the generated table and model.',
      'HOME/text/plain BI never start media; only an explicit START enters voice. Leaving for HOME/text ends the preview session. Navigation, ASR, output replay, BI snapshot and local avatar degradation are separate projections. Screenshots are representative combinations, not exhaustive state vectors.',
      'Partial ASR never triggers BI navigation or question submission. Final processing is guarded by session/utterance identity and one consume.',
      'Images use the captured original PNG, not a redrawn mockup. Viewport changes are not business-state edges.',
    ],
  };
  const html=page(model,screenshots,theme);
  const json=JSON.stringify(model,null,2)+'\n';
  // Recheck after all input reads so a concurrent UI edit cannot silently enter the output.
  await verifySnapshot(sourceSnapshot);
  ensure(hash(await readFile(receiptPath))===hash(receiptBytes),'Receipt changed during generation');
  for(const shot of screenshots.values())ensure(hash(await readFile(projectPath(shot.file)))===shot.sha256,'Screenshot changed during generation: '+shot.id);
  const outputs=[['docs/state-review.html',html],['docs/state-review-model.json',json]];
  if(checkOnly) {
    for(const [file,value] of outputs)ensure(await readFile(projectPath(file),'utf8')===value,'Review output is stale: '+file);
    console.log('State review is current; receipt, screenshots and runtime fingerprint verified.');
  } else {
    await mkdir(projectPath('docs'),{recursive:true});
    for(const [file,value] of outputs)await writeFile(projectPath(file),value,'utf8');
    console.log(JSON.stringify({outputs:outputs.map(([file])=>file),diagrams:diagrams.length,states:screenshots.size,receiptHash:model.receipt.sha256,sourceFiles:Object.keys(sourceSnapshot).length},null,2));
  }
}
await main();
