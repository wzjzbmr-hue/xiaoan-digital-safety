# 小安 · 新原型

独立Git仓库，2026-11-22开始。当前交付S0的可点击交互设计预览；正式问答、RAG、实时ASR、数字人和视觉API尚未接入。

```powershell
npm run ui:preview
```

在预览地址查看工作台、引用、BI、图片与语音布局。页面常显“交互设计稿”，其中合成资料和场景只用于设计验收，不是业务能力、规程依据或真实模型回答。

```powershell
npm test
npm run models:check
```

文档：[开发导航](docs/README.md) · [交互设计](docs/interaction.md) · [当前状态与差距](docs/status.md)。

`design/`与未来正式运行入口隔离；不将设计夹具当作失败回退。旧生产服务和此前发布文档保持原样。

