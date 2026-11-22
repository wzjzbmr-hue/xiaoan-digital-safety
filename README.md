# 小安 · 新原型

独立Git仓库，2026-11-22开始。当前交付S0的可点击交互设计预览；正式问答、RAG、实时ASR、数字人和视觉API尚未接入。

```powershell
npm run ui:preview
```

默认打开[本机交互预览](http://127.0.0.1:4371/design/)，查看工作台、引用、BI、图片与语音布局。页面常显“交互设计稿”，其中合成资料和场景只用于设计验收，不是业务能力、规程依据或真实模型回答。

本轮重点：[全屏数字人与BI语音交互稿](http://127.0.0.1:4371/design/#/voice) · [实际页面截图状态转移图](http://127.0.0.1:4371/docs/state-review.html)。全屏上方“模拟语音输入”可预演实时修订、打开BI、分析和退出；未采集麦克风，字幕回放无真实声音。

人物和BI界面默认保留常驻极简聊天框，可直接查看、滚动及操作当前会话的回答、引用和图表；完整历史用于放大阅读。

```powershell
npm test
npm run check
```

文档：[开发导航](docs/README.md) · [按钮、跳转与状态模型](docs/interaction.md) · [语音活动/状态/时序与字典](docs/voice-interaction.md) · [当前状态与差距](docs/status.md) · [自测记录](docs/verification.json)。

`design/`与未来正式运行入口隔离；不将设计夹具当作失败回退。旧生产服务和此前发布文档保持原样。

