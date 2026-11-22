# S0交互设计与实际UI模型

由tools/model-docs.mjs从实际UI契约和可执行状态样例生成。修改主源后运行npm run models:generate，不另手写第二套按钮事实。

## 交付边界

这是独立/design/可点击预览，常显未连接真实服务。合成资料、图表、回答、ASR修订和无声字幕时间线只用于界面验收，不得成为正式API失败回退。实际数据仅在浏览器内存，刷新不保证会话恢复；业务持久化、真实ASR、声音与人物连接均未实现。

## 页面与区域

| 视图 | 名称 | 职责 | 需求 |
| --- | --- | --- | --- |
| workspace | 工作台 | 当前会话的输入、资料、消息及来源详情 | R01/R03/R05 |
| voice | 全屏语音舞台 | 同会话人物/BI舞台、修订字幕与独立历史回放预览 | R01/R07/R08/R10 |
| dashboard | BI看板 | 当前会话中打开、筛选与分析；语音不结束 | R01/R10 |

全屏语音舞台默认常驻极简聊天框，没有消息时显示空态；完整历史抽屉用于放大阅读，两处同读当前conversation.messages。全屏语音、BI与历史是同一会话的呈现，未新增状态轴。BI进退保留session与底部输入/字幕；原文或图片详情可返回历史。返回工作台不结束语音；跨会话需明确确认结束。详见voice-interaction.md。

## 按钮契约

| action | 用户操作 | 实际效果 | 条件/边界 | 需求 |
| --- | --- | --- | --- | --- |
| new-chat | 新会话 | 新建明确归属的空会话；活动语音需确认结束 | ID未存在 | R01/R09 |
| select-chat | 选择会话 | 保留旧文字run归属；活动语音跨会话需确认 | 目标会话存在 | R01/R03 |
| workspace | 工作台 | 切同会话工作区，不挂断 | 始终 | R01 |
| dashboard | 打开看板 | 同会话打开BI并保留语音 | 始终；S0仅交互预览 | R01/R10 |
| upload | 添加资料或图片 | 打开选择器并添加元数据，既有资料不被替换 | 选择器完成；S0不解析文件 | R02/R03 |
| remove-attachment | 移除资料 | 仅移除后续选用绑定，保留旧问题快照 | 附件存在 | R03 |
| send | 发送 / 打断并发送 | 接受非空问题，忙时先停同会话旧run | 非空且非中文组合输入；只form submit | R04/R09 |
| stop | 停止 | 保留部分文字并隔离旧run后续事件 | 当前会话有活动run | R09 |
| start-voice | 进入全屏语音预览 | 当前会话打开语音舞台，不申请真实麦克风 | S0仅设计预览 | R07/R12/R13 |
| toggle-mic | 静音 / 取消静音 | 仅切输入预览状态，不取消已受理回答 | 语音预览活动 | R09 |
| collapse-voice | 收起 / 展开语音 | 只切浮窗尺寸，不结束通话或问答 | 语音预览活动 | R01/R09 |
| end-voice | 结束语音 | 关闭预览，停止本语音来源run，保留文字run及历史 | 语音或对应run存在 | R09 |
| open-source | 查看原文 | 打开该消息来源预览，不取消run或挂断 | 来源存在；S0内容标为示例 | R05 |
| close-overlay | 关闭详情 | 返回原视图，保留草稿/资料/通话 | 详情打开 | R01/R03 |
| open-image | 查看图片 | 打开指定图片元数据/预览 | 指定图片存在 | R11 |
| suggestion | 继续问建议问题 | 当前会话新轮，可自由改问 | 该建议属于对应消息 | R01/R06 |
| starter | 从示例开始 | 仅准备输入/资料，进入同一预览通道 | S0示例常显标识 | R02/R14 |
| filter | 筛选看板 | 更新可见单位，旧问题范围快照不变 | 单位非空 | R10 |
| analyze-dashboard | 分析当前看板 | 以当前单位形成同会话问题 | S0预览，不宣称真实BI计算 | R10 |
| copy-answer | 复制回答 | 根侧复制这条可见文本，不重跑问答 | 消息存在 | R01 |
| retry | 重试原问题 | 新run沿用原输入快照，不默换当前附件 | 原失败消息有input；根侧传新ID和inputSnapshot | R03/R04 |
| confirm-navigation | 结束语音并切换 | 只停止本语音来源run并完成明确导航 | 有待确认导航 | R01/R09 |
| cancel-navigation | 留在当前会话 | 保留语音/草稿/运行，撤销待切换意图 | 有待确认导航 | R01 |
| design-help | 预览说明 | 展示S0设计范围与未接真实服务说明 | 始终 | R14/R16 |
| voice-fullscreen | 返回语音舞台 | 只切回全屏语音呈现，不重建session或重跑问题 | 语音会话活动 | R01/R07 |
| close-dashboard | 退出看板 | 返回活动语音舞台或工作台，保留ASR与BI上下文 | 看板打开 | R01/R10 |
| voice-history | 字幕与历史 | 打开同会话历史，查看图表与原文后可返回 | 当前会话存在 | R01/R05 |
| play-output | 字幕回放预览 | 独立timeline呈现已完成真实消息，不新建问答；S0无声音 | 语音活动且当前会话completed assistant，新的playbackId | R01/R08/R14 |
| pause-output | 暂停字幕 | 保留当前timeline与offset | 当前输出playing | R08/R09 |
| resume-output | 继续字幕 | 继续同一timeline，不重跑问题 | 当前输出paused | R08 |
| stop-output | 停止字幕 | 中断当前timeline并隔离迟到tick | 输出playing或paused | R09 |
| interrupt-voice | 插话 | 根侧停止旧回答/字幕，保留新识别语句归属 | 语音会话活动 | R07/R09 |
| preview-utterance | 模拟说一句 | 仅design入口驱动partial/final修订，不采麦不联网 | active未静音；新utteranceId，无待消费终稿 | R07/R14/R16 |
| scenario | 预览情境 | 根侧选择normal/answer-error/media-error设计替身 | 仅design入口，不能作真实服务回退 | R14/R16 |

## 实际导航投影

以下12条主导航与6条历史详情转移经过reducer执行；只是选择的合法样例，不穷尽所有组合。浏览器返回只改呈现，不倒退conversation。

```mermaid
flowchart LR
  W["当前会话工作台"]
  B["当前会话BI"]
  V["全屏语音预览"]
  BV["BI与语音底条并存"]
  CV["工作台 语音仍活动"]
  N["等待明确切换确认"]
  W -->|点击打开BI| B
  B -->|无语音退出BI| W
  W -->|一键全屏语音预览| V
  V -->|打开BI 保持session| BV
  BV -->|退出BI 底条不断| V
  V -->|返回工作台 不挂断| CV
  CV -->|回人物舞台 不重建session| V
  BV -->|跨会话请求| N
  N -->|留在当前会话| BV
  N -->|结束语音并新建| W
  V -->|明确结束语音| W
  BV -->|结束语音 保留BI| B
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

## 当前消息显示状态

这是预览消息状态，不是服务端权威Run或媒体播放状态。完成/停止/失败不被旧回答、引用、建议或字幕tick反改。

```mermaid
stateDiagram-v2
  [*] --> streaming
  streaming --> streaming: APPEND_ANSWER
  streaming --> completed: COMPLETE_ANSWER
  streaming --> stopped: STOP_ANSWER
  streaming --> failed: FAIL_ANSWER
```

## 输入、阅读与上下文

- 自由输入和冷启动走相同SUBMIT预览；夹具始终标示例，三个建议归属对应消息。Enter发送，Shift+Enter换行，IME组合不误提交。
- 流式追加保留已有article、按钮及Text节点；离底不强制拉回。忙时空草稿停止，有草稿打断并发送；原问题重试沿输入快照，外部建议/BI操作不清新草稿。
- 常驻极简聊天与完整历史均读取原message；阅读旧消息时，新回答或字幕tick不强制拉到底。半透明只用于聊天框背景，正文、引用、图表与操作仍清晰可读。
- 文件仅选择元数据，不上传/解析。引用显示合成原文的定位、高亮、相邻和父段；不构成作业依据。
- 语音START打开全屏。模拟输入只用预演控件/自由文字，不采麦。静音不取消已受理回答；有效ASR新句只中断当前语音来源run，独立文字run不受牵连。
- BI实际示例筛选、会话dashboardContext、本轮input.dashboardSnapshot、历史message.chart分别保存；退出BI保快照，重试不默换当前范围。
- 字幕回放仅对当前会话completed assistant；每次新playbackId，暂停/继续不新问答，历史阅读/字幕重播不回滚当前BI上下文。
- 准备、失败、无声音和无采集的事实常显；设计情境只存在design入口，不能被真实服务自动启用。

## 代码一致性与差距

docs/ui-contract.json记录实际内存形状、动作/枚举、运行样例及源码SHA。npm run models:check发现主源或生成物漂移即失败；不因此证明全状态、实际服务、语音质量或用户验收通过。实际浏览器证据与真实API验收分别记录。长期目标与施工参考见docs/reference，当前差距见docs/status.md。
