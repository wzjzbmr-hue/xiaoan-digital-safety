# S1＋S2＋S3候选｜实际后端、数据与交互模型

由 tools/backend-models.mjs 根据当前代码、导入契约与内存SQLite PRAGMA生成。此文说明已经写入的实现，不以模型生成或测试路径代替业务验收。源码摘要：d1f52c8d93d75316313e32cdbd10e85018788b0d632882e9f47838ea2f576487。详细字段、来源摘要和R/S/T/A映射见 [backend-contract.json](backend-contract.json)。正式入口为 /app/，旧 /design/ 是独立UI预览，正式HTTP静态白名单不提供设计夹具。

当前是同一Node进程中的模块化实现，SQLite本地持久化。没有独立问答任务队列、轮询ready、确认交付或确认播报流程。S2实时识别/百度数字人已在隔离候选接入；S3真实BI、完整S4通用图片及网络搜索未接；指定PNG案例已接真实视觉端口，属限定增量；首版没有声纹控件或运行依赖。此文件不宣称完整S1或真实供应商效果通过。

## 实际登录与设备字典

登录为HTTP/ASR WebSocket的外层边界；四张业务表与owner归属不变。设备证据不以UA/屏幕参数作为放行条件。启用配置缺失须启动失败。详见 [登录部署说明](login-production-20261208.md)。

| 字段 | 类型 | 含义 |
| --- | --- | --- |
| token_hash | TEXT | 设备随机凭证的SHA-256；不保存凭证明文 |
| credential_version | TEXT | 当前账号密码配置的摘要；换凭据使旧设备失效 |
| fingerprint_hash | TEXT | 浏览器UA的SHA-256，仅诊断，不能用于放行 |
| created_at | INTEGER | 登记时间Unix毫秒 |
| expires_at | INTEGER | 固定30天到期Unix毫秒 |

```mermaid
stateDiagram-v2
 [*] --> SignedOut
 SignedOut --> Checking: 提交账号密码
 Checking --> SignedOut: 错误或连接失败／保留账号可重试
 Checking --> Remembered: 密码正确／自动登记设备
 Remembered --> Active: 签发12小时会话
 Active --> Remembered: 会话到期或服务重启
 Remembered --> Active: 设备未到期／自动续建会话
 Active --> SignedOut: 主动退出／停止媒体并撤销设备全部会话
 Remembered --> SignedOut: 设备30天到期或凭据变更
```

## 实际组件与当前轮流程

| 源码模块 | 实际职责 |
| --- | --- |
| src/shared/demo-cases.mjs | 仅预置问题与原图元数据，不含任何回答或固定建议 |
| src/server/image-analysis.mjs | M07最小图片观察边界：校验原图版本、调用视觉端口、绑定findingId与未知；无可靠框不画框 |
| src/server/image-annotation.mjs | M07可关闭的同轮风险复核/定位：绑定图片版本与run，校验原文span和坐标，40秒保护，失败保留原观察 |
| src/server/annotation-provider.mjs | 仅当前Qwen review协议；独立地址/模型/私有鉴权，不进入会话或页面 |
| src/shared/image-priority.mjs | 按同一引用记录的正式级别优先，再按依据中的风险后果；最多五个可定位发现，不把确定性当等级 |
| app/image-result.mjs | 同轮绑定验证、标注图/说明/大图及失败反馈；旧历史不补造坐标 |
| app/image-overlay.mjs | 原图与框共用SVG坐标变换；红色半透明框与短行为标签 |
| app/answer-format.mjs | 已完成回答的安全加粗/标题及同一表格阅读排版；流中仍按Text节点增量 |
| app/source-reader.mjs | 安全原文阅读：保留来源字符偏移的表格排版与逐字高亮 |
| app/app.mjs | 正式文字入口：会话/草稿/上传/当前消息、来源阅读、停止与一次恢复核对 |
| src/server/http.mjs | 本机HTTP传输、静态白名单、cookie/来源检查与能力装配 |
| src/server/conversation-service.mjs | 受理、检索、生成、取消、引用与建议的当前请求编排 |
| src/server/documents.mjs | TXT/MD校验、本地分片检索、字面依据核验及建议格式校验 |
| src/server/answer-stream.mjs | 构造模型上下文、隐藏附属metadata并分离正文 |
| src/server/providers.mjs | 文本/视觉流与知识库检索适配、取消/超时和上游协议边界 |
| src/server/store.mjs | SQLite事务、owner归属、Manifest、幂等、生成终态与重启恢复 |
| src/server/diagnostics.mjs | 受限私有诊断文本日志，失败旁路 |
| src/server/login-gate.mjs | 独立登录边界、scrypt校验、持久设备凭证和在途连接撤销，不访问业务正文 |
| app/auth-client.mjs | 401跳转、退出前停止媒体、跨标签退出和会话续期 |
| src/shared/bi-contract.mjs | 允许动作、图表及保守口语意图；问题/否定不产生控制 |
| src/server/bi-provider.mjs | 私有同源台账/通报文件适配；校验与规范化，可按read契约替换 |
| src/server/bi-service.mjs | 确定性统计、范围与数据版本快照、引用校验；不依赖人物或模型 |
| app/bi-controller.mjs | 同会话看板状态、取消/迟到隔离、实际渲染完成后的控制回执 |
| app/bi-view.mjs | 看板当前图独立于回答依据图；按同run问题选择相关图，无明确关系仅保留折叠口径；只用历史快照，不计算业务统计或调用供应商 |
| src/shared/business-date.mjs | 北京时间日期边界；新轮受理冻结，原轮重试复用 |
| src/server/work-plan.mjs | 私有预解析案例、按日期覆盖全量筛选、完整统计、行/单元格证据投影；不调用模型 |
| app/voice-view.mjs | 批准S0布局的实际DOM与独立局部更新；保持人物iframe、常驻丰富聊天和实时输入条 |
| app/input-devices.mjs | 浏览器音频输入枚举、devicechange、选择提交/回退及本机偏好；不采集音频或调用人物 |
| app/voice-controller.mjs | 同一conversation接入编排、取消/重播、ASR日志与许可释放 |
| app/avatar-adapter.mjs | 人物供应商的单一装配位置；页面不直接依赖百度协议 |
| app/answer-speech.mjs | 仅移除应用来源页脚与末尾布局空白，保留完整文字回答 |
| app/pending-avatar.mjs | 并行连接人物；签名与连接整体35秒保护；等待真实就绪才交付；取消隔离迟到签名 |
| src/voice-kit/session.js | 输入/本轮生成/媒体的协调；原生完成与回答完成分别确认 |
| src/voice-kit/voice-call.js | 输入保护、短停顿合并、关键词插话、静音/挂断与资源生命周期 |
| src/voice-kit/adapters/websocket-asr.js | PCM16k单声道与partial/result协议、音频设备和WS清理 |
| src/voice-kit/adapters/baidu-avatar.js | 唯一音视频输出、原生requestId关联、按源画幅等比适配、打断与销毁 |
| src/server/voice-gateway.mjs | 内存语音许可、owner/Origin校验、无声纹WS中继和受限旁路日志 |
| src/server/avatar-provider.mjs | 服务端读取私有参数、构造百度受限URL；frameOrigins声明 |

实际组件依赖（逻辑职责）（S1-C01；实现视图，箭头为公开调用依赖）。

```mermaid
flowchart LR
  APP["正式UI 问题目录无答案"] --> HTTP["HTTP校验与能力装配"]
  HTTP --> SERVICE["M02当前请求编排"]
  SERVICE --> STORE["M08 Store与SQLite"]
  SERVICE --> DOC["M03资料 依据 上下文"]
  SERVICE --> IMAGE["M07版本化图片观察"]
  IMAGE --> GROUND["可替换review及locate适配器"]
  SERVICE --> PROVIDER["文本 检索 视觉适配器"]
  IMAGE --> PROVIDER
  SERVICE --> LOG["M08旁路诊断日志"]
```

实际当前轮交互及取消（S1-Q01；循环文本增量在图中合并为一条消息；复用受理不再次调用提供器）。

```mermaid
sequenceDiagram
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
  Note over UI,HTTP: 未确认时查原键和run一次；不循环轮询ready或确认播报
```

## HTTP、权限与流事件

| 方法 | 路径 | 输入 | 返回 | 权限与边界 |
| --- | --- | --- | --- | --- |
| GET | /login/ | 无 | 已批准C版HTML/MP4/海报 | 公开静态白名单；不初始化人物或麦克风 |
| GET | /api/auth/session | 可选会话/设备cookie | authenticated/expiresAt | 有效设备可重建会话；不返回凭证 |
| POST | /api/auth/login | username/password JSON | authenticated/expiresAt/deviceExpiresAt | 同来源；正确密码自动登记设备；有频率限制 |
| POST | /api/auth/logout | {} | ok | 同来源；撤销设备及其所有会话；关闭在途连接 |
| GET | /api/cases/:id/image?version=:sha256 | 已知caseId与严格版本 | PNG原件 | 启用登录时需认证；不创建owner cookie；版本不符拒绝 |
| GET | /api/status | 无 | stage/capabilities/uploads/diagnostics/storage | 启用登录时需认证；缺owner cookie会创建owner |
| GET | /api/conversations | 无 | conversations摘要列表 | 仅当前owner |
| POST | /api/conversations | JSON对象 | conversation | 创建归当前owner的会话 |
| GET | /api/conversations/:id | 无 | conversation含资源元数据与消息 | 会话owner；无权与不存在均404 |
| PATCH | /api/conversations/:id | {draft:string} | {ok:true} | 会话owner |
| POST | /api/conversations/:id/resources | {name,text} | resource元数据 | 会话owner；只TXT/MD；最多20份活动资料 |
| DELETE | /api/conversations/:id/resources/:rid | 无 | {ok:true} | 会话owner；解绑后历史版本仍保留 |
| POST | /api/conversations/:id/turns | {question,idempotencyKey,retryRunId?,imageCaseId?} | SSE事件流 | 会话owner；文本服务缺失503；容量满429 |
| GET | /api/conversations/:id/submissions/:key | 无 | {state:accepted,runId}或{state:not_found} | 会话owner；用于未知受理的一次核对 |
| GET | /api/runs/:id | 无 | {run:{id,conversationId,status,seq,error},messages} | run所属会话owner；不返回Manifest |
| POST | /api/runs/:id/evidence/verify | {} | {sources} | run所属owner；仅completed；同run并发合并；核验同版本已存原文，不重答 |
| POST | /api/runs/:id/cancel | 客户端发送{}；服务端不读取正文 | {run} | run所属会话owner；仅running可取消 |
| GET | /api/conversations/:id/bi?unitId=&month=&chart= |  |  |  |
| POST | /api/conversations/:id/document-case |  |  |  |
| POST | /api/voice/session | {conversationId} | {sessionId,asrPath,avatarAvailable} | 同一owner现存会话；新许可撤销旧媒体；不新建业务会话；未配置503/容量429 |
| POST | /api/voice/session/:id/avatar | {} | {url} | owner+活动媒体许可；人物适配未装配503；迟到签名丢弃 |
| DELETE | /api/voice/session/:id | 无 | {ok:true} | owner；撤销许可并关闭ASR套接字；浏览器另行销毁iframe |
| POST | /api/voice/events | {sessionId,events:[{kind,type?,text?,phase?,runId?,messageId?,decision?}]} | {accepted} | owner；最多20事件；白名单字段；记录失败不阻塞业务；不代表无损保存 |
| WS | /api/voice/asr?sessionId=... | PCM16LE/16kHz/mono | ready/partial/result/error(JSON) | 现有owner cookie+活动许可+匹配本机Host/Origin；拒绝额外query；每许可1连接/全局2连接 |

当前开发服务只接受本机localhost/127.0.0.1及匹配的Origin；静态资源为显式白名单。JSON写入按Content-Type/大小校验，cancel请求不使用正文。预置图片GET不创建owner cookie；其他API的owner来自服务端随机生成、HttpOnly/SameSite=Strict、30天有效的xiaoan_owner cookie，SQLite操作按所属会话校验；跨owner与不存在统一404。它是浏览器持有的隔离凭证，不是登录、账号或企业权限体系；丢失cookie没有账号找回入口。凭据留服务端，公共API不返回Manifest，普通资源列表不含text；已采用引用的片段/相邻/父段可由其owner阅读，小资料可能包含完整原文。证据：[src/server/http.mjs:146](../src/server/http.mjs#L146)。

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
- 幂等键在同会话唯一。request_digest取规范化question及retryRunId，显式选择图片时另含图片ID/版本；同键同意图复用原受理，不因后来历史/资料变化重新取输入；同键不同意图409。幂等恢复不是新的真实执行。
- 用户明确重试使用新键、新runId、retryRunId，沿用原Manifest，问题不同则拒绝。A解绑后新增B仍按A原轮资料/历史重试；生成不读取已变的当前附件。当前实现没有通用attempt平台或运行期插件热卸载。
- running才可append/complete/failed/cancelled；取消先由本地应用事务撤销有效性，然后异步abort上游。无法据此保证远端计算或计费已终止。只保留有效正文，不将错误信息拼进答案。
- POST传输断开后服务端取消对应活动run；若客户端未确认受理，先以原键查一次、再查run快照，未找到由用户按同键显式重试。已知run通过明确“核对本轮状态”单次查询；没有持续轮询或自动重问。恢复不自动重连生成或补播。
- 服务启动一次打开store；遗留running标failed/server_restarted并保部分正文、原Manifest和草稿，清活动引用；completed来源/建议及解绑版本仍可读。当前不支持多服务器并发共享一个store启动恢复；业务数据尚未设置TTL/物理清理。

指定图片案例活动流程（当前请求内）（S1-I01；检索失败按既有来源规则降级并说明，不伪造规程；B前失败不创建run）。

```mermaid
flowchart TD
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
  E --> Z
```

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

同轮可选标注状态与用户反馈（S4-S01；独立于run持久状态）。

```mermaid
stateDiagram-v2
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
  discarded --> [*]: 不保存标注 不补发旧答案
```

## 资料、依据和建议的真实性边界

- HTTP接收TXT/Markdown文本，服务端以UTF-8字节数限制为2097152（2MiB），每会话最多20份活动资料；浏览器可将带BOM的UTF-16转成文本再上传，仍受转换后字节限制。PDF、扫描OCR、通用图片上传尚未接入；预置test.png经同一turn链路真实识别并可选复核/定位。上传绑定发起会话；解绑只影响后续新轮，旧资源版本和引用不改写。
- 小文档检索由documents模块按真实标题边界和长度分片、中文重叠双字/英文词评分取候选；可加配置的外部检索，未配置时仍可用上传资料。没有向量数据库或无限文档支持承诺；历史/资料实际输入预算按LIMITS处理。
- 仅正文实际出现的编号才形成采用来源。metadata引用编号兼容纯数字或单一[数字]包装。若模型误将点分条款号填入source，只有完整引文在正文实际采用的来源中逐字唯一，才可确定归位；明确错绑ID、未知数字ID、多个采用源同文均不归位，verificationMethod记录declared_id/unique_verbatim_quote/unverified；模型给出的完整引文必须是该候选原文中至少8字符的逐字子串（仅允许忽略排版空白后映射回实际原文），才标verified；支持同来源多条逐字依据。verified只证明字面包含，不自动证明推理充分、规程有效或已由领域人员复核。未匹配标unverifiable，不臆造红色依据。历史引用打开时可按原run重新核验，只更改引用依据，不改回答/原文版本/建议；引用编号沿用正文实际ID，不连续重排。原文阅读将标准Markdown与保留边界的折叠表格排成真实行列，保持空单元格、数值及原文高亮偏移；标准Markdown按显式行/分隔行辨别空白单元格；行标签、明确分组和重复注释使用对应表格语义。缺表头明确提示，不完整行不跨行借值；所有外来HTML按文本转义。结构审计见table-structure-audit.md。
- 本地章节/条款来自实际标题；外部源只透传可靠的locator/versionKnown。上下文或父段不包含实际候选text时，阅读context退回text、父段留空；本地整章父段超过12000字符时也不伪称完整。页面缺页码/章条款/版本时明确未知，不能补索引。证据：[src/server/documents.mjs:83](../src/server/documents.mjs#L83)。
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

| 字段/实体 | 含义及生命周期 |
| --- | --- |
| iframe data-media-fit / --avatar-frame-ratio | 浏览器呈现状态；依据当前人物URL有效的resolutionWidth/Height计算源画幅，主舞台按容器宽高取较小缩放完整包含画布；BI小窗保持源比例并按容器高度放大、定位脸部，退出BI恢复完整构图；缺少有效分辨率时沿用原展示；不入SQL，不触发人物重连 |
| devices {selectedId,items:[{id,label}],loading,switching,error} / currentId | 浏览器临时目录；selectedId在切换中为待选目标，currentId为已成功提交的偏好；静音不代表有活动轨道；丢失设备显示不可用，不静默换用其他麦克风 |
| localStorage xiaoan.microphone.device | 只保存本浏览器成功选择的设备ID，跨会话/显式重入沿用；不入SQLite或发给RAG/人物；浏览器清理、权限变化可能使ID失效 |
| ASR setDevice(deviceId) / acquireMicrophone | 只暂停输入与清未提交草稿，保留当前回答和人物；新流采集最长25秒，旧流保留到新ASR就绪；新socket隔离旧半句，失败回退旧流；挂断/静音取消并关闭迟到流 |
| ASR startup temporary 1013 retry | 仅在ready前对临时容量关闭做300/700/1500/3000毫秒限次重试；可取消，其他错误不重试；取消不请求旧半句final；不是后台问答轮询 |
| mediaSession {sessionId,owner,conversationId,createdAt,active,sockets} | 进程内Map；660秒过期在访问时清理；容量达到32时优先逐出已结束许可；一个owner一个许可；与SQLite会话多次进入关联；重启丢弃，不恢复通话 |
| voice snapshot {phase,active,ready,busy,muted,media,audioBlocked,draft,submitted,answer,history,counts} | 浏览器内存；页面状态投影；不把input-muted当作output-muted，不把文字完成当作媒体完成 |
| draft / revision | 最新ASR修订全文/客户端诊断序号；同句partial替换而非重复追加；断句合并由输入策略处理；只在实际提交时进入原turn链路 |
| ASR ready / partial / result / error | WebSocket适配协议；PCM只发送实时识别服务，不入产品日志；ready前不伪称可识别 |
| job {generation,controller,item,kind,requestId} | kind=answer或replay；重播复用输出忙闲、回声与打断守卫，不新建问答；当前代际/AbortSignal与媒体原生requestID；插话/挂断先失效，再清理，迟到响应不接管新轮 |
| turn item {id,question,answer,status,speech,sources,error?} | 语音会话瞬态最近20轮；status=streaming/done/error/interrupted；speech=pending/speaking/finished/error/not-started/interrupted；权威历史仍为SQLite原会话消息 |
| counts {submitted,renderStarted,renderFinished} | 媒体命令提交次数/匹配的原生开始/完成次数；submitted可一轮多次，不能当问答轮数或播报完成 |
| voice log {owner,conversationId,mediaSessionId,eventType?,text?,phase?,runId?,messageId?,decision?} | 复用私有日志30天/100MB；客户端队列上限100条，每批20，text最多8000字符；无原音；当前失败不重试并有缺口 |
| ASR_SERVICE_URL / BAIDU_PARAMS_FILE / frameOrigins | 部署私有配置/适配器声明；前者ws/wss不得带凭据和query，后者非公开文件；CSP只允许声明的固定HTTPS origin；不承诺换URL即兼容第二厂商 |

周管控案例与资料持续上下文（S1-WP01）

```mermaid
flowchart LR
 XLSX[用户工作簿] --> Build[离线日期平移及字段提取]
 Build --> Private[私有计划JSON]
 Private --> Attach[归属校验及版本去重]
 Attach --> Resource[当前会话资料快照]
 Resource --> Scope[按日期覆盖全部记录筛选]
 Scope --> Facts[完整计数与原表行定位]
 Facts --> Normal[正常检索及当前轮生成]
 Normal --> Read[表格摘录及程序统计溯源]
 Resource --> Follow[后续问题或刷新恢复]
 Follow --> Scope
```

周计划冷启动和后续提问活动（S1-WP02）

```mermaid
flowchart TD
 Start[点击文档案例] --> Busy{当前回答进行中}
 Busy -->|是| Wait[提示先等待或停止 不自动取消]
 Busy -->|否| Load[沿用当前会话并载入资料]
 Load --> Ready{归属及资料版本有效}
 Ready -->|否| Error[显示失败且不发送裸问题]
 Ready -->|是| Ask[提交启动问题]
 Ask --> Date[冻结北京时间业务日]
 Date --> Filter[解析今天明天或显式日期并筛选跨日任务]
 Filter --> Count[计算完整记录数和地点文字去重数]
 Count --> Answer[同轮生成有依据的风险建议]
 Answer --> Anchors[按实际引用定位表格字段和统计]
 Anchors --> Evidence[点击表格依据或原文]
 Answer --> Follow[继续同一会话提问]
 Follow --> Date
 Error --> Retry[重新载入或添加其他资料]
 Retry --> Load
```

麦克风选择、回退与取消（S2-S05）

```mermaid
stateDiagram-v2
 [*] --> ready: 读取本机目录与偏好
 ready --> switching: 通话中选择设备
 ready --> stored: 静音或结束时选择
 switching --> ready: 新流与新ASR就绪 提交偏好
 switching --> rollback: 采集或ASR失败
 rollback --> ready: 恢复旧流 显示失败原因
 rollback --> input_error: 原输入也不可用
 switching --> cancelled: 静音或挂断
 cancelled --> ready: 保留原偏好 不重开麦
 stored --> ready: 仅存偏好 下次显式开麦使用
 ready --> missing: 已选设备从列表消失
 missing --> ready: 明确选择可用设备并重连
 note right of switching
 只暂停输入 不打断回答
 清未提交半句 更换ASR代际
 采集25秒上限 迟到轨道关闭
 end note
```

人物准备超时与恢复（不门禁ASR）（S2-S04）

```mermaid
stateDiagram-v2
 [*] --> signing: 明确进入语音
 signing --> connecting: 收到有效受限URL
 signing --> error: HTTP失败或整体35秒到期
 connecting --> connected: 原生RTC与WS均就绪
 connecting --> error: 原生失败或整体35秒到期
 connected --> error: 原生WS断开
 error --> signing: 用户明确重试人物
 signing --> discarded: 挂断或离开
 connecting --> discarded: 挂断或离开
 connected --> closed: 挂断或离开
 note right of error
 ASR与文字继续
 已完成文字保留
 可主动重播原答案
 end note
 note right of discarded
 撤销代际和AbortSignal
 迟到签名不得加载人物
 end note
```

实际语音组件与替换边界（S2-C01）

```mermaid
flowchart LR
 UI["批准的全屏UI与常驻聊天"] --> CTL["页面控制器"]
 CTL --> CORE["独立交互与输入策略"]
 CTL --> CHAT["原会话 当前POST流"]
 CORE --> ASR["WebSocketRecognition"]
 CORE --> AV["PendingAvatar与BaiduSession"]
 CTL --> GW["owner媒体许可与WS网关"]
 ASR --> GW
 GW --> CLOUD["独立ASR服务8792"]
 AV --> VENDOR["百度音视频 唯一声音"]
```

点击即进入语音与真实回答交付（S2-Q01）

```mermaid
sequenceDiagram
 participant UI as 已批准全屏UI
 participant C as 控制器/交互核心
 participant G as 同源媒体网关
 participant A as ASR适配器
 participant Q as 原会话POST流
 participant V as 人物适配器
 UI->>C: 一次点击进入，沿用conversationId
 C->>G: 创建owner媒体许可
 par 输入独立启动
 C->>A: 请求麦克风/连接WS
 A-->>UI: ready与连续修订partial
 and 人物并行准备
 C->>G: 签名请求（连接整体35秒保护）
 G-->>V: 必要受限URL
 V-->>UI: 实际connected或独立失败
 end
 A->>C: final/短停顿合并/守卫后提交
 C->>Q: 同conversationId，当前turn，signal
 Q-->>UI: 流式消息/引用/建议
 Q-->>C: 累积正文（保留原文）
 C->>V: 文本分块；唯一音视频
 Q-->>C: 真实回答完成
 C->>V: finish文本流
 V-->>C: 匹配requestId的FINISHED
 C-->>UI: 可继续输入；历史仍在原会话
 Note over UI,V: 引用/历史局部更新，不重建人物；人物失败不封锁ASR与文字
 Note over C,Q: 插话/挂断先撤销当前代际并abort原turn；迟到不得补播
```

通话生命周期投影（输入与媒体并行）（S2-S01）

```mermaid
stateDiagram-v2
 [*] --> idle
 idle --> preparing: 用户点击语音入口
 preparing --> active: ASR实际ready
 preparing --> ended: 权限拒绝/输入启动失败
 active --> ended: 挂断/离页/超时/输入不可恢复
 ended --> preparing: 用户明确重新连接
 note right of active
 人物可connecting/connected/error
 输入可静音或暂挂
 回答/播报另有状态
 end note
```

识别输入与句子提交投影（S2-S02）

```mermaid
stateDiagram-v2
 [*] --> listening: ASR实际ready
 listening --> revising: partial替换本句全文
 revising --> revising: 新revision修订
 revising --> pending: result最终片段
 pending --> revising: 短停顿又说话/条件句未完
 pending --> submitted: 静默到期且完整/非回声/非附和
 submitted --> listening: 本轮处理结束或打断
 listening --> protected: 静音/显式输入暂停
 revising --> protected: 静音清待提交输入
 protected --> listening: 解除且设备可用
 submitted --> revising: 明确插话后新问题
 note right of pending
 语气词、回声与未完条件句
 由speech-policy守卫决定
 end note
```

播报完成独立于文字完成（S2-S03）

```mermaid
stateDiagram-v2
 [*] --> buffering
 buffering --> rendering: 有可播正文且媒体就绪
 rendering --> waiting: 主回答完成并finish流
 waiting --> finished: 匹配原生FINISHED
 rendering --> error: 真正改写已发送正文/媒体异常
 waiting --> error: 原生失败/超时
 rendering --> interrupted: 插话/挂断撤销代际
 waiting --> interrupted: 插话/挂断撤销代际
 error --> buffering: 用户重播已保存真实答案
 finished --> buffering: 用户明确重播原答案
 interrupted --> buffering: 用户重播已完成文字
 note right of error
 有效文字继续保留
 命令发出不等于有声音
 物理输出须另验
 end note
```

语音签名由服务端AvatarProvider返回必要的受限iframe URL；仅在用户进入语音时请求。frameOrigins进入固定HTTPS CSP允许列表，不允许任意第三方或通配符。ASR WS上游不含查询参数，不接声纹服务。ASR先启动，人物签名/连接并行等待；人物失败只影响播报，文字与ASR继续。界面、语音识别、媒体、生成和原生播报是并行状态，phase不是全部状态。详见[语音接入记录](voice-integration.md)。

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
| provenance_json | TEXT | true | 0 | 'null' | 未声明CHECK枚举 | 上传/知识库/模型/BI来源、检索状态与未联网声明；BI含程序统计与历史图快照；图片轮还保存同图版本观察/未知/findingId及可选annotation快照（坐标、条件、原文span关联、排序） |
| attachments_json | TEXT | true | 0 | '[]' | 未声明CHECK枚举 | 本轮文本资料及图片元数据快照；图片kind=image、id/version/url，不含图像字节或资料全文 |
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
| request_digest | TEXT | true | 0 |  | 未声明CHECK枚举 | question、retryRunId、BI请求引用/动作及显式选择的图片ID/版本的请求意图摘要，不是完整Manifest摘要 |
| retry_run_id | TEXT | false | 0 |  | 未声明CHECK枚举 | 显式重试的原run逻辑引用；未声明数据库外键 |
| manifest_json | TEXT | true | 0 |  | 未声明CHECK枚举 | 受理时冻结的问题、资料正文及版本、历史消息、可选图片ID/版本/URL和BI快照/本轮模式/动作；不保存Base64 |
| status | TEXT | true | 0 |  | ["running","completed","failed","cancelled"] | 生成权威状态；accepted是事件，当前未独立持久为状态 |
| seq | INTEGER | true | 0 | 0 | 未声明CHECK枚举 | 该run持久化变更序号；不同于每HTTP连接的SSE序号 |
| error_json | TEXT | false | 0 |  | 未声明CHECK枚举 | 失败的安全错误码和用户信息 |
| created_at | TEXT | true | 0 |  | 未声明CHECK枚举 | 受理时间 |
| updated_at | TEXT | true | 0 |  | 未声明CHECK枚举 | 最近run变更时间 |

唯一索引：(id)；(conversation_id, idempotency_key)。

## S3实际BI数据与控制字典

| 字段/边界 | 含义 |
| --- | --- |
| actions | ["open","close","filter","chart","reset"] |
| charts | {"trend":"月度趋势","ranking":"单位排名","severity":"违章等级"} |
| provider | read()->{version,label,units,records,months}；首版FileBIProvider，本地真实统计；无第二厂商/动态插件 |
| input | turns.bi={scope,snapshotId,datasetVersion,action?}；只接收引用，拒绝客户端facts；新轮重算并核对版本；同键恢复/原轮重试复用原Manifest |
| manifest | biContext为服务器冻结的完整BISnapshot，持续沿后续同会话Manifest保留；biActive表示本轮明确针对看板，biAction只属于本轮控制不继承。conversation.biContext从最近Manifest投影，不增加表/列。 |
| output | provenance.kind=bi或bi-control；provenance.bi保存本轮完整数据/图快照；控制只在真实UI应用完成后请求回执，模型不执行控制；历史依据图按同run的user消息问题从本轮快照charts投影；不默认沿scope.chart；未匹配或原问题缺失时不附图，口径可折叠；历史图不随新筛选改变 |
| scope | {"unitId":"all或稳定单位ID；all排除施工主体防重复","month":"null全部收录月份或已有数字月份；缺月不补零","chart":"BI_CHARTS的键"} |
| facts | {"points":"单位月度台账积分之和，分","ledgerViolations":"台账四等级数量之和，条","severe":"台账Ⅰ/Ⅱ/Ⅲ合计，条","ledgerCounts":"[Ⅰ,Ⅱ,Ⅲ,一般]，条","reportSites":"通报筛选后的现场记录数，个；不等于台账数量","reportItems":"通报各现场行为条数，条；不等于台账数量","unitCount":"参与责任主体数，个","keywords":"通报行为关键词命中条数；一条可多词，不可相加为总数"} |
| snapshot | datasetVersion为源内容SHA256；snapshotId为范围、口径、统计、图及目录的SHA256；数据/范围/图任一变化产生新身份；历史已保存快照可离线读取 |
| lifecycle | 文件仅服务器私有路径，600；快照随会话run/message持久，不存媒体。筛选暂存浏览器内存，最近已提交分析/控制随刷新恢复；尚未提问的临时筛选刷新不承诺恢复 |
| safeguards | 加载10s；旧请求/离页AbortController+epoch；失败保留旧范围。10s为当前保护值非SLO；无延后任务/ready轮询。 |

## 生命周期、隔离和诊断

| 数据 | 归属和保留 | 当前限制 |
| --- | --- | --- |
| 会话/草稿 | owner持有的同一会话；刷新从SQLite恢复 | 无账号跨浏览器恢复；草稿保存错误显式反馈 |
| 资料与版本 | 会话归属；解绑保历史正文/元数据 | 无物理删除或自动TTL；格式及2MiB限制 |
| Manifest/run/消息 | 原轮不可变输入与唯一生成终态；来源/建议随原消息保留 | 公共API不返回Manifest；没有断线续流订阅 |
| 诊断文本日志 | 私有目录；30天/100MB（100000000字节），启动、每小时及写入时清理最旧片段；不存通话原音 | 日志失败旁路；保留期仅指日志，不自动作用于SQLite会话正文 |

诊断记录受理、回答、取消和错误关联；密钥脱敏且HTTP不暴露日志目录。S2客户端上报真实ASR partial/final与状态，关联owner/conversation/mediaSession；音频字节不入产品日志。客户端队列100条、每批20条、失败当前不重试，页面退出和容量溢出可能丢日志，不能宣称全量无损审计。日志故障不回滚问答结果。实际文件权限需按部署系统核验，不能仅以创建mode外推全部平台安全。证据：[src/server/diagnostics.mjs:4](../src/server/diagnostics.mjs#L4)。

## 追踪、验证与目标差距

| R需求 | 阶段 | 相关T（不是全变体通过） | 相关A | 代码与测试入口 |
| --- | --- | --- | --- | --- |
| R01/R02/R04/R14 | S1 | T04/T07/T12 | A02/A06 | app/app.mjs, src/server/conversation-service.mjs, tests/backend.test.mjs |
| R03 | S1 | T05/T06/T22 | A03/A11 | src/server/store.mjs, src/server/documents.mjs, tests/store.test.mjs, tests/backend.test.mjs |
| R05 | S1 | T08/T09 | A04 | src/server/documents.mjs, src/server/providers.mjs, tests/backend.test.mjs, tests/providers.test.mjs |
| R06 | S1 | T10/T11 | A05 | src/server/conversation-service.mjs, src/server/answer-stream.mjs, tests/backend.test.mjs |
| R09 | S1 | T07 | A06 | src/server/store.mjs, src/server/conversation-service.mjs, tests/store.test.mjs, tests/backend.test.mjs |
| R15 | S1 | T23 | A11 | src/server/diagnostics.mjs, tests/backend.test.mjs |
| R03/R11 | S1+S4限定案例 | T21 | A03 | src/server/image-analysis.mjs, src/server/providers.mjs, src/shared/demo-cases.mjs, tests/image-cases.test.mjs |
| R04/R09/R11/R16 | S1+S4限定案例 | T07/T21 | A06 | src/server/image-annotation.mjs, src/server/annotation-provider.mjs, src/shared/image-priority.mjs, app/image-result.mjs, tests/image-annotation.test.mjs |
| R16 | S1 | T01/T22 | A01/A11 | tools/backend-models.mjs |
| R02/R03/R04/R05/R06/R16 | S1周计划案例 | T04/T07/T09/T10/T22 | A02/A03/A04/A11 | src/shared/business-date.mjs, src/server/work-plan.mjs, app/app.mjs, src/server/store.mjs, src/server/documents.mjs, tests/work-plan.test.mjs, tests/work-plan-context.test.mjs, tests/work-plan-evidence.test.mjs, tests/document-focus.test.mjs |

此工具只执行内存DDL/PRAGMA、契约导入和产物一致性检查，不调用供应商、不读取真实业务资料、不运行完整测试。上述路径表示追踪关联；测试替身、本机集成、真实厂商和用户验收须在status.md/verification.json分别记录版本与源码摘要。S1尚需真实模型/知识库供数、自由问法、引用语义、建议相关性及用户验收；不能把本文件、HTTP200或旧S0预览通过当完整S1通过。S2计费账单/实体设备与完整联合验收、S3完整用户验收、S4完整视觉/任意图片上传、扫描/PDF、搜索与其他后置能力仍未接。

执行 node tools/backend-models.mjs --write 生成本文和backend-contract.json；--check只比对不改文件。sourceSnapshot自动包含src/server/**、src/shared/**、src/voice-kit/**、app/**、指定PNG、本工具及design/styles.css；代码增删/内容变化会使旧产物检查失败。字段/外键/唯一键来自实际SQL，事件/状态/限制来自代码导出；流程和路由语义仍需随代码变更人工复核，不宣称自动证明全部行为正确。
