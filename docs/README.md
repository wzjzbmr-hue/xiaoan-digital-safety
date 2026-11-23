# 开发导航

新仓库已获用户明确开工指令，历史文档中的“暂停”是当时的记录，不覆盖2026-11-22这次恢复开发的指令。

1. `interaction.md`：本阶段页面、按钮、导航及状态，部分内容由实际UI契约生成。
2. `voice-interaction.md`：全屏与BI、识别修订、历史字幕回放、快照和未来API边界。
3. `state-review.html`：实际截图作为节点、边上标条件的可点击评审图；配套`state-review-model.json`记录源码与截图指纹。
4. `status.md`：当前实现、验证边界、目标差距和下一最小增量。
5. `reference/mvp-b1/`：冻结的施工、架构、测试和验收参考；不是全部已实现。
6. `reference/能力服务可替换接入约定.md`：本地服务和厂商替换的边界。
7. `backend.md`、`backend-contract.json`：S1实际组件、时序、状态、真实ER/字典与HTTP合同；由实际契约与SQLite结构投影。
8. `backend-verification.json`：S1代码摘要、测试替身/真实供应商证据与剩余差距。
9. `rag-evaluation-20261122.md`：真实测试集、原PDF对照、回答及引用表格缺陷；机器辅助评分与专业准确率分开。`evaluation/README.md`说明隔离批次和私有报告的复现方法。

10. `demo-cases.md`：本轮精选真实提问及指定图片案例的交互、能力边界与数据字典增量。
11. `table-preservation-plan.md`：已保存并明确延期的文档表格结构保留方案。
12. `home-refresh.md`：最新HOME图标卡片、三道明确场景冷启动、真实选题筛选与正常模型建议链路。

用户已认可当前UI预览，实际文字/资料入口为`app/`，S0完整交互预览保留在`design/`。当前按S1增量接入真实能力，指定图片案例按本次限定增量接入，完整语音/BI/通用图片仍按后续阶段实施；真实依赖验证单列事实，不能被UI预览或模型投影通过代替。
