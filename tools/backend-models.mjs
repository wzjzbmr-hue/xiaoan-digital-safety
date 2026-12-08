import {AUTH_POLICY,DEVICE_SCHEMA} from '../src/server/login-gate.mjs';
import {workPlanModules,workPlanRoutes,workPlanModels,workPlanDictionary} from './work-plan-models.mjs';
import {biModels,biModules,biRoutes,biDictionary} from './bi-models.mjs';
import {voiceModels,voiceRoutes,voiceModules,voiceDictionary} from './voice-models.mjs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {readFile, writeFile, readdir, mkdir} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {STORE_SCHEMA} from '../src/server/store.mjs';
import {LIMITS, RUN_STATUSES, STREAM_EVENTS} from '../src/server/contracts.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mode = process.argv[2] ?? '--check';
if (!['--write', '--check'].includes(mode) || process.argv.length > 3) throw new Error('Use node tools/backend-models.mjs --write|--check');
const sha = value => createHash('sha256').update(value).digest('hex');
const fence = String.fromCharCode(96).repeat(3);
const cell = value => String(value ?? '').replaceAll('|', '\\|').replaceAll('\n', ' ');
const table = (headings, rows) => [headings, headings.map(() => '---'), ...rows].map(row => '| ' + row.map(cell).join(' | ') + ' |').join('\n');
const diagram = source => fence + 'mermaid\n' + source.trim() + '\n' + fence;
const sourceText = new Map();
async function filesIn(directory) {
  const result = [];
  for (const entry of await readdir(path.join(root, directory), {withFileTypes: true})) {
    const relative = directory + '/' + entry.name;
    if (entry.isDirectory()) result.push(...await filesIn(relative));
    else if (entry.isFile()) result.push(relative);
  }
  return result.sort();
}
const sourceFiles = [...await filesIn('src/server'), ...await filesIn('src/shared'), ...await filesIn('src/voice-kit'), ...await filesIn('app'), 'assets/cases/site-worker.png', 'tools/backend-models.mjs', 'tools/voice-models.mjs', 'tools/bi-models.mjs', 'tools/work-plan-models.mjs', 'design/styles.css'].sort();
const sources = [];
for (const file of sourceFiles) {
  const bytes = await readFile(path.join(root, file)); sourceText.set(file, bytes.toString('utf8'));
  sources.push({path: file, bytes: bytes.length, sha256: sha(bytes)});
}
function reference(file, symbol, anchor = symbol) {
  const text = sourceText.get(file), index = text.indexOf(anchor);
  assert.ok(index >= 0, `${file}: missing semantic anchor ${anchor}; review the actual model`);
  return {path: file, symbol, line: text.slice(0, index).split('\n').length};
}
const refs = {
  http: reference('src/server/http.mjs', 'createApplication'),
  owner: reference('src/server/http.mjs', 'owner cookie boundary', 'const cookie ='),
  service: reference('src/server/conversation-service.mjs', 'createConversationService'),
  store: reference('src/server/store.mjs', 'createStore'),
  accept: reference('src/server/store.mjs', 'acceptRun'),
  documents: reference('src/server/documents.mjs', 'validateDocument'),
  evidence: reference('src/server/documents.mjs', 'verifyEvidence'),
  filter: reference('src/server/answer-stream.mjs', 'createAnswerFilter'),
  providers: reference('src/server/providers.mjs', 'createTextProvider'),
  diagnostics: reference('src/server/diagnostics.mjs', 'createDiagnostics'),
  recovery: reference('app/app.mjs', 'recover', 'async function recover('),
};
const fieldDescriptions = {
  conversations: {id:'会话ID', owner_id:'浏览器持有的owner cookie身份；不是账号', title:'首个问题形成的会话标题', draft:'服务端保存的文字草稿', active_run_id:'应用维护的当前活动run逻辑引用；未声明数据库外键', created_at:'创建时间', updated_at:'最近存储更新时间'},
  resources: {id:'资源ID', version:'不可变资料版本；HTTP上传使用正文SHA-256', conversation_id:'资料发起会话', name:'资料显示名', text:'持久化文本正文；不随普通会话API全量返回', hash:'正文SHA-256', state:'资料可用状态，受store校验而非数据库CHECK约束', active:'后续新轮是否选用；解绑不删除历史正文', created_at:'创建时间'},
  runs: {id:'全局run ID', conversation_id:'所属会话', idempotency_key:'同会话请求幂等键', request_digest:'question、retryRunId、BI请求引用/动作及显式选择的图片ID/版本的请求意图摘要，不是完整Manifest摘要', retry_run_id:'显式重试的原run逻辑引用；未声明数据库外键', manifest_json:'受理时冻结的问题、资料正文及版本、历史消息、可选图片ID/版本/URL和BI快照/本轮模式/动作；不保存Base64', status:'生成权威状态；accepted是事件，当前未独立持久为状态', seq:'该run持久化变更序号；不同于每HTTP连接的SSE序号', error_json:'失败的安全错误码和用户信息', created_at:'受理时间', updated_at:'最近run变更时间'},
  messages: {id:'消息ID', conversation_id:'所属会话', run_id:'关联run', role:'user或assistant', text:'问题或当前有效回答正文', status:'消息呈现状态；与run状态分开，取消呈现为stopped', sources_json:'本轮实际采用来源和原文核验信息', suggestions_json:'本轮建议问题数组', suggestions_status:'建议独立状态，不反写生成终态', provenance_json:'上传/知识库/模型/BI来源、检索状态与未联网声明；BI含程序统计与历史图快照；图片轮还保存同图版本观察/未知/findingId及可选annotation快照（坐标、条件、原文span关联、排序）', attachments_json:'本轮文本资料及图片元数据快照；图片kind=image、id/version/url，不含图像字节或资料全文', error_json:'消息的安全失败信息', created_at:'创建时间'},
};
const quoteIdentifier = value => '"' + String(value).replaceAll('"', '""') + '"';
const enumValues = expression => [...expression.matchAll(/'((?:[^']|'')*)'|(-?\d+(?:\.\d+)?)/g)].map(match => match[1] === undefined ? Number(match[2]) : match[1].replaceAll("''", "'"));
const db = new DatabaseSync(':memory:');
let schema;
try {
  db.exec('PRAGMA foreign_keys=ON'); db.exec(STORE_SCHEMA);
  const tables = db.prepare("SELECT name,sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(item => {
    const checks = [...item.sql.matchAll(/(\w+)\s+[^,\n]*?\bCHECK\s*\(\s*\1\s+IN\s*\(([^)]*)\)\s*\)/gi)].map(match => ({column:match[1], values:enumValues(match[2]), enforcement:'database CHECK'}));
    const foreignKeys = db.prepare('PRAGMA foreign_key_list(' + quoteIdentifier(item.name) + ')').all().map(fk => ({id:fk.id, sequence:fk.seq, column:fk.from, targetTable:fk.table, targetColumn:fk.to, onUpdate:fk.on_update, onDelete:fk.on_delete}));
    const columns = db.prepare('PRAGMA table_info(' + quoteIdentifier(item.name) + ')').all().map(column => {
      assert.ok(fieldDescriptions[item.name]?.[column.name], `Missing field meaning: ${item.name}.${column.name}`);
      return {position:column.cid, name:column.name, type:column.type, notNull:Boolean(column.notnull), primaryKeyOrder:column.pk, defaultSql:column.dflt_value,
        databaseEnum:checks.find(check => check.column === column.name)?.values ?? null, description:fieldDescriptions[item.name][column.name]};
    });
    const indexes = db.prepare('PRAGMA index_list(' + quoteIdentifier(item.name) + ')').all().map(index => ({name:index.name, unique:Boolean(index.unique), origin:index.origin,
      columns:db.prepare('PRAGMA index_info(' + quoteIdentifier(index.name) + ')').all().sort((a,b) => a.seqno-b.seqno).map(part => part.name)})).sort((a,b) => a.name.localeCompare(b.name));
    return {name:item.name, sql:item.sql, columns, foreignKeys, indexes, checks};
  });
  assert.equal(tables.length, 4, 'Review the actual ER when the number of tables changes');
  assert.deepEqual(tables.find(item => item.name === 'runs').columns.find(item => item.name === 'status').databaseEnum, [...RUN_STATUSES]);
  schema = {source:'STORE_SCHEMA executed in an isolated in-memory SQLite; PRAGMA table_info/foreign_key_list/index_list/index_info', sqlSha256:sha(STORE_SCHEMA), tables};
} finally { db.close(); }
const authDB=new DatabaseSync(':memory:');authDB.exec(DEVICE_SCHEMA);
const deviceDescriptions={token_hash:'设备随机凭证的SHA-256；不保存凭证明文',credential_version:'当前账号密码配置的摘要；换凭据使旧设备失效',fingerprint_hash:'浏览器UA的SHA-256，仅诊断，不能用于放行',created_at:'登记时间Unix毫秒',expires_at:'固定30天到期Unix毫秒'};
const authentication={policy:AUTH_POLICY,database:'trusted-devices.sqlite（独立于四张业务表）',tables:[{name:'trusted_devices',columns:authDB.prepare('PRAGMA table_info(trusted_devices)').all().map(c=>({name:c.name,type:c.type,primaryKey:Boolean(c.pk),description:deviceDescriptions[c.name]}))}],sessions:'进程内Map，12小时；设备凭证可重新建立会话；退出撤销同设备全部会话',credentials:'私有配置仅保存scrypt verifier，不存明文密码'};authDB.close();
const routes = [
  ['GET','/login/','无','已批准C版HTML/MP4/海报','公开静态白名单；不初始化人物或麦克风'],
  ['GET','/api/auth/session','可选会话/设备cookie','authenticated/expiresAt','有效设备可重建会话；不返回凭证'],
  ['POST','/api/auth/login','username/password JSON','authenticated/expiresAt/deviceExpiresAt','同来源；正确密码自动登记设备；有频率限制'],
  ['POST','/api/auth/logout','{}','ok','同来源；撤销设备及其所有会话；关闭在途连接'],
  ['GET','/api/cases/:id/image?version=:sha256','已知caseId与严格版本','PNG原件','启用登录时需认证；不创建owner cookie；版本不符拒绝'],
  ['GET','/api/status','无','stage/capabilities/uploads/diagnostics/storage','启用登录时需认证；缺owner cookie会创建owner'],
  ['GET','/api/conversations','无','conversations摘要列表','仅当前owner'],
  ['POST','/api/conversations','JSON对象','conversation','创建归当前owner的会话'],
  ['GET','/api/conversations/:id','无','conversation含资源元数据与消息','会话owner；无权与不存在均404'],
  ['PATCH','/api/conversations/:id','{draft:string}','{ok:true}','会话owner'],
  ['POST','/api/conversations/:id/resources','{name,text}','resource元数据','会话owner；只TXT/MD；最多20份活动资料'],
  ['DELETE','/api/conversations/:id/resources/:rid','无','{ok:true}','会话owner；解绑后历史版本仍保留'],
  ['POST','/api/conversations/:id/turns','{question,idempotencyKey,retryRunId?,imageCaseId?}','SSE事件流','会话owner；文本服务缺失503；容量满429'],
  ['GET','/api/conversations/:id/submissions/:key','无','{state:accepted,runId}或{state:not_found}','会话owner；用于未知受理的一次核对'],
  ['GET','/api/runs/:id','无','{run:{id,conversationId,status,seq,error},messages}','run所属会话owner；不返回Manifest'],
  ['POST','/api/runs/:id/evidence/verify','{}','{sources}','run所属owner；仅completed；同run并发合并；核验同版本已存原文，不重答'],
  ['POST','/api/runs/:id/cancel','客户端发送{}；服务端不读取正文','{run}','run所属会话owner；仅running可取消'],
].map(([method,url,request,response,permission]) => ({method,path:url,request,response,permission,source:refs.http}));
const modules = [
  ['src/shared/demo-cases.mjs','仅预置问题与原图元数据，不含任何回答或固定建议'],
  ['src/server/image-analysis.mjs','M07最小图片观察边界：校验原图版本、调用视觉端口、绑定findingId与未知；无可靠框不画框'],
  ['src/server/image-annotation.mjs','M07可关闭的同轮风险复核/定位：绑定图片版本与run，校验原文span和坐标，40秒保护，失败保留原观察'],
  ['src/server/annotation-provider.mjs','仅当前Qwen review协议；独立地址/模型/私有鉴权，不进入会话或页面'],
  ['src/shared/image-priority.mjs','按同一引用记录的正式级别优先，再按依据中的风险后果；最多五个可定位发现，不把确定性当等级'],
  ['app/image-result.mjs','同轮绑定验证、标注图/说明/大图及失败反馈；旧历史不补造坐标'],
  ['app/image-overlay.mjs','原图与框共用SVG坐标变换；红色半透明框与短行为标签'],
  ['app/answer-format.mjs','已完成回答的安全加粗/标题及同一表格阅读排版；流中仍按Text节点增量'],
  ['app/source-reader.mjs','安全原文阅读：保留来源字符偏移的表格排版与逐字高亮'],
  ['app/app.mjs','正式文字入口：会话/草稿/上传/当前消息、来源阅读、停止与一次恢复核对'],
  ['src/server/http.mjs','本机HTTP传输、静态白名单、cookie/来源检查与能力装配'],
  ['src/server/conversation-service.mjs','受理、检索、生成、取消、引用与建议的当前请求编排'],
  ['src/server/documents.mjs','TXT/MD校验、本地分片检索、字面依据核验及建议格式校验'],
  ['src/server/answer-stream.mjs','构造模型上下文、隐藏附属metadata并分离正文'],
  ['src/server/providers.mjs','文本/视觉流与知识库检索适配、取消/超时和上游协议边界'],
  ['src/server/store.mjs','SQLite事务、owner归属、Manifest、幂等、生成终态与重启恢复'],
  ['src/server/diagnostics.mjs','受限私有诊断文本日志，失败旁路'],
].map(([file,responsibility]) => ({file,responsibility}));
const models = {
  'S1-C01': {title:'实际组件依赖（逻辑职责）', kind:'flowchart', source: `flowchart LR
  APP["正式UI 问题目录无答案"] --> HTTP["HTTP校验与能力装配"]
  HTTP --> SERVICE["M02当前请求编排"]
  SERVICE --> STORE["M08 Store与SQLite"]
  SERVICE --> DOC["M03资料 依据 上下文"]
  SERVICE --> IMAGE["M07版本化图片观察"]
  IMAGE --> GROUND["可替换review及locate适配器"]
  SERVICE --> PROVIDER["文本 检索 视觉适配器"]
  IMAGE --> PROVIDER
  SERVICE --> LOG["M08旁路诊断日志"]`},
  'S1-I01': {title:'指定图片案例活动流程（当前请求内）', kind:'flowchart', source: `flowchart TD
  A["点击案例 新会话 原图与问题"] --> B["校验案例版本 冻结Manifest"]
  B --> C["真实视觉观察"]
  C --> D["相关规程检索"]
  D --> G{"启用可选定位"}
  G -->|是| H["依据复核 定位 排序 最多五框"]
  G -->|否| E["条件化回答与逐字依据核验"]
  H -->|成功 使用同一发现| E
  H -->|失败或40秒超时 保留观察| E
  E --> F["完成 当前消息出图 原图引用持久化"]
  B --> X["明确失败 保留原输入"]
  C --> X
  E --> X
  C --> Z["停止 撤销run有效性"]
  D --> Z
  H --> Z
  E --> Z`},
  'S1-Q01': {title:'实际当前轮交互及取消', kind:'sequenceDiagram', source: `sequenceDiagram
  participant UI as 正式文字UI
  participant HTTP as HTTP
  participant SVC as 编排
  participant DB as Store与SQLite
  participant P as 文本 检索 视觉适配器
  participant IMG as M07图片观察
  participant G as 可选review适配器
  UI->>HTTP: POST turns(question,key,retryRunId?,imageCaseId?)
  HTTP->>SVC: answer(owner,conversation,input)
  SVC->>DB: acceptRun冻结输入或复用已有受理
  DB-->>SVC: run与消息及cancelledRunId
  SVC-->>HTTP: accepted
  HTTP-->>UI: SSE accepted
  opt 本次新受理且未取消
    opt manifest包含图片
      SVC->>IMG: 原图片版本 问题 signal
      IMG->>P: inspect原图字节
      P-->>IMG: 可见观察与不确定项
      IMG-->>SVC: 同版本findingId 无可靠框则null
    end
    SVC->>P: 可选检索
    opt 有图片且启用定位
      SVC->>G: review原图 当前依据span 观察 question signal
      G-->>SVC: 发现 条件 依据ID
      SVC->>G: locate原图 最多五个物理目标 signal
      G-->>SVC: 归一化xyxy或null
      Note over SVC,G: 40秒保护和run有效性检查；失败保留原观察；取消丢弃迟到结果
    end
    SVC->>P: 使用同一发现生成当前回答
    P-->>SVC: 真实文本增量与协议完成
    opt 附属信息缺失或引用未匹配
      SVC->>P: 最多一次同轮附属核验补取
      Note over SVC,P: 12秒保护上限，失败保留有效正文
    end
    SVC->>DB: 匹配running才追加或完成
    SVC-->>HTTP: delta及answer_done
    HTTP-->>UI: 当前消息增量 来源 provenance.annotation
    Note over UI,DB: answer_done直接更新标注区域；历史读取同轮快照不再调用定位
    SVC->>DB: 独立保存建议或建议失败
  end
  SVC-->>HTTP: done(权威status)
  HTTP-->>UI: 结束本次请求
  Note over UI,DB: 停止或断流由应用取消；新受理撤销旧run有效性，不等上游清理
  Note over UI,HTTP: 未确认时查原键和run一次；不循环轮询ready或确认播报`},
  'S1-S01': {title:'实际生成状态', kind:'stateDiagram-v2', source: `stateDiagram-v2
  direction LR
  [*] --> running: acceptRun新受理
  running: running 生成中
  running --> completed: completeAnswer保存正文与来源
  running --> failed: 明确失败或启动恢复server_restarted
  running --> cancelled: 停止或新run取代或传输断开
  completed: completed 已完成
  completed --> [*]
  failed --> [*]
  cancelled --> [*]`},
};
models['S4-S01']={title:'同轮可选标注状态与用户反馈',kind:'stateDiagram-v2',source:`stateDiagram-v2
  [*] --> disabled: 未启用或未装配
  [*] --> reviewing: 有图且已装配
  reviewing --> located: 有有效坐标且run仍有效
  reviewing --> no_regions: 复核成功但无可靠位置
  reviewing --> unavailable: 协议故障或40秒超时
  reviewing --> discarded: 取消或旧run失效
  located --> [*]: 当前answer_done带图 持久化快照
  no_regions --> [*]: 保留文字与原图 说明未定位
  unavailable --> [*]: 保留原观察和文字 说明未定位
  disabled --> [*]: 保持原问答
  discarded --> [*]: 不保存标注 不补发旧答案`};
Object.assign(models,voiceModels,biModels,workPlanModels);
modules.push({file:'src/server/login-gate.mjs',responsibility:'独立登录边界、scrypt校验、持久设备凭证和在途连接撤销，不访问业务正文'},{file:'app/auth-client.mjs',responsibility:'401跳转、退出前停止媒体、跨标签退出和会话续期'});
models['AUTH-S01']={title:'实际登录与设备状态',kind:'stateDiagram-v2',source:`stateDiagram-v2
 [*] --> SignedOut
 SignedOut --> Checking: 提交账号密码
 Checking --> SignedOut: 错误或连接失败／保留账号可重试
 Checking --> Remembered: 密码正确／自动登记设备
 Remembered --> Active: 签发12小时会话
 Active --> Remembered: 会话到期或服务重启
 Remembered --> Active: 设备未到期／自动续建会话
 Active --> SignedOut: 主动退出／停止媒体并撤销设备全部会话
 Remembered --> SignedOut: 设备30天到期或凭据变更
`};
routes.push(...biRoutes,...workPlanRoutes);modules.push(...biModules,...workPlanModules);
routes.push(...voiceRoutes.map(route=>({...route,source:refs.http})));
modules.push(...voiceModules);
const er = ['erDiagram'];
for (const item of schema.tables) {
  er.push('  ' + item.name + ' {');
  for (const column of item.columns) {
    const keys = [column.primaryKeyOrder ? 'PK' : '', item.foreignKeys.some(fk => fk.column === column.name) ? 'FK' : ''].filter(Boolean);
    er.push('    ' + column.type + ' ' + column.name + (keys.length ? ' ' + keys.join(',') : ''));
  }
  er.push('  }');
}
for (const item of schema.tables) for (const fk of item.foreignKeys) er.push('  ' + fk.targetTable + ' ||--o{ ' + item.name + ' : "' + fk.column + ' FK"');
models['S1-E01'] = {title:'实际四表ER（只画DDL外键）',kind:'erDiagram',source:er.join('\n')};
const traceability = [
  {requirements:['R01','R02','R04','R14'],tests:['T04','T07','T12'],acceptance:['A02','A06'],code:['app/app.mjs','src/server/conversation-service.mjs'],testFiles:['tests/backend.test.mjs']},
  {requirements:['R03'],tests:['T05','T06','T22'],acceptance:['A03','A11'],code:['src/server/store.mjs','src/server/documents.mjs'],testFiles:['tests/store.test.mjs','tests/backend.test.mjs']},
  {requirements:['R05'],tests:['T08','T09'],acceptance:['A04'],code:['src/server/documents.mjs','src/server/providers.mjs'],testFiles:['tests/backend.test.mjs','tests/providers.test.mjs']},
  {requirements:['R06'],tests:['T10','T11'],acceptance:['A05'],code:['src/server/conversation-service.mjs','src/server/answer-stream.mjs'],testFiles:['tests/backend.test.mjs']},
  {requirements:['R09'],tests:['T07'],acceptance:['A06'],code:['src/server/store.mjs','src/server/conversation-service.mjs'],testFiles:['tests/store.test.mjs','tests/backend.test.mjs']},
  {requirements:['R15'],tests:['T23'],acceptance:['A11'],code:['src/server/diagnostics.mjs'],testFiles:['tests/backend.test.mjs']},
  {requirements:['R03','R11'],tests:['T21'],acceptance:['A03'],code:['src/server/image-analysis.mjs','src/server/providers.mjs','src/shared/demo-cases.mjs'],testFiles:['tests/image-cases.test.mjs']},
  {requirements:['R04','R09','R11','R16'],tests:['T07','T21'],acceptance:['A06'],code:['src/server/image-annotation.mjs','src/server/annotation-provider.mjs','src/shared/image-priority.mjs','app/image-result.mjs'],testFiles:['tests/image-annotation.test.mjs']},
  {requirements:['R16'],tests:['T01','T22'],acceptance:['A01','A11'],code:['tools/backend-models.mjs'],testFiles:[]},
].map(item => ({...item,stage:item.requirements.includes('R11')?'S1+S4限定案例':'S1',meaning:'相关范围映射，非整项已通过；T22完整运维与其他阶段变体仍另行验收'}));
traceability.push({requirements:['R02','R03','R04','R05','R06','R16'],stage:'S1周计划案例',tests:['T04','T07','T09','T10','T22'],acceptance:['A02','A03','A04','A11'],code:[...workPlanModules.map(m=>m.file),'app/app.mjs','src/server/store.mjs','src/server/documents.mjs'],testFiles:['tests/work-plan.test.mjs','tests/work-plan-context.test.mjs','tests/work-plan-evidence.test.mjs','tests/document-focus.test.mjs'],meaning:'日期、统计、持久上下文与表格引用；真实外部测试须获业务字段外发授权，用户验收另记'});
const contract = {
  version:'S1-S2-S3-actual-3',kind:'actual_implementation_projection',stage:'S1+S2+S3候选',
  verification:{generator:'schema/constants/snapshot consistency only',tests:'linked, not executed by this generator',realProviders:'not certified here',userAcceptance:'not claimed',fullS1Passed:false,evidenceLocation:'status.md / verification.json；各自记录版本及真实或替身边界'},
  sourceSnapshot:{algorithm:'sha256',digest:sha(JSON.stringify(sources)),files:sources},
  authentication,modules,references:refs,routes,limits:LIMITS,runStatuses:RUN_STATUSES,stream:{transport:'POST response SSE',envelope:['type','runId','seq','payload'],events:STREAM_EVENTS,sequenceScope:'Each HTTP connection starts from 1; store run.seq is independent'},
  actualSchema:schema,voiceDictionary,biDictionary,workPlanDictionary,models,traceability:[...traceability,{requirements:['R01','R02','R04','R09','R10','R12','R14','R16'],stage:'S3候选',tests:['T18','T19','T20','T24'],acceptance:['A09','A12'],code:biModules.map(m=>m.file),testFiles:['tests/bi.test.mjs','tests/bi-evidence.test.mjs','tests/bi_evidence_qa.py','tests/bi_ui.py'],meaning:'当前控制/分析范围自测与用户验收分别记录'},{requirements:['R07','R08','R09','R12','R15','R16'],stage:'S2候选',tests:['T13','T14','T15','T16','T22','T23'],acceptance:['A07','A08','A11'],code:voiceModules.map(m=>m.file),testFiles:['tests/voice-gateway.test.mjs','tests/voice-interaction.test.mjs','tests/voice-media-failure.test.mjs','tests/pending-avatar.test.mjs','tests/voice-deadline.test.mjs','tests/voice-replay.test.mjs','tests/voice-http.test.mjs','tests/voice_fault_ui.py','tests/input-devices.test.mjs','tests/microphone_ui.py'],meaning:'部分实际与替身场景；完整阶段和用户验收未通过'}],
  boundaries:{identity:'optional password/device login gate + independent owner cookie conversation boundary; no enterprise identity',input:'Manifest freezes question/resources/history/image and server-resolved BI snapshot; control mode only current round',retry:'new runId from original Manifest; new healthy compatible provider may be used',cancel:'application authority invalidates run before async provider cleanup; remote cost termination not guaranteed',recovery:'single explicit submission-key/run lookup, never normal ready polling',uploads:'txt/md normalized text up to LIMITS.uploadBytes; HTTP maximum 20 active resources',citations:'literal substring verified; not automatic semantic or legal validation; absent locator/version/parent are not fabricated',suggestions:'exactly three valid distinct strings or independent failed state; malformed/oversized metadata does not fail valid text',knowledge:'local uploads/retrieval/model provenance; searchedWeb=false',unconnected:['independent TTS','web search','voiceprint'],noFallback:'formal app never imports design fixtures and never falls back to prerecorded answers'},
};
const refLink = ref => '[' + ref.path + ':' + ref.line + '](../' + ref.path + '#L' + ref.line + ')';
const biDetails='## S3实际BI数据与控制字典\n\n'+table(['字段/边界','含义'],Object.entries(biDictionary).map(([k,v])=>[k,typeof v==='string'?v:JSON.stringify(v)]));
const dictionary = schema.tables.map(item => '### ' + item.name + '\n\n' + table(['字段','SQLite类型','NOT NULL（PRAGMA）','PK序号','默认SQL','DB枚举','含义'], item.columns.map(column => [column.name,column.type,column.notNull,column.primaryKeyOrder,column.defaultSql,column.databaseEnum ? JSON.stringify(column.databaseEnum) : '未声明CHECK枚举',column.description])) + '\n\n唯一索引：' + item.indexes.filter(index => index.unique).map(index => '(' + index.columns.join(', ') + ')').join('；') + '。').join('\n\n');
const output = `# S1＋S2＋S3候选｜实际后端、数据与交互模型

由 tools/backend-models.mjs 根据当前代码、导入契约与内存SQLite PRAGMA生成。此文说明已经写入的实现，不以模型生成或测试路径代替业务验收。源码摘要：${contract.sourceSnapshot.digest}。详细字段、来源摘要和R/S/T/A映射见 [backend-contract.json](backend-contract.json)。正式入口为 /app/，旧 /design/ 是独立UI预览，正式HTTP静态白名单不提供设计夹具。

当前是同一Node进程中的模块化实现，SQLite本地持久化。没有独立问答任务队列、轮询ready、确认交付或确认播报流程。S2实时识别/百度数字人已在隔离候选接入；S3真实BI、完整S4通用图片及网络搜索未接；指定PNG案例已接真实视觉端口，属限定增量；首版没有声纹控件或运行依赖。此文件不宣称完整S1或真实供应商效果通过。

## 实际登录与设备字典

登录为HTTP/ASR WebSocket的外层边界；四张业务表与owner归属不变。设备证据不以UA/屏幕参数作为放行条件。启用配置缺失须启动失败。详见 [登录部署说明](login-production-20261208.md)。

${table(['字段','类型','含义'],authentication.tables[0].columns.map(c=>[c.name,c.type,c.description]))}

${diagram(models['AUTH-S01'].source)}

## 实际组件与当前轮流程

${table(['源码模块','实际职责'],modules.map(item=>[item.file,item.responsibility]))}

${models['S1-C01'].title}（S1-C01；实现视图，箭头为公开调用依赖）。

${diagram(models['S1-C01'].source)}

${models['S1-Q01'].title}（S1-Q01；循环文本增量在图中合并为一条消息；复用受理不再次调用提供器）。

${diagram(models['S1-Q01'].source)}

## HTTP、权限与流事件

${table(['方法','路径','输入','返回','权限与边界'],routes.map(route=>[route.method,route.path,route.request,route.response,route.permission]))}

当前开发服务只接受本机localhost/127.0.0.1及匹配的Origin；静态资源为显式白名单。JSON写入按Content-Type/大小校验，cancel请求不使用正文。预置图片GET不创建owner cookie；其他API的owner来自服务端随机生成、HttpOnly/SameSite=Strict、30天有效的xiaoan_owner cookie，SQLite操作按所属会话校验；跨owner与不存在统一404。它是浏览器持有的隔离凭证，不是登录、账号或企业权限体系；丢失cookie没有账号找回入口。凭据留服务端，公共API不返回Manifest，普通资源列表不含text；已采用引用的片段/相邻/父段可由其owner阅读，小资料可能包含完整原文。证据：${refLink(refs.owner)}。

流为同一次POST的text/event-stream，事件封套type/runId/seq/payload；连接内seq从1递增，与run持久seq分开。15秒心跳是注释，不伪造进度；EOF本身不构成answer_done。提供器须确认其业务完成（当前文本适配以[DONE]收口），截断按协议失败处理。

${table(['事件','payload字段'],Object.entries(STREAM_EVENTS).map(([name,fields])=>[name,fields.join(', ')]))}

${table(['限制（当前配置值，不是SLO）','数值'],Object.entries(LIMITS))}

## 输入、取消、重试与恢复

- 会话、草稿、资源、消息与run保存在SQLite。受理事务冻结Manifest.question、resources（原正文/版本/hash）与history（role/content）；一会话只一个活动生成，新受理原子取消旧run并保部分文字。文字切会话不取消原会话生成，结果仍写原归属。
- 幂等键在同会话唯一。request_digest取规范化question及retryRunId，显式选择图片时另含图片ID/版本；同键同意图复用原受理，不因后来历史/资料变化重新取输入；同键不同意图409。幂等恢复不是新的真实执行。
- 用户明确重试使用新键、新runId、retryRunId，沿用原Manifest，问题不同则拒绝。A解绑后新增B仍按A原轮资料/历史重试；生成不读取已变的当前附件。当前实现没有通用attempt平台或运行期插件热卸载。
- running才可append/complete/failed/cancelled；取消先由本地应用事务撤销有效性，然后异步abort上游。无法据此保证远端计算或计费已终止。只保留有效正文，不将错误信息拼进答案。
- POST传输断开后服务端取消对应活动run；若客户端未确认受理，先以原键查一次、再查run快照，未找到由用户按同键显式重试。已知run通过明确“核对本轮状态”单次查询；没有持续轮询或自动重问。恢复不自动重连生成或补播。
- 服务启动一次打开store；遗留running标failed/server_restarted并保部分正文、原Manifest和草稿，清活动引用；completed来源/建议及解绑版本仍可读。当前不支持多服务器并发共享一个store启动恢复；业务数据尚未设置TTL/物理清理。

${models['S1-I01'].title}（S1-I01；检索失败按既有来源规则降级并说明，不伪造规程；B前失败不创建run）。\n\n${diagram(models['S1-I01'].source)}\n\n${models['S1-S01'].title}（S1-S01；accepted事件与running持久态分开；重试创建另一run）。

${diagram(models['S1-S01'].source)}

${models['S4-S01'].title}（S4-S01；独立于run持久状态）。

${diagram(models['S4-S01'].source)}

## 资料、依据和建议的真实性边界

- HTTP接收TXT/Markdown文本，服务端以UTF-8字节数限制为${LIMITS.uploadBytes}（2MiB），每会话最多20份活动资料；浏览器可将带BOM的UTF-16转成文本再上传，仍受转换后字节限制。PDF、扫描OCR、通用图片上传尚未接入；预置test.png经同一turn链路真实识别并可选复核/定位。上传绑定发起会话；解绑只影响后续新轮，旧资源版本和引用不改写。
- 小文档检索由documents模块按真实标题边界和长度分片、中文重叠双字/英文词评分取候选；可加配置的外部检索，未配置时仍可用上传资料。没有向量数据库或无限文档支持承诺；历史/资料实际输入预算按LIMITS处理。
- 仅正文实际出现的编号才形成采用来源。metadata引用编号兼容纯数字或单一[数字]包装。若模型误将点分条款号填入source，只有完整引文在正文实际采用的来源中逐字唯一，才可确定归位；明确错绑ID、未知数字ID、多个采用源同文均不归位，verificationMethod记录declared_id/unique_verbatim_quote/unverified；模型给出的完整引文必须是该候选原文中至少8字符的逐字子串（仅允许忽略排版空白后映射回实际原文），才标verified；支持同来源多条逐字依据。verified只证明字面包含，不自动证明推理充分、规程有效或已由领域人员复核。未匹配标unverifiable，不臆造红色依据。历史引用打开时可按原run重新核验，只更改引用依据，不改回答/原文版本/建议；引用编号沿用正文实际ID，不连续重排。原文阅读将标准Markdown与保留边界的折叠表格排成真实行列，保持空单元格、数值及原文高亮偏移；标准Markdown按显式行/分隔行辨别空白单元格；行标签、明确分组和重复注释使用对应表格语义。缺表头明确提示，不完整行不跨行借值；所有外来HTML按文本转义。结构审计见table-structure-audit.md。
- 本地章节/条款来自实际标题；外部源只透传可靠的locator/versionKnown。上下文或父段不包含实际候选text时，阅读context退回text、父段留空；本地整章父段超过12000字符时也不伪称完整。页面缺页码/章条款/版本时明确未知，不能补索引。证据：${refLink(refs.evidence)}。
- 历史原消息不改写；组装模型上下文时去除assistant末尾由应用生成的来源声明，避免教模型重复UI页脚。用户消息不移除该类文本。
- 本次未联网搜索：来源分上传资料、知识库、混合或模型通识；检索故障与空结果区分。正文末尾给真实来源说明，不因知识库无命中一律拒答，也不把模型知识标成网络搜索。
- 正文真实流式生成后，附属metadata缺失、建议无效或引用未逐字匹配时，最多在本请求内补取一次附属信息，12秒保护上限；不重新回答、不建立后台任务，页面显示正在核验。原已匹配引文保留，只合并新的逐字有效依据；补验异常保正文。主答案随后completed，建议作为附属状态保存。恰好3条非空、互不重复且不同于当前问题的建议才成功；仍不合格时只标建议失败，不反改主答案。格式校验不证明语义相关性，真实模型样本仍需人工验收。12秒是内部预算，不是测得的SLO。

## 精选冷启动与指定图片案例（本次限定增量）

- 冷启动只提供问题；点击创建新会话并真实提交，原会话/草稿保留。建议点击继续同一会话，普通自由问题仍使用模型动态建议；不填充预制assistant答案。
- imageCaseId只允许受控案例。M02在受理前解析引用，Store将image.id/version/name/mimeType/url冻结到Manifest及消息attachments_json（kind=image）；后续同会话新轮沿用最近Manifest.image，重试沿用原轮，幂等意图包含显式图片ID/版本。图片字节只保存在受控资产文件，不写SQLite/Base64或日志。
- M07每次读取原图校验SHA-256后调用可替换VisionProvider.inspect，返回summary、observations[text,certainty]、uncertainties、query。应用为发现绑定run级findingId与原图版本；原始观察bbox=null；可选annotation单独保存经校验的归一化xyxy，不猜框。只有不确定项时assessment=inconclusive，不表示无违章。
- 原图/观察用于实际视觉调用；观察检索词进入百炼检索，已有文本端口结合观察、规程和当前会话流式回答。仅图像能见事实不等于法规结论；未见信息不推定设备带电/资质。图片错误不切成无图文字回答，文字任务不依赖视觉配置。
- 视觉、检索、生成共用一个run/controller；停止先撤销本地run有效性，迟到视觉观察不能继续检索/生成。识图期间notice依次为ANALYZING_IMAGE/RETRIEVING_IMAGE_EVIDENCE/可选LOCATING_IMAGE_RISKS/GENERATING_IMAGE_ANSWER，不设后台任务/ready轮询。刷新恢复原图附件、原run和已完成标注；当前不提供通用图片上传/解绑。
- Vision配置只在HTTP装配读取VISION_API_URL/VISION_API_KEY/VISION_MODEL/VISION_ENABLE_THINKING；TEXT_ENABLE_THINKING单独控制文本端口；空配置不发送思考参数；当前OpenAI兼容图像消息与JSON观察格式留在providers内部，可替换本地协议兼容服务。UI不读取模型名或密钥。

## S2实际语音契约与独立状态

${table(['字段/实体','含义及生命周期'],voiceDictionary.map(v=>[v.field,v.meaning]))}

${Object.entries(workPlanModels).map(([id,m])=>m.title+'（'+id+'）\n\n'+diagram(m.source)).join('\n\n')}

${Object.entries(voiceModels).map(([id,m])=>m.title+'（'+id+'）\n\n'+diagram(m.source)).join('\n\n')}

语音签名由服务端AvatarProvider返回必要的受限iframe URL；仅在用户进入语音时请求。frameOrigins进入固定HTTPS CSP允许列表，不允许任意第三方或通配符。ASR WS上游不含查询参数，不接声纹服务。ASR先启动，人物签名/连接并行等待；人物失败只影响播报，文字与ASR继续。界面、语音识别、媒体、生成和原生播报是并行状态，phase不是全部状态。详见[语音接入记录](voice-integration.md)。

## 实际持久ER与字段字典

${models['S1-E01'].title}（S1-E01；从真实DDL外键生成；不是长期目标ER）。

${diagram(models['S1-E01'].source)}

active_run_id、retry_run_id是应用维护的逻辑引用，当前没有数据库外键，所以未画外键箭头。messages的(run_id,role)唯一；应用受理事务各建一条user与assistant。PRAGMA的NOT NULL保留DDL实际结果，不把主键标识自动改写成额外声明。DB CHECK枚举与应用校验不同：资源state、消息status及建议状态当前无DB CHECK，不能将候选枚举假称数据库约束。run枚举直接导入RUN_STATUSES并与SQL CHECK比对：${RUN_STATUSES.join(' / ')}。

${dictionary}

${biDetails}

## 生命周期、隔离和诊断

${table(['数据','归属和保留','当前限制'],[
 ['会话/草稿','owner持有的同一会话；刷新从SQLite恢复','无账号跨浏览器恢复；草稿保存错误显式反馈'],
 ['资料与版本','会话归属；解绑保历史正文/元数据','无物理删除或自动TTL；格式及2MiB限制'],
 ['Manifest/run/消息','原轮不可变输入与唯一生成终态；来源/建议随原消息保留','公共API不返回Manifest；没有断线续流订阅'],
 ['诊断文本日志','私有目录；30天/100MB（100000000字节），启动、每小时及写入时清理最旧片段；不存通话原音','日志失败旁路；保留期仅指日志，不自动作用于SQLite会话正文']
 ])}

诊断记录受理、回答、取消和错误关联；密钥脱敏且HTTP不暴露日志目录。S2客户端上报真实ASR partial/final与状态，关联owner/conversation/mediaSession；音频字节不入产品日志。客户端队列100条、每批20条、失败当前不重试，页面退出和容量溢出可能丢日志，不能宣称全量无损审计。日志故障不回滚问答结果。实际文件权限需按部署系统核验，不能仅以创建mode外推全部平台安全。证据：${refLink(refs.diagnostics)}。

## 追踪、验证与目标差距

${table(['R需求','阶段','相关T（不是全变体通过）','相关A','代码与测试入口'],traceability.map(item=>[item.requirements.join('/'),item.stage,item.tests.join('/'),item.acceptance.join('/'),[...item.code,...item.testFiles].join(', ')]))}

此工具只执行内存DDL/PRAGMA、契约导入和产物一致性检查，不调用供应商、不读取真实业务资料、不运行完整测试。上述路径表示追踪关联；测试替身、本机集成、真实厂商和用户验收须在status.md/verification.json分别记录版本与源码摘要。S1尚需真实模型/知识库供数、自由问法、引用语义、建议相关性及用户验收；不能把本文件、HTTP200或旧S0预览通过当完整S1通过。S2计费账单/实体设备与完整联合验收、S3完整用户验收、S4完整视觉/任意图片上传、扫描/PDF、搜索与其他后置能力仍未接。

执行 node tools/backend-models.mjs --write 生成本文和backend-contract.json；--check只比对不改文件。sourceSnapshot自动包含src/server/**、src/shared/**、src/voice-kit/**、app/**、指定PNG、本工具及design/styles.css；代码增删/内容变化会使旧产物检查失败。字段/外键/唯一键来自实际SQL，事件/状态/限制来自代码导出；流程和路由语义仍需随代码变更人工复核，不宣称自动证明全部行为正确。
`;
if (mode === '--write') await mkdir(path.join(root, 'docs'), {recursive:true});
for (const [file, content] of [['docs/backend.md', output.trim() + '\n'], ['docs/backend-contract.json', JSON.stringify(contract, null, 2) + '\n']]) {
  if (mode === '--write') await writeFile(path.join(root, file), content, 'utf8');
  else assert.equal(await readFile(path.join(root, file), 'utf8'), content, `${file} is stale; review changes then run --write`);
}
console.log(`S1 backend models ${mode === '--write' ? 'written' : 'current'}: ${schema.tables.length} tables, ${schema.tables.reduce((sum,item)=>sum+item.columns.length,0)} fields, ${Object.keys(models).length} models, ${sources.length} source files; no business-test certification.`);
