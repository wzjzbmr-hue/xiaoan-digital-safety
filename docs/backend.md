# S1｜实际后端、数据与交互模型

由 tools/backend-models.mjs 根据当前代码、导入契约与内存SQLite PRAGMA生成。此文说明已经写入的实现，不以模型生成或测试路径代替业务验收。源码摘要：ba4976e2ac990abb781030bdb100b7080f0f258cffa0355ad58bc20dd7817504。详细字段、来源摘要和R/S/T/A映射见 [backend-contract.json](backend-contract.json)。正式入口为 /app/，旧 /design/ 是独立UI预览，正式HTTP静态白名单不提供设计夹具。

当前是同一Node进程中的模块化实现，SQLite本地持久化。没有独立问答任务队列、轮询ready、确认交付或确认播报流程。S2语音/数字人、S3真实BI、S4图片及网络搜索均未接；首版没有声纹控件或运行依赖。此文件不宣称完整S1或真实供应商效果通过。

## 实际组件与当前轮流程

| 源码模块 | 实际职责 |
| --- | --- |
| app/source-reader.mjs | 安全原文阅读：保留来源字符偏移的表格排版与逐字高亮 |
| app/app.mjs | 正式文字入口：会话/草稿/上传/当前消息、来源阅读、停止与一次恢复核对 |
| src/server/http.mjs | 本机HTTP传输、静态白名单、cookie/来源检查与能力装配 |
| src/server/conversation-service.mjs | 受理、检索、生成、取消、引用与建议的当前请求编排 |
| src/server/documents.mjs | TXT/MD校验、本地分片检索、字面依据核验及建议格式校验 |
| src/server/answer-stream.mjs | 构造模型上下文、隐藏附属metadata并分离正文 |
| src/server/providers.mjs | 文本流与知识库检索适配、取消/超时和上游协议边界 |
| src/server/store.mjs | SQLite事务、owner归属、Manifest、幂等、生成终态与重启恢复 |
| src/server/diagnostics.mjs | 受限私有诊断文本日志，失败旁路 |

实际组件依赖（S1-C01；实现视图，箭头为公开调用依赖）。

```mermaid
flowchart LR
  APP["app 正式文字UI"] --> HTTP["HTTP校验与装配"]
  HTTP --> SERVICE["当前请求编排"]
  HTTP --> STORE["Store与SQLite"]
  HTTP --> DOC["资料与依据"]
  HTTP --> PROVIDER["能力适配器"]
  HTTP --> LOG["诊断日志"]
  SERVICE --> STORE
  SERVICE --> DOC
  SERVICE --> FILTER["上下文与正文过滤"]
  SERVICE --> PROVIDER
  SERVICE --> LOG
  PROVIDER --> REMOTE["配置的文本与检索服务"]
```

实际当前轮交互及取消（S1-Q01；循环文本增量在图中合并为一条消息；复用受理不再次调用提供器）。

```mermaid
sequenceDiagram
  participant UI as 正式文字UI
  participant HTTP as HTTP
  participant SVC as 编排
  participant DB as Store与SQLite
  participant P as 文本或检索适配器
  UI->>HTTP: POST turns(question,key,retryRunId?)
  HTTP->>SVC: answer(owner,conversation,input)
  SVC->>DB: acceptRun冻结输入或复用已有受理
  DB-->>SVC: run与消息及cancelledRunId
  SVC-->>HTTP: accepted
  HTTP-->>UI: SSE accepted
  opt 本次新受理且未取消
    SVC->>P: 可选检索及当前轮生成
    P-->>SVC: 真实文本增量与协议完成
    opt 附属信息缺失或引用未匹配
      SVC->>P: 最多一次同轮附属核验补取
      Note over SVC,P: 12秒保护上限，失败保留有效正文
    end
    SVC->>DB: 匹配running才追加或完成
    SVC-->>HTTP: delta及answer_done
    HTTP-->>UI: 当前消息增量与来源
    SVC->>DB: 独立保存建议或建议失败
  end
  SVC-->>HTTP: done(权威status)
  HTTP-->>UI: 结束本次请求
  Note over UI,DB: 停止或断流由应用取消；新受理撤销旧run有效性，不等上游清理
  Note over UI,HTTP: 未确认时查原键和run一次；不循环轮询ready或确认播报
```

## HTTP、权限与流事件

| 方法 | 路径 | 输入 | 返回 | 权限与边界 |
| --- | --- | --- | --- | --- |
| GET | /api/status | 无 | stage/capabilities/uploads/diagnostics/storage | 公共能力信息；缺cookie会创建owner |
| GET | /api/conversations | 无 | conversations摘要列表 | 仅当前owner |
| POST | /api/conversations | JSON对象 | conversation | 创建归当前owner的会话 |
| GET | /api/conversations/:id | 无 | conversation含资源元数据与消息 | 会话owner；无权与不存在均404 |
| PATCH | /api/conversations/:id | {draft:string} | {ok:true} | 会话owner |
| POST | /api/conversations/:id/resources | {name,text} | resource元数据 | 会话owner；只TXT/MD；最多20份活动资料 |
| DELETE | /api/conversations/:id/resources/:rid | 无 | {ok:true} | 会话owner；解绑后历史版本仍保留 |
| POST | /api/conversations/:id/turns | {question,idempotencyKey,retryRunId?} | SSE事件流 | 会话owner；文本服务缺失503；容量满429 |
| GET | /api/conversations/:id/submissions/:key | 无 | {state:accepted,runId}或{state:not_found} | 会话owner；用于未知受理的一次核对 |
| GET | /api/runs/:id | 无 | {run:{id,conversationId,status,seq,error},messages} | run所属会话owner；不返回Manifest |
| POST | /api/runs/:id/evidence/verify | {} | {sources} | run所属owner；仅completed；同run并发合并；核验同版本已存原文，不重答 |
| POST | /api/runs/:id/cancel | 客户端发送{}；服务端不读取正文 | {run} | run所属会话owner；仅running可取消 |

当前开发服务只接受本机localhost/127.0.0.1及匹配的Origin；静态资源为显式白名单。JSON写入按Content-Type/大小校验，cancel请求不使用正文。owner来自服务端随机生成、HttpOnly/SameSite=Strict、30天有效的xiaoan_owner cookie，SQLite操作按所属会话校验；跨owner与不存在统一404。它是浏览器持有的隔离凭证，不是登录、账号或企业权限体系；丢失cookie没有账号找回入口。凭据留服务端，公共API不返回Manifest，普通资源列表不含text；已采用引用的片段/相邻/父段可由其owner阅读，小资料可能包含完整原文。证据：[src/server/http.mjs:74](../src/server/http.mjs#L74)。

流为同一次POST的text/event-stream，事件封套type/runId/seq/payload；连接内seq从1递增，与run持久seq分开。15秒心跳是注释，不伪造进度；EOF本身不构成answer_done。提供器须确认其业务完成（当前文本适配以[DONE]收口），截断按协议失败处理。

| 事件 | payload字段 |
| --- | --- |
| accepted | userMessage, assistantMessage |
| delta | text |
| notice | code, userMessage |
| answer_done | text, sources, provenance |
| suggestions | suggestions |
| suggestions_failed | message |
| done | status |
| error | code, userMessage |

| 限制（当前配置值，不是SLO） | 数值 |
| --- | --- |
| uploadBytes | 2097152 |
| questionChars | 8000 |
| answerChars | 32000 |
| contextChars | 24000 |
| metadataChars | 16000 |
| historyChars | 16000 |

## 输入、取消、重试与恢复

- 会话、草稿、资源、消息与run保存在SQLite。受理事务冻结Manifest.question、resources（原正文/版本/hash）与history（role/content）；一会话只一个活动生成，新受理原子取消旧run并保部分文字。文字切会话不取消原会话生成，结果仍写原归属。
- 幂等键在同会话唯一。request_digest取规范化question及retryRunId；同键同意图复用原受理，不因后来历史/资料变化重新取输入；同键不同意图409。幂等恢复不是新的真实执行。
- 用户明确重试使用新键、新runId、retryRunId，沿用原Manifest，问题不同则拒绝。A解绑后新增B仍按A原轮资料/历史重试；生成不读取已变的当前附件。当前实现没有通用attempt平台或运行期插件热卸载。
- running才可append/complete/failed/cancelled；取消先由本地应用事务撤销有效性，然后异步abort上游。无法据此保证远端计算或计费已终止。只保留有效正文，不将错误信息拼进答案。
- POST传输断开后服务端取消对应活动run；若客户端未确认受理，先以原键查一次、再查run快照，未找到由用户按同键显式重试。已知run通过明确“核对本轮状态”单次查询；没有持续轮询或自动重问。恢复不自动重连生成或补播。
- 服务启动一次打开store；遗留running标failed/server_restarted并保部分正文、原Manifest和草稿，清活动引用；completed来源/建议及解绑版本仍可读。当前不支持多服务器并发共享一个store启动恢复；业务数据尚未设置TTL/物理清理。

实际生成状态（S1-S01；accepted事件与running持久态分开；重试创建另一run）。

```mermaid
stateDiagram-v2
  direction LR
  [*] --> running: acceptRun新受理
  running: running 生成中
  running --> completed: completeAnswer保存正文与来源
  running --> failed: 明确失败或启动恢复server_restarted
  running --> cancelled: 停止或新run取代或传输断开
  completed: completed 已完成
  completed --> [*]
  failed --> [*]
  cancelled --> [*]
```

## 资料、依据和建议的真实性边界

- HTTP接收TXT/Markdown文本，服务端以UTF-8字节数限制为2097152（2MiB），每会话最多20份活动资料；浏览器可将带BOM的UTF-16转成文本再上传，仍受转换后字节限制。PDF、扫描OCR、图片判断未接入。上传绑定发起会话；解绑只影响后续新轮，旧资源版本和引用不改写。
- 小文档检索由documents模块按真实标题边界和长度分片、中文重叠双字/英文词评分取候选；可加配置的外部检索，未配置时仍可用上传资料。没有向量数据库或无限文档支持承诺；历史/资料实际输入预算按LIMITS处理。
- 仅正文实际出现的编号才形成采用来源。模型给出的完整引文必须是该候选原文中至少8字符的逐字子串（仅允许忽略排版空白后映射回实际原文），才标verified；支持同来源多条逐字依据。verified只证明字面包含，不自动证明推理充分、规程有效或已由领域人员复核。未匹配标unverifiable，不臆造红色依据。历史引用打开时可按原run重新核验，只更改引用依据，不改回答/原文版本/建议；引用编号沿用正文实际ID，不连续重排。原文阅读将标准Markdown与保留边界的折叠表格排成真实行列，保持空单元格、数值及原文高亮偏移；行标签、明确分组和重复注释使用对应表格语义。缺表头明确提示，不完整行不跨行借值；所有外来HTML按文本转义。结构审计见table-structure-audit.md。
- 本地章节/条款来自实际标题；外部源只透传可靠的locator/versionKnown。上下文或父段不包含实际候选text时，阅读context退回text、父段留空；本地整章父段超过12000字符时也不伪称完整。页面缺页码/章条款/版本时明确未知，不能补索引。证据：[src/server/documents.mjs:75](../src/server/documents.mjs#L75)。
- 本次未联网搜索：来源分上传资料、知识库、混合或模型通识；检索故障与空结果区分。正文末尾给真实来源说明，不因知识库无命中一律拒答，也不把模型知识标成网络搜索。
- 正文真实流式生成后，附属metadata缺失、建议无效或引用未逐字匹配时，最多在本请求内补取一次附属信息，12秒保护上限；不重新回答、不建立后台任务，页面显示正在核验。原已匹配引文保留，只合并新的逐字有效依据；补验异常保正文。主答案随后completed，建议作为附属状态保存。恰好3条非空、互不重复且不同于当前问题的建议才成功；仍不合格时只标建议失败，不反改主答案。格式校验不证明语义相关性，真实模型样本仍需人工验收。12秒是内部预算，不是测得的SLO。

## 实际持久ER与字段字典

实际四表ER（只画DDL外键）（S1-E01；从真实DDL外键生成；不是长期目标ER）。

```mermaid
erDiagram
  conversations {
    TEXT id PK
    TEXT owner_id
    TEXT title
    TEXT draft
    TEXT active_run_id
    TEXT created_at
    TEXT updated_at
  }
  messages {
    TEXT id PK
    TEXT conversation_id FK
    TEXT run_id FK
    TEXT role
    TEXT text
    TEXT status
    TEXT sources_json
    TEXT suggestions_json
    TEXT suggestions_status
    TEXT provenance_json
    TEXT attachments_json
    TEXT error_json
    TEXT created_at
  }
  resources {
    TEXT id PK
    TEXT version PK
    TEXT conversation_id FK
    TEXT name
    TEXT text
    TEXT hash
    TEXT state
    INTEGER active
    TEXT created_at
  }
  runs {
    TEXT id PK
    TEXT conversation_id FK
    TEXT idempotency_key
    TEXT request_digest
    TEXT retry_run_id
    TEXT manifest_json
    TEXT status
    INTEGER seq
    TEXT error_json
    TEXT created_at
    TEXT updated_at
  }
  runs ||--o{ messages : "run_id FK"
  conversations ||--o{ messages : "conversation_id FK"
  conversations ||--o{ resources : "conversation_id FK"
  conversations ||--o{ runs : "conversation_id FK"
```

active_run_id、retry_run_id是应用维护的逻辑引用，当前没有数据库外键，所以未画外键箭头。messages的(run_id,role)唯一；应用受理事务各建一条user与assistant。PRAGMA的NOT NULL保留DDL实际结果，不把主键标识自动改写成额外声明。DB CHECK枚举与应用校验不同：资源state、消息status及建议状态当前无DB CHECK，不能将候选枚举假称数据库约束。run枚举直接导入RUN_STATUSES并与SQL CHECK比对：running / completed / failed / cancelled。

### conversations

| 字段 | SQLite类型 | NOT NULL（PRAGMA） | PK序号 | 默认SQL | DB枚举 | 含义 |
| --- | --- | --- | --- | --- | --- | --- |
| id | TEXT | false | 1 |  | 未声明CHECK枚举 | 会话ID |
| owner_id | TEXT | true | 0 |  | 未声明CHECK枚举 | 浏览器持有的owner cookie身份；不是账号 |
| title | TEXT | true | 0 |  | 未声明CHECK枚举 | 首个问题形成的会话标题 |
| draft | TEXT | true | 0 | '' | 未声明CHECK枚举 | 服务端保存的文字草稿 |
| active_run_id | TEXT | false | 0 |  | 未声明CHECK枚举 | 应用维护的当前活动run逻辑引用；未声明数据库外键 |
| created_at | TEXT | true | 0 |  | 未声明CHECK枚举 | 创建时间 |
| updated_at | TEXT | true | 0 |  | 未声明CHECK枚举 | 最近存储更新时间 |

唯一索引：(id)。

### messages

| 字段 | SQLite类型 | NOT NULL（PRAGMA） | PK序号 | 默认SQL | DB枚举 | 含义 |
| --- | --- | --- | --- | --- | --- | --- |
| id | TEXT | false | 1 |  | 未声明CHECK枚举 | 消息ID |
| conversation_id | TEXT | true | 0 |  | 未声明CHECK枚举 | 所属会话 |
| run_id | TEXT | true | 0 |  | 未声明CHECK枚举 | 关联run |
| role | TEXT | true | 0 |  | ["user","assistant"] | user或assistant |
| text | TEXT | true | 0 |  | 未声明CHECK枚举 | 问题或当前有效回答正文 |
| status | TEXT | true | 0 |  | 未声明CHECK枚举 | 消息呈现状态；与run状态分开，取消呈现为stopped |
| sources_json | TEXT | true | 0 | '[]' | 未声明CHECK枚举 | 本轮实际采用来源和原文核验信息 |
| suggestions_json | TEXT | true | 0 | '[]' | 未声明CHECK枚举 | 本轮建议问题数组 |
| suggestions_status | TEXT | true | 0 | 'pending' | 未声明CHECK枚举 | 建议独立状态，不反写生成终态 |
| provenance_json | TEXT | true | 0 | 'null' | 未声明CHECK枚举 | 上传/知识库/模型来源、检索状态与未联网声明 |
| attachments_json | TEXT | true | 0 | '[]' | 未声明CHECK枚举 | 本轮资料元数据快照，不含资料全文 |
| error_json | TEXT | false | 0 |  | 未声明CHECK枚举 | 消息的安全失败信息 |
| created_at | TEXT | true | 0 |  | 未声明CHECK枚举 | 创建时间 |

唯一索引：(id)；(run_id, role)。

### resources

| 字段 | SQLite类型 | NOT NULL（PRAGMA） | PK序号 | 默认SQL | DB枚举 | 含义 |
| --- | --- | --- | --- | --- | --- | --- |
| id | TEXT | true | 1 |  | 未声明CHECK枚举 | 资源ID |
| version | TEXT | true | 2 |  | 未声明CHECK枚举 | 不可变资料版本；HTTP上传使用正文SHA-256 |
| conversation_id | TEXT | true | 0 |  | 未声明CHECK枚举 | 资料发起会话 |
| name | TEXT | true | 0 |  | 未声明CHECK枚举 | 资料显示名 |
| text | TEXT | true | 0 |  | 未声明CHECK枚举 | 持久化文本正文；不随普通会话API全量返回 |
| hash | TEXT | true | 0 |  | 未声明CHECK枚举 | 正文SHA-256 |
| state | TEXT | true | 0 |  | 未声明CHECK枚举 | 资料可用状态，受store校验而非数据库CHECK约束 |
| active | INTEGER | true | 0 | 1 | [0,1] | 后续新轮是否选用；解绑不删除历史正文 |
| created_at | TEXT | true | 0 |  | 未声明CHECK枚举 | 创建时间 |

唯一索引：(id, version)。

### runs

| 字段 | SQLite类型 | NOT NULL（PRAGMA） | PK序号 | 默认SQL | DB枚举 | 含义 |
| --- | --- | --- | --- | --- | --- | --- |
| id | TEXT | false | 1 |  | 未声明CHECK枚举 | 全局run ID |
| conversation_id | TEXT | true | 0 |  | 未声明CHECK枚举 | 所属会话 |
| idempotency_key | TEXT | true | 0 |  | 未声明CHECK枚举 | 同会话请求幂等键 |
| request_digest | TEXT | true | 0 |  | 未声明CHECK枚举 | question与retryRunId请求意图摘要，不是完整Manifest摘要 |
| retry_run_id | TEXT | false | 0 |  | 未声明CHECK枚举 | 显式重试的原run逻辑引用；未声明数据库外键 |
| manifest_json | TEXT | true | 0 |  | 未声明CHECK枚举 | 受理时冻结的问题、资料正文及版本、历史消息 |
| status | TEXT | true | 0 |  | ["running","completed","failed","cancelled"] | 生成权威状态；accepted是事件，当前未独立持久为状态 |
| seq | INTEGER | true | 0 | 0 | 未声明CHECK枚举 | 该run持久化变更序号；不同于每HTTP连接的SSE序号 |
| error_json | TEXT | false | 0 |  | 未声明CHECK枚举 | 失败的安全错误码和用户信息 |
| created_at | TEXT | true | 0 |  | 未声明CHECK枚举 | 受理时间 |
| updated_at | TEXT | true | 0 |  | 未声明CHECK枚举 | 最近run变更时间 |

唯一索引：(id)；(conversation_id, idempotency_key)。

## 生命周期、隔离和诊断

| 数据 | 归属和保留 | 当前限制 |
| --- | --- | --- |
| 会话/草稿 | owner持有的同一会话；刷新从SQLite恢复 | 无账号跨浏览器恢复；草稿保存错误显式反馈 |
| 资料与版本 | 会话归属；解绑保历史正文/元数据 | 无物理删除或自动TTL；格式及2MiB限制 |
| Manifest/run/消息 | 原轮不可变输入与唯一生成终态；来源/建议随原消息保留 | 公共API不返回Manifest；没有断线续流订阅 |
| 诊断文本日志 | 私有目录；30天/100MB（100000000字节），启动、每小时及写入时清理最旧片段；不存通话原音 | 日志失败旁路；保留期仅指日志，不自动作用于SQLite会话正文 |

诊断记录受理、回答、取消和错误关联；密钥脱敏且HTTP不暴露日志目录。当前尚无真实ASR，不能宣称已记录真实partial/final。日志故障不回滚问答结果。实际文件权限需按部署系统核验，不能仅以创建mode外推全部平台安全。证据：[src/server/diagnostics.mjs:4](../src/server/diagnostics.mjs#L4)。

## 追踪、验证与目标差距

| R需求 | 阶段 | 相关T（不是全变体通过） | 相关A | 代码与测试入口 |
| --- | --- | --- | --- | --- |
| R01/R02/R04/R14 | S1 | T04/T07/T12 | A02/A06 | app/app.mjs, src/server/conversation-service.mjs, tests/backend.test.mjs |
| R03 | S1 | T05/T06/T22 | A03/A11 | src/server/store.mjs, src/server/documents.mjs, tests/store.test.mjs, tests/backend.test.mjs |
| R05 | S1 | T08/T09 | A04 | src/server/documents.mjs, src/server/providers.mjs, tests/backend.test.mjs, tests/providers.test.mjs |
| R06 | S1 | T10/T11 | A05 | src/server/conversation-service.mjs, src/server/answer-stream.mjs, tests/backend.test.mjs |
| R09 | S1 | T07 | A06 | src/server/store.mjs, src/server/conversation-service.mjs, tests/store.test.mjs, tests/backend.test.mjs |
| R15 | S1 | T23 | A11 | src/server/diagnostics.mjs, tests/backend.test.mjs |
| R16 | S1 | T01/T22 | A01/A11 | tools/backend-models.mjs |

此工具只执行内存DDL/PRAGMA、契约导入和产物一致性检查，不调用供应商、不读取真实业务资料、不运行完整测试。上述路径表示追踪关联；测试替身、本机集成、真实厂商和用户验收须在status.md/verification.json分别记录版本与源码摘要。S1尚需真实模型/知识库供数、自由问法、引用语义、建议相关性及用户验收；不能把本文件、HTTP200或旧S0预览通过当完整S1通过。S2媒体及计费释放、S3 BI、S4视觉、扫描/PDF、搜索与其他后置能力仍未接。

执行 node tools/backend-models.mjs --write 生成本文和backend-contract.json；--check只比对不改文件。sourceSnapshot自动包含src/server/**、app/**、本工具及design/styles.css；代码增删/内容变化会使旧产物检查失败。字段/外键/唯一键来自实际SQL，事件/状态/限制来自代码导出；流程和路由语义仍需随代码变更人工复核，不宣称自动证明全部行为正确。
