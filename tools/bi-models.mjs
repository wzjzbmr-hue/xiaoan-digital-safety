import {BI_ACTIONS,BI_CHARTS} from '../src/shared/bi-contract.mjs';
export const biModules=[
 ['src/shared/bi-contract.mjs','允许动作、图表及保守口语意图；问题/否定不产生控制'],
 ['src/server/bi-provider.mjs','私有同源台账/通报文件适配；校验与规范化，可按read契约替换'],
 ['src/server/bi-service.mjs','确定性统计、范围与数据版本快照、引用校验；不依赖人物或模型'],
 ['app/bi-controller.mjs','同会话看板状态、取消/迟到隔离、实际渲染完成后的控制回执'],
 ['app/bi-view.mjs','看板当前图独立于回答依据图；按同run问题选择相关图，无明确关系仅保留折叠口径；只用历史快照，不计算业务统计或调用供应商'],
].map(([file,responsibility])=>({file,responsibility}));
export const biRoutes=[{method:'GET',path:'/api/conversations/:id/bi?unitId=&month=&chart=',input:'scope；缺省all/全部收录月份/trend',output:'{snapshot:{datasetVersion,snapshotId,scope,facts,charts,coverage,catalog}}',boundary:'同一owner现有会话；数据未配503、无效范围409；只读，无媒体副作用'}];
export const biDictionary={
 actions:BI_ACTIONS,charts:BI_CHARTS,
 provider:'read()->{version,label,units,records,months}；首版FileBIProvider，本地真实统计；无第二厂商/动态插件',
 input:'turns.bi={scope,snapshotId,datasetVersion,action?}；只接收引用，拒绝客户端facts；新轮重算并核对版本；同键恢复/原轮重试复用原Manifest',
 manifest:'biContext为服务器冻结的完整BISnapshot，持续沿后续同会话Manifest保留；biActive表示本轮明确针对看板，biAction只属于本轮控制不继承。conversation.biContext从最近Manifest投影，不增加表/列。',
 output:'provenance.kind=bi或bi-control；provenance.bi保存本轮完整数据/图快照；控制只在真实UI应用完成后请求回执，模型不执行控制；历史依据图按同run的user消息问题从本轮快照charts投影；不默认沿scope.chart；未匹配或原问题缺失时不附图，口径可折叠；历史图不随新筛选改变',
 scope:{unitId:'all或稳定单位ID；all排除施工主体防重复',month:'null全部收录月份或已有数字月份；缺月不补零',chart:'BI_CHARTS的键'},
 facts:{points:'单位月度台账积分之和，分',ledgerViolations:'台账四等级数量之和，条',severe:'台账Ⅰ/Ⅱ/Ⅲ合计，条',ledgerCounts:'[Ⅰ,Ⅱ,Ⅲ,一般]，条',reportSites:'通报筛选后的现场记录数，个；不等于台账数量',reportItems:'通报各现场行为条数，条；不等于台账数量',unitCount:'参与责任主体数，个',keywords:'通报行为关键词命中条数；一条可多词，不可相加为总数'},
 snapshot:'datasetVersion为源内容SHA256；snapshotId为范围、口径、统计、图及目录的SHA256；数据/范围/图任一变化产生新身份；历史已保存快照可离线读取',
 lifecycle:'文件仅服务器私有路径，600；快照随会话run/message持久，不存媒体。筛选暂存浏览器内存，最近已提交分析/控制随刷新恢复；尚未提问的临时筛选刷新不承诺恢复',
 safeguards:'加载10s；旧请求/离页AbortController+epoch；失败保留旧范围。10s为当前保护值非SLO；无延后任务/ready轮询。',
};
export const biModels={
 'S3-C01':{title:'BI独立能力与同一会话路径',kind:'flowchart',source:`flowchart LR
  UI[点击或实时语音] --> C[BI控制器]
  C -->|读取范围| B[owner保护的快照服务]
  B --> P[私有文件数据适配]
  C -->|画面成功后 控制或分析| T[当前轮流式编排]
  T --> D[(既有SQLite Manifest与消息)]
  T -->|分析使用程序统计| M[文本模型适配]
  T -->|真实回答与回执| V[既有语音与人物交付]
  C -->|保留DOM与ASR连接| V`},
 'S3-Q01':{title:'实际控制回执及同快照分析',kind:'sequenceDiagram',source:`sequenceDiagram
 participant U as 点击或最终语句
 participant C as BI控制器与DOM
 participant B as BI快照服务
 participant T as 当前轮编排与Store
 participant M as 文本模型
 participant V as 既有数字人
 U->>C: 打开 或筛选 切图
 C->>B: GET 当前会话bi(scope)
 B-->>C: 程序统计与snapshotId
 C->>C: 应用画面并等待渲染帧
 alt 语音控制且本轮仍有效
 C->>T: turns(question,bi引用,action)
 T->>B: 核验版本与范围
 T-->>C: 持久回执 不调用模型
 C->>V: 同一人物播报回执
 end
 U->>C: 分析当前看板
 C->>T: turns(question,bi引用)
 T->>B: 重算并核对snapshotId
 alt 同版本
 T->>T: 冻结Manifest与有效历史
 T->>M: 同范围程序统计和会话资料
 M-->>C: 当前消息流式正文
 C->>V: 原人物增量播报
 T-->>C: answer_done 含历史数据快照
 C->>C: 关联同run原问题 选择相关依据图
 Note over C: 无明确关联不附图 仍可展开统计口径
 else 版本改变
 T-->>C: 409 提示刷新 不代换数据
 end
 Note over C,V: 退出BI仅切回舞台 HOME或结束语音才释放媒体`},
 'S3-S01':{title:'看板展示与取消状态 语音生命周期独立',kind:'stateDiagram-v2',source:`stateDiagram-v2
 [*] --> closed
 closed --> loading: 点击或明确打开意图 / 读取快照
 loading --> open: 当前epoch且未取消 / 应用DOM
 loading --> closed: 失败或离页 / 保留会话
 open --> applying: 选择单位月份图表 / 读取候选
 applying --> open: 当前请求成功 / 更新快照与回执
 applying --> open: 失败 / 旧范围继续并显示原因
 open --> closed: 退出看板 / 保留ASR与人物
 applying --> closed: 退出或离页 / 取消并隔离迟到
 note right of open
 分析是独立当前轮
 新筛选不修改历史图
 结束语音或HOME才停媒体
 end note`},
 'S3-D01':{title:'实际快照与持久JSON关系 非新增数据库表',kind:'classDiagram',source:`classDiagram
 class BISnapshot {
  datasetVersion SHA256
  snapshotId SHA256
  scope unitId_month_chart
  facts programComputed
  charts trend_ranking_severity
  coverage missingMonths_note
 }
 class RunManifest {
  question
  biContext
  biActive
  biAction
 }
 class MessageProvenance {
  kind
  bi
 }
 class BIRequest {
  scope
  datasetVersion
  snapshotId
  action_optional
 }
 RunManifest --> BISnapshot : freezes
 MessageProvenance --> BISnapshot : immutableEvidence
 RunManifest --> MessageProvenance : sameRunQuestionSelectsCharts
 BIRequest --> BISnapshot : resolvesAndVerifies`},
};
