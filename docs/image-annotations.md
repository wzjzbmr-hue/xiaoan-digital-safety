# 指定图片风险标注：接入、状态及测试边界

2026-11-24，基于 f664740，分支 feature/demo-starters-image-case。对应 R02/R04/R09/R11/R16、S4限定案例、T07/T21；没有把限定案例作为完整 S4 通过。候选入口为 http://127.0.0.1:4391/app/，生产入口未改变。

## 本增量的实际行为

点击首页“施工现场违章识别”，向原有 turn 链路提交 test.png 原件与问题。视觉观察 → 百炼检索 → 可选领域风险复核 → 排序选择最多五项 → 独立空间定位 → 使用同一组发现生成流式回答 → 当前消息直接展示标注图。两个附属操作在同一次请求内，有统一40秒保护，不引入后台任务、ready轮询或预制答案。

先识别行为，再定位具体物理目标；坐标调用不接收规程、不承担违章判断。前两次接入诊断暴露了前端流式完成遗漏、混合识别/定位造成的偏框，以及鞋类性能推断，均在本次修复，早期结果不能充当最终版本通过证据。

最多五个框按当前引用记录里的正式级别排序；同级或未提供等级时，依据引文中的风险后果辅助安排检查顺序，没有依据则保持发现顺序。后两者不是正式定级；不以识别置信度代表危害等级。遮挡、非视觉项目不画框；缺位置不补框、不用历史坐标填补。模型仍可能漏检、误判或误定位，数量和排序不构成专业准确率保证。

全部框用红色半透明：框/编号0.58，标签/引线0.72，标签白底填充0.28。短行为标签可倾斜避免重叠，条件未确定用“＊”及文字说明保留。鞋类绝缘性能、箱体设备属性及带电状态强制待核实，不能从外观定案；这类保护只限制结论，不新增发现或坐标。原图和全部框共享同一 SVG viewBox，按 contain 缩放；首页不放图片缩略图。

当前消息支持“查看标注大图”和“查看标注说明”，原图、引用阅读及三个动态建议继续使用原有交互。历史刷新读取原轮快照，不重复调用供应商；没有标注的旧回答不自动重算，重新点击案例会发起一次真实新执行。

## 模块与替换边界

| 模块 | 输入和责任 | 输出/失败 |
| --- | --- | --- |
| image-annotation | 原图版本、runId、问题、观察、已选来源、signal及run有效性守卫；本地校验/排序/保护 | AnnotationSnapshot；取消向外传播，故障旁路 |
| AnnotationProvider.review | 原图字节、问题、观察、来源spans；只做语义复核 | findings[{label,text,target,category,spatial,conditions,refs}] |
| AnnotationProvider.locate | 同一原图、最多五个{findingId,target}、signal；只做定位 | regions[{findingId,box:归一化xyxy或null}] |
| Qwen适配 | 供应商请求/鉴权/JSON/坐标单位转换，review与locate分别请求 | 非完整stop、超长、坏JSON均拒绝 |
| image-priority/geometry | 纯函数；排序与坐标合法性 | 不交换/夹取/推测坏框，不补造定级 |
| image-result/image-overlay | 校验run/图片双绑定，安全转义、受控原图URL、SVG及大图 | 绑定不符不画；定位失败就地说明，文字与原图保留 |

装配仅在 HTTP 入口：VISUAL_ANNOTATIONS=true 才启用；默认false。ANNOTATION_API_URL/KEY/MODEL 可单独配置，空值沿用已声明的VISION配置（key另可使用DASHSCOPE_API_KEY）。非兼容供应商或本地服务未来只补同一review/locate契约适配，当前没有第二厂商、动态插件或工作流平台。日志脱敏包括该独立Key。

## 实际 JSON 数据字典

没有新增SQL表、HTTP接口或SSE事件。数据保存在 messages.provenance_json.imageAnalysis.annotation，沿原 answer_done.provenance 送达。实际四表ER不变，模型见 backend.md / backend-contract.json 中 S1-C01/I01/Q01/E01 及 S4-S01。

| 路径 | 类型/含义 | 约束/生命周期 |
| --- | --- | --- |
| binding.analysisId/imageVersion | 当前runId/原图SHA256 | 双绑定；不跨轮套用 |
| status | disabled/located/no_regions/unavailable/stale | 附属状态，不能冒充run状态；取消不保存结果 |
| image | id/version/url/mimeType/width/height | 来自校验原图；不含字节/Base64 |
| findings | 最多12个本轮发现 | 稳定id=runId:risk:index；即使未选框也供文字使用 |
| findings.category/spatial | ppe/operation/electrical/environment；visible/occluded/non_visual | 坐标只准visible |
| findings.classification | supported/conditional/observation | supported仅表示有匹配依据且未列缺失条件，不等于专业结论已认证 |
| findings.missingConditions | 字符串数组 | 未确认条件；未知引用及鞋类性能保护不得丢失 |
| findings.evidence | {sourceId,spanId,quote,verified:true}[] | 只从当前来源span选取原文；字面匹配不证明适用性 |
| findings.severity/priorityHarm/annotated | 正式级别或待核、辅助后果优先级、实际已画框 | 正式级别必须位于被引的同一违章记录，不借旁条等级 |
| regions | 最多5个{findingId,box} | 原图左上角分数xyxy；重复/无效/缺失不画；不猜坐标 |
| issues | 去重安全诊断码 | 不含供应商密钥或错误原文 |

来源span以原文句号、分号和换行切分，保留连续原文；过长片段不作为可选依据，不重建OCR表格。源文、条件和坐标随原消息保留；沿用现有owner隔离及持久数据生命周期，没有新增TTL或删除承诺。私有日志只记录状态、计数和安全issue，既有问答日志仍按30天/100MB规则处理，不保存图像字节。

## 异常与验收

- 未装配：原有图片问答照常执行；定位不可用/总超时：文字和原图保留，显示“本轮未取得可靠框选位置”。上游最初视觉观察失败仍明确失败，不把无图回答冒充识图。
- 停止、替换或断流：本地先撤销run，统一abort；任何迟到review/locate结果不写入完成消息。不能保证远端已停止计费。
- 单框非法/重复/缺失：只丢该框；不能因剩余不足五个而补假位置。整个协议非法：该附属能力回退。
- 已验证、真实样本、浏览器结果以 docs/evaluation/image-annotation-validation.json 和 backend-verification.json 的当前源码摘要为准，历史实验不作为本轮执行。
- 未实现：通用图片上传、真实检测器置信度/召回率、人工改框/纠错闭环、跨图片验证。未验证：全部专业适用性、移动端、弱网容量和业务SLO。明确延期：重建RAG、声纹、方言、Higgs、企微替代数字人。

用户验收仍待执行；真实模型的图文输出需结合现场条件复核。本次接入不改变原施工主线，后续仍按S2语音、S3 BI等差距安排增量。
