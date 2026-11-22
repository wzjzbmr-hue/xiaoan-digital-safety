# 全屏语音、识别修订与富历史：实际UI契约

由tools/model-docs.mjs执行当前workspace/voice-state纯状态样例生成。当前是S0设计预览，未连接真实服务，未采集麦克风，无真实声音；所有partial/final与playing/completed仅描述模拟输入和字幕时间线。当前无业务数据库ER，以下字典是内存对象。

## 1. 活动、导航与返回

默认HOME欢迎页不启动人物、ASR或输出；普通文字问答和普通BI也不建立媒体会话。只有显式点击全屏语音入口发出START_VOICE才进入voice视图。人物舞台默认常驻极简聊天框，尚无消息时显示空态；完整历史抽屉用于放大阅读，两处同读当前conversation.messages。聊天会话与按使用时长占用资源的媒体会话分开。

当前语音会话内打开BI保session、底条及脸部人物悬浮小窗，CLOSE_DASHBOARD回原语音舞台；小窗当前仅静态裁图，未来承接人物表情与播报，不能声称已经播放。普通home/workspace入口进入的BI不加载人物。回home/文字工作台结束ASR、输出和本语音来源run，保素材、草稿、历史及独立文字run。END在舞台回文字工作台，在语音内BI中留下普通BI。打开历史、原文、图片不挂断；跨聊天会话仍须明确确认结束。

```mermaid
flowchart LR
  V["全屏语音预览"]
  BV["语音内BI 人物小窗与底条"]
  W["文字工作台 无媒体会话"]
  O["首页欢迎页 无媒体会话"]
  N["等待明确切换确认"]
  B["普通BI 无人物"]
  V -->|当前语音内打开BI 保session| BV
  BV -->|退出语音内BI 回原舞台| V
  V -->|回文字 结束媒体会话| W
  BV -->|回文字 结束人物小窗| W
  V -->|回首页 结束媒体会话| O
  BV -->|回首页 结束人物小窗| O
  BV -->|跨会话请求| N
  N -->|留在当前语音会话| BV
  N -->|结束语音并新建| W
  V -->|明确结束语音 回文字| W
  BV -->|结束语音 保普通BI| B
```

| probe | 命令 | 前置/触发 | 实际结果 |
| --- | --- | --- | --- |
| MEDIA-01 | NAVIGATE | 默认首页无活动媒体；进入普通文字工作台 | 仍无媒体会话 |
| MEDIA-02 | SUBMIT | 普通文字问答不依赖人物 | 只建立文字run，不启动媒体 |
| MEDIA-03 | NAVIGATE | 从首页进入普通BI | 无人物媒体会话 |
| MEDIA-04 | NAVIGATE | 仅导航或历史路由回voice，未显式START | 拒绝自动重启人物 |
| MEDIA-05 | NAVIGATE | 离开语音回workspace | 停止voice run，保部分回答、当前会话素材与上下文 |
| MEDIA-06 | NAVIGATE | 离开语音回home | 停止voice run，保部分回答、当前会话素材与上下文 |
| MEDIA-07 | NAVIGATE | 离开语音，当前独立text run尚在执行 | 媒体结束，独立文字run继续 |
| MEDIA-08 | NAVIGATE | 离开语音，当前独立text run尚在执行 | 媒体结束，独立文字run继续 |
| MEDIA-09 | NAVIGATE | 离开时当前句仍为partial | 取消当前ASR并隔离旧终稿 |
| MEDIA-10 | NAVIGATE | 离开时字幕时间线正在推进 | 中断输出且旧tick不能复活 |
| MEDIA-11 | NAVIGATE | 当前活动语音内打开BI | 保同session、voice run与人物小窗资格 |
| MEDIA-12 | CLOSE_DASHBOARD | 退出当前语音内BI | 回原语音舞台，session不断 |
| MEDIA-13 | NAVIGATE | 结束后浏览器或普通导航回voice | 不建立新媒体会话 |
| MEDIA-14 | PLAY_OUTPUT | 普通文字历史点击字幕回放 | 不隐式START，不新建问答 |
| MEDIA-15 | START_VOICE | 再次显式点击语音入口 | 新媒体session，保原会话与历史 |

浏览器back/forward不自动START；直达voice地址也须先回首页后由用户点入口。历史恢复只有当前聊天会话与voiceSessionId都匹配，才可恢复该语音的BI与人物小窗；恢复首页、文字工作台或marker为空/不同的普通BI，须先结束旧媒体。下表直接执行navigation.mjs的restorePresentation，再执行END/NAVIGATE组合；真实popstate与页面行为仍由浏览器检查另验。

| probe | 恢复条件 | 目标视图 | 先结束媒体 |
| --- | --- | --- | --- |
| ROUTE-01 | inactive恢复voice不自动START | home | 否 |
| ROUTE-02 | 匹配当前会话与媒体session才复用舞台 | voice | 否 |
| ROUTE-03 | 同一语音BI保原人物小窗与session | dashboard | 否 |
| ROUTE-04 | 历史普通BI无媒体marker，先结束旧call | dashboard | 是 |
| ROUTE-05 | 旧session的BI不得延长当前call | dashboard | 是 |
| ROUTE-06 | 旧语音页回首页，不重启或复用错误session | home | 是 |
| ROUTE-07 | 历史回首页结束当前媒体 | home | 是 |
| ROUTE-08 | 历史回文字工作台结束当前媒体 | workspace | 是 |
| ROUTE-09 | 跨聊天会话marker不得复用当前call | dashboard | 是 |
| ROUTE-10 | 结束后前进至旧voice页不能重启 | home | 否 |
| ROUTE-11 | 普通BI历史恢复不启动人物 | dashboard | 否 |
| ROUTE-12 | 直达voice地址须回首页点显式入口 | home | 否 |

```mermaid
flowchart TD
  A[显式点击全屏语音 START] --> B[ASR_START校验session与新utt]
  B --> C[PARTIAL整句修订 不导航不提问]
  C --> D[FINAL后CONSUME成功一次]
  D --> E{voiceIntent语义分流}
  E -->|语音内进退BI| F[保原session 人物小窗或舞台]
  E -->|问题| G[同会话SUBMIT预览]
  F -->|回首页或文字工作台| H[结束ASR输出和voice run]
  G -->|回首页或文字工作台| H
```

```mermaid
flowchart LR
  V["全屏语音预览"]
  H["同会话富历史"]
  E["历史上的原文详情"]
  I["历史上的图片详情"]
  V -->|打开完整历史| H
  H -->|查看本条原文| E
  E -->|详情返回历史| H
  H -->|查看本条图片| I
  I -->|图片返回历史| H
  H -->|历史返回语音舞台| V
```

ASR_PARTIAL只回改字幕，不调用voiceIntent，不触发BI，也不提交问题。只有当前FINAL成功CONSUME一次后，design控制器才将整句分流；打开/退出BI仅做控制，不要求额外新建问答run。普通问题才进入当前会话SUBMIT预览。

语音进入BI时根控制器捕获可见示例snapshot；筛选变更重新捕获。退出该语音内BI不清conversation.dashboardContext，也不结束语音底条；回home或文字工作台则结束媒体，但保留快照。历史图表来自原message.chart，原文来自该message.sources。

常驻聊天框与完整历史都保留同一消息的引用、图表与字幕回放入口；打开原文或重播只读取原message，不新增问答。阅读旧消息时，新回答、流式追加或字幕tick不会强制拉到底。聊天框的半透明效果只作用于背景，不降低正文、图表、引用和控件的可读性。

## 2. 当前ASR槽位的状态与守卫

状态值直接取ASR_STATUSES：idle、partial、final、cancelled。主体是voice.asr当前显示槽位；新utterance会更换身份，不是复活旧句。图由实际有效样例聚合；拒绝条件及consumed正交标志见完整表。

```mermaid
stateDiagram-v2
  [*] --> idle
  state "等待模拟输入" as idle
  state "临时修订" as partial
  state "模拟终稿" as final
  state "本句已取消" as cancelled
  idle --> partial: ASR_START
  partial --> partial: ASR_PARTIAL
  partial --> final: ASR_FINAL
  final --> final: ASR_CONSUME
  final --> partial: ASR_START
  partial --> cancelled: TOGGLE_MIC / END_VOICE
  cancelled --> partial: ASR_START
  final --> cancelled: ASR_CANCEL / END_VOICE
```

| probe | 事件 | 已核对条件/动作 | UI结果 | 观察 |
| --- | --- | --- | --- | --- |
| ASR-01 | ASR_START | 活动、未静音、当前session、新且未见过的utt；没有待消费终稿 | idle → partial | 状态样例生效 |
| ASR-02 | ASR_PARTIAL | 当前utt，整数revision严格递增；只修订字幕 | partial → partial | 状态样例生效 |
| ASR-03 | ASR_PARTIAL | 整句替换而非追加；partial即使已像指令也不触发BI | partial → partial | 状态样例生效 |
| ASR-04 | ASR_PARTIAL | 较旧revision拒绝 | partial → partial | 拒绝/不改变 |
| ASR-05 | ASR_FINAL | 当前utt的final revision可等于最新partial；只形成终稿 | partial → final | 状态样例生效 |
| ASR-06 | ASR_START | 前句final未消费，禁止新START静默覆盖 | final → final | 拒绝/不改变 |
| ASR-07 | ASR_CONSUME | 当前session/utt、final且尚未消费；只成功一次 | final → final；consumed=true | 状态样例生效 |
| ASR-08 | ASR_CONSUME | 重复消费拒绝 | final → final；consumed=true | 拒绝/不改变 |
| ASR-09 | ASR_START | 前句已消费，新未见过utt覆盖临时槽位；旧utt不再当前 | final → partial | 状态样例生效 |
| ASR-10 | ASR_FINAL | 旧utt终稿不能改新utt | partial → partial | 拒绝/不改变 |
| ASR-11 | ASR_START | seenUtteranceIds阻止迟到旧START复活 | partial → partial | 拒绝/不改变 |
| ASR-12 | TOGGLE_MIC | 静音取消当前partial，不取消已受理业务 | partial → cancelled | 状态样例生效 |
| ASR-13 | ASR_START | 静音期间不接新句 | cancelled → cancelled | 拒绝/不改变 |
| ASR-14 | ASR_START | 重新开麦后仅新utt可开始 | cancelled → partial | 状态样例生效 |
| ASR-15 | ASR_CANCEL | 未消费final可明确取消 | final → cancelled | 状态样例生效 |
| ASR-16 | END_VOICE | 结束清session/seen，当前partial取消，后续回调无效 | partial → cancelled | 状态样例生效 |
| ASR-17 | ASR_FINAL | 活动session已无，拒绝旧final | cancelled → cancelled | 拒绝/不改变 |
| ASR-18 | ASR_CONSUME | 静音不撤销此前已有终稿；消费与业务受理仍是不同事实 | final → final；consumed=true | 状态样例生效 |
| ASR-19 | ASR_START | 未通过START guard不停止已有voice run | idle → idle | 拒绝/不改变 |
| ASR-20 | ASR_START | 有效新句打断本语音来源旧run，保部分且不误杀新句 | idle → partial | 状态样例生效 |
| ASR-21 | ASR_START | 独立文字run不被新ASR句连坐取消 | idle → partial | 状态样例生效 |
| ASR-22 | END_VOICE | 结束语音取消尚未消费的final，不再接旧输入 | final → cancelled | 状态样例生效 |

ASR_START的完整前置：voice.active、未静音、非空当前session、command.sessionId匹配、非空且本session未见的新utteranceId、没有未消费final。新句可替换旧partial并中断旧字幕；若旧run属于语音则保部分并停止，独立文字run继续。未通过guard的START不得停止旧run。

TOGGLE_MIC只取消partial，不抹已成final或已受理问题；final仍可由消费命令处理一次。明确ASR_CANCEL可取消未消费partial/final。END及回home/workspace会取消尚未消费的partial/final，清session/seen并阻断旧输入；已消费final可保记录但不能再消费。新的显式START重新建立槽位。没有后台受理ACK，不能把consumed写成服务已受理。

## 3. 无声字幕时间线与重播

状态值直接取OUTPUT_STATUSES：idle、playing、paused、completed、interrupted。此处不调用TTS、音频播放器或数字人；playing是字幕推进，completed是字幕时间线结束，不证明设备可听或口型完成。

```mermaid
stateDiagram-v2
  [*] --> idle
  state "未开始字幕" as idle
  state "字幕时间线推进" as playing
  state "字幕时间线暂停" as paused
  state "字幕时间线结束" as completed
  state "字幕时间线中断" as interrupted
  idle --> playing: PLAY_OUTPUT
  playing --> playing: OUTPUT_TICK
  playing --> paused: PAUSE_OUTPUT
  paused --> playing: RESUME_OUTPUT
  playing --> completed: OUTPUT_TICK
  completed --> playing: PLAY_OUTPUT
  playing --> interrupted: STOP_OUTPUT / ASR_START / SUBMIT
  paused --> interrupted: END_VOICE
```

| probe | 事件 | 已核对条件/动作 | UI结果 | 观察 |
| --- | --- | --- | --- | --- |
| OUT-01 | PLAY_OUTPUT | 仅活动语音、当前会话completed assistant、新playbackId | idle → playing | 状态样例生效 |
| OUT-02 | OUTPUT_TICK | messageId+playbackId匹配、playing、有限非递减offset | playing → playing | 状态样例生效 |
| OUT-03 | PAUSE_OUTPUT | playing才能暂停 | playing → paused | 状态样例生效 |
| OUT-04 | OUTPUT_TICK | 暂停期间tick不能推进 | paused → paused | 拒绝/不改变 |
| OUT-05 | RESUME_OUTPUT | paused恢复同一字幕时间线 | paused → playing | 状态样例生效 |
| OUT-06 | OUTPUT_TICK | 预演控制器推进到文本末尾；只表示字幕时间线结束 | playing → completed | 状态样例生效 |
| OUT-07 | PLAY_OUTPUT | 同一完成回答重播也必须新playbackId；不新建QA | completed → playing | 状态样例生效 |
| OUT-08 | OUTPUT_TICK | 同message的上一次播放旧tick无效 | playing → playing | 拒绝/不改变 |
| OUT-09 | STOP_OUTPUT | 先中断当前字幕时间线，不改回答 | playing → interrupted | 状态样例生效 |
| OUT-10 | OUTPUT_TICK | 已中断时间线不复活 | interrupted → interrupted | 拒绝/不改变 |
| OUT-11 | PLAY_OUTPUT | 未活动时PLAY拒绝；普通历史回放不得隐式START | idle → idle | 拒绝/不改变 |
| OUT-12 | PLAY_OUTPUT | 用户消息不能当assistant回答播放 | idle → idle | 拒绝/不改变 |
| OUT-13 | ASR_START | 有效新句先中断旧字幕，保留新utt | playing → interrupted | 状态样例生效 |
| OUT-14 | SUBMIT | 新的有效问题中断旧字幕；这是显式新轮而非重播副作用 | playing → interrupted | 状态样例生效 |
| OUT-15 | END_VOICE | 结束活动语音也释放暂停的输出 | paused → interrupted | 状态样例生效 |

PLAY_OUTPUT只接活动语音中、当前conversation的completed assistant，并要求新的playbackId；普通文字历史回放不得隐式START人物，需用户先显式进入语音。暂停/继续/停止只改变本次输出，不增加Turn/QA run，也不重新问模型。OUTPUT_TICK须messageId和playbackId同时匹配、当前playing、offset有限非递减；取消、暂停或旧播放的tick不能推进。新有效SUBMIT/ASR_START隔离旧字幕，已完成答案仍保留。

极简字幕按当前offset展示最近的短文本窗口，归并换行，避免长回答始终卡在开头。暂停、完成或中断保留该位置；常驻极简聊天与完整历史仍从原message读取完整文本、图表与引用，字幕不替代聊天记录。窗口不是实际音频对齐或口型进度。

## 4. 会话快照、富历史与实际内存字典

| probe | 命令 | 实际观察 |
| --- | --- | --- |
| CTX-01 | SET_DASHBOARD_CONTEXT | clone到当前conversation.dashboardContext |
| CTX-02 | SUBMIT | 本轮input.dashboardSnapshot深复制当前会话快照 |
| CTX-03 | SUBMIT + inputSnapshot | 原问题重试沿用A快照，不被当前B覆盖 |
| CTX-04 | COMPLETE_ANSWER | message.chart独立clone，与原run/source保留同一历史条目 |
| CTX-05 | PLAY_OUTPUT | 读历史回答不回滚当前BI上下文，不增加问答run |
| CTX-06 | CLOSE_DASHBOARD / CONFIRM_NAVIGATION | 退出BI保当前上下文；新会话的context为null，不串入旧会话 |

| 字段/归属 | 当前含义 | 关键不变量 |
| --- | --- | --- |
| voice.active / sessionId | 独立于聊天会话的媒体预览session；仅显式START开启 | 普通首页/文字/BI不启动；回home/workspace或END清session；语音内BI保原session |
| voice.asr.utteranceId / seenUtteranceIds | 当前句与本session已见句ID | 新且未见的utt才可START；END重置seen；旧START不能复活 |
| voice.asr.revision / text | 整数修订号、整句文本 | partial必须递增；final可等于最新partial；替换整句 |
| voice.asr.status / consumed | ASR_STATUSES导出值与是否消费 | final不是业务受理；consume只对final一次；静音只取消partial |
| voice.output.messageId / playbackId | 原回答与本次字幕时间线身份 | 同message再次PLAY也需新playbackId；旧tick双ID不匹配即丢弃 |
| voice.output.status / offset | OUTPUT_STATUSES及当前文本位置 | 这里只是无声字幕；offset为当前JS字符串索引，不是音频时间或口型进度 |
| conversation.dashboardContext | 本会话最后显式纳入的数据快照 | SET_DASHBOARD_CONTEXT深复制；新会话初始null |
| message.input.dashboardSnapshot | 本轮冻结输入的BI快照 | 显式command快照优先，否则取当前context；retry沿原input |
| message.chart / sources / suggestions | 同一消息的富历史信息 | COMPLETE_ANSWER各自clone；历史不偷偷读取当前看板替代旧图 |
| overlay.type / returnTo | history/evidence/image等呈现与返回点 | 历史进入详情带returnTo=history；先回历史，再回舞台 |

当前dashboardSnapshot由design夹具构造，chart与来源也是合成布局材料。深复制只能保证身份与内容不被后续筛选改写，不能让UI自行创造真实数据版本、完整性、章条款或证据真实性。当前内存状态不能当持久化和重启恢复证明。

## 5. 一条实际纯状态预演时序

以下顺序来自上述执行样例与design控制器的纯意图函数，不是浏览器全链、真实识别或供应商调用证明。状态变更的实际位置见src/ui/voice-state.mjs、src/ui/workspace.mjs；定时预演和界面协调见design/voice-preview.mjs。

```mermaid
sequenceDiagram
  autonumber
  participant User as 操作者
  participant Driver as design预演控制
  participant State as workspace与voice状态
  participant Intent as 本地意图分流
  User->>Driver: 显式进入全屏语音
  Driver->>State: START_VOICE 新session
  User->>Driver: 预演自由句子
  Driver->>State: ASR_START 当前session与新utt
  Driver->>State: ASR_PARTIAL revision递增
  State-->>Driver: 字幕整句替换 无业务提交
  Driver->>State: ASR_FINAL 再CONSUME一次
  State-->>Driver: 当前final已消费
  Driver->>Intent: 只解析已消费的final
  alt 打开或退出BI
    Intent->>State: SET_DASHBOARD_CONTEXT或CLOSE_DASHBOARD
  else 普通问题
    Intent->>State: SUBMIT 新的预览run
  end
  State-->>User: 同会话视图与字幕 仍无真实声音
  User->>Driver: 回首页或文字工作台
  Driver->>State: NAVIGATE 先结束语音再换视图
  State-->>Driver: 停ASR与输出 保素材和独立文字run
```

## 6. 未来API要求与尚未实现边界

| 能力 | 后续真实接入必须提供/验证 | 当前不能声称 |
| --- | --- | --- |
| 实时ASR | session/inputEpoch、utterance/revision、partial/final、错误与关闭；服务能力映射，必要授权与实际设备测试 | 文字预演不等于真实识别、实时性或准确率通过 |
| 业务受理与问答 | 真实conversation/turn/run/幂等与权威终态；断流恢复，当前轮直接流式处理 | ASR_CONSUME与S0 SUBMIT不等于后端已受理；不增加轮询就绪/确认播报机制 |
| 数字人与声音 | 仅显式进入时装配；按能力选择native_text_av或独立TTS+audio驱动；唯一音频权威、真实启动/区间/封口/结束；离开取消/销毁及资源释放回执 | 普通文字/BI不能加载人物或后台占会话；字幕offset与UI completed不是音频/口型进度；本地inactive不证明供应商已停止按分钟计费 |
| BI与图表快照 | 真实dataset/snapshotVersion、范围/筛选/单位、程序计算与完整性、控制Applied回执 | UI生成ID或示例图不能代替真实数据版本/执行事实 |
| 原文依据 | 真实source/version、章节页标记/邻段/父段、完整引文/高亮范围与权限 | 合成原文、示例红字和界面关联不等于RAG核验通过 |
| 输入/输出停止 | 本地立即停止与按session/run/delivery作用域取消；远端不可取消要声明local-only | 不承诺供应商资源或计费已经停止；不把停止旧输出误杀当前新语句 |
| 本地/别家替换 | 只预留语义契约和装配；流式修订、媒体两种输入、错误/取消和版本兼容分别验证 | 当前没有第二供应商/本地服务实测，不开发插件平台；首版仍无声纹，企微后置 |

## 7. 验证与维护

投影执行了37条语音输入/输出样例、15条媒体生命周期样例、12条纯路由守卫、6条上下文样例及25条导航样例；不穷尽状态组合。docs/ui-contract.json保留实际枚举、对象形状、样例及源码SHA；npm run models:check检查漂移。真实浏览器点击/焦点/截图和声音/ASR供应商验收分别记录，不将模型检查或设计夹具写成业务通过。

主源变更与本生成物、实际代码/测试同次更新。用户本轮截图状态图用于评审实际页面，属于UI证据；它们不替代未来真实麦克风、问答/引用、BI业务源、声音和人物的验收。
