export const voiceModules=[
 ['app/voice-view.mjs','批准S0布局的实际DOM与独立局部更新；保持人物iframe、常驻丰富聊天和实时输入条'],
 ['app/input-devices.mjs','浏览器音频输入枚举、devicechange、选择提交/回退及本机偏好；不采集音频或调用人物'],
 ['app/voice-controller.mjs','同一conversation接入编排、取消/重播、ASR日志与许可释放'],
 ['app/avatar-adapter.mjs','人物供应商的单一装配位置；页面不直接依赖百度协议'],
 ['app/answer-speech.mjs','仅移除应用来源页脚与末尾布局空白，保留完整文字回答'],
 ['app/pending-avatar.mjs','并行连接人物；签名与连接整体35秒保护；等待真实就绪才交付；取消隔离迟到签名'],
 ['src/voice-kit/session.js','输入/本轮生成/媒体的协调；原生完成与回答完成分别确认'],
 ['src/voice-kit/voice-call.js','输入保护、短停顿合并、关键词插话、静音/挂断与资源生命周期'],
 ['src/voice-kit/adapters/websocket-asr.js','PCM16k单声道与partial/result协议、音频设备和WS清理'],
 ['src/voice-kit/adapters/baidu-avatar.js','唯一音视频输出、原生requestId关联、按源画幅等比适配、打断与销毁'],
 ['src/server/voice-gateway.mjs','内存语音许可、owner/Origin校验、无声纹WS中继和受限旁路日志'],
 ['src/server/avatar-provider.mjs','服务端读取私有参数、构造百度受限URL；frameOrigins声明'],
].map(([file,responsibility])=>({file,responsibility}));
export const voiceRoutes=[
 ['POST','/api/voice/session','{conversationId}','{sessionId,asrPath,avatarAvailable}','同一owner现存会话；新许可撤销旧媒体；不新建业务会话；未配置503/容量429'],
 ['POST','/api/voice/session/:id/avatar','{}','{url}','owner+活动媒体许可；人物适配未装配503；迟到签名丢弃'],
 ['DELETE','/api/voice/session/:id','无','{ok:true}','owner；撤销许可并关闭ASR套接字；浏览器另行销毁iframe'],
 ['POST','/api/voice/events','{sessionId,events:[{kind,type?,text?,phase?,runId?,messageId?,decision?}]}','{accepted}','owner；最多20事件；白名单字段；记录失败不阻塞业务；不代表无损保存'],
 ['WS','/api/voice/asr?sessionId=...','PCM16LE/16kHz/mono','ready/partial/result/error(JSON)','现有owner cookie+活动许可+匹配本机Host/Origin；拒绝额外query；每许可1连接/全局2连接'],
].map(([method,path,request,response,permission])=>({method,path,request,response,permission}));
export const voiceDictionary=[
 {field:'iframe data-media-fit / --avatar-frame-ratio',meaning:'浏览器呈现状态；依据当前人物URL有效的resolutionWidth/Height计算源画幅，主舞台按容器宽高取较小缩放完整包含画布；BI小窗保持源比例并按容器高度放大、定位脸部，退出BI恢复完整构图；缺少有效分辨率时沿用原展示；不入SQL，不触发人物重连'},
 {field:'devices {selectedId,items:[{id,label}],loading,switching,error} / currentId',meaning:'浏览器临时目录；selectedId在切换中为待选目标，currentId为已成功提交的偏好；静音不代表有活动轨道；丢失设备显示不可用，不静默换用其他麦克风'},
 {field:'localStorage xiaoan.microphone.device',meaning:'只保存本浏览器成功选择的设备ID，跨会话/显式重入沿用；不入SQLite或发给RAG/人物；浏览器清理、权限变化可能使ID失效'},
 {field:'ASR setDevice(deviceId) / acquireMicrophone',meaning:'只暂停输入与清未提交草稿，保留当前回答和人物；新流采集最长25秒，旧流保留到新ASR就绪；新socket隔离旧半句，失败回退旧流；挂断/静音取消并关闭迟到流'},
 {field:'ASR startup temporary 1013 retry',meaning:'仅在ready前对临时容量关闭做300/700/1500/3000毫秒限次重试；可取消，其他错误不重试；取消不请求旧半句final；不是后台问答轮询'},
 {field:'mediaSession {sessionId,owner,conversationId,createdAt,active,sockets}',meaning:'进程内Map；660秒过期在访问时清理；容量达到32时优先逐出已结束许可；一个owner一个许可；与SQLite会话多次进入关联；重启丢弃，不恢复通话'},
 {field:'voice snapshot {phase,active,ready,busy,muted,media,audioBlocked,draft,submitted,answer,history,counts}',meaning:'浏览器内存；页面状态投影；不把input-muted当作output-muted，不把文字完成当作媒体完成'},
 {field:'draft / revision',meaning:'最新ASR修订全文/客户端诊断序号；同句partial替换而非重复追加；断句合并由输入策略处理；只在实际提交时进入原turn链路'},
 {field:'ASR ready / partial / result / error',meaning:'WebSocket适配协议；PCM只发送实时识别服务，不入产品日志；ready前不伪称可识别'},
 {field:'job {generation,controller,item,kind,requestId}',meaning:'kind=answer或replay；重播复用输出忙闲、回声与打断守卫，不新建问答；当前代际/AbortSignal与媒体原生requestID；插话/挂断先失效，再清理，迟到响应不接管新轮'},
 {field:'turn item {id,question,answer,status,speech,sources,error?}',meaning:'语音会话瞬态最近20轮；status=streaming/done/error/interrupted；speech=pending/speaking/finished/error/not-started/interrupted；权威历史仍为SQLite原会话消息'},
 {field:'counts {submitted,renderStarted,renderFinished}',meaning:'媒体命令提交次数/匹配的原生开始/完成次数；submitted可一轮多次，不能当问答轮数或播报完成'},
 {field:'voice log {owner,conversationId,mediaSessionId,eventType?,text?,phase?,runId?,messageId?,decision?}',meaning:'复用私有日志30天/100MB；客户端队列上限100条，每批20，text最多8000字符；无原音；当前失败不重试并有缺口'},
 {field:'ASR_SERVICE_URL / BAIDU_PARAMS_FILE / frameOrigins',meaning:'部署私有配置/适配器声明；前者ws/wss不得带凭据和query，后者非公开文件；CSP只允许声明的固定HTTPS origin；不承诺换URL即兼容第二厂商'},
];
export const voiceModels={
 'S2-S05':{title:'麦克风选择、回退与取消',kind:'stateDiagram-v2',source:`stateDiagram-v2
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
 end note`},
 'S2-S04':{title:'人物准备超时与恢复（不门禁ASR）',kind:'stateDiagram-v2',source:`stateDiagram-v2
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
 end note`},
 'S2-C01':{title:'实际语音组件与替换边界',kind:'flowchart',source:`flowchart LR
 UI["批准的全屏UI与常驻聊天"] --> CTL["页面控制器"]
 CTL --> CORE["独立交互与输入策略"]
 CTL --> CHAT["原会话 当前POST流"]
 CORE --> ASR["WebSocketRecognition"]
 CORE --> AV["PendingAvatar与BaiduSession"]
 CTL --> GW["owner媒体许可与WS网关"]
 ASR --> GW
 GW --> CLOUD["独立ASR服务8792"]
 AV --> VENDOR["百度音视频 唯一声音"]`},
 'S2-Q01':{title:'点击即进入语音与真实回答交付',kind:'sequenceDiagram',source:`sequenceDiagram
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
 Note over C,Q: 插话/挂断先撤销当前代际并abort原turn；迟到不得补播`},
 'S2-S01':{title:'通话生命周期投影（输入与媒体并行）',kind:'stateDiagram-v2',source:`stateDiagram-v2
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
 end note`},
 'S2-S02':{title:'识别输入与句子提交投影',kind:'stateDiagram-v2',source:`stateDiagram-v2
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
 end note`},
 'S2-S03':{title:'播报完成独立于文字完成',kind:'stateDiagram-v2',source:`stateDiagram-v2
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
 end note`},
};
